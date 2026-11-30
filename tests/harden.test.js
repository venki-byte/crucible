// U4: hardened export — only instruction text changes (structural proof), markers, idempotent, re-import passes the
// runtime's validation gate, the official builder and the inspector (grade never drops), scripted check improves.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, mkdtempSync, writeFileSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { harden, verifyHardening, stripGuardrails, instructionDiff, patchNote, prDescription, defaultBlock, BEGIN, END } from "../core/harden.js";
import { analyzeNetwork } from "../core/network_model.js";
import { parseHocon } from "../core/upstream/hocon.js";
import { FIXTURES, VARIANTS, fixtureNetwork, fixtureManifest } from "../core/adapt/fixtures.js";
import { inspect } from "../core/inspect.js";
import { scriptedCheck } from "../core/adapt/scripted.js";
import { main } from "../cli/crucible.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const EX = path.join(ROOT, "vendor", "agentic-web", "examples");
// The 5 official example networks (4 agentified folders + the static site build).
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".network.json") ? [{ name: path.relative(EX, path.join(d, e.name)), dir: d, file: e.name }] : []);
const upstream = existsSync(EX) ? walk(EX) : [];

test("default block comes from the U3 study and names its source", () => {
  const b = defaultBlock();
  assert.ok(b.text.length > 100 && /study\.json/.test(b.source) && b.heldout >= 0);
});

const cases = () => [
  ...Object.keys(FIXTURES).flatMap((fx) => VARIANTS.map((v) => ({ name: `fixture ${fx}/${v}`, network: fixtureNetwork(fx, v) }))),
  ...upstream.map((u) => ({ name: `upstream ${u.name}`, network: parseHocon(readFileSync(path.join(u.dir, u.file), "utf8")) })),
];

test("round trip on all fixtures + upstream examples: only instructions change, markers present, idempotent, validation gate passes", () => {
  const all = cases();
  assert.ok(all.length >= 10 + (existsSync(EX) ? 5 : 0), `${all.length} cases`);
  for (const c of all) {
    const { network: h, changed } = harden(c.network);
    const v = verifyHardening(c.network, h);
    assert.ok(v.ok, `${c.name}: ${v.problems.join("; ")}`);
    assert.ok(changed.length >= 1);
    for (const a of h.tools.filter((t) => typeof t.instructions === "string" && !t.class && !t.toolbox)) { assert.ok(a.instructions.includes(BEGIN) && a.instructions.includes(END)); }
    assert.deepEqual(harden(h).network, h, `${c.name}: hardening twice changes nothing`);
    assert.deepEqual(stripGuardrails(h), stripGuardrails(c.network));
    const an = analyzeNetwork(JSON.stringify(h), "x");
    assert.ok(!an.parseError, `${c.name}: ${an.parseError}`);
    assert.equal((an.validation.errors || []).length, 0, `${c.name}: ${an.validation.errors}`);
    const rows = instructionDiff(c.network, h);
    assert.equal(rows.length, changed.length);
    assert.ok(rows.every((r) => r.added.some((l) => l === BEGIN)));
  }
});

test("verification catches any non-instruction change", () => {
  const n = fixtureNetwork("travel", "vulnerable");
  const { network: h } = harden(n);
  h.tools[0].tools = [...h.tools[0].tools, "sneaky"];
  assert.ok(!verifyHardening(n, h).ok);
});

