  // ================= game/11b_foliage_and_pebble_geo.js =================
  // ================= GAME STEP 2 & 3: FOLIAGE & PEBBLE GEOMETRIES + CLEARING MASK =================
  const BARE_CLEARINGS = [
    { x:  34, z: -64,   r: 5.8, soft: 3.4 },
    { x:  32, z: -59.5, r: 2.3, soft: 1.8 },
    { x:  38, z: -62.5, r: 2.2, soft: 1.6 },
    { x:   0, z:   0,   r: 3.2, soft: 2.4 },
    { x:  14, z: -26,   r: 4.5, soft: 3.2 },
    { x: -18, z: -18,   r: 5.8, soft: 3.8 },
    { x:  24, z:  18,   r: 6.2, soft: 4.0 },
    { x: -32, z:  26,   r: 7.5, soft: 4.5 },
  ];

  // 1:1 bareClearingFactor(x, z): 0.0 in bare clearing / dirt footpath, 1.0 in open grassy meadow
  function bareClearingFactor(x, z) {
    let f = 1.0;
    for (let i = 0; i < BARE_CLEARINGS.length; i++) {
      const bc = BARE_CLEARINGS[i];
      const d = Math.hypot(x - bc.x, z - bc.z);
      if (d <= bc.r) return 0.0;
      if (d < bc.r + bc.soft) {
        const t = (d - bc.r) / bc.soft;
        const sm = t * t * (3.0 - 2.0 * t);
        if (sm < f) f = sm;
      }
    }
    const abx = 34.0, aby = -64.0, abLen2 = abx * abx + aby * aby;
    const tT = clamp((x * abx + z * aby) / abLen2, 0.0, 1.0);
    const perpLen = Math.hypot(-aby, abx);
    const px = -aby / perpLen, pz = abx / perpLen;
    const curve = Math.sin(tT * Math.PI) * 4.2 + Math.sin(tT * Math.PI * 2.0) * 1.8;
    const tx = abx * tT + px * curve;
    const tz = aby * tT + pz * curve;
    const dT = Math.hypot(x - tx, z - tz);
    const halfW = 1.95 + tT * 0.78;
    if (dT <= halfW) return 0.0;
    if (dT < halfW + 1.15) {
      const tt = (dT - halfW) / 1.15;
      const sm = tt * tt * (3.0 - 2.0 * tt);
      if (sm < f) f = sm;
    }
    const wSD = evalWaterSignedDistJS(x, z);
    if (wSD <= 0.65) return 0.0;
    if (wSD < 2.65) {
      const wt = (wSD - 0.65) / 2.0;
      const wsm = wt * wt * (3.0 - 2.0 * wt);
      if (wsm < f) f = wsm;
    }
    return f;
  }

  // 1:1 Near 3D Grass Tuft Geometry: 9 blades (3 tiers x 3), 63 verts, 45 tris (createRng(4099))
  // Vertex stride = 12 floats (48B): pos(3), norm(3), uv(2), sideData(4: sideDir.x, sideDir.z, aSide, aBladeSeed)
  function buildGrassTuftMesh1to1(device) {
    const rng = createRng(4099);
    const tStops = [0.0, 0.34, 0.68, 1.0];
    const tiers = [
      { count: 3, hMin: 0.68, hMax: 0.98, wMin: 0.042, wMax: 0.056, rMin: 0.08, rMax: 0.20, archMin: 0.22, archMax: 0.42 },
      { count: 3, hMin: 0.46, hMax: 0.70, wMin: 0.040, wMax: 0.054, rMin: 0.04, rMax: 0.13, archMin: 0.14, archMax: 0.28 },
      { count: 3, hMin: 0.28, hMax: 0.44, wMin: 0.038, wMax: 0.048, rMin: 0.00, rMax: 0.08, archMin: 0.08, archMax: 0.16 },
    ];

    const verts = [];
    const indices = [];
    let bladeIdx = 0;

    function pushVert(px, py, pz, nx, ny, nz, u, v, sdx, sdz, aSide, seedVal) {
      const idx = verts.length / 12;
      verts.push(px, py, pz, nx, ny, nz, u, v, sdx, sdz, aSide, seedVal);
      return idx;
    }

    for (let ti = 0; ti < tiers.length; ti++) {
      const tier = tiers[ti];
      for (let i = 0; i < tier.count; i++) {
        // Exact 1:1 RNG call order matching toram_morning_hq_grass.html (lines 26047-26057)
        const baseAngle = (i / tier.count) * TAU + ti * 0.58 + (rng() - 0.5) * 0.38;
        const cosA = Math.cos(baseAngle), sinA = Math.sin(baseAngle);
        const twist = (rng() - 0.5) * 0.42;
        const tx = -Math.sin(baseAngle + twist), tz = Math.cos(baseAngle + twist);
        const bladeHeight = tier.hMin + rng() * (tier.hMax - tier.hMin);
        const baseWidth = tier.wMin + rng() * (tier.wMax - tier.wMin);
        const baseOffset = tier.rMin + rng() * (tier.rMax - tier.rMin);
        const arch = tier.archMin + rng() * (tier.archMax - tier.archMin);
        const sideSway = (rng() - 0.5) * 0.11;
        const droop = 0.08 + rng() * 0.14;
        const seedVal = (bladeIdx * 0.3719 + rng() * 0.23) % 1.0;

        const ringBase = [];
        for (let s = 0; s < 3; s++) {
          const t = tStops[s];
          const archOut = arch * Math.pow(t, 1.55);
          const sBend = Math.sin(t * Math.PI * 1.15) * sideSway;
          const cx = cosA * (baseOffset + archOut) + tx * sBend;
          const cz = sinA * (baseOffset + archOut) + tz * sBend;
          const cy = bladeHeight * t - droop * Math.pow(t, 2.8) * bladeHeight * 0.32;
          const halfW = baseWidth * (1.0 - Math.pow(t, 1.42) * 0.92);

          const tilt = 0.22 + t * 0.52;
          const ncx = cosA * tilt, ncz = sinA * tilt;
          const ncy = Math.sqrt(Math.max(0.05, 1.0 - tilt * tilt));
          let lnx = ncx - tx * 0.26, lny = ncy, lnz = ncz - tz * 0.26;
          let ll = Math.hypot(lnx, lny, lnz) || 1.0;
          lnx /= ll; lny /= ll; lnz /= ll;
          let rnx = ncx + tx * 0.26, rny = ncy, rnz = ncz + tz * 0.26;
          let rl = Math.hypot(rnx, rny, rnz) || 1.0;
          rnx /= rl; rny /= rl; rnz /= rl;

          const li = pushVert(cx - tx * halfW, cy, cz - tz * halfW, lnx, lny, lnz, 0.0, t, tx, tz, -1.0, seedVal);
          pushVert(cx + tx * halfW, cy, cz + tz * halfW, rnx, rny, rnz, 1.0, t, tx, tz, 1.0, seedVal);
          ringBase.push(li);
        }

        const tipX = cosA * (baseOffset + arch) + tx * (sideSway * -0.15);
        const tipY = bladeHeight - droop * bladeHeight * 0.32;
        const tipZ = sinA * (baseOffset + arch) + tz * (sideSway * -0.15);
        const tipIdx = pushVert(tipX, tipY, tipZ, cosA * 0.45, 0.893, sinA * 0.45, 0.5, 1.0, tx, tz, 0.0, seedVal);

        for (let s = 0; s < 2; s++) {
          const a = ringBase[s], b = ringBase[s + 1];
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
        const last = ringBase[2];
        indices.push(last, last + 1, tipIdx);
        bladeIdx++;
      }
    }

    const vData = new Float32Array(verts);
    const realIndexCount = indices.length;
    if (indices.length % 2 !== 0) indices.push(0); // Pad to 4-byte multiple for WebGPU writeBuffer
    const iData = new Uint16Array(indices);
    const vbo = device.createBuffer({
      label: "GrassTuft1to1VBO",
      size: vData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vbo, 0, vData);

    const ibo = device.createBuffer({
      label: "GrassTuft1to1IBO",
      size: (iData.byteLength + 3) & ~3,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(ibo, 0, iData);

    return { vbo, ibo, indexCount: realIndexCount };
  }

  // 1:1 Far Grass Billboard Quad: PlaneGeometry(1.22, 0.98) translated (0, +0.48, 0)
  function buildFarGrassCardMesh(device) {
    const hw = 1.22 * 0.5;
    const y0 = 0.48 - 0.98 * 0.5; // -0.01
    const y1 = 0.48 + 0.98 * 0.5; // +0.97
    // pos(3), uv(2)
    const data = new Float32Array([
      -hw, y0, 0,  0, 0,
       hw, y0, 0,  1, 0,
       hw, y1, 0,  1, 1,
      -hw, y0, 0,  0, 0,
       hw, y1, 0,  1, 1,
      -hw, y1, 0,  0, 1,
    ]);
    const vbo = device.createBuffer({
      label: "FarGrassCardVBO",
      size: data.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vbo, 0, data);
    return { vbo, vertexCount: 6 };
  }

  // 1:1 Wild Wheat Geometry: 28 tris / 84 verts non-indexed (pos(3), aEdge(1))
  function buildWildWheatMesh(device) {
    const verts = [];
    function pushTri(a, ea, b, eb, c, ec) {
      verts.push(a[0], a[1], a[2], ea, b[0], b[1], b[2], eb, c[0], c[1], c[2], ec);
    }
    function stemCurve(t) {
      return [Math.sin(t * 1.45) * 0.015, t * 1.08, t * t * 0.125];
    }
    function stemW(t) { return 0.0145 * (1.0 - t * 0.52); }

    // 1) Main stem (3 segments = 6 tris)
    for (let s = 0; s < 3; s++) {
      const t0 = s / 3, t1 = (s + 1) / 3;
      const p0 = stemCurve(t0), p1 = stemCurve(t1);
      const w0 = stemW(t0), w1 = stemW(t1);
      const bl = [p0[0] - w0, p0[1], p0[2]], br = [p0[0] + w0, p0[1], p0[2]];
      const tl = [p1[0] - w1, p1[1], p1[2]], tr = [p1[0] + w1, p1[1], p1[2]];
      pushTri(bl, -1, br, 1, tr, 1);
      pushTri(bl, -1, tr, 1, tl, -1);
    }

    // 2) 2 Arching basal leaves (2 steps = 3 tris each = 6 tris)
    function addLeaf(tStart, dirX, dirZ, len, maxW, rise) {
      const base = stemCurve(tStart);
      const px = -dirZ, pz = dirX;
      function pt(u) {
        return [base[0] + dirX * len * u, base[1] + rise * u - u * u * 0.14, base[2] + dirZ * len * u];
      }
      const p0 = pt(0), p1 = pt(0.5), p2 = pt(1.0);
      const w0 = maxW, w1 = maxW * (1.0 - 0.5 * 0.65);
      const l0 = [p0[0] - px * w0, p0[1], p0[2] - pz * w0];
      const r0 = [p0[0] + px * w0, p0[1], p0[2] + pz * w0];
      const l1 = [p1[0] - px * w1, p1[1], p1[2] - pz * w1];
      const r1 = [p1[0] + px * w1, p1[1], p1[2] + pz * w1];
      pushTri(l0, -1, r0, 1, r1, 1);
      pushTri(l0, -1, r1, 1, l1, -1);
      pushTri(l1, -1, r1, 1, p2, 0);
    }
    addLeaf(0.12, -0.82,  0.57, 0.34, 0.022, 0.24);
    addLeaf(0.24,  0.88, -0.47, 0.29, 0.020, 0.20);

    // 3) 4 Staggered feathery wheat-ear spikelet tiers (4 * 2 * 2 = 16 tris)
    const earTiers = [
      { t: 0.64, h: 0.19, w: 0.056, rot: 0.00 },
      { t: 0.74, h: 0.20, w: 0.062, rot: 0.78 },
      { t: 0.85, h: 0.18, w: 0.052, rot: 0.35 },
      { t: 0.96, h: 0.16, w: 0.038, rot: 1.15 },
    ];
    for (let i = 0; i < earTiers.length; i++) {
      const et = earTiers[i];
      const bPt = stemCurve(et.t);
      const mid = [bPt[0] + 0.004, bPt[1] + et.h * 0.44, bPt[2] + 0.020];
      const top = [bPt[0] + 0.008, bPt[1] + et.h,        bPt[2] + 0.042];
      for (let wi = 0; wi < 2; wi++) {
        const ang = et.rot + wi * Math.PI * 0.5;
        const dx = Math.cos(ang) * et.w, dz = Math.sin(ang) * et.w;
        const lW = [mid[0] - dx, mid[1], mid[2] - dz];
        const rW = [mid[0] + dx, mid[1], mid[2] + dz];
        pushTri(bPt, 0, lW, -1, rW, 1);
        pushTri(lW, -1, top, 0, rW, 1);
      }
    }

    const vData = new Float32Array(verts);
    const vbo = device.createBuffer({
      label: "WildWheatVBO",
      size: vData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vbo, 0, vData);
    return { vbo, vertexCount: vData.length / 4 };
  }

  // 1:1 Flat-faceted DodecahedronGeometry(0.18, 0) squashed (1.28, 0.36, 1.02) -> 36 tris / 108 verts
  function buildPathPebbleMesh(device) {
    const t = (1.0 + Math.sqrt(5.0)) * 0.5;
    const r = 1.0 / t;
    const rawV = [
      [-1,-1,-1], [-1,-1, 1], [-1, 1,-1], [-1, 1, 1],
      [ 1,-1,-1], [ 1,-1, 1], [ 1, 1,-1], [ 1, 1, 1],
      [ 0,-r,-t], [ 0,-r, t], [ 0, r,-t], [ 0, r, t],
      [-r,-t, 0], [-r, t, 0], [ r,-t, 0], [ r, t, 0],
      [-t, 0,-r], [ t, 0,-r], [-t, 0, r], [ t, 0, r],
    ];
    // Normalize to radius 0.18 then bake scale(1.28, 0.36, 1.02)
    const pts = rawV.map((v) => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [(v[0] / l) * 0.18 * 1.28, (v[1] / l) * 0.18 * 0.36, (v[2] / l) * 0.18 * 1.02];
    });
    const tris = [
      3,11,7, 3,7,15, 3,15,13,
      7,19,17, 7,17,6, 7,6,15,
      17,4,8, 17,8,10, 17,10,6,
      8,0,16, 8,16,2, 8,2,10,
      0,12,1, 0,1,18, 0,18,16,
      6,10,2, 6,2,13, 6,13,15,
      2,16,18, 2,18,3, 2,3,13,
      18,1,9, 18,9,11, 18,11,3,
      4,14,12, 4,12,0, 4,0,8,
      11,9,5, 11,5,19, 11,19,7,
      19,5,14, 19,14,4, 19,4,17,
      1,12,14, 1,14,5, 1,5,9,
    ];
    const verts = [];
    for (let i = 0; i < tris.length; i += 3) {
      const a = pts[tris[i]], b = pts[tris[i + 1]], c = pts[tris[i + 2]];
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
      let nx = aby * acz - abz * acy;
      let ny = abz * acx - abx * acz;
      let nz = abx * acy - aby * acx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      verts.push(a[0], a[1], a[2], nx, ny, nz, b[0], b[1], b[2], nx, ny, nz, c[0], c[1], c[2], nx, ny, nz);
    }
    const vData = new Float32Array(verts);
    const vbo = device.createBuffer({
      label: "PathPebbleDodecaVBO",
      size: vData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vbo, 0, vData);
    return { vbo, vertexCount: vData.length / 6 };
  }


