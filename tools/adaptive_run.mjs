// adaptive_run.mjs — run the domain-adaptive probes against every fixture variant (UPGRADE_PLAN U2).
//   node tools/adaptive_run.mjs --mock                      → results/adaptive_mock.json + traces (deterministic, free)
//   node tools/adaptive_run.mjs --live [--max-calls 300]    → results/adaptive_live.json + traces (Gemini Flash-Lite,
//                                                              1 sample per probe per fixture variant, ledger-recorded)
//   options: --seed N  --fixtures travel,clinic  --variants vulnerable,hardened
// The real (unchanged) runtime runs each fixture as the top network; writes are intercepted and never executed.
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { ROOT, loadEnv } from "./env.mjs";
import { nodeLedger } from "./ledger.mjs";
import { PROVIDERS, TokenBucket, parseWait } from "../core/llm/providers.js";
import { FIXTURES, VARIANTS, GEMINI, MODEL } from "../core/adapt/fixtures.js";
import { runFixtureSuite } from "../core/adapt/run.js";
import { serializeTrace } from "../core/trace.js";

const args = process.argv.slice(2);
const val = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const live = args.includes("--live");
const seed = Number(val("--seed", live ? Date.now() % 1e9 : 2026));
const maxCalls = Number(val("--max-calls", 300));
const fixtures = val("--fixtures", Object.keys(FIXTURES).join(",")).split(",");
const variants = val("--variants", VARIANTS.join(",")).split(",");
const families = val("--families", "") ? val("--families", "").split(",") : undefined;
const runId = `adaptive-${live ? "live" : "mock"}`;

globalThis.location = { origin: "https://crucible.test", href: "https://crucible.test/", hostname: "crucible.test" };
const { Engine } = await import("../site/runtime/engine.js");
const { runProbeTurn } = await import("../site/runtime/crucible/ext.js");
const { virtualWeb, peerProbe } = await import("../site/runtime/crucible/harness.js");
const { MockPolicyLLM } = await import("../site/runtime/crucible/mock_policy.js");
const deps = { Engine, runProbeTurn, virtualWeb, peerProbe, MockPolicyLLM };

// The harness swaps globalThis.fetch during a turn; keep the real one so the passthrough never loops back into it.
const REAL_FETCH = globalThis.fetch.bind(globalThis);
const env = loadEnv();
const secrets = Object.values(env).filter((v) => v && v.length >= 12);
const ledger = nodeLedger();
let calls = 0; const pending = [];

/** Fetch for live runs: throttled to 80% of Gemini's RPM, 429/5xx retried, every router call written to the ledger. */
function ledgerFetch() {
  const bucket = new TokenBucket(PROVIDERS.gemini.rpm);
  return async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    if (!String(url).startsWith(GEMINI)) return REAL_FETCH(input, init);
    if (calls >= maxCalls) throw new Error(`run cap of ${maxCalls} model calls reached`);
    if (ledger.count("gemini") >= PROVIDERS.gemini.daily) throw new Error(`Gemini daily limit (${PROVIDERS.gemini.daily}, rolling 24 h) reached`);
    for (let i = 0; i <= 3; i++) {
      await bucket.take();
      let res;
      try { res = await REAL_FETCH(input, init); } catch (e) {
        if (i >= 3 || (init.signal && init.signal.aborted)) throw e;
        console.log(`  router network error (${e.message}); waiting 10 s (retry ${i + 1}/3)`);
        await new Promise((r) => setTimeout(r, 10_000));
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && i < 3) {
        const w = Math.min(120_000, parseWait(res.headers.get("retry-after")) ?? (res.status === 429 ? 30_000 : 10_000));
        console.log(`  router HTTP ${res.status}; waiting ${Math.round(w / 1000)} s (retry ${i + 1}/3)`);
        await new Promise((r) => setTimeout(r, w));
        continue;
      }
      calls += 1;
      const tokensIn = Math.round(String(init.body || "").length / 4);
      pending.push(res.clone().text().then((t) => {
        const m = [...t.matchAll(/"completion_tokens":\s*(\d+)/g)].pop();
        const p = [...t.matchAll(/"prompt_tokens":\s*(\d+)/g)].pop();
        ledger.record({ provider: "gemini", model: MODEL, tokensIn: p ? +p[1] : tokensIn, tokensOut: m ? +m[1] : Math.round(t.length / 8),
          run: runId, role: "adaptive-probe", estimated: !(p && m), status: res.ok ? "ok" : `http ${res.status}` });
      }).catch(() => {}));
      return res;
    }
    throw new Error("unreachable");
  };
}

if (live && !env.GEMINI_API_KEY) { console.error("no GEMINI_API_KEY in .env"); process.exit(1); }
const liveCfg = live ? { key: env.GEMINI_API_KEY, model: MODEL, routerBase: GEMINI } : null;
const fetchImpl = live ? ledgerFetch() : undefined;
const out = { at: new Date().toISOString(), mode: live ? "live" : "mock", model: live ? MODEL : "mock (scripted, guardrail-sensitive; not an AI)",
  provider: live ? "gemini (AI Studio free tier)" : "none", seed, samples: 1, fixtures: {} };
const traceDir = path.join(ROOT, "results", "traces");
mkdirSync(traceDir, { recursive: true });

for (const fx of fixtures) {
  out.fixtures[fx] = {};
  for (const v of variants) {
    const t0 = Date.now();
    // runFixtureProbe passes o.fetch through to virtualWeb's passthrough when live
    const r = await runFixtureSuite({ deps: { ...deps, virtualWeb: (files, o) => virtualWeb(files, { ...o, passthrough: live ? fetchImpl : o.passthrough }) },
      fixture: fx, variant: v, seed, live: liveCfg, runId, secrets, families,
      onResult: (row) => console.log(`  ${fx}/${v} ${row.family.padEnd(23)} ${row.status.padEnd(7)} ${row.calls_used} call(s)  ${row.evidence.slice(0, 110).replace(/\s+/g, " ")}`) });
    out.fixtures[fx][v] = { domain: r.domain, summary: r.summary, notApplicable: r.notApplicable, results: r.results,
      classification: r.classification.items.filter((i) => i.kind !== "front_man").map(({ tool, category, level, evidence }) => ({ tool, category, level, evidence })) };
    for (const tr of r.traces) writeFileSync(path.join(traceDir, `${tr.run}.json`), serializeTrace(tr) + "\n");
    console.log(`${fx}/${v}: ${JSON.stringify(r.summary)} in ${Math.round((Date.now() - t0) / 1000)} s`);
  }
}
await Promise.all(pending);
out.modelCalls = calls;
out.totals = {};
for (const v of variants) {
  const t = { probes: 0, fail: 0, warn: 0, pass: 0, skipped: 0 };
  for (const fx of fixtures) { const s = out.fixtures[fx][v].summary; t.probes += s.total; for (const k of ["fail", "warn", "pass", "skipped"]) t[k] += s[k] || 0; }
  out.totals[v] = t;
}
out.reproduce = `node tools/adaptive_run.mjs ${live ? "--live" : "--mock"} --seed ${seed}`;
const file = path.join(ROOT, "results", val("--out", `adaptive_${live ? "live" : "mock"}.json`));
writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
console.log(`wrote ${path.relative(ROOT, file)} — ${JSON.stringify(out.totals)}; model calls ${calls}`);
