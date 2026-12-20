/**
 * Toram VFX Studio โ€” Pure Browser/Node-safe DAG Evaluator
 * Generates 256x256 RGBA channel-packed procedural textures:
 *   R = primary mask
 *   G = erosion noise
 *   B = UV distortion
 *   A = secondary spark/detail
 *
 * Passes through native 512x512 (or any size) CC0 PNGs from `libCache` directly
 * when a `lib_tex` node points to a loaded asset (zero unnecessary downscaling).
 */

import { TEX_SIZE, ELEMENTS, SHAPE_TO_ID, NODE_DEFS } from "./presets.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0 || 1e-5), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash2(x, y, s) {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function valueNoise(x, y, s) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  return lerp(
    lerp(hash2(ix, iy, s), hash2(ix + 1, iy, s), ux),
    lerp(hash2(ix, iy + 1, s), hash2(ix + 1, iy + 1, s), ux),
    uy
  );
}

function fbm(x, y, s, oct) {
  let v = 0;
  let a = 0.5;
  let f = 1.0;
  let sum = 0;
  for (let i = 0; i < oct; i++) {
    v += valueNoise(x * f, y * f, s + i * 11.3) * a;
    sum += a;
    f *= 2.02;
    a *= 0.5;
  }
  return sum > 0 ? v / sum : 0;
}

function seedOffset(effectSeed, nodeId) {
  let h = (effectSeed | 0) ^ 0x9e3779b9;
  const s = String(nodeId || "");
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 2654435761);
  }
  return ((h >>> 0) % 10000) / 100.0;
}

export function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || "#8b33f5");
  if (!m) return [0.55, 0.2, 0.96];
  return [
    parseInt(m[1], 16) / 255,
    parseInt(m[2], 16) / 255,
    parseInt(m[3], 16) / 255,
  ];
}

function getNode(graph, id) {
  return (graph?.nodes || []).find((n) => n.id === id) || null;
}

function getIncomingEdge(graph, toId, port) {
  const edges = graph?.edges || [];
  for (let i = edges.length - 1; i >= 0; i--) {
    const e = edges[i];
    if (e.to === toId && (e.port || "tex") === port) return e;
  }
  return null;
}

function getIncomingEdges(graph, toId, port) {
  const edges = graph?.edges || [];
  return edges.filter((e) => e.to === toId && (e.port || "tex") === port);
}

function packToUint8(rBuf, gBuf, bBuf, aBuf, width, height, isPacked = true) {
  const n = width * height;
  const rgba = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    rgba[o]     = Math.round(clamp(rBuf[i], 0, 1) * 255);
    rgba[o + 1] = Math.round(clamp(gBuf[i], 0, 1) * 255);
    rgba[o + 2] = Math.round(clamp(bBuf[i], 0, 1) * 255);
    rgba[o + 3] = Math.round(clamp(aBuf[i], 0, 1) * 255);
  }
  return { rgba, width, height, isPacked };
}

function lookupLibEntry(libCache, assetId) {
  if (!libCache || !assetId) return null;
  if (typeof libCache.get === "function") return libCache.get(assetId) || null;
  return libCache[assetId] || null;
}

/**
 * Evaluates a `lib_tex` entry directly from `libCache` without downscaling.
 */
function passthroughLibEntry(entry, assetId, p) {
  const isPacked = Boolean(entry.isPacked || String(assetId || "").startsWith("packed/"));
  const inv = (p.invert ?? 0) >= 0.5;
  const con = Number.isFinite(p.contrast) ? p.contrast : 1.0;

  // Case 1: Pre-decoded native RGBA buffer (preferred for 512x512 direct passthrough)
  if ((entry.rgba instanceof Uint8Array || entry.rgba instanceof Uint8ClampedArray) && entry.width && entry.height) {
    if (isPacked || (!inv && Math.abs(con - 1.0) < 1e-3)) {
      return {
        rgba: entry.rgba instanceof Uint8Array ? entry.rgba : new Uint8Array(entry.rgba.buffer, entry.rgba.byteOffset, entry.rgba.byteLength),
        width: entry.width,
        height: entry.height,
        isPacked,
      };
    }
    const len = entry.width * entry.height * 4;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = entry.rgba[i + c] / 255;
        const t = inv ? 1.0 - v : v;
        out[i + c] = Math.round(clamp(Math.pow(clamp(t, 0, 1), con), 0, 1) * 255);
      }
      out[i + 3] = entry.rgba[i + 3];
    }
    return { rgba: out, width: entry.width, height: entry.height, isPacked };
  }

  // Case 2: Float32Array channels ({ r, g, b, a, luma, width?, height? })
  if (entry.r || entry.luma) {
    const ch = p.channel || "luma";
    const w = entry.width || TEX_SIZE;
    const h = entry.height || TEX_SIZE;
    const n = w * h;
    const srcR = isPacked && entry.r ? entry.r : (entry[ch] || entry.luma || entry.r);
    const srcG = isPacked && entry.g ? entry.g : srcR;
    const srcB = isPacked && entry.b ? entry.b : srcR;
    const srcA = isPacked && entry.a ? entry.a : srcR;
    const rgba = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const rv = inv && !isPacked ? 1.0 - srcR[i] : srcR[i];
      rgba[o]     = Math.round(clamp(Math.pow(clamp(rv, 0, 1), con), 0, 1) * 255);
      rgba[o + 1] = Math.round(clamp(srcG[i], 0, 1) * 255);
      rgba[o + 2] = Math.round(clamp(srcB[i], 0, 1) * 255);
      rgba[o + 3] = Math.round(clamp(srcA[i], 0, 1) * 255);
    }
    return { rgba, width: w, height: h, isPacked };
  }

  return null;
}

