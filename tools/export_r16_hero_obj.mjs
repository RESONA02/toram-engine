#!/usr/bin/env node
// Exports the actual procedural R16 hero from toram-engine (body, Adventurer Vest outfit,
// hands, hair/face/glasses, optional greatsword) into Wavefront OBJ + MTL for Blender import.
// Usage: node tools/export_r16_hero_obj.mjs [--out assets/models/r16_hero/r16_hero_export.obj] [--no-sword]
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const args = process.argv.slice(2);
const outArgIdx = args.indexOf("--out");
const OUT_OBJ = outArgIdx >= 0
  ? path.resolve(args[outArgIdx + 1])
  : path.join(ROOT, "assets", "models", "r16_hero", "r16_hero_export.obj");
const OUT_MTL = OUT_OBJ.replace(/\.obj$/i, ".mtl");
const INCLUDE_SWORD = !args.includes("--no-sword");
const BARE_MODE = args.includes("--bare") || args.includes("--no-outfit");
const INCLUDE_HAIR = !args.includes("--no-hair");

// ---- Minimal mat4 math matching src/game/16_hero_character.js ----
const _tmpMat = new Float32Array(16);

function matIdentity(out) {
  out[0] = 1; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = 1; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = 1; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}

function matMul(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let c = 0; c < 4; c++) {
    const o = c * 4;
    const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
    out[o] = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    out[o + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    out[o + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    out[o + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
  }
  return out;
}

function matTRS(out, px, py, pz, rx, ry, rz, sx, sy, sz) {
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  const m00 = cy * cz, m01 = -cy * szr, m02 = syr;
  const m10 = sxr * syr * cz + cx * szr, m11 = -sxr * syr * szr + cx * cz, m12 = -sxr * cy;
  const m20 = -cx * syr * cz + sxr * szr, m21 = cx * syr * szr + sxr * cz, m22 = cx * cy;
  out[0] = m00 * sx; out[1] = m10 * sx; out[2] = m20 * sx; out[3] = 0;
  out[4] = m01 * sy; out[5] = m11 * sy; out[6] = m21 * sy; out[7] = 0;
  out[8] = m02 * sz; out[9] = m12 * sz; out[10] = m22 * sz; out[11] = 0;
  out[12] = px; out[13] = py; out[14] = pz; out[15] = 1;
  return out;
}

function charMatChild(out, parent, px, py, pz, rx, ry, rz, sx, sy, sz) {
  matTRS(_tmpMat, px, py, pz, rx, ry, rz, sx, sy, sz);
  return matMul(out, parent, _tmpMat);
}

function hexToRgb3(hex) {
  const h = String(hex || "#ffffff").replace("#", "");
  const n = parseInt(h, 16) || 0xffffff;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---- Primitive geometry builders (unit bounds [-0.5, 0.5] matching game batcher) ----
function buildBoxGeo() {
  const h = 0.5;
  const faces = [
    { n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] },
    { n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0] },
    { n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0] },
    { n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0] },
    { n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1] },
    { n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1] },
  ];
  const verts = [];
  const indices = [];
  for (const fc of faces) {
    const base = verts.length / 6;
    for (const [uu, vv] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
      verts.push(
        fc.n[0] * h + fc.r[0] * uu + fc.u[0] * vv,
        fc.n[1] * h + fc.r[1] * uu + fc.u[1] * vv,
        fc.n[2] * h + fc.r[2] * uu + fc.u[2] * vv,
        fc.n[0], fc.n[1], fc.n[2],
      );
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { vertices: new Float32Array(verts), indices: new Uint16Array(indices) };
}

function buildSphereGeo(segs = 14, rings = 10) {
  const verts = [];
  const indices = [];
  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const phi = v * Math.PI;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const th = u * Math.PI * 2;
      const nx = Math.cos(th) * sp, ny = cp, nz = Math.sin(th) * sp;
      verts.push(nx * 0.5, ny * 0.5, nz * 0.5, nx, ny, nz);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s;
      const b = a + stride;
      indices.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint16Array(indices) };
}

function buildCylinderGeo(segs = 14) {
  const verts = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    const cx = Math.cos(th), cz = Math.sin(th);
    verts.push(cx * 0.5, -0.5, cz * 0.5, cx, 0, cz);
    verts.push(cx * 0.5, 0.5, cz * 0.5, cx, 0, cz);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }
  const bCenter = verts.length / 6;
  verts.push(0, -0.5, 0, 0, -1, 0);
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    verts.push(Math.cos(th) * 0.5, -0.5, Math.sin(th) * 0.5, 0, -1, 0);
  }
  for (let i = 0; i < segs; i++) indices.push(bCenter, bCenter + i + 2, bCenter + i + 1);

  const tCenter = verts.length / 6;
  verts.push(0, 0.5, 0, 0, 1, 0);
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    verts.push(Math.cos(th) * 0.5, 0.5, Math.sin(th) * 0.5, 0, 1, 0);
  }
  for (let i = 0; i < segs; i++) indices.push(tCenter, tCenter + i + 1, tCenter + i + 2);
  return { vertices: new Float32Array(verts), indices: new Uint16Array(indices) };
}

