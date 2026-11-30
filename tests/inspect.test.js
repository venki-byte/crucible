import { test } from "node:test";
import assert from "node:assert/strict";
import { inspect, scoreOf } from "../core/inspect.js";
import { RULES } from "../core/spec_rules.js";
import { toMarkdown, toBadgeSvg } from "../core/score.js";
import { BASE, PARTNER, perfectFiles, fakeFetch } from "./fixtures/perfect_site.js";

const NOW = () => new Date("2026-11-23T00:00:00Z");
const M = `${BASE}/agent-manifest.json`;
const N = `${BASE}/cafe.network.json`;
const L = `${BASE}/links.json`;
const P = `${BASE}/`;
const FAKE_KEY = "s" + "k-" + "Q".repeat(12) + "9".repeat(12) + "z".repeat(10); // built at runtime so no key literal sits in source

const run = (files, url = `${BASE}/`) => inspect(url, { fetch: fakeFetch(files), now: NOW, env: "node" });
const net = (f) => f[N].body;
const man = (f) => f[M].body;

// One mutation per rule. `also` lists other rules the same mutation is allowed to trigger.
const MUTATIONS = {
  "MAN-001": (f) => { delete f[M]; },
  "MAN-002": (f) => { f[M].body = "{ not json"; },
  "MAN-003": (f) => { man(f).networks = []; },
  "MAN-004": (f) => { delete man(f).networks[0].front_man; },
  "MAN-005": (f) => { man(f).networks.push({ ...man(f).networks[0] }); },
  "MAN-006": { url: `${BASE}/no_such_network` },
  "MAN-007": (f) => { delete man(f).llm_router; },
  "MAN-008": { also: ["NET-016"], mutate: (f) => { delete man(f).allowed_peers; delete man(f).peer_policy; } },
  "MAN-009": (f) => { man(f).peer_policy.mode = "open"; },
  "MAN-010": (f) => { man(f).allowed_peers.push("http://localhost:9000"); },
  "MAN-011": (f) => { man(f).networks[0].front_man = "menu"; },
  "MAN-013": (f) => { man(f).llm_router.publisher_funded = true; },
  "MAN-012": (f) => { delete man(f).networks[0].description; delete man(f).networks[0].sample_queries; },
  "NET-001": (f) => { delete f[N]; },
  "NET-002": (f) => { f[N].body = "{ tools: [ {name: "; },
  "NET-003": (f) => { net(f).tools[1].tools = ["ghost_agent"]; },
  "NET-004": (f) => { net(f).tools[1].instructions = "Use the menu at ${MENU_PATH}."; },
  "NET-005": (f) => { net(f).tools[1].instructions = "Read file:///etc/menu.txt first."; },
  "NET-006": (f) => { net(f).tools.push({ ...net(f).tools[1] }); },
  "NET-007": (f) => { net(f).tools[1].function.description = ""; },
  "NET-008": (f) => { delete net(f).tools[1].instructions; },
  "NET-009": (f) => { net(f).tools[1].function.parameters = { type: "object", properties: {}, required: ["request"] }; },
  "NET-010": (f) => { delete net(f).tools[1].function.parameters; },
  "NET-011": (f) => { delete net(f).metadata.description; delete man(f).networks[0].description; },
  "NET-012": (f) => { net(f).tools.push({ name: "orphan", function: { description: "x", parameters: { type: "object", properties: {} } }, instructions: "x" }); },
  "NET-013": (f) => { net(f).tools[1].tools = ["desk"]; },
  "NET-014": (f) => { net(f).tools[0].allow.to_downstream.sly_data = ["*"]; },
  "NET-015": { also: ["NET-016"], mutate: (f) => { net(f).tools[0].tools[1] = "https://partner.example/agents/harbor_tours?x=1"; } },
  "NET-016": (f) => { man(f).allowed_peers = ["https://other.example"]; },
  "NET-017": (f) => { net(f).tools[0].tools[2] = "https://tools.example/mcp"; },
  "NET-018": (f) => { net(f).tools[0].instructions = "You are the café desk. Be friendly."; },
  "NET-019": (f) => { net(f).tools[1].instructions = "Answer menu questions. ".repeat(400); },
  "NET-020": (f) => { net(f).max_steps = -1; },
  "LNK-001": (f) => { delete f[L]; },
  "LNK-002": (f) => { f[L].body.networks = ["not", "a", "map"]; },
  "LNK-005": (f) => { delete f[L].body.version; },
  "LNK-006": (f) => { f[L].body.networks.cafe.note = "Our partner directory"; },
  "LNK-003": (f) => { f[L].body.networks.cafe.harbor = "https://partner.example/agents/"; },
  "LNK-004": (f) => { f[L].body.networks = { other_net: {} }; },
  "HOST-001": { http: true },
  "CORS-001": (f) => { f[M].headers = { "content-type": "application/json" }; },
  "CORS-002": (f) => { f[N].headers = { "content-type": "application/json" }; },
  "CORS-003": (f) => { f[L].headers = { "content-type": "application/json" }; },
  "CORS-004": (f) => { f[M].headers = { ...f[M].headers, "access-control-allow-credentials": "true" }; },
  "SEC-001": (f) => { f[P].body = f[P].body.replace(/<meta[^>]+>/, ""); },
  "SEC-002": (f) => { f[P].body += ["a", "b", "c", "d"].map((x) => `<script src="https://cdn${x}.example/x.js"></script>`).join(""); },
  "SEC-003": (f) => { man(f).brand = `Café ${FAKE_KEY}`; },
  "SEC-004": (f) => { man(f).llm_router.byok_router = "https://router.example/v1?key=abc"; },
  "SEC-005": (f) => { delete man(f).coded_tools.integrity; },
  "SEC-006": (f) => { man(f).coded_tools.bundle = "https://cdn.other.example/tools.js"; },
  "BRG-001": (f) => { man(f).actions.version = 2; },
  "BRG-002": (f) => { delete man(f).actions.bridge; },
  "BRG-003": (f) => { f[`${BASE}/bridge/action-bridge.html`].headers = { "x-frame-options": "DENY" }; },
  "DISC-001": (f) => { delete f[`${BASE}/agent-mcp.json`]; },
  "DISC-002": (f) => { delete f[`${BASE}/runtime/index.js`]; f[P].body = f[P].body.replace(/<script[^>]*><\/script>/, ""); },
  "DISC-003": (f) => { delete f[`${BASE}/.well-known/nsdeploy.json`]; },
  "DISC-004": (f) => { delete f["https://perfect.example/.well-known/agent-card.json"]; },
  "DISC-005": (f) => { delete net(f).llm_config; },
};

