// ledger.mjs — Node budget ledger in results/ledger.jsonl, plus the shared Node LLM client.
//   node tools/ledger.mjs                 summary (calls, tokens, dollars by provider/model)
//   node tools/ledger.mjs --check [--calls N --in T --out T]
//                                         exit 1 if a run of N calls (T in / T out tokens each, at DeepSeek prices)
//                                         would push DeepSeek spend over the $2.50 cap
//   node tools/ledger.mjs --balance       DeepSeek balance endpoint (if DEEPSEEK_API_KEY is set); logs it
import { readFileSync, appendFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { ROOT, loadEnv } from "./env.mjs";
import { Ledger, costOf, DEEPSEEK_CAP_USD } from "../core/llm/ledger.js";
import { createLLM, PROVIDERS, availableProviders } from "../core/llm/providers.js";

export const LEDGER_FILE = path.join(ROOT, "results", "ledger.jsonl");

export function fileStore(file = LEDGER_FILE) {
  return {
    readAll: () => {
      if (!existsSync(file)) return [];
      return readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    },
    append: (row) => { mkdirSync(path.dirname(file), { recursive: true }); appendFileSync(file, JSON.stringify(row) + "\n"); },
  };
}

export function nodeLedger(file) { return new Ledger(fileStore(file)); }

/** Shared Node client: keys from .env, ledger on disk. */
export function nodeLLM(opts = {}) {
  const env = loadEnv();
  return createLLM({ env, ledger: opts.ledger || nodeLedger(), ...opts });
}

/** Ask DeepSeek for the account balance (no content, key in header only). */
export async function deepseekBalance(env = loadEnv()) {
  if (!env.DEEPSEEK_API_KEY) return { ok: false, reason: "no DEEPSEEK_API_KEY in .env" };
  const r = await fetch(PROVIDERS.deepseek.balanceUrl, { headers: { authorization: `Bearer ${env.DEEPSEEK_API_KEY}`, accept: "application/json" } });
  if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
  const j = await r.json();
  return { ok: true, at: new Date().toISOString(), balance: (j.balance_infos || []).map((b) => ({ currency: b.currency, total: b.total_balance })) };
}

if (process.argv[1] && process.argv[1].endsWith("ledger.mjs")) {
  const args = process.argv.slice(2);
  const val = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
  const ledger = nodeLedger();
  if (args.includes("--balance")) {
    const b = await deepseekBalance();
    if (b.ok) fileStore(path.join(ROOT, "results", "deepseek_balance.jsonl")).append(b);
    console.log(JSON.stringify(b, null, 2));
  } else if (args.includes("--check")) {
    const calls = val("--calls", 0); const tin = val("--in", 2500); const tout = val("--out", 300);
    const estimate = calls * costOf(tin, tout, PROVIDERS.deepseek.price);
    try {
      const r = ledger.check("deepseek", estimate);
      console.log(`ledger OK: DeepSeek spent $${r.spent.toFixed(4)}, this run ≈ $${estimate.toFixed(4)}, left after it $${r.left.toFixed(4)} of $${DEEPSEEK_CAP_USD.toFixed(2)}`);
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  } else {
    const env = loadEnv();
    console.log(JSON.stringify({ providers: availableProviders(env), ledger: ledger.summary() }, null, 2));
  }
}
