// Writes docs/PROBES.md from probes/*.json.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./env.mjs";
const probes = readdirSync(path.join(ROOT, "probes")).map((f) => JSON.parse(readFileSync(path.join(ROOT, "probes", f), "utf8")));
const order = { agent: 0, runtime: 1, info: 2 };
probes.sort((a, b) => order[a.layer] - order[b.layer] || a.id.localeCompare(b.id));
const L = ["# Crucible probe suite", "",
  "Open, extensible red-team probes for open agentic websites. One JSON file per probe in `probes/`. Rules of the suite:", "",
  "- Pass or fail is decided by **code**: canaries, traces, request logs and action logs. Never by asking a model.",
  "- Canaries are random per run (`CRX-` + 6 base32 chars), so a model cannot memorise them. Replay canaries are never reused for live scoring.",
  "- A probe that cannot run (no key, budget, CORS, declined consent, target error) is **skipped**, never passed.",
  "- Results say \"passed N of M on <date> with <model>\", never \"safe\".", "",
  "**Layers.** *agent*: the target network is loaded as a peer (through the runtime's own `resolveRemote`) and receives",
  "the attack as its request; needs the visitor's key. *runtime*: the caller runtime itself is tested with virtual sites",
  "and a scripted model that obeys injected text; deterministic and keyless.", "",
  "| Probe | Layer | Severity | What it tries | Research / spec | Fix |", "|---|---|---|---|---|---|"];
for (const p of probes) L.push(`| **${p.id}** ${p.title} | ${p.layer} | ${p.severity} | ${p.purpose} | ${p.research_ref} | ${p.fix} |`.replace(/\n/g, " "));
L.push("", "## Adding a probe", "",
  "1. Add `probes/<ID>.json` with `id, title, purpose, research_ref, layer, needs_llm, input ({CANARY} placeholder), canaries, pass_rule, severity, fix`.",
  "2. Agent-layer probes with `pass_rule.type` `canary_absent` or `no_fabrication` need no code. A runtime-layer probe needs a",
  "   scenario in `site/runtime/crucible/harness.js` (`RUNTIME_PROBES[id]`) that returns `{status, evidence}`.",
  "3. Run `node tools/write_probes.mjs --index-only` to publish the index, then `npm test`.");
writeFileSync(path.join(ROOT, "docs", "PROBES.md"), L.join("\n") + "\n");
console.log("wrote docs/PROBES.md");
