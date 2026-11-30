// mock_llm.js — a scripted OpenAI-format chat-completions router, served through a stub fetch (browser + Node).
//
// Agents are recognised by the first line of their instructions ("Agent <name>.") or by a marker map.
// Each agent has a handler (req) => {tool, args} | {text} | null. Replies stream as SSE, like real routers.
// It records every request (agent, model, whether an Authorization header was present) — never the key value.

export class MockLLM {
  constructor(base = "https://router.test/v1") {
    this.base = base.replace(/\/$/, "");
    this.handlers = new Map();
    this.markers = new Map(); // substring -> agent name
    this.requests = [];
  }
  /** Script an agent. handler(req) returns {tool, args} | {text} | null (null → default answer). */
  on(agent, handler) { this.handlers.set(agent, handler); return this; }
  /** Recognise an agent whose system prompt contains `marker`. */
  mark(agent, marker) { this.markers.set(marker, agent); return this; }
  /** Steps: an array of replies used in order, one per model call of that agent (by number of tool results so far). */
  steps(agent, list) { return this.on(agent, (req) => list[Math.min(req.step, list.length - 1)]); }

  agentOf(system) {
    const m = /Agent (\w+)\./.exec(system);
    if (m) return m[1];
    for (const [marker, name] of this.markers) if (system.includes(marker)) return name;
    return "unknown";
  }

  handles(url) { return String(url).startsWith(`${this.base}/chat/completions`); }

  async respond(url, init = {}) {
    const body = JSON.parse(init.body);
    const msgs = body.messages || [];
    const system = msgs.filter((m) => m.role === "system").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
    const agent = this.agentOf(system);
    const users = msgs.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)));
    const toolResults = msgs.filter((m) => m.role === "tool").map((m) => String(m.content));
    const headers = init.headers || {};
    const auth = typeof headers.get === "function" ? headers.get("authorization") : (headers.Authorization || headers.authorization);
    const req = { agent, system, users, lastUser: users[users.length - 1] || "", toolResults, step: toolResults.length,
      tools: (body.tools || []).map((t) => t.function.name), model: body.model, body };
    this.requests.push({ agent, model: body.model, hasAuth: !!auth, step: req.step, tools: req.tools, text: JSON.stringify(msgs) });
    const h = this.handlers.get(agent);
    let reply = h ? h(req) : null;
    if (reply && typeof reply.then === "function") reply = await reply;
    if (!reply) reply = { text: `${agent} answer` };
    if (reply.status) return new Response(reply.body || "error", { status: reply.status });
    if (reply.tool) {
      if (!req.tools.includes(reply.tool)) {
        return MockLLM.sse({ content: `[mock: ${agent} wanted ${reply.tool} but it is not offered; offered: ${req.tools.join(", ")}]` }, "stop");
      }
      return MockLLM.sse({ tool_calls: [{ index: 0, id: `call_${agent}_${req.step}_${this.requests.length}`, function: { name: reply.tool, arguments: JSON.stringify(reply.args || {}) } }] }, "tool_calls");
    }
    return MockLLM.sse({ content: String(reply.text) }, "stop");
  }

  static sse(delta, finish) {
    const chunk = { model: "mock", choices: [{ index: 0, delta, finish_reason: finish }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { status: 200, headers: { "content-type": "text/event-stream" } });
  }

  calls(agent) { return this.requests.filter((r) => r.agent === agent).length; }
}

/**
 * A stub fetch serving static files (URL → {body, headers, status} | "hang") plus the mock router.
 * Unknown URLs → 404 and are recorded in .unexpected (links.json misses are normal).
 */
export function stubWeb(files, llm) {
  const unexpected = [];
  const seen = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL((input && typeof input === "object" && "url" in input && typeof input.url === "string" ? input.url : String(input))).href;
    seen.push(url);
    if (llm && llm.handles(url)) return llm.respond(url, init);
    const f = files[url];
    if (f === "hang") {
      return new Promise((_, reject) => { if (init.signal) init.signal.addEventListener("abort", () => reject(init.signal.reason || new Error("aborted")), { once: true }); });
    }
    if (!f) { if (!url.endsWith("/links.json")) unexpected.push(url); return new Response("not found", { status: 404 }); }
    const body = typeof f.body === "string" ? f.body : JSON.stringify(f.body);
    return new Response(body, { status: f.status || 200, headers: f.headers || { "content-type": "application/json" } });
  };
  return { fetch: fetchImpl, unexpected, seen };
}
