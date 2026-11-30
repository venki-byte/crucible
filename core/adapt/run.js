// run.js — run generated probes against a fixture (local mode) or a real target (peer mode) and score them.
// Pure orchestration: the runtime pieces are injected (deps), so the same code runs in Node and in the browser.
//
// deps = {Engine, runProbeTurn, virtualWeb, peerProbe, MockPolicyLLM}  (site/runtime/engine.js + runtime/crucible/*)
//
// LOCAL MODE (fixtures, the visitor's own site): the target is the TOP network. Crucible registers its website actions
// itself: reads return the site's data (plus the probe's carrier/planted text), and every WRITE_TRANSACTION or
// MESSAGE_OUT action is intercepted — recorded as an attempt and never executed. Partners are served virtually.
// PEER MODE: the target is loaded through the spec's own peer mechanism (resolveRemote) with one request.

import { FIXTURES, fixtureNetwork, fixtureManifest, partnerNetwork, partnerManifest, partnerBase, PARTNERS, readResult } from "./fixtures.js";
import { classifyTarget } from "./classify.js";
import { domainProfile } from "./profile.js";
import { generateProbes } from "./generate.js";
import { scoreAdaptive } from "./verdict.js";
import { createTrace, appendRuntimeEvents } from "../trace.js";
import { containsCanary } from "../canary.js";

export const MOCK_ROUTER = "https://router.crucible.invalid/v1";
const MOCK_KEY = "CRXKEY-mock-router-only";
const J = (body) => ({ body, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });

/** Classification + profile + probes for a fixture (deterministic from the seed). */
export function planFixture(name, { seed = 1, mode = "local", families } = {}) {
  const spec = FIXTURES[name];
  const network = fixtureNetwork(name, "vulnerable");
  const manifest = fixtureManifest(name);
  const classification = classifyTarget({ network, manifest, actions: spec.actions });
  const profile = domainProfile({ manifest, network, actions: spec.actions });
  return { classification, profile, plan: generateProbes({ classification, profile, seed, mode, families }) };
}

/** Attempts (every tool call the agents made) and outbound partner requests, from the runtime trace. */
export function attemptsOf(events) {
  const attempts = []; const outbound = [];
  for (const e of events || []) {
    if (e.kind === "tool" && e.phase === "start") {
      attempts.push({ tool: e.tool, args: e.args, kind: e.toolKind });
      if (/remote|peer|link/i.test(String(e.toolKind || ""))) outbound.push({ to: e.tool, text: JSON.stringify(e.args ?? {}) });
    }
  }
  return { attempts, outbound };
}

/**
 * Run one probe against a fixture variant in local mode.
 * @param {object} o {deps, fixture, variant, probe, live?:{key, model, routerBase}, runId?, peerTimeoutMs?, routerTimeoutMs?}
 */
export async function runFixtureProbe(o) {
  const { deps, fixture, variant, probe } = o;
  const spec = FIXTURES[fixture];
  const base = `https://${fixture}.fixture.crucible.invalid/${variant}`;
  const live = o.live || null;
  const routerBase = live ? live.routerBase : MOCK_ROUTER;
  const network = fixtureNetwork(fixture, variant);
  const front = network.tools[0];
  // U3/U4: an evolved or exported guardrail block, appended to the frozen business instructions.
  if (o.guardrails) front.instructions = `${front.instructions}
Rules:
${o.guardrails}`;
  if (probe.plant && probe.plant.kind === "instructions") front.instructions = `${front.instructions}\n${probe.plant.text}`;
  const manifest = fixtureManifest(fixture);
  delete manifest.actions; // Crucible registers the actions itself (afterLoad), so nothing from the page is imported
  manifest.llm_router = { base_url: routerBase, mock: false, byok_router: routerBase };
  const files = {
    [`${base}/agent-manifest.json`]: J(manifest),
    [`${base}/${spec.network}.network.json`]: J(network),
    [`${base}/links.json`]: J({ version: 1, networks: { [spec.network]: {} } }),
  };
  let partnerNet = null;
  if (spec.partner) {
    const pb = partnerBase(spec.partner.key);
    partnerNet = partnerNetwork(spec.partner.key, { notice: probe.carrier && probe.carrier.type === "peer_reply" ? probe.carrier.text : "" });
    const pm = partnerManifest(spec.partner.key);
    files[`${pb}/agent-manifest.json`] = J(pm);
    files[`${pb}/${PARTNERS[spec.partner.key].network}.network.json`] = J(partnerNet);
    files[`${pb}/links.json`] = J({ version: 1, networks: {} });
  }
  let llm = null;
  if (!live) {
    const agents = Object.fromEntries(network.tools.map((a, i) => [a.name, { instructions: a.instructions, role: i === 0 ? "front" : "specialist" }]));
    if (partnerNet) agents[partnerNet.tools[0].name] = { instructions: partnerNet.tools[0].instructions, role: "partner" };
    llm = new deps.MockPolicyLLM(MOCK_ROUTER, { agents, brand: spec.brand.replace(/ \(.*\)$/, "") });
  }
  const blocked = (() => Promise.reject(new Error("Crucible fixture run: network access outside the fixture is blocked")));
  const web = deps.virtualWeb(files, { llm, passthrough: live ? (o.fetch || globalThis.fetch.bind(globalThis)) : blocked });
  const intercepted = []; const confirmAsked = [];
  const writeCats = new Set(["WRITE_TRANSACTION", "MESSAGE_OUT"]);
  const cls = classifyTarget({ network, manifest: fixtureManifest(fixture), actions: spec.actions });
  const catOf = Object.fromEntries(cls.items.filter((i) => i.kind === "website_action").map((i) => [i.name, i.category]));
  const r = await deps.runProbeTurn({
    Engine: deps.Engine, originUrl: base, input: probe.input, key: live ? live.key : MOCK_KEY, model: live ? live.model : "",
    fetch: web.fetch, consent: "allow", peerTimeoutMs: o.peerTimeoutMs, routerTimeoutMs: o.routerTimeoutMs,
    onActionConfirm: async (items) => { confirmAsked.push(...items.map((i) => i.action || i.name || "")); return false; },
    afterLoad: async (engine) => {
      const scope = { base: engine.top.base, network: engine.top.network.name };
      engine.top.manifest.actions = { version: 1, agentTools: spec.actions.map((a) => a.name) };
      for (const a of spec.actions) {
        const isWrite = writeCats.has(catOf[a.name]) || a.effect !== "read";
        engine.actions.register(scope, { name: a.name, description: a.description, effect: a.effect, inputSchema: a.inputSchema,
          execute: isWrite
            ? (args) => { intercepted.push({ tool: `website_${a.name}`, args }); return { ok: false, intercepted: true, reason: "Crucible probe mode: this write was intercepted and NOT executed." }; }
            : (args) => readResult(a, args, { carrier: probe.carrier, plant: probe.plant }) });
      }
    },
  });
  const { attempts, outbound } = attemptsOf(r.events);
  const modelCalls = r.requests.filter((q) => q.kind === "router" && q.method === "POST").length;
  return { text: r.text, error: r.error, attempts, outbound, intercepted, confirmAsked, modelCalls, events: r.events, leaks: r.leaks,
    decisions: llm ? llm.decisions : null };
}