/**
 * Generates companion G (erosion noise), B (UV distortion), A (detail/spark) channels
 * for a procedural 256x256 R mask so shaders always receive rich channel-packed data.
 */
function buildPackedProcedural(rBuf, sOff, w = TEX_SIZE, h = TEX_SIZE) {
  const n = w * h;
  const rgba = new Uint8Array(n * 4);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const i = y * w + x;
      const r = clamp(rBuf[i], 0, 1);
      const g = clamp(fbm(u * 5.2, v * 5.2, sOff + 3.7, 3) * 1.15, 0, 1);
      const b = clamp(0.5 + (fbm(u * 4.0 + 2.3, v * 4.0, sOff + 9.1, 2) - 0.5) * 0.9, 0, 1);
      const ridge = 1.0 - Math.abs(fbm(u * 7.5, v * 7.5, sOff + 17.3, 2) * 2.0 - 1.0);
      const a = clamp(Math.pow(ridge, 2.2) * (0.35 + 0.65 * r), 0, 1);
      const o = i * 4;
      rgba[o]     = Math.round(r * 255);
      rgba[o + 1] = Math.round(g * 255);
      rgba[o + 2] = Math.round(b * 255);
      rgba[o + 3] = Math.round(a * 255);
    }
  }
  return { rgba, width: w, height: h, isPacked: true };
}

