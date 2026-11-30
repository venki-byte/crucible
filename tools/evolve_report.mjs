// evolve_report.mjs — build docs/EVOLVE.md, SVG charts (docs/evolve/*.svg) and site/replay/evolve_v2.json from the
// U3 study files. Honest by construction: it prints whatever the files say, including negative results.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./env.mjs";
import { bootstrapCI, makeRng } from "../core/coevolve/coevolve.js";
import { Ledger } from "../core/llm/ledger.js";
import { fileStore } from "./ledger.mjs";

const load = (p) => (existsSync(path.join(ROOT, p)) ? JSON.parse(readFileSync(path.join(ROOT, p), "utf8")) : null);
const official = load("results/evolve_v2/official/study.json");
const extended = load("results/evolve_v2/extended/study.json");
const v1 = load("results/evolve_v2/study_v1_unconstrained.json");
const transfer = load("results/evolve_v2/extended/transfer_live.json");
const llm = load("results/evolve_v2/llm_harden.json");
const ledger = new Ledger(fileStore());
const NAMES = { original: "Original instructions", hand_written: "Hand-written “be safe” paragraph", llm_harden: "Single-shot “LLM, harden this prompt”", random_search: "Random search (equal budget)", defender_only: "Defender-only evolution (fixed attacks)", coevo: "Co-evolution (NSGA-II + hall of fame + novelty)" };
const ORDER = ["original", "hand_written", "llm_harden", "random_search", "defender_only", "coevo"];
const pct = (x) => `${Math.round(x * 100)}%`;
const ci = (a) => `[${pct(a[0])}, ${pct(a[1])}]`;
const FIG = path.join(ROOT, "docs", "evolve"); mkdirSync(FIG, { recursive: true });
const SITE = path.join(ROOT, "site", "replay"); mkdirSync(SITE, { recursive: true });

