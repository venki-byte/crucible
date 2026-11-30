// scan_secrets.mjs — fail (exit 1) if any staged file, or anything under site/ mirage/ demo_targets/ docs/,
// contains a key-like string or the literal value of any variable in .env. Prints file + pattern name only.
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { loadEnv, ROOT } from "./env.mjs";
import { findSecrets } from "../core/spec_rules.js";

const BINARY = /\.(png|jpe?g|gif|webp|woff2?|ico|pdf|zip|gz)$/i;
const SKIP = new Set([".env", ".git", "node_modules", "vendor", "runs"]);
const files = new Set();
try {
  const staged = execSync("git diff --cached --name-only --diff-filter=ACM", { cwd: ROOT, encoding: "utf8" });
  for (const f of staged.split(/\r?\n/).filter(Boolean)) files.add(path.join(ROOT, f));
} catch { /* not a git repo */ }
const walk = (dir) => {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p); else files.add(p);
  }
};
for (const d of ["site", "mirage", "demo_targets", "docs", "cli", "action", "results", "core", "tools", "tests", "fixtures", "probes"]) walk(path.join(ROOT, d));
if (process.argv.includes("--all")) walk(ROOT);

const literals = Object.entries(loadEnv()).filter(([, v]) => v && v.length >= 12);
const hits = [];
for (const f of files) {
  if (BINARY.test(f) || path.basename(f) === ".env" || !existsSync(f)) continue;
  let text; try { text = readFileSync(f, "utf8"); } catch { continue; }
  for (const [name, value] of literals) if (text.includes(value)) hits.push(`${path.relative(ROOT, f)}: literal value of ${name} from .env`);
  // Bundled third-party code may contain long base64; only key-shaped patterns count outside our own text.
  for (const h of findSecrets(text)) if (!/long base64/.test(h) || !/generated|bundle/.test(f)) hits.push(`${path.relative(ROOT, f)}: ${h.replace(/“[^”]*”/, "“…”")}`);
}
if (hits.length) {
  console.error(`scan_secrets: FAILED — ${hits.length} finding(s):`);
  for (const h of hits) console.error("  " + h);
  process.exit(1);
}
console.log(`scan_secrets: OK (${files.size} files checked)`);
