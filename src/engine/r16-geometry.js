// =========================================================================
// R16 PROCEDURAL HEAD, BEVELED BLOCK & FACE PATCH GEOMETRY
// =========================================================================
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

