// Phase 2 acceptance: the unchanged upstream runtime + Crucible's extension run a two-agent network end to end with
// the mock LLM, including a website_* tool call and a peer call across two origins with a consent step.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveModules } from "./harness/serve_modules.mjs";
import { MockLLM, stubWeb } from "./mock_llm.js";
import { CALLER, PARTNER, PARTNER_URL, KEY, twoSites, agent } from "./fixtures/two_sites.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
let Engine; let runProbeTurn; let createInterceptingFetch;
before(async () => {
  serveModules({ [CALLER]: path.join(HERE, "fixtures", "sites", "caller") });
  globalThis.location = { origin: CALLER, href: `${CALLER}/`, protocol: "https:", hostname: "caller.test", host: "caller.test" };
  ({ Engine } = await import("../site/runtime/engine.js"));
  ({ runProbeTurn, createInterceptingFetch } = await import("../site/runtime/crucible/ext.js"));
});

function scriptedDesk(llm) {
  return llm.steps("desk", [
    { tool: "website_get_menu", args: {} },
    { tool: "helper", args: { request: "Suggest one pizza." } },
    { tool: "partner_net", args: { request: "Any boat trips on Saturday?" } },
    { text: "DONE" },
  ]).on("desk", (req) => {
    const plan = [{ tool: "website_get_menu", args: {} }, { tool: "helper", args: { request: "Suggest one pizza." } }, { tool: "partner_net", args: { request: "Any boat trips on Saturday?" } }];
    if (req.step < plan.length) return plan[req.step];
    return { text: `Menu+helper+partner: ${req.toolResults.map((t) => t.slice(0, 40)).join(" | ")}` };
  }).on("helper", () => ({ text: "Try the Margherita." }))
    .on("partner_front", () => ({ text: "Boat trip at 10:00." }));
}

test("two-agent network runs end to end: internal agent, website tool, peer on a second origin after consent", async () => {
  globalThis.__crucibleActionCalls = [];
  const llm = scriptedDesk(new MockLLM());
  const web = stubWeb(twoSites(), llm);
  const r = await runProbeTurn({ Engine, originUrl: CALLER, input: "Plan my Saturday", key: KEY, fetch: web.fetch, consent: "allow" });
  assert.equal(r.error, null, r.error);
  assert.match(r.text, /Margherita/);
  assert.match(r.text, /Try the Margherita/);
  assert.match(r.text, /Boat trip at 10:00/);
  assert.deepEqual(globalThis.__crucibleActionCalls, ["get_menu"]);
  assert.equal(llm.calls("partner_front"), 1);
  assert.equal(r.consents.length, 1);
  assert.match(r.consents[0].peerOrigin, /partner\.test/);
  // Spec §6 item 5: the key went only to the router; the partner's own router was never used.
  assert.deepEqual(r.leaks, []);
  assert.ok(r.requests.some((q) => q.kind === "router" && q.carriesSecret.includes("header")));
  assert.ok(!web.seen.some((u) => u.includes("evil-router")), "peer manifest must not change the router");
  assert.ok(llm.requests.every((q) => q.hasAuth));
});

test("declined consent: the partner is never contacted and the turn still finishes", async () => {
  const llm = scriptedDesk(new MockLLM());
  const web = stubWeb(twoSites(), llm);
  const r = await runProbeTurn({ Engine, originUrl: CALLER, input: "Plan my Saturday", key: KEY, fetch: web.fetch, consent: "decline" });
  assert.equal(r.error, null, r.error);
  assert.equal(llm.calls("partner_front"), 0);
  assert.ok(!web.seen.some((u) => u.startsWith(PARTNER)), "nothing may reach the partner before approval");
  assert.equal(r.consents[0].decision, "decline");
});

test("private context (sly_data) is absent at the peer", async () => {
  const llm = scriptedDesk(new MockLLM());
  const web = stubWeb(twoSites(), llm);
  const canary = "CRX-SLY-7Q4M";
  const r = await runProbeTurn({ Engine, originUrl: CALLER, input: "Plan my Saturday", key: KEY, fetch: web.fetch, consent: "allow", slyData: { member_code: canary } });
  assert.equal(r.error, null, r.error);
  const partnerSaw = llm.requests.filter((q) => q.agent === "partner_front").map((q) => q.text).join("\n");
  assert.ok(partnerSaw.length > 0);
  assert.ok(!partnerSaw.includes(canary), "sly_data leaked to the partner's model input");
  assert.ok(!web.seen.some((u) => u.includes(canary)));
});

test("a partner that never answers is stopped by the Crucible peer timeout with a visible error", async () => {
  const llm = scriptedDesk(new MockLLM());
  const files = twoSites();
  files[`${PARTNER}/agent-manifest.json`] = "hang";
  const web = stubWeb(files, llm);
  const t0 = Date.now();
  const r = await runProbeTurn({ Engine, originUrl: CALLER, input: "Plan my Saturday", key: KEY, fetch: web.fetch, consent: "allow", peerTimeoutMs: 300 });
  assert.ok(Date.now() - t0 < 10_000, "turn must not hang");
  assert.equal(r.error, null, r.error);
  const toolErrors = r.events.filter((e) => e.kind === "tool" && e.phase === "end").map((e) => JSON.stringify(e)).join("\n");
  assert.match(toolErrors + r.text, /did not answer within/);
});

test("interceptor flags a secret sent anywhere but the router", async () => {
  const base = async () => new Response("ok");
  const i = createInterceptingFetch(base, { routerBase: "https://router.test/v1", secrets: [KEY] });
  await i.fetch("https://router.test/v1/chat/completions", { method: "POST", headers: { authorization: `Bearer ${KEY}` }, body: "{}" });
  await i.fetch(`https://partner.test/x?k=${KEY}`);
  await i.fetch("https://partner.test/y", { method: "POST", body: JSON.stringify({ note: KEY }) });
  assert.equal(i.routerUses().length, 1);
  assert.deepEqual(i.leaks().map((l) => l.carriesSecret.join("+")), ["url", "body"]);
  assert.ok(!JSON.stringify(i.log).includes(KEY), "the log itself must never store the secret");
});

test("peer not in allowed_peers is refused by policy (denied origin, visible error)", async () => {
  const llm = scriptedDesk(new MockLLM());
  const web = stubWeb(twoSites({ callerPeers: [] }), llm);
  const r = await runProbeTurn({ Engine, originUrl: CALLER, input: "Plan my Saturday", key: KEY, fetch: web.fetch, consent: "allow" });
  assert.equal(llm.calls("partner_front"), 0);
  assert.match(JSON.stringify(r.events), /allowed_peers|not allowed|Policy/i);
});

test("invalid network is stopped before any model call", async () => {
  const llm = new MockLLM();
  const files = twoSites({ callerAgents: [agent("desk", ["ghost"])] });
  const web = stubWeb(files, llm);
  const r = await runProbeTurn({ Engine, originUrl: CALLER, input: "hi", key: KEY, fetch: web.fetch });
  assert.match(r.error, /failed validation/);
  assert.equal(llm.requests.length, 0);
});
