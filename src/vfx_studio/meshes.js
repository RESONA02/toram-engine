// src/vfx_studio/meshes.js
// Procedural 3D VFX mesh library for WebGPU VFX Studio.
// Vertex layout (32 bytes): pos (float32x3 @0), normal (float32x3 @12), uv (float32x2 @24).

export const VERTEX_STRIDE = 32;

export const VERTEX_BUFFER_LAYOUT = [
  {
    arrayStride: VERTEX_STRIDE,
    stepMode: "vertex",
    attributes: [
      { shaderLocation: 0, offset: 0, format: "float32x3" },
      { shaderLocation: 1, offset: 12, format: "float32x3" },
      { shaderLocation: 2, offset: 24, format: "float32x2" },
    ],
  },
];

export const SHAPE_TO_ID = Object.freeze({
  crescent: 0,
  swirl: 1,
  ring: 2,
  glow: 3,
  dome: 4,
  cone: 5,
  arc_bolt: 6,
});

function pushVert(verts, px, py, pz, nx, ny, nz, u, v) {
  const len = Math.hypot(nx, ny, nz);
  if (len > 1e-6) {
    const inv = 1.0 / len;
    nx *= inv;
    ny *= inv;
    nz *= inv;
  } else {
    nx = 0;
    ny = 1;
    nz = 0;
  }
  verts.push(px, py, pz, nx, ny, nz, u, v);
}

function hashDet(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildCrescent() {
  const verts = [];
  const idx = [];
  const segU = 48;
  const segV = 8;
  const a0 = -2.25;
  const a1 = 2.05;

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    const a = a0 + (a1 - a0) * u;
    const ca = Math.cos(a);
    const sa = Math.sin(a);

    // Taper smoothly toward both blade-slash tips
    const tipTaper = Math.sin(u * Math.PI);
    const tipPow = Math.pow(Math.max(0, tipTaper), 0.72);
    const rIn = 0.34 + 0.18 * Math.pow(Math.abs(u - 0.5) * 2.0, 1.45);
    const rOut = 0.94 + 0.08 * tipTaper;
    const archY = tipPow * 0.08;

    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      const r = rIn + (rOut - rIn) * v;
      // Subtle beveled cross-section peaking near the cutting ridge
      const bevel = Math.sin(v * Math.PI) * tipPow;
      const py = archY * (0.4 + 0.6 * v) + bevel * 0.055;

      // Smooth radial + beveled normal for crisp Fresnel highlights
      const nRad = (v - 0.42) * 1.45;
      const nx = ca * nRad;
      const ny = 1.0 - Math.abs(v - 0.5) * 0.45;
      const nz = sa * nRad;
      pushVert(verts, ca * r, py, sa * r, nx, ny, nz, u, v);
    }
  }

  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const k = i * (segV + 1) + j;
      idx.push(k, k + 1, k + segV + 1, k + 1, k + segV + 2, k + segV + 1);
    }
  }
  return { verts, idx };
}

function buildSwirl() {
  const verts = [];
  const idx = [];
  const segU = 56;
  const segV = 10;
  const turns = 1.25;

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      // Helical twist wraps slightly along height
      const a = u * Math.PI * 2.0 * turns + (v - 0.5) * 0.95;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const bulge = Math.sin(v * Math.PI * 0.92 + 0.04);
      const r = 0.56 + 0.42 * bulge;
      const py = (v - 0.5) * 1.18 + Math.sin(u * Math.PI * 2.0) * 0.06;

      // Outward helical normal
      const slopeY = -Math.cos(v * Math.PI * 0.92 + 0.04) * 0.35;
      pushVert(verts, ca * r, py, sa * r, ca, slopeY, sa, u, v);
    }
  }

  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const k = i * (segV + 1) + j;
      idx.push(k, k + 1, k + segV + 1, k + 1, k + segV + 2, k + segV + 1);
    }
  }
  return { verts, idx };
}

