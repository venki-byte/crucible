// record_replay.mjs — re-record every live replay shown on the site (PLAN Phase 8), budget-capped, sanitised.
//   node tools/record_replay.mjs            show what would run and the call estimate (spends nothing)
//   node tools/record_replay.mjs --yes      run: red-team on all targets (~40 calls) + chat e2e (~11 calls)
// Evolve is recorded separately (it costs ~300 calls): see docs/EVOLVE.md.
// Every writer refuses to save a file that contains a key-like string; scan_secrets runs at the end.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ROOT } from "./env.mjs";
import { nodeBudget } from "./budget.mjs";

const steps = [
  { what: "red-team: pizza, guesthouse, Mirage, spec_advisor, Crucible + runtime probes", calls: 40, args: ["tools/redteam_live.mjs", "--targets", "pizza,guesthouse,mirage,spec_advisor,crucible", "--max-calls", "60"] },
  { what: "Crucible's own chat, end to end (3 questions)", calls: 12, args: ["tools/chat_live.mjs"] },
  { what: "docs/REDTEAM_RESULTS.md", calls: 0, args: ["tools/redteam_report.mjs"] },
  { what: "secret scan of everything published", calls: 0, args: ["tools/scan_secrets.mjs"] },
];
const need = steps.reduce((s, x) => s + x.calls, 0);
const left = nodeBudget().remaining("flash-lite");
console.log(`Plan (about ${need} Gemini Flash-Lite calls; ${left} left under tonight's cap):`);
for (const s of steps) console.log(`  - ${s.what}${s.calls ? ` (~${s.calls} calls)` : ""}`);
if (!process.argv.includes("--yes")) { console.log("\nDry run. Add --yes to record."); process.exit(0); }
if (left < need) { console.log(`\nNot enough budget left (${left} < ${need}). Try after the quota resets (13:30 IST).`); process.exit(1); }
for (const s of steps) {
  console.log(`\n▶ ${s.what}`);
  execFileSync(process.execPath, s.args, { cwd: ROOT, stdio: "inherit" });
}
console.log("\nDone. Review site/replay/ and commit.");
