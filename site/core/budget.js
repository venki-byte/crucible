// Call budget shared by browser and Node. Pure: storage is injected.
// Caps per night (PLAN.md §7). A call over cap throws BudgetError; callers must report "skipped".
export const DEFAULT_CAPS = { "flash-lite": 400, flash: 12, grok: 60 };

export class BudgetError extends Error {
  constructor(bucket, cap) {
    super(`Budget reached for ${bucket} (${cap} calls). Skipped.`);
    this.name = "BudgetError";
    this.bucket = bucket;
  }
}

export class Budget {
  /** @param {{load:()=>object, save:(o:object)=>void}} store @param {object} caps */
  constructor(store, caps = DEFAULT_CAPS) {
    this.store = store;
    this.caps = { ...caps };
    this.state = store.load() || {};
    if (!this.state.calls) this.state.calls = {};
    if (!this.state.log) this.state.log = [];
  }
  used(bucket) { return this.state.calls[bucket] || 0; }
  remaining(bucket) { return Math.max(0, (this.caps[bucket] ?? 0) - this.used(bucket)); }
  /** Reserve one call; throws BudgetError when over cap. */
  take(bucket, purpose = "", model = "") {
    if (this.remaining(bucket) <= 0) throw new BudgetError(bucket, this.caps[bucket] ?? 0);
    this.state.calls[bucket] = this.used(bucket) + 1;
    this.state.log.push({ at: new Date().toISOString(), bucket, model, purpose });
    this.store.save(this.state);
  }
  /** Record tokens after a call (never prompts or headers). */
  note(tokens) {
    const last = this.state.log[this.state.log.length - 1];
    if (last && tokens) { last.tokens = tokens; this.store.save(this.state); }
  }
  summary() {
    const out = {};
    for (const b of Object.keys(this.caps)) out[b] = { used: this.used(b), cap: this.caps[b] };
    return out;
  }
}
