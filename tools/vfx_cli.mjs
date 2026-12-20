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
 *   validate     --in <path>
 *   diff         --a <pathA> --b <pathB>
 *   export-toram --in <path>
 *   render       (--in <path> | --preset <name>) [--seed <int>] [--element <id>]
 *                [--t <sec>] [--frames <t1,t2,...>] [--stage <0|1>]
 *                [--grade <neutral|sakuga|abyssal|ember|cel>] [--refract <0|1>]
 *                [--env <studio|daylight|night>] [--anim <idle|slash|spin|dive>]
 *                [--fullscreen] --out <pngPath>
 *   batch-render --presets <a,b,c> --out-dir <dir> [--seed <int>] [--t <sec>]
 *                [--element <id>] [--darkness <0..1>] [--stage <0|1>]
 *                [--grade <neutral|sakuga|abyssal|ember|cel>] [--refract <0|1>]
 *                [--env <studio|daylight|night>] [--anim <idle|slash|spin|dive>]
 *                [--fullscreen]
 *   flipbook     (--preset <name> | --in <json>) [--seed <int>] [--grid 4x4]
 *                [--stage 0] [--element <id>] [--darkness <0..1>]
 *                [--grade <neutral|sakuga|abyssal|ember|cel>] [--refract <0|1>]
 *                [--env <studio|daylight|night>] [--anim <idle|slash|spin|dive>]
 *                --out <pngPath>
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  makePresetGraph,
  BUILTIN_PRESETS,
  ELEMENTS,
  NODE_DEFS,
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
const LIB_INDEX_PATH = path.join(ROOT, "assets", "vfx_library", "index.json");
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE_URL = process.env.VFX_STUDIO_URL || "http://127.0.0.1:8766/vfx_studio.html";
const VALID_ELEMENTS = ELEMENTS.map((e) => e.id);
const VALID_ENVS = ["studio", "daylight", "night"];
const VALID_ANIMS = ["idle", "slash", "spin", "dive"];
const VALID_GRADES = ["neutral", "sakuga", "abyssal", "ember", "cel"];
const VALID_PORTS = new Set(["tex", "col"]);
const CDP_CMD_TIMEOUT_MS = 15000;

class CliError extends Error {
  constructor(message, code = "CLI_ERROR", details = undefined) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.details = details;
  }
}

function parseArgs(argv) {
  const cmd = argv[0] || "help";
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const k = a.slice(2);
        const next = argv[i + 1];
        if (!next || next.startsWith("--")) flags[k] = true;
        else { flags[k] = next; i++; }
      }
    }
  }
  return { cmd, flags };
}

const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
const round3 = (v) => Math.round(v * 1000) / 1000;
const round4 = (v) => Math.round(v * 10000) / 10000;

function readJson(p) {
  if (!p || typeof p !== "string") {
    throw new CliError("Missing or invalid file path", "INVALID_PATH");
  }
  const abs = path.resolve(ROOT, p);
  if (!fs.existsSync(abs)) {
    throw new CliError(`File not found: ${p}`, "FILE_NOT_FOUND", { path: abs });
  }
  let raw;
  try {
    raw = fs.readFileSync(abs, "utf8");
  } catch (err) {
    throw new CliError(`Failed to read file: ${p} (${err.message})`, "FILE_READ_ERROR", { path: abs });
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new CliError(`Invalid JSON in ${p}: ${err.message}`, "INVALID_JSON", { path: abs });
  }
}

function writeJson(p, obj) {
  if (!p || typeof p !== "string") {
    throw new CliError("Missing or invalid output path", "INVALID_PATH");
  }
  const abs = path.resolve(ROOT, p);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(obj, null, 2) + "\n", "utf8");
  return abs;
}

function loadLibraryIndex() {
  if (!fs.existsSync(LIB_INDEX_PATH)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(LIB_INDEX_PATH, "utf8"));
  } catch (err) {
    throw new CliError(`Failed to parse library index.json: ${err.message}`, "INVALID_LIBRARY_INDEX");
  }
}

function parseStageFlag(raw) {
  if (raw === undefined) return undefined;
  const s = String(raw).trim();
  if (s === "0" || s === "false") return "0";
  if (s === "1" || s === "true") return "1";
  throw new CliError(`Invalid --stage value "${raw}" (expected 0 or 1)`, "INVALID_STAGE");
}

function parseGradeFlag(raw) {
  if (raw === undefined) return undefined;
  const g = String(raw).trim().toLowerCase();
  if (!VALID_GRADES.includes(g)) {
    throw new CliError(`Invalid --grade value "${raw}". Valid: ${VALID_GRADES.join(", ")}`, "INVALID_GRADE");
  }
  return g;
}

function parseEnvFlag(raw) {
  if (raw === undefined) return undefined;
  const e = String(raw).trim().toLowerCase();
  if (!VALID_ENVS.includes(e)) {
    throw new CliError(`Invalid --env value "${raw}". Valid: ${VALID_ENVS.join(", ")}`, "INVALID_ENV");
  }
  return e;
}

function parseAnimFlag(raw) {
  if (raw === undefined) return undefined;
  const a = String(raw).trim().toLowerCase();
  if (!VALID_ANIMS.includes(a)) {
    throw new CliError(`Invalid --anim value "${raw}". Valid: ${VALID_ANIMS.join(", ")}`, "INVALID_ANIM");
  }
  return a;
}

function parseRefractFlag(raw) {
  if (raw === undefined) return undefined;
  const s = String(raw).trim().toLowerCase();
  if (s === "0" || s === "false") return "0";
  if (s === "1" || s === "true") return "1";
  throw new CliError(`Invalid --refract value "${raw}" (expected 0 or 1)`, "INVALID_REFRACT");
}

