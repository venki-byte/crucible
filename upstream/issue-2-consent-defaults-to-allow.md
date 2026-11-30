# DRAFT — not submitted. For Venkat to review before posting to cognizant-ai-labs/agentic-web.

**Title:** runtime: `Engine.requestConsent` allows third-party contact when no consent hook is attached

Hi! A small hardening suggestion from reading `skills/agentify-website/runtime/engine.js` (commit 16ce557).

`Engine.requestConsent(info)` returns `"allow"` when `this.onConsent` is not a function:

```js
if (typeof this.onConsent !== "function") return "allow";
...
return decision || "allow";
```

The comment says this is the headless default. The bundled UI always sets the hook, so the shipped sites are fine.
But anyone who embeds `Engine` directly (a custom UI, a worker, a test harness reused in production) silently gets
**no consent step before contacting a third-party origin**. A hook that returns `undefined` (e.g. a closed dialog)
also counts as "allow".

Spec §3.2 step 4 and §5:

> By default, it MUST identify the external origin and purpose of the contact and obtain the user's approval before each contact.

> Fail closed: If a network, tool, or action invocation cannot be safely validated, resolved, or authorized … the runtime MUST NOT begin

**Suggested fix:** default to `"decline"` when no hook is attached or the hook returns nothing, and let tests opt in
explicitly (e.g. `new Engine({ consentPolicy: "allow-all-for-tests" })`). Happy to send a PR with a test.

Found while building Crucible's red-team probes (probe ORIGIN-DENIED / consent checks).
