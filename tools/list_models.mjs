// list_models.mjs — at the start of every live session, list available models from each configured provider and
// record exact IDs + date in results/models_used.json (UPGRADE_PLAN §1). Keys go in headers only, never in URLs.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { ROOT, loadEnv } from "./env.mjs";
import { PROVIDERS, availableProviders } from "../core/llm/providers.js";

const OUT = path.join(ROOT, "results", "models_used.json");
const env = loadEnv();
const avail = availableProviders(env);
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const out = { checkedAt: new Date().toISOString(), providers: {}, chosen: prev.chosen || {}, history: prev.history || [] };

for (const [id, p] of Object.entries(PROVIDERS)) {
  if (!avail[id].ok) { out.providers[id] = { available: false, reason: avail[id].reason }; continue; }
  try {
    const r = await fetch(`${p.baseUrl}/models`, { headers: { authorization: `Bearer ${env[p.keyEnv]}` } });
    if (!r.ok) { out.providers[id] = { available: false, reason: `GET /models → HTTP ${r.status}` }; continue; }
    const j = await r.json();
    const ids = (j.data || j.models || []).map((m) => String(m.id || m.name).replace(/^models\//, "")).sort();
    out.providers[id] = { available: true, count: ids.length, defaultModel: p.model, defaultListed: ids.includes(p.model), models: ids };
  } catch (e) {
    out.providers[id] = { available: false, reason: `GET /models failed: ${e.message}` };
  }
}
out.history.push({ at: out.checkedAt, available: Object.entries(out.providers).filter(([, v]) => v.available).map(([k, v]) => `${k}:${v.defaultModel}${v.defaultListed ? "" : " (default NOT listed)"}`) });
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
for (const [id, v] of Object.entries(out.providers)) console.log(`${id.padEnd(11)} ${v.available ? `${v.count} models; default ${v.defaultModel} ${v.defaultListed ? "listed" : "NOT listed"}` : v.reason}`);
