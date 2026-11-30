# CORS preflight results (Phase 0, 23 Nov 2026)

Method: `OPTIONS` with `Origin: https://example.github.io`, `Access-Control-Request-Method: POST`,
`Access-Control-Request-Headers: authorization,content-type,x-goog-api-key`. No key sent.

| Endpoint | Status | Allow-Origin | Allow-Headers | Verdict |
|---|---|---|---|---|
| Gemini OpenAI-compatible `/v1beta/openai/chat/completions` | 200 | echoes origin | authorization, content-type, x-goog-api-key | **Works from the browser** |
| Gemini native `/v1beta/models/*:generateContent` | 200 | echoes origin | same | Works from the browser (not needed) |
| xAI `/v1/chat/completions` | 200 | `*` | `*` | **Works from the browser** (but this account has no credits) |
| OpenRouter `/api/v1/chat/completions` | 204 | `*` | long list incl. Authorization | Works (reference) |

Decision (PLAN Phase 0 rule 1): use Gemini through the runtime's existing OpenAI-format path. No native adapter
and no Cloudflare proxy are needed. The upstream runtime already lists Google AI Studio with this endpoint.

Live check with the key (Node): `gemini-3.5-flash-lite` returned HTTP 200 and a correct tool call.
xAI `GET /v1/models` returned 403 "team has no credits or licenses yet".
