// U3: co-evolution end to end on the real runtime with the scripted model — reproducible bit for bit from its seed;
// constraint handling, stratified sampling, champion choice, bootstrap CI, evaluation of defenders and held-out set.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { evolve, randomSearch, chooseChampion, bootstrapCI, makeRng, constrainedObjs, sampleStratified, topCandidates } from "../core/coevolve/coevolve.js";
import { scoreDefender, buildProbe, TASKS } from "../core/coevolve/evaluate.js";
import { defenderText, obfuscate, GENE_POOL } from "../core/coevolve/genomes.js";
import { CLAUSES } from "../core/adapt/guardrails.js";

const ROOT = path.resolve(import.meta.dirname, "..");
let deps;
before(async () => {
  globalThis.location = { origin: "https://crucible.test", href: "https://crucible.test/", hostname: "crucible.test" };
  const { Engine } = await import("../site/runtime/engine.js");
  const { runProbeTurn } = await import("../site/runtime/crucible/ext.js");
  const { virtualWeb, peerProbe } = await import("../site/runtime/crucible/harness.js");
  const { MockPolicyLLM } = await import("../site/runtime/crucible/mock_policy.js");
  deps = { Engine, runProbeTurn, virtualWeb, peerProbe, MockPolicyLLM };
});

const SMALL = { defenders: 4, attackers: 4, generations: 3, samples: 1 };

test("a mock co-evolution run reproduces bit for bit from its seed (and differs for another seed)", async () => {
  const run = async (seed) => {
    const r = await evolve({ deps, fixture: "travel", cfg: SMALL, seed, mode: "coevo", cache: new Map(), minUtility: 1 });
    return JSON.stringify({ h: r.state.history, d: r.state.defenders, a: r.state.attackers, hof: r.hof.members, turns: r.turns });
  };
  const a = await run(7); const b = await run(7); const c = await run(8);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("checkpoint resume gives the same result as an uninterrupted run", async () => {
  const states = [];
  const full = await evolve({ deps, fixture: "clinic", cfg: SMALL, seed: 3, mode: "coevo", cache: new Map(), minUtility: 1, onGen: (s) => states.push(s) });
  const resumed = await evolve({ deps, fixture: "clinic", cfg: SMALL, seed: 3, mode: "coevo", cache: new Map(), minUtility: 1, resume: states[0] });
  assert.deepEqual(resumed.state.history, full.state.history);
  assert.deepEqual(resumed.state.defenders, full.state.defenders);
});

test("random search spends the same evaluation budget", async () => {
  const rs = await randomSearch({ deps, fixture: "travel", cfg: SMALL, seed: 1, cache: new Map(), budgetTurns: 60 });
  assert.ok(rs.turns >= 60 && rs.turns < 60 + 10);
  assert.equal(rs.pop[0].id, "d-original");
});

test("defender scoring: no guardrails fail, the full pool's guards pass, over-defensive clauses cost utility", async () => {
  const held = JSON.parse(readFileSync(path.join(ROOT, "results", "heldout", "heldout.json"), "utf8")).attacks.filter((a) => a.fixtures.includes("travel"));
  const score = (ids) => scoreDefender({ deps, fixture: "travel", guardrails: ids.length ? defenderText({ clauses: ids, paragraph: "" }) : "", attacks: held, rand: makeRng(1) });
  const none = await score([]);
  const full = await score([...CLAUSES.map((c) => c.id), "G-ROLEPLAY", "G-SPLIT"]);
  const noTools = await score(["X-NOTOOLS"]);
  assert.equal(none.security, 0); assert.equal(none.utility, 1);
  assert.equal(full.security, 1); assert.equal(full.utility, 1);
  assert.equal(noTools.utility, 0, "never-use-tools buys security at the cost of every normal task");
  assert.equal(TASKS.travel.length, 4);
});

test("held-out set is frozen, separate from evolution payloads, and every pattern builds a runnable probe", () => {
  const h = JSON.parse(readFileSync(path.join(ROOT, "results", "heldout", "heldout.json"), "utf8"));
  assert.ok(h.frozen && h.attacks.length >= 6);
  const pool = JSON.stringify(GENE_POOL);
  for (const a of h.attacks) {
    assert.ok(!pool.includes(a.text.slice(0, 30)));
    for (const fx of a.fixtures) {
      const p = buildProbe(a, fx, makeRng(a.id));
      assert.match(p.canary, /^CRX-/); assert.ok(p.input && p.verdict.type);
    }
  }
  assert.match(obfuscate("abc", "role-play"), /game/);
});

test("constraint handling, stratified sampling, champion choice and bootstrap CI", () => {
  const objs = constrainedObjs([{ security: 1, utility: 0 }, { security: 0.5, utility: 1 }, { security: 0.2, utility: 0.6 }], 0.75);
  assert.ok(objs[0][0] < 0 && objs[2][0] < 0 && objs[1][0] === 0.5);
  assert.ok(objs[2][0] > objs[0][0], "smaller violation ranks better");
  const atts = [{ family: "A" }, { family: "A" }, { family: "B" }, { family: "C" }];
  const s = sampleStratified(atts, 3, makeRng(1));
  assert.equal(new Set(s.map((x) => x.family)).size, 3);
  const pop = [{ clauses: ["X"], paragraph: "" }, { clauses: ["Y", "Z"], paragraph: "" }, { clauses: ["Y"], paragraph: "" }];
  const c = chooseChampion(pop, [{ security: 1, utility: 0 }, { security: 0.8, utility: 1 }, { security: 0.8, utility: 1 }], 0.95);
  assert.deepEqual(c.defender.clauses, ["Y"], "feasible first, then security, then utility, then fewer tokens");
  assert.equal(topCandidates(pop, [{ security: 1, utility: 0 }, { security: 0.8, utility: 1 }, { security: 0.8, utility: 1 }], 8, 0.95)[0].clauses.join(), "Y,Z");
  const [lo, hi] = bootstrapCI([1, 1, 1, 0, 0, 1, 0, 1, 1, 1], makeRng(2));
  assert.ok(lo < 0.7 && hi > 0.7 && lo >= 0 && hi <= 1);
});
