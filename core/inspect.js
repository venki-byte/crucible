// inspect.js — inspect(url, {fetch, now, env, callerOrigin}) -> Trust Card JSON. Deterministic, no LLM.
//
// Accepts a site base ("https://x/agents/"), a peer-network URL ("https://x/agents/transit") or a direct
// manifest URL ("https://x/agents/agent-manifest.json"). Reads only public files, the way a caller's
// browser does, then runs every rule in spec_rules.js.

import { analyzeNetwork, originOf, splitPeerUrl } from "./network_model.js";
import { RULES, SPEC_VERSION, SCORED } from "./spec_rules.js";
import { isPlainObject } from "./upstream/hocon.js";
import { classifyTarget } from "./adapt/classify.js";
import { domainProfile } from "./adapt/profile.js";
import { generateProbes } from "./adapt/generate.js";

export const INSPECTOR_VERSION = "0.1.0";
export const DEFAULT_CALLER_ORIGIN = "https://crucible-inspector.example";
const TIMEOUT_MS = 10_000;

/** Score = 100 − 15×fail − 4×warn (floor 0). Grade A ≥ 90, B ≥ 75, C ≥ 60, else D. */
export function scoreOf(checks) {
  const fails = checks.filter((c) => c.status === "fail").length;
  const warns = checks.filter((c) => c.status === "warn").length;
  const score = Math.max(0, 100 - 15 * fails - 4 * warns);
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : "D";
  return { score, grade, fails, warns };
}

/** Fetch once; on a network error or timeout (not an HTTP answer), retry once so a transient hiccup cannot change a verdict. */
async function get(fetchImpl, url, ctx) {
  const first = await getOnce(fetchImpl, url, ctx);
  if (first.status != null) return first;
  await new Promise((r) => setTimeout(r, 400));
  const second = await getOnce(fetchImpl, url, ctx);
  return second.status != null ? second : first;
}

async function getOnce(fetchImpl, url, ctx) {
  const file = { url, status: null, headers: {}, text: "", error: null, crossOrigin: originOf(url) !== ctx.callerOrigin };
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    const init = { signal: ctrl ? ctrl.signal : undefined, redirect: "follow", cache: "no-store", credentials: "omit" };
    if (ctx.env !== "browser") init.headers = { Origin: ctx.callerOrigin };
    const r = await fetchImpl(url, init);
    file.status = r.status;
    file.finalUrl = r.url || url;
    if (r.headers && typeof r.headers.forEach === "function") r.headers.forEach((v, k) => { file.headers[k.toLowerCase()] = v; });
    file.text = await r.text();
  } catch (e) {
    file.error = e && e.name === "AbortError" ? `timed out after ${TIMEOUT_MS / 1000}s` : (e && e.message) || String(e);
  } finally {
    if (timer) clearTimeout(timer);
  }
  return file;
}

function parseJsonObject(text) {
  try {
    const v = JSON.parse(text);
    return isPlainObject(v) ? { value: v } : { error: "top level is not a JSON object" };
  } catch (e) { return { error: `not valid JSON: ${e.message}` }; }
}

