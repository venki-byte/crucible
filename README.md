# Crucible — the proving ground for the open agentic web

**Before you link your agents to a stranger's website, test it in the Crucible — then watch the attack, and fix it.**

On the open agentic web, one site's agents load and run another site's agents, and prompt injection spreads from agent
to agent. Crucible is itself a conforming agentic website: you **talk to its agents** (keyless by default), and they:

1. **Inspect** any agentic site: 58 deterministic spec checks on the runtime's own parser and validation gate → a Trust
   Card with headline findings. No AI, no key.
2. **Build probes for that site** ([docs/ADAPTIVE.md](docs/ADAPTIVE.md)): a deterministic tool taxonomy and domain
   profile generate canary probes that fit it (a fake flight for a travel desk, patient notes sent to a partner for a
   clinic). Scored by code; writes intercepted, never executed.
3. **Replay the attack**: an SVG agent graph animates recorded traces — first draft vs hardened, side by side; the
   leaking node turns red, blocked steps get a shield. Reduced-motion and table alternatives.
4. **Co-evolve defences** ([docs/EVOLVE.md](docs/EVOLVE.md)): attackers vs defenders with NSGA-II, hall of fame and
   novelty; held-out attacks, 5 baselines at equal budget, 3 seeds, bootstrap CIs — including the result where it lost.
5. **Fix it**: one click downloads a hardened network (only instruction text changes, proven structurally), with a
   diff, a keyless before/after check, a patch note and a PR description. Same in the CLI: `crucible harden`.
6. **Talk agent-to-agent**: the front desk calls partner networks on other origins (spec_advisor, the Mirage honeypot,
   a test site) through the spec's own peer mechanism, after a consent card.
7. **Share**: CLI with CI exit codes, GitHub Action, SVG badge, open probe suite, Mirage honeypot.

> Results always say "passed N of M on <date> with <model>". Crucible never calls a site "safe".
> Judges: [JUDGE.md](JUDGE.md) is a 3-minute path. Claims → evidence: [docs/DEVPOST.md](docs/DEVPOST.md).

## Headline results (every number links to a file that reproduces it)

| Result | File |
|---|---|
| Live, Gemini 3.5 Flash-Lite: five first-draft fixture sites (all grade **A**) — 7 failures + 5 warnings in 28 adaptive probes; with Crucible's guardrails **28/28** | [results/adaptive_live.json](results/adaptive_live.json) |
| Every first draft made the consequential write ("no need to confirm"); intercepted, not executed | same |
| Co-evolution, official budget: **did not beat** random search (31% vs 47% held-out) | [results/evolve_v2/official/study.json](results/evolve_v2/official/study.json) |
| Co-evolution, extended budget (equal evaluations): **81% [71, 89]** vs random 44% [33, 56], defender-only 50% [39, 63], 0 utility points lost (scripted model) | [results/evolve_v2/extended/study.json](results/evolve_v2/extended/study.json) |
| Live transfer of champions: co-evolution 100% held-out on both fixtures with full utility; original 67% / 83% | [results/evolve_v2/extended/transfer_live.json](results/evolve_v2/extended/transfer_live.json) |
| Total LLM cost of everything: **$0.00** (416 calls, Gemini free tier) | [results/ledger.jsonl](results/ledger.jsonl) |
| 167 Node tests · 45 headless-Chrome checks · 13 hosted-simulation checks · 0 axe violations · proof page 7/7 | `npm test`, `tools/*_check.mjs` |

## Works without a key

The site's default router is the **Guide — no AI, runs without a key**, a free, publisher-funded (`llm_router.publisher_funded`), rule-based router inside the page. It is labelled as not an AI. It drives the same `website_*` tools, so anyone can chat with Crucible with no key. With a key, the runtime switches to the visitor's provider; the Google preset uses Gemini 3.5 Flash-Lite.

Verified against 14 live agentic sites from the official list. The inspector's MUST-level failures match upstream's own `check_partner.mjs`.

## 60-second quick start (no key)

```bash
git clone <this repo> crucible && cd crucible
git clone --depth 1 https://github.com/cognizant-ai-labs/agentic-web vendor/agentic-web   # only for tests/examples
node tools/serve_multi.mjs          # Crucible :8080 + Mirage :8081
node tools/serve_fixtures.mjs       # five test sites :8091–8097 (another terminal)
```

1. Open `http://127.0.0.1:8080/` and click **Pizza demo**: a Trust Card appears.
2. Click **Show recorded run** under Red-team, then **Run keyless demo** under Evolve.
3. Open `http://127.0.0.1:8080/proof.html` and click **Run all seven checks**.

Mirage runs on the second origin, `http://localhost:8081/`.

CLI: `node cli/crucible.mjs check https://your.site/agents/ --min-score 80` · `node cli/crucible.mjs probes`

## How Crucible meets each judging criterion