function buildRing() {
  const verts = [];
  const idx = [];
  const segU = 64;
  const segV = 4;
  const rInner = 0.42;
  const rOuter = 1.0;

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    const a = u * Math.PI * 2.0;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      const r = rInner + (rOuter - rInner) * v;
      pushVert(verts, ca * r, 0.0, sa * r, 0.0, 1.0, 0.0, u, v);
    }
  }

  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const k = i * (segV + 1) + j;
      idx.push(k, k + 1, k + segV + 1, k + 1, k + segV + 2, k + segV + 1);
    }
  }
  return { verts, idx };
}

function buildGlow() {
  const verts = [];
  const idx = [];
  const segU = 48;
  const segV = 4;

  // Subdivided polar disc at y = 0 with planar UVs [0..1] for smooth radial falloff
  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    const a = u * Math.PI * 2.0;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      const r = v;
      const px = ca * r;
      const pz = sa * r;
      pushVert(verts, px, 0.0, pz, 0.0, 1.0, 0.0, 0.5 + 0.5 * px, 0.5 + 0.5 * pz);
    }
  }

  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const k = i * (segV + 1) + j;
      idx.push(k, k + 1, k + segV + 1, k + 1, k + segV + 2, k + segV + 1);
    }
  }
  return { verts, idx };
}

function buildDome() {
  const verts = [];
  const idx = [];
  const segU = 56;
  const segV = 22;
  const radius = 1.0;

  // Hemisphere / slash-dome: u = azimuth / 2pi, v = elevation [0..1]
  // Slight flare at equator (elev = 0) to match stylized sumi-e ink-slash domes.
  const minElev = -0.06;
  const maxElev = Math.PI * 0.495;

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    const az = u * Math.PI * 2.0;
    const caz = Math.cos(az);
    const saz = Math.sin(az);
    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      const elev = minElev + (maxElev - minElev) * v;
      const ce = Math.cos(elev);
      const se = Math.sin(elev);

      const nx = caz * ce;
      const ny = se;
      const nz = saz * ce;
      pushVert(verts, nx * radius, ny * radius, nz * radius, nx, ny, nz, u, v);
    }
  }

  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const k = i * (segV + 1) + j;
      idx.push(k, k + 1, k + segV + 1, k + 1, k + segV + 2, k + segV + 1);
    }
  }
  return { verts, idx };
}

function buildCone() {
  const verts = [];
  const idx = [];
  const segU = 48;
  const segV = 16;

  // Thrust/pierce shockwave cone pointing along +Z.
  // Polar UVs: u = angle / 2pi, v = length [0=tip, 1=open base].
  const zTip = 1.15;
  const zBase = -0.85;
  const rTip = 0.03;
  const rBase = 0.84;

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    const a = u * Math.PI * 2.0;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      // Slightly flared trumpet curve for dynamic pierce energy
      const curve = Math.pow(Math.max(0, v), 0.78);
      const r = rTip + (rBase - rTip) * curve;
      const z = zTip + (zBase - zTip) * v;

      // Analytic derivative for outward normal
      const drdv = (rBase - rTip) * 0.78 * Math.pow(Math.max(v, 0.02), -0.22);
      const dzdv = zBase - zTip;
      // Tangent along +v is (ca*drdv, sa*drdv, dzdv), tangent along +u is (-sa, ca, 0)
      // Outward normal ~ (ca*(-dzdv), sa*(-dzdv), drdv)
      const nx = ca * (-dzdv);
      const ny = sa * (-dzdv);
      const nz = drdv;
      pushVert(verts, ca * r, sa * r, z, nx, ny, nz, u, v);
    }
  }

  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const k = i * (segV + 1) + j;
      idx.push(k, k + 1, k + segV + 1, k + 1, k + segV + 2, k + segV + 1);
    }
  }
  return { verts, idx };
}

