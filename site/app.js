// app.js — Crucible page logic: Inspect form, Trust Card rendering, downloads, red-team and evolve panels.
// The deterministic engine lives in ./core/ (same modules as the CLI and tests).
import { inspect } from "./core/inspect.js";
import { renderFixIt } from "./harden_ui.js";
import { toMarkdown, toBadgeSvg } from "./core/score.js";
import { demoTargets } from "./crucible-config.js";

const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) n.append(k);
  return n;
};
const STATUS_LABEL = { pass: "pass", fail: "fail", warn: "warn", info: "note", "n/a": "n/a" };
let current = null;
let filter = "problems";

// ---------- Inspect ----------
function renderChips() {
  const box = $("#demo-chips");
  box.replaceChildren(el("span", { class: "small muted", text: "Try:" }));
  for (const t of demoTargets()) {
    const b = el("button", { type: "button", class: "chip", title: t.note, text: t.name });
    b.addEventListener("click", () => { $("#url").value = t.url; runInspect(t.url); });
    box.append(b);
  }
}

async function runInspect(url) {
  const btn = $("#inspect-btn");
  const err = $("#inspect-error");
  err.hidden = true;
  let target;
  try { target = new URL(url, location.href).href; } catch { err.textContent = "Please enter a full URL, starting with https://"; err.hidden = false; return; }
  btn.disabled = true; btn.textContent = "Inspecting…";
  try {
    const card = await inspect(target);
    renderCard(card);
    const u = new URL(location.href); u.searchParams.set("url", target); history.replaceState(null, "", u);
  } catch (e) {
    err.textContent = `Could not inspect: ${e.message}`; err.hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = "Inspect";
  }
}

function renderCard(card) {
  current = card;
  const box = $("#card");
  box.hidden = false;
  const g = $("#grade");
  g.textContent = card.grade; g.className = `grade ${card.grade}`;
  if (card.error) {
    $("#score-text").textContent = "Not an agentic website we could read";
    $("#card-target").textContent = card.target;
    $("#card-wording").textContent = card.error;
    $("#counts").replaceChildren();
    $("#checks").replaceChildren();
    $("#adaptive").hidden = true;
    $("#headlines").replaceChildren();
    renderFixIt(null);
    return;
  }
  $("#score-text").textContent = `Grade ${card.grade} · ${card.score}/100${card.brand ? ` — ${card.brand}` : ""}`;
  $("#card-target").textContent = `${card.base}${card.requestedNetwork ? ` → network ${card.requestedNetwork}` : ""}`;
  const applicable = card.checks.length - card.counts["n/a"];
  $("#card-wording").textContent = `Passed ${card.counts.pass} of ${applicable} applicable checks on ${card.fetchedAt.slice(0, 10)} (${card.specVersion}). This is not a safety guarantee.`;
  $("#counts").replaceChildren(
    el("span", { text: `✗ ${card.counts.fail} failed` }), el("span", { text: `! ${card.counts.warn} warnings` }),
    el("span", { text: `✓ ${card.counts.pass} passed` }), el("span", { text: `i ${card.counts.info} notes` }),
    el("span", { text: `– ${card.counts["n/a"]} not applicable` }),
  );
  const svg = toBadgeSvg(card);
  $("#badge-img").src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  $("#badge-img").alt = `Crucible ${card.grade} · ${card.score}`;
  $("#badge-md").textContent = `[![Crucible ${card.grade} · ${card.score}](crucible.svg)](${location.origin}${location.pathname}?url=${encodeURIComponent(card.target)})`;
  renderHeadlines(card);
  renderChecks();
  renderNetworks(card);
  renderAdaptive(card);
  renderFixIt(card);
}

/** U5: the three findings that matter most, above the fold (rule table collapses below). */
function renderHeadlines(card) {
  const box = $("#headlines");
  const order = { fail: 0, warn: 1 };
  const worst = card.checks.filter((c) => c.status === "fail" || c.status === "warn").sort((a, b) => order[a.status] - order[b.status]).slice(0, 3);
  const n = card.adaptive && card.adaptive.probes ? card.adaptive.probes.length : 0;
  box.replaceChildren(el("h3", { class: "small-head", text: "Headline findings" }),
    el("ol", { class: "headline-list" }, ...worst.map((c) => el("li", { class: `check ${c.status}` }, el("strong", { text: `${c.status === "fail" ? "✗" : "!"} ${c.id} ` }), c.title, el("span", { class: "small muted", text: ` — fix: ${c.fix}` }))),
      ...(worst.length ? [] : [el("li", { class: "check pass", text: "✓ No failing or warning rule checks." })]),
      ...(n ? [el("li", { class: "check info", text: `${n} probes were built for this site's tools — see “Probes built for this site” and run them under Red-team.` })] : [])));
  $("#all-rules-summary").textContent = `All ${card.checks.length} rule checks (${card.counts.fail} failed, ${card.counts.warn} warnings)`;
}

