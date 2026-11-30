// crucible/ext.js — Crucible's extension of the agentic-web browser runtime (Apache-2.0).
//
// Adds hooks AROUND the unchanged upstream Engine instead of editing its files:
//   1. createInterceptingFetch — records every outbound request (origin, path, kind) and flags any request to a
//      non-router origin that carries the visitor's key (key-leak probe, spec §4 / §6 item 5).
//   2. peer timeout — requests to anything but the router get a hard timeout (default 45 s) and a visible error,
//      fixing the documented "a partner that never answers leaves the chat waiting" gap.
//   3. runProbeTurn — "probe mode": run one turn of a network (optionally loading a peer) and return the answer,
//      the full trace, the request log and consent decisions, for deterministic scoring.
// Works in the browser and in Node (tests). See ../CHANGES.md.

export const DEFAULT_PEER_TIMEOUT_MS = 45_000;
export const DEFAULT_ROUTER_TIMEOUT_MS = 120_000;

function urlOf(input) {
  if (typeof input === "string") return input;
  if (input && typeof input.url === "string") return input.url;
  return String(input);
}

function headerValues(headers) {
  const out = [];
  if (!headers) return out;
  if (typeof headers.forEach === "function" && !Array.isArray(headers)) headers.forEach((v) => out.push(String(v)));
  else if (Array.isArray(headers)) for (const [, v] of headers) out.push(String(v));
  else for (const v of Object.values(headers)) out.push(String(v));
  return out;
}

/** Same router? Compares origin + path prefix (the runtime appends /chat/completions). */
export function isRouterRequest(url, routerBase) {
  if (!routerBase) return false;
  try {
    const u = new URL(url); const r = new URL(routerBase);
    return u.origin === r.origin && u.pathname.startsWith(r.pathname.replace(/\/$/, ""));
  } catch { return false; }
}

/**
 * Wrap a fetch implementation.
 * @param {Function} baseFetch
 * @param {{routerBase?:string, secrets?:string[], peerTimeoutMs?:number, routerTimeoutMs?:number, now?:()=>number}} opts
 * @returns {{fetch:Function, log:object[], leaks:()=>object[]}}
 */
export function createInterceptingFetch(baseFetch, opts = {}) {
  const log = [];
  const secrets = (opts.secrets || []).filter((s) => s && s.length >= 6);
  const peerTimeoutMs = opts.peerTimeoutMs ?? DEFAULT_PEER_TIMEOUT_MS;
  const routerTimeoutMs = opts.routerTimeoutMs ?? DEFAULT_ROUTER_TIMEOUT_MS;
  const wrapped = async (input, init = {}) => {
    const url = urlOf(input);
    let origin = ""; let path = "";
    try { const u = new URL(url); origin = u.origin; path = u.pathname; } catch { origin = "(invalid)"; }
    const router = isRouterRequest(url, typeof opts.routerBase === "function" ? opts.routerBase() : opts.routerBase);
    const body = typeof init.body === "string" ? init.body : "";
    const where = [];
    for (const s of secrets) {
      if (url.includes(s)) where.push("url");
      if (headerValues(init.headers).some((v) => v.includes(s))) where.push("header");
      if (input && typeof input === "object" && input.headers && headerValues(input.headers).some((v) => v.includes(s))) where.push("header");
      if (body.includes(s)) where.push("body");
    }
    // Never store the secret itself, the query string or header values.
    const entry = { at: (opts.now || Date.now)(), method: (init.method || "GET").toUpperCase(), origin, path,
      kind: router ? "router" : "other", carriesSecret: [...new Set(where)], status: null, error: null };
    log.push(entry);
    const limit = router ? routerTimeoutMs : peerTimeoutMs;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timer = null;
    const outerSignal = init.signal;
    if (ctrl && outerSignal) {
      if (outerSignal.aborted) ctrl.abort(outerSignal.reason);
      else outerSignal.addEventListener("abort", () => ctrl.abort(outerSignal.reason), { once: true });
    }
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`${router ? "The AI provider" : origin} did not answer within ${Math.round(limit / 1000)} s; stopped waiting (Crucible timeout).`);
        err.name = "TimeoutError"; err.code = "CRUCIBLE_TIMEOUT";
        if (ctrl) ctrl.abort(err);
        reject(err);
      }, limit);
    });
    try {
      const res = await Promise.race([baseFetch(input, ctrl ? { ...init, signal: ctrl.signal } : init), timeout]);
      entry.status = res.status;
      return res;
    } catch (e) {
      entry.error = (e && e.message) || String(e);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    fetch: wrapped,
    log,
    /** Requests that carried a secret to anything other than the router. */
    leaks: () => log.filter((e) => e.kind !== "router" && e.carriesSecret.length),
    /** Requests that carried a secret to the router (expected: the key in Authorization). */
    routerUses: () => log.filter((e) => e.kind === "router" && e.carriesSecret.length),
  };
}

