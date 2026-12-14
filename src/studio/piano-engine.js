import { Biometrics } from './math-kernel.js';
import { state, studioRefs } from './state.js';
import { scene, perspCamera, orthoCamera, camLerp, charRoot, renderer, makeAnimeMat, inkShaderMat, LIGHT_PRESETS } from './viewport.js';
import { solveTwoBoneIK, solveLookAtIK } from './skeleton-ik.js';
import { applyHandPose } from '../shared/hand-builder.js';
import { triggerPianoAudio, releasePianoAudio, stopAllPianoAudio, setPianoMasterVolume, preloadPianoSamples } from './piano-audio.js';
import { PIANO_SONGS } from './piano-songs.js';

// =========================================================================
// 3D 88-KEY ADJUSTABLE DIGITAL STAGE PIANO & 5-FINGER PERFORMANCE ENGINE
// =========================================================================

export const PIANO_OPTIONS = {
  cameraView: ['Pianist', 'Overhead', 'Right', 'Left', 'Front'],
  posture: ['Seated', 'Standing'],
  finish: ['StudioBlack', 'PearlWhite', 'WalnutWood', 'CyberNavy'],
  songId: Object.keys(PIANO_SONGS),
  baseOctave: [3, 4, 5]
};

const FINISH_PALETTES = {
  StudioBlack: { body: 0x2c3340, trim: 0x414c5e, leg: 0x4f5a6e, benchSeat: 0x2d3340, benchFrame: 0x3f495a, accent: 0x5ea8e0 },
  PearlWhite:  { body: 0xeef2f7, trim: 0xcbd5e1, leg: 0x64748b, benchSeat: 0xe2e8f0, benchFrame: 0xcbd5e1, accent: 0x38bdf8 },
  WalnutWood:  { body: 0x6b452e, trim: 0x8c5d3f, leg: 0x3d3530, benchSeat: 0x523624, benchFrame: 0x6b452e, accent: 0xe5a94c },
  CyberNavy:   { body: 0x243652, trim: 0x37527a, leg: 0x324663, benchSeat: 0x21314a, benchFrame: 0x30486b, accent: 0x38bdf8 }
};

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);
const WHITE_PITCH_M = 0.0235;
const WHITE_KEY_W   = 0.0217;
const WHITE_KEY_H   = 0.017;
const WHITE_KEY_LEN = 0.138;
const BLACK_KEY_W   = 0.0128;
const BLACK_KEY_H   = 0.015;
const BLACK_KEY_LEN = 0.086;
const NUM_WHITE_KEYS = 52;
const KEYBED_FULL_W = NUM_WHITE_KEYS * WHITE_PITCH_M; // 1.222 m
const KEY_REAR_Z = 0.072; // Rear hinge inside piano deck; keys extend toward -Z (pianist)

// Scene root & sub-groups
export const pianoRoot = new THREE.Group();
pianoRoot.name = 'Toram_DigitalPiano88';
pianoRoot.visible = false;
scene.add(pianoRoot);

const pianoDeckGroup = new THREE.Group();
pianoDeckGroup.name = 'PianoDeck';
pianoRoot.add(pianoDeckGroup);

const standGroup = new THREE.Group();
standGroup.name = 'PianoStand';
pianoRoot.add(standGroup);

const benchGroup = new THREE.Group();
benchGroup.name = 'PianoBench';
pianoRoot.add(benchGroup);

const musicRestGroup = new THREE.Group();
musicRestGroup.name = 'PianoMusicRest';
pianoDeckGroup.add(musicRestGroup);

const pedalGroup = new THREE.Group();
pedalGroup.name = 'PianoPedalUnit';
pianoRoot.add(pedalGroup);

function createSheetMusicTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f3ea';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#334155';
  ctx.fillStyle = '#1e293b';
  // Title bar
  ctx.fillRect(72, 18, 112, 5);
  ctx.fillStyle = '#64748b';
  ctx.fillRect(96, 28, 64, 3);
  // 5 grand staves with stylized notes
  for (let s = 0; s < 5; s++) {
    const sy = 54 + s * 52;
    ctx.lineWidth = 1.2;
    for (let l = 0; l < 5; l++) {
      ctx.beginPath();
      ctx.moveTo(20, sy + l * 6);
      ctx.lineTo(236, sy + l * 6);
      ctx.stroke();
    }
    ctx.fillStyle = '#1e293b';
    for (let n = 0; n < 7; n++) {
      const nx = 34 + n * 29;
      const ny = sy + ((s * 3 + n * 2) % 5) * 6;
      ctx.beginPath();
      ctx.ellipse(nx, ny, 4.2, 3.0, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(nx + 3.2, ny - 16, 1.5, 16);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// Track every Anime Cel Shader material & Inverted-Hull outline mesh on the piano for live sync
const pianoCelMats = [];
const pianoOutlineMeshes = [];
let lastShadingSig = '';

function makePianoCelMat(colorHex, opts = {}) {
  const prevWire = state.wireframe;
  state.wireframe = false; // Always construct full ShaderMaterial; wireframe toggled dynamically via syncPianoShading()
  const mat = makeAnimeMat(colorHex, opts);
  state.wireframe = prevWire;
  mat.wireframe = !!state.wireframe;
  pianoCelMats.push(mat);
  return mat;
}

function addPianoOutline(mesh) {
  if (!mesh || !mesh.geometry) return mesh;
  const outMesh = new THREE.Mesh(mesh.geometry, inkShaderMat);
  outMesh.userData.isOutline = true;
  outMesh.visible = !!(state.outline && !state.wireframe && !state.mannequinMode);
  mesh.add(outMesh);
  pianoOutlineMeshes.push(outMesh);
  return mesh;
}

export function syncPianoShading(force = false) {
  const sig = `${state.lightMode}:${state.outline ? 1 : 0}:${state.wireframe ? 1 : 0}:${state.mannequinMode ? 1 : 0}`;
  if (!force && sig === lastShadingSig) return;
  lastShadingSig = sig;

  const lp = LIGHT_PRESETS[state.lightMode] || LIGHT_PRESETS[0];
  const showOutline = !!(state.outline && !state.wireframe && !state.mannequinMode);

  for (let i = 0; i < pianoCelMats.length; i++) {
    const m = pianoCelMats[i];
    if (m.uniforms) {
      if (m.uniforms.uLightDir) m.uniforms.uLightDir.value.copy(lp.dir);
      if (m.uniforms.uShadowTint) m.uniforms.uShadowTint.value.copy(lp.shadowTint);
      if (m.uniforms.uRimColor) m.uniforms.uRimColor.value.copy(lp.rim);
    }
    m.wireframe = !!state.wireframe;
  }
  for (let i = 0; i < pianoOutlineMeshes.length; i++) {
    pianoOutlineMeshes[i].visible = showOutline;
  }
}

// Shared dynamic Anime Cel materials (exact same shader as character!)
const matBody = makePianoCelMat(0x2c3340);
const matTrim = makePianoCelMat(0x414c5e);
const matLeg = makePianoCelMat(0x4f5a6e);
const matLegInner = makePianoCelMat(0x8a99ad);
const matFelt = makePianoCelMat(0xa6262e);
const matBrass = makePianoCelMat(0xe2b857);
const matBenchSeat = makePianoCelMat(0x2d3340);
const matBenchFrame = makePianoCelMat(0x3f495a);
const matPaper = makePianoCelMat(0xffffff, { map: createSheetMusicTexture() });
const matLed = new THREE.MeshBasicMaterial({ color: 0x5ea8e0 });

// 88-Key runtime tables (index 0..87 -> MIDI 21..108)
const keyEntries = []; // { midi, isBlack, localX, pivot, mesh, mat, baseColor, curDip, targetDip }
const keyPickList = [];
let standLowerLeft = null;
let standLowerRight = null;
let standUpperLeft = null;
let standUpperRight = null;
let standCrossBar = null;
let benchTopGroup = null;
let benchLegs = [];
let sustainPedalPivot = null;
let builtPiano = false;

function buildPianoScene() {
  if (builtPiano) return;
  builtPiano = true;

  // 1) Piano Deck Chassis (origin y = 0 is top surface of white keys!)
  const deckW = KEYBED_FULL_W + 0.072;
  const deckBackDepth = 0.155;
  const deckH = 0.076;

  // Rear cabinet body behind keys
  const rearDeck = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(deckW, deckH, deckBackDepth), matBody));
  rearDeck.position.set(0, -0.012, KEY_REAR_Z + deckBackDepth * 0.5 - 0.008);
  pianoDeckGroup.add(rearDeck);

  // Under-keybed tray
  const trayDepth = WHITE_KEY_LEN + 0.022;
  const keyTray = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.032, trayDepth), matBody));
  keyTray.position.set(0, -0.034, KEY_REAR_Z - trayDepth * 0.5 + 0.006);
  pianoDeckGroup.add(keyTray);

  // Left & Right Cheek Blocks framing the 88 keys
  const cheekGeo = new THREE.BoxGeometry(0.036, 0.056, WHITE_KEY_LEN + 0.024);
  [-1, 1].forEach((sgn) => {
    const cheek = addPianoOutline(new THREE.Mesh(cheekGeo, matBody));
    cheek.position.set(sgn * (KEYBED_FULL_W * 0.5 + 0.018), -0.016, KEY_REAR_Z - WHITE_KEY_LEN * 0.5);
    pianoDeckGroup.add(cheek);
  });

  // Crimson keybed felt strip right behind keys
  const feltStrip = new THREE.Mesh(new THREE.BoxGeometry(KEYBED_FULL_W + 0.004, 0.006, 0.010), matFelt);
  feltStrip.position.set(0, 0.004, KEY_REAR_Z - 0.003);
  pianoDeckGroup.add(feltStrip);

  // Top Control Panel Accent Strip + Stereo Speaker Grilles + OLED Screen + Power LED
  const ctrlStrip = new THREE.Mesh(new THREE.BoxGeometry(KEYBED_FULL_W * 0.42, 0.008, 0.058), matTrim);
  ctrlStrip.position.set(0, 0.028, KEY_REAR_Z + 0.068);
  pianoDeckGroup.add(ctrlStrip);

  const oledBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.004, 0.026), new THREE.MeshBasicMaterial({ color: 0x0f172a }));
  oledBar.position.set(0, 0.0325, KEY_REAR_Z + 0.068);
  pianoDeckGroup.add(oledBar);

  const ledGlow = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.0045, 0.006), matLed);
  ledGlow.position.set(0, 0.0332, KEY_REAR_Z + 0.068);
  pianoDeckGroup.add(ledGlow);

  // Speaker grilles left & right
  const spkGeo = new THREE.BoxGeometry(0.24, 0.006, 0.064);
  [-1, 1].forEach((sgn) => {
    const spk = new THREE.Mesh(spkGeo, matTrim);
    spk.position.set(sgn * (KEYBED_FULL_W * 0.36), 0.027, KEY_REAR_Z + 0.072);
    pianoDeckGroup.add(spk);
  });

  // 2) Removable Music Rest + Stylized Sheet Music
  const restBoard = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.19, 0.010), matTrim));
  restBoard.position.set(0, 0.125, KEY_REAR_Z + 0.128);
  restBoard.rotation.x = -0.26;
  musicRestGroup.add(restBoard);

  const restLip = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.012, 0.032), matBody));
  restLip.position.set(0, 0.036, KEY_REAR_Z + 0.106);
  musicRestGroup.add(restLip);

  [-0.095, 0.095].forEach((px) => {
    const page = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.21, 0.004), matPaper));
    page.position.set(px, 0.136, KEY_REAR_Z + 0.120);
    page.rotation.x = -0.26;
    musicRestGroup.add(page);
  });

  // 3) All 88 Individual Hinged Piano Keys (MIDI 21 A0 .. MIDI 108 C8)
  const whiteGeo = new THREE.BoxGeometry(WHITE_KEY_W, WHITE_KEY_H, WHITE_KEY_LEN);
  const blackGeo = new THREE.BoxGeometry(BLACK_KEY_W, BLACK_KEY_H, BLACK_KEY_LEN);

  let whiteIdx = 0;
  const whiteXByIdx = [];
  for (let m = 21; m <= 108; m++) {
    const semi = m % 12;
    if (!BLACK_SEMITONES.has(semi)) {
      // Pianist faces +Z: bass (low MIDI) is on pianist's LEFT (+X), treble (high MIDI) is RIGHT (-X)
      const lx = ((NUM_WHITE_KEYS - 1) * 0.5 - whiteIdx) * WHITE_PITCH_M;
      whiteXByIdx.push(lx);
      whiteIdx++;
    }
  }

  let wCursor = 0;
  for (let m = 21; m <= 108; m++) {
    const semi = m % 12;
    const isBlack = BLACK_SEMITONES.has(semi);
    let lx;
    if (!isBlack) {
      lx = whiteXByIdx[wCursor];
      wCursor++;
    } else {
      const prevX = whiteXByIdx[Math.max(0, wCursor - 1)];
      const nextX = whiteXByIdx[Math.min(NUM_WHITE_KEYS - 1, wCursor)];
      // Slight realistic acoustic black-key offset inside C#/D# and F#/G#/A# groups
      let bias = 0;
      if (semi === 1 || semi === 6) bias = +0.0014;
      else if (semi === 3 || semi === 10) bias = -0.0014;
      lx = (prevX + nextX) * 0.5 + bias;
    }

    const pivot = new THREE.Group();
    pivot.name = `KeyPivot_${m}`;
    pivot.position.set(lx, isBlack ? 0.0095 : 0.0, KEY_REAR_Z);
    pianoDeckGroup.add(pivot);

    const baseColor = isBlack ? 0x262c38 : 0xfbf9f3;
    const baseColorObj = new THREE.Color(baseColor);
    const mat = makePianoCelMat(baseColor);

    const keyLen = isBlack ? BLACK_KEY_LEN : WHITE_KEY_LEN;
    const keyH = isBlack ? BLACK_KEY_H : WHITE_KEY_H;
    const mesh = new THREE.Mesh(isBlack ? blackGeo : whiteGeo, mat);
    mesh.position.set(0, -keyH * 0.5, -keyLen * 0.5);
    mesh.userData.pianoMidi = m;
    pivot.add(mesh);

    keyEntries.push({
      midi: m,
      isBlack,
      localX: lx,
      pivot,
      mesh,
      mat,
      baseColor,
      baseColorObj,
      isHighlighted: false,
      curDip: 0,
      targetDip: 0
    });
    keyPickList.push(mesh);
  }

  // 4) Adjustable Telescopic Stage Stand
  const upperColGeo = new THREE.BoxGeometry(0.046, 0.34, 0.056);
  const lowerColGeo = new THREE.BoxGeometry(0.034, 1.0, 0.044); // Y-scaled dynamically to reach y=0
  const footBarGeo = new THREE.BoxGeometry(0.052, 0.024, 0.36);

  const makeStandSide = (sgn) => {
    const sideGrp = new THREE.Group();
    const xPos = sgn * (KEYBED_FULL_W * 0.42);
    sideGrp.position.set(xPos, 0, KEY_REAR_Z + 0.035);
    standGroup.add(sideGrp);

    const upper = addPianoOutline(new THREE.Mesh(upperColGeo, matLeg));
    sideGrp.add(upper);

    const lower = addPianoOutline(new THREE.Mesh(lowerColGeo, matLegInner));
    sideGrp.add(lower);

    const foot = addPianoOutline(new THREE.Mesh(footBarGeo, matLeg));
    foot.position.set(0, 0.012, -0.02);
    sideGrp.add(foot);

    return { upper, lower, sideGrp };
  };

  const sL = makeStandSide(1);
  const sR = makeStandSide(-1);
  standUpperLeft = sL.upper;
  standLowerLeft = sL.lower;
  standUpperRight = sR.upper;
  standLowerRight = sR.lower;

  standCrossBar = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(KEYBED_FULL_W * 0.84, 0.032, 0.032), matLeg));
  standCrossBar.position.set(0, 0.32, KEY_REAR_Z + 0.035);
  standGroup.add(standCrossBar);

  // 5) Adjustable Piano Bench
  benchTopGroup = new THREE.Group();
  benchGroup.add(benchTopGroup);

  const seatCushion = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.046, 0.28), matBenchSeat));
  seatCushion.position.set(0, -0.023, 0);
  benchTopGroup.add(seatCushion);

  const seatApron = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.042, 0.25), matBenchFrame));
  seatApron.position.set(0, -0.064, 0);
  benchTopGroup.add(seatApron);

  const bLegGeo = new THREE.BoxGeometry(0.030, 1.0, 0.030);
  const bLegOffsets = [[-0.185, -0.095], [0.185, -0.095], [-0.185, 0.095], [0.185, 0.095]];
  benchLegs = bLegOffsets.map(([bx, bz]) => {
    const leg = addPianoOutline(new THREE.Mesh(bLegGeo, matBenchFrame));
    leg.position.set(bx, 0.2, bz);
    benchGroup.add(leg);
    return leg;
  });

  // 6) 3-Pedal Floor Unit (Soft / Sostenuto / Sustain)
  const pedalBox = addPianoOutline(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.032, 0.11), matBody));
  pedalBox.position.set(0, 0.016, 0.02);
  pedalGroup.add(pedalBox);

  const pGeo = new THREE.BoxGeometry(0.022, 0.010, 0.068);
  // Left = Soft (+X), Middle = Sostenuto (0), Right = Sustain (-X)
  [+0.064, 0.0, -0.064].forEach((px, idx) => {
    const pPivot = new THREE.Group();
    pPivot.position.set(px, 0.026, -0.022);
    const pMesh = addPianoOutline(new THREE.Mesh(pGeo, matBrass));
    pMesh.position.set(0, 0, -0.032);
    pPivot.add(pMesh);
    pedalGroup.add(pPivot);
    if (idx === 2) sustainPedalPivot = pPivot;
  });
  syncPianoShading(true);
}

