#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || process.argv[2] || 8765);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wgsl": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
};

const srv = http.createServer((req, res) => {
  try {
    const rawUrl = (req.url || "/").split("?")[0];
    const rel = rawUrl === "/" ? "/toram_v2_webgpu.html" : decodeURIComponent(rawUrl);
    const resolved = path.resolve(ROOT, "." + rel);
    if (!resolved.startsWith(ROOT + path.sep) && resolved !== ROOT) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Forbidden");
      return;
    }
    if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "Pragma": "no-cache",
    });
    fs.createReadStream(resolved).pipe(res);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end(String(err));
  }
});

srv.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    const fallback = PORT + 1;
    console.warn(`Port ${PORT} busy, falling back to ${fallback}...`);
    srv.listen(fallback, HOST, () => {
      console.log(`Serving http://${HOST}:${fallback}/toram_v2_webgpu.html`);
    });
  } else {
    console.error(err);
    process.exit(1);
  }
});

srv.listen(PORT, HOST, () => {
  console.log(`Serving http://${HOST}:${PORT}/toram_v2_webgpu.html`);
});
