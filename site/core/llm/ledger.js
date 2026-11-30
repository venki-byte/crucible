// ledger.js — one line per LLM call: provider, model, tokens, cost estimate, run id. Pure: storage is injected.
// Never records prompts, replies, headers or keys. Node stores it in results/ledger.jsonl (tools/ledger.mjs).

export const DEEPSEEK_CAP_USD = 2.5; // UPGRADE_PLAN §2: hard stop at $2.50 (leaves $0.50 of the $3.00 budget)

export class LedgerCapError extends Error {
  constructor(provider, spent, estimate, cap) {
    super(`Ledger: ${provider} spend $${spent.toFixed(4)} + estimate $${estimate.toFixed(4)} would exceed the $${cap.toFixed(2)} cap. Stopped.`);
    this.name = "LedgerCapError";
    Object.assign(this, { provider, spent, estimate, cap });
  }
}

/** Cost in USD from token counts and a price table {in, out} in USD per million tokens. */
export function costOf(tokensIn, tokensOut, price) {
  if (!price) return 0;
  return ((tokensIn || 0) * (price.in || 0) + (tokensOut || 0) * (price.out || 0)) / 1e6;
}

export class Ledger {
  /** @param {{readAll:()=>object[], append:(row:object)=>void}} store */
  constructor(store, { caps = { deepseek: DEEPSEEK_CAP_USD }, now = () => Date.now() } = {}) {
    this.store = store;
    this.caps = { ...caps };
    this.now = now;
    this.rows = store.readAll() || [];
  }
  /** Record one call. Unknown fields are dropped so nothing sensitive can slip in. */
  record({ provider, model, tokensIn = 0, tokensOut = 0, cost = 0, run = "", role = "", estimated = false, status = "ok" }) {
    const row = { at: new Date(this.now()).toISOString(), provider, model, in: tokensIn | 0, out: tokensOut | 0,
      cost: Math.round(cost * 1e7) / 1e7, run: String(run).slice(0, 80), role: String(role).slice(0, 40), status };
    if (estimated) row.estimated = true;
    this.rows.push(row);
    this.store.append(row);
    return row;
  }
  spend(provider) { return this.rows.filter((r) => !provider || r.provider === provider).reduce((s, r) => s + (r.cost || 0), 0); }
  /** Calls in the last `windowMs` (rolling window — conservative for any reset time). */
  count(provider, windowMs = 24 * 3600_000) {
    const since = this.now() - windowMs;
    return this.rows.filter((r) => r.provider === provider && r.status === "ok" && Date.parse(r.at) >= since).length;
  }
  /** Throws LedgerCapError when spend + estimate would pass the provider's cap. */
  check(provider, estimate = 0) {
    const cap = this.caps[provider];
    if (cap == null) return { ok: true, spent: this.spend(provider), cap: null };
    const spent = this.spend(provider);
    if (spent + estimate > cap) throw new LedgerCapError(provider, spent, estimate, cap);
    return { ok: true, spent, cap, left: cap - spent - estimate };
  }
  summary() {
    const by = {};
    for (const r of this.rows) {
      const k = `${r.provider}/${r.model}`;
      const s = (by[k] ||= { calls: 0, in: 0, out: 0, cost: 0 });
      s.calls += 1; s.in += r.in; s.out += r.out; s.cost += r.cost || 0;
    }
    return { calls: this.rows.length, totalUsd: Math.round(this.spend() * 1e4) / 1e4, deepseekUsd: Math.round(this.spend("deepseek") * 1e4) / 1e4, byModel: by };
  }
  slice(run) { return this.rows.filter((r) => r.run === run); }
}

/** In-memory store (browser, tests). */
export function memoryStore(rows = []) {
  const all = [...rows];
  return { readAll: () => [...all], append: (r) => { all.push(r); }, rows: all };
}
