// Node ESM loader hooks: serve imports of https://<test-host>/<path> from a local folder, so the unchanged
// runtime can `import()` a site's action module exactly as a browser would. Test-only.
import { readFile } from "node:fs/promises";
import path from "node:path";
let HOSTS = {};
export async function initialize(data) { HOSTS = { ...HOSTS, ...(data && data.hosts) }; }
const hostFor = (url) => Object.keys(HOSTS).find((h) => url === h || url.startsWith(h + "/"));
export async function resolve(specifier, context, next) {
  let url;
  try { url = new URL(specifier, context.parentURL).href; } catch { return next(specifier, context); }
  if (hostFor(url)) return { url, shortCircuit: true, format: "module" };
  return next(specifier, context);
}
export async function load(url, context, next) {
  const host = hostFor(url);
  if (!host) return next(url, context);
  const rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, "");
  const source = await readFile(path.join(HOSTS[host], rel), "utf8");
  return { format: "module", source, shortCircuit: true };
}