function parseGridFlag(raw) {
  if (raw === undefined) return { cols: 4, rows: 4 };
  const s = String(raw).trim().toLowerCase();
  const m = /^(\d+)x(\d+)$/.exec(s);
  if (!m) {
    throw new CliError(`Invalid --grid value "${raw}" (expected COLSxROWS, e.g. 4x4)`, "INVALID_GRID");
  }
  const cols = Number(m[1]);
  const rows = Number(m[2]);
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || cols > 16 || rows > 16) {
    throw new CliError(`Invalid --grid dimensions "${raw}" (each side must be 1..16)`, "INVALID_GRID");
  }
  return { cols, rows };
}

function readPngDimensions(buf) {
  // Standard PNG header: 8-byte signature + IHDR chunk (length, 'IHDR', width:u32be, height:u32be)
  if (buf && buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }
  return { width: 0, height: 0 };
}

function parseFramesFlag(raw) {
  if (raw === undefined) return null;
  if (typeof raw !== "string" || !raw.trim()) {
    throw new CliError("Invalid --frames value (expected comma-separated timestamps, e.g. 0.06,0.16,0.28,0.44)", "INVALID_FRAMES");
  }
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new CliError("Empty --frames list", "INVALID_FRAMES");
  }
  const frames = [];
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isFinite(n) || n < 0) {
      throw new CliError(`Invalid frame timestamp "${part}" in --frames (expected non-negative number)`, "INVALID_FRAMES");
    }
    frames.push(round3(n));
  }
  return frames;
}

