/**
 * Toram VFX Studio — Presets, Node Definitions & Deterministic Mutator
 * Runs identically in Browser ES Modules and Node.js ESM (zero DOM calls).
 */

export const TEX_SIZE = 256;
export const TL_DUR = 1.20;

export const SHAPE_TO_ID = Object.freeze({
  crescent: 0,
  swirl: 1,
  ring: 2,
  glow: 3,
  dome: 4,
  cone: 5,
  arc_bolt: 6,
});

export const PARTICLE_MODES = Object.freeze({
  burst: 0,
  arc: 1,
  vortex: 2,
  ink_flecks: 3,
});

export const ELEMENTS = [
  { id: "node",   label: "ตามโหนด", hex: null,      rgb: null },
  { id: "void",   label: "มืด/ม่วง", hex: "#9b59f6", rgb: [0.58, 0.22, 0.96] },
  { id: "fire",   label: "ไฟ",       hex: "#ff7426", rgb: [1.00, 0.42, 0.12] },
  { id: "bolt",   label: "สายฟ้า",   hex: "#38bdf8", rgb: [0.22, 0.74, 1.00] },
  { id: "ice",    label: "น้ำแข็ง",  hex: "#7dd3fc", rgb: [0.52, 0.86, 1.00] },
  { id: "arcane", label: "อาคม",     hex: "#2dd4bf", rgb: [0.18, 0.86, 0.75] },
  { id: "blood",  label: "เลือด",    hex: "#e11d48", rgb: [0.92, 0.14, 0.28] },
  { id: "wind",   label: "ลม",       hex: "#a3e635", rgb: [0.62, 0.92, 0.28] },
];

export const BUILTIN_PRESETS = [
  "slash_v6",
  "ink_katana",
  "cyan_crescent",
  "emerald_vortex",
  "storm",
  "inferno",
  "arcane",
  "void_pierce",
  "dimensional_rift",
  "sakuga_impact",
  "solar_judgment",
  "eclipse_phantom",
  "monsoon_blade",
  "monsoon_horizon",
  "monsoon_eclipse",
];

