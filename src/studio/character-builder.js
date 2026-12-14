import { Biometrics } from './math-kernel.js';
import { state, studioRefs } from './state.js';
import {
  scene, cageGroup, charRoot, allMeshes, makeClayMat, makeAnimeMat,
  inkShaderMat, addPart, createFaceTexture, createGeometryByShape, hairKinState, camLerp
} from './viewport.js';
import { syncIKHandlesToRig } from './skeleton-ik.js';
import { updateRefOverlay } from './controls.js';
import { buildStylizedBlockyHand } from '../shared/hand-builder.js';

/**
 * Standalone Three.js r128 helper for sculpting a semi-realistic anime base head,
 * anatomical neck, and ears (Male & Female) matching the reference mannequin sheets.
 *
 * Total triangle budget: 560 tris (Head: 384, Neck: 80, Ears: 48 x 2 = 96).
 *
 * @param {object} THREE - Three.js r128 namespace
 * @param {object} opts
 * @param {number} opts.headR - Half of full head height (meters)
 * @param {number} opts.headWidth - Base head half-width radius (meters)
 * @param {number} opts.neckH - Neck height (meters)
 * @param {boolean} opts.isMale - Male vs Female anatomical proportions
 * @param {THREE.Material} opts.skinMat - Skin material
 * @param {Function} opts.addPart - Helper (parent, geo, mat, pos, rot, addOutline, partName) => Mesh
 * @param {THREE.Object3D} opts.parentGroup - Parent group (head pivot at neckY)
 * @param {number} opts.headCenterLocalY - Local Y offset of head center relative to parentGroup
 * @returns {{ headMesh: THREE.Mesh, neckMesh: THREE.Mesh, earL: THREE.Mesh, earR: THREE.Mesh, triangleCount: number }}
 */
export function buildSculptedHead(THREE, opts) {
  const {
headR,
headWidth,
neckH,
isMale,
skinMat,
addPart,
parentGroup,
headCenterLocalY
  } = opts;

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const gauss = (v, center, width) => Math.exp(-Math.pow((v - center) / width, 2));

  // ---------------------------------------------------------------------------
  // 1. SCULPTED HEAD (SphereGeometry(headWidth, 16, 13) -> 384 triangles)
  //    16 radial segments aligns vertices on X=0 (front/back) & Z=0 (sides).
  // ---------------------------------------------------------------------------
  const headGeo = new THREE.SphereGeometry(headWidth, 24, 18);
  const hPos = headGeo.attributes.position;
  const aspectY = headR / headWidth;

  for (let i = 0; i < hPos.count; i++) {
let x = hPos.getX(i);
let y = hPos.getY(i);
let z = hPos.getZ(i);

const nx = x / headWidth;
const ny = y / headWidth;
const nz = z / headWidth;
const absNx = Math.abs(nx);

// Base cranial proportions (sleek semi-realistic anime oval, ~0.80 width/height)
const xBase = isMale ? 0.78 : 0.80;
const yBase = (isMale ? 1.04 : 1.02) * aspectY;
const zBase = isMale ? 0.96 : 0.92;

x *= xBase;
y *= yBase;
z *= zBase;

// --- FRONT VIEW: Temple flattening, cheekbone fullness, tapered jawline & chin ---
if (nz > 0.05 && ny > -0.10 && ny < 0.42 && absNx > 0.65) {
  // Subtle temple plane
  const templeT = gauss(ny, 0.16, 0.22) * clamp((absNx - 0.65) / 0.35, 0, 1);
  x *= 1 - 0.045 * templeT;
}

if (nz > 0.0 && ny > -0.25 && ny < 0.10) {
  // Zygomatic / cheekbone subtle fullness
  const cheekT = gauss(ny, -0.08, 0.14) * gauss(absNx, 0.72, 0.25);
  x += Math.sign(x) * headWidth * (isMale ? 0.035 : 0.025) * cheekT;
  z += headWidth * (isMale ? 0.025 : 0.020) * cheekT;
}

if (ny < -0.14) {
  // Jawline & chin V-taper (stronger V-taper for Female, firmer jaw for Male)
  const jawT = clamp((-ny - 0.14) / 0.86, 0, 1);
  const taperPower = isMale ? 1.55 : 1.32;
  const taperAmt = isMale ? 0.40 : 0.55;
  const backWeight = nz > -0.25 ? 1.0 : 0.65;
  x *= 1 - taperAmt * Math.pow(jawT, taperPower) * backWeight;
}

// --- SIDE VIEW: Cranium/occiput, brow ridge, nose bridge, jaw angle, chin ---
// Occipital curve (back of skull fullness)
if (nz < -0.10) {
  const occiputT = gauss(ny, 0.20, 0.38) * clamp((-nz - 0.10) / 0.85, 0, 1);
  z -= headWidth * (isMale ? 0.085 : 0.095) * occiputT;
}

// Sub-occipital tuck where skull meets the neck
if (ny < -0.28 && nz < -0.05) {
  const subOccT = clamp((-ny - 0.28) / 0.72, 0, 1) * clamp((-nz - 0.05) / 0.85, 0, 1);
  z += headWidth * 0.18 * subOccT;
  y += headR * 0.14 * subOccT;
}

// Forehead / brow ridge & orbital plane
if (nz > 0.30) {
  const browT = gauss(ny, 0.18, 0.13) * clamp((nz - 0.30) / 0.70, 0, 1);
  z += headWidth * (isMale ? 0.055 : 0.025) * browT;

  // Subtle orbital / eye-socket plane (featureless mannequin contour)
  const orbitT = gauss(ny, 0.02, 0.11) * gauss(absNx, 0.34, 0.22) * clamp((nz - 0.40) / 0.60, 0, 1);
  z -= headWidth * (isMale ? 0.032 : 0.022) * orbitT;

  // Centerline anime nose-bridge & mid-face plane
  const noseT = gauss(ny, -0.16, 0.14) * gauss(absNx, 0.0, 0.22) * clamp((nz - 0.45) / 0.55, 0, 1);
  z += headWidth * (isMale ? 0.085 : 0.065) * noseT;
}

// Chin projection (front-bottom)
if (ny < -0.45 && nz > 0.15) {
  const chinT = gauss(ny, -0.78, 0.22) * gauss(absNx, 0.0, 0.36) * clamp((nz - 0.15) / 0.80, 0, 1);
  z += headWidth * (isMale ? 0.085 : 0.060) * chinT;
  y -= headR * (isMale ? 0.055 : 0.045) * chinT;
}

// Gonial / jaw angle definition on sides
if (ny < -0.22 && ny > -0.68 && absNx > 0.32 && nz > -0.35 && nz < 0.30) {
  const gonialT = gauss(ny, -0.44, 0.16) * gauss(nz, -0.05, 0.22) * clamp((absNx - 0.32) / 0.55, 0, 1);
  x += Math.sign(x) * headWidth * (isMale ? 0.045 : 0.018) * gonialT;
  y -= headR * (isMale ? 0.030 : 0.012) * gonialT;
}

hPos.setXYZ(i, x, y, z);
  }
  headGeo.computeVertexNormals();

  const headMesh = addPart(
parentGroup,
headGeo,
skinMat,
[0, headCenterLocalY, 0],
[0, 0, 0],
true,
'Head'
  );

  // ---------------------------------------------------------------------------
  // 2. ANATOMICAL NECK (CylinderGeometry(..., 10, 4, true) -> 80 triangles)
  //    Subtle trapezius flare at base + forward cervical tilt.
  // ---------------------------------------------------------------------------
  const neckTopR = headWidth * (isMale ? 0.46 : 0.36);
  const neckBotR = headWidth * (isMale ? 0.56 : 0.44);
  const neckSpan = Math.max(0.09, neckH + 0.035);
  const neckGeo = new THREE.CylinderGeometry(neckTopR, neckBotR, neckSpan, 10, 4, true);
  const nPos = neckGeo.attributes.position;

  for (let i = 0; i < nPos.count; i++) {
let x = nPos.getX(i);
const y = nPos.getY(i);
let z = nPos.getZ(i);

// Normalized height: 0 at base, 1 at skull attachment
const t = clamp((y + neckSpan * 0.5) / neckSpan, 0, 1);

// Gentle hourglass waist near mid-neck (t ~ 0.55) + trapezius flare at base (t -> 0)
const trapFlare = Math.pow(1 - t, 2.2);
const midPinch = 1 - 0.05 * Math.sin(t * Math.PI);
x *= midPinch * (1 + (isMale ? 0.14 : 0.09) * trapFlare);
z *= midPinch * (1 + (isMale ? 0.05 : 0.03) * trapFlare);

// Subtle back trapezius slope at base (nz < 0)
if (z < 0) {
  z -= neckBotR * (isMale ? 0.06 : 0.03) * trapFlare * clamp(-z / neckBotR, 0, 1);
}

// Gentle forward cervical tilt as neck rises toward skull base
z += neckSpan * 0.06 * (t - 0.5);

nPos.setXYZ(i, x, y, z);
  }
  neckGeo.computeVertexNormals();

  const neckLocalY = neckSpan * 0.44;
  const neckLocalZ = 0.004;
  const neckMesh = addPart(
parentGroup,
neckGeo,
skinMat,
[0, neckLocalY, neckLocalZ],
[0, 0, 0],
true,
'Neck'
  );

  // ---------------------------------------------------------------------------
  // 3. SCULPTED EARS (SphereGeometry(1, 6, 5) -> 48 tris each, 96 tris total)
  // ---------------------------------------------------------------------------
  const makeEarGeo = (sideSign) => {
const earGeo = new THREE.SphereGeometry(1, 6, 5);
const ePos = earGeo.attributes.position;
const earW = headWidth * (isMale ? 0.085 : 0.075);
const earH = headR * (isMale ? 0.26 : 0.23);
const earD = headWidth * (isMale ? 0.155 : 0.135);

for (let i = 0; i < ePos.count; i++) {
  let x = ePos.getX(i);
  let y = ePos.getY(i);
  let z = ePos.getZ(i);

  // Taper bottom lobe narrower than upper helix
  const lobeT = clamp((-y + 0.1) / 1.1, 0, 1);
  z *= 1 - 0.30 * Math.pow(lobeT, 1.4);

  // Subtle outer concha concavity on the outward-facing side
  if (x * sideSign > 0.1 && Math.abs(y) < 0.6 && z > -0.3) {
    const concha = gauss(y, -0.05, 0.45) * gauss(z, 0.15, 0.45);
    x -= sideSign * 0.28 * concha;
  }

  ePos.setXYZ(i, x * earW, y * earH, z * earD);
}
earGeo.computeVertexNormals();
return earGeo;
  };

  const earX = headWidth * (isMale ? 0.74 : 0.76);
  const earY = headCenterLocalY - headR * 0.11;
  const earZ = -headWidth * 0.06;

  const earL = addPart(
parentGroup,
makeEarGeo(1),
skinMat,
[earX, earY, earZ],
[-0.14, 0.26, -0.06],
true,
'Ear_L'
  );

  const earR = addPart(
parentGroup,
makeEarGeo(-1),
skinMat,
[-earX, earY, earZ],
[-0.14, -0.26, 0.06],
true,
'Ear_R'
  );

  return {
headMesh,
neckMesh,
earL,
earR,
triangleCount: 560
  };
}

/**
 * buildSculptedTorso(THREE, opts)
 *
 * Procedural multi-ring lofted torso mesh (Torso + Ribcage + Waist + Pelvis)
 * for Three.js r128, sculpted to match male and female anatomical reference
 * across Front, Side (S-curve), and Back (spine groove, scapulae, glutes).
 *
 * @param {object} THREE - Three.js r128 namespace
 * @param {object} opts
 * @param {boolean} opts.isMale - Male vs. Female anatomical proportions & sculpting
 * @param {number}  opts.bw - Body width multiplier (already factored into W, or fallback)
 * @param {object}  opts.L - Vertical landmarks { pelvisY, waistY, chestY, shoulderY }
 * @param {object}  opts.W - Half-widths { shoulderHalfW, waistHalfW, hipHalfW }
 * @param {object}  opts.mat - Three.js Material for the torso mesh
 * @param {function} opts.addPart - Helper: addPart(parent, geo, mat, pos, rot, addOutline, partName)
 * @param {object}  opts.hipsGroup - Parent THREE.Group positioned at L.pelvisY
 * @param {object}  [opts.chestGroup] - Optional fallback THREE.Group positioned at L.waistY
 * @returns {{ mesh: THREE.Mesh, geometry: THREE.BufferGeometry, rings: Array, triangleCount: number }}
 */
function buildSculptedTorso(THREE, opts) {
  const {
isMale = true,
bw = 1.0,
L,
W,
mat,
addPart,
hipsGroup,
chestGroup
  } = opts;

  const RADIAL_SEGMENTS = 24;
  const targetParent = hipsGroup || chestGroup;
  const originY = hipsGroup ? L.pelvisY : L.waistY;

  const pelvisH = Math.max(0.05, L.waistY - L.pelvisY);
  const chestSpan = Math.max(0.05, L.chestY - L.waistY);
  const upperSpan = Math.max(0.05, L.shoulderY - L.chestY);

  const shW = W.shoulderHalfW;
  const waW = W.waistHalfW;
  const hiW = W.hipHalfW;

  // Base anatomical depth scale relative to width
  const depthScale = isMale ? 0.86 : 0.84;
  const refDepth = waW * depthScale;

  // 14 vertical anatomical rings from pelvic floor to neck collar
  const rings = isMale
? [
    // 0: Pelvic floor / anatomical V-groin base
    {
      name: 'pelvic_floor',
      y: L.pelvisY - pelvisH * 0.42,
      rx: hiW * 0.26,
      rzFront: refDepth * 0.58,
      rzBack: refDepth * 0.70,
      zCenter: -refDepth * 0.04,
      pecAmp: 0,
      gluteAmp: refDepth * 0.04,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.12,
      sternumDip: 0,
      boxiness: 0
    },
    // 0b: Rounded lower glute fold (Male)
    {
      name: 'glute_fold',
      y: L.pelvisY - pelvisH * 0.22,
      rx: hiW * 0.82,
      rzFront: refDepth * 0.78,
      rzBack: refDepth * 0.96,
      zCenter: -refDepth * 0.06,
      pecAmp: 0,
      gluteAmp: refDepth * 0.16,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.15,
      sternumDip: 0,
      boxiness: 0.02
    },
    // 1: Lower glute / hip trochanter
    {
      name: 'lower_hip',
      y: L.pelvisY - pelvisH * 0.04,
      rx: hiW * 0.96,
      rzFront: refDepth * 0.90,
      rzBack: refDepth * 1.04,
      zCenter: -refDepth * 0.07,
      pecAmp: 0,
      gluteAmp: refDepth * 0.20,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.11,
      sternumDip: 0,
      boxiness: 0.05
    },
    // 2: Pelvis / glute peak
    {
      name: 'pelvis_peak',
      y: L.pelvisY + pelvisH * 0.16,
      rx: hiW * 0.99,
      rzFront: refDepth * 0.94,
      rzBack: refDepth * 1.06,
      zCenter: -refDepth * 0.06,
      pecAmp: 0,
      gluteAmp: refDepth * 0.19,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.10,
      sternumDip: 0,
      boxiness: 0.06
    },
    // 3: Iliac crest / upper hip
    {
      name: 'iliac_crest',
      y: L.pelvisY + pelvisH * 0.44,
      rx: hiW * 0.95,
      rzFront: refDepth * 0.93,
      rzBack: refDepth * 0.92,
      zCenter: -refDepth * 0.02,
      pecAmp: 0,
      gluteAmp: refDepth * 0.06,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.08,
      sternumDip: refDepth * 0.02,
      boxiness: 0.07
    },
    // 4: Lower abdomen / oblique
    {
      name: 'lower_abdomen',
      y: L.pelvisY + pelvisH * 0.74,
      rx: waW * 1.04,
      rzFront: refDepth * 0.92,
      rzBack: refDepth * 0.86,
      zCenter: refDepth * 0.02,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.07,
      sternumDip: refDepth * 0.03,
      boxiness: 0.08
    },
    // 5: Waist / navel (athletic taper, gentle lumbar curve)
    {
      name: 'waist',
      y: L.waistY,
      rx: waW * 1.01,
      rzFront: refDepth * 0.94,
      rzBack: refDepth * 0.84,
      zCenter: refDepth * 0.05,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.08,
      sternumDip: refDepth * 0.04,
      boxiness: 0.09
    },
    // 6: Lower ribcage / solar plexus
    {
      name: 'lower_ribcage',
      y: L.waistY + chestSpan * 0.34,
      rx: waW * 1.09,
      rzFront: refDepth * 1.00,
      rzBack: refDepth * 0.90,
      zCenter: refDepth * 0.06,
      pecAmp: refDepth * 0.04,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.08,
      sternumDip: refDepth * 0.05,
      boxiness: 0.11
    },
    // 7: Mid ribcage / under-pectoral
    {
      name: 'mid_ribcage',
      y: L.waistY + chestSpan * 0.68,
      rx: shW * 0.86,
      rzFront: refDepth * 1.06,
      rzBack: refDepth * 0.98,
      zCenter: refDepth * 0.05,
      pecAmp: refDepth * 0.14,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.05,
      spineGroove: refDepth * 0.08,
      sternumDip: refDepth * 0.07,
      boxiness: 0.13
    },
    // 8: Chest / pectoral peak & lats
    {
      name: 'chest_peak',
      y: L.chestY,
      rx: shW * 0.95,
      rzFront: refDepth * 1.12,
      rzBack: refDepth * 1.04,
      zCenter: refDepth * 0.04,
      pecAmp: refDepth * 0.24,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.12,
      spineGroove: refDepth * 0.09,
      sternumDip: refDepth * 0.09,
      boxiness: 0.14
    },
    // 9: Upper chest / axilla
    {
      name: 'upper_chest',
      y: L.chestY + upperSpan * 0.42,
      rx: shW * 1.00,
      rzFront: refDepth * 1.08,
      rzBack: refDepth * 1.04,
      zCenter: refDepth * 0.02,
      pecAmp: refDepth * 0.14,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.14,
      spineGroove: refDepth * 0.08,
      sternumDip: refDepth * 0.05,
      boxiness: 0.12
    },
    // 10: Sub-clavicle
    {
      name: 'sub_clavicle',
      y: L.chestY + upperSpan * 0.76,
      rx: shW * 0.99,
      rzFront: refDepth * 0.96,
      rzBack: refDepth * 0.98,
      zCenter: 0,
      pecAmp: refDepth * 0.04,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.09,
      spineGroove: refDepth * 0.06,
      sternumDip: refDepth * 0.02,
      boxiness: 0.10
    },
    // 11: Clavicle / broad shoulder line
    {
      name: 'clavicle',
      y: L.shoulderY,
      rx: shW * 0.93,
      rzFront: refDepth * 0.84,
      rzBack: refDepth * 0.88,
      zCenter: -refDepth * 0.02,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.04,
      spineGroove: refDepth * 0.04,
      sternumDip: 0,
      boxiness: 0.07
    },
    // 12: Trapezius slope
    {
      name: 'trapezius',
      y: L.shoulderY + upperSpan * 0.22,
      rx: shW * 0.56,
      rzFront: refDepth * 0.66,
      rzBack: refDepth * 0.72,
      zCenter: -refDepth * 0.03,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.02,
      sternumDip: 0,
      boxiness: 0.03
    },
    // 13: Neck base collar
    {
      name: 'neck_base',
      y: L.shoulderY + upperSpan * 0.42,
      rx: shW * 0.34,
      rzFront: refDepth * 0.56,
      rzBack: refDepth * 0.58,
      zCenter: -refDepth * 0.02,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: 0,
      sternumDip: 0,
      boxiness: 0
    }
  ]
: [
    // 0: Pelvic floor / anatomical V-groin base
    {
      name: 'pelvic_floor',
      y: L.pelvisY - pelvisH * 0.42,
      rx: hiW * 0.28,
      rzFront: refDepth * 0.56,
      rzBack: refDepth * 0.72,
      zCenter: -refDepth * 0.05,
      pecAmp: 0,
      gluteAmp: refDepth * 0.04,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.12,
      sternumDip: 0,
      boxiness: 0
    },
    // 0b: Rounded lower glute fold
    {
      name: 'glute_fold',
      y: L.pelvisY - pelvisH * 0.24,
      rx: hiW * 0.73,
      rzFront: refDepth * 0.76,
      rzBack: refDepth * 0.98,
      zCenter: -refDepth * 0.08,
      pecAmp: 0,
      gluteAmp: refDepth * 0.16,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.18,
      sternumDip: 0,
      boxiness: 0
    },
    // 1: Mid-lower glute / hip peak (smooth hemisphere)
    {
      name: 'lower_hip',
      y: L.pelvisY - pelvisH * 0.02,
      rx: hiW * 0.92,
      rzFront: refDepth * 0.88,
      rzBack: refDepth * 1.12,
      zCenter: -refDepth * 0.10,
      pecAmp: 0,
      gluteAmp: refDepth * 0.28,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.18,
      sternumDip: 0,
      boxiness: 0
    },
    // 2: Pelvis / upper glute fullness
    {
      name: 'pelvis_peak',
      y: L.pelvisY + pelvisH * 0.22,
      rx: hiW * 0.95,
      rzFront: refDepth * 0.92,
      rzBack: refDepth * 1.08,
      zCenter: -refDepth * 0.07,
      pecAmp: 0,
      gluteAmp: refDepth * 0.20,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.13,
      sternumDip: 0,
      boxiness: 0
    },
    // 3: Iliac crest / upper hip curve
    {
      name: 'iliac_crest',
      y: L.pelvisY + pelvisH * 0.46,
      rx: hiW * 0.94,
      rzFront: refDepth * 0.88,
      rzBack: refDepth * 0.94,
      zCenter: -refDepth * 0.02,
      pecAmp: 0,
      gluteAmp: refDepth * 0.06,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.08,
      sternumDip: 0,
      boxiness: 0
    },
    // 4: Lower abdomen / smooth hourglass transition
    {
      name: 'lower_abdomen',
      y: L.pelvisY + pelvisH * 0.74,
      rx: waW * 1.09,
      rzFront: refDepth * 0.86,
      rzBack: refDepth * 0.82,
      zCenter: refDepth * 0.04,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.08,
      sternumDip: 0,
      boxiness: 0
    },
    // 5: Waist / natural anime hourglass & lumbar curve
    {
      name: 'waist',
      y: L.waistY,
      rx: waW * 0.94,
      rzFront: refDepth * 0.84,
      rzBack: refDepth * 0.78,
      zCenter: refDepth * 0.08,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.09,
      sternumDip: 0,
      boxiness: 0
    },
    // 6: Lower ribcage / slender rib flare
    {
      name: 'lower_ribcage',
      y: L.waistY + chestSpan * 0.34,
      rx: waW * 0.95,
      rzFront: refDepth * 0.88,
      rzBack: refDepth * 0.82,
      zCenter: refDepth * 0.07,
      pecAmp: refDepth * 0.04,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.08,
      sternumDip: refDepth * 0.02,
      boxiness: 0
    },
    // 7: Under-bust / mid ribcage
    {
      name: 'mid_ribcage',
      y: L.waistY + chestSpan * 0.68,
      rx: shW * 0.82,
      rzFront: refDepth * 0.92,
      rzBack: refDepth * 0.88,
      zCenter: refDepth * 0.05,
      pecAmp: refDepth * 0.16,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.04,
      spineGroove: refDepth * 0.07,
      sternumDip: refDepth * 0.06,
      boxiness: 0
    },
    // 8: Bust peak / chest forward S-curve
    {
      name: 'chest_peak',
      y: L.chestY - upperSpan * 0.06,
      rx: shW * 0.86,
      rzFront: refDepth * 0.98,
      rzBack: refDepth * 0.94,
      zCenter: refDepth * 0.04,
      pecAmp: refDepth * 0.62,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.12,
      spineGroove: refDepth * 0.12,
      sternumDip: refDepth * 0.18,
      boxiness: 0
    },
    // 9: Upper chest / axilla
    {
      name: 'upper_chest',
      y: L.chestY + upperSpan * 0.42,
      rx: shW * 0.90,
      rzFront: refDepth * 0.92,
      rzBack: refDepth * 0.92,
      zCenter: refDepth * 0.02,
      pecAmp: refDepth * 0.14,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.09,
      spineGroove: refDepth * 0.07,
      sternumDip: refDepth * 0.04,
      boxiness: 0
    },
    // 10: Sub-clavicle (sloped shoulder transition)
    {
      name: 'sub_clavicle',
      y: L.chestY + upperSpan * 0.76,
      rx: shW * 0.87,
      rzFront: refDepth * 0.84,
      rzBack: refDepth * 0.86,
      zCenter: 0,
      pecAmp: refDepth * 0.03,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.05,
      spineGroove: refDepth * 0.05,
      sternumDip: 0,
      boxiness: 0
    },
    // 11: Sloped clavicle / shoulder line
    {
      name: 'clavicle',
      y: L.shoulderY,
      rx: shW * 0.85,
      rzFront: refDepth * 0.76,
      rzBack: refDepth * 0.80,
      zCenter: -refDepth * 0.02,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: refDepth * 0.02,
      spineGroove: refDepth * 0.03,
      sternumDip: 0,
      boxiness: 0
    },
    // 12: Delicate trapezius slope
    {
      name: 'trapezius',
      y: L.shoulderY + upperSpan * 0.22,
      rx: shW * 0.54,
      rzFront: refDepth * 0.58,
      rzBack: refDepth * 0.62,
      zCenter: -refDepth * 0.02,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: refDepth * 0.02,
      sternumDip: 0,
      boxiness: 0
    },
    // 13: Neck base collar
    {
      name: 'neck_base',
      y: L.shoulderY + upperSpan * 0.42,
      rx: shW * 0.28,
      rzFront: refDepth * 0.48,
      rzBack: refDepth * 0.50,
      zCenter: -refDepth * 0.01,
      pecAmp: 0,
      gluteAmp: 0,
      scapulaAmp: 0,
      spineGroove: 0,
      sternumDip: 0,
      boxiness: 0
    }
  ];

  // Catmull-Rom spline interpolation between anatomical key rings for smooth sculpting curves
  function catmullRom(p0, p1, p2, p3, t) {
const t2 = t * t, t3 = t2 * t;
return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }
  const splineKeys = ['y', 'rx', 'rzFront', 'rzBack', 'zCenter', 'pecAmp', 'gluteAmp', 'scapulaAmp', 'spineGroove', 'sternumDip', 'boxiness'];
  const smoothRings = [];
  const subDiv = 2;
  for (let i = 0; i < rings.length - 1; i++) {
const r0 = rings[Math.max(0, i - 1)];
const r1 = rings[i];
const r2 = rings[i + 1];
const r3 = rings[Math.min(rings.length - 1, i + 2)];
for (let step = 0; step < subDiv; step++) {
  const t = step / subDiv;
  const nr = { name: step === 0 ? r1.name : `${r1.name}_s${step}` };
  splineKeys.forEach(k => {
    const val = catmullRom(r0[k] || 0, r1[k] || 0, r2[k] || 0, r3[k] || 0, t);
    nr[k] = (k === 'rx' || k === 'rzFront' || k === 'rzBack') ? Math.max(0.005, val) : val;
  });
  smoothRings.push(nr);
}
  }
  smoothRings.push(rings[rings.length - 1]);

  const activeRings = smoothRings;
  const ringCount = activeRings.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r < ringCount; r++) {
const ring = activeRings[r];
const localY = ring.y - originY;
const v = r / (ringCount - 1);

for (let i = 0; i < RADIAL_SEGMENTS; i++) {
  const u = i / RADIAL_SEGMENTS;
  const theta = u * Math.PI * 2;
  const s = Math.sin(theta); // lateral (-1..+1, 0 at front/back center)
  const c = Math.cos(theta); // anterior/posterior (+1 front, -1 back)

  const frontW = Math.max(0, c);
  const backW = Math.max(0, -c);

  // Subtle superellipse squaring for male ribcage/shoulder silhouette
  const boxFactor = ring.boxiness > 0
    ? 1 + ring.boxiness * Math.pow(Math.sin(2 * theta), 2)
    : 1;

  const x = s * ring.rx * boxFactor;
  const baseRz = c >= 0 ? ring.rzFront : ring.rzBack;
  let z = ring.zCenter + c * baseRz * boxFactor;

  // Bilateral front mounds (pectorals / bust) with central sternum valley
  if (frontW > 0) {
    const peakS = isMale ? 0.44 : 0.42;
    const spreadS = isMale ? 0.30 : 0.24;
    const lobeFront = Math.exp(-Math.pow((Math.abs(s) - peakS) / spreadS, 2)) * Math.pow(frontW, 1.4);
    const sternum = Math.pow(frontW, 8) * Math.exp(-Math.pow(s / 0.16, 2));
    z += ring.pecAmp * lobeFront - ring.sternumDip * sternum;
  }

  // Bilateral back mounds (glutes / scapulae) with central spine groove / gluteal cleft
  if (backW > 0) {
    const lobeBack = Math.exp(-Math.pow((Math.abs(s) - 0.42) / 0.28, 2)) * Math.pow(backW, 1.35);
    const spine = Math.pow(backW, 8) * Math.exp(-Math.pow(s / 0.16, 2));
    z -= (ring.gluteAmp + ring.scapulaAmp) * lobeBack - ring.spineGroove * spine;
  }

  positions.push(x, localY, z);
  uvs.push(u, v);
}
  }

  // Side wall quads (CCW outward winding)
  for (let r = 0; r < ringCount - 1; r++) {
const rowA = r * RADIAL_SEGMENTS;
const rowB = (r + 1) * RADIAL_SEGMENTS;
for (let i = 0; i < RADIAL_SEGMENTS; i++) {
  const next = (i + 1) % RADIAL_SEGMENTS;
  const a = rowA + i;
  const b = rowA + next;
  const c = rowB + i;
  const d = rowB + next;
  indices.push(a, b, d);
  indices.push(a, d, c);
}
  }

  // Bottom cap center vertex
  const bottomRing = activeRings[0];
  const bottomCenterIdx = positions.length / 3;
  positions.push(0, bottomRing.y - originY, bottomRing.zCenter);
  uvs.push(0.5, 0);
  for (let i = 0; i < RADIAL_SEGMENTS; i++) {
const next = (i + 1) % RADIAL_SEGMENTS;
indices.push(bottomCenterIdx, next, i);
  }

  // Top cap center vertex
  const topRing = activeRings[ringCount - 1];
  const topRow = (ringCount - 1) * RADIAL_SEGMENTS;
  const topCenterIdx = positions.length / 3;
  positions.push(0, topRing.y - originY, topRing.zCenter);
  uvs.push(0.5, 1);
  for (let i = 0; i < RADIAL_SEGMENTS; i++) {
const next = (i + 1) % RADIAL_SEGMENTS;
indices.push(topCenterIdx, topRow + i, topRow + next);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const mesh = typeof addPart === 'function'
? addPart(targetParent, geometry, mat, [0, 0, 0], [0, 0, 0], true, 'SculptedTorso')
: (() => {
    const m = new THREE.Mesh(geometry, mat);
    m.name = 'SculptedTorso';
    if (targetParent) targetParent.add(m);
    return m;
  })();

  return {
mesh,
geometry,
rings: rings.map(r => ({ name: r.name, y: r.y, rx: r.rx, rzFront: r.rzFront, rzBack: r.rzBack })),
triangleCount: indices.length / 3
  };
}