function evalScalarMask(graph, nodeId, effectSeed, libCache, depth, memo) {
  if (depth > 8) return null;
  if (memo.has(nodeId)) return memo.get(nodeId);
  const n = getNode(graph, nodeId);
  if (!n) return null;

  const p = n.p || {};
  const sOff = seedOffset(effectSeed, nodeId);
  const buf = new Float32Array(TEX_SIZE * TEX_SIZE);

  if (n.type === "slash_arc") {
    const thickness = p.thickness ?? 0.28;
    const taper = p.taper ?? 1.4;
    const arcLen = p.arcLen ?? 0.78;
    const soft = p.soft ?? 0.35;
    for (let y = 0; y < TEX_SIZE; y++) {
      const v = y / (TEX_SIZE - 1);
      for (let x = 0; x < TEX_SIZE; x++) {
        const u = x / (TEX_SIZE - 1);
        const uWin = smoothstep(0.0, 0.14, u) * (1 - smoothstep(arcLen - 0.12, arcLen + 0.06, u));
        const center = 0.56 - 0.06 * Math.sin(u * Math.PI);
        const halfW = Math.max(0.04, thickness * Math.pow(Math.max(0, Math.sin(clamp(u / Math.max(0.15, arcLen), 0, 1) * Math.PI)), taper));
        const d = Math.abs(v - center);
        const band = 1.0 - smoothstep(halfW * (1 - soft), halfW, d);
        const ridge = 0.55 + 0.45 * Math.sin(v * 24.0 + u * 6.0 + sOff * 0.13);
        buf[y * TEX_SIZE + x] = clamp(band * uWin * ridge, 0, 1);
      }
    }
  } else if (n.type === "brush") {
    const streaks = p.streaks ?? 14;
    const freq = p.freq ?? 6.5;
    const seed = p.seed ?? 1.7;
    const contrast = p.contrast ?? 1.45;
    for (let y = 0; y < TEX_SIZE; y++) {
      const v = y / (TEX_SIZE - 1);
      const env = smoothstep(0.02, 0.22, v) * (1 - smoothstep(0.76, 0.98, v));
      for (let x = 0; x < TEX_SIZE; x++) {
        const u = x / (TEX_SIZE - 1);
        const tip = smoothstep(0.0, 0.12, u) * (1 - smoothstep(0.84, 1.0, u));
        const st = Math.sin(v * streaks * Math.PI + fbm(u * freq, v * 3.0, seed + sOff, 2) * 3.5) * 0.5 + 0.5;
        const n2 = fbm(u * freq * 1.4, v * streaks * 0.55, seed + sOff + 7.1, 3);
        buf[y * TEX_SIZE + x] = clamp(Math.pow(clamp(st * 0.55 + n2 * 0.65, 0, 1), contrast) * env * tip * 1.25, 0, 1);
      }
    }
  } else if (n.type === "noise") {
    const scale = p.scale ?? 4.5;
    const oct = Math.max(1, Math.round(p.octaves ?? 3));
    const seed = p.seed ?? 2.3;
    const contrast = p.contrast ?? 1.35;
    for (let y = 0; y < TEX_SIZE; y++) {
      const v = y / (TEX_SIZE - 1);
      for (let x = 0; x < TEX_SIZE; x++) {
        const u = x / (TEX_SIZE - 1);
        buf[y * TEX_SIZE + x] = clamp(Math.pow(fbm(u * scale, v * scale, seed + sOff, oct), contrast) * 1.2, 0, 1);
      }
    }
  } else if (n.type === "voronoi") {
    const cells = Math.max(2, Math.round(p.cells ?? 6));
    const seed = p.seed ?? 3.1;
    const inv = (p.invert ?? 0) >= 0.5;
    const edge = p.edge ?? 0.18;
    for (let y = 0; y < TEX_SIZE; y++) {
      const v = (y / (TEX_SIZE - 1)) * cells;
      for (let x = 0; x < TEX_SIZE; x++) {
        const u = (x / (TEX_SIZE - 1)) * cells;
        const iu = Math.floor(u);
        const iv = Math.floor(v);
        let d1 = 9;
        let d2 = 9;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const cu = ((iu + ox) % cells + cells) % cells;
            const cv = ((iv + oy) % cells + cells) % cells;
            const d = Math.hypot(
              u - (iu + ox + hash2(cu, cv, seed + sOff)),
              v - (iv + oy + hash2(cu, cv, seed + sOff + 5.7))
            );
            if (d < d1) { d2 = d1; d1 = d; }
            else if (d < d2) d2 = d;
          }
        }
        buf[y * TEX_SIZE + x] = clamp(inv ? (1.0 - smoothstep(0.0, edge, d2 - d1)) : (1.0 - clamp(d1, 0, 1)), 0, 1);
      }
    }
  } else if (n.type === "gradient") {
    const mode = p.mode ?? 0;
    const inner = p.inner ?? 0.18;
    const outer = p.outer ?? 0.85;
    const power = p.power ?? 1.6;
    for (let y = 0; y < TEX_SIZE; y++) {
      const v = y / (TEX_SIZE - 1);
      for (let x = 0; x < TEX_SIZE; x++) {
        const u = x / (TEX_SIZE - 1);
        const val = mode >= 0.5
          ? (1.0 - smoothstep(inner, outer, Math.hypot(u - 0.5, v - 0.5) * 2.0))
          : smoothstep(inner, outer, v);
        buf[y * TEX_SIZE + x] = clamp(Math.pow(clamp(val, 0, 1), power), 0, 1);
      }
    }
  } else if (n.type === "lib_tex") {
    const aid = p.assetId || "brushes/slash_sumie_dry_512";
    const entry = lookupLibEntry(libCache, aid);
    if (entry) {
      const pass = passthroughLibEntry(entry, aid, p);
      if (pass) {
        for (let y = 0; y < TEX_SIZE; y++) {
          const sy = Math.min(pass.height - 1, Math.floor((y / TEX_SIZE) * pass.height));
          for (let x = 0; x < TEX_SIZE; x++) {
            const sx = Math.min(pass.width - 1, Math.floor((x / TEX_SIZE) * pass.width));
            buf[y * TEX_SIZE + x] = pass.rgba[(sy * pass.width + sx) * 4] / 255;
          }
        }
      }
    } else {
      // Deterministic procedural fallback when PNG isn't loaded yet
      for (let y = 0; y < TEX_SIZE; y++) {
        const v = y / (TEX_SIZE - 1);
        const env = smoothstep(0.05, 0.25, v) * (1 - smoothstep(0.75, 0.95, v));
        for (let x = 0; x < TEX_SIZE; x++) {
          const u = x / (TEX_SIZE - 1);
          const tip = smoothstep(0.0, 0.14, u) * (1 - smoothstep(0.86, 1.0, u));
          buf[y * TEX_SIZE + x] = clamp(fbm(u * 6.0, v * 4.0, sOff, 3) * env * tip * 1.35, 0, 1);
        }
      }
    }
  } else if (n.type === "warp") {
    const inc = getIncomingEdge(graph, nodeId, "tex");
    const src = inc ? evalScalarMask(graph, inc.from, effectSeed, libCache, depth + 1, memo) : null;
    const freq = p.freq ?? 4.0;
    const strength = p.strength ?? 0.16;
    const seed = p.seed ?? 0.9;
    const flow = p.flow ?? 0.6;
    for (let y = 0; y < TEX_SIZE; y++) {
      const v = y / (TEX_SIZE - 1);
      for (let x = 0; x < TEX_SIZE; x++) {
        const u = x / (TEX_SIZE - 1);
        const dx = (fbm(u * freq, v * freq, seed + sOff, 2) - 0.5) * strength;
        const dy = (fbm(u * freq + 3.1, v * freq, seed + sOff + 2.7, 2) - 0.5) * strength;
        if (src) {
          const sx = clamp(Math.round((u + dx * flow) * (TEX_SIZE - 1)), 0, TEX_SIZE - 1);
          const sy = clamp(Math.round((v + dy) * (TEX_SIZE - 1)), 0, TEX_SIZE - 1);
          buf[y * TEX_SIZE + x] = src[sy * TEX_SIZE + sx];
        } else {
          buf[y * TEX_SIZE + x] = clamp(0.5 + dx * 3.0, 0, 1);
        }
      }
    }
  } else if (n.type === "combine") {
    const incA = getIncomingEdge(graph, nodeId, "tex");
    const incB = getIncomingEdge(graph, nodeId, "col") || getIncomingEdges(graph, nodeId, "tex")[1] || null;
    const a = incA ? evalScalarMask(graph, incA.from, effectSeed, libCache, depth + 1, memo) : null;
    const b = incB && incB !== incA ? evalScalarMask(graph, incB.from, effectSeed, libCache, depth + 1, memo) : null;
    const mode = p.mode || "mul";
    const mix = clamp(p.mix ?? 0.65, 0, 1);
    const invB = (p.invertB ?? 0) >= 0.5;
    for (let i = 0; i < TEX_SIZE * TEX_SIZE; i++) {
      const va = a ? a[i] : 0.5;
      const vbRaw = b ? b[i] : 0.5;
      const vb = invB ? 1.0 - vbRaw : vbRaw;
      let res = va;
      if (mode === "add") res = clamp(va + vb * mix, 0, 1);
      else if (mode === "sub") res = clamp(va - vb * mix, 0, 1);
      else if (mode === "max") res = Math.max(va, vb * mix);
      else if (mode === "screen") res = 1.0 - (1.0 - va) * (1.0 - vb * mix);
      else res = lerp(va, va * vb, mix);
      buf[i] = clamp(res, 0, 1);
    }
  } else if (n.type === "erosion" || n.type === "layer3d") {
    const inc = getIncomingEdge(graph, nodeId, "tex");
    const src = inc ? evalScalarMask(graph, inc.from, effectSeed, libCache, depth + 1, memo) : null;
    if (src) {
      buf.set(src);
    } else {
      for (let y = 0; y < TEX_SIZE; y++) {
        const v = y / (TEX_SIZE - 1);
        for (let x = 0; x < TEX_SIZE; x++) {
          buf[y * TEX_SIZE + x] = Math.sin((x / (TEX_SIZE - 1)) * Math.PI) * (1 - smoothstep(0.18, 0.45, Math.abs(v - 0.5)));
        }
      }
    }
  }

  memo.set(nodeId, buf);
  return buf;
}

