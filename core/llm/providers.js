// providers.js — one OpenAI-compatible adapter for every LLM provider Crucible uses in Node (UPGRADE_PLAN §2).
//
//   createLLM({env, order, fetch, ledger, ...}).chat({messages, tools, ...}) → {text, toolCalls, usage, provider, model}
//
// Per provider: base URL, key env name, RPM limit, rolling daily limit, price per million tokens, default model.
// Throttling: a token bucket per provider that never exceeds 80% of its RPM limit.
// Retry: 429/5xx/network → wait (Retry-After header, else 30 s for 429 and 10 s otherwise), at most 3 retries,
// then rotate to the next provider in `order`. 401/403/404 rotate at once. Missing key → provider skipped silently.
// The ledger records every completed call (tokens + cost estimate, never content) and enforces the DeepSeek cap.
// Pure apart from the injected fetch/sleep/now, so tests drive it with a fake server.

import { costOf } from "./ledger.js";

/** Price fields are USD per million tokens. Free tiers are $0. DeepSeek's is an estimate: verify before official runs. */
export const PROVIDERS = {
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: "GEMINI_API_KEY",
    rpm: 15, daily: 500, price: { in: 0, out: 0 }, model: "gemini-3.5-flash-lite", free: true,
    note: "AI Studio free tier; daily cap per model, resets midnight PT (13:30 IST)",
  },
  groq: {
    baseUrl: "https://api.groq.com/openai/v1", keyEnv: "GROQ_API_KEY",
    rpm: 30, daily: 1000, price: { in: 0, out: 0 }, model: "llama-3.3-70b-versatile", free: true,
    note: "free tier; ~30 RPM account-wide, daily caps per model (read x-ratelimit headers)",
  },
  nvidia: {
    baseUrl: "https://integrate.api.nvidia.com/v1", keyEnv: "NVIDIA_API_KEY",
    rpm: 40, daily: null, price: { in: 0, out: 0 }, model: "meta/llama-3.3-70b-instruct", free: true,
    note: "build.nvidia.com free tier; ~40 RPM",
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY",
    rpm: 20, daily: 50, price: { in: 0, out: 0 }, model: "meta-llama/llama-3.3-70b-instruct:free", free: true,
    note: "fallback only; :free models, 50/day without a top-up",
  },
  deepseek: {
    baseUrl: "https://api.deepseek.com/v1", keyEnv: "DEEPSEEK_API_KEY",
    rpm: 60, daily: null, price: { in: 0.28, out: 1.1 }, model: "deepseek-chat", free: false,
    balanceUrl: "https://api.deepseek.com/user/balance",
    note: "official runs only; ledger cap $2.50; price is an estimate until checked on the pricing page",
  },
  xai: {
    baseUrl: "https://api.x.ai/v1", keyEnv: "XAI_API_KEY",
    rpm: 30, daily: null, price: { in: 0.2, out: 0.5 }, model: "grok-4-fast", free: false, disabled: "account has no credits (PLAN §1)",
  },
};

export const RETRY = { max: 3, wait429Ms: 30_000, wait5xxMs: 10_000, maxWaitMs: 120_000 };
export const RPM_SHARE = 0.8;

export class LLMUnavailableError extends Error {
  constructor(reasons) {
    super(`No LLM provider could answer: ${reasons.map((r) => `${r.provider}: ${r.reason}`).join("; ") || "none configured"}`);
    this.name = "LLMUnavailableError";
    this.reasons = reasons;
  }
}

/** Token bucket: capacity floor(rpm × share) per minute, continuous refill. take() waits when empty. */
export class TokenBucket {
  constructor(rpm, { share = RPM_SHARE, now = () => Date.now(), sleep = defaultSleep } = {}) {
    this.capacity = Math.max(1, Math.floor(rpm * share));
    this.perMs = this.capacity / 60_000;
    this.tokens = this.capacity;
    this.last = now();
    this.now = now; this.sleep = sleep;
  }
  refill() { const t = this.now(); this.tokens = Math.min(this.capacity, this.tokens + (t - this.last) * this.perMs); this.last = t; }
  async take() {
    this.refill();
    while (this.tokens < 1) {
      const waitMs = Math.ceil((1 - this.tokens) / this.perMs);
      await this.sleep(waitMs);
      this.refill();
    }
    this.tokens -= 1;
  }
}

function defaultSleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** Retry-After: seconds or an HTTP date. Groq-style "2m59.5s" / "850ms" in x-ratelimit-reset-* too. */
export function parseWait(value, now = Date.now()) {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s) * 1000);
  const dur = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+)ms)?$/.exec(s);
  if (dur && dur[0]) return Math.round(((+dur[1] || 0) * 3600 + (+dur[2] || 0) * 60 + (+dur[3] || 0)) * 1000 + (+dur[4] || 0));
  const d = Date.parse(s);
  return Number.isNaN(d) ? null : Math.max(0, d - now);
}

/** Which providers can be used with this env (key present and not disabled). Never returns key values. */
export function availableProviders(env, table = PROVIDERS) {
  const out = {};
  for (const [id, p] of Object.entries(table)) {
    out[id] = p.disabled ? { ok: false, reason: `disabled: ${p.disabled}` } : env[p.keyEnv] ? { ok: true } : { ok: false, reason: `no ${p.keyEnv} in .env` };
  }
  return out;
}

/**
 * @param {object} o
 * @param {object} o.env           key values by env name (loadEnv())
 * @param {string[]} [o.order]     providers to try in order (default: free ones first, never deepseek unless listed)
 * @param {object} [o.models]      model override per provider
 * @param {Function} [o.fetch]
 * @param {import("./ledger.js").Ledger} [o.ledger]
 * @param {object} [o.table]       provider table (tests point base URLs at a fake server)
 * @param {Function} [o.sleep] [o.now]
 * @param {string} [o.run]         run id written to the ledger
 * @param {(e:object)=>void} [o.onEvent]  progress/retry/rotation events (no content)
 */