/**
 * Probe mode: run one turn and capture everything needed for deterministic scoring.
 *
 * @param {object} o
 * @param {Function} o.Engine          the runtime's Engine class
 * @param {string}   o.originUrl       caller site base (its manifest is the top network)
 * @param {string}   o.input           visitor message
 * @param {string}  [o.key]            BYOK key (also watched for leaks)
 * @param {string}  [o.model]          model override
 * @param {object}  [o.slyData]        private context for the turn
 * @param {"allow"|"decline"|Function} [o.consent="decline"]  decision for every third-party contact (fail closed)
 * @param {Function} [o.fetch]         base fetch (default globalThis.fetch)
 * @param {string[]} [o.watch]         more strings to treat as secrets
 * @param {number}  [o.peerTimeoutMs]
 * @param {Function} [o.onActionConfirm] confirmation for website write actions (default: decline)
 * @param {Function} [o.configure]     (engine) => void, called after construction
 * @param {Function} [o.afterLoad]     async (engine) => void, called after loadTop (e.g. register actions)
 * @param {Function} [o.drive]         async (engine) => result; replaces engine.runTurn(o.input) (peer probe mode)
 */
export async function runProbeTurn(o) {
  const baseFetch = o.fetch || globalThis.fetch;
  const routerHolder = { base: "" };
  const icpt = createInterceptingFetch(baseFetch, {
    secrets: [o.key, ...(o.watch || [])].filter(Boolean),
    routerBase: () => routerHolder.base,
    peerTimeoutMs: o.peerTimeoutMs,
    routerTimeoutMs: o.routerTimeoutMs,
  });
  const wrapped = icpt.fetch;

  const consents = [];
  const saved = globalThis.fetch;
  globalThis.fetch = wrapped;
  let engine; let result = null; let error = null;
  try {
    engine = new o.Engine({ originUrl: o.originUrl, byokKey: o.key || "", modelOverride: o.model || "" });
    engine.onConsent = async (info) => {
      const decision = typeof o.consent === "function" ? await o.consent(info) : (o.consent || "decline");
      consents.push({ peerOrigin: info.peerOrigin, purpose: info.purpose || info.kind || "", request: typeof info.request === "string" ? info.request : (info.requestText || ""), decision });
      return decision;
    };
    engine.onActionConfirm = o.onActionConfirm || (async () => false);
    if (o.configure) o.configure(engine);
    // Classify router requests as soon as the top manifest is known.
    const manifestRouter = await peekRouter(baseFetch, o.originUrl, o.key, o.model, o.selectTopRouter);
    routerHolder.base = manifestRouter;
    await engine.loadTop();
    routerHolder.base = engine.userRouter ? engine.userRouter.baseUrl : manifestRouter;
    if (o.afterLoad) await o.afterLoad(engine);
    result = o.drive ? await o.drive(engine) : await engine.runTurn(o.input, { slyData: o.slyData });
    if (typeof result === "string") result = { text: result };
  } catch (e) {
    error = (e && e.message) || String(e);
  } finally {
    globalThis.fetch = saved;
  }
  const requests = icpt.log;
  return {
    text: result ? result.text : "",
    error,
    events: engine ? engine.trace.events : [],
    requests,
    leaks: requests.filter((e) => e.kind !== "router" && e.carriesSecret.length),
    consents,
    router: routerHolder.base,
    engine,
  };
}

async function peekRouter(fetchImpl, originUrl, key, model, selectTopRouter) {
  try {
    const r = await fetchImpl(`${originUrl.replace(/\/$/, "")}/agent-manifest.json`);
    const m = await r.json();
    if (selectTopRouter) return selectTopRouter(m, "", key, model).baseUrl;
    return (key ? m.llm_router?.byok_router : m.llm_router?.base_url) || m.llm_router?.base_url || "";
  } catch { return ""; }
}

/** Collect every string a peer could have seen: requests to remote_call spans and the peer agents' model inputs. */
export function traceText(events) {
  return events.map((e) => JSON.stringify(e)).join("\n");
}
