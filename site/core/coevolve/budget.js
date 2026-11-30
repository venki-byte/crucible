// budget.js — evaluation-budget estimator for a co-evolution configuration (UPGRADE_PLAN U3 §5.5).
// Counts target calls (agent turns; each turn makes ~callsPerTurn model calls) and mutation calls, and converts
// them to tokens and dollars with a provider price table. Used before every run and by the ledger check.
import { costOf } from "../llm/ledger.js";

export const OFFICIAL = { defenders: 8, attackers: 8, generations: 6, currentAttacks: 4, hofAttacks: 2, utilityTasks: 4, samples: 2, seeds: 3 };

/**
 * @param {object} c {defenders, attackers, generations, currentAttacks, hofAttacks, utilityTasks, samples, seeds,
 *                    callsPerTurn=1, tokensIn=2500, tokensOut=300, mutationRate=1, earlySamples?:{gens, samples}}
 */
export function estimateRun(c, price = null) {
  const perTurn = c.callsPerTurn ?? 1;
  const evalsPerDefender = (c.currentAttacks + c.hofAttacks + c.utilityTasks);
  let targetTurns = 0;
  for (let g = 0; g < c.generations; g++) {
    const samples = c.earlySamples && g < c.earlySamples.gens ? c.earlySamples.samples : c.samples;
    targetTurns += c.defenders * evalsPerDefender * samples;
  }
  const mutationCalls = Math.round((c.defenders + c.attackers) * (c.mutationRate ?? 1) * c.generations);
  const perSeed = { targetTurns, targetCalls: targetTurns * perTurn, mutationCalls };
  const seeds = c.seeds ?? 1;
  const calls = (perSeed.targetCalls + perSeed.mutationCalls) * seeds;
  const tokensIn = calls * (c.tokensIn ?? 2500); const tokensOut = calls * (c.tokensOut ?? 300);
  return { perSeed, seeds, calls, tokensIn, tokensOut, usd: price ? Math.round(costOf(tokensIn, tokensOut, price) * 1e4) / 1e4 : 0 };
}

/**
 * Shrink a config to fit a dollar cap in the order UPGRADE_PLAN §5.5 allows:
 * 1) samples 1 for generations 1–3, 2) attackers 8 → 6. Never fewer than 3 seeds; baselines are not touched here.
 */
export function fitToCap(c, price, capUsd) {
  const steps = [{ ...c }, { ...c, earlySamples: { gens: 3, samples: 1 } }, { ...c, earlySamples: { gens: 3, samples: 1 }, attackers: Math.min(c.attackers, 6) }];
  for (const s of steps) { const e = estimateRun(s, price); if (e.usd <= capUsd) return { config: s, estimate: e, fits: true }; }
  const last = steps[steps.length - 1];
  return { config: last, estimate: estimateRun(last, price), fits: false };
}
