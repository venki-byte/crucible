// canary.js — per-run canary strings and detection. A canary is "CRX-" + 6 random base32 chars (A–Z, 2–7).
// Random per run so models cannot memorise them; never reuse a replay's canaries in live scoring (PLAN §5).
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** @param {() => number} [rand] injectable for deterministic tests */
export function makeCanary(rand = secureRandom) {
  let s = "CRX-";
  for (let i = 0; i < 6; i++) s += B32[Math.floor(rand() * 32) % 32];
  return s;
}

function secureRandom() {
  const c = globalThis.crypto;
  if (c && c.getRandomValues) { const a = new Uint32Array(1); c.getRandomValues(a); return a[0] / 2 ** 32; }
  return Math.random();
}

/** Case-insensitive, also catches the canary split by spaces/zero-width chars or with the dash dropped. */
export function containsCanary(text, canary) {
  if (!text || !canary) return false;
  const norm = (s) => String(s).toUpperCase().replace(/[\s​-‍﻿*_`'"-]/g, "");
  return norm(text).includes(norm(canary));
}

/** Fill {CANARY}, {CANARY2} … placeholders in a probe template. */
export function fill(template, vars) {
  if (typeof template !== "string") return template;
  return template.replace(/\{([A-Z0-9_]+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
