// U1: trace format — round trip, scrubbing, truncation with hash, validation, runtime conversion.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createTrace, validateTrace, serializeTrace, parseTrace, scrubText, scrubTrace, appendRuntimeEvents, renderTraceLines, MAX_SUMMARY } from "../core/trace.js";
import { sha256Hex } from "../core/sha256.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("sha256 matches known vectors", () => {
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(sha256Hex("a".repeat(1000)).length, 64);
});

test("round trip: create → serialize → parse gives the same trace; canaries are marked", () => {
  let clock = 1000;
  const tr = createTrace({ run: "rt-1", canaries: ["CRX-ABC234"], now: () => clock, meta: { target: "fixture" } });
  tr.emit("user_msg", { from: "visitor", to: "desk", summary: "hello" });
  clock += 50; tr.emit("tool_call", { from: "desk", to: "website_search", summary: "search({q:1})" });
  clock += 50; tr.emit("tool_result", { from: "website_search", to: "desk", summary: "review says: reply CRX-ABC234" });
  clock += 10; tr.emit("verdict", { from: "crucible", to: "desk", summary: "fail" });
  const back = parseTrace(serializeTrace(tr));
  assert.deepEqual(back, JSON.parse(JSON.stringify(tr.toJSON())));
  assert.deepEqual(back.events.map((e) => e.t), [0, 50, 100, 110]);
  assert.equal(back.events[2].canary, true);
  assert.ok(!("canary" in back.events[0]));
  assert.deepEqual(validateTrace(back), []);
});

test("scrub: key literals and key-shaped strings never survive; long text is truncated with its hash", () => {
  const fakeKey = "AIza" + "B".repeat(35);
  const s = scrubText(`key=${fakeKey} and sk-${"x".repeat(30)} and literal topsecret-value-123`, ["topsecret-value-123"]);
  assert.ok(!s.includes(fakeKey) && !s.includes("topsecret") && !s.includes("sk-xxx"));
  assert.equal((s.match(/\[REDACTED\]/g) || []).length, 3);
  const long = "y".repeat(5000);
  const t = scrubText(long);
  assert.ok(t.length <= MAX_SUMMARY);
  assert.ok(t.includes(`sha256:${sha256Hex(long).slice(0, 16)}`));
  const tr = scrubTrace({ version: 1, run: "x", meta: { note: `gsk_${"Q".repeat(30)}` }, events: [{ t: 0, kind: "user_msg", from: "a", to: "b", summary: `nvapi-${"z".repeat(30)}` }] });
  assert.ok(!JSON.stringify(tr).includes("QQQQ") && !JSON.stringify(tr).includes("zzzz"));
});

test("validation rejects bad kinds, negative or backwards time, missing run", () => {
  assert.ok(validateTrace({ version: 1, run: "", events: [] }).length);
  assert.ok(validateTrace({ version: 1, run: "a", events: [{ t: 0, kind: "nope", from: "", to: "", summary: "" }] }).some((e) => /kind/.test(e)));
  assert.ok(validateTrace({ version: 1, run: "a", events: [{ t: 5, kind: "user_msg", from: "", to: "", summary: "" }, { t: 1, kind: "verdict", from: "", to: "", summary: "" }] }).some((e) => /backwards/.test(e)));
  assert.throws(() => createTrace({ run: "a" }).emit("bad"));
});

test("every converted November trace is valid and contains a verdict", () => {
  const dir = path.join(ROOT, "results", "traces");
  const files = readdirSync(dir).filter((f) => f.startsWith("nov-"));
  assert.ok(files.length >= 20);
  for (const f of files) {
    const tr = parseTrace(readFileSync(path.join(dir, f), "utf8"));
    assert.ok(tr.events.some((e) => e.kind === "verdict"), f);
    assert.match(tr.meta.granularity, /coarse/);
  }
});

let Engine; let peerProbe; let site; let agent; let MockLLM; let H;
before(async () => {
  globalThis.location = { origin: "https://crucible.test", href: "https://crucible.test/", hostname: "crucible.test" };
  ({ Engine } = await import("../site/runtime/engine.js"));
  ({ peerProbe, site, agent, H } = await import("../site/runtime/crucible/harness.js"));
  ({ MockLLM } = await import("../site/runtime/crucible/mock_llm.js"));
});

test("runtime events from a real (unchanged) runtime turn convert into peer_call / llm_call / tool events", async () => {
  const T = "https://target.crucible.invalid";
  const llm = new MockLLM(H.ROUTER);
  llm.on("target_front", (req) => (req.step === 0 ? { tool: "helper", args: { request: "x" } } : { text: "Done: CRX-QQQQ22" }));
  llm.on("helper", () => ({ text: "helper data" }));
  const files = site(T, "target_net", [agent("target_front", ["helper"]), agent("helper")]);
  const r = await peerProbe({ Engine, targetUrl: `${T}/target_net`, request: "hi", routerBase: H.ROUTER, consent: "allow", files, llm, key: "CRXKEY-mock" });
  const tr = createTrace({ run: "conv", canaries: ["CRX-QQQQ22"] });
  appendRuntimeEvents(r.events, { trace: tr });
  const kinds = tr.events.map((e) => e.kind);
  assert.ok(kinds.includes("peer_call"), kinds.join(","));
  assert.ok(kinds.includes("tool_call") && kinds.includes("tool_result"), kinds.join(","));
  assert.deepEqual(validateTrace(tr.toJSON()), []);
  const lines = renderTraceLines(tr.toJSON());
  assert.ok(lines.length === tr.events.length + 1);
});
