# Vendored upstream modules (unchanged)

Copied byte-for-byte from `cognizant-ai-labs/agentic-web` `skills/agentify-website/runtime/` at commit `16ce557`
(Apache-2.0, see `LICENSE.txt`): `hocon.js`, `kernel.js`, `model.js`, `generated/graph.gen.mjs`,
`generated/validation.gen.mjs`.

Crucible's inspector calls `parseHocon`, `AgentNetwork` and `validateNetwork` from these files so that its
"would a caller's browser run this?" verdict is exactly the runtime's own validation gate. Do not edit them;
re-copy when upstream changes (PLAN.md Phase 10).
