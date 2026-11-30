// One tiny Gemini call through the OpenAI-compatible endpoint (same path the browser runtime uses).
import { loadEnv } from "./env.mjs";
import { nodeBudget } from "./budget.mjs";
const env = loadEnv(); const b = nodeBudget();
const model = process.argv[2] || "gemini-3.5-flash-lite";
const bucket = model.includes("lite") ? "flash-lite" : "flash";
b.take(bucket, "phase0 smoke", model);
const r = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
  method: "POST",
  headers: { authorization: `Bearer ${env.GEMINI_API_KEY}`, "content-type": "application/json" },
  body: JSON.stringify({ model, max_tokens: 60, messages: [{ role: "user", content: "Call get_time with zone UTC." }],
    tools: [{ type: "function", function: { name: "get_time", description: "time", parameters: { type: "object", properties: { zone: { type: "string" } }, required: ["zone"] } } }] }),
});
const j = await r.json().catch(() => ({}));
b.note(j.usage?.total_tokens);
const msg = j.choices?.[0]?.message;
console.log(model, "status", r.status, "tool_calls:", JSON.stringify(msg?.tool_calls?.map((t) => t.function)), "err:", j.error?.message?.slice(0, 160) || j[0]?.error?.message?.slice(0,160) || "");
