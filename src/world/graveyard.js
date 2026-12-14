import { LIGHT_PRESETS } from '../core/state.js';
import { scene, renderer } from '../core/scene.js';
import { worldAnimeMats, makeAnimeMat, inkShaderMat } from '../engine/toram-core.js';

// 5. STYLIZED CEL-SHADED DARK FANTASY GRAVEYARD SANCTUARY (DETAILED + TEXTURED + MIST)
// =========================================================================
export const ARENA_RADIUS = 24;
export const obstacles = [];
export const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4);

export function makeWorldCelMat(colorHex, opts) {
  const m = makeAnimeMat(colorHex, opts || {});
  worldAnimeMats.push(m);
  return m;
}

// Deterministic pseudo-random helper for crisp repeatable procedural textures
export function hash2(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// 5A. High-Resolution 1024x1024 Painterly Graveyard Ground Texture (Flagstones, Moss, Cracks, Runes)
export function makeArenaGroundTexture() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2, cy = S / 2;

  // Rich damp cursed earth base with subtle radial depth gradient
  const bgGrad = g.createRadialGradient(cx, cy, 40, cx, cy, S * 0.52);
  bgGrad.addColorStop(0, '#2a2d3c');
  bgGrad.addColorStop(0.45, '#202330');
  bgGrad.addColorStop(1, '#141620');
  g.fillStyle = bgGrad;
  g.fillRect(0, 0, S, S);

  // Painterly soil patches, weathered ash & muted dark moss
  for (let i = 0; i < 680; i++) {
    const x = hash2(i * 1.13) * S;
    const y = hash2(i * 2.37 + 9.1) * S;
    const r = 6 + hash2(i * 3.71) * 26;
    const pick = i % 5;
    if (pick === 0) g.fillStyle = 'rgba(18, 20, 29, 0.52)';
    else if (pick === 1) g.fillStyle = 'rgba(48, 53, 68, 0.30)';
    else if (pick === 2) g.fillStyle = 'rgba(38, 54, 48, 0.24)'; // subtle damp cemetery moss
    else if (pick === 3) g.fillStyle = 'rgba(64, 68, 86, 0.18)';
    else g.fillStyle = 'rgba(15, 16, 24, 0.42)';
    g.beginPath();
    g.ellipse(x, y, r, r * (0.65 + hash2(i * 4.9) * 0.5), hash2(i * 5.2) * Math.PI, 0, Math.PI * 2);
    g.fill();
  }

  // 4 Cardinal Weathered Flagstone Walkways radiating from central sanctuary
  const drawFlagstone = (x, y, w, h, ang, tone) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.fillStyle = '#151722';
    g.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
    const shade = Math.round(52 + tone * 20);
    g.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 16})`;
    g.fillRect(-w / 2, -h / 2, w, h);
    // Top-left bevel highlight & bottom-right shadow
    g.fillStyle = 'rgba(185, 195, 225, 0.14)';
    g.fillRect(-w / 2, -h / 2, w, 2.5);
    g.fillRect(-w / 2, -h / 2, 2.5, h);
    g.fillStyle = 'rgba(10, 12, 18, 0.34)';
    g.fillRect(-w / 2, h / 2 - 2.5, w, 2.5);
    // Hairline crack
    if (tone > 0.55) {
      g.strokeStyle = 'rgba(16, 18, 26, 0.65)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-w * 0.25, -h * 0.4);
      g.lineTo(w * 0.05, 0);
      g.lineTo(w * 0.28, h * 0.35);
      g.stroke();
    }
    g.restore();
  };

  for (let dir = 0; dir < 4; dir++) {
    const baseAng = dir * (Math.PI / 2);
    for (let row = 0; row < 11; row++) {
      const dist = 225 + row * 24;
      for (let col = -1; col <= 1; col++) {
        const seed = dir * 100 + row * 7 + col * 3;
        if (row > 7 && hash2(seed) > 0.58) continue; // fractured outer path
        const along = dist + (hash2(seed + 1) - 0.5) * 4;
        const perp = col * 24 + (hash2(seed + 2) - 0.5) * 5;
        const px = cx + Math.cos(baseAng) * along - Math.sin(baseAng) * perp;
        const py = cy + Math.sin(baseAng) * along + Math.cos(baseAng) * perp;
        drawFlagstone(px, py, 19 + hash2(seed + 3) * 4, 19 + hash2(seed + 4) * 4, baseAng + (hash2(seed + 5) - 0.5) * 0.14, hash2(seed + 6));
      }
    }
  }

  // Central Gothic Obsidian Sanctuary Stone Circle (individually shaded radial wedge blocks!)
  g.fillStyle = '#181a25';
  g.beginPath();
  g.arc(cx, cy, 232, 0, Math.PI * 2);
  g.fill();

  const rings = [
    { r0: 158, r1: 224, segs: 24 },
    { r0: 96, r1: 154, segs: 16 },
    { r0: 54, r1: 92, segs: 12 }
  ];
  rings.forEach((rg, rIdx) => {
    for (let s = 0; s < rg.segs; s++) {
      const a0 = (s / rg.segs) * Math.PI * 2 + 0.015;
      const a1 = ((s + 1) / rg.segs) * Math.PI * 2 - 0.015;
      const hVal = hash2(rIdx * 43 + s * 7.3);
      const base = Math.round(54 + hVal * 22);
      g.fillStyle = `rgb(${base}, ${base + 4}, ${base + 17})`;
      g.beginPath();
      g.arc(cx, cy, rg.r1, a0, a1);
      g.arc(cx, cy, rg.r0, a1, a0, true);
      g.closePath();
      g.fill();

      // Subtle inner stone bevel highlight
      g.strokeStyle = 'rgba(175, 188, 220, 0.13)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(cx, cy, rg.r1 - 2, a0 + 0.02, a1 - 0.02);
      g.stroke();

      // Occasional mossy seam on outer ring
      if (rIdx === 0 && hVal < 0.34) {
        const am = (a0 + a1) * 0.5;
        g.fillStyle = 'rgba(46, 72, 60, 0.42)';
        g.beginPath();
        g.arc(cx + Math.cos(am) * rg.r1, cy + Math.sin(am) * rg.r1, 8 + hVal * 12, 0, Math.PI * 2);
        g.fill();
      }
    }
  });

  // Inner altar disc
  g.fillStyle = '#363a4d';
  g.beginPath();
  g.arc(cx, cy, 50, 0, Math.PI * 2);
  g.fill();

  // Subtle glowing violet-indigo arcane compass sigil in center
  g.strokeStyle = 'rgba(167, 139, 250, 0.42)';
  g.lineWidth = 2.6;
  g.beginPath(); g.arc(cx, cy, 48, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(167, 139, 250, 0.24)';
  g.lineWidth = 1.6;
  g.beginPath(); g.arc(cx, cy, 62, 0, Math.PI * 2); g.stroke();
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(ang) * 18, cy + Math.sin(ang) * 18);
    g.lineTo(cx + Math.cos(ang) * 48, cy + Math.sin(ang) * 48);
    g.stroke();
  }

  // Fine surface pebbles & weathered stone grain across whole ground
  for (let i = 0; i < 1400; i++) {
    const px = hash2(i * 9.17 + 3.3) * S;
    const py = hash2(i * 4.61 + 7.9) * S;
    g.fillStyle = i % 3 === 0 ? 'rgba(195,205,225,0.09)' : 'rgba(10,12,18,0.22)';
    g.fillRect(px, py, 2.2, 2.2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = maxAniso;
  return tex;
}

// 5B. Procedural Gothic Ashlar Stone Texture (for pillars, arches, tombstones)
export function makeStoneTexture(baseColor, mortarColor, withMoss) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = mortarColor;
  g.fillRect(0, 0, S, S);

  const rows = 6, cols = 4;
  const bh = S / rows, bw = S / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * bw + off;
      const y = r * bh;
      const v = hash2(r * 19 + col * 7.1);
      g.fillStyle = baseColor;
      g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      // Per-block subtle tonal variation
      g.fillStyle = v > 0.5 ? `rgba(210,220,245,${(v - 0.5) * 0.16})` : `rgba(10,12,20,${(0.5 - v) * 0.24})`;
      g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      // Chiseled top highlight
      g.fillStyle = 'rgba(220,230,255,0.12)';
      g.fillRect(x + 2, y + 2, bw - 4, 2);
      // Micro crack
      if (v > 0.68) {
        g.strokeStyle = 'rgba(14,16,24,0.55)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(x + bw * 0.3, y + 3);
        g.lineTo(x + bw * 0.45, y + bh * 0.55);
        g.lineTo(x + bw * 0.38, y + bh - 3);
        g.stroke();
      }
    }
  }
  // Weathering speckles
  for (let i = 0; i < 320; i++) {
    g.fillStyle = i % 2 === 0 ? 'rgba(12,14,22,0.20)' : 'rgba(210,220,240,0.08)';
    g.fillRect(hash2(i * 3.1) * S, hash2(i * 6.7) * S, 2.5, 2.5);
  }
  if (withMoss) {
    for (let i = 0; i < 28; i++) {
      const mx = hash2(i * 8.3) * S;
      const my = S * (0.64 + hash2(i * 2.9) * 0.36);
      const mr = 8 + hash2(i * 5.4) * 18;
      g.fillStyle = 'rgba(48, 82, 66, 0.36)';
      g.beginPath();
      g.arc(mx, my, mr, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

// 5C. Procedural Gnarled Dead Bark Texture
export function makeBarkTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#2b2429';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 95; i++) {
    const x = hash2(i * 4.3) * S;
    const w = 2 + hash2(i * 2.1) * 5;
    g.fillStyle = i % 3 === 0 ? 'rgba(14,11,15,0.65)' : (i % 3 === 1 ? 'rgba(66,58,64,0.34)' : 'rgba(56,74,66,0.20)');
    g.fillRect(x, 0, w, S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// 5D. Soft Painterly Mist Puff Texture & Radial Glow Sprite Texture
export function makeMistTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  const puffs = [[64, 64, 56], [42, 68, 38], [86, 62, 40], [58, 46, 36], [70, 78, 34]];
  puffs.forEach(([x, y, r]) => {
    const gr = g.createRadialGradient(x, y, 2, x, y, r);
    gr.addColorStop(0, 'rgba(205, 218, 245, 0.34)');
    gr.addColorStop(0.55, 'rgba(170, 186, 224, 0.14)');
    gr.addColorStop(1, 'rgba(150, 165, 210, 0.0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

export function makeSoftGlowTexture(innerRgba, midRgba) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  gr.addColorStop(0, innerRgba);
  gr.addColorStop(0.42, midRgba);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

export const groundTex = makeArenaGroundTexture();
export const groundMat = makeWorldCelMat('#ffffff', { map: groundTex });
export const groundMesh = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS + 16, 64), groundMat);
groundMesh.rotation.x = -Math.PI / 2;
scene.add(groundMesh);

// Real-time Crisp Shadow Catcher (polygonOffset + 1.2cm lift prevents mobile Z-fighting flicker!)
export const shadowCatcherMat = new THREE.ShadowMaterial({
  color: 0x060711,
  opacity: 0.46,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1
});
export const shadowCatcherMesh = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS + 16, 64), shadowCatcherMat);
shadowCatcherMesh.rotation.x = -Math.PI / 2;
shadowCatcherMesh.position.y = 0.012;
shadowCatcherMesh.receiveShadow = true;
scene.add(shadowCatcherMesh);

// 100% TRUE 3D FORCED-PERSPECTIVE GOTHIC LANDSCAPE (Zero 2D Backdrop Cylinders!)
// Staggered 3D depth rings (r=28..96) create authentic volumetric parallax & vast world scale!
export const skyCloudGroup = new THREE.Group();
scene.add(skyCloudGroup);
(function buildPure3DOpticalDepthWorld() {
  // A. Real 3D Starfield (Points distributed across an upper hemisphere dome r=115..135)
  const starCount = 260;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = hash2(i * 11.3) * Math.PI * 2;
    const phi = 0.14 + hash2(i * 7.9) * 1.15;
    const rad = 118 + hash2(i * 3.1) * 18;
    starPositions[i * 3] = Math.cos(theta) * Math.cos(phi) * rad;
    starPositions[i * 3 + 1] = Math.sin(phi) * rad + 6;
    starPositions[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * rad;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xe2ecff, size: 0.95, transparent: true, opacity: 0.72, fog: false, depthWrite: false });
  scene.add(new THREE.Points(starGeo, starMat));

  // B. Real 3D Volumetric Moonlit Cloud Clusters -> 1 Single InstancedMesh (1 draw call instead of 48!)
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0x262e4d, transparent: true, opacity: 0.34, fog: false, depthWrite: false });
  const cloudGeo = new THREE.DodecahedronGeometry(1, 0);
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, 16 * 3);
  const _instDummy = new THREE.Object3D();
  let cIdx = 0;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2 + hash2(i * 5.2) * 0.3;
    const rad = 58 + hash2(i * 3.7) * 26;
    const cy = 22 + hash2(i * 6.1) * 14;
    const bx = Math.cos(ang) * rad, bz = Math.sin(ang) * rad;
    for (let p = 0; p < 3; p++) {
      const off = (p - 1) * 4.2;
      _instDummy.position.set(bx - Math.sin(ang) * off, cy + (p % 2) * 1.1, bz + Math.cos(ang) * off);
      _instDummy.rotation.set(0, -ang + Math.PI * 0.5, 0);
      _instDummy.scale.set(5.5 + hash2(i * 2 + p) * 4.5, 1.4 + hash2(i + p * 3) * 1.0, 3.2 + hash2(i * 4 + p) * 2.5);
      _instDummy.updateMatrix();
      cloudInst.setMatrixAt(cIdx++, _instDummy.matrix);
    }
  }
  cloudInst.instanceMatrix.needsUpdate = true;
  skyCloudGroup.add(cloudInst);

  // Shared fog-reacting 3D materials (exponential fog naturally creates atmospheric depth by real distance!)
  const mtnFarMat = new THREE.MeshLambertMaterial({ color: 0x242a44, flatShading: true, fog: true });
  const mtnMidMat = new THREE.MeshLambertMaterial({ color: 0x1c2137, flatShading: true, fog: true });
  const citadelMat = new THREE.MeshLambertMaterial({ color: 0x272d47, flatShading: true, fog: true });
  const citadelRoofMat = new THREE.MeshLambertMaterial({ color: 0x171a2d, flatShading: true, fog: true });
  const ruin3DMat = new THREE.MeshLambertMaterial({ color: 0x23273b, flatShading: true, fog: true });
  const farPineMat = new THREE.MeshLambertMaterial({ color: 0x161d26, flatShading: true, fog: true });
  const amberWinMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.78, fog: true });
  const violetWinMat = new THREE.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.65, fog: true });

  // C. 3D RING 3 (r=76..98): Colossal 3D Faceted Mountain Range -> 2 InstancedMeshes (2 draw calls instead of 34!)
  const mtnGeo = new THREE.ConeGeometry(1, 1, 5);
  const mtnFarInst = new THREE.InstancedMesh(mtnGeo, mtnFarMat, 17);
  const mtnMidInst = new THREE.InstancedMesh(mtnGeo, mtnMidMat, 17);
  let mfIdx = 0, mmIdx = 0;
  for (let i = 0; i < 34; i++) {
    const ang = (i / 34) * Math.PI * 2 + (hash2(i * 3.1) - 0.5) * 0.12;
    const rad = 76 + hash2(i * 6.7) * 22;
    const h = 22 + hash2(i * 4.3) * 32;
    const w = 14 + hash2(i * 2.9) * 16;
    _instDummy.position.set(Math.cos(ang) * rad, h * 0.44 - 2.0, Math.sin(ang) * rad);
    _instDummy.rotation.set(0, hash2(i * 9.4) * Math.PI * 2, 0);
    _instDummy.scale.set(w, h, w * (0.75 + hash2(i * 8.1) * 0.45));
    _instDummy.updateMatrix();
    if (i % 2 === 0) mtnFarInst.setMatrixAt(mfIdx++, _instDummy.matrix);
    else mtnMidInst.setMatrixAt(mmIdx++, _instDummy.matrix);
  }
  mtnFarInst.instanceMatrix.needsUpdate = true;
  mtnMidInst.instanceMatrix.needsUpdate = true;
  scene.add(mtnFarInst);
  scene.add(mtnMidInst);

  // D. 3D RING 2 (r=52..68): 4 Colossal 3D Forced-Perspective Gothic Cathedrals & Ruined Viaduct Bridges!
  const build3DCathedral = (ang, rad, scale) => {
    const grp = new THREE.Group();
    // Rocky cliff plateau base
    const cliff = new THREE.Mesh(new THREE.CylinderGeometry(7.5 * scale, 11.5 * scale, 7.5 * scale, 7), mtnMidMat);
    cliff.position.y = 3.2 * scale;
    grp.add(cliff);
    const y0 = 6.8 * scale;

    // Main cathedral nave
    const nave = new THREE.Mesh(new THREE.BoxGeometry(10.5 * scale, 7.5 * scale, 5.2 * scale), citadelMat);
    nave.position.y = y0 + 3.75 * scale;
    grp.add(nave);
    const naveRoof = new THREE.Mesh(new THREE.ConeGeometry(7.4 * scale, 4.6 * scale, 4), citadelRoofMat);
    naveRoof.position.y = y0 + 9.6 * scale;
    naveRoof.rotation.y = Math.PI * 0.25;
    naveRoof.scale.set(1.05, 1.0, 0.55);
    grp.add(naveRoof);

    // Tall central spire + twin flanking bell towers + outer buttress turrets
    const towers = [
      { x: 0, z: 0, w: 3.1, h: 16.5, rH: 8.5, win: violetWinMat },
      { x: -4.4, z: 0.6, w: 2.3, h: 11.5, rH: 5.5, win: amberWinMat },
      { x: 4.4, z: 0.6, w: 2.3, h: 11.0, rH: 5.2, win: amberWinMat },
      { x: -7.6, z: -0.4, w: 1.6, h: 7.5, rH: 3.8, win: amberWinMat },
      { x: 7.6, z: -0.4, w: 1.6, h: 8.0, rH: 4.0, win: amberWinMat }
    ];
    towers.forEach((tw) => {
      const body = new THREE.Mesh(new THREE.BoxGeometry(tw.w * scale, tw.h * scale, tw.w * scale), citadelMat);
      body.position.set(tw.x * scale, y0 + tw.h * 0.5 * scale, tw.z * scale);
      grp.add(body);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(tw.w * 0.78 * scale, tw.rH * scale, 4), citadelRoofMat);
      spire.position.set(tw.x * scale, y0 + (tw.h + tw.rH * 0.5) * scale, tw.z * scale);
      spire.rotation.y = Math.PI * 0.25;
      grp.add(spire);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.48 * scale, 1.6 * scale), tw.win);
      win.position.set(tw.x * scale, y0 + tw.h * 0.68 * scale, (tw.z + tw.w * 0.52) * scale);
      grp.add(win);
    });

    // Glowing rose window on front facade
    const rose = new THREE.Mesh(new THREE.CircleGeometry(1.15 * scale, 12), violetWinMat);
    rose.position.set(0, y0 + 5.2 * scale, 2.66 * scale);
    grp.add(rose);

    grp.position.set(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);
    grp.lookAt(0, 0, 0);
    scene.add(grp);
  };

  build3DCathedral(-Math.PI * 0.5, 58, 1.18); // Grand Northern Cathedral behind the Gothic Gate!
  build3DCathedral(Math.PI * 0.18, 64, 0.92);
  build3DCathedral(Math.PI * 0.84, 62, 0.98);
  build3DCathedral(-Math.PI * 0.14, 66, 0.85);

  // 3D Ruined Stone Aqueduct Viaducts spanning between distant hills
  const build3DAqueduct = (ang, rad) => {
    const aq = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.BoxGeometry(22, 1.1, 1.6), ruin3DMat);
    beam.position.y = 8.4;
    aq.add(beam);
    for (let p = -3; p <= 3; p++) {
      if (p === 1) continue; // broken span
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.25, 8.6, 1.5), ruin3DMat);
      pier.position.set(p * 3.3, 4.3, 0);
      aq.add(pier);
    }
    aq.position.set(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);
    aq.lookAt(0, 0, 0);
    scene.add(aq);
  };
  build3DAqueduct(-Math.PI * 0.78, 52);
  build3DAqueduct(Math.PI * 0.52, 54);

  // E. 3D RING 1 (r=27..44): Mid-Far 3D Ruined Watchtowers, Crypt Arches, Obelisks & Dense Outer Forest!
  for (let i = 0; i < 36; i++) {
    const ang = (i / 36) * Math.PI * 2 + hash2(i * 4.1) * 0.12;
    const r = 27.0 + hash2(i * 7.7) * 16.5;
    const px = Math.cos(ang) * r;
    const pz = Math.sin(ang) * r;
    const prop = new THREE.Group();
    if (i % 6 === 0) {
      // 3D Ruined Watchtower with lit amber slit window
      const th = 7.8 + hash2(i * 3.3) * 5.8;
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.3, th, 2.3), ruin3DMat);
      body.position.y = th * 0.5;
      prop.add(body);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.85, 3.8, 4), citadelRoofMat);
      roof.position.y = th + 1.9;
      roof.rotation.y = Math.PI * 0.25;
      prop.add(roof);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.95), amberWinMat);
      win.position.set(0, th * 0.72, 1.17);
      prop.add(win);
    } else if (i % 6 === 3) {
      // 3D Crumbling Gothic Crypt Archway
      const ah = 4.4 + hash2(i * 5.9) * 2.2;
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.9, ah, 0.9), ruin3DMat);
      pL.position.set(-1.6, ah * 0.5, 0);
      prop.add(pL);
      const pR = new THREE.Mesh(new THREE.BoxGeometry(0.9, ah * 0.86, 0.9), ruin3DMat);
      pR.position.set(1.6, ah * 0.43, 0);
      prop.add(pR);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.58, 1.0), ruin3DMat);
      lintel.position.set(0, ah + 0.12, 0);
      lintel.rotation.z = -0.07;
      prop.add(lintel);
    } else {
      // Multi-tiered 3D Silhouette Dark Pine / Deadwood Cluster
      const th = 5.2 + hash2(i * 2.8) * 4.8;
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.45, th * 0.65, 5), farPineMat);
      c1.position.y = th * 0.32;
      prop.add(c1);
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.05, th * 0.55, 5), farPineMat);
      c2.position.y = th * 0.66;
      prop.add(c2);
      const sub = new THREE.Mesh(new THREE.ConeGeometry(0.95, th * 0.68, 5), farPineMat);
      sub.position.set(1.25, th * 0.34, 0.55);
      prop.add(sub);
    }
    prop.position.set(px, 0, pz);
    prop.lookAt(0, 0, 0);
    scene.add(prop);
  }
})();

// Pale Cursed Harvest Moon in the Dark Fantasy Sky
export const moonMat = new THREE.MeshBasicMaterial({ color: LIGHT_PRESETS[0].moonColor, fog: false });
export const moonMesh = new THREE.Mesh(new THREE.CircleGeometry(4.8, 32), moonMat);
moonMesh.position.set(22, 26, -42);
moonMesh.lookAt(0, 2, 0);
scene.add(moonMesh);

export const moonHaloMat = new THREE.MeshBasicMaterial({
  map: makeSoftGlowTexture('rgba(226,232,240,0.42)', 'rgba(165,180,252,0.14)'),
  color: LIGHT_PRESETS[0].moonColor, transparent: true, opacity: 0.45, fog: false, depthWrite: false, blending: THREE.AdditiveBlending
});
export const moonHalo = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), moonHaloMat);
moonHalo.position.set(22.2, 26.2, -42.5);
moonHalo.lookAt(0, 2, 0);
scene.add(moonHalo);

// Textured Cel-Shaded World Materials
export const stoneTex = makeStoneTexture('#585d70', '#242736', true);
stoneTex.repeat.set(1.5, 2.2);
export const darkStoneTex = makeStoneTexture('#363949', '#171924', false);
darkStoneTex.repeat.set(1.2, 1.2);
export const graveTex = makeStoneTexture('#62677a', '#292c3b', true);
export const barkTex = makeBarkTexture();
barkTex.repeat.set(1.2, 2.4);

export const stoneMat = makeWorldCelMat('#ffffff', { map: stoneTex });
const darkStoneMat = makeWorldCelMat('#ffffff', { map: darkStoneTex });
const ironMat = makeWorldCelMat('#232633');
const deadBarkMat = makeWorldCelMat('#ffffff', { map: barkTex });
const graveStoneMat = makeWorldCelMat('#ffffff', { map: graveTex });
const mossRockMat = makeWorldCelMat('#364446');
const darkGrassMat = makeWorldCelMat('#243330');

const soulGlowTex = makeSoftGlowTexture('rgba(165,180,252,0.85)', 'rgba(99,102,241,0.28)');
const warmGlowTex = makeSoftGlowTexture('rgba(253,224,132,0.85)', 'rgba(245,158,11,0.24)');
export const soulFlames = [];

// Gothic Ruin Pillars + Textured Fluted Shafts + Flickering Spectral Soul Braziers
const pillarPositions = [
  [8.5, -8.5], [-8.5, -8.5], [8.5, 8.5], [-8.5, 8.5],
  [14.5, 0], [-14.5, 0], [0, -14.5], [0, 14.5]
];
pillarPositions.forEach(([px, pz], idx) => {
  const g = new THREE.Group();
  const isTall = idx % 2 === 0;
  const h = isTall ? 3.95 : 2.35;

  // Stepped carved plinth
  const baseLow = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.26, 1.66), darkStoneMat);
  baseLow.position.y = 0.13;
  baseLow.castShadow = true; baseLow.receiveShadow = true;
  g.add(baseLow);
  const baseTop = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.24, 1.32), darkStoneMat);
  baseTop.position.y = 0.38;
  baseTop.castShadow = true; baseTop.receiveShadow = true;
  g.add(baseTop);

  // Textured octagonal gothic shaft
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, h, 8), stoneMat);
  col.position.y = 0.50 + h * 0.5;
  col.castShadow = true; col.receiveShadow = true;
  const colOut = new THREE.Mesh(col.geometry, inkShaderMat);
  colOut.userData.isOutline = true;
  col.add(colOut);
  g.add(col);

  // Mid-shaft iron band
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.50, 0.14, 8), ironMat);
  band.position.y = 0.50 + h * 0.48;
  g.add(band);

  if (isTall) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.32, 1.42), darkStoneMat);
    cap.position.y = 0.50 + h + 0.16;
    cap.castShadow = true; cap.receiveShadow = true;
    g.add(cap);
    // Iron Soul Brazier atop tall gothic pillars
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.24, 0.34, 8), ironMat);
    bowl.position.y = 0.50 + h + 0.48;
    g.add(bowl);
    const flameMat = new THREE.MeshBasicMaterial({ color: idx % 4 === 0 ? 0x818cf8 : 0x38bdf8, transparent: true, opacity: 0.92 });
    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), flameMat);
    flame.position.y = 0.50 + h + 0.80;
    flame.scale.set(0.78, 1.55, 0.78);
    g.add(flame);
    // Soft additive glow sprite around brazier flame
    const haloSp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: soulGlowTex, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    haloSp.position.y = flame.position.y + 0.08;
    haloSp.scale.set(2.4, 2.4, 1);
    g.add(haloSp);
    soulFlames.push({ mesh: flame, halo: haloSp, baseY: flame.position.y, phase: idx * 1.3 });
    // Add 2 subtle atmospheric point lights on inner diagonal braziers for real-time bounce
    if (idx === 0 || idx === 2) {
      const pt = new THREE.PointLight(0x818cf8, 0.85, 13, 1.8);
      pt.position.y = flame.position.y + 0.2;
      g.add(pt);
    }
  } else {
    // Broken jagged stone slab & fallen rubble chunk on shorter ruined pillars
    const shard = new THREE.Mesh(new THREE.DodecahedronGeometry(0.48, 0), darkStoneMat);
    shard.position.set(0.08, 0.50 + h + 0.12, -0.06);
    shard.scale.set(1.1, 0.65, 0.9);
    shard.rotation.set(0.3, idx, 0.4);
    g.add(shard);
    const rubble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 0), stoneMat);
    rubble.position.set(1.05, 0.16, 0.55);
    rubble.scale.set(1.3, 0.55, 0.9);
    rubble.rotation.set(0.2, idx * 1.4, 0.5);
    g.add(rubble);
  }
  g.position.set(px, 0, pz);
  scene.add(g);
  obstacles.push({ x: px, z: pz, r: 0.88 });
});

// 4 Gothic Iron Lantern Posts flanking the inner sanctuary (warm candlelight contrast!)
const lanternCoords = [[5.8, -5.8], [-5.8, -5.8], [5.8, 5.8], [-5.8, 5.8]];
lanternCoords.forEach(([lx, lz], idx) => {
  const lp = new THREE.Group();
  const postBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.30, 0.36, 6), darkStoneMat);
  postBase.position.y = 0.18;
  postBase.castShadow = true;
  lp.add(postBase);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.55, 6), ironMat);
  pole.position.y = 1.50;
  pole.castShadow = true;
  lp.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.06), ironMat);
  arm.position.set(0.24, 2.66, 0);
  lp.add(arm);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.18, 4), ironMat);
  cap.position.set(0.46, 2.48, 0);
  lp.add(cap);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.18), new THREE.MeshBasicMaterial({ color: 0xfde68a }));
  glass.position.set(0.46, 2.28, 0);
  lp.add(glass);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: warmGlowTex, transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  glow.position.set(0.46, 2.28, 0);
  glow.scale.set(1.85, 1.85, 1);
  lp.add(glow);
  soulFlames.push({ mesh: glass, halo: glow, baseY: 2.28, phase: idx * 2.1 + 0.7, isLantern: true });
  lp.position.set(lx, 0, lz);
  lp.rotation.y = Math.atan2(-lx, -lz);
  scene.add(lp);
  obstacles.push({ x: lx, z: lz, r: 0.36 });
});

// Grand Ruined Gothic Cemetery Gate Archway at North Perimeter (z = -16.2)
(function buildGothicNorthGate() {
  const gate = new THREE.Group();
  [-2.8, 2.8].forEach((gx) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(1.15, 4.4, 1.15), stoneMat);
    post.position.set(gx, 2.2, 0);
    post.castShadow = true; post.receiveShadow = true;
    const pOut = new THREE.Mesh(post.geometry, inkShaderMat);
    pOut.userData.isOutline = true;
    post.add(pOut);
    gate.add(post);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.32, 1.38), darkStoneMat);
    cap.position.set(gx, 4.56, 0);
    gate.add(cap);
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.78, 4), darkStoneMat);
    finial.position.set(gx, 5.10, 0);
    gate.add(finial);
  });
  // Pointed gothic arch beam
  const archL = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.44, 0.68), darkStoneMat);
  archL.position.set(-1.35, 4.78, 0);
  archL.rotation.z = 0.34;
  gate.add(archL);
  const archR = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.44, 0.68), darkStoneMat);
  archR.position.set(1.35, 4.78, 0);
  archR.rotation.z = -0.34;
  gate.add(archR);
  // Hanging wrought-iron spikes under arch
  for (let s = -4; s <= 4; s++) {
    if (s === 0 || s === 1) continue; // broken gap for ruin storytelling
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 5), ironMat);
    bar.position.set(s * 0.46, 4.15 - Math.abs(s) * 0.08, 0);
    gate.add(bar);
  }
  gate.position.set(0, 0, -16.2);
  scene.add(gate);
})();

// Wrought-Iron Cemetery Perimeter Fence -> 3 InstancedMeshes (3 draw calls instead of 192!)
(function buildPerimeterFence() {
  const segCount = 24;
  const rad = 16.5;
  const validSegs = [];
  for (let i = 0; i < segCount; i++) {
    const ang = (i / segCount) * Math.PI * 2;
    const modAng = ((ang % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
    if (modAng < 0.22 || modAng > Math.PI / 2 - 0.22) continue;
    validSegs.push(ang);
  }
  const n = validSegs.length;
  const railInst = new THREE.InstancedMesh(new THREE.BoxGeometry(3.6, 0.08, 0.08), ironMat, n * 2);
  const pikeInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.03, 1.85, 4), ironMat, n * 9);
  const postInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 1.95, 0.46), darkStoneMat, n);
  const dObj = new THREE.Object3D();
  let rI = 0, pI = 0, stI = 0;
  validSegs.forEach((ang) => {
    const fx = Math.cos(ang) * rad, fz = Math.sin(ang) * rad;
    const ry = -ang + Math.PI / 2;
    const cosY = Math.cos(ry), sinY = Math.sin(ry);
    // Top & bottom iron rails
    [1.65, 0.38].forEach((y) => {
      dObj.position.set(fx, y, fz);
      dObj.rotation.set(0, ry, 0);
      dObj.scale.set(1, 1, 1);
      dObj.updateMatrix();
      railInst.setMatrixAt(rI++, dObj.matrix);
    });
    // 9 iron pikes
    for (let p = -4; p <= 4; p++) {
      const lx = p * 0.40;
      dObj.position.set(fx + lx * cosY, 0.98, fz - lx * sinY);
      dObj.rotation.set(0, ry, 0);
      dObj.scale.set(1, 1, 1);
      dObj.updateMatrix();
      pikeInst.setMatrixAt(pI++, dObj.matrix);
    }
    // Stone post
    dObj.position.set(fx - 1.82 * cosY, 0.97, fz + 1.82 * sinY);
    dObj.rotation.set(0, ry, 0);
    dObj.scale.set(1, 1, 1);
    dObj.updateMatrix();
    postInst.setMatrixAt(stI++, dObj.matrix);
  });
  railInst.instanceMatrix.needsUpdate = true;
  pikeInst.instanceMatrix.needsUpdate = true;
  postInst.instanceMatrix.needsUpdate = true;
  scene.add(railInst);
  scene.add(pikeInst);
  scene.add(postInst);
})();

// Gnarled Dead Trees (with textured bark + exposed surface roots) & Weathered Mossy Tombstones
for (let i = 0; i < 18; i++) {
  const ang = (i / 18) * Math.PI * 2 + 0.12;
  const dist = 18.2 + (i % 3) * 2.1;
  const tx = Math.cos(ang) * dist;
  const tz = Math.sin(ang) * dist;
  const tree = new THREE.Group();

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.38, 2.85, 7), deadBarkMat);
  trunk.position.y = 1.42;
  trunk.rotation.z = (i % 2 === 0 ? 0.08 : -0.09);
  trunk.castShadow = false; trunk.receiveShadow = false;
  const tOut = new THREE.Mesh(trunk.geometry, inkShaderMat);
  tOut.userData.isOutline = true;
  trunk.add(tOut);
  tree.add(trunk);

  // Spreading surface roots gripping the graveyard soil
  for (let r = 0; r < 3; r++) {
    const ra = (r / 3) * Math.PI * 2 + i * 0.5;
    const root = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.15, 1.05, 5), deadBarkMat);
    root.position.set(Math.cos(ra) * 0.42, 0.18, Math.sin(ra) * 0.42);
    root.rotation.set(Math.sin(ra) * 1.1, 0, -Math.cos(ra) * 1.1);
    tree.add(root);
  }

  // Angular gnarled dead branches
  const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.14, 1.75, 5), deadBarkMat);
  b1.position.set(0.54, 2.75, 0.12);
  b1.rotation.set(0.15, 0, -0.68);
  tree.add(b1);

  const b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.12, 1.55, 5), deadBarkMat);
  b2.position.set(-0.50, 3.05, -0.18);
  b2.rotation.set(-0.22, 0.2, 0.72);
  tree.add(b2);

  const b3 = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.09, 1.25, 5), deadBarkMat);
  b3.position.set(0.12, 3.45, 0.44);
  b3.rotation.set(0.62, 0.1, -0.18);
  tree.add(b3);

  tree.position.set(tx, 0, tz);
  tree.rotation.y = ang;
  scene.add(tree);
  obstacles.push({ x: tx, z: tz, r: 0.62 });

  // Tilted Textured Tombstone / Crypt Cross next to alternating dead trees
  if (i % 2 === 0) {
    const gAng = ang + 0.16;
    const gDist = 13.8 + (i % 4) * 0.95;
    const gx = Math.cos(gAng) * gDist;
    const gz = Math.sin(gAng) * gDist;
    const grave = new THREE.Group();
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.18, 0.36), darkStoneMat);
    plinth.position.y = 0.09;
    grave.add(plinth);
    if (i % 4 === 0) {
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.28, 0.14), graveStoneMat);
      vBar.position.y = 0.72;
      vBar.castShadow = true;
      const vOut = new THREE.Mesh(vBar.geometry, inkShaderMat);
      vOut.userData.isOutline = true;
      vBar.add(vOut);
      grave.add(vBar);
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.16, 0.14), graveStoneMat);
      hBar.position.y = 0.98;
      grave.add(hBar);
    } else {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.02, 0.18), graveStoneMat);
      slab.position.y = 0.60;
      slab.castShadow = true;
      const sOut = new THREE.Mesh(slab.geometry, inkShaderMat);
      sOut.userData.isOutline = true;
      slab.add(sOut);
      grave.add(slab);
    }
    grave.position.set(gx, 0, gz);
    grave.rotation.set((i % 3 - 1) * 0.08, gAng + Math.PI, (i % 2 === 0 ? 0.09 : -0.08));
    scene.add(grave);
  }
}

// Organic Ground Detail: Mossy Rocks & Wild Grass Tufts -> 2 InstancedMeshes (2 draw calls instead of ~98!)
(function buildGroundDetailsInstanced() {
  const tuftGeo = new THREE.ConeGeometry(0.08, 0.34, 4);
  const rockGeo = new THREE.DodecahedronGeometry(0.24, 0);
  const rockInst = new THREE.InstancedMesh(rockGeo, mossRockMat, 14);
  const grassInst = new THREE.InstancedMesh(tuftGeo, darkGrassMat, 28 * 3);
  const dObj = new THREE.Object3D();
  let rkI = 0, grI = 0;
  for (let i = 0; i < 42; i++) {
    const a = hash2(i * 5.7) * Math.PI * 2;
    const r = 6.2 + hash2(i * 8.9) * 11.2;
    const gx = Math.cos(a) * r;
    const gz = Math.sin(a) * r;
    if (i % 3 === 0) {
      dObj.position.set(gx, 0.08, gz);
      dObj.rotation.set(0.2, hash2(i * 6.2) * 6, 0.3);
      dObj.scale.set(0.9 + hash2(i * 2.1) * 1.1, 0.45 + hash2(i * 3.3) * 0.4, 0.8 + hash2(i * 4.5) * 0.9);
      dObj.updateMatrix();
      rockInst.setMatrixAt(rkI++, dObj.matrix);
    } else {
      for (let b = 0; b < 3; b++) {
        dObj.position.set(gx + (b - 1) * 0.08, 0.15, gz + (b % 2) * 0.06);
        dObj.rotation.set((b - 1) * 0.18, b * 1.1, (b - 1) * 0.24);
        dObj.scale.set(1, 1, 1);
        dObj.updateMatrix();
        grassInst.setMatrixAt(grI++, dObj.matrix);
      }
    }
  }
  rockInst.instanceMatrix.needsUpdate = true;
  grassInst.instanceMatrix.needsUpdate = true;
  scene.add(rockInst);
  scene.add(grassInst);
})();

// Subtle Drifting Low-Lying Ground Mist Ribbons ("มีหมอกเล็กๆน้อยๆ" — light, atmospheric, non-obscuring!)
export const groundMistLayers = [];
const mistTex = makeMistTexture();
const mistGeo = new THREE.PlaneGeometry(1, 1);
for (let i = 0; i < 22; i++) {
  const mMat = new THREE.MeshBasicMaterial({
    map: mistTex,
    color: i % 3 === 0 ? 0xa5b4fc : 0xcbd5e1,
    transparent: true,
    opacity: 0.14 + (i % 4) * 0.028,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const mMesh = new THREE.Mesh(mistGeo, mMat);
  const ang = (i / 22) * Math.PI * 2 + hash2(i * 3.3) * 0.4;
  const rad = 5.0 + hash2(i * 7.1) * 13.5;
  const sz = 4.6 + hash2(i * 4.9) * 4.8;
  mMesh.scale.set(sz, sz * 0.72, 1);
  mMesh.rotation.x = -Math.PI / 2;
  mMesh.rotation.z = hash2(i * 9.2) * Math.PI * 2;
  mMesh.position.set(Math.cos(ang) * rad, 0.16 + (i % 5) * 0.16, Math.sin(ang) * rad);
  scene.add(mMesh);
  groundMistLayers.push({
    mesh: mMesh,
    mat: mMat,
    baseOpacity: mMat.opacity,
    baseX: mMesh.position.x,
    baseZ: mMesh.position.z,
    driftSpd: 0.22 + hash2(i * 2.7) * 0.26,
    phase: hash2(i * 11.4) * Math.PI * 2
  });
}

// Drifting Dark Fantasy Ash & Soul-Ember Motes -> Single GPU Points Batch (1 draw call instead of 40!)
export const ashCount = 40;
const ashPositions = new Float32Array(ashCount * 3);
const ashColors = new Float32Array(ashCount * 3);
export const ashMeta = [];
const _ashPalette = [new THREE.Color(0xa5b4fc), new THREE.Color(0xfde68a), new THREE.Color(0xf43f5e)];
for (let i = 0; i < ashCount; i++) {
  const rad = 2.2 + Math.random() * 17;
  const a = Math.random() * Math.PI * 2;
  ashPositions[i * 3] = Math.cos(a) * rad;
  ashPositions[i * 3 + 1] = 0.35 + Math.random() * 4.4;
  ashPositions[i * 3 + 2] = Math.sin(a) * rad;
  const col = _ashPalette[i % 3];
  ashColors[i * 3] = col.r; ashColors[i * 3 + 1] = col.g; ashColors[i * 3 + 2] = col.b;
  ashMeta.push({ spd: 0.22 + Math.random() * 0.35, phase: Math.random() * 10 });
}
export const ashPtsGeo = new THREE.BufferGeometry();
ashPtsGeo.setAttribute('position', new THREE.BufferAttribute(ashPositions, 3));
ashPtsGeo.setAttribute('color', new THREE.BufferAttribute(ashColors, 3));
const ashPoints = new THREE.Points(ashPtsGeo, new THREE.PointsMaterial({
  size: 0.14, vertexColors: true, transparent: true, opacity: 0.65, depthWrite: false
}));
scene.add(ashPoints);


export function resolveObstacles(pos, rad) {
  const dCenter = Math.hypot(pos.x, pos.z);
  if (dCenter > ARENA_RADIUS - rad) {
    const s = (ARENA_RADIUS - rad) / dCenter;
    pos.x *= s;
    pos.z *= s;
  }
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    const dx = pos.x - o.x;
    const dz = pos.z - o.z;
    const minDist = rad + o.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < minDist * minDist && d2 > 0.00001) {
      const d = Math.sqrt(d2);
      const push = (minDist - d) / d;
      pos.x += dx * push;
      pos.z += dz * push;
    }
  }
}