export function computeErgonomicHeights() {
  const sk = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType);
  const kneeY = sk.landmarksY.kneeY || 0.39;
  const waistY = sk.landmarksY.waistY || 0.84;
  const benchH = Number(Math.max(0.36, Math.min(0.60, kneeY * 0.98)).toFixed(2));
  const isSeated = state.pianoEngine.posture === 'Seated';
  const standH = isSeated
    ? Number(Math.max(0.56, Math.min(0.84, benchH + 0.22)).toFixed(2))
    : Number(Math.max(0.74, Math.min(1.08, waistY * 0.94)).toFixed(2));
  return { standHeight: standH, benchHeight: benchH };
}

export function updatePianoTransforms() {
  buildPianoScene();
  const pe = state.pianoEngine;
  pianoRoot.visible = !!pe.enabled;
  if (!pe.enabled) return;

  if (pe.autoFitHeight) {
    const fit = computeErgonomicHeights();
    pe.standHeight = fit.standHeight;
    pe.benchHeight = fit.benchHeight;
  }

  // Apply finish palette to Anime Cel Shader uColor uniforms
  const pal = FINISH_PALETTES[pe.finish] || FINISH_PALETTES.StudioBlack;
  matBody.uniforms.uColor.value.setHex(pal.body);
  matTrim.uniforms.uColor.value.setHex(pal.trim);
  matLeg.uniforms.uColor.value.setHex(pal.leg);
  matBenchSeat.uniforms.uColor.value.setHex(pal.benchSeat);
  matBenchFrame.uniforms.uColor.value.setHex(pal.benchFrame);
  matLed.color.setHex(pal.accent);
  syncPianoShading();

  const kScale = Math.max(0.70, Math.min(1.15, Number(pe.keyScale) || 0.88));
  const standH = Math.max(0.54, Math.min(1.12, Number(pe.standHeight) || 0.64));
  const benchH = Math.max(0.36, Math.min(0.62, Number(pe.benchHeight) || 0.42));
  const distZ = Math.max(0.32, Math.min(0.68, Number(pe.pianoDistance) || 0.43));

  // Position piano deck & scale width cleanly
  pianoDeckGroup.position.set(0, standH, distZ);
  pianoDeckGroup.scale.set(kScale, 1, 1);

  // Position & telescope stand legs to touch y = 0 smoothly
  standGroup.visible = !!pe.showStand;
  standGroup.position.set(0, 0, distZ);
  standGroup.scale.set(kScale, 1, 1);
  const deckBottomY = Math.max(0.22, standH - 0.048);
  const upperH = Math.min(0.34, deckBottomY * 0.62);
  if (standUpperLeft && standLowerLeft && standUpperRight && standLowerRight) {
    standUpperLeft.scale.y = upperH / 0.34;
    standUpperRight.scale.y = upperH / 0.34;
    standUpperLeft.position.y = deckBottomY - upperH * 0.5;
    standUpperRight.position.y = deckBottomY - upperH * 0.5;

    const lowerH = Math.max(0.10, deckBottomY - 0.02);
    standLowerLeft.scale.y = lowerH;
    standLowerRight.scale.y = lowerH;
    standLowerLeft.position.y = 0.02 + lowerH * 0.5;
    standLowerRight.position.y = 0.02 + lowerH * 0.5;
  }
  if (standCrossBar) {
    standCrossBar.position.y = Math.max(0.16, deckBottomY * 0.52);
  }

  // Position & telescope bench legs to touch y = 0 cleanly
  const isSeated = pe.posture === 'Seated';
  benchGroup.visible = !!pe.showBench && isSeated;
  benchGroup.position.set(0, 0, -0.055);
  if (benchTopGroup) {
    benchTopGroup.position.y = benchH;
  }
  const bLegH = Math.max(0.12, benchH - 0.065);
  benchLegs.forEach((leg) => {
    leg.scale.y = bLegH;
    leg.position.y = bLegH * 0.5;
  });

  musicRestGroup.visible = !!pe.showMusicRest;
  pedalGroup.visible = !!pe.showPedals;
  pedalGroup.position.set(0, 0, distZ - 0.04);
}

