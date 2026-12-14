import { charRefs } from '../core/state.js';
import { Biometrics, state, charRoot, makeClayMat, makeAnimeMat, addPart, createR16OutfitTextures, hairKinState } from './toram-core.js';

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
export function evalRobloxHeadSurface(theta, phi, rx, ry, rz, e1 = 0.42, e2 = 0.62) {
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

export function evalEyeSocketIndent(x, y, z, eyeSockets) {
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

export function createRobloxHeadGeo(w, h, d, segU = 48, segV = 36, eyeSockets = null) {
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

export function createCurvedFacePatchGeo(w, h, d, thetaMin, thetaMax, phiMin, phiMax, offset = 0.0025, segU = 18, segV = 14, pivotY = 0) {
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

export function evalRobloxHeadAtXY(x, y, rx, ry, rz, e1 = 0.42, e2 = 0.62, eyeSockets = null) {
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

export function createCurvedXYPatchGeo(w, h, d, xMin, xMax, yMin, yMax, offset = 0.0022, segU = 20, segV = 16, pivotY = 0, eyeSockets = null) {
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
export function createFloatingAnimeBrowGeo(sgn, width, thickness, arch = 0.006, tilt = 0, segs = 14) {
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
export function createCrispAnimeEyeTexture({ irisHex = '#10b981', eyeStyle = 'Anime', pupilScale = 1.0, isLeft = false }) {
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
export function createRobloxEyeTexture({ irisHex = '#7bb8e8', eyeStyle = 'Roblox', pupilScale = 1.0, isLeft = false }) {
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
export function createRobloxFaceBaseTexture({ browStyle = 'Arched', mouthStyle = 'Blep', mouthScale = 1.0, blushStyle = 'Soft', expression = 'Neutral', eyeSpacing = 1.0, eyeY = 0.0 }) {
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
    charRefs.faceMeshRef = null;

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
          charRefs.r16EyeGroups.push(eyeUnit);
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
      charRefs.r16EyeGroups.push(eyeUnit);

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

      charRefs.r16BrowGroups.push({ grp: browGrp, baseY: browGrp.position.y, sgn });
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
      charRefs.r16HairSprings.push(Object.assign({ grp, rx: 0, rz: 0, vx: 0, vz: 0 }, cfg));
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
    charRefs.faceMeshRef = null;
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

    // Crisp 3D Leather Wristband / Bracer detail in dressed mode
    if (!isBare) {
      addPart(elbow, createTaperedBlockGeo(armW * 0.79, armD * 0.81, armW * 0.82, armD * 0.84, 0.024, 0.006, 0.003), clothLeatherMat, [0, -lowerArmLen + 0.020, 0], [0, 0, 0], true, `Cloth_Wristband_${label}`);
    }

    const hand = new THREE.Group();
    hand.name = `Rig_Hand_${label}`;
    hand.position.set(0, -lowerArmLen, 0);
    elbow.add(hand);

    addJointPlug(hand, armW * 0.32, armW * 0.26, armD * 0.33, bodyMatEnd, [0, 0, 0], `WristJoint_${label}`);
    const hBlockH = Math.max(0.048, handLen * 0.92) + overlap * 0.55;
    addPart(hand, createTaperedBlockGeo(armW * 0.72, armD * 0.76, armW * 0.74, armD * 0.78, hBlockH, 0.006, 0.004), bodyMatEnd, [0, -(hBlockH - overlap * 0.55) * 0.5, 0], [0, 0, 0], true, `Body_Hand_${label}`);

    return { arm, elbow, hand };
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
    lFoot: lLegRig.foot, rFoot: rLegRig.foot
  };
}


charRefs.boneRigRef = {};


// Secondary Spring-Damper Kinematic Hair Physics driven by Rig_Head linear/angular motion + gravity
const _hkPos = new THREE.Vector3();
const _hkQuat = new THREE.Quaternion();
const _hkInvQuat = new THREE.Quaternion();
const _hkVelWorld = new THREE.Vector3();
const _hkVelLocal = new THREE.Vector3();
const _hkGravLocal = new THREE.Vector3();
const _hkDeltaQuat = new THREE.Quaternion();
const _hkDeltaEuler = new THREE.Euler(0, 0, 0, 'YXZ');

export function updateHairKinematics(t) {
  if (!charRefs.r16HairSprings.length || !charRefs.boneRigRef || !charRefs.boneRigRef.head) return;
  const dt = hairKinState.initialized ? Math.min(0.045, Math.max(0.004, t - hairKinState.prevTime)) : 0.016;
  hairKinState.prevTime = t;

  const isFrozen = (state.pose === 'A-Pose' || state.pose === 'T-Pose' || state.pose === 'Static') && !state.ikMode;
  charRoot.updateMatrixWorld(true);
  charRefs.boneRigRef.head.getWorldPosition(_hkPos);
  charRefs.boneRigRef.head.getWorldQuaternion(_hkQuat);

  if (!hairKinState.initialized) {
    hairKinState.prevHeadPos.copy(_hkPos);
    hairKinState.prevHeadQuat.copy(_hkQuat);
    hairKinState.initialized = true;
    return;
  }

  // Linear & angular head velocity in head-local coordinates
  _hkVelWorld.subVectors(_hkPos, hairKinState.prevHeadPos).divideScalar(dt);
  _hkInvQuat.copy(_hkQuat).invert();
  _hkVelLocal.copy(_hkVelWorld).applyQuaternion(_hkInvQuat);

  _hkDeltaQuat.copy(hairKinState.prevHeadQuat).invert().multiply(_hkQuat);
  _hkDeltaEuler.setFromQuaternion(_hkDeltaQuat, 'YXZ');
  const angPitchVel = Math.max(-4, Math.min(4, _hkDeltaEuler.x / dt));
  const angYawVel = Math.max(-4, Math.min(4, _hkDeltaEuler.y / dt));
  const angRollVel = Math.max(-4, Math.min(4, _hkDeltaEuler.z / dt));

  // World gravity direction transformed into head-local space
  _hkGravLocal.set(0, -1, 0).applyQuaternion(_hkInvQuat);

  hairKinState.prevHeadPos.copy(_hkPos);
  hairKinState.prevHeadQuat.copy(_hkQuat);

  // Clamp linear velocity spikes (e.g. instant pose switch) so hair never explodes
  const vxLoc = Math.max(-2.2, Math.min(2.2, _hkVelLocal.x));
  const vyLoc = Math.max(-2.2, Math.min(2.2, _hkVelLocal.y));
  const vzLoc = Math.max(-2.2, Math.min(2.2, _hkVelLocal.z));

  charRefs.r16HairSprings.forEach((sp, idx) => {
    let targetX = 0;
    let targetZ = 0;
    if (!isFrozen) {
      const phase = t * 2.2 + idx * 0.9;
      const microWindX = Math.sin(phase) * sp.breeze;
      const microWindZ = Math.cos(phase * 0.85) * sp.breeze * 0.8;
      // Inertia trails opposite to linear/angular motion + gentle vertical bounce + gravity follow
      targetX = (-vzLoc * 0.22 + Math.abs(vyLoc) * 0.16) * sp.linGain
        + (-angPitchVel * 0.12 + Math.abs(angYawVel) * 0.04) * sp.angGain
        + (_hkGravLocal.z * sp.gravGain)
        + microWindX;
      targetZ = (vxLoc * 0.24) * sp.linGain
        + (-angYawVel * 0.14 - angRollVel * 0.12) * sp.angGain
        + (-_hkGravLocal.x * sp.gravGain)
        + microWindZ;
      targetX = Math.max(sp.minRx, Math.min(sp.maxRx, targetX));
      targetZ = Math.max(-sp.maxRz, Math.min(sp.maxRz, targetZ));
    }

    // Critically-damped 2nd-order spring integration
    sp.vx += (targetX - sp.rx) * sp.stiffness * dt;
    sp.vz += (targetZ - sp.rz) * sp.stiffness * dt;
    const damp = Math.exp(-sp.damping * dt);
    sp.vx *= damp;
    sp.vz *= damp;
    sp.rx = Math.max(sp.minRx, Math.min(sp.maxRx, sp.rx + sp.vx * dt));
    sp.rz = Math.max(-sp.maxRz, Math.min(sp.maxRz, sp.rz + sp.vz * dt));

    sp.grp.rotation.x = sp.rx;
    sp.grp.rotation.z = sp.rz;
  });
}


