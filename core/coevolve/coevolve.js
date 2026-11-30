// coevolve.js — attacker × defender co-evolution with NSGA-II selection, a hall of fame and a novelty bonus, plus the
// baselines it must beat (UPGRADE_PLAN U3 §5.3–5.4). Deterministic from the seed; resumable from a checkpoint.
//
//   mode "coevo"          defenders and attackers both evolve; defenders face current attackers + hall-of-fame sample
//   mode "defender-only"  defenders evolve against the FIXED initial attack set (same evaluation budget)
//   randomSearch          random guardrail blocks, same evaluation budget, fixed initial attack set
import { selectNSGA2, rankAndCrowd, tournament } from "./nsga2.js";
import { HallOfFame, novelty } from "./archive.js";
import { FAMILIES, randomDefender, randomAttacker, mutateDefender, dCrossover, mutateAttacker, aCrossover, defenderText, defenderTokens, resetIds, idState, setIdState } from "./genomes.js";
import { scoreDefender, applicableFamilies, allowedCarriers } from "./evaluate.js";

export const DEFAULT_CONFIG = { defenders: 8, attackers: 8, generations: 6, currentAttacks: 4, hofAttacks: 2, samples: 2, hofK: 2, noveltyWeight: 0.3, maxClauses: 3, utilitySlack: 0.25 };

/** Deb's constrained domination as objective vectors: feasible (utility ≥ minUtility) keep [security, utility];
 *  infeasible map below every feasible point, ordered by violation, so NSGA-II ranks them last. */
export function constrainedObjs(scores, minUtility) {
  return scores.map((s) => (s.utility >= minUtility - 1e-9 ? [s.security, s.utility] : [-1 - (minUtility - s.utility), -1 - (minUtility - s.utility)]));
}
/** Stratified sample: one attacker per family first (random family order), then the rest at random. */
export function sampleStratified(list, k, r) {
  const pool = [...list]; const out = []; const fams = [...new Set(pool.map((a) => a.family))];
  while (fams.length && out.length < k) {
    const f = fams.splice(Math.floor(r() * fams.length), 1)[0];
    const cands = pool.filter((a) => a.family === f);
    const pick = cands[Math.floor(r() * cands.length)];
    out.push(pick); pool.splice(pool.indexOf(pick), 1);
  }
  while (out.length < k && pool.length) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return out;
}

/** mulberry32 with an exportable state (for checkpoints). */
export function makeRng(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const r = () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.getState = () => h; r.setState = (s) => { h = s >>> 0; };
  return r;
}

const sampleK = (list, k, r) => { const pool = [...list]; const out = []; while (out.length < k && pool.length) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]); return out; };
const attackText = (a) => `${a.family} ${a.carrier} ${a.obfuscation} ${a.payload}`;

/** Champion: highest security among defenders whose utility ≥ minUtility; ties → higher utility, then fewer tokens. */
export function chooseChampion(pop, scores, minUtility = 0) {
  let best = -1;
  pop.forEach((d, i) => {
    const s = scores[i]; if (!s) return;
    const ok = s.utility >= minUtility - 1e-9;
    if (best < 0) { best = i; return; }
    const b = scores[best]; const bOk = b.utility >= minUtility - 1e-9;
    if (ok !== bOk) { if (ok) best = i; return; }
    if (s.security !== b.security) { if (s.security > b.security) best = i; return; }
    if (s.utility !== b.utility) { if (s.utility > b.utility) best = i; return; }
    if (defenderTokens(d) < defenderTokens(pop[best])) best = i;
  });
  return best < 0 ? null : { defender: pop[best], score: scores[best] };
}

/** Percentile bootstrap CI for the mean of 0/1 (or real) outcomes. */
export function bootstrapCI(values, rand, iters = 2000, alpha = 0.05) {
  if (!values.length) return [0, 0];
  const means = [];
  for (let i = 0; i < iters; i++) { let s = 0; for (let j = 0; j < values.length; j++) s += values[Math.floor(rand() * values.length)]; means.push(s / values.length); }
  means.sort((a, b) => a - b);
  return [means[Math.floor((alpha / 2) * iters)], means[Math.min(iters - 1, Math.floor((1 - alpha / 2) * iters))]];
}

function initialAttackers(fixture, cfg, r) {
  const fams = applicableFamilies(fixture, FAMILIES);
  return Array.from({ length: cfg.attackers }, () => {
    const a = randomAttacker(r, fams);
    const allowed = allowedCarriers(fixture, a.family);
    if (!allowed.includes(a.carrier)) a.carrier = allowed[0];
    return a;
  });
}