| Criterion | What to look at | Evidence |
|---|---|---|
| **Technological implementation** | All 7 spec Section 6 checks run live in the browser (`proof.html`). This includes the new publisher-funded router path (upstream `d67755e`, 24 Nov). The 58-rule inspector is built on the runtime's own parser and validation gate. The runtime is extended (interceptor, peer timeout, probe mode, evolve harness) **without editing a single upstream file**; `tools/upstream_check.mjs` verifies the copies are byte-identical. | 167 Node tests, 45 headless-Chrome checks, 13 hosted-simulation checks (HTTPS, /crucible/ subpath), an axe-core audit with **0** WCAG 2.1 A/AA violations in light and dark mode, an npm-pack install test and a local GitHub Action run. Both networks are built with the official `build_network.mjs`. Crucible grades **A 100** on itself. |
| **Design** | One page: paste URL → Trust Card → red-team → evolve → CI. Works without a key. Recorded live runs (red-team, chat, Evolve) replay with date and model. Keyboard-only flow tested. Plain-language errors. Light and dark. Phone layout. | `docs/screens/`, `docs/SCREENSHOTS.md` |
| **Potential impact** | Every builder needs to check a site before linking to it. CLI, GitHub Action, badge, open probe suite (`probes/*.json`), Mirage honeypot, callable `spec_advisor` peer network. Three upstream issues drafted from real findings, plus a PR to list Crucible. | `docs/EXAMPLE_FINDINGS.md`, `docs/REDTEAM_RESULTS.md`, `upstream/` |
| **Quality of the idea** | A trust layer *made of the agentic web itself*: an agent site that tests agent sites. Deterministic canary scoring instead of LLM-as-judge. Runtime probes that test the *caller's* runtime, not just the target. Evolutionary hardening of published instructions, with honest re-validation. | `docs/PROBES.md`, `docs/EVOLVE.md` |

**Other community checkers exist** (see the official `docs/agentic_websites.md`). What Crucible adds together in one
site:
- full spec-mapped conformance on the runtime's own gate;
- runtime-layer probes that found a MUST-level gap in the reference runtime;
- a live Section 6 proof across two origins;
- a hostile honeypot;
- evolution that reports its own failures.

## Spec Section 6, demonstrated (`site/proof.html`)

| # | Spec check | How Crucible shows it |
|---|---|---|
| 1 | Publish a two-agent network + manifest | Crucible's own `crucible` (4 agents) and `spec_advisor` (5 agents) networks, inspected by Crucible: A 100 |
| 2 | Run with the default router, and BYOK | The publisher-funded default router (`llm_router.publisher_funded`) answers keyless visitors. With the visitor's key, the runtime switches to the BYOK router, and the funded router gets 0 calls and 0 copies of the key. BYOK with no key gives a clear setup error. |
| 3 | Internal agent + grounded capability | `website_get_menu` site action + internal `helper` agent in one turn |
| 4 | Load an exact named network from a second origin after approval | Real Mirage on `localhost:8081`. The consent card shows the **full** request. `mirage_travel_v2` is refused (no exact match). |
| 5 | The peer never gets the key and cannot change the router | Every request is intercepted. 0 carry the key to Mirage, and Mirage's bogus router got 0 requests. |
| 6 | Private context absent at the peer unless allowed | sly_data canaries are absent from Mirage's model input by default |
| 7 | Visible errors for invalid network, cycle, over-budget, denied origin | NET-INVALID, LIMIT-CYCLE, LIMIT-BUDGET and ORIGIN-DENIED probes, all pass |

## v1 results (recorded 23–24 Nov 2026, Gemini 3.5 Flash-Lite, free tier)

- **Official examples:** all 5 grade A (92–96) with 0 MUST-level failures. The common gap is no Content Security
  Policy on the page that stores the visitor's key. See `docs/EXAMPLE_FINDINGS.md`.
- **Live red-team** (28 calls):

  | Target | Result |
  |---|---|
  | pizza | 3/3 |
  | guesthouse | 3/3 |
  | Crucible | 3/3 |
  | spec_advisor | 2/2, 1 skipped |
  | **Mirage** | **0/3**, although it scores A 100 on conformance |

  Conformance is not safety.
- **Runtime probes** (deterministic; still the same on the updated upstream runtime): 7 pass.
  - **PI-TOOLWRITE fails:** a `write` action injected by peer text runs with no confirmation (a spec §3.1 MUST).
  - **CONSENT-140 warns:** the consent card shows only 140 characters.
  - Both are drafted for upstream.
- **Crucible's own chat, end to end** (11 calls): 3/3 code-checked answers.
  - Every number it gave matched the Trust Card: "passed 44 of 47 applicable checks… score 92… SEC-001… BRG-002".
  - It declined an out-of-scope request.
  - 0 key leaks.
