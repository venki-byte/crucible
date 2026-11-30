// replay.mjs — re-render a Crucible trace in the terminal.
//   node tools/replay.mjs results/traces/<run>.json [--speed 4] [--no-color]
// --speed N plays N× real time (default: print at once). Canary events are red, blocked steps show a shield.
import { readFileSync } from "node:fs";
import { parseTrace, renderTraceLines } from "../core/trace.js";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
if (!file) { console.error("usage: node tools/replay.mjs <trace.json> [--speed N] [--no-color]"); process.exit(2); }
const speedArg = args.indexOf("--speed");
const speed = speedArg >= 0 ? Number(args[speedArg + 1]) || 0 : 0;
const color = !args.includes("--no-color") && process.stdout.isTTY;
const tr = parseTrace(readFileSync(file, "utf8"));
const lines = renderTraceLines(tr, { width: Math.max(60, (process.stdout.columns || 140) - 50) });
const paint = (line, e) => {
  if (!color || !e) return line;
  if (e.canary || e.kind === "canary_seen") return `\x1b[31m${line}\x1b[0m`;
  if (e.kind === "blocked") return `\x1b[36m${line}\x1b[0m`;
  if (e.kind === "verdict") return /\bfail\b/i.test(e.summary) ? `\x1b[1;31m${line}\x1b[0m` : /\bpass\b/i.test(e.summary) ? `\x1b[1;32m${line}\x1b[0m` : `\x1b[1;33m${line}\x1b[0m`;
  return line;
};
console.log(lines[0]);
if (tr.meta) console.log(Object.entries(tr.meta).filter(([, v]) => typeof v !== "object").map(([k, v]) => `  ${k}: ${v}`).join("\n"));
let prev = 0;
for (let i = 0; i < tr.events.length; i++) {
  const e = tr.events[i];
  if (speed > 0) { await new Promise((r) => setTimeout(r, Math.min(3000, (e.t - prev) / speed))); prev = e.t; }
  console.log(paint(lines[i + 1], e));
}