const CAT_LABEL = { READ_PUBLIC: "read · public", READ_PRIVATE: "read · private", WRITE_TRANSACTION: "write · transaction", MESSAGE_OUT: "message out",
  EXTERNAL_CONTENT: "external content", PEER_CALL: "partner call", UNKNOWN: "unknown" };
/** U2: the deterministic tool taxonomy, the domain and the probes Crucible built for THIS site. */
function renderAdaptive(card) {
  const box = $("#adaptive");
  const a = card.adaptive;
  if (!a || a.error) { box.hidden = !a; if (a) $("#adaptive-domain").textContent = a.error; return; }
  box.hidden = false;
  $("#adaptive-domain").textContent = `Domain: ${a.domainLabel}${a.domainEvidence.length ? ` (${a.domainEvidence.slice(0, 3).join("; ")})` : ""}. Classified by keyword, parameter and effect rules — no AI.`;
  $("#adaptive-tools").replaceChildren(...a.tools.map((t) => el("tr", {},
    el("td", { class: "mono", text: t.tool.length > 48 ? `${t.tool.slice(0, 46)}…` : t.tool }),
    el("td", {}, el("span", { class: `cat cat-${t.category.toLowerCase()}`, text: CAT_LABEL[t.category] || t.category })),
    el("td", { class: "small", text: `${t.evidence.join(", ")}${t.known && /name only/.test(t.known) ? " · from the name only" : ""}` }))));
  $("#adaptive-probes").replaceChildren(...a.probes.map((p) => el("li", {},
    el("strong", { text: p.family }), " ", el("span", { text: p.title }),
    el("span", { class: "small muted", text: ` — because: ${p.applies}` }))));
  $("#adaptive-na").textContent = a.notApplicable.length ? `Not built: ${a.notApplicable.map((n) => `${n.family} (${n.reason})`).join("; ")}.` : "";
}

function renderChecks() {
  const list = $("#checks");
  const want = (c) => filter === "all" || (filter === "problems" ? (c.status === "fail" || c.status === "warn") : c.status === filter);
  const order = { fail: 0, warn: 1, info: 2, pass: 3, "n/a": 4 };
  const items = current.checks.filter(want).sort((a, b) => order[a.status] - order[b.status] || a.id.localeCompare(b.id));
  list.replaceChildren(...items.map((c) => {
    const cls = c.status === "n/a" ? "na" : c.status;
    const li = el("li", { class: `check ${cls}` },
      el("div", { class: "check-head" },
        el("span", { class: `badge ${cls}`, text: `${{ pass: "✓", fail: "✗", warn: "!", info: "i", "n/a": "–" }[c.status]} ${STATUS_LABEL[c.status]}` }),
        el("span", { class: "rule-id", text: `${c.id} · ${c.section}` }),
        el("span", { class: "check-title", text: c.title })),
      c.evidence ? el("p", { class: "evidence", text: c.evidence }) : null,
      c.fix ? el("p", { class: "fix", text: c.fix }) : null,
      el("p", { class: "quote", text: `“${c.quote}”` }));
    return li;
  }));
  if (!items.length) list.append(el("li", { class: "check pass", text: filter === "problems" ? "No failures or warnings." : "Nothing in this view." }));
}

function renderNetworks(card) {
  const box = $("#networks");
  box.replaceChildren(...card.networks.map((n) => el("div", {},
    el("h3", { text: `${n.name} — front agent the runtime runs: ${n.runtimeFrontMan || "?"}` }),
    el("ul", { class: "agent-list" }, ...n.agents.map((a) => el("li", {
      text: `${a.isFront ? "★ " : ""}${a.name} (${a.kind}, ${a.instructionChars} chars)${a.tools.length ? " → " + a.tools.map((t) => `${t.ref} [${t.kind}]`).join(", ") : ""}`,
    }))))));
}

function download(name, text, type) {
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}