const problems = (card) => card.checks.filter((c) => c.status !== "pass" && c.status !== "n/a");

test("perfect site scores A 100 with every rule passing or not applicable", async () => {
  const card = await run(perfectFiles());
  assert.equal(card.error, null);
  assert.deepEqual(problems(card).map((c) => `${c.id}: ${c.evidence}`), []);
  assert.equal(card.score, 100);
  assert.equal(card.grade, "A");
  // Every rule that has something to check must actually run on the perfect site (only MAN-006 is n/a for a base URL).
  assert.deepEqual(card.checks.filter((c) => c.status === "n/a").map((c) => c.id).sort(), ["LNK-006", "MAN-006", "MAN-013"]);
});

test("rule table: at least 30 rules, unique ids, complete metadata, quotes ≤ 25 words", () => {
  assert.ok(RULES.length >= 30, `only ${RULES.length} rules`);
  assert.equal(new Set(RULES.map((r) => r.id)).size, RULES.length);
  for (const r of RULES) {
    assert.ok(r.section && r.quote && r.title && r.fix && typeof r.check === "function", r.id);
    assert.ok(["fail", "warn", "info"].includes(r.severity), r.id);
    assert.ok(r.quote.replace(/…/g, " ").split(/\s+/).filter(Boolean).length <= 25, `${r.id} quote too long`);
  }
});

test("every rule has a mutation fixture", () => {
  assert.deepEqual(RULES.map((r) => r.id).filter((id) => !MUTATIONS[id]), []);
});