function validateState(state, libIndex, sourcePath = "") {
  const errors = [];
  const warnings = [];
  const missingAssets = [];
  const cycles = [];
  const orphans = [];

  if (!state || typeof state !== "object" || Array.isArray(state)) {
    errors.push({ code: "SCHEMA_ROOT", message: "Root JSON must be an object" });
    return {
      ok: false,
      path: sourcePath,
      errors,
      warnings,
      stats: { nodes: 0, edges: 0, cycles: 0, missingAssets: 0, orphans: 0 },
    };
  }

  const graph = state.graph;
  if (!graph || typeof graph !== "object" || Array.isArray(graph)) {
    errors.push({ code: "SCHEMA_GRAPH", message: "Missing or invalid 'graph' object" });
    return {
      ok: false,
      path: sourcePath,
      errors,
      warnings,
      stats: { nodes: 0, edges: 0, cycles: 0, missingAssets: 0, orphans: 0 },
    };
  }

  if (state.element !== undefined && !VALID_ELEMENTS.includes(state.element)) {
    warnings.push({ code: "UNKNOWN_ELEMENT", message: `Unknown element "${state.element}"` });
  }
  if (state.darkness !== undefined && (typeof state.darkness !== "number" || !Number.isFinite(state.darkness) || state.darkness < 0 || state.darkness > 1)) {
    warnings.push({ code: "BAD_DARKNESS", message: `Expected darkness in [0, 1], got ${JSON.stringify(state.darkness)}` });
  }
  if (state.seed !== undefined && (typeof state.seed !== "number" || !Number.isFinite(state.seed))) {
    warnings.push({ code: "BAD_SEED", message: `Expected finite numeric seed, got ${JSON.stringify(state.seed)}` });
  }

  if (!Array.isArray(graph.nodes)) {
    errors.push({ code: "SCHEMA_NODES", message: "'graph.nodes' must be an array" });
  }
  if (!Array.isArray(graph.edges)) {
    errors.push({ code: "SCHEMA_EDGES", message: "'graph.edges' must be an array" });
  }
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    return {
      ok: false,
      path: sourcePath,
      errors,
      warnings,
      stats: { nodes: Array.isArray(graph.nodes) ? graph.nodes.length : 0, edges: Array.isArray(graph.edges) ? graph.edges.length : 0, cycles: 0, missingAssets: 0, orphans: 0 },
    };
  }

  const assetIds = libIndex && Array.isArray(libIndex.assets)
    ? new Set(libIndex.assets.map((a) => a.id))
    : null;
  if (!assetIds) {
    errors.push({ code: "LIBRARY_INDEX_MISSING", message: "assets/vfx_library/index.json not found — run python tools/build_vfx_library.py" });
  }

  const nodeMap = new Map();
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i];
    if (!n || typeof n !== "object" || Array.isArray(n)) {
      errors.push({ code: "INVALID_NODE", message: `Node at index ${i} must be an object` });
      continue;
    }
    if (typeof n.id !== "string" || !n.id.trim()) {
      errors.push({ code: "MISSING_NODE_ID", message: `Node at index ${i} has missing/invalid 'id'` });
      continue;
    }
    if (nodeMap.has(n.id)) {
      errors.push({ code: "DUPLICATE_NODE_ID", message: `Duplicate node id "${n.id}"`, nodeId: n.id });
      continue;
    }
    nodeMap.set(n.id, n);

    if (typeof n.type !== "string" || !NODE_DEFS[n.type]) {
      errors.push({ code: "INVALID_NODE_TYPE", message: `Node "${n.id}" has unknown type "${n.type}"`, nodeId: n.id, type: n.type });
    }
    if (!n.p || typeof n.p !== "object" || Array.isArray(n.p)) {
      errors.push({ code: "INVALID_NODE_PARAMS", message: `Node "${n.id}" must have a params object 'p'`, nodeId: n.id });
    } else {
      for (const [k, v] of Object.entries(n.p)) {
        if (typeof v === "number" && !Number.isFinite(v)) {
          errors.push({ code: "NON_FINITE_PARAM", message: `Node "${n.id}" param "${k}" is non-finite (${v})`, nodeId: n.id, param: k });
        }
      }
      if (assetIds) {
        if (n.type === "lib_tex") {
          const aid = n.p.assetId;
          if (!aid || typeof aid !== "string" || !assetIds.has(aid)) {
            missingAssets.push({ nodeId: n.id, field: "assetId", assetId: aid ?? null });
            errors.push({ code: "MISSING_ASSET", message: `Node "${n.id}" (lib_tex) references missing assetId "${aid}"`, nodeId: n.id, assetId: aid ?? null });
          }
        } else if (n.type === "particles3d") {
          const sid = n.p.spriteId;
          if (!sid || typeof sid !== "string" || !assetIds.has(sid)) {
            missingAssets.push({ nodeId: n.id, field: "spriteId", assetId: sid ?? null });
            errors.push({ code: "MISSING_ASSET", message: `Node "${n.id}" (particles3d) references missing spriteId "${sid}"`, nodeId: n.id, assetId: sid ?? null });
          }
        }
      }
    }
  }

  const adj = new Map();
  const revAdj = new Map();
  const inDeg = new Map();
  const outDeg = new Map();
  for (const id of nodeMap.keys()) {
    adj.set(id, []);
    revAdj.set(id, []);
    inDeg.set(id, 0);
    outDeg.set(id, 0);
  }

  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i];
    if (!e || typeof e !== "object" || Array.isArray(e)) {
      errors.push({ code: "INVALID_EDGE", message: `Edge at index ${i} must be an object` });
      continue;
    }
    const fromOk = typeof e.from === "string" && nodeMap.has(e.from);
    const toOk = typeof e.to === "string" && nodeMap.has(e.to);
    if (!fromOk) {
      errors.push({ code: "INVALID_EDGE_ENDPOINT", message: `Edge[${i}] has unknown 'from' node "${e.from}"`, index: i, from: e.from });
    }
    if (!toOk) {
      errors.push({ code: "INVALID_EDGE_ENDPOINT", message: `Edge[${i}] has unknown 'to' node "${e.to}"`, index: i, to: e.to });
    }
    const port = e.port || "tex";
    if (!VALID_PORTS.has(port)) {
      warnings.push({ code: "UNKNOWN_PORT", message: `Edge[${i}] (${e.from}->${e.to}) uses non-standard port "${port}"`, index: i, port });
    }
    if (fromOk && toOk) {
      adj.get(e.from).push(e.to);
      revAdj.get(e.to).push(e.from);
      outDeg.set(e.from, outDeg.get(e.from) + 1);
      inDeg.set(e.to, inDeg.get(e.to) + 1);
    }
  }

  // DFS cycle detection (3-color: 0=unvisited, 1=visiting, 2=visited)
  const color = new Map();
  const stack = [];
  const seenCycleKeys = new Set();
  const dfs = (u) => {
    color.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) || []) {
      const c = color.get(v) || 0;
      if (c === 1) {
        const startIdx = stack.indexOf(v);
        const cyc = [...stack.slice(startIdx), v];
        const key = cyc.join("->");
        if (!seenCycleKeys.has(key)) {
          seenCycleKeys.add(key);
          cycles.push(cyc);
          errors.push({ code: "CYCLE_DETECTED", message: `Cycle detected: ${key}`, cycle: cyc });
        }
      } else if (c === 0) {
        dfs(v);
      }
    }
    stack.pop();
    color.set(u, 2);
  };
  for (const id of nodeMap.keys()) {
    if ((color.get(id) || 0) === 0) dfs(id);
  }

  // Orphan & reachability warnings
  const outputIds = [];
  for (const [id, n] of nodeMap.entries()) {
    if (n.type === "output3d") outputIds.push(id);
  }
  const reachableFromOutput = new Set();
  const revStack = [...outputIds];
  while (revStack.length > 0) {
    const cur = revStack.pop();
    if (reachableFromOutput.has(cur)) continue;
    reachableFromOutput.add(cur);
    for (const prev of revAdj.get(cur) || []) {
      if (!reachableFromOutput.has(prev)) revStack.push(prev);
    }
  }

  for (const [id, n] of nodeMap.entries()) {
    const degIn = inDeg.get(id) || 0;
    const degOut = outDeg.get(id) || 0;
    if (degIn === 0 && degOut === 0) {
      orphans.push(id);
      warnings.push({ code: "ORPHAN_NODE", message: `Node "${id}" (${n.type}) is completely disconnected`, nodeId: id });
    } else if (outputIds.length > 0 && !reachableFromOutput.has(id) && n.type !== "output3d") {
      orphans.push(id);
      warnings.push({ code: "UNREACHABLE_NODE", message: `Node "${id}" (${n.type}) does not reach any output3d node`, nodeId: id });
    }
  }

  if (outputIds.length === 0) {
    warnings.push({ code: "NO_OUTPUT3D", message: "Graph has no output3d node" });
  }

  return {
    ok: errors.length === 0,
    path: sourcePath,
    errors,
    warnings,
    stats: {
      nodes: nodeMap.size,
      edges: graph.edges.length,
      cycles: cycles.length,
      missingAssets: missingAssets.length,
      orphans: orphans.length,
    },
  };
}

