// U0: provider adapter retry / rotation / throttling / ledger abort, against a real local HTTP fake server.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createLLM, TokenBucket, parseWait, availableProviders, LLMUnavailableError, PROVIDERS } from "../core/llm/providers.js";
import { Ledger, memoryStore, LedgerCapError, costOf } from "../core/llm/ledger.js";

let server; let base; const script = {}; const hits = {};
before(async () => {
  server = http.createServer((req, res) => {
    const id = req.url.split("/")[1];
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      hits[id] = (hits[id] || 0) + 1;
      const auth = req.headers.authorization || "";
      const step = (script[id] || [])[hits[id] - 1] || script[id]?.at(-1) || { status: 200 };
      if (step.status !== 200) {
        res.writeHead(step.status, { "content-type": "text/plain", ...(step.headers || {}) });
        return res.end(`err ${step.status}`);
      }
      const m = JSON.parse(body);
      res.writeHead(200, { "content-type": "application/json", ...(step.headers || {}) });
      res.end(JSON.stringify({ model: m.model, choices: [{ message: { content: `hi from ${id} (${auth.startsWith("Bearer ") ? "auth" : "noauth"})` }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1000, completion_tokens: 200 } }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const table = () => ({
  a: { baseUrl: `${base}/a`, keyEnv: "A_KEY", rpm: 600, daily: null, price: { in: 0, out: 0 }, model: "m-a" },
  b: { baseUrl: `${base}/b`, keyEnv: "B_KEY", rpm: 600, daily: null, price: { in: 0, out: 0 }, model: "m-b" },
  paid: { baseUrl: `${base}/paid`, keyEnv: "P_KEY", rpm: 600, daily: null, price: { in: 1000, out: 1000 }, model: "m-p" },
});
const reset = (ids) => { for (const id of ids) { delete script[id]; hits[id] = 0; } };
const msg = [{ role: "user", content: "hello" }];

test("success: key only in the Authorization header; ledger records tokens and cost, never content", async () => {
  reset(["a"]);
  const ledger = new Ledger(memoryStore());
  const llm = createLLM({ env: { A_KEY: "k-a-secret-value" }, table: table(), order: ["a"], ledger, run: "t1", sleep: async () => {} });
  const r = await llm.chat({ messages: msg, role: "probe" });
  assert.equal(r.provider, "a");
  assert.match(r.text, /hi from a \(auth\)/);
  assert.deepEqual(r.usage, { in: 1000, out: 200 });
  const row = ledger.rows[0];
  assert.equal(row.provider, "a"); assert.equal(row.in, 1000); assert.equal(row.run, "t1"); assert.equal(row.role, "probe");
  assert.ok(!JSON.stringify(ledger.rows).includes("hello") && !JSON.stringify(ledger.rows).includes("k-a-secret"));
});

test("429 with Retry-After: waits the hinted time, retries, then succeeds on the same provider", async () => {
  reset(["a"]);
  script.a = [{ status: 429, headers: { "retry-after": "7" } }, { status: 200 }];
  const waits = [];
  const llm = createLLM({ env: { A_KEY: "x".repeat(10) }, table: table(), order: ["a"], sleep: async (ms) => { waits.push(ms); } });
  const r = await llm.chat({ messages: msg });
  assert.equal(r.provider, "a"); assert.equal(r.retries, 1);
  assert.ok(waits.includes(7000), `waits ${waits}`);
});

test("429 without a header waits 30 s; after 3 retries it rotates to the next provider", async () => {
  reset(["a", "b"]);
  script.a = [{ status: 429 }];
  const waits = []; const events = [];
  const llm = createLLM({ env: { A_KEY: "x".repeat(10), B_KEY: "y".repeat(10) }, table: table(), order: ["a", "b"],
    sleep: async (ms) => { waits.push(ms); }, onEvent: (e) => events.push(e) });
  const r = await llm.chat({ messages: msg });
  assert.equal(r.provider, "b");
  assert.equal(hits.a, 4, "1 try + 3 retries");
  assert.deepEqual(waits.filter((w) => w === 30_000).length, 3);
  assert.ok(events.some((e) => e.type === "rotate" && e.provider === "a"));
});

test("401 rotates at once and the provider is not retried; missing keys are skipped silently", async () => {
  reset(["a", "b"]);
  script.a = [{ status: 401 }];
  const llm = createLLM({ env: { A_KEY: "x".repeat(10), B_KEY: "y".repeat(10) }, table: table(), order: ["paid", "a", "b"], sleep: async () => {} });
  assert.equal(llm.skipped[0].provider, "paid");
  assert.equal((await llm.chat({ messages: msg })).provider, "b");
  assert.equal((await llm.chat({ messages: msg })).provider, "b");
  assert.equal(hits.a, 1);
});

test("all providers failing → LLMUnavailableError listing every reason", async () => {
  reset(["a"]);
  script.a = [{ status: 500 }];
  const llm = createLLM({ env: { A_KEY: "x".repeat(10) }, table: table(), order: ["a", "b"], sleep: async () => {} });
  await assert.rejects(llm.chat({ messages: msg }), (e) => e instanceof LLMUnavailableError && e.reasons.length === 2);
});

test("ledger abort: a paid provider is refused before the call once spend + estimate passes the cap", async () => {
  reset(["paid", "b"]);
  const ledger = new Ledger(memoryStore(), { caps: { paid: 2.5 } });
  const llm = createLLM({ env: { P_KEY: "p".repeat(10), B_KEY: "y".repeat(10) }, table: table(), order: ["paid", "b"], ledger, sleep: async () => {} });
  // price 1000 $/M → one call of 1000 in + 200 out = $1.20
  assert.equal((await llm.chat({ messages: msg, estimateIn: 1000, estimateOut: 200 })).provider, "paid");
  assert.equal((await llm.chat({ messages: msg, estimateIn: 1000, estimateOut: 200 })).provider, "paid");
  assert.ok(Math.abs(ledger.spend("paid") - 2.4) < 1e-9);
  const before = hits.paid;
  const r = await llm.chat({ messages: msg, estimateIn: 1000, estimateOut: 200 });
  assert.equal(r.provider, "b", "rotated away from the capped provider");
  assert.equal(hits.paid, before, "the capped provider was not contacted");
  await assert.rejects(llm.chat({ messages: msg, provider: "paid", estimateIn: 1000, estimateOut: 200 }), LedgerCapError);
  assert.throws(() => ledger.check("paid", 0.2), LedgerCapError);
});

test("daily limit (rolling 24 h) rotates away", async () => {
  reset(["a", "b"]);
  const t = table(); t.a.daily = 2;
  const ledger = new Ledger(memoryStore());
  const llm = createLLM({ env: { A_KEY: "x".repeat(10), B_KEY: "y".repeat(10) }, table: t, order: ["a", "b"], ledger, sleep: async () => {} });
  const got = [];
  for (let i = 0; i < 3; i++) got.push((await llm.chat({ messages: msg })).provider);
  assert.deepEqual(got, ["a", "a", "b"]);
});

test("token bucket never exceeds 80% of RPM", async () => {
  let clock = 0; const slept = [];
  const b = new TokenBucket(10, { now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; } });
  assert.equal(b.capacity, 8);
  for (let i = 0; i < 8; i++) await b.take();
  assert.equal(slept.length, 0);
  await b.take();
  assert.ok(slept[0] >= 7400 && slept[0] <= 7600, `waited ${slept[0]} ms (60 s / 8)`);
});

test("wait parsing: seconds, HTTP date, Groq durations", () => {
  assert.equal(parseWait("12"), 12000);
  assert.equal(parseWait("2m59.5s"), 179500);
  assert.equal(parseWait("850ms"), 850);
  assert.equal(parseWait(new Date(10_000).toUTCString(), 4_000), 6000);
  assert.equal(parseWait(""), null);
});

test("provider table: free tiers cost $0, DeepSeek is the only paid official provider, xAI disabled", () => {
  for (const id of ["gemini", "groq", "nvidia", "openrouter"]) assert.equal(costOf(1e6, 1e6, PROVIDERS[id].price), 0);
  assert.ok(costOf(1e6, 0, PROVIDERS.deepseek.price) > 0);
  const a = availableProviders({ GEMINI_API_KEY: "g".repeat(20), XAI_API_KEY: "x".repeat(20) });
  assert.equal(a.gemini.ok, true); assert.equal(a.xai.ok, false); assert.equal(a.groq.ok, false);
  assert.ok(!JSON.stringify(a).includes("g".repeat(20)));
});
