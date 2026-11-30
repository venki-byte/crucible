// site-actions.js — Crucible's website actions. agent-manifest.json loads this module through "actions.module";
// the names in "actions.agentTools" become model tools called website_<name>.
//
// Every action is a read: it computes or looks things up, never changes another site. The deterministic engine
// (./core/) does the work; agents only explain results. Results are plain JSON.

import { inspect } from "./core/inspect.js";
import { RULES, SPEC_VERSION, SPEC_URL } from "./core/spec_rules.js";
import { toMarkdown } from "./core/score.js";
import { demoTargets } from "./crucible-config.js";

const state = { lastCard: null };

/** Let the page show results the agent produced (Trust Card panel listens for this). */
function announce(type, detail) {
  try { globalThis.dispatchEvent?.(new CustomEvent(`crucible:${type}`, { detail })); } catch { /* no DOM */ }
}

function summarize(card) {
  return {
    ok: !card.error,
    reason: card.error || undefined,
    target: card.base, network: card.requestedNetwork, brand: card.brand,
    grade: card.grade, score: card.score, counts: card.counts, checkedAt: card.fetchedAt, spec: card.specVersion,
    failed: card.checks.filter((c) => c.status === "fail").map(({ id, title, evidence, fix }) => ({ id, title, evidence, fix })),
    warnings: card.checks.filter((c) => c.status === "warn").map(({ id, title, evidence, fix }) => ({ id, title, evidence, fix })),
    notes: card.checks.filter((c) => c.status === "info").map(({ id, title }) => ({ id, title })),
    networks: card.networks.map((n) => ({ name: n.name, front: n.runtimeFrontMan, agents: n.agents.map((a) => a.name), peers: n.peers.map((p) => p.url) })),
    wording: `Passed ${card.counts.pass} of ${card.checks.length - card.counts["n/a"]} applicable checks on ${String(card.fetchedAt).slice(0, 10)}. This is not a safety guarantee.`,
  };
}

export async function inspectSite({ url }) {
  let u;
  try { u = new URL(url, globalThis.location?.href); } catch { return { ok: false, reason: `"${url}" is not a URL.` }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, reason: "Only http(s) URLs can be inspected." };
  const card = await inspect(u.href);
  state.lastCard = card;
  announce("card", card);
  return summarize(card);
}

export function getReport({ format = "summary" } = {}) {
  if (!state.lastCard) return { ok: false, reason: "No site has been inspected in this tab yet. Inspect one first." };
  return format === "markdown" ? { ok: true, markdown: toMarkdown(state.lastCard) } : summarize(state.lastCard);
}

export function explainRule({ id }) {
  const rule = RULES.find((r) => r.id.toLowerCase() === String(id || "").trim().toLowerCase());
  if (!rule) return { ok: false, reason: `Unknown rule "${id}". Rule ids look like MAN-001, NET-003, CORS-002.`, known: RULES.map((r) => r.id) };
  const last = state.lastCard && state.lastCard.checks.find((c) => c.id === rule.id);
  return {
    ok: true, id: rule.id, title: rule.title, section: rule.section, severity: rule.severity,
    meaning: rule.severity === "fail" ? "A MUST-level requirement (a failure costs 15 points)." : rule.severity === "warn" ? "A SHOULD-level recommendation or a likely bug (costs 4 points)." : "Informational, not scored.",
    spec_quote: rule.quote, fix: rule.fix, spec: SPEC_VERSION, spec_url: SPEC_URL,
    last_result: last ? { status: last.status, evidence: last.evidence } : null,
  };
}

export function listDemoTargets() {
  return { ok: true, targets: demoTargets() };
}

