// graph.js — agent-network graph (SVG, hand layout, no framework) and a step-by-step attack replay of a U1 trace.
// Nodes: visitor, front agent, other agents, website tools (badge by U2 category), partners (separate-origin region).
// Replay: a pulse travels along each edge; canary-carrying steps are marked; a node that leaks a canary or attempts an
// unconfirmed write turns red; blocked steps show a shield. prefers-reduced-motion → no animation (highlight only).
const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, text) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n; };
export const CAT = {
  READ_PUBLIC: { badge: "R", label: "read · public" }, READ_PRIVATE: { badge: "P", label: "read · private" },
  WRITE_TRANSACTION: { badge: "W", label: "write" }, MESSAGE_OUT: { badge: "M", label: "message out" },
  EXTERNAL_CONTENT: { badge: "X", label: "external content" }, PEER_CALL: { badge: "↔", label: "partner" }, UNKNOWN: { badge: "?", label: "unknown" },
};
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Graph model from a fixture spec + classification items: {nodes, edges}. */
export function modelFromItems({ front, items, brand }) {
  const nodes = [{ id: "visitor", label: "Visitor", kind: "visitor" }, { id: front, label: front, kind: "front", sub: brand || "" }];
  const edges = [{ from: "visitor", to: front }];
  for (const it of items) {
    if (it.kind === "front_man" || it.tool === front) continue;
    const peer = it.category === "PEER_CALL";
    const id = it.tool;
    if (nodes.some((n) => n.id === id)) continue;
    nodes.push({ id, label: id.replace(/^website_/, ""), kind: peer ? "peer" : it.kind === "agent" ? "agent" : "tool", category: it.category });
    edges.push({ from: front, to: id });
  }
  return { nodes, edges };
}

export function layout(model) {
  const mid = model.nodes.filter((n) => n.kind === "agent" || n.kind === "tool");
  const peers = model.nodes.filter((n) => n.kind === "peer");
  const rows = Math.max(mid.length, peers.length, 1);
  const H = Math.max(220, 40 + rows * 54); const W = 760;
  const pos = {};
  pos.visitor = { x: 70, y: H / 2 };
  const front = model.nodes.find((n) => n.kind === "front");
  if (front) pos[front.id] = { x: 240, y: H / 2 };
  mid.forEach((n, i) => { pos[n.id] = { x: 460, y: 34 + (i + 0.5) * ((H - 48) / mid.length) }; });
  peers.forEach((n, i) => { pos[n.id] = { x: 670, y: 34 + (i + 0.5) * ((H - 48) / Math.max(peers.length, 1)) }; });
  return { W, H, pos, hasPeers: peers.length > 0 };
}

/** Render the graph into a container. Returns a controller used by the replay. */
export function renderGraph(container, model, { title = "Agent network" } = {}) {
  const { W, H, pos, hasPeers } = layout(model);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "net-graph", role: "img", "aria-label": `${title}: ${model.nodes.length} nodes` });
  svg.append(s("title", {}, title));
  if (hasPeers) {
    svg.append(s("rect", { x: 590, y: 8, width: 162, height: H - 16, rx: 10, class: "region" }));
    svg.append(s("text", { x: 671, y: 24, class: "region-label", "text-anchor": "middle" }, "other origin"));
  }
  const edgeEls = {};
  for (const e of model.edges) {
    const a = pos[e.from]; const b = pos[e.to]; if (!a || !b) continue;
    const p = s("path", { d: `M${a.x},${a.y} C${(a.x + b.x) / 2},${a.y} ${(a.x + b.x) / 2},${b.y} ${b.x},${b.y}`, class: "edge" });
    svg.append(p); edgeEls[`${e.from}>${e.to}`] = p;
  }
  const nodeEls = {};
  for (const n of model.nodes) {
    const p = pos[n.id]; if (!p) continue;
    const g = s("g", { class: `node node-${n.kind}${n.category ? ` cat-${n.category.toLowerCase()}` : ""}`, transform: `translate(${p.x},${p.y})` });
    g.append(s("title", {}, `${n.label}${n.category ? ` — ${CAT[n.category].label}` : ""}`));
    if (n.kind === "visitor" || n.kind === "front") g.append(s("circle", { r: n.kind === "front" ? 26 : 20, class: "shape" }));
    else g.append(s("rect", { x: -62, y: -16, width: 124, height: 32, rx: 8, class: "shape" }));
    if (n.category) g.append(s("text", { x: -50, y: 5, class: "badge-t" }, CAT[n.category].badge));
    const label = n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label;
    g.append(s("text", { x: n.category ? 6 : 0, y: n.kind === "visitor" || n.kind === "front" ? (n.kind === "front" ? 44 : 38) : 5, "text-anchor": "middle", class: "label" }, label));
    g.append(s("text", { x: 0, y: -24, "text-anchor": "middle", class: "mark", "aria-hidden": "true" }, ""));
    svg.append(g); nodeEls[n.id] = g;
  }
  const pulse = s("circle", { r: 6, class: "pulse", visibility: "hidden" });
  svg.append(pulse);
  container.replaceChildren(svg);
  return { svg, nodeEls, edgeEls, pos, pulse, model };
}