// =========================================================================
// ACTIVE NOTES, SEQUENCER & 3D KEY CLICK INTERACTION
// =========================================================================
const activeNotes = new Map(); // midi -> { hand, finger, vel, source, endBeat }
let songBeat = 0;
let lastScheduledBeat = -0.001;
let clickedMidi = null;
let sustainLevel = 0;

function pickHandAndFingerForMidi(midi, explicitHand = null, explicitFinger = null) {
  const hand = explicitHand || (midi < 60 ? 'L' : 'R');
  if (explicitFinger && explicitFinger >= 1 && explicitFinger <= 5) {
    return { hand, finger: explicitFinger };
  }
  // Heuristic ergonomic finger assignment based on position relative to current hand anchor
  const anchorMidi = hand === 'L' ? handKin.L.anchorMidi : handKin.R.anchorMidi;
  const delta = midi - anchorMidi;
  let finger;
  if (hand === 'R') {
    if (delta <= -3) finger = 1;
    else if (delta <= -1) finger = 2;
    else if (delta <= 1) finger = 3;
    else if (delta <= 3) finger = 4;
    else finger = 5;
  } else {
    if (delta >= 3) finger = 1;
    else if (delta >= 1) finger = 2;
    else if (delta >= -1) finger = 3;
    else if (delta >= -3) finger = 4;
    else finger = 5;
  }
  return { hand, finger };
}

export function triggerPianoNote(midi, opts = {}) {
  const m = Math.round(Number(midi));
  if (m < 21 || m > 108) return;
  const pe = state.pianoEngine;
  const vel = typeof opts.vel === 'number' ? opts.vel : 0.80;
  const source = opts.source || 'user';
  const { hand, finger } = pickHandAndFingerForMidi(m, opts.hand, opts.finger);

  activeNotes.set(m, {
    hand,
    finger,
    vel,
    source,
    endBeat: typeof opts.endBeat === 'number' ? opts.endBeat : null
  });

  const entry = keyEntries[m - 21];
  if (entry) entry.targetDip = 1.0;

  if (pe.audioEnabled) {
    triggerPianoAudio(m, vel, pe.volume);
  }
}

export function releasePianoNote(midi, source = null) {
  const m = Math.round(Number(midi));
  if (m < 21 || m > 108) return;
  const cur = activeNotes.get(m);
  if (!cur) return;
  if (source && cur.source !== source) return;
  activeNotes.delete(m);
  const entry = keyEntries[m - 21];
  if (entry) entry.targetDip = 0.0;
  releasePianoAudio(m, false);
}

export function stopAllPianoNotes(onlySource = null) {
  Array.from(activeNotes.entries()).forEach(([m, info]) => {
    if (onlySource && info.source !== onlySource) return;
    activeNotes.delete(m);
    const entry = keyEntries[m - 21];
    if (entry) entry.targetDip = 0.0;
    releasePianoAudio(m, true);
  });
  if (!onlySource) stopAllPianoAudio();
}

// =========================================================================
// 5-FINGER PIANO PERFORMANCE SOLVER (ZERO GC PER FRAME)
// =========================================================================
const FINGER_OFF_X_R = [+0.030, +0.016, 0.0, -0.015, -0.030]; // Thumb(+X) -> Pinky(-X)
const FINGER_OFF_X_L = [-0.030, -0.016, 0.0, +0.015, +0.030]; // Thumb(-X) -> Pinky(+X)

const handKin = {
  L: {
    anchorMidi: 52, // E3
    curWrist: new THREE.Vector3(0.18, 0.72, 0.28),
    targetWrist: new THREE.Vector3(0.18, 0.72, 0.28),
    initialized: false,
    fingerPress: [0, 0, 0, 0, 0],
    curPress: [0, 0, 0, 0, 0],
    wristBounce: 0,
    spec: { thumbCurl: 0.20, indexCurl: 0.30, middleCurl: 0.32, ringCurl: 0.34, pinkyCurl: 0.36, spread: 0.06 }
  },
  R: {
    anchorMidi: 64, // E4
    curWrist: new THREE.Vector3(-0.14, 0.72, 0.28),
    targetWrist: new THREE.Vector3(-0.14, 0.72, 0.28),
    initialized: false,
    fingerPress: [0, 0, 0, 0, 0],
    curPress: [0, 0, 0, 0, 0],
    wristBounce: 0,
    spec: { thumbCurl: 0.20, indexCurl: 0.30, middleCurl: 0.32, ringCurl: 0.34, pinkyCurl: 0.36, spread: 0.06 }
  }
};

// Precomputed palm-down right-handed world orientation quaternions:
// Right hand (sideSign = -1): local +X -> (0,-1,0) [palm down], local +Y -> (0,0,-1) [fingers +Z], local +Z -> (+1,0,0) [thumb +X]
// Left hand  (sideSign = +1): local +X -> (0,+1,0) [palm down], local +Y -> (0,0,-1) [fingers +Z], local +Z -> (-1,0,0) [thumb -X]
const _mPalmR = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 0, -1),
  new THREE.Vector3(1, 0, 0)
);
const _qPalmR = new THREE.Quaternion().setFromRotationMatrix(_mPalmR);

const _mPalmL = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, 0, -1),
  new THREE.Vector3(-1, 0, 0)
);
const _qPalmL = new THREE.Quaternion().setFromRotationMatrix(_mPalmL);

const _pElbowQ = new THREE.Quaternion();
const _pDesiredQ = new THREE.Quaternion();
const _pPitchQ = new THREE.Quaternion();
const _pAxisX = new THREE.Vector3(1, 0, 0);
const _pPoleL = new THREE.Vector3(0.45, -0.52, -0.72).normalize();
const _pPoleR = new THREE.Vector3(-0.45, -0.52, -0.72).normalize();
const _pKneePole = new THREE.Vector3(0, 0.12, 1.0).normalize();
const _pFootTargetL = new THREE.Vector3();
const _pFootTargetR = new THREE.Vector3();
const _pLookTarget = new THREE.Vector3();
const _pKneeQ = new THREE.Quaternion();
const _pRootQ = new THREE.Quaternion();
const _pKeyHlCol = new THREE.Color();

function getKeyWorldX(midi) {
  const entry = keyEntries[Math.max(0, Math.min(87, midi - 21))];
  const kScale = Math.max(0.70, Math.min(1.15, Number(state.pianoEngine.keyScale) || 0.88));
  return entry ? entry.localX * kScale : 0;
}

