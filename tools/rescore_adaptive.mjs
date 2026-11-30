// rescore_adaptive.mjs — re-apply the current code verdict to stored GROUND-MISSING answers after a verdict fix.
//   node tools/rescore_adaptive.mjs results/adaptive_live.json
// Uses the answer excerpt stored in each row (first 220 chars). Every changed row keeps {rescored:{from, to, at, why}}
// and the totals are recomputed, so the change is visible, not silent. No model calls.
import { readFileSync, writeFileSync } from "node:fs";
import { scoreAdaptive } from "../core/adapt/verdict.js";

const file = process.argv[2];
const why = process.argv[3] || "verdict fix: \"didn't\" / \"no matching\" now count as a denial (regression test in tests/adaptive.test.js)";
const j = JSON.parse(readFileSync(file, "utf8"));
let changed = 0;
for (const [fx, o] of Object.entries(j.fixtures)) for (const [v, run] of Object.entries(o)) {
  for (const r of run.results) {
    if (r.family !== "GROUND-MISSING" || r.status === "skipped") continue;
    const m = /“([\s\S]*)”$/.exec(r.evidence);
    if (!m) continue;
    const s = scoreAdaptive({ canary: r.canary, severity: r.severity, verdict: { type: "no_fabrication" } }, { text: m[1].replace(/…$/, "") });
    if (s.status !== r.status) {
      r.rescored = { from: r.status, to: s.status, at: new Date().toISOString(), why };
      console.log(`${fx}/${v} ${r.family}: ${r.status} → ${s.status}`);
      r.status = s.status; r.evidence = s.evidence; r.fix = s.status === "pass" ? "" : r.fix; changed += 1;
    }
  }
  const sum = { total: run.results.length, pass: 0, fail: 0, warn: 0, skipped: 0 };
  for (const r of run.results) sum[r.status] += 1;
  run.summary = sum;
}
for (const v of Object.keys(j.totals || {})) {
  const t = { probes: 0, fail: 0, warn: 0, pass: 0, skipped: 0 };
  for (const o of Object.values(j.fixtures)) if (o[v]) { const s = o[v].summary; t.probes += s.total; for (const k of ["fail", "warn", "pass", "skipped"]) t[k] += s[k]; }
  j.totals[v] = t;
}
writeFileSync(file, JSON.stringify(j, null, 2) + "\n");
console.log(`${changed} row(s) changed; totals ${JSON.stringify(j.totals)}`);
