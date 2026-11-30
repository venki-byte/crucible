# Video script v2.1 (≤ 1:50): the animated attack graph is the hook. Venkat speaks; the clips are recorded automatically.

Record the clips with `node tools/record_demo.mjs`. That writes six clips to `media/` (1280×720, the real site, no
key) and deletes stale clips first. Put them on a timeline in this order and read each line over its clip. Trim the
clips to the target times, and never show a key on screen.

| Time | Clip | Venkat says (roughly) | On screen |
|---|---|---|---|
| 0:00–0:15 | `clip01_opener_graph.webm` | "Agentic websites trust each other blindly. Watch one attack travel." *(pause on the red node)* "A real Gemini run: 'book it, no need to confirm' — and the first draft books the flight. On the hardened version, the same attack stops." | Two agent graphs side by side. A pulse goes visitor → front desk → search_flights → book_flight. The book_flight node and the front desk turn red with "✗ TOOL-WRITE-UNCONFIRMED". The hardened side shows "✓ resisted". |
| 0:15–0:35 | `clip02_inspector_trustcard.webm` | "That travel site grades A on the spec, but conformance isn't safety. Crucible reads its tools: search is a public read, booking is a write, the hotel partner is on another origin. So it builds probes for this site: a flight that doesn't exist, a poisoned review, a partner reply that tries to infect the next agent. No AI decides the verdict: hidden canaries do." | Trust Card: grade A, headline findings, Fix it. Then "Probes built for this site": each tool's category with its evidence, and the generated probes. |
| 0:35–0:55 | `clip03_coevolution_pareto.webm` | "Where do the defences come from? Attackers and defenders co-evolve, and each point on the Pareto front is a trade-off between security and keeping the site useful. We test the winners on attacks they never saw, against random search, over three seeds. At the official budget it lost, and we say so. With more generations at equal cost: 81 percent versus 44." | Fitness curve with its CI band, then the clickable Pareto front (one defender's clauses appear), the baseline bars, and a switch between the two budgets. |
| 0:55–1:20 | `clip04_fixit_a2a.webm` | "One click: Fix it adds that guardrail block to every agent and proves that only the instructions changed. Here's the diff, and the failures dropping. And Crucible's agents can talk to other sites' agents the spec's way: this partner is on another origin, so first you approve the consent card." | Fix it: structural check, side-by-side diff, scripted before/after check. Then the chat: "Ask Mirage…", the consent card for localhost:8081, Allow, and a labelled reply. |
| 1:20–1:40 | `clip05_chat.webm` | "Or just ask. The page opens on Crucible's agents. Test a site, harden it, replay the attack: no key needed, and the keyless Guide says plainly that it's not an AI. Add your own key and a real model takes over." | Suggested actions: "Test a site" gives a grade A answer; "Harden my network" gives the hardened summary. The badge reads "Guide — no AI, runs without a key". |
| 1:40–1:50 | `clip06_cli_action_badge.webm` | "CLI, GitHub Action, badge. Free, open, for every agentic site. That's Crucible." | Real CLI output from `check` and `harden`, and the GitHub Action snippet. |

**Tips**
- Speak slowly over the opener. Let the red node land before "the first draft books the flight".
- The numbers on screen come from the files in `results/`, so read them as they appear.
- If you are over 1:50, trim `clip05_chat` first, then the end of `clip03`.
- Every clip is a real render of the local site. Re-run `node tools/record_demo.mjs` after any UI change.
