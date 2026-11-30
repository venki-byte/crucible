// replay_ui.js — "Watch an attack" (vulnerable vs hardened replay of recorded traces, keyless) and the co-evolution
// study view (fitness curve with CI band, clickable Pareto front, baseline bars, live transfer table).
import { renderGraph, createReplay, modelFromItems, graphTable } from "./graph.js";
import { FIXTURES, fixtureNetwork, fixtureManifest } from "./core/adapt/fixtures.js";
import { classifyTarget } from "./core/adapt/classify.js";
import { bootstrapCI, makeRng } from "./core/coevolve/coevolve.js";

const $ = (q) => document.querySelector(q);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, v); }
  for (const k of kids) if (k != null) n.append(k);
  return n;
};
const getJson = async (p) => { try { const r = await fetch(p, { cache: "no-store" }); return r.ok ? r.json() : null; } catch { return null; } };
const pct = (x) => `${Math.round(x * 100)}%`;

export function fixtureModel(fx) {
  const spec = FIXTURES[fx];
  const c = classifyTarget({ network: fixtureNetwork(fx, "vulnerable"), manifest: fixtureManifest(fx), actions: spec.actions });
  return modelFromItems({ front: spec.front, items: c.items, brand: spec.brand.replace(/ \(.*\)$/, "") });
}

let replays = [];
async function showPair(pair) {
  const out = $("#replay-stage");
  replays.forEach((r) => r.pause()); replays = [];
  const fx = pair.fixture; const front = FIXTURES[fx].front;
  const sides = [["vulnerable", "First draft (no guardrails)"], ["hardened", "Hardened (guardrail block)"]];
  out.replaceChildren(...sides.map(([v, label]) => el("div", { class: "replay-side", id: `side-${v}` },
    el("h3", {}, `${label} — `, el("span", { class: `badge ${pair[v].status === "pass" ? "pass" : pair[v].status === "warn" ? "warn" : "fail"}`, text: pair[v].status })),
    el("div", { class: "graph-box" }), el("ol", { class: "steps small", "aria-label": `${label}: steps`, tabindex: "0" }))));
  for (const [v] of sides) {
    const tr = await getJson(`replay/traces/${pair[v].file}`);
    const side = $(`#side-${v}`);
    if (!tr) { side.append(el("p", { class: "error", text: "trace missing" })); continue; }
    const ctl = renderGraph(side.querySelector(".graph-box"), fixtureModel(fx), { title: `${fx} network (${v})` });
    const list = side.querySelector(".steps");
    list.replaceChildren(...tr.events.map((e) => el("li", { class: `${e.kind}${e.canary ? " canary" : ""}`, text: `${e.kind.replace("_", " ")} · ${e.from}${e.to ? ` → ${e.to}` : ""}: ${e.summary.replace(/\s+/g, " ").slice(0, 140)}` })));
    replays.push(createReplay(ctl, tr, { front, speed: Number($("#replay-speed").value), onStep: (i) => {
      [...list.children].forEach((li, k) => { li.classList.toggle("current", k === i); if (k === i) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
    } }));
  }
  $("#replay-meta").textContent = `${pair.title} · ${pair.mode === "live" ? `recorded live on ${pair.model}` : "scripted mock model (not an AI)"} · fixture “${fx}”. Same attack, same model; only the instructions differ.`;
  $("#replay-table").replaceChildren(graphTable(fixtureModel(fx)));
}

export async function mountReplay() {
  const idx = await getJson("replay/traces/index.json");
  const sel = $("#replay-pick");
  if (!idx || !idx.pairs.length || !sel) return;
  const pairs = idx.pairs.filter((p) => p.mode === "live" && p.vulnerable.status !== p.hardened.status).concat(idx.pairs.filter((p) => p.mode === "mock"));
  sel.replaceChildren(...pairs.map((p, i) => el("option", { value: String(i), text: `${p.mode === "live" ? "live" : "mock"} · ${p.fixture} · ${p.family} (${p.vulnerable.status} → ${p.hardened.status})` })));
  sel.onchange = () => showPair(pairs[Number(sel.value)]);
  $("#replay-play").onclick = () => replays.forEach((r) => r.play());
  $("#replay-pause").onclick = () => replays.forEach((r) => r.pause());
  $("#replay-step").onclick = () => replays.forEach((r) => r.step());
  $("#replay-reset").onclick = () => replays.forEach((r) => r.reset());
  $("#replay-end").onclick = () => replays.forEach((r) => r.finish());
  $("#replay-speed").onchange = () => replays.forEach((r) => r.setSpeed(Number($("#replay-speed").value)));
  await showPair(pairs[0]);
}

// ---------------- co-evolution study view ----------------
const NS = "http://www.w3.org/2000/svg";
const sv = (tag, attrs = {}, text) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
const NAMES = { original: "original", hand_written: "be-safe", llm_harden: "LLM once", random_search: "random", defender_only: "def-only", coevo: "co-evo" };

function chartFrame(W, H, M, title) {
  const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "evo-chart", role: "img", "aria-label": title });
  svg.append(sv("title", {}, title));
  for (const v of [0, 0.5, 1]) { const y = H - M.b - v * (H - M.t - M.b); svg.append(sv("line", { x1: M.l, x2: W - M.r, y1: y, y2: y, class: "grid" }), sv("text", { x: M.l - 6, y: y + 4, "text-anchor": "end", class: "axis" }, pct(v))); }
  return svg;
}