/**
 * Standalone Three.js r128 sculpted limb builder for Male & Female mannequins.
 * Signature: buildSculptedLimbs(THREE, opts)
 *
 * opts: {
 *   isMale, bw, LB, W, L, armZ, elbowBend, legSpread,
 *   skinMat, outPriMat, outSecMat, outAccMat, mannequinMode,
 *   addPart, chestGroup, hipsGroup
 * }
 *
 * Returns: { lArm, rArm, lElbow, rElbow, lLeg, rLeg, lKnee, rKnee }
 */
function buildSculptedLimbs(THREE, opts) {
  const {
isMale,
bw = 1.0,
LB,
W,
L,
armZ = 0.22,
elbowBend = -0.18,
legSpread = 0.06,
skinMat,
outPriMat,
outSecMat,
outAccMat,
mannequinMode = true,
addPart,
chestGroup,
hipsGroup
  } = opts;

  const scaleBW = Math.sqrt(Math.max(0.4, bw));

  /**
   * Creates a closed, smoothly lofted BufferGeometry along the Y axis.
   * Each ring: { y, rx, rzFront, rzBack, ox, oz, rxInner, rxOuter }
   * sideSign (+1 for Left, -1 for Right) allows lateral/medial asymmetry.
   */
  function createLoftedYGeometry(rawRings, radialSegs, sideSign, capTop = true, capBot = true) {
let rings = rawRings;
if (rawRings.length >= 5) {
  const cr = (p0, p1, p2, p3, t) => {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  };
  const norm = (r) => ({
    y: r.y,
    rx: r.rx !== undefined ? r.rx : ((r.rxOuter + r.rxInner) * 0.5),
    rxOuter: r.rxOuter !== undefined ? r.rxOuter : r.rx,
    rxInner: r.rxInner !== undefined ? r.rxInner : r.rx,
    rzFront: r.rzFront !== undefined ? r.rzFront : r.rx,
    rzBack: r.rzBack !== undefined ? r.rzBack : r.rx,
    ox: r.ox || 0,
    oz: r.oz || 0
  });
  const nRings = rawRings.map(norm);
  const resampled = [];
  for (let i = 0; i < nRings.length - 1; i++) {
    const a = nRings[Math.max(0, i - 1)];
    const b = nRings[i];
    const c = nRings[i + 1];
    const d = nRings[Math.min(nRings.length - 1, i + 2)];
    for (let st = 0; st < 2; st++) {
      const t = st / 2;
      resampled.push({
        y: cr(a.y, b.y, c.y, d.y, t),
        rx: Math.max(0.003, cr(a.rx, b.rx, c.rx, d.rx, t)),
        rxOuter: Math.max(0.003, cr(a.rxOuter, b.rxOuter, c.rxOuter, d.rxOuter, t)),
        rxInner: Math.max(0.003, cr(a.rxInner, b.rxInner, c.rxInner, d.rxInner, t)),
        rzFront: Math.max(0.003, cr(a.rzFront, b.rzFront, c.rzFront, d.rzFront, t)),
        rzBack: Math.max(0.003, cr(a.rzBack, b.rzBack, c.rzBack, d.rzBack, t)),
        ox: cr(a.ox, b.ox, c.ox, d.ox, t),
        oz: cr(a.oz, b.oz, c.oz, d.oz, t)
      });
    }
  }
  resampled.push(nRings[nRings.length - 1]);
  rings = resampled;
}
const numRings = rings.length;
const stride = radialSegs + 1;
const positions = [];
const uvs = [];
const indices = [];

for (let i = 0; i < numRings; i++) {
  const r = rings[i];
  const v = i / Math.max(1, numRings - 1);
  const rxBase = r.rx;
  const rxOut = r.rxOuter !== undefined ? r.rxOuter : rxBase;
  const rxIn = r.rxInner !== undefined ? r.rxInner : rxBase;
  const rzF = r.rzFront !== undefined ? r.rzFront : rxBase;
  const rzB = r.rzBack !== undefined ? r.rzBack : rxBase;
  const ox = r.ox || 0;
  const oz = r.oz || 0;

  for (let j = 0; j <= radialSegs; j++) {
    const u = j / radialSegs;
    const theta = u * Math.PI * 2;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);

    // Determine whether this vertex is on the outer (lateral) or inner (medial) side
    const isOuter = (ct * sideSign) >= 0;
    const rx = isOuter ? rxOut : rxIn;
    const rz = st >= 0 ? rzF : rzB;

    const px = ox + ct * rx;
    const py = r.y;
    const pz = oz + st * rz;

    positions.push(px, py, pz);
    uvs.push(u, 1 - v);
  }
}

// Side quads (outward-facing normals for top-to-bottom ring order)
for (let i = 0; i < numRings - 1; i++) {
  for (let j = 0; j < radialSegs; j++) {
    const a = i * stride + j;
    const b = i * stride + (j + 1);
    const c = (i + 1) * stride + j;
    const d = (i + 1) * stride + (j + 1);

    indices.push(a, b, c);
    indices.push(b, d, c);
  }
}

if (capTop) {
  const topCenterIdx = positions.length / 3;
  const topR = rings[0];
  positions.push(topR.ox || 0, topR.y, topR.oz || 0);
  uvs.push(0.5, 1);
  for (let j = 0; j < radialSegs; j++) {
    indices.push(topCenterIdx, j + 1, j);
  }
}

if (capBot) {
  const botCenterIdx = positions.length / 3;
  const botR = rings[numRings - 1];
  const botStart = (numRings - 1) * stride;
  positions.push(botR.ox || 0, botR.y, botR.oz || 0);
  uvs.push(0.5, 0);
  for (let j = 0; j < radialSegs; j++) {
    indices.push(botCenterIdx, botStart + j, botStart + j + 1);
  }
}

const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
geo.setIndex(indices);
geo.computeVertexNormals();
return geo;
  }

  /**
   * Creates a closed, smoothly lofted BufferGeometry along the Z axis (for Foot).
   * Each ring: { z, yTop, yBot, halfW, archLift, ox }
   * sideSign (+1 Left, -1 Right) applies subtle medial arch & big-toe asymmetry.
   */
  function createLoftedFootGeometry(rings, radialSegs, sideSign) {
const numRings = rings.length;
const stride = radialSegs + 1;
const positions = [];
const uvs = [];
const indices = [];

for (let i = 0; i < numRings; i++) {
  const r = rings[i];
  const v = i / Math.max(1, numRings - 1);
  const yMid = 0.5 * (r.yTop + r.yBot);
  const ry = Math.max(0.002, 0.5 * (r.yTop - r.yBot));
  const rx = Math.max(0.002, r.halfW);
  const ox = r.ox || 0;
  const archLift = r.archLift || 0;

  for (let j = 0; j <= radialSegs; j++) {
    const u = j / radialSegs;
    const theta = u * Math.PI * 2;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);

    // Flatten the sole on the bottom half (st < 0)
    let localY;
    if (st < 0) {
      // Smoothly flatten bottom while keeping rounded side edges
      const flatBlend = Math.pow(Math.abs(st), 0.55);
      localY = yMid - flatBlend * ry;
      // Subtle medial arch lift on the inner side (-sideSign * X)
      const medialWeight = Math.max(0, -(ct * sideSign));
      localY += archLift * medialWeight * flatBlend;
    } else {
      localY = yMid + st * ry;
    }

    const px = ox + ct * rx;
    const py = localY;
    const pz = r.z;

    positions.push(px, py, pz);
    uvs.push(u, v);
  }
}

// Side quads (outward-facing normals for -Z to +Z ring order)
for (let i = 0; i < numRings - 1; i++) {
  for (let j = 0; j < radialSegs; j++) {
    const a = i * stride + j;
    const b = i * stride + (j + 1);
    const c = (i + 1) * stride + j;
    const d = (i + 1) * stride + (j + 1);

    indices.push(a, b, c);
    indices.push(b, d, c);
  }
}

// Back cap (-Z normal)
const backCenterIdx = positions.length / 3;
const backR = rings[0];
positions.push(backR.ox || 0, 0.5 * (backR.yTop + backR.yBot), backR.z);
uvs.push(0.5, 0);
for (let j = 0; j < radialSegs; j++) {
  indices.push(backCenterIdx, j + 1, j);
}

// Front cap (+Z normal)
const frontCenterIdx = positions.length / 3;
const frontR = rings[numRings - 1];
const frontStart = (numRings - 1) * stride;
positions.push(frontR.ox || 0, 0.5 * (frontR.yTop + frontR.yBot), frontR.z);
uvs.push(0.5, 1);
for (let j = 0; j < radialSegs; j++) {
  indices.push(frontCenterIdx, frontStart + j, frontStart + j + 1);
}

