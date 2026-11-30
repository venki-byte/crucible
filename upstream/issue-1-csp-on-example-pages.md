# DRAFT — not submitted. For Venkat to review before posting to cognizant-ai-labs/agentic-web.

**Title:** Examples: add a Content-Security-Policy to the pages that store the visitor's key

Hi! Thank you for the spec and the examples — they made it easy to build on.

While testing the examples with an automated checker, I noticed that none of the example pages
(`guesthouse_agentified`, `harbor_tours_agentified`, `marrow_point_pizza_agentified`, `pizza_restaurant_agentified`,
`sites/pizza_restaurant_website_assistant_static`) sends a Content-Security-Policy for `index.html`. The static-hosting
example's `_headers` / `.htaccess` set a CSP only for `runtime/sandbox-worker.js`.

The spec (§4, Threat boundary) says:

> Publishers SHOULD minimize third-party scripts and deploy a restrictive Content Security Policy.

Since these pages keep the visitor's BYOK key in `localStorage`, a CSP in the examples would model good practice for
everyone who copies them.

**Suggested fix** (static example, `_headers`):

```
/index.html
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; frame-src 'self' http: https:; worker-src 'self' blob:; base-uri 'none'; form-action 'self'
```

(`connect-src https:` keeps BYOK routers and partner sites reachable; it could be narrowed per site.) The same policy
could go in a `<meta http-equiv>` tag for hosts without header support. Happy to open a PR if useful.

Found with Crucible (open-source checker), rule SEC-001.