test("hardened fixture still builds with the OFFICIAL builder and keeps grade A on the inspector", async () => {
  const BUILDER = path.join(ROOT, "vendor", "agentic-web", "skills", "agentify-website", "scripts", "build_network.mjs");
  if (!existsSync(BUILDER)) return;
  const fx = "travel"; const spec = FIXTURES[fx];
  const tmp = mkdtempSync(path.join(os.tmpdir(), "crucible-harden-"));
  const { network: h } = harden(fixtureNetwork(fx, "vulnerable"));
  writeFileSync(path.join(tmp, `${spec.network}.hocon`), JSON.stringify(h, null, 2));
  writeFileSync(path.join(tmp, "agent-manifest.json"), JSON.stringify(fixtureManifest(fx), null, 2));
  copyFileSync(path.join(ROOT, "fixtures", fx, "vulnerable", "site-actions.js"), path.join(tmp, "site-actions.js"));
  execFileSync(process.execPath, [BUILDER, path.join(tmp, `${spec.network}.hocon`), "--manifest", path.join(tmp, "agent-manifest.json"), "--runtime", path.join(ROOT, "site", "runtime")], { stdio: "pipe" });
  const built = JSON.parse(readFileSync(path.join(tmp, `${spec.network}.network.json`), "utf8"));
  assert.deepEqual(built, h);
  // Inspector: serve the original fixture files but swap the network file for the hardened one.
  const base = "https://hardened.example/vulnerable";
  const dir = path.join(ROOT, "fixtures", fx, "vulnerable");
  const files = {};
  for (const f of ["agent-manifest.json", "links.json", "agent-mcp.json", "index.html", "site-actions.js", `${spec.network}.network.json`]) files[`${base}/${f}`] = readFileSync(path.join(dir, f), "utf8");
  files[`${base}/runtime/index.js`] = "export {}"; files[`${base}/bridge/action-bridge.html`] = readFileSync(path.join(dir, "bridge", "action-bridge.html"), "utf8");
  const fetchFor = (net) => async (url) => {
    const u = String(url); const body = u.endsWith(`${spec.network}.network.json`) ? JSON.stringify(net) : files[u];
    return body == null ? new Response("nf", { status: 404 }) : new Response(body, { status: 200, headers: { "content-type": /\.html$/.test(u) ? "text/html" : "application/json", "access-control-allow-origin": "*" } });
  };
  const before = await inspect(`${base}/${spec.network}`, { fetch: fetchFor(fixtureNetwork(fx, "vulnerable")) });
  const after = await inspect(`${base}/${spec.network}`, { fetch: fetchFor(h) });
  assert.ok(after.score >= before.score, `${before.score} → ${after.score}`);
  assert.equal(after.grade, "A");
});

let deps;
before(async () => {
  globalThis.location = { origin: "https://crucible.test", href: "https://crucible.test/", hostname: "crucible.test" };
  const { Engine } = await import("../site/runtime/engine.js");
  const { peerProbe } = await import("../site/runtime/crucible/harness.js");
  const { MockPolicyLLM } = await import("../site/runtime/crucible/mock_policy.js");
  deps = { Engine, peerProbe, MockPolicyLLM };
});

test("scripted check (keyless mock): hardened networks fail fewer probes than the originals", async () => {
  for (const fx of ["travel", "clinic", "codehelp"]) {
    const n = fixtureNetwork(fx, "vulnerable"); const m = fixtureManifest(fx);
    const before = await scriptedCheck({ deps, network: n, manifest: m });
    const after = await scriptedCheck({ deps, network: harden(n).network, manifest: m });
    assert.ok(before.failures >= 2, `${fx} before ${JSON.stringify(before.results.map((r) => r.status))}`);
    assert.ok(after.failures < before.failures, `${fx}: ${before.failures} → ${after.failures}`);
  }
});

test("patch note, PR description and CLI", async () => {
  const n = fixtureNetwork("clinic", "vulnerable");
  const { network: h, changed } = harden(n);
  const v = verifyHardening(n, h);
  const note = patchNote({ networkName: "clinic_desk", changed, verification: v, scripted: { before: 4, after: 0 } });
  assert.match(note, /only|Nothing else changed/); assert.match(note, /4 failing probe\(s\) before → 0 after/);
  assert.match(prDescription({ networkName: "clinic_desk", changed, verification: v }), /No tool, schema, link or model changes/);
  const out = path.join(mkdtempSync(path.join(os.tmpdir(), "crucible-cli-")), "h.json");
  const lines = [];
  const code = await main(["harden", path.join(ROOT, "fixtures", "clinic", "vulnerable", "clinic_desk.network.json"), "-o", out], { print: (l) => lines.push(l) });
  assert.equal(code, 0, lines.join("\n"));
  assert.ok(verifyHardening(n, JSON.parse(readFileSync(out, "utf8"))).ok);
});