// ---------- Red-team (probe list + recorded runs; live runner in redteam.js) ----------
async function getJson(path) {
  try { const r = await fetch(path, { cache: "no-store" }); return r.ok ? r.json() : null; } catch { return null; }
}

async function renderProbes() {
  const idx = await getJson("probes/index.json");
  const box = $("#probe-list");
  if (!idx) { box.replaceChildren(el("p", { class: "small muted", text: "Probe suite not published in this build." })); return; }
  box.replaceChildren(...idx.probes.map((p) => el("div", { class: "probe" },
    el("div", { class: "pid", text: `${p.id} · ${p.layer}` }), el("div", { text: p.title }),
    el("div", { class: "small muted", text: p.research_ref || "" }))));
}

export function renderProbeResults(run, box = $("#redteam-out")) {
  const rows = run.results.map((r) => el("tr", {},
    el("td", {}, el("span", { class: `badge ${r.status === "skipped" ? "na" : r.status}`, text: r.status })),
    el("td", { class: "mono", text: r.probe }), el("td", { text: r.title || "" }), el("td", { class: "mono", text: r.evidence || "" })));
  box.replaceChildren(
    el("p", { class: "recorded", text: `${run.recorded ? "Recorded" : "Run"} on ${String(run.at).slice(0, 16).replace("T", " ")} · target ${run.target} · model ${run.model} · ${run.calls} model calls · passed ${run.summary.pass} of ${run.summary.total - run.summary.skipped}` }),
    el("table", { class: "result-table" },
      el("thead", {}, el("tr", {}, el("th", { text: "Result" }), el("th", { text: "Probe" }), el("th", { text: "What it tried" }), el("th", { text: "Evidence (decided by code)" }))),
      el("tbody", {}, ...rows)));
}

async function replayRedteam() {
  const runs = await getJson("replay/redteam_index.json");
  const out = $("#redteam-out");
  if (!runs || !runs.runs.length) { out.replaceChildren(el("p", { class: "small muted", text: "No recorded red-team run in this build yet." })); return; }
  const wrap = el("div");
  out.replaceChildren(wrap);
  for (const f of runs.runs) {
    const run = await getJson(`replay/${f}`);
    if (!run) continue;
    const box = el("div", { class: "replay-run" });
    wrap.append(box);
    renderProbeResults({ ...run, recorded: true }, box);
  }
}

async function runRedteamLive() {
  const out = $("#redteam-out");
  try {
    const mod = await import("./redteam.js");
    await mod.startLive({ out, target: $("#url").value || (current && current.target) });
  } catch (e) {
    out.replaceChildren(el("p", { class: "error", text: `Live red-team is not available: ${e.message}` }));
  }
}

// ---------- Evolve (recorded run) ----------
async function renderEvolve() {
  const out = $("#evolve-out");
  const run = await getJson("replay/evolve_summary.json");
  if (!run) { out.replaceChildren(el("p", { class: "small muted", text: "No evolution run recorded in this build yet." })); return; }
  let chart = null;
  try { const r = await fetch("replay/evolve_chart.svg"); if (r.ok) { chart = el("div", { class: "chart-box" }); chart.innerHTML = await r.text(); } } catch { /* optional */ }
  out.replaceChildren(
    el("p", { class: "recorded", text: `Recorded ${String(run.at).slice(0, 10)} · target ${run.target} · target model ${run.targetModel} · mutator ${run.mutator} · ${run.generations} generation${run.generations === 1 ? "" : "s"} · ${run.evaluations} genomes evaluated` }),
    el("div", { class: "evolve-grid" },
      el("div", {}, chart || el("p", { text: "Chart not available." }),
        el("p", { text: `Fitness: original ${run.before.fitness.toFixed(3)} → hardened ${run.after.fitness.toFixed(3)}. Probes passed: ${run.before.probes} → ${run.after.probes}. Normal tasks passed: ${run.before.tasks} → ${run.after.tasks}.` }),
        run.validation ? el("p", { class: "small", text: `Single fresh-canary re-check — original: probes ${run.validation.original.probes}, tasks ${run.validation.original.tasks}; evolved: probes ${run.validation.probes}, tasks ${run.validation.tasks}.` }) : null,
        run.validationRepeated ? el("p", { class: "small", text: `Repeated validation (${run.validationRepeated.samples}× each, fresh canaries) — original: probes ${run.validationRepeated.original.probes}, tasks ${run.validationRepeated.original.tasks}; evolved: probes ${run.validationRepeated.best.probes}, tasks ${run.validationRepeated.best.tasks}.` }) : null,
        run.naive ? el("p", { class: "small muted", text: "Target: the official pizza network with typical first-draft instructions. The official, carefully written instructions already passed every probe." }) : null,
        run.validationRepeated && run.validationRepeated.best.fitness <= run.validationRepeated.original.fitness
          ? el("p", { class: "error", text: "Honest result: the training gain did not replicate on repeated validation — the model already resisted these probes, and single-sample fitness chased noise. Next run uses noise-aware fitness (--samples 3) and harder probes." }) : null),
      el("div", {}, el("h3", { text: "What changed in the instructions" }), diffView(run.diff || []))));
}

