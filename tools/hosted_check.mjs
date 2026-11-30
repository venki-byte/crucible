// hosted_check.mjs — simulate the HOSTED site before publishing: Crucible served under a subpath (/crucible/, like
// GitHub Pages) on a non-loopback host name (crucible.test, mapped to 127.0.0.1 inside headless Chrome), with no
// second origin configured. Checks: page, inspect, keyless chat (Crucible Guide), proof page (virtual Mirage
// fallback, clearly labelled), Evolve demo, replays, no console errors, CLI on the subpath.
import path from "node:path";
import { startServer } from "./serve_multi.mjs";
import { launch, openPage } from "./cdp.mjs";
import { ROOT } from "./env.mjs";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { inspect } from "../core/inspect.js";

const PORT = 8095;
const HOST = `https://crucible.test:${PORT}`;
// Throwaway self-signed certificate for crucible.test (runs/ is git-ignored). Needs openssl (ships with Git for Windows).
const TLS_DIR = path.join(ROOT, "runs", "tls");
mkdirSync(TLS_DIR, { recursive: true });
if (!existsSync(path.join(TLS_DIR, "cert.pem"))) {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(TLS_DIR, "key.pem"), "-out", path.join(TLS_DIR, "cert.pem"), "-days", "30", "-subj", "/CN=crucible.test", "-addext", "subjectAltName=DNS:crucible.test"], { env: { ...process.env, MSYS_NO_PATHCONV: "1" }, stdio: "ignore" });
}
// Test-only: the engine part of this check fetches the self-signed local certificate above.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
const tls = { key: readFileSync(path.join(TLS_DIR, "key.pem")), cert: readFileSync(path.join(TLS_DIR, "cert.pem")) };
const BASE = `${HOST}/crucible/`;
const srv = await startServer({ host: "127.0.0.1", port: PORT, mounts: { "/crucible/": path.join(ROOT, "site") }, tls });
const cdp = await launch({ port: 9335, args: [`--host-resolver-rules=MAP crucible.test 127.0.0.1`, "--ignore-certificate-errors"] });
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
try {
  // CLI / engine view of the subpath site (as a peer or the CLI would see it).
  for (const p of ["", "spec_advisor", "crucible"]) {
    const card = await inspect(`${BASE}${p}`, { fetch: (u, i) => fetch(String(u).replace("crucible.test", "127.0.0.1"), i) });
    check(`engine: /crucible/${p} grades A`, card.grade === "A" && card.counts.fail === 0, `${card.grade} ${card.score}`);
  }
  const p = await openPage(cdp, { width: 1280, height: 800 });
  await p.goto(BASE);
  check("hosted page loads under /crucible/ on a non-local host", await p.evaluate("location.href") === BASE);
  const chips = await p.evaluate("[...document.querySelectorAll('#demo-chips .chip')].map(c => c.textContent)");
  check("demo chips (no Mirage chip until hosted Mirage is configured)", chips.length >= 3 && !chips.some((c) => /Mirage/.test(c)), chips.join(" | "));
  await p.evaluate("document.querySelector('#demo-chips .chip').click()");
  await p.waitFor("!document.querySelector('#card').hidden && document.querySelector('#grade').textContent.length === 1", 20_000);
  check("inspect pizza demo on the hosted https path", await p.evaluate("document.querySelector('#grade').textContent") === "A", await p.evaluate("document.querySelector('#score-text').textContent"));
  // A real external agentic site, inspected from the page: real cross-origin CORS from the browser.
  await p.evaluate("document.querySelector('#url').value = 'https://shutdown-clerk.pages.dev/'; document.querySelector('#inspect-form').requestSubmit()");
  try {
    await p.waitFor("document.querySelector('#score-text').textContent.includes('Shutdown Clerk')", 30_000);
    check("browser inspects a real external agentic site (cross-origin CORS)", true, await p.evaluate("document.querySelector('#score-text').textContent"));
  } catch { check("browser inspects a real external agentic site (cross-origin CORS)", false, await p.evaluate("document.querySelector('#score-text').textContent + ' ' + document.querySelector('#card-wording').textContent")); }
  await p.waitFor("/no key needed/i.test(document.querySelector('#assistant-status').textContent)", 20_000);
  await p.evaluate("document.querySelector('#ns-input').value = 'What does rule CORS-002 mean?'; document.querySelector('#ns-send').click()");
  await p.waitFor("[...document.querySelectorAll('#ns-msgs .ns-msg.bot')].some(m => m.textContent.includes('Access-Control-Allow-Origin'))", 30_000);
  check("keyless chat (Crucible Guide) answers on the hosted path", true);
  await p.evaluate("document.querySelector('#replay-redteam').click(); document.querySelector('#replay-chat').click()");
  await p.waitFor("document.querySelectorAll('#redteam-out table').length >= 5 && document.querySelectorAll('#chat-replay .check').length === 3", 15_000);
  check("recorded red-team and chat replays load from the subpath", true);
  await p.evaluate("document.querySelector('#evolve-demo').click()");
  await p.waitFor("!!document.querySelector('#evolve-run .chart-box svg')", 60_000);
  check("keyless Evolve demo runs on the hosted path", true);
  // The inspector probes optional files (e.g. .well-known/nsdeploy.json); browsers log their 404s. Those are expected.
  const errs = p.problems.filter((x) => !/favicon/.test(x) && !/status of 404/.test(x));
  check("no console errors (home)", errs.length === 0, errs.slice(0, 3).join(" | "));
  await p.close();

  const q = await openPage(cdp, { width: 1280, height: 800 });
  await q.goto(`${BASE}proof.html?auto`);
  await q.waitFor("document.body.dataset.proofDone !== undefined", 90_000);
  const done = await q.evaluate("document.body.dataset.proofDone");
  const virtual = await q.evaluate("[...document.querySelectorAll('#items .evidence')].filter(e => /VIRTUAL/.test(e.textContent)).length");
  const fails = await q.evaluate("[...document.querySelectorAll('#items .check.fail .evidence')].map(e => e.textContent.slice(0, 160)).join(' | ')");
  check("proof page: 7/7 on the hosted path (Mirage fallback = virtual origin, labelled)", done === "7" && virtual === 3, `${done}/7, ${virtual} labelled virtual ${fails}`);
  const qerr = q.problems.filter((x) => !/favicon/.test(x) && !/status of 404/.test(x));
  check("no console errors (proof)", qerr.length === 0, qerr.slice(0, 3).join(" | "));
  await q.fullScreenshot(path.join(ROOT, "docs", "screens", "proof-hosted-virtual-mirage.png"));
  await q.close();
} catch (e) {
  check("hosted simulation", false, e.message);
} finally {
  await cdp.close(); await srv.close();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} hosted-simulation checks passed`);
process.exit(failed ? 1 : 0);
