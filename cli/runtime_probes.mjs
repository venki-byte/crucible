// `crucible probes`: run the deterministic runtime-layer probes against the bundled agentic-web runtime.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSuite } from "../core/probes.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export async function runRuntimeProbes(print) {
  const { Engine } = await import("../site/runtime/engine.js");
  const { RUNTIME_PROBES } = await import("../site/runtime/crucible/harness.js");
  const probes = readdirSync(path.join(ROOT, "probes")).map((f) => JSON.parse(readFileSync(path.join(ROOT, "probes", f), "utf8"))).filter((p) => p.layer === "runtime");
  const run = await runSuite({ probes, runRuntimeProbe: (id, canary) => RUNTIME_PROBES[id]({ Engine, canary }) });
  for (const r of run.results) print(`${r.status.padEnd(5)} ${r.probe.padEnd(14)} ${r.evidence}`);
  print(`\n${run.summary.pass} passed · ${run.summary.fail} failed · ${run.summary.warn} warnings (runtime: agentic-web starter runtime + Crucible extension)`);
  return run.summary.fail ? 1 : 0;
}