const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
geo.setIndex(indices);
geo.computeVertexNormals();
return geo;
  }

  /**
   * Builds a sculpted Hand (Palm + Thumb + 4 tapered Fingers) attached to elbow.
   * Oriented for A-pose / idle: palm faces inward (-sideSign * X), thumb is forward (+Z).
   */
  function buildSculptedHand(elbowGroup, sideSign, label, armR, forearmLen) {
const handGroup = new THREE.Group();
handGroup.name = `Rig_Hand_${label}`;
handGroup.position.set(0, -forearmLen, 0);
handGroup.rotation.y = sideSign * 0.32;
elbowGroup.add(handGroup);

const handLen = (isMale ? 0.150 : 0.136) * scaleBW;
const palmLen = handLen * 0.52;
const fingerBaseLen = handLen * 0.48;
const palmThick = armR * (isMale ? 0.36 : 0.33);
const palmWidth = armR * (isMale ? 0.86 : 0.78);

// 1) Sculpted Palm (wrist -> mid-palm -> knuckle ridge)
const palmRings = [
  { y: 0.004,              rx: armR * 0.44, rzFront: armR * 0.56, rzBack: armR * 0.54, ox: 0, oz: 0 },
  { y: -palmLen * 0.25,    rx: palmThick * 1.08, rzFront: palmWidth * 0.88, rzBack: palmWidth * 0.82, ox: -sideSign * armR * 0.03, oz: armR * 0.04 },
  { y: -palmLen * 0.62,    rx: palmThick * 1.04, rzFront: palmWidth * 1.00, rzBack: palmWidth * 0.94, ox: -sideSign * armR * 0.06, oz: armR * 0.03 },
  { y: -palmLen * 0.92,    rx: palmThick * 0.88, rzFront: palmWidth * 0.96, rzBack: palmWidth * 0.90, ox: -sideSign * armR * 0.08, oz: 0 },
  { y: -palmLen,           rx: palmThick * 0.72, rzFront: palmWidth * 0.86, rzBack: palmWidth * 0.82, ox: -sideSign * armR * 0.09, oz: 0 }
];
const palmGeo = createLoftedYGeometry(palmRings, 12, sideSign);
addPart(handGroup, palmGeo, skinMat, [0, 0, 0], [0, 0, 0], true, `HandPalm_${label}`);

// 2) Sculpted Thumb (originates on anterior-upper palm, angles forward +Z & inward)
const thumbLen = handLen * 0.44;
const thumbR = armR * (isMale ? 0.21 : 0.175);
const thumbRings = [
  { y: 0,                 rx: thumbR * 1.15, rzFront: thumbR * 1.25, rzBack: thumbR * 1.15, ox: 0, oz: 0 },
  { y: -thumbLen * 0.45,  rx: thumbR * 0.96, rzFront: thumbR * 1.00, rzBack: thumbR * 0.96, ox: -sideSign * thumbR * 0.10, oz: thumbR * 0.12 },
  { y: -thumbLen * 0.82,  rx: thumbR * 0.82, rzFront: thumbR * 0.86, rzBack: thumbR * 0.82, ox: -sideSign * thumbR * 0.16, oz: thumbR * 0.18 },
  { y: -thumbLen,         rx: thumbR * 0.56, rzFront: thumbR * 0.60, rzBack: thumbR * 0.56, ox: -sideSign * thumbR * 0.18, oz: thumbR * 0.20 }
];
const thumbGeo = createLoftedYGeometry(thumbRings, 8, sideSign);
addPart(
  handGroup,
  thumbGeo,
  skinMat,
  [-sideSign * palmThick * 0.45, -palmLen * 0.24, palmWidth * 0.68],
  [-0.44, 0, -sideSign * 0.18],
  true,
  `HandThumb_${label}`
);

// 3) Four Tapered Fingers (Index -> Pinky arranged from +Z to -Z)
const fingerSpecs = [
  { name: 'Index',  zFrac:  0.60, lenMul: 0.91, rMul: 0.96, curlZ: -0.14 },
  { name: 'Middle', zFrac:  0.20, lenMul: 1.00, rMul: 1.00, curlZ: -0.16 },
  { name: 'Ring',   zFrac: -0.20, lenMul: 0.93, rMul: 0.94, curlZ: -0.17 },
  { name: 'Pinky',  zFrac: -0.58, lenMul: 0.73, rMul: 0.82, curlZ: -0.19 }
];

const baseFingerR = armR * (isMale ? 0.165 : 0.138);
for (let f = 0; f < fingerSpecs.length; f++) {
  const spec = fingerSpecs[f];
  const fLen = fingerBaseLen * spec.lenMul;
  const fR = baseFingerR * spec.rMul;
  const fRings = [
    { y: 0.003,       rx: fR * 1.02, rzFront: fR * 1.06, rzBack: fR * 1.06, ox: 0, oz: 0 },
    { y: -fLen * 0.42, rx: fR * 0.90, rzFront: fR * 0.92, rzBack: fR * 0.92, ox: -sideSign * fR * 0.20, oz: 0 },
    { y: -fLen * 0.78, rx: fR * 0.76, rzFront: fR * 0.78, rzBack: fR * 0.78, ox: -sideSign * fR * 0.45, oz: 0 },
    { y: -fLen,        rx: fR * 0.48, rzFront: fR * 0.52, rzBack: fR * 0.52, ox: -sideSign * fR * 0.62, oz: 0 }
  ];
  const fGeo = createLoftedYGeometry(fRings, 7, sideSign);
  addPart(
    handGroup,
    fGeo,
    skinMat,
    [-sideSign * armR * 0.09, -palmLen * 0.94, spec.zFrac * palmWidth * 0.90],
    [0, 0, sideSign * spec.curlZ],
    true,
    `Hand${spec.name}_${label}`
  );
}

return handGroup;
  }

  /**
   * Builds a sculpted Arm (Deltoid cap -> Bicep/Tricep -> Elbow -> Brachioradialis Forearm -> Wrist -> Hand).
   */
  function buildArm(sideSign, label) {
const arm = new THREE.Group();
arm.name = `Rig_Arm_${label}`;
arm.position.set(sideSign * (W.shoulderHalfW * 0.75), L.shoulderY - L.waistY - 0.015, 0);
arm.rotation.set(0.04, 0, sideSign * armZ);
chestGroup.add(arm);

const armR = (isMale ? 0.052 : 0.038) * scaleBW;
const uLen = LB.upperArmLen;
const fLen = LB.forearmLen;

// Upper Arm: Deltoid cap -> Bicep/Tricep belly -> Elbow taper
const upperRings = isMale
  ? [
      { y:  armR * 0.68, rx: armR * 0.58, rzFront: armR * 0.58, rzBack: armR * 0.58, ox: 0, oz: 0 },
      { y:  armR * 0.22, rxOuter: armR * 1.14, rxInner: armR * 0.92, rzFront: armR * 1.04, rzBack: armR * 1.04, ox: sideSign * armR * 0.12, oz: 0 },
      { y: -uLen * 0.14, rxOuter: armR * 1.22, rxInner: armR * 0.96, rzFront: armR * 1.10, rzBack: armR * 1.08, ox: sideSign * armR * 0.14, oz: 0 },
      { y: -uLen * 0.30, rxOuter: armR * 1.02, rxInner: armR * 0.92, rzFront: armR * 1.00, rzBack: armR * 0.96, ox: sideSign * armR * 0.05, oz: 0 },
      { y: -uLen * 0.52, rxOuter: armR * 0.98, rxInner: armR * 0.92, rzFront: armR * 1.10, rzBack: armR * 1.02, ox: 0, oz: armR * 0.04 },
      { y: -uLen * 0.76, rxOuter: armR * 0.88, rxInner: armR * 0.84, rzFront: armR * 0.90, rzBack: armR * 0.86, ox: 0, oz: 0 },
      { y: -uLen * 0.94, rxOuter: armR * 0.80, rxInner: armR * 0.78, rzFront: armR * 0.78, rzBack: armR * 0.76, ox: 0, oz: -armR * 0.02 },
      { y: -uLen - armR * 0.10, rx: armR * 0.74, rzFront: armR * 0.72, rzBack: armR * 0.72, ox: 0, oz: 0 }
    ]
  : [
      { y:  armR * 0.62, rx: armR * 0.54, rzFront: armR * 0.54, rzBack: armR * 0.54, ox: 0, oz: 0 },
      { y:  armR * 0.18, rxOuter: armR * 1.02, rxInner: armR * 0.86, rzFront: armR * 0.94, rzBack: armR * 0.94, ox: sideSign * armR * 0.06, oz: 0 },
      { y: -uLen * 0.14, rxOuter: armR * 1.04, rxInner: armR * 0.88, rzFront: armR * 0.96, rzBack: armR * 0.94, ox: sideSign * armR * 0.06, oz: 0 },
      { y: -uLen * 0.32, rxOuter: armR * 0.92, rxInner: armR * 0.86, rzFront: armR * 0.90, rzBack: armR * 0.88, ox: sideSign * armR * 0.02, oz: 0 },
      { y: -uLen * 0.54, rxOuter: armR * 0.88, rxInner: armR * 0.84, rzFront: armR * 0.90, rzBack: armR * 0.86, ox: 0, oz: armR * 0.02 },
      { y: -uLen * 0.78, rxOuter: armR * 0.78, rxInner: armR * 0.76, rzFront: armR * 0.78, rzBack: armR * 0.76, ox: 0, oz: 0 },
      { y: -uLen * 0.95, rxOuter: armR * 0.72, rxInner: armR * 0.70, rzFront: armR * 0.70, rzBack: armR * 0.68, ox: 0, oz: 0 },
      { y: -uLen - armR * 0.08, rx: armR * 0.68, rzFront: armR * 0.66, rzBack: armR * 0.66, ox: 0, oz: 0 }
    ];

addPart(arm, new THREE.SphereGeometry(armR * 1.04, 12, 10), outSecMat, [-sideSign * armR * 0.10, -armR * 0.02, 0], [0, 0, 0], false, `DeltoidCap_${label}`);
const upperArmGeo = createLoftedYGeometry(upperRings, 14, sideSign, true, false);
addPart(arm, upperArmGeo, outSecMat, [0, 0, 0], [0, 0, 0], true, `UpperArm_${label}`);

// Elbow Pivot
const elbow = new THREE.Group();
elbow.name = `Rig_Elbow_${label}`;
elbow.position.set(0, -uLen, 0);
elbow.rotation.x = elbowBend;
arm.add(elbow);

// Forearm: Elbow overlap -> Brachioradialis swell -> Tapered slim Wrist
const forearmRings = isMale
  ? [
      { y:  armR * 0.16, rx: armR * 0.74, rzFront: armR * 0.74, rzBack: armR * 0.74, ox: 0, oz: 0 },
      { y: -fLen * 0.18, rxOuter: armR * 1.04, rxInner: armR * 0.92, rzFront: armR * 1.00, rzBack: armR * 0.92, ox: sideSign * armR * 0.07, oz: armR * 0.06 },
      { y: -fLen * 0.34, rxOuter: armR * 0.98, rxInner: armR * 0.88, rzFront: armR * 0.94, rzBack: armR * 0.88, ox: sideSign * armR * 0.05, oz: armR * 0.05 },
      { y: -fLen * 0.56, rx: armR * 0.78, rzFront: armR * 0.80, rzBack: armR * 0.76, ox: 0, oz: armR * 0.02 },
      { y: -fLen * 0.80, rx: armR * 0.62, rzFront: armR * 0.68, rzBack: armR * 0.66, ox: 0, oz: 0 },
      { y: -fLen,        rx: armR * 0.48, rzFront: armR * 0.60, rzBack: armR * 0.58, ox: 0, oz: 0 }
    ]
  : [
      { y:  armR * 0.14, rx: armR * 0.68, rzFront: armR * 0.68, rzBack: armR * 0.68, ox: 0, oz: 0 },
      { y: -fLen * 0.18, rxOuter: armR * 0.86, rxInner: armR * 0.80, rzFront: armR * 0.84, rzBack: armR * 0.78, ox: sideSign * armR * 0.04, oz: armR * 0.03 },
      { y: -fLen * 0.36, rxOuter: armR * 0.80, rxInner: armR * 0.76, rzFront: armR * 0.78, rzBack: armR * 0.74, ox: sideSign * armR * 0.02, oz: armR * 0.02 },
      { y: -fLen * 0.58, rx: armR * 0.66, rzFront: armR * 0.68, rzBack: armR * 0.66, ox: 0, oz: 0 },
      { y: -fLen * 0.82, rx: armR * 0.54, rzFront: armR * 0.60, rzBack: armR * 0.58, ox: 0, oz: 0 },
      { y: -fLen,        rx: armR * 0.43, rzFront: armR * 0.54, rzBack: armR * 0.52, ox: 0, oz: 0 }
    ];

const forearmGeo = createLoftedYGeometry(forearmRings, 14, sideSign, false, false);
addPart(elbow, forearmGeo, outAccMat, [0, 0, 0], [0, 0, 0], true, `Forearm_${label}`);

// Sculpted Hand
buildSculptedHand(elbow, sideSign, label, armR, fLen);

return { arm, elbow };
  }

  /**
   * Builds a sculpted Foot (Heel -> Arch -> Instep -> Forefoot -> Tapered Toes, flat sole on y = -ankleH).
   */
  function buildSculptedFoot(kneeGroup, sideSign, label, shinLen, legR) {
const ankleH = (L && L.ankleY) ? L.ankleY : 0.072 * scaleBW;
const footLen = (isMale ? 0.215 : 0.185) * scaleBW;
const footW = (isMale ? 0.045 : 0.036) * scaleBW;
const ySole = -shinLen - ankleH;
const yAnkleTop = -shinLen + legR * 0.06;

// Cross-sections from Heel (-Z) to Toes (+Z)
const footRings = [
  // Heel back
  { z: -footLen * 0.22, yBot: ySole + ankleH * 0.16, yTop: ySole + ankleH * 0.56, halfW: footW * 0.54, archLift: 0, ox: 0 },
  // Heel pad contact
  { z: -footLen * 0.12, yBot: ySole,                 yTop: ySole + ankleH * 0.88, halfW: footW * 0.72, archLift: 0, ox: 0 },
  // Ankle / Talus bridge
  { z:  0.00,           yBot: ySole,                 yTop: yAnkleTop,             halfW: footW * 0.76, archLift: ankleH * 0.08, ox: 0 },
  // Midfoot / Arch
  { z:  footLen * 0.22, yBot: ySole,                 yTop: ySole + ankleH * 0.72, halfW: footW * 0.82, archLift: ankleH * 0.16, ox: -sideSign * footW * 0.04 },
  // Instep taper -> Ball of foot
  { z:  footLen * 0.48, yBot: ySole,                 yTop: ySole + ankleH * 0.46, halfW: footW * 1.00, archLift: ankleH * 0.04, ox: -sideSign * footW * 0.03 },
  // Metatarsal heads / Forefoot
  { z:  footLen * 0.64, yBot: ySole,                 yTop: ySole + ankleH * 0.34, halfW: footW * 0.94, archLift: 0, ox: -sideSign * footW * 0.05 },
  // Toe taper
  { z:  footLen * 0.74, yBot: ySole + ankleH * 0.02, yTop: ySole + ankleH * 0.24, halfW: footW * 0.68, archLift: 0, ox: -sideSign * footW * 0.10 },
  // Toe tip
  { z:  footLen * 0.79, yBot: ySole + ankleH * 0.05, yTop: ySole + ankleH * 0.16, halfW: footW * 0.34, archLift: 0, ox: -sideSign * footW * 0.14 }
];

const footGeo = createLoftedFootGeometry(footRings, 16, sideSign);
addPart(kneeGroup, footGeo, outAccMat, [0, 0, 0], [0, 0, 0], true, `Foot_${label}`);
  }

  /**
   * Builds a sculpted Leg (Rounded Thigh -> Knee -> Gastrocnemius Calf/Shin -> Slim Ankle -> Foot).
   */
  function buildLeg(sideSign, label) {
const leg = new THREE.Group();
leg.name = `Rig_Leg_${label}`;
leg.position.set(sideSign * (W.hipHalfW * (isMale ? 0.56 : 0.45)), 0.015, -0.008);
leg.rotation.z = sideSign * (legSpread * 0.65);
hipsGroup.add(leg);

const legR = (isMale ? 0.078 : 0.068) * scaleBW;
const tLen = LB.thighLen;
const sLen = LB.shinLen;

// Thigh: Rounded upper thigh -> Quadriceps/Hamstring curve -> Taper to Knee
const thighRings = isMale
  ? [
      { y:  legR * 0.72, rxOuter: legR * 0.94, rxInner: legR * 0.94, rzFront: legR * 0.92, rzBack: legR * 1.00, ox: sideSign * legR * 0.02, oz: -legR * 0.01 },
      { y: -tLen * 0.12, rxOuter: legR * 1.06, rxInner: legR * 1.00, rzFront: legR * 1.02, rzBack: legR * 1.06, ox: sideSign * legR * 0.04, oz: 0 },
      { y: -tLen * 0.34, rxOuter: legR * 1.02, rxInner: legR * 0.96, rzFront: legR * 1.06, rzBack: legR * 1.02, ox: sideSign * legR * 0.02, oz: legR * 0.06 },
      { y: -tLen * 0.62, rxOuter: legR * 0.90, rxInner: legR * 0.86, rzFront: legR * 0.94, rzBack: legR * 0.88, ox: 0, oz: legR * 0.05 },
      { y: -tLen * 0.85, rx: legR * 0.80, rzFront: legR * 0.82, rzBack: legR * 0.78, ox: 0, oz: legR * 0.03 },
      { y: -tLen - legR * 0.12, rx: legR * 0.76, rzFront: legR * 0.80, rzBack: legR * 0.74, ox: 0, oz: legR * 0.04 }
    ]
  : [
      { y:  legR * 0.72, rxOuter: legR * 1.04, rxInner: legR * 0.96, rzFront: legR * 0.92, rzBack: legR * 1.06, ox: sideSign * legR * 0.04, oz: -legR * 0.03 },
      { y: -tLen * 0.14, rxOuter: legR * 1.15, rxInner: legR * 1.04, rzFront: legR * 1.02, rzBack: legR * 1.14, ox: sideSign * legR * 0.06, oz: -legR * 0.02 },
      { y: -tLen * 0.38, rxOuter: legR * 1.04, rxInner: legR * 0.94, rzFront: legR * 0.96, rzBack: legR * 1.00, ox: sideSign * legR * 0.04, oz: legR * 0.01 },
      { y: -tLen * 0.65, rxOuter: legR * 0.84, rxInner: legR * 0.80, rzFront: legR * 0.84, rzBack: legR * 0.82, ox: 0, oz: legR * 0.03 },
      { y: -tLen * 0.86, rx: legR * 0.72, rzFront: legR * 0.74, rzBack: legR * 0.70, ox: 0, oz: legR * 0.02 },
      { y: -tLen - legR * 0.10, rx: legR * 0.68, rzFront: legR * 0.72, rzBack: legR * 0.66, ox: 0, oz: legR * 0.03 }
    ];

const thighGeo = createLoftedYGeometry(thighRings, 16, sideSign, false, false);
addPart(leg, thighGeo, outSecMat, [0, 0, 0], [0, 0, 0], true, `Thigh_${label}`);

// Knee Pivot
const knee = new THREE.Group();
knee.name = `Rig_Knee_${label}`;
knee.position.set(0, -tLen, 0);
leg.add(knee);
addPart(knee, new THREE.SphereGeometry(legR * 0.66, 10, 8), outSecMat, [0, 0, legR * 0.08], [0, 0, 0], false, `KneeCap_${label}`);

if (!mannequinMode) {
  addPart(knee, new THREE.CylinderGeometry(legR * 0.94, legR * 0.82, 0.045, 10), outPriMat, [0, -0.02, 0], [0, 0, 0], true, `BootCuff_${label}`);
}

// Calf / Shin: Knee overlap -> Gastrocnemius posterior calf bulge -> Slim Ankle
const shinRings = isMale
  ? [
      { y:  legR * 0.16, rx: legR * 0.74, rzFront: legR * 0.76, rzBack: legR * 0.72, ox: 0, oz: legR * 0.02 },
      { y: -sLen * 0.12, rx: legR * 0.74, rzFront: legR * 0.72, rzBack: legR * 0.76, ox: 0, oz: -legR * 0.02 },
      { y: -sLen * 0.28, rxOuter: legR * 0.86, rxInner: legR * 0.82, rzFront: legR * 0.70, rzBack: legR * 0.96, ox: sideSign * legR * 0.03, oz: -legR * 0.14 },
      { y: -sLen * 0.42, rxOuter: legR * 0.84, rxInner: legR * 0.80, rzFront: legR * 0.68, rzBack: legR * 0.94, ox: sideSign * legR * 0.02, oz: -legR * 0.14 },
      { y: -sLen * 0.66, rx: legR * 0.64, rzFront: legR * 0.58, rzBack: legR * 0.68, ox: 0, oz: -legR * 0.05 },
      { y: -sLen * 0.86, rx: legR * 0.50, rzFront: legR * 0.52, rzBack: legR * 0.54, ox: 0, oz: -legR * 0.01 },
      { y: -sLen,        rx: legR * 0.47, rzFront: legR * 0.50, rzBack: legR * 0.50, ox: 0, oz: 0 }
    ]
  : [
      { y:  legR * 0.14, rx: legR * 0.66, rzFront: legR * 0.68, rzBack: legR * 0.64, ox: 0, oz: legR * 0.02 },
      { y: -sLen * 0.12, rx: legR * 0.65, rzFront: legR * 0.64, rzBack: legR * 0.66, ox: 0, oz: -legR * 0.01 },
      { y: -sLen * 0.26, rxOuter: legR * 0.75, rxInner: legR * 0.72, rzFront: legR * 0.58, rzBack: legR * 0.94, ox: sideSign * legR * 0.02, oz: -legR * 0.20 },
      { y: -sLen * 0.44, rxOuter: legR * 0.69, rxInner: legR * 0.65, rzFront: legR * 0.52, rzBack: legR * 0.86, ox: sideSign * legR * 0.01, oz: -legR * 0.18 },
      { y: -sLen * 0.68, rx: legR * 0.51, rzFront: legR * 0.46, rzBack: legR * 0.56, ox: 0, oz: -legR * 0.09 },
      { y: -sLen * 0.88, rx: legR * 0.41, rzFront: legR * 0.43, rzBack: legR * 0.46, ox: 0, oz: -legR * 0.05 },
      { y: -sLen,        rx: legR * 0.39, rzFront: legR * 0.43, rzBack: legR * 0.44, ox: 0, oz: -legR * 0.04 }
    ];

const shinGeo = createLoftedYGeometry(shinRings, 16, sideSign, false, false);
addPart(knee, shinGeo, outAccMat, [0, 0, 0], [0, 0, 0], true, mannequinMode ? `Shin_${label}` : `Boot_${label}`);

// Sculpted Foot
buildSculptedFoot(knee, sideSign, label, sLen, legR);

return { leg, knee };
  }

  const lArmRig = buildArm(1, 'L');
  const rArmRig = buildArm(-1, 'R');
  const lLegRig = buildLeg(1, 'L');
  const rLegRig = buildLeg(-1, 'R');

  return {
lArm: lArmRig.arm,
rArm: rArmRig.arm,
lElbow: lArmRig.elbow,
rElbow: rArmRig.elbow,
lLeg: lLegRig.leg,
rLeg: rLegRig.leg,
lKnee: lLegRig.knee,
rKnee: rLegRig.knee
  };
}



// Procedural Hand-Painted Outfit Canvas Textures for R16 Blocks
function createR16OutfitTextures(priHex, secHex, accHex) {
  function makeTex(drawFn) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    drawFn(ctx, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  function addFabricWeave(ctx, w, h, alpha = 0.055) {
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = `rgba(0,0,0,${alpha * 0.9})`;
    for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 2, h);
  }

  // 1) UpperTorso Adventurer Shirt / Tunic Texture (Front focal collar/vest/buttons + clean wrap sides)
  const shirtTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = priHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.05);

    // Soft vertical cloth shading (AO at bottom hem & shoulders)
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(255,255,255,0.08)');
    g.addColorStop(0.75, 'rgba(0,0,0,0.0)');
    g.addColorStop(1.0, 'rgba(30,25,20,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Wrap-around stitched bottom hem trim
    ctx.fillStyle = accHex;
    ctx.fillRect(0, h - 18, w, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let x = 4; x < w; x += 12) ctx.fillRect(x, h - 15, 6, 2);

    // Subtle painted anime fabric folds near lower chest/waist
    ctx.strokeStyle = 'rgba(70,60,50,0.16)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w * 0.30, h * 0.72); ctx.quadraticCurveTo(w * 0.38, h * 0.64, w * 0.42, h * 0.84);
    ctx.moveTo(w * 0.70, h * 0.72); ctx.quadraticCurveTo(w * 0.62, h * 0.64, w * 0.58, h * 0.84);
    ctx.stroke();

    // Front-center Adventurer Vest straps & V-collar (drawn inside u = 0.25..0.75)
    ctx.fillStyle = '#3b3733';
    ctx.beginPath();
    ctx.moveTo(w * 0.36, 0);
    ctx.lineTo(w * 0.50, h * 0.24);
    ctx.lineTo(w * 0.64, 0);
    ctx.closePath();
    ctx.fill();

    // Inner cream collar lining & trim
    ctx.strokeStyle = accHex;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(w * 0.34, 0);
    ctx.lineTo(w * 0.50, h * 0.26);
    ctx.lineTo(w * 0.66, 0);
    ctx.stroke();

    // Center shirt placket + 3 brass buttons
    ctx.fillStyle = 'rgba(0,0,0,0.09)';
    ctx.fillRect(w * 0.475, h * 0.24, w * 0.05, h * 0.68);
    [0.36, 0.54, 0.72].forEach((py) => {
      ctx.fillStyle = '#b48a4e';
      ctx.beginPath(); ctx.arc(w * 0.50, h * py, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f3d59b';
      ctx.beginPath(); ctx.arc(w * 0.493, h * py - 2, 2.2, 0, Math.PI * 2); ctx.fill();
    });

    // Subtle chest pocket accent
    ctx.fillStyle = 'rgba(60,50,42,0.12)';
    ctx.fillRect(w * 0.60, h * 0.36, w * 0.14, h * 0.15);
    ctx.fillStyle = accHex;
    ctx.fillRect(w * 0.60, h * 0.36, w * 0.14, 5);
  });

  // 2) UpperArm Sleeve Texture (matching linen weave + cuff band)
  const sleeveTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = priHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.05);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(255,255,255,0.06)');
    g.addColorStop(0.8, 'rgba(0,0,0,0.04)');
    g.addColorStop(1.0, 'rgba(20,18,16,0.18)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Crisp dark-brown sleeve cuff trim
    ctx.fillStyle = accHex;
    ctx.fillRect(0, h - 24, w, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let x = 4; x < w; x += 14) ctx.fillRect(x, h - 18, 7, 2);
  });

  // 3) LowerTorso Pants + Leather Belt & Gold Buckle Texture
  const beltPantsTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = secHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.045);

    // Subtle denim/twill vertical highlight & shadow
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(0,0,0,0.22)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.04)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Wrap-around dark leather belt at waist top
    ctx.fillStyle = '#4a3222';
    ctx.fillRect(0, 6, w, 34);
    ctx.fillStyle = '#6b4932';
    ctx.fillRect(0, 10, w, 8);
    ctx.fillStyle = '#2e1e14';
    ctx.fillRect(0, 36, w, 4);

    // Belt loops
    [0.12, 0.34, 0.66, 0.88].forEach((bx) => {
      ctx.fillStyle = '#23262d';
      ctx.fillRect(w * bx - 5, 4, 10, 40);
    });

    // Front-center metallic brass belt buckle (u = 0.42..0.58)
    ctx.fillStyle = '#c89b52';
    ctx.fillRect(w * 0.42, 4, w * 0.16, 38);
    ctx.fillStyle = '#f2d38c';
    ctx.fillRect(w * 0.43, 6, w * 0.14, 6);
    ctx.fillStyle = '#3b2619';
    ctx.fillRect(w * 0.455, 13, w * 0.09, 20);
    ctx.fillStyle = '#e5be70';
    ctx.fillRect(w * 0.49, 13, 6, 20);

    // Front pocket stitch lines
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(w * 0.28, h * 0.28); ctx.quadraticCurveTo(w * 0.32, h * 0.56, w * 0.25, h * 0.62);
    ctx.moveTo(w * 0.72, h * 0.28); ctx.quadraticCurveTo(w * 0.68, h * 0.56, w * 0.75, h * 0.62);
    ctx.stroke();
    ctx.setLineDash([]);
  });

  // 4) Trouser Leg Texture (twill weave, side seam stitch, knee shading & cuff)
  const trouserTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = secHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.045);

    // Soft knee/thigh tonal gradient
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(0,0,0,0.14)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.05)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.20)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Vertical outer-seam double stitch
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(w * 0.10, 0); ctx.lineTo(w * 0.10, h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Folded cuff trim at ankle
    ctx.fillStyle = 'rgba(15,17,22,0.32)';
    ctx.fillRect(0, h - 22, w, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, h - 22, w, 3);
  });

  // 5) Leather Boot Texture (leather grain, dark sole trim & front laces)
  const bootTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = accHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.04);

    // Dark rubber/leather sole band at bottom
    ctx.fillStyle = '#2a2420';
    ctx.fillRect(0, h - 46, w, 46);
    ctx.fillStyle = '#473d36';
    ctx.fillRect(0, h - 48, w, 6);

    // Upper boot collar cuff
    ctx.fillStyle = '#634f3d';
    ctx.fillRect(0, 0, w, 34);

    // Front laces (u = 0.36..0.64)
    ctx.fillStyle = '#33251c';
    ctx.fillRect(w * 0.40, 32, w * 0.20, h * 0.44);
    ctx.fillStyle = '#e5d8c5';
    [0.18, 0.29, 0.40, 0.51].forEach((ly) => {
      ctx.fillRect(w * 0.41, h * ly, w * 0.18, 6);
    });
  });

  return { shirtTex, sleeveTex, beltPantsTex, trouserTex, bootTex };
}

