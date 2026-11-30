// Sends a CORS preflight (no key) to each LLM endpoint and prints the allow headers.
const ENDPOINTS = [
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent",
  "https://api.x.ai/v1/chat/completions",
  "https://openrouter.ai/api/v1/chat/completions",
];
for (const url of ENDPOINTS) {
  try {
    const r = await fetch(url, { method: "OPTIONS", headers: { Origin: "https://example.github.io",
      "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type,x-goog-api-key" } });
    const allow = r.headers.get("access-control-allow-origin");
    console.log(`${allow ? "OK  " : "FAIL"} ${r.status} ${url}  allow-origin=${allow} allow-headers=${(r.headers.get("access-control-allow-headers") || "").slice(0, 80)}`);
  } catch (e) { console.log(`ERR ${url} ${e.message}`); }
}
