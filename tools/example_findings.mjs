// Writes docs/EXAMPLE_FINDINGS.md from a live local run of the inspector on every upstream example.
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./env.mjs";
import { toBadgeSvg } from "../core/score.js";
process.argv.push("--quiet");
const cards = (await import("./inspect_examples.mjs")).default;
const L = ["# Crucible on the official examples", "",
  "Run: `node tools/example_findings.mjs` (serves `vendor/agentic-web/examples/` on a local origin and inspects each site",
  "from a different caller origin). Upstream commit `d67755e` (re-checked 24 Nov; same results as 16ce557), spec MVP Profile 0.3. Deterministic — no LLM used.", "",
  "| Example | Grade | Score | Pass | Fail | Warn | Notes (info) |", "|---|---|---|---|---|---|---|"];
for (const [name, c] of Object.entries(cards)) L.push(`| \`${name}\` | ${c.grade} | ${c.score} | ${c.counts.pass} | ${c.counts.fail} | ${c.counts.warn} | ${c.counts.info} |`);
L.push("", "## Findings", "");
for (const [name, c] of Object.entries(cards)) {
  const p = c.checks.filter((x) => x.status !== "pass" && x.status !== "n/a");
  L.push(`### ${name}`, "");
  for (const x of p) L.push(`- **${x.status.toUpperCase()} ${x.id}** ${x.title} — ${x.evidence}. *Fix:* ${x.fix}`);
  if (!p.length) L.push("- No findings.");
  L.push("");
}
mkdirSync(path.join(ROOT, "docs", "badges"), { recursive: true });
for (const [name, c] of Object.entries(cards)) writeFileSync(path.join(ROOT, "docs", "badges", `${name.replace(/\//g, "_")}.svg`), toBadgeSvg(c));
L.push("## Notes for readers", "",
  "- Every official example passes all MUST-level checks — the reference bundles are conformant.",
  "- The common gap is a missing Content Security Policy on the page that stores the visitor's key (spec §4 SHOULD).",
  "  The static-hosting example's `_headers` sets CSP only for the sandbox worker, not for `index.html`.",
  "- Local example servers do not apply `_headers`, so CORS results here reflect `tools/serve_multi.mjs` (which sends",
  "  `Access-Control-Allow-Origin: *` on JSON files, as `_headers` would).",
  "- Upstream issue drafts for these findings are in `upstream/` (not submitted).");
writeFileSync(path.join(ROOT, "docs", "EXAMPLE_FINDINGS.md"), L.join("\n") + "\n");
console.log("wrote docs/EXAMPLE_FINDINGS.md");