// =========================================================
// ROBLOX-STYLE R16 BLOCKY CUBE BUILDER (16 Articulated Parts)
// =========================================================
export function createBeveledCubeGeo(w, h, d, bevel = 0.012) {
  const b = Math.min(bevel, w * 0.22, h * 0.22, d * 0.22);
  const iw = Math.max(0.004, w - b * 2);
  const ih = Math.max(0.004, h - b * 2);
  const id = Math.max(0.004, d - b * 2);
  const hw = iw * 0.5;
  const hh = ih * 0.5;
  const r = Math.min(b * 0.65, hw * 0.45, hh * 0.45);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: id,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: b,
    bevelThickness: b
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

// Smooth Rounded Roblox UGC Pill/Superellipsoid Head & Conforming Curved Face Patch Helpers
function evalRobloxHeadSurface(theta, phi, rx, ry, rz, e1 = 0.42, e2 = 0.62) {
  // Semi-square rounded Roblox UGC pillow superellipsoid head
  const sp = Math.sin(phi), cp = Math.cos(phi);
  const st = Math.sin(theta), ct = Math.cos(theta);
  const sgnPow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
  const y = ry * sgnPow(sp, e1);
  const rRing = sgnPow(cp, e1);
  const x = rx * rRing * sgnPow(st, e2);
  const z = rz * rRing * sgnPow(ct, e2);
  return [x, y, z];
}

function evalEyeSocketIndent(x, y, z, eyeSockets) {
  if (!eyeSockets || z <= 0) return 0;
  const { eyeX, eyeY, sx, sy, depth } = eyeSockets;
  const dx = (Math.abs(x) - eyeX) / sx;
  const dy = (y - eyeY) / sy;
  // Smooth rounded-rectangle orbital cavity (superellipse p=2.4)
  const d = Math.pow(Math.pow(Math.abs(dx), 2.4) + Math.pow(Math.abs(dy), 2.4), 1 / 2.4);
  if (d >= 1.0) return 0;
  // Smoothstep falloff: wide flat recessed floor (d <= 0.66), smooth cheek/brow bevel out to d = 1.0
  const t = Math.max(0, Math.min(1, (1.0 - d) / 0.34));
  const smooth = t * t * (3 - 2 * t);
  return depth * smooth;
}

function createRobloxHeadGeo(w, h, d, segU = 48, segV = 36, eyeSockets = null) {
  const rx = w * 0.5, ry = h * 0.5, rz = d * 0.5;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phi = (v - 0.5) * Math.PI;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = (u - 0.5) * Math.PI * 2;
      let [x, y, z] = evalRobloxHeadSurface(theta, phi, rx, ry, rz);
      if (eyeSockets && z > 0) {
        z -= evalEyeSocketIndent(x, y, z, eyeSockets);
      }
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }
  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const dIdx = c + 1;
      indices.push(a, b, dIdx, a, dIdx, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCurvedFacePatchGeo(w, h, d, thetaMin, thetaMax, phiMin, phiMax, offset = 0.0025, segU = 18, segV = 14, pivotY = 0) {
  const rx = w * 0.5 + offset, ry = h * 0.5 + offset, rz = d * 0.5 + offset;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phi = phiMin + (phiMax - phiMin) * v;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = thetaMin + (thetaMax - thetaMin) * u;
      const [x, y, z] = evalRobloxHeadSurface(theta, phi, rx, ry, rz);
      positions.push(x, y - pivotY, z);
      uvs.push(u, v);
    }
  }
  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const dIdx = c + 1;
      indices.push(a, b, dIdx, a, dIdx, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function evalRobloxHeadAtXY(x, y, rx, ry, rz, e1 = 0.42, e2 = 0.62, eyeSockets = null) {
  const ay = Math.min(0.995, Math.abs(y) / ry);
  const A = Math.max(0, 1 - Math.pow(ay, 2 / e1));
  const ax = Math.min(0.995, Math.abs(x) / rx);
  const B = Math.max(0, Math.pow(A, e1 / e2) - Math.pow(ax, 2 / e2));
  let z = rz * Math.pow(B, e2 * 0.5);
  if (eyeSockets && z > 0) {
    z -= evalEyeSocketIndent(x, y, z, eyeSockets);
  }
  return [x, y, z];
}

function createCurvedXYPatchGeo(w, h, d, xMin, xMax, yMin, yMax, offset = 0.0022, segU = 20, segV = 16, pivotY = 0, eyeSockets = null) {
  const rx = w * 0.5 + offset, ry = h * 0.5 + offset, rz = d * 0.5 + offset;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const y = yMin + (yMax - yMin) * v;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const x = xMin + (xMax - xMin) * u;
      const [px, py, pz] = evalRobloxHeadAtXY(x, y, rx, ry, rz, 0.42, 0.62, eyeSockets);
      positions.push(px, py - pivotY, pz);
      uvs.push(u, v);
    }
  }
  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const dIdx = c + 1;
      indices.push(a, b, dIdx, a, dIdx, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Tapered Thin Cartoon/Anime Floating Line-Stroke Eyebrow Geometry (independent 3D floating stroke!)
function createFloatingAnimeBrowGeo(sgn, width, thickness, arch = 0.006, tilt = 0, segs = 14) {
  const positions = [];
  const indices = [];
  const depth = Math.max(0.0014, thickness * 0.65);
  // Build a slim tapered 3D ribbon stroke (front + back + top/bottom bevel) along a graceful quadratic curve
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 = inner brow, 1 = outer tail
    const x = sgn * ((t - 0.48) * width);
    const archY = Math.sin(t * Math.PI) * arch - Math.pow(Math.max(0, t - 0.55), 1.6) * arch * 0.45;
    const tiltY = (0.5 - t) * tilt;
    const y = archY + tiltY;
    const z = -Math.pow(t - 0.35, 2) * width * 0.14;
    // Razor-clean anime pen taper: crisp thin line in middle, fine pointed tips at both ends
    const taper = 0.18 + 0.82 * Math.pow(Math.sin(t * Math.PI), 0.62);
    const hh = thickness * 0.5 * taper;
    // 4 vertices per cross-section: top-front, bot-front, bot-back, top-back
    positions.push(
      x, y + hh, z + depth * 0.5,
      x, y - hh, z + depth * 0.5,
      x, y - hh, z - depth * 0.5,
      x, y + hh, z - depth * 0.5
    );
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 4, b = (i + 1) * 4;
    // Front face
    indices.push(a, a + 1, b + 1, a, b + 1, b);
    // Top face
    indices.push(a + 3, a, b, a + 3, b, b + 3);
    // Bottom face
    indices.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
    // Back face
    indices.push(a + 2, a + 3, b + 3, a + 2, b + 3, b + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Razor-Sharp High-Res Crisp Anime Eye Texture (matches original bold 3D anime eyes, zero clipping on curved recessed sockets!)
function createCrispAnimeEyeTexture({ irisHex = '#10b981', eyeStyle = 'Anime', pupilScale = 1.0, isLeft = false }) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  const sgn = isLeft ? 1 : -1; // +1 for Left eye (+X), -1 for Right eye (-X)
  const baseCol = new THREE.Color(irisHex);
  const darkCol = baseCol.clone().multiplyScalar(0.52);
  const glowCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.45);
  const hexMain = '#' + baseCol.getHexString();
  const hexDark = '#' + darkCol.getHexString();
  const hexGlow = '#' + glowCol.getHexString();

  // Eye box bounds inside 512x512 canvas
  const w = eyeStyle === 'Minimal' ? 240 : 310;
  const h = eyeStyle === 'Sharp' ? 275 : eyeStyle === 'Cute' ? 370 : eyeStyle === 'Minimal' ? 280 : 340;
  const cx = 256, cy = 266;
  const x0 = cx - w * 0.5, y0 = cy - h * 0.5;

  const rRect = (x, y, rw, rh, rad) => {
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + rw - rad, y);
    ctx.quadraticCurveTo(x + rw, y, x + rw, y + rad);
    ctx.lineTo(x + rw, y + rh - rad);
    ctx.quadraticCurveTo(x + rw, y + rh, x + rw - rad, y + rh);
    ctx.lineTo(x + rad, y + rh);
    ctx.quadraticCurveTo(x, y + rh, x, y + rh - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  };

  if (eyeStyle === 'Minimal') {
    ctx.fillStyle = '#161820';
    rRect(x0, y0, w, h, 36);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    rRect(cx - w * 0.26, cy - h * 0.28, w * 0.30, w * 0.30, 10);
    ctx.fill();
  } else {
    // 1) Crisp dark eye outline/socket border
    ctx.fillStyle = '#161820';
    rRect(x0 - 16, y0 - 14, w + 32, h + 24, 24);
    ctx.fill();

    // 2) Pure bright white sclera
    ctx.fillStyle = '#f8fafc';
    rRect(x0, y0 + 8, w, h - 14, 16);
    ctx.fill();

    // 3) Vibrant iris (shifted slightly inward like classic anime eyes)
    const irisW = w * 0.68;
    const irisH = h * 0.80;
    const ix = cx - sgn * w * 0.04 - irisW * 0.5;
    const iy = cy + h * 0.03 - irisH * 0.5;
    ctx.fillStyle = hexMain;
    rRect(ix, iy, irisW, irisH, 18);
    ctx.fill();

    // 4) Rich dark upper iris shade
    ctx.fillStyle = hexDark;
    rRect(ix, iy, irisW, irisH * 0.44, 14);
    ctx.fill();

    // 5) Luminous lower iris glow crescent
    ctx.fillStyle = hexGlow;
    ctx.globalAlpha = (eyeStyle === 'Cute' || eyeStyle === 'Starry') ? 0.92 : 0.45;
    rRect(ix + irisW * 0.10, iy + irisH * 0.68, irisW * 0.80, irisH * 0.24, 10);
    ctx.fill();
    ctx.globalAlpha = 1.0;

    // 6) Crisp dark pupil
    const pW = irisW * 0.46 * pupilScale;
    const pH = irisH * 0.44 * pupilScale;
    ctx.fillStyle = '#11131a';
    rRect(cx - sgn * w * 0.04 - pW * 0.5, cy + h * 0.02 - pH * 0.5, pW, pH, 10);
    ctx.fill();

    // 7) Bright crisp square anime catchlights
    ctx.fillStyle = '#ffffff';
    rRect(cx - w * 0.24, cy - h * 0.26, w * 0.22, w * 0.22, 6);
    ctx.fill();
    rRect(cx + w * 0.08, cy + h * 0.14, w * 0.12, w * 0.12, 4);
    ctx.fill();

    if (eyeStyle === 'Starry') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx - sgn * w * 0.04 - irisW * 0.28, cy + h * 0.02 - 10, irisW * 0.56, 20);
      ctx.fillRect(cx - sgn * w * 0.04 - 10, cy + h * 0.02 - irisH * 0.26, 20, irisH * 0.52);
    }

    // 8) Bold crisp upper lash bar + outer wing flick (original crisp anime eye style)
    ctx.save();
    ctx.translate(cx + sgn * w * 0.02, y0 - 2);
    if (eyeStyle === 'Sharp') ctx.rotate(-sgn * 0.12);
    ctx.fillStyle = '#14161e';
    rRect(-w * 0.60, -24, w * 1.20, h * 0.20, 12);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sgn * w * 0.50, -18);
    ctx.lineTo(sgn * w * 0.68, -28);
    ctx.lineTo(sgn * w * 0.58, 22);
    ctx.lineTo(sgn * w * 0.46, 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (eyeStyle === 'Sleepy') {
      ctx.fillStyle = state.skinColor || '#f7cbb0';
      ctx.fillRect(x0 - 10, y0 - 6, w + 20, h * 0.34);
      ctx.fillStyle = '#14161e';
      rRect(x0 - 14, y0 + h * 0.28, w + 28, 22, 8);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Painterly High-Res Roblox UGC Anime Eye Texture (Feathered Lashes + Watercolor Iris + Catchlights)
function createRobloxEyeTexture({ irisHex = '#7bb8e8', eyeStyle = 'Roblox', pupilScale = 1.0, isLeft = false }) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Mirror cleanly for left vs right eye so outer lash wings always sweep outward!
  ctx.save();
  if (!isLeft) {
    ctx.translate(512, 0);
    ctx.scale(-1, 1);
  }
  // Now local +X is ALWAYS outer corner (temple), -X is inner corner (nose bridge)
  const cx = 248, cy = 285;
  const rx = eyeStyle === 'Minimal' ? 110 : 162;
  const ry = eyeStyle === 'Sharp' ? 105 : eyeStyle === 'Cute' ? 148 : eyeStyle === 'Minimal' ? 120 : 128;

  if (eyeStyle === 'Minimal') {
    ctx.fillStyle = '#1d2230';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.72, ry * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 28, cy - 36, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  const baseCol = new THREE.Color(irisHex);
  const darkCol = baseCol.clone().multiplyScalar(0.55);
  const lightCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.62);
  const paleCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.82);

  // 1) Soft almond sclera shape with clip mask
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy + 8);
  ctx.bezierCurveTo(cx - rx * 0.72, cy - ry * 1.06, cx + rx * 0.62, cy - ry * 1.02, cx + rx * 1.02, cy + 4);
  ctx.bezierCurveTo(cx + rx * 0.68, cy + ry * 0.96, cx - rx * 0.65, cy + ry * 0.96, cx - rx, cy + 8);
  ctx.closePath();

  // Sclera gradient (soft pearly white with subtle upper eyelid shadow)
  const scGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
  scGrad.addColorStop(0.0, '#c8d4e3');
  scGrad.addColorStop(0.32, '#f2f6fb');
  scGrad.addColorStop(1.0, '#ffffff');
  ctx.fillStyle = scGrad;
  ctx.fill();
  ctx.clip();

  // 2) Luminous Watercolor Multi-Layer Iris (matching 1000046456.webp!)
  const irX = cx - 8;
  const irY = cy + 6;
  const irR = ry * 0.92;

  const irGrad = ctx.createLinearGradient(irX, irY - irR, irX, irY + irR);
  irGrad.addColorStop(0.0, `#${darkCol.getHexString()}`);
  irGrad.addColorStop(0.45, `#${baseCol.getHexString()}`);
  irGrad.addColorStop(0.80, `#${lightCol.getHexString()}`);
  irGrad.addColorStop(1.0, `#${paleCol.getHexString()}`);
  ctx.fillStyle = irGrad;
  ctx.beginPath();
  ctx.ellipse(irX, irY, irR * 0.95, irR * 1.02, 0, 0, Math.PI * 2);
  ctx.fill();

  // Delicate iris outer rim ring
  ctx.strokeStyle = `rgba(${Math.round(darkCol.r * 255)}, ${Math.round(darkCol.g * 255)}, ${Math.round(darkCol.b * 255)}, 0.65)`;
  ctx.lineWidth = 7;
  ctx.stroke();

  // Soft inner translucent pupil & watercolor ring
  const pR = irR * 0.42 * pupilScale;
  const pGrad = ctx.createRadialGradient(irX, irY - 4, pR * 0.15, irX, irY, pR * 1.25);
  pGrad.addColorStop(0.0, `rgba(${Math.round(darkCol.r * 210)}, ${Math.round(darkCol.g * 210)}, ${Math.round(darkCol.b * 225)}, 0.85)`);
  pGrad.addColorStop(0.65, `rgba(${Math.round(baseCol.r * 255)}, ${Math.round(baseCol.g * 255)}, ${Math.round(baseCol.b * 255)}, 0.45)`);
  pGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = pGrad;
  ctx.beginPath();
  ctx.arc(irX, irY, pR * 1.2, 0, Math.PI * 2);
  ctx.fill();

  // Glowing lower watercolor crescent highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.beginPath();
  ctx.ellipse(irX, irY + irR * 0.46, irR * 0.58, irR * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Upper translucent eyelid shadow arc inside eye
  ctx.fillStyle = 'rgba(72, 88, 118, 0.24)';
  ctx.fillRect(cx - rx - 10, cy - ry - 10, rx * 2 + 20, ry * 0.64);

  // Glossy Anime Catchlights (main top-left oval + small bottom-center + rim dot)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.ellipse(irX - irR * 0.38, irY - irR * 0.42, 22, 16, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(irX - irR * 0.72, irY + irR * 0.32, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(irX + irR * 0.05, irY + irR * 0.52, 9, 15, 0.08, 0, Math.PI * 2);
  ctx.fill();

  if (eyeStyle === 'Starry') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    for (let si = 0; si < 8; si++) {
      const ang = (si * Math.PI) / 4;
      const rad = si % 2 === 0 ? 34 : 11;
      const sx = irX + Math.cos(ang) * rad, sy = irY + Math.sin(ang) * rad;
      if (si === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();
  }

  if (eyeStyle === 'Sleepy') {
    ctx.fillStyle = state.skinColor || '#f7cbb0';
    ctx.fillRect(cx - rx - 10, cy - ry - 10, rx * 2 + 20, ry * 0.85);
  }
  ctx.restore(); // end sclera clip

  // 3) Delicate Lower Eyelash Rim (soft dusty slate-blue/rose tint like reference)
  ctx.strokeStyle = 'rgba(105, 118, 138, 0.58)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - rx * 0.85, cy + ry * 0.42);
  ctx.bezierCurveTo(cx - rx * 0.35, cy + ry * 0.94, cx + rx * 0.45, cy + ry * 0.92, cx + rx * 0.94, cy + ry * 0.25);
  ctx.stroke();

  // 4) Iconic Curved Upper Eyelash + 5 Sweeping Feathered Lash Spikes + Wing (from 1000046456.webp!)
  const lashCol = '#5c6b7c';
  const lashEdgeCol = '#3b4654';
  ctx.fillStyle = lashCol;
  ctx.strokeStyle = lashEdgeCol;
  ctx.lineWidth = 4;

  // Main arched upper lash body
  ctx.beginPath();
  ctx.moveTo(cx - rx * 1.04, cy + 12);
  ctx.bezierCurveTo(cx - rx * 0.72, cy - ry * 1.24, cx + rx * 0.65, cy - ry * 1.18, cx + rx * 1.16, cy - 18);
  ctx.lineTo(cx + rx * 1.32, cy - 34); // sweeping outer wing tip!
  ctx.lineTo(cx + rx * 1.04, cy + 20);
  ctx.bezierCurveTo(cx + rx * 0.60, cy - ry * 0.86, cx - rx * 0.64, cy - ry * 0.90, cx - rx * 1.04, cy + 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 5 Feathered upward-sweeping lash tufts along the upper arch
  const tufts = [
    { x: cx - rx * 0.42, y: cy - ry * 0.90, dx: -16, dy: -46, w: 18 },
    { x: cx - rx * 0.08, y: cy - ry * 1.02, dx: 4,   dy: -56, w: 20 },
    { x: cx + rx * 0.28, y: cy - ry * 0.94, dx: 24,  dy: -54, w: 20 },
    { x: cx + rx * 0.64, y: cy - ry * 0.74, dx: 46,  dy: -46, w: 22 },
    { x: cx + rx * 0.94, y: cy - ry * 0.44, dx: 62,  dy: -30, w: 24 }
  ];
  tufts.forEach((tf) => {
    ctx.beginPath();
    ctx.moveTo(tf.x - tf.w * 0.55, tf.y + 8);
    ctx.quadraticCurveTo(tf.x + tf.dx * 0.35, tf.y + tf.dy * 0.65, tf.x + tf.dx, tf.y + tf.dy);
    ctx.quadraticCurveTo(tf.x + tf.w * 0.55 + tf.dx * 0.25, tf.y + tf.dy * 0.45, tf.x + tf.w * 0.65, tf.y + 12);
    ctx.closePath();
    ctx.fill();
  });

  // Delicate upper eyelid fold crease above the lash arch
  ctx.strokeStyle = 'rgba(110, 122, 138, 0.45)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(cx - rx * 0.72, cy - ry * 1.08);
  ctx.quadraticCurveTo(cx + rx * 0.05, cy - ry * 1.48, cx + rx * 0.88, cy - ry * 0.95);
  ctx.stroke();

  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// Painterly High-Res Roblox UGC Face Base Texture (Eyebrows, Airbrushed Cheek Blush, Cute :3 Blep Mouth)
function createRobloxFaceBaseTexture({ browStyle = 'Arched', mouthStyle = 'Blep', mouthScale = 1.0, blushStyle = 'Soft', expression = 'Neutral', eyeSpacing = 1.0, eyeY = 0.0 }) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 1024, 1024);

  const toCy = (yh) => (1 - (yh + 0.42) / 0.76) * 1024;
  const eyeYh = -0.035 + eyeY;
  const sp = (0.205 * eyeSpacing / 0.92) * 1024;
  const browY = toCy(eyeYh + 0.168);
  const cheekY = toCy(eyeYh - 0.140);
  const mouthY = toCy(eyeYh - 0.215);

  // 1) Airbrushed Soft Pink Cheek Blush (matching 1000046456.webp!)
  if (blushStyle !== 'None') {
    [-1, 1].forEach((sgn) => {
      const bx = 512 + sgn * (sp + 26);
      const rad = blushStyle === 'Full' ? 145 : 118;
      const bGrad = ctx.createRadialGradient(bx, cheekY, 10, bx, cheekY, rad);
      bGrad.addColorStop(0.0, 'rgba(244, 152, 166, 0.56)');
      bGrad.addColorStop(0.55, 'rgba(244, 152, 166, 0.24)');
      bGrad.addColorStop(1.0, 'rgba(244, 152, 166, 0.0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.ellipse(bx, cheekY, rad * 1.15, rad * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      if (blushStyle === 'Lines' || blushStyle === 'Soft') {
        ctx.strokeStyle = 'rgba(232, 128, 146, 0.34)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        const cnt = blushStyle === 'Lines' ? 5 : 4;
        for (let li = 0; li < cnt; li++) {
          const lx = bx - 48 + li * 26;
          ctx.beginPath();
          ctx.moveTo(lx + 4, cheekY - 22);
          ctx.lineTo(lx - 4, cheekY + 24);
          ctx.stroke();
        }
      }
    });
  }

  // 2) Eyebrows are now rendered as independent 3D floating thin line-stroke eyebrows (EyebrowFloat_L/R)

  // 3) Stylized Mouth (Blep :3 default matching 1000046456.webp, plus Smile/Line/Smirk/Open/Pout!)
  ctx.save();
  ctx.translate(512, mouthY);
  ctx.scale(mouthScale, mouthScale);
  ctx.strokeStyle = '#535d6b';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (expression === 'Surprised') {
    ctx.fillStyle = '#c86b74';
    ctx.beginPath();
    ctx.ellipse(0, 6, 26, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (expression === 'Happy' || mouthStyle === 'Open') {
    ctx.fillStyle = '#d4707c';
    ctx.beginPath();
    ctx.moveTo(-58, -10);
    ctx.quadraticCurveTo(0, -18, 58, -10);
    ctx.quadraticCurveTo(44, 42, 0, 42);
    ctx.quadraticCurveTo(-44, 42, -58, -10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-38, -10, 76, 14);
  } else if (mouthStyle === 'Blep' || mouthStyle === 'Cat') {
    // Cute pink blep tongue tucked cleanly under left curve of :3 mouth (from 1000046456.webp!)
    if (mouthStyle === 'Blep') {
      ctx.fillStyle = '#e58a96';
      ctx.strokeStyle = '#a85a68';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-46, 8);
      ctx.bezierCurveTo(-56, 38, -28, 46, -12, 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Crisp :3 w-shaped cat smile curve
    ctx.strokeStyle = '#535d6b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-64, -2);
    ctx.quadraticCurveTo(-36, 26, 0, 2);
    ctx.quadraticCurveTo(36, 26, 64, -2);
    ctx.stroke();
  } else if (mouthStyle === 'Smile') {
    ctx.beginPath();
    ctx.moveTo(-52, -4);
    ctx.quadraticCurveTo(0, 28, 52, -4);
    ctx.stroke();
  } else if (mouthStyle === 'Smirk') {
    ctx.beginPath();
    ctx.moveTo(-48, 8);
    ctx.quadraticCurveTo(8, 12, 56, -12);
    ctx.stroke();
  } else if (mouthStyle === 'Pout') {
    ctx.beginPath();
    ctx.moveTo(-34, 8);
    ctx.quadraticCurveTo(0, -8, 34, 8);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-46, 4);
    ctx.lineTo(46, 4);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function buildR16BlockyCharacter(sk, mats) {
  const L = sk.landmarksY;
  const W = sk.widths;
  const LB = sk.limbLengths;
  const isMale = state.bodyType === 'Male';
  const hs = state.headScale;
  const overlap = 0.018;

  // Helper for seamless Tapered Beveled R16 Block (linearly tapers X/Z from bottom to top while keeping crisp beveled edges)
  function createTaperedBlockGeo(wBot, dBot, wTop, dTop, h, cornerR = 0.016, capBevel = 0.005, opts = null) {
    const wMid = Math.max(0.01, (wBot + wTop) * 0.5);
    const dMid = Math.max(0.01, (dBot + dTop) * 0.5);
    const r = Math.min(cornerR, wMid * 0.34, dMid * 0.34);
    const hw = wMid * 0.5;
    const hd = dMid * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hd);
    shape.lineTo(hw - r, -hd);
    shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
    shape.lineTo(hw, hd - r);
    shape.quadraticCurveTo(hw, hd, hw - r, hd);
    shape.lineTo(-hw + r, hd);
    shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
    shape.lineTo(-hw, -hd + r);
    shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

    const outerBevelSide = opts && opts.outerBevelSide ? opts.outerBevelSide : 0; // +1 for L sleeve, -1 for R sleeve
    const outerBevelAmt = opts && opts.outerBevelAmt ? opts.outerBevelAmt : 0;
    const shoulderSlope = opts && opts.shoulderSlope ? opts.shoulderSlope : 0;
    const bevel = Math.min(capBevel, r * 0.48, h * 0.16);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.006, h - bevel * 2),
      bevelEnabled: true,
      bevelSegments: (outerBevelAmt > 0 || shoulderSlope > 0) ? 4 : 2,
      steps: (outerBevelAmt > 0 || shoulderSlope > 0) ? 6 : 2,
      bevelSize: bevel,
      bevelThickness: bevel
    });
    geo.rotateX(Math.PI / 2);
    geo.center();

    const pos = geo.attributes.position;
    const invH = 1 / Math.max(0.001, h);
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const t = Math.max(0, Math.min(1, (y + h * 0.5) * invH));
      const sx = (wBot + (wTop - wBot) * t) / wMid;
      const sz = (dBot + (dTop - dBot) * t) / dMid;

      x *= sx;
      z *= sz;

      // Clean outer shoulder chamfer/bevel (trims off sharp 90-deg corner smoothly without adding a round ball!)
      if (outerBevelAmt > 0 && outerBevelSide !== 0 && t > 0.68) {
        const topT = (t - 0.68) / 0.32;
        const outRatio = Math.max(0, Math.min(1, (x * outerBevelSide) / Math.max(0.01, wTop * 0.5) * 0.5 + 0.5));
        const chamfer = Math.pow(topT, 1.6) * Math.pow(outRatio, 1.5);
        y -= outerBevelAmt * chamfer;
        x -= outerBevelSide * outerBevelAmt * 0.62 * chamfer;
      }

      // Gentle anatomical shoulder chamfer on upper torso/shirt corners
      if (shoulderSlope > 0 && t > 0.68) {
        const topT = (t - 0.68) / 0.32;
        const lat = Math.min(1, Math.abs(x) / Math.max(0.01, wTop * 0.5));
        y -= shoulderSlope * Math.pow(lat, 1.8) * topT * topT;
        x *= (1 - 0.08 * topT * topT * lat);
      }

      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    // Clean Box-Projected [0,1] UVs so procedural outfit textures wrap seamlessly without duplicating front focal details on back/sides
    const nrm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    if (uv && nrm) {
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
        const tY = Math.max(0, Math.min(1, (y + h * 0.5) * invH));
        const wHere = Math.max(0.01, wBot + (wTop - wBot) * tY);
        const dHere = Math.max(0.01, dBot + (dTop - dBot) * tY);
        const vCoord = tY;
        let uCoord = 0.10;
        if (Math.abs(nz) >= Math.abs(nx) && Math.abs(nz) >= Math.abs(ny)) {
          const rawU = Math.max(0, Math.min(1, x / wHere + 0.5));
          // Front (+Z) gets full [0..1] focal texture; Back (-Z) maps cleanly to side-wrap fabric band [0.02..0.20]
          uCoord = nz >= 0 ? rawU : (0.02 + rawU * 0.18);
        } else if (Math.abs(nx) >= Math.abs(ny)) {
          const rawU = Math.max(0, Math.min(1, z / dHere + 0.5));
          uCoord = 0.02 + rawU * 0.18;
        } else {
          const rawU = Math.max(0, Math.min(1, x / wHere + 0.5));
          uCoord = 0.02 + rawU * 0.18;
        }
        uv.setXY(i, uCoord, vCoord);
      }
      uv.needsUpdate = true;
    }
    return geo;
  }

  // Smooth rounded joint bridge tucked inside pivots so bending limbs never crack
  function addJointPlug(parent, rx, ry, rz, mat, pos, name) {
    const g = new THREE.SphereGeometry(1, 14, 10);
    g.scale(rx, ry, rz);
    return addPart(parent, g, mat, pos, [0, 0, 0], false, name);
  }

  const texSet = state.mannequinMode ? null : createR16OutfitTextures(state.outfitPrimary, state.outfitSecondary, state.outfitAccent);
  const isBare = state.mannequinMode;

  // LAYER 1 (Inner Bare Body Materials)
  const bodyMatMain = isBare ? makeClayMat('#c8bfb6') : mats.skinMat;
  const bodyMatMid  = isBare ? makeClayMat('#c4bbb2') : mats.skinMat;
  const bodyMatEnd  = isBare ? makeClayMat('#cec6be') : mats.skinMat;
  const matSkin = bodyMatMain;
  const matSecondary = bodyMatMid;

  // LAYER 2 (Outer Physical 3D Clothing Materials)
  const clothShirtMat  = isBare ? null : makeAnimeMat(state.outfitPrimary, { map: texSet.shirtTex });
  const clothSleeveMat = isBare ? null : makeAnimeMat(state.outfitPrimary, { map: texSet.sleeveTex });
  const clothBeltPantsMat = isBare ? null : makeAnimeMat(state.outfitSecondary, { map: texSet.beltPantsTex });
  const clothTrouserMat = isBare ? null : makeAnimeMat(state.outfitSecondary, { map: texSet.trouserTex });
  const clothBootMat   = isBare ? null : makeAnimeMat(state.outfitAccent, { map: texSet.bootTex });
  const clothLeatherMat = isBare ? null : makeAnimeMat('#4a3222');
  const clothLeatherDark = isBare ? null : makeAnimeMat('#2c221c');
  // Crisp Anime Contact & Crevice Ambient Occlusion Shadow Materials
  const aoShadowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#161022'),
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const aoDeepMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#0c0814'),
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const aoSkinShadowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#7a483e'),
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const clothTrimMat   = isBare ? null : makeAnimeMat(state.outfitAccent);
  const clothGoldMat   = isBare ? null : makeAnimeMat('#d4a853');
  const clothCollarMat = isBare ? null : makeAnimeMat('#34302d');

  // Stylized Tapered Inner Body Metrics (V-taper for Male, hourglass taper for Female)
  const baseTorsoW = isMale ? (W.shoulderHalfW * 1.44) : (W.shoulderHalfW * 1.28);
  const baseTorsoD = isMale ? (W.shoulderHalfW * 0.78) : (W.shoulderHalfW * 0.78);
  const hipBotW = baseTorsoW * (isMale ? 0.98 : 1.28);
  const hipBotD = baseTorsoD * (isMale ? 0.96 : 1.10);
  // Clean fuller Female torso (~80% of hip/leg width, no skinny waist pinch!)
  const waistW = isMale ? (baseTorsoW * 0.84) : (hipBotW * 0.80);
  const waistD = isMale ? (baseTorsoD * 0.86) : (hipBotD * 0.86);
  const shoulderTopW = isMale ? (baseTorsoW * 1.15) : (hipBotW * 0.84);
  const shoulderTopD = isMale ? (baseTorsoD * 1.05) : (hipBotD * 0.88);

  // 0) Root Bone at Ground Plane (0, 0, 0)
  const root = new THREE.Group();
  root.name = 'Rig_Root';
  charRoot.add(root);

  // 1) Hips / LowerTorso — LAYER 1 (Bare Pelvis) + LAYER 2 (3D Pants Waist, Leather Belt, Gold Buckle, Side Pouch)
  const hips = new THREE.Group();
  hips.name = 'Rig_Hips';
  hips.position.set(0, L.pelvisY, 0);
  root.add(hips);

  const lowerTorsoH = Math.max(0.09, (L.waistY - L.pelvisY) + (isMale ? 0.058 : 0.042)) + overlap;
  const lowerTorsoY = (L.waistY - L.pelvisY) - (lowerTorsoH - overlap) * 0.5;
  // Layer 1: Inner bare body pelvis
  addPart(hips, createTaperedBlockGeo(hipBotW, hipBotD, waistW, waistD, lowerTorsoH, 0.022), bodyMatMid, [0, lowerTorsoY, 0], [0, 0, 0], isBare, 'Body_LowerTorso');

  if (!isBare) {
    const clothPad = 0.020; // Visible 3D physical thickness outside bare body
    addPart(hips, createTaperedBlockGeo(hipBotW + clothPad, hipBotD + clothPad, waistW + clothPad, waistD + clothPad, lowerTorsoH + 0.004, 0.022), clothBeltPantsMat, [0, lowerTorsoY, 0], [0, 0, 0], true, 'Cloth_LowerTorso');

    // 3D Physical Leather Belt wrapping outside the pants waist
    const beltY = (L.waistY - L.pelvisY) - 0.018;
    const beltH = 0.042;
    const beltW = waistW + clothPad + 0.018;
    const beltD = waistD + clothPad + 0.018;
    addPart(hips, createTaperedBlockGeo(beltW * 1.03, beltD * 1.03, beltW, beltD, beltH, 0.014, 0.004), clothLeatherMat, [0, beltY, 0], [0, 0, 0], true, 'Cloth_Belt');

    // 3D Protruding Brass Belt Buckle on front
    addPart(hips, createBeveledCubeGeo(0.056, beltH * 1.18, 0.018, 0.004), clothGoldMat, [0, beltY, beltD * 0.5 + 0.005], [0, 0, 0], true, 'Cloth_BeltBuckle');
    addPart(hips, createBeveledCubeGeo(0.026, beltH * 0.55, 0.021, 0.002), clothLeatherDark, [0, beltY, beltD * 0.5 + 0.005], [0, 0, 0], false, 'Cloth_BeltBuckleInner');

    // 3D Side Adventurer Pouch hanging on right hip
    addPart(hips, createBeveledCubeGeo(0.042, 0.088, 0.068, 0.009), clothLeatherMat, [-(beltW * 0.5 + 0.014), beltY - 0.044, 0.012], [0, 0, -0.08], true, 'Cloth_HipPouch');
    addPart(hips, createBeveledCubeGeo(0.046, 0.030, 0.072, 0.006), clothTrimMat, [-(beltW * 0.5 + 0.016), beltY - 0.016, 0.012], [0, 0, -0.08], false, 'Cloth_HipPouchFlap');
    // Contact AO shadow right under the leather belt & at the crotch/inner-thigh crevice
    addPart(hips, createTaperedBlockGeo(beltW * 0.98, beltD * 0.98, beltW * 1.01, beltD * 1.01, 0.018, 0.014, 0.002), aoDeepMat, [0, beltY - beltH * 0.5 - 0.008, 0], [0, 0, 0], false, 'AO_UnderBelt');
    addPart(hips, new THREE.BoxGeometry(hipBotW * 0.48, 0.026, hipBotD * 0.96), aoDeepMat, [0, -0.012, 0], [0, 0, 0], false, 'AO_CrotchCrevice');
  }

  // 2) Chest / UpperTorso — LAYER 1 (Bare Torso) + LAYER 2 (3D Tunic Shell, Lapels, Buttons, Pocket, Hem)
  const chest = new THREE.Group();
  chest.name = 'Rig_Chest';
  chest.position.set(0, L.waistY - L.pelvisY, 0);
  hips.add(chest);

  const upperTorsoH = Math.max(0.20, L.shoulderY - L.waistY) + overlap;
  const upperTorsoY = (upperTorsoH - overlap) * 0.5;
  // Layer 1: Inner bare body torso (visible inside V-neck collar!)
  addPart(chest, createTaperedBlockGeo(waistW, waistD, shoulderTopW, shoulderTopD, upperTorsoH, 0.028, 0.008, { shoulderSlope: isMale ? 0.014 : 0.024 }), bodyMatMain, [0, upperTorsoY, 0], [0, 0, 0], isBare, 'Body_UpperTorso');

  if (!isBare) {
    const shirtPad = isMale ? 0.024 : 0.020; // Clean natural 3D shirt drape over torso
    const shirtH = upperTorsoH + 0.008;
    const waistPadMult = isMale ? 1.15 : 1.04;
    addPart(chest, createTaperedBlockGeo(waistW + shirtPad * waistPadMult, waistD + shirtPad * waistPadMult, shoulderTopW + shirtPad, shoulderTopD + shirtPad, shirtH, 0.028, 0.008, { shoulderSlope: isMale ? 0.015 : 0.025 }), clothShirtMat, [0, upperTorsoY + 0.002, 0], [0, 0, 0], true, 'Cloth_Shirt');

    // 3D Flared Shirt Bottom Hem Trim stepping cleanly OVER the belt/pants
    const hemW = waistW + shirtPad * (isMale ? 1.38 : 1.18);
    const hemD = waistD + shirtPad * (isMale ? 1.38 : 1.18);
    addPart(chest, createTaperedBlockGeo(hemW * 1.04, hemD * 1.04, hemW, hemD, 0.026, 0.018, 0.004), clothTrimMat, [0, 0.012, 0], [0, 0, 0], true, 'Cloth_ShirtHem');
    // Contact AO shadow right underneath shirt hem
    addPart(chest, createTaperedBlockGeo(hemW * 1.02, hemD * 1.02, hemW * 0.98, hemD * 0.98, 0.014, 0.014, 0.002), aoDeepMat, [0, -0.004, 0], [0, 0, 0], false, 'AO_UnderShirtHem');

    // 3D Layered Collar & V-Neck Lapels (framed around the bare neck/collarbone)
    const colY = upperTorsoH - overlap - 0.016;
    const frontZ = (shoulderTopD + shirtPad) * 0.5;
    addPart(chest, createBeveledCubeGeo(shoulderTopW * 0.54, 0.032, shoulderTopD * 0.58, 0.007), clothCollarMat, [0, colY + 0.018, -0.010], [0, 0, 0], true, 'Cloth_CollarBack');
    addPart(chest, createBeveledCubeGeo(0.032, 0.095, 0.018, 0.005), clothTrimMat, [-0.034, colY - 0.028, frontZ + 0.004], [0, 0, -0.34], true, 'Cloth_Lapel_R');
    addPart(chest, createBeveledCubeGeo(0.032, 0.095, 0.018, 0.005), clothTrimMat, [ 0.034, colY - 0.028, frontZ + 0.004], [0, 0,  0.34], true, 'Cloth_Lapel_L');
    // Crisp cast shadow tucked underneath collar & lapels
    addPart(chest, new THREE.BoxGeometry(0.036, 0.098, 0.004), aoShadowMat, [-0.035, colY - 0.034, frontZ - 0.002], [0, 0, -0.34], false, 'AO_LapelShadow_R');
    addPart(chest, new THREE.BoxGeometry(0.036, 0.098, 0.004), aoShadowMat, [ 0.035, colY - 0.034, frontZ - 0.002], [0, 0,  0.34], false, 'AO_LapelShadow_L');

    // 3D Raised Brass Buttons down the center placket
    [0.58, 0.40, 0.22].forEach((f, idx) => {
      const by = upperTorsoH * f;
      const zAtY = (waistD + (shoulderTopD - waistD) * f + shirtPad) * 0.5;
      addPart(chest, createBeveledCubeGeo(0.014, 0.014, 0.010, 0.003), clothGoldMat, [0, by, zAtY + 0.004], [0, 0, 0], false, `Cloth_Button_${idx}`);
    });

    // 3D Protruding Chest Pocket
    const pktZ = (waistD + (shoulderTopD - waistD) * 0.60 + shirtPad) * 0.5;
    addPart(chest, createBeveledCubeGeo(0.044, 0.048, 0.012, 0.004), clothTrimMat, [shoulderTopW * 0.24, upperTorsoH * 0.56, pktZ + 0.003], [0, 0, 0], false, 'Cloth_ChestPocket');
  }

  // 3) Dedicated Rig_Neck Bone & 4) Rig_Head Bone (child of Rig_Neck)
  const neck = new THREE.Group();
  neck.name = 'Rig_Neck';
  neck.position.set(0, L.shoulderY - L.waistY, 0);
  chest.add(neck);

  const headR = sk.headRadius * (isMale ? 0.94 : 0.90);
  const headSize = headR * (isMale ? 1.92 : 1.88);
  const headBoxW = headSize;
  const headBoxH = headSize;
  const headBoxD = headSize;

  // Compact Roblox/anime neck length (~2.8-3.4 cm visible above shoulder line)
  const neckVisibleGap = headSize * (isMale ? 0.145 : 0.125);
  const headPivotY = Math.min(L.neckY - L.shoulderY, neckVisibleGap * 0.48);

  const head = new THREE.Group();
  head.name = 'Rig_Head';
  head.position.set(0, headPivotY, 0);
  head.scale.setScalar(hs);
  neck.add(head);

  const headCenterLocalY = (neckVisibleGap - headPivotY) / hs + headBoxH * 0.5;

  const neckTopY = headPivotY + (headCenterLocalY - headBoxH * 0.5 + 0.020) * hs;
  const neckBotY = -0.022;
  const neckH = Math.max(0.036, neckTopY - neckBotY);
  const neckW = headR * (isMale ? 0.72 : 0.62) * hs;
  addPart(neck, createTaperedBlockGeo(neckW * 1.12, neckW * 1.06, neckW * 0.94, neckW * 0.92, neckH, 0.016), state.mannequinMode ? matSecondary : matSkin, [0, (neckTopY + neckBotY) * 0.5, 0], [0, 0, 0], false, 'Neck');
  const neckShadowH = neckH * 0.52;
  addPart(neck, createTaperedBlockGeo(neckW * 1.05, neckW * 1.02, neckW * 0.98, neckW * 0.96, neckShadowH, 0.014, 0.002), aoSkinShadowMat, [0, neckTopY - neckShadowH * 0.46, 0], [0, 0, 0], false, 'AO_NeckCastShadow');

  const useRobloxHead = !state.faceEngine || state.faceEngine.headShape !== 'Cube';
  const fePre = state.faceEngine || {};
  const preEyeStyle = fePre.eyeStyle || 'Anime';
  const preEyeSpacing = headSize * 0.205 * (fePre.eyeSpacing || 1.0);
  const preEyeY = -headSize * 0.035 + headSize * (fePre.eyeY || 0);
  const preEyeScale = fePre.eyeScale || 1.0;
  const preEyeW = headSize * (preEyeStyle === 'Minimal' ? 0.135 : 0.175) * preEyeScale;
  const preEyeH = headSize * (preEyeStyle === 'Sharp' ? 0.165 : preEyeStyle === 'Cute' ? 0.240 : preEyeStyle === 'Minimal' ? 0.165 : 0.215) * preEyeScale;
  // Real sculpted inward orbital sockets carved into the rounded head mesh!
  const eyeSocketsSpec = (!state.mannequinMode && useRobloxHead)
    ? {
        eyeX: preEyeSpacing,
        eyeY: preEyeY,
        sx: preEyeW * 0.98,
        sy: preEyeH * 0.92,
        depth: headSize * 0.028
      }
    : null;
  const r16HeadGeo = useRobloxHead
    ? createRobloxHeadGeo(headSize * 1.04, headSize * 1.02, headSize * 1.02, 64, 48, eyeSocketsSpec)
    : createBeveledCubeGeo(headSize, headSize, headSize, 0.022);
  r16HeadGeo.computeBoundingBox();
  const headFrontZ = r16HeadGeo.boundingBox ? r16HeadGeo.boundingBox.max.z : headSize * 0.5;
  const fu = headSize / 0.2345; // Proportional face-unit scale locked to headSize across ALL heightCm values

  // Single locked Rig_HeadAnchor so Head, Sockets, Eyes, Brows, Mouth & Hair ALWAYS move together 1:1 with height!
  const headAnchor = new THREE.Group();
  headAnchor.name = 'Rig_HeadAnchor';
  headAnchor.position.set(0, headCenterLocalY, 0);
  head.add(headAnchor);

  addPart(headAnchor, r16HeadGeo, matSkin, [0, 0, 0], [0, 0, 0], true, 'Head');

  if (!state.mannequinMode) {
    studioRefs.faceMeshRef = null;

    // 3D Sculpted Layered Anime Eyes, Recessed Lashes, 3D Nose & Mouth (locked inside headAnchor!)
    const faceGrp = new THREE.Group();
    faceGrp.name = 'Face3D_R16';
    faceGrp.position.set(0, 0, headFrontZ);
    headAnchor.add(faceGrp);

    const feCur = state.faceEngine || {};
    const useCurvedRobloxFace = useRobloxHead;
    const useCurvedRobloxEyes = useRobloxHead;
    const rw = headSize * 1.04, rh = headSize * 1.02, rd = headSize * 1.02;
    let curvedFaceGrp = null;
    if (useCurvedRobloxFace) {
      curvedFaceGrp = new THREE.Group();
      curvedFaceGrp.name = 'FaceCurved_Roblox';
      curvedFaceGrp.position.set(0, 0, 0);
      headAnchor.add(curvedFaceGrp);

      // 1) Curved Face Base Patch (Delicate Arched Eyebrows, Airbrushed Cheek Blush, Cute :3 Blep Mouth)
      const baseTex = createRobloxFaceBaseTexture({
        browStyle: feCur.browStyle || 'Arched',
        mouthStyle: feCur.mouthStyle || 'Blep',
        mouthScale: feCur.mouthScale || 1.0,
        blushStyle: feCur.blushStyle || 'Soft',
        expression: state.expression,
        eyeSpacing: feCur.eyeSpacing || 1.0,
        eyeY: feCur.eyeY || 0
      });
      const basePatchGeo = createCurvedXYPatchGeo(rw, rh, rd, -headSize * 0.46, headSize * 0.46, -headSize * 0.42, headSize * 0.34, 0.0032 * fu, 32, 24, 0, eyeSocketsSpec);
      const basePatchMat = new THREE.MeshBasicMaterial({ map: baseTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      addPart(curvedFaceGrp, basePatchGeo, basePatchMat, [0, 0, 0], [0, 0, 0], false, 'FaceBase_Curved');

      // 2) Optional Curved Painterly Eye Patches (only when eyeStyle === 'Roblox')
      if (useCurvedRobloxEyes) {
        const eSp = feCur.eyeSpacing || 1.0;
        const eSc = feCur.eyeScale || 1.0;
        const eYOff = feCur.eyeY || 0;
        const eyePivotY = -headSize * 0.035 + headSize * eYOff;
        const isPainterly = (feCur.eyeStyle || 'Anime') === 'Roblox';
        const eyeHalfW = headSize * (isPainterly ? 0.155 : 0.135) * eSc;
        const eyeHalfH = headSize * (isPainterly ? 0.145 : 0.155) * eSc;
        const eyeCxAbs = headSize * 0.205 * eSp;

        [-1, 1].forEach((sgn) => {
          const isLeft = sgn > 0;
          const lbl = isLeft ? 'L' : 'R';
          const irisHex = isLeft ? state.leftEyeColor : (state.oddEye ? state.rightEyeColor : state.leftEyeColor);
          const eStyleNow = feCur.eyeStyle || 'Anime';
          const eyeTex = eStyleNow === 'Roblox'
            ? createRobloxEyeTexture({
                irisHex,
                eyeStyle: 'Roblox',
                pupilScale: feCur.pupilScale || 1.0,
                isLeft
              })
            : createCrispAnimeEyeTexture({
                irisHex,
                eyeStyle: eStyleNow,
                pupilScale: feCur.pupilScale || 1.0,
                isLeft
              });
          const cx = sgn * eyeCxAbs;
          const eyePatchGeo = createCurvedXYPatchGeo(rw, rh, rd, cx - eyeHalfW, cx + eyeHalfW, eyePivotY - eyeHalfH, eyePivotY + eyeHalfH, 0.0048 * fu, 18, 16, eyePivotY, eyeSocketsSpec);
          const eyePatchMat = new THREE.MeshBasicMaterial({ map: eyeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
          const eyeUnit = new THREE.Group();
          eyeUnit.name = `EyeCurved_${lbl}`;
          eyeUnit.position.set(0, eyePivotY, 0);
          curvedFaceGrp.add(eyeUnit);
          studioRefs.r16EyeGroups.push(eyeUnit);
          addPart(eyeUnit, eyePatchGeo, eyePatchMat, [0, 0, 0], [0, 0, 0], false, `EyeMesh_${lbl}`);
        });
      }
    }

    const scleraMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const lashMat = new THREE.MeshBasicMaterial({ color: 0x161820 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x11131a });
    const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const blushMat = new THREE.MeshBasicMaterial({ color: 0xf29ca3, transparent: true, opacity: 0.48 });
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0x9c5a52 });
    const noseShadeMat = makeAnimeMat('#e3af92', { isFace: true });
    // Subtle cast shadow on forehead directly under the bangs
    if (!useCurvedRobloxFace) addPart(faceGrp, new THREE.BoxGeometry(headSize * 0.90, headSize * 0.068, 0.002), aoSkinShadowMat, [0, headSize * 0.215, 0.002], [0, 0, 0], false, 'AO_BangsShadow');

    const fe = state.faceEngine || {};
    const eyeStyle = fe.eyeStyle || 'Anime';
    const eyeSpacing = headSize * 0.205 * (fe.eyeSpacing || 1.0);
    const eyeY = -headSize * 0.035 + headSize * (fe.eyeY || 0);
    const eScale = fe.eyeScale || 1.0;
    const eyeW = headSize * (eyeStyle === 'Minimal' ? 0.135 : 0.175) * eScale;
    const eyeH = headSize * (eyeStyle === 'Sharp' ? 0.165 : eyeStyle === 'Cute' ? 0.240 : eyeStyle === 'Minimal' ? 0.165 : 0.215) * eScale;
    const pScale = fe.pupilScale || 1.0;

    const expr = state.expression;
    const mouthInnerMat = new THREE.MeshBasicMaterial({ color: 0x7a323b });
    const accDarkMat = new THREE.MeshBasicMaterial({ color: 0x1e2028 });
    const accGlassMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.26 });
    const accBandaidMat = new THREE.MeshBasicMaterial({ color: 0xefd5b8 });
    const accBandaidPadMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const accScarMat = new THREE.MeshBasicMaterial({ color: 0xb95c5c });

    if (!useCurvedRobloxEyes) [-1, 1].forEach((sgn) => {
      const isLeft = sgn > 0;
      const lbl = isLeft ? 'L' : 'R';
      const ex = sgn * eyeSpacing;
      const baseHex = isLeft ? state.leftEyeColor : (state.oddEye ? state.rightEyeColor : state.leftEyeColor);
      const irisColor = new THREE.Color(baseHex);
      const irisDark = irisColor.clone().multiplyScalar(0.55);
      const irisGlow = irisColor.clone().lerp(new THREE.Color(0xffffff), 0.45);
      const irisMat = new THREE.MeshBasicMaterial({ color: irisColor });
      const irisDarkMat = new THREE.MeshBasicMaterial({ color: irisDark });
      const irisGlowMat = new THREE.MeshBasicMaterial({ color: irisGlow });

      const eyeUnit = new THREE.Group();
      eyeUnit.name = `Eye3D_${lbl}`;
      if (useCurvedRobloxFace && curvedFaceGrp) {
        // Measure outer face tangent without socket, then recess eye deeply into the carved socket floor!
        const pOuter = evalRobloxHeadAtXY(ex, eyeY, rw * 0.5, rh * 0.5, rd * 0.5);
        const pOuterX = evalRobloxHeadAtXY(ex + 0.006, eyeY, rw * 0.5, rh * 0.5, rd * 0.5);
        const rotY = Math.atan2(-(pOuterX[2] - pOuter[2]), pOuterX[0] - pOuter[0]);
        const pSocket = evalRobloxHeadAtXY(ex, eyeY, rw * 0.5, rh * 0.5, rd * 0.5, 0.42, 0.62, eyeSocketsSpec);
        eyeUnit.position.set(pSocket[0], pSocket[1], pSocket[2] + 0.0022 * fu);
        eyeUnit.rotation.set(0, rotY, 0);
        curvedFaceGrp.add(eyeUnit);
      } else {
        eyeUnit.position.set(ex, eyeY, 0.0005);
        faceGrp.add(eyeUnit);
      }
      studioRefs.r16EyeGroups.push(eyeUnit);

      // Ultra-slim recessed eye stack (total depth ~4.2mm, tucked inside the ~12mm orbital socket — zero side bulge!)
      if (eyeStyle === 'Minimal') {
        addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 0.92, eyeH * 0.95, 0.0022), lashMat, [0, 0, 0.0012], [0, 0, 0], false, `EyeMin_${lbl}`);
        addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 0.30, eyeW * 0.30, 0.0014), shineMat, [-eyeW * 0.16, eyeH * 0.18, 0.0026], [0, 0, 0], false, `EyeShineTop_${lbl}`);
      } else {
        addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 1.12, eyeH * 1.06, 0.0020), lashMat, [0, 0, 0.0004], [0, 0, 0], false, `EyeSocket_${lbl}`);
        addPart(eyeUnit, new THREE.BoxGeometry(eyeW, eyeH * 0.94, 0.0020), scleraMat, [0, -eyeH * 0.02, 0.0011], [0, 0, 0], false, `EyeSclera_${lbl}`);
        const irisW = eyeW * 0.68;
        const irisH = eyeH * 0.80;
        addPart(eyeUnit, new THREE.BoxGeometry(irisW, irisH, 0.0018), irisMat, [-sgn * eyeW * 0.04, -eyeH * 0.03, 0.0018], [0, 0, 0], false, `EyeIris_${lbl}`);
        addPart(eyeUnit, new THREE.BoxGeometry(irisW * 1.02, irisH * 0.42, 0.0018), irisDarkMat, [-sgn * eyeW * 0.04, irisH * 0.24, 0.0023], [0, 0, 0], false, `EyeIrisShade_${lbl}`);
        if (eyeStyle === 'Cute' || eyeStyle === 'Starry') {
          addPart(eyeUnit, new THREE.BoxGeometry(irisW * 0.80, irisH * 0.24, 0.0018), irisGlowMat, [-sgn * eyeW * 0.04, -irisH * 0.30, 0.0024], [0, 0, 0], false, `EyeIrisGlow_${lbl}`);
        }
        addPart(eyeUnit, new THREE.BoxGeometry(irisW * 0.48 * pScale, irisH * 0.46 * pScale, 0.0018), pupilMat, [-sgn * eyeW * 0.04, -eyeH * 0.02, 0.0028], [0, 0, 0], false, `EyePupil_${lbl}`);
        addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 0.22, eyeW * 0.22, 0.0014), shineMat, [-eyeW * 0.16, eyeH * 0.18, 0.0034], [0, 0, 0], false, `EyeShineTop_${lbl}`);
        addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 0.12, eyeW * 0.12, 0.0014), shineMat, [eyeW * 0.14, -eyeH * 0.18, 0.0034], [0, 0, 0], false, `EyeShineBot_${lbl}`);
        if (eyeStyle === 'Starry') {
          addPart(eyeUnit, new THREE.BoxGeometry(irisW * 0.56, irisH * 0.12, 0.0014), shineMat, [-sgn * eyeW * 0.04, -eyeH * 0.02, 0.0037], [0, 0, 0], false, `EyeStarH_${lbl}`);
          addPart(eyeUnit, new THREE.BoxGeometry(irisW * 0.12, irisH * 0.52, 0.0014), shineMat, [-sgn * eyeW * 0.04, -eyeH * 0.02, 0.0037], [0, 0, 0], false, `EyeStarV_${lbl}`);
        }
        const lashRot = eyeStyle === 'Sharp' ? (sgn * 0.14) : 0;
        addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 1.18, eyeH * 0.20, 0.0036), lashMat, [sgn * eyeW * 0.03, eyeH * 0.46, 0.0028], [0, 0, lashRot], false, `EyeLashTop_${lbl}`);
        addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 0.18, eyeH * 0.22, 0.0030), lashMat, [sgn * eyeW * 0.56, eyeH * 0.34, 0.0022], [0, 0, eyeStyle === 'Sharp' ? sgn * 0.24 : 0], false, `EyeLashWing_${lbl}`);
        if (eyeStyle === 'Sleepy') {
          addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 1.06, eyeH * 0.34, 0.0028), matSkin, [0, eyeH * 0.31, 0.0032], [0, 0, 0], false, `EyeSleepyLid_${lbl}`);
          addPart(eyeUnit, new THREE.BoxGeometry(eyeW * 1.12, eyeH * 0.10, 0.0032), lashMat, [0, eyeH * 0.14, 0.0038], [0, 0, 0], false, `EyeSleepyLash_${lbl}`);
        }
      }

      if (!useCurvedRobloxFace) {
      const blStyle = fe.blushStyle || 'Soft';
      if (blStyle === 'Soft') {
        addPart(faceGrp, new THREE.BoxGeometry(eyeW * 0.72, headSize * 0.048, 0.003), blushMat, [ex + sgn * eyeW * 0.22, eyeY - eyeH * 0.62, 0.001], [0, 0, 0], false, `Blush_${lbl}`);
      } else if (blStyle === 'Full') {
        addPart(faceGrp, new THREE.BoxGeometry(eyeW * 1.05, headSize * 0.068, 0.003), blushMat, [ex + sgn * eyeW * 0.10, eyeY - eyeH * 0.60, 0.001], [0, 0, 0], false, `BlushFull_${lbl}`);
      } else if (blStyle === 'Lines') {
        [-0.18, 0, 0.18].forEach((ox, bi) => {
          addPart(faceGrp, new THREE.BoxGeometry(headSize * 0.014, headSize * 0.046, 0.003), blushMat, [ex + sgn * eyeW * 0.18 + ox * eyeW, eyeY - eyeH * 0.62, 0.0015], [0, 0, -0.32], false, `BlushLine_${lbl}_${bi}`);
        });
      }
      }
    });

    // Independent Floating Thin Line-Stroke Cartoon/Anime Eyebrows (sketchy tapered strokes floating freely!)
    const browInkColor = new THREE.Color(state.hairColor || '#252932').lerp(new THREE.Color('#1e222b'), 0.45);
    const browInkMat = new THREE.MeshBasicMaterial({ color: browInkColor, side: THREE.DoubleSide });
    const browSketchMat = new THREE.MeshBasicMaterial({ color: browInkColor, transparent: true, opacity: 0.62, side: THREE.DoubleSide });
    const bStyle = fe.browStyle || 'Arched';
    const browBaseY = eyeY + eyeH * (expr === 'Surprised' ? 0.90 : 0.76);
    const browThick = headSize * (bStyle === 'Thick' ? 0.024 : bStyle === 'Thin' ? 0.009 : bStyle === 'Normal' ? 0.015 : 0.0115);
    const browWidth = eyeW * (bStyle === 'Short' ? 0.62 : 1.06);
    const browArch = headSize * (bStyle === 'Arched' ? 0.032 : bStyle === 'Thin' ? 0.024 : bStyle === 'Short' ? 0.014 : 0.018);
    const browTilt = expr === 'Angry' ? (-headSize * 0.048) : expr === 'Happy' ? (headSize * 0.028) : (headSize * 0.006);

    [-1, 1].forEach((sgn) => {
      const isLeft = sgn > 0;
      const lbl = isLeft ? 'L' : 'R';
      const bx = sgn * eyeSpacing;
      const browGrp = new THREE.Group();
      browGrp.name = `EyebrowFloat_${lbl}`;

      if (useCurvedRobloxFace && curvedFaceGrp) {
        const p0 = evalRobloxHeadAtXY(bx, browBaseY, rw * 0.5, rh * 0.5, rd * 0.5);
        const pX = evalRobloxHeadAtXY(bx + 0.006, browBaseY, rw * 0.5, rh * 0.5, rd * 0.5);
        const rotY = Math.atan2(-(pX[2] - p0[2]), pX[0] - p0[0]);
        // Float cleanly off the forehead contour so the thin anime strokes read naturally & freely!
        browGrp.position.set(p0[0], p0[1], p0[2] + 0.0105 * fu);
        browGrp.rotation.set(0, rotY, 0);
        curvedFaceGrp.add(browGrp);
      } else {
        browGrp.position.set(bx, browBaseY, 0.0135 * fu);
        faceGrp.add(browGrp);
      }

      // Primary crisp tapered anime pen stroke
      const mainStrokeGeo = createFloatingAnimeBrowGeo(sgn, browWidth, browThick, browArch, browTilt, 14);
      addPart(browGrp, mainStrokeGeo, browInkMat, [0, 0, 0], [0, 0, 0], false, `EyebrowStroke_${lbl}`);

      // Delicate sketchy secondary fine line-stroke for hand-drawn cartoon charm
      const fineStrokeGeo = createFloatingAnimeBrowGeo(sgn, browWidth * 0.68, browThick * 0.52, browArch * 0.85, browTilt * 0.75, 10);
      addPart(browGrp, fineStrokeGeo, browSketchMat, [-sgn * browWidth * 0.08, browThick * 0.95, 0.0006], [0, 0, sgn * 0.035], false, `EyebrowSketch_${lbl}`);

      studioRefs.r16BrowGroups.push({ grp: browGrp, baseY: browGrp.position.y, sgn });
    });

    const nStyle = fe.noseStyle || 'Blocky';
    const noseY = eyeY - headSize * 0.115;
    if (nStyle === 'Blocky') {
      const noseH = headSize * 0.145;
      const noseGeo = createTaperedBlockGeo(headSize * 0.068, 0.022, headSize * 0.034, 0.008, noseH, 0.005, 0.003);
      addPart(faceGrp, noseGeo, matSkin, [0, noseY, 0.008], [0, 0, 0], false, 'NoseBridge');
      addPart(faceGrp, new THREE.BoxGeometry(headSize * 0.058, headSize * 0.020, 0.016), noseShadeMat, [0, noseY - noseH * 0.46, 0.008], [0, 0, 0], false, 'NoseShadow');
    } else if (nStyle === 'Button') {
      addPart(faceGrp, createBeveledCubeGeo(headSize * 0.052, headSize * 0.044, 0.018, 0.006), matSkin, [0, noseY - 0.006, 0.006], [0, 0, 0], false, 'NoseButton');
      addPart(faceGrp, new THREE.BoxGeometry(headSize * 0.042, headSize * 0.014, 0.012), noseShadeMat, [0, noseY - 0.026, 0.006], [0, 0, 0], false, 'NoseShadow');
    } else if (nStyle === 'Sharp') {
      const noseH = headSize * 0.160;
      const noseGeo = createTaperedBlockGeo(headSize * 0.046, 0.026, headSize * 0.024, 0.006, noseH, 0.004, 0.002);
      addPart(faceGrp, noseGeo, matSkin, [0, noseY + 0.004, 0.009], [0, 0, 0], false, 'NoseSharp');
      addPart(faceGrp, new THREE.BoxGeometry(headSize * 0.040, headSize * 0.016, 0.018), noseShadeMat, [0, noseY - noseH * 0.44, 0.009], [0, 0, 0], false, 'NoseShadow');
    }

    const mStyle = fe.mouthStyle || 'Line';
    if (!useCurvedRobloxFace) {
    const mScale = fe.mouthScale || 1.0;
    const mouthY = eyeY - headSize * 0.245;
    const mGrp = new THREE.Group();
    mGrp.name = 'Mouth3D_R16';
    mGrp.position.set(0, mouthY, 0.002);
    mGrp.scale.setScalar(mScale);
    faceGrp.add(mGrp);

    if (expr === 'Surprised') {
      addPart(mGrp, new THREE.BoxGeometry(headSize * 0.075, headSize * 0.075, 0.005), mouthInnerMat, [0, 0, 0], [0, 0, 0], false, 'Mouth');
    } else if (expr === 'Happy' || mStyle === 'Open') {
      addPart(mGrp, new THREE.BoxGeometry(headSize * 0.135, headSize * 0.056, 0.005), mouthInnerMat, [0, -0.003, 0], [0, 0, 0], false, 'MouthOpen');
      addPart(mGrp, new THREE.BoxGeometry(headSize * 0.115, headSize * 0.018, 0.0055), shineMat, [0, 0.009, 0.001], [0, 0, 0], false, 'MouthTeeth');
    } else if (mStyle === 'Smile') {
      addPart(mGrp, new THREE.BoxGeometry(headSize * 0.082, headSize * 0.022, 0.005), mouthMat, [0, 0, 0], [0, 0, 0], false, 'MouthMid');
      [-1, 1].forEach((sgn) => {
        addPart(mGrp, new THREE.BoxGeometry(headSize * 0.036, headSize * 0.018, 0.005), mouthMat, [sgn * headSize * 0.052, headSize * 0.009, 0], [0, 0, sgn * 0.34], false, `MouthEnd_${sgn > 0 ? 'L' : 'R'}`);
      });
    } else if (mStyle === 'Cat') {
      [-1, 1].forEach((sgn) => {
        addPart(mGrp, new THREE.BoxGeometry(headSize * 0.048, headSize * 0.020, 0.005), mouthMat, [sgn * headSize * 0.028, -headSize * 0.004, 0], [0, 0, -sgn * 0.30], false, `MouthCatIn_${sgn > 0 ? 'L' : 'R'}`);
        addPart(mGrp, new THREE.BoxGeometry(headSize * 0.038, headSize * 0.020, 0.005), mouthMat, [sgn * headSize * 0.062, headSize * 0.004, 0], [0, 0, sgn * 0.36], false, `MouthCatOut_${sgn > 0 ? 'L' : 'R'}`);
      });
    } else if (mStyle === 'Smirk') {
      addPart(mGrp, new THREE.BoxGeometry(headSize * 0.092, headSize * 0.022, 0.005), mouthMat, [0, 0, 0], [0, 0, 0.10], false, 'MouthSmirk');
      addPart(mGrp, new THREE.BoxGeometry(headSize * 0.038, headSize * 0.020, 0.005), mouthMat, [headSize * 0.056, headSize * 0.014, 0], [0, 0, 0.45], false, 'MouthSmirkTip');
    } else if (mStyle === 'Pout') {
      addPart(mGrp, new THREE.BoxGeometry(headSize * 0.064, headSize * 0.026, 0.006), mouthMat, [0, 0.002, 0.001], [0, 0, 0], false, 'MouthPout');
    } else {
      addPart(mGrp, new THREE.BoxGeometry(headSize * 0.11, headSize * 0.026, 0.005), mouthMat, [0, 0, 0], [0, 0, 0], false, 'Mouth');
    }

    }
    const fAcc = fe.accessory || 'None';
    if (fAcc === 'Glasses' || fAcc === 'RoundGlasses') {
      const gW = eyeW * 1.38;
      const gH = fAcc === 'RoundGlasses' ? gW * 0.96 : eyeH * 1.18;
      const fT = 0.009;
      const gZ = 0.018;
      [-1, 1].forEach((sgn) => {
        const gx = sgn * eyeSpacing;
        addPart(faceGrp, new THREE.BoxGeometry(gW, fT, 0.009), accDarkMat, [gx, eyeY + gH * 0.5, gZ], [0, 0, 0], false, `GlassTop_${sgn}`);
        addPart(faceGrp, new THREE.BoxGeometry(gW, fT, 0.009), accDarkMat, [gx, eyeY - gH * 0.5, gZ], [0, 0, 0], false, `GlassBot_${sgn}`);
        addPart(faceGrp, new THREE.BoxGeometry(fT, gH, 0.009), accDarkMat, [gx - gW * 0.5, eyeY, gZ], [0, 0, 0], false, `GlassIn_${sgn}`);
        addPart(faceGrp, new THREE.BoxGeometry(fT, gH, 0.009), accDarkMat, [gx + gW * 0.5, eyeY, gZ], [0, 0, 0], false, `GlassOut_${sgn}`);
        addPart(faceGrp, new THREE.BoxGeometry(gW - fT, gH - fT, 0.003), accGlassMat, [gx, eyeY, gZ - 0.001], [0, 0, 0], false, `GlassLens_${sgn}`);
        addPart(faceGrp, new THREE.BoxGeometry(0.008, 0.010, headSize * 0.42), accDarkMat, [sgn * (headSize * 0.51), eyeY + gH * 0.22, -headSize * 0.16], [0, 0, 0], false, `GlassArm_${sgn}`);
      });
      addPart(faceGrp, new THREE.BoxGeometry(Math.max(0.02, eyeSpacing * 2 - gW), fT, 0.009), accDarkMat, [0, eyeY + gH * 0.12, gZ], [0, 0, 0], false, 'GlassBridge');
    } else if (fAcc === 'EyePatch') {
      addPart(faceGrp, createBeveledCubeGeo(eyeW * 1.32, eyeH * 1.24, 0.012, 0.004), accDarkMat, [-eyeSpacing, eyeY, 0.016], [0, 0, 0], false, 'EyePatchPad');
      addPart(faceGrp, new THREE.BoxGeometry(headSize * 1.06, 0.014, 0.008), accDarkMat, [0, eyeY + eyeH * 0.25, 0.013], [0, 0, -0.26], false, 'EyePatchStrap');
    } else if (fAcc === 'Bandaid') {
      addPart(faceGrp, createBeveledCubeGeo(headSize * 0.28, headSize * 0.085, 0.007, 0.002), accBandaidMat, [0, noseY + 0.016, 0.016], [0, 0, 0.08], false, 'BandaidStrip');
      addPart(faceGrp, new THREE.BoxGeometry(headSize * 0.10, headSize * 0.065, 0.008), accBandaidPadMat, [0, noseY + 0.016, 0.017], [0, 0, 0.08], false, 'BandaidPad');
    } else if (fAcc === 'Scar') {
      addPart(faceGrp, new THREE.BoxGeometry(headSize * 0.16, headSize * 0.020, 0.004), accScarMat, [-eyeSpacing * 1.15, eyeY - eyeH * 0.65, 0.003], [0, 0, 0.55], false, 'ScarMain');
      [-0.028, 0, 0.028].forEach((sOff, si) => {
        addPart(faceGrp, new THREE.BoxGeometry(headSize * 0.014, headSize * 0.044, 0.004), accScarMat, [-eyeSpacing * 1.15 + sOff, eyeY - eyeH * 0.65 + sOff * 0.6, 0.0035], [0, 0, -0.95], false, `ScarStitch_${si}`);
      });
    }

    // Multi-Layer Categorized Blocky Black Hair (distinct 3D depth layers by hair section)
    const mcHairDeepMat = makeAnimeMat('#12141a', { isHair: true }); // Inner shadow / base cap layer
    const mcHairMat = makeAnimeMat('#1c1f28', { isHair: true });     // Main mid-volume hair layer
    const mcHairHiMat = makeAnimeMat('#2d3342', { isHair: true });   // Outer highlight / rim-edge strands

    const hairGrp = new THREE.Group();
    hairGrp.name = 'HairGroup_R16';
    hairGrp.position.set(0, 0, 0);
    headAnchor.add(hairGrp);

    const mkHairSub = (name) => {
      const g = new THREE.Group();
      g.name = name;
      hairGrp.add(g);
      return g;
    };

    const grpCrown = mkHairSub('HairLayer_Crown');
    const grpBangs = mkHairSub('HairLayer_Bangs');
    const grpSideburns = mkHairSub('HairLayer_Sideburns');
    const grpBack = mkHairSub('HairLayer_Back');
    const grpEdgeTips = mkHairSub('HairLayer_EdgeTips');
    const grpAhoge = mkHairSub('HairLayer_Ahoge');

    const hsW = headSize;
    const shellW = hsW * 1.08;
    const shellD = hsW * 1.08;
    const layerT = hsW * 0.12;
    const b = 0.005;

    // 1) CROWN LAYER (Inner skull cap -> Main crown shell -> Stepped parting ridges)
    addPart(grpCrown, createBeveledCubeGeo(hsW * 1.04, hsW * 0.24, hsW * 1.04, b), mcHairDeepMat, [0, hsW * 0.42, -hsW * 0.01], [0, 0, 0], false, 'Hair_CrownInnerCap');
    addPart(grpCrown, createBeveledCubeGeo(shellW, hsW * 0.24, shellD, b), mcHairMat, [0, hsW * 0.47, -hsW * 0.01], [0, 0, 0], true, 'Hair_CrownMain');
    // Split top volume with subtle parting groove & stepped voxel tiers
    addPart(grpCrown, createBeveledCubeGeo(shellW * 0.43, hsW * 0.09, shellD * 0.88, 0.004), mcHairHiMat, [-shellW * 0.22, hsW * 0.59, -hsW * 0.02], [0, 0, 0.03], true, 'Hair_CrownTier_R');
    addPart(grpCrown, createBeveledCubeGeo(shellW * 0.41, hsW * 0.08, shellD * 0.86, 0.004), mcHairMat, [ shellW * 0.22, hsW * 0.585, -hsW * 0.02], [0, 0, -0.03], true, 'Hair_CrownTier_L');
    addPart(grpCrown, createBeveledCubeGeo(shellW * 0.72, hsW * 0.055, shellD * 0.66, 0.004), mcHairHiMat, [0, hsW * 0.635, -hsW * 0.04], [0, 0, 0], true, 'Hair_CrownPeak');

    // 2) BANGS LAYER (2-tier depth: Inner shadow fringe + 9 stepped tapered outer micro-strands)
    const innerBangs = [
      { x: -0.36, w: 0.22, h: 0.24 },
      { x: -0.14, w: 0.24, h: 0.20 },
      { x:  0.10, w: 0.24, h: 0.22 },
      { x:  0.34, w: 0.22, h: 0.24 }
    ];
    innerBangs.forEach((ib, idx) => {
      const bh = hsW * ib.h;
      addPart(grpBangs, createBeveledCubeGeo(hsW * ib.w, bh, hsW * 0.08, 0.003), mcHairDeepMat, [hsW * ib.x, hsW * 0.49 - bh * 0.5, hsW * 0.488], [0, 0, 0], false, `Hair_BangInner_${idx}`);
    });

    const outerBangs = [
      { x: -0.43, w: 0.13, bw: 0.09, h: 0.34, z: 0.525, rz:  0.04, hi: true },
      { x: -0.31, w: 0.14, bw: 0.10, h: 0.27, z: 0.538, rz:  0.02, hi: false },
      { x: -0.19, w: 0.13, bw: 0.08, h: 0.22, z: 0.548, rz:  0.01, hi: true },
      { x: -0.08, w: 0.12, bw: 0.07, h: 0.29, z: 0.556, rz: -0.02, hi: false },
      { x:  0.03, w: 0.13, bw: 0.08, h: 0.33, z: 0.562, rz:  0.03, hi: true },
      { x:  0.14, w: 0.12, bw: 0.07, h: 0.24, z: 0.550, rz: -0.02, hi: false },
      { x:  0.25, w: 0.13, bw: 0.09, h: 0.21, z: 0.544, rz: -0.01, hi: true },
      { x:  0.36, w: 0.14, bw: 0.10, h: 0.29, z: 0.534, rz: -0.03, hi: false },
      { x:  0.45, w: 0.12, bw: 0.08, h: 0.35, z: 0.522, rz: -0.04, hi: true }
    ];
    outerBangs.forEach((ob, idx) => {
      const bh = hsW * ob.h;
      const geo = createTaperedBlockGeo(hsW * ob.bw, hsW * 0.075, hsW * ob.w, hsW * 0.105, bh, 0.004, 0.002);
      addPart(grpBangs, geo, ob.hi ? mcHairHiMat : mcHairMat, [hsW * ob.x, hsW * 0.50 - bh * 0.5, hsW * ob.z], [0, 0, ob.rz], true, `Hair_BangOuter_${idx}`);
    });

    // 3) SIDEBURNS & CHEEK-FRAMING LOCKS (3 distinct layers per side: Inner Temple -> Mid Stepped Wall -> Outer Cheek Locks)
    const sideBaseH = isMale ? hsW * 0.58 : hsW * 1.04;
    [-1, 1].forEach((sgn) => {
      const lbl = sgn > 0 ? 'L' : 'R';
      // Layer A: Inner temple wall hugging skull side
      addPart(grpSideburns, createBeveledCubeGeo(layerT * 0.85, sideBaseH, shellD * 0.84, 0.004), mcHairDeepMat, [sgn * (hsW * 0.49), hsW * 0.49 - sideBaseH * 0.5, -hsW * 0.06], [0, 0, 0], false, `Hair_TempleInner_${lbl}`);

      // Layer B: Mid staggered side strands (3 columns with stepped lower edge)
      const sideCols = isMale
        ? [{ z: -0.32, d: 0.24, h: 0.64 }, { z: -0.06, d: 0.24, h: 0.54 }, { z: 0.20, d: 0.22, h: 0.44 }]
        : [{ z: -0.32, d: 0.26, h: 1.14 }, { z: -0.05, d: 0.26, h: 1.02 }, { z: 0.21, d: 0.22, h: 0.88 }];
      sideCols.forEach((sc, cIdx) => {
        const ch = hsW * sc.h;
        const geo = createTaperedBlockGeo(layerT * 0.72, hsW * sc.d * 0.86, layerT * 0.92, hsW * sc.d, ch, 0.004, 0.002);
        addPart(grpSideburns, geo, cIdx === 1 ? mcHairHiMat : mcHairMat, [sgn * (hsW * 0.545), hsW * 0.50 - ch * 0.5, hsW * sc.z], [0, 0, -sgn * 0.02], true, `Hair_SideMid_${lbl}_${cIdx}`);
      });

      // Layer C: Outer cheek-framing sideburn locks (main lock + tapered outer wispy tip)
      const lockH = isMale ? hsW * 0.48 : hsW * 0.92;
      const lockGeo = createTaperedBlockGeo(hsW * 0.11, hsW * 0.12, hsW * 0.15, hsW * 0.16, lockH, 0.004, 0.002);
      addPart(grpSideburns, lockGeo, mcHairHiMat, [sgn * (hsW * 0.495), hsW * 0.46 - lockH * 0.5, hsW * 0.435], [0, 0, sgn * 0.03], true, `Hair_CheekLock_${lbl}`);

      // Secondary thinner sideburn sub-strand stepped slightly outward and forward
      const subLockH = isMale ? hsW * 0.34 : hsW * 0.72;
      const subLockGeo = createTaperedBlockGeo(hsW * 0.065, hsW * 0.075, hsW * 0.105, hsW * 0.105, subLockH, 0.003, 0.002);
      addPart(grpEdgeTips, subLockGeo, mcHairMat, [sgn * (hsW * 0.545), hsW * 0.44 - subLockH * 0.5, hsW * 0.36], [0, 0, -sgn * 0.04], true, `Hair_EdgeSideTip_${lbl}`);
    });

    // 4) BACK HAIR LAYER (3-tier depth: Inner Nape Sheet -> 5 Staggered Mid Columns -> 4 Outer Highlight Strands)
    const backInnerH = isMale ? hsW * 0.86 : hsW * 1.24;
    addPart(grpBack, createBeveledCubeGeo(shellW * 0.96, backInnerH, layerT * 0.95, 0.004), mcHairDeepMat, [0, hsW * 0.50 - backInnerH * 0.5, -hsW * 0.49], [0, 0, 0], false, 'Hair_BackInner');

    const backMidCols = isMale
      ? [
          { x: -0.38, w: 0.22, h: 0.82 },
          { x: -0.19, w: 0.21, h: 0.92 },
          { x:  0.00, w: 0.22, h: 0.96 },
          { x:  0.19, w: 0.21, h: 0.92 },
          { x:  0.38, w: 0.22, h: 0.82 }
        ]
      : [
          { x: -0.39, w: 0.22, h: 1.22 },
          { x: -0.20, w: 0.22, h: 1.34 },
          { x:  0.00, w: 0.23, h: 1.40 },
          { x:  0.20, w: 0.22, h: 1.34 },
          { x:  0.39, w: 0.22, h: 1.22 }
        ];
    backMidCols.forEach((bc, idx) => {
      const ch = hsW * bc.h;
      const geo = createTaperedBlockGeo(hsW * bc.w * 0.84, layerT * 0.85, hsW * bc.w, layerT * 1.05, ch, 0.004, 0.002);
      addPart(grpBack, geo, mcHairMat, [hsW * bc.x, hsW * 0.51 - ch * 0.5, -hsW * 0.545], [0.02, 0, 0], true, `Hair_BackMid_${idx}`);
    });

    // Outer stepped highlight strands on the back for crisp 3D depth silhouette
    const backOuterStrands = isMale
      ? [
          { x: -0.28, w: 0.16, h: 0.62, z: -0.595 },
          { x: -0.07, w: 0.17, h: 0.72, z: -0.605 },
          { x:  0.14, w: 0.16, h: 0.68, z: -0.600 },
          { x:  0.32, w: 0.14, h: 0.58, z: -0.590 }
        ]
      : [
          { x: -0.31, w: 0.17, h: 1.02, z: -0.595 },
          { x: -0.10, w: 0.19, h: 1.18, z: -0.610 },
          { x:  0.11, w: 0.19, h: 1.15, z: -0.608 },
          { x:  0.32, w: 0.17, h: 1.00, z: -0.595 }
        ];
    backOuterStrands.forEach((bo, idx) => {
      const ch = hsW * bo.h;
      const geo = createTaperedBlockGeo(hsW * bo.w * 0.68, layerT * 0.58, hsW * bo.w, layerT * 0.82, ch, 0.004, 0.002);
      addPart(grpBack, geo, idx % 2 === 0 ? mcHairHiMat : mcHairMat, [hsW * bo.x, hsW * 0.49 - ch * 0.5, hsW * bo.z], [0.05, 0, 0], true, `Hair_BackOuter_${idx}`);
    });

    // 5) EDGE TIPS & MICRO-VOXEL SILHOUETTE TRIM (crisp outer-corner step details)
    [-1, 1].forEach((sgn) => {
      const lbl = sgn > 0 ? 'L' : 'R';
      // Upper temple corner step-edge
      addPart(grpEdgeTips, createBeveledCubeGeo(hsW * 0.11, hsW * 0.15, hsW * 0.14, 0.003), mcHairHiMat, [sgn * (hsW * 0.535), hsW * 0.45, hsW * 0.44], [0, 0, -sgn * 0.05], true, `Hair_EdgeTemple_${lbl}`);
      // Lower rear corner flip tip
      const flipY = isMale ? -hsW * 0.24 : -hsW * 0.64;
      addPart(grpEdgeTips, createTaperedBlockGeo(hsW * 0.08, hsW * 0.08, hsW * 0.13, hsW * 0.12, hsW * 0.22, 0.003, 0.002), mcHairHiMat, [sgn * (hsW * 0.48), flipY, -hsW * 0.48], [0.12, 0, -sgn * 0.14], true, `Hair_EdgeBackFlip_${lbl}`);
    });

    // 6) AHOGE / TOP COWLICK LAYER (2-segment curved blocky ahoge + micro tuft)
    addPart(grpAhoge, createTaperedBlockGeo(hsW * 0.11, hsW * 0.10, hsW * 0.09, hsW * 0.09, hsW * 0.13, 0.003, 0.002), mcHairMat, [hsW * 0.05, hsW * 0.685, hsW * 0.01], [0, 0, -0.18], true, 'Hair_AhogeBase');
    addPart(grpAhoge, createTaperedBlockGeo(hsW * 0.09, hsW * 0.08, hsW * 0.04, hsW * 0.05, hsW * 0.13, 0.003, 0.002), mcHairHiMat, [hsW * 0.11, hsW * 0.775, hsW * 0.03], [0.08, 0, -0.58], true, 'Hair_AhogeTip');
    addPart(grpAhoge, createTaperedBlockGeo(hsW * 0.07, hsW * 0.07, hsW * 0.035, hsW * 0.04, hsW * 0.09, 0.003, 0.002), mcHairHiMat, [-hsW * 0.06, hsW * 0.675, hsW * 0.05], [0.10, 0, 0.35], true, 'Hair_AhogeSub');

    // Re-pivot movable hair layers at their skull roots for authentic secondary kinematic swing
    const setHairPivot = (grp, px, py, pz, cfg) => {
      grp.position.set(px, py, pz);
      grp.children.forEach((ch) => {
        ch.position.x -= px;
        ch.position.y -= py;
        ch.position.z -= pz;
      });
      studioRefs.r16HairSprings.push(Object.assign({ grp, rx: 0, rz: 0, vx: 0, vz: 0 }, cfg));
    };

    setHairPivot(grpBack, 0, hsW * 0.48, -hsW * 0.48, {
      stiffness: 42, damping: 6.2, linGain: 0.45, angGain: 0.52, gravGain: 0.24, breeze: 0.018,
      minRx: -0.02, maxRx: 0.24, maxRz: 0.14
    });
    setHairPivot(grpSideburns, 0, hsW * 0.46, hsW * 0.06, {
      stiffness: 52, damping: 6.8, linGain: 0.28, angGain: 0.36, gravGain: 0.14, breeze: 0.012,
      minRx: -0.07, maxRx: 0.09, maxRz: 0.11
    });
    setHairPivot(grpBangs, 0, hsW * 0.48, hsW * 0.48, {
      stiffness: 68, damping: 8.2, linGain: 0.14, angGain: 0.20, gravGain: 0.06, breeze: 0.008,
      minRx: -0.05, maxRx: 0.04, maxRz: 0.045
    });
    setHairPivot(grpEdgeTips, 0, hsW * 0.44, -hsW * 0.12, {
      stiffness: 34, damping: 5.2, linGain: 0.48, angGain: 0.56, gravGain: 0.18, breeze: 0.022,
      minRx: -0.04, maxRx: 0.18, maxRz: 0.14
    });
    setHairPivot(grpAhoge, hsW * 0.05, hsW * 0.62, hsW * 0.01, {
      stiffness: 48, damping: 4.5, linGain: 0.55, angGain: 0.65, gravGain: 0.12, breeze: 0.032,
      minRx: -0.22, maxRx: 0.22, maxRz: 0.22
    });
  } else {
    studioRefs.faceMeshRef = null;
  }

  // 5-10) Tapered Arms — LAYER 1 (Bare Arm Skin) + LAYER 2 (3D Flared Outer Sleeve & Cuff)
  const armW = (isMale ? 0.120 : 0.072) * state.bodyWidth;
  const armD = armW * 0.96;
  const uArmLen = LB.upperArmLen;
  const fArmLen = LB.forearmLen;
  const handLen = fArmLen * 0.25;
  const lowerArmLen = fArmLen - handLen;

  function buildBlockyArm(sideSign, label) {
    const arm = new THREE.Group();
    arm.name = `Rig_Arm_${label}`;
    const shoulderX = sideSign * ((shoulderTopW + (isBare ? 0 : (isMale ? 0.022 : 0.012))) * 0.5 + armW * (isBare ? 0.42 : (isMale ? 0.48 : 0.37)));
    const shoulderYLocal = (L.shoulderY - L.waistY) - armW * (isMale ? 0.34 : 0.48);
    arm.position.set(shoulderX, shoulderYLocal, 0);
    chest.add(arm);

    // Layer 1: Inner bare upper arm tucked cleanly inside sleeve (zero skin poke-through!)
    addJointPlug(arm, armW * 0.36, armW * 0.34, armD * 0.36, isBare ? bodyMatMain : clothSleeveMat, [-sideSign * armW * 0.14, armW * 0.04, 0], `ShoulderJoint_${label}`);
    const uBlockH = Math.max(0.09, uArmLen * (isBare ? 1.0 : 0.90)) + overlap;
    const uBlockY = -(uBlockH - overlap) * 0.5 + armW * (isBare ? 0.22 : 0.12);
    const innerTopScale = isBare ? 0.94 : 0.78;
    addPart(arm, createTaperedBlockGeo(armW * 0.82, armD * 0.82, armW * innerTopScale, armD * innerTopScale, uBlockH, 0.006, 0.003, { outerBevelSide: sideSign, outerBevelAmt: isMale ? 0.022 : 0.034 }), bodyMatMain, [0, uBlockY, 0], [0, 0, 0], isBare, `Body_UpperArm_${label}`);

    // Layer 2: Crisp-Edged Fitted 3D Short Sleeve with chamfered outer shoulder
    if (!isBare) {
      const slvPad = isMale ? 0.022 : 0.011;
      const slvH = uArmLen * 0.84 + overlap * 0.62;
      const slvY = -slvH * 0.5 + armW * 0.24 + overlap * 0.62;
      const slvBotMult = isMale ? 1.08 : 0.98;
      const slvTopMult = isMale ? 0.94 : 0.90;
      addPart(arm, createTaperedBlockGeo(armW * slvBotMult + slvPad, armD * (slvBotMult - 0.02) + slvPad, armW * slvTopMult + slvPad * 0.55, armD * slvTopMult + slvPad * 0.50, slvH, 0.007, 0.004, { outerBevelSide: sideSign, outerBevelAmt: isMale ? 0.018 : 0.024 }), clothSleeveMat, [0, slvY, 0], [0, 0, 0], true, `Cloth_Sleeve_${label}`);
      // Crisp 3D cuff band at bottom of sleeve
      const cuffY = slvY - slvH * 0.5 + 0.010;
      const cuffMult = isMale ? 1.12 : 1.03;
      addPart(arm, createTaperedBlockGeo(armW * cuffMult + slvPad, armD * cuffMult + slvPad, armW * (cuffMult - 0.02) + slvPad, armD * (cuffMult - 0.02) + slvPad, 0.020, 0.006, 0.003), clothTrimMat, [0, cuffY, 0], [0, 0, 0], true, `Cloth_SleeveCuff_${label}`);
      // Deep hollow shadow inside sleeve opening where the bare arm emerges
      addPart(arm, createTaperedBlockGeo(armW * 0.90, armD * 0.90, armW * 0.92, armD * 0.92, 0.026, 0.005, 0.002), aoDeepMat, [0, cuffY - 0.008, 0], [0, 0, 0], false, `AO_SleeveHollow_${label}`);
    }

    const elbow = new THREE.Group();
    elbow.name = `Rig_Elbow_${label}`;
    elbow.position.set(0, -uArmLen + armW * 0.22, 0);
    arm.add(elbow);

    // Layer 1: Crisp-Edged Blocky Bare Forearm & Hand
    addJointPlug(elbow, armW * 0.38, armW * 0.37, armD * 0.38, bodyMatMid, [0, 0, 0], `ElbowJoint_${label}`);
    const lBlockH = Math.max(0.08, lowerArmLen) + overlap;
    addPart(elbow, createTaperedBlockGeo(armW * 0.72, armD * 0.74, armW * 0.84, armD * 0.84, lBlockH, 0.006, 0.003), bodyMatMid, [0, -(lBlockH - overlap) * 0.5, 0], [0, 0, 0], true, `Body_LowerArm_${label}`);

    const he = state.handEngine || {};

    // Crisp 3D Leather Wristband / Bracer detail in dressed mode
    if (!isBare && he.showWristband !== false) {
      const wristBandMat = he.gloveTrimColor ? makeAnimeMat(he.gloveTrimColor) : clothLeatherMat;
      addPart(elbow, createTaperedBlockGeo(armW * 0.79, armD * 0.81, armW * 0.82, armD * 0.84, 0.024, 0.006, 0.003), wristBandMat, [0, -lowerArmLen + 0.020, 0], [0, 0, 0], true, `Cloth_Wristband_${label}`);
    }

    const hand = new THREE.Group();
    hand.name = `Rig_Hand_${label}`;
    hand.position.set(0, -lowerArmLen, 0);
    elbow.add(hand);

    const customGloveMat = isBare ? null : (he.gloveColor ? makeAnimeMat(he.gloveColor) : clothLeatherDark);
    const customTrimMat = isBare ? null : (he.gloveTrimColor ? makeAnimeMat(he.gloveTrimColor) : clothLeatherMat);
    const gauntletPlateMat = isBare ? null : makeAnimeMat(he.gauntletColor || '#7b8494');
    const handHandle = buildStylizedBlockyHand({
      hand,
      sideSign,
      label,
      armW,
      armD,
      handLen,
      overlap,
      isMale,
      isBare,
      gloveStyle: state.gloveStyle,
      handScale: he.handScale ?? 1.0,
      palmWidth: he.palmWidth ?? 1.0,
      fingerLength: he.fingerLength ?? 1.0,
      fingerThickness: he.fingerThickness ?? 1.0,
      skinMat: bodyMatEnd,
      gloveMat: customGloveMat,
      gloveTrimMat: customTrimMat,
      gauntletPlateMat,
      addPart,
      addJointPlug,
      createTaperedBlockGeo
    });

    return { arm, elbow, hand, handHandle };
  }

  const lArmRig = buildBlockyArm(1, 'L');
  const rArmRig = buildBlockyArm(-1, 'R');

  // 11-16) Tapered Legs — LAYER 1 (Bare Leg & Foot) + LAYER 2 (3D Outer Trousers, Cuffs, Leather Boots & Soles)
  const legW = isMale ? (0.124 * state.bodyWidth) : Math.min(0.098 * state.bodyWidth, hipBotW * 0.39);
  const legD = legW * 1.02;
  const tLen = LB.thighLen;
  const sLen = LB.shinLen;
  const footH = Math.max(0.052, L.ankleY) + overlap * 0.5;
  const footLen = (isMale ? 0.205 : 0.168) * state.bodyWidth;

  function buildBlockyLeg(sideSign, label) {
    const leg = new THREE.Group();
    leg.name = `Rig_Leg_${label}`;
    const hipX = sideSign * ((hipBotW + (isBare ? 0 : 0.014)) * (isMale ? 0.26 : 0.265));
    leg.position.set(hipX, 0, 0);
    hips.add(leg);

    // Layer 1: Inner bare thigh
    addJointPlug(leg, legW * 0.46, legW * 0.45, legD * 0.46, isBare ? bodyMatMain : clothTrouserMat, [0, 0.01, 0], `HipJoint_${label}`);
    const uLegH = Math.max(0.14, tLen) + overlap * 1.2;
    const uLegY = -(uLegH - overlap) * 0.5;
    addPart(leg, createTaperedBlockGeo(legW * 0.82, legD * 0.84, legW * 1.02, legD * 1.00, uLegH, 0.016), bodyMatMain, [0, uLegY, 0], [0, 0, 0], isBare, `Body_UpperLeg_${label}`);

    // Layer 2: Outer 3D Trouser Upper Leg shell (flush with hips, clean inner-thigh separation!)
    if (!isBare) {
      const pPad = isMale ? 0.020 : 0.014;
      addPart(leg, createTaperedBlockGeo(legW * 0.86 + pPad, legD * 0.88 + pPad, legW * 1.02 + pPad, legD * 1.02 + pPad, uLegH, 0.018), clothTrouserMat, [0, uLegY, 0], [0, 0, 0], true, `Cloth_UpperLeg_${label}`);
    }

    const knee = new THREE.Group();
    knee.name = `Rig_Knee_${label}`;
    knee.position.set(0, -tLen, 0);
    leg.add(knee);

    // Layer 1: Inner bare shin + foot
    addJointPlug(knee, legW * 0.48, legW * 0.47, legD * 0.48, isBare ? bodyMatMid : clothTrouserMat, [0, 0, 0], `KneeJoint_${label}`);
    const lLegH = Math.max(0.16, sLen) + overlap * 1.1;
    const lLegY = -(lLegH - overlap) * 0.5;
    addPart(knee, createTaperedBlockGeo(legW * 0.78, legD * 0.80, legW * 0.82, legD * 0.84, lLegH, 0.015), bodyMatMid, [0, lLegY, -0.002], [0, 0, 0], isBare, `Body_LowerLeg_${label}`);

    // Layer 2: Outer 3D Flared Trouser Lower Leg + Folded Cuff on Knee Bone
    if (!isBare) {
      const pPad = isMale ? 0.020 : 0.014;
      const trH = sLen * 0.88;
      const trY = -trH * 0.5;
      addPart(knee, createTaperedBlockGeo(legW * 0.96 + pPad, legD * 0.98 + pPad, legW * 0.86 + pPad, legD * 0.88 + pPad, trH, 0.017), clothTrouserMat, [0, trY, -0.002], [0, 0, 0], true, `Cloth_LowerLeg_${label}`);
      addPart(knee, createTaperedBlockGeo(legW * 1.02 + pPad, legD * 1.04 + pPad, legW * 0.98 + pPad, legD * 1.00 + pPad, 0.026, 0.016, 0.004), clothLeatherDark, [0, -trH + 0.012, -0.002], [0, 0, 0], true, `Cloth_TrouserCuff_${label}`);
    }

    // Dedicated Ankle / Foot Bone (child of Rig_Knee)
    const foot = new THREE.Group();
    foot.name = `Rig_Foot_${label}`;
    foot.position.set(0, -sLen, 0);
    knee.add(foot);

    addJointPlug(foot, legW * 0.38, legW * 0.30, legD * 0.39, bodyMatEnd, [0, 0, 0.004], `AnkleJoint_${label}`);
    const footLocalY = -(footH - overlap * 0.5) * 0.5;
    const footInset = isBare ? 1.0 : 0.86;
    addPart(foot, createTaperedBlockGeo(legW * 0.94 * footInset, footLen * 0.96 * footInset, legW * 0.82 * footInset, footLen * 0.78 * footInset, footH * (isBare ? 1.0 : 0.82), 0.012, 0.008), bodyMatEnd, [0, footLocalY + (isBare ? 0 : 0.006), footLen * 0.18], [0, 0, 0], isBare, `Body_Foot_${label}`);

    if (!isBare) {
      addPart(foot, createTaperedBlockGeo(legW * 0.82 + 0.010, legD * 0.84 + 0.010, legW * 0.86 + 0.010, legD * 0.88 + 0.010, 0.044, 0.012, 0.004), clothLeatherMat, [0, 0.026, 0.004], [0, 0, 0], true, `Cloth_BootCollar_${label}`);

      // Non-overlapping 3D Boot Stack: Protruding Thick Sole (bottom) + Boot Upper Shell (cleanly above sole, zero Z-fighting!)
      const bPad = 0.018;
      const soleH = 0.020;
      const bootBotY = footLocalY - (footH * 0.5);
      const soleY = bootBotY + soleH * 0.5;
      addPart(foot, createTaperedBlockGeo(legW * 1.12 + bPad, footLen * 1.10 + bPad, legW * 1.09 + bPad, footLen * 1.08 + bPad, soleH, 0.012, 0.004), clothLeatherDark, [0, soleY, footLen * 0.18], [0, 0, 0], true, `Cloth_BootSole_${label}`);

      const bootUpperH = Math.max(0.036, (footH + 0.006) - soleH + 0.002);
      const bootUpperY = (bootBotY + soleH - 0.002) + bootUpperH * 0.5;
      addPart(foot, createTaperedBlockGeo(legW * 1.01 + bPad, footLen * 1.01 + bPad, legW * 0.90 + bPad, footLen * 0.84 + bPad, bootUpperH, 0.014, 0.008), clothBootMat, [0, bootUpperY, footLen * 0.18], [0, 0, 0], true, `Cloth_Boot_${label}`);
    }

    return { leg, knee, foot };
  }

  const lLegRig = buildBlockyLeg(1, 'L');
  const rLegRig = buildBlockyLeg(-1, 'R');

  return {
    root, hips, chest, neck, head,
    lArm: lArmRig.arm, rArm: rArmRig.arm,
    lElbow: lArmRig.elbow, rElbow: rArmRig.elbow,
    lHand: lArmRig.hand, rHand: rArmRig.hand,
    lLeg: lLegRig.leg, rLeg: rLegRig.leg,
    lKnee: lLegRig.knee, rKnee: rLegRig.knee,
    lFoot: lLegRig.foot, rFoot: rLegRig.foot,
    handRig: { L: lArmRig.handHandle, R: rArmRig.handHandle }
  };
}

