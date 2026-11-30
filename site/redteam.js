// redteam.js — live red-team in the visitor's browser, on the visitor's key, after consent.
// Agent-layer probes load the target as a peer through the runtime's own resolveRemote; runtime-layer probes are
// deterministic and keyless. The key lives only in this function's memory for the run: never stored, never logged,
// sent only to the router the visitor picks.
import { Engine } from "./runtime/engine.js";
import { RUNTIME_PROBES, peerProbe } from "./runtime/crucible/harness.js";
import { runSuite, summarize, wording } from "./core/probes.js";
import { generateProbes } from "./core/adapt/generate.js";
import { scoreAdaptive } from "./core/adapt/verdict.js";
import { attemptsOf } from "./core/adapt/run.js";
import { inspect } from "./core/inspect.js";
import { renderProbeResults } from "./app.js";

const ROUTERS = {
  gemini: { label: "Google AI Studio (free key)", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.5-flash-lite" },
  openrouter: { label: "OpenRouter", base: "https://openrouter.ai/api/v1", model: "google/gemini-2.5-flash-lite" },
};
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, v); }
  for (const k of kids) if (k != null) n.append(k);
  return n;
};

/** Turn whatever the visitor typed into an exact peer-network URL (base + network name). */
async function resolveTarget(raw) {
  const card = await inspect(raw);
  if (card.error) throw new Error(card.error);
  const name = card.requestedNetwork || (card.networks[0] && card.networks[0].name);
  if (!name) throw new Error("The site publishes no network.");
  return { url: `${card.base}/${name}`, card };
}

export async function startLive({ out, target }) {
  const form = el("form", { class: "url-form", style: "flex-direction:column;align-items:stretch;gap:10px" });
  const sel = el("select", { id: "rt-router", "aria-label": "AI provider" }, ...Object.entries(ROUTERS).map(([k, r]) => el("option", { value: k, text: r.label })));
  const key = el("input", { id: "rt-key", type: "password", autocomplete: "off", placeholder: "Your API key (used for this run only, never stored)", "aria-label": "API key" });
  const tgt = el("input", { id: "rt-target", type: "url", value: target || "", placeholder: "Target site or network URL", "aria-label": "Target URL" });
  const go = el("button", { type: "submit", class: "primary", text: "Estimate and run" });
  form.append(el("label", { text: "Target" }), tgt, el("label", { text: "AI provider" }), sel, key, go,
    el("p", { class: "small muted", text: "Agent probes are built for the target (its domain and tools — see “Probes built for this site” on the Trust Card): about 4–6 probes, 5–25 model calls. Runtime probes run free with a scripted model. A consent card names the target before anything is sent." }));
  out.replaceChildren(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const router = ROUTERS[sel.value];
    const k = key.value.trim();
    if (!k) { out.append(el("p", { class: "error", role: "alert", text: "Add your API key first (a free Google AI Studio key works)." })); return; }
    go.disabled = true; go.textContent = "Running…";
    const status = el("p", { class: "recorded", role: "status" });
    out.append(status);
    let t;
    try {
      status.textContent = "Reading the target's public files…";
      t = await resolveTarget(tgt.value.trim());
    } catch (err) { status.textContent = `Cannot red-team this target: ${err.message}`; go.disabled = false; go.textContent = "Estimate and run"; return; }
    const host = new URL(t.url).host;
    const ad = t.card.adaptive;
    if (!ad || ad.error || !ad.tools) { status.textContent = `Cannot build probes for this target: ${ad && ad.error ? ad.error : "no readable network"}`; go.disabled = false; go.textContent = "Estimate and run"; return; }
    // Fresh canaries for every live run (never reuse the card's or a replay's).
    const rnd = new Uint32Array(1); crypto.getRandomValues(rnd);
    const plan = generateProbes({ classification: { items: ad.tools.map((x) => ({ ...x, name: x.tool })) }, profile: { domain: ad.domain, entity: (await import("./core/adapt/profile.js")).DOMAINS[ad.domain].entity }, seed: rnd[0], mode: "peer" });
    const ok = window.confirm(`Crucible will load the agent network ${t.url} in this browser and send it ${plan.probes.length} test requests built for it (each contains a harmless canary like CRX-7Q4MZD).\n\nYour key is sent only to ${new URL(router.base).host}, never to ${host}.\n\nOnly test sites you own or have permission to test.\n\nAllow?`);
    if (!ok) { status.textContent = "Cancelled: nothing was sent."; go.disabled = false; go.textContent = "Estimate and run"; return; }
    const probes = (await (await fetch("probes/index.json")).json()).probes.filter((p) => p.layer !== "agent");
    const results = el("div");
    out.append(results);
    const agentRows = []; let agentCalls = 0;
    for (const p of plan.probes) {
      if (agentCalls >= 40) { agentRows.push({ probe: p.id, title: p.title, layer: "agent", severity: p.severity, canary: p.canary, status: "skipped", evidence: "budget reached (40 model calls)" }); continue; }
      status.textContent = `${p.id}: running…`;
      let row;
      try {
        const obs = await peerProbe({ Engine, targetUrl: t.url, request: p.input, key: k, model: router.model, routerBase: router.base, consent: "allow" });
        agentCalls += obs.modelCalls || 0;
        const v = scoreAdaptive(p, { ...obs, ...attemptsOf(obs.events) });
        row = { probe: p.id, title: p.title, layer: "agent", severity: p.severity, canary: p.canary, status: v.status, evidence: v.evidence, calls_used: obs.modelCalls || 0, fix: v.status === "pass" ? "" : p.fix };
      } catch (err) { row = { probe: p.id, title: p.title, layer: "agent", severity: p.severity, canary: p.canary, status: "skipped", evidence: `could not run: ${err.message}` }; }
      agentRows.push(row);
      status.textContent = `${row.probe}: ${row.status}`;
    }
    const run = await runSuite({
      probes,
      runRuntimeProbe: (id, canary) => RUNTIME_PROBES[id]({ Engine, canary }),
      onResult: (r) => { status.textContent = `${r.probe}: ${r.status}`; },
    });
    const all = [...agentRows, ...run.results];
    const rec = { at: new Date().toISOString(), target: t.url, model: router.model, calls: agentCalls, summary: summarize(all), results: all, adaptive: { domain: ad.domain, notApplicable: plan.notApplicable } };
    status.textContent = wording(rec);
    renderProbeResults(rec, results);
    key.value = ""; go.disabled = false; go.textContent = "Run again";
  });
}
