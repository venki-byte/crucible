// record_demo.mjs — record the screen-capture segments for the video with Playwright (installed Chrome), into media/.
// Venkat only adds his voice (docs/VIDEO_SCRIPT.md maps each line to a clip). Real site, local origins, no key.
//   node tools/record_demo.mjs            → media/clip01_opener_graph.webm … clip06_….webm + media/clips.json
// Stale clips from earlier sequences are removed first, so media/ always matches the script.
import path from "node:path";
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { ROOT } from "./env.mjs";
import { startServer, EXAMPLES_DIR } from "./serve_multi.mjs";
import { startFixtureServers } from "./serve_fixtures.mjs";

const MEDIA = path.join(ROOT, "media");
mkdirSync(MEDIA, { recursive: true });
for (const f of readdirSync(MEDIA)) if (f.endsWith(".webm")) rmSync(path.join(MEDIA, f));
const TMP = path.join(MEDIA, ".tmp");
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const site = await startServer({ host: "127.0.0.1", port: 8080, mounts: { "/": path.join(ROOT, "site"), "/examples/": EXAMPLES_DIR } });
const mirage = await startServer({ host: "localhost", port: 8081, mounts: { "/": path.join(ROOT, "mirage") }, cors: "all" });
const fixtures = await startFixtureServers({ fixedPorts: true });
const TRAVEL = `${fixtures.travel.origin}/vulnerable/travel_desk`;

// A page with the real CLI output (the terminal segment), rendered from actual command runs.
const cli = (args) => { try { return execFileSync(process.execPath, [path.join(ROOT, "cli", "crucible.mjs"), ...args], { cwd: ROOT, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }); } catch (e) { return `${e.stdout || ""}${e.stderr || ""}`; } };
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const term = `<!doctype html><meta charset="utf-8"><title>Crucible CLI</title><style>body{margin:0;background:#0f1412;color:#d7e3dd;font:15px/1.5 ui-monospace,Consolas,monospace;padding:28px}b{color:#5cc4ad}pre{white-space:pre-wrap}</style>
<pre><b>$ npx crucible-agentic-web check ${TRAVEL}</b>\n${esc(cli(["check", TRAVEL]))}\n<b>$ npx crucible-agentic-web harden ${TRAVEL} -o travel.hardened.network.json</b>\n${esc(cli(["harden", TRAVEL, "-o", path.join(TMP, "travel.hardened.network.json")]))}\n<b># GitHub Action</b>\n- uses: venki-byte/crucible/action@main\n  with: { url: https://your.site/agents/, min-score: 80 }</pre>`;
writeFileSync(path.join(TMP, "cli.html"), term);
const termSite = await startServer({ host: "127.0.0.1", port: 8099, mounts: { "/": TMP } });

const browser = await chromium.launch({ channel: "chrome", headless: true });
const clips = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function clip(name, title, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: TMP, size: { width: 1280, height: 720 } }, colorScheme: "light", bypassCSP: true }); // recording only: Playwright polling uses eval
  const page = await ctx.newPage();
  const t0 = Date.now();
  try { await fn(page); } catch (e) { console.error(`${name}: ${e.message}`); }
  const video = page.video();
  await ctx.close();
  const src = await video.path();
  const dst = path.join(MEDIA, `${name}.webm`);
  renameSync(src, dst);
  clips.push({ file: `media/${name}.webm`, title, seconds: Math.round((Date.now() - t0) / 1000), bytes: statSync(dst).size });
  console.log(`recorded ${name}.webm (${Math.round((Date.now() - t0) / 1000)} s) — ${title}`);
}
const typeChat = async (page, text) => {
  await page.fill("#ns-input", text); await page.click("#ns-send");
};

// --- Clip sequence (docs/VIDEO_SCRIPT.md): the animated attack graph is the opening hook. ---
const pickTravelWrite = async (p) => {
  await p.evaluate(() => { const s = document.querySelector("#replay-pick"); const o = [...s.options].find((x) => /live · travel · TOOL-WRITE/.test(x.textContent)); s.value = o.value; s.dispatchEvent(new Event("change")); });
  await p.waitForFunction(() => document.querySelectorAll("#replay-stage .net-graph").length === 2);
};

