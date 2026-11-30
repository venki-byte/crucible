# Crucible GitHub Action

```yaml
- uses: <owner>/crucible/action@main
  with:
    url: https://your.site/agents/
    min-score: 80
    badge: crucible.svg   # optional
```

Writes the Trust Card (Markdown) to the job summary and `crucible-trust-card.json` to the workspace. Fails when the
score is below `min-score` or the site cannot be read. Deterministic: no AI, no key, no secrets needed.
