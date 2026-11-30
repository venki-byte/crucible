// Node budget ledger in runs/budget.json. `node tools/budget.mjs` prints usage.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./env.mjs";
import { Budget } from "../core/budget.js";
const FILE = path.join(ROOT, "runs", "budget.json");
export function nodeBudget() {
  return new Budget({
    load: () => { try { return JSON.parse(readFileSync(FILE, "utf8")); } catch { return {}; } },
    save: (o) => { mkdirSync(path.dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify(o, null, 2)); },
  });
}
if (process.argv[1] && process.argv[1].endsWith("budget.mjs")) console.log(JSON.stringify(nodeBudget().summary(), null, 2));