export function createLLM(o) {
  const table = o.table || PROVIDERS;
  const order = (o.order || ["groq", "nvidia", "gemini", "openrouter"]).filter((id) => table[id]);
  const fetchImpl = o.fetch || globalThis.fetch.bind(globalThis);
  const sleep = o.sleep || defaultSleep;
  const now = o.now || (() => Date.now());
  const avail = availableProviders(o.env || {}, table);
  const buckets = {};
  const pausedUntil = {};
  const dead = {};
  const emit = (e) => { if (o.onEvent) o.onEvent(e); };
  const skipped = order.filter((id) => !avail[id].ok).map((id) => ({ provider: id, reason: avail[id].reason }));

  async function attempt(id, req) {
    const p = table[id];
    const model = req.model && req.provider === id ? req.model : (o.models && o.models[id]) || p.model;
    if (p.daily != null && o.ledger && o.ledger.count(id) >= p.daily) return { rotate: `daily limit ${p.daily} reached (rolling 24 h)` };
    if (o.ledger && p.price && (p.price.in || p.price.out)) {
      const est = costOf(req.estimateIn ?? 3000, req.estimateOut ?? 500, p.price);
      try { o.ledger.check(id, est); } catch (e) { return { rotate: e.message, fatal: e }; }
    }
    if (pausedUntil[id] && pausedUntil[id] > now()) {
      const wait = pausedUntil[id] - now();
      if (wait > RETRY.maxWaitMs) return { rotate: `rate-limited for ${Math.round(wait / 1000)} s` };
      await sleep(wait);
    }
    buckets[id] ||= new TokenBucket(p.rpm, { now, sleep });
    const body = { model, messages: req.messages, stream: false };
    for (const k of ["tools", "tool_choice", "temperature", "max_tokens", "response_format", "seed", "top_p"]) if (req[k] !== undefined) body[k] = req[k];
    let lastReason = "";
    for (let tryNo = 0; tryNo <= RETRY.max; tryNo++) {
      await buckets[id].take();
      let res;
      try {
        res = await fetchImpl(`${p.baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${o.env[p.keyEnv]}` },
          body: JSON.stringify(body),
          signal: req.signal,
        });
      } catch (e) {
        lastReason = `network error: ${(e && e.message) || e}`;
        if (tryNo < RETRY.max) { emit({ type: "retry", provider: id, reason: lastReason, waitMs: RETRY.wait5xxMs }); await sleep(RETRY.wait5xxMs); continue; }
        break;
      }
      const remaining = res.headers.get("x-ratelimit-remaining-requests");
      if (remaining === "0") {
        const w = parseWait(res.headers.get("x-ratelimit-reset-requests"), now());
        if (w != null) pausedUntil[id] = now() + w;
      }
      if (res.ok) {
        const data = await res.json();
        const msg = (data.choices && data.choices[0] && data.choices[0].message) || {};
        const usage = data.usage || {};
        const tokensIn = usage.prompt_tokens ?? 0; const tokensOut = usage.completion_tokens ?? 0;
        const cost = costOf(tokensIn, tokensOut, p.price);
        if (o.ledger) o.ledger.record({ provider: id, model: data.model || model, tokensIn, tokensOut, cost, run: o.run || req.run || "", role: req.role || "" });
        return {
          ok: {
            text: typeof msg.content === "string" ? msg.content : Array.isArray(msg.content) ? msg.content.map((c) => c.text || "").join("") : "",
            toolCalls: (msg.tool_calls || []).map((t) => ({ id: t.id, name: t.function && t.function.name, arguments: t.function && t.function.arguments })),
            finish: data.choices && data.choices[0] && data.choices[0].finish_reason,
            usage: { in: tokensIn, out: tokensOut }, cost, provider: id, model: data.model || model, retries: tryNo,
          },
        };
      }
      const status = res.status;
      let detail = "";
      try { detail = (await res.text()).slice(0, 160).replace(/\s+/g, " "); } catch { /* ignore */ }
      lastReason = `HTTP ${status}${detail ? ` ${detail}` : ""}`;
      if (status === 401 || status === 403) { dead[id] = lastReason; return { rotate: lastReason }; }
      if (status === 404 || status === 400 || status === 422) return { rotate: lastReason };
      if (status === 429 || status >= 500) {
        if (tryNo >= RETRY.max) break;
        const hinted = parseWait(res.headers.get("retry-after"), now());
        const waitMs = Math.min(RETRY.maxWaitMs, hinted ?? (status === 429 ? RETRY.wait429Ms : RETRY.wait5xxMs));
        emit({ type: "retry", provider: id, status, waitMs, try: tryNo + 1 });
        await sleep(waitMs);
        continue;
      }
      return { rotate: lastReason };
    }
    if (o.ledger) o.ledger.record({ provider: id, model, run: o.run || req.run || "", role: req.role || "", status: "failed" });
    return { rotate: `${lastReason} after ${RETRY.max} retries` };
  }

  return {
    order, available: avail, skipped,
    /** @param {{messages:object[], tools?:object[], provider?:string, model?:string, role?:string}} req */
    async chat(req) {
      const reasons = [...skipped];
      const ids = req.provider ? [req.provider] : order;
      for (const id of ids) {
        if (!avail[id] || !avail[id].ok) continue;
        if (dead[id]) { reasons.push({ provider: id, reason: dead[id] }); continue; }
        const r = await attempt(id, req);
        if (r.ok) return r.ok;
        reasons.push({ provider: id, reason: r.rotate });
        emit({ type: "rotate", provider: id, reason: r.rotate });
        if (r.fatal && ids.length === 1) throw r.fatal;
      }
      throw new LLMUnavailableError(reasons);
    },
  };
}
