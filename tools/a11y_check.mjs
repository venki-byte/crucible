// a11y_check.mjs — accessibility audit with axe-core (WCAG 2.1 A/AA rules) in headless Chrome, light and dark mode.
// Needs: npm install --no-save axe-core@4.10.2   (dev-only; not shipped)
import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { startServer, EXAMPLES_DIR } from "./serve_multi.mjs";
import { launch, openPage } from "./cdp.mjs";
import { ROOT } from "./env.mjs";

const AXE = path.join(ROOT, "node_modules", "axe-core", "axe.min.js");
if (!existsSync(AXE)) { console.log("axe-core missing: npm install --no-save axe-core@4.10.2"); process.exit(2); }
const axeSrc = readFileSync(AXE, "utf8");
const site = await startServer({ host: "127.0.0.1", port: 8080, mounts: { "/": path.join(ROOT, "site"), "/examples/": EXAMPLES_DIR } });
const mirage = await startServer({ host: "localhost", port: 8081, mounts: { "/": path.join(ROOT, "mirage") } });
const cdp = await launch();
let total = 0;
const PAGES = [
  { name: "home + Trust Card", url: `${site.origin}/?url=${encodeURIComponent(site.origin + "/demo/pizza/")}`, ready: "!document.querySelector('#card').hidden",
    prep: "document.querySelector('[data-filter=all]').click(); document.querySelector('#replay-redteam').click(); document.querySelector('#replay-chat').click(); document.querySelector('.netview').open = true; document.querySelector('#all-rules').open = true; document.querySelector('#adaptive').open = true; document.querySelector('#replay-end') && document.querySelector('#replay-end').click();" },
  { name: "proof page (after run)", url: `${site.origin}/proof.html?auto`, ready: "document.body.dataset.proofDone !== undefined", prep: "" },
  { name: "Mirage", url: `${mirage.origin}/`, ready: "true", prep: "" },
];
try {
  for (const scheme of ["light", "dark"]) {
    for (const pg of PAGES) {
      const p = await openPage(cdp, { width: 1280, height: 800 });
      await p.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      await p.goto(pg.url);
      await p.waitFor(pg.ready, 60_000);
      if (pg.prep) { await p.evaluate(pg.prep); await new Promise((r) => setTimeout(r, 1500)); }
      await p.evaluate(axeSrc);
      const res = await p.evaluate(`axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }).then(r => r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, targets: v.nodes.slice(0, 4).map(n => n.target.join(" ") + (n.any[0] && n.any[0].data && n.any[0].data.contrastRatio ? " (contrast " + n.any[0].data.contrastRatio + ")" : "")) })))`);
      total += res.length;
      console.log(`${res.length ? "FAIL" : "PASS"} [${scheme}] ${pg.name}: ${res.length} violation types`);
      for (const v of res) console.log(`   ${v.impact} ${v.id} ×${v.n} — ${v.help}\n      ${v.targets.join("\n      ")}`);
      await p.close();
    }
  }
} finally { await cdp.close(); await site.close(); await mirage.close(); }
console.log(`\n${total ? `${total} violation types found` : "No axe violations (WCAG 2.1 A/AA rules)"}`);
process.exit(total ? 1 : 0);
