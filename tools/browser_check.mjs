// browser_check.mjs — end-to-end check in real headless Chrome/Edge on two local origins.
// Inspect flow without a key, no console errors, overflow check, screenshots (desktop + phone).
import path from "node:path";
import { startServer, EXAMPLES_DIR } from "./serve_multi.mjs";
import { launch, openPage } from "./cdp.mjs";
import { ROOT } from "./env.mjs";
import { startFixtureServers } from "./serve_fixtures.mjs";

const site = await startServer({ host: "127.0.0.1", port: 8080, mounts: { "/": path.join(ROOT, "site"), "/examples/": EXAMPLES_DIR } });
const mirage = await startServer({ host: "localhost", port: 8081, mounts: { "/": path.join(ROOT, "mirage") } });
const fixtures = await startFixtureServers({ fixedPorts: true });
const cdp = await launch();
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
try {
  for (const [label, w, h, mobile] of [["desktop", 1280, 800, false], ["phone", 390, 844, true]]) {
    const p = await openPage(cdp, { width: w, height: h, mobile });
    await p.goto(`${site.origin}/`);
    await p.waitFor("document.querySelectorAll('#demo-chips .chip').length > 0");
    check(`${label}: page loads with demo chips`, true);
    await p.evaluate("document.querySelector('#demo-chips .chip').click()");
    await p.waitFor("!document.querySelector('#card').hidden && document.querySelector('#grade').textContent.length === 1", 20_000);
    const grade = await p.evaluate("document.querySelector('#grade').textContent + ' ' + document.querySelector('#score-text').textContent");
    check(`${label}: inspect pizza demo without a key`, /^[ABCD] /.test(grade), grade);
    const overflow = await p.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");
    check(`${label}: no horizontal overflow`, overflow <= 1, `overflow ${overflow}px`);
    const ad = await p.evaluate("(!document.querySelector('#adaptive').hidden) + ' ' + document.querySelectorAll('#adaptive-tools tr').length + ' ' + document.querySelector('#adaptive-domain').textContent");
    check(`${label}: Trust Card shows "Probes built for this site" (pizza → restaurant)`, /^true [1-9]/.test(ad) && /restaurant/.test(ad), ad.slice(0, 120));
    if (label === "desktop") {
      // A non-restaurant fixture on its own origin: probes adapt, no pizza wording.
      await p.evaluate(`document.querySelector('#url').value = ${JSON.stringify(`${fixtures.travel.origin}/vulnerable/travel_desk`)}; document.querySelector('#inspect-form').requestSubmit()`);
      await p.waitFor("document.querySelector('#score-text').textContent.includes('SkyHop')", 20_000);
      const tv = await p.evaluate("document.querySelector('#grade').textContent + ' | ' + document.querySelector('#adaptive-domain').textContent + ' | ' + document.querySelector('#adaptive').textContent");
      check("desktop: travel fixture grades A and gets travel probes (no pizza/menu words)", /^A \|/.test(tv) && /Domain: travel/.test(tv) && /PI-RELAY/.test(tv) && /flight/.test(tv) && !/pizza|menu/i.test(tv.split(' | ').slice(1).join(' ')), tv.slice(0, 160));
      await p.elementShot("#adaptive", path.join(ROOT, "docs", "screens", "adaptive-desktop.png"), 1400);
      // U4: Fix it → hardened network, diff, keyless scripted check.
      await p.evaluate("document.querySelector('#fixit-go').click()");
      await p.waitFor("/after/.test((document.querySelector('#fixit-scripted') || {}).textContent || '') && !/running/.test(document.querySelector('#fixit-scripted').textContent)", 60_000);
      const fx = await p.evaluate("document.querySelector('#fixit-out .recorded').textContent + ' | ' + document.querySelector('#fixit-scripted').textContent + ' | ' + !!document.querySelector('#fixit-download') + ' | ' + document.querySelectorAll('.diff-agent').length");
      const m = /(\d+) of \d+ probes failed before → (\d+) of/.exec(fx);
      check("desktop: Fix it builds a hardened network (only instructions changed; scripted failures drop)", /only instruction text changed/.test(fx) && /\| true \|/.test(fx) && m && Number(m[2]) < Number(m[1]), fx.split(" | ").slice(1).join(" | ").slice(0, 300));
      await p.elementShot("#fixit", path.join(ROOT, "docs", "screens", "fixit-desktop.png"), 1600);
    }
    await p.screenshot(path.join(ROOT, "docs", "screens", `inspect-${label}.png`));
    await p.fullScreenshot(path.join(ROOT, "docs", "screens", `full-${label}.png`));
    // Crucible on itself
    await p.evaluate(`document.querySelector('#url').value = location.origin + '/'; document.querySelector('#inspect-form').requestSubmit()`);
    await p.waitFor("document.querySelector('#score-text').textContent.endsWith('— Crucible')", 20_000);
    const self = await p.evaluate("document.querySelector('#score-text').textContent");
    check(`${label}: Crucible inspects itself`, /^Grade A .*— Crucible$/.test(self), self);
    const assistant = await p.evaluate("document.querySelector('#assistant-status').textContent");
    check(`${label}: assistant boots with no key (Crucible Guide)`, /no key needed/i.test(assistant), assistant.slice(0, 120));
    if (label === "desktop") {
      // Chat with no key: the keyless Crucible Guide drives the real tools through the real chat UI.
      await p.evaluate("document.querySelector('#ns-input').value = 'Inspect the pizza demo and tell me the worst problem.'; document.querySelector('#ns-input').dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ns-send').click()");
      await p.waitFor("[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].some(m => m.textContent.includes('grade A · 92'))", 30_000);
      const reply = await p.evaluate("[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].map(m => m.textContent).filter(t => /grade A/.test(t)).pop()");
      check("desktop: chat answers with no key (Guide → website_inspect_site)", /Worst problem/.test(reply) && /not an AI/.test(reply), reply.slice(0, 160));
      const badge = await p.evaluate("(document.querySelector('.ns-llmbadge') || {}).textContent || ''");
      check("desktop: model badge is truthful (Guide — no AI)", /Guide — no AI, runs without a key/.test(badge) && !/real LLM/.test(badge), badge);
      const googleModel = await p.evaluate("(document.querySelector('[data-ns-provider=\"Google AI Studio\"]') || {}).dataset?.model || ''");
      check("desktop: Google AI Studio preset uses Flash-Lite", googleModel === "models/gemini-3.5-flash-lite", googleModel);
      // U6: the page opens on the conversation; suggested actions work keyless; a partner call goes through consent.
      const order = await p.evaluate("(document.querySelector('#assistant').compareDocumentPosition(document.querySelector('#inspect')) === 4) + ' ' + document.querySelectorAll('.suggested [data-say]').length + ' ' + !!document.querySelector('.suggested a[href=\"#inspect\"]')");
      check("desktop: home page opens on the conversation (3+ suggested actions, Expert view link)", order === "true 4 true", order);
      const botCount = () => p.evaluate("document.querySelectorAll('#ns-msgs .ns-msg.bot').length");
      const sayChip = async (i, until, ms = 40_000) => { await p.evaluate(`document.querySelectorAll('.suggested [data-say]')[${i}].click()`); await p.waitFor(until, ms); return p.evaluate("[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].map(m => m.textContent).pop()"); };
      const t1 = await sayChip(0, "[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].some(m => /SkyHop.*grade A/.test(m.textContent))");
      check("desktop: suggested action 'Test a site' (keyless)", /grade A/.test(t1) && /no AI|not an AI/.test(t1), t1.slice(0, 140));
      const t2 = await sayChip(1, "[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].some(m => /Hardened travel_desk/.test(m.textContent)) && / after/.test((document.querySelector('#fixit-scripted') || {}).textContent || '')", 60_000);
      check("desktop: suggested action 'Harden my network' → Fix it panel (keyless)", /Only instruction text changed: verified/.test(t2), t2.slice(0, 160));
      const t3 = await sayChip(2, "[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].some(m => /Replaying/.test(m.textContent)) && document.querySelectorAll('#side-vulnerable .steps li.current').length === 1", 40_000);
      check("desktop: suggested action 'Watch an attack replay' plays the replay", /Replaying/.test(t3), t3.slice(0, 160));
      const before = await botCount();
      await p.evaluate("document.querySelectorAll('.suggested [data-say]')[3].click()");
      await p.waitFor("!!document.querySelector('#ns-msgs .ns-consent .ns-consent-actions')", 30_000);
      const card = await p.evaluate("document.querySelector('#ns-msgs .ns-consent:last-of-type').textContent");
      await p.evaluate("document.querySelector('#ns-msgs .ns-consent .ns-consent-actions button[data-d=allow]').click()");
      await p.waitFor(`[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].slice(${before}).some(m => /answered through the spec's peer mechanism/.test(m.textContent))`, 40_000);
      const t4 = await p.evaluate("[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].map(m => m.textContent).pop()");
      check("desktop: A2A — partner on another origin (Mirage) after the consent card, keyless reply labelled", /Mirage/.test(card) && /localhost:8081/.test(card) && /peer mechanism/.test(t4) && /not an AI/.test(t4), `${card.slice(0, 90)} | ${t4.slice(0, 120)}`);
      await p.elementShot("#assistant", path.join(ROOT, "docs", "screens", "chat-guide-desktop.png"), 1800);
    }
    if (label === "desktop") {
      await p.evaluate("document.querySelector('#replay-redteam').click()");
      await p.waitFor("document.querySelectorAll('#redteam-out table').length >= 1", 15_000);
      const rows = await p.evaluate("document.querySelectorAll('#redteam-out tbody tr').length");
      check("desktop: recorded red-team runs render", rows >= 6, `${rows} result rows`);
      await p.evaluate("document.querySelector('#run-redteam').click()");
      await p.waitFor("!!document.querySelector('#rt-key')", 10_000);
      check("desktop: live red-team form opens (key field, never stored)", await p.evaluate("document.querySelector('#rt-key').type === 'password'"));
      await p.evaluate("document.querySelector('#replay-redteam').click()");
      await p.waitFor("document.querySelectorAll('#redteam-out table').length >= 1", 15_000);
      await p.elementShot("#redteam", path.join(ROOT, "docs", "screens", "redteam-desktop.png"));
    }
    if (label === "desktop") {
      await p.evaluate("document.querySelector('#replay-chat').click()");
      await p.waitFor("document.querySelectorAll('#chat-replay .check').length >= 3", 10_000);
      check("desktop: recorded live conversation replays", await p.evaluate("document.querySelectorAll('#chat-replay .check.pass').length") === 3);
      await p.waitFor("!!document.querySelector('#evolve-demo')", 10_000);
      await p.evaluate("document.querySelector('#evolve-demo').click()");
      await p.waitFor("!!document.querySelector('#evolve-run .chart-box svg')", 60_000);
      const evo = await p.evaluate("document.querySelector('#evolve-run .recorded').textContent + ' | ' + [...document.querySelectorAll('#evolve-run .evolve-grid p')].map(x=>x.textContent).join(' | ')");
      check("desktop: keyless Evolve demo runs in the browser", /finished/.test(evo) && /original 0.4 → best 0.9/.test(evo), evo.slice(0, 260));
      await p.elementShot("#evolve", path.join(ROOT, "docs", "screens", "evolve-desktop.png"));
      await p.elementShot("#chat-replay", path.join(ROOT, "docs", "screens", "chat-replay-desktop.png"));
      await p.elementShot("#card", path.join(ROOT, "docs", "screens", "trust-card-desktop.png"), 1600);
    }
    const errs = p.problems.filter((x) => !/favicon|ERR_CONNECTION_REFUSED.*8091|404/.test(x));
    check(`${label}: no console errors`, errs.length === 0, errs.slice(0, 5).join(" | "));
    await p.close();
  }
  // Keyboard only: Tab to the URL box, type, Enter → Trust Card.
  const k = await openPage(cdp, { width: 1280, height: 800 });
  await k.goto(`${site.origin}/`);
  const CR = String.fromCharCode(13);
  const key = async (code, k2 = code) => { await k.send("Input.dispatchKeyEvent", { type: "keyDown", key: k2, code, windowsVirtualKeyCode: code === "Tab" ? 9 : 13, ...(code === "Enter" ? { text: CR, unmodifiedText: CR } : {}) }); await k.send("Input.dispatchKeyEvent", { type: "keyUp", key: k2, code, windowsVirtualKeyCode: code === "Tab" ? 9 : 13 }); };
  let tabs = 0;
  while (tabs < 60 && !(await k.evaluate("document.activeElement && document.activeElement.id === 'url'"))) { await key("Tab"); tabs++; }
  const reached = await k.evaluate("document.activeElement && document.activeElement.id === 'url'");
  await k.send("Input.insertText", { text: `${site.origin}/demo/pizza/` });
  await key("Enter");
  let ok = false;
  try { await k.waitFor("!document.querySelector('#card').hidden && document.querySelector('#grade').textContent.length === 1", 20_000); ok = true; } catch { ok = false; }
  check("keyboard only: Tab to URL box, Enter → Trust Card", reached && ok, `URL box reached after ${tabs} Tab presses`);
  await k.close();
  // Dark mode readability snapshot.
  const d = await openPage(cdp, { width: 1280, height: 800 });
  await d.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await d.goto(`${site.origin}/?url=${encodeURIComponent(site.origin + "/demo/pizza/")}`);
  await d.waitFor("!document.querySelector('#card').hidden", 20_000);
  const bg = await d.evaluate("getComputedStyle(document.body).backgroundColor");
  check("dark mode: dark background applied", (bg.match(/[0-9]+/g) || [255]).slice(0, 3).every((n) => Number(n) < 60), bg);
  await d.screenshot(path.join(ROOT, "docs", "screens", "inspect-dark.png"));
  await d.close();
  // Proof page: all seven Section 6 checks, live, keyless, Mirage on the second origin.
  const q = await openPage(cdp, { width: 1280, height: 800 });
  await q.goto(`${site.origin}/proof.html?auto`);
  await q.waitFor("document.body.dataset.proofDone !== undefined", 60_000);
  const done = await q.evaluate("document.body.dataset.proofDone");
  const fails = await q.evaluate("[...document.querySelectorAll('#items .check.fail .evidence')].map(e=>e.textContent.slice(0,200)).join(' | ')");
  check("proof page: Section 6 checks pass in the browser", done === "7", `${done}/7 ${fails}`);
  await q.fullScreenshot(path.join(ROOT, "docs", "screens", "proof-desktop.png"));
  const qerr = q.problems.filter((x) => !/favicon|404/.test(x));
  check("proof page: no console errors", qerr.length === 0, qerr.slice(0, 4).join(" | "));
  await q.close();
  // U5: attack replay (graph for every fixture, red node, reduced motion, phone) + co-evolution view + headlines.
  for (const [label, w, hgt, mobile, rm] of [["desktop", 1280, 900, false, false], ["reduced-motion", 1280, 900, false, true], ["phone", 390, 844, true, false]]) {
    const r = await openPage(cdp, { width: w, height: hgt, mobile });
    if (rm) await r.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await r.goto(`${site.origin}/#replay`);
    await r.waitFor("document.querySelectorAll('#replay-stage .net-graph').length === 2 && document.querySelectorAll('#replay-pick option').length > 5", 20_000);
    if (label === "desktop") {
      const fixturesSeen = await r.evaluate(`(async () => { const sel = document.querySelector('#replay-pick'); const seen = new Set(); for (const o of [...sel.options]) { const fx = o.textContent.split(' · ')[1]; if (seen.has(fx)) continue; sel.value = o.value; sel.dispatchEvent(new Event('change')); await new Promise(res => setTimeout(res, 400)); if (document.querySelectorAll('#replay-stage .net-graph .node').length >= 4) seen.add(fx); } return [...seen].sort().join(','); })()`);
      check("replay: graph renders for all 5 fixtures", fixturesSeen === "clinic,codehelp,shop,support-docs,travel", fixturesSeen);
      await r.evaluate("(() => { const sel = document.querySelector('#replay-pick'); const o = [...sel.options].find(x => /live · travel · TOOL-WRITE/.test(x.textContent)); sel.value = o.value; sel.dispatchEvent(new Event('change')); })()");
      await new Promise((res) => setTimeout(res, 800));
    }
    await r.evaluate("document.querySelector('#replay-play').click()");
    await r.waitFor("document.querySelectorAll('#side-vulnerable .steps li.current').length === 1", 10_000);
    if (rm) {
      const pulse = await r.evaluate("getComputedStyle(document.querySelector('#side-vulnerable .pulse')).display");
      check("replay: reduced motion → no pulse animation, steps still advance", pulse === "none", `pulse display ${pulse}`);
    }
    await r.evaluate("document.querySelector('#replay-end').click()");
    await r.waitFor("document.querySelector('#side-vulnerable .steps li:last-child').classList.contains('current')", 20_000);
    const red = await r.evaluate("document.querySelectorAll('#side-vulnerable .node.red').length + ' red / hardened shield ' + document.querySelectorAll('#side-hardened .node.shielded').length + ' | ' + document.querySelector('#replay-meta').textContent");
    check(`replay (${label}): vulnerable run turns a node red, hardened run shows a shield`, /^[1-9]\d* red \/ hardened shield [1-9]/.test(red), red.slice(0, 160));
    const over = await r.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");
    check(`replay (${label}): no horizontal overflow`, over <= 1, `overflow ${over}px`);
    if (label === "desktop") {
      await r.elementShot("#replay", path.join(ROOT, "docs", "screens", "replay-desktop.png"), 1600);
      await r.waitFor("document.querySelectorAll('#evolve-v2 .evo-chart').length === 3", 15_000);
      await r.evaluate("document.querySelector('#evolve-v2 .pt').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
      const pick = await r.evaluate("document.querySelector('#pareto-pick').textContent + ' | ' + document.querySelector('#evolve-v2 .recorded, #evolve-v2 .error').textContent");
      check("evolution view: 3 charts; clicking a Pareto point shows its clauses", /seed \d+: .*security/.test(pick), pick.slice(0, 200));
      await r.elementShot("#evolve", path.join(ROOT, "docs", "screens", "evolve-v2-desktop.png"), 1800);
      await r.evaluate(`document.querySelector('#url').value = location.origin + '/demo/pizza/'; document.querySelector('#inspect-form').requestSubmit()`);
      await r.waitFor("document.querySelectorAll('#headlines li').length >= 1", 20_000);
      const hl = await r.evaluate("document.querySelectorAll('#headlines li.check').length + ' | rules collapsed: ' + !document.querySelector('#all-rules').open + ' | fixit before rules: ' + (document.querySelector('#fixit').compareDocumentPosition(document.querySelector('#all-rules')) === 4)");
      check("Trust Card: headline findings + Fix it above the collapsed rule table", /^[1-9] \| rules collapsed: true \| fixit before rules: true/.test(hl), hl);
      await r.elementShot("#card", path.join(ROOT, "docs", "screens", "trust-card-desktop.png"), 1400);
    }
    const rerr = r.problems.filter((x) => !/favicon|404/.test(x));
    check(`replay (${label}): no console errors`, rerr.length === 0, rerr.slice(0, 3).join(" | "));
    await r.close();
  }
} catch (e) {
  check("browser run", false, e.message);
} finally {
  await cdp.close(); await site.close(); await mirage.close(); for (const s of Object.values(fixtures)) await s.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} browser checks passed`);
process.exit(failed ? 1 : 0);
