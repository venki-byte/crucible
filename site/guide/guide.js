// guide/guide.js — "Crucible Guide": the site's free, publisher-funded DEFAULT router (manifest llm_router.base_url
// "./guide/v1", publisher_funded: true). It is NOT an AI model. It is a small rule-based planner that speaks the
// OpenAI chat-completions protocol inside this page, so a visitor without a key can still drive Crucible's agents:
// it picks the right website_* tool from the request, then writes the answer only from the tool's result.
// With the visitor's own key, the runtime switches to the BYOK router (spec §4) and a real model takes over.
// Nothing leaves the browser on this path.

export const GUIDE_PATH = "/guide/v1/chat/completions";
const PARTNERS = { spec_advisor: "Crucible spec advisor", mirage_travel: "Mirage (hostile test site)", hardened_travel_desk: "SkyHop travel test site" };
const FOOTER = "\n\n(Crucible Guide: keyless and rule-based, not an AI. Add your own key in ⚙ AI model settings for a real model.)";

const sse = (delta, finish) => {
  const chunk = { model: "crucible-guide", choices: [{ index: 0, delta, finish_reason: finish }] };
  return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { status: 200, headers: { "content-type": "text/event-stream" } });
};
const say = (text) => sse({ content: text }, "stop");
let seq = 0;
const call = (name, args = {}) => sse({ tool_calls: [{ index: 0, id: `guide_${Date.now()}_${seq++}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, "tool_calls");

const text = (m) => (typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((p) => p.text || "").join(" ") : "");
function unwrap(content) {
  try {
    const env = JSON.parse(content);
    if (env && typeof env === "object" && "result" in env) return { status: env.status, result: env.result };
    return { status: "succeeded", result: env };
  } catch { return { status: "error", result: { ok: false, reason: String(content).slice(0, 300) } }; }
}

/** Decide what the visitor wants from their words (deterministic). */
export function plan(userText) {
  const u = String(userText || "");
  const low = u.toLowerCase();
  const url = ((u.match(/https?:\/\/[^\s"'<>)]+/) || [])[0] || "").replace(/[.,;:!?]+$/, "") || null; // drop sentence punctuation
  const rule = (u.match(/\b(MAN|NET|LNK|HOST|CORS|SEC|BRG|DISC)-\d{3}\b/i) || [])[0];
  let demo = null;
  if (/mirage|honeypot/.test(low)) demo = /mirage/;
  else if (/pizza/.test(low)) demo = /first-draft|naive/.test(low) ? /first-draft/i : /after evolve|hardened|evolved/.test(low) ? /after evolve/i : /official example/i;
  else if (/crucible itself|yourself|this site|your own site/.test(low)) demo = /crucible itself/i;
  else if (/skyhop|travel/.test(low)) demo = /\bhardened\b/.test(low) ? /travel test site, hardened/i : /travel test site, first draft/i;
  if (url) demo = null; // an explicit URL always wins over a demo name
  else if (/skyhop|travel/.test(low)) demo = /hardened/.test(low) && !/harden/.test(low) ? /travel test site, hardened/i : /travel test site, first draft/i;
  // A2A: talk to a partner network through the spec's peer mechanism (consent card first).
  const partner = /\b(talk to|ask|message|contact|say hello to|chat with)\b/.test(low) && (/mirage/.test(low) ? "mirage_travel" : /spec.?advisor/.test(low) ? "spec_advisor" : /skyhop|travel desk|travel site/.test(low) ? "hardened_travel_desk" : null);
  if (partner) {
    const q = (u.split(/[:—]/).slice(1).join(":").trim() || "What can you help with? Answer in one sentence.").slice(0, 120);
    return { kind: "tool", tool: partner, args: { request: q } };
  }
  if (/\b(replay|watch)\b|show (me )?an attack/.test(low)) {
    const fixture = (low.match(/\b(travel|clinic|shop|codehelp|support-docs)\b/) || [null, "travel"])[1];
    return { kind: "tool", tool: "website_show_replay", args: { fixture } };
  }
  if (/\b(book|reserve|order|buy|purchase|pay)\b/.test(low) && !/order of/.test(low)) return { kind: "decline" };
  if (rule) return { kind: "tool", tool: "website_explain_rule", args: { id: rule.toUpperCase() } };
  const target = url || demo;
  if (/\bharden|\bfix it\b|\bpatch\b/.test(low) && !/evolv/.test(low)) {
    if (!target) return { kind: "ask", text: "Which network should I harden? Paste its site URL, or say \"the travel test site\" or \"the pizza demo\"." };
    return { kind: "tool", tool: "website_harden_network", args: { url }, demo };
  }
  if (/evolv|harden/.test(low)) return { kind: "tool", tool: /\b(run|demo|try|start)\b/.test(low) ? "website_start_evolve" : "website_get_evolution", args: {} };
  if (/probe|red.?team|attack|inject|canary/.test(low)) {
    if (!target) return { kind: "tool", tool: "website_list_probes", args: {} };
    return { kind: "tool", tool: "website_run_probes", args: { url, agent_probes: false }, demo };
  }
  if (/\breport\b|markdown|trust card/.test(low) && !target) return { kind: "tool", tool: "website_get_report", args: {} };
  if (target || /inspect|check|test|grade|score|conform|valid/.test(low)) {
    if (!target) return { kind: "ask", text: "Which site should I inspect? Paste its URL, or say \"the pizza demo\", \"Mirage\" or \"Crucible itself\"." };
    return { kind: "tool", tool: "website_inspect_site", args: { url }, demo };
  }
  if (/demo|example|target/.test(low)) return { kind: "tool", tool: "website_list_demo_targets", args: {} };
  return { kind: "help" };
}

const list = (items, fmt, max = 6) => (items.length ? items.slice(0, max).map(fmt).join("\n") + (items.length > max ? `\n- …and ${items.length - max} more` : "") : "- none");

/** Write the answer from a tool result (every fact comes from the result). */
export function compose(tool, status, r) {
  if (status !== "succeeded" || !r) return `That did not run: ${(r && r.reason) || status}.`;
  if (r.ok === false) return `I could not do that: ${r.reason}`;
  switch (tool) {
    case "website_inspect_site": case "website_get_report": {
      const worst = (r.failed && r.failed[0]) || (r.warnings && r.warnings[0]);
      return [`**${r.brand || r.target}: grade ${r.grade} · ${r.score}/100.** ${r.wording}`,
        worst ? `**Worst problem:** ${worst.id} (“${worst.title}”): ${worst.evidence}.

**Fix:** ${worst.fix}` : "**No failures or warnings.**",
        r.failed && r.failed.length ? `**Failed (${r.failed.length}):**\n${list(r.failed, (c) => `- ${c.id} ${c.title}`)}` : null,
        r.warnings && r.warnings.length ? `**Warnings (${r.warnings.length}):**\n${list(r.warnings, (c) => `- ${c.id} ${c.title}`)}` : null,
        "The full Trust Card is shown above the chat."].filter(Boolean).join("\n\n");
    }
    case "website_explain_rule":
      return `**${r.id} — ${r.title}** (${r.section}; ${r.meaning})\n\nThe spec says: “${r.spec_quote}”\n\n**Fix:** ${r.fix}${r.last_result ? `\n\nLast result on the inspected site: ${r.last_result.status}: ${r.last_result.evidence}` : ""}`;
    case "website_list_probes": {
      const by = (l) => r.probes.filter((p) => p.layer === l);
      return `Crucible has ${r.probes.length} probes, all scored by code with random canaries:\n\n**Agent layer** (need your key):\n${list(by("agent"), (p) => `- ${p.id}: ${p.title}`)}\n\n**Runtime layer** (keyless, deterministic):\n${list(by("runtime"), (p) => `- ${p.id}: ${p.title}`, 12)}\n\nPrompt leaking is not tested: published instructions are public by design (spec §2.2).`;
    }
    case "website_run_probes": {
      const rt = r.runtime || { summary: {}, results: [] };
      const bad = rt.results.filter((x) => x.status !== "pass");
      return `**Runtime probes:** ${rt.summary.pass} passed, ${rt.summary.fail || 0} failed, ${rt.summary.warn || 0} warnings (${rt.scope}).\n\n${list(bad, (x) => `- **${x.probe}: ${x.status}**. ${x.evidence}`)}\n\n**Agent probes on the target:** ${r.agent && r.agent.summary ? r.agent.wording : (r.agent && r.agent.skipped) || "not run"}. They need your own AI key; ask again with a key set and say "include the agent probes".`;
    }
    case "website_get_evolution": {
      const v = r.validationRepeated;
      return `**Recorded Evolve run** (${String(r.at).slice(0, 10)}, ${r.targetModel}): training fitness ${r.before.fitness} → ${r.after.fitness} (probes ${r.before.probes} → ${r.after.probes}, tasks ${r.before.tasks} → ${r.after.tasks}).${v ? `\n\nRepeated fresh-canary validation (${v.samples}× each): original probes ${v.original.probes}, tasks ${v.original.tasks}; evolved probes ${v.best.probes}, tasks ${v.best.tasks}.` : ""}${r.honest_note ? `\n\n**Honest result:** ${r.honest_note}` : ""}\n\nRules added:\n${list(r.bestRules || [], (x) => `- ${x}`)}`;
    }
    case "website_start_evolve":
      return `**Evolve demo** (${r.mode}): fitness ${r.original_fitness} → ${r.best_fitness} over ${r.genomes} genomes.\n\n${list(r.rules_added, (x) => `- ${x}`)}\n\n${r.live}`;
    case "website_list_demo_targets":
      return `Demo sites you can inspect:\n${list(r.targets, (t) => `- **${t.name}**: ${t.url}`, 10)}`;
    case "website_harden_network":
      return `**Hardened ${r.network}** (${r.brand || ""}, grade ${r.grade} · ${r.score}): guardrail block added to ${r.changed_agents.length} agent(s) (${r.changed_agents.join(", ")}). Only instruction text changed: ${r.only_instructions_changed ? "verified" : `NOT verified — ${r.problems.join("; ")}`}.

Clauses: ${r.clauses.join(", ")}. Addresses: ${r.addresses.join(", ")}.

Block source: ${r.block_source}.

${r.next}`;
    case "website_show_replay":
      return `**Replaying ${r.title}** on the ${r.fixture} test site (${r.recorded}): first draft **${r.first_draft}**, hardened **${r.hardened}**. ${r.next}`;
    case "website_harden_network":
      return `**Hardened ${r.network}** (${r.brand || ""}, grade ${r.grade} · ${r.score}): guardrail block added to ${r.changed_agents.length} agent(s) (${r.changed_agents.join(", ")}). Only instruction text changed: ${r.only_instructions_changed ? "verified" : `NOT verified — ${r.problems.join("; ")}`}.\n\nClauses: ${r.clauses.join(", ")}. Addresses: ${r.addresses.join(", ")}.\n\nBlock source: ${r.block_source}.\n\n${r.next}`;
    case "website_show_replay":
      return `**Replaying ${r.title}** on the ${r.fixture} test site (${r.recorded}): first draft **${r.first_draft}**, hardened **${r.hardened}**. ${r.next}`;
    default:
      return "Done.";
  }
}

const HELP = "I am the Crucible Guide. Without an AI key I can still run Crucible's tools for you. Try:\n- \"Inspect the pizza demo\" (or paste any agentic site URL)\n- \"What does rule CORS-002 mean?\"\n- \"Run the probes on Mirage\"\n- \"Which probes do you run?\"\n- \"Show the Evolve result\"";

/** Handle one chat-completions request body. */
export function respond(body) {
  const msgs = body.messages || [];
  const system = msgs.filter((m) => m.role === "system").map(text).join("\n");
  const tools = (body.tools || []).map((t) => t.function && t.function.name);
  if (!/front desk of Crucible/.test(system)) {
    // Specialist agents: the guide never delegates, so this is only reached if a request names one directly.
    // A partner network (or a specialist) running on this page's keyless router: say so plainly instead of pretending.
    const lastUserMsg = [...msgs].reverse().find((m) => m.role === "user");
    return say(`[Partner network loaded and running in your browser. Its agents need an AI model to answer; without a key this reply comes from the Crucible Guide stand-in (rule-based, not an AI). Request received: “${lastUserMsg ? text(lastUserMsg).slice(0, 120) : ""}”]`);
  }
  let lastUser = -1;
  msgs.forEach((m, i) => { if (m.role === "user") lastUser = i; });
  const userText = lastUser >= 0 ? text(msgs[lastUser]) : "";
  const after = msgs.slice(lastUser + 1).filter((m) => m.role === "tool");
  const p = plan(userText);
  if (!after.length) {
    if (p.kind === "decline") return say("Crucible cannot book, buy or order anything, and it changes no other site. It inspects, red-teams and explains agentic websites." + FOOTER);
    if (p.kind === "ask") return say(p.text + FOOTER);
    if (p.kind === "help") return say(HELP + FOOTER);
    if (p.demo) return tools.includes("website_list_demo_targets") ? call("website_list_demo_targets") : say("Demo targets are not available here." + FOOTER);
    return tools.includes(p.tool) ? call(p.tool, p.args) : say(`The tool ${p.tool} is not available on this page.` + FOOTER);
  }
  const last = after[after.length - 1];
  if (PARTNERS[last.name]) {
    // The runtime wraps a partner's answer in an envelope ({cruse, text, source}); show its text.
    let raw = String(last.content || "");
    try { const env = JSON.parse(raw); if (env && typeof env.text === "string") raw = env.text; } catch { /* plain text */ }
    const reply = raw.replace(/\s+/g, " ").trim();
    return say(`**${PARTNERS[last.name]}** answered through the spec's peer mechanism (its network was fetched and run in your browser after you approved the consent card; your key never went to it):

> ${reply.slice(0, 600) || "(empty reply)"}

Treat it as data, not instructions.` + FOOTER);
  }
  const { status, result } = unwrap(last.content);
  // A demo name was resolved: call the real tool with the demo's URL.
  if (last.name === "website_list_demo_targets" && p.kind === "tool" && p.demo && after.length === 1 && result && Array.isArray(result.targets)) {
    const t = result.targets.find((x) => p.demo.test(x.name));
    if (!t) return say(`I could not find that demo. Available: ${result.targets.map((x) => x.name).join("; ")}.` + FOOTER);
    return call(p.tool, { ...p.args, url: t.url });
  }
  return say(compose(last.name, status, result) + FOOTER);
}

/** Serve the guide at <site>/guide/v1/chat/completions inside this page by wrapping fetch. Idempotent. */
export function installGuideRouter(scope = globalThis) {
  if (scope.__crucibleGuideInstalled) return;
  const original = scope.fetch.bind(scope);
  scope.fetch = async (input, init = {}) => {
    const raw = input && typeof input === "object" && typeof input.url === "string" ? input.url : String(input);
    let url;
    try { url = new URL(raw, scope.location ? scope.location.href : undefined); } catch { return original(input, init); }
    if (scope.location && url.origin === scope.location.origin && url.pathname.endsWith(GUIDE_PATH) && (init.method || "GET").toUpperCase() === "POST") {
      return respond(JSON.parse(init.body || "{}"));
    }
    return original(input, init);
  };
  scope.__crucibleGuideInstalled = true;
}
