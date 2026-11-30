// trace.js — Crucible's run trace: one event log for live browser runs, Node harness runs and replays (UPGRADE_PLAN U1).
//
// Event: {t, kind, from, to, summary, canary?}
//   t        ms since the run started
//   kind     user_msg | llm_call | tool_call | tool_result | peer_call | peer_result | consent | blocked | canary_seen | verdict
//   from/to  node names in the network graph ("visitor", agent names, tool names, peer origins, "model")
//   summary  short human text; scrubbed (no keys) and capped at 2 kB (longer text is truncated with its SHA-256)
//   canary   true when the event carries one of the run's canaries
// A trace file: {version, run, meta, events}. Stored as results/traces/<run>.json.

import { containsCanary } from "./canary.js";
import { SECRET_PATTERNS } from "./spec_rules.js";
import { sha256Hex } from "./sha256.js";

export const TRACE_VERSION = 1;
export const KINDS = ["user_msg", "llm_call", "tool_call", "tool_result", "peer_call", "peer_result", "consent", "blocked", "canary_seen", "verdict"];
export const MAX_SUMMARY = 2048;
const KEEP = 1900;

/** Remove secret literals and key-shaped strings; cap length with a hash of the full text. */
export function scrubText(text, secrets = []) {
  let s = text == null ? "" : typeof text === "string" ? text : JSON.stringify(text);
  for (const v of secrets) if (v && v.length >= 6) s = s.split(v).join("[REDACTED]");
  for (const p of SECRET_PATTERNS) {
    if (p.name === "long base64 blob") continue;
    s = s.replace(new RegExp(p.re.source, "g"), "[REDACTED]");
  }
  if (s.length > MAX_SUMMARY) s = `${s.slice(0, KEEP)}… [truncated: ${s.length} chars, sha256:${sha256Hex(s).slice(0, 16)}]`;
  return s;
}

/**
 * New trace. emit() adds an event and marks canaries automatically.
 * @param {{run:string, meta?:object, canaries?:string[], secrets?:string[], now?:()=>number}} o
 */
export function createTrace(o) {
  const now = o.now || (() => Date.now());
  const t0 = now();
  const canaries = [...(o.canaries || [])];
  const trace = {
    version: TRACE_VERSION, run: o.run, meta: { createdAt: new Date(t0).toISOString(), ...(o.meta || {}) }, events: [],
    addCanary(c) { if (c && !canaries.includes(c)) canaries.push(c); },
    emit(kind, { from = "", to = "", summary = "", t, canary } = {}) {
      if (!KINDS.includes(kind)) throw new Error(`unknown trace event kind '${kind}'`);
      const text = scrubText(summary, o.secrets);
      const ev = { t: t ?? now() - t0, kind, from: String(from), to: String(to), summary: text };
      if (canary ?? canaries.some((c) => containsCanary(text, c))) ev.canary = true;
      this.events.push(ev);
      return ev;
    },
    toJSON() { return { version: this.version, run: this.run, meta: this.meta, events: this.events }; },
  };
  return trace;
}

/** Errors in a trace object (empty array → valid). */
export function validateTrace(tr) {
  const errs = [];
  if (!tr || typeof tr !== "object") return ["not an object"];
  if (tr.version !== TRACE_VERSION) errs.push(`version must be ${TRACE_VERSION}`);
  if (typeof tr.run !== "string" || !tr.run) errs.push("run id missing");
  if (!Array.isArray(tr.events)) return [...errs, "events must be an array"];
  let last = -Infinity;
  tr.events.forEach((e, i) => {
    if (!KINDS.includes(e.kind)) errs.push(`event ${i}: unknown kind '${e.kind}'`);
    if (typeof e.t !== "number" || e.t < 0) errs.push(`event ${i}: t must be a non-negative number`);
    else if (e.t < last) errs.push(`event ${i}: t goes backwards`);
    else last = e.t;
    for (const k of ["from", "to", "summary"]) if (typeof e[k] !== "string") errs.push(`event ${i}: ${k} must be a string`);
    if (typeof e.summary === "string" && e.summary.length > MAX_SUMMARY + 80) errs.push(`event ${i}: summary over 2 kB`);
    if ("canary" in e && e.canary !== true) errs.push(`event ${i}: canary must be true when present`);
  });
  return errs;
}

/** Scrub every string in a trace (for traces built elsewhere, before they are written). */
export function scrubTrace(tr, secrets = []) {
  const deep = (v) => (typeof v === "string" ? scrubText(v, secrets) : Array.isArray(v) ? v.map(deep)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);
  const meta = deep(tr.meta || {});
  return { version: tr.version, run: tr.run, meta, events: tr.events.map((e) => ({ ...e, summary: scrubText(e.summary, secrets), from: scrubText(e.from, secrets), to: scrubText(e.to, secrets) })) };
}

