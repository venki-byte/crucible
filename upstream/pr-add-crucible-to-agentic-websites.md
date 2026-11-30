# DRAFT — not submitted. For Venkat to open as a PR on cognizant-ai-labs/agentic-web AFTER Crucible is hosted.

**Title:** docs: add Crucible to agentic_websites.md

**Change** — append one row to the table in `docs/agentic_websites.md` (replace `<user>` with the real GitHub Pages
host once published, and check both links open):

```markdown
|https://<user>.github.io/crucible/|Crucible| Tests an agentic website before your agents trust it: 58 spec-mapped conformance checks with quotes and fixes (no key), canary red-team probes scored by code (runtime and agent layers), a live Section 6 proof page, a hostile test site (Mirage) and evolutionary hardening of agent instructions with honest re-validation. CLI and GitHub Action for CI. Callable by peers: its spec_advisor network answers what the spec requires, rule by rule.| Venkat | [Link](https://<user>.github.io/crucible/crucible.network.json) |
```

**PR description:**

Hi! This adds Crucible, an entry to the Open Agentic Web Challenge, to the list of agentic websites.

- It is itself a conforming agentic site (manifest, two networks built with `build_network.mjs`, links.json, discovery files).
- Other sites can call its `spec_advisor` network at `https://<user>.github.io/crucible/spec_advisor`.
- While building it, I drafted a few small findings for this repo (CSP on example pages, consent default when no hook is
  attached, write actions without confirmation) — happy to open them as separate issues if useful.

Thank you for the spec and the starter skill.