function diffStates(stateA, stateB, pathA = "", pathB = "") {
  const meta = {};
  for (const k of ["version", "preset", "seed", "element", "darkness"]) {
    const va = stateA?.[k];
    const vb = stateB?.[k];
    if (va !== vb) {
      const entry = { a: va ?? null, b: vb ?? null };
      if (typeof va === "number" && typeof vb === "number") entry.delta = round4(vb - va);
      meta[k] = entry;
    }
  }

  const nodesA = new Map((stateA?.graph?.nodes || []).map((n) => [n.id, n]));
  const nodesB = new Map((stateB?.graph?.nodes || []).map((n) => [n.id, n]));
  const addedNodes = [];
  const removedNodes = [];
  const modifiedNodes = [];

  for (const [id, nb] of nodesB.entries()) {
    if (!nodesA.has(id)) {
      addedNodes.push({ id, type: nb.type, title: nb.title || id });
    }
  }
  for (const [id, na] of nodesA.entries()) {
    if (!nodesB.has(id)) {
      removedNodes.push({ id, type: na.type, title: na.title || id });
      continue;
    }
    const nb = nodesB.get(id);
    const changes = {};
    if (na.type !== nb.type) changes._type = { a: na.type, b: nb.type };
    if ((na.title || "") !== (nb.title || "")) changes._title = { a: na.title || "", b: nb.title || "" };
    const pa = na.p || {};
    const pb = nb.p || {};
    const keys = new Set([...Object.keys(pa), ...Object.keys(pb)]);
    for (const k of keys) {
      const va = pa[k];
      const vb = pb[k];
      if (JSON.stringify(va) !== JSON.stringify(vb)) {
        const entry = { a: va ?? null, b: vb ?? null };
        if (typeof va === "number" && typeof vb === "number" && Number.isFinite(va) && Number.isFinite(vb)) {
          entry.delta = round4(vb - va);
        }
        changes[k] = entry;
      }
    }
    if (Object.keys(changes).length > 0) {
      modifiedNodes.push({ id, type: nb.type, title: nb.title || id, changes });
    }
  }

  const edgeKey = (e) => `${e.from}:${e.port || "tex"}->${e.to}`;
  const edgesA = new Map((stateA?.graph?.edges || []).map((e) => [edgeKey(e), e]));
  const edgesB = new Map((stateB?.graph?.edges || []).map((e) => [edgeKey(e), e]));
  const addedEdges = [];
  const removedEdges = [];
  for (const [k, e] of edgesB.entries()) {
    if (!edgesA.has(k)) addedEdges.push({ from: e.from, to: e.to, port: e.port || "tex" });
  }
  for (const [k, e] of edgesA.entries()) {
    if (!edgesB.has(k)) removedEdges.push({ from: e.from, to: e.to, port: e.port || "tex" });
  }

  const identical =
    Object.keys(meta).length === 0 &&
    addedNodes.length === 0 &&
    removedNodes.length === 0 &&
    modifiedNodes.length === 0 &&
    addedEdges.length === 0 &&
    removedEdges.length === 0;

  return {
    ok: true,
    a: pathA,
    b: pathB,
    identical,
    meta,
    nodes: {
      added: addedNodes,
      removed: removedNodes,
      modified: modifiedNodes,
    },
    edges: {
      added: addedEdges,
      removed: removedEdges,
    },
    summary: {
      metaChanged: Object.keys(meta).length,
      nodesAdded: addedNodes.length,
      nodesRemoved: removedNodes.length,
      nodesModified: modifiedNodes.length,
      edgesAdded: addedEdges.length,
      edgesRemoved: removedEdges.length,
    },
  };
}