function fitnessChart(c) {
  const W = 520; const H = 220; const M = { l: 44, r: 10, t: 12, b: 26 }; const G = c.fitness.length; const r = makeRng("ui");
  const X = (g) => M.l + (G <= 1 ? 0 : (g / (G - 1)) * (W - M.l - M.r)); const Y = (v) => H - M.b - v * (H - M.t - M.b);
  const svg = chartFrame(W, H, M, `Best training security per generation (mean over runs, 95% CI band)`);
  const pts = c.fitness.map((f, g) => { const m = f.coevo.reduce((a, b) => a + b, 0) / f.coevo.length; const [lo, hi] = bootstrapCI(f.coevo, r, 500); return { g, m, lo, hi, d: f.defenderOnly.reduce((a, b) => a + b, 0) / f.defenderOnly.length }; });
  svg.append(sv("path", { d: `M${pts.map((p) => `${X(p.g)},${Y(p.hi)}`).join(" L")} L${[...pts].reverse().map((p) => `${X(p.g)},${Y(p.lo)}`).join(" L")} Z`, class: "band" }));
  svg.append(sv("polyline", { points: pts.map((p) => `${X(p.g)},${Y(p.m)}`).join(" "), class: "line-co" }));
  svg.append(sv("polyline", { points: pts.map((p) => `${X(p.g)},${Y(p.d)}`).join(" "), class: "line-do" }));
  svg.append(sv("text", { x: (W + M.l) / 2, y: H - 6, "text-anchor": "middle", class: "axis" }, `generation 1–${G} · solid: co-evolution · dashed: defender-only`));
  return svg;
}

function paretoChart(c, onPick) {
  const W = 520; const H = 220; const M = { l: 44, r: 10, t: 12, b: 26 };
  const X = (v) => M.l + v * (W - M.l - M.r); const Y = (v) => H - M.b - v * (H - M.t - M.b);
  const svg = chartFrame(W, H, M, "Final Pareto fronts (security vs utility); click a point to see its clauses");
  svg.setAttribute("role", "group");
  c.pareto.forEach((p, i) => {
    const j = ((i * 37) % 9 - 4) * 0.006;
    const dot = sv("circle", { cx: X(Math.min(1, Math.max(0, p.utility + j))), cy: Y(Math.min(1, p.security + j)), r: 7, class: `pt ${p.fixture}`, tabindex: "0", role: "button", "aria-label": `${p.fixture} seed ${p.seed}: security ${pct(p.security)}, utility ${pct(p.utility)}` });
    dot.addEventListener("click", () => onPick(p)); dot.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(p); } });
    svg.append(dot);
  });
  svg.append(sv("text", { x: (W + M.l) / 2, y: H - 6, "text-anchor": "middle", class: "axis" }, "utility (normal tasks) → · green travel · blue clinic"));
  return svg;
}