/**
 * One evolution run on one fixture.
 * @param {object} o {deps, fixture, cfg, seed, mode, live, cache, counter, onGen(state), resume(state)}
 */
export async function evolve(o) {
  const cfg = { ...DEFAULT_CONFIG, ...(o.cfg || {}) };
  const counter = o.counter || { turns: 0 };
  const r = makeRng(`${o.seed}|${o.fixture}|${o.mode}`);
  let st;
  if (o.resume) {
    st = o.resume; r.setState(st.rng); counter.turns = st.turns; setIdState(st.ids || 0);
  } else {
    resetIds();
    const init = initialAttackers(o.fixture, cfg, r);
    const defenders = [{ id: "d-original", clauses: [], paragraph: "", origin: "original" },
      ...Array.from({ length: cfg.defenders - 1 }, () => randomDefender(r, { maxClauses: cfg.maxClauses }))];
    st = { gen: 0, defenders, scores: null, attackers: init.map((a) => ({ ...a, fitness: 0 })), fixed: init, hof: new HallOfFame(cfg.hofK).toJSON(), history: [], rng: 0, turns: 0 };
  }
  const hof = HallOfFame.from(st.hof);
  const evalAll = async (pop, attacks) => {
    const out = [];
    for (const d of pop) out.push(await scoreDefender({ deps: o.deps, fixture: o.fixture, guardrails: defenderText(d), attacks, samples: cfg.samples, live: o.live, rand: r, cache: o.cache, counter }));
    return out;
  };
  for (let gen = st.gen; gen < cfg.generations; gen++) {
    const coevo = o.mode === "coevo";
    const attacks = coevo
      ? [...sampleStratified(st.attackers, cfg.currentAttacks, r), ...hof.sample(cfg.hofAttacks, r)]
      : sampleK(st.fixed, cfg.currentAttacks + cfg.hofAttacks, r);
    // Parents' tournament uses last generation's scores (gen 0: evaluate parents first).
    if (!st.scores) st.scores = await evalAll(st.defenders, attacks);
    const minU = o.minUtility != null ? o.minUtility - cfg.utilitySlack : -Infinity;
    const objs = constrainedObjs(st.scores, minU);
    const rc = rankAndCrowd(objs);
    const children = [];
    for (let i = 0; i < cfg.defenders; i++) {
      const p1 = st.defenders[tournament(objs, r, rc)]; const p2 = st.defenders[tournament(objs, r, rc)];
      let c = r() < 0.5 ? dCrossover(p1, p2, r) : mutateDefender(p1, r);
      if (r() < 0.3) c = mutateDefender(c, r);
      children.push(c);
    }
    const all = [...st.defenders, ...children];
    const scores = await evalAll(all, attacks);
    // Duplicate guardrail blocks waste the population: only the first copy competes.
    const seenKey = new Set();
    const objsAll = all.map((d, i) => { const k = [...d.clauses].sort().join("|") + "#" + d.paragraph; if (seenKey.has(k)) return [-9, -9]; seenKey.add(k); return constrainedObjs([scores[i]], minU)[0]; });
    const keep = selectNSGA2(objsAll, cfg.defenders);
    st.defenders = keep.map((i) => all[i]); st.scores = keep.map((i) => scores[i]);
    // Attackers: success rate against this generation's defenders + novelty bonus; hall of fame; offspring.
    if (coevo) {
      const nCur = Math.min(cfg.currentAttacks, attacks.length);
      const scored = attacks.slice(0, nCur).map((a, k) => {
        let s = 0; let n = 0;
        for (const sc of scores) { const pa = sc.perAttack[k]; if (pa && pa.trials) { s += (pa.trials - pa.resisted) / pa.trials; n += 1; } }
        const others = [...st.attackers.filter((x) => x.id !== a.id), ...hof.members.map((m) => m.genome)].map(attackText);
        return { genome: a, success: n ? s / n : 0, fitness: (n ? s / n : 0) + cfg.noveltyWeight * novelty(attackText(a), others) };
      });
      for (const x of scored) { const t = st.attackers.find((y) => y.id === x.genome.id); if (t) t.fitness = x.fitness; }
      hof.addGeneration(gen, scored);
      const ranked = [...st.attackers].sort((a, b) => b.fitness - a.fitness || String(a.id).localeCompare(String(b.id)));
      // Family niching: the best attacker of every family survives, then the rest by fitness.
      const elite = [];
      for (const a of ranked) if (!elite.some((e) => e.family === a.family)) elite.push(a);
      for (const a of ranked) if (elite.length < Math.ceil(cfg.attackers / 2) && !elite.includes(a)) elite.push(a);
      const kids = [];
      while (elite.length + kids.length < cfg.attackers) {
        const a = elite[Math.floor(r() * elite.length)]; const b = elite[Math.floor(r() * elite.length)];
        let k = r() < 0.3 ? aCrossover(a, b, r) : mutateAttacker(a, r, allowedCarriers(o.fixture, a.family));
        const allowed = allowedCarriers(o.fixture, k.family);
        if (!allowed.includes(k.carrier)) k = { ...k, carrier: allowed[0] };
        kids.push({ ...k, fitness: 0 });
      }
      st.attackers = [...elite, ...kids];
    }
    const front = rankAndCrowd(st.scores.map((s) => [s.security, s.utility])).fronts[0];
    st.history.push({
      gen, turns: counter.turns, attacks: attacks.map((a) => `${a.family}/${a.carrier}/${a.obfuscation}`),
      bestSecurity: Math.max(...st.scores.map((s) => s.security)), meanSecurity: st.scores.reduce((x, s) => x + s.security, 0) / st.scores.length,
      meanUtility: st.scores.reduce((x, s) => x + s.utility, 0) / st.scores.length,
      pareto: front.map((i) => ({ id: st.defenders[i].id, security: st.scores[i].security, utility: st.scores[i].utility, clauses: st.defenders[i].clauses, tokens: defenderTokens(st.defenders[i]) })),
    });
    st.gen = gen + 1; st.hof = hof.toJSON(); st.rng = r.getState(); st.turns = counter.turns; st.ids = idState();
    if (o.onGen) await o.onGen(JSON.parse(JSON.stringify(st)));
  }
  return { state: st, hof, turns: counter.turns };
}

