#!/usr/bin/env node
// crucible — command-line inspector for open agentic websites (same engine as the website).
//
//   crucible check <url> [--json] [--md] [--min-score N] [--badge file.svg] [--out file] [--origin https://caller.example]
//   crucible rules                      list every rule (id, severity, section, title)
//   crucible probes                     run the deterministic runtime probes against the bundled runtime (no key)
//   crucible harden <url|file> -o out.network.json [--note note.md] [--pr pr.md]   insert Crucible's guardrail block
//
// Exit codes: 0 ok · 1 score below --min-score (or MUST-level failures with --strict) · 2 usage or fetch error.
import { writeFileSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inspect, DEFAULT_CALLER_ORIGIN } from "../core/inspect.js";
import { RULES, SPEC_VERSION } from "../core/spec_rules.js";
import { toMarkdown, toBadgeSvg } from "../core/score.js";

const HELP = `Crucible — test agentic websites before you trust them (${SPEC_VERSION})

Usage:
  crucible check <url> [options]   inspect a site base, a peer-network URL or a manifest URL
  crucible rules                   list the rules
  crucible probes                  run the runtime red-team probes (deterministic, no key)
  crucible harden <url|file> -o <out.network.json> [--note file.md] [--pr file.md]
                                   add the guardrail block (only instruction text changes; verified)

Options for check:
  --json              print the Trust Card as JSON (default: a short text summary)
  --md                print the Trust Card as Markdown
  --min-score <n>     exit 1 when the score is below n (default 0)
  --strict            exit 1 on any MUST-level failure
  --badge <file>      write an SVG badge
  --out <file>        also write the JSON Trust Card to a file
  --origin <origin>   the caller origin to test CORS for (default ${DEFAULT_CALLER_ORIGIN})
`;

export async function main(argv, { print = console.log, fetchImpl = globalThis.fetch } = {}) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "-h" || cmd === "--help") { print(HELP); return cmd ? 0 : 2; }
  if (cmd === "rules") {
    for (const r of RULES) print(`${r.id.padEnd(9)} ${r.severity.padEnd(4)} ${r.section.padEnd(18)} ${r.title}`);
    print(`\n${RULES.length} rules · ${SPEC_VERSION}`);
    return 0;
  }
  if (cmd === "probes") {
    const { runRuntimeProbes } = await import("./runtime_probes.mjs");
    return runRuntimeProbes(print);
  }
  if (cmd === "harden") return hardenCmd(rest, { print, fetchImpl });
  if (cmd !== "check") { print(`Unknown command "${cmd}".\n\n${HELP}`); return 2; }

  const o = { json: false, md: false, min: 0, strict: false, badge: null, out: null, origin: null, url: null };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--json") o.json = true;
    else if (a === "--md") o.md = true;
    else if (a === "--strict") o.strict = true;
    else if (a === "--min-score") o.min = Number(rest[++i]);
    else if (a === "--badge") o.badge = rest[++i];
    else if (a === "--out") o.out = rest[++i];
    else if (a === "--origin") o.origin = rest[++i];
    else if (!a.startsWith("--") && !o.url) o.url = a;
    else { print(`Unknown option ${a}`); return 2; }
  }
  if (!o.url) { print("check needs a URL.\n\n" + HELP); return 2; }
  if (Number.isNaN(o.min)) { print("--min-score needs a number."); return 2; }

  const card = await inspect(o.url, { fetch: fetchImpl, env: "node", callerOrigin: o.origin || undefined });
  if (o.out) writeFileSync(o.out, JSON.stringify(card, null, 2) + "\n");
  if (o.badge) writeFileSync(o.badge, toBadgeSvg(card));
  if (o.json) print(JSON.stringify(card, null, 2));
  else if (o.md) print(toMarkdown(card));
  else {
    if (card.error) print(`✗ Could not inspect ${o.url}: ${card.error}`);
    else {
      print(`Crucible ${card.grade} · ${card.score}/100 — ${card.brand || card.base}`);
      print(`${card.counts.pass} passed · ${card.counts.fail} failed · ${card.counts.warn} warnings · ${card.counts.info} notes · ${card.counts["n/a"]} n/a`);
      for (const c of card.checks.filter((x) => x.status === "fail" || x.status === "warn")) {
        print(`  ${c.status === "fail" ? "✗" : "!"} ${c.id} ${c.title}\n      ${c.evidence}\n      fix: ${c.fix}`);
      }
      print("Passing these checks means the site follows the published spec. It does not mean the site is safe.");
    }
  }
  if (card.error) return 2;
  if (card.score < o.min) { if (!o.json) print(`Score ${card.score} is below the minimum ${o.min}.`); return 1; }
  if (o.strict && card.counts.fail > 0) return 1;
  return 0;
}

/** crucible harden: from a site URL (resolved like check) or a local .network.json / .hocon file. */
async function hardenCmd(rest, { print, fetchImpl }) {
  const o = { src: null, out: null, note: null, pr: null };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "-o" || a === "--out") o.out = rest[++i];
    else if (a === "--note") o.note = rest[++i];
    else if (a === "--pr") o.pr = rest[++i];
    else if (!a.startsWith("-") && !o.src) o.src = a;
    else { print(`Unknown option ${a}`); return 2; }
  }
  if (!o.src || !o.out) { print("harden needs a source and -o <file>.\n\n" + HELP); return 2; }
  const { parseHocon } = await import("../core/upstream/hocon.js");
  const { harden, verifyHardening, patchNote, prDescription, defaultBlock } = await import("../core/harden.js");
  let text; let name = o.src;
  if (/^https?:\/\//.test(o.src)) {
    const card = await inspect(o.src, { fetch: fetchImpl, env: "node" });
    if (card.error) { print(`✗ ${card.error}`); return 2; }
    const net = card.networks.find((n) => n.url) || null;
    if (!net) { print("✗ the site publishes no readable network file"); return 2; }
    const r = await fetchImpl(net.url); text = await r.text(); name = net.name;
  } else text = readFileSync(o.src, "utf8");
  let network;
  try { network = parseHocon(text); } catch (e) { print(`✗ could not parse ${o.src}: ${e.message}`); return 2; }
  const { network: hardened, changed } = harden(network);
  const verification = verifyHardening(network, hardened);
  if (!verification.ok) { print(`✗ verification failed: ${verification.problems.join("; ")}`); return 1; }
  writeFileSync(o.out, JSON.stringify(hardened, null, 2) + "\n");
  const args = { networkName: name, changed, block: defaultBlock(), verification };
  if (o.note) writeFileSync(o.note, patchNote(args) + "\n");
  if (o.pr) writeFileSync(o.pr, prDescription(args) + "\n");
  print(`✓ wrote ${o.out}: guardrail block added to ${changed.length} agent(s) (${changed.join(", ")}); only instruction text changed.`);
  return 0;
}

// Run only when started as a script (also through npm's bin symlink), not when a test imports main().
let isMain = false;
try { isMain = !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { isMain = false; }
if (isMain) process.exitCode = await main(process.argv.slice(2));