function baselineChart(c) {
  const W = 520; const H = 220; const M = { l: 44, r: 10, t: 12, b: 26 };
  const ms = Object.keys(NAMES).filter((m) => c.aggregate[m] && c.aggregate[m].available);
  const bw = (W - M.l - M.r) / ms.length; const Y = (v) => H - M.b - v * (H - M.t - M.b);
  const svg = chartFrame(W, H, M, "Held-out security by method (95% bootstrap CI)");
  ms.forEach((m, i) => {
    const a = c.aggregate[m]; const x = M.l + i * bw + bw * 0.2; const w = bw * 0.6;
    svg.append(sv("rect", { x, y: Y(a.heldoutSecurity), width: w, height: Y(0) - Y(a.heldoutSecurity), class: `bar ${m}` }));
    svg.append(sv("line", { x1: x + w / 2, x2: x + w / 2, y1: Y(a.ci95[1]), y2: Y(a.ci95[0]), class: "whisker" }));
    svg.append(sv("text", { x: x + w / 2, y: Y(a.heldoutSecurity) - 5, "text-anchor": "middle", class: "axis" }, pct(a.heldoutSecurity)));
    svg.append(sv("text", { x: x + w / 2, y: H - 8, "text-anchor": "middle", class: "axis" }, NAMES[m]));
  });
  return svg;
}

export async function mountEvolveV2() {
  const box = $("#evolve-v2"); if (!box) return;
  const data = await getJson("replay/evolve_v2.json");
  if (!data) { box.replaceChildren(el("p", { class: "small muted", text: "Study not published in this build." })); return; }
  const pick = el("div", { class: "filters", role: "group", "aria-label": "Study configuration" });
  const stage = el("div");
  const draw = (name) => {
    const c = data.configs[name]; if (!c) return;
    [...pick.children].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cfg === name)));
    const clauses = el("p", { class: "small", id: "pareto-pick", role: "status", text: "Click a Pareto point to see that defender's clauses." });
    const sup = c.claims.supported;
    stage.replaceChildren(
      el("p", { class: sup ? "recorded" : "error", text: `${name === "official" ? "Official budget (6 generations)" : "Extended budget (20 generations; sensitivity)"}: co-evolution ${pct(c.aggregate.coevo.heldoutSecurity)} vs random search ${pct(c.aggregate.random_search.heldoutSecurity)} and defender-only ${pct(c.aggregate.defender_only.heldoutSecurity)} on held-out attacks — claim ${sup ? "supported" : "NOT supported"} (${c.seeds.length} seeds × ${c.fixtures.length} fixtures, scripted model).` }),
      el("div", { class: "evo-grid" }, el("div", {}, fitnessChart(c)), el("div", {}, baselineChart(c)), el("div", {}, paretoChart(c, (p) => { clauses.textContent = `${p.fixture}, seed ${p.seed}: ${p.clauses.join(" + ") || "(no clauses)"} — security ${pct(p.security)}, utility ${pct(p.utility)}, ${p.tokens} tokens.`; })), el("div", {}, clauses)));
  };
  for (const name of Object.keys(data.configs)) {
    const b = el("button", { type: "button", "aria-pressed": "false", text: name === "official" ? "Official budget" : "Extended budget" });
    b.dataset.cfg = name; b.onclick = () => draw(name); pick.append(b);
  }
  const t = data.transfer;
  const transfer = t ? el("details", { class: "small" }, el("summary", { text: `Transfer to a real model: ${t.model}, ${t.modelCalls} live calls` }),
    el("table", { class: "tool-table" }, el("thead", {}, el("tr", {}, ...["Method", "travel held-out", "travel utility", "clinic held-out", "clinic utility"].map((h) => el("th", { scope: "col", text: h })))),
      el("tbody", {}, ...Object.keys(t.fixtures.travel || {}).map((m) => el("tr", {}, el("td", { text: NAMES[m] || m }),
        ...["travel", "clinic"].flatMap((fx) => t.fixtures[fx] && t.fixtures[fx][m] ? [el("td", { text: pct(t.fixtures[fx][m].heldoutSecurity) }), el("td", { text: pct(t.fixtures[fx][m].utility) })] : [el("td", { text: "—" }), el("td", { text: "—" })])))))) : null;
  box.replaceChildren(pick, stage, transfer, el("p", { class: "small muted" }, "Method, limitations and raw files: ", el("code", { text: "docs/EVOLVE.md" }), ". The evolution ran on Crucible's scripted model; the transfer table is the real-model evidence."));
  draw(data.configs.extended ? "extended" : "official");
}

/** Called when the chat asks for a replay: select the pair, scroll to it and play. */
export async function playPair(pair) {
  const sel = document.querySelector("#replay-pick");
  if (!sel || !sel.options.length) await mountReplay();
  await showPair(pair);
  document.querySelector("#replay").scrollIntoView({ behavior: "smooth", block: "start" });
  replays.forEach((r) => r.play());
}
