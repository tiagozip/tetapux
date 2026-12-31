import { mkdirSync, existsSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const ROOT = process.cwd();
const THUMBS_DIR = join(ROOT, "thumbs");
const CHROME_BIN =
  process.env.CHROME_BIN ||
  "/Users/tiago/Library/Caches/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-mac-arm64/chrome-headless-shell";

const args = new Set(process.argv.slice(2));
const FORCE = args.has("--force");
const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const LIMIT = limitArg ? Number(limitArg.split("=")[1]) : Infinity;
const CONCURRENCY = 6;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

function hrefToSlug(href) {
  return href
    .replace(/^\/tetapux\//, "")
    .replace(/\.html$/i, "")
    .replace(/\//g, "__");
}

function extractPages() {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  const pagesStart = html.indexOf('<div class="pages"');
  const footerStart = html.indexOf('<div class="footer"');
  const slice = html.slice(pagesStart, footerStart > pagesStart ? footerStart : undefined);
  const seen = new Set();
  const out = [];
  for (const m of slice.matchAll(/href="(\/tetapux\/[^"]+\.html)"/gi)) {
    const href = m[1];
    if (seen.has(href)) continue;
    seen.add(href);
    out.push({ href, slug: hrefToSlug(href) });
  }
  return out;
}

function startStaticServer() {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      let rel = decodeURIComponent(url.pathname).replace(/^\/tetapux\//, "");
      if (rel === "disclaimer.js" || rel === "aw.js") {
        return new Response("", { headers: { "content-type": "application/javascript" } });
      }
      if (!rel || rel.endsWith("/")) rel += "index.html";
      const full = join(ROOT, rel);
      if (!full.startsWith(ROOT) || !existsSync(full) || statSync(full).isDirectory()) {
        return new Response("Not found", { status: 404 });
      }
      const ext = extname(full).toLowerCase();
      return new Response(Bun.file(full), {
        headers: { "content-type": MIME[ext] || "application/octet-stream" },
      });
    },
  });
}

async function launchBrowser() {
  const proc = Bun.spawn(
    [
      CHROME_BIN,
      "--remote-debugging-port=0",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--window-size=1280,800",
      "--hide-scrollbars",
      "--mute-audio",
      "--autoplay-policy=user-gesture-required",
      "--disable-background-networking",
      "--disable-sync",
      "--metrics-recording-only",
      "--no-first-run",
    ],
    { stdout: "pipe", stderr: "pipe" },
  );

  const reader = proc.stderr.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let wsUrl = null;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const match = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (match) {
      wsUrl = match[1];
      break;
    }
  }
  reader.releaseLock();
  if (!wsUrl) {
    proc.kill();
    throw new Error(`Failed to get DevTools WS URL:\n${buf}`);
  }
  return { proc, wsUrl };
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", (e) => reject(e));
      ws.addEventListener("message", (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id) {
          const p = this.pending.get(msg.id);
          if (p) {
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else p.resolve(msg.result);
          }
        } else if (msg.method) {
          const key = `${msg.sessionId || ""}:${msg.method}`;
          const list = this.listeners.get(key);
          if (list) {
            for (const fn of [...list]) fn(msg.params);
          }
        }
      });
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  once(method, sessionId, timeoutMs) {
    const key = `${sessionId || ""}:${method}`;
    return new Promise((resolve) => {
      let timer;
      const fn = (params) => {
        clearTimeout(timer);
        const set = this.listeners.get(key);
        if (set) set.delete(fn);
        resolve(params);
      };
      if (!this.listeners.has(key)) this.listeners.set(key, new Set());
      this.listeners.get(key).add(fn);
      timer = setTimeout(() => {
        const set = this.listeners.get(key);
        if (set) set.delete(fn);
        resolve(null);
      }, timeoutMs);
    });
  }

  on(method, sessionId, fn) {
    const key = `${sessionId || ""}:${method}`;
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(fn);
  }

  close() {
    this.ws?.close();
  }
}

async function encodeWebp(pngBytes, outPath) {
  const proc = Bun.spawn(
    ["cwebp", "-quiet", "-q", "78", "-resize", "480", "300", "-o", outPath, "--", "-"],
    { stdin: new Response(pngBytes), stdout: "pipe", stderr: "pipe" },
  );
  const code = await proc.exited;
  if (code !== 0) {
    const err = await new Response(proc.stderr).text();
    throw new Error(`cwebp failed (${code}): ${err}`);
  }
}

async function capturePage(cdp, baseUrl, item) {
  const outPath = join(THUMBS_DIR, `${item.slug}.webp`);
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  try {
    await Promise.all([
      cdp.send("Page.enable", {}, sessionId),
      cdp.send("Network.enable", {}, sessionId),
      cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      }, sessionId),
      cdp.send("Network.setBlockedURLs", {
        urls: [
          "https://fonts.googleapis.com/*",
          "https://fonts.gstatic.com/*",
          "https://*.googletagmanager.com/*",
          "https://*.google-analytics.com/*",
          "https://cdn.jsdelivr.net/*",
          "https://unpkg.com/*",
          "https://cdnjs.cloudflare.com/*",
        ],
      }, sessionId),
    ]);

    cdp.on("Page.javascriptDialogOpening", sessionId, () => {
      cdp.send("Page.handleJavaScriptDialog", { accept: false }, sessionId).catch(() => {});
    });

    const loadWait = cdp.once("Page.loadEventFired", sessionId, 2600);
    await cdp.send("Page.navigate", { url: `${baseUrl}${item.href}` }, sessionId);
    await loadWait;
    await Bun.sleep(400);

    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" }, sessionId);
    const pngBytes = Buffer.from(data, "base64");
    await encodeWebp(pngBytes, outPath);
  } finally {
    await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
  }
}

mkdirSync(THUMBS_DIR, { recursive: true });
const allPages = extractPages();
const todo = allPages
  .filter((p) => FORCE || !existsSync(join(THUMBS_DIR, `${p.slug}.webp`)))
  .slice(0, LIMIT);

console.log(`Found ${allPages.length} pages, generating ${todo.length} thumbnails...`);
if (todo.length === 0) process.exit(0);

const server = startStaticServer();
const baseUrl = `http://127.0.0.1:${server.port}`;
const { proc, wsUrl } = await launchBrowser();
const cdp = new CDPClient(wsUrl);
await cdp.connect();

let done = 0;
let failed = 0;
let cursor = 0;

async function worker() {
  while (cursor < todo.length) {
    const idx = cursor++;
    const item = todo[idx];
    try {
      await capturePage(cdp, baseUrl, item);
      done++;
    } catch (err) {
      failed++;
      console.error(`FAIL ${item.href}: ${err.message}`);
    }
    if ((done + failed) % 25 === 0 || done + failed === todo.length) {
      console.log(`Progress: ${done + failed}/${todo.length} (ok: ${done}, failed: ${failed})`);
    }
  }
}

try {
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, () => worker()));
} finally {
  cdp.close();
  proc.kill();
  server.stop();
}

console.log(`Done! Generated ${done} thumbnails, ${failed} failed.`);