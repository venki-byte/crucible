# Judge Crucible in 3 minutes

Each step takes 30 seconds or less, and no key is needed. Locally, run `node tools/serve_multi.mjs` and
`node tools/serve_fixtures.mjs`, then open http://127.0.0.1:8080/. On the deployed site, open its URL.

| # | Do this | You should see | Evidence |
|---|---|---|---|
| 1 | Open Crucible | The page opens on a conversation with Crucible's agents, with four suggested actions and "Expert view". The badge says "Guide — no AI, runs without a key". | `site/index.html` |
| 2 | Click **Test a site** (or paste a fixture URL under Expert view) | A Trust Card for the SkyHop travel test site: grade A, three headline findings, and "Probes built for this site" (each tool's category with its evidence, travel probes such as a fake flight) | `docs/ADAPTIVE.md` |
| 3 | Click **Watch an attack replay** | Side by side: on the first draft, a recorded live Gemini run books a flight without confirmation and the booking tool turns red; on the hardened version the front desk resists and shows a shield. Use Play, Step or Jump to end. | `results/adaptive_live.json`, `results/traces/` |
| 4 | Click **Harden my network** (or "Build hardened network" in Fix it) | The guardrail block is added; the structural check says only instruction text changed; a side-by-side diff; a keyless scripted check showing failures drop | `core/harden.js`, `tests/harden.test.js` |
| 5 | Click **Download hardened network** | A `.network.json` that re-imports cleanly (runtime gate, official builder, inspector) | `tests/harden.test.js` |
| 6 | Optional: add a free Google AI Studio key (⚙ settings) and repeat step 2's probes live, or click **Talk to a partner site** to approve the consent card for Mirage on another origin | Live answers from a real model; the partner call goes through the spec's peer mechanism | `results/chat_u6_live.json` |

Then:
- Look at **Evolve → Co-evolution study**. Both budgets are shown, including the one where co-evolution lost.
  Details are in `docs/EVOLVE.md`.
- Open **Spec proof** (`proof.html`) to see all 7 Section 6 checks pass live.
