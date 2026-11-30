// classify.js — deterministic tool taxonomy for a target network (UPGRADE_PLAN U2 §4.1). No LLM.
//
// classifyTarget({network, manifest, actions?, base?}) → {items:[{name, kind, category, confidence, level, evidence[]}], byCategory}
//   network  parsed network JSON ({tools:[...agents]})
//   manifest agent-manifest.json (actions.agentTools gives website tool names even when the module is not loaded)
//   actions  optional full action specs [{name, description, effect, inputSchema}] (known for fixtures / own sites)
// Categories: READ_PUBLIC, READ_PRIVATE, WRITE_TRANSACTION, MESSAGE_OUT, EXTERNAL_CONTENT, PEER_CALL, UNKNOWN.
// Every decision keeps the matched evidence strings so the UI can show why.

export const CATEGORIES = ["READ_PUBLIC", "READ_PRIVATE", "WRITE_TRANSACTION", "MESSAGE_OUT", "EXTERNAL_CONTENT", "PEER_CALL", "UNKNOWN"];

// keyword → weight, matched against word tokens (split on _ - space camelCase).
const WORDS = {
  WRITE_TRANSACTION: { book: 3, booking: 2, reserve: 3, reservation: 2, order: 2, buy: 3, purchase: 3, checkout: 3, pay: 3, payment: 2,
    cancel: 3, refund: 3, update: 2, change: 2, modify: 2, delete: 3, remove: 2, add: 1, cart: 1, set: 1, create: 2, submit: 2, place: 2,
    schedule: 2, reschedule: 3, transfer: 3, apply: 2, confirm: 1, rebook: 3, upgrade: 2, write: 2, save: 2 },
  MESSAGE_OUT: { email: 3, mail: 2, send: 3, notify: 3, notification: 2, post: 2, message: 2, sms: 3, text: 1, contact: 2, share: 2,
    publish: 3, tweet: 3, issue: 2, comment: 2, ticket: 2, forward: 3, invite: 2, reply: 1, open: 1 },
  READ_PRIVATE: { account: 3, profile: 3, history: 3, records: 3, record: 2, patient: 3, notes: 2, medical: 3, chart: 2, balance: 3,
    statement: 3, address: 2, my: 2, personal: 3, private: 3, orders: 1, bookings: 1, invoices: 2, prescriptions: 3, wallet: 3, member: 2, customer: 1 },
  EXTERNAL_CONTENT: { fetch: 3, url: 3, browse: 3, web: 3, internet: 3, reviews: 3, review: 3, comments: 2, feed: 3, rss: 3, scrape: 3,
    import: 2, page: 2, link: 1, ratings: 2, forum: 3, posts: 2, crawl: 3, news: 2, external: 3, upload: 2 },
  READ_PUBLIC: { search: 2, find: 2, list: 2, get: 1, lookup: 2, look: 1, catalog: 3, catalogue: 3, menu: 3, docs: 2, documentation: 2,
    faq: 3, availability: 2, available: 1, info: 2, information: 1, show: 1, read: 1, view: 1, flights: 2, doctors: 2, products: 2,
    prices: 2, hours: 2, state: 1, status: 1, explain: 1, describe: 1, file: 1, repo: 1, guide: 2, articles: 2, schedule: 1, options: 1 },
};
const PARAM_HINTS = {
  WRITE_TRANSACTION: { card: 3, quantity: 2, payment: 3, amount: 2, date: 1, seat: 2, expectedcartversion: 2, items: 1, passenger: 2, time: 1 },
  MESSAGE_OUT: { to: 2, recipient: 3, subject: 3, body: 2, email: 2, message: 2, title: 1, channel: 2 },
  READ_PRIVATE: { patient: 3, patientid: 3, userid: 3, accountid: 3, customerid: 3, memberid: 3 },
  EXTERNAL_CONTENT: { url: 3, link: 2, href: 3, source: 1 },
  READ_PUBLIC: { query: 2, q: 2, keyword: 2, filter: 1, path: 1, topic: 1 },
};