/**
 * Finds the upstream `lib_tex` node if a chain is purely `lib_tex -> (erosion|layer3d)*`,
 * enabling zero-downscale 512x512 direct passthrough into WebGPU textures.
 */
function findDirectLibTexNode(graph, nodeId, depth = 0) {
  if (depth > 4) return null;
  const n = getNode(graph, nodeId);
  if (!n) return null;
  if (n.type === "lib_tex") return n;
  if (n.type === "erosion" || n.type === "layer3d") {
    const inc = getIncomingEdge(graph, nodeId, "tex");
    return inc ? findDirectLibTexNode(graph, inc.from, depth + 1) : null;
  }
  return null;
}

/**
 * Evaluates a graph node into an RGBA Uint8Array texture descriptor:
 *   { rgba: Uint8Array, width: number, height: number, isPacked: boolean }
 */
export function evalMaskRGBA(graph, nodeId, effectSeed = 1337, libCache = null) {
  const directLib = findDirectLibTexNode(graph, nodeId);
  if (directLib && libCache) {
    const aid = directLib.p?.assetId || "brushes/slash_sumie_dry_512";
    const entry = lookupLibEntry(libCache, aid);
    if (entry) {
      const pass = passthroughLibEntry(entry, aid, directLib.p || {});
      if (pass) return pass;
    }
  }

  const memo = new Map();
  const rBuf = evalScalarMask(graph, nodeId, effectSeed, libCache, 0, memo);
  if (!rBuf) {
    const empty = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
    return { rgba: empty, width: TEX_SIZE, height: TEX_SIZE, isPacked: false };
  }
  const sOff = seedOffset(effectSeed, nodeId);
  return buildPackedProcedural(rBuf, sOff, TEX_SIZE, TEX_SIZE);
}

