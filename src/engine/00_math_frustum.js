  // ================= engine/00_math_frustum.js =================
  // ================= ENGINE: MATH, FRUSTUM & LIGHTING PRESETS =================
  const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "") ||
    (navigator.maxTouchPoints > 1 && window.innerWidth < 960);
  const TAU = Math.PI * 2.0;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function dampVal(cur, target, dt, speed) {
    return cur + (target - cur) * (1.0 - Math.exp(-speed * dt));
  }

  function hexToRgb3(hex) {
    const clean = hex.replace("#", "");
    const n = parseInt(clean, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function createRng(seed) {
    let s = seed | 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // WebGPU [0, 1] depth clip-space perspective matrix (column-major)
  function mat4Perspective(out, fovyRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovyRad * 0.5);
    const nf = 1.0 / (near - far);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = far * nf;
    out[11] = -1.0;
    out[14] = far * near * nf;
    return out;
  }

  // WebGPU [0, 1] depth clip-space orthographic matrix (column-major)
  function mat4Ortho(out, l, r, b, t, n, f) {
    out.fill(0);
    out[0] = 2.0 / (r - l);
    out[5] = 2.0 / (t - b);
    out[10] = 1.0 / (n - f);
    out[12] = (l + r) / (l - r);
    out[13] = (b + t) / (b - t);
    out[14] = n / (n - f);
    out[15] = 1.0;
    return out;
  }

  function mat4LookAt(out, eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }

  function mat4Mul(out, a, b) {
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  function mat4Invert(out, m) {
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (Math.abs(det) < 1e-8) { out.fill(0); out[0] = out[5] = out[10] = out[15] = 1; return out; }
    det = 1.0 / det;
    out[0]  = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1]  = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2]  = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3]  = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4]  = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5]  = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6]  = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7]  = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8]  = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9]  = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  }

  // Gribb-Hartmann 6-plane frustum extraction for WebGPU [0, 1] clip-space (column-major vp)
  // Planes point INWARD; point p is inside if dot(n, p) + d >= -radius
  function extractFrustumPlanes(out24, m) {
    const r0x = m[0], r0y = m[4], r0z = m[8],  r0w = m[12];
    const r1x = m[1], r1y = m[5], r1z = m[9],  r1w = m[13];
    const r2x = m[2], r2y = m[6], r2z = m[10], r2w = m[14];
    const r3x = m[3], r3y = m[7], r3z = m[11], r3w = m[15];

    function setPlane(idx, x, y, z, w) {
      const inv = 1.0 / (Math.hypot(x, y, z) || 1.0);
      const o = idx * 4;
      out24[o] = x * inv; out24[o + 1] = y * inv; out24[o + 2] = z * inv; out24[o + 3] = w * inv;
    }
    setPlane(0, r3x + r0x, r3y + r0y, r3z + r0z, r3w + r0w); // Left
    setPlane(1, r3x - r0x, r3y - r0y, r3z - r0z, r3w - r0w); // Right
    setPlane(2, r3x + r1x, r3y + r1y, r3z + r1z, r3w + r1w); // Bottom
    setPlane(3, r3x - r1x, r3y - r1y, r3z - r1z, r3w - r1w); // Top
    setPlane(4, r2x,       r2y,       r2z,       r2w);       // Near (z >= 0)
    setPlane(5, r3x - r2x, r3y - r2y, r3z - r2z, r3w - r2w); // Far  (z <= w)
    return out24;
  }

  function isSphereInFrustum(planes24, x, y, z, radius) {
    for (let i = 0; i < 6; i++) {
      const o = i * 4;
      if (planes24[o] * x + planes24[o + 1] * y + planes24[o + 2] * z + planes24[o + 3] < -radius) {
        return false;
      }
    }
    return true;
  }

  // 1:1 Ground & Lighting Presets inherited from WebGL2 engine
  const GROUND_SHADER_PRESETS = Object.freeze({
    monsoon: {
      lightColor: CFG.rendering.monsoon.lightColor,
      shadowTint: CFG.rendering.monsoon.shadowTint,
      fogColor: CFG.rendering.monsoon.fogColor,
      fogDensity: CFG.rendering.monsoon.fogDensity,
      zoneTint: [1.0, 1.0, 1.0],
    },
    morningSun: {
      lightColor: "#FFF2D6",
      shadowTint: "#7A96B8",
      fogColor: "#DBE8F5",
      fogDensity: 0.0,
      zoneTint: [1.04, 1.03, 0.96],
    },
    moonlightIndigo: {
      lightColor: "#C9DCFF",
      shadowTint: "#1E2547",
      fogColor: "#141A33",
      fogDensity: 0.0,
      zoneTint: [0.84, 0.90, 1.12],
    },
    stormSilver: {
      lightColor: "#D2DCE3",
      shadowTint: "#1F303B",
      fogColor: "#1C2930",
      fogDensity: 0.0,
      zoneTint: [0.92, 0.96, 1.00],
    },
  });