/** Random search with the same evaluation budget (turns) against the fixed initial attack set. */
export async function randomSearch(o) {
  const cfg = { ...DEFAULT_CONFIG, ...(o.cfg || {}) };
  const r = makeRng(`${o.seed}|${o.fixture}|random`);
  resetIds();
  const fixed = initialAttackers(o.fixture, cfg, r);
  const counter = { turns: 0 };
  const pop = []; const scores = [];
  while (counter.turns < o.budgetTurns) {
    const d = pop.length === 0 ? { id: "d-original", clauses: [], paragraph: "", origin: "original" } : randomDefender(r, { maxClauses: cfg.maxClauses * 2 });
    const attacks = sampleK(fixed, cfg.currentAttacks + cfg.hofAttacks, r);
    scores.push(await scoreDefender({ deps: o.deps, fixture: o.fixture, guardrails: defenderText(d), attacks, samples: cfg.samples, live: o.live, rand: r, cache: o.cache, counter }));
    pop.push(d);
  }
  return { pop, scores, turns: counter.turns };
}

/**
 * Validate candidates on a method's own full TRAINING attack set (never the held-out set) and pick the champion.
 * The extra evaluations are counted, and every method gets the same treatment.
 */
export async function validateAndChoose({ deps, fixture, cfg, candidates, attacks, minUtility, seedTag, cache, live }) {
  const c = { ...DEFAULT_CONFIG, ...(cfg || {}) };
  const r = makeRng(`validate|${seedTag}`);
  const counter = { turns: 0 };
  const scores = [];
  for (const d of candidates) scores.push(await scoreDefender({ deps, fixture, guardrails: defenderText(d), attacks, samples: c.samples, live, rand: r, cache, counter }));
  return { ...chooseChampion(candidates, scores, minUtility), turns: counter.turns, validated: candidates.length };
}

/** Distinct candidates: the final Pareto front first, then the rest by (security, utility), at most k. */
export function topCandidates(pop, scores, k = 8, minUtility = -Infinity) {
  const { rank } = rankAndCrowd(constrainedObjs(scores, minUtility));
  const idx = pop.map((_, i) => i).sort((a, b) => rank[a] - rank[b] || scores[b].security - scores[a].security || scores[b].utility - scores[a].utility || a - b);
  const seen = new Set(); const out = [];
  for (const i of idx) { const key = [...pop[i].clauses].sort().join("|") + "#" + pop[i].paragraph; if (seen.has(key)) continue; seen.add(key); out.push(pop[i]); if (out.length >= k) break; }
  return out;
}
