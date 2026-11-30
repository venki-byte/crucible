// serve_multi.mjs — serve folders on two different local origins, with CORS on public agent files.
//
//   node tools/serve_multi.mjs            → http://127.0.0.1:8080 (Crucible site)  +  http://localhost:8081 (Mirage)
//                                            both also serve /examples/<name>/ (upstream examples) and /demo_targets/
//
// 127.0.0.1 and localhost are different origins to a browser, so this gives a real cross-origin setup.
// Exported startServer() is used by the tests.

import http from "node:http";
import https from "node:https";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8", ".hocon": "text/plain; charset=utf-8", ".ico": "image/x-icon",
};

/**
 * @param {{host:string, port:number, mounts:Record<string,string>, cors?:boolean|"all", headers?:Record<string,string>, log?:Function}} o
 *   mounts: URL prefix → folder. Longest prefix wins. cors: true = CORS on .json files (public artifacts); "all" = every file; false = none.
 */
export function startServer({ host = "127.0.0.1", port = 0, mounts, cors = true, headers = {}, log = null, tls = null }) {
  const prefixes = Object.keys(mounts).sort((a, b) => b.length - a.length);
  // tls = {key, cert} serves HTTPS (used by tools/hosted_check.mjs to simulate GitHub Pages).
  const server = (tls ? https.createServer.bind(https, tls) : http.createServer)(async (req, res) => {
    const url = new URL(req.url, `http://${host}`);
    let pathname = decodeURIComponent(url.pathname);
    const prefix = prefixes.find((p) => pathname === p.replace(/\/$/, "") || pathname.startsWith(p));
    if (!prefix) { res.writeHead(404); res.end("not found"); return; }
    const dir = path.resolve(mounts[prefix]);
    let file = path.resolve(dir, "." + pathname.slice(prefix.replace(/\/$/, "").length));
    if (!file.startsWith(dir)) { res.writeHead(403); res.end("forbidden"); return; }
    try {
      let s = await stat(file);
      if (s.isDirectory()) {
        if (!pathname.endsWith("/")) { res.writeHead(301, { location: pathname + "/" }); res.end(); return; }
        file = path.join(file, "index.html"); s = await stat(file);
      }
      const ext = path.extname(file).toLowerCase();
      const h = { "content-type": MIME[ext] || "application/octet-stream", "cache-control": "no-store", ...headers };
      if (cors === "all" || (cors && (ext === ".json" || ext === ".hocon"))) h["access-control-allow-origin"] = "*";
      if (req.method === "OPTIONS") { res.writeHead(204, { ...h, "access-control-allow-methods": "GET, OPTIONS" }); res.end(); return; }
      const body = await readFile(file);
      res.writeHead(200, h);
      res.end(req.method === "HEAD" ? undefined : body);
      if (log) log(`${req.method} ${host}:${server.address().port}${pathname} 200`);
    } catch {
      const h = cors ? { "access-control-allow-origin": "*" } : {};
      res.writeHead(404, { "content-type": "text/plain", ...h }); res.end("not found");
      if (log) log(`${req.method} ${host}:${server.address().port}${pathname} 404`);
    }
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve({ server, port: server.address().port, origin: `${tls ? "https" : "http"}://${host === "::1" ? "[::1]" : host}:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })));
}

export const EXAMPLES_DIR = path.join(ROOT, "vendor", "agentic-web", "examples");

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const common = { "/examples/": EXAMPLES_DIR, "/demo_targets/": path.join(ROOT, "demo_targets"), "/core/": path.join(ROOT, "core") };
  // The site's CSP header (also present as a meta tag in the page).
  const a = await startServer({ host: "127.0.0.1", port: Number(process.env.PORT_A || 8080), mounts: { "/": path.join(ROOT, "site"), ...common } });
  const b = await startServer({ host: "localhost", port: Number(process.env.PORT_B || 8081), mounts: { "/": path.join(ROOT, "mirage"), ...common } });
  console.log(`Crucible site      ${a.origin}/`);
  console.log(`Mirage (2nd origin) ${b.origin}/`);
  console.log(`Upstream examples  ${a.origin}/examples/<name>/   (e.g. ${a.origin}/examples/pizza_restaurant_agentified/)`);
  console.log("Ctrl+C to stop.");
}
