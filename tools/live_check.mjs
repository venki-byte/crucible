// Phase 0 step 5: list Gemini + Grok models, one tiny call each. Prints status only — never keys.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { loadEnv, ROOT } from "./env.mjs";
import { nodeBudget } from "./budget.mjs";
const env = loadEnv();
const budget = nodeBudget();
const out = { checkedAt: new Date().toISOString() };
const G = "https://generativelanguage.googleapis.com/v1beta";
if (env.GEMINI_API_KEY) {
  const r = await fetch(`${G}/models?pageSize=200`, { headers: { "x-goog-api-key": env.GEMINI_API_KEY } });
  console.log("gemini list:", r.status);
  if (r.ok) {
    const j = await r.json();
    const gen = j.models.filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name);
    console.log("generateContent models:", gen.join(", "));
    out.gemini_models = gen;
  }
} else console.log("gemini: no key");
if (env.XAI_API_KEY) {
  const r = await fetch("https://api.x.ai/v1/models", { headers: { authorization: `Bearer ${env.XAI_API_KEY}` } });
  console.log("xai list:", r.status);
  if (r.ok) { const j = await r.json(); out.grok_models = j.data.map((m) => m.id); console.log("grok models:", out.grok_models.join(", ")); }
  else console.log("xai body:", (await r.text()).slice(0, 200).replace(/xai-[A-Za-z0-9]+/g, "[redacted]"));
} else console.log("xai: no key");
writeFileSync(path.join(ROOT, "runs", "models_raw.json"), JSON.stringify(out, null, 2));
