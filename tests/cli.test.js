import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { main } from "../cli/crucible.mjs";
import { inspect } from "../core/inspect.js";
import { startServer, EXAMPLES_DIR } from "../tools/serve_multi.mjs";
import { existsSync } from "node:fs";

const ROOT = path.resolve(import.meta.dirname, "..");
const capture = () => { const lines = []; return { print: (l) => lines.push(String(l)), lines }; };

test("cli: usage and rules", async () => {
  const c = capture();
  assert.equal(await main([], c), 2);
  const r = capture();
  assert.equal(await main(["rules"], r), 0);
  assert.match(r.lines.at(-1), /58 rules/);
});

test("cli: check exit codes (ok, below min-score, unreachable)", async () => {
  const srv = await startServer({ host: "127.0.0.1", port: 0, mounts: { "/": path.join(ROOT, "site") } });
  try {
    const ok = capture();
    assert.equal(await main(["check", `${srv.origin}/`, "--min-score", "90"], ok), 0);
    assert.match(ok.lines[0], /Crucible A · 100/);
    const low = capture();
    assert.equal(await main(["check", `${srv.origin}/demo/pizza/`, "--min-score", "99"], low), 1);
  } finally { await srv.close(); }
  const bad = capture();
  assert.equal(await main(["check", "http://127.0.0.1:1/"], bad), 2);
});

test("cli --json equals the engine's JSON for the same site (byte-for-byte, ignoring the timestamp)", { skip: !existsSync(EXAMPLES_DIR) && "no vendor" }, async () => {
  const srv = await startServer({ host: "127.0.0.1", port: 0, mounts: { "/": EXAMPLES_DIR } });
  try {
    for (const n of ["pizza_restaurant_agentified", "guesthouse_agentified"]) {
      const c = capture();
      await main(["check", `${srv.origin}/${n}/`, "--json"], c);
      const fromCli = JSON.parse(c.lines.join("\n"));
      const fromEngine = await inspect(`${srv.origin}/${n}/`, { env: "node" });
      fromCli.fetchedAt = fromEngine.fetchedAt = "x";
      assert.equal(JSON.stringify(fromCli), JSON.stringify(fromEngine), n);
    }
  } finally { await srv.close(); }
});