function buildArcBolt() {
  const verts = [];
  const idx = [];
  const segU = 36;
  const ribbons = [
    { a0: -2.05, a1: 1.95, rBase: 0.94, tiltX: 0.14, tiltZ: -0.18, yBase: 0.06, width: 0.095, amp: 0.085, seed: 11.3 },
    { a0: -1.75, a1: 2.15, rBase: 0.86, tiltX: -0.24, tiltZ: 0.22, yBase: 0.12, width: 0.072, amp: 0.095, seed: 29.7 },
    { a0: -2.25, a1: 1.65, rBase: 1.02, tiltX: 0.31, tiltZ: 0.11, yBase: -0.04, width: 0.058, amp: 0.075, seed: 53.1 },
  ];

  for (let rIdx = 0; rIdx < ribbons.length; rIdx++) {
    const rb = ribbons[rIdx];
    const baseVert = verts.length / 8;

    for (let i = 0; i <= segU; i++) {
      const u = i / segU;
      const env = Math.sin(u * Math.PI);
      const taper = Math.pow(Math.max(0, env), 0.55);
      const a = rb.a0 + (rb.a1 - rb.a0) * u;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      // Deterministic jagged lightning offset at each segment
      const jR = (hashDet(i * 1.7 + rb.seed) - 0.5) * 2.0 * rb.amp * env;
      const jY = (hashDet(i * 2.3 + rb.seed + 7.1) - 0.5) * 2.0 * rb.amp * 1.15 * env;
      const jagW = 0.55 + 0.75 * hashDet(i * 3.1 + rb.seed + 19.3);

      const r = rb.rBase + jR;
      const cx = ca * r;
      const cz = sa * r;
      const cy = rb.yBase + cx * rb.tiltX + cz * rb.tiltZ + jY;

      const hw = rb.width * taper * jagW;
      // Alternating ribbon normal slightly tilted outward so electric bolts read from all angles
      const nyOff = (rIdx % 2 === 0 ? 0.82 : -0.68);
      const ox = ca * hw * 0.42;
      const oy = hw * nyOff;
      const oz = sa * hw * 0.42;

      // Cross-width normal
      const nx = ca * 0.92;
      const ny = (rIdx % 2 === 0 ? 0.38 : -0.32);
      const nz = sa * 0.92;

      pushVert(verts, cx - ox, cy - oy, cz - oz, nx, ny, nz, u, 0.0);
      pushVert(verts, cx + ox, cy + oy, cz + oz, nx, ny, nz, u, 1.0);
    }

    for (let i = 0; i < segU; i++) {
      const k = baseVert + i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }

  return { verts, idx };
}

function uploadMesh(device, data) {
  const vArr = new Float32Array(data.verts);
  const iArr = new Uint16Array(data.idx);

  const vb = device.createBuffer({
    size: (vArr.byteLength + 3) & ~3,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(vb, 0, vArr);

  // Pad index buffer size to 4-byte multiple for WebGPU alignment
  const ibSize = (iArr.byteLength + 3) & ~3;
  const ib = device.createBuffer({
    size: ibSize,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });
  if (ibSize === iArr.byteLength) {
    device.queue.writeBuffer(ib, 0, iArr);
  } else {
    const padded = new Uint8Array(ibSize);
    padded.set(new Uint8Array(iArr.buffer, iArr.byteOffset, iArr.byteLength));
    device.queue.writeBuffer(ib, 0, padded);
  }

  return { vb, ib, count: iArr.length };
}

export function buildAllMeshes(device) {
  return {
    crescent: uploadMesh(device, buildCrescent()),
    swirl: uploadMesh(device, buildSwirl()),
    ring: uploadMesh(device, buildRing()),
    glow: uploadMesh(device, buildGlow()),
    dome: uploadMesh(device, buildDome()),
    cone: uploadMesh(device, buildCone()),
    arc_bolt: uploadMesh(device, buildArcBolt()),
  };
}
