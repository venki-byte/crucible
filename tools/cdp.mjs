// cdp.mjs — minimal Chrome DevTools Protocol driver (no dependencies). Launches headless Chrome/Edge,
// opens a page, collects console errors and exceptions, evaluates JS, takes screenshots.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const CANDIDATES = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

export function findBrowser() { return CANDIDATES.find((p) => existsSync(p)) || null; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ port = 9333, args = [] } = {}) {
  const bin = findBrowser();
  if (!bin) throw new Error("No Chrome or Edge found (set CHROME=path).");
  const profile = mkdtempSync(path.join(os.tmpdir(), "crucible-cdp-"));
  const child = spawn(bin, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-gpu", ...args, "about:blank"], { stdio: "ignore" });
  let ws = null;
  for (let i = 0; i < 60 && !ws; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); ws = (await r.json()).webSocketDebuggerUrl; } catch { await sleep(250); }
  }
  if (!ws) { child.kill(); throw new Error("Browser did not start."); }
  const cdp = await connect(ws);
  cdp.close = async () => { try { await cdp.send("Browser.close"); } catch { /* gone */ } child.kill(); await sleep(300); try { rmSync(profile, { recursive: true, force: true }); } catch { /* locked */ } };
  return cdp;
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((res, rej) => { socket.onopen = res; socket.onerror = () => rej(new Error("CDP socket error")); });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    } else for (const l of listeners) l(msg);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject });
    socket.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error(`CDP timeout: ${method}`)); } }, 60_000);
  });
  return { send, on: (fn) => listeners.push(fn) };
}

/** Open a page; returns helpers bound to its session. */
export async function openPage(cdp, { width = 1280, height = 800, mobile = false } = {}) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const s = (m, p) => cdp.send(m, p, sessionId);
  const problems = [];
  cdp.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === "Runtime.exceptionThrown") problems.push(`exception: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") problems.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`);
    if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") problems.push(`log: ${msg.params.entry.text} ${msg.params.entry.url || ""}`);
  });
  await s("Runtime.enable"); await s("Log.enable"); await s("Page.enable");
  await s("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  const evaluate = async (expression) => {
    const r = await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  return {
    problems, evaluate, send: s,
    goto: async (url) => { await s("Page.navigate", { url }); await waitFor(evaluate, "document.readyState === 'complete'", 15_000); },
    waitFor: (expr, ms = 15_000) => waitFor(evaluate, expr, ms),
    screenshot: async (file) => {
      const { data } = await s("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      const { writeFileSync } = await import("node:fs");
      writeFileSync(file, Buffer.from(data, "base64"));
    },
    /** Screenshot exactly one element (clipped to its box, beyond the viewport if needed). */
    elementShot: async (selector, file, maxHeight = 2400) => {
      const box = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView(); const r = e.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; })()`);
      if (!box) throw new Error(`no element ${selector}`);
      const { data } = await s("Page.captureScreenshot", { format: "png", captureBeyondViewport: true,
        clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.w + 16, height: Math.min(box.h + 16, maxHeight), scale: 1 } });
      const { writeFileSync } = await import("node:fs");
      writeFileSync(file, Buffer.from(data, "base64"));
    },
    fullScreenshot: async (file) => {
      const h = await evaluate("Math.min(document.documentElement.scrollHeight, 6000)");
      await s("Emulation.setDeviceMetricsOverride", { width, height: h, deviceScaleFactor: 1, mobile });
      const { data } = await s("Page.captureScreenshot", { format: "png" });
      const { writeFileSync } = await import("node:fs");
      writeFileSync(file, Buffer.from(data, "base64"));
      await s("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    },
    close: () => cdp.send("Target.closeTarget", { targetId }),
  };
}

async function waitFor(evaluate, expr, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await evaluate(expr)) return true; } catch { /* page still loading */ }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for: ${expr}`);
}
