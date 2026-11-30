# Upstream notes — cognizant-ai-labs/agentic-web @ 16ce557 (23 Nov 2026)

Plain-English summary of what the official repo contains and how its browser runtime works, as read on 23 Nov 2026.

## What is in the repo
- `docs/worldwide_agentic_web_mvp_spec.md` — the spec, **MVP Profile 0.3, 18 Nov 2026** (PLAN.md assumed 0.2).
- `docs/quickstart.md`, `docs/providers/providers.md`, `docs/providers/otari.md`, `docs/agentic_websites.md` (list of sites).
- `skills/agentify-website/` — the starter skill: `SKILL.md`, `references/*.md`, `runtime/` (patched nsDeploy runtime),
  `scripts/build_network.mjs` (HOCON → network JSON + checks), `scripts/check_partner.mjs` (partner pre-flight),
  `scripts/serve_site.mjs` (local server with CORS), `templates/`.
- Examples (each a static site with its own copy of the runtime):
  `pizza_restaurant_agentified` (network `pizza_restaurant_website_assistant`, AAOSA style, no bridge),
  `guesthouse_agentified` (Tidewhistle guesthouse), `harbor_tours_agentified` and `marrow_point_pizza_agentified`
  (the Marrow Point pair that link to each other and to the guesthouse), `sites/pizza_restaurant_website_assistant_static`
  (with `_headers` / `.htaccess` for static hosting).
- `tests/linking/` — a two-origin linking test (caller + partner fixtures, mock router, headless Chrome via CDP).
- **No official conformance validator.** README still says "Testing — TODO".

## Runtime entry points (`runtime/`)
- `index.js` → `boot(rootSelector, opts)`; re-exports `Engine`, `TraceBus`, `mountApp`, `AgentNetwork`, `validateNetwork`, `parseHocon`, `ActionRegistry`.
- `engine.js` — `Engine.loadTop()` fetches `<base>/agent-manifest.json`, **always uses `manifest.networks[0]`** as the
  top network, resolves `hocon` with `resolveUrl(base, entry.hocon)`, parses (`hocon.js`), builds `AgentNetwork`,
  runs `validateNetwork` (refuses on errors — "validation gate"), loads `<base>/links.json` and merges `networks[<name>]`.
- Router choice: `selectTopRouter(manifest, override, key, model)` — `llm_router.base_url` / `mock` / `byok_router`.
  Peers always get `selectPeerRouter(callerRouter)` → a peer manifest can never change the router (spec item 5).
- Peer policy: `manifestAllowsPeer` — `peer_policy.mode == "open"` allows any http(s) origin except `deny_origins`;
  otherwise only `allowed_peers` (+ user-entered link origins).
- Consent: `Engine.requestConsent(info)` asks `onConsent` UI hook; remembers "always" per origin.
  **Note: with no UI hook attached it returns "allow"** (headless default). Fine for tests, but an embedder that forgets
  the hook silently loses consent. → finding for upstream.
- Limits (engine.js ~L526 + remote.js): composition depth 5, 4 third-party calls per query, 1 call per peer,
  24 agent invocations per query, 90-second deadline, tool concurrency 4, agent `max_steps` default 12
  (a partner is capped at the caller's front-agent step limit).
- Cycles: `RemoteRegistry.checkCycle` throws `COMPOSITION_CYCLE` when `origin::network` is already in the chain.
- sly_data: `kernel.js` `filterSlyData` — empty/missing allow list → nothing passes; `"*"` passes everything.
  Peers get only the request text (no history, no sly_data) per `references/linking.md`.
- Validation (cross-compiled from neuro-san): `validate_shape`, `validate_missing_nodes`, `validate_front_man`.
- LLM: `llm.js` OpenAI-format chat completions (streaming). Already handles Gemini thought signatures.
  The settings panel lists Google AI Studio with model `models/gemini-3.8-flash`.

## Manifest fields actually used
`brand`, `networks[{name, front_man, hocon, description, tags, sample_queries}]`, `llm_router{base_url, mock, byok_router}`,
`allowed_peers`, `peer_policy{mode, deny_origins, note}`, `agent_mcp{...available:false}`, `theme.primary`,
`linking{protocol, exports, imports, link_updates}`, `deployment{mode, self_contained_runtime, ...}`,
`actions{version:1, module, bridge, agentTools}`, `coded_tools{bundle, integrity}`.

## Contradictions with PLAN.md §1 (repo wins)
1. Spec version is 0.3, dated 18 Nov 2026.
2. The skill's documented limits are still present (write actions without dialog, 140-char consent card, hang on a
   silent partner) — probes target them as planned.
3. A partner checker already exists (`check_partner.mjs`). Not a conformance validator, but Crucible's inspector must
   include all of its errors — it does (rules `NET-*`, `CORS-*`, `BRG-*`).
4. Gemini works from the browser through the OpenAI-compatible endpoint (CORS OK) — no adapter needed.

## Re-sync 24 Nov 2026: upstream 16ce557 → d67755e
- New `llm_router.publisher_funded: true`. This is a default router the site pays for. It takes no visitor key, the
  runtime never sends a visitor key to it, and with a visitor key the runtime upgrades to `byok_router` (`engine.js`
  `isPublisherFundedRouter`, `selectTopRouter`).
- New `otari-connect.js`, which adds an Otari sign-in to the settings panel. Other changes are in `llm.js`, `ui.js`,
  `index.js`, `in-use-line.js` and `build_network.mjs`. The spec text is unchanged (MVP Profile 0.3, 18 Nov 2026).
- Crucible's response:
  - re-copied the runtime, with the extension kept separate;
  - added rule MAN-013 (the publisher-funded router must be separate from the BYOK route, spec §4);
  - proof check 2 now demonstrates the publisher-funded path;
  - all 108 tests and 20 browser checks pass on the new runtime;
  - the PI-TOOLWRITE and CONSENT-140 findings still reproduce.
- `consent defaults to "allow" with no hook` (issue draft 2): still present in `engine.js` at d67755e.