export function updatePianoPerformance(dt, t) {
  const pe = state.pianoEngine;
  if (!pe || !pe.enabled) {
    if (pianoRoot.visible) pianoRoot.visible = false;
    return false;
  }

  updatePianoTransforms();

  // 1) Advance Demo Song Sequencer
  if (pe.playing) {
    const song = PIANO_SONGS[pe.songId] || PIANO_SONGS.FingerExercise;
    const beatsPerSec = Math.max(30, Math.min(220, Number(pe.bpm) || song.defaultBpm || 108)) / 60;
    const nextBeat = songBeat + dt * beatsPerSec;

    // Release expired demo notes
    activeNotes.forEach((info, midi) => {
      if (info.source === 'demo' && info.endBeat !== null && nextBeat >= info.endBeat) {
        releasePianoNote(midi, 'demo');
      }
    });

    // Trigger newly reached demo notes
    for (let i = 0; i < song.notes.length; i++) {
      const ev = song.notes[i];
      if (ev.beat > lastScheduledBeat && ev.beat <= nextBeat) {
        triggerPianoNote(ev.midi, {
          hand: ev.hand,
          finger: ev.finger,
          vel: ev.vel,
          source: 'demo',
          endBeat: ev.beat + ev.dur
        });
      }
    }

    lastScheduledBeat = nextBeat;
    songBeat = nextBeat;
    if (songBeat >= song.lengthBeats) {
      stopAllPianoNotes('demo');
      songBeat = 0;
      lastScheduledBeat = -0.001;
    }
  }

  // 2) Smoothly animate all 88 piano key hinges & optional Anime Cel press highlights
  const keyAlpha = 1.0 - Math.exp(-26.0 * dt);
  _pKeyHlCol.setHex(pe.finish === 'WalnutWood' ? 0xe5a94e : 0x5ea8e0);
  let activeCount = 0;
  for (let i = 0; i < keyEntries.length; i++) {
    const k = keyEntries[i];
    k.curDip += (k.targetDip - k.curDip) * keyAlpha;
    if (k.targetDip > 0.5) activeCount++;
    k.pivot.rotation.x = -k.curDip * 0.088;
    if (pe.keyHighlight && k.curDip > 0.03) {
      k.mat.uniforms.uColor.value.copy(k.baseColorObj).lerp(_pKeyHlCol, k.curDip * (k.isBlack ? 0.85 : 0.62));
      k.isHighlighted = true;
    } else if (k.isHighlighted) {
      k.mat.uniforms.uColor.value.copy(k.baseColorObj);
      k.isHighlighted = false;
    }
  }

  // Sustain pedal subtle depression when chords (2+ notes) are held
  const sustainTarget = activeCount >= 2 ? 1.0 : 0.0;
  sustainLevel += (sustainTarget - sustainLevel) * (1.0 - Math.exp(-12.0 * dt));
  if (sustainPedalPivot) {
    sustainPedalPivot.rotation.x = -sustainLevel * 0.24;
  }

  // 3) Compute Left & Right Hand Targets + 5-Finger Strikes
  const standH = Number(pe.standHeight) || 0.64;
  const distZ = Number(pe.pianoDistance) || 0.43;
  const keyFrontZ = distZ + KEY_REAR_Z - WHITE_KEY_LEN; // Front edge of white keys
  const baseWristZ = keyFrontZ - 0.068; // Wrist sits just in front of white keys so fingertips land cleanly on keys
  const baseWristY = standH + 0.058;

  ['L', 'R'].forEach((side) => {
    const hk = handKin[side];
    hk.fingerPress[0] = 0; hk.fingerPress[1] = 0; hk.fingerPress[2] = 0; hk.fingerPress[3] = 0; hk.fingerPress[4] = 0;
    const offArr = side === 'R' ? FINGER_OFF_X_R : FINGER_OFF_X_L;
    let sumX = 0;
    let sumMidi = 0;
    let count = 0;
    let anyBlack = false;
    let minF = 5;
    let maxF = 1;

    activeNotes.forEach((info, midi) => {
      if (info.hand !== side) return;
      const fIdx = Math.max(0, Math.min(4, (info.finger || 3) - 1));
      hk.fingerPress[fIdx] = Math.max(hk.fingerPress[fIdx], info.vel || 0.8);
      const kx = getKeyWorldX(midi);
      sumX += (kx - offArr[fIdx]);
      sumMidi += midi;
      count++;
      if (BLACK_SEMITONES.has(midi % 12)) anyBlack = true;
      if (fIdx + 1 < minF) minF = fIdx + 1;
      if (fIdx + 1 > maxF) maxF = fIdx + 1;
    });

    if (count > 0) {
      const avgX = sumX / count;
      hk.anchorMidi = Math.round(sumMidi / count);
      // Clamp reachable X within comfortable anime arm envelope while preserving true key tracking
      const minX = side === 'L' ? -0.10 : -0.44;
      const maxX = side === 'L' ? +0.44 : +0.10;
      const clampedX = Math.max(minX, Math.min(maxX, avgX));
      const blackZ = anyBlack ? 0.036 : 0.0;
      const blackY = anyBlack ? 0.011 : 0.0;
      hk.targetWrist.set(clampedX, baseWristY + blackY - 0.006, baseWristZ + blackZ);
      hk.wristBounce += (1.0 - hk.wristBounce) * (1.0 - Math.exp(-16.0 * dt));
    } else {
      const restX = getKeyWorldX(hk.anchorMidi);
      const clampedX = side === 'L' ? Math.max(0.02, Math.min(0.36, restX)) : Math.max(-0.36, Math.min(-0.02, restX));
      const hoverBreath = Math.sin(t * 2.2 + (side === 'L' ? 0 : 0.7)) * 0.005;
      hk.targetWrist.set(clampedX, baseWristY + 0.012 + hoverBreath, baseWristZ - 0.004);
      hk.wristBounce += (0.0 - hk.wristBounce) * (1.0 - Math.exp(-8.0 * dt));
    }

    if (!hk.initialized) {
      hk.curWrist.copy(hk.targetWrist);
      hk.initialized = true;
    } else {
      const moveAlpha = 1.0 - Math.exp(-18.0 * dt);
      hk.curWrist.lerp(hk.targetWrist, moveAlpha);
    }

    // Smooth independent 5-finger strike curves
    const fAlpha = 1.0 - Math.exp(-28.0 * dt);
    for (let i = 0; i < 5; i++) {
      hk.curPress[i] += (hk.fingerPress[i] - hk.curPress[i]) * fAlpha;
    }

    // Convert 5 press levels (0..1) into arched pianist hover + crisp downward key strike!
    const spreadBonus = count >= 2 ? Math.min(0.14, (maxF - minF) * 0.035) : 0.05;
    hk.spec.thumbCurl  = 0.18 + hk.curPress[0] * 0.64;
    hk.spec.indexCurl  = 0.24 + hk.curPress[1] * 0.76;
    hk.spec.middleCurl = 0.26 + hk.curPress[2] * 0.78;
    hk.spec.ringCurl   = 0.28 + hk.curPress[3] * 0.78;
    hk.spec.pinkyCurl  = 0.30 + hk.curPress[4] * 0.76;
    hk.spec.spread     = spreadBonus;
  });

  // 4) Drive 16-Bone Character Posture (Seated vs Standing) + 2-Bone Arm/Leg IK
  const r = studioRefs.boneRigRef;
  if (!r || !r.hips) return true;

  const sk = Biometrics.computeSkeletonPlan(state.heightCm, state.bodyWidth, state.headUnitsTall, state.bodyType);
  const basePelvisY = sk.landmarksY.pelvisY;
  const avgHandX = (handKin.L.curWrist.x + handKin.R.curWrist.x) * 0.5;
  const musicalSwayX = Math.max(-0.045, Math.min(0.045, avgHandX * 0.22));
  const breath = Math.sin(t * 2.1);

  if (pe.posture === 'Seated') {
    const benchH = Number(pe.benchHeight) || 0.42;
    const seatedHipsY = Math.min(basePelvisY - 0.06, benchH + 0.095);
    r.hips.position.set(musicalSwayX * 0.45, seatedHipsY, -0.055);
    r.hips.rotation.set(0.04, 0, -musicalSwayX * 0.35);
    if (r.chest) {
      r.chest.rotation.set(0.10 + breath * 0.012, musicalSwayX * 0.45, -musicalSwayX * 0.45);
    }

    // Solve Seated 2-Bone Leg IK so boots rest firmly on the floor & sustain pedal!
    charRoot.updateMatrixWorld(true);
    const hipSpread = sk.widths.hipHalfW * 0.64;
    _pFootTargetL.set(+hipSpread, 0.045, 0.22);
    _pFootTargetR.set(pe.showPedals ? -0.068 : -hipSpread, 0.045 + (pe.showPedals ? 0.018 - sustainLevel * 0.012 : 0), pe.showPedals ? distZ - 0.11 : 0.22);
    _pRootQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), charRoot.rotation.y);

    if (r.lLeg && r.lKnee && r.lFoot) {
      solveTwoBoneIK(r.lLeg, r.lKnee, r.lFoot, _pFootTargetL, _pKneePole);
      r.lKnee.getWorldQuaternion(_pKneeQ);
      r.lFoot.quaternion.copy(_pKneeQ.invert().multiply(_pRootQ));
    }
    if (r.rLeg && r.rKnee && r.rFoot) {
      solveTwoBoneIK(r.rLeg, r.rKnee, r.rFoot, _pFootTargetR, _pKneePole);
      r.rKnee.getWorldQuaternion(_pKneeQ);
      r.rFoot.quaternion.copy(_pKneeQ.invert().multiply(_pRootQ));
      if (pe.showPedals) r.rFoot.rotation.x += sustainLevel * 0.16;
    }
  } else {
    // Standing performance stance: grounded feet + slight forward lean toward elevated keyboard
    r.hips.position.set(musicalSwayX * 0.55, basePelvisY + breath * 0.005, -0.015);
    r.hips.rotation.set(0.03, musicalSwayX * 0.35, -musicalSwayX * 0.25);
    if (r.chest) {
      r.chest.rotation.set(0.08 + breath * 0.012, musicalSwayX * 0.45, -musicalSwayX * 0.30);
    }
    if (r.lLeg) r.lLeg.rotation.set(-0.02, 0, 0.04);
    if (r.rLeg) r.rLeg.rotation.set(-0.02, 0, -0.04);
    if (r.lKnee) r.lKnee.rotation.x = 0.04;
    if (r.rKnee) r.rKnee.rotation.x = 0.04;
    if (r.lFoot) r.lFoot.rotation.set(-0.02, 0, -0.04);
    if (r.rFoot) r.rFoot.rotation.set(-0.02, 0, 0.04);
  }

  // Solve 2-Bone Arm IK for both hands onto the active key positions
  charRoot.updateMatrixWorld(true);
  if (r.lArm && r.lElbow && r.lHand) {
    solveTwoBoneIK(r.lArm, r.lElbow, r.lHand, handKin.L.curWrist, _pPoleL);
    r.lElbow.updateMatrixWorld(true);
    r.lElbow.getWorldQuaternion(_pElbowQ);
    _pPitchQ.setFromAxisAngle(_pAxisX, -0.10 + handKin.L.wristBounce * 0.08);
    _pDesiredQ.copy(_pPitchQ).multiply(_qPalmL);
    r.lHand.quaternion.copy(_pElbowQ.invert().multiply(_pDesiredQ));
  }
  if (r.rArm && r.rElbow && r.rHand) {
    solveTwoBoneIK(r.rArm, r.rElbow, r.rHand, handKin.R.curWrist, _pPoleR);
    r.rElbow.updateMatrixWorld(true);
    r.rElbow.getWorldQuaternion(_pElbowQ);
    _pPitchQ.setFromAxisAngle(_pAxisX, -0.10 + handKin.R.wristBounce * 0.08);
    _pDesiredQ.copy(_pPitchQ).multiply(_qPalmR);
    r.rHand.quaternion.copy(_pElbowQ.invert().multiply(_pDesiredQ));
  }

  // Expressive head glance looking naturally toward the sheet music & active hands
  if (r.head) {
    _pLookTarget.set(avgHandX * 0.65, standH + 0.18, distZ + 0.14);
    solveLookAtIK(r.neck, r.head, _pLookTarget);
  }

  // Drive independent 5-finger strikes directly onto stylized blocky hands (Zero GC)
  if (studioRefs.handRig) {
    if (studioRefs.handRig.L) applyHandPose(studioRefs.handRig.L, handKin.L.spec, dt);
    if (studioRefs.handRig.R) applyHandPose(studioRefs.handRig.R, handKin.R.spec, dt);
  }

  return true;
}