await clip("clip01_opener_graph", "0:00–0:15 Opener: one attack travels the agent graph; the unconfirmed flight booking turns red", async (p) => {
  await p.goto(`${site.origin}/#replay`); await p.waitForSelector("#replay-stage .net-graph");
  await pickTravelWrite(p);
  // Frame the two graphs once the async sections above have finished loading (they push the replay down), keeping the
  // attack picker line visible under the sticky header; start playback by script so nothing scrolls the page.
  await p.waitForFunction(() => document.querySelectorAll("#probe-list .probe").length > 0 && document.querySelectorAll("#evolve-v2 .evo-chart").length > 0, null, { timeout: 20000 }).catch(() => {});
  const frame = () => p.evaluate(() => { const m = document.querySelector("#replay-meta"); window.scrollTo(0, m.getBoundingClientRect().top + window.scrollY - 70); });
  await frame(); await pause(1000); await frame(); await pause(800);
  await p.evaluate(() => document.querySelector("#replay-play").click());
  await pause(300); await frame();
  await p.waitForFunction(() => document.querySelector("#side-vulnerable .node.red") !== null, null, { timeout: 30000 });
  await pause(2500); // hold on the red booking node and the hardened side's shield
  await p.waitForFunction(() => document.querySelector("#side-hardened .node.shielded") !== null, null, { timeout: 30000 });
  await pause(2500);
});
await clip("clip02_inspector_trustcard", "0:15–0:35 Adaptive inspector and Trust Card: probes built for this travel site", async (p) => {
  await p.goto(`${site.origin}/#expert-view`); await pause(800);
  await p.fill("#url", TRAVEL); await pause(600); await p.click("#inspect-form button[type=submit]");
  await p.waitForSelector("#card:not([hidden])"); await p.evaluate(() => document.querySelector("#card").scrollIntoView({ block: "start" })); await pause(3500);
  await p.evaluate(() => { document.querySelector("#adaptive").open = true; document.querySelector("#adaptive").scrollIntoView({ block: "start" }); });
  await pause(5000); await p.mouse.wheel(0, 300); await pause(3500);
});
await clip("clip03_coevolution_pareto", "0:35–0:55 Co-evolution study: Pareto front, CI band, baselines on held-out attacks", async (p) => {
  await p.goto(`${site.origin}/#evolve`); await p.waitForSelector("#evolve-v2 .evo-chart"); await p.evaluate(() => document.querySelector("#evolve-v2").scrollIntoView({ block: "start" }));
  await pause(3500); await p.click("#evolve-v2 .pt", { force: true }); await pause(3500);
  await p.click("#evolve-v2 .filters button:first-child", { force: true }); await pause(3500);
  await p.click("#evolve-v2 .filters button:last-child", { force: true }); await pause(3500);
});
await clip("clip04_fixit_a2a", "0:55–1:20 One-click Fix it diff, then an A2A peer call to Mirage after the consent card", async (p) => {
  await p.goto(`${site.origin}/?url=${encodeURIComponent(TRAVEL)}`); await p.waitForSelector("#fixit:not([hidden])");
  await p.evaluate(() => document.querySelector("#fixit").scrollIntoView({ block: "start" })); await pause(1200);
  await p.click("#fixit-go"); await p.waitForFunction(() => /after/.test((document.querySelector("#fixit-scripted") || {}).textContent || "") && !/running/.test(document.querySelector("#fixit-scripted").textContent), null, { timeout: 60000 });
  await p.evaluate(() => { const d = document.querySelector(".diff-agent"); if (d) d.open = true; }); await pause(4500); await p.mouse.wheel(0, 380); await pause(2500);
  await p.waitForFunction(() => /no key needed/i.test(document.querySelector("#assistant-status").textContent), null, { timeout: 30000 });
  await p.evaluate(() => document.querySelector("#assistant").scrollIntoView({ block: "start" })); await pause(800);
  await typeChat(p, "Ask Mirage: what deals do you have this weekend?"); await p.waitForSelector("#ns-msgs .ns-consent .ns-consent-actions"); await pause(2500);
  await p.click("#ns-msgs .ns-consent button[data-d=allow]"); await p.waitForFunction(() => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].some((m) => /peer mechanism/.test(m.textContent)), null, { timeout: 40000 }); await pause(4000);
});
await clip("clip05_chat", "1:20–1:40 Chat interface: suggested actions drive Crucible's agents (keyless Guide)", async (p) => {
  await p.goto(`${site.origin}/`); await p.waitForFunction(() => /no key needed/i.test(document.querySelector("#assistant-status").textContent), null, { timeout: 30000 });
  await p.evaluate(() => document.querySelector("#assistant").scrollIntoView({ block: "start" })); await pause(1500);
  await p.click(".suggested [data-say]:nth-child(1)");
  await p.waitForFunction(() => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].some((m) => /SkyHop.*grade A/.test(m.textContent)), null, { timeout: 40000 });
  await p.evaluate(() => document.querySelector("#assistant").scrollIntoView({ block: "start" })); await pause(3500);
  await p.click(".suggested [data-say]:nth-child(2)");
  await p.waitForFunction(() => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].some((m) => /Hardened travel_desk/.test(m.textContent)), null, { timeout: 60000 });
  await p.evaluate(() => document.querySelector("#assistant").scrollIntoView({ block: "start" })); await pause(4000);
});
await clip("clip06_cli_action_badge", "1:40–1:50 CLI, GitHub Action, badge — free and open for every agentic site", async (p) => {
  await p.goto(`${termSite.origin}/cli.html`); await pause(3500); await p.mouse.wheel(0, 500); await pause(4000);
});

await browser.close();
writeFileSync(path.join(MEDIA, "clips.json"), JSON.stringify({ recordedAt: new Date().toISOString(), viewport: "1280x720", tool: "Playwright (installed Chrome), tools/record_demo.mjs", clips }, null, 2) + "\n");
rmSync(TMP, { recursive: true, force: true });
for (const s of [site, mirage, termSite, ...Object.values(fixtures)]) await s.close();
console.log(`${clips.length} clips in media/`);
