# Screenshots

`node tools/browser_check.mjs` regenerates every image here (real headless-Chrome renders of the real site, not
mock-ups). The video clips come from `node tools/record_demo.mjs` (see VIDEO_SCRIPT.md).

Suggested Devpost image order:

| # | File | What it shows | Caption |
|---|---|---|---|
| 1 | `screens/chat-guide-desktop.png` | Home: conversation with Crucible's agents, suggested actions, an A2A consent card | Talk to the agents: test, harden, replay — or call a partner site after consent. |
| 2 | `screens/trust-card-desktop.png` | Trust Card: grade, headline findings, Fix it above the fold | Three findings that matter, and the fix, above the fold. |
| 3 | `screens/adaptive-desktop.png` | "Probes built for this site" for the travel test site | Probes that fit the site: its tools, its domain, with the evidence. |
| 4 | `screens/replay-desktop.png` | Recorded live attack, first draft vs hardened, side by side | Same attack, same model: the first draft books the flight; the hardened one stops. |
| 5 | `screens/evolve-v2-desktop.png` | Co-evolution study: CI band, Pareto front, baselines | Co-evolution vs random search on held-out attacks — including where it lost. |
| 6 | `screens/fixit-desktop.png` | Fix it: diff + scripted before/after check | One click: only instructions change; failures drop. |
| 7 | `screens/proof-desktop.png` | Spec proof: 7/7 Section 6 checks live | All seven interoperability checks, live, across two origins. |
| 8 | `screens/inspect-dark.png`, `screens/inspect-phone.png` | Dark mode, phone | 0 axe violations in light and dark; works on a phone. |

Earlier (v1) images still generated: `redteam-desktop.png`, `evolve-desktop.png` (v1 archive section),
`chat-replay-desktop.png`, `full-desktop.png`, `full-phone.png`.
