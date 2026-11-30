# Demo targets

- `pizza/` — unchanged copy of the official `examples/pizza_restaurant_agentified` from
  cognizant-ai-labs/agentic-web @ 16ce557 (Apache-2.0). Used as the default inspection and red-team target.
- `pizza_hardened/` — the same site; only agent `instructions` in its network file are replaced by the best genome
  from Crucible's Evolve run (see `../replay/evolve_summary.json`). Until a run is recorded it is identical to `pizza/`.
