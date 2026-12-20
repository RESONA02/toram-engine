#!/usr/bin/env node
/**
 * Agent-First Headless CLI Backend for Toram VFX Studio.
 * Zero external npm dependencies (pure Node ESM).
 *
 * Subcommands:
 *   list
 *   gen      --preset <name> --seed <int> [--element <id>] [--darkness <0..1>] [--radius-mul <n>] [--width-mul <n>] --out <path>
 *   mutate   --in <path> --seed <int> [--amount <0.05..0.5>] --out <path>
 *   inspect  --in <path>
 *   export-toram --in <path>
 *   render   (--in <path> | --preset <name>) [--seed <int>] [--element <id>] [--t <sec>] [--fullscreen] --out <pngPath>
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PRESETS_DIR = path.join(ROOT, "vfx_presets");
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE_URL = process.env.VFX_STUDIO_URL || "http://127.0.0.1:8766/vfx_studio.html";
const TEX_SIZE = 128;

const BUILTIN_PRESETS = ["slash_v6", "storm", "inferno", "arcane"];
const VALID_ELEMENTS = ["node", "void", "fire", "bolt", "ice", "arcane", "blood", "wind"];

function parseArgs(argv) {
  const cmd = argv[0] || "help";
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) flags[k] = true;
      else { flags[k] = next; i++; }
    }
  }
  return { cmd, flags };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
const round3 = (v) => Math.round(v * 1000) / 1000;

function makePresetGraph(name) {
  if (name === "storm") {
    return {
      nodes: [
        { id: "n1", type: "brush",    x: 40,  y: 70,  p: { streaks: 18, freq: 9.0, seed: 1.1, contrast: 1.55 } },
        { id: "n2", type: "noise",    x: 40,  y: 255, p: { scale: 5.5, octaves: 3, seed: 4.2, contrast: 1.4 } },
        { id: "n3", type: "gradient", x: 40,  y: 440, p: { mode: 1, inner: 0.05, outer: 0.90, power: 1.8 } },
        { id: "n4", type: "warp",     x: 245, y: 120, p: { strength: 0.22, freq: 5.2, seed: 0.6, flow: 1.0 } },
        { id: "n5", type: "color",    x: 245, y: 315, p: { hex: "#2dd4bf", intensity: 1.45 } },
        { id: "n6", type: "layer3d",  x: 465, y: 55,  title: "Wind Swirl A", p: { shape: "swirl", blend: "add", radius: 1.25, widthMul: 0.95, pitch: 0.0, roll: 0.0, yawOff: 0.0, yOff: 0.0, spinDir: 1, delay: 0.0, dur: 0.95, intensity: 1.55, alpha: 0.92, hex: "#2dd4bf" } },
        { id: "n7", type: "layer3d",  x: 465, y: 245, title: "Wind Swirl B", p: { shape: "swirl", blend: "add", radius: 1.55, widthMul: 0.85, pitch: 0.14, roll: -0.10, yawOff: 1.2, yOff: 0.05, spinDir: -1, delay: 0.12, dur: 0.90, intensity: 1.15, alpha: 0.80, hex: "#38bdf8" } },
        { id: "n8", type: "layer3d",  x: 465, y: 435, title: "Glow Base",    p: { shape: "glow",  blend: "add", radius: 1.65, widthMul: 1.0,  pitch: 0.0, roll: 0.0, yawOff: 0.0, yOff: -0.58, spinDir: 1, delay: 0.0, dur: 1.05, intensity: 0.85, alpha: 0.72, hex: "#2dd4bf" } },
        { id: "out", type: "output3d", x: 700, y: 245, p: {} },
      ],
      edges: [
        { from: "n1", to: "n4", port: "tex" },
        { from: "n4", to: "n6", port: "tex" },
        { from: "n5", to: "n6", port: "col" },
        { from: "n2", to: "n7", port: "tex" },
        { from: "n3", to: "n8", port: "tex" },
        { from: "n6", to: "out", port: "tex" },
        { from: "n7", to: "out", port: "tex" },
        { from: "n8", to: "out", port: "tex" },
      ],
    };
  }
  if (name === "inferno") {
    return {
      nodes: [
        { id: "n1", type: "slash_arc", x: 40,  y: 80,  p: { thickness: 0.26, taper: 1.5, arcLen: 0.82, soft: 0.30 } },
        { id: "n2", type: "noise",     x: 40,  y: 265, p: { scale: 6.0, octaves: 3, seed: 5.5, contrast: 1.55 } },
        { id: "n3", type: "warp",      x: 245, y: 120, p: { strength: 0.18, freq: 5.0, seed: 1.3, flow: 0.8 } },
        { id: "n4", type: "color",     x: 245, y: 315, p: { hex: "#ff6b1a", intensity: 1.65 } },
        { id: "n5", type: "layer3d",   x: 465, y: 60,  title: "Ink Scorch",  p: { shape: "crescent", blend: "alpha", radius: 1.58, widthMul: 0.90, pitch: 0.22, roll: -0.10, yawOff: 0.0, yOff: 0.0, spinDir: 1, delay: 0.0, dur: 0.56, intensity: 0.90, alpha: 0.82, hex: "#281008" } },
        { id: "n6", type: "layer3d",   x: 465, y: 245, title: "Fire Edge",   p: { shape: "crescent", blend: "add",   radius: 1.52, widthMul: 0.80, pitch: 0.22, roll: -0.10, yawOff: 0.0, yOff: 0.0, spinDir: 1, delay: 0.02, dur: 0.48, intensity: 1.75, alpha: 1.0, hex: "#ff7426" } },
        { id: "n7", type: "layer3d",   x: 465, y: 430, title: "Ground Ring", p: { shape: "ring",     blend: "add",   radius: 2.05, widthMul: 0.65, pitch: 0.0,  roll: 0.0,   yawOff: 0.0, yOff: -0.58, spinDir: 1, delay: 0.14, dur: 0.52, intensity: 1.20, alpha: 0.85, hex: "#ffae42" } },
        { id: "out", type: "output3d", x: 700, y: 245, p: {} },
      ],
      edges: [
        { from: "n1", to: "n3", port: "tex" },
        { from: "n3", to: "n5", port: "tex" },
        { from: "n3", to: "n6", port: "tex" },
        { from: "n4", to: "n6", port: "col" },
        { from: "n2", to: "n7", port: "tex" },
        { from: "n5", to: "out", port: "tex" },
        { from: "n6", to: "out", port: "tex" },
        { from: "n7", to: "out", port: "tex" },
      ],
    };
  }
  if (name === "arcane") {
    return {
      nodes: [
        { id: "n1", type: "voronoi",  x: 40,  y: 90,  p: { cells: 7, invert: 1, edge: 0.20, seed: 2.7 } },
        { id: "n2", type: "brush",    x: 40,  y: 280, p: { streaks: 12, freq: 5.5, seed: 3.3, contrast: 1.4 } },
        { id: "n3", type: "color",    x: 245, y: 200, p: { hex: "#38bdf8", intensity: 1.55 } },
        { id: "n4", type: "layer3d",  x: 465, y: 80,  title: "Rune Ring",    p: { shape: "ring",  blend: "add", radius: 1.95, widthMul: 0.88, pitch: 0.0, roll: 0.0, yawOff: 0.0, yOff: -0.55, spinDir: 1, delay: 0.0, dur: 1.05, intensity: 1.35, alpha: 0.90, hex: "#38bdf8" } },
        { id: "n5", type: "layer3d",  x: 465, y: 270, title: "Arcane Swirl", p: { shape: "swirl", blend: "add", radius: 1.32, widthMul: 0.78, pitch: 0.08, roll: 0.0, yawOff: 0.4, yOff: 0.02, spinDir: -1, delay: 0.08, dur: 0.95, intensity: 1.40, alpha: 0.85, hex: "#818cf8" } },
        { id: "out", type: "output3d", x: 700, y: 175, p: {} },
      ],
      edges: [
        { from: "n1", to: "n4", port: "tex" },
        { from: "n3", to: "n4", port: "col" },
        { from: "n2", to: "n5", port: "tex" },
        { from: "n4", to: "out", port: "tex" },
        { from: "n5", to: "out", port: "tex" },
      ],
    };
  }
  return {
    nodes: [
      { id: "n1", type: "brush",     x: 40,  y: 65,  p: { streaks: 16, freq: 7.2, seed: 1.7, contrast: 1.50 } },
      { id: "n2", type: "slash_arc", x: 40,  y: 255, p: { thickness: 0.25, taper: 1.45, arcLen: 0.80, soft: 0.30 } },
      { id: "n3", type: "warp",      x: 245, y: 120, p: { strength: 0.14, freq: 4.2, seed: 0.9, flow: 0.65 } },
      { id: "n4", type: "color",     x: 245, y: 315, p: { hex: "#8b33f5", intensity: 1.55 } },
      { id: "n5", type: "layer3d",   x: 465, y: 55,  title: "Ink Under-Wash", p: { shape: "crescent", blend: "alpha", radius: 1.56, widthMul: 0.92, pitch: 0.28, roll: -0.14, yawOff: 0.0, yOff: 0.0,  spinDir: 1, delay: 0.0,  dur: 0.50, intensity: 0.95, alpha: 0.86, hex: "#1b0b2e" } },
      { id: "n6", type: "layer3d",   x: 465, y: 245, title: "Violet Core",    p: { shape: "crescent", blend: "add",   radius: 1.48, widthMul: 0.78, pitch: 0.28, roll: -0.14, yawOff: 0.0, yOff: 0.0,  spinDir: 1, delay: 0.02, dur: 0.44, intensity: 1.60, alpha: 1.0,  hex: "#8b33f5" } },
      { id: "n7", type: "layer3d",   x: 465, y: 435, title: "Outer Whip",     p: { shape: "crescent", blend: "add",   radius: 1.58, widthMul: 0.58, pitch: 0.14, roll: 0.06,  yawOff: 0.12,yOff: 0.04, spinDir: 1, delay: 0.06, dur: 0.42, intensity: 0.90, alpha: 0.82, hex: "#c084fc" } },
      { id: "out", type: "output3d", x: 700, y: 245, p: {} },
    ],
    edges: [
      { from: "n1", to: "n3", port: "tex" },
      { from: "n3", to: "n5", port: "tex" },
      { from: "n2", to: "n6", port: "tex" },
      { from: "n4", to: "n6", port: "col" },
      { from: "n3", to: "n7", port: "tex" },
      { from: "n5", to: "out", port: "tex" },
      { from: "n6", to: "out", port: "tex" },
      { from: "n7", to: "out", port: "tex" },
    ],
  };
}

function getOutputLayers(graph) {
  const out = graph.nodes.find((n) => n.type === "output3d");
  if (!out) return [];
  const seen = new Set();
  const list = [];
  for (const e of graph.edges) {
    if (e.to === out.id && !seen.has(e.from)) {
      const n = graph.nodes.find((x) => x.id === e.from);
      if (n && n.type === "layer3d") { seen.add(n.id); list.push(n); }
    }
  }
  return list;
}

function summarize(state) {
  const layers = getOutputLayers(state.graph);
  const texKB = Math.round((layers.length * TEX_SIZE * TEX_SIZE * 4) / 1024);
  const span = layers.reduce((m, l) => Math.max(m, (l.p.delay || 0) + (l.p.dur || 0)), 0);
  return {
    preset: state.preset,
    seed: state.seed,
    element: state.element,
    darkness: state.darkness,
    nodes: state.graph.nodes.length,
    edges: state.graph.edges.length,
    layers: layers.length,
    drawCalls: layers.length,
    texKB,
    mobileOk: layers.length <= 10,
    durationSpan: round3(span),
    layerSummary: layers.map((l) => ({
      id: l.id,
      title: l.title || l.id,
      shape: l.p.shape,
      blend: l.p.blend,
      radius: round3(l.p.radius),
      widthMul: round3(l.p.widthMul),
      delay: round3(l.p.delay),
      dur: round3(l.p.dur),
    })),
  };
}

function readJson(p) {
  return JSON.parse(fs.readFileSync(path.resolve(ROOT, p), "utf8"));
}
function writeJson(p, obj) {
  const abs = path.resolve(ROOT, p);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(obj, null, 2) + "\n", "utf8");
  return abs;
}

async function runRender(flags) {
  const q = new URLSearchParams();
  if (flags.in) {
    const rel = path.relative(ROOT, path.resolve(ROOT, flags.in)).replace(/\\/g, "/");
    q.set("load", rel);
  } else {
    q.set("preset", flags.preset || "slash_v6");
  }
  if (flags.seed !== undefined) q.set("seed", String(Math.round(Number(flags.seed))));
  if (flags.element && VALID_ELEMENTS.includes(flags.element)) q.set("element", flags.element);
  if (flags.darkness !== undefined) q.set("darkness", String(flags.darkness));
  q.set("t", String(flags.t !== undefined ? Number(flags.t) : 0.22));
  if (flags.fullscreen) q.set("fullscreen", "1");

  const url = `${BASE_URL}?${q.toString()}`;
  const outPath = path.resolve(flags.out || path.join(ROOT, "vfx_render.png"));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const port = 9360 + Math.floor(Math.random() * 40);
  const proc = spawn(EDGE, [
    "--headless=new",
    "--disable-gpu-sandbox",
    "--enable-unsafe-webgpu",
    `--remote-debugging-port=${port}`,
    "--window-size=1280,720",
    url,
  ], { stdio: "ignore" });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    let wsUrl;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const t = list.find((x) => x.type === "page");
        if (t) { wsUrl = t.webSocketDebuggerUrl; break; }
      } catch {}
    }
    if (!wsUrl) throw new Error("Failed to connect to Edge CDP");
    const ws = new WebSocket(wsUrl);
    await new Promise((r) => ws.addEventListener("open", r));
    const errors = [];
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text + " " + (m.params.exceptionDetails.exception?.description || ""));
      else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
        const txt = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
        if (!txt.includes("404 (Not Found)")) errors.push("CONSOLE: " + txt);
      }
    });
    let id = 1;
    const send = (method, params = {}) => new Promise((res) => {
      const mid = id++;
      const h = (ev) => { const m = JSON.parse(ev.data); if (m.id === mid) { ws.removeEventListener("message", h); res(m.result); } };
      ws.addEventListener("message", h);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
    await send("Runtime.enable");
    await sleep(2600);
    const meta = await send("Runtime.evaluate", {
      returnByValue: true,
      expression: `(() => ({
        errBanner: (document.getElementById('err-banner')?.textContent || '').trim(),
        gpuCap: (document.getElementById('gpu-cap')?.textContent || '').trim(),
        budget: window.__VFX_STUDIO__ ? window.__VFX_STUDIO__.getBudget() : null,
      }))()`,
    });
    const info = meta.result.value || {};
    if (info.errBanner) errors.push(info.errBanner);
    const shot = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
    ws.close();
    console.log(JSON.stringify({ ok: errors.length === 0, url, out: outPath, gpuCap: info.gpuCap, budget: info.budget, errors }, null, 2));
    if (errors.length > 0) process.exitCode = 1;
  } finally {
    proc.kill();
  }
}

const { cmd, flags } = parseArgs(process.argv.slice(2));

if (cmd === "list") {
  const saved = fs.existsSync(PRESETS_DIR)
    ? fs.readdirSync(PRESETS_DIR).filter((f) => f.endsWith(".json")).map((f) => `vfx_presets/${f}`)
    : [];
  console.log(JSON.stringify({ builtins: BUILTIN_PRESETS, elements: VALID_ELEMENTS, saved }, null, 2));
} else if (cmd === "library") {
  const idxPath = path.join(ROOT, "assets", "vfx_library", "index.json");
  if (!fs.existsSync(idxPath)) {
    console.log(JSON.stringify({ ok: false, error: "index.json not found — run python tools/build_vfx_library.py" }));
    process.exit(1);
  }
  const idx = JSON.parse(fs.readFileSync(idxPath, "utf8"));
  let items = idx.assets || [];
  if (flags.cat) items = items.filter((e) => e.category === flags.cat);
  if (flags.tag) {
    const kw = String(flags.tag).toLowerCase();
    items = items.filter((e) => e.id.toLowerCase().includes(kw) || (e.tags || []).some((t) => t.toLowerCase().includes(kw)));
  }
  const limit = Number.isFinite(Number(flags.limit)) ? Math.max(1, Math.round(Number(flags.limit))) : 40;
  console.log(JSON.stringify({
    total: idx.total,
    counts: idx.counts,
    matched: items.length,
    items: items.slice(0, limit).map((e) => ({ id: e.id, path: e.path, category: e.category, tags: e.tags })),
  }, null, 2));
} else if (cmd === "gen") {
  const preset = BUILTIN_PRESETS.includes(flags.preset) ? flags.preset : "slash_v6";
  const seed = Number.isFinite(Number(flags.seed)) ? Math.max(0, Math.round(Number(flags.seed))) : 1337;
  const element = VALID_ELEMENTS.includes(flags.element) ? flags.element : "node";
  const darkness = clamp(Number(flags.darkness) || 0, 0, 1);
  const radMul = Number.isFinite(Number(flags["radius-mul"])) ? Number(flags["radius-mul"]) : 1.0;
  const widthMul = Number.isFinite(Number(flags["width-mul"])) ? Number(flags["width-mul"]) : 1.0;
  const graph = makePresetGraph(preset);
  for (const n of graph.nodes) {
    if (n.type === "layer3d") {
      n.p.radius = round3(clamp(n.p.radius * radMul, 0.5, 3.0));
      n.p.widthMul = round3(clamp(n.p.widthMul * widthMul, 0.3, 1.5));
    }
  }
  const state = { version: 1, preset, seed, element, darkness, graph };
  const out = flags.out || `vfx_presets/${preset}_seed${seed}.json`;
  writeJson(out, state);
  const s = summarize(state);
  console.log(JSON.stringify({ ok: true, out, seed: s.seed, layers: s.layers, drawCalls: s.drawCalls, texKB: s.texKB, mobileOk: s.mobileOk }, null, 2));
} else if (cmd === "mutate") {
  if (!flags.in) { console.error("Missing --in <path>"); process.exit(1); }
  const state = readJson(flags.in);
  const seed = Number.isFinite(Number(flags.seed)) ? Math.max(0, Math.round(Number(flags.seed))) : Math.floor(Math.random() * 99999);
  const amt = clamp(Number(flags.amount) || 0.18, 0.02, 0.6);
  const rng = mulberry32(seed);
  const jitter = (val, span, lo, hi) => round3(clamp(val + (rng() * 2 - 1) * span * amt, lo, hi));
  const changes = [];
  for (const n of state.graph.nodes) {
    const p = n.p;
    if (n.type === "brush") { p.freq = jitter(p.freq, 6.0, 2, 14); p.streaks = Math.round(jitter(p.streaks, 10, 4, 32)); changes.push(n.id); }
    else if (n.type === "noise") { p.scale = jitter(p.scale, 5.0, 1.5, 12); changes.push(n.id); }
    else if (n.type === "slash_arc") { p.thickness = jitter(p.thickness, 0.18, 0.06, 0.48); changes.push(n.id); }
    else if (n.type === "warp") { p.strength = jitter(p.strength, 0.16, 0, 0.5); p.freq = jitter(p.freq, 4.0, 1, 12); changes.push(n.id); }
    else if (n.type === "layer3d") {
      p.radius = jitter(p.radius, 0.5, 0.8, 2.6);
      p.widthMul = jitter(p.widthMul, 0.35, 0.35, 1.35);
      p.pitch = jitter(p.pitch, 0.45, -1.5, 1.5);
      p.roll = jitter(p.roll, 0.35, -1.5, 1.5);
      p.intensity = jitter(p.intensity, 0.5, 0.4, 2.2);
      changes.push(n.id);
    }
  }
  state.seed = seed;
  const out = flags.out || flags.in;
  writeJson(out, state);
  console.log(JSON.stringify({ ok: true, in: flags.in, out, seed, amount: amt, mutatedNodes: changes }, null, 2));
} else if (cmd === "inspect") {
  if (!flags.in) { console.error("Missing --in <path>"); process.exit(1); }
  console.log(JSON.stringify(summarize(readJson(flags.in)), null, 2));
} else if (cmd === "export-toram") {
  if (!flags.in) { console.error("Missing --in <path>"); process.exit(1); }
  const state = readJson(flags.in);
  const layers = getOutputLayers(state.graph);
  const lines = layers.map((l) => {
    const p = l.p;
    return `Object.freeze({ hand: "R", yawOff: ${p.yawOff.toFixed(3)}, roll: ${p.roll.toFixed(3)}, pitch: ${p.pitch.toFixed(3)}, spinDir: ${p.spinDir < 0 ? -1 : 1}, radius: ${p.radius.toFixed(2)}, yOff: ${(1.12 + p.yOff).toFixed(2)}, fwdOff: 0.18, shellTier: ${layers.length >= 3 ? 3 : 2}, dur: ${p.dur.toFixed(2)}, widthMul: ${p.widthMul.toFixed(2)}, intensity: ${p.intensity.toFixed(2)} }), // ${l.title || l.id} [seed:${state.seed}]`;
  });
  console.log(lines.join("\n"));
} else if (cmd === "render") {
  await runRender(flags);
} else {
  console.log(JSON.stringify({ usage: "node tools/vfx_cli.mjs <list|gen|mutate|inspect|export-toram|render> [flags]" }));
}
