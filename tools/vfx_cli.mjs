#!/usr/bin/env node
/**
 * Agent-First Headless CLI Backend for Toram VFX Studio.
 * Zero external npm dependencies (pure Node ESM).
 *
 * Subcommands:
 *   list
 *   library      [--cat|--category <name>] [--tag <kw>] [--limit <n>]
 *   gen          --preset <name> --seed <int> [--element <id>] [--darkness <0..1>]
 *                [--radius-mul <n>] [--width-mul <n>] [--erosion <0..1>]
 *                [--bloom <0..2>] [--particles <count>] [--pack <assetId>] --out <path>
 *   mutate       --in <path> --seed <int> [--amount <0.05..0.5>] --out <path>
 *   inspect      --in <path>
 *   export-toram --in <path>
 *   render       (--in <path> | --preset <name>) [--seed <int>] [--element <id>] [--t <sec>] [--fullscreen] --out <pngPath>
 *   batch-render --presets <a,b,c> --out-dir <dir> [--seed <int>] [--t <sec>] [--element <id>] [--darkness <0..1>] [--fullscreen]
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  makePresetGraph,
  BUILTIN_PRESETS,
  ELEMENTS,
  mutateGraph,
  TEX_SIZE,
} from "../src/vfx_studio/presets.js";
import {
  getOutputLayers,
  getParticleEmitters,
  getImpactSettings,
  resolveLayerParams,
} from "../src/vfx_studio/node_eval.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PRESETS_DIR = path.join(ROOT, "vfx_presets");
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE_URL = process.env.VFX_STUDIO_URL || "http://127.0.0.1:8766/vfx_studio.html";
const VALID_ELEMENTS = ELEMENTS.map((e) => e.id);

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

const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
const round3 = (v) => Math.round(v * 1000) / 1000;

function summarize(state) {
  const layers = getOutputLayers(state.graph);
  const emitters = getParticleEmitters(state.graph);
  const impact = getImpactSettings(state.graph);
  const particleCount = emitters.reduce((s, e) => s + (Number(e.count) || 0), 0);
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
    drawCalls: layers.length + emitters.length,
    emitters: emitters.length,
    particleCount,
    texKB,
    mobileOk: layers.length <= 10 && particleCount <= 1200,
    durationSpan: round3(span),
    impact: {
      impactTime: round3(impact.impactTime),
      shakeAmp: round3(impact.shakeAmp),
      flashAmt: round3(impact.flashAmt),
      chromAmt: round3(impact.chromAmt),
      bloomStrength: round3(impact.bloomStrength),
      bloomThreshold: round3(impact.bloomThreshold),
    },
    layerSummary: layers.map((l) => {
      const r = resolveLayerParams(state.graph, l, state.element || "node", state.darkness || 0);
      return {
        id: l.id,
        title: l.title || l.id,
        shape: r.shape,
        blend: r.blend,
        radius: round3(r.radius),
        widthMul: round3(r.widthMul),
        erosion: round3(r.erosion),
        hdrBoost: round3(r.hdrBoost),
        delay: round3(r.delay),
        dur: round3(r.dur),
      };
    }),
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

function buildExportToram(state) {
  const layers = getOutputLayers(state.graph);
  const emitters = getParticleEmitters(state.graph);
  const impact = getImpactSettings(state.graph);
  const element = state.element || "node";
  const darkness = state.darkness || 0;

  const lines = [];
  lines.push(`// Exported from Toram VFX Studio [preset:${state.preset}] [seed:${state.seed}] [element:${element}]`);
  lines.push(`const SLASH_SPECS = Object.freeze([`);
  for (const l of layers) {
    const r = resolveLayerParams(state.graph, l, element, darkness);
    lines.push(
      `  Object.freeze({ hand: "R", shape: "${r.shape}", blend: "${r.blend}", yawOff: ${r.yawOff.toFixed(3)}, roll: ${r.roll.toFixed(3)}, pitch: ${r.pitch.toFixed(3)}, spinDir: ${r.spinDir < 0 ? -1 : 1}, radius: ${r.radius.toFixed(2)}, yOff: ${(1.12 + r.yOff).toFixed(2)}, fwdOff: 0.18, shellTier: ${layers.length >= 3 ? 3 : 2}, delay: ${r.delay.toFixed(2)}, dur: ${r.dur.toFixed(2)}, widthMul: ${r.widthMul.toFixed(2)}, intensity: ${r.intensity.toFixed(2)}, hdrBoost: ${r.hdrBoost.toFixed(2)}, erosion: ${r.erosion.toFixed(2)}, hex: "${r.hex}" }), // ${l.title || l.id}`
    );
  }
  lines.push(`]);`);

  lines.push(`const VFX_PARTICLES = Object.freeze([`);
  for (const e of emitters) {
    lines.push(
      `  Object.freeze({ id: "${e.id}", mode: "${e.mode}", count: ${Math.round(e.count)}, speed: ${Number(e.speed).toFixed(2)}, curl: ${Number(e.curl).toFixed(2)}, size: ${Number(e.size).toFixed(3)}, stretch: ${Number(e.stretch).toFixed(2)}, blend: "${e.blend}", spriteId: "${e.spriteId}", hex: "${e.hex}", hdrBoost: ${Number(e.hdrBoost).toFixed(2)}, radius: ${Number(e.radius).toFixed(2)}, delay: ${Number(e.delay).toFixed(2)}, dur: ${Number(e.dur).toFixed(2)} }), // ${e.title || e.id}`
    );
  }
  lines.push(`]);`);

  lines.push(
    `const VFX_BLOOM_IMPACT = Object.freeze({ impactTime: ${impact.impactTime.toFixed(3)}, shakeAmp: ${impact.shakeAmp.toFixed(3)}, flashAmt: ${impact.flashAmt.toFixed(3)}, chromAmt: ${impact.chromAmt.toFixed(3)}, bloomStrength: ${impact.bloomStrength.toFixed(2)}, bloomThreshold: ${impact.bloomThreshold.toFixed(2)}, bloomKnee: ${impact.bloomKnee.toFixed(2)} });`
  );
  return lines.join("\n");
}

async function openEdgeCdp(url) {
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
  let wsUrl;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const t = list.find((x) => x.type === "page");
      if (t) { wsUrl = t.webSocketDebuggerUrl; break; }
    } catch {}
  }
  if (!wsUrl) {
    proc.kill();
    throw new Error("Failed to connect to Edge CDP");
  }
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  const errors = [];
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === "Runtime.exceptionThrown") {
      errors.push(m.params.exceptionDetails.text + " " + (m.params.exceptionDetails.exception?.description || ""));
    } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      const txt = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      if (!txt.includes("404 (Not Found)")) errors.push("CONSOLE: " + txt);
    }
  });
  let id = 1;
  const send = (method, params = {}) => new Promise((res) => {
    const mid = id++;
    const h = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === mid) { ws.removeEventListener("message", h); res(m.result); }
    };
    ws.addEventListener("message", h);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send("Runtime.enable");
  const evalVal = async (expression) => {
    const r = await send("Runtime.evaluate", { returnByValue: true, awaitPromise: true, expression });
    return r?.result?.value;
  };
  const close = () => { try { ws.close(); } catch {} try { proc.kill(); } catch {} };
  return { send, evalVal, errors, sleep, close };
}

async function waitStudioReady(session) {
  for (let i = 0; i < 40; i++) {
    const ok = await session.evalVal(`Boolean(window.__VFX_STUDIO__ && typeof window.__VFX_STUDIO__.getStats === "function")`);
    if (ok) return true;
    await session.sleep(200);
  }
  return false;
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
  const session = await openEdgeCdp(url);
  try {
    await waitStudioReady(session);
    await session.sleep(2200);
    const info = await session.evalVal(`(() => ({
      errBanner: (document.getElementById('err-banner')?.textContent || '').trim(),
      gpuCap: (document.getElementById('gpu-cap')?.textContent || '').trim(),
      budget: window.__VFX_STUDIO__ ? window.__VFX_STUDIO__.getBudget() : null,
      stats: window.__VFX_STUDIO__ && window.__VFX_STUDIO__.getStats ? window.__VFX_STUDIO__.getStats() : null,
    }))()`) || {};
    if (info.errBanner) session.errors.push(info.errBanner);
    const shot = await session.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
    console.log(JSON.stringify({ ok: session.errors.length === 0, url, out: outPath, gpuCap: info.gpuCap, budget: info.budget, stats: info.stats, errors: session.errors }, null, 2));
    if (session.errors.length > 0) process.exitCode = 1;
  } finally {
    session.close();
  }
}

async function runBatchRender(flags) {
  const presets = String(flags.presets || BUILTIN_PRESETS.join(","))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const outDir = path.resolve(flags["out-dir"] || path.join(ROOT, "vfx_renders"));
  fs.mkdirSync(outDir, { recursive: true });
  const seed = Number.isFinite(Number(flags.seed)) ? Math.max(0, Math.round(Number(flags.seed))) : 1337;
  const t = flags.t !== undefined && Number.isFinite(Number(flags.t)) ? Number(flags.t) : 0.22;

  const q = new URLSearchParams();
  q.set("preset", presets[0] || "slash_v6");
  q.set("seed", String(seed));
  q.set("t", String(t));
  if (flags.element && VALID_ELEMENTS.includes(flags.element)) q.set("element", flags.element);
  if (flags.darkness !== undefined) q.set("darkness", String(flags.darkness));
  if (flags.fullscreen) q.set("fullscreen", "1");

  const url = `${BASE_URL}?${q.toString()}`;
  const session = await openEdgeCdp(url);
  const results = [];
  try {
    const ready = await waitStudioReady(session);
    if (!ready) throw new Error("Timed out waiting for window.__VFX_STUDIO__");
    await session.sleep(1600);

    for (const preset of presets) {
      await session.evalVal(`(async () => {
        window.__VFX_STUDIO__.loadPreset(${JSON.stringify(preset)});
        window.__VFX_STUDIO__.setSeed(${seed});
        window.__VFX_STUDIO__.setTime(${t}, true);
        for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r));
      })()`);
      await session.sleep(900);
      const info = await session.evalVal(`(() => ({
        errBanner: (document.getElementById('err-banner')?.textContent || '').trim(),
        gpuCap: (document.getElementById('gpu-cap')?.textContent || '').trim(),
        stats: window.__VFX_STUDIO__.getStats(),
        budget: window.__VFX_STUDIO__.getBudget(),
      }))()`) || {};
      if (info.errBanner) session.errors.push(`[${preset}] ${info.errBanner}`);
      const outPath = path.join(outDir, `${preset}.png`);
      const shot = await session.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
      results.push({
        preset,
        out: outPath,
        gpuCap: info.gpuCap,
        stats: info.stats,
        budget: info.budget,
      });
    }

    const frameTimes = results.map((r) => Number(r.stats?.frameMs || 0)).filter((v) => v > 0);
    const avgMs = frameTimes.length ? round3(frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length) : 0;
    const avgFps = avgMs > 0 ? Math.round((1000 / avgMs) * 10) / 10 : 0;
    const gpuErrors = results.flatMap((r) => r.stats?.gpuErrors || []);
    const ok = session.errors.length === 0 && gpuErrors.length === 0;
    console.log(JSON.stringify({
      ok,
      count: results.length,
      seed,
      t,
      outDir,
      avgMs,
      avgFps,
      gpuErrors,
      errors: session.errors,
      results,
    }, null, 2));
    if (!ok) process.exitCode = 1;
  } finally {
    session.close();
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
  const cat = flags.cat || flags.category;
  if (cat) items = items.filter((e) => e.category === cat);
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
  const erosionOverride = flags.erosion !== undefined && Number.isFinite(Number(flags.erosion)) ? clamp(Number(flags.erosion), 0, 1) : null;
  const bloomOverride = flags.bloom !== undefined && Number.isFinite(Number(flags.bloom)) ? clamp(Number(flags.bloom), 0, 2) : null;
  const particlesOverride = flags.particles !== undefined && Number.isFinite(Number(flags.particles)) ? clamp(Math.round(Number(flags.particles)), 0, 4096) : null;
  const packAsset = typeof flags.pack === "string" && flags.pack.trim() ? flags.pack.trim() : null;

  const graph = makePresetGraph(preset);
  for (const n of graph.nodes) {
    if (n.type === "layer3d") {
      n.p.radius = round3(clamp(n.p.radius * radMul, 0.5, 3.0));
      n.p.widthMul = round3(clamp(n.p.widthMul * widthMul, 0.3, 1.5));
    } else if (n.type === "erosion" && erosionOverride !== null) {
      n.p.erosion = round3(erosionOverride);
    } else if (n.type === "impact_fx" && bloomOverride !== null) {
      n.p.bloomStrength = round3(bloomOverride);
    } else if (n.type === "particles3d" && particlesOverride !== null) {
      n.p.count = particlesOverride;
    } else if (n.type === "lib_tex" && packAsset) {
      n.p.assetId = packAsset;
    }
  }
  const state = { version: 2, preset, seed, element, darkness, graph };
  const out = flags.out || `vfx_presets/${preset}_seed${seed}.json`;
  writeJson(out, state);
  const s = summarize(state);
  console.log(JSON.stringify({ ok: true, out, seed: s.seed, layers: s.layers, emitters: s.emitters, particleCount: s.particleCount, drawCalls: s.drawCalls, texKB: s.texKB, mobileOk: s.mobileOk }, null, 2));
} else if (cmd === "mutate") {
  if (!flags.in) { console.error("Missing --in <path>"); process.exit(1); }
  const state = readJson(flags.in);
  const seed = Number.isFinite(Number(flags.seed)) ? Math.max(0, Math.round(Number(flags.seed))) : Math.floor(Math.random() * 99999);
  const amt = clamp(Number(flags.amount) || 0.18, 0.02, 0.6);
  state.graph = mutateGraph(state.graph, seed, amt);
  state.seed = seed;
  const out = flags.out || flags.in;
  writeJson(out, state);
  console.log(JSON.stringify({ ok: true, in: flags.in, out, seed, amount: amt, nodes: state.graph.nodes.length }, null, 2));
} else if (cmd === "inspect") {
  if (!flags.in) { console.error("Missing --in <path>"); process.exit(1); }
  console.log(JSON.stringify(summarize(readJson(flags.in)), null, 2));
} else if (cmd === "export-toram") {
  if (!flags.in) { console.error("Missing --in <path>"); process.exit(1); }
  console.log(buildExportToram(readJson(flags.in)));
} else if (cmd === "render") {
  await runRender(flags);
} else if (cmd === "batch-render") {
  await runBatchRender(flags);
} else {
  console.log(JSON.stringify({ usage: "node tools/vfx_cli.mjs <list|library|gen|mutate|inspect|export-toram|render|batch-render> [flags]" }));
}
