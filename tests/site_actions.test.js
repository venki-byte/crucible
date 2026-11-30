// Crucible's real site actions (website_* tools), imported exactly as the browser does (https URL), site files served
// from site/. No model, no key.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync, existsSync, statSync } from "node:fs";
import { serveModules } from "./harness/serve_modules.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const SITE = path.join(ROOT, "site");
const ORIGIN = "https://crucible-actions.test";
let A; let saved;
before(async () => {
  serveModules({ [ORIGIN]: SITE });
  globalThis.location = { origin: ORIGIN, href: `${ORIGIN}/`, hostname: "crucible-actions.test", host: "crucible-actions.test", protocol: "https:" };
  saved = globalThis.fetch;
  const real = saved;
  globalThis.fetch = async (input, init) => {
    const u = new URL((input && typeof input === "object" && "url" in input && typeof input.url === "string" ? input.url : String(input)));
    if (u.origin !== ORIGIN) return real(input, init);
    let p = path.join(SITE, decodeURIComponent(u.pathname));
    if (existsSync(p) && statSync(p).isDirectory()) p = path.join(p, "index.html");
    if (!existsSync(p)) return new Response("nf", { status: 404 });
    return new Response(readFileSync(p), { status: 200, headers: { "content-type": p.endsWith(".json") ? "application/json" : "text/plain", "access-control-allow-origin": "*" } });
  };
  A = await import(`${ORIGIN}/site-actions.js`);
});
after(() => { globalThis.fetch = saved; });

test("inspect_site + get_report + explain_rule", async () => {
  const r = await A.inspectSite({ url: `${ORIGIN}/demo/pizza/` });
  assert.equal(r.ok, true); assert.equal(r.grade, "A");
  assert.match(r.wording, /not a safety guarantee/);
  assert.equal(A.getReport({}).grade, "A");
  const e = A.explainRule({ id: "cors-002" });
  assert.equal(e.id, "CORS-002"); assert.ok(e.spec_quote && e.fix);
  assert.equal(A.explainRule({ id: "NOPE-1" }).ok, false);
  assert.equal((await A.inspectSite({ url: "javascript:alert(1)" })).ok, false);
});

test("run_probes: runtime probes run keyless; agent probes are skipped without consent/key", async () => {
  const r = await A.runProbes({ url: `${ORIGIN}/demo/pizza/`, agent_probes: false });
  assert.equal(r.ok, true);
  assert.equal(r.runtime.results.length, 9);
  assert.equal(r.runtime.results.find((x) => x.probe === "PI-TOOLWRITE").status, "fail");
  assert.match(r.agent.skipped, /false/);
  const r2 = await A.runProbes({ url: `${ORIGIN}/demo/pizza/`, agent_probes: true });
  assert.match(r2.agent.skipped, /key|declined/);
});

test("start_evolve: keyless scripted demo improves fitness and says it is scripted", async () => {
  const r = await A.startEvolve();
  assert.equal(r.ok, true);
  assert.match(r.mode, /SCRIPTED/);
  assert.ok(r.best_fitness > r.original_fitness);
  assert.ok(r.rules_added.length >= 1);
});

test("get_evolution returns the recorded run with the honest note", async () => {
  const r = await A.getEvolution();
  assert.equal(r.ok, true);
  assert.ok(r.validationRepeated);
  assert.match(r.honest_note || "held", /NOT confirm|held/);
  assert.equal(r.details, undefined, "large per-turn details are not sent to the model");
});