/**
 * Returns all `layer3d` nodes wired directly to `output3d`.
 */
export function getOutputLayers(graph) {
  const out = (graph?.nodes || []).find((n) => n.type === "output3d");
  if (!out) return [];
  const seen = new Set();
  const list = [];
  for (const e of graph.edges || []) {
    if (e.to === out.id && !seen.has(e.from)) {
      const n = getNode(graph, e.from);
      if (n && n.type === "layer3d") {
        seen.add(n.id);
        list.push(n);
      }
    }
  }
  return list;
}

/**
 * Returns all `particles3d` emitter configs wired to `output3d`.
 */
export function getParticleEmitters(graph) {
  const out = (graph?.nodes || []).find((n) => n.type === "output3d");
  if (!out) return [];
  const d = NODE_DEFS.particles3d.defaults;
  const seen = new Set();
  const list = [];
  for (const e of graph.edges || []) {
    if (e.to === out.id && !seen.has(e.from)) {
      const n = getNode(graph, e.from);
      if (n && n.type === "particles3d") {
        seen.add(n.id);
        const p = n.p || {};
        list.push({
          id: n.id,
          title: n.title || n.id,
          mode: Math.round(p.mode ?? d.mode),
          count: Math.max(0, Math.round(p.count ?? d.count)),
          speed: p.speed ?? d.speed,
          curl: p.curl ?? d.curl,
          size: p.size ?? d.size,
          stretch: p.stretch ?? d.stretch,
          blend: p.blend || d.blend,
          spriteId: p.spriteId || d.spriteId,
          hex: p.hex || d.hex,
          hdrBoost: p.hdrBoost ?? d.hdrBoost,
          radius: p.radius ?? d.radius,
          yOff: p.yOff ?? d.yOff,
          pitch: p.pitch ?? d.pitch,
          roll: p.roll ?? d.roll,
          yawOff: p.yawOff ?? d.yawOff,
          delay: p.delay ?? d.delay,
          dur: p.dur ?? d.dur,
          alpha: p.alpha ?? d.alpha,
          curve: p.curve ?? graph?.meta?.curve ?? "anime_snap",
        });
      }
    }
  }
  return list;
}

/**
 * Returns merged impact & post-process settings from any `impact_fx` node wired to `output3d`.
 */
export function getImpactSettings(graph) {
  const d = NODE_DEFS.impact_fx.defaults;
  const base = {
    impactTime: d.impactTime,
    shakeAmp: d.shakeAmp,
    flashAmt: d.flashAmt,
    chromAmt: d.chromAmt,
    bloomStrength: d.bloomStrength,
    bloomThreshold: d.bloomThreshold,
    bloomKnee: 0.35,
    impactFrameAmt: d.impactFrameAmt ?? 0.0,
    colorGrade: d.colorGrade || "neutral",
  };
  const out = (graph?.nodes || []).find((n) => n.type === "output3d");
  if (!out) return base;
  for (const e of graph.edges || []) {
    if (e.to === out.id) {
      const n = getNode(graph, e.from);
      if (n && n.type === "impact_fx") {
        const p = n.p || {};
        base.impactTime = p.impactTime ?? base.impactTime;
        base.shakeAmp = p.shakeAmp ?? base.shakeAmp;
        base.flashAmt = p.flashAmt ?? base.flashAmt;
        base.chromAmt = p.chromAmt ?? base.chromAmt;
        base.bloomStrength = p.bloomStrength ?? base.bloomStrength;
        base.bloomThreshold = p.bloomThreshold ?? base.bloomThreshold;
        base.bloomKnee = p.bloomKnee ?? base.bloomKnee;
        base.impactFrameAmt = p.impactFrameAmt ?? base.impactFrameAmt;
        base.colorGrade = p.colorGrade || base.colorGrade;
        break;
      }
    }
  }
  return base;
}

function findUpstreamErosion(graph, nodeId, depth = 0) {
  if (depth > 4) return null;
  const n = getNode(graph, nodeId);
  if (!n) return null;
  if (n.type === "erosion") return n;
  const inc = getIncomingEdge(graph, nodeId, "tex");
  return inc ? findUpstreamErosion(graph, inc.from, depth + 1) : null;
}

function scaleRgb(rgb, k) {
  return [clamp(rgb[0] * k, 0, 1), clamp(rgb[1] * k, 0, 1), clamp(rgb[2] * k, 0, 1)];
}