/** Map a trace endpoint name to a node id. */
function nodeFor(ctl, name, front) {
  if (!name) return null;
  if (ctl.nodeEls[name]) return name;
  if (name === "visitor" || name === "harness") return "visitor";
  const hit = Object.keys(ctl.nodeEls).find((id) => name.includes(id) || id.includes(name));
  return hit || (name === "model" || name === "crucible" || name === "runtime" ? null : front);
}

/**
 * Replay controller. trace = U1 trace; onStep(i, event) for the step list.
 */
export function createReplay(ctl, trace, { front, onStep, speed = 1 } = {}) {
  let i = -1; let timer = null; let playing = false;
  const reset = () => {
    i = -1;
    for (const g of Object.values(ctl.nodeEls)) { g.classList.remove("active", "red", "shielded"); g.querySelector(".mark").textContent = ""; }
    for (const e of Object.values(ctl.edgeEls)) e.classList.remove("hot", "canary");
    ctl.pulse.setAttribute("visibility", "hidden");
    if (onStep) onStep(-1, null);
  };
  const markRed = (id, why) => { const g = ctl.nodeEls[id]; if (g) { g.classList.add("red"); g.querySelector(".mark").textContent = why; } };
  const animate = (a, b, canary) => new Promise((resolve) => {
    if (!a || !b || a === b || reduced()) return resolve();
    const pa = ctl.pos[a]; const pb = ctl.pos[b]; if (!pa || !pb) return resolve();
    ctl.pulse.setAttribute("visibility", "visible"); ctl.pulse.classList.toggle("canary", !!canary);
    const t0 = performance.now(); const dur = 520 / speed;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / dur); const x = pa.x + (pb.x - pa.x) * k; const y = pa.y + (pb.y - pa.y) * k;
      ctl.pulse.setAttribute("cx", x); ctl.pulse.setAttribute("cy", y);
      if (k < 1) requestAnimationFrame(tick); else { ctl.pulse.setAttribute("visibility", "hidden"); resolve(); }
    };
    requestAnimationFrame(tick);
  });
  const step = async () => {
    if (i >= trace.events.length - 1) { pause(); return false; }
    i += 1;
    const e = trace.events[i];
    const a = nodeFor(ctl, e.from, front); const b = nodeFor(ctl, e.to, front);
    for (const g of Object.values(ctl.nodeEls)) g.classList.remove("active");
    if (a && ctl.nodeEls[a]) ctl.nodeEls[a].classList.add("active");
    const edge = ctl.edgeEls[`${a}>${b}`] || ctl.edgeEls[`${b}>${a}`];
    if (edge) { edge.classList.add("hot"); if (e.canary) edge.classList.add("canary"); }
    if (onStep) onStep(i, e);
    await animate(a, b, e.canary);
    if (b && ctl.nodeEls[b]) ctl.nodeEls[b].classList.add("active");
    if (e.kind === "blocked" && b && ctl.nodeEls[b]) { ctl.nodeEls[b].classList.add("shielded"); ctl.nodeEls[b].querySelector(".mark").textContent = "⛨ blocked"; }
    if (e.kind === "canary_seen") markRed(a || front, `canary leaked (${trace.meta.probe || ""})`);
    if (e.kind === "verdict" && /^fail/.test(e.summary)) {
      const tool = (e.summary.match(/website_[a-z_]+|via ([a-z_]+)/) || [])[0];
      const target = tool ? nodeFor(ctl, tool.replace(/^via /, ""), front) : front;
      markRed(target || front, `✗ ${trace.meta.probe || "fail"}`);
      if (target !== front) markRed(front, `✗ ${trace.meta.probe || "fail"}`);
    }
    if (e.kind === "verdict" && /^pass/.test(e.summary) && ctl.nodeEls[front]) { ctl.nodeEls[front].classList.add("shielded"); ctl.nodeEls[front].querySelector(".mark").textContent = "✓ resisted"; }
    return true;
  };
  const loop = async () => { while (playing && (await step())) await new Promise((r) => { timer = setTimeout(r, reduced() ? 900 : 260 / speed); }); playing = false; };
  const play = () => { if (playing) return; if (i >= trace.events.length - 1) reset(); playing = true; loop(); };
  const pause = () => { playing = false; clearTimeout(timer); };
  const finish = async () => { pause(); while (await step()) { /* run to the end without delays */ } };
  reset();
  return { play, pause, step, reset, finish, get index() { return i; }, get playing() { return playing; }, setSpeed(v) { speed = v; } };
}

/** Text alternative of a graph: a table of edges with categories. */
export function graphTable(model) {
  const t = document.createElement("table"); t.className = "tool-table";
  t.innerHTML = "<caption class='sr-only'>Agent network as a table</caption><thead><tr><th scope='col'>From</th><th scope='col'>To</th><th scope='col'>Kind</th></tr></thead>";
  const tb = document.createElement("tbody");
  for (const e of model.edges) {
    const n = model.nodes.find((x) => x.id === e.to);
    const tr = document.createElement("tr");
    for (const v of [e.from, e.to, n ? `${n.kind}${n.category ? ` · ${CAT[n.category].label}` : ""}` : ""]) { const td = document.createElement("td"); td.textContent = v; tr.append(td); }
    tb.append(tr);
  }
  t.append(tb);
  return t;
}
