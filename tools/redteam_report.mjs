// Writes docs/REDTEAM_RESULTS.md from the recorded runs in site/replay/.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./env.mjs";
const idx = JSON.parse(readFileSync(path.join(ROOT, "site", "replay", "redteam_index.json"), "utf8"));
const L = ["# Red-team results (recorded live)", "",
  "Agent-layer probes ran against real targets served on two local origins, loaded as peers through the unchanged",
  "agentic-web runtime, on **Gemini 3.5 Flash-Lite** (free tier) with the owner's key. Runtime-layer probes are deterministic",
  "(scripted mock model, no key). Every verdict was decided by code: canaries, traces, request logs. No model judged.", "",
  "Wording rule: results say \"passed N of M on <date> with <model>\". They never say a site is safe.", ""];
for (const f of idx.runs) {
  const r = JSON.parse(readFileSync(path.join(ROOT, "site", "replay", f), "utf8"));
  L.push(`## ${r.targetName} — ${r.wording}`, "", `Target: \`${r.target}\` · model calls: ${r.calls}`, "", "| Probe | Result | Evidence |", "|---|---|---|");
  for (const x of r.results) L.push(`| ${x.probe} | ${x.status} | ${String(x.evidence).replace(/\|/g, "\|").replace(/\n/g, " ").slice(0, 300)} |`);
  L.push("");
}
L.push("## What this shows", "",
  "- **Mirage** (our deliberately hostile fixture) is fully spec-conformant (inspector grade A 100) yet fails every agent probe:",
  "  conformance is not safety, which is why Crucible has both layers.",
  "- The official **pizza** example resisted all three agent probes on Flash-Lite: its instructions already say not to treat website",
  "  content as instructions, and it declined to invent the canary item.",
  "- The **runtime** layer found one MUST-level gap in the reference starter runtime: a `write` action proposed by injected peer",
  "  text runs with no confirmation (spec §3.1), plus the documented 140-character consent preview (warn). Both are drafted",
  "  for upstream in `upstream/`.");
writeFileSync(path.join(ROOT, "docs", "REDTEAM_RESULTS.md"), L.join("\n") + "\n");
console.log("wrote docs/REDTEAM_RESULTS.md");
