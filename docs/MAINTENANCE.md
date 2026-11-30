# Maintenance — weekly until submission (PLAN Phase 10)

The spec repo changes often (it changed overnight on 23→24 Nov). Once a week:

1. `node tools/upstream_check.mjs` — pulls `vendor/agentic-web` and reports:
   - the spec version, compared with the one Crucible's rules cite;
   - runtime files that differ from Crucible's copies (`site/runtime/`, `mirage/runtime/`);
   - changes to the vendored core modules (`core/upstream/`);
   - whether an **official validator** has appeared.
2. If the runtime changed: copy `vendor/agentic-web/skills/agentify-website/runtime/` over `site/runtime/`, keeping
   `site/runtime/crucible/` and `site/runtime/CHANGES.md` (update the commit there), and over `mirage/runtime/`.
   Then refresh `site/demo/pizza/` from `examples/pizza_restaurant_agentified/` (without `tests/`), and run
   `node tools/evolve_publish.mjs`.
3. Rebuild with the official builder: `node tools/build_site.mjs` and `node tools/build_mirage.mjs`.
4. Test everything:
   - `npm test`
   - `node tools/browser_check.mjs`
   - `node tools/a11y_check.mjs` (needs `npm install --no-save axe-core@4.10.2`)
   - `node cli/crucible.mjs probes`
5. If the spec changed: re-read it, then update `core/spec_rules.js` (quotes, sections, new rules, plus a fixture for
   each new rule in `tests/inspect.test.js`) and run `node tools/example_findings.mjs`.
6. If an official validator appears: run it on Crucible and Mirage, and add its verdict to the Trust Card.
7. Optional, which spends free quota: `node tools/record_replay.mjs --yes` re-records the live replays.

**Example, 24 Nov 2026.** Upstream moved from 16ce557 to d67755e. It added `llm_router.publisher_funded` (a default
router the site pays for, which never receives a visitor's key). Crucible responded in four ways:
- re-synced the runtime;
- added rule MAN-013 (the publisher-funded router must be separate from the BYOK route);
- switched proof check 2 to demonstrate the publisher-funded path;
- re-ran all tests, which stayed green.

**From 1 January:** freeze features, then only fixes, docs and the video. Submit by **9 January** and keep the sites
up until **19 January**.