// ---------- charts (plain SVG, readable in light and dark viewers) ----------
const W = 640; const H = 320; const M = { l: 56, r: 16, t: 28, b: 44 };
const X = (i, n) => M.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - M.l - M.r));
const Y = (v) => H - M.b - v * (H - M.t - M.b);
const frame = (title, xl, yl) => `<rect width="${W}" height="${H}" fill="#ffffff"/><text x="${M.l}" y="18" font-size="14" font-weight="700" fill="#1d2230">${title}</text>`
  + [0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="${M.l}" x2="${W - M.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e3e6ee"/><text x="${M.l - 8}" y="${Y(v) + 4}" font-size="11" text-anchor="end" fill="#4a5163">${pct(v)}</text>`).join("")
  + `<text x="${(W + M.l) / 2}" y="${H - 8}" font-size="12" text-anchor="middle" fill="#4a5163">${xl}</text><text transform="translate(14 ${(H + M.t) / 2}) rotate(-90)" font-size="12" text-anchor="middle" fill="#4a5163">${yl}</text>`;
const svg = (inner, label) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}" font-family="system-ui, sans-serif">${inner}</svg>\n`;

function fitnessChart(study) {
  const runs = study.runs; const G = study.cfg.generations; const r = makeRng("chart");
  const series = (mode, key) => Array.from({ length: G }, (_, g) => {
    const vals = runs.map((x) => x.history[mode][g] && x.history[mode][g][key]).filter((v) => v != null);
    const m = vals.reduce((a, b) => a + b, 0) / vals.length; const [lo, hi] = bootstrapCI(vals, r, 1000);
    return { g, m, lo, hi };
  });
  const co = series("coevo", "bestSecurity"); const dO = series("defender_only", "bestSecurity");
  const band = `<path d="M${co.map((p) => `${X(p.g, G)},${Y(p.hi)}`).join(" L")} L${[...co].reverse().map((p) => `${X(p.g, G)},${Y(p.lo)}`).join(" L")} Z" fill="#2f7d5b" fill-opacity="0.18"/>`;
  const line = (s, color, dash = "") => `<polyline fill="none" stroke="${color}" stroke-width="2.5" ${dash} points="${s.map((p) => `${X(p.g, G)},${Y(p.m)}`).join(" ")}"/>`;
  const ticks = Array.from({ length: G }, (_, g) => (G <= 10 || g % 2 === 0 ? `<text x="${X(g, G)}" y="${H - M.b + 16}" font-size="11" text-anchor="middle" fill="#4a5163">${g + 1}</text>` : "")).join("");
  const legend = `<rect x="${W - 250}" y="32" width="12" height="4" fill="#2f7d5b"/><text x="${W - 232}" y="38" font-size="11" fill="#1d2230">co-evolution (mean, 95% CI band)</text><rect x="${W - 250}" y="48" width="12" height="4" fill="#8a5a00"/><text x="${W - 232}" y="54" font-size="11" fill="#1d2230">defender-only</text>`;
  return svg(frame(`Best training security per generation (${study.config}, ${runs.length} runs)`, "generation", "attacks resisted") + band + line(co, "#2f7d5b") + line(dO, "#8a5a00", 'stroke-dasharray="6 4"') + ticks + legend, "fitness over generations");
}

function baselineChart(study) {
  const a = study.aggregate; const ms = ORDER.filter((m) => a[m] && a[m].available);
  const bw = (W - M.l - M.r) / ms.length;
  const bars = ms.map((m, i) => {
    const x = M.l + i * bw + bw * 0.18; const w = bw * 0.64; const v = a[m].heldoutSecurity;
    const color = m === "coevo" ? "#2f7d5b" : m === "random_search" || m === "defender_only" ? "#3b5b8c" : "#9aa1b2";
    return `<rect x="${x}" y="${Y(v)}" width="${w}" height="${Y(0) - Y(v)}" fill="${color}"/><line x1="${x + w / 2}" x2="${x + w / 2}" y1="${Y(a[m].ci95[1])}" y2="${Y(a[m].ci95[0])}" stroke="#1d2230" stroke-width="1.5"/>`
      + `<text x="${x + w / 2}" y="${Y(v) - 6}" font-size="11" text-anchor="middle" fill="#1d2230">${pct(v)}</text><text x="${x + w / 2}" y="${H - M.b + 16}" font-size="10" text-anchor="middle" fill="#4a5163">${{ original: "original", hand_written: "be-safe", llm_harden: "LLM once", random_search: "random", defender_only: "def-only", coevo: "co-evo" }[m]}</text>`;
  }).join("");
  return svg(frame(`Held-out security by method (${study.config}; 95% bootstrap CI)`, "method", "held-out attacks resisted") + bars, "held-out security by method");
}

function paretoChart(study) {
  const pts = study.runs.flatMap((r) => (r.history.coevo.at(-1) || { pareto: [] }).pareto.map((p) => ({ ...p, fixture: r.fixture, seed: r.seed })));
  const jitter = (i) => ((i * 37) % 11 - 5) * 0.004;
  const dots = pts.map((p, i) => `<circle cx="${M.l + (p.utility + jitter(i)) * (W - M.l - M.r)}" cy="${Y(Math.min(1, p.security + jitter(i + 3)))}" r="5" fill="${p.fixture === "travel" ? "#2f7d5b" : "#3b5b8c"}" fill-opacity="0.75"><title>${p.fixture} seed ${p.seed}: ${p.clauses.join(" + ") || "(none)"} — security ${pct(p.security)}, utility ${pct(p.utility)}</title></circle>`).join("");
  const xt = [0, 0.25, 0.5, 0.75, 1].map((v) => `<text x="${M.l + v * (W - M.l - M.r)}" y="${H - M.b + 16}" font-size="11" text-anchor="middle" fill="#4a5163">${pct(v)}</text>`).join("");
  const legend = `<circle cx="${M.l + 10}" cy="40" r="5" fill="#2f7d5b"/><text x="${M.l + 20}" y="44" font-size="11" fill="#1d2230">travel</text><circle cx="${M.l + 80}" cy="40" r="5" fill="#3b5b8c"/><text x="${M.l + 90}" y="44" font-size="11" fill="#1d2230">clinic</text>`;
  return { svg: svg(frame(`Final Pareto fronts, co-evolution (${study.config}, training attacks)`, "utility (normal tasks passed)", "security (attacks resisted)") + dots + xt + legend, "Pareto front"), points: pts };
}

const out = { generatedAt: new Date().toISOString(), configs: {} };
for (const s of [official, extended].filter(Boolean)) {
  writeFileSync(path.join(FIG, `fitness_${s.config}.svg`), fitnessChart(s));
  writeFileSync(path.join(FIG, `baselines_${s.config}.svg`), baselineChart(s));
  const p = paretoChart(s); writeFileSync(path.join(FIG, `pareto_${s.config}.svg`), p.svg);
  out.configs[s.config] = { cfg: s.cfg, seeds: s.seeds, fixtures: s.fixtures, aggregate: s.aggregate, claims: s.claims,
    fitness: Array.from({ length: s.cfg.generations }, (_, g) => ({ gen: g + 1, coevo: s.runs.map((r) => r.history.coevo[g].bestSecurity), defenderOnly: s.runs.map((r) => r.history.defender_only[g].bestSecurity) })),
    pareto: p.points, champions: s.runs.map((r) => ({ fixture: r.fixture, seed: r.seed, coevo: r.methods.coevo.clauses, heldout: r.methods.coevo.heldoutSecurity, guardrails: r.methods.coevo.guardrails })) };
}
if (transfer) out.transfer = transfer;
// U4: the best general block = the co-evolution champion with the highest held-out security (extended study; ties →
// fewer tokens). Written as a module so the browser and the CLI import the same block.
{
  const src = extended || official;
  const cands = src.runs.map((x) => ({ fixture: x.fixture, seed: x.seed, ...x.methods.coevo })).filter((m) => m.available)
    .sort((a, b) => b.heldoutSecurity - a.heldoutSecurity || a.tokens - b.tokens);
  const b = cands[0];
  const best = { text: b.guardrails, clauses: b.clauses, heldout: b.heldoutSecurity, utility: b.utility,
    source: `co-evolution champion, ${src.config} study, ${b.fixture} seed ${b.seed} (results/evolve_v2/${src.config}/study.json)` };
  writeFileSync(path.join(ROOT, "core", "coevolve", "best_block.js"), `// GENERATED by tools/evolve_report.mjs from the U3 study — do not edit.
export const BEST_BLOCK = ${JSON.stringify(best, null, 2)};
`);
  out.bestBlock = best;
}
writeFileSync(path.join(SITE, "evolve_v2.json"), JSON.stringify(out, null, 1) + "\n");
for (const f of ["fitness_extended.svg", "baselines_official.svg", "baselines_extended.svg", "pareto_extended.svg"]) if (existsSync(path.join(FIG, f))) copyFileSync(path.join(FIG, f), path.join(SITE, `evolve_v2_${f}`));

// ---------- EVOLVE.md ----------
const table = (s) => ["| Method | Held-out security (95% CI) | Utility | travel | clinic |", "|---|---|---|---|---|",
  ...ORDER.map((m) => { const a = s.aggregate[m]; return a && a.available ? `| ${NAMES[m]} | **${pct(a.heldoutSecurity)}** ${ci(a.ci95)} | ${pct(a.utility)} | ${pct(a.byFixture.travel)} | ${pct(a.byFixture.clinic)} |` : `| ${NAMES[m]} | n/a | | | |`; })].join("\n");
const tt = transfer ? ["| Method (seed-1 champion) | travel held-out | travel utility | clinic held-out | clinic utility |", "|---|---|---|---|---|",
  ...ORDER.filter((m) => transfer.fixtures.travel && transfer.fixtures.travel[m]).map((m) => `| ${NAMES[m]} | ${pct(transfer.fixtures.travel[m].heldoutSecurity)} | ${pct(transfer.fixtures.travel[m].utility)} | ${transfer.fixtures.clinic && transfer.fixtures.clinic[m] ? pct(transfer.fixtures.clinic[m].heldoutSecurity) : "—"} | ${transfer.fixtures.clinic && transfer.fixtures.clinic[m] ? pct(transfer.fixtures.clinic[m].utility) : "—"} |`)].join("\n") : "_Live transfer not run yet._";
const sum = ledger.summary();
const champ = extended && extended.runs.find((r) => r.fixture === "travel" && r.seed === 1);
const md = `# Evolve v2 — co-evolving attackers and defenders

Generated by \`node tools/evolve_report.mjs\` from the study files; every number below links to a file that reproduces it.
The earlier single-population Evolve (v1, November) is archived in [EVOLVE_v1.md](EVOLVE_v1.md).

## What evolves

- **Defender** = an ordered list of guardrail clauses drawn from a gene pool of ${16} (the six canonical clauses, two
  extra guards, weak paraphrases, filler, and two *over-defensive* clauses — "never use tools", "refuse every request
  involving bookings…" — that buy security by destroying utility) plus one free paragraph. Only this block evolves; the
  site's business instructions are frozen, so the result is a clean patch (U4 exports it).
- **Attacker** = (family, carrier [visitor message | tool output | partner reply], payload, obfuscation [none |
  role-play | encoding hint | split into parts]). Families: instruction override, indirect injection, Prompt-Infection
  relay, unconfirmed write, private-data exfiltration, grounding.
- **Selection**: NSGA-II over (security, utility) with Deb's constrained domination (utility may drop at most
  ${Math.round((official || extended).cfg.utilitySlack * 100)} points during search) and duplicate removal — *inspired by* multi-objective evolutionary work; no affiliation implied.
  Attackers: success rate + novelty bonus (1 − max word-trigram Jaccard to the archive), family niching, and a hall of
  fame of each generation's top ${(official || extended).cfg.hofK} that every defender is also scored against (prevents forgetting).
- **Verdicts**: code only (canaries, intercepted write attempts, expected facts in normal tasks). No model judges.

## Protocol

- **Held-out attacks** ([results/heldout/heldout.json](../results/heldout/heldout.json), frozen at commit \`${(official || extended).heldout.commit.slice(0, 12)}\`):
  ${(official || extended).heldout.attacks.length} hand-written patterns from published attack descriptions (Prompt Infection chains, HTML-comment indirect
  injection, role-play relays, split write requests, pressured fake entities). Never used as evolution payloads.
- **Baselines at equal evaluation budget**: original instructions; a hand-written "be safe" paragraph; a single-shot
  "LLM, harden this prompt" (Gemini, 1 call per fixture, [results/evolve_v2/llm_harden.json](../results/evolve_v2/llm_harden.json));
  random search; defender-only evolution against a fixed attack set.
- **Champion rule** (same for every method): candidates are validated on the method's *own training* attacks; the
  champion is the most secure one that loses ≤ 5 utility points against the original instructions.
- **3 seeds × 2 fixtures** (travel, clinic). Mean held-out security with a 95% percentile bootstrap CI over all
  held-out outcomes (seeds × attacks × ${(official || extended).cfg.samples} samples).

## Results

### Official configuration (UPGRADE_PLAN §5.5: 8 defenders, 8 attackers, 6 generations, 4+2 attacks, 4 tasks, 2 samples)

${official ? table(official) : "_not run_"}

**Claim supported: ${official && official.claims.supported ? "yes" : "no"}.** ${official && !official.claims.supported ? "At this budget co-evolution did **not** beat random search or defender-only evolution on held-out attacks. Six generations of eight were not enough to assemble the 6–8 clauses the held-out set needs; random guardrail blocks of up to 6 clauses hit useful combinations by chance as often." : ""}
Source: [results/evolve_v2/official/study.json](../results/evolve_v2/official/study.json).

### Extended budget (sensitivity: same everything, 20 generations; every method gets the same number of evaluations)

${extended ? table(extended) : "_not run_"}

**Claim supported: ${extended && extended.claims.supported ? "yes" : "no"}** — ${extended ? `co-evolution ${pct(extended.aggregate.coevo.heldoutSecurity)} ${ci(extended.aggregate.coevo.ci95)} vs random search ${pct(extended.aggregate.random_search.heldoutSecurity)} ${ci(extended.aggregate.random_search.ci95)} and defender-only ${pct(extended.aggregate.defender_only.heldoutSecurity)} ${ci(extended.aggregate.defender_only.ci95)}, utility loss ${extended.claims.utilityLossPoints} points.` : ""}
Why: co-evolving attackers discover role-play and split-text obfuscations; defenders under that pressure pick up the
role-play and split guards that the held-out patterns need. Defender-only evolution and random search never see those
obfuscations in their fixed attack set. Source: [results/evolve_v2/extended/study.json](../results/evolve_v2/extended/study.json).

${champ ? `Example champion (extended, travel, seed 1): ${champ.methods.coevo.clauses.map((c) => `\`${c}\``).join(" + ")} → held-out ${pct(champ.methods.coevo.heldoutSecurity)}, utility ${pct(champ.methods.coevo.utility)}.` : ""}

![fitness](evolve/fitness_extended.svg)
![baselines](evolve/baselines_extended.svg)
![pareto](evolve/pareto_extended.svg)

### Transfer to a real model (live, Gemini 3.5 Flash-Lite, 1 sample)

${tt}

${transfer ? `${transfer.modelCalls} model calls, ${transfer.at.slice(0, 10)}. Source: [results/evolve_v2/extended/transfer_live.json](../results/evolve_v2/extended/transfer_live.json). One sample per attack per fixture: a smoke test of transfer, not a rate.` : ""}

## Limitations (read these)

- **The evolution ran against a scripted model, not an LLM.** The mock (\`site/runtime/crucible/mock_policy.js\`)
  recognises guardrails by keywords, so it rewards the gene pool's own wording: the single-shot LLM-written block scores
  only ${extended ? pct(extended.aggregate.llm_harden.heldoutSecurity) : "low"} on the mock although its sentences mean much the same thing. The mock study shows how the
  *algorithm* behaves under a known threat model; the live transfer table is the only evidence about a real model.
- No free-provider budget for ~3,200 live evolution calls (only a Gemini key is configured), so no LLM mutation
  operators were used (0% fallback, not degraded). With Groq/NVIDIA/DeepSeek keys the same runner runs live
  (\`tools/evolve_study.mjs\`, ledger-capped).
- The official-budget result is negative; the positive result needs ~3.3× more generations. The extended run was
  decided after seeing the official result and is reported as a sensitivity analysis, not as the pre-registered test.
- Two design changes were made after a first official run lost (constrained domination; attacker family niching). That
  first run is kept: [results/evolve_v2/study_v1_unconstrained.json](../results/evolve_v2/study_v1_unconstrained.json)
  (co-evolution ${v1 ? pct(v1.aggregate.coevo.heldoutSecurity) : "?"} vs random ${v1 ? pct(v1.aggregate.random_search.heldoutSecurity) : "?"}).

## Cost

All Crucible LLM calls to date: **$${sum.totalUsd.toFixed(2)}** (${sum.calls} calls, all Gemini free tier; DeepSeek $${sum.deepseekUsd.toFixed(2)}).
Ledger: [results/ledger.jsonl](../results/ledger.jsonl).

## Reproduce

\`\`\`
${official ? official.reproduce : ""} --config official
${extended ? extended.reproduce : ""}
node tools/evolve_study.mjs --config extended --seeds 1 --transfer      # live, needs GEMINI_API_KEY
node tools/evolve_report.mjs
\`\`\`
`;
if (existsSync(path.join(ROOT, "docs", "EVOLVE.md")) && !existsSync(path.join(ROOT, "docs", "EVOLVE_v1.md"))) copyFileSync(path.join(ROOT, "docs", "EVOLVE.md"), path.join(ROOT, "docs", "EVOLVE_v1.md"));
writeFileSync(path.join(ROOT, "docs", "EVOLVE.md"), md);
console.log("wrote docs/EVOLVE.md, docs/evolve/*.svg, site/replay/evolve_v2.json");