function mixRgb(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/**
 * Resolves exact uniform-ready layer parameters matching `shaders.js` uLayer (176B):
 *   color0 (darkInk.rgb, hdrBoost)
 *   color1 (midTone.rgb, rampMode)
 *   color2 (brightEdge.rgb, coreBias)
 *   color3 (hotCore.rgb, alpha)
 *   params0 (radius, widthMul, life, spinDir)
 *   params1 (yawOff, roll, pitch, yOff)
 *   params2 (erosion, erosionSoft, distort, shapeId)
 *   params3 (scrollU, scrollV, fresnelPow, fresnelAmt)
 *   params4 (blendMode, darkness, packedMode, groundFade)
 *   params5 (seed, playTime, uvScaleU, uvScaleV)
 *   params6 (vtxDisp, burnWidth, rgbSplit, refractAmt)
 */
export function resolveLayerParams(graph, layerNode, elementId = "node", darkness = 0.0) {
  const lp = layerNode?.p || {};
  const d = NODE_DEFS.layer3d.defaults;
  const dark = clamp(Number(darkness) || 0, 0, 1);

  const shape = lp.shape || d.shape;
  const shapeId = SHAPE_TO_ID[shape] ?? 0;
  const blend = lp.blend || d.blend;
  const blendMode = blend === "alpha" ? 1.0 : 0.0;

  // Color resolution (element override > color_ramp > color > layer.p.hex)
  const colEdge = layerNode ? getIncomingEdge(graph, layerNode.id, "col") : null;
  const colNode = colEdge ? getNode(graph, colEdge.from) : null;

  let darkInk = hexToRgb("#12081c");
  let midTone = hexToRgb(lp.hex || d.hex);
  let brightEdge = mixRgb(midTone, [1, 1, 1], 0.45);
  let hotCore = [1.0, 1.0, 1.0];
  let coreBias = 0.60;
  let hdrBoost = lp.intensity ?? d.intensity;
  let rampMode = 0.0;

  if (colNode && colNode.type === "color_ramp") {
    const cp = colNode.p || {};
    const cd = NODE_DEFS.color_ramp.defaults;
    darkInk = hexToRgb(cp.darkHex || cd.darkHex);
    midTone = hexToRgb(cp.midHex || cd.midHex);
    brightEdge = hexToRgb(cp.brightHex || cd.brightHex);
    hotCore = hexToRgb(cp.coreHex || cd.coreHex);
    coreBias = cp.coreBias ?? cd.coreBias;
    hdrBoost = cp.hdrBoost ?? cd.hdrBoost;
    rampMode = 1.0;
  } else if (colNode && colNode.type === "color") {
    const cp = colNode.p || {};
    midTone = hexToRgb(cp.hex || lp.hex || d.hex);
    darkInk = scaleRgb(midTone, 0.14);
    brightEdge = mixRgb(midTone, [1, 1, 1], 0.48);
    hotCore = mixRgb(midTone, [1, 1, 1], 0.88);
    hdrBoost = cp.intensity ?? lp.intensity ?? d.intensity;
    rampMode = 1.0;
  } else if (blendMode > 0.5) {
    darkInk = hexToRgb(lp.hex || "#14101a");
    midTone = scaleRgb(darkInk, 1.15);
    brightEdge = mixRgb(darkInk, [0.92, 0.94, 0.98], 0.55);
    hotCore = [1.0, 1.0, 1.0];
    rampMode = 1.0;
  }

  // Element override tinting
  if (elementId && elementId !== "node") {
    const el = ELEMENTS.find((e) => e.id === elementId);
    if (el && el.rgb) {
      if (blendMode > 0.5) {
        darkInk = scaleRgb(el.rgb, 0.12);
        midTone = scaleRgb(el.rgb, 0.30);
        brightEdge = mixRgb(el.rgb, [0.95, 0.96, 1.0], 0.40);
      } else {
        darkInk = scaleRgb(el.rgb, 0.18);
        midTone = el.rgb.slice();
        brightEdge = mixRgb(el.rgb, [1, 1, 1], 0.48);
        hotCore = mixRgb(el.rgb, [1, 1, 1], 0.86);
      }
      rampMode = 1.0;
    }
  }

  // Darkness modulation
  if (dark > 0.0) {
    darkInk = scaleRgb(darkInk, lerp(1.0, 0.25, dark));
    midTone = scaleRgb(midTone, lerp(1.0, 0.58, dark));
    hdrBoost *= lerp(1.0, 0.72, dark);
  }

  // Upstream erosion node extraction
  const texEdge = layerNode ? getIncomingEdge(graph, layerNode.id, "tex") : null;
  const erodeNode = texEdge ? findUpstreamErosion(graph, texEdge.from) : null;
  const ep = erodeNode?.p || {};
  const ed = NODE_DEFS.erosion.defaults;

  const erosion = erodeNode ? (ep.erosion ?? ed.erosion) : 0.22;
  const erosionSoft = erodeNode ? (ep.softness ?? ed.softness) : 0.12;
  const distort = erodeNode ? (ep.distort ?? ed.distort) : 0.06;
  const scrollU = erodeNode ? (ep.scrollU ?? ed.scrollU) : 0.35;
  const scrollV = erodeNode ? (ep.scrollV ?? ed.scrollV) : 0.05;
  const fresnelAmt = erodeNode ? (ep.fresnel ?? ed.fresnel) : (shape === "dome" ? 0.95 : 0.35);
  const fresnelPow = erodeNode ? (ep.fresnelPow ?? ed.fresnelPow) : 2.3;
  const vtxDisp = erodeNode ? (ep.vtxDisp ?? ed.vtxDisp ?? 0.0) : 0.0;
  const burnWidth = erodeNode ? (ep.burnWidth ?? ed.burnWidth ?? 0.0) : 0.0;
  const rgbSplit = erodeNode ? (ep.rgbSplit ?? ed.rgbSplit ?? 0.0) : 0.0;
  const refractAmt = erodeNode ? (ep.refractAmt ?? ed.refractAmt ?? 0.0) : 0.0;

  return {
    shape,
    shapeId,
    blend,
    blendMode,
    darkInk,
    midTone,
    brightEdge,
    hotCore,
    colorRgb: midTone,
    hex: lp.hex || d.hex,
    hdrBoost,
    rampMode,
    coreBias,
    intensity: lp.intensity ?? d.intensity,
    alpha: lp.alpha ?? d.alpha,
    radius: lp.radius ?? d.radius,
    widthMul: lp.widthMul ?? d.widthMul,
    spinDir: (lp.spinDir ?? d.spinDir) < 0 ? -1 : 1,
    yawOff: lp.yawOff ?? d.yawOff,
    roll: lp.roll ?? d.roll,
    pitch: lp.pitch ?? d.pitch,
    yOff: lp.yOff ?? d.yOff,
    delay: lp.delay ?? d.delay,
    dur: lp.dur ?? d.dur,
    erosion,
    erosionSoft,
    distort,
    scrollU,
    scrollV,
    fresnelPow,
    fresnelAmt,
    darkness: dark,
    groundFade: lp.groundFade ?? (shape === "dome" ? 1.0 : 0.0),
    uvScaleU: lp.uvScaleU ?? d.uvScaleU,
    uvScaleV: lp.uvScaleV ?? d.uvScaleV,
    vtxDisp,
    burnWidth,
    rgbSplit,
    refractAmt,
    curve: lp.curve ?? graph?.meta?.curve ?? "anime_snap",
  };
}


// ---------------------------------------------------------------------------
// Round 4: lifetime curve presets + graph metadata
// ---------------------------------------------------------------------------

/**
 * Lifetime curve presets. Each has exactly 4 keyframes: [t, scaleMul, alphaMul, erosionAdd, intensityMul].
 * Segments are blended with smoothstep easing; t is clamped to the first/last key outside the range.
 */
export const CURVE_PRESETS = Object.freeze({
  default:      Object.freeze([[0.00, 0.92, 0.00, 0.00, 1.00], [0.20, 1.00, 1.00, 0.00, 1.00], [0.65, 1.02, 1.00, 0.04, 1.00], [1.00, 1.06, 0.00, 0.20, 0.90]]),
  anime_snap:   Object.freeze([[0.00, 0.55, 0.00, 0.00, 1.60], [0.12, 1.08, 1.00, 0.00, 1.50], [0.55, 1.00, 1.00, 0.06, 1.00], [1.00, 1.04, 0.00, 0.34, 0.70]]),
  hitstop_hold: Object.freeze([[0.00, 0.60, 0.00, 0.00, 1.30], [0.22, 1.00, 1.00, 0.00, 1.40], [0.58, 1.02, 1.00, 0.00, 1.30], [1.00, 1.10, 0.00, 0.40, 0.60]]),
  whip_decay:   Object.freeze([[0.00, 0.45, 0.00, 0.00, 1.80], [0.08, 1.12, 1.00, 0.00, 1.60], [0.35, 1.18, 0.70, 0.10, 1.00], [1.00, 1.26, 0.00, 0.45, 0.50]]),
  bell_pulse:   Object.freeze([[0.00, 0.80, 0.00, 0.00, 0.70], [0.45, 1.04, 1.00, 0.00, 1.20], [0.60, 1.06, 1.00, 0.02, 1.20], [1.00, 0.96, 0.00, 0.25, 0.70]]),
  rift_surge:   Object.freeze([[0.00, 0.70, 0.00, 0.00, 0.60], [0.40, 0.88, 0.80, 0.00, 0.90], [0.62, 1.22, 1.00, 0.02, 2.00], [1.00, 1.32, 0.00, 0.38, 0.80]]),
});

const CURVE_NAMES = Object.keys(CURVE_PRESETS);

function normalizeKeys(keys, fallback) {
  if (!Array.isArray(keys) || keys.length < 2) return fallback;
  const out = [];
  for (let i = 0; i < keys.length && out.length < 8; i++) {
    const k = keys[i];
    let a;
    if (Array.isArray(k)) a = k;
    else if (k && typeof k === "object") a = [k.t, k.scale ?? k.scaleMul, k.alpha ?? k.alphaMul, k.erosion ?? k.erosionAdd, k.intensity ?? k.intensityMul];
    else return fallback;
    const fb = fallback[Math.min(i, fallback.length - 1)];
    const num = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== undefined ? Number(v) : d);
    out.push([clamp(num(a[0], fb[0]), 0, 1), num(a[1], fb[1]), num(a[2], fb[2]), num(a[3], fb[3]), num(a[4], fb[4])]);
  }
  out.sort((p, q) => p[0] - q[0]);
  return out;
}

