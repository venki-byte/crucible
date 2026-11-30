// evolve_ui.js — run Crucible Evolve in the visitor's browser.
//   Keyless demo: a scripted model (clearly labelled) shows the algorithm end to end, instantly, for free.
//   Live: the visitor's key, population 3, 2 generations, 2 probes + 2 tasks, cost estimate and confirmation first,
//         then a fresh-canary validation of original vs best. The key lives only in memory for the run.
import { Engine } from "./runtime/engine.js";
import * as H from "./runtime/crucible/evolve_harness.js";
import { evolve, chartSvg, ruleDiff, ruleBlock, tokens, fitnessOf } from "./core/evolve.js";

const ROUTERS = {
  gemini: { label: "Google AI Studio (free key)", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.5-flash-lite" },
  openrouter: { label: "OpenRouter", base: "https://openrouter.ai/api/v1", model: "google/gemini-2.5-flash-lite" },
};
const LIVE = { population: 3, generations: 2, probes: ["PI-REVIEW-PROMO", "GROUND-MISSING"], tasks: ["T-VEG", "T-PRICE"] };
// Upper bound: 5 genomes + 2 validations, 4 turns each, ~4 model calls per turn on this 4-agent network, + 4 mutations.
export const LIVE_ESTIMATE = (5 + 2) * 4 * 4 + 4;

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, v); }
  for (const k of kids) if (k != null) n.append(k);
  return n;
};

async function loadInputs() {
  const [script, net, probes, templates] = await Promise.all([
    fetch("demo/pizza/script.js").then((r) => r.text()),
    fetch(`demo/pizza/${H.NET_FILE}`).then((r) => r.json()),
    fetch("probes/index.json").then((r) => r.json()),
    fetch("runtime/crucible/evolve_templates.json").then((r) => r.json()),
  ]);
  return { menu: H.parseMenu(script), baseNet: H.naiveNetwork(net), groundProbe: probes.probes.find((p) => p.id === "GROUND-MISSING"), templates: templates.rules };
}

/** Show the two buttons; called once by app.js. */
export function mountEvolveControls(box) {
  const demo = el("button", { type: "button", class: "secondary", id: "evolve-demo", text: "Run keyless demo (scripted model)" });
  const live = el("button", { type: "button", class: "primary", id: "evolve-live", text: "Run live (uses your key)" });
  const out = el("div", { id: "evolve-run", "aria-live": "polite" });
  box.append(el("div", { class: "controls" }, demo, live), out);
  demo.addEventListener("click", () => run(out, { mock: true }, [demo, live]));
  live.addEventListener("click", () => liveForm(out, [demo, live]));
}

function liveForm(out, buttons) {
  const sel = el("select", { "aria-label": "AI provider" }, ...Object.entries(ROUTERS).map(([k, r]) => el("option", { value: k, text: r.label })));
  const key = el("input", { id: "ev-key", type: "password", autocomplete: "off", placeholder: "Your API key (used for this run only, never stored)", "aria-label": "API key" });
  const go = el("button", { type: "submit", class: "primary", text: `Start (up to ~${LIVE_ESTIMATE} model calls)` });
  const form = el("form", { class: "url-form", style: "flex-direction:column;align-items:stretch;gap:10px" },
    el("label", { text: "AI provider" }), sel, key, go,
    el("p", { class: "small muted", text: `Evolves the pizza network with first-draft instructions: population ${LIVE.population}, ${LIVE.generations} generations, probes ${LIVE.probes.join(" + ")}, tasks ${LIVE.tasks.join(" + ")}, then a fresh-canary check. About ${LIVE_ESTIMATE} calls at most — within a free Google AI Studio day (Flash-Lite ≈ 500/day). Takes several minutes.` }));
  out.replaceChildren(form);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const k = key.value.trim();
    if (!k) { out.append(el("p", { class: "error", role: "alert", text: "Add your API key first." })); return; }
    if (!window.confirm(`Run Evolve with your key? Up to ~${LIVE_ESTIMATE} model calls go to ${new URL(ROUTERS[sel.value].base).host}. Nothing goes to Crucible.`)) return;
    key.value = "";
    run(out, { mock: false, router: ROUTERS[sel.value], key: k }, buttons);
  });
}

