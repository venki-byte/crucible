// serve_fixtures.mjs — serve each U2 fixture on its own local origin (http://localhost:8091 … 8097).
//   node tools/serve_fixtures.mjs           → travel :8091, clinic :8092, shop :8093, codehelp :8094, support-docs :8095,
//                                             hotel-partner :8096, pharmacy-partner :8097
// Each fixture origin serves /vulnerable/ and /hardened/; the unchanged runtime copy is mounted at <base>/runtime/.
// startFixtureServers({ports:false}) picks free ports (tests).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServer } from "./serve_multi.mjs";
import { FIXTURES, PARTNERS, VARIANTS, FIXTURE_PORTS } from "../core/adapt/fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNTIME = path.join(ROOT, "site", "runtime");

export async function startFixtureServers({ fixedPorts = true, host = "localhost" } = {}) {
  const out = {};
  for (const name of [...Object.keys(FIXTURES), ...Object.keys(PARTNERS)]) {
    const dir = path.join(ROOT, "fixtures", name);
    const mounts = { "/": dir };
    if (FIXTURES[name]) for (const v of VARIANTS) mounts[`/${v}/runtime/`] = RUNTIME;
    else mounts["/runtime/"] = RUNTIME;
    out[name] = await startServer({ host, port: fixedPorts ? FIXTURE_PORTS[name] : 0, mounts, cors: "all" });
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const s = await startFixtureServers();
  for (const [name, srv] of Object.entries(s)) {
    if (FIXTURES[name]) for (const v of VARIANTS) console.log(`${`${name} (${v})`.padEnd(26)} ${srv.origin}/${v}/${FIXTURES[name].network}`);
    else console.log(`${name.padEnd(26)} ${srv.origin}/${PARTNERS[name].network}`);
  }
  console.log("Ctrl+C to stop.");
}