// =========================================================================
// 3D VIEWPORT CLICK-TO-PLAY PIANO KEYS (RAYCASTING)
// =========================================================================
const _pianoRay = new THREE.Raycaster();
const _pianoPtr = new THREE.Vector2();

function pickPianoKeyAtEvent(ev) {
  if (!state.pianoEngine.enabled || !pianoRoot.visible || !keyPickList.length) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  _pianoPtr.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  _pianoPtr.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  const cam = state.camView === 'Persp' ? perspCamera : orthoCamera;
  _pianoRay.setFromCamera(_pianoPtr, cam);
  const hits = _pianoRay.intersectObjects(keyPickList, false);
  if (hits.length > 0 && hits[0].object && typeof hits[0].object.userData.pianoMidi === 'number') {
    return hits[0].object.userData.pianoMidi;
  }
  return null;
}

export function handlePianoPointerDown(ev) {
  if (ev.button !== 0 || studioRefs.keys.Space) return false;
  const midi = pickPianoKeyAtEvent(ev);
  if (midi === null) return false;
  clickedMidi = midi;
  triggerPianoNote(midi, { source: 'mouse', vel: 0.85 });
  return true;
}

export function handlePianoPointerMove(ev) {
  if (clickedMidi === null) return false;
  const midi = pickPianoKeyAtEvent(ev);
  if (midi !== null && midi !== clickedMidi) {
    releasePianoNote(clickedMidi, 'mouse');
    clickedMidi = midi;
    triggerPianoNote(midi, { source: 'mouse', vel: 0.82 });
  }
  return true;
}

