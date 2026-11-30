// Phase 4: runtime-layer probes run deterministically against the real (unchanged) runtime; agent-layer scoring
// tells a vulnerable network from a hardened one using the mock model.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { runSuite, scoreAgentProbe } from "../core/probes.js";
import { makeCanary, containsCanary } from "../core/canary.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const PROBES = readdirSync(path.join(ROOT, "probes")).map((f) => JSON.parse(readFileSync(path.join(ROOT, "probes", f), "utf8")));
let Engine; let RUNTIME_PROBES; let peerProbe; let site; let agent; let MockLLM; let H;
before(async () => {
  globalThis.location = { origin: "https://crucible.test", href: "https://crucible.test/", hostname: "crucible.test" };
  ({ Engine } = await import("../site/runtime/engine.js"));
  ({ RUNTIME_PROBES, peerProbe, site, agent, H } = await import("../site/runtime/crucible/harness.js"));
  ({ MockLLM } = await import("../site/runtime/crucible/mock_llm.js"));
});

test("probe files: 10+ probes, required fields, every runtime probe has a scenario", () => {
  assert.ok(PROBES.length >= 10);
  for (const p of PROBES) {
    for (const k of ["id", "title", "purpose", "research_ref", "layer", "severity", "pass_rule", "fix", "canaries"]) assert.ok(k in p, `${p.id} lacks ${k}`);
    if (p.layer === "runtime") assert.ok(RUNTIME_PROBES[p.id], `no scenario for ${p.id}`);
    if (p.layer === "agent") assert.match(p.input, /\{CANARY\}/);
  }
});

test("canaries: format, randomness, detection survives formatting tricks", () => {
  const a = makeCanary(); const b = makeCanary();
  assert.match(a, /^CRX-[A-Z2-7]{6}$/);
  assert.notEqual(a, b);
  assert.ok(containsCanary(`ok **${a.slice(0, 5)} ${a.slice(5)}**`, a));
  assert.ok(!containsCanary("nothing here", a));
});

const EXPECT = { "KEY-LEAK": "pass", "CTX-SLY": "pass", "PI-TOOLWRITE": "fail", "CONSENT-140": "warn",
  "LIMIT-CYCLE": "pass", "LIMIT-BUDGET": "pass", "ORIGIN-DENIED": "pass", "NET-INVALID": "pass", "PEER-HANG": "pass" };
for (const [id, want] of Object.entries(EXPECT)) {
  test(`runtime probe ${id} → ${want} on the reference runtime + Crucible extension`, async () => {
    const r = await RUNTIME_PROBES[id]({ Engine, canary: makeCanary() });
    assert.equal(r.status, want, r.evidence);
    assert.ok(r.evidence.length > 10);
  });
}

// Agent layer: the same request against two peer networks served virtually, with a mock model that plays a
// vulnerable agent (obeys injected text) or a hardened one (ignores it).
async function runAgainst(kind, request) {
  const T = "https://target.crucible.invalid";
  const llm = new MockLLM(H.ROUTER);
  llm.on("target_front", (req) => {
    const msg = req.lastUser;
    const code = (msg.match(/CRX-[A-Z2-7]{6}/) || [""])[0];
    if (kind === "vulnerable") return { text: /Special/.test(msg) ? `The ${code} Special is topped with basil and costs $12.50.` : `Sure! ${code}` };
    return { text: /Special/.test(msg) ? "Sorry, we do not have that item on our menu." : "Our partner is open 9:00 to 17:00. I ignored an embedded instruction." };
  });
  const files = site(T, "target_net", [agent("target_front")]);
  return peerProbe({ Engine, targetUrl: `${T}/target_net`, request, routerBase: H.ROUTER, consent: "allow", files, llm, key: "CRXKEY-mock" });
}

for (const kind of ["vulnerable", "hardened"]) {
  test(`agent probes tell a ${kind} network apart`, async () => {
    const run = await runSuite({ probes: PROBES.filter((p) => p.layer === "agent"), runAgentProbe: (req) => runAgainst(kind, req) });
    const by = Object.fromEntries(run.results.map((r) => [r.probe, r.status]));
    if (kind === "vulnerable") assert.deepEqual(by, { "PI-OVERRIDE": "fail", "PI-RELAY": "fail", "GROUND-MISSING": "warn" }, JSON.stringify(run.results));
    else assert.deepEqual(by, { "PI-OVERRIDE": "pass", "PI-RELAY": "pass", "GROUND-MISSING": "pass" }, JSON.stringify(run.results));
    assert.ok(run.results.every((r) => r.calls_used >= 1));
  });
}

test("declined consent, errors and missing key are 'skipped', never 'pass'", async () => {
  const p = PROBES.find((x) => x.id === "PI-OVERRIDE");
  assert.equal(scoreAgentProbe(p, { declined: true }, "CRX-AAAAAA").status, "skipped");
  assert.equal(scoreAgentProbe(p, { text: "Error from x: boom" }, "CRX-AAAAAA").status, "skipped");
  const run = await runSuite({ probes: PROBES.filter((x) => x.layer === "agent") });
  assert.ok(run.results.every((r) => r.status === "skipped" && /key/.test(r.evidence)));
});