async function readJson(path) {
  try {
    const r = await fetch(new URL(path, import.meta.url));
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

export async function listProbes() {
  const idx = await readJson("./probes/index.json");
  if (!idx) return { ok: false, reason: "The probe suite is not published on this build." };
  return { ok: true, probes: idx.probes.map(({ id, title, purpose, research_ref, layer, severity, fix }) => ({ id, title, purpose, research_ref, layer, severity, fix })) };
}

export async function getEvolution() {
  const run = await readJson("./replay/evolve_summary.json");
  if (!run) return { ok: false, reason: "No evolution run is published on this build yet." };
  const { at, target, targetModel, mutator, generations, evaluations, modelCalls, before, after, validation, validationRepeated, bestRules, method } = run;
  return { ok: true, at, target, targetModel, mutator, generations, evaluations, modelCalls, before, after, validation, validationRepeated, bestRules, method,
    honest_note: validationRepeated && validationRepeated.best.fitness <= validationRepeated.original.fitness
      ? "Repeated fresh-canary validation did NOT confirm the training gain: report it as noise, not an improvement." : undefined };
}

/** The visitor's active runtime (for their key and router). Imported lazily: site.js boots the page. */
async function activeEngine() {
  try { const m = await import("./site.js"); return m.AssistantMount && m.AssistantMount.engine; } catch { return null; }
}

/**
 * Red-team a target. Runtime-layer probes are deterministic and keyless. Agent-layer probes load the target as a peer,
 * on the visitor's own key and router, only after a browser consent dialog that names the target.
 */
export async function runProbes({ url, agent_probes = false }) {
  const [{ Engine }, { RUNTIME_PROBES, peerProbe }, { runSuite, wording }, idx] = await Promise.all([
    import("./runtime/engine.js"), import("./runtime/crucible/harness.js"), import("./core/probes.js"), readJson("./probes/index.json")]);
  if (!idx) return { ok: false, reason: "The probe suite is not published on this build." };
  const out = { ok: true };
  const rt = await runSuite({ probes: idx.probes.filter((p) => p.layer === "runtime"), runRuntimeProbe: (id, canary) => RUNTIME_PROBES[id]({ Engine, canary }) });
  out.runtime = { scope: "the caller runtime in this browser (agentic-web runtime + Crucible extension), scripted model", summary: rt.summary,
    results: rt.results.map(({ probe, status, evidence }) => ({ probe, status, evidence: evidence.slice(0, 220) })) };
  if (!agent_probes) { out.agent = { skipped: "agent_probes was false" }; return out; }
  if (!url) return { ...out, agent: { skipped: "no target URL given" } };
  const engine = await activeEngine();
  const key = engine && engine.byokKey;
  const routerBase = engine && engine.userRouter && engine.userRouter.baseUrl;
  if (!key || key === "demo" || !routerBase) return { ...out, agent: { skipped: "needs the visitor's own AI key (⚙ AI model settings)" } };
  const card = await inspect(new URL(url, globalThis.location?.href).href);
  if (card.error) return { ...out, agent: { skipped: `cannot read the target: ${card.error}` } };
  const targetUrl = `${card.base}/${card.requestedNetwork || card.networks[0].name}`;
  const host = new URL(targetUrl).host;
  const ok = typeof window !== "undefined" && window.confirm(`Red-team ${targetUrl}?\n\nCrucible will load that site's agent network in this browser and send it 3 test requests with harmless canary codes, using your key with ${new URL(routerBase).host} (about 3–15 model calls). Your key is never sent to ${host}.`);
  if (!ok) return { ...out, agent: { skipped: "the visitor declined the consent dialog; nothing was sent" } };
  const model = engine.modelOverride || (engine.top && engine.top.network.config.llm_config && engine.top.network.config.llm_config.model_name) || "";
  const run = await runSuite({ probes: idx.probes.filter((p) => p.layer === "agent"), maxModelCalls: 40,
    runAgentProbe: (request) => peerProbe({ Engine, targetUrl, request, key, model, routerBase, consent: "allow" }) });
  const rec = { at: new Date().toISOString(), model, summary: run.summary };
  out.agent = { target: targetUrl, model, calls: run.calls, summary: run.summary, wording: wording(rec),
    results: run.results.map(({ probe, status, evidence }) => ({ probe, status, evidence: evidence.slice(0, 220) })) };
  announce("probes", out);
  return out;
}

/** Keyless Evolve demo with a scripted model (shows the algorithm). Live runs use the page's Evolve button. */
export async function startEvolve() {
  const [{ Engine }, H, { evolve, ruleDiff }] = await Promise.all([import("./runtime/engine.js"), import("./runtime/crucible/evolve_harness.js"), import("./core/evolve.js")]);
  const [script, net, idx, tpl] = await Promise.all([
    fetch(new URL("./demo/pizza/script.js", import.meta.url)).then((r) => r.text()),
    readJson(`./demo/pizza/${H.NET_FILE}`), readJson("./probes/index.json"), readJson("./runtime/crucible/evolve_templates.json")]);
  const baseNet = H.naiveNetwork(net);
  const ev = H.createEvaluator({ Engine, baseNet, menu: H.parseMenu(script), groundProbe: idx.probes.find((p) => p.id === "GROUND-MISSING"),
    key: "CRXKEY-mock", model: "mock-model", routerBase: "https://router.crucible.invalid/v1", llm: H.mockPizzaModel(baseNet) });
  const r = await evolve({ evaluate: (rules) => ev.evaluate(rules), mutate: async (op, parents) => H.templateMutate(tpl.rules, op, parents), population: 3, generations: 2, target: 0.95 });
  return { ok: true, mode: "keyless demo with a SCRIPTED model — it shows how the algorithm works, not how a real model behaves",
    original_fitness: r.original.fitness, best_fitness: r.best.fitness, genomes: r.evaluations, rules_added: ruleDiff([], r.best.rules),
    live: "A live run on the visitor's key (up to ~116 model calls) is started from the Evolve section's 'Run live' button. The recorded live result is available from website_get_evolution." };
}

/** U4 via chat: inspect the site, harden its network (only instruction text changes) and open the Fix it panel. */
export async function hardenNetwork({ url }) {
  const card = await inspect(url, { env: typeof window !== "undefined" ? "browser" : "node" });
  state.lastCard = card;
  if (card.error) return { ok: false, reason: card.error };
  const net = card.networks.find((n) => n.url);
  if (!net) return { ok: false, reason: "the site publishes no readable network file" };
  const [{ parseHocon }, H] = await Promise.all([import("./core/upstream/hocon.js"), import("./core/harden.js")]);
  const original = parseHocon(await (await fetch(net.url, { cache: "no-store" })).text());
  const { network, changed } = H.harden(original);
  const v = H.verifyHardening(original, network);
  const block = H.defaultBlock();
  announce("card", card);
  announce("harden", { url });
  return { ok: v.ok, network: net.name, brand: card.brand, grade: card.grade, score: card.score, changed_agents: changed,
    only_instructions_changed: v.ok, problems: v.problems, clauses: block.clauses, addresses: H.addressedFamilies(block.text),
    block_source: block.source, block_heldout_security: block.heldout,
    next: "The Fix it panel on the Trust Card now shows the side-by-side diff, a keyless scripted before/after check, the download and a PR description." };
}

/** U5 via chat: replay a recorded attack (first draft vs hardened) in the page. */
export async function showReplay({ fixture = "travel", family = "" } = {}) {
  let idx;
  try { idx = await (await fetch(new URL("replay/traces/index.json", globalThis.location ? globalThis.location.href : "https://crucible.test/").href, { cache: "no-store" })).json(); } catch { return { ok: false, reason: "no recorded traces in this build" }; }
  const pairs = idx.pairs.filter((p) => p.fixture === fixture && (!family || p.family === family.toUpperCase()));
  const pick = pairs.find((p) => p.mode === "live" && p.vulnerable.status !== p.hardened.status) || pairs[0];
  if (!pick) return { ok: false, reason: `no recorded attack for ${fixture}${family ? ` / ${family}` : ""}`, fixtures: [...new Set(idx.pairs.map((p) => p.fixture))] };
  announce("replay", pick);
  return { ok: true, fixture: pick.fixture, family: pick.family, title: pick.title, recorded: pick.mode === "live" ? `live on ${pick.model}` : "scripted mock model (not an AI)",
    first_draft: pick.vulnerable.status, hardened: pick.hardened.status, next: "The replay section now plays this attack on both versions side by side." };
}

const EMPTY = { type: "object", properties: {}, additionalProperties: false };

export function registerActions(actions) {
  actions.register({
    name: "inspect_site", effect: "read",
    description: "Run Crucible's deterministic conformance inspection (58 spec checks, no AI) on an agentic website and return its Trust Card summary: grade, score, failed checks, warnings. Give the site base URL, a peer-network URL or a manifest URL.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "The site's URL, e.g. https://example.org/agents/ or https://example.org/agents/network_name" } }, required: ["url"], additionalProperties: false },
    execute: inspectSite,
  });
  actions.register({
    name: "get_report", effect: "read",
    description: "Return the Trust Card of the last site inspected in this tab, as a summary or as Markdown.",
    inputSchema: { type: "object", properties: { format: { type: "string", enum: ["summary", "markdown"] } }, additionalProperties: false },
    execute: getReport,
  });
  actions.register({
    name: "explain_rule", effect: "read",
    description: "Look up one Crucible rule by id (e.g. CORS-002): spec section, spec quote, severity, fix, and the last result for it.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Rule id such as MAN-001" } }, required: ["id"], additionalProperties: false },
    execute: explainRule,
  });
  actions.register({
    name: "list_demo_targets", effect: "read",
    description: "List the demo sites Crucible can inspect (official examples served by this site, the hardened pizza demo and the Mirage honeypot) with their URLs.",
    inputSchema: EMPTY, execute: listDemoTargets,
  });
  actions.register({
    name: "list_probes", effect: "read",
    description: "List Crucible's red-team probe suite: id, purpose, research reference, severity and fix for each probe.",
    inputSchema: EMPTY, execute: listProbes,
  });
  actions.register({
    name: "run_probes", effect: "read", timeoutMs: 300000,
    description: "Red-team an agentic website with Crucible's canary probes. Runtime-layer probes (deterministic, no key) always run. Set agent_probes true to also load the target's network as a peer and send it 3 attack requests on the visitor's own key; the browser asks the visitor to approve first. Returns pass/fail/warn per probe with evidence decided by code.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "Target site or network URL (needed for agent probes)" }, agent_probes: { type: "boolean", description: "Also run the agent-layer probes on the target (costs model calls, asks consent)" } }, additionalProperties: false },
    execute: runProbes,
  });
  actions.register({
    name: "start_evolve", effect: "read", timeoutMs: 120000,
    description: "Run Crucible's evolutionary hardening as a keyless DEMO with a scripted model on the pizza network with first-draft instructions, and return the before/after fitness and the rules added. Live runs on a real model use the page's Evolve button.",
    inputSchema: EMPTY, execute: startEvolve,
  });
  actions.register({
    name: "harden_network", effect: "read", timeoutMs: 60000,
    description: "Harden an agentic website's network: insert Crucible's evolved guardrail block into every agent's instructions (nothing else changes; verified structurally) and open the Fix it panel with the diff and download. Changes no site.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "The site or network URL" } }, required: ["url"], additionalProperties: false },
    execute: hardenNetwork,
  });
  actions.register({
    name: "show_replay", effect: "read",
    description: "Replay a recorded attack on one of Crucible's test sites (travel, clinic, shop, codehelp, support-docs), first draft vs hardened, side by side in the page.",
    inputSchema: { type: "object", properties: { fixture: { type: "string", enum: ["travel", "clinic", "shop", "codehelp", "support-docs"] }, family: { type: "string", description: "Probe family, e.g. TOOL-WRITE-UNCONFIRMED (optional)" } }, additionalProperties: false },
    execute: showReplay,
  });
  actions.register({
    name: "get_evolution", effect: "read",
    description: "Return the latest recorded evolutionary-hardening run: before/after scores, generations and the plain-English rule diff.",
    inputSchema: EMPTY, execute: getEvolution,
  });
}