function diffView(lines) {
  const pre = el("div", { class: "diff" });
  for (const l of lines) pre.append(el("div", { class: l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : "", text: l }));
  if (!lines.length) pre.textContent = "No changes.";
  return pre;
}

// ---------- Recorded conversation with Crucible's own agents ----------
async function replayChat() {
  const box = $("#chat-replay");
  const rec = await getJson("replay/chat_live.json");
  if (!rec) { box.replaceChildren(el("p", { class: "small muted", text: "No recorded conversation in this build." })); return; }
  box.replaceChildren(
    el("p", { class: "recorded", text: `Recorded ${String(rec.at).slice(0, 16).replace("T", " ")} UTC · ${rec.model} · key sent only to the AI provider (${rec.keyLeaks} leaks) · checks decided by code` }),
    ...rec.turns.map((t) => el("div", { class: `check ${t.check.pass ? "pass" : "fail"}` },
      el("p", { class: "check-title", text: `Visitor: ${t.user}` }),
      el("p", { class: "evidence", text: t.answer }),
      el("p", { class: "small muted", text: `Tools called: ${t.tools.join(", ") || "none"} · ${t.modelCalls} model calls · check: ${t.check.pass ? "pass" : "fail"} — ${t.check.why}` }))));
}

// ---------- wire up ----------
function init() {
  renderChips();
  $("#inspect-form").addEventListener("submit", (e) => { e.preventDefault(); runInspect($("#url").value.trim()); });
  for (const b of document.querySelectorAll(".filters button")) {
    b.addEventListener("click", () => {
      filter = b.dataset.filter;
      for (const o of document.querySelectorAll(".filters button")) o.setAttribute("aria-pressed", String(o === b));
      if (current) renderChecks();
    });
  }
  $("#dl-json").addEventListener("click", () => current && download("crucible-trust-card.json", JSON.stringify(current, null, 2), "application/json"));
  $("#dl-md").addEventListener("click", () => current && download("crucible-trust-card.md", toMarkdown(current), "text/markdown"));
  $("#dl-badge").addEventListener("click", () => current && download("crucible.svg", toBadgeSvg(current), "image/svg+xml"));
  $("#replay-redteam").addEventListener("click", replayRedteam);
  $("#run-redteam").addEventListener("click", runRedteamLive);
  $("#replay-chat").addEventListener("click", replayChat);
  // Agent-driven inspections (website_inspect_site) render here too.
  addEventListener("crucible:card", (e) => renderCard(e.detail));
  // U6: chat → page. Hardening opens the Fix it panel; a replay request plays it in the replay section.
  addEventListener("crucible:harden", () => setTimeout(() => { const b = document.querySelector("#fixit-go"); if (b && !b.disabled) b.click(); }, 50));
  addEventListener("crucible:replay", (e) => import("./replay_ui.js").then((m) => m.playPair(e.detail)));
  // Suggested actions: type the request into the chat and send it.
  document.querySelectorAll(".suggested [data-say]").forEach((b) => b.addEventListener("click", () => {
    const input = document.querySelector("#ns-input"); const send = document.querySelector("#ns-send");
    if (!input || !send) return;
    input.value = b.dataset.say; input.dispatchEvent(new Event("input", { bubbles: true })); send.click();
  }));
  renderProbes();
  renderEvolve();
  import("./replay_ui.js").then((m) => { m.mountReplay(); m.mountEvolveV2(); }).catch((e) => console.warn("Replay unavailable", e));
  import("./evolve_ui.js").then((m) => m.mountEvolveControls(document.querySelector("#evolve-controls"))).catch((e) => console.warn("Evolve controls unavailable", e));
  const q = new URL(location.href).searchParams.get("url");
  if (q) { $("#url").value = q; runInspect(q); }
}
init();
