# Crucible's changes to the agentic-web browser runtime

This folder is the starter skill's runtime from `cognizant-ai-labs/agentic-web` at commit `d67755e` (re-synced 24 Nov 2026; was 16ce557) (itself nsDeploy's
runtime with the skill's edits; Apache-2.0, see `LICENSE.txt` and `README.md`).

**No upstream file is modified.** Crucible extends the runtime by wrapping it, in new files under `crucible/`:

| File | What it adds | Why |
|---|---|---|
| `crucible/ext.js` → `createInterceptingFetch()` | Records every outbound request (method, origin, path, kind, status) and flags any request to a non-router origin that carries the visitor's key, in the URL, a header or the body. Never stores the key, query strings or header values. | Spec §4 credential handling and §6 item 5 ("the second site never receives it") become a *measured* fact, not a claim. Used by the KEY-LEAK probe and the proof page. |
| same → peer timeout | Every non-router request gets a hard timeout (default 45 s); the router gets 120 s. The error says who did not answer. | Fixes the skill's documented limit: "a partner that accepts the connection but never answers leaves the chat waiting, with no way to stop it except reloading the page." |
| `crucible/ext.js` → `runProbeTurn()` | "Probe mode": runs one turn of a network with a chosen consent policy (default **decline** = fail closed), sly_data and key, and returns the answer, full trace, request log, consent decisions and leaks. | Lets Crucible score red-team probes deterministically from the trace (no LLM judge). |

Provider adapters: not needed. Phase 0 verified that Gemini's OpenAI-compatible endpoint and xAI both allow browser CORS
preflight, and `llm.js` already handles Gemini's thought signatures. See `docs/CORS_RESULTS.md`.

Found while reading the runtime (drafted for upstream in `upstream/issue-2-…`): `Engine.requestConsent` returns
"allow" when no consent hook is attached. `runProbeTurn` always attaches one and defaults to "decline".

## Configuration done from Crucible's page (still no runtime file edited)

- `site.js` installs the **Crucible Guide** (`guide/guide.js`) before boot: the site's free, publisher-funded default
  router (`llm_router.publisher_funded: true`, base `./guide/v1`). It is rule-based, not an AI; it picks the right
  `website_*` tool and writes answers only from tool results. With a visitor key, the runtime uses `byok_router`.
- `site.js` relabels the runtime's "real LLM" badge for Guide replies ("Crucible Guide (keyless, not an AI)").
- `site.js` sets the Google AI Studio preset in the runtime's exported `API_KEY_PROVIDERS` to
  `models/gemini-3.5-flash-lite` (free tier ≈500 requests/day; Flash was often overloaded on 23–24 Nov 2026).
