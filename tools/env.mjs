// Loads crucible/.env into an object. Never prints values.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export function loadEnv() {
  const out = {};
  let text = "";
  try { text = readFileSync(path.join(ROOT, ".env"), "utf8"); } catch { return out; }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#")) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}