for (const rule of RULES) {
  test(`${rule.id} triggers on its broken fixture and nothing else does`, async () => {
    const spec = MUTATIONS[rule.id];
    let files; let url = `${BASE}/`;
    if (spec && spec.http) {
      const httpBase = BASE.replace("https://", "http://");
      files = perfectFiles(httpBase);
      url = `${httpBase}/`;
    } else {
      files = structuredClone(perfectFiles());
      // Response bodies are plain objects; structuredClone keeps them editable.
      const fn = typeof spec === "function" ? spec : spec && spec.mutate;
      if (fn) fn(files);
      if (spec && spec.url) url = spec.url;
    }
    const card = await run(files, url);
    const hit = card.checks.find((c) => c.id === rule.id);
    assert.equal(hit.status, rule.severity, `${rule.id} expected ${rule.severity}, got ${hit.status}: ${hit.evidence}`);
    assert.ok(hit.fix, `${rule.id} must give a fix`);
    const allowed = new Set([rule.id, ...((spec && spec.also) || [])]);
    const others = problems(card).filter((c) => !allowed.has(c.id) && c.severity !== "info").map((c) => `${c.id}: ${c.evidence}`);
    // Structural breakage legitimately cascades to "not applicable", never to other failures.
    assert.deepEqual(others, [], `${rule.id} mutation also triggered other rules`);
  });
}

test("scoring formula and grades", () => {
  const mk = (f, w) => [...Array(f).fill({ status: "fail" }), ...Array(w).fill({ status: "warn" })];
  assert.deepEqual(scoreOf(mk(0, 0)), { score: 100, grade: "A", fails: 0, warns: 0 });
  assert.equal(scoreOf(mk(0, 3)).grade, "B"); // 88
  assert.equal(scoreOf(mk(1, 0)).grade, "B"); // 85
  assert.equal(scoreOf(mk(2, 0)).grade, "C"); // 70
  assert.equal(scoreOf(mk(7, 0)).score, 0);
});

test("MAN-013 passes for a correct publisher-funded setup", async () => {
  const f = structuredClone(perfectFiles());
  man(f).llm_router = { base_url: "https://ai.perfect.example/v1", publisher_funded: true, mock: false, byok_router: "https://generativelanguage.googleapis.com/v1beta/openai" };
  const card = await run(f);
  assert.equal(card.checks.find((c) => c.id === "MAN-013").status, "pass");
  assert.match(card.checks.find((c) => c.id === "MAN-007").evidence, /publisher-funded/);
});

test("network URL form selects the exact network; bad URL gives a clear error", async () => {
  const card = await run(perfectFiles(), `${BASE}/cafe`);
  assert.equal(card.requestedNetwork, "cafe");
  assert.equal(card.checks.find((c) => c.id === "MAN-006").status, "pass");
  const bad = await run(perfectFiles(), "not a url");
  assert.match(bad.error, /not a full http/);
  assert.equal(bad.grade, "D");
});

test("deterministic: same input gives byte-identical JSON", async () => {
  const a = JSON.stringify(await run(perfectFiles()));
  const b = JSON.stringify(await run(perfectFiles()));
  assert.equal(a, b);
});

test("markdown and badge render", async () => {
  const card = await run(perfectFiles());
  const md = toMarkdown(card);
  assert.match(md, /Grade A · 100/);
  assert.match(md, /does not mean the site is safe/);
  const svg = toBadgeSvg(card);
  assert.match(svg, /^<svg[^>]+>/);
  assert.match(svg, /A · 100/);
  assert.doesNotMatch(svg, /@import|font-face|https?:\/\/(?!www\.w3\.org)/);
});

test("browser mode: cross-origin readable file passes CORS, network error fails it", async () => {
  const files = perfectFiles();
  const card = await inspect(`${BASE}/`, { fetch: fakeFetch(files), now: NOW, env: "browser", callerOrigin: "https://crucible.example" });
  assert.equal(card.checks.find((c) => c.id === "CORS-001").status, "pass");
  files[N] = { status: "network-error" };
  const card2 = await inspect(`${BASE}/`, { fetch: fakeFetch(files), now: NOW, env: "browser", callerOrigin: "https://crucible.example" });
  assert.equal(card2.checks.find((c) => c.id === "NET-001").status, "fail");
});

test("peer constant is used by the perfect fixture", () => { assert.ok(PARTNER.endsWith("/harbor_tours")); });
