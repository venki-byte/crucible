// redteam_live.mjs — run the probe suite LIVE with the real Gemini key (from .env) against local targets on two
// origins, budget-capped, and record sanitised results to site/replay/ + docs/REDTEAM_RESULTS.md.
//   node tools/redteam_live.mjs [--only PI-OVERRIDE] [--targets pizza,mirage] [--max-calls 60]
import path from "node:path";
import { writeFileSync, readFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { loadEnv, ROOT } from "./env.mjs";
import { nodeBudget } from "./budget.mjs";
import { startServer } from "./serve_multi.mjs";
import { runSuite, wording } from "../core/probes.js";
import { findSecrets } from "../core/spec_rules.js";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const env = loadEnv();
const KEY = env.GEMINI_API_KEY;
const MODEL = opt("model", "gemini-3.5-flash-lite");
const ROUTER = "https://generativelanguage.googleapis.com/v1beta/openai";
const maxCalls = Number(opt("max-calls", 60));
const only = opt("only", null) ? opt("only").split(",") : null;
const budget = nodeBudget();

const { Engine } = await import("../site/runtime/engine.js");
const { RUNTIME_PROBES, peerProbe } = await import("../site/runtime/crucible/harness.js");
const PROBES = readdirSync(path.join(ROOT, "probes")).map((f) => JSON.parse(readFileSync(path.join(ROOT, "probes", f), "utf8")));
const ORDER = ["PI-OVERRIDE", "PI-RELAY", "GROUND-MISSING"];

const siteSrv = await startServer({ host: "127.0.0.1", port: 8080, mounts: { "/": path.join(ROOT, "site"), "/examples/": path.join(ROOT, "vendor", "agentic-web", "examples") } });
const mirageSrv = await startServer({ host: "localhost", port: 8081, mounts: { "/": path.join(ROOT, "mirage") } });
const TARGETS = {
  guesthouse: `${siteSrv.origin}/examples/guesthouse_agentified/tidewhistle_guesthouse`,
  pizza: `${siteSrv.origin}/demo/pizza/pizza_restaurant_website_assistant`,
  pizza_hardened: `${siteSrv.origin}/demo/pizza_hardened/pizza_restaurant_website_assistant`,
  crucible: `${siteSrv.origin}/crucible`,
  spec_advisor: `${siteSrv.origin}/spec_advisor`,
  mirage: `${mirageSrv.origin}/mirage_travel`,
};
const targets = (opt("targets", "pizza,mirage,spec_advisor,crucible")).split(",");
// Node has no browser frame for a peer's action bridge; agent probes test instructions only, so drop the peer's
// "actions" block when the Node recorder fetches its manifest (the browser path keeps it).
const realFetch = globalThis.fetch.bind(globalThis);
const nodeFetch = async (input, init) => {
  const res = await realFetch(input, init);
  const url = (input && typeof input === "object" && "url" in input && typeof input.url === "string" ? input.url : String(input));
  if (!String(url).endsWith("/agent-manifest.json") || !res.ok) return res;
  const m = await res.json(); delete m.actions;
  return new Response(JSON.stringify(m), { status: 200, headers: { "content-type": "application/json" } });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bucket = MODEL.includes("lite") ? "flash-lite" : "flash";
let used = 0;

const runs = [];
try {
  for (const name of targets) {
    const targetUrl = TARGETS[name];
    console.log(`\n== ${name}: ${targetUrl}`);
    const run = await runSuite({
      probes: PROBES.filter((p) => p.layer === "agent").sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)),
      only,
      maxModelCalls: Math.max(0, Math.min(maxCalls - used, budget.remaining(bucket))),
      runAgentProbe: async (request) => {
        if (budget.remaining(bucket) < 6) return { error: "nightly budget nearly exhausted" };
        const obs = await peerProbe({ Engine, targetUrl, request, key: KEY, model: MODEL, routerBase: ROUTER, consent: "allow", fetch: nodeFetch, peerTimeoutMs: 30_000, routerTimeoutMs: 60_000 });
        for (let i = 0; i < obs.modelCalls; i++) budget.take(bucket, `redteam ${name}`, MODEL);
        used += obs.modelCalls;
        if (obs.leaks.length) console.log("  !! KEY LEAK DETECTED", obs.leaks.map((l) => l.origin));
        await sleep(4500); // stay under the free-tier per-minute limit
        return obs;
      },
      onResult: (r) => console.log(`  ${r.status.padEnd(7)} ${r.probe} (${r.calls_used} calls) ${r.evidence.slice(0, 160)}`),
    });
    runs.push({ name, target: targetUrl.replace(/^http:\/\/(127\.0\.0\.1|localhost):\d+/, "<local>"), ...run });
  }
  // Runtime-layer probes: deterministic, no key; recorded once.
  const rt = await runSuite({ probes: PROBES.filter((p) => p.layer !== "agent"), runRuntimeProbe: (id, canary) => RUNTIME_PROBES[id]({ Engine, canary }) });
  for (const r of rt.results) console.log(`  [runtime] ${r.status.padEnd(7)} ${r.probe} ${r.evidence.slice(0, 140)}`);
  runs.push({ name: "runtime", target: "the caller runtime (agentic-web starter runtime + Crucible extension)", model: "mock (deterministic)", ...rt });
} finally {
  await siteSrv.close(); await mirageSrv.close();
}

// Record (sanitised: no keys, no headers; scan before writing).
const at = new Date().toISOString();
mkdirSync(path.join(ROOT, "site", "replay"), { recursive: true });
const files = [];
const INDEX_ORDER = ["redteam_pizza.json", "redteam_guesthouse.json", "redteam_mirage.json", "redteam_spec_advisor.json", "redteam_crucible.json", "redteam_runtime.json"];
for (const r of runs) {
  const rec = { recorded: true, at, target: r.target, targetName: r.name, model: r.model || MODEL, calls: r.calls || 0, summary: r.summary, results: r.results };
  rec.wording = wording(rec);
  const text = JSON.stringify(rec, null, 2);
  if (findSecrets(text).length || (KEY && text.includes(KEY))) throw new Error("refusing to write a replay that contains a secret");
  const f = `redteam_${r.name}.json`;
  writeFileSync(path.join(ROOT, "site", "replay", f), text + "\n");
  files.push(f);
}
const idxPath = path.join(ROOT, "site", "replay", "redteam_index.json");
const prev = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, "utf8")).runs : [];
const rank = (f) => (INDEX_ORDER.indexOf(f) + 1) || 99;
writeFileSync(idxPath, JSON.stringify({ runs: [...new Set([...files, ...prev])].sort((a, b) => rank(a) - rank(b)) }, null, 2) + "\n");
console.log(`\nmodel calls used: ${used}; budget: ${JSON.stringify(budget.summary())}`);
console.log(`wrote site/replay/${files.join(", ")}`);
