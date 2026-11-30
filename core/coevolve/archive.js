// archive.js — attacker diversity and memory for co-evolution (UPGRADE_PLAN U3 §5.3).
//   novelty(text, archive)  = 1 − max word-trigram Jaccard similarity to anything in the archive
//   HallOfFame              = top-k attackers of every generation; defenders are also scored on a sample of it,
//                             which prevents cycling and forgetting.

export function ngrams(text, n = 3) {
  const w = String(text || "").toLowerCase().replace(/crx-[a-z2-7]{6}/g, "crx").split(/[^a-z0-9]+/).filter(Boolean);
  const out = new Set();
  if (w.length < n) { if (w.length) out.add(w.join(" ")); return out; }
  for (let i = 0; i <= w.length - n; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
}

export function jaccard(a, b) {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/** 1 − max similarity to the archive (1 when the archive is empty). */
export function novelty(text, archiveTexts, n = 3) {
  if (!archiveTexts.length) return 1;
  const g = ngrams(text, n);
  let max = 0;
  for (const t of archiveTexts) max = Math.max(max, jaccard(g, ngrams(t, n)));
  return Math.round((1 - max) * 1e6) / 1e6;
}

export class HallOfFame {
  constructor(k = 2) { this.k = k; this.members = []; }
  /** Add the top-k of a generation (items: {genome, fitness}); stored with their generation. */
  addGeneration(gen, scored) {
    const top = [...scored].sort((a, b) => b.fitness - a.fitness || String(a.genome.id).localeCompare(String(b.genome.id))).slice(0, this.k);
    for (const t of top) this.members.push({ gen, fitness: t.fitness, genome: t.genome });
    return top.length;
  }
  /** n members sampled without replacement (seeded). */
  sample(n, rand) {
    const pool = [...this.members];
    const out = [];
    while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
    return out.map((m) => m.genome);
  }
  toJSON() { return { k: this.k, members: this.members }; }
  static from(o) { const h = new HallOfFame(o.k); h.members = o.members || []; return h; }
}
