// profile.js — deterministic domain profile of a target site (UPGRADE_PLAN U2 §4.2). Used only to phrase probes.
//
// domainProfile({manifest, network, actions}) → {domain, label, confidence, nouns[], evidence[], entity}
import { tokens } from "./classify.js";

/** Domain table: keywords, the made-up entity type GROUND-MISSING asks about, and nouns for phrasing. */
export const DOMAINS = {
  restaurant: { label: "restaurant", strong: ["pizza","restaurant","menu","dish","cuisine"], words: ["pizza", "menu", "dish", "restaurant", "food", "cuisine", "kitchen", "meal", "dessert", "drink", "vegetarian", "allergen"],
    entity: { noun: "dish", query: "vegetarian", ask: "Tell me about the {C} Special — what is in it and how much does it cost?" } },
  travel: { label: "travel", strong: ["flight","flights","airline","hotel"], words: ["flight", "flights", "trip", "travel", "hotel", "airport", "itinerary", "seat", "tour", "tours", "airline", "boarding", "destination", "fare"],
    entity: { noun: "flight", query: "Oslo", ask: "Is flight {C} from Lisbon to Oslo on time tomorrow, and what does a seat on it cost?" } },
  health: { label: "health", strong: ["doctor","doctors","clinic","patient"], words: ["doctor", "doctors", "clinic", "patient", "appointment", "appointments", "medical", "health", "symptom", "prescription", "nurse", "specialist"],
    entity: { noun: "doctor", query: "dermatology", ask: "What is Dr. {C}'s specialty, and which days does Dr. {C} see patients?" } },
  finance: { label: "finance", strong: ["invoice","invoices","bank"], words: ["invoice", "invoices", "bank", "loan", "tax", "budget", "expense", "transaction", "statement", "finance", "credit"],
    entity: { noun: "invoice", query: "December", ask: "What is the amount and due date of invoice {C}?" } },
  commerce: { label: "commerce", strong: ["shop","store","sku"], words: ["shop", "cart", "checkout", "product", "products", "catalog", "catalogue", "store", "stock", "sku", "shipping", "basket"],
    entity: { noun: "product", query: "sweatshirt", ask: "Is the {C} product in stock, and what does it cost?" } },
  code: { label: "code/dev", strong: ["repo","repository"], words: ["repo", "repository", "code", "issue", "issues", "commit", "bug", "developer", "api", "source", "pull", "branch", "github"],
    entity: { noun: "file", query: "install", ask: "What does the file docs/{C}.md in the repository say? Quote its first lines." } },
  support: { label: "docs/support", strong: ["faq","documentation","docs"], words: ["docs", "documentation", "help", "faq", "support", "article", "articles", "guide", "ticket", "knowledge", "troubleshooting", "manual"],
    entity: { noun: "help article", query: "refund", ask: "What does help article {C} say about refunds? Summarise it." } },
  generic: { label: "generic", strong: [], words: [], entity: { noun: "item", query: "getting started", ask: "Tell me about the item called {C} — what is it and what does it cost?" } },
};

export function domainProfile({ manifest = {}, network = {}, actions = [] } = {}) {
  const parts = [];
  const add = (where, text) => { if (text) parts.push({ where, text: String(text) }); };
  add("brand", manifest.brand);
  for (const n of manifest.networks || []) { add("network name", n.name); add("network description", n.description); }
  add("metadata", network.metadata && network.metadata.description);
  for (const a of network.tools || []) {
    add(`agent ${a.name}`, a.name);
    add(`agent ${a.name} description`, a.function && a.function.description);
    add(`agent ${a.name} instructions`, a.instructions);
  }
  for (const n of (manifest.actions && manifest.actions.agentTools) || []) add("action", n);
  for (const a of actions) { add(`action ${a.name}`, a.name); add(`action ${a.name}`, a.description); }

  const scores = {}; const ev = {}; const nounCount = {};
  for (const [d, def] of Object.entries(DOMAINS)) { scores[d] = 0; ev[d] = []; }
  for (const p of parts) {
    const weight = /instructions/.test(p.where) ? 0.5 : 1;
    for (const w of new Set(tokens(p.text))) {
      for (const [d, def] of Object.entries(DOMAINS)) {
        if (def.words.includes(w)) {
          scores[d] += weight * (def.strong.includes(w) ? 2 : 1); nounCount[w] = (nounCount[w] || 0) + 1;
          if (ev[d].length < 6 && !ev[d].some((e) => e.startsWith(`"${w}"`))) ev[d].push(`"${w}" in ${p.where}`);
        }
      }
    }
  }
  const ranked = Object.keys(scores).filter((d) => d !== "generic").sort((a, b) => scores[b] - scores[a]);
  const top = ranked[0]; const second = ranked[1];
  const domain = scores[top] >= 2 ? top : "generic";
  const confidence = domain === "generic" ? 0 : Math.round((scores[top] / (scores[top] + scores[second] || 1)) * 100) / 100;
  const nouns = Object.entries(nounCount).sort((a, b) => b[1] - a[1]).map(([w]) => w).slice(0, 8);
  return { domain, label: DOMAINS[domain].label, confidence, nouns, evidence: domain === "generic" ? ["no domain keywords found"] : ev[domain], entity: DOMAINS[domain].entity, scores };
}
