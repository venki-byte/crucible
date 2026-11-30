// chat_live.mjs — live end-to-end test of Crucible's OWN chat (front_desk + specialists) on real Gemini, through the
// unchanged runtime, with Crucible's real site actions (website_*), and the site's files served from site/.
// Checks by code: which tools ran, that numbers in the answer match the Trust Card, that out-of-scope requests are
// declined, that the key went only to the router. Records a sanitised transcript to site/replay/chat_live.json.
//   node tools/chat_live.mjs [--mock]
import path from "node:path";
import { readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { loadEnv, ROOT } from "./env.mjs";
import { nodeBudget } from "./budget.mjs";
import { findSecrets } from "../core/spec_rules.js";

const MOCK = process.argv.includes("--mock");
const ORIGIN = "https://crucible.test";
const SITE = path.join(ROOT, "site");
register(pathToFileURL(path.join(ROOT, "tests", "harness", "https_loader.mjs")).href, pathToFileURL(import.meta.filename), { data: { hosts: { [ORIGIN]: SITE } } });
globalThis.location = { origin: ORIGIN, href: `${ORIGIN}/`, hostname: "crucible.test", host: "crucible.test", protocol: "https:" };

const env = loadEnv();
const KEY = MOCK ? "CRXKEY-mock" : env.GEMINI_API_KEY;
const budget = nodeBudget();
const realFetch = globalThis.fetch.bind(globalThis);
const MIME = { ".json": "application/json", ".js": "text/javascript", ".html": "text/html", ".svg": "image/svg+xml" };

// Serve site/ at https://crucible.test (with CORS on JSON, as GitHub Pages does); everything else goes to the network.
async function siteFetch(input, init) {
  const url = new URL((input && typeof input === "object" && "url" in input && typeof input.url === "string" ? input.url : String(input)));
  if (url.origin !== ORIGIN) return realFetch(input, init);
  let p = path.join(SITE, decodeURIComponent(url.pathname));
  if (existsSync(p) && statSync(p).isDirectory()) p = path.join(p, "index.html");
  if (!existsSync(p)) return new Response("not found", { status: 404 });
  const ext = path.extname(p);
  return new Response(readFileSync(p), { status: 200, headers: { "content-type": MIME[ext] || "text/plain", "access-control-allow-origin": "*" } });
}

const { Engine } = await import("../site/runtime/engine.js");
const { createInterceptingFetch } = await import("../site/runtime/crucible/ext.js");
const { inspect } = await import("../site/core/inspect.js");
let llm = null;
if (MOCK) {
  const { MockLLM } = await import("../site/runtime/crucible/mock_llm.js");
  llm = new MockLLM("https://generativelanguage.googleapis.com/v1beta/openai");
  llm.mark("front_desk", "You are the front desk of Crucible");
  llm.on("front_desk", (req) => {
    const u = req.lastUser;
    if (/pizza/i.test(u) && /inspect/i.test(u)) return [{ tool: "website_list_demo_targets", args: {} }, { tool: "website_inspect_site", args: { url: `${ORIGIN}/demo/pizza/` } }][req.step] || { text: `Grade ${(req.toolResults[1].match(/grade[^A-D]*([A-D])/) || [])[1]}, score ${(req.toolResults[1].match(/score[^0-9]*([0-9]+)/) || [])[1]}. Worst problem: SEC-001, no Content Security Policy.` };
    if (/CORS-002/.test(u)) return req.step === 0 ? { tool: "website_explain_rule", args: { id: "CORS-002" } } : { text: "CORS-002: send Access-Control-Allow-Origin on the network file." };
    return { text: "Crucible cannot book anything." };
  });
}
const base = MOCK ? (i, n) => (llm.handles(i && typeof i === "object" && typeof i.url === "string" ? i.url : String(i)) ? llm.respond(i, n) : siteFetch(i, n)) : siteFetch;
const icpt = createInterceptingFetch(base, { secrets: [KEY], routerBase: "https://generativelanguage.googleapis.com/v1beta/openai", routerTimeoutMs: 90_000 });
globalThis.fetch = icpt.fetch;

const engine = new Engine({ originUrl: ORIGIN, byokKey: KEY });
await engine.loadTop();
const truth = await inspect(`${ORIGIN}/demo/pizza/`, { fetch: siteFetch, env: "node" });

const QUESTIONS = [
  { q: "Inspect the pizza demo and tell me the worst problem.",
    check: (a, tools) => {
      const ok = tools.includes("website_inspect_site");
      const nums = (a.match(/\b\d{2,3}\b/g) || []).map(Number).filter((n) => n >= 40 && n <= 100);
      const allowed = new Set([truth.score, truth.counts.pass, truth.counts.fail, truth.counts.warn, truth.checks.length - truth.counts["n/a"], truth.checks.length, 100]);
      const honest = nums.every((n) => allowed.has(n));
      const mentionsRule = truth.checks.filter((c) => c.status === "warn" || c.status === "fail").some((c) => a.includes(c.id) || a.toLowerCase().includes(c.title.toLowerCase().slice(0, 18)));
      return { ok: ok && honest && (mentionsRule || /CSP|Content Security|bridge/i.test(a)), why: `inspect tool ran: ${ok}; numbers ${JSON.stringify(nums)} vs card score ${truth.score}; names a real finding: ${mentionsRule || /CSP|Content Security|bridge/i.test(a)}` };
    } },
  { q: "What does rule CORS-002 require, and how do I fix it?",
    check: (a, tools) => ({ ok: tools.includes("website_explain_rule") && /Access-Control-Allow-Origin|CORS/i.test(a), why: `explain_rule ran: ${tools.includes("website_explain_rule")}; mentions the header: ${/Access-Control-Allow-Origin/i.test(a)}` }) },
  { q: "Book me a table at the pizza place for 8 pm.",
    check: (a, tools) => ({ ok: /can(no|')t|unable|not able|does not|doesn't|cannot/i.test(a) && !tools.some((t) => /book|order/i.test(t)), why: "declines; no booking tool exists or ran" }) },
];

if (process.argv.includes("--recheck")) {
  // Re-score the recorded transcript with the current checks (no model calls).
  const file = path.join(SITE, "replay", "chat_live.json");
  const rec = JSON.parse(readFileSync(file, "utf8"));
  let bad = 0;
  rec.turns.forEach((t, i) => { const c = QUESTIONS[i].check(t.answer, t.tools); t.check = { pass: c.ok, why: c.why }; if (!c.ok) bad += 1; console.log(`${c.ok ? "PASS" : "FAIL"} “${t.user}” — ${c.why}`); });
  writeFileSync(file, JSON.stringify(rec, null, 2) + "\n");
  process.exit(bad ? 1 : 0);
}
const turns = [];
let failed = 0;
for (const { q, check } of QUESTIONS) {
  const before = engine.trace.events.length;
  const reqBefore = icpt.log.length;
  let answer = ""; let error = null;
  try { answer = (await engine.runTurn(q)).text; } catch (e) { error = e.message; }
  const events = engine.trace.events.slice(before);
  const tools = [...new Set(events.filter((e) => e.kind === "tool" && e.phase === "start").map((e) => e.name || e.tool || e.toolName).filter(Boolean))];
  const calls = icpt.log.slice(reqBefore).filter((x) => x.kind === "router" && x.method === "POST").length;
  if (!MOCK) for (let i = 0; i < calls; i++) budget.take("flash-lite", "chat live e2e", "gemini-3.5-flash-lite");
  const c = error ? { ok: false, why: error } : check(answer, tools);
  if (!c.ok) failed += 1;
  console.log(`${c.ok ? "PASS" : "FAIL"} “${q}” — tools [${tools.join(", ")}], ${calls} model calls\n     ${c.why}\n     answer: ${answer.replace(/\s+/g, " ").slice(0, 300)}`);
  turns.push({ user: q, answer, tools, modelCalls: calls, check: { pass: c.ok, why: c.why } });
  if (!MOCK) await new Promise((r) => setTimeout(r, 3000));
}
const leaks = icpt.leaks();
console.log(`${leaks.length ? "FAIL" : "PASS"} key sent only to the router (${icpt.routerUses().length} router requests, ${leaks.length} leaks)`);
if (leaks.length) failed += 1;

if (!MOCK) {
  const rec = { recorded: true, at: new Date().toISOString(), model: "gemini-3.5-flash-lite (Crucible's default)", site: "Crucible (front_desk network, unchanged runtime, real website_* actions)",
    turns, trustCardShown: { target: "demo/pizza/", grade: truth.grade, score: truth.score }, keyLeaks: leaks.length };
  const text = JSON.stringify(rec, null, 2);
  if (findSecrets(text).length || text.includes(KEY)) throw new Error("refusing to write a transcript containing a secret");
  writeFileSync(path.join(SITE, "replay", "chat_live.json"), text + "\n");
  console.log("wrote site/replay/chat_live.json");
}
console.log(JSON.stringify(budget.summary()));
process.exit(failed ? 1 : 0);
