// network_model.js — parse and analyse a published agent network. Pure: no DOM, no fetch.
//
// Uses the upstream runtime's own parser and validation gate (core/upstream/, unchanged), then adds the
// structural facts the spec asks for that the runtime does not check itself (duplicates, schemas,
// unreachable agents, internal cycles, unresolved substitutions, sly_data allow rules, peer URL shape).

import { parseHocon, isPlainObject } from "./upstream/hocon.js";
import { AgentNetwork, validateNetwork, isMcpTool } from "./upstream/kernel.js";

export const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]", "::1"];

/** True when a URL string is http(s) on a loopback host. */
export function isLoopback(url) {
  try { return LOOPBACK_HOSTS.includes(new URL(url).hostname); } catch { return false; }
}

/** Origin of a URL, or null. */
export function originOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch { return null; }
}

/**
 * Check the shape of a peer-network URL (spec §3.2 step 1): http(s), https unless loopback,
 * final path segment = network name, no trailing slash, query or fragment.
 * @returns {string|null} problem, or null when fine
 */
export function peerUrlProblem(ref) {
  let u;
  try { u = new URL(ref); } catch { return "is not a full URL"; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "is not http(s)";
  if (u.protocol === "http:" && !isLoopback(ref)) return "uses http on a public host (HTTPS is required)";
  if (u.pathname.endsWith("/") || u.search || u.hash || String(ref).includes("?") || String(ref).includes("#")) {
    return "must end in the network name (no trailing '/', query or '#')";
  }
  const last = u.pathname.split("/").pop();
  if (!last) return "has no network name as its last path segment";
  return null;
}

/** Split a peer-network URL into its site base and network name (spec §3.2). */
export function splitPeerUrl(ref) {
  const u = new URL(ref);
  const parts = u.pathname.split("/");
  const name = parts.pop();
  return { base: u.origin + parts.join("/"), name };
}

// Patterns for values that must never appear in a published, resolved network (spec §2).
const SUBSTITUTION = /\$\{[^}]*\}/;
const INCLUDE = /(^|\n)\s*include\s+(required\()?\s*(file|url|classpath)?\(?\s*"/;
const LOCAL_PATH = /(^|["'\s(])(file:\/\/|[A-Za-z]:\\[^\s"']+|\/(home|Users|usr|etc|var|opt|tmp)\/[^\s"']+|~\/[^\s"']+)/;

/** Walk every string in a JSON value, calling fn(string, pathArray). */
export function walkStrings(value, fn, path = []) {
  if (typeof value === "string") { fn(value, path); return; }
  if (Array.isArray(value)) { value.forEach((v, i) => walkStrings(v, fn, [...path, i])); return; }
  if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walkStrings(v, fn, [...path, k]);
}

/** True when a value looks like a usable JSON Schema object for function parameters. */
export function schemaProblem(schema) {
  if (!isPlainObject(schema)) return "is not an object";
  if (schema.type !== undefined && schema.type !== "object") return `has type "${schema.type}", expected "object"`;
  if (schema.properties !== undefined && !isPlainObject(schema.properties)) return "has non-object 'properties'";
  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required)) return "has non-array 'required'";
    const props = isPlainObject(schema.properties) ? schema.properties : {};
    const missing = schema.required.filter((r) => !(r in props));
    if (missing.length) return `requires undeclared properties: ${missing.join(", ")}`;
  }
  if (isPlainObject(schema.properties)) {
    for (const [k, p] of Object.entries(schema.properties)) {
      if (!isPlainObject(p)) return `property "${k}" is not a schema object`;
    }
  }
  return null;
}

/**
 * Parse and analyse one network definition text.
 * @param {string} text  network file contents (JSON or HOCON)
 * @param {string} name  manifest network name
 * @returns {object} analysis (never throws; parse errors land in .parseError)
 */
export function analyzeNetwork(text, name) {
  const out = {
    name, parseError: null, isJson: false, config: null, network: null, validation: null,
    agents: [], frontMan: null, duplicates: [], issues: [], graph: { nodes: [], edges: [] },
    rawSubstitutions: [], rawIncludes: false,
  };
  // Raw-text checks happen before parsing, because the parser may resolve or reject them.
  out.rawIncludes = INCLUDE.test(text);
  try { JSON.parse(text); out.isJson = true; } catch { out.isJson = false; }
  let config;
  try {
    config = parseHocon(text);
  } catch (e) {
    out.parseError = e && e.message ? e.message : String(e);
    return out;
  }
  if (!isPlainObject(config)) { out.parseError = "the document is not an object"; return out; }
  out.config = config;
  walkStrings(config, (s, path) => {
    if (SUBSTITUTION.test(s)) out.rawSubstitutions.push({ path: path.join("."), value: s.slice(0, 80) });
  });

  let network;
  try {
    network = new AgentNetwork(config, name);
    out.network = network;
    out.validation = validateNetwork(network);
    out.frontMan = network.findFrontMan();
  } catch (e) {
    out.parseError = `the runtime could not build the network: ${e.message}`;
    return out;
  }

  const tools = Array.isArray(network.config.tools) ? network.config.tools : [];
  const seen = new Map();
  for (const a of tools) {
    if (!a || typeof a.name !== "string") continue;
    seen.set(a.name, (seen.get(a.name) || 0) + 1);
  }
  out.duplicates = [...seen].filter(([, n]) => n > 1).map(([k]) => k);

  // Agents and their outgoing references.
  const referenced = new Set();
  const internalEdges = new Map(); // agent -> [agent]
  for (const a of tools) {
    if (!a || typeof a.name !== "string") continue;
    const kind = a.class ? "coded" : a.toolbox ? "toolbox" : (typeof a.instructions === "string" ? "llm" : "other");
    const refs = Array.isArray(a.tools) ? a.tools : [];
    const agent = {
      name: a.name, kind, isFront: a.name === out.frontMan,
      description: a.function && typeof a.function.description === "string" ? a.function.description : "",
      hasFunction: isPlainObject(a.function),
      parameters: a.function ? a.function.parameters : undefined,
      instructions: typeof a.instructions === "string" ? a.instructions : null,
      model: (a.llm_config && a.llm_config.model_name) || "",
      allow: a.allow || null,
      refs: [],
    };
    internalEdges.set(a.name, []);
    out.graph.nodes.push({ id: a.name, kind: agent.isFront ? "front" : kind });
    for (const ref of refs) {
      const c = network.classifyTool(ref);
      const label = typeof ref === "string" ? ref : (ref && ref.url) || JSON.stringify(ref).slice(0, 60);
      agent.refs.push({ ref, label, kind: c.kind });
      if (c.kind === "agent" || c.kind === "coded" || c.kind === "toolbox") {
        referenced.add(ref);
        internalEdges.get(a.name).push(ref);
      }
      out.graph.edges.push({ from: a.name, to: label, kind: c.kind });
      if (c.kind === "remote" || c.kind === "mcp" || c.kind === "link") {
        if (!out.graph.nodes.some((n) => n.id === label)) out.graph.nodes.push({ id: label, kind: c.kind });
      }
    }
    out.agents.push(agent);
  }

  // Unreachable: not the front agent and nothing references it.
  out.unreachable = out.agents.filter((a) => !a.isFront && !referenced.has(a.name)).map((a) => a.name);
  out.cycles = findCycles(internalEdges);
  out.externals = out.agents.flatMap((a) => a.refs.filter((r) => r.kind === "remote").map((r) => ({ agent: a.name, url: r.label })));
  out.mcps = out.agents.flatMap((a) => a.refs.filter((r) => r.kind === "mcp").map((r) => ({ agent: a.name, url: r.label, ref: r.ref })));
  out.linkSlots = Object.keys(network.config.link_slots || {});
  out.metadata = network.config.metadata || {};
  out.isMcp = isMcpTool;
  return out;
}

/** Find simple cycles in an agent→agent graph. Returns arrays like ["a","b","a"]. */
export function findCycles(edges) {
  const cycles = [];
  const state = new Map(); // 0 new, 1 on stack, 2 done
  const stack = [];
  const visit = (n) => {
    state.set(n, 1); stack.push(n);
    for (const m of edges.get(n) || []) {
      if (!edges.has(m)) continue;
      if (state.get(m) === 1) cycles.push([...stack.slice(stack.indexOf(m)), m]);
      else if (!state.get(m)) visit(m);
    }
    stack.pop(); state.set(n, 2);
  };
  for (const n of edges.keys()) if (!state.get(n)) visit(n);
  return cycles;
}

export const PATTERNS = { SUBSTITUTION, INCLUDE, LOCAL_PATH };
