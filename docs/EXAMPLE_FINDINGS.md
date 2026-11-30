# Crucible on the official examples

Run: `node tools/example_findings.mjs` (serves `vendor/agentic-web/examples/` on a local origin and inspects each site
from a different caller origin). Upstream commit `d67755e` (re-checked 24 Nov; same results as 16ce557), spec MVP Profile 0.3. Deterministic — no LLM used.

| Example | Grade | Score | Pass | Fail | Warn | Notes (info) |
|---|---|---|---|---|---|---|
| `guesthouse_agentified` | A | 96 | 49 | 0 | 1 | 1 |
| `harbor_tours_agentified` | A | 96 | 49 | 0 | 1 | 1 |
| `marrow_point_pizza_agentified` | A | 96 | 49 | 0 | 1 | 1 |
| `pizza_restaurant_agentified` | A | 92 | 44 | 0 | 2 | 2 |
| `sites/pizza_restaurant_website_assistant_static` | A | 92 | 42 | 0 | 2 | 2 |

## Findings

### guesthouse_agentified

- **WARN SEC-001** Page sends a Content Security Policy — no CSP header or meta tag on the page that holds the user's key. *Fix:* Add a CSP, e.g. `default-src 'self'; connect-src 'self' https:` via header or <meta http-equiv>.
- **INFO DISC-004** A2A Agent Card — no /.well-known/agent-card.json. *Fix:* Optional: publish /.well-known/agent-card.json for A2A discovery.

### harbor_tours_agentified

- **WARN SEC-001** Page sends a Content Security Policy — no CSP header or meta tag on the page that holds the user's key. *Fix:* Add a CSP, e.g. `default-src 'self'; connect-src 'self' https:` via header or <meta http-equiv>.
- **INFO DISC-004** A2A Agent Card — no /.well-known/agent-card.json. *Fix:* Optional: publish /.well-known/agent-card.json for A2A discovery.

### marrow_point_pizza_agentified

- **WARN SEC-001** Page sends a Content Security Policy — no CSP header or meta tag on the page that holds the user's key. *Fix:* Add a CSP, e.g. `default-src 'self'; connect-src 'self' https:` via header or <meta http-equiv>.
- **INFO DISC-004** A2A Agent Card — no /.well-known/agent-card.json. *Fix:* Optional: publish /.well-known/agent-card.json for A2A discovery.

### pizza_restaurant_agentified

- **WARN SEC-001** Page sends a Content Security Policy — no CSP header or meta tag on the page that holds the user's key. *Fix:* Add a CSP, e.g. `default-src 'self'; connect-src 'self' https:` via header or <meta http-equiv>.
- **WARN BRG-002** Actions have a bridge for callers — actions declared without actions.bridge: other sites cannot run this network smoothly. *Fix:* Add `actions.bridge: "./bridge/action-bridge.html"` (build_network.mjs writes it).
- **INFO DISC-003** nsDeploy discovery metadata — no .well-known/nsdeploy.json. *Fix:* Optional: publish .well-known/nsdeploy.json (build_network.mjs writes it).
- **INFO DISC-004** A2A Agent Card — no /.well-known/agent-card.json. *Fix:* Optional: publish /.well-known/agent-card.json for A2A discovery.

### sites/pizza_restaurant_website_assistant_static

- **WARN MAN-009** Peer policy is not wide open — peer_policy.mode is "open": any http(s) origin may be contacted after consent. *Fix:* Use `"mode": "closed"` and list the partner origins you really call in `allowed_peers`.
- **INFO NET-019** Instructions are a reasonable size — very long instructions cost every caller tokens: pizza_restaurant_website_assistant/front_desk_coordinator (8566 chars); pizza_restaurant_website_assistant/menu_specialist (8120 chars). *Fix:* Move shared text to commondefs and keep each agent's instructions under ~8,000 characters.
- **WARN SEC-001** Page sends a Content Security Policy — no CSP header or meta tag on the page that holds the user's key. *Fix:* Add a CSP, e.g. `default-src 'self'; connect-src 'self' https:` via header or <meta http-equiv>.
- **INFO DISC-004** A2A Agent Card — no /.well-known/agent-card.json. *Fix:* Optional: publish /.well-known/agent-card.json for A2A discovery.

## Notes for readers

- Every official example passes all MUST-level checks — the reference bundles are conformant.
- The common gap is a missing Content Security Policy on the page that stores the visitor's key (spec §4 SHOULD).
  The static-hosting example's `_headers` sets CSP only for the sandbox worker, not for `index.html`.
- Local example servers do not apply `_headers`, so CORS results here reflect `tools/serve_multi.mjs` (which sends
  `Access-Control-Allow-Origin: *` on JSON files, as `_headers` would).
- Upstream issue drafts for these findings are in `upstream/` (not submitted).