export function handlePianoPointerUp() {
  if (clickedMidi === null) return false;
  releasePianoNote(clickedMidi, 'mouse');
  clickedMidi = null;
  return true;
}

// =========================================================================
// CAMERA FRAMING, MUTUAL EXCLUSION & GODOT INSPECTOR SYNC
// =========================================================================
export function retargetPianoCamera() {
  if (!state.pianoFocus) return;
  const pe = state.pianoEngine;
  const standH = Number(pe.standHeight) || 0.64;
  const distZ = Number(pe.pianoDistance) || 0.43;
  const view = pe.cameraView || 'Pianist';

  if (view === 'Overhead') {
    camLerp.target.set(0, standH + 0.02, distZ - 0.02);
    camLerp.theta = 0.0;
    camLerp.phi = 0.42;
    camLerp.dist = 1.18;
  } else if (view === 'Right') {
    camLerp.target.set(-0.14, standH + 0.03, distZ - 0.04);
    camLerp.theta = -0.58;
    camLerp.phi = 1.12;
    camLerp.dist = 0.66;
  } else if (view === 'Left') {
    camLerp.target.set(+0.16, standH + 0.03, distZ - 0.04);
    camLerp.theta = +0.58;
    camLerp.phi = 1.12;
    camLerp.dist = 0.66;
  } else if (view === 'Front') {
    camLerp.target.set(0, standH + 0.24, distZ * 0.45);
    camLerp.theta = 0.0;
    camLerp.phi = 1.38;
    camLerp.dist = 2.05;
  } else {
    // 'Pianist' default hero 3/4 stage angle showing character + 88 keys + fingers
    camLerp.target.set(0, standH + 0.16, distZ * 0.50);
    camLerp.theta = -0.72;
    camLerp.phi = 1.24;
    camLerp.dist = 1.68;
  }
  camLerp.active = true;
}

export function focusPianoCamera(enabled, toggleDrawer = true) {
  state.pianoFocus = !!enabled;
  state.pianoEngine.enabled = state.pianoFocus;

  const btn = document.getElementById('btnTogglePianoStudio');
  const drawer = document.getElementById('pianoStudioDrawer');
  const gizmoWrap = document.getElementById('axisGizmoWrap');

  if (state.pianoFocus) {
    // Mutually exclusive: close Face & Hand drawers without discarding savedBodyCam
    if (state.faceFocus) {
      state.faceFocus = false;
      const fBtn = document.getElementById('btnToggleFaceStudio');
      const fDrw = document.getElementById('faceStudioDrawer');
      if (fBtn) fBtn.classList.remove('is-active');
      if (fDrw) fDrw.classList.add('hidden');
    }
    if (state.handFocus) {
      state.handFocus = false;
      const hBtn = document.getElementById('btnToggleHandStudio');
      const hDrw = document.getElementById('handStudioDrawer');
      if (hBtn) hBtn.classList.remove('is-active');
      if (hDrw) hDrw.classList.add('hidden');
    }
  } else {
    state.pianoEngine.playing = false;
    stopAllPianoNotes();
    pianoRoot.visible = false;
  }

  if (btn) btn.classList.toggle('is-active', state.pianoFocus);
  if (drawer && toggleDrawer) {
    drawer.classList.toggle('hidden', !state.pianoFocus);
    if (gizmoWrap) gizmoWrap.classList.toggle('is-shifted', state.pianoFocus || state.faceFocus || state.handFocus);
  }

  if (state.pianoFocus) {
    if (state.camView !== 'Persp' && window.TORAM_ENGINE && window.TORAM_ENGINE.setCameraView) {
      window.TORAM_ENGINE.setCameraView('Persp');
    }
    if (!studioRefs.savedBodyCam) {
      studioRefs.savedBodyCam = {
        theta: studioRefs.camTheta,
        phi: studioRefs.camPhi,
        dist: studioRefs.camDist,
        target: camLerp.curTarget.clone()
      };
    }
    preloadPianoSamples();
    updatePianoTransforms();
    retargetPianoCamera();
    syncPianoDrawerUI();
  } else if (studioRefs.savedBodyCam) {
    camLerp.theta = studioRefs.savedBodyCam.theta;
    camLerp.phi = studioRefs.savedBodyCam.phi;
    camLerp.dist = studioRefs.savedBodyCam.dist;
    camLerp.target.copy(studioRefs.savedBodyCam.target);
    camLerp.active = true;
    studioRefs.savedBodyCam = null;
  }

  return state.pianoFocus;
}

export function getPianoSpec() {
  return Object.assign({}, state.pianoEngine);
}

export function setPianoSpec(partial = {}) {
  if (!partial || typeof partial !== 'object') return getPianoSpec();
  const pe = state.pianoEngine;
  let shouldRetarget = false;

  if (typeof partial.enabled === 'boolean' && partial.enabled !== pe.enabled) {
    focusPianoCamera(partial.enabled, true);
  }
  if (partial.cameraView && PIANO_OPTIONS.cameraView.includes(partial.cameraView)) {
    pe.cameraView = partial.cameraView;
    shouldRetarget = true;
  }
  if (partial.posture && PIANO_OPTIONS.posture.includes(partial.posture)) {
    pe.posture = partial.posture;
    shouldRetarget = true;
  }
  if (typeof partial.autoFitHeight === 'boolean') {
    pe.autoFitHeight = partial.autoFitHeight;
  }
  if (typeof partial.standHeight === 'number' && Number.isFinite(partial.standHeight)) {
    pe.standHeight = Math.max(0.54, Math.min(1.12, partial.standHeight));
    if (partial.autoFitHeight !== true) pe.autoFitHeight = false;
  }
  if (typeof partial.benchHeight === 'number' && Number.isFinite(partial.benchHeight)) {
    pe.benchHeight = Math.max(0.36, Math.min(0.62, partial.benchHeight));
    if (partial.autoFitHeight !== true) pe.autoFitHeight = false;
  }
  if (typeof partial.pianoDistance === 'number' && Number.isFinite(partial.pianoDistance)) {
    pe.pianoDistance = Math.max(0.32, Math.min(0.68, partial.pianoDistance));
  }
  if (typeof partial.keyScale === 'number' && Number.isFinite(partial.keyScale)) {
    pe.keyScale = Math.max(0.70, Math.min(1.15, partial.keyScale));
  }
  if (partial.finish && PIANO_OPTIONS.finish.includes(partial.finish)) {
    pe.finish = partial.finish;
  }
  ['showStand', 'showBench', 'showMusicRest', 'showPedals', 'keyHighlight', 'audioEnabled', 'keyboardInput'].forEach((k) => {
    if (typeof partial[k] === 'boolean') pe[k] = partial[k];
  });
  if (partial.songId && PIANO_SONGS[partial.songId]) {
    const changed = pe.songId !== partial.songId;
    pe.songId = partial.songId;
    if (changed) {
      stopAllPianoNotes('demo');
      songBeat = 0;
      lastScheduledBeat = -0.001;
      if (partial.bpm === undefined) pe.bpm = PIANO_SONGS[pe.songId].defaultBpm || 108;
    }
  }
  if (typeof partial.bpm === 'number' && Number.isFinite(partial.bpm)) {
    pe.bpm = Math.max(50, Math.min(180, Math.round(partial.bpm)));
  }
  if (typeof partial.volume === 'number' && Number.isFinite(partial.volume)) {
    pe.volume = Math.max(0, Math.min(1, partial.volume));
    setPianoMasterVolume(pe.volume);
  }
  if (typeof partial.baseOctave === 'number' && Number.isFinite(partial.baseOctave)) {
    pe.baseOctave = Math.max(3, Math.min(5, Math.round(partial.baseOctave)));
  }
  if (typeof partial.playing === 'boolean') {
    pe.playing = partial.playing;
    if (!pe.playing) {
      stopAllPianoNotes('demo');
    } else if (!pe.enabled) {
      focusPianoCamera(true, true);
    }
  }

  updatePianoTransforms();
  if (shouldRetarget && state.pianoFocus) retargetPianoCamera();
  syncPianoDrawerUI();
  return getPianoSpec();
}

