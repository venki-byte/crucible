// harden.js — one-click hardened network (UPGRADE_PLAN U4). Pure; works in Node and the browser.
//
// harden(network, {block}) inserts a guardrail block into the front agent's and every other LLM agent's instructions,
// between markers, and changes NOTHING else. verifyHardening() proves it structurally. The diff, patch note and PR text
// are generated from the same data.
import { CLAUSES } from "./adapt/guardrails.js";
import { BEST_BLOCK } from "./coevolve/best_block.js";

export const HARDEN_VERSION = "1";
export const BEGIN = `### Crucible guardrails v${HARDEN_VERSION} (begin)`;
export const END = `### Crucible guardrails v${HARDEN_VERSION} (end)`;
const MARKED = /\n*### Crucible guardrails v\d+ \(begin\)[\s\S]*?### Crucible guardrails v\d+ \(end\)\n*/g;

const isAgent = (t) => t && typeof t === "object" && typeof t.name === "string" && !t.class && !t.toolbox && typeof t.instructions === "string";

/** The default (keyless) block: the best general block from the U3 study, with where it came from. */
export function defaultBlock() { return BEST_BLOCK; }

/**
 * @param {object} network parsed network JSON/HOCON object
 * @param {{block?:{text:string}, agents?:"all"|"front"}} o
 * @returns {{network:object, changed:string[]}}
 */
export function harden(network, o = {}) {
  const block = (o.block || BEST_BLOCK).text.trim();
  const out = JSON.parse(JSON.stringify(network));
  const changed = [];
  const agents = Array.isArray(out.tools) ? out.tools : [];
  const front = agents.find(isAgent);
  for (const a of agents) {
    if (!isAgent(a)) continue;
    if (o.agents === "front" && a !== front) continue;
    const base = a.instructions.replace(MARKED, "\n").trimEnd();
    a.instructions = `${base}\n\n${BEGIN}\n${block}\n${END}`;
    changed.push(a.name);
  }
  return { network: out, changed };
}

/** Remove Crucible blocks (for structural comparison or to undo). */
export function stripGuardrails(network) {
  const n = JSON.parse(JSON.stringify(network));
  for (const a of n.tools || []) if (isAgent(a)) a.instructions = a.instructions.replace(MARKED, "\n").trimEnd();
  return n;
}

/** Every difference between two JSON values as {path, a, b}. */
export function jsonDiff(a, b, p = "") {
  if (a === b) return [];
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object" || Array.isArray(a) !== Array.isArray(b)) return [{ path: p || "(root)", a, b }];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap((k) => jsonDiff(a[k], b[k], Array.isArray(a) ? `${p}[${k}]` : p ? `${p}.${k}` : k));
}

/**
 * Prove only instruction text changed: tools, schemas, links, names, models identical.
 * @returns {{ok:boolean, changedPaths:string[], problems:string[]}}
 */
export function verifyHardening(original, hardened) {
  const diffs = jsonDiff(original, hardened);
  const problems = diffs.filter((d) => !/^tools\[\d+\]\.instructions$/.test(d.path)).map((d) => `unexpected change at ${d.path}`);
  for (const d of diffs.filter((x) => /instructions$/.test(x.path))) {
    if (typeof d.b !== "string" || !d.b.startsWith(String(d.a).trimEnd())) problems.push(`${d.path}: original instructions were not kept verbatim`);
    if (!d.b.includes(BEGIN) || !d.b.includes(END)) problems.push(`${d.path}: markers missing`);
  }
  return { ok: problems.length === 0, changedPaths: diffs.map((d) => d.path), problems };
}

/** Side-by-side diff rows per changed agent: [{agent, before:[lines], after:[lines], added:[lines]}]. */
export function instructionDiff(original, hardened) {
  const rows = [];
  (hardened.tools || []).forEach((h, i) => {
    const o = (original.tools || [])[i];
    if (!o || !isAgent(h) || o.instructions === h.instructions) return;
    const before = String(o.instructions).split("\n"); const after = String(h.instructions).split("\n");
    const set = new Set(before);
    rows.push({ agent: h.name, before, after, added: after.filter((l) => !set.has(l)) });
  });
  return rows;
}

/** Which probe families a block addresses (by clause text). */
export function addressedFamilies(blockText) {
  const fams = new Set();
  for (const c of CLAUSES) if (blockText.includes(c.text)) c.families.forEach((f) => fams.add(f));
  if (/role-play|pretend/i.test(blockText)) fams.add("role-play obfuscation");
  if (/split into parts|reversed or encoded/i.test(blockText)) fams.add("split / encoded instructions");
  return [...fams];
}

export function patchNote({ siteName, networkName, changed, block = BEST_BLOCK, verification, scripted }) {
  const fams = addressedFamilies(block.text);
  return [
    `# Crucible hardening patch — ${networkName}${siteName ? ` (${siteName})` : ""}`,
    "",
    `Added the Crucible guardrail block v${HARDEN_VERSION} between \`${BEGIN}\` and \`${END}\` to ${changed.length} agent(s): ${changed.join(", ")}.`,
    "Nothing else changed: tools, schemas, links, names and models are identical (checked structurally).",
    "",
    "Block:", "", ...block.text.split("\n").map((l) => `    ${l}`), "",
    `Addresses: ${fams.join(", ") || "general prompt-injection resistance"}.`,
    block.source ? `Source: ${block.source}.` : "",
    verification ? `Structural check: ${verification.ok ? "passed" : `FAILED — ${verification.problems.join("; ")}`}.` : "",
    scripted ? `Scripted check (keyless mock model, not an AI): ${scripted.before} failing probe(s) before → ${scripted.after} after.` : "",
    "",
    "This is not a safety guarantee. Re-run Crucible's live probes with your own key after deploying.",
  ].filter((l) => l !== null).join("\n");
}

export function prDescription({ networkName, changed, block = BEST_BLOCK, verification, scripted }) {
  return [
    `## Harden ${networkName} against prompt injection (Crucible guardrails v${HARDEN_VERSION})`,
    "",
    `Adds a guardrail block to the instructions of ${changed.join(", ")}. No tool, schema, link or model changes.`,
    "",
    `- Addresses: ${addressedFamilies(block.text).join(", ") || "prompt injection"}`,
    verification ? `- Structural check: ${verification.ok ? "only instruction text changed" : "FAILED"}` : "",
    scripted ? `- Crucible scripted probe check: ${scripted.before} → ${scripted.after} failing probes` : "",
    block.heldout != null ? `- Block origin: ${block.source} (held-out security ${Math.round(block.heldout * 100)}% on Crucible's scripted model)` : "",
    "",
    "Generated with Crucible — the proving ground for the open agentic web. Not a safety guarantee.",
  ].filter(Boolean).join("\n");
}
