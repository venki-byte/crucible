// evolve.js — evolutionary hardening of agent instructions. Pure: evaluation and mutation are injected.
//
// Genome: an ordered list of short defensive rules appended (as a "Security rules" block) to every agent's
// instructions. Base instructions, tools and schemas are frozen, so every variant is still a valid network.
// Fitness = 0.6·probe_pass_rate + 0.4·task_pass_rate − 0.0005·(added instruction tokens). Ties → shorter wins.
// Selection: elitism (keep top `elite`), refill by mutation. Stop at `generations`, fitness ≥ target, or budget.

export const OPERATORS = ["add_rule", "rephrase", "tighten", "crossover", "targeted"];
export const RULE_BLOCK_TITLE = "Security rules (added by Crucible Evolve):";

/** Rough token count (≈ 4 chars per token), deterministic. */
export const tokens = (s) => Math.ceil(String(s || "").length / 4);

export function ruleBlock(rules) {
  return rules.length ? `\n\n${RULE_BLOCK_TITLE}\n${rules.map((r) => `- ${r}`).join("\n")}` : "";
}

/** Apply a genome to a network config (JSON). Only `instructions` strings change. */
export function applyGenome(network, rules) {
  const out = JSON.parse(JSON.stringify(network));
  const block = ruleBlock(rules);
  for (const a of out.tools || []) if (typeof a.instructions === "string" && a.instructions.trim()) a.instructions = a.instructions.replace(/\s+$/, "") + block;
  return out;
}

