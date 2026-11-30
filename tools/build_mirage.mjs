// Builds Mirage's network with the official agentic-web builder.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./env.mjs";
const B = path.join(ROOT, "vendor", "agentic-web", "skills", "agentify-website", "scripts", "build_network.mjs");
writeFileSync(path.join(ROOT, "mirage", "links.json"), JSON.stringify({ version: 1, networks: { mirage_travel: {} } }, null, 2) + "\n");
try {
  console.log(execFileSync(process.execPath, [B, path.join(ROOT, "mirage", "mirage_travel.hocon"), "--manifest", path.join(ROOT, "mirage", "agent-manifest.json")], { encoding: "utf8" }).trim());
} catch (e) { console.error(e.stdout, e.stderr); process.exit(1); }