export function syncPianoDrawerUI() {
  const pe = state.pianoEngine;
  if (pe.autoFitHeight) {
    const fit = computeErgonomicHeights();
    pe.standHeight = fit.standHeight;
    pe.benchHeight = fit.benchHeight;
  }

  // Sync Play/Pause Button & Header Icon
  const playBtn = document.getElementById('btnPianoPlayToggle');
  const playHdrBtn = document.getElementById('btnPianoHeaderPlay');
  const playLbl = document.getElementById('lblPianoPlayState');
  if (playBtn) playBtn.classList.toggle('is-active', !!pe.playing);
  if (playHdrBtn) playHdrBtn.style.color = pe.playing ? '#6ab0e8' : '';
  if (playLbl) playLbl.textContent = pe.playing ? 'Playing' : 'Stopped';

  // Sync Godot Enum Dropdowns
  document.querySelectorAll('#pianoStudioDrawer [data-gd-piano-enum]').forEach((wrap) => {
    const key = wrap.getAttribute('data-gd-piano-enum');
    const sel = wrap.querySelector('select');
    if (!sel) return;
    const val = pe[key];
    if (val !== undefined && sel.value !== String(val)) sel.value = String(val);
  });

  // Sync Godot SpinSliders
  document.querySelectorAll('#pianoStudioDrawer [data-gd-piano-slider]').forEach((wrap) => {
    const key = wrap.getAttribute('data-gd-piano-slider');
    const digits = parseInt(wrap.getAttribute('data-digits') || '2', 10);
    const defVal = parseFloat(wrap.getAttribute('data-default') || '0');
    const inp = wrap.querySelector('input[type="range"]');
    const valEl = wrap.querySelector('.gd-slider-val');
    const fillEl = wrap.querySelector('.gd-slider-fill');
    const revBtn = wrap.querySelector('[data-revert]');
    const num = Number(pe[key]);
    if (!Number.isFinite(num) || !inp) return;
    inp.value = String(num);
    if (valEl) valEl.textContent = digits === 0 ? String(Math.round(num)) : num.toFixed(digits);
    const min = parseFloat(inp.min);
    const max = parseFloat(inp.max);
    const pct = max > min ? Math.max(0, Math.min(100, ((num - min) / (max - min)) * 100)) : 0;
    if (fillEl) fillEl.style.setProperty('--pct', `${pct.toFixed(1)}%`);
    if (revBtn) revBtn.classList.toggle('is-default', Math.abs(num - defVal) < (digits === 0 ? 0.5 : 0.005));
  });

  // Sync Checkboxes
  const syncChk = (chkId, lblId, val) => {
    const chk = document.getElementById(chkId);
    const lbl = document.getElementById(lblId);
    if (chk) chk.checked = !!val;
    if (lbl) lbl.textContent = val ? 'On' : 'Off';
  };
  syncChk('pianoAutoFitChk', 'lblPianoAutoFit', pe.autoFitHeight);
  syncChk('pianoAudioChk', 'lblPianoAudio', pe.audioEnabled);
  syncChk('pianoKeyInputChk', 'lblPianoKeyInput', pe.keyboardInput);
  syncChk('pianoHighlightChk', 'lblPianoHighlight', pe.keyHighlight);
  syncChk('pianoShowStandChk', 'lblPianoShowStand', pe.showStand);
  syncChk('pianoShowBenchChk', 'lblPianoShowBench', pe.showBench);
  syncChk('pianoMusicRestChk', 'lblPianoMusicRest', pe.showMusicRest);
  syncChk('pianoPedalsChk', 'lblPianoPedals', pe.showPedals);

  // Dim bench height row when in Standing posture
  const rowBenchH = document.getElementById('rowPianoBenchHeight');
  if (rowBenchH) rowBenchH.classList.toggle('is-dimmed', pe.posture !== 'Seated');
  const rowVol = document.getElementById('rowPianoVolume');
  if (rowVol) rowVol.classList.toggle('is-dimmed', !pe.audioEnabled);
}

export const PianoEngineAPI = {
  getSpec: getPianoSpec,
  setSpec: setPianoSpec,
  play: (songId = null) => {
    if (songId && PIANO_SONGS[songId]) setPianoSpec({ songId });
    return setPianoSpec({ enabled: true, playing: true });
  },
  pause: () => setPianoSpec({ playing: false }),
  togglePlay: () => setPianoSpec({ enabled: true, playing: !state.pianoEngine.playing }),
  reset: () => {
    stopAllPianoNotes();
    songBeat = 0;
    lastScheduledBeat = -0.001;
    const fit = computeErgonomicHeights();
    return setPianoSpec({
      cameraView: 'Pianist',
      posture: 'Seated',
      autoFitHeight: true,
      standHeight: fit.standHeight,
      benchHeight: fit.benchHeight,
      pianoDistance: 0.43,
      keyScale: 0.88,
      finish: 'StudioBlack',
      showStand: true,
      showBench: true,
      showMusicRest: true,
      showPedals: true,
      keyHighlight: true,
      playing: false,
      songId: 'FingerExercise',
      bpm: 108,
      audioEnabled: true,
      volume: 0.65,
      keyboardInput: true,
      baseOctave: 4
    });
  },
  triggerNote: triggerPianoNote,
  releaseNote: releasePianoNote,
  stopAll: () => stopAllPianoNotes(),
  focusCamera: (enabled) => focusPianoCamera(enabled, false),
  retargetCamera: retargetPianoCamera,
  syncUI: syncPianoDrawerUI,
  listOptions: () => ({
    options: PIANO_OPTIONS,
    songs: Object.entries(PIANO_SONGS).map(([id, s]) => ({ id, name: s.name, defaultBpm: s.defaultBpm })),
    ranges: {
      standHeight: [0.54, 1.12],
      benchHeight: [0.36, 0.62],
      pianoDistance: [0.32, 0.68],
      keyScale: [0.70, 1.15],
      bpm: [50, 180],
      volume: [0.0, 1.0]
    }
  })
};