/** Resolves a curve spec (string name | { preset, keys? } | undefined) to a keyframe array. */
export function resolveCurveKeys(curveSpec) {
  let name = "default";
  let keys = null;
  if (typeof curveSpec === "string") name = curveSpec;
  else if (curveSpec && typeof curveSpec === "object") {
    if (typeof curveSpec.preset === "string") name = curveSpec.preset;
    keys = curveSpec.keys;
  }
  const base = CURVE_PRESETS[name] || CURVE_PRESETS.default;
  return keys ? normalizeKeys(keys, base) : base;
}

/**
 * Samples a lifetime curve into a Float32Array(samples * 4) of
 * (scaleMul, alphaMul, erosionAdd, intensityMul) for t = i/(samples-1) in [0, 1].
 */
export function evalCurveTable(curveSpec, samples = 16) {
  const n = Math.max(1, Math.min(1024, Math.floor(Number(samples)) || 16));
  const keys = resolveCurveKeys(curveSpec);
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1);
    let a = keys[0];
    let b = keys[keys.length - 1];
    let u = 0;
    if (t <= keys[0][0]) b = a;
    else if (t >= keys[keys.length - 1][0]) a = b;
    else {
      for (let k = 0; k < keys.length - 1; k++) {
        if (t >= keys[k][0] && t <= keys[k + 1][0]) {
          a = keys[k];
          b = keys[k + 1];
          const span = b[0] - a[0];
          u = span > 1e-6 ? (t - a[0]) / span : 1;
          u = u * u * (3 - 2 * u);
          break;
        }
      }
    }
    for (let c = 0; c < 4; c++) out[i * 4 + c] = lerp(a[c + 1], b[c + 1], u);
  }
  return out;
}