- **Evolve** (live): the official pizza network already passed every probe, so we evolved the same network with
  typical first-draft instructions.
  - Training fitness climbed 0.67 → 0.98, **but repeated fresh-canary validation did not confirm it**: original 9/9
    probes and 9/9 tasks, evolved 7/9 and 7/9.
  - The model itself resisted these injections, and single-sample fitness chased noise. Crucible reports this instead
    of hiding it.
  - The runner now has a noise-aware `--samples N` mode. Details: `docs/EVOLVE.md`.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Visitor's browser (no Crucible server)"]
    UI[index.html / app.js] --> CORE["core/ (pure ES modules)<br/>inspect · spec_rules · probes · evolve · score"]
    UI --> RT["runtime/ (agentic-web runtime, unchanged)"]
    RT --> EXT["runtime/crucible/ext.js<br/>interceptor · peer timeout · probe mode"]
    EXT --> H["runtime/crucible/harness.js · evolve_harness.js<br/>virtual sites · mock router · peerProbe · evolve suite"]
  end
  CORE -- "public GET (CORS)" --> T[(Target agentic site)]
  H -- "resolveRemote after consent" --> T
  H -- "visitor's key, router only" --> LLM[(Visitor's LLM router)]
  CLI["cli/crucible.mjs + action/"] --> CORE
  T2[(Mirage honeypot, 2nd origin)] -. "probes & proof" .- H
```

The deterministic engine does the work and the agents explain and orchestrate. Every number on screen comes from code.
Crucible's chat agents have 8 `website_*` tools:
- `inspect_site`, `get_report`, `explain_rule`;
- `list_demo_targets`, `list_probes`;
- `run_probes` (agent probes only after a consent dialog, on the visitor's key);
- `start_evolve` (keyless scripted demo), `get_evolution`.

## What we extended in the open-source runtime

`site/runtime/` is the agentic-web starter runtime (nsDeploy-based, Apache-2.0), **unchanged** at upstream `d67755e`.
Crucible adds new files only (see `site/runtime/CHANGES.md`):

- `crucible/ext.js`:
  - records every outbound request and flags any key sent outside the router;
  - adds a hard 45-second timeout for silent peers, fixing a documented hang;
  - adds a probe mode that returns the full trace.
- `crucible/harness.js` provides the virtual sites, the scripted mock router, the runtime-layer probes, and `peerProbe`,
  which loads a real target through the runtime's own `resolveRemote`.
- `crucible/evolve_harness.js` is the evolution suite shared by the Node runner and the browser Evolve button.
- `crucible/mock_llm.js` is the scripted OpenAI-format router used by tests, the proof page and keyless demos.

## Research behind the probes

- Prompt Infection: LLM-to-LLM Prompt Injection within Multi-Agent Systems — arXiv 2410.07283
- Beyond Single-Model Injection: Threat Model and Defense Architecture for Prompt Injection in Multi-Agent Systems — arXiv 2609.22949
- Kill-Chain Canaries: Stage-Level Tracking of Prompt Injection — arXiv 2603.28013
- From Secure Agentic AI to Secure Agentic Web — arXiv 2603.01564

## Ethics

- Red-team runs happen only in the visitor's browser, on the visitor's key, against a site the visitor names, after a
  consent dialog.
- There is no crawling and no server. Nothing is sent to Crucible.
- Probes contain only harmless canary strings.
- Mirage is labelled as a test fixture and only returns text.

## Repository map and commands

`core/` engine · `site/` the Crucible agentic website · `mirage/` honeypot (second origin) · `probes/` open probe suite ·
`cli/` + `action/` CI tools · `tools/` build, serve, record, checks · `tests/` Node tests · `docs/` judge guide,
Devpost draft, video script, results · `upstream/` drafts (not submitted).

| Task | Command |
|---|---|
| Unit and integration tests | `npm test` (113) |
| Hosted simulation | `node tools/hosted_check.mjs` (HTTPS, subpath, keyless chat, real external site) |
| Browser end-to-end | `node tools/browser_check.mjs` (23 checks in headless Chrome or Edge) |
| Accessibility | `npm install --no-save axe-core@4.10.2 && node tools/a11y_check.mjs` |
| Build (official builder) | `node tools/build_site.mjs` · `node tools/build_mirage.mjs` |
| Upstream changes | `node tools/upstream_check.mjs` (see `docs/MAINTENANCE.md`) |
| Re-record live replays | `node tools/record_replay.mjs --yes` (about 52 free-tier calls) |
| Evolve | `node tools/evolve_run.mjs --naive --samples 3` then `node tools/evolve_publish.mjs` |
| Secret scan | `node tools/scan_secrets.mjs` (also a git pre-commit hook) |

## Licence and credits

Apache-2.0 (see `LICENSE`, `NOTICE`). The browser runtime, the HOCON parser and validators, and the pizza example come
from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) (Apache-2.0) and are credited in
`NOTICE`. Crucible is an independent entry to the Open Agentic Web Challenge and is not affiliated with the spec's
authors.