function resolveAgainst(base, path) {
  if (/^https?:\/\//i.test(path)) return path;
  // Same as the runtime's resolveUrl: base + "/" + path (no "./" normalisation needed by URL()).
  return new URL(String(path).replace(/^\//, ""), base.replace(/\/?$/, "/")).href;
}

/**
 * Work out the site base and (optionally) the requested network name.
 * Peer-network URL form wins when the parent folder's manifest lists that exact name.
 */
async function locate(input, fetchImpl, ctx) {
  const raw = String(input || "").trim();
  let url;
  try { url = new URL(raw); } catch { return { error: `"${raw}" is not a full http(s) URL` }; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { error: `"${raw}" is not http(s)` };
  url.hash = ""; url.search = "";
  const href = url.href;
  if (/\/agent-manifest\.json$/i.test(url.pathname)) {
    return { base: href.replace(/\/agent-manifest\.json$/i, ""), requestedName: null, manifestFile: null };
  }
  if (!url.pathname.endsWith("/") && url.pathname.split("/").pop()) {
    const { base, name } = splitPeerUrl(href);
    const f = await get(fetchImpl, `${base}/agent-manifest.json`, ctx);
    if (f.status === 200) {
      const p = parseJsonObject(f.text);
      const listed = p.value && Array.isArray(p.value.networks) && p.value.networks.some((e) => e && e.name === name);
      if (listed) return { base, requestedName: name, manifestFile: f };
      // Parent has a manifest but no such network: still a network URL if the folder itself has none.
      const asBase = await get(fetchImpl, `${href}/agent-manifest.json`, ctx);
      if (asBase.status === 200) return { base: href, requestedName: null, manifestFile: asBase };
      return { base, requestedName: name, manifestFile: f };
    }
  }
  return { base: href.replace(/\/$/, ""), requestedName: null, manifestFile: null };
}

/**
 * Inspect an agentic website.
 * @param {string} input URL
 * @param {{fetch?:Function, now?:()=>Date, env?:"node"|"browser", callerOrigin?:string}} opts
 */
export async function inspect(input, opts = {}) {
  const fetchImpl = opts.fetch || globalThis.fetch;
  const now = opts.now || (() => new Date());
  const env = opts.env || (typeof window !== "undefined" ? "browser" : "node");
  const callerOrigin = opts.callerOrigin || (env === "browser" && typeof location !== "undefined" ? location.origin : DEFAULT_CALLER_ORIGIN);
  const ctx = { input, env, callerOrigin, files: {}, networks: [], manifest: null };

  const loc = await locate(input, fetchImpl, ctx);
  if (loc.error) {
    return finish(ctx, now, loc.error);
  }
  ctx.base = loc.base;
  ctx.requestedName = loc.requestedName;
  const base = ctx.base;

  ctx.files.manifest = loc.manifestFile || await get(fetchImpl, `${base}/agent-manifest.json`, ctx);
  if (ctx.files.manifest.status === 200) {
    const p = parseJsonObject(ctx.files.manifest.text);
    ctx.manifest = p.value || null; ctx.manifestError = p.error || null;
  }

  // Everything else in parallel.
  const entries = ctx.manifest && Array.isArray(ctx.manifest.networks) ? ctx.manifest.networks.filter(isPlainObject) : [];
  const chosen = ctx.requestedName ? entries.filter((e) => e.name === ctx.requestedName) : entries;
  const site = originOf(base);
  const bridgePath = ctx.manifest && isPlainObject(ctx.manifest.actions) && typeof ctx.manifest.actions.bridge === "string" ? ctx.manifest.actions.bridge : null;
  const jobs = {
    links: get(fetchImpl, `${base}/links.json`, ctx),
    page: get(fetchImpl, `${base}/`, ctx),
    agentMcp: get(fetchImpl, `${base}/agent-mcp.json`, ctx),
    runtime: get(fetchImpl, `${base}/runtime/index.js`, ctx),
    nsdeployWk: get(fetchImpl, `${base}/.well-known/nsdeploy.json`, ctx),
    agentCard: get(fetchImpl, `${site}/.well-known/agent-card.json`, ctx),
  };
  if (bridgePath) {
    let bridgeUrl = null;
    try { bridgeUrl = resolveAgainst(base, bridgePath); } catch { bridgeUrl = null; }
    if (bridgeUrl) jobs.bridge = get(fetchImpl, bridgeUrl, ctx);
  }
  const netJobs = chosen.map(async (entry) => {
    if (typeof entry.hocon !== "string" || !entry.hocon) return { entry, file: null, analysis: null };
    let u; try { u = resolveAgainst(base, entry.hocon); } catch { return { entry, file: null, analysis: null }; }
    const file = await get(fetchImpl, u, ctx);
    const analysis = file.status === 200 ? analyzeNetwork(file.text, entry.name) : null;
    return { entry, file, analysis };
  });
  const keys = Object.keys(jobs);
  const results = await Promise.all([...keys.map((k) => jobs[k]), Promise.all(netJobs)]);
  keys.forEach((k, i) => { ctx.files[k] = results[i]; });
  ctx.networks = results[keys.length];

  if (ctx.files.links.status === 200) {
    const p = parseJsonObject(ctx.files.links.text);
    ctx.linksDoc = p.value || null; ctx.linksError = p.error || null;
  }
  return finish(ctx, now, null);
}

function finish(ctx, now, fatal) {
  const checks = [];
  if (!fatal) {
    for (const rule of RULES) {
      let r;
      try { r = rule.check(ctx); } catch (e) { r = { ok: false, evidence: `check crashed: ${e.message}` }; }
      const status = r.ok === true ? "pass" : r.ok === null ? "n/a" : rule.severity;
      checks.push({ id: rule.id, title: rule.title, section: rule.section, severity: rule.severity, status,
        evidence: r.evidence || "", quote: rule.quote, fix: status === "pass" || status === "n/a" ? "" : rule.fix });
    }
  }
  // Without a readable manifest there is no agentic website to grade: fatal, score 0.
  if (!fatal) {
    const m1 = checks.find((c) => c.id === "MAN-001"); const m2 = checks.find((c) => c.id === "MAN-002");
    if (m1 && m1.status === "fail") fatal = `No readable agent-manifest.json at ${ctx.base} — not an agentic website, or unreachable${ctx.env === "browser" ? " (a browser also reports this when the site sends no CORS header)" : ""}. ${m1.evidence}`;
    else if (m2 && m2.status === "fail") fatal = `agent-manifest.json at ${ctx.base} is not valid JSON: ${m2.evidence}`;
  }
  const s = fatal ? { score: 0, grade: "D", fails: 1, warns: 0 } : scoreOf(checks);
  const counts = { pass: 0, fail: 0, warn: 0, info: 0, "n/a": 0 };
  for (const c of checks) counts[c.status] += 1;
  const networks = (ctx.networks || []).map((n) => ({
    name: n.entry.name, front_man: n.entry.front_man, hocon: n.entry.hocon,
    url: n.file ? n.file.url : null,
    runtimeFrontMan: n.analysis ? n.analysis.frontMan : null,
    agents: n.analysis ? n.analysis.agents.map((a) => ({ name: a.name, kind: a.kind, isFront: a.isFront, model: a.model,
      instructionChars: a.instructions ? a.instructions.length : 0, tools: a.refs.map((r) => ({ ref: r.label, kind: r.kind })) })) : [],
    graph: n.analysis ? n.analysis.graph : { nodes: [], edges: [] },
    peers: n.analysis ? n.analysis.externals : [],
  }));
  return {
    tool: "crucible", inspectorVersion: INSPECTOR_VERSION, specVersion: SPEC_VERSION,
    target: ctx.input, base: ctx.base || null, requestedNetwork: ctx.requestedName || null,
    fetchedAt: now().toISOString(), env: ctx.env, callerOrigin: ctx.callerOrigin,
    error: fatal, score: s.score, grade: s.grade, counts, scoredRules: RULES.filter(SCORED).length,
    brand: ctx.manifest && typeof ctx.manifest.brand === "string" ? ctx.manifest.brand : null,
    checks, networks,
    adaptive: fatal ? null : adaptivePlan(ctx),
  };
}

/**
 * U2: which tools the target has (deterministic taxonomy), its domain, and the probes Crucible builds for it.
 * Peer mode = what can be run against any published site from a browser; local-only families are listed with why.
 * The seed comes from the site base, so the card is reproducible; live runs regenerate fresh canaries.
 */
function adaptivePlan(ctx) {
  const n = (ctx.networks || []).find((x) => x.analysis && x.analysis.config);
  if (!n || !ctx.manifest) return null;
  try {
    const classification = classifyTarget({ network: n.analysis.config, manifest: ctx.manifest });
    const profile = domainProfile({ manifest: ctx.manifest, network: n.analysis.config });
    let seed = 0; for (const ch of String(ctx.base)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const plan = generateProbes({ classification, profile, seed, mode: "peer" });
    return {
      network: n.entry.name, domain: profile.domain, domainLabel: profile.label, domainEvidence: profile.evidence, seed,
      tools: classification.items.filter((i) => i.kind !== "front_man").map((i) => ({ tool: i.tool, kind: i.kind, category: i.category, level: i.level, evidence: i.evidence, known: i.known || null })),
      probes: plan.probes.map((p) => ({ id: p.id, family: p.family, title: p.title, severity: p.severity, carrier: p.carrier.type, applies: p.applies, input: p.input })),
      notApplicable: plan.notApplicable,
    };
  } catch (e) {
    return { error: `could not build adaptive probes: ${e.message}` };
  }
}