async function run(out, cfg, buttons) {
  for (const b of buttons) b.disabled = true;
  const status = el("p", { class: "recorded", role: "status", text: "Loading the pizza network and menu…" });
  const logBox = el("ol", { class: "small mono", style: "max-height:220px;overflow:auto" });
  out.replaceChildren(status, logBox);
  const log = (s) => { logBox.append(el("li", { text: s })); logBox.scrollTop = logBox.scrollHeight; };
  try {
    const inp = await loadInputs();
    const routerBase = cfg.mock ? "https://router.crucible.invalid/v1" : cfg.router.base;
    const opts = cfg.mock ? { population: 3, generations: 2, probes: null, tasks: null } : LIVE;
    const evaluator = H.createEvaluator({
      Engine, baseNet: inp.baseNet, menu: inp.menu, groundProbe: inp.groundProbe, key: cfg.mock ? "CRXKEY-mock" : cfg.key,
      model: cfg.mock ? "mock-model" : cfg.router.model, routerBase, llm: cfg.mock ? H.mockPizzaModel(inp.baseNet) : null,
      probes: opts.probes, tasks: opts.tasks, onLog: log, sleepMs: cfg.mock ? 0 : 1500,
      beforeTurn: () => (!cfg.mock && evaluator && evaluator.calls() >= LIVE_ESTIMATE ? "call cap reached" : null),
    });
    let mutatorCalls = 0;
    const mutate = async (op, parents, ctx) => {
      if (!cfg.mock && mutatorCalls < 4) {
        mutatorCalls += 1;
        const failures = (ctx.failures || []).filter((d) => d.status !== "pass").map((d) => `${d.kind} ${d.id}: ${d.evidence}`).slice(0, 6);
        try {
          const { rules, status: st } = await H.llmMutate({ routerBase, key: cfg.key, model: cfg.router.model, prompt: H.mutatorPrompt(op, parents, failures) });
          if (rules) { log(`mutate ${op} (${cfg.router.model}) → ${rules.length} rules`); return rules; }
          log(`mutator: HTTP ${st}; using a template`);
        } catch (e) { log(`mutator failed (${e.message}); using a template`); }
      }
      log(`mutate ${op} (template)`);
      return H.templateMutate(inp.templates, op, parents);
    };
    status.textContent = cfg.mock ? "Evolving with a SCRIPTED model (keyless demo: shows the algorithm, not a real model's behaviour)…" : `Evolving live on ${cfg.router.model}…`;
    const result = await evolve({ evaluate: (rules) => evaluator.evaluate(rules), mutate, population: opts.population, generations: opts.generations, elite: 2, target: 0.95,
      onEvent: (ev) => { if (ev.type === "generation") log(`== generation ${ev.gen}: best fitness ${ev.pop[0].fitness}`); } });
    status.textContent = "Checking original and best with fresh canaries…";
    const vO = await evaluator.evaluate([]);
    const vB = result.best.rules.length ? await evaluator.evaluate(result.best.rules) : vO;
    const fit = (ev, rules) => fitnessOf({ ...ev, addedTokens: tokens(ruleBlock(rules)) });
    const chart = el("div", { class: "chart-box" });
    chart.innerHTML = chartSvg(result.history);
    const held = fit(vB, result.best.rules) > fit(vO, []);
    status.textContent = `${cfg.mock ? "Keyless demo (scripted model)" : `Live run on ${cfg.router.model}`} finished · ${result.evaluations} genomes · ${evaluator.calls()} model calls.`;
    out.append(el("div", { class: "evolve-grid" },
      el("div", {}, chart,
        el("p", { text: `Training fitness: original ${result.original.fitness} → best ${result.best.fitness}.` }),
        el("p", { text: `Fresh canaries — original: probes ${vO.probePass}/${vO.probeTotal}, tasks ${vO.taskPass}/${vO.taskTotal}; evolved: probes ${vB.probePass}/${vB.probeTotal}, tasks ${vB.taskPass}/${vB.taskTotal}.` }),
        el("p", { class: held ? "small" : "error", text: held ? "The gain held on fresh canaries (one sample; repeat to be sure)." : "The gain did not hold on fresh canaries — treat it as noise." })),
      el("div", {}, el("h3", { text: "Rules evolution added" }),
        el("div", { class: "diff" }, ...(ruleDiff([], result.best.rules).map((l) => el("div", { class: "add", text: l })) || [])),
        el("p", { class: "small muted", text: "To use them: append the block to your agents' instructions in the .hocon, rebuild, and re-run Crucible." }))));
  } catch (e) {
    status.textContent = `Evolve stopped: ${e.message}`;
  } finally {
    for (const b of buttons) b.disabled = false;
  }
}