export const NODE_DEFS = {
  // === Generator Nodes ===
  slash_arc: {
    cat: "gen",
    title: "Slash Arc",
    color: "#4da3e8",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: { thickness: 0.28, taper: 1.4, arcLen: 0.78, soft: 0.35 },
  },
  brush: {
    cat: "gen",
    title: "Brush",
    color: "#4da3e8",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: { streaks: 14, freq: 6.5, seed: 1.7, contrast: 1.45 },
  },
  noise: {
    cat: "gen",
    title: "Noise",
    color: "#4da3e8",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: { scale: 4.5, octaves: 3, seed: 2.3, contrast: 1.35 },
  },
  voronoi: {
    cat: "gen",
    title: "Voronoi",
    color: "#4da3e8",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: { cells: 6, invert: 0, edge: 0.18, seed: 3.1 },
  },
  gradient: {
    cat: "gen",
    title: "Gradient",
    color: "#4da3e8",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: { mode: 0, inner: 0.18, outer: 0.85, power: 1.6 },
  },
  lib_tex: {
    cat: "gen",
    title: "Library Tex",
    color: "#6cc490",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: { assetId: "brushes/slash_sumie_dry_512", channel: "luma", invert: 0, contrast: 1.0 },
  },

  // === Modifier / Shading Nodes ===
  warp: {
    cat: "mod",
    title: "UV Warp",
    color: "#e0af68",
    hasInTex: true,
    hasInCol: false,
    hasOut: true,
    defaults: { strength: 0.16, freq: 4.0, seed: 0.9, flow: 0.6 },
  },
  combine: {
    cat: "mod",
    title: "Combine",
    color: "#e0af68",
    hasInTex: true,
    hasInCol: true,
    hasOut: true,
    defaults: { mode: "mul", mix: 0.65, invertB: 0 },
  },
  erosion: {
    cat: "mod",
    title: "Erosion",
    color: "#d19a66",
    hasInTex: true,
    hasInCol: false,
    hasOut: true,
    defaults: {
      scrollU: 0.45,
      scrollV: 0.08,
      erosion: 0.32,
      softness: 0.12,
      distort: 0.10,
      fresnel: 0.65,
      fresnelPow: 2.4,
      vtxDisp: 0.0,
      burnWidth: 0.0,
      rgbSplit: 0.0,
      refractAmt: 0.0,
    },
  },
  color: {
    cat: "mod",
    title: "Color",
    color: "#d19a66",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: { hex: "#8e34f2", intensity: 1.35 },
  },
  color_ramp: {
    cat: "mod",
    title: "Color Ramp",
    color: "#c678dd",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: {
      darkHex: "#140824",
      midHex: "#6d28d9",
      brightHex: "#c084fc",
      coreHex: "#ffffff",
      coreBias: 0.62,
      hdrBoost: 2.4,
    },
  },

  // === 3D Output & FX Nodes ===
  layer3d: {
    cat: "3d",
    title: "Layer 3D",
    color: "#7aa2f7",
    hasInTex: true,
    hasInCol: true,
    hasOut: true,
    defaults: {
      shape: "crescent",
      blend: "add",
      radius: 1.48,
      widthMul: 0.82,
      pitch: 0.25,
      roll: 0.0,
      yawOff: 0.0,
      yOff: 0.0,
      spinDir: 1,
      delay: 0.0,
      dur: 0.42,
      intensity: 1.35,
      alpha: 1.0,
      hex: "#8e34f2",
      uvScaleU: 1.0,
      uvScaleV: 1.0,
      groundFade: 0,
    },
  },
  particles3d: {
    cat: "3d",
    title: "Particles 3D",
    color: "#56b6c2",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: {
      mode: 1,
      count: 240,
      speed: 2.8,
      curl: 1.4,
      size: 0.14,
      stretch: 2.6,
      blend: "add",
      spriteId: "particles/spark_01",
      hex: "#e0c3fc",
      hdrBoost: 2.8,
      radius: 1.35,
      yOff: 0.0,
      pitch: 0.22,
      roll: -0.10,
      yawOff: 0.0,
      delay: 0.02,
      dur: 0.58,
      alpha: 0.95,
    },
  },
  impact_fx: {
    cat: "3d",
    title: "Impact FX",
    color: "#e06c75",
    hasInTex: false,
    hasInCol: false,
    hasOut: true,
    defaults: {
      impactTime: 0.16,
      shakeAmp: 0.06,
      flashAmt: 0.22,
      chromAmt: 0.008,
      bloomStrength: 0.85,
      bloomThreshold: 0.92,
      impactFrameAmt: 0.0,
      colorGrade: "neutral",
    },
  },
  output3d: {
    cat: "3d",
    title: "Output 3D",
    color: "#9aa0b0",
    hasInTex: true,
    hasInCol: false,
    hasOut: false,
    defaults: {},
  },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const round3 = (v) => Math.round(v * 1000) / 1000;

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Returns a fresh preset node graph for one of the 10 BUILTIN_PRESETS.
 * Every lib_tex.assetId and particles3d.spriteId is verified against assets/vfx_library/index.json.
 */
function buildPresetCore(name) {
  switch (name) {
    case "solar_judgment":
      // Solar Judgment Cleave — daylight stage, golden-amber burn line, hitstop-hold timing, warm light + ground scorch
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Sumi-e Dry",    p: { assetId: "brushes/slash_sumie_dry_512", channel: "luma", invert: 0, contrast: 1.40 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Double Edge",   p: { assetId: "brushes/slash_double_edge_512", channel: "luma", invert: 0, contrast: 1.34 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Solar Burn",    p: { scrollU: 0.40, scrollV: 0.06, erosion: 0.32, softness: 0.05, distort: 0.09, fresnel: 0.90, fresnelPow: 2.2, vtxDisp: 0.14, burnWidth: 0.11, rgbSplit: 0.006, refractAmt: 0.012 } },
          { id: "n4", type: "color_ramp", x: 210, y: 150, title: "Amber Gold",    p: { darkHex: "#2a1204", midHex: "#d97706", brightHex: "#fbbf24", coreHex: "#fffbeb", coreBias: 0.66, hdrBoost: 2.10 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Charred Ink",  p: { darkHex: "#0b0806", midHex: "#2a1a10", brightHex: "#7c4a1e", coreHex: "#f59e0b", coreBias: 0.74, hdrBoost: 1.10 } },
          { id: "n6", type: "layer3d",    x: 410, y: 16,  title: "Char Wash",     p: { shape: "crescent", blend: "alpha", radius: 1.74, widthMul: 1.00, pitch: 0.26, roll: -0.18, yawOff: 0.0,  yOff: 0.04, spinDir: 1, delay: 0.0,  dur: 0.52, intensity: 1.04, alpha: 0.94, hex: "#1a0f08", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n7", type: "layer3d",    x: 410, y: 146, title: "Solar Edge",    p: { shape: "crescent", blend: "add",   radius: 1.68, widthMul: 0.66, pitch: 0.26, roll: -0.18, yawOff: 0.02, yOff: 0.04, spinDir: 1, delay: 0.02, dur: 0.44, intensity: 1.45, alpha: 1.0,  hex: "#fbbf24", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n8", type: "layer3d",    x: 410, y: 276, title: "Scorch Ring",   p: { shape: "ring",     blend: "add",   radius: 1.60, widthMul: 0.60, pitch: 1.48, roll: 0.0,   yawOff: 0.0,  yOff: 0.0,  spinDir: 1, delay: 0.10, dur: 0.50, intensity: 1.20, alpha: 0.86, hex: "#f59e0b", uvScaleU: 2.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "particles3d", x: 410, y: 406, title: "Gold Embers", p: { mode: 1, count: 190, speed: 4.2, curl: 1.4, size: 0.15, stretch: 3.4, blend: "add", spriteId: "particles/spark_01", hex: "#fcd34d", hdrBoost: 2.2, radius: 1.50, yOff: 0.04, pitch: 0.26, roll: -0.18, yawOff: 0.0, delay: 0.04, dur: 0.58, alpha: 0.96 } },
          { id: "n10", type: "impact_fx",  x: 410, y: 526, title: "Solar Impact", p: { impactTime: 0.12, shakeAmp: 0.075, flashAmt: 0.26, chromAmt: 0.006, bloomStrength: 0.70, bloomThreshold: 0.95 } },
          { id: "out", type: "output3d",   x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n5", to: "n6", port: "col" },
          { from: "n2", to: "n7", port: "tex" },
          { from: "n4", to: "n7", port: "col" },
          { from: "n3", to: "n8", port: "tex" },
          { from: "n4", to: "n8", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
        ],
      };

    case "eclipse_phantom":
      // Eclipse Phantom Waltz — night stage, obsidian/violet double crescent + grab-pass refraction + shockwave ring + cool violet light
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Anime Sharp",   p: { assetId: "brushes/slash_anime_sharp_512", channel: "luma", invert: 0, contrast: 1.30 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Plasma Tear",   p: { assetId: "noise/ridged_plasma_512", channel: "luma", invert: 0, contrast: 1.34 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Phantom Erode", p: { scrollU: 0.55, scrollV: 0.10, erosion: 0.30, softness: 0.06, distort: 0.12, fresnel: 1.05, fresnelPow: 2.3, vtxDisp: 0.12, burnWidth: 0.07, rgbSplit: 0.014, refractAmt: 0.050 } },
          { id: "n4", type: "color_ramp", x: 210, y: 150, title: "Obsidian Ink", p: { darkHex: "#05030a", midHex: "#1a0b33", brightHex: "#4c1d95", coreHex: "#8b5cf6", coreBias: 0.74, hdrBoost: 1.10 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Violet Edge",  p: { darkHex: "#0f051c", midHex: "#6d28d9", brightHex: "#a78bfa", coreHex: "#f5f3ff", coreBias: 0.66, hdrBoost: 2.30 } },
          { id: "n6", type: "layer3d",    x: 410, y: 16,  title: "Obsidian Crescent", p: { shape: "crescent", blend: "alpha", radius: 1.70, widthMul: 0.98, pitch: 0.26, roll: -0.16, yawOff: 0.0,  yOff: 0.02, spinDir: 1,  delay: 0.0,  dur: 0.56, intensity: 1.00, alpha: 0.94, hex: "#0a0614", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n7", type: "layer3d",    x: 410, y: 146, title: "Violet Crescent",   p: { shape: "crescent", blend: "add",   radius: 1.62, widthMul: 0.64, pitch: 0.26, roll: -0.16, yawOff: 0.0,  yOff: 0.02, spinDir: 1,  delay: 0.02, dur: 0.46, intensity: 1.50, alpha: 1.0,  hex: "#8b5cf6", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n8", type: "layer3d",    x: 410, y: 276, title: "Reverse Crescent",  p: { shape: "crescent", blend: "add",   radius: 1.58, widthMul: 0.58, pitch: 0.26, roll: 0.16,  yawOff: 3.14, yOff: 0.02, spinDir: -1, delay: 0.10, dur: 0.46, intensity: 1.30, alpha: 0.94, hex: "#a78bfa", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "layer3d",    x: 410, y: 406, title: "Refract Dome",      p: { shape: "dome",     blend: "add",   radius: 1.50, widthMul: 0.90, pitch: 0.10, roll: 0.0,   yawOff: 0.0,  yOff: -0.08, spinDir: 1, delay: 0.04, dur: 0.64, intensity: 0.80, alpha: 0.70, hex: "#7c3aed", uvScaleU: 1.2, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n10", type: "layer3d",   x: 410, y: 536, title: "Waltz Shockwave",   p: { shape: "ring",     blend: "add",   radius: 1.80, widthMul: 0.60, pitch: 1.48, roll: 0.0,   yawOff: 0.0,  yOff: 0.0,  spinDir: 1,  delay: 0.14, dur: 0.54, intensity: 1.25, alpha: 0.86, hex: "#c4b5fd", uvScaleU: 2.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n11", type: "particles3d", x: 410, y: 666, title: "Phantom Motes",   p: { mode: 2, count: 200, speed: 3.2, curl: 1.8, size: 0.14, stretch: 3.0, blend: "add", spriteId: "particles/spark_05", hex: "#c4b5fd", hdrBoost: 2.3, radius: 1.50, yOff: 0.02, pitch: 0.22, roll: -0.12, yawOff: 0.0, delay: 0.04, dur: 0.64, alpha: 0.94 } },
          { id: "n12", type: "impact_fx",  x: 410, y: 786, title: "Phantom Impact",   p: { impactTime: 0.16, shakeAmp: 0.05, flashAmt: 0.16, chromAmt: 0.010, bloomStrength: 0.90, bloomThreshold: 0.90 } },
          { id: "out", type: "output3d",   x: 620, y: 300, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n4", to: "n6", port: "col" },
          { from: "n1", to: "n7", port: "tex" },
          { from: "n5", to: "n7", port: "col" },
          { from: "n3", to: "n8", port: "tex" },
          { from: "n5", to: "n8", port: "col" },
          { from: "n2", to: "n9", port: "tex" },
          { from: "n5", to: "n9", port: "col" },
          { from: "n3", to: "n10", port: "tex" },
          { from: "n5", to: "n10", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
          { from: "n11", to: "out", port: "tex" },
          { from: "n12", to: "out", port: "tex" },
        ],
      };

    case "dimensional_rift":
      // Dimensional Space-Tear — screen-space refraction + super-heated cyan/magenta burn line + vertex-displaced dome/crescent + RGB split + void sparks
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Plasma Tear",   p: { assetId: "noise/ridged_plasma_512", channel: "luma", invert: 0, contrast: 1.38 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Anime Sharp",   p: { assetId: "brushes/slash_anime_sharp_512", channel: "luma", invert: 0, contrast: 1.30 } },
          { id: "n3", type: "lib_tex",    x: 24,  y: 280, title: "Cracks Mask",   p: { assetId: "noise/worley_cracks_512", channel: "luma", invert: 0, contrast: 1.40 } },
          { id: "n4", type: "erosion",    x: 210, y: 20,  title: "Rift Dome FX",  p: { scrollU: 0.62, scrollV: 0.18, erosion: 0.36, softness: 0.06, distort: 0.16, fresnel: 1.28, fresnelPow: 2.2, vtxDisp: 0.16, burnWidth: 0.095, rgbSplit: 0.018, refractAmt: 0.065 } },
          { id: "n5", type: "erosion",    x: 210, y: 150, title: "Space Tear FX", p: { scrollU: 0.88, scrollV: 0.08, erosion: 0.32, softness: 0.055, distort: 0.14, fresnel: 0.94, fresnelPow: 2.3, vtxDisp: 0.14, burnWidth: 0.085, rgbSplit: 0.014, refractAmt: 0.055 } },
          { id: "n6", type: "color_ramp", x: 210, y: 280, title: "Cyan Rift",     p: { darkHex: "#080418", midHex: "#0891b2", brightHex: "#22d3ee", coreHex: "#e0f2fe", coreBias: 0.62, hdrBoost: 2.05 } },
          { id: "n7", type: "color_ramp", x: 210, y: 400, title: "Magenta Tear",  p: { darkHex: "#14041e", midHex: "#a21caf", brightHex: "#e879f9", coreHex: "#fdf4ff", coreBias: 0.64, hdrBoost: 1.95 } },
          { id: "n8", type: "color_ramp", x: 210, y: 520, title: "Void Ink",      p: { darkHex: "#05020c", midHex: "#17062a", brightHex: "#4c1d95", coreHex: "#67e8f9", coreBias: 0.74, hdrBoost: 1.05 } },
          { id: "n9", type: "layer3d",    x: 410, y: 16,  title: "Rift Dome",     p: { shape: "dome",     blend: "add",   radius: 1.56, widthMul: 0.92, pitch: 0.12, roll: -0.06, yawOff: 0.0,  yOff: -0.10, spinDir: 1,  delay: 0.0,  dur: 0.78, intensity: 1.08, alpha: 0.88, hex: "#22d3ee", uvScaleU: 1.4, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n10", type: "layer3d",   x: 410, y: 146, title: "Space Sheath",  p: { shape: "crescent", blend: "alpha", radius: 1.72, widthMul: 0.96, pitch: 0.24, roll: -0.22, yawOff: 0.0,  yOff: 0.04,  spinDir: 1,  delay: 0.0,  dur: 0.62, intensity: 1.05, alpha: 0.90, hex: "#0b0416", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n11", type: "layer3d",   x: 410, y: 276, title: "Tear Crescent", p: { shape: "crescent", blend: "add",   radius: 1.66, widthMul: 0.76, pitch: 0.24, roll: -0.22, yawOff: 0.02, yOff: 0.04,  spinDir: 1,  delay: 0.02, dur: 0.56, intensity: 1.38, alpha: 0.98, hex: "#e879f9", uvScaleU: 1.1, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n12", type: "particles3d", x: 410, y: 406, title: "Void Sparks", p: { mode: 1, count: 320, speed: 4.1, curl: 1.9, size: 0.12, stretch: 3.6, blend: "add", spriteId: "particles/spark_05", hex: "#67e8f9", hdrBoost: 2.05, radius: 1.52, yOff: 0.02, pitch: 0.22, roll: -0.18, yawOff: 0.0, delay: 0.02, dur: 0.68, alpha: 0.94 } },
          { id: "n13", type: "impact_fx",   x: 410, y: 526, title: "Rift Impact", p: { impactTime: 0.16, shakeAmp: 0.075, flashAmt: 0.18, chromAmt: 0.012, bloomStrength: 0.68, bloomThreshold: 0.98, impactFrameAmt: 0.25, colorGrade: "abyssal" } },
          { id: "out", type: "output3d",    x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n4", port: "tex" },
          { from: "n2", to: "n5", port: "tex" },
          { from: "n4", to: "n9", port: "tex" },
          { from: "n6", to: "n9", port: "col" },
          { from: "n3", to: "n10", port: "tex" },
          { from: "n8", to: "n10", port: "col" },
          { from: "n5", to: "n11", port: "tex" },
          { from: "n7", to: "n11", port: "col" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
          { from: "n11", to: "out", port: "tex" },
          { from: "n12", to: "out", port: "tex" },
          { from: "n13", to: "out", port: "tex" },
        ],
      };

    case "sakuga_impact":
      // Sakuga Impact Cleave — ZZZ-style high-contrast ink slash + stylized impact frame + dramatic vertex bulge + ink splatters + ember sparks
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Sumi-e Dry",    p: { assetId: "brushes/slash_sumie_dry_512", channel: "luma", invert: 0, contrast: 1.42 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Ink Splatter",  p: { assetId: "brushes/ink_splatter_arc_512", channel: "luma", invert: 0, contrast: 1.25 } },
          { id: "n3", type: "lib_tex",    x: 24,  y: 280, title: "Double Edge",   p: { assetId: "brushes/slash_double_edge_512", channel: "luma", invert: 0, contrast: 1.32 } },
          { id: "n4", type: "erosion",    x: 210, y: 20,  title: "Sakuga Bulge",  p: { scrollU: 0.42, scrollV: 0.05, erosion: 0.34, softness: 0.05, distort: 0.10, fresnel: 0.92, fresnelPow: 2.2, vtxDisp: 0.20, burnWidth: 0.065, rgbSplit: 0.012, refractAmt: 0.032 } },
          { id: "n5", type: "erosion",    x: 210, y: 150, title: "Edge Snap",     p: { scrollU: 0.68, scrollV: 0.08, erosion: 0.30, softness: 0.055, distort: 0.09, fresnel: 0.85, fresnelPow: 2.3, vtxDisp: 0.16, burnWidth: 0.075, rgbSplit: 0.014, refractAmt: 0.024 } },
          { id: "n6", type: "color_ramp", x: 210, y: 280, title: "Sakuga Ink",    p: { darkHex: "#09090d", midHex: "#1c1924", brightHex: "#f4f4f5", coreHex: "#ffffff", coreBias: 0.72, hdrBoost: 1.45 } },
          { id: "n7", type: "color_ramp", x: 210, y: 400, title: "Ember Flash",   p: { darkHex: "#240a04", midHex: "#ea580c", brightHex: "#fb923c", coreHex: "#fef08a", coreBias: 0.64, hdrBoost: 1.92 } },
          { id: "n8", type: "layer3d",    x: 410, y: 16,  title: "Ink Cleave",    p: { shape: "crescent", blend: "alpha", radius: 1.72, widthMul: 1.02, pitch: 0.26, roll: -0.20, yawOff: 0.0,  yOff: 0.04,  spinDir: 1,  delay: 0.0,  dur: 0.50, intensity: 1.08, alpha: 0.98, hex: "#0c0c12", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "layer3d",    x: 410, y: 146, title: "Splatter Arc",  p: { shape: "crescent", blend: "alpha", radius: 1.82, widthMul: 0.90, pitch: 0.18, roll: -0.14, yawOff: 0.08, yOff: 0.02,  spinDir: 1,  delay: 0.01, dur: 0.54, intensity: 1.02, alpha: 0.90, hex: "#14141b", uvScaleU: 1.1, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n10", type: "layer3d",   x: 410, y: 276, title: "Ember Edge",    p: { shape: "crescent", blend: "add",   radius: 1.66, widthMul: 0.62, pitch: 0.26, roll: -0.20, yawOff: 0.02, yOff: 0.04,  spinDir: 1,  delay: 0.02, dur: 0.42, intensity: 1.32, alpha: 0.98, hex: "#fb923c", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n11", type: "particles3d", x: 410, y: 406, title: "Ink Splatters", p: { mode: 3, count: 170, speed: 3.9, curl: 1.2, size: 0.19, stretch: 2.8, blend: "alpha", spriteId: "particles/dirt_01", hex: "#0d0d12", hdrBoost: 1.0, radius: 1.52, yOff: 0.02, pitch: 0.24, roll: -0.18, yawOff: 0.0, delay: 0.02, dur: 0.62, alpha: 0.94 } },
          { id: "n12", type: "particles3d", x: 410, y: 526, title: "Ember Sparks",  p: { mode: 1, count: 160, speed: 4.6, curl: 1.6, size: 0.14, stretch: 3.8, blend: "add", spriteId: "particles/spark_01", hex: "#fdba74", hdrBoost: 2.05, radius: 1.48, yOff: 0.04, pitch: 0.26, roll: -0.18, yawOff: 0.0, delay: 0.02, dur: 0.56, alpha: 0.96 } },
          { id: "n13", type: "impact_fx",   x: 410, y: 646, title: "Sakuga Frame",  p: { impactTime: 0.10, shakeAmp: 0.085, flashAmt: 0.34, chromAmt: 0.014, bloomStrength: 0.66, bloomThreshold: 0.96, impactFrameAmt: 0.92, colorGrade: "sakuga" } },
          { id: "out", type: "output3d",    x: 620, y: 260, p: {} },
        ],
        edges: [
          { from: "n1", to: "n4", port: "tex" },
          { from: "n3", to: "n5", port: "tex" },
          { from: "n4", to: "n8", port: "tex" },
          { from: "n6", to: "n8", port: "col" },
          { from: "n2", to: "n9", port: "tex" },
          { from: "n6", to: "n9", port: "col" },
          { from: "n5", to: "n10", port: "tex" },
          { from: "n7", to: "n10", port: "col" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
          { from: "n11", to: "out", port: "tex" },
          { from: "n12", to: "out", port: "tex" },
          { from: "n13", to: "out", port: "tex" },
        ],
      };

    case "ink_katana":
      // Sumi-e Ink Dome — dome + crescent high-contrast black & white ink + radial ink_flecks particles
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Sumi-e Dry",    p: { assetId: "brushes/slash_sumie_dry_512", channel: "luma", invert: 0, contrast: 1.35 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Ink Splatter",  p: { assetId: "brushes/ink_splatter_arc_512", channel: "luma", invert: 0, contrast: 1.15 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Brush Erode",   p: { scrollU: 0.25, scrollV: 0.04, erosion: 0.34, softness: 0.06, distort: 0.08, fresnel: 0.78, fresnelPow: 2.3, vtxDisp: 0.09, burnWidth: 0.035, rgbSplit: 0.006, refractAmt: 0.016 } },
          { id: "n4", type: "erosion",    x: 210, y: 150, title: "Dome Erode",    p: { scrollU: 0.40, scrollV: 0.12, erosion: 0.38, softness: 0.075, distort: 0.12, fresnel: 1.15, fresnelPow: 2.1, vtxDisp: 0.06, burnWidth: 0.04, rgbSplit: 0.004, refractAmt: 0.022 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Ink Ramp",      p: { darkHex: "#0a0a0e", midHex: "#1c1c24", brightHex: "#d8dce6", coreHex: "#ffffff", coreBias: 0.74, hdrBoost: 1.75 } },
          { id: "n6", type: "color_ramp", x: 210, y: 400, title: "Edge White",    p: { darkHex: "#18181f", midHex: "#a8b0c0", brightHex: "#eef2ff", coreHex: "#ffffff", coreBias: 0.60, hdrBoost: 2.30 } },
          { id: "n7", type: "layer3d",    x: 410, y: 16,  title: "Ink Dome",      p: { shape: "dome",     blend: "alpha", radius: 1.62, widthMul: 1.00, pitch: 0.18, roll: -0.08, yawOff: 0.0,  yOff: -0.05, spinDir: 1,  delay: 0.0,  dur: 0.58, intensity: 1.12, alpha: 0.94, hex: "#14141a", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n8", type: "layer3d",    x: 410, y: 146, title: "Katana Ink",    p: { shape: "crescent", blend: "alpha", radius: 1.70, widthMul: 0.96, pitch: 0.28, roll: -0.18, yawOff: 0.0,  yOff: 0.04,  spinDir: 1,  delay: 0.01, dur: 0.48, intensity: 1.08, alpha: 0.96, hex: "#0e0e14", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "layer3d",    x: 410, y: 276, title: "Razor Edge",    p: { shape: "crescent", blend: "add",   radius: 1.65, widthMul: 0.58, pitch: 0.28, roll: -0.18, yawOff: 0.02, yOff: 0.04,  spinDir: 1,  delay: 0.02, dur: 0.36, intensity: 1.48, alpha: 1.0,  hex: "#f8fafc", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n10", type: "particles3d", x: 410, y: 406, title: "Ink Flecks",  p: { mode: 3, count: 290, speed: 3.4, curl: 1.1, size: 0.15, stretch: 2.5, blend: "alpha", spriteId: "particles/dirt_01", hex: "#121218", hdrBoost: 1.0, radius: 1.48, yOff: 0.02, pitch: 0.24, roll: -0.14, yawOff: 0.0, delay: 0.02, dur: 0.62, alpha: 0.92 } },
          { id: "n11", type: "impact_fx",   x: 410, y: 526, title: "Sumi Impact", p: { impactTime: 0.14, shakeAmp: 0.07, flashAmt: 0.28, chromAmt: 0.007, bloomStrength: 0.72, bloomThreshold: 0.95 } },
          { id: "out", type: "output3d",    x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n2", to: "n4", port: "tex" },
          { from: "n4", to: "n7", port: "tex" },
          { from: "n5", to: "n7", port: "col" },
          { from: "n3", to: "n8", port: "tex" },
          { from: "n5", to: "n8", port: "col" },
          { from: "n3", to: "n9", port: "tex" },
          { from: "n6", to: "n9", port: "col" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
          { from: "n11", to: "out", port: "tex" },
        ],
      };

    case "cyan_crescent":
      // Azure Arc Slash — razor cyan crescent + arc_bolt electric streaks + bright cyan sparks
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Anime Sharp",   p: { assetId: "brushes/slash_anime_sharp_512", channel: "luma", invert: 0, contrast: 1.2 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Energy Streaks",p: { assetId: "noise/energy_streaks_512", channel: "luma", invert: 0, contrast: 1.25 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Razor Erode",   p: { scrollU: 0.65, scrollV: 0.05, erosion: 0.28, softness: 0.065, distort: 0.09, fresnel: 0.88, fresnelPow: 2.4, vtxDisp: 0.08, burnWidth: 0.05, rgbSplit: 0.010, refractAmt: 0.016 } },
          { id: "n4", type: "erosion",    x: 210, y: 150, title: "Bolt Erode",    p: { scrollU: 1.15, scrollV: 0.18, erosion: 0.35, softness: 0.05, distort: 0.16, fresnel: 0.58, fresnelPow: 2.1, vtxDisp: 0.05, burnWidth: 0.045, rgbSplit: 0.012, refractAmt: 0.010 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Azure Ramp",    p: { darkHex: "#041c2c", midHex: "#0284c7", brightHex: "#22d3ee", coreHex: "#e0f2fe", coreBias: 0.66, hdrBoost: 2.35 } },
          { id: "n6", type: "color_ramp", x: 210, y: 400, title: "Electric Core", p: { darkHex: "#0b2447", midHex: "#38bdf8", brightHex: "#a5f3fc", coreHex: "#ffffff", coreBias: 0.58, hdrBoost: 2.65 } },
          { id: "n7", type: "layer3d",    x: 410, y: 16,  title: "Azure Slash",   p: { shape: "crescent", blend: "add",   radius: 1.58, widthMul: 0.84, pitch: 0.24, roll: -0.20, yawOff: 0.0,  yOff: 0.0,  spinDir: 1,  delay: 0.0,  dur: 0.46, intensity: 1.55, alpha: 1.0,  hex: "#22d3ee", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n8", type: "layer3d",    x: 410, y: 146, title: "Arc Bolt A",    p: { shape: "arc_bolt", blend: "add",   radius: 1.66, widthMul: 0.70, pitch: 0.30, roll: -0.14, yawOff: 0.18, yOff: 0.04, spinDir: 1,  delay: 0.03, dur: 0.40, intensity: 1.68, alpha: 0.96, hex: "#7dd3fc", uvScaleU: 1.2, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "layer3d",    x: 410, y: 276, title: "Arc Bolt B",    p: { shape: "arc_bolt", blend: "add",   radius: 1.74, widthMul: 0.54, pitch: 0.08, roll: 0.22,  yawOff: -0.24,yOff: 0.08, spinDir: -1, delay: 0.06, dur: 0.36, intensity: 1.42, alpha: 0.88, hex: "#a5f3fc", uvScaleU: 1.4, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n10", type: "particles3d", x: 410, y: 406, title: "Cyan Sparks", p: { mode: 1, count: 320, speed: 4.3, curl: 1.7, size: 0.11, stretch: 3.8, blend: "add", spriteId: "particles/spark_02", hex: "#67e8f9", hdrBoost: 2.55, radius: 1.48, yOff: 0.02, pitch: 0.24, roll: -0.16, yawOff: 0.0, delay: 0.02, dur: 0.54, alpha: 0.96 } },
          { id: "n11", type: "impact_fx",   x: 410, y: 526, title: "Arc Impact",  p: { impactTime: 0.15, shakeAmp: 0.06, flashAmt: 0.18, chromAmt: 0.009, bloomStrength: 0.86, bloomThreshold: 0.91 } },
          { id: "out", type: "output3d",    x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n2", to: "n4", port: "tex" },
          { from: "n3", to: "n7", port: "tex" },
          { from: "n5", to: "n7", port: "col" },
          { from: "n4", to: "n8", port: "tex" },
          { from: "n6", to: "n8", port: "col" },
          { from: "n4", to: "n9", port: "tex" },
          { from: "n6", to: "n9", port: "col" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
          { from: "n11", to: "out", port: "tex" },
        ],
      };

    case "emerald_vortex":
      // Jade Ring Cleave — 360 dark-emerald ring + dome rim + orbiting jade flecks
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Vortex Swirl",  p: { assetId: "noise/swirl_vortex_512", channel: "luma", invert: 0, contrast: 1.25 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Double Edge",   p: { assetId: "brushes/slash_double_edge_512", channel: "luma", invert: 0, contrast: 1.15 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Ring Erode",    p: { scrollU: 0.55, scrollV: 0.10, erosion: 0.28, softness: 0.08, distort: 0.11, fresnel: 0.82, fresnelPow: 2.3, vtxDisp: 0.05, burnWidth: 0.045, rgbSplit: 0.005, refractAmt: 0.014 } },
          { id: "n4", type: "erosion",    x: 210, y: 150, title: "Dome Rim",      p: { scrollU: 0.35, scrollV: 0.08, erosion: 0.34, softness: 0.10, distort: 0.08, fresnel: 1.32, fresnelPow: 2.7, vtxDisp: 0.07, burnWidth: 0.04, rgbSplit: 0.004, refractAmt: 0.020 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Jade Dark",     p: { darkHex: "#041c14", midHex: "#059669", brightHex: "#34d399", coreHex: "#d1fae5", coreBias: 0.64, hdrBoost: 2.25 } },
          { id: "n6", type: "color_ramp", x: 210, y: 400, title: "Emerald Rim",   p: { darkHex: "#062c22", midHex: "#10b981", brightHex: "#6ee7b7", coreHex: "#ecfdf5", coreBias: 0.58, hdrBoost: 2.50 } },
          { id: "n7", type: "layer3d",    x: 410, y: 16,  title: "Jade Ring",     p: { shape: "ring",     blend: "add",   radius: 1.98, widthMul: 0.88, pitch: 0.06, roll: 0.0,   yawOff: 0.0, yOff: -0.32, spinDir: 1,  delay: 0.0,  dur: 0.88, intensity: 1.42, alpha: 0.94, hex: "#10b981", uvScaleU: 2.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n8", type: "layer3d",    x: 410, y: 146, title: "Dark Cleave",   p: { shape: "ring",     blend: "alpha", radius: 2.06, widthMul: 0.98, pitch: 0.06, roll: 0.0,   yawOff: 0.0, yOff: -0.35, spinDir: -1, delay: 0.02, dur: 0.92, intensity: 0.95, alpha: 0.82, hex: "#041c14", uvScaleU: 1.5, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "layer3d",    x: 410, y: 276, title: "Dome Rim",      p: { shape: "dome",     blend: "add",   radius: 1.52, widthMul: 0.82, pitch: 0.0,  roll: 0.0,   yawOff: 0.0, yOff: -0.18, spinDir: 1,  delay: 0.04, dur: 0.78, intensity: 1.24, alpha: 0.82, hex: "#34d399", uvScaleU: 1.5, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n10", type: "particles3d", x: 410, y: 406, title: "Jade Flecks", p: { mode: 2, count: 320, speed: 3.0, curl: 1.6, size: 0.13, stretch: 2.5, blend: "add", spriteId: "particles/star_04", hex: "#6ee7b7", hdrBoost: 2.45, radius: 1.65, yOff: -0.10, pitch: 0.0, roll: 0.0, yawOff: 0.0, delay: 0.0, dur: 0.95, alpha: 0.92 } },
          { id: "n11", type: "impact_fx",   x: 410, y: 526, title: "Vortex Impact",p: { impactTime: 0.18, shakeAmp: 0.05, flashAmt: 0.14, chromAmt: 0.006, bloomStrength: 0.82, bloomThreshold: 0.92 } },
          { id: "out", type: "output3d",    x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n2", to: "n4", port: "tex" },
          { from: "n3", to: "n7", port: "tex" },
          { from: "n5", to: "n7", port: "col" },
          { from: "n3", to: "n8", port: "tex" },
          { from: "n5", to: "n8", port: "col" },
          { from: "n4", to: "n9", port: "tex" },
          { from: "n6", to: "n9", port: "col" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
          { from: "n11", to: "out", port: "tex" },
        ],
      };

    case "storm":
      // Tempest Vortex — dual counter-rotating swirl + curl-noise wind streaks
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Storm Pack",    p: { assetId: "packed/pack_storm_master", channel: "luma", invert: 0, contrast: 1.0 } },
          { id: "n2", type: "brush",      x: 24,  y: 150, title: "Wind Brush",    p: { streaks: 18, freq: 9.0, seed: 1.1, contrast: 1.55 } },
          { id: "n3", type: "gradient",   x: 24,  y: 280, title: "Ground Glow",   p: { mode: 1, inner: 0.05, outer: 0.90, power: 1.8 } },
          { id: "n4", type: "warp",       x: 210, y: 150, title: "Curl Warp",     p: { strength: 0.22, freq: 5.2, seed: 0.6, flow: 1.0 } },
          { id: "n5", type: "erosion",    x: 210, y: 20,  title: "Tempest Erode", p: { scrollU: 0.95, scrollV: 0.24, erosion: 0.42, softness: 0.075, distort: 0.14, fresnel: 0.78, fresnelPow: 2.3, vtxDisp: 0.06, burnWidth: 0.035, rgbSplit: 0.006, refractAmt: 0.018 } },
          { id: "n6", type: "color_ramp", x: 210, y: 280, title: "Tempest Ramp",  p: { darkHex: "#04161c", midHex: "#0f766e", brightHex: "#14b8a6", coreHex: "#99f6e4", coreBias: 0.68, hdrBoost: 1.55 } },
          { id: "n7", type: "layer3d",    x: 410, y: 16,  title: "Wind Swirl A",  p: { shape: "swirl", blend: "add", radius: 1.28, widthMul: 0.92, pitch: 0.08, roll: 0.06,  yawOff: 0.0, yOff: 0.0,   spinDir: 1,  delay: 0.0,  dur: 0.96, intensity: 0.92, alpha: 0.80, hex: "#14b8a6", uvScaleU: 1.2, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n8", type: "layer3d",    x: 410, y: 146, title: "Wind Swirl B",  p: { shape: "swirl", blend: "add", radius: 1.60, widthMul: 0.82, pitch: 0.18, roll: -0.14, yawOff: 1.2, yOff: 0.06,  spinDir: -1, delay: 0.10, dur: 0.92, intensity: 0.72, alpha: 0.68, hex: "#0284c7", uvScaleU: 1.5, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "layer3d",    x: 410, y: 276, title: "Glow Base",     p: { shape: "glow",  blend: "add", radius: 1.68, widthMul: 1.0,  pitch: 0.0,  roll: 0.0,   yawOff: 0.0, yOff: -0.56, spinDir: 1,  delay: 0.0,  dur: 1.05, intensity: 0.36, alpha: 0.48, hex: "#0f766e", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n10", type: "particles3d", x: 410, y: 406, title: "Wind Streaks",p: { mode: 2, count: 340, speed: 3.7, curl: 2.4, size: 0.12, stretch: 4.0, blend: "add", spriteId: "particles/trace_01", hex: "#5eead4", hdrBoost: 1.55, radius: 1.45, yOff: 0.0, pitch: 0.0, roll: 0.0, yawOff: 0.0, delay: 0.0, dur: 1.05, alpha: 0.76 } },
          { id: "n11", type: "impact_fx",   x: 410, y: 526, title: "Storm FX",    p: { impactTime: 0.20, shakeAmp: 0.04, flashAmt: 0.06, chromAmt: 0.005, bloomStrength: 0.56, bloomThreshold: 1.05 } },
          { id: "out", type: "output3d",    x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n5", port: "tex" },
          { from: "n5", to: "n7", port: "tex" },
          { from: "n6", to: "n7", port: "col" },
          { from: "n2", to: "n4", port: "tex" },
          { from: "n4", to: "n8", port: "tex" },
          { from: "n6", to: "n8", port: "col" },
          { from: "n3", to: "n9", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
          { from: "n11", to: "out", port: "tex" },
        ],
      };

    case "inferno":
      // Crimson Flame Cleave — eroded fire crescent + scorched ink base + ground ring + rising embers
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Fire Pack",     p: { assetId: "packed/pack_fire_master", channel: "luma", invert: 0, contrast: 1.0 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Plasma Cracks", p: { assetId: "noise/ridged_plasma_512", channel: "luma", invert: 0, contrast: 1.35 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Flame Erode",   p: { scrollU: 0.72, scrollV: 0.16, erosion: 0.36, softness: 0.085, distort: 0.14, fresnel: 0.72, fresnelPow: 2.2, vtxDisp: 0.08, burnWidth: 0.065, rgbSplit: 0.007, refractAmt: 0.024 } },
          { id: "n4", type: "color_ramp", x: 210, y: 150, title: "Inferno Ramp",  p: { darkHex: "#240804", midHex: "#dc2626", brightHex: "#fb923c", coreHex: "#fbbf24", coreBias: 0.70, hdrBoost: 1.78 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Scorch Ink",    p: { darkHex: "#0f0604", midHex: "#3b1108", brightHex: "#7c2d12", coreHex: "#b45309", coreBias: 0.75, hdrBoost: 1.05 } },
          { id: "n6", type: "layer3d",    x: 410, y: 16,  title: "Ink Scorch",    p: { shape: "crescent", blend: "alpha", radius: 1.62, widthMul: 0.94, pitch: 0.22, roll: -0.10, yawOff: 0.0, yOff: 0.0,   spinDir: 1, delay: 0.0,  dur: 0.58, intensity: 0.95, alpha: 0.86, hex: "#281008", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n7", type: "layer3d",    x: 410, y: 146, title: "Fire Edge",     p: { shape: "crescent", blend: "add",   radius: 1.56, widthMul: 0.84, pitch: 0.22, roll: -0.10, yawOff: 0.0, yOff: 0.0,   spinDir: 1, delay: 0.02, dur: 0.50, intensity: 1.12, alpha: 1.0,  hex: "#ff7426", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n8", type: "layer3d",    x: 410, y: 276, title: "Ground Ring",   p: { shape: "ring",     blend: "add",   radius: 2.08, widthMul: 0.68, pitch: 0.0,  roll: 0.0,   yawOff: 0.0, yOff: -0.56, spinDir: 1, delay: 0.12, dur: 0.58, intensity: 0.88, alpha: 0.84, hex: "#ffae42", uvScaleU: 2.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "particles3d", x: 410, y: 406, title: "Rising Embers",p: { mode: 0, count: 300, speed: 3.2, curl: 2.1, size: 0.14, stretch: 2.9, blend: "add", spriteId: "particles/flame_01", hex: "#fb923c", hdrBoost: 1.88, radius: 1.35, yOff: -0.20, pitch: 0.0, roll: 0.0, yawOff: 0.0, delay: 0.04, dur: 0.72, alpha: 0.90 } },
          { id: "n10", type: "impact_fx",  x: 410, y: 526, title: "Flame Impact", p: { impactTime: 0.16, shakeAmp: 0.075, flashAmt: 0.10, chromAmt: 0.008, bloomStrength: 0.64, bloomThreshold: 1.00 } },
          { id: "out", type: "output3d",   x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n5", to: "n6", port: "col" },
          { from: "n3", to: "n7", port: "tex" },
          { from: "n4", to: "n7", port: "col" },
          { from: "n2", to: "n8", port: "tex" },
          { from: "n4", to: "n8", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
        ],
      };

    case "arcane":
      // Astral Rune Burst — Voronoi rune ring + arcane dome + floating magic sparks
      return {
        nodes: [
          { id: "n1", type: "voronoi",    x: 24,  y: 20,  title: "Rune Voronoi",  p: { cells: 7, invert: 1, edge: 0.20, seed: 2.7 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Arcane Pack",   p: { assetId: "packed/pack_arcane_master", channel: "luma", invert: 0, contrast: 1.0 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Astral Erode",  p: { scrollU: 0.32, scrollV: 0.14, erosion: 0.42, softness: 0.075, distort: 0.08, fresnel: 1.18, fresnelPow: 2.6, vtxDisp: 0.04, burnWidth: 0.05, rgbSplit: 0.008, refractAmt: 0.016 } },
          { id: "n4", type: "color_ramp", x: 210, y: 150, title: "Astral Ramp",   p: { darkHex: "#0b0c28", midHex: "#4338ca", brightHex: "#38bdf8", coreHex: "#bae6fd", coreBias: 0.70, hdrBoost: 1.55 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Rune Glow",     p: { darkHex: "#10082a", midHex: "#6366f1", brightHex: "#a78bfa", coreHex: "#e0e7ff", coreBias: 0.72, hdrBoost: 1.48 } },
          { id: "n6", type: "layer3d",    x: 410, y: 16,  title: "Rune Ring",     p: { shape: "ring",  blend: "add", radius: 2.02, widthMul: 0.88, pitch: 0.0,  roll: 0.0, yawOff: 0.0, yOff: -0.52, spinDir: 1,  delay: 0.0,  dur: 1.05, intensity: 0.95, alpha: 0.84, hex: "#38bdf8", uvScaleU: 2.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n7", type: "layer3d",    x: 410, y: 146, title: "Arcane Dome",   p: { shape: "dome",  blend: "add", radius: 1.45, widthMul: 0.82, pitch: 0.06, roll: 0.0, yawOff: 0.2, yOff: -0.18, spinDir: -1, delay: 0.06, dur: 0.95, intensity: 0.68, alpha: 0.64, hex: "#6366f1", uvScaleU: 1.5, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n8", type: "layer3d",    x: 410, y: 276, title: "Inner Swirl",   p: { shape: "swirl", blend: "add", radius: 1.22, widthMul: 0.68, pitch: 0.14, roll: 0.0, yawOff: 0.4, yOff: 0.02,  spinDir: 1,  delay: 0.08, dur: 0.88, intensity: 0.64, alpha: 0.62, hex: "#8b5cf6", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "particles3d", x: 410, y: 406, title: "Magic Sparks", p: { mode: 2, count: 260, speed: 2.2, curl: 1.9, size: 0.15, stretch: 1.6, blend: "add", spriteId: "particles/magic_03", hex: "#93c5fd", hdrBoost: 1.65, radius: 1.55, yOff: -0.05, pitch: 0.0, roll: 0.0, yawOff: 0.0, delay: 0.0, dur: 1.05, alpha: 0.82 } },
          { id: "n10", type: "impact_fx",  x: 410, y: 526, title: "Astral FX",    p: { impactTime: 0.20, shakeAmp: 0.04, flashAmt: 0.08, chromAmt: 0.006, bloomStrength: 0.58, bloomThreshold: 1.05 } },
          { id: "out", type: "output3d",   x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n4", to: "n6", port: "col" },
          { from: "n2", to: "n7", port: "tex" },
          { from: "n5", to: "n7", port: "col" },
          { from: "n2", to: "n8", port: "tex" },
          { from: "n4", to: "n8", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
        ],
      };

    case "void_pierce":
      // Abyssal Thrust Cone — polar-UV cone + energy ring + velocity-stretched streaks
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Energy Streaks",p: { assetId: "noise/energy_streaks_512", channel: "luma", invert: 0, contrast: 1.2 } },
          { id: "n2", type: "lib_tex",    x: 24,  y: 150, title: "Worley Cracks", p: { assetId: "noise/worley_cracks_512", channel: "luma", invert: 0, contrast: 1.3 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Pierce Erode",  p: { scrollU: 1.25, scrollV: 0.06, erosion: 0.30, softness: 0.065, distort: 0.12, fresnel: 0.92, fresnelPow: 2.5, vtxDisp: 0.09, burnWidth: 0.06, rgbSplit: 0.012, refractAmt: 0.028 } },
          { id: "n4", type: "color_ramp", x: 210, y: 150, title: "Abyss Ramp",    p: { darkHex: "#0f051c", midHex: "#6d28d9", brightHex: "#d946ef", coreHex: "#fdf4ff", coreBias: 0.60, hdrBoost: 2.50 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Void Ink",      p: { darkHex: "#07030c", midHex: "#2e1065", brightHex: "#6d28d9", coreHex: "#a855f7", coreBias: 0.74, hdrBoost: 1.05 } },
          { id: "n6", type: "layer3d",    x: 410, y: 16,  title: "Abyss Cone",    p: { shape: "cone", blend: "add",   radius: 1.65, widthMul: 0.90, pitch: 0.08, roll: 0.0, yawOff: 0.0, yOff: 0.0,  spinDir: 1,  delay: 0.0,  dur: 0.54, intensity: 1.52, alpha: 1.0,  hex: "#a855f7", uvScaleU: 1.5, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n7", type: "layer3d",    x: 410, y: 146, title: "Void Sheath",   p: { shape: "cone", blend: "alpha", radius: 1.78, widthMul: 1.06, pitch: 0.08, roll: 0.0, yawOff: 0.0, yOff: 0.0,  spinDir: -1, delay: 0.02, dur: 0.60, intensity: 0.95, alpha: 0.84, hex: "#140624", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n8", type: "layer3d",    x: 410, y: 276, title: "Shock Ring",    p: { shape: "ring", blend: "add",   radius: 1.72, widthMul: 0.70, pitch: 1.48, roll: 0.0, yawOff: 0.0, yOff: 0.0,  spinDir: 1,  delay: 0.04, dur: 0.48, intensity: 1.40, alpha: 0.90, hex: "#e879f9", uvScaleU: 2.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "particles3d", x: 410, y: 406, title: "Thrust Streaks",p: { mode: 0, count: 320, speed: 5.2, curl: 1.0, size: 0.10, stretch: 4.8, blend: "add", spriteId: "particles/trace_06", hex: "#f0abfc", hdrBoost: 2.65, radius: 0.95, yOff: 0.0, pitch: 0.0, roll: 0.0, yawOff: 0.0, delay: 0.02, dur: 0.56, alpha: 0.96 } },
          { id: "n10", type: "impact_fx",  x: 410, y: 526, title: "Pierce Impact", p: { impactTime: 0.14, shakeAmp: 0.08, flashAmt: 0.20, chromAmt: 0.010, bloomStrength: 0.84, bloomThreshold: 0.91 } },
          { id: "out", type: "output3d",   x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n4", to: "n6", port: "col" },
          { from: "n2", to: "n7", port: "tex" },
          { from: "n5", to: "n7", port: "col" },
          { from: "n1", to: "n8", port: "tex" },
          { from: "n4", to: "n8", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
        ],
      };

    case "monsoon_blade":
      // Monsoon Blade (Tier 1 Blade-True) — Steel-Mist Indigo + Sumi-e Ink Wash, calibrated for overcast daylight
      return {
        nodes: [
          { id: "n1", type: "lib_tex",     x: 24,  y: 20,  title: "Slash Pack",    p: { assetId: "packed/pack_slash_master", channel: "luma", invert: 0, contrast: 1.15 } },
          { id: "n2", type: "slash_arc",   x: 24,  y: 150, title: "Blade Arc",     p: { thickness: 0.16, taper: 1.65, arcLen: 0.78, soft: 0.22 } },
          { id: "n3", type: "erosion",     x: 210, y: 20,  title: "Clean Erode",   p: { scrollU: 0.42, scrollV: 0.04, erosion: 0.28, softness: 0.06, distort: 0.06, fresnel: 0.55, fresnelPow: 2.2, vtxDisp: 0.0, burnWidth: 0.0, rgbSplit: 0.0, refractAmt: 0.0 } },
          { id: "n4", type: "color_ramp",  x: 210, y: 150, title: "Steel Indigo",  p: { darkHex: "#1c2033", midHex: "#6f7ab3", brightHex: "#b8c0e6", coreHex: "#eef0fa", coreBias: 0.72, hdrBoost: 1.48 } },
          { id: "n5", type: "color_ramp",  x: 210, y: 280, title: "Ink Wash",      p: { darkHex: "#0b0912", midHex: "#14111f", brightHex: "#2e2a42", coreHex: "#555a7c", coreBias: 0.78, hdrBoost: 0.90 } },
          { id: "n6", type: "layer3d",     x: 410, y: 16,  title: "Ink Under-Wash",p: { shape: "crescent", blend: "alpha", radius: 1.42, widthMul: 0.74, pitch: 0.24, roll: -0.10, yawOff: 0.0, yOff: 0.04, spinDir: 1, delay: 0.0, dur: 0.34, intensity: 0.92, alpha: 0.88, hex: "#120c1c", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n7", type: "layer3d",     x: 410, y: 146, title: "Steel Edge",    p: { shape: "crescent", blend: "add",   radius: 1.38, widthMul: 0.62, pitch: 0.24, roll: -0.10, yawOff: 0.0, yOff: 0.04, spinDir: 1, delay: 0.02, dur: 0.30, intensity: 1.08, alpha: 0.92, hex: "#8a94cc", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n8", type: "particles3d", x: 410, y: 286, title: "Steel Sparks",  p: { mode: 1, count: 64, speed: 3.4, curl: 0.9, size: 0.08, stretch: 3.4, blend: "add", spriteId: "particles/spark_01", hex: "#d6dbf5", hdrBoost: 1.65, radius: 1.34, yOff: 0.04, pitch: 0.24, roll: -0.10, yawOff: 0.0, delay: 0.02, dur: 0.38, alpha: 0.86 } },
          { id: "n9", type: "impact_fx",   x: 410, y: 416, title: "Subtle FX",     p: { impactTime: 0.10, shakeAmp: 0.015, flashAmt: 0.0, chromAmt: 0.0, bloomStrength: 0.55, bloomThreshold: 1.05 } },
          { id: "out", type: "output3d",   x: 620, y: 220, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n5", to: "n6", port: "col" },
          { from: "n2", to: "n7", port: "tex" },
          { from: "n4", to: "n7", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
        ],
      };

    case "monsoon_horizon":
      // Monsoon Horizon (Tier 2 Combo Crest) — Dual-arc Obsidian Royal Violet + light crimson-violet burn rim
      return {
        nodes: [
          { id: "n1", type: "lib_tex",     x: 24,  y: 20,  title: "Slash Pack",    p: { assetId: "packed/pack_slash_master", channel: "luma", invert: 0, contrast: 1.18 } },
          { id: "n2", type: "lib_tex",     x: 24,  y: 150, title: "Energy Streaks",p: { assetId: "noise/energy_streaks_512", channel: "luma", invert: 0, contrast: 1.22 } },
          { id: "n3", type: "erosion",     x: 210, y: 20,  title: "Horizon Burn",  p: { scrollU: 0.48, scrollV: 0.06, erosion: 0.29, softness: 0.065, distort: 0.09, fresnel: 0.70, fresnelPow: 2.3, vtxDisp: 0.04, burnWidth: 0.045, rgbSplit: 0.005, refractAmt: 0.010 } },
          { id: "n4", type: "color_ramp",  x: 210, y: 150, title: "Royal Violet",  p: { darkHex: "#0f061e", midHex: "#5b21b6", brightHex: "#7c3aed", coreHex: "#c4b5fd", coreBias: 0.74, hdrBoost: 1.48 } },
          { id: "n5", type: "color_ramp",  x: 210, y: 280, title: "Obsidian Wash", p: { darkHex: "#080312", midHex: "#150926", brightHex: "#3b1764", coreHex: "#6d28d9", coreBias: 0.78, hdrBoost: 0.96 } },
          { id: "n6", type: "layer3d",     x: 410, y: 16,  title: "Obsidian Wash", p: { shape: "crescent", blend: "alpha", radius: 1.62, widthMul: 0.88, pitch: 0.25, roll: -0.14, yawOff: 0.0,  yOff: 0.03, spinDir: 1,  delay: 0.0,  dur: 0.42, intensity: 1.04, alpha: 0.94, hex: "#0f061e", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n7", type: "layer3d",     x: 410, y: 146, title: "Violet Crest",  p: { shape: "crescent", blend: "add",   radius: 1.56, widthMul: 0.72, pitch: 0.25, roll: -0.14, yawOff: 0.0,  yOff: 0.03, spinDir: 1,  delay: 0.02, dur: 0.36, intensity: 1.08, alpha: 0.92, hex: "#6d28d9", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n8", type: "layer3d",     x: 410, y: 276, title: "Horizon Counter",p:{ shape: "crescent", blend: "add",   radius: 1.64, widthMul: 0.56, pitch: 0.16, roll: 0.12,  yawOff: 0.22, yOff: 0.05, spinDir: 1,  delay: 0.05, dur: 0.36, intensity: 0.94, alpha: 0.82, hex: "#9d174d", uvScaleU: 1.1, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n9", type: "particles3d", x: 410, y: 406, title: "Horizon Sparks",p: { mode: 1, count: 130, speed: 3.7, curl: 1.2, size: 0.10, stretch: 3.4, blend: "add", spriteId: "particles/spark_01", hex: "#d8b4fe", hdrBoost: 1.65, radius: 1.46, yOff: 0.04, pitch: 0.24, roll: -0.12, yawOff: 0.0, delay: 0.02, dur: 0.48, alpha: 0.90 } },
          { id: "n10", type: "particles3d",x: 410, y: 526, title: "Amber Flecks",  p: { mode: 1, count: 36,  speed: 4.1, curl: 1.3, size: 0.09, stretch: 3.2, blend: "add", spriteId: "particles/trace_06", hex: "#f59e0b", hdrBoost: 1.55, radius: 1.50, yOff: 0.04, pitch: 0.24, roll: -0.12, yawOff: 0.0, delay: 0.04, dur: 0.44, alpha: 0.86 } },
          { id: "n11", type: "impact_fx",  x: 410, y: 646, title: "Horizon FX",    p: { impactTime: 0.12, shakeAmp: 0.035, flashAmt: 0.04, chromAmt: 0.004, bloomStrength: 0.48, bloomThreshold: 1.06 } },
          { id: "out", type: "output3d",   x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n5", to: "n6", port: "col" },
          { from: "n3", to: "n7", port: "tex" },
          { from: "n4", to: "n7", port: "col" },
          { from: "n2", to: "n8", port: "tex" },
          { from: "n4", to: "n8", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
          { from: "n11", to: "out", port: "tex" },
        ],
      };

    case "monsoon_eclipse":
      // Monsoon Eclipse (Tier 3 Eclipse Art) — Deep Royal Violet + Heavy Obsidian Ink + Crimson-Amber Scorch Ring
      return {
        nodes: [
          { id: "n1", type: "lib_tex",     x: 24,  y: 20,  title: "Slash Pack",    p: { assetId: "packed/pack_slash_master", channel: "luma", invert: 0, contrast: 1.18 } },
          { id: "n2", type: "lib_tex",     x: 24,  y: 150, title: "Energy Streaks",p: { assetId: "noise/energy_streaks_512", channel: "luma", invert: 0, contrast: 1.28 } },
          { id: "n3", type: "erosion",     x: 210, y: 20,  title: "Eclipse Burn",  p: { scrollU: 0.52, scrollV: 0.08, erosion: 0.28, softness: 0.065, distort: 0.11, fresnel: 0.78, fresnelPow: 2.4, vtxDisp: 0.06, burnWidth: 0.095, rgbSplit: 0.011, refractAmt: 0.020 } },
          { id: "n4", type: "color_ramp",  x: 210, y: 150, title: "Eclipse Violet",p: { darkHex: "#0b0316", midHex: "#4c1d95", brightHex: "#7c3aed", coreHex: "#a78bfa", coreBias: 0.78, hdrBoost: 1.36 } },
          { id: "n5", type: "color_ramp",  x: 210, y: 280, title: "Crimson Amber", p: { darkHex: "#1c060c", midHex: "#b91c1c", brightHex: "#ea580c", coreHex: "#f59e0b", coreBias: 0.74, hdrBoost: 1.44 } },
          { id: "n6", type: "layer3d",     x: 410, y: 16,  title: "Obsidian Ink",  p: { shape: "crescent", blend: "alpha", radius: 1.82, widthMul: 1.00, pitch: 0.28, roll: -0.18, yawOff: 0.0, yOff: 0.02, spinDir: 1, delay: 0.0, dur: 0.54, intensity: 1.18, alpha: 0.99, hex: "#080310", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n7", type: "layer3d",     x: 410, y: 146, title: "Violet Core",   p: { shape: "crescent", blend: "add",   radius: 1.72, widthMul: 0.84, pitch: 0.28, roll: -0.18, yawOff: 0.0, yOff: 0.02, spinDir: 1, delay: 0.02, dur: 0.44, intensity: 0.98, alpha: 0.90, hex: "#5b21b6", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n8", type: "layer3d",     x: 410, y: 276, title: "Scorch Ring",   p: { shape: "ring",     blend: "add",   radius: 1.90, widthMul: 0.74, pitch: 1.54, roll: 0.0,   yawOff: 0.0, yOff: -0.46, spinDir: 1, delay: 0.06, dur: 0.54, intensity: 1.10, alpha: 0.94, hex: "#b91c1c", uvScaleU: 2.0, uvScaleV: 1.0, groundFade: 1 } },
          { id: "n9", type: "particles3d", x: 410, y: 406, title: "Ember Sparks",  p: { mode: 1, count: 220, speed: 4.0, curl: 1.4, size: 0.11, stretch: 3.6, blend: "add", spriteId: "particles/trace_06", hex: "#ea580c", hdrBoost: 1.60, radius: 1.58, yOff: 0.04, pitch: 0.26, roll: -0.14, yawOff: 0.0, delay: 0.02, dur: 0.56, alpha: 0.94 } },
          { id: "n10", type: "impact_fx",  x: 410, y: 526, title: "Eclipse FX",    p: { impactTime: 0.14, shakeAmp: 0.065, flashAmt: 0.06, chromAmt: 0.008, bloomStrength: 0.44, bloomThreshold: 1.08 } },
          { id: "out", type: "output3d",   x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n4", to: "n6", port: "col" },
          { from: "n3", to: "n7", port: "tex" },
          { from: "n4", to: "n7", port: "col" },
          { from: "n2", to: "n8", port: "tex" },
          { from: "n5", to: "n8", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
        ],
      };

    case "slash_v6":
    default:
      // Void Eclipse Slash — dark purple/black ink + crisp white core + void sparks + subtle impact flash
      return {
        nodes: [
          { id: "n1", type: "lib_tex",    x: 24,  y: 20,  title: "Slash Pack",    p: { assetId: "packed/pack_slash_master", channel: "luma", invert: 0, contrast: 1.0 } },
          { id: "n2", type: "slash_arc",  x: 24,  y: 150, title: "Core Arc",      p: { thickness: 0.24, taper: 1.45, arcLen: 0.82, soft: 0.28 } },
          { id: "n3", type: "erosion",    x: 210, y: 20,  title: "Eclipse Erode", p: { scrollU: 0.48, scrollV: 0.08, erosion: 0.30, softness: 0.075, distort: 0.11, fresnel: 0.76, fresnelPow: 2.4, vtxDisp: 0.07, burnWidth: 0.055, rgbSplit: 0.008, refractAmt: 0.018 } },
          { id: "n4", type: "color_ramp", x: 210, y: 150, title: "Void Ramp",     p: { darkHex: "#120620", midHex: "#6d28d9", brightHex: "#c084fc", coreHex: "#ffffff", coreBias: 0.68, hdrBoost: 2.35 } },
          { id: "n5", type: "color_ramp", x: 210, y: 280, title: "Eclipse Ink",   p: { darkHex: "#080410", midHex: "#1e0c36", brightHex: "#4c1d95", coreHex: "#9333ea", coreBias: 0.74, hdrBoost: 1.05 } },
          { id: "n6", type: "layer3d",    x: 410, y: 16,  title: "Ink Under-Wash",p: { shape: "crescent", blend: "alpha", radius: 1.62, widthMul: 0.94, pitch: 0.28, roll: -0.14, yawOff: 0.0,  yOff: 0.0,  spinDir: 1, delay: 0.0,  dur: 0.52, intensity: 0.98, alpha: 0.92, hex: "#1b0b2e", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n7", type: "layer3d",    x: 410, y: 146, title: "Violet Core",   p: { shape: "crescent", blend: "add",   radius: 1.52, widthMul: 0.78, pitch: 0.28, roll: -0.14, yawOff: 0.0,  yOff: 0.0,  spinDir: 1, delay: 0.02, dur: 0.45, intensity: 1.55, alpha: 1.0,  hex: "#8b33f5", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n8", type: "layer3d",    x: 410, y: 276, title: "Outer Whip",    p: { shape: "crescent", blend: "add",   radius: 1.64, widthMul: 0.54, pitch: 0.12, roll: 0.10,  yawOff: 0.18, yOff: 0.04, spinDir: 1, delay: 0.06, dur: 0.42, intensity: 1.12, alpha: 0.84, hex: "#c084fc", uvScaleU: 1.0, uvScaleV: 1.0, groundFade: 0 } },
          { id: "n9", type: "particles3d", x: 410, y: 406, title: "Void Sparks",  p: { mode: 1, count: 280, speed: 3.5, curl: 1.5, size: 0.12, stretch: 3.2, blend: "add", spriteId: "particles/spark_01", hex: "#d8b4fe", hdrBoost: 2.45, radius: 1.46, yOff: 0.02, pitch: 0.26, roll: -0.12, yawOff: 0.0, delay: 0.02, dur: 0.56, alpha: 0.96 } },
          { id: "n10", type: "impact_fx",  x: 410, y: 526, title: "Eclipse FX",   p: { impactTime: 0.15, shakeAmp: 0.055, flashAmt: 0.18, chromAmt: 0.008, bloomStrength: 0.86, bloomThreshold: 0.91 } },
          { id: "out", type: "output3d",   x: 620, y: 240, p: {} },
        ],
        edges: [
          { from: "n1", to: "n3", port: "tex" },
          { from: "n3", to: "n6", port: "tex" },
          { from: "n5", to: "n6", port: "col" },
          { from: "n2", to: "n7", port: "tex" },
          { from: "n4", to: "n7", port: "col" },
          { from: "n3", to: "n8", port: "tex" },
          { from: "n4", to: "n8", port: "col" },
          { from: "n6", to: "out", port: "tex" },
          { from: "n7", to: "out", port: "tex" },
          { from: "n8", to: "out", port: "tex" },
          { from: "n9", to: "out", port: "tex" },
          { from: "n10", to: "out", port: "tex" },
        ],
      };
  }
}

export const STAGE_ENVS = Object.freeze(["studio", "daylight", "night"]);
export const DUMMY_ANIMS = Object.freeze(["idle", "slash", "spin", "dive"]);

const _GD_OFF = { enabled: false, color: "#000000", radius: 1.0 };

/**
 * Per-preset stage/light/decal/curve tuning. `curve` is the default lifetime curve for every layer3d/particles3d.
 * Schema: { stageEnv, dummyAnim, vfxLight:{color,intensity,radius}, groundDecal:{enabled,color,radius}, curve }
 */
export const PRESET_META = Object.freeze({
  slash_v6:         { stageEnv: "studio",   dummyAnim: "slash", vfxLight: { color: "#a855f7", intensity: 0.8, radius: 3.0 }, groundDecal: { ..._GD_OFF }, curve: "anime_snap" },
  ink_katana:       { stageEnv: "studio",   dummyAnim: "slash", vfxLight: { color: "#e4e4e7", intensity: 0.6, radius: 3.0 }, groundDecal: { enabled: true, color: "#0c0c12", radius: 1.2 }, curve: "hitstop_hold" },
  cyan_crescent:    { stageEnv: "studio",   dummyAnim: "slash", vfxLight: { color: "#22d3ee", intensity: 0.9, radius: 3.2 }, groundDecal: { ..._GD_OFF }, curve: "anime_snap" },
  emerald_vortex:   { stageEnv: "studio",   dummyAnim: "spin",  vfxLight: { color: "#34d399", intensity: 0.9, radius: 3.6 }, groundDecal: { enabled: true, color: "#065f46", radius: 1.6 }, curve: "bell_pulse" },
  storm:            { stageEnv: "studio",   dummyAnim: "spin",  vfxLight: { color: "#5eead4", intensity: 0.8, radius: 3.6 }, groundDecal: { ..._GD_OFF }, curve: "bell_pulse" },
  inferno:          { stageEnv: "studio",   dummyAnim: "idle",  vfxLight: { color: "#fb923c", intensity: 1.2, radius: 3.8 }, groundDecal: { enabled: true, color: "#7c2d12", radius: 1.5 }, curve: "whip_decay" },
  arcane:           { stageEnv: "studio",   dummyAnim: "idle",  vfxLight: { color: "#93c5fd", intensity: 0.8, radius: 3.4 }, groundDecal: { enabled: true, color: "#1e3a8a", radius: 1.6 }, curve: "bell_pulse" },
  void_pierce:      { stageEnv: "studio",   dummyAnim: "dive",  vfxLight: { color: "#e879f9", intensity: 1.0, radius: 3.0 }, groundDecal: { ..._GD_OFF }, curve: "whip_decay" },
  dimensional_rift: { stageEnv: "night",    dummyAnim: "slash", vfxLight: { color: "#22d3ee", intensity: 1.3, radius: 4.0 }, groundDecal: { enabled: true, color: "#4c1d95", radius: 1.8 }, curve: "rift_surge" },
  sakuga_impact:    { stageEnv: "studio",   dummyAnim: "slash", vfxLight: { color: "#fb923c", intensity: 1.0, radius: 3.2 }, groundDecal: { enabled: true, color: "#0c0c12", radius: 1.2 }, curve: "anime_snap" },
  solar_judgment:   { stageEnv: "daylight", dummyAnim: "slash", vfxLight: { color: "#fbbf24", intensity: 1.6, radius: 4.2 }, groundDecal: { enabled: true, color: "#1a0f08", radius: 2.0 }, curve: "hitstop_hold" },
  eclipse_phantom:  { stageEnv: "night",    dummyAnim: "spin",  vfxLight: { color: "#8b5cf6", intensity: 1.5, radius: 4.4 }, groundDecal: { enabled: true, color: "#a78bfa", radius: 2.2 }, curve: "rift_surge" },
  monsoon_blade:    { stageEnv: "daylight", dummyAnim: "slash", vfxLight: { color: "#8a94cc", intensity: 0.45, radius: 2.6 }, groundDecal: { ..._GD_OFF }, curve: "anime_snap" },
  monsoon_horizon:  { stageEnv: "daylight", dummyAnim: "slash", vfxLight: { color: "#7c3aed", intensity: 0.85, radius: 3.2 }, groundDecal: { enabled: true, color: "#140b24", radius: 1.4 }, curve: "anime_snap" },
  monsoon_eclipse:  { stageEnv: "daylight", dummyAnim: "dive",  vfxLight: { color: "#7c3aed", intensity: 1.05, radius: 3.6 }, groundDecal: { enabled: true, color: "#140822", radius: 1.8 }, curve: "hitstop_hold" },
});

/**
 * Returns a fresh preset node graph for one of the BUILTIN_PRESETS (12 total), with `graph.meta`
 * (stageEnv, dummyAnim, vfxLight, groundDecal, curve) attached and `p.curve` set on every layer3d/particles3d.
 * Every lib_tex.assetId and particles3d.spriteId is verified against assets/vfx_library/index.json.
 */
export function makePresetGraph(name) {
  const g = buildPresetCore(name);
  const key = Object.prototype.hasOwnProperty.call(PRESET_META, name) ? name : "slash_v6";
  const m = PRESET_META[key];
  g.meta = {
    stageEnv: m.stageEnv,
    dummyAnim: m.dummyAnim,
    vfxLight: { ...m.vfxLight },
    groundDecal: { ...m.groundDecal },
    curve: m.curve,
  };
  for (const n of g.nodes) {
    if (n.type === "layer3d" || n.type === "particles3d") n.p.curve = m.curve;
  }
  return g;
}

/**
 * Deterministically mutates a cloned copy of `graph` using `seed` and `amount` (0.02..0.6).
 * Returns the new mutated graph object without altering the input.
 */
export function mutateGraph(graph, seed = 1337, amount = 0.18) {
  const out = deepClone(graph);
  const amt = clamp(Number.isFinite(Number(amount)) ? Number(amount) : 0.18, 0.02, 0.6);
  const rng = mulberry32(Math.round(Number(seed) || 0));
  const jitter = (val, span, lo, hi) => round3(clamp(val + (rng() * 2 - 1) * span * amt, lo, hi));

  for (const n of out.nodes || []) {
    const p = n.p || {};
    if (n.type === "brush") {
      p.freq = jitter(p.freq ?? 6.5, 6.0, 2, 14);
      p.streaks = Math.round(jitter(p.streaks ?? 14, 10, 4, 32));
    } else if (n.type === "noise") {
      p.scale = jitter(p.scale ?? 4.5, 5.0, 1.5, 12);
    } else if (n.type === "slash_arc") {
      p.thickness = jitter(p.thickness ?? 0.28, 0.18, 0.06, 0.48);
      p.arcLen = jitter(p.arcLen ?? 0.78, 0.25, 0.35, 0.98);
    } else if (n.type === "voronoi") {
      p.cells = Math.round(jitter(p.cells ?? 6, 4, 2, 16));
      p.edge = jitter(p.edge ?? 0.18, 0.14, 0.04, 0.45);
    } else if (n.type === "warp") {
      p.strength = jitter(p.strength ?? 0.16, 0.16, 0, 0.5);
      p.freq = jitter(p.freq ?? 4.0, 4.0, 1, 12);
    } else if (n.type === "erosion") {
      p.erosion = jitter(p.erosion ?? 0.32, 0.35, 0.05, 0.75);
      p.softness = jitter(p.softness ?? 0.10, 0.10, 0.02, 0.35);
      p.distort = jitter(p.distort ?? 0.10, 0.14, 0.0, 0.35);
      p.scrollU = jitter(p.scrollU ?? 0.5, 0.6, -2.0, 2.0);
      if ((p.vtxDisp ?? 0) > 0) p.vtxDisp = jitter(p.vtxDisp, 0.12, 0.0, 0.35);
      if ((p.burnWidth ?? 0) > 0) p.burnWidth = jitter(p.burnWidth, 0.05, 0.0, 0.18);
      if ((p.rgbSplit ?? 0) > 0) p.rgbSplit = jitter(p.rgbSplit, 0.012, 0.0, 0.04);
      if ((p.refractAmt ?? 0) > 0) p.refractAmt = jitter(p.refractAmt, 0.025, 0.0, 0.10);
    } else if (n.type === "color_ramp") {
      p.coreBias = jitter(p.coreBias ?? 0.6, 0.25, 0.2, 0.9);
      p.hdrBoost = jitter(p.hdrBoost ?? 2.4, 1.4, 1.0, 4.8);
    } else if (n.type === "layer3d") {
      p.radius = jitter(p.radius ?? 1.5, 0.5, 0.8, 2.6);
      p.widthMul = jitter(p.widthMul ?? 0.82, 0.35, 0.35, 1.35);
      p.pitch = jitter(p.pitch ?? 0.2, 0.45, -1.5, 1.5);
      p.roll = jitter(p.roll ?? 0.0, 0.35, -1.5, 1.5);
      p.intensity = jitter(p.intensity ?? 1.35, 0.5, 0.4, 2.2);
    } else if (n.type === "particles3d") {
      p.speed = jitter(p.speed ?? 3.0, 2.0, 0.5, 7.5);
      p.curl = jitter(p.curl ?? 1.5, 1.6, 0.0, 4.0);
      p.size = jitter(p.size ?? 0.13, 0.08, 0.04, 0.35);
      p.stretch = jitter(p.stretch ?? 2.5, 1.8, 0.5, 6.0);
    } else if (n.type === "impact_fx") {
      p.bloomStrength = jitter(p.bloomStrength ?? 0.88, 0.45, 0.2, 1.8);
      p.shakeAmp = jitter(p.shakeAmp ?? 0.06, 0.05, 0.0, 0.2);
    }
    n.p = p;
  }
  return out;
}