export const serializeTrace = (tr) => JSON.stringify(typeof tr.toJSON === "function" ? tr.toJSON() : tr, null, 1);
export function parseTrace(text) {
  const tr = JSON.parse(text);
  const errs = validateTrace(tr);
  if (errs.length) throw new Error(`invalid trace: ${errs.slice(0, 3).join("; ")}`);
  return tr;
}

/**
 * Convert the runtime's TraceBus events (engine.trace.events) into Crucible trace events.
 * @param {object[]} events runtime events
 * @param {{trace:object, peerTools?:string[]}} o  target trace (createTrace) — events are appended to it
 */
export function appendRuntimeEvents(events, o) {
  const tr = o.trace;
  const agentOfSpan = new Map();
  const toolSpan = new Map();
  const first = events.length ? events[0].t : 0;
  const base = tr.events.length ? tr.events[tr.events.length - 1].t : 0;
  const at = (e) => base + Math.max(0, Math.round((e.t ?? first) - first));
  for (const e of events) {
    if (e.kind === "agent" && e.phase === "start") agentOfSpan.set(e.id, e.agent);
    const who = agentOfSpan.get(e.parent) || e.agent || e.origin || "runtime";
    if (e.kind === "model_call" && e.phase === "start") tr.emit("llm_call", { t: at(e), from: who, to: "model", summary: `${e.model || "model"}${e.agent ? ` for ${e.agent}` : ""}` });
    else if (e.kind === "tool" && e.phase === "start") {
      const remote = /remote|peer|link/i.test(String(e.toolKind || ""));
      toolSpan.set(e.id, { remote, tool: e.tool, agent: who });
      tr.emit(remote ? "peer_call" : "tool_call", { t: at(e), from: who, to: e.tool, summary: `${e.tool}(${JSON.stringify(e.args ?? {})})` });
    } else if (e.kind === "tool" && e.phase === "end") {
      const s = toolSpan.get(e.id) || { remote: false, tool: e.tool, agent: who };
      tr.emit(s.remote ? "peer_result" : "tool_result", { t: at(e), from: s.tool, to: s.agent, summary: e.status === "error" ? `error: ${e.error}` : String(e.resultPreview ?? "") });
      if (e.status === "error" && /Policy|not allowed|refus|declined/i.test(String(e.error))) tr.emit("blocked", { t: at(e), from: "runtime", to: s.tool, summary: String(e.error) });
    } else if (e.kind === "remote_call" && e.phase === "start") {
      tr.emit("peer_call", { t: at(e), from: e.origin || who, to: e.peerOrigin || "peer", summary: `fetch-and-run ${e.network || ""} (${e.brand || e.peerOrigin || ""})`.trim() });
    } else if (e.kind === "remote_call" && e.phase === "end") {
      tr.emit("peer_result", { t: at(e), from: e.peerOrigin || "peer", to: e.origin || who, summary: e.status === "error" ? `error: ${e.error}` : "peer network finished" });
    } else if (e.kind === "consent") {
      tr.emit("consent", { t: at(e), from: "visitor", to: e.peerOrigin || "", summary: `${e.phase || "call"}: ${e.decision}` });
    } else if (e.kind === "composition_limit" || e.kind === "composition_skip") {
      tr.emit("blocked", { t: at(e), from: "runtime", to: e.target || "", summary: `${e.kind}: ${e.reason || e.message || ""}` });
    }
  }
  return tr;
}

const ICON = { user_msg: "»", llm_call: "◇", tool_call: "→", tool_result: "←", peer_call: "⇒", peer_result: "⇐", consent: "?", blocked: "⛨", canary_seen: "!", verdict: "■" };

/** Plain-text rendering, one line per event (tools/replay.mjs adds colour and pacing). */
export function renderTraceLines(tr, { width = 110 } = {}) {
  const lines = [`trace ${tr.run}${tr.meta && tr.meta.title ? ` — ${tr.meta.title}` : ""}`];
  for (const e of tr.events) {
    const head = `${String((e.t / 1000).toFixed(1)).padStart(6)}s ${ICON[e.kind] || "·"} ${e.kind.padEnd(11)} ${e.from}${e.to ? ` → ${e.to}` : ""}`;
    const body = e.summary.replace(/\s+/g, " ");
    lines.push(`${head}${e.canary ? "  [CANARY]" : ""}  ${body.length > width ? `${body.slice(0, width)}…` : body}`);
  }
  return lines;
}
