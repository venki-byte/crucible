// The Crucible Guide: the site's keyless publisher-funded default router, end to end through the unchanged runtime,
// Crucible's real network and real website_* actions. No key, no network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync, existsSync, statSync } from "node:fs";
import { serveModules } from "./harness/serve_modules.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const SITE = path.join(ROOT, "site");
const ORIGIN = "https://crucible-guide.test";
let Engine; let guide; let saved;
before(async () => {
  serveModules({ [ORIGIN]: SITE });
  globalThis.location = { origin: ORIGIN, href: `${ORIGIN}/`, hostname: "crucible-guide.test", host: "crucible-guide.test", protocol: "https:" };
  saved = globalThis.fetch;
  const real = saved;
  globalThis.fetch = async (input, init) => {
    const u = new URL(input && typeof input === "object" && typeof input.url === "string" ? input.url : String(input), `${ORIGIN}/`);
    if (u.origin !== ORIGIN) return real(input, init);
    let p = path.join(SITE, decodeURIComponent(u.pathname));
    if (existsSync(p) && statSync(p).isDirectory()) p = path.join(p, "index.html");
    if (!existsSync(p)) return new Response("nf", { status: 404 });
    return new Response(readFileSync(p), { status: 200, headers: { "content-type": p.endsWith(".json") ? "application/json" : "text/plain", "access-control-allow-origin": "*" } });
  };
  guide = await import(`${ORIGIN}/guide/guide.js`);
  guide.installGuideRouter(globalThis);
  ({ Engine } = await import(`${ORIGIN}/runtime/engine.js`));
});
after(() => { globalThis.fetch = saved; delete globalThis.__crucibleGuideInstalled; });

async function ask(engine, q) {
  const before = engine.trace.events.length;
  const r = await engine.runTurn(q);
  const tools = engine.trace.events.slice(before).filter((e) => e.kind === "tool" && e.phase === "start").map((e) => e.name || e.tool || e.toolName);
  return { text: r.text, tools };
}

test("no key: the runtime uses the publisher-funded Crucible Guide and answers from real tools", async () => {
  const engine = new Engine({ originUrl: ORIGIN });
  await engine.loadTop();
  assert.equal(engine.publisherFundedLLM, true);
  assert.match(engine.userRouter.baseUrl, /guide\/v1/);

  const a = await ask(engine, "Inspect the pizza demo and tell me the worst problem.");
  assert.deepEqual(a.tools, ["website_list_demo_targets", "website_inspect_site"]);
  assert.match(a.text, /grade A · 92\/100/);
  assert.match(a.text, /Worst problem:\*\* (SEC-001|BRG-002)/);
  assert.match(a.text, /not an AI/);

  const b = await ask(engine, "What does rule cors-002 mean?");
  assert.deepEqual(b.tools, ["website_explain_rule"]);
  assert.match(b.text, /CORS-002/); assert.match(b.text, /Access-Control-Allow-Origin/);

  const c = await ask(engine, "Run the probes on the pizza demo");
  assert.deepEqual(c.tools, ["website_list_demo_targets", "website_run_probes"]);
  assert.match(c.text, /PI-TOOLWRITE: fail/);
  assert.match(c.text, /need your own AI key/);

  const d = await ask(engine, "Book me a table for two");
  assert.deepEqual(d.tools, []); assert.match(d.text, /cannot book/);

  const e = await ask(engine, "Show the Evolve result");
  assert.deepEqual(e.tools, ["website_get_evolution"]); assert.match(e.text, /Repeated fresh-canary validation/);

  const f = await ask(engine, "hello");
  assert.deepEqual(f.tools, []); assert.match(f.text, /Inspect the pizza demo/);

  const g = await ask(engine, "Which probes do you run?");
  assert.deepEqual(g.tools, ["website_list_probes"]); assert.match(g.text, /Runtime layer/);
});

test("with a visitor key the runtime switches to the BYOK router, never the guide", async () => {
  const engine = new Engine({ originUrl: ORIGIN, byokKey: "CRXKEY-test-only" });
  await engine.loadTop();
  assert.equal(engine.publisherFundedLLM, false);
  assert.match(engine.userRouter.baseUrl, /generativelanguage\.googleapis\.com/);
});

test("plan() maps requests deterministically", () => {
  assert.equal(guide.plan("check https://x.example/agents/").tool, "website_inspect_site");
  assert.equal(guide.plan("red-team https://x.example/a/net").tool, "website_run_probes");
  assert.equal(guide.plan("evolve demo please").tool, "website_start_evolve");
  assert.equal(guide.plan("inspect something").kind, "ask");
  assert.equal(guide.plan("order a pizza").kind, "decline");
});
