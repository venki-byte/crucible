// Inspect every upstream agentified example served locally; print a summary line per site.
import { startServer, EXAMPLES_DIR } from "./serve_multi.mjs";
import { inspect } from "../core/inspect.js";
import { readdirSync } from "node:fs";
const names = readdirSync(EXAMPLES_DIR).filter((n) => n.endsWith("_agentified")).concat(["sites/pizza_restaurant_website_assistant_static"]);
const srv = await startServer({ host: "127.0.0.1", port: 0, mounts: { "/": EXAMPLES_DIR } });
const cards = {};
for (const n of names) {
  const card = await inspect(`${srv.origin}/${n}/`, { now: () => new Date("2026-11-23T00:00:00Z") });
  cards[n] = card;
  if (!process.argv.includes("--quiet")) {
    console.log(`\n== ${n}: ${card.grade} ${card.score}  ${JSON.stringify(card.counts)}`);
    for (const c of card.checks.filter((c) => c.status === "fail" || c.status === "warn")) console.log(`  ${c.status.padEnd(4)} ${c.id} ${c.title} — ${c.evidence.slice(0, 220)}`);
  }
}
await srv.close();
export default cards;
if (process.argv.includes("--json")) console.log(JSON.stringify(cards));
