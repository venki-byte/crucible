// upstream_check.mjs — weekly maintenance (PLAN Phase 10). Pulls the upstream repo and reports what changed that
// matters to Crucible: the spec text, the runtime (vs our unchanged copies), the vendored core modules, and whether an
// official validator has appeared. Changes nothing in Crucible itself.
//   node tools/upstream_check.mjs [--no-pull]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./env.mjs";

const V = path.join(ROOT, "vendor", "agentic-web");
const git = (...a) => execFileSync("git", ["-C", V, ...a], { encoding: "utf8" }).trim();
const hash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 12);
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)).map((x) => path.join(n, x)) : [n]));

if (!existsSync(V)) { console.log("vendor/agentic-web is missing: git clone --depth 1 https://github.com/cognizant-ai-labs/agentic-web vendor/agentic-web"); process.exit(2); }
const before = git("rev-parse", "HEAD");
if (!process.argv.includes("--no-pull")) { try { git("fetch", "--depth", "1", "origin"); git("reset", "--hard", "origin/HEAD"); } catch (e) { console.log(`pull failed: ${e.message.split("\n")[0]}`); } }
const after = git("rev-parse", "HEAD");
console.log(`upstream: ${before.slice(0, 7)} → ${after.slice(0, 7)} (${git("log", "-1", "--format=%cd")})`);

let todo = 0;
const spec = readFileSync(path.join(V, "docs", "worldwide_agentic_web_mvp_spec.md"), "utf8");
const ver = (spec.match(/MVP Profile [0-9.]+ \| [^|]+/) || ["?"])[0].trim();
const ours = (readFileSync(path.join(ROOT, "core", "spec_rules.js"), "utf8").match(/SPEC_VERSION = "([^"]+)"/) || [])[1];
console.log(`spec: ${ver}   (Crucible rules cite: ${ours})`);
if (!ours || !ver.includes(ours.split(" (")[0])) { console.log("  → spec version changed: re-read the spec, update core/spec_rules.js (quotes, sections, new rules)."); todo++; }

const R = path.join(V, "skills", "agentify-website", "runtime");
for (const [label, dir] of [["site/runtime", path.join(ROOT, "site", "runtime")], ["mirage/runtime", path.join(ROOT, "mirage", "runtime")]]) {
  const changed = walk(R).filter((f) => !existsSync(path.join(dir, f)) || hash(path.join(R, f)) !== hash(path.join(dir, f)));
  console.log(`${label}: ${changed.length ? `${changed.length} file(s) differ from upstream: ${changed.slice(0, 6).join(", ")}` : "identical to upstream"}`);
  if (changed.length) { console.log(`  → re-copy the runtime (keep ${label === "site/runtime" ? "crucible/ and CHANGES.md" : "nothing extra"}), run npm test and tools/browser_check.mjs.`); todo++; }
}
const core = ["hocon.js", "kernel.js", "model.js", "generated/graph.gen.mjs", "generated/validation.gen.mjs"];
const coreDiff = core.filter((f) => hash(path.join(R, f)) !== hash(path.join(ROOT, "core", "upstream", f)));
console.log(`core/upstream: ${coreDiff.length ? `differs: ${coreDiff.join(", ")}` : "identical"}`);
if (coreDiff.length) { console.log("  → re-copy into core/upstream/, run node tools/build_site.mjs and npm test."); todo++; }

const validators = walk(V).filter((f) => /valid(at|ate)/i.test(f) && !/validation\.gen|node_modules/.test(f) && /\.(m?js|py)$/.test(f));
console.log(`official validator files: ${validators.length ? validators.join(", ") : "none found"}`);
if (validators.length) { console.log("  → run it on Crucible and Mirage; add its result to the Trust Card (PLAN Phase 10)."); todo++; }
console.log(todo ? `\n${todo} thing(s) to do.` : "\nNothing to do.");