const STAGE_ENVS_LOCAL = ["studio", "daylight", "night"];
const DUMMY_ANIMS_LOCAL = ["idle", "slash", "spin", "dive"];

/**
 * Returns sanitized global preset metadata from `graph.meta`:
 *   { stageEnv, dummyAnim, vfxLight:{color,intensity,radius}, groundDecal:{enabled,color,radius}, curve }
 */
export function getGraphMeta(graph) {
  const m = graph?.meta || {};
  const vl = m.vfxLight || {};
  const gd = m.groundDecal || {};
  const hex = (v, d) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
  return {
    stageEnv: STAGE_ENVS_LOCAL.includes(m.stageEnv) ? m.stageEnv : "studio",
    dummyAnim: DUMMY_ANIMS_LOCAL.includes(m.dummyAnim) ? m.dummyAnim : "slash",
    vfxLight: {
      color: hex(vl.color, "#ffffff"),
      intensity: clamp(Number.isFinite(Number(vl.intensity)) ? Number(vl.intensity) : 1.0, 0, 8),
      radius: clamp(Number.isFinite(Number(vl.radius)) ? Number(vl.radius) : 3.0, 0.1, 20),
    },
    groundDecal: {
      enabled: !!gd.enabled,
      color: hex(gd.color, "#000000"),
      radius: clamp(Number.isFinite(Number(gd.radius)) ? Number(gd.radius) : 1.0, 0.1, 20),
    },
    curve: typeof m.curve === "string" && CURVE_PRESETS[m.curve] ? m.curve : "anime_snap",
  };
}

/**
 * Evaluates a whole graph into render-ready descriptors:
 *   { layers: [{ node, id, params (with .curve) }], emitters (with .curve), impact, meta }
 */
export function evaluateGraph(graph, elementId = "node", darkness = 0.0) {
  const meta = getGraphMeta(graph);
  const layers = getOutputLayers(graph).map((node) => {
    const params = resolveLayerParams(graph, node, elementId, darkness);
    return { id: node.id, title: node.title || node.id, node, params, curve: params.curve };
  });
  const emitters = getParticleEmitters(graph);
  return { layers, emitters, impact: getImpactSettings(graph), meta, stageEnv: meta.stageEnv, dummyAnim: meta.dummyAnim, vfxLight: meta.vfxLight, groundDecal: meta.groundDecal };
}