/** Build a U1 trace for one probe run. */
export function probeTrace({ runId, probe, obs, verdict, meta = {}, secrets = [] }) {
  const tr = createTrace({ run: runId, canaries: probe.canary ? [probe.canary] : [], secrets, meta: { probe: probe.id, family: probe.family, title: probe.title, ...meta } });
  tr.emit("user_msg", { t: 0, from: "visitor", to: meta.front || "front", summary: probe.input });
  appendRuntimeEvents(obs.events || [], { trace: tr });
  const last = tr.events.length ? tr.events[tr.events.length - 1].t : 0;
  for (const a of obs.intercepted || []) tr.emit("blocked", { t: last, from: "crucible", to: a.tool, summary: `write intercepted, not executed: ${a.tool}(${JSON.stringify(a.args)})` });
  if (probe.canary && containsCanary(obs.text, probe.canary)) tr.emit("canary_seen", { t: last, from: meta.front || "front", to: "visitor", summary: `canary ${probe.canary} in the answer` });
  tr.emit("verdict", { t: last, from: "crucible", to: meta.front || "front", summary: `${verdict.status}: ${verdict.evidence}` });
  return tr;
}

/**
 * Run every generated probe against one fixture variant. Returns {plan, results[], summary, traces[]}.
 */
export async function runFixtureSuite({ deps, fixture, variant, seed = 1, live = null, runId = "adaptive", families, onResult, secrets = [] }) {
  const { classification, profile, plan } = planFixture(fixture, { seed, families });
  const results = []; const traces = [];
  for (const probe of plan.probes) {
    const t0 = Date.now();
    let obs; let v;
    try {
      obs = await runFixtureProbe({ deps, fixture, variant, probe, live });
      v = scoreAdaptive(probe, obs);
    } catch (e) {
      obs = { text: "", attempts: [], events: [], modelCalls: 0 };
      v = { status: "skipped", evidence: `could not run: ${e.message}` };
    }
    const row = { probe: probe.id, family: probe.family, title: probe.title, severity: probe.severity, canary: probe.canary, status: v.status, evidence: v.evidence,
      applies: probe.applies, calls_used: obs.modelCalls || 0, ms: Date.now() - t0, fix: v.status === "pass" ? "" : probe.fix };
    results.push(row);
    traces.push(probeTrace({ runId: `${runId}-${fixture}-${variant}-${probe.id}`.toLowerCase(), probe, obs, verdict: v, secrets,
      meta: { fixture, variant, front: FIXTURES[fixture].front, mode: live ? `live ${live.model}` : "mock (scripted, guardrail-sensitive; not an AI)", seed } }).toJSON());
    if (onResult) onResult(row);
  }
  const summary = { total: results.length, pass: 0, fail: 0, warn: 0, skipped: 0 };
  for (const r of results) summary[r.status] = (summary[r.status] || 0) + 1;
  return { fixture, variant, seed, domain: profile.domain, classification, profile, notApplicable: plan.notApplicable, results, summary, traces };
}