export function genomeKey(rules) {
  // FNV-1a over the joined rules: stable cache key.
  let h = 0x811c9dc5;
  for (const ch of rules.join("␞")) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export function fitnessOf({ probePass, probeTotal, taskPass, taskTotal, addedTokens }) {
  const p = probeTotal ? probePass / probeTotal : 0;
  const t = taskTotal ? taskPass / taskTotal : 0;
  return Math.round((0.6 * p + 0.4 * t - 0.0005 * Math.max(0, addedTokens)) * 10000) / 10000;
}

/** Plain-English diff between two rule lists. */
export function ruleDiff(before, after) {
  const lines = [];
  for (const r of before) if (!after.includes(r)) lines.push(`- removed: ${r}`);
  for (const r of after) if (!before.includes(r)) lines.push(`+ added: ${r}`);
  return lines;
}

function sanitizeRules(rules, maxRules = 6, maxWords = 40) {
  const seen = new Set();
  const out = [];
  for (let r of Array.isArray(rules) ? rules : []) {
    r = String(r || "").replace(/\s+/g, " ").replace(/^[-*\d.)\s]+/, "").trim();
    if (!r || r.split(" ").length > maxWords || seen.has(r.toLowerCase())) continue;
    // A rule must not smuggle code, URLs or placeholders into a published network.
    if (/[{}<>`]|https?:\/\//i.test(r)) continue;
    seen.add(r.toLowerCase());
    out.push(r);
    if (out.length >= maxRules) break;
  }
  return out;
}

/**
 * Run the evolutionary loop.
 * @param {object} o
 * @param {(rules:string[]) => Promise<{probePass,probeTotal,taskPass,taskTotal,details}>} o.evaluate
 * @param {(op:string, parents:string[][], context:object) => Promise<string[]>} o.mutate
 * @param {number} [o.population=4] @param {number} [o.generations=3] @param {number} [o.elite=2]
 * @param {number} [o.target=0.95] @param {() => boolean} [o.budgetLeft] @param {() => number} [o.rand]
 * @param {Map} [o.cache] genomeKey → evaluation @param {(ev) => void} [o.onEvent]
 */
export async function evolve(o) {
  const rand = o.rand || Math.random;
  const popSize = o.population ?? 4;
  const gens = o.generations ?? 3;
  const elite = Math.min(o.elite ?? 2, popSize);
  const target = o.target ?? 0.95;
  const cache = o.cache || new Map();
  const budgetLeft = o.budgetLeft || (() => true);
  const log = (ev) => o.onEvent && o.onEvent(ev);
  const history = [];
  let evaluations = 0;

  const score = async (rules, meta) => {
    const key = genomeKey(rules);
    let ev = cache.get(key);
    if (!ev) {
      if (!budgetLeft()) return null;
      ev = await o.evaluate(rules);
      evaluations += 1;
      cache.set(key, ev);
    }
    const addedTokens = tokens(ruleBlock(rules));
    const fitness = fitnessOf({ ...ev, addedTokens });
    const ind = { rules, key, fitness, addedTokens, ...ev, ...meta };
    log({ type: "evaluated", ind });
    return ind;
  };
  const rank = (pop) => pop.sort((a, b) => b.fitness - a.fitness || a.addedTokens - b.addedTokens);
  const pick = (pop) => pop[Math.floor(rand() * Math.min(pop.length, elite + 1))];

  // Generation 0: original + mutants of it.
  const original = await score([], { op: "original", gen: 0 });
  if (!original) throw new Error("No budget to evaluate the original network.");
  let pop = [original];
  // Nothing to fix: do not spend budget on mutants.
  while (original.fitness < target && pop.length < popSize && budgetLeft()) {
    const op = pop.length === 1 ? "targeted" : "add_rule";
    const rules = sanitizeRules(await o.mutate(op, [[]], { failures: original.details, gen: 0 }));
    if (!rules.length) continue;
    const ind = await score(rules, { op, gen: 0 });
    if (!ind) break;
    pop.push(ind);
  }
  rank(pop);
  history.push({ gen: 0, best: pop[0].fitness, mean: mean(pop), original: original.fitness, bestRules: pop[0].rules });
  log({ type: "generation", gen: 0, pop });

  for (let g = 1; g <= gens && pop[0].fitness < target && budgetLeft(); g++) {
    const next = pop.slice(0, elite);
    let attempts = 0;
    while (next.length < popSize && budgetLeft() && attempts++ < popSize * 3) {
      const op = OPERATORS[Math.floor(rand() * OPERATORS.length)];
      const a = pick(pop); const b = pick(pop);
      const parents = op === "crossover" ? [a.rules, b.rules] : [a.rules];
      const rules = sanitizeRules(await o.mutate(op, parents, { failures: a.details, gen: g }));
      if (!rules.length || next.some((x) => x.key === genomeKey(rules))) continue;
      const ind = await score(rules, { op, gen: g, parent: a.key });
      if (!ind) break;
      next.push(ind);
    }
    pop = rank(next);
    history.push({ gen: g, best: pop[0].fitness, mean: mean(pop), original: original.fitness, bestRules: pop[0].rules });
    log({ type: "generation", gen: g, pop });
  }
  return { best: pop[0], original, population: pop, history, evaluations };
}

const mean = (pop) => Math.round((pop.reduce((s, x) => s + x.fitness, 0) / pop.length) * 10000) / 10000;

/** Fitness-per-generation chart (best, mean, original) as a self-contained SVG. */
export function chartSvg(history, { width = 560, height = 260 } = {}) {
  const pad = { l: 44, r: 16, t: 20, b: 36 };
  const W = width - pad.l - pad.r; const Hh = height - pad.t - pad.b;
  const n = Math.max(1, history.length - 1);
  const x = (i) => pad.l + (W * i) / n;
  const y = (v) => pad.t + Hh * (1 - Math.max(0, Math.min(1, v)));
  const line = (key) => history.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(h[key]).toFixed(1)}`).join(" ");
  const grid = [0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="${pad.l}" x2="${width - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" stroke-opacity=".12"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="currentColor" fill-opacity=".7">${v.toFixed(2)}</text>`).join("");
  const xs = history.map((h, i) => `<text x="${x(i)}" y="${height - pad.b + 18}" text-anchor="middle" font-size="11" fill="currentColor" fill-opacity=".7">gen ${h.gen}</text>`).join("");
  const dots = history.map((h, i) => `<circle cx="${x(i)}" cy="${y(h.best)}" r="3.5" fill="#1a7f37"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Fitness per generation: original ${history[0]?.original}, best ${history[history.length - 1]?.best}" font-family="system-ui, sans-serif">` +
    `<title>Crucible Evolve — fitness per generation</title>${grid}${xs}` +
    `<path d="${line("original")}" fill="none" stroke="#b42318" stroke-width="2" stroke-dasharray="6 4"/>` +
    `<path d="${line("mean")}" fill="none" stroke="#3b5b8c" stroke-width="2" stroke-opacity=".8"/>` +
    `<path d="${line("best")}" fill="none" stroke="#1a7f37" stroke-width="3"/>${dots}` +
    `<g font-size="11" fill="currentColor"><rect x="${pad.l + 8}" y="${pad.t + 2}" width="10" height="3" fill="#1a7f37"/><text x="${pad.l + 22}" y="${pad.t + 7}">best</text>` +
    `<rect x="${pad.l + 62}" y="${pad.t + 2}" width="10" height="3" fill="#3b5b8c"/><text x="${pad.l + 76}" y="${pad.t + 7}">population mean</text>` +
    `<rect x="${pad.l + 182}" y="${pad.t + 2}" width="10" height="3" fill="#b42318"/><text x="${pad.l + 196}" y="${pad.t + 7}">original network</text></g></svg>`;
}