function summarize(state) {
  if (!state || !state.graph) {
    throw new CliError("Invalid preset state: missing 'graph' object", "INVALID_STATE");
  }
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

function buildExportToram(state) {
  if (!state || !state.graph) {
    throw new CliError("Invalid preset state: missing 'graph' object", "INVALID_STATE");
  }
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
  if (!fs.existsSync(EDGE)) {
    throw new CliError(`Microsoft Edge binary not found at ${EDGE}`, "EDGE_NOT_FOUND");
  }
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
    try { proc.kill(); } catch {}
    throw new CliError("Failed to connect to Edge CDP (timed out after 10s)", "CDP_CONNECT_TIMEOUT");
  }
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new CliError("WebSocket open timed out", "CDP_WS_TIMEOUT")), 8000);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener("error", (ev) => { clearTimeout(timer); reject(new CliError(`WebSocket error: ${ev.message || "unknown"}`, "CDP_WS_ERROR")); }, { once: true });
  });
  const errors = [];
  ws.addEventListener("message", (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.method === "Runtime.exceptionThrown") {
        errors.push(m.params.exceptionDetails.text + " " + (m.params.exceptionDetails.exception?.description || ""));
      } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
        const txt = m.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
        if (!txt.includes("404 (Not Found)")) errors.push("CONSOLE: " + txt);
      }
    } catch {}
  });
  let id = 1;
  const send = (method, params = {}, timeoutMs = CDP_CMD_TIMEOUT_MS) => new Promise((resolve, reject) => {
    const mid = id++;
    const timer = setTimeout(() => {
      ws.removeEventListener("message", h);
      reject(new CliError(`CDP command "${method}" timed out after ${timeoutMs}ms`, "CDP_TIMEOUT"));
    }, timeoutMs);
    const h = (ev) => {
      try {
        const m = JSON.parse(ev.data);
        if (m.id === mid) {
          clearTimeout(timer);
          ws.removeEventListener("message", h);
          if (m.error) reject(new CliError(`CDP "${method}" error: ${m.error.message}`, "CDP_ERROR"));
          else resolve(m.result);
        }
      } catch {}
    };
    ws.addEventListener("message", h);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send("Runtime.enable");
  const evalVal = async (expression) => {
    const r = await send("Runtime.evaluate", { returnByValue: true, awaitPromise: true, expression });
    if (r?.exceptionDetails) {
      throw new CliError(`Browser eval exception: ${r.exceptionDetails.text}`, "BROWSER_EVAL_ERROR");
    }
    return r?.result?.value;
  };
  const close = () => { try { ws.close(); } catch {} try { proc.kill(); } catch {} };
  return { send, evalVal, errors, sleep, close };
}

async function waitStudioReady(session, maxTries = 50) {
  for (let i = 0; i < maxTries; i++) {
    const ok = await session.evalVal(`Boolean(window.__VFX_STUDIO__ && typeof window.__VFX_STUDIO__.getStats === "function")`);
    if (ok) return true;
    await session.sleep(200);
  }
  return false;
}

function frameOutPath(outPath, t) {
  const ext = path.extname(outPath) || ".png";
  const base = outPath.slice(0, outPath.length - ext.length);
  const tag = t.toFixed(2);
  return `${base}_t${tag}${ext}`;
}

async function buildFilmstripInPage(session, framesData) {
  const payload = JSON.stringify(framesData.map((f) => ({ t: f.t, dataUrl: `data:image/png;base64,${f.b64}` })));
  const dataUrl = await session.evalVal(`(async () => {
    const items = ${payload};
    const imgs = await Promise.all(items.map(it => new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res({ t: it.t, im });
      im.onerror = () => rej(new Error("Failed to decode frame t=" + it.t));
      im.src = it.dataUrl;
    })));
    const tileW = 640;
    const tileH = Math.round((imgs[0].im.height / imgs[0].im.width) * tileW);
    const gap = 8;
    const pad = 8;
    const canvas = document.createElement("canvas");
    canvas.width = pad * 2 + imgs.length * tileW + (imgs.length - 1) * gap;
    canvas.height = pad * 2 + tileH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#121214";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    imgs.forEach(({ t, im }, i) => {
      const x = pad + i * (tileW + gap);
      const y = pad;
      ctx.drawImage(im, x, y, tileW, tileH);
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, tileW - 1, tileH - 1);
      ctx.fillStyle = "rgba(18,18,20,0.82)";
      ctx.fillRect(x + 10, y + 10, 74, 24);
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.strokeRect(x + 10.5, y + 10.5, 73, 23);
      ctx.fillStyle = "#e6e6eb";
      ctx.font = "12px monospace";
      ctx.textBaseline = "middle";
      ctx.fillText("t=" + t.toFixed(2) + "s", x + 18, y + 22);
    });
    return canvas.toDataURL("image/png");
  })()`);
  if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,")) {
    throw new CliError("Failed to generate filmstrip composite PNG", "FILMSTRIP_ERROR");
  }
  return Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
}

