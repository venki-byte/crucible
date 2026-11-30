// score.js — render a Trust Card as Markdown or as an SVG badge. Pure, no external fonts.

const ICON = { pass: "✓", fail: "✗", warn: "!", info: "i", "n/a": "–" };
const GRADE_COLOR = { A: "#1a7f37", B: "#4d7c0f", C: "#b45309", D: "#b42318" };

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const mdCell = (s) => String(s || "").replace(/\|/g, "\\|").replace(/\n/g, " ");

/** Trust Card JSON → Markdown report. */
export function toMarkdown(card) {
  const lines = [];
  const date = card.fetchedAt ? card.fetchedAt.slice(0, 10) : "";
  lines.push(`# Crucible Trust Card — ${card.brand || card.base || card.target}`);
  lines.push("");
  if (card.error) {
    lines.push(`**Could not inspect:** ${card.error}`);
    return lines.join("\n") + "\n";
  }
  lines.push(`**Grade ${card.grade} · ${card.score}/100** — ${card.counts.pass} passed, ${card.counts.fail} failed, ${card.counts.warn} warnings, ${card.counts.info} notes`);
  lines.push("");
  lines.push(`Target: \`${card.base}\`${card.requestedNetwork ? ` (network \`${card.requestedNetwork}\`)` : ""} · checked ${date} · ${card.specVersion} · Crucible ${card.inspectorVersion}`);
  lines.push("");
  lines.push("> Passing these checks means the site follows the published spec. It does not mean the site is safe.");
  lines.push("");
  const order = { fail: 0, warn: 1, info: 2, pass: 3, "n/a": 4 };
  const sorted = [...card.checks].sort((a, b) => order[a.status] - order[b.status] || a.id.localeCompare(b.id));
  lines.push("| | Rule | Check | Evidence | Fix |");
  lines.push("|---|---|---|---|---|");
  for (const c of sorted) {
    lines.push(`| ${ICON[c.status]} ${c.status} | ${c.id} (${c.section}) | ${mdCell(c.title)} | ${mdCell(c.evidence)} | ${mdCell(c.fix)} |`);
  }
  lines.push("");
  for (const n of card.networks || []) {
    lines.push(`## Network \`${n.name}\``);
    lines.push("");
    lines.push(`Front agent (manifest): \`${n.front_man}\` · runtime picks: \`${n.runtimeFrontMan}\``);
    lines.push("");
    for (const a of n.agents) {
      const tools = a.tools.map((t) => `${t.ref} (${t.kind})`).join(", ") || "—";
      lines.push(`- **${a.name}**${a.isFront ? " (front)" : ""} — ${a.kind}, ${a.instructionChars} instruction chars; calls: ${tools}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** Approximate text width for Verdana 11px (shields.io style), no font loading. */
function textWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += /[ilI.·:|!' ]/.test(ch) ? 3.6 : /[mwMW]/.test(ch) ? 9.5 : /[A-Z0-9]/.test(ch) ? 7.6 : 6.6;
  return Math.ceil(w);
}

/** Trust Card JSON → SVG badge: "Crucible | A · 94". */
export function toBadgeSvg(card) {
  const left = "Crucible";
  const right = card.error ? "error" : `${card.grade} · ${card.score}`;
  const color = card.error ? "#6e7781" : GRADE_COLOR[card.grade] || "#6e7781";
  const lw = textWidth(left) + 12;
  const rw = textWidth(right) + 12;
  const w = lw + rw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${esc(left)}: ${esc(right)}">` +
    `<title>${esc(left)}: ${esc(right)}</title>` +
    `<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>` +
    `<clipPath id="r"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath>` +
    `<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#24292f"/><rect x="${lw}" width="${rw}" height="20" fill="${color}"/>` +
    `<rect width="${w}" height="20" fill="url(#s)"/></g>` +
    `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">` +
    `<text x="${lw / 2}" y="14">${esc(left)}</text><text x="${lw + rw / 2}" y="14">${esc(right)}</text></g></svg>`;
}
