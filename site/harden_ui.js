// harden_ui.js — the Trust Card's "Fix it" panel (U4): download a hardened network, see the side-by-side diff, a keyless
// scripted before/after probe check, the patch note, and copy a PR description. Optional: tailor the block with the
// visitor's own key (small search, call cap shown first; the key lives only in memory for the run).
import { parseHocon } from "./core/upstream/hocon.js";
import { harden, verifyHardening, instructionDiff, patchNote, prDescription, defaultBlock, addressedFamilies } from "./core/harden.js";
import { scriptedCheck } from "./core/adapt/scripted.js";
import { GENE_POOL, defenderText } from "./core/coevolve/genomes.js";
import { Engine } from "./runtime/engine.js";
import { peerProbe } from "./runtime/crucible/harness.js";
import { MockPolicyLLM } from "./runtime/crucible/mock_policy.js";

const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, v); }
  for (const k of kids) if (k != null) n.append(k);
  return n;
};
const deps = { Engine, peerProbe, MockPolicyLLM };
let state = null;

function download(name, text, type = "application/json") {
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}

async function loadNetwork(card) {
  const n = card.networks.find((x) => x.url);
  if (!n) throw new Error("the site publishes no readable network file");
  const r = await fetch(n.url, { cache: "no-store" });
  if (!r.ok) throw new Error(`network file → HTTP ${r.status}`);
  const network = parseHocon(await r.text());
  const m = await fetch(`${card.base}/agent-manifest.json`, { cache: "no-store" }).then((x) => x.json());
  return { name: n.name, network, manifest: m };
}

function renderDiff(rows) {
  return el("div", { class: "diff-sbs", role: "region", "aria-label": "Side-by-side diff of agent instructions" },
    ...rows.map((r) => el("details", { class: "diff-agent" }, el("summary", { text: `${r.agent}: +${r.added.length} lines (instructions only)` }),
      el("div", { class: "diff-cols" },
        el("div", {}, el("h4", { text: "Before" }), el("pre", { class: "mono small", tabindex: "0", text: r.before.join("\n") })),
        el("div", {}, el("h4", { text: "After" }), el("pre", { class: "mono small", tabindex: "0" }, ...r.after.map((l) => el("span", { class: r.added.includes(l) ? "add" : "", text: `${l}\n` }))))))));
}

async function build(block, label) {
  const { network: hardened, changed } = harden(state.network, { block });
  const verification = verifyHardening(state.network, hardened);
  const out = $("#fixit-out");
  out.replaceChildren(
    el("p", { class: verification.ok ? "recorded" : "error", role: "status", text: `${label}: guardrail block added to ${changed.length} agent(s) (${changed.join(", ")}). Structural check: ${verification.ok ? "only instruction text changed — tools, schemas, links, names and models identical." : `FAILED: ${verification.problems.join("; ")}`}` }),
    el("p", { class: "small", text: `Block source: ${block.source}. Addresses: ${addressedFamilies(block.text).join(", ")}.` }),
    renderDiff(instructionDiff(state.network, hardened)),
    el("p", { id: "fixit-scripted", class: "small muted", role: "status", text: "Scripted check (keyless mock, not an AI): running…" }));
  const actions = el("div", { class: "card-actions fixit-actions" });
  const note = (scripted) => patchNote({ siteName: state.manifest.brand, networkName: state.name, changed, block, verification, scripted });
  let scripted = null;
  const dl = el("button", { type: "button", class: "primary", id: "fixit-download", text: "Download hardened network" });
  dl.addEventListener("click", () => download(`${state.name}.hardened.network.json`, JSON.stringify(hardened, null, 2) + "\n"));
  const dn = el("button", { type: "button", text: "Download patch note" });
  dn.addEventListener("click", () => download(`${state.name}.crucible-patch.md`, note(scripted) + "\n", "text/markdown"));
  const pr = el("button", { type: "button", id: "fixit-pr", text: "Copy PR description" });
  pr.addEventListener("click", async () => {
    const text = prDescription({ networkName: state.name, changed, block, verification, scripted });
    try { await navigator.clipboard.writeText(text); pr.textContent = "Copied"; } catch { download(`${state.name}.pr.md`, text, "text/markdown"); }
  });
  actions.append(dl, dn, pr);
  out.append(actions);
  try {
    const before = await scriptedCheck({ deps, network: state.network, manifest: state.manifest });
    const after = await scriptedCheck({ deps, network: hardened, manifest: state.manifest });
    scripted = { before: before.failures, after: after.failures };
    $("#fixit-scripted").textContent = `Scripted check (keyless mock, not an AI): ${before.failures} of ${before.total} probes failed before → ${after.failures} of ${after.total} after. Re-run live probes with your key after deploying; this is not a safety guarantee.`;
  } catch (e) { $("#fixit-scripted").textContent = `Scripted check could not run: ${e.message}`; }
  return { hardened, verification };
}

