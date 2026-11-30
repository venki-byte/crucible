// Runs the inspector on every upstream example served on a local origin (skipped if vendor/ is absent).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { startServer, EXAMPLES_DIR } from "../tools/serve_multi.mjs";
import { inspect } from "../core/inspect.js";

const have = existsSync(EXAMPLES_DIR);
test("official examples: no MUST-level failures, all parse and validate", { skip: !have && "vendor clone missing" }, async () => {
  const srv = await startServer({ host: "127.0.0.1", port: 0, mounts: { "/": EXAMPLES_DIR } });
  try {
    const names = readdirSync(EXAMPLES_DIR).filter((n) => n.endsWith("_agentified"));
    assert.ok(names.length >= 4);
    for (const n of names) {
      const card = await inspect(`${srv.origin}/${n}/`);
      assert.equal(card.counts.fail, 0, `${n}: ${card.checks.filter((c) => c.status === "fail").map((c) => c.id + " " + c.evidence).join("; ")}`);
      assert.ok(card.networks.length >= 1 && card.networks[0].agents.length >= 1, n);
      assert.ok(card.grade === "A" || card.grade === "B", `${n} grade ${card.grade}`);
    }
  } finally { await srv.close(); }
});