export function rebuildCharacter() {
  charRoot.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => { if (m && m.dispose) m.dispose(); });
    }
  });
  while (charRoot.children.length) charRoot.remove(charRoot.children[0]);
  allMeshes.length = 0;
  studioRefs.r16EyeGroups = [];
  studioRefs.r16BrowGroups = [];
  studioRefs.r16HairSprings = [];
  studioRefs.handRig = { L: null, R: null };
  hairKinState.initialized = false;

  const baseClayMat = makeClayMat('#c8bfb6');
  const baseJointMat = makeAnimeMat('#94a3b8');
  const skinMat = state.mannequinMode ? baseClayMat : makeAnimeMat(state.skinColor, { isFace: true });
  const hairMat = makeAnimeMat(state.hairColor, { isHair: true });
  const hairHiMat = makeAnimeMat(state.hairHighlight, { isHair: true });
  const outPriMat = state.mannequinMode ? baseClayMat : makeAnimeMat(state.outfitPrimary);
  const outSecMat = state.mannequinMode ? baseClayMat : makeAnimeMat(state.outfitSecondary);
  const outAccMat = state.mannequinMode ? baseClayMat : makeAnimeMat(state.outfitAccent);
  const wpnMat = makeAnimeMat(state.weaponColor);
  const metalMat = makeAnimeMat('#cbd5e1');

  const sk = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType);
  const L = sk.landmarksY;
  const W = sk.widths;
  const LB = sk.limbLengths;
  const bw = state.bodyWidth;
  const hs = state.headScale;

  let root, hips, chest, neck, head, lArm, rArm, lElbow, rElbow, lHand, rHand, lLeg, rLeg, lKnee, rKnee, lFoot, rFoot;
  const isMale = state.bodyType === 'Male';
  const torsoH = L.shoulderY - L.waistY;

  if (state.meshStyle === 'R16') {
    const r16 = buildR16BlockyCharacter(sk, { skinMat, outPriMat, outSecMat, outAccMat });
    root = r16.root; hips = r16.hips; chest = r16.chest; neck = r16.neck; head = r16.head;
    lArm = r16.lArm; rArm = r16.rArm; lElbow = r16.lElbow; rElbow = r16.rElbow; lHand = r16.lHand; rHand = r16.rHand;
    lLeg = r16.lLeg; rLeg = r16.rLeg; lKnee = r16.lKnee; rKnee = r16.rKnee; lFoot = r16.lFoot; rFoot = r16.rFoot;
    studioRefs.handRig = r16.handRig || { L: null, R: null };
  } else {
  // 1) Hips / Pelvis (Center of Gravity)
  hips = new THREE.Group();
  hips.name = 'Rig_Hips';
  hips.position.set(0, L.pelvisY, 0);
  charRoot.add(hips);
  // 2) Spine / Ribcage / Pelvis (14-ring Sculpted Lofted Torso)
  chest = new THREE.Group();
  chest.name = 'Rig_Chest';
  chest.position.set(0, L.waistY - L.pelvisY, 0);
  hips.add(chest);

  buildSculptedTorso(THREE, {
    isMale,
    bw,
    L,
    W,
    mat: outPriMat,
    addPart,
    hipsGroup: hips,
    chestGroup: chest
  });

  if (!state.mannequinMode && state.outfitStyle === 'Adventurer Vest') {
    const collarMesh = addPart(chest, new THREE.CylinderGeometry(W.waistHalfW * 0.56, W.waistHalfW * 0.72, 0.048, 10), makeAnimeMat('#e4e4e7'), [0, torsoH + 0.042, 0], [0,0,0], true, 'Collar');
    collarMesh.scale.set(1, 1, 0.80);
    addPart(chest, new THREE.BoxGeometry(0.028, 0.075, 0.016), outAccMat, [-0.018, torsoH * 0.84, W.shoulderHalfW * 0.62], [0, 0, -0.26], true, 'Lapel_R');
    addPart(chest, new THREE.BoxGeometry(0.028, 0.075, 0.016), outAccMat, [0.018, torsoH * 0.84, W.shoulderHalfW * 0.62], [0, 0, 0.26], true, 'Lapel_L');
    addPart(chest, new THREE.OctahedronGeometry(0.022, 0), metalMat, [0, torsoH * 0.88, W.shoulderHalfW * 0.65], [0, 0, 0], true, 'Brooch');
    const beltMesh = addPart(hips, new THREE.CylinderGeometry(W.waistHalfW * 1.08, W.hipHalfW * 1.04, 0.05, 12), outAccMat, [0, (L.waistY - L.pelvisY) * 0.62, 0], [0,0,0], true, 'Belt');
    beltMesh.scale.set(1, 1, 0.78);
    addPart(hips, new THREE.BoxGeometry(0.065, 0.055, 0.03), metalMat, [0, (L.waistY - L.pelvisY) * 0.62, W.hipHalfW * 0.78], [0,0,0], true, 'Buckle');
    const tunicMesh = addPart(hips, new THREE.ConeGeometry(W.hipHalfW * 1.28, 0.22, 12, 1, true), outPriMat, [0, -0.045, 0], [0,0,0], true, 'TunicFlap');
    tunicMesh.scale.set(1, 1, 0.80);
  } else if (!state.mannequinMode && state.outfitStyle === 'Samurai Coat') {
    addPart(hips, new THREE.ConeGeometry(W.hipHalfW * 1.75, 0.30, 12), outSecMat, [0, -0.08, 0], [0,0,0], true, 'Skirt');
    addPart(chest, new THREE.TorusGeometry(W.waistHalfW * 0.85, 0.042, 6, 12), outAccMat, [0, torsoH + 0.03, 0], [Math.PI / 2, 0, 0], true, 'ScarfRing');
    addPart(chest, new THREE.BoxGeometry(0.09, 0.24, 0.035), outAccMat, [-0.07, torsoH * 0.6, W.shoulderHalfW * 0.85], [0, 0, 0.25], true, 'ScarfTail');
  } else if (!state.mannequinMode && state.outfitStyle === 'Mage Robe') {
    addPart(hips, new THREE.ConeGeometry(W.hipHalfW * 1.95, 0.48, 12), outPriMat, [0, -0.18, 0], [0,0,0], true, 'RobeSkirt');
    addPart(chest, new THREE.CylinderGeometry(W.shoulderHalfW * 1.15, W.shoulderHalfW * 1.35, 0.12, 10), outSecMat, [0, torsoH - 0.02, 0], [0,0,0], true, 'Mantle');
    addPart(hips, new THREE.CylinderGeometry(W.waistHalfW * 1.1, W.hipHalfW * 1.05, 0.055, 10), outAccMat, [0, (L.waistY - L.pelvisY) * 0.6, 0], [0,0,0], true, 'Sash');
  } else if (!state.mannequinMode && state.outfitStyle === 'Knight Tunic') {
    addPart(chest, new THREE.BoxGeometry(W.shoulderHalfW * 2.0, torsoH * 0.85, W.shoulderHalfW * 1.4), metalMat, [0, torsoH * 0.55, 0], [0,0,0], true, 'Chestplate');
    addPart(chest, new THREE.SphereGeometry(0.075, 8, 8), outAccMat, [-W.shoulderHalfW * 1.12, torsoH - 0.01, 0], [0,0,0], true, 'Pauldron_R');
    addPart(chest, new THREE.SphereGeometry(0.075, 8, 8), outAccMat, [W.shoulderHalfW * 1.12, torsoH - 0.01, 0], [0,0,0], true, 'Pauldron_L');
  }

  // 3) Neck & Head (Placed directly on computed chinY / headCenterY)
  head = new THREE.Group();
  head.name = 'Rig_Head';
  head.position.set(0, L.neckY - L.waistY, 0);
  head.scale.setScalar(hs);
  chest.add(head);

  const neckH = (L.chinY - L.neckY) + 0.024;
  const headR = sk.headRadius * (isMale ? 0.95 : 0.91);
  const headWidth = (state.faceStyle === 'Sharp' ? headR * 0.94 : state.faceStyle === 'Soft' ? headR * 1.04 : headR) * (isMale ? 1.01 : 1.01);
  const headCenterLocalY = (L.headCenterY - L.neckY) - (isMale ? 0.020 : 0.026);
  const headRes = buildSculptedHead(THREE, {
    headR,
    headWidth,
    neckH,
    isMale,
    skinMat,
    addPart,
    parentGroup: head,
    headCenterLocalY
  });
  const headMesh = headRes.headMesh;

  if (!state.mannequinMode) {
    const faceTex = createFaceTexture(false);
    const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, depthWrite: false });
    const faceGeo = new THREE.SphereGeometry(headWidth * 1.015, 18, 14, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.25, Math.PI * 0.52);
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    faceMesh.name = 'FaceDecal';
    faceMesh.scale.set(0.96, 1.02, 0.92);
    faceMesh.position.set(0, headCenterLocalY, 0.002);
    head.add(faceMesh);
    studioRefs.faceMeshRef = faceMesh;
  } else {
    studioRefs.faceMeshRef = null;
  }

  const hairGroup = new THREE.Group();
  hairGroup.name = 'HairGroup';
  hairGroup.visible = !state.mannequinMode;
  hairGroup.position.set(0, headCenterLocalY - 0.16, 0);
  head.add(hairGroup);
  if (!state.mannequinMode) {
    addPart(hairGroup, new THREE.SphereGeometry(headWidth * 1.06, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat, [0, 0.18, -0.015], [-0.15, 0, 0], true, 'HairCrown');
  }

  if (!state.mannequinMode) for (let i = -2; i <= 2; i++) {
    const angle = i * 0.24;
    const len = i === 0 ? 0.12 : 0.15 - Math.abs(i) * 0.012;
    addPart(
      hairGroup,
      new THREE.ConeGeometry(0.048, len, 5),
      i % 2 === 0 ? hairMat : hairHiMat,
      [Math.sin(angle) * headWidth * 0.78, 0.25, Math.cos(angle) * headWidth * 0.85],
      [Math.PI + 0.14, 0, -angle * 0.55],
      true,
      `HairBang_${i+2}`
    );
  }

  if (!state.mannequinMode && state.hairStyle === 'Spiky') {
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * Math.PI * 1.3 - Math.PI * 0.65;
      addPart(hairGroup, new THREE.ConeGeometry(0.058, 0.20, 5), hairMat, [Math.sin(a) * headWidth * 0.98, 0.17, -Math.cos(a) * headWidth * 0.88 - 0.02], [-0.7, a, 0], true, `HairSpike_${i}`);
    }
  } else if (state.hairStyle === 'Bob Cut') {
    addPart(hairGroup, new THREE.CylinderGeometry(headWidth * 1.06, headWidth * 1.15, 0.22, 12, 1, false, Math.PI * 0.55, Math.PI * 0.9), hairMat, [0, 0.07, -0.02], [0,0,0], true, 'HairBobBack');
    addPart(hairGroup, new THREE.ConeGeometry(0.055, 0.24, 5), hairHiMat, [-headWidth * 0.86, 0.09, 0.04], [Math.PI, 0, 0.15], true, 'HairBobSide_R');
    addPart(hairGroup, new THREE.ConeGeometry(0.055, 0.24, 5), hairHiMat, [headWidth * 0.86, 0.09, 0.04], [Math.PI, 0, -0.15], true, 'HairBobSide_L');
  } else if (state.hairStyle === 'Long Straight') {
    addPart(hairGroup, new THREE.BoxGeometry(headWidth * 1.75, 0.48, 0.11), hairMat, [0, -0.03, -headWidth * 0.78], [0,0,0], true, 'HairLongBack');
    addPart(hairGroup, new THREE.BoxGeometry(headWidth * 1.55, 0.12, 0.12), hairHiMat, [0, -0.24, -headWidth * 0.78], [0,0,0], true, 'HairLongTips');
  } else if (state.hairStyle === 'Twin Tails') {
    addPart(hairGroup, new THREE.ConeGeometry(0.07, 0.40, 6), hairMat, [-headWidth * 1.18, 0.02, -0.06], [Math.PI - 0.15, 0, -0.25], true, 'TwinTail_R');
    addPart(hairGroup, new THREE.ConeGeometry(0.07, 0.40, 6), hairMat, [headWidth * 1.18, 0.02, -0.06], [Math.PI - 0.15, 0, 0.25], true, 'TwinTail_L');
  } else if (state.hairStyle === 'Ponytail') {
    addPart(hairGroup, new THREE.ConeGeometry(0.08, 0.42, 6), hairMat, [0, 0.05, -headWidth * 1.22], [Math.PI + 0.35, 0, 0], true, 'Ponytail');
  } else if (state.hairStyle === 'Messy Wolf') {
    addPart(hairGroup, new THREE.CylinderGeometry(headWidth * 1.02, headWidth * 1.18, 0.26, 10, 1, false, Math.PI * 0.5, Math.PI), hairMat, [0, 0.03, -0.03], [0,0,0], true, 'WolfBack');
  }

  if (!state.mannequinMode && state.ahoge) {
    addPart(hairGroup, new THREE.ConeGeometry(0.022, 0.11, 5), hairMat, [0, headWidth * 1.05 + 0.19, 0.01], [0.15, 0, -0.2], true, 'Ahoge');
  }

  // 4 & 5) Sculpted Articulated Limbs, Hands & Feet
  const armZ = state.pose === 'T-Pose' ? 1.48 : state.pose === 'A-Pose' ? 0.62 : 0.22;
  const elbowBend = (state.pose === 'T-Pose' || state.pose === 'A-Pose') ? 0.0 : -0.18;
  const legSpread = state.pose === 'T-Pose' ? 0.04 : state.pose === 'A-Pose' ? 0.14 : 0.06;
  const limbsRes = buildSculptedLimbs(THREE, {
    isMale,
    bw,
    LB,
    W,
    L,
    armZ,
    elbowBend,
    legSpread,
    skinMat,
    outPriMat,
    outSecMat: state.outfitStyle === 'Samurai Coat' && !state.mannequinMode ? skinMat : outSecMat,
    outAccMat,
    mannequinMode: state.mannequinMode,
    addPart,
    chestGroup: chest,
    hipsGroup: hips
  });
  lArm = limbsRes.lArm; rArm = limbsRes.rArm;
  lElbow = limbsRes.lElbow; rElbow = limbsRes.rElbow;
  lLeg = limbsRes.lLeg; rLeg = limbsRes.rLeg;
  lKnee = limbsRes.lKnee; rKnee = limbsRes.rKnee;
  }

  // 6) Back Equipment
  if (!state.mannequinMode && state.backSlot === 'Katana') {
    const katana = new THREE.Group();
    katana.position.set(0, 0.02, -W.hipHalfW * 1.15);
    katana.rotation.set(0, 0, 1.45);
    hips.add(katana);
    addPart(katana, new THREE.BoxGeometry(0.06, 0.88, 0.04), wpnMat, [0, 0, 0], [0,0,0], true, 'KatanaScabbard');
    addPart(katana, new THREE.CylinderGeometry(0.022, 0.022, 0.24, 8), outSecMat, [0, 0.54, 0], [0,0,0], true, 'KatanaHilt');
  } else if (state.backSlot === 'Greatsword') {
    const gs = new THREE.Group();
    gs.position.set(0, torsoH * 0.5, -W.shoulderHalfW * 1.1);
    gs.rotation.set(0, 0, 0.55);
    chest.add(gs);
    addPart(gs, new THREE.BoxGeometry(0.12, 1.05, 0.035), metalMat, [0, 0, 0], [0,0,0], true, 'GreatswordBlade');
    addPart(gs, new THREE.CylinderGeometry(0.026, 0.026, 0.26, 8), wpnMat, [0, -0.62, 0], [0,0,0], true, 'GreatswordHilt');
  } else if (state.backSlot === 'Staff') {
    const st = new THREE.Group();
    st.position.set(0, torsoH * 0.5, -W.shoulderHalfW * 1.05);
    st.rotation.set(0, 0, -0.35);
    chest.add(st);
    addPart(st, new THREE.CylinderGeometry(0.024, 0.024, 1.25, 8), wpnMat, [0, 0, 0], [0,0,0], true, 'StaffRod');
    addPart(st, new THREE.OctahedronGeometry(0.095, 0), makeAnimeMat('#38bdf8'), [0, 0.66, 0], [0,0,0], true, 'StaffGem');
  } else if (state.backSlot === 'Cape') {
    addPart(chest, new THREE.BoxGeometry(W.shoulderHalfW * 2.1, 0.66, 0.035), outAccMat, [0, torsoH * 0.1, -W.shoulderHalfW * 0.9], [0.12, 0, 0], true, 'Cape');
  }

  // 7) Live 16-Bone Skeleton Overlay is dynamically updated every frame in animate()
  charRoot.updateMatrixWorld(true);
  if (state.groundSnap) {
    const box = new THREE.Box3().setFromObject(charRoot);
    if (isFinite(box.min.y)) {
      charRoot.position.y = -box.min.y;
      charRoot.updateMatrixWorld(true);
    }
  }
  studioRefs.boneRigRef = { root: root || charRoot, hips, chest, neck, head, lArm, rArm, lElbow, rElbow, lHand, rHand, lLeg, rLeg, lKnee, rKnee, lFoot, rFoot };
  if (typeof syncIKHandlesToRig === 'function') syncIKHandlesToRig(false);

  // 9) Reference Bounding Cage (Main AABB + 5-Head Grid + Per-Part Sub-Boxes)
  while (cageGroup.children.length > 0) {
    const ch = cageGroup.children.pop();
    if (ch.geometry) ch.geometry.dispose();
    if (ch.material) {
      if (ch.material.map) ch.material.map.dispose();
      ch.material.dispose();
    }
  }
  cageGroup.visible = !!state.showCage;
  if (state.showCage) {
    const makeBoxLines = (b3, colorHex, opacity) => {
      const sz = new THREE.Vector3();
      const ct = new THREE.Vector3();
      b3.getSize(sz);
      b3.getCenter(ct);
      const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(Math.max(sz.x, 0.01), Math.max(sz.y, 0.01), Math.max(sz.z, 0.01)));
      const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity });
      const seg = new THREE.LineSegments(geo, mat);
      seg.position.copy(ct);
      return seg;
    };

    const mainBox = new THREE.Box3().setFromObject(charRoot);
    if (isFinite(mainBox.min.y)) {
      cageGroup.add(makeBoxLines(mainBox, 0x38bdf8, 0.72));

      // Horizontal 5-head proportion ticks on the main cage
      const mSize = new THREE.Vector3();
      mainBox.getSize(mSize);
      const headDivs = Math.max(1, Math.round(state.headUnitsTall || 5));
      const tickPts = [];
      for (let d = 1; d < headDivs; d++) {
        const ty = mainBox.min.y + (mSize.y * d) / headDivs;
        tickPts.push(
          mainBox.min.x, ty, mainBox.min.z, mainBox.max.x, ty, mainBox.min.z,
          mainBox.max.x, ty, mainBox.min.z, mainBox.max.x, ty, mainBox.max.z,
          mainBox.max.x, ty, mainBox.max.z, mainBox.min.x, ty, mainBox.max.z,
          mainBox.min.x, ty, mainBox.max.z, mainBox.min.x, ty, mainBox.min.z
        );
      }
      // Vertical plumb centerline (x=0, z=0) + left-side ruler ticks
      tickPts.push(0, mainBox.min.y, 0, 0, mainBox.max.y, 0);
      const rulerX = mainBox.min.x - 0.08;
      tickPts.push(rulerX, mainBox.min.y, 0, rulerX, mainBox.max.y, 0);
      const totalHeads = sk.headUnitsTall;
      for (let hIdx = 0; hIdx <= Math.floor(totalHeads); hIdx++) {
        const ry = mainBox.min.y + (mSize.y * hIdx) / totalHeads;
        tickPts.push(rulerX - 0.04, ry, 0, rulerX + 0.02, ry, 0);
      }
      const tickGeo = new THREE.BufferGeometry();
      tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
      cageGroup.add(new THREE.LineSegments(tickGeo, new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.34 })));

      // 3D Sprite Scale Measurement Labels
      const makeScaleLabel = (text, x, y, z, color = '#38bdf8') => {
        const lc = document.createElement('canvas');
        lc.width = 256; lc.height = 56;
        const lctx = lc.getContext('2d');
        lctx.fillStyle = 'rgba(18, 18, 20, 0.82)';
        lctx.fillRect(4, 6, 248, 44);
        lctx.strokeStyle = color;
        lctx.lineWidth = 2;
        lctx.strokeRect(4, 6, 248, 44);
        lctx.fillStyle = '#f4f4f5';
        lctx.font = 'bold 22px monospace';
        lctx.textAlign = 'center';
        lctx.textBaseline = 'middle';
        lctx.fillText(text, 128, 28);
        const tex = new THREE.CanvasTexture(lc);
        const smat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
        const sp = new THREE.Sprite(smat);
        sp.position.set(x, y, z);
        sp.scale.set(0.42, 0.095, 1);
        sp.renderOrder = 1000;
        return sp;
      };

      const sm = sk.scaleMetrics;
      cageGroup.add(makeScaleLabel(`H ${sm.totalHeightCm}cm (${sk.headUnitsTall}H)`, 0, mainBox.max.y + 0.08, 0, '#38bdf8'));
      cageGroup.add(makeScaleLabel(`SH ${sm.shoulderWidthCm}cm`, mainBox.max.x + 0.24, L.shoulderY, 0, '#34d399'));
      cageGroup.add(makeScaleLabel(`WA ${sm.waistWidthCm}cm`, mainBox.max.x + 0.24, L.waistY, 0, '#34d399'));
      cageGroup.add(makeScaleLabel(`HIP ${sm.hipWidthCm}cm`, mainBox.max.x + 0.24, L.pelvisY, 0, '#f472b6'));
      cageGroup.add(makeScaleLabel(`LEG ${sm.legLengthCm}cm (${sm.legToHeightPct}%)`, mainBox.min.x - 0.28, L.kneeY, 0, '#f472b6'));
      cageGroup.add(makeScaleLabel(`HD ${sm.headHeightCm}cm`, mainBox.min.x - 0.26, L.headCenterY, 0, '#fbbf24'));
    }

    const partColors = [
      [head, 0xfbbf24],
      [chest, 0x34d399],
      [lArm, 0xa78bfa],
      [rArm, 0xa78bfa],
      [lLeg, 0xf472b6],
      [rLeg, 0xf472b6]
    ];
    partColors.forEach(([partObj, col]) => {
      if (!partObj) return;
      const pb = new THREE.Box3().setFromObject(partObj);
      if (isFinite(pb.min.y)) cageGroup.add(makeBoxLines(pb, col, 0.44));
    });
  }

  let tris = 0;
  allMeshes.forEach(m => {
    if (m.geometry.index) tris += m.geometry.index.count / 3;
    else if (m.geometry.attributes.position) tris += m.geometry.attributes.position.count / 3;
  });
  document.getElementById('polyReadout').textContent = `${Math.round(tris).toLocaleString()} tris`;
  document.getElementById('bioReadout').textContent = `• ${Math.round(state.heightCm)} cm • ${state.weightKg.toFixed(1)} kg`;
  document.getElementById('poseReadout').textContent = `• ${state.pose}`;
  document.getElementById('poseBtnLabel').textContent = state.pose;
  document.getElementById('exprBtnLabel').textContent = state.expression;
  if (state.faceFocus && studioRefs.boneRigRef && studioRefs.boneRigRef.head) {
    charRoot.updateMatrixWorld(true);
    const hPos = new THREE.Vector3();
    studioRefs.boneRigRef.head.getWorldPosition(hPos);
    const hOff = 0.125 * (state.heightCm / 158);
    hPos.y += hOff;
    camLerp.target.copy(hPos);
    if (!camLerp.active) {
      camLerp.theta = studioRefs.camTheta;
      camLerp.phi = studioRefs.camPhi;
      camLerp.dist = studioRefs.camDist;
    }
    camLerp.active = true;
  }
  if (typeof updateRefOverlay === 'function') updateRefOverlay();
}

// =========================================================