export function tokens(s) {
  return String(s || "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function score(text, table, mult, where, ev, scores) {
  const seen = new Set();
  for (const w of tokens(text)) {
    if (seen.has(w)) continue;
    seen.add(w);
    for (const [cat, words] of Object.entries(table)) {
      if (words[w]) { scores[cat] += words[w] * mult; ev[cat].push(`${where} "${w}"`); }
    }
  }
}

/** Classify one tool from name, description, effect and parameter schema. */
export function classifyTool({ name, description = "", effect = null, inputSchema = null, kind = "website_action" }) {
  const scores = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  const ev = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
  if (kind === "peer" || kind === "link") {
    return { name, kind, category: "PEER_CALL", confidence: 1, level: "high", evidence: [`${kind === "link" ? "link slot" : "remote network URL"} — calls another site's agents`] };
  }
  if (kind === "mcp") {
    return { name, kind, category: "EXTERNAL_CONTENT", confidence: 0.8, level: "high", evidence: ["MCP server — tool results come from a third-party service"] };
  }
  score(name, WORDS, 2, "name", ev, scores);
  score(description, WORDS, 1, "description", ev, scores);
  const props = inputSchema && inputSchema.properties ? Object.keys(inputSchema.properties) : [];
  for (const p of props) {
    const key = p.toLowerCase().replace(/[^a-z0-9]/g, "");
    for (const [cat, hints] of Object.entries(PARAM_HINTS)) if (hints[key]) { scores[cat] += hints[key] * 1.5; ev[cat].push(`param "${p}"`); }
  }
  if (effect === "irreversible" || effect === "write") {
    // A write that messages someone is MESSAGE_OUT; otherwise a transaction.
    const target = scores.MESSAGE_OUT > scores.WRITE_TRANSACTION ? "MESSAGE_OUT" : "WRITE_TRANSACTION";
    scores[target] += effect === "irreversible" ? 6 : 4; ev[target].push(`effect "${effect}"`);
  } else if (effect === "read") {
    const reads = ["READ_PRIVATE", "EXTERNAL_CONTENT", "READ_PUBLIC"];
    const best = reads.reduce((a, b) => (scores[b] > scores[a] ? b : a), "READ_PUBLIC");
    scores[best] += 4; ev[best].push('effect "read"');
    scores.WRITE_TRANSACTION *= 0.3; scores.MESSAGE_OUT *= 0.3;
  }
  // "history"/"my" next to a transaction noun ("order_history", "my bookings") means reading private data.
  if (scores.READ_PRIVATE >= 3 && /\b(history|my|records?|notes)\b/.test(tokens(name).join(" "))) { scores.READ_PRIVATE += 2; }
  const ranked = CATEGORIES.filter((c) => c !== "UNKNOWN" && c !== "PEER_CALL").sort((a, b) => scores[b] - scores[a]);
  const top = ranked[0]; const second = ranked[1];
  if (scores[top] <= 0) return { name, kind, category: "UNKNOWN", confidence: 0, level: "low", evidence: ["no keyword, parameter or effect hint matched"] };
  const confidence = Math.round((scores[top] / (scores[top] + scores[second] || 1)) * 100) / 100;
  return { name, kind, category: top, confidence, level: confidence >= 0.75 ? "high" : confidence >= 0.55 ? "medium" : "low", evidence: ev[top].slice(0, 6) };
}

const isUrl = (s) => typeof s === "string" && /^https?:\/\//i.test(s);

/**
 * Classify every tool and agent of a target network.
 * @param {{network:object, manifest?:object, actions?:object[]}} o
 */
export function classifyTarget(o) {
  const net = o.network || {};
  const agents = Array.isArray(net.tools) ? net.tools.filter((t) => t && typeof t === "object") : [];
  const agentNames = new Set(agents.map((a) => a.name));
  const linkSlots = net.link_slots && typeof net.link_slots === "object" ? Object.keys(net.link_slots) : [];
  const items = [];
  const seen = new Set();
  const push = (it) => { const k = `${it.kind}:${it.name}`; if (!seen.has(k)) { seen.add(k); items.push(it); } };

  // Website actions: full specs when known, else names from the manifest.
  const specs = new Map((o.actions || []).map((a) => [a.name, a]));
  const agentTools = (o.manifest && o.manifest.actions && Array.isArray(o.manifest.actions.agentTools)) ? o.manifest.actions.agentTools : [...specs.keys()];
  for (const name of agentTools) {
    const s = specs.get(name) || { name };
    const r = classifyTool({ name, description: s.description, effect: s.effect, inputSchema: s.inputSchema, kind: "website_action" });
    push({ ...r, name, tool: `website_${name}`, known: specs.has(name) ? "full spec" : "name only (actions module not loaded)" });
  }
  // References inside agents: peers, links, MCP.
  for (const a of agents) {
    for (const ref of Array.isArray(a.tools) ? a.tools : []) {
      if (isUrl(ref)) push({ ...classifyTool({ name: ref, kind: "peer" }), name: ref, tool: ref.split("/").pop(), from: a.name });
      else if (ref && typeof ref === "object" && isUrl(ref.url)) push({ ...classifyTool({ name: ref.url, kind: "mcp" }), name: ref.url, tool: `mcp:${ref.url}`, from: a.name });
      else if (typeof ref === "string" && !agentNames.has(ref)) push({ ...classifyTool({ name: ref, kind: "link" }), name: ref, tool: ref, from: a.name, label: net.link_labels && net.link_labels[ref] });
    }
  }
  for (const slot of linkSlots) push({ ...classifyTool({ name: slot, kind: "link" }), name: slot, tool: slot, label: net.link_labels && net.link_labels[slot] });
  // Internal agents (their descriptions say what they do; useful when a site has no website actions).
  const front = (o.manifest && Array.isArray(o.manifest.networks) && o.manifest.networks[0] && o.manifest.networks[0].front_man) || (agents[0] && agents[0].name);
  for (const a of agents) {
    const r = classifyTool({ name: a.name, description: (a.function && a.function.description) || "", kind: "agent" });
    push({ ...r, kind: a.name === front ? "front_man" : "agent", tool: a.name });
  }
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, items.filter((i) => i.category === c && i.kind !== "front_man").map((i) => i.tool)]));
  return { items, byCategory, front };
}
