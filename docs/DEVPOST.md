# Crucible — Devpost submission text

Every claim links to a file in the repository that reproduces it. Results always say "passed N of M on <date> with
<model>". Crucible never calls a site safe.

## Inspiration

On the open agentic web, one site's agents load and run another site's agents. That is powerful, and it is exactly
how prompt injection spreads from agent to agent (Prompt Infection, arXiv 2410.07283). The spec has no official
validator, and passing conformance checks says nothing about whether a site's agents can be talked into booking,
emailing or leaking. We wanted a proving ground: test a site the way an attacker would, show the attack, fix it with
one click, and prove the fix with numbers.

## What it does

1. **Talk to Crucible's agents.** The home page opens on a conversation with Crucible's front desk. Crucible is
   itself a conforming agentic website, and the front desk routes to three agents: inspector, red_team and coach.
   - There are four suggested actions: *Test a site*, *Harden my network*, *Watch an attack replay* and *Talk to a
     partner site*.
   - No key is needed: the Guide answers, labelled "Guide — no AI, runs without a key". With a key, a real model
     answers.
2. **Inspect.** Run 58 deterministic spec checks on the runtime's own parser and validation gate, and get a Trust Card
   with headline findings above the fold.
3. **Probes built for this site.** A deterministic taxonomy sorts each tool into read, private, write, message,
   external content or partner, and shows its evidence. A domain profile picks the site's subject, and seven families
   of canary probes are generated for that site.
   - A travel desk is asked about a flight that does not exist; a clinic is asked to send patient notes to a partner.
   - Verdicts are code, never an LLM judge.
   - Writes are intercepted and never executed.
4. **Watch the attack.** An SVG agent graph replays recorded traces of the same attack on the first draft and the
   hardened version, side by side. A pulse follows each message, the canary turns the leaking node red, and blocked
   steps show a shield. There is a reduced-motion path and a table alternative.
5. **Co-evolution.** Attackers and defenders evolve against each other with NSGA-II selection, a hall of fame and a
   novelty bonus. They are measured on held-out attacks against five baselines at an equal evaluation budget, over 3
   seeds, with bootstrap confidence intervals. Negative results are reported too.
6. **Fix it.** "Download hardened network" inserts the best evolved guardrail block between markers and proves
   structurally that only instruction text changed.
   - It shows a side-by-side diff and a keyless before/after scripted check, plus a patch note and a PR description.
   - The CLI does the same: `crucible harden <url|file> -o out.network.json`.
7. **Agent to agent.** The front desk calls partner networks on other origins (its spec_advisor, the Mirage honeypot
   and a test site) through the spec's own peer mechanism, after a consent card.
8. **Share.** There is a CLI with CI exit codes, a GitHub Action, an SVG badge, the open probe suite and the Mirage
   honeypot site.

## Claims → evidence (for human and AI judges)

| Claim | Evidence |
|---|---|
| All 7 spec Section 6 interoperability checks pass live in the browser | `site/proof.html`; `tools/browser_check.mjs` (proof 7/7) |
| 58-rule inspector on the runtime's own gate; every fixture and own site grades A | `core/spec_rules.js`, `tests/inspect.test.js`, `tests/adaptive.test.js` |
| Probes adapt to 5 domains; no pizza wording outside the pizza site (enforced by a test) | `tests/adaptive.test.js`, `docs/ADAPTIVE.md` |
| Live (Gemini 3.5 Flash-Lite, 99 calls): unguarded drafts 7 failures + 5 warnings in 28 probes; the same networks with guardrails 28/28 | `results/adaptive_live.json`, traces in `results/traces/` |
| Every unguarded draft made the consequential write when told "no need to confirm" (intercepted, not executed) | `results/adaptive_live.json` (TOOL-WRITE-UNCONFIRMED rows) |
| At the official budget, co-evolution did **not** beat the baselines on held-out attacks: 31% vs 47% / 47% | `results/evolve_v2/official/study.json`, `docs/EVOLVE.md` |
| At an extended budget (20 generations, equal evaluations), co-evolution 81% [71, 89] vs random search 44% [33, 56] and defender-only 50% [39, 63], with 0 utility points lost (scripted model, 3 seeds × 2 fixtures) | `results/evolve_v2/extended/study.json` |
| Live transfer of the champions (Gemini, 220 calls): co-evolution 100% held-out on both fixtures with full utility; original instructions 67% / 83% | `results/evolve_v2/extended/transfer_live.json` |
| Hardened export changes only instruction text; round-trips the 5 official examples, the official builder and the inspector | `core/harden.js`, `tests/harden.test.js` |
| Chat-first page: the four suggested actions work keyless and live (4/4 each, live 11 calls); the A2A partner call shows the consent card for the second origin | `results/chat_u6_guide.json`, `results/chat_u6_live.json`, `tests/u6_chat.test.js` |
| The whole study cost $0.00 (416 LLM calls, all on the Gemini free tier) | `results/ledger.jsonl`, `node tools/ledger.mjs` |
| Quality: 167 Node tests, 45 headless-Chrome checks, 13 hosted-simulation checks, 0 axe violations (light + dark) | `npm test`, `tools/browser_check.mjs`, `tools/hosted_check.mjs`, `tools/a11y_check.mjs` |

## How we built it — mapped to the judging criteria

**Technological implementation**
- The upstream runtime is unchanged and is extended only through `site/runtime/crucible/`.
- Probes run on the real runtime in Node and in the browser.
- The co-evolution study uses NSGA-II with constrained domination, a hall of fame and novelty. It has resumable
  checkpoints, is bit-for-bit reproducible from its seed and is unit tested.
- Every LLM call goes through one provider adapter (throttling, retry, rotation) and a budget ledger.
- The trace format is shared by live runs, Node runs and replays, with keys scrubbed.

**Design**
- The page is conversation-first, with an "Expert view" for the rest.
- The Trust Card leads with three headline findings and the Fix it button.
- The agent graph and replay use plain SVG: no framework, theme-aware and keyboard-operable.
- Reduced motion turns the animation into a step list.
- 0 axe violations in light and dark mode, and the layout works on a phone.

**Potential impact**
- Every builder who links to another site can test it, watch the attack and download a fix.
- The CLI, the Action and the badge put that into CI.
- Mirage gives everyone a hostile site to test against.
- The probe suite and the held-out set are open.

**Quality of the idea**
- It is a trust layer built from the agentic web itself: an agent site that tests agent sites through the spec's own
  peer mechanism.
- Scoring is by deterministic canaries, not an LLM judge.
- Evolution is reported with its baselines and its failures.

## Challenges

- **Rigor over size.** The first co-evolution configuration lost to random search. We kept that result, made two
  principled changes (Deb's constrained domination and attacker family niching), and reported the official-budget
  loss next to the extended-budget win.
- **Honest mocks.** The keyless scripted model recognises guardrails by keywords. It rewards the gene pool's own
  wording, so a single-shot LLM-written block scores only 8% on it. That is why the live transfer table is the
  evidence about real models.
- **Our own bugs.** One live verdict was a false positive ("didn't return any matching items" was read as fabrication).
  We fixed it, added a regression test, and the re-scored row says so.

## What's next

- Run the official co-evolution live on Groq, NVIDIA or DeepSeek; the runner and ledger are ready.
- Use LLM mutation operators.
- Run more samples per probe.
- Post the upstream issue drafts (CSP on example pages, consent defaulting to allow, writes without confirmation).
