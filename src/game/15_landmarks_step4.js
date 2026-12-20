  // ================= game/15_landmarks_step4.js =================
  // ================= GAME STEP 4: WALKABLE MOSSY BOULDERS, ANCIENT TREE & SUN SHAFTS =================
  function composeEulerXYZMatrix(out, offset, px, py, pz, rx, ry, rz, sx, sy, sz) {
    const cx = Math.cos(rx), sxr = Math.sin(rx);
    const cy = Math.cos(ry), syr = Math.sin(ry);
    const cz = Math.cos(rz), szr = Math.sin(rz);
    const m00 = cy * cz,                 m01 = -cy * szr,                 m02 = syr;
    const m10 = sxr * syr * cz + cx * szr, m11 = -sxr * syr * szr + cx * cz, m12 = -sxr * cy;
    const m20 = -cx * syr * cz + sxr * szr, m21 = cx * syr * szr + sxr * cz, m22 = cx * cy;
    out[offset]      = m00 * sx; out[offset + 1]  = m10 * sx; out[offset + 2]  = m20 * sx; out[offset + 3]  = 0;
    out[offset + 4]  = m01 * sy; out[offset + 5]  = m11 * sy; out[offset + 6]  = m21 * sy; out[offset + 7]  = 0;
    out[offset + 8]  = m02 * sz; out[offset + 9]  = m12 * sz; out[offset + 10] = m22 * sz; out[offset + 11] = 0;
    out[offset + 12] = px;       out[offset + 13] = py;       out[offset + 14] = pz;       out[offset + 15] = 1;
  }

  // ---- 4A. WALKABLE MOSSY BOULDERS (createRng(661943)) ----
  function createMossyBouldersSystem(engine, grassSys) {
    const { device, format, globalBGL } = engine.gpu;
    const sRng = createRng(661943);

    // 1) Procedural 512x512 rockTex (exact 1:1 RNG call order & rgba8unorm direct sRGB)
    const rCv = document.createElement("canvas");
    rCv.width = 512; rCv.height = 512;
    const rCtx = rCv.getContext("2d", { willReadFrequently: true });
    rCtx.fillStyle = "#717577";
    rCtx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 32; i++) {
      const y = sRng() * 512;
      const h = 8 + sRng() * 26;
      rCtx.fillStyle = sRng() < 0.5 ? "rgba(42,46,50,0.24)" : "rgba(155,160,162,0.18)";
      rCtx.fillRect(0, y, 512, h);
    }
    for (let i = 0; i < 1600; i++) {
      const x = sRng() * 512, y = sRng() * 512, rad = 1.0 + sRng() * 4.2;
      const t = sRng();
      rCtx.fillStyle = t < 0.45 ? "rgba(34,38,42,0.32)" : (t < 0.85 ? "rgba(176,180,178,0.24)" : "rgba(124,146,108,0.28)");
      rCtx.beginPath();
      rCtx.arc(x, y, rad, 0, TAU);
      rCtx.fill();
    }
    rCtx.lineCap = "round";
    for (let i = 0; i < 28; i++) {
      let cx = sRng() * 512, cy = sRng() * 512;
      rCtx.strokeStyle = "rgba(26,30,34,0.42)";
      rCtx.lineWidth = 1.0 + sRng() * 1.8;
      rCtx.beginPath();
      rCtx.moveTo(cx, cy);
      for (let s = 0; s < 4; s++) {
        cx += (sRng() - 0.5) * 46;
        cy += (sRng() - 0.5) * 32;
        rCtx.lineTo(cx, cy);
      }
      rCtx.stroke();
    }
    const rockTex = createMipmappedTextureFromCanvas(device, rCv, "rgba8unorm", "MossyRockTex512");

    // 2) Displaced SphereGeometry(1.0, 32, 22) with flat top shelf
    const wSeg = 32, hSeg = 22;
    const rawPos = [];
    for (let iy = 0; iy <= hSeg; iy++) {
      const v = iy / hSeg;
      const phi = v * Math.PI;
      const sinP = Math.sin(phi), cosP = Math.cos(phi);
      for (let ix = 0; ix <= wSeg; ix++) {
        const u = ix / wSeg;
        const theta = u * TAU;
        const x = -Math.cos(theta) * sinP;
        const y = cosP;
        const z = Math.sin(theta) * sinP;
        const n1 = Math.sin(x * 2.5 + z * 1.9 + 0.4) * 0.13;
        const n2 = Math.cos(y * 3.2 - x * 2.1 + z * 1.4) * 0.085;
        const n3 = Math.sin((x - z) * 4.8 + y * 3.6) * 0.038;
        const lump = 1.0 + n1 + n2 + n3;
        let ny = y < 0 ? y * 0.40 : y * 0.72;
        if (y > 0.52) ny -= (y - 0.52) * 0.24;
        rawPos.push(x * 1.24 * lump, ny * lump, z * 0.96 * lump);
      }
    }
    const vCount = rawPos.length / 3;
    const indices = [];
    for (let iy = 0; iy < hSeg; iy++) {
      for (let ix = 0; ix < wSeg; ix++) {
        const a = iy * (wSeg + 1) + ix;
        const b = a + 1;
        const c = (iy + 1) * (wSeg + 1) + ix;
        const d = c + 1;
        if (iy !== 0) indices.push(a, c, b);
        if (iy !== hSeg - 1) indices.push(b, c, d);
      }
    }
    // Smooth vertex normals
    const accN = new Float32Array(vCount * 3);
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i] * 3, i1 = indices[i + 1] * 3, i2 = indices[i + 2] * 3;
      const ax = rawPos[i1] - rawPos[i0], ay = rawPos[i1 + 1] - rawPos[i0 + 1], az = rawPos[i1 + 2] - rawPos[i0 + 2];
      const bx = rawPos[i2] - rawPos[i0], by = rawPos[i2 + 1] - rawPos[i0 + 1], bz = rawPos[i2 + 2] - rawPos[i0 + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      accN[i0] += nx; accN[i0 + 1] += ny; accN[i0 + 2] += nz;
      accN[i1] += nx; accN[i1 + 1] += ny; accN[i1 + 2] += nz;
      accN[i2] += nx; accN[i2 + 1] += ny; accN[i2 + 2] += nz;
    }
    const vData = new Float32Array(vCount * 6);
    for (let i = 0; i < vCount; i++) {
      const p3 = i * 3, o = i * 6;
      const nl = Math.hypot(accN[p3], accN[p3 + 1], accN[p3 + 2]) || 1;
      vData[o] = rawPos[p3]; vData[o + 1] = rawPos[p3 + 1]; vData[o + 2] = rawPos[p3 + 2];
      vData[o + 3] = accN[p3] / nl; vData[o + 4] = accN[p3 + 1] / nl; vData[o + 5] = accN[p3 + 2] / nl;
    }
    const realIndexCount = indices.length;
    if (indices.length % 2 !== 0) indices.push(0);
    const iData = new Uint16Array(indices);

    const vbo = device.createBuffer({ label: "MossyStoneVBO", size: vData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(vbo, 0, vData);
    const ibo = device.createBuffer({ label: "MossyStoneIBO", size: iData.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(ibo, 0, iData);

    // 3) 18 curated + 14 random boulder candidates + path/clearing filter
    const candidates = [
      { x: 26.8, z: -61.8, s: 0.96 }, { x: 27.9, z: -60.6, s: 0.48 },
      { x: 40.4, z: -66.8, s: 1.12 }, { x: 41.6, z: -65.6, s: 0.56 },
      { x: 36.8, z: -70.6, s: 0.84 }, { x: 31.4, z: -70.0, s: 0.62 },
      { x: 7.4,  z: -4.2,  s: 0.68 }, { x: 8.4,  z: -3.6,  s: 0.36 },
      { x: -3.8, z: -9.5,  s: 0.78 }, { x: -2.7, z: -10.2, s: 0.42 },
      { x: 21.8, z: -24.5, s: 0.92 }, { x: 23.0, z: -23.6, s: 0.46 },
      { x: 7.8,  z: -36.5, s: 0.82 }, { x: 18.8, z: -50.2, s: 0.76 },
      { x: -16.5, z: -15.5, s: 1.28 }, { x: -14.6, z: -14.2, s: 0.68 },
      { x: 22.8, z: 16.5,  s: 1.18 }, { x: 26.2, z: 20.1,  s: 0.74 },
    ];
    for (let i = 0; i < 14; i++) {
      const a = sRng() * TAU;
      const r = 42.0 + sRng() * 58.0;
      candidates.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: 0.88 + sRng() * 1.48 });
    }

    function distToDirtPath(x, z) {
      const abx = 34.0, aby = -64.0, abLen2 = abx * abx + aby * aby;
      const tT = clamp((x * abx + z * aby) / abLen2, 0.0, 1.0);
      const perpLen = Math.hypot(-aby, abx);
      const px = -aby / perpLen, pz = abx / perpLen;
      const curve = Math.sin(tT * Math.PI) * 4.2 + Math.sin(tT * Math.PI * 2.0) * 1.8;
      return { d: Math.hypot(x - (abx * tT + px * curve), z - (aby * tT + pz * curve)), halfW: 1.85 + tT * 0.70 };
    }

    const valid = [];
    for (let i = 0; i < candidates.length; i++) {
      const sp = candidates[i];
      const pInfo = distToDirtPath(sp.x, sp.z);
      if (pInfo.d < pInfo.halfW + sp.s * 1.45 + 1.1) continue;
      if (Math.hypot(sp.x, sp.z) < 4.8) continue;
      if (Math.hypot(sp.x - 34.0, sp.z + 64.0) < 6.4) continue;
      if (evalWaterSignedDistJS(sp.x, sp.z) < -0.6) continue;
      valid.push(sp);
    }

    const instData = new Float32Array(Math.max(1, valid.length) * 16);
    for (let i = 0; i < valid.length; i++) {
      const sp = valid[i];
      const gy = getTerrainHeight(sp.x, sp.z);
      const rx = (sRng() - 0.5) * 0.16, ry = sRng() * TAU, rz = (sRng() - 0.5) * 0.16;
      const sx = sp.s * (0.90 + sRng() * 0.40);
      const sy = sp.s * (0.64 + sRng() * 0.30);
      const sz = sp.s * (0.84 + sRng() * 0.36);
      composeEulerXYZMatrix(instData, i * 16, sp.x, gy - sp.s * 0.16, sp.z, rx, ry, rz, sx, sy, sz);

      const stR = Math.max(sx * 1.24, sz * 0.96) * 1.05;
      const stH = Math.max(0.25, sy * 0.68 - sp.s * 0.16);
      window.__WORLD_COLLIDERS__.push({ x: sp.x, z: sp.z, r: stR, h: stH, walkable: true });
      window.__WALKABLE_STONES__.push({ x: sp.x, z: sp.z, baseY: gy, rTop: stR * 0.96, rGrass: Math.max(sx, sz) * 1.22 + 0.34, h: stH });
    }

    // Purge overlapping grass & wheat under walkable boulders
    if (grassSys && grassSys.purgeStoneOverlaps) {
      grassSys.purgeStoneOverlaps(window.__WALKABLE_STONES__);
    }

    const instBuf = device.createBuffer({ label: "MossyStonesSSBO", size: instData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(instBuf, 0, instData);

    const stoneBounds = new Float32Array(Math.max(1, valid.length) * 4);
    for (let i = 0; i < valid.length; i++) {
      const o = i * 16;
      const sx = Math.hypot(instData[o], instData[o + 1], instData[o + 2]);
      const sy = Math.hypot(instData[o + 4], instData[o + 5], instData[o + 6]);
      const sz = Math.hypot(instData[o + 8], instData[o + 9], instData[o + 10]);
      stoneBounds[i * 4]     = instData[o + 12];
      stoneBounds[i * 4 + 1] = instData[o + 13];
      stoneBounds[i * 4 + 2] = instData[o + 14];
      stoneBounds[i * 4 + 3] = Math.max(sx, sy, sz) * 1.45 + 0.5;
    }
    const stoneCuller = createGpuIndirectCuller(engine, {
      label: "MossyStones",
      count: valid.length,
      indexCount: realIndexCount,
      indexed: true,
      maxDist: 0.0,
      minNoCullDist: 0.0,
      marginScale: 0.0,
      boundsData: stoneBounds,
    });
    const stoneBGL = device.createBindGroupLayout({
      label: "MossyStonesBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      ],
    });
    const stoneBG = device.createBindGroup({
      label: "MossyStonesBG",
      layout: stoneBGL,
      entries: [
        { binding: 0, resource: { buffer: instBuf } },
        { binding: 1, resource: rockTex.createView() },
        { binding: 2, resource: { buffer: stoneCuller.visibleIndicesBuf } },
      ],
    });

    const stoneMod = device.createShaderModule({ label: "MossyStonesWGSL", code: WGSL.mossyStones });
    const stoneLayout = device.createPipelineLayout({ bindGroupLayouts: [globalBGL, stoneBGL] });
    const vBufDesc = [{
      arrayStride: 24,
      attributes: [
        { shaderLocation: 0, offset: 0, format: "float32x3" },
        { shaderLocation: 1, offset: 12, format: "float32x3" },
      ],
    }];

    const stoneZPrePassPipe = device.createRenderPipeline({
      label: "MossyStonesZPrePassPipeline",
      layout: stoneLayout,
      vertex: { module: stoneMod, entryPoint: "vsMain", buffers: vBufDesc },
      primitive: { topology: "triangle-list", cullMode: "back" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    const stonePipe = device.createRenderPipeline({
      label: "MossyStonesPipeline",
      layout: stoneLayout,
      vertex: { module: stoneMod, entryPoint: "vsMain", buffers: vBufDesc },
      fragment: { module: stoneMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
    });

    const stoneInkPipe = device.createRenderPipeline({
      label: "MossyStonesInkPipeline",
      layout: stoneLayout,
      vertex: { module: stoneMod, entryPoint: "vsInk", buffers: vBufDesc },
      fragment: {
        module: stoneMod,
        entryPoint: "fsInk",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "front" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
    });

    if (typeof engine.registerZPrePass === "function") {
      engine.registerZPrePass((zPass) => {
        if (valid.length === 0) return;
        zPass.setPipeline(stoneZPrePassPipe);
        zPass.setBindGroup(1, stoneBG);
        zPass.setVertexBuffer(0, vbo);
        zPass.setIndexBuffer(ibo, "uint16");
        zPass.drawIndexedIndirect(stoneCuller.indirectArgsBuf, 0);
      });
    }

    engine.registerRenderPass("world:mossyStones", EARLY_Z_LAYERS.NEAR_OPAQUE_3D_CLOSE + 0.6, (rPass) => {
      if (valid.length === 0) return;
      rPass.setPipeline(stonePipe);
      rPass.setBindGroup(1, stoneBG);
      rPass.setVertexBuffer(0, vbo);
      rPass.setIndexBuffer(ibo, "uint16");
      rPass.drawIndexedIndirect(stoneCuller.indirectArgsBuf, 0);
    });

    engine.registerRenderPass("world:mossyStonesInk", EARLY_Z_LAYERS.SKY_BACKGROUND + 5, (rPass) => {
      if (valid.length === 0) return;
      rPass.setPipeline(stoneInkPipe);
      rPass.setBindGroup(1, stoneBG);
      rPass.setVertexBuffer(0, vbo);
      rPass.setIndexBuffer(ibo, "uint16");
      rPass.drawIndexedIndirect(stoneCuller.indirectArgsBuf, 0);
    });

    return { count: valid.length };
  }

  // ---- 4B. SOLITARY ANCIENT TREE AT (34, -64) (createRng(552107)) ----
  function createAncientTreeSystem(engine) {
    const { device, format, globalBGL, shadowPassBGL } = engine.gpu;
    const treeX = 34.0, treeZ = -64.0;
    const treeY = getTerrainHeight(treeX, treeZ) - 0.12;
    window.__WORLD_COLLIDERS__.push({ x: treeX, z: treeZ, r: 1.72, h: 12.0, walkable: false });

    const n3Rng = createRng(552107);

    // 1) Procedural 512x512 barkTex (exact 1:1 RNG call order & rgba8unorm direct sRGB)
    const bCv = document.createElement("canvas");
    bCv.width = 512; bCv.height = 512;
    const bCtx = bCv.getContext("2d", { willReadFrequently: true });
    bCtx.fillStyle = "#8b7766";
    bCtx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 220; i++) {
      const x0 = n3Rng() * 512, y0 = n3Rng() * 512;
      const len = 65 + n3Rng() * 170;
      bCtx.strokeStyle = n3Rng() < 0.48 ? "rgba(50,38,30,0.50)" : "rgba(176,156,134,0.44)";
      bCtx.lineWidth = 2.0 + n3Rng() * 3.8;
      bCtx.lineCap = "round";
      bCtx.beginPath();
      bCtx.moveTo(x0, y0);
      bCtx.quadraticCurveTo(x0 + len * 0.5, y0 + (n3Rng() - 0.5) * 16, x0 + len, y0 + (n3Rng() - 0.5) * 12);
      bCtx.stroke();
    }
    const mossG = bCtx.createLinearGradient(0, 0, 145, 0);
    mossG.addColorStop(0.0, "rgba(78,114,56,0.62)");
    mossG.addColorStop(1.0, "rgba(56,84,42,0.0)");
    bCtx.fillStyle = mossG;
    bCtx.fillRect(0, 0, 145, 512);
    const barkTex = createMipmappedTextureFromCanvas(device, bCv, "rgba8unorm", "AncientBarkTex512");

    // 2) Catmull-Rom Tapered Tube Builder
    function catmullRomPoint(pts, u) {
      const n = pts.length - 1;
      const f = clamp(u, 0, 1) * n;
      const i = Math.min(n - 1, Math.floor(f));
      const t = f - i;
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[Math.min(n, i + 1)], p3 = pts[Math.min(n, i + 2)];
      const t2 = t * t, t3 = t2 * t;
      return [
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
        0.5 * ((2 * p1[2]) + (-p0[2] + p2[2]) * t + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3),
      ];
    }

    const barkVerts = [], barkIdx = [];
    const inkVerts = [], inkIdx = [];

    function appendTube(targetV, targetI, pts, rStart, rEnd, tubSegs, radSegs, flareBase, inkScale) {
      const baseV = targetV.length / 10;
      const centers = [], tangents = [];
      for (let i = 0; i <= tubSegs; i++) {
        const u = i / tubSegs;
        centers.push(catmullRomPoint(pts, u));
      }
      for (let i = 0; i <= tubSegs; i++) {
        const prev = centers[Math.max(0, i - 1)], next = centers[Math.min(tubSegs, i + 1)];
        const tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
        const l = Math.hypot(tx, ty, tz) || 1;
        tangents.push([tx / l, ty / l, tz / l]);
      }

      // Parallel transport frame
      let nx = 1, ny = 0, nz = 0;
      if (Math.abs(tangents[0][0]) > 0.85) { nx = 0; ny = 0; nz = 1; }
      for (let i = 0; i <= tubSegs; i++) {
        const T = tangents[i];
        // Orthogonalize N against T
        const dotTN = nx * T[0] + ny * T[1] + nz * T[2];
        nx -= dotTN * T[0]; ny -= dotTN * T[1]; nz -= dotTN * T[2];
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        // B = T x N
        const bx = T[1] * nz - T[2] * ny;
        const by = T[2] * nx - T[0] * nz;
        const bz = T[0] * ny - T[1] * nx;

        const t = i / tubSegs;
        const gnarl = 1.0 + Math.sin(t * Math.PI * 3.5) * 0.035;
        const rootFlare = flareBase ? Math.pow(Math.max(0.0, 1.0 - t * 4.2), 2.0) * 0.24 : 0.0;
        const rad = (rStart * Math.pow(1.0 - t, 0.88) + rEnd * t) * gnarl * (1.0 + rootFlare);
        const tipTaper = 1.0 - Math.pow(t, 1.8) * 0.58;
        const radWeight = clamp((rad / 1.15) * 0.92 + 0.08, 0.10, 1.0);
        const inkW = radWeight * tipTaper * inkScale;
        const c = centers[i];

        for (let j = 0; j <= radSegs; j++) {
          const v = j / radSegs;
          const ang = v * TAU;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const dirX = nx * ca + bx * sa;
          const dirY = ny * ca + by * sa;
          const dirZ = nz * ca + bz * sa;
          const lx = c[0] + dirX * rad;
          const ly = c[1] + dirY * rad;
          const lz = c[2] + dirZ * rad;
          // worldPos(3), normal(3), uv(2), localY(1), inkW(1)
          targetV.push(treeX + lx, treeY + ly, treeZ + lz, dirX, dirY, dirZ, t, v, ly, inkW);
        }
      }

      // Outward-facing CCW winding (d - a along +B, b - a along +T => B x T = +N outward)
      const stride = radSegs + 1;
      for (let i = 0; i < tubSegs; i++) {
        for (let j = 0; j < radSegs; j++) {
          const a = baseV + i * stride + j;
          const b = a + stride;
          const c = b + 1;
          const d = a + 1;
          targetI.push(a, d, b, b, d, c);
        }
      }
    }

    function addBranch(pts, r0, r1, tubSegs, radSegs, withOutline, flareBase, inkScale) {
      appendTube(barkVerts, barkIdx, pts, r0, r1, tubSegs, radSegs, flareBase, inkScale);
      if (withOutline) appendTube(inkVerts, inkIdx, pts, r0, r1, tubSegs, radSegs, flareBase, inkScale);
    }

    // Main trunk
    addBranch([[0,-0.95,0],[0.28,3.2,0.08],[0.95,7.2,0.32],[2.05,11.2,0.72],[3.35,14.8,1.18],[4.35,16.9,1.54]], 1.44, 0.28, 26, 12, true, true, 1.0);
    // 6 Terrain-seated roots
    for (let ri = 0; ri < 6; ri++) {
      const ang = (ri / 6) * TAU + 0.28 + (n3Rng() - 0.5) * 0.28;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const wiggle = (n3Rng() - 0.5) * 0.65;
      const rLen = 2.6 + n3Rng() * 1.35;
      const x1 = ca * 1.18, z1 = sa * 1.18;
      const x2 = ca * rLen * 0.62 - sa * wiggle * 0.55, z2 = sa * rLen * 0.62 + ca * wiggle * 0.55;
      const x3 = ca * rLen - sa * wiggle, z3 = sa * rLen + ca * wiggle;
      const g1 = getTerrainHeight(treeX + x1, treeZ + z1) - treeY;
      const g2 = getTerrainHeight(treeX + x2, treeZ + z2) - treeY;
      const g3 = getTerrainHeight(treeX + x3, treeZ + z3) - treeY;
      addBranch([[ca * 0.52, 0.42 + n3Rng() * 0.22, sa * 0.52], [x1, g1 + 0.06, z1], [x2, g2 - 0.05, z2], [x3, g3 - 0.42, z3]], 0.42, 0.14, 14, 8, true, false, 0.42);
    }
    // 11 Limbs verbatim
    addBranch([[0.85,7.0,0.28],[-1.4,9.5,-0.4],[-4.0,11.4,-1.05],[-6.2,12.6,-1.35]], 0.64, 0.14, 12, 7, true, false, 1.0);
    addBranch([[-2.8,10.6,-0.78],[-4.2,12.9,0.9],[-5.1,14.2,2.1]], 0.30, 0.08, 12, 7, true, false, 1.0);
    addBranch([[-4.2,11.5,-1.08],[-5.8,13.4,-2.7],[-6.8,14.3,-3.5]], 0.24, 0.06, 12, 7, false, false, 1.0);
    addBranch([[1.45,9.0,0.50],[4.2,10.6,1.48],[7.1,11.8,2.40],[9.8,12.6,3.20]], 0.62, 0.13, 12, 7, true, false, 1.0);
    addBranch([[5.6,11.2,1.92],[7.0,13.5,0.5],[8.2,14.8,-0.6]], 0.30, 0.08, 12, 7, true, false, 1.0);
    addBranch([[7.1,11.8,2.40],[8.6,13.2,4.1],[9.9,14.0,5.0]], 0.22, 0.06, 12, 7, false, false, 1.0);
    addBranch([[1.85,10.6,0.66],[2.3,12.6,-2.0],[3.4,14.4,-3.8]], 0.48, 0.12, 12, 7, true, false, 1.0);
    addBranch([[2.5,12.9,-2.2],[1.1,14.8,-3.5],[0.2,15.8,-4.1]], 0.22, 0.06, 12, 7, false, false, 1.0);
    addBranch([[2.05,11.2,0.72],[3.7,13.0,3.2],[5.4,14.4,4.9]], 0.44, 0.11, 12, 7, true, false, 1.0);
    addBranch([[3.15,14.0,1.10],[5.0,16.0,1.75],[6.8,17.0,2.35]], 0.36, 0.09, 12, 7, true, false, 1.0);
    addBranch([[3.10,13.9,1.08],[1.4,16.2,0.35],[-0.2,17.4,-0.25]], 0.34, 0.09, 12, 7, true, false, 1.0);

    // 3) Procedural 512x512 foliageTex (exact 1:1 twigs, RNG stream & rgba8unorm direct sRGB)
    const fCv = document.createElement("canvas");
    fCv.width = 512; fCv.height = 512;
    const fCtx = fCv.getContext("2d", { willReadFrequently: true });
    fCtx.clearRect(0, 0, 512, 512);
    fCtx.strokeStyle = "rgba(42,34,28,0.85)";
    fCtx.lineCap = "round";
    for (let b = 0; b < 5; b++) {
      const a = -Math.PI * 0.5 + (b - 2) * 0.42 + (n3Rng() - 0.5) * 0.15;
      fCtx.lineWidth = 4.5 - Math.abs(b - 2) * 0.8;
      fCtx.beginPath();
      fCtx.moveTo(256, 360);
      fCtx.quadraticCurveTo(256 + Math.cos(a) * 90, 270 + Math.sin(a) * 70, 256 + Math.cos(a) * 165, 256 + Math.sin(a) * 145);
      fCtx.stroke();
    }
    for (let i = 0; i < 130; i++) {
      const a = n3Rng() * TAU;
      const dist = Math.pow(n3Rng(), 0.72) * 185;
      const cx = 256 + Math.cos(a) * dist;
      const cy = 246 + Math.sin(a) * dist * 0.78;
      const len = 28 + n3Rng() * 34;
      const wid = len * (0.28 + n3Rng() * 0.14);
      const rot = a + (n3Rng() - 0.5) * 0.9;
      const topBias = (260 - cy) / 200;
      fCtx.fillStyle = topBias > 0.25 ? "#7c9b5f" : (topBias > -0.15 ? "#587544" : "#33482b");
      fCtx.strokeStyle = "rgba(28,38,24,0.42)";
      fCtx.lineWidth = 0.85;
      fCtx.save();
      fCtx.translate(cx, cy);
      fCtx.rotate(rot);
      fCtx.beginPath();
      fCtx.moveTo(-len * 0.45, 0);
      fCtx.quadraticCurveTo(0, -wid, len * 0.55, 0);
      fCtx.quadraticCurveTo(0, wid, -len * 0.45, 0);
      fCtx.closePath();
      fCtx.fill();
      fCtx.stroke();
      fCtx.restore();
    }
    const foliageTex = createMipmappedTextureFromCanvas(device, fCv, "rgba8unorm", "AncientFoliageTex512");

    // 4) 13 crownCenters x 9 cards = 117 canopy cards
    const crownCenters = [
      { x: -6.0, y: 12.9, z: -1.3, s: 5.4 }, { x: -4.9, y: 14.5, z:  1.9, s: 4.8 },
      { x: -6.5, y: 14.4, z: -3.2, s: 4.2 }, { x:  9.5, y: 12.9, z:  3.1, s: 5.9 },
      { x:  8.0, y: 15.0, z: -0.4, s: 5.0 }, { x:  9.6, y: 14.2, z:  4.8, s: 4.6 },
      { x:  3.3, y: 14.6, z: -3.6, s: 5.2 }, { x:  0.4, y: 15.9, z: -3.9, s: 4.4 },
      { x:  5.2, y: 14.6, z:  4.6, s: 5.0 }, { x:  6.6, y: 17.3, z:  2.2, s: 6.1 },
      { x:  0.2, y: 17.5, z: -0.2, s: 5.6 }, { x:  4.2, y: 16.9, z:  1.4, s: 6.8 },
      { x:  3.2, y: 14.5, z:  0.9, s: 5.4 },
    ];
    const overallC = [3.4, 14.8, 0.9];
    const quadCorners = [
      [-0.5, -0.44, 0, 0, 0], [0.5, -0.44, 0, 1, 0],
      [ 0.5,  0.44, 0, 1, 1], [-0.5, 0.44, 0, 0, 1],
    ];
    const leafVerts = [], leafIdx = [];
    const tmpM = new Float32Array(16);

    for (let ci = 0; ci < crownCenters.length; ci++) {
      const cc = crownCenters[ci];
      for (let k = 0; k < 9; k++) {
        const px = cc.x + (n3Rng() - 0.5) * cc.s * 0.48;
        const py = cc.y + (n3Rng() - 0.5) * cc.s * 0.30;
        const pz = cc.z + (n3Rng() - 0.5) * cc.s * 0.48;
        const rx = (n3Rng() - 0.5) * 0.90;
        const ry = (k / 9) * Math.PI + (n3Rng() - 0.5) * 0.55;
        const rz = (n3Rng() - 0.5) * 0.65 - 0.12;
        const cs = cc.s * (0.78 + n3Rng() * 0.44);
        const sy = cs * (0.74 + n3Rng() * 0.28);
        composeEulerXYZMatrix(tmpM, 0, px, py, pz, rx, ry, rz, cs, sy, 1.0);

        const baseI = leafVerts.length / 9;
        for (let q = 0; q < 4; q++) {
          const c = quadCorners[q];
          const vx = tmpM[0] * c[0] + tmpM[4] * c[1] + tmpM[12];
          const vy = tmpM[1] * c[0] + tmpM[5] * c[1] + tmpM[13];
          const vz = tmpM[2] * c[0] + tmpM[6] * c[1] + tmpM[14];
          let nx = vx - overallC[0], ny = vy - overallC[1], nz = vz - overallC[2];
          let d = Math.hypot(nx, ny, nz) || 1;
          nx /= d; ny /= d; nz /= d;
          ny = Math.max(0.20, ny * 0.85 + 0.32);
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
          const ao = clamp((d - 2.0) / 7.8, 0.46, 1.0);
          leafVerts.push(treeX + vx, treeY + vy, treeZ + vz, nx, ny, nz, c[3], c[4], ao);
        }
        leafIdx.push(baseI, baseI + 1, baseI + 2, baseI, baseI + 2, baseI + 3);
      }
    }

    // Upload buffers (Uint32 for bark/ink, Uint16 for leaf)
    const barkVData = new Float32Array(barkVerts), barkIData = new Uint32Array(barkIdx);
    const inkVData = new Float32Array(inkVerts),   inkIData = new Uint32Array(inkIdx);
    const leafVData = new Float32Array(leafVerts);
    const leafCount = leafIdx.length;
    if (leafIdx.length % 2 !== 0) leafIdx.push(0);
    const leafIData = new Uint16Array(leafIdx);

    const mkBuf = (label, data, usage) => {
      const b = device.createBuffer({ label, size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(b, 0, data);
      return b;
    };
    const barkVBO = mkBuf("TreeBarkVBO", barkVData, GPUBufferUsage.VERTEX);
    const barkIBO = mkBuf("TreeBarkIBO", barkIData, GPUBufferUsage.INDEX);
    const inkVBO  = mkBuf("TreeInkVBO",  inkVData,  GPUBufferUsage.VERTEX);
    const inkIBO  = mkBuf("TreeInkIBO",  inkIData,  GPUBufferUsage.INDEX);
    const leafVBO = mkBuf("TreeLeafVBO", leafVData, GPUBufferUsage.VERTEX);
    const leafIBO = mkBuf("TreeLeafIBO", leafIData, GPUBufferUsage.INDEX);

    const treeBGL = device.createBindGroupLayout({
      label: "AncientTreeBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      ],
    });
    const treeBG = device.createBindGroup({
      label: "AncientTreeBG",
      layout: treeBGL,
      entries: [
        { binding: 0, resource: barkTex.createView() },
        { binding: 1, resource: foliageTex.createView() },
      ],
    });
    const treeMod = device.createShaderModule({ label: "AncientTreeWGSL", code: WGSL.ancientTree });
    const treeLayout = device.createPipelineLayout({ bindGroupLayouts: [globalBGL, treeBGL] });

    const barkVLayout = [{
      arrayStride: 40,
      attributes: [
        { shaderLocation: 0, offset: 0,  format: "float32x3" },
        { shaderLocation: 1, offset: 12, format: "float32x3" },
        { shaderLocation: 2, offset: 24, format: "float32x2" },
        { shaderLocation: 3, offset: 32, format: "float32x2" },
      ],
    }];
    const barkPipe = device.createRenderPipeline({
      label: "TreeBarkPipeline",
      layout: treeLayout,
      vertex: { module: treeMod, entryPoint: "vsBark", buffers: barkVLayout },
      fragment: { module: treeMod, entryPoint: "fsBark", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });
    const barkInkPipe = device.createRenderPipeline({
      label: "TreeBarkInkPipeline",
      layout: treeLayout,
      vertex: { module: treeMod, entryPoint: "vsBarkInk", buffers: barkVLayout },
      fragment: {
        module: treeMod,
        entryPoint: "fsBarkInk",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "front" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
    });
    const leafPipe = device.createRenderPipeline({
      label: "TreeLeafPipeline",
      layout: treeLayout,
      vertex: {
        module: treeMod,
        entryPoint: "vsLeaf",
        buffers: [{
          arrayStride: 36,
          attributes: [
            { shaderLocation: 0, offset: 0,  format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x3" },
            { shaderLocation: 2, offset: 24, format: "float32x2" },
            { shaderLocation: 3, offset: 32, format: "float32" },
          ],
        }],
      },
      fragment: { module: treeMod, entryPoint: "fsLeaf", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    const treeCullY = getTerrainHeight(34.0, -64.0) + 12.0;
    const isAncientTreeVisible = (ctx) => {
      if (!ctx || !ctx.frustumPlanes || !ctx.optimizer || !ctx.optimizer.getPreset().frustumCull) return true;
      return isSphereInFrustum(ctx.frustumPlanes, 34.0, treeCullY, -64.0, 17.5);
    };
    engine.registerRenderPass("world:treeBark", EARLY_Z_LAYERS.NEAR_OPAQUE_3D_MID, (rPass, ctx) => {
      if (!isAncientTreeVisible(ctx)) return;
      rPass.setPipeline(barkPipe);
      rPass.setBindGroup(1, treeBG);
      rPass.setVertexBuffer(0, barkVBO);
      rPass.setIndexBuffer(barkIBO, "uint32");
      rPass.drawIndexed(barkIData.length);
    });
    engine.registerRenderPass("world:treeLeaves", EARLY_Z_LAYERS.NEAR_OPAQUE_3D_MID + 0.5, (rPass, ctx) => {
      if (!isAncientTreeVisible(ctx)) return;
      rPass.setPipeline(leafPipe);
      rPass.setBindGroup(1, treeBG);
      rPass.setVertexBuffer(0, leafVBO);
      rPass.setIndexBuffer(leafIBO, "uint16");
      rPass.drawIndexed(leafCount);
    });
    engine.registerRenderPass("world:treeBarkInk", EARLY_Z_LAYERS.SKY_BACKGROUND + 6, (rPass, ctx) => {
      if (!isAncientTreeVisible(ctx)) return;
      rPass.setPipeline(barkInkPipe);
      rPass.setBindGroup(1, treeBG);
      rPass.setVertexBuffer(0, inkVBO);
      rPass.setIndexBuffer(inkIBO, "uint32");
      rPass.drawIndexed(inkIData.length);
    });

    // Real-time directional shadow pass for Ancient Tree trunk + canopy
    if (shadowPassBGL && typeof WGSL !== "undefined" && WGSL.dirShadowCaster && typeof engine.registerShadowPass === "function") {
      const treeShadowMod = device.createShaderModule({
        label: "AncientTreeDirShadowWGSL",
        code: WGSL.dirShadowCaster,
      });
      const treeShadowLayout = device.createPipelineLayout({
        label: "AncientTreeDirShadowLayout",
        bindGroupLayouts: [shadowPassBGL],
      });
      const barkShadowPipe = device.createRenderPipeline({
        label: "TreeBarkDirShadowPipe",
        layout: treeShadowLayout,
        vertex: {
          module: treeShadowMod,
          entryPoint: "vsStaticShadow",
          buffers: [{
            arrayStride: 40,
            attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }],
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: {
          format: "depth32float",
          depthWriteEnabled: true,
          depthCompare: "less",
          depthBias: 2,
          depthBiasSlopeScale: 2.0,
        },
      });
      const leafShadowPipe = device.createRenderPipeline({
        label: "TreeLeafDirShadowPipe",
        layout: treeShadowLayout,
        vertex: {
          module: treeShadowMod,
          entryPoint: "vsStaticShadow",
          buffers: [{
            arrayStride: 36,
            attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }],
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: {
          format: "depth32float",
          depthWriteEnabled: true,
          depthCompare: "less",
          depthBias: 2,
          depthBiasSlopeScale: 2.0,
        },
      });
      engine.registerShadowPass((shadowPass, ctx) => {
        const sc = ctx && ctx.shadowCascade;
        if (sc) {
          const pad = sc.halfExtent + 36.0;
          if (Math.abs(34.0 - sc.cx) > pad || Math.abs(-64.0 - sc.cz) > pad) return;
        }
        shadowPass.setPipeline(barkShadowPipe);
        shadowPass.setVertexBuffer(0, barkVBO);
        shadowPass.setIndexBuffer(barkIBO, "uint32");
        shadowPass.drawIndexed(barkIData.length);

        shadowPass.setPipeline(leafShadowPipe);
        shadowPass.setVertexBuffer(0, leafVBO);
        shadowPass.setIndexBuffer(leafIBO, "uint16");
        shadowPass.drawIndexed(leafCount);
      });
    }

    return { treeX, treeY, treeZ };
  }

  // ---- 4C. SUN SHAFTS / GOD RAYS (SYSTEM A: 4 TREE RAYS + SYSTEM B: 5 MONSOON SHAFTS) ----
  function createSunShaftsSystem(engine) {
    const { device, format, globalBGL } = engine.gpu;
    const sunN = engine.activeLight.sunDir;
    const gTree = getTerrainHeight(34.0, -64.0);

    // System A: 4 crossed tapered world-space quads around (34, -64)
    let rax = sunN[0] * 0.62, ray = Math.max(0.75, sunN[1]), raz = sunN[2] * 0.62;
    const rl = Math.hypot(rax, ray, raz) || 1;
    rax /= rl; ray /= rl; raz /= rl;

    const shaftDefs = [
      { ox: -1.8, oz:  1.4, wTop: 4.8, wBot: 9.2,  h: 34.0, rotY:  0.25, phase: 0.0 },
      { ox:  2.6, oz: -1.2, wTop: 5.2, wBot: 10.4, h: 36.0, rotY:  1.72, phase: 1.9 },
      { ox: -0.4, oz: -2.4, wTop: 3.8, wBot: 7.6,  h: 31.0, rotY: -0.78, phase: 3.7 },
      { ox:  4.2, oz:  2.2, wTop: 4.2, wBot: 8.4,  h: 33.0, rotY:  0.95, phase: 5.1 },
    ];
    const rayVerts = [];
    for (let i = 0; i < shaftDefs.length; i++) {
      const sd = shaftDefs[i];
      const hx = Math.cos(sd.rotY), hz = Math.sin(sd.rotY);
      // side = normalize(rayAxis x horiz)
      let sx = ray * hz, sy = raz * hx - rax * hz, sz = -ray * hx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      // norm = normalize(side x rayAxis)
      let nx = sy * raz - sz * ray, ny = sz * rax - sx * raz, nz = sx * ray - sy * rax;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;

      const bx = 34.0 + sd.ox, by = gTree - 0.6, bz = -64.0 + sd.oz;
      const tx = bx + rax * sd.h, ty = by + ray * sd.h, tz = bz + raz * sd.h;
      const hb = sd.wBot * 0.5, ht = sd.wTop * 0.5;
      const bl = [bx - sx * hb, by - sy * hb, bz - sz * hb];
      const br = [bx + sx * hb, by + sy * hb, bz + sz * hb];
      const tl = [tx - sx * ht, ty - sy * ht, tz - sz * ht];
      const tr = [tx + sx * ht, ty + sy * ht, tz + sz * ht];
      const pushV = (p, u, v) => rayVerts.push(p[0], p[1], p[2], nx, ny, nz, u, v, sd.phase);
      pushV(bl, 0, 0); pushV(br, 1, 0); pushV(tr, 1, 1);
      pushV(bl, 0, 0); pushV(tr, 1, 1); pushV(tl, 0, 1);
    }
    const rayVData = new Float32Array(rayVerts);
    const rayVBO = device.createBuffer({ label: "TreeGodRaysVBO", size: rayVData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(rayVBO, 0, rayVData);

    // System B: 5 Morning Monsoon Sun Shafts (Plane(14, 58) instanced)
    const msQuad = new Float32Array([
      -7, -29, 0, 0, 0,  7, -29, 0, 1, 0,  7, 29, 0, 1, 1,
      -7, -29, 0, 0, 0,  7,  29, 0, 1, 1, -7, 29, 0, 0, 1,
    ]);
    const msInst = new Float32Array([
      -42, -55, 1.15, 0.0,
      -12, -72, 1.45, 1.4,
       18, -60, 1.00, 2.8,
       46, -48, 1.30, 4.1,
        4, -88, 1.65, 5.2,
    ]);
    const msQuadVBO = device.createBuffer({ label: "MonsoonShaftQuadVBO", size: msQuad.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(msQuadVBO, 0, msQuad);
    const msInstVBO = device.createBuffer({ label: "MonsoonShaftInstVBO", size: msInst.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(msInstVBO, 0, msInst);

    const shaftMod = device.createShaderModule({ label: "SunShaftsWGSL", code: WGSL.sunShafts });
    const shaftLayout = device.createPipelineLayout({ bindGroupLayouts: [globalBGL] });
    const additiveBlend = {
      color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
      alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
    };

    const treeRayPipe = device.createRenderPipeline({
      label: "TreeGodRaysPipeline",
      layout: shaftLayout,
      vertex: {
        module: shaftMod,
        entryPoint: "vsTreeRay",
        buffers: [{
          arrayStride: 36,
          attributes: [
            { shaderLocation: 0, offset: 0,  format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x3" },
            { shaderLocation: 2, offset: 24, format: "float32x3" },
          ],
        }],
      },
      fragment: { module: shaftMod, entryPoint: "fsTreeRay", targets: [{ format, blend: additiveBlend }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
    });

    const monsoonShaftPipe = device.createRenderPipeline({
      label: "MonsoonSunShaftsPipeline",
      layout: shaftLayout,
      vertex: {
        module: shaftMod,
        entryPoint: "vsMonsoonShaft",
        buffers: [
          {
            arrayStride: 20,
            stepMode: "vertex",
            attributes: [
              { shaderLocation: 0, offset: 0,  format: "float32x3" },
              { shaderLocation: 1, offset: 12, format: "float32x2" },
            ],
          },
          {
            arrayStride: 16,
            stepMode: "instance",
            attributes: [{ shaderLocation: 2, offset: 0, format: "float32x4" }],
          },
        ],
      },
      fragment: { module: shaftMod, entryPoint: "fsMonsoonShaft", targets: [{ format, blend: additiveBlend }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
    });

    const rayTreeY = getTerrainHeight(34.0, -64.0) + 12.0;
    engine.registerRenderPass("vfx:sunShafts", EARLY_Z_LAYERS.TRANSPARENT_VFX, (rPass, ctx) => {
      const doCull = !!(ctx && ctx.frustumPlanes && ctx.optimizer && ctx.optimizer.getPreset().frustumCull);
      if (!doCull || isSphereInFrustum(ctx.frustumPlanes, 34.0, rayTreeY, -64.0, 20.0)) {
        rPass.setPipeline(treeRayPipe);
        rPass.setVertexBuffer(0, rayVBO);
        rPass.draw(rayVData.length / 9);
      }

      rPass.setPipeline(monsoonShaftPipe);
      rPass.setVertexBuffer(0, msQuadVBO);
      rPass.setVertexBuffer(1, msInstVBO);
      rPass.draw(6, 5);
    });

    return { treeRayCount: 4, monsoonShaftCount: 5 };
  }


