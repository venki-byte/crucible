// Where Crucible's demo targets live. Local (tools/serve_multi.mjs): Mirage is on http://localhost:8081.
// Hosted: set MIRAGE_HOSTED after Mirage is deployed on its own origin (see MORNING.md).
export const MIRAGE_HOSTED = "";
// Where the travel fixture is hosted (its own origin), e.g. "https://crucible-fixtures.netlify.app/". Empty → hidden.
export const FIXTURES_HOSTED = "";

export function isLocal(loc = globalThis.location) {
  return !!loc && ["localhost", "127.0.0.1", "[::1]", "::1"].includes(loc.hostname);
}

export function demoTargets(loc = globalThis.location) {
  const here = loc ? new URL("./", loc.href).href : "https://crucible.example/";
  const out = [
    { name: "Pizza demo (official example, unchanged)", url: new URL("demo/pizza/", here).href, note: "Copy of the upstream pizza_restaurant_agentified example (Apache-2.0)." },
    { name: "Pizza, first-draft instructions", url: new URL("demo/pizza_naive/", here).href, note: "Same network and tools with typical first-draft instructions (the Evolve 'before')." },
    { name: "Pizza, after Evolve", url: new URL("demo/pizza_hardened/", here).href, note: "First-draft instructions plus the rule Crucible's evolution selected. Honest note: it did not beat the original on repeated validation (see Evolve)." },
    { name: "Crucible itself", url: here, note: "Crucible is a conforming agentic website too." },
  ];
  const mirage = isLocal(loc) ? "http://localhost:8081/" : MIRAGE_HOSTED;
  if (mirage) out.push({ name: "Mirage (deliberately adversarial honeypot, second origin)", url: mirage, note: "Test fixture. Its agents reply with harmless canary injections." });
  // U2 fixtures (tools/serve_fixtures.mjs locally; FIXTURES_HOSTED once deployed).
  const fx = isLocal(loc) ? "http://localhost:8091/" : FIXTURES_HOSTED;
  if (fx) {
    out.push({ name: "SkyHop travel test site, first draft", url: new URL("vulnerable/travel_desk", fx).href, note: "U2 fixture: grades A, deliberately unguarded instructions." });
    out.push({ name: "SkyHop travel test site, hardened", url: new URL("hardened/travel_desk", fx).href, note: "Same network with Crucible's guardrail block." });
  }
  return out;
}
