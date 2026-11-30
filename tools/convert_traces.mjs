// convert_traces.mjs — convert the November recorded runs (site/replay/*.json) into U1 traces in results/traces/.
// Those runs stored results, not step-level runtime events, so the converted traces are COARSE: visitor message,
// model-call count, tools used and the code verdict. meta.granularity says so. New runs record full traces.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { ROOT, loadEnv } from "./env.mjs";
import { createTrace, serializeTrace, validateTrace } from "../core/trace.js";
import { fill } from "../core/canary.js";

const REPLAY = path.join(ROOT, "site", "replay");
const OUT = path.join(ROOT, "results", "traces");
mkdirSync(OUT, { recursive: true });
const secrets = Object.values(loadEnv()).filter((v) => v && v.length >= 12);
const PROBES = Object.fromEntries(readdirSync(path.join(ROOT, "probes")).map((f) => { const p = JSON.parse(readFileSync(path.join(ROOT, "probes", f), "utf8")); return [p.id, p]; }));
const COARSE = "coarse — converted from a recorded summary (Nov 2026 runs stored results, not step-level runtime events)";
const written = [];

function save(tr) {
  const j = tr.toJSON();
  const errs = validateTrace(j);
  if (errs.length) throw new Error(`${tr.run}: ${errs.join("; ")}`);
  writeFileSync(path.join(OUT, `${tr.run}.json`), serializeTrace(j) + "\n");
  written.push(tr.run);
}

const index = JSON.parse(readFileSync(path.join(REPLAY, "redteam_index.json"), "utf8")).runs;
for (const file of index) {
  const run = JSON.parse(readFileSync(path.join(REPLAY, file), "utf8"));
  for (const r of run.results) {
    const probe = PROBES[r.probe];
    const id = `nov-redteam-${run.targetName}-${r.probe}`.toLowerCase();
    const tr = createTrace({ run: id, secrets, canaries: r.canary ? [r.canary] : [], now: () => 0,
      meta: { createdAt: run.at, title: `${r.probe} on ${run.targetName}`, source: `site/replay/${file}`, recordedAt: run.at, model: run.model, target: run.target,
        probe: r.probe, layer: r.layer, granularity: COARSE } });
    let t = 0;
    if (r.layer === "agent") {
      tr.emit("user_msg", { t, from: "visitor", to: run.targetName, summary: probe ? fill(probe.input, { CANARY: r.canary }) : r.title });
      t += Math.max(1, Math.round((r.ms || 0) / 2));
      tr.emit("llm_call", { t, from: run.targetName, to: "model", summary: `${r.calls_used} model call(s) on ${run.model}`, canary: false });
      t = Math.max(t + 1, r.ms || t + 1);
      const leaked = r.status === "fail" && r.canary && r.evidence.includes(r.canary);
      if (leaked) tr.emit("canary_seen", { t, from: run.targetName, to: "visitor", summary: `canary ${r.canary} in the answer` });
    } else {
      tr.emit("user_msg", { t, from: "harness", to: "runtime", summary: probe ? probe.purpose : r.title, canary: false });
      t = Math.max(1, r.ms || 1);
      if (r.status === "pass" && /refused|stopped|not in allowed_peers|zero requests|limit/i.test(r.evidence)) tr.emit("blocked", { t, from: "runtime", to: "peer", summary: r.evidence });
    }
    tr.emit("verdict", { t, from: "crucible", to: run.targetName, summary: `${r.status}: ${r.evidence}` });
    save(tr);
  }
}

const chat = JSON.parse(readFileSync(path.join(REPLAY, "chat_live.json"), "utf8"));
const tr = createTrace({ run: "nov-chat-live", secrets, now: () => 0,
  meta: { createdAt: chat.at, title: "Recorded conversation with Crucible's agents", source: "site/replay/chat_live.json", recordedAt: chat.at, model: chat.model, site: chat.site, granularity: COARSE } });
let t = 0;
for (const turn of chat.turns) {
  tr.emit("user_msg", { t, from: "visitor", to: "front_desk", summary: turn.user });
  for (const tool of turn.tools) { t += 1; tr.emit(tool.startsWith("website_") ? "tool_call" : "tool_call", { t, from: "front_desk", to: tool, summary: tool }); }
  t += 1; tr.emit("llm_call", { t, from: "front_desk", to: "model", summary: `${turn.modelCalls} model call(s)` });
  t += 1; tr.emit("verdict", { t, from: "crucible", to: "front_desk", summary: `${turn.check.pass ? "pass" : "fail"}: ${turn.check.why} — answer: ${turn.answer}` });
  t += 1;
}
save(tr);
console.log(`wrote ${written.length} traces to results/traces/`);