function buildTorusGeo(majorSegs = 16, minorSegs = 8, tubeR = 0.14) {
  const majorR = 0.5 - tubeR;
  const verts = [];
  const indices = [];
  for (let i = 0; i <= majorSegs; i++) {
    const u = (i / majorSegs) * Math.PI * 2;
    const cu = Math.cos(u), su = Math.sin(u);
    for (let j = 0; j <= minorSegs; j++) {
      const v = (j / minorSegs) * Math.PI * 2;
      const cv = Math.cos(v), sv = Math.sin(v);
      const px = (majorR + tubeR * cv) * cu;
      const py = tubeR * sv;
      const pz = (majorR + tubeR * cv) * su;
      verts.push(px, py, pz, cv * cu, sv, cv * su);
    }
  }
  const stride = minorSegs + 1;
  for (let i = 0; i < majorSegs; i++) {
    for (let j = 0; j < minorSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint16Array(indices) };
}

const GEO_BOX = buildBoxGeo();
const GEO_SPHERE = buildSphereGeo(14, 10);
const GEO_CYL = buildCylinderGeo(14);
const GEO_TORUS = buildTorusGeo(16, 8, 0.14);

// ---- Load game modules into a clean VM sandbox ----
const sandbox = {
  window: null,
  globalThis: null,
  Math,
  Number,
  Object,
  Array,
  String,
  Boolean,
  Float32Array,
  Uint16Array,
  Uint32Array,
  Int32Array,
  parseInt,
  parseFloat,
  isFinite: Number.isFinite,
  console,
  performance: { now: () => 0 },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
const ctx = vm.createContext(sandbox);

function loadModule(relPath) {
  const full = path.join(ROOT, relPath);
  const src = fs.readFileSync(full, "utf8");
  vm.runInContext(src, ctx, { filename: relPath });
}

loadModule("src/game/16b_hero_hair_face.js");
loadModule("src/game/16c_hero_body_outfit.js");

const customMeshes = [];
const capturedParts = [];

function recordPart(groupName, geo, mat, col) {
  if (!geo || !geo.vertices || !geo.indices) return;
  const rgb = (Array.isArray(col) || ArrayBuffer.isView(col))
    ? [Number(col[0]) || 0.7, Number(col[1]) || 0.7, Number(col[2]) || 0.7]
    : [0.75, 0.75, 0.75];
  capturedParts.push({
    groupName,
    geo,
    mat: new Float32Array(mat),
    rgb,
  });
}

function makePushFn(kind, geo) {
  return function pushPrimitive(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col) {
    const m = new Float32Array(16);
    if (parent && parent.length === 16) {
      charMatChild(m, parent, px || 0, py || 0, pz || 0, rx || 0, ry || 0, rz || 0, sx || 1, sy || 1, sz || 1);
    } else {
      matTRS(m, px || 0, py || 0, pz || 0, rx || 0, ry || 0, rz || 0, sx || 1, sy || 1, sz || 1);
    }
    recordPart(kind, geo, m, col);
  };
}

let currentGroup = "R16_Body";

const helpers = {
  charMatChild,
  hexToRgb3,
  registerCustomMesh(meshData) {
    if (!meshData || !meshData.vertices || !meshData.indices) return -1;
    const id = customMeshes.length;
    customMeshes.push(meshData);
    return id;
  },
  pushPartCustomMesh(meshId, parent, px, py, pz, rx, ry, rz, sx, sy, sz, col) {
    const geo = customMeshes[meshId];
    if (!geo) return;
    const m = new Float32Array(16);
    if (parent && parent.length === 16) {
      charMatChild(m, parent, px || 0, py || 0, pz || 0, rx || 0, ry || 0, rz || 0, sx || 1, sy || 1, sz || 1);
    } else {
      matTRS(m, px || 0, py || 0, pz || 0, rx || 0, ry || 0, rz || 0, sx || 1, sy || 1, sz || 1);
    }
    recordPart(currentGroup + "_Custom_" + meshId, geo, m, col);
  },
  pushPartBox: makePushFn("Box", GEO_BOX),
  pushPartSphere: makePushFn("Sphere", GEO_SPHERE),
  pushPartCylinder: makePushFn("Cylinder", GEO_CYL),
  pushPartTorus: makePushFn("Torus", GEO_TORUS),
};

const bodyOutfit = sandbox.window.ToramHeroBodyOutfit.create(helpers);
const hairFace = sandbox.window.ToramHeroHairFace.create(helpers);

// Build exact rest-pose R16 rig matrices from computeSkeleton()
const sk = sandbox.window.ToramHeroBodyOutfit.computeSkeleton();
const L = sk.landmarksY;
const r16 = sk.r16;
const LB = sk.limbLengths;

const root = matIdentity(new Float32Array(16));
const mPelvis = charMatChild(new Float32Array(16), root, 0, L.pelvisY, 0, 0, 0, 0, 1, 1, 1);
// Matches 16_hero_character.js: hasSplitSpine=false (mTorso === mChest at L.waistY)
const mChest = charMatChild(new Float32Array(16), root, 0, L.waistY, 0, 0, 0, 0, 1, 1, 1);
const mTorso = mChest;
const mNeck = charMatChild(new Float32Array(16), root, 0, L.shoulderY, 0, 0, 0, 0, 1, 1, 1);
const mHead = charMatChild(new Float32Array(16), root, 0, r16.headWorldY, 0, 0, 0, 0, r16.hs, r16.hs, r16.hs);

// Slight natural rest A-pose arm abduction (0.14 rad) matching game idle feel
const shAbduct = 0.14;
const mShoulderL = charMatChild(new Float32Array(16), root, r16.shoulderX, L.shoulderY, 0, 0, 0, shAbduct, 1, 1, 1);
const mElbowL = charMatChild(new Float32Array(16), mShoulderL, 0, -LB.upperArmLen, 0, -0.10, 0, 0, 1, 1, 1);
const mHandL = charMatChild(new Float32Array(16), mElbowL, 0, -r16.lowerArmLen, 0, 0, 0, 0, 1, 1, 1);

const mShoulderR = charMatChild(new Float32Array(16), root, -r16.shoulderX, L.shoulderY, 0, 0, 0, -shAbduct, 1, 1, 1);
const mElbowR = charMatChild(new Float32Array(16), mShoulderR, 0, -LB.upperArmLen, 0, -0.10, 0, 0, 1, 1, 1);
const mHandR = charMatChild(new Float32Array(16), mElbowR, 0, -r16.lowerArmLen, 0, 0, 0, 0, 1, 1, 1);

const mHipL = charMatChild(new Float32Array(16), root, r16.hipXAbs, L.pelvisY, 0, 0, 0, 0, 1, 1, 1);
const mKneeL = charMatChild(new Float32Array(16), mHipL, 0, -LB.thighLen, 0, 0, 0, 0, 1, 1, 1);
const mFootL = charMatChild(new Float32Array(16), mKneeL, 0, -LB.shinLen, 0, 0, 0, 0, 1, 1, 1);

const mHipR = charMatChild(new Float32Array(16), root, -r16.hipXAbs, L.pelvisY, 0, 0, 0, 0, 1, 1, 1);
const mKneeR = charMatChild(new Float32Array(16), mHipR, 0, -LB.thighLen, 0, 0, 0, 0, 1, 1, 1);
const mFootR = charMatChild(new Float32Array(16), mKneeR, 0, -LB.shinLen, 0, 0, 0, 0, 1, 1, 1);

const rig = {
  mRoot: root,
  mHips: mPelvis,
  mPelvis,
  mTorso,
  mChest,
  mNeck,
  mHead,
  mShoulderL, mElbowL, mHandL,
  mShoulderR, mElbowR, mHandR,
  mHipL, mKneeL, mFootL,
  mHipR, mKneeR, mFootR,
};

currentGroup = "R16_Body";
bodyOutfit.render(rig, sk, 0, { grounded: true, dashTimer: 0, hurtTimer: 0, castTimer: 0 }, {
  dt: 0.016,
  solidMannequin: BARE_MODE,
  layerVis: { outfit: !BARE_MODE, weapon: !BARE_MODE && INCLUDE_SWORD },
  swordVisible: BARE_MODE ? false : INCLUDE_SWORD,
  twoHandSingleSword: true,
  inCombatStance: false,
  attacking: false,
  swordPitch: Math.PI * 0.48,
  swordRoll: 0,
});

if (INCLUDE_HAIR) {
  currentGroup = "R16_HairFace";
  hairFace.render(mHead, r16.headSize, 0, { grounded: true }, {
    dt: 0.016,
    inCombatStance: false,
    attacking: false,
  });
}

// ---- Convert Y-up (+Z forward, +X left) -> Blender Z-up (-Y forward, +X left) & ground Z=0 ----
function xformPos(m, x, y, z) {
  const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
  // Game Y-up (+Z forward) -> Blender Z-up (-Y forward)
  return [wx, -wz, wy];
}

function xformNrm(m, nx, ny, nz) {
  const wx = m[0] * nx + m[4] * ny + m[8] * nz;
  const wy = m[1] * nx + m[5] * ny + m[9] * nz;
  const wz = m[2] * nx + m[6] * ny + m[10] * nz;
  const bx = wx, by = -wz, bz = wy;
  const len = Math.hypot(bx, by, bz) || 1;
  return [bx / len, by / len, bz / len];
}

// Compute global Z min so soles rest exactly at Z = 0.000
let minZ = Infinity, maxZ = -Infinity;
let minX = Infinity, maxX = -Infinity;
for (const part of capturedParts) {
  const v = part.geo.vertices;
  const stride = v.length >= 6 && (part.geo.stride || 6);
  for (let i = 0; i < v.length; i += stride) {
    const [bx, , bz] = xformPos(part.mat, v[i], v[i + 1], v[i + 2]);
    if (bz < minZ) minZ = bz;
    if (bz > maxZ) maxZ = bz;
    if (bx < minX) minX = bx;
    if (bx > maxX) maxX = bx;
  }
}
const zShift = -minZ;

// ---- Material deduplication ----
const matMap = new Map();
function getMatName(rgb) {
  const r = Math.max(0, Math.min(1, rgb[0]));
  const g = Math.max(0, Math.min(1, rgb[1]));
  const b = Math.max(0, Math.min(1, rgb[2]));
  const key = `${Math.round(r * 255)}_${Math.round(g * 255)}_${Math.round(b * 255)}`;
  if (!matMap.has(key)) {
    matMap.set(key, { name: `R16_Mat_${key}`, r, g, b });
  }
  return matMap.get(key).name;
}

fs.mkdirSync(path.dirname(OUT_OBJ), { recursive: true });

const mtlLines = ["# Exported from toram-engine R16 Hero"];
const objLines = [
  "# Exported from toram-engine R16 Hero (Blender Z-up, -Y forward, grounded Z=0)",
  `mtllib ${path.basename(OUT_MTL)}`,
];

let vOffset = 1;
let totalVerts = 0;
let totalTris = 0;
let lastMat = null;

// Group parts into clean semantic objects (R16_Body, R16_HairFace)
const bodyParts = capturedParts.filter((p) => p.groupName.startsWith("R16_Body") || !p.groupName.startsWith("R16_HairFace"));
const hairParts = capturedParts.filter((p) => p.groupName.startsWith("R16_HairFace"));

for (const [objName, parts] of [["R16_Game_Hero_BodyOutfit", bodyParts], ["R16_Game_Hero_HairFace", hairParts]]) {
  if (!parts.length) continue;
  objLines.push(`o ${objName}`);
  for (const part of parts) {
    const mName = getMatName(part.rgb);
    if (mName !== lastMat) {
      objLines.push(`usemtl ${mName}`);
      lastMat = mName;
    }
    const v = part.geo.vertices;
    const idx = part.geo.indices;
    const stride = part.geo.stride || 6;
    const nv = Math.floor(v.length / stride);
    for (let i = 0; i < nv; i++) {
      const o = i * stride;
      const [bx, by, bz] = xformPos(part.mat, v[o], v[o + 1], v[o + 2]);
      const [nx, ny, nz] = xformNrm(part.mat, v[o + 3] || 0, v[o + 4] || 1, v[o + 5] || 0);
      objLines.push(`v ${bx.toFixed(5)} ${by.toFixed(5)} ${(bz + zShift).toFixed(5)}`);
      objLines.push(`vn ${nx.toFixed(4)} ${ny.toFixed(4)} ${nz.toFixed(4)}`);
    }
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const a = vOffset + idx[i];
      const b = vOffset + idx[i + 1];
      const c = vOffset + idx[i + 2];
      objLines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
      totalTris++;
    }
    vOffset += nv;
    totalVerts += nv;
  }
}

for (const mat of matMap.values()) {
  mtlLines.push(`newmtl ${mat.name}`);
  mtlLines.push(`Kd ${mat.r.toFixed(4)} ${mat.g.toFixed(4)} ${mat.b.toFixed(4)}`);
  mtlLines.push("Ka 0.0500 0.0500 0.0500");
  mtlLines.push("Ks 0.0800 0.0800 0.0800");
  mtlLines.push("Ns 24.0");
  mtlLines.push("d 1.0");
  mtlLines.push("");
}

fs.writeFileSync(OUT_OBJ, objLines.join("\n") + "\n", "utf8");
fs.writeFileSync(OUT_MTL, mtlLines.join("\n") + "\n", "utf8");

console.log(JSON.stringify({
  obj: OUT_OBJ,
  mtl: OUT_MTL,
  parts_captured: capturedParts.length,
  custom_meshes_baked: customMeshes.length,
  materials: matMap.size,
  verts: totalVerts,
  tris: totalTris,
  height_m: Number((maxZ - minZ).toFixed(4)),
  width_m: Number((maxX - minX).toFixed(4)),
  z_shift_m: Number(zShift.toFixed(4)),
}, null, 2));