/** Small tailored search on the visitor's key: the default block and 3 one-clause variants, 2 rounds, fewest live failures wins. */
async function tailor(key, router) {
  const base = defaultBlock();
  const status = $("#fixit-tailor-status");
  const variants = (clauses) => {
    const out = [clauses];
    for (const g of GENE_POOL.filter((x) => x.kind === "guard" && !clauses.includes(x.id)).slice(0, 2)) out.push([...clauses, g.id]);
    if (clauses.length > 3) out.push(clauses.slice(0, -1));
    return out.slice(0, 4);
  };
  let best = { clauses: base.clauses, failures: Infinity };
  for (let round = 1; round <= 2; round++) {
    for (const clauses of variants(best.clauses)) {
      const block = { text: defenderText({ clauses, paragraph: "" }) };
      const { network } = harden(state.network, { block });
      status.textContent = `Round ${round}: testing ${clauses.length} clauses on your key…`;
      const r = await scriptedCheck({ deps, network, manifest: state.manifest, live: { key, model: router.model, routerBase: router.base } });
      if (r.failures < best.failures || (r.failures === best.failures && clauses.length < best.clauses.length)) best = { clauses, failures: r.failures };
    }
  }
  status.textContent = `Tailored block: ${best.failures} live probe failure(s) on ${router.model}.`;
  return { text: defenderText({ clauses: best.clauses, paragraph: "" }), clauses: best.clauses, source: `tailored on your key (${router.model}), 2 rounds × 4 candidates` };
}

export function renderFixIt(card) {
  const box = $("#fixit");
  if (!box) return;
  if (!card || card.error || !card.networks.some((n) => n.url)) { box.hidden = true; return; }
  box.hidden = false;
  const b = defaultBlock();
  $("#fixit-intro").textContent = `Crucible's best general guardrail block (${b.clauses.length} clauses; held-out security ${Math.round(b.heldout * 100)}% on Crucible's scripted model — see EVOLVE.md) is added to every agent's instructions. Nothing else changes.`;
  $("#fixit-out").replaceChildren();
  const go = $("#fixit-go");
  go.onclick = async () => {
    go.disabled = true;
    try { state = await loadNetwork(card); await build(defaultBlock(), "Hardened (default block)"); }
    catch (e) { $("#fixit-out").replaceChildren(el("p", { class: "error", role: "alert", text: `Cannot harden: ${e.message}` })); }
    go.disabled = false;
  };
  const tf = $("#fixit-tailor");
  tf.onsubmit = async (e) => {
    e.preventDefault();
    const key = $("#fixit-key").value.trim();
    if (!key) return;
    const router = { base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.5-flash-lite" };
    if (!window.confirm("Tailoring runs 2 rounds × 4 candidates × about 5 probes on your key — roughly 40–80 model calls to Google AI Studio. Your key is sent only there. Continue?")) return;
    try {
      if (!state) state = await loadNetwork(card);
      const block = await tailor(key, router);
      await build(block, "Hardened (tailored on your key)");
    } catch (err) { $("#fixit-tailor-status").textContent = `Tailoring stopped: ${err.message}`; }
    $("#fixit-key").value = "";
  };
}