async function runRender(flags) {
  const q = new URLSearchParams();
  if (flags.in) {
    const absIn = path.resolve(ROOT, flags.in);
    if (!fs.existsSync(absIn)) {
      throw new CliError(`Input file not found: ${flags.in}`, "FILE_NOT_FOUND", { path: absIn });
    }
    const rel = path.relative(ROOT, absIn).replace(/\\/g, "/");
    q.set("load", rel);
  } else {
    const preset = flags.preset || "slash_v6";
    if (!BUILTIN_PRESETS.includes(preset)) {
      throw new CliError(`Unknown preset "${preset}". Valid: ${BUILTIN_PRESETS.join(", ")}`, "UNKNOWN_PRESET");
    }
    q.set("preset", preset);
  }
  if (flags.seed !== undefined) {
    const s = Number(flags.seed);
    if (!Number.isFinite(s)) throw new CliError(`Invalid --seed value "${flags.seed}"`, "INVALID_SEED");
    q.set("seed", String(Math.max(0, Math.round(s))));
  }
  if (flags.element !== undefined) {
    if (!VALID_ELEMENTS.includes(flags.element)) {
      throw new CliError(`Unknown element "${flags.element}". Valid: ${VALID_ELEMENTS.join(", ")}`, "UNKNOWN_ELEMENT");
    }
    q.set("element", flags.element);
  }
  if (flags.darkness !== undefined) q.set("darkness", String(clamp(Number(flags.darkness) || 0, 0, 1)));
  const stage = parseStageFlag(flags.stage);
  if (stage !== undefined) q.set("stage", stage);
  const grade = parseGradeFlag(flags.grade);
  if (grade !== undefined) q.set("grade", grade);
  const refract = parseRefractFlag(flags.refract);
  const env = parseEnvFlag(flags.env);
  const anim = parseAnimFlag(flags.anim);
  if (refract !== undefined) q.set("refract", refract);
  if (env !== undefined) q.set("env", env);
  if (anim !== undefined) q.set("anim", anim);
  const frames = parseFramesFlag(flags.frames);
  const singleT = flags.t !== undefined ? Number(flags.t) : 0.22;
  if (!Number.isFinite(singleT) || singleT < 0) {
    throw new CliError(`Invalid --t value "${flags.t}"`, "INVALID_TIME");
  }
  q.set("t", String(frames ? frames[0] : singleT));
  if (flags.fullscreen) q.set("fullscreen", "1");

  const url = `${BASE_URL}?${q.toString()}`;
  const outPath = path.resolve(flags.out || path.join(ROOT, "vfx_render.png"));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const session = await openEdgeCdp(url);
  try {
    const ready = await waitStudioReady(session);
    if (!ready) throw new CliError("Timed out waiting for window.__VFX_STUDIO__", "STUDIO_READY_TIMEOUT");
    await session.sleep(1600);

    if (frames && frames.length > 0) {
      const captured = [];
      const frameFiles = [];
      let lastInfo = {};
      for (const t of frames) {
        await session.evalVal(`(async () => {
          window.__VFX_STUDIO__.setTime(${t}, true);
          for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r));
        })()`);
        await session.sleep(350);
        const info = await session.evalVal(`(() => ({
          errBanner: (document.getElementById('err-banner')?.textContent || '').trim(),
          gpuCap: (document.getElementById('gpu-cap')?.textContent || '').trim(),
          budget: window.__VFX_STUDIO__ ? window.__VFX_STUDIO__.getBudget() : null,
          stats: window.__VFX_STUDIO__ && window.__VFX_STUDIO__.getStats ? window.__VFX_STUDIO__.getStats() : null,
        }))()`) || {};
        if (info.errBanner) session.errors.push(`[t=${t}] ${info.errBanner}`);
        lastInfo = info;
        const shot = await session.send("Page.captureScreenshot", { format: "png" });
        const fPath = frameOutPath(outPath, t);
        fs.writeFileSync(fPath, Buffer.from(shot.data, "base64"));
        captured.push({ t, b64: shot.data });
        frameFiles.push({ t, out: fPath });
      }
      const compositeBuf = await buildFilmstripInPage(session, captured);
      fs.writeFileSync(outPath, compositeBuf);
      console.log(JSON.stringify({
        ok: session.errors.length === 0,
        url,
        out: outPath,
        frames,
        frameFiles,
        stage: stage ?? null,
        grade: grade ?? null,
        refract: refract !== undefined ? refract === "1" : null,
        env: env ?? null,
        anim: anim ?? null,
        gpuCap: lastInfo.gpuCap,
        budget: lastInfo.budget,
        stats: lastInfo.stats,
        errors: session.errors,
      }, null, 2));
      if (session.errors.length > 0) process.exitCode = 1;
      return;
    }

    await session.sleep(600);
    const info = await session.evalVal(`(() => ({
      errBanner: (document.getElementById('err-banner')?.textContent || '').trim(),
      gpuCap: (document.getElementById('gpu-cap')?.textContent || '').trim(),
      budget: window.__VFX_STUDIO__ ? window.__VFX_STUDIO__.getBudget() : null,
      stats: window.__VFX_STUDIO__ && window.__VFX_STUDIO__.getStats ? window.__VFX_STUDIO__.getStats() : null,
    }))()`) || {};
    if (info.errBanner) session.errors.push(info.errBanner);
    const shot = await session.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
    console.log(JSON.stringify({
      ok: session.errors.length === 0,
      url,
      out: outPath,
      stage: stage ?? null,
      grade: grade ?? null,
      refract: refract !== undefined ? refract === "1" : null,
      env: env ?? null,
      anim: anim ?? null,
      gpuCap: info.gpuCap,
      budget: info.budget,
      stats: info.stats,
      errors: session.errors,
    }, null, 2));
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
  if (presets.length === 0) {
    throw new CliError("Empty --presets list", "INVALID_PRESETS");
  }
  const unknown = presets.filter((p) => !BUILTIN_PRESETS.includes(p));
  if (unknown.length > 0) {
    throw new CliError(`Unknown preset(s): ${unknown.join(", ")}. Valid: ${BUILTIN_PRESETS.join(", ")}`, "UNKNOWN_PRESET");
  }
  const outDir = path.resolve(flags["out-dir"] || path.join(ROOT, "vfx_renders"));
  fs.mkdirSync(outDir, { recursive: true });
  const seed = flags.seed !== undefined && Number.isFinite(Number(flags.seed)) ? Math.max(0, Math.round(Number(flags.seed))) : 1337;
  const t = flags.t !== undefined && Number.isFinite(Number(flags.t)) ? Number(flags.t) : 0.22;
  const stage = parseStageFlag(flags.stage);
  const grade = parseGradeFlag(flags.grade);
  const refract = parseRefractFlag(flags.refract);
  const env = parseEnvFlag(flags.env);
  const anim = parseAnimFlag(flags.anim);

  const q = new URLSearchParams();
  q.set("preset", presets[0]);
  q.set("seed", String(seed));
  q.set("t", String(t));
  if (flags.element !== undefined) {
    if (!VALID_ELEMENTS.includes(flags.element)) {
      throw new CliError(`Unknown element "${flags.element}". Valid: ${VALID_ELEMENTS.join(", ")}`, "UNKNOWN_ELEMENT");
    }
    q.set("element", flags.element);
  }
  if (flags.darkness !== undefined) q.set("darkness", String(clamp(Number(flags.darkness) || 0, 0, 1)));
  if (stage !== undefined) q.set("stage", stage);
  if (grade !== undefined) q.set("grade", grade);
  if (refract !== undefined) q.set("refract", refract);
  if (env !== undefined) q.set("env", env);
  if (anim !== undefined) q.set("anim", anim);
  if (flags.fullscreen) q.set("fullscreen", "1");

  const url = `${BASE_URL}?${q.toString()}`;
  const session = await openEdgeCdp(url);
  const results = [];
  try {
    const ready = await waitStudioReady(session);
    if (!ready) throw new CliError("Timed out waiting for window.__VFX_STUDIO__", "STUDIO_READY_TIMEOUT");
    await session.sleep(1600);

    for (const preset of presets) {
      await session.evalVal(`(async () => {
        window.__VFX_STUDIO__.loadPreset(${JSON.stringify(preset)});
        window.__VFX_STUDIO__.setSeed(${seed});
        window.__VFX_STUDIO__.setTime(${t}, true);
        ${stage !== undefined ? `if (typeof window.__VFX_STUDIO__.setStage === "function") window.__VFX_STUDIO__.setStage({ showGrid: ${stage === "1"}, showDummy: ${stage === "1"} });` : ""}
        ${grade !== undefined ? `if (typeof window.__VFX_STUDIO__.setColorGrade === "function") window.__VFX_STUDIO__.setColorGrade(${JSON.stringify(grade)});` : ""}
        ${refract !== undefined ? `if (typeof window.__VFX_STUDIO__.setRefractionEnabled === "function") window.__VFX_STUDIO__.setRefractionEnabled(${refract === "1"});` : ""}
        ${env !== undefined ? `if (typeof window.__VFX_STUDIO__.setStageEnv === "function") window.__VFX_STUDIO__.setStageEnv(${JSON.stringify(env)});` : ""}
        ${anim !== undefined ? `if (typeof window.__VFX_STUDIO__.setDummyAnim === "function") window.__VFX_STUDIO__.setDummyAnim(${JSON.stringify(anim)});` : ""}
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
      stage: stage ?? null,
      grade: grade ?? null,
      refract: refract !== undefined ? refract === "1" : null,
      env: env ?? null,
      anim: anim ?? null,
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

async function runFlipbook(flags) {
  const q = new URLSearchParams();
  let presetName = null;
  if (flags.in) {
    const absIn = path.resolve(ROOT, flags.in);
    if (!fs.existsSync(absIn)) {
      throw new CliError(`Input file not found: ${flags.in}`, "FILE_NOT_FOUND", { path: absIn });
    }
    const rel = path.relative(ROOT, absIn).replace(/\\/g, "/");
    q.set("load", rel);
    try {
      const parsed = JSON.parse(fs.readFileSync(absIn, "utf8"));
      presetName = parsed?.preset || path.basename(absIn, path.extname(absIn));
    } catch {
      presetName = path.basename(absIn, path.extname(absIn));
    }
  } else {
    const preset = flags.preset || "slash_v6";
    if (!BUILTIN_PRESETS.includes(preset)) {
      throw new CliError(`Unknown preset "${preset}". Valid: ${BUILTIN_PRESETS.join(", ")}`, "UNKNOWN_PRESET");
    }
    presetName = preset;
    q.set("preset", preset);
  }

  const seed = flags.seed !== undefined && Number.isFinite(Number(flags.seed)) ? Math.max(0, Math.round(Number(flags.seed))) : 1337;
  if (flags.seed !== undefined && !Number.isFinite(Number(flags.seed))) {
    throw new CliError(`Invalid --seed value "${flags.seed}"`, "INVALID_SEED");
  }
  q.set("seed", String(seed));

  const { cols, rows } = parseGridFlag(flags.grid);
  const stage = flags.stage !== undefined ? parseStageFlag(flags.stage) : "0";
  q.set("stage", stage);

  if (flags.element !== undefined) {
    if (!VALID_ELEMENTS.includes(flags.element)) {
      throw new CliError(`Unknown element "${flags.element}". Valid: ${VALID_ELEMENTS.join(", ")}`, "UNKNOWN_ELEMENT");
    }
    q.set("element", flags.element);
  }
  if (flags.darkness !== undefined) q.set("darkness", String(clamp(Number(flags.darkness) || 0, 0, 1)));
  const grade = parseGradeFlag(flags.grade);
  if (grade !== undefined) q.set("grade", grade);
  const refract = parseRefractFlag(flags.refract);
  const env = parseEnvFlag(flags.env);
  const anim = parseAnimFlag(flags.anim);
  if (refract !== undefined) q.set("refract", refract);
  if (env !== undefined) q.set("env", env);
  if (anim !== undefined) q.set("anim", anim);

  const outPath = path.resolve(flags.out || path.join(ROOT, `${presetName}_flipbook_${cols}x${rows}.png`));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const metaPath = outPath.replace(/\.png$/i, "") + ".json";
  const url = `${BASE_URL}?${q.toString()}`;

  const session = await openEdgeCdp(url);
  try {
    const ready = await waitStudioReady(session);
    if (!ready) throw new CliError("Timed out waiting for window.__VFX_STUDIO__", "STUDIO_READY_TIMEOUT");
    await session.sleep(1600);

    const hasFn = await session.evalVal(`Boolean(window.__VFX_STUDIO__ && typeof window.__VFX_STUDIO__.renderFlipbookDataUrl === "function")`);
    if (!hasFn) {
      throw new CliError("window.__VFX_STUDIO__.renderFlipbookDataUrl is not available", "FLIPBOOK_UNSUPPORTED");
    }

    const res = await session.evalVal(`(async () => {
      ${stage !== undefined ? `if (typeof window.__VFX_STUDIO__.setStage === "function") window.__VFX_STUDIO__.setStage({ showGrid: ${stage === "1"}, showDummy: ${stage === "1"} });` : ""}
      ${grade !== undefined ? `if (typeof window.__VFX_STUDIO__.setColorGrade === "function") window.__VFX_STUDIO__.setColorGrade(${JSON.stringify(grade)});` : ""}
      ${refract !== undefined ? `if (typeof window.__VFX_STUDIO__.setRefractionEnabled === "function") window.__VFX_STUDIO__.setRefractionEnabled(${refract === "1"});` : ""}
      ${env !== undefined ? `if (typeof window.__VFX_STUDIO__.setStageEnv === "function") window.__VFX_STUDIO__.setStageEnv(${JSON.stringify(env)});` : ""}
      ${anim !== undefined ? `if (typeof window.__VFX_STUDIO__.setDummyAnim === "function") window.__VFX_STUDIO__.setDummyAnim(${JSON.stringify(anim)});` : ""}
      const dataUrl = await window.__VFX_STUDIO__.renderFlipbookDataUrl(${cols}, ${rows});
      const stats = window.__VFX_STUDIO__.getStats ? window.__VFX_STUDIO__.getStats() : null;
      const errBanner = (document.getElementById('err-banner')?.textContent || '').trim();
      return { dataUrl, stats, errBanner };
    })()`);

    if (!res || typeof res.dataUrl !== "string" || !res.dataUrl.startsWith("data:image/png;base64,")) {
      throw new CliError("renderFlipbookDataUrl did not return a valid PNG dataURL", "FLIPBOOK_ERROR");
    }
    if (res.errBanner) session.errors.push(res.errBanner);

    const buf = Buffer.from(res.dataUrl.slice("data:image/png;base64,".length), "base64");
    fs.writeFileSync(outPath, buf);
    const { width, height } = readPngDimensions(buf);
    const gpuErrors = Array.isArray(res.stats?.gpuErrors) ? res.stats.gpuErrors : [];
    const ok = session.errors.length === 0 && gpuErrors.length === 0;

    const meta = {
      ok,
      out: outPath,
      meta: metaPath,
      cols,
      rows,
      width,
      height,
      preset: presetName,
      seed,
      stage,
      grade: grade ?? null,
      refract: refract !== undefined ? refract === "1" : null,
      env: env ?? null,
      anim: anim ?? null,
      gpuErrors,
      errors: session.errors,
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + "\n", "utf8");
    console.log(JSON.stringify(meta, null, 2));
    if (!ok) process.exitCode = 1;
  } finally {
    session.close();
  }
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));

  if (cmd === "list") {
    const saved = fs.existsSync(PRESETS_DIR)
      ? fs.readdirSync(PRESETS_DIR).filter((f) => f.endsWith(".json")).map((f) => `vfx_presets/${f}`)
      : [];
    console.log(JSON.stringify({ builtins: BUILTIN_PRESETS, elements: VALID_ELEMENTS, saved }, null, 2));
  } else if (cmd === "library") {
    const idx = loadLibraryIndex();
    if (!idx) {
      throw new CliError("index.json not found — run python tools/build_vfx_library.py", "LIBRARY_INDEX_MISSING");
    }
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
    const preset = flags.preset !== undefined ? String(flags.preset) : "slash_v6";
    if (!BUILTIN_PRESETS.includes(preset)) {
      throw new CliError(`Unknown preset "${preset}". Valid: ${BUILTIN_PRESETS.join(", ")}`, "UNKNOWN_PRESET");
    }
    const seed = flags.seed !== undefined && Number.isFinite(Number(flags.seed)) ? Math.max(0, Math.round(Number(flags.seed))) : 1337;
    const element = flags.element !== undefined ? String(flags.element) : "node";
    if (!VALID_ELEMENTS.includes(element)) {
      throw new CliError(`Unknown element "${element}". Valid: ${VALID_ELEMENTS.join(", ")}`, "UNKNOWN_ELEMENT");
    }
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
    if (!flags.in) throw new CliError("Missing --in <path>", "MISSING_FLAG");
    const state = readJson(flags.in);
    if (!state || !state.graph) throw new CliError("Invalid preset state: missing 'graph'", "INVALID_STATE");
    const seed = flags.seed !== undefined && Number.isFinite(Number(flags.seed)) ? Math.max(0, Math.round(Number(flags.seed))) : Math.floor(Math.random() * 99999);
    const amt = clamp(Number(flags.amount) || 0.18, 0.02, 0.6);
    state.graph = mutateGraph(state.graph, seed, amt);
    state.seed = seed;
    const out = flags.out || flags.in;
    writeJson(out, state);
    console.log(JSON.stringify({ ok: true, in: flags.in, out, seed, amount: amt, nodes: state.graph.nodes.length }, null, 2));
  } else if (cmd === "inspect") {
    if (!flags.in) throw new CliError("Missing --in <path>", "MISSING_FLAG");
    console.log(JSON.stringify(summarize(readJson(flags.in)), null, 2));
  } else if (cmd === "validate") {
    if (!flags.in) throw new CliError("Missing --in <path>", "MISSING_FLAG");
    const state = readJson(flags.in);
    const libIndex = loadLibraryIndex();
    const report = validateState(state, libIndex, String(flags.in));
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } else if (cmd === "diff") {
    if (!flags.a || !flags.b) throw new CliError("Missing --a <pathA> or --b <pathB>", "MISSING_FLAG");
    const stateA = readJson(flags.a);
    const stateB = readJson(flags.b);
    console.log(JSON.stringify(diffStates(stateA, stateB, String(flags.a), String(flags.b)), null, 2));
  } else if (cmd === "export-toram") {
    if (!flags.in) throw new CliError("Missing --in <path>", "MISSING_FLAG");
    console.log(buildExportToram(readJson(flags.in)));
  } else if (cmd === "render") {
    await runRender(flags);
  } else if (cmd === "batch-render") {
    await runBatchRender(flags);
  } else if (cmd === "flipbook") {
    await runFlipbook(flags);
  } else if (cmd === "help" || cmd === "--help" || cmd === "-h") {
    console.log(JSON.stringify({
      usage: "node tools/vfx_cli.mjs <list|library|gen|mutate|inspect|validate|diff|export-toram|render|batch-render|flipbook> [flags]",
    }));
  } else {
    throw new CliError(`Unknown subcommand "${cmd}"`, "UNKNOWN_COMMAND");
  }
}

main().catch((err) => {
  const payload = {
    ok: false,
    error: err?.message || String(err),
    code: err?.code || "UNEXPECTED_ERROR",
  };
  if (err?.details !== undefined) payload.details = err.details;
  console.log(JSON.stringify(payload, null, 2));
  process.exit(1);
});
