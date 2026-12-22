  // ================= game/16_hero_character.js =================
  // ================= GAME STEP 5: SHARED ANIME CHARACTER BATCHER & R16 HERO =================
  const _charTmpMat = new Float32Array(16);

  function charMatIdentity(out) {
    out[0] = 1;  out[1] = 0;  out[2] = 0;  out[3] = 0;
    out[4] = 0;  out[5] = 1;  out[6] = 0;  out[7] = 0;
    out[8] = 0;  out[9] = 0;  out[10] = 1; out[11] = 0;
    out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
    return out;
  }

  function charMatCopy(out, src) {
    for (let i = 0; i < 16; i++) out[i] = src[i];
    return out;
  }

  function charMatMul(out, a, b) {
    const a00 = a[0],  a01 = a[1],  a02 = a[2],  a03 = a[3];
    const a10 = a[4],  a11 = a[5],  a12 = a[6],  a13 = a[7];
    const a20 = a[8],  a21 = a[9],  a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    for (let c = 0; c < 4; c++) {
      const o = c * 4;
      const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
      out[o]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
      out[o + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
      out[o + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
      out[o + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
    }
    return out;
  }

  function charMatTRS(out, px, py, pz, rx, ry, rz, sx, sy, sz) {
    const cx = Math.cos(rx), sxr = Math.sin(rx);
    const cy = Math.cos(ry), syr = Math.sin(ry);
    const cz = Math.cos(rz), szr = Math.sin(rz);
    const m00 = cy * cz,                    m01 = -cy * szr,                  m02 = syr;
    const m10 = sxr * syr * cz + cx * szr,  m11 = -sxr * syr * szr + cx * cz, m12 = -sxr * cy;
    const m20 = -cx * syr * cz + sxr * szr, m21 = cx * syr * szr + sxr * cz,  m22 = cx * cy;
    out[0]  = m00 * sx; out[1]  = m10 * sx; out[2]  = m20 * sx; out[3]  = 0;
    out[4]  = m01 * sy; out[5]  = m11 * sy; out[6]  = m21 * sy; out[7]  = 0;
    out[8]  = m02 * sz; out[9]  = m12 * sz; out[10] = m22 * sz; out[11] = 0;
    out[12] = px;       out[13] = py;       out[14] = pz;       out[15] = 1;
    return out;
  }

  function charMatChild(out, parent, px, py, pz, rx, ry, rz, sx, sy, sz) {
    charMatTRS(_charTmpMat, px, py, pz, rx, ry, rz, sx, sy, sz);
    return charMatMul(out, parent, _charTmpMat);
  }

  // ---- FALLBACK INSTANCED ANIME CHARACTER BATCHER (used only if js/engine/char_batcher.js is absent) ----
  function _fallbackCreateCharBatcher(device, format, globalBGL, maxBoxes, maxSpheres) {
    const capBoxes = Math.max(16, maxBoxes | 0);
    const capSpheres = Math.max(16, maxSpheres | 0);
    const capTBoxes = Math.max(32, Math.ceil(capBoxes * 0.25));
    const capTSpheres = Math.max(32, Math.ceil(capSpheres * 0.25));

    // 1) Watertight 3-Segment Beveled / Chamfered Unit Block (exact [-0.5, 0.5]^3 bounds)
    function buildUnitBox() {
      const h = 0.5;
      const r = 0.088;
      const c = h - r;
      const segs = 3;

      const coords = [];
      for (let k = segs; k >= 0; k--) {
        const t = Math.tan((k / segs) * (Math.PI * 0.25));
        coords.push(-(c + r * t));
      }
      for (let k = 0; k <= segs; k++) {
        const t = Math.tan((k / segs) * (Math.PI * 0.25));
        coords.push(c + r * t);
      }
      const gridN = coords.length;

      const faces = [
        { rx:  1, ry: 0, rz:  0, ux: 0, uy: 1, uz:  0, nx:  0, ny:  0, nz:  1 },
        { rx: -1, ry: 0, rz:  0, ux: 0, uy: 1, uz:  0, nx:  0, ny:  0, nz: -1 },
        { rx:  0, ry: 0, rz: -1, ux: 0, uy: 1, uz:  0, nx:  1, ny:  0, nz:  0 },
        { rx:  0, ry: 0, rz:  1, ux: 0, uy: 1, uz:  0, nx: -1, ny:  0, nz:  0 },
        { rx:  1, ry: 0, rz:  0, ux: 0, uy: 0, uz: -1, nx:  0, ny:  1, nz:  0 },
        { rx:  1, ry: 0, rz:  0, ux: 0, uy: 0, uz:  1, nx:  0, ny: -1, nz:  0 },
      ];

      const verts = [];
      const indices = [];

      for (let f = 0; f < faces.length; f++) {
        const fc = faces[f];
        const baseVert = verts.length / 6;

        for (let j = 0; j < gridN; j++) {
          const v = coords[j];
          for (let i = 0; i < gridN; i++) {
            const u = coords[i];
            const qx = fc.nx * h + fc.rx * u + fc.ux * v;
            const qy = fc.ny * h + fc.ry * u + fc.uy * v;
            const qz = fc.nz * h + fc.rz * u + fc.uz * v;

            const cxp = qx < -c ? -c : (qx > c ? c : qx);
            const cyp = qy < -c ? -c : (qy > c ? c : qy);
            const czp = qz < -c ? -c : (qz > c ? c : qz);

            let dx = qx - cxp;
            let dy = qy - cyp;
            let dz = qz - czp;
            const len = Math.hypot(dx, dy, dz);
            if (len > 1e-6) {
              dx /= len;
              dy /= len;
              dz /= len;
            } else {
              dx = fc.nx;
              dy = fc.ny;
              dz = fc.nz;
            }

            const px = cxp + dx * r;
            const py = cyp + dy * r;
            const pz = czp + dz * r;
            verts.push(px, py, pz, dx, dy, dz);
          }
        }

        for (let j = 0; j < gridN - 1; j++) {
          for (let i = 0; i < gridN - 1; i++) {
            const v00 = baseVert + j * gridN + i;
            const v10 = v00 + 1;
            const v01 = v00 + gridN;
            const v11 = v01 + 1;
            indices.push(v00, v10, v11, v00, v11, v01);
          }
        }
      }

      const indexCount = indices.length;
      if (indices.length % 2 !== 0) indices.push(0);
      return {
        verts: new Float32Array(verts),
        indices: new Uint16Array(indices),
        indexCount,
      };
    }

    const unitBox = buildUnitBox();
    const boxVerts = unitBox.verts;
    const boxIndices = unitBox.indices;
    const boxIndexCount = unitBox.indexCount;

    const boxVbo = device.createBuffer({ label: "CharUnitBoxVBO", size: boxVerts.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(boxVbo, 0, boxVerts);
    const boxIbo = device.createBuffer({ label: "CharUnitBoxIBO", size: boxIndices.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(boxIbo, 0, boxIndices);

    // 2) Unit UV Sphere (12x8, r=0.5, padded even Uint16 index count)
    const wSeg = 12, hSeg = 8, radius = 0.5;
    const spVerts = [];
    for (let iy = 0; iy <= hSeg; iy++) {
      const phi = (iy / hSeg) * Math.PI;
      const sinP = Math.sin(phi), cosP = Math.cos(phi);
      for (let ix = 0; ix <= wSeg; ix++) {
        const theta = (ix / wSeg) * TAU;
        const nx = -Math.cos(theta) * sinP;
        const ny = cosP;
        const nz = Math.sin(theta) * sinP;
        spVerts.push(nx * radius, ny * radius, nz * radius, nx, ny, nz);
      }
    }
    const spIdx = [];
    for (let iy = 0; iy < hSeg; iy++) {
      for (let ix = 0; ix < wSeg; ix++) {
        const a = iy * (wSeg + 1) + ix;
        const b = a + 1;
        const c = (iy + 1) * (wSeg + 1) + ix;
        const d = c + 1;
        if (iy !== 0) spIdx.push(a, c, b);
        if (iy !== hSeg - 1) spIdx.push(b, c, d);
      }
    }
    const sphereIndexCount = spIdx.length;
    if (spIdx.length % 2 !== 0) spIdx.push(0);
    const spVertArr = new Float32Array(spVerts);
    const spIdxArr = new Uint16Array(spIdx);

    const sphereVbo = device.createBuffer({ label: "CharUnitSphereVBO", size: spVertArr.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(sphereVbo, 0, spVertArr);
    const sphereIbo = device.createBuffer({ label: "CharUnitSphereIBO", size: spIdxArr.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(sphereIbo, 0, spIdxArr);

    // 3) Explicit PipelineLayout & 3 Pipelines (opaque, inverted-hull ink, translucent)
    const shaderMod = device.createShaderModule({
      label: "AnimeCharacterWGSL",
      code: WGSL.animeCharacter,
    });
    const pipeLayout = device.createPipelineLayout({
      label: "AnimeCharPipeLayout",
      bindGroupLayouts: [globalBGL],
    });

    const vertexBuffers = [
      {
        arrayStride: 24,
        stepMode: "vertex",
        attributes: [
          { shaderLocation: 0, offset: 0,  format: "float32x3" },
          { shaderLocation: 1, offset: 12, format: "float32x3" },
        ],
      },
      {
        arrayStride: 96,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 2, offset: 0,  format: "float32x4" },
          { shaderLocation: 3, offset: 16, format: "float32x4" },
          { shaderLocation: 4, offset: 32, format: "float32x4" },
          { shaderLocation: 5, offset: 48, format: "float32x4" },
          { shaderLocation: 6, offset: 64, format: "float32x4" },
          { shaderLocation: 7, offset: 80, format: "float32x4" },
        ],
      },
    ];

    const opaquePipe = device.createRenderPipeline({
      label: "AnimeCharOpaquePipe",
      layout: pipeLayout,
      vertex: { module: shaderMod, entryPoint: "vsMain", buffers: vertexBuffers },
      fragment: { module: shaderMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    const inkPipe = device.createRenderPipeline({
      label: "AnimeCharInkPipe",
      layout: pipeLayout,
      vertex: { module: shaderMod, entryPoint: "vsInk", buffers: vertexBuffers },
      fragment: { module: shaderMod, entryPoint: "fsInk", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "front", frontFace: "ccw" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    const translucentPipe = device.createRenderPipeline({
      label: "AnimeCharTranslucentPipe",
      layout: pipeLayout,
      vertex: { module: shaderMod, entryPoint: "vsMain", buffers: vertexBuffers },
      fragment: {
        module: shaderMod,
        entryPoint: "fsTranslucent",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
    });

    // 4) Zero-GC Instance Staging & GPU Buffers (24 floats = 96B per instance)
    const boxData = new Float32Array(capBoxes * 24);
    const sphereData = new Float32Array(capSpheres * 24);
    const tBoxData = new Float32Array(capTBoxes * 24);
    const tSphereData = new Float32Array(capTSpheres * 24);

    const boxInstBuf = device.createBuffer({ label: "CharBoxInstBuf", size: boxData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    const sphereInstBuf = device.createBuffer({ label: "CharSphereInstBuf", size: sphereData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    const tBoxInstBuf = device.createBuffer({ label: "CharTransBoxInstBuf", size: tBoxData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    const tSphereInstBuf = device.createBuffer({ label: "CharTransSphereInstBuf", size: tSphereData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });

    let boxCount = 0;
    let sphereCount = 0;
    let tBoxCount = 0;
    let tSphereCount = 0;

    function writeInstance(arr, idx, m16, r, g, b, a, rim, emissive, inkScale, topGrad) {
      const o = idx * 24;
      for (let i = 0; i < 16; i++) arr[o + i] = m16[i];
      arr[o + 16] = r;
      arr[o + 17] = g;
      arr[o + 18] = b;
      arr[o + 19] = a;
      arr[o + 20] = rim;
      arr[o + 21] = emissive;
      arr[o + 22] = inkScale;
      arr[o + 23] = topGrad;
    }

    function reset() {
      boxCount = 0;
      sphereCount = 0;
      tBoxCount = 0;
      tSphereCount = 0;
    }

    function pushBox(m16, r, g, b, lodAlpha, rim, emissive, inkScale, topGrad) {
      if (boxCount >= capBoxes) return;
      writeInstance(
        boxData, boxCount++, m16, r, g, b,
        lodAlpha === undefined ? 1.0 : lodAlpha,
        rim === undefined ? 0.25 : rim,
        emissive === undefined ? 0.0 : emissive,
        inkScale === undefined ? 1.0 : inkScale,
        topGrad === undefined ? 0.0 : topGrad
      );
    }

    function pushSphere(m16, r, g, b, lodAlpha, rim, emissive, inkScale, topGrad) {
      if (sphereCount >= capSpheres) return;
      writeInstance(
        sphereData, sphereCount++, m16, r, g, b,
        lodAlpha === undefined ? 1.0 : lodAlpha,
        rim === undefined ? 0.25 : rim,
        emissive === undefined ? 0.0 : emissive,
        inkScale === undefined ? 1.0 : inkScale,
        topGrad === undefined ? 0.0 : topGrad
      );
    }

    function pushTranslucentBox(m16, r, g, b, alpha, rim, emissive) {
      if (tBoxCount >= capTBoxes) return;
      writeInstance(
        tBoxData, tBoxCount++, m16, r, g, b,
        alpha === undefined ? 0.5 : alpha,
        rim === undefined ? 0.22 : rim,
        emissive === undefined ? 0.0 : emissive,
        0.0, 0.0
      );
    }

    function pushTranslucentSphere(m16, r, g, b, alpha, rim, emissive) {
      if (tSphereCount >= capTSpheres) return;
      writeInstance(
        tSphereData, tSphereCount++, m16, r, g, b,
        alpha === undefined ? 0.5 : alpha,
        rim === undefined ? 0.22 : rim,
        emissive === undefined ? 0.0 : emissive,
        0.0, 0.0
      );
    }

    function upload() {
      if (boxCount > 0) device.queue.writeBuffer(boxInstBuf, 0, boxData, 0, boxCount * 24);
      if (sphereCount > 0) device.queue.writeBuffer(sphereInstBuf, 0, sphereData, 0, sphereCount * 24);
      if (tBoxCount > 0) device.queue.writeBuffer(tBoxInstBuf, 0, tBoxData, 0, tBoxCount * 24);
      if (tSphereCount > 0) device.queue.writeBuffer(tSphereInstBuf, 0, tSphereData, 0, tSphereCount * 24);
    }

    function drawOpaque(rPass) {
      if (boxCount === 0 && sphereCount === 0) return;

      rPass.setPipeline(opaquePipe);
      if (boxCount > 0) {
        rPass.setVertexBuffer(0, boxVbo);
        rPass.setVertexBuffer(1, boxInstBuf);
        rPass.setIndexBuffer(boxIbo, "uint16");
        rPass.drawIndexed(boxIndexCount, boxCount, 0, 0, 0);
      }
      if (sphereCount > 0) {
        rPass.setVertexBuffer(0, sphereVbo);
        rPass.setVertexBuffer(1, sphereInstBuf);
        rPass.setIndexBuffer(sphereIbo, "uint16");
        rPass.drawIndexed(sphereIndexCount, sphereCount, 0, 0, 0);
      }

      rPass.setPipeline(inkPipe);
      if (boxCount > 0) {
        rPass.setVertexBuffer(0, boxVbo);
        rPass.setVertexBuffer(1, boxInstBuf);
        rPass.setIndexBuffer(boxIbo, "uint16");
        rPass.drawIndexed(boxIndexCount, boxCount, 0, 0, 0);
      }
      if (sphereCount > 0) {
        rPass.setVertexBuffer(0, sphereVbo);
        rPass.setVertexBuffer(1, sphereInstBuf);
        rPass.setIndexBuffer(sphereIbo, "uint16");
        rPass.drawIndexed(sphereIndexCount, sphereCount, 0, 0, 0);
      }
    }

    function drawTranslucent(rPass) {
      if (tBoxCount === 0 && tSphereCount === 0) return;

      rPass.setPipeline(translucentPipe);
      if (tBoxCount > 0) {
        rPass.setVertexBuffer(0, boxVbo);
        rPass.setVertexBuffer(1, tBoxInstBuf);
        rPass.setIndexBuffer(boxIbo, "uint16");
        rPass.drawIndexed(boxIndexCount, tBoxCount, 0, 0, 0);
      }
      if (tSphereCount > 0) {
        rPass.setVertexBuffer(0, sphereVbo);
        rPass.setVertexBuffer(1, tSphereInstBuf);
        rPass.setIndexBuffer(sphereIbo, "uint16");
        rPass.drawIndexed(sphereIndexCount, tSphereCount, 0, 0, 0);
      }
    }

    return {
      reset,
      pushBox,
      pushSphere,
      pushTranslucentBox,
      pushTranslucentSphere,
      upload,
      drawOpaque,
      drawTranslucent,
      getBoxCount: () => boxCount,
      getSphereCount: () => sphereCount,
      getTranslucentBoxCount: () => tBoxCount,
      getTranslucentSphereCount: () => tSphereCount,
    };
  }

  if (typeof createCharBatcher !== "function") {
    window.createCharBatcher = _fallbackCreateCharBatcher;
  }

  // ---- FEMALE R16 HERO CHARACTER SYSTEM (142cm, 39kg, 4.85 heads) — 1:1 PORT ----
  function createHeroCharacterSystem(engine) {
    const { device, format, globalBGL, shadowPassBGL } = engine.gpu;
    // Use Specialist 1's extended 6-primitive batcher when loaded, else built-in fallback
    const _batcherFactory =
      (window.ToramCharBatcher && typeof window.ToramCharBatcher.create === "function")
        ? window.ToramCharBatcher.create
        : (typeof createCharBatcher === "function" ? createCharBatcher : _fallbackCreateCharBatcher);
    const useHeroHybrid4x = (engine.gpu.sampleCount === 1 && typeof engine.registerHeroHybridPass === "function");
    const heroSampleCount = useHeroHybrid4x ? 4 : engine.gpu.sampleCount;
    const batcher = _batcherFactory(device, format, globalBGL, 2200, 320, 320, 128, 256, shadowPassBGL, heroSampleCount);
    if (shadowPassBGL && typeof batcher.initShadowPipeline === "function") {
      batcher.initShadowPipeline(shadowPassBGL);
    }
    if (!useHeroHybrid4x && typeof batcher.enableZPrePass === "function" && typeof engine.registerZPrePass === "function") {
      batcher.enableZPrePass();
      engine.registerZPrePass((zPass) => batcher.drawZPrePass(zPass));
    }
    const faceDecalRenderer = (typeof createFaceDecalRenderer === "function")
      ? createFaceDecalRenderer(device, format, globalBGL, heroSampleCount)
      : null;

    // Optional GPU-skinned GLB Hero Renderer (assets/models/planar_puppet_c/planar_puppet_c.glb)
    // Auto-loads when served over HTTP; falls back transparently to procedural R16 when offline / ?hero=r16.
    const _heroQueryMode = (typeof window !== "undefined" && window.location)
      ? new URLSearchParams(window.location.search).get("hero")
      : null;
    const _savedGlbPref = (typeof localStorage !== "undefined")
      ? localStorage.getItem("toram_hero_glb")
      : null;
    let glbPuppetEnabled = (_heroQueryMode !== "r16") && (_savedGlbPref !== "0");
    const glbHeroRenderer = (window.ToramGlbHero && typeof window.ToramGlbHero.create === "function" && typeof WGSL !== "undefined" && WGSL.skinnedGlb)
      ? window.ToramGlbHero.create(device, format, globalBGL, shadowPassBGL, heroSampleCount)
      : null;
    if (glbHeroRenderer && glbPuppetEnabled && typeof window !== "undefined" && window.location && window.location.protocol !== "file:") {
      glbHeroRenderer.loadFromUrl(window.ToramGlbHero.DEFAULT_GLB_URL);
    }

    if (typeof window.__USE_HEAVY_ANIM_SOLVER__ === "undefined") {
      window.__USE_HEAVY_ANIM_SOLVER__ = true;
    }
    if (typeof window.__HIDE_SWORD__ === "undefined") {
      window.__HIDE_SWORD__ = !window.__USE_HEAVY_ANIM_SOLVER__;
    }

    // Exact Female R16 Fallback Biometrics (Biometrics.computeSkeletonPlan(142, 1.0037, 4.85, "Female", LEG_SCULPT_DEFAULTS))
    const fallbackBIO = Object.freeze({
      ankleY: 0.0625,
      kneeY: 0.3738,
      pelvisY: 0.5992,
      waistY: 0.6758,
      chestY: 0.9477,
      shoulderY: 1.0507,
      neckY: 1.0682,
      headCenterY: 1.2736,
      headWorldY: 1.2055,
      headSize: 0.2477,
      shoulderHalfW: 0.1675,
      waistHalfW: 0.1058,
      hipHalfW: 0.1324,
      hipXAbs: 0.0793,
      waistW: 0.2195,
      waistD: 0.1236,
      shoulderTopW: 0.2305,
      shoulderTopD: 0.1265,
      hipBotW: 0.2333,
      hipBotD: 0.1297,
      shoulderX: 0.1480,
      armW: 0.0723,
      armD: 0.0694,
      upperArmLen: 0.2867,
      lowerArmLen: 0.2066,
      handLen: 0.0689,
      thighLen: 0.2254,
      shinLen: 0.3113,
      legW: 0.0984,
      footLen: 0.1686,
    });

    // Obtain skeleton biometrics from Specialist 3 (ToramHeroBodyOutfit) when loaded,
    // and populate flat R16 kinematic aliases while preserving nested landmarksY/limbLengths/widths/r16.
    const rawSk = (window.ToramHeroBodyOutfit && typeof window.ToramHeroBodyOutfit.computeSkeleton === "function")
      ? window.ToramHeroBodyOutfit.computeSkeleton()
      : null;
    const sk = rawSk ? rawSk : Object.assign({}, fallbackBIO);
    if (rawSk) {
      const L = rawSk.landmarksY || {};
      const LB = rawSk.limbLengths || {};
      const W = rawSk.widths || {};
      const R = rawSk.r16 || {};
      if (sk.ankleY === undefined)        sk.ankleY        = L.ankleY ?? fallbackBIO.ankleY;
      if (sk.kneeY === undefined)         sk.kneeY         = L.kneeY ?? fallbackBIO.kneeY;
      if (sk.pelvisY === undefined)       sk.pelvisY       = L.pelvisY ?? fallbackBIO.pelvisY;
      if (sk.waistY === undefined)        sk.waistY        = L.waistY ?? fallbackBIO.waistY;
      if (sk.chestY === undefined)        sk.chestY        = L.chestY ?? fallbackBIO.chestY;
      if (sk.shoulderY === undefined)     sk.shoulderY     = L.shoulderY ?? fallbackBIO.shoulderY;
      if (sk.neckY === undefined)         sk.neckY         = L.neckY ?? fallbackBIO.neckY;
      if (sk.headCenterY === undefined)   sk.headCenterY   = L.headCenterY ?? fallbackBIO.headCenterY;
      if (sk.headSize === undefined)      sk.headSize      = R.headSize ?? (rawSk.headRadius ? rawSk.headRadius * 1.6915 : fallbackBIO.headSize);
      if (sk.shoulderHalfW === undefined) sk.shoulderHalfW = W.shoulderHalfW ?? fallbackBIO.shoulderHalfW;
      if (sk.waistHalfW === undefined)    sk.waistHalfW    = W.waistHalfW ?? fallbackBIO.waistHalfW;
      if (sk.hipHalfW === undefined)      sk.hipHalfW      = W.hipHalfW ?? fallbackBIO.hipHalfW;
      if (sk.hipXAbs === undefined)       sk.hipXAbs       = W.hipXAbs ?? R.hipXAbs ?? fallbackBIO.hipXAbs;
      if (sk.waistW === undefined)        sk.waistW        = R.waistW ?? fallbackBIO.waistW;
      if (sk.waistD === undefined)        sk.waistD        = R.waistD ?? fallbackBIO.waistD;
      if (sk.shoulderTopW === undefined)  sk.shoulderTopW  = R.shoulderTopW ?? fallbackBIO.shoulderTopW;
      if (sk.shoulderTopD === undefined)  sk.shoulderTopD  = R.shoulderTopD ?? fallbackBIO.shoulderTopD;
      if (sk.hipBotW === undefined)       sk.hipBotW       = R.pelvisBotW ?? fallbackBIO.hipBotW;
      if (sk.hipBotD === undefined)       sk.hipBotD       = R.pelvisBotD ?? fallbackBIO.hipBotD;
      if (sk.shoulderX === undefined)     sk.shoulderX     = R.shoulderX ?? fallbackBIO.shoulderX;
      if (sk.armW === undefined)          sk.armW          = R.armW ?? W.armW ?? fallbackBIO.armW;
      if (sk.armD === undefined)          sk.armD          = R.armD ?? W.armD ?? fallbackBIO.armD;
      if (sk.upperArmLen === undefined)   sk.upperArmLen   = LB.upperArmLen ?? fallbackBIO.upperArmLen;
      if (sk.lowerArmLen === undefined)   sk.lowerArmLen   = R.lowerArmLen ?? LB.lowerArmLen ?? fallbackBIO.lowerArmLen;
      if (sk.handLen === undefined)       sk.handLen       = R.handLen ?? LB.handLen ?? fallbackBIO.handLen;
      if (sk.thighLen === undefined)      sk.thighLen      = LB.thighLen ?? fallbackBIO.thighLen;
      if (sk.shinLen === undefined)       sk.shinLen       = LB.shinLen ?? fallbackBIO.shinLen;
      if (sk.legW === undefined)          sk.legW          = R.legW ?? W.legW ?? fallbackBIO.legW;
      if (sk.footLen === undefined)       sk.footLen       = R.footLen ?? LB.footLen ?? fallbackBIO.footLen;
    }

    // ---- HERO MODEL PROPORTIONS (Single source: HERO_MODEL_BASE + localStorage override) ----
    const HERO_MODEL_STORAGE_KEY = "toram_hero_model_v1";
    const HERO_MODEL_LIMITS = Object.freeze({
      headScale: [0.78, 1.45],
      torsoLength: [0.82, 1.25],
      armLength: [0.80, 1.28],
      legLength: [0.78, 1.30],
      shoulderWidth: [0.75, 1.40],
      waistWidth: [0.70, 1.35],
      legThickness: [0.72, 1.40],
      bladeLength: [0.65, 1.55],
      bladeWidth: [0.70, 1.45],
      bladeThickness: [0.70, 1.50],
      eyeScale: [0.75, 1.35],
      mouthScale: [0.70, 1.40],
      ahogeScale: [0.00, 1.60],
    });
    const HERO_MODEL_DEFAULT_BASE = Object.freeze({
      version: 1,
      preset: "default",
      proportions: Object.freeze({
        headScale: 1.0,
        torsoLength: 1.0,
        armLength: 1.0,
        legLength: 1.0,
        shoulderWidth: 1.0,
        waistWidth: 1.0,
        legThickness: 1.0,
        bladeLength: 1.0,
        bladeWidth: 1.0,
        bladeThickness: 1.0,
      }),
      faceScales: Object.freeze({
        eyeScale: 1.0,
        mouthScale: 1.0,
        ahogeScale: 1.0,
      }),
    });
    const _modelBaseRef = (typeof HERO_MODEL_BASE !== "undefined" && HERO_MODEL_BASE)
      ? HERO_MODEL_BASE
      : ((typeof window !== "undefined" && window.HERO_MODEL_BASE) ? window.HERO_MODEL_BASE : HERO_MODEL_DEFAULT_BASE);
    function clampModelNum(key, v, fallback) {
      const lim = HERO_MODEL_LIMITS[key];
      const n = Number(v);
      const val = Number.isFinite(n) ? n : (Number.isFinite(fallback) ? fallback : 1.0);
      return lim ? clamp(val, lim[0], lim[1]) : val;
    }
    const modelProps = {
      headScale: 1.0,
      torsoLength: 1.0,
      armLength: 1.0,
      legLength: 1.0,
      shoulderWidth: 1.0,
      waistWidth: 1.0,
      legThickness: 1.0,
      bladeLength: 1.0,
      bladeWidth: 1.0,
      bladeThickness: 1.0,
      eyeScale: 1.0,
      mouthScale: 1.0,
      ahogeScale: 1.0,
      preset: "default",
    };
    function _readSavedHeroModelCfg() {
      let ov = null;
      try {
        const raw = (typeof localStorage !== "undefined") ? localStorage.getItem(HERO_MODEL_STORAGE_KEY) : null;
        if (raw) ov = JSON.parse(raw);
      } catch (_) {}
      const bp = (_modelBaseRef && _modelBaseRef.proportions) || {};
      const bf = (_modelBaseRef && _modelBaseRef.faceScales) || {};
      const op = (ov && ov.proportions) || {};
      const of = (ov && ov.faceScales) || {};
      return {
        preset: (ov && typeof ov.preset === "string") ? ov.preset : ((_modelBaseRef && _modelBaseRef.preset) || "default"),
        proportions: {
          headScale: clampModelNum("headScale", op.headScale ?? bp.headScale, 1.0),
          torsoLength: clampModelNum("torsoLength", op.torsoLength ?? bp.torsoLength, 1.0),
          armLength: clampModelNum("armLength", op.armLength ?? bp.armLength, 1.0),
          legLength: clampModelNum("legLength", op.legLength ?? bp.legLength, 1.0),
          shoulderWidth: clampModelNum("shoulderWidth", op.shoulderWidth ?? bp.shoulderWidth, 1.0),
          waistWidth: clampModelNum("waistWidth", op.waistWidth ?? bp.waistWidth, 1.0),
          legThickness: clampModelNum("legThickness", op.legThickness ?? bp.legThickness, 1.0),
          bladeLength: clampModelNum("bladeLength", op.bladeLength ?? bp.bladeLength, 1.0),
          bladeWidth: clampModelNum("bladeWidth", op.bladeWidth ?? bp.bladeWidth, 1.0),
          bladeThickness: clampModelNum("bladeThickness", op.bladeThickness ?? bp.bladeThickness, 1.0),
        },
        faceScales: {
          eyeScale: clampModelNum("eyeScale", of.eyeScale ?? bf.eyeScale, 1.0),
          mouthScale: clampModelNum("mouthScale", of.mouthScale ?? bf.mouthScale, 1.0),
          ahogeScale: clampModelNum("ahogeScale", of.ahogeScale ?? bf.ahogeScale, 1.0),
        },
      };
    }
    const _baseHeadSize = sk.headSize;
    const _baseLandmarks = {
      ankleY: sk.ankleY, kneeY: sk.kneeY, pelvisY: sk.pelvisY, waistY: sk.waistY,
      chestY: sk.chestY, shoulderY: sk.shoulderY, neckY: sk.neckY, headCenterY: sk.headCenterY,
      upperArmLen: sk.upperArmLen, lowerArmLen: sk.lowerArmLen, thighLen: sk.thighLen, shinLen: sk.shinLen,
    };
    const _animFaceEngineRef = { eyeScale: 1.0, mouthScale: 1.0 };
    const _animHairSculptRef = { ahogeScale: 1.0 };

    // Exact 1:1 Reference Palette (toram_morning_hq_grass.html state + buildR16BlockyCharacter)
    const PAL = Object.freeze({
      skin: hexToRgb3("#f7cbb0"),
      shirt: hexToRgb3("#dfd8c8"),
      shirtLight: hexToRgb3("#eae3d5"),
      shirtPlacket: hexToRgb3("#cec5b2"),
      sleeveCuff: hexToRgb3("#8c7a64"),
      pocket: hexToRgb3("#8c7a64"),
      pocketTrim: hexToRgb3("#756655"),
      bowTie: hexToRgb3("#4a3222"),
      bowTieDark: hexToRgb3("#2c221c"),
      pants: hexToRgb3("#2d3138"),
      pantsSeam: hexToRgb3("#3d434d"),
      pantsHem: hexToRgb3("#2c221c"),
      accent: hexToRgb3("#8c7a64"),
      leather: hexToRgb3("#4a3222"),
      darkLeather: hexToRgb3("#2c221c"),
      gold: hexToRgb3("#d4a853"),
      collar: hexToRgb3("#34302d"),
      bootUpper: hexToRgb3("#8c7a64"),
      bootCollar: hexToRgb3("#4a3222"),
      bootSole: hexToRgb3("#2c221c"),
      hair: hexToRgb3("#1c1f28"),
      hairTipRed: hexToRgb3("#dc2626"),
      gauntletRed: hexToRgb3("#be123c"),
      gauntletGlow: hexToRgb3("#ff2e66"),
      gauntletSteel: hexToRgb3("#3f3f46"),
      gauntletSteelHi: hexToRgb3("#52525b"),
      charmWhite: hexToRgb3("#e2e8f0"),
      eyeLeft: hexToRgb3("#22d3ee"),   // Cyan (+X, anatomical left, viewer's right)
      eyeRight: hexToRgb3("#f59e0b"),  // Gold (-X, anatomical right, viewer's left)
      sclera: [0.96, 0.97, 0.99],
      pupil: [0.06, 0.07, 0.09],
      eyeGlint: [1.0, 1.0, 1.0],
      eyelash: hexToRgb3("#161820"),
      eyebrow: hexToRgb3("#1c1f28"),
      mouth: hexToRgb3("#9c5a52"),
      blush: hexToRgb3("#f29c9f"),
      glassesFrame: hexToRgb3("#1e2028"),
      glassesLens: hexToRgb3("#93c5fd"),
      blade: hexToRgb3("#e4edf7"),
      fuller: hexToRgb3("#3a424e"),
      guard: hexToRgb3("#cfa968"),
    });

    // ---- HELPER WRAPPERS AROUND BATCHER (INTEGRATION CONTRACT WITH SPECIALISTS 1, 2, 3) ----
    const mPart = new Float32Array(16);

    function pushPartBox(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, rim, emissive, inkScale, topGrad) {
      charMatChild(mPart, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
      batcher.pushBox(mPart, col[0], col[1], col[2], 1.0, rim, emissive, inkScale, topGrad);
    }

    function pushPartSphere(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, rim, emissive, inkScale, topGrad) {
      charMatChild(mPart, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
      batcher.pushSphere(mPart, col[0], col[1], col[2], 1.0, rim, emissive, inkScale, topGrad);
    }

    function pushPartCylinder(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, rim, emissive, inkScale, topGrad) {
      charMatChild(mPart, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
      if (typeof batcher.pushCylinder === "function") {
        batcher.pushCylinder(mPart, col[0], col[1], col[2], rim, emissive, inkScale, topGrad, 1.0);
      } else {
        batcher.pushBox(mPart, col[0], col[1], col[2], 1.0, rim, emissive, inkScale, topGrad);
      }
    }

    function pushPartTorus(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, rim, emissive, inkScale, topGrad) {
      charMatChild(mPart, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
      if (typeof batcher.pushTorus === "function") {
        batcher.pushTorus(mPart, col[0], col[1], col[2], rim, emissive, inkScale, topGrad, 1.0);
      } else {
        batcher.pushBox(mPart, col[0], col[1], col[2], 1.0, rim, emissive, inkScale, topGrad);
      }
    }

    function pushPartHairStrand(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, rim, emissive, inkScale, topGrad) {
      charMatChild(mPart, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
      if (typeof batcher.pushHairStrand === "function") {
        batcher.pushHairStrand(mPart, col[0], col[1], col[2], rim, emissive, inkScale, topGrad, 1.0);
      } else {
        batcher.pushBox(mPart, col[0], col[1], col[2], 1.0, rim, emissive, inkScale, topGrad);
      }
    }

    // Supports both part-offset form (parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, alpha, rim, emissive)
    // and direct matrix form (m16, r, g, b, alpha, rim, emissive)
    function pushTranslucentBox(a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13) {
      if (arguments.length >= 11 && typeof a1 === "number") {
        charMatChild(mPart, a0, a1, a2, a3, a4, a5, a6, a7, a8, a9);
        batcher.pushTranslucentBox(mPart, a10[0], a10[1], a10[2], a11, a12, a13);
      } else {
        batcher.pushTranslucentBox(a0, a1, a2, a3, a4, a5, a6);
      }
    }

    function pushTranslucentSphere(a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13) {
      if (arguments.length >= 11 && typeof a1 === "number") {
        charMatChild(mPart, a0, a1, a2, a3, a4, a5, a6, a7, a8, a9);
        batcher.pushTranslucentSphere(mPart, a10[0], a10[1], a10[2], a11, a12, a13);
      } else {
        batcher.pushTranslucentSphere(a0, a1, a2, a3, a4, a5, a6);
      }
    }

    function registerCustomMesh(meshData, maxInstances) {
      if (typeof batcher.registerCustomMesh === "function") {
        return batcher.registerCustomMesh(meshData, maxInstances);
      }
      return -1;
    }

    function pushPartCustomMesh(meshId, parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, rim, emissive, inkScale, topGrad) {
      charMatChild(mPart, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
      if (meshId >= 0 && typeof batcher.pushCustomMesh === "function") {
        batcher.pushCustomMesh(meshId, mPart, col[0], col[1], col[2], rim, emissive, inkScale, topGrad, 1.0);
      } else {
        batcher.pushBox(mPart, col[0], col[1], col[2], 1.0, rim, emissive, inkScale, topGrad);
      }
    }

    function registerFaceTexture(key, canvas, curved) {
      if (faceDecalRenderer && typeof faceDecalRenderer.registerTexture === "function") {
        faceDecalRenderer.registerTexture(key, canvas, !!curved);
        return true;
      }
      return false;
    }

    function pushFaceDecal(key, parent, px, py, pz, rx, ry, rz, sx, sy, sz, alpha) {
      if (!faceDecalRenderer || typeof faceDecalRenderer.pushDecal !== "function") return;
      charMatChild(mPart, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
      faceDecalRenderer.pushDecal(key, mPart, 1.0, 1.0, 1.0, alpha === undefined ? 1.0 : alpha);
    }

    function setOutfitTextures(canvases) {
      if (batcher && typeof batcher.setOutfitTextures === "function") {
        batcher.setOutfitTextures(canvases);
      }
    }

    const helpers = Object.freeze({
      batcher,
      faceDecalRenderer,
      PAL,
      registerCustomMesh,
      pushPartCustomMesh,
      setOutfitTextures,
      registerFaceTexture,
      pushFaceDecal,
      pushPartBox,
      pushPartSphere,
      pushPartCylinder,
      pushPartTorus,
      pushPartHairStrand,
      pushTranslucentBox,
      pushTranslucentSphere,
      charMatChild,
      charMatTRS,
      charMatMul,
      charMatIdentity,
      charMatCopy,
      hexToRgb3,
      clamp,
      smoothstep,
      dampVal,
    });

    // Instantiate Specialist 2 (Hair & Face) and Specialist 3 (Body & Outfit) if loaded
    const hairFace = (window.ToramHeroHairFace && typeof window.ToramHeroHairFace.create === "function")
      ? window.ToramHeroHairFace.create(helpers)
      : null;
    const bodyOutfit = (window.ToramHeroBodyOutfit && typeof window.ToramHeroBodyOutfit.create === "function")
      ? window.ToramHeroBodyOutfit.create(helpers)
      : null;

    // ---- PREALLOCATED ZERO-GC R16 HIERARCHICAL BONE MATRICES ----
    const mRoot       = new Float32Array(16);
    const mHips       = new Float32Array(16);
    const mChest      = new Float32Array(16);
    const mNeck       = new Float32Array(16);
    const mHeadPivot  = new Float32Array(16);
    const mHead       = new Float32Array(16);
    const mShoulderL  = new Float32Array(16);
    const mElbowL     = new Float32Array(16);
    const mHandL      = new Float32Array(16);
    const mShoulderR  = new Float32Array(16);
    const mElbowR     = new Float32Array(16);
    const mHandR      = new Float32Array(16);
    const mHipL       = new Float32Array(16);
    const mKneeL      = new Float32Array(16);
    const mFootL      = new Float32Array(16);
    const mHipR       = new Float32Array(16);
    const mKneeR      = new Float32Array(16);
    const mFootR      = new Float32Array(16);
    const mSword      = new Float32Array(16);
    const mSwordL     = new Float32Array(16);
    const mCharm      = new Float32Array(16);
    const mHairRoot   = new Float32Array(16);
    const mStrand     = new Float32Array(16);
    const mAhogeBase  = new Float32Array(16);
    const mAhogeTip   = new Float32Array(16);

    const swordBaseWorld = new Float32Array(3);
    const swordTipWorld  = new Float32Array(3);
    const swordBaseWorldL = new Float32Array(3);
    const swordTipWorldL  = new Float32Array(3);
    const handRWorld     = new Float32Array(3);
    const handLWorld     = new Float32Array(3);

    // ---- 1:1 ANIMATION KERNEL (toram_morning_hq_grass.html lines 7007-7260) ----
    const DEFAULT_SWORD_PITCH = Math.PI * 0.46;

    function easeOutCubic(x) {
      const inv = 1.0 - clamp(x, 0.0, 1.0);
      return 1.0 - inv * inv * inv;
    }

    function softClamp(v, lo, hi) {
      return v < lo ? lo : (v > hi ? hi : v);
    }

    function wrapAngle(a) {
      let r = a;
      while (r > Math.PI) r -= TAU;
      while (r < -Math.PI) r += TAU;
      return r;
    }

    function dampAngle(cur, target, dt, speed) {
      const diff = wrapAngle(target - cur);
      return cur + diff * (1.0 - Math.exp(-speed * dt));
    }

    // Exact 1:1 evalStrikePhase from toram_morning_hq_grass.html (lines 7071-7084)
    function evalStrikePhase(t, windupEnd, strikeEnd, followEnd, out) {
      const res = out || { windup: 0, strike: 0, arcPeak: 0, follow: 0, recover: 0 };
      const p = clamp(t, 0.0, 1.0);
      const wEnd = clamp(windupEnd === undefined ? 0.22 : windupEnd, 1e-3, 0.997);
      const sEnd = clamp(strikeEnd === undefined ? 0.56 : strikeEnd, wEnd + 1e-3, 0.998);
      const fEnd = clamp(followEnd === undefined ? 0.82 : followEnd, sEnd + 1e-3, 0.999);
      res.windup = smoothstep(0.0, wEnd, p);
      const strikeLin = clamp((p - wEnd) / (sEnd - wEnd), 0.0, 1.0);
      res.strike = easeOutCubic(strikeLin);
      res.arcPeak = Math.sin(strikeLin * Math.PI);
      res.follow = smoothstep(sEnd, fEnd, p);
      res.recover = smoothstep(fEnd, 1.0, p);
      return res;
    }

    // Exact 1:1 solveTwoHandLeftArm from toram_morning_hq_grass.html (lines 7085-7116)
    function solveTwoHandLeftArm(rightArmX, rightArmY, rightArmZ, rightElbowX, rightWristX, blendWeight, out) {
      const res = out || { armX: 0, armY: 0, armZ: 0, elbowX: 0, wristX: 0, wristZ: 0 };
      const rArmX = Number.isFinite(rightArmX) ? rightArmX : 0.0;
      const rArmY = Number.isFinite(rightArmY) ? rightArmY : 0.0;
      const rArmZ = Number.isFinite(rightArmZ) ? rightArmZ : 0.0;
      const rElbowX = Number.isFinite(rightElbowX) ? rightElbowX : -0.15;
      const rWristX = Number.isFinite(rightWristX) ? rightWristX : 0.0;
      const w = Number.isFinite(blendWeight) ? clamp(blendWeight, 0.0, 1.0) : 0.0;
      const guardArmX = -0.95;
      const guardArmY = -0.32;
      const guardArmZ = 0.26;
      const guardElbowX = -1.15;
      const guardWristX = 0.06;
      const guardWristZ = -0.08;
      const overheadLift = rArmX < -1.2 ? -rArmX - 1.2 : 0.0;
      const absRZa = rArmZ < 0 ? -rArmZ : rArmZ;
      const reachAcross = rArmY < 0 ? -rArmY : 0.0;
      const coupArmX = softClamp(rArmX * 0.92 + 0.08, -2.65, 1.15);
      const coupArmY = softClamp(-0.56 + rArmY * 0.54, -1.25, 0.35);
      const coupArmZ = softClamp(0.18 - absRZa * 0.26 + overheadLift * 0.14, -0.12, 0.65);
      const coupElbowX = softClamp(rElbowX * 0.88 - 0.14 - reachAcross * 0.12, -2.15, -0.18);
      const coupWristX = softClamp(rWristX * 0.78, -0.85, 0.85);
      const coupWristZ = 0.12;
      const invW = 1.0 - w;
      res.armX = guardArmX * invW + coupArmX * w;
      res.armY = guardArmY * invW + coupArmY * w;
      res.armZ = guardArmZ * invW + coupArmZ * w;
      res.elbowX = guardElbowX * invW + coupElbowX * w;
      res.wristX = guardWristX * invW + coupWristX * w;
      res.wristZ = guardWristZ * invW + coupWristZ * w;
      return res;
    }

    // Exact 1:1 clampHumanoidPose from toram_morning_hq_grass.html (lines 7117-7152)
    function clampHumanoidPose(pose) {
      pose.hipRx = softClamp(pose.hipRx, -0.85, 1.05);
      pose.hipRy = softClamp(pose.hipRy, -1.55, 1.55);
      pose.hipRz = softClamp(pose.hipRz, -0.55, 0.55);
      pose.chRx  = softClamp(pose.chRx,  -0.85, 1.15);
      pose.chRy  = softClamp(pose.chRy,  -1.65, 1.65);
      pose.chRz  = softClamp(pose.chRz,  -0.55, 0.55);
      pose.nkRx  = softClamp(pose.nkRx,  -0.55, 0.65);
      pose.nkRy  = softClamp(pose.nkRy,  -0.85, 0.85);
      pose.nkRz  = softClamp(pose.nkRz,  -0.40, 0.40);
      pose.hdRx  = softClamp(pose.hdRx,  -0.65, 0.70);
      pose.hdRy  = softClamp(pose.hdRy,  -1.15, 1.15);
      pose.hdRz  = softClamp(pose.hdRz,  -0.45, 0.45);
      pose.aLRx  = softClamp(pose.aLRx,  -3.05, 1.35);
      pose.aLRy  = softClamp(pose.aLRy,  -1.65, 1.65);
      pose.aLRz  = softClamp(pose.aLRz,  -0.65, 1.85);
      pose.aRRx  = softClamp(pose.aRRx,  -3.05, 1.35);
      pose.aRRy  = softClamp(pose.aRRy,  -1.65, 1.65);
      pose.aRRz  = softClamp(pose.aRRz,  -1.85, 0.65);
      pose.eLRx  = softClamp(pose.eLRx,  -2.35, -0.02);
      pose.eRRx  = softClamp(pose.eRRx,  -2.35, -0.02);
      pose.hLRx  = softClamp(pose.hLRx,  -1.15, 1.15);
      pose.hLRz  = softClamp(pose.hLRz,  -0.95, 0.95);
      pose.hRRx  = softClamp(pose.hRRx,  -1.15, 1.15);
      pose.hRRz  = softClamp(pose.hRRz,  -0.95, 0.95);
      pose.lLRx  = softClamp(pose.lLRx,  -1.45, 1.25);
      pose.lLRz  = softClamp(pose.lLRz,  -0.25, 0.75);
      pose.lRRx  = softClamp(pose.lRRx,  -1.45, 1.25);
      pose.lRRz  = softClamp(pose.lRRz,  -0.75, 0.25);
      pose.kLRx  = softClamp(pose.kLRx,   0.00, 2.25);
      pose.kRRx  = softClamp(pose.kRRx,   0.00, 2.25);
      pose.fLRx  = softClamp(pose.fLRx,  -0.85, 0.95);
      pose.fRRx  = softClamp(pose.fRRx,  -0.85, 0.95);
      return pose;
    }

    // Persistent damped pose buffers (1:1 createPoseBuffer / resetPoseBuffer lines 7153-7234)
    function makePoseBuffer(baseHipY) {
      return {
        hipX: 0, hipY: baseHipY, hipZ: 0,
        hipRx: 0, hipRy: 0, hipRz: 0,
        chRx: 0, chRy: 0, chRz: 0,
        nkRx: 0, nkRy: 0, nkRz: 0,
        hdRx: 0, hdRy: 0, hdRz: 0,
        aLRx: 0, aLRy: 0, aLRz: 0.15,
        aRRx: 0, aRRy: 0, aRRz: -0.15,
        eLRx: -0.15, eRRx: -0.15,
        hLRx: 0, hLRz: 0,
        hRRx: 0, hRRy: 0, hRRz: 0,
        lLRx: 0, lLRz: 0.015,
        lRRx: 0, lRRz: -0.015,
        kLRx: 0.02, kRRx: 0.02,
        fLRx: 0, fLRz: -0.015,
        fRRx: 0, fRRz: 0.015,
        swordPitch: DEFAULT_SWORD_PITCH,
        swordRoll: 0,
        spin: 0,
        flipPitch: 0,
        leapY: 0,
      };
    }

    function resetPoseBuffer(pose, baseHipY) {
      pose.hipX = 0; pose.hipY = baseHipY; pose.hipZ = 0;
      pose.hipRx = 0; pose.hipRy = 0; pose.hipRz = 0;
      pose.chRx = 0; pose.chRy = 0; pose.chRz = 0;
      pose.nkRx = 0; pose.nkRy = 0; pose.nkRz = 0;
      pose.hdRx = 0; pose.hdRy = 0; pose.hdRz = 0;
      pose.aLRx = 0; pose.aLRy = 0; pose.aLRz = 0.15;
      pose.aRRx = 0; pose.aRRy = 0; pose.aRRz = -0.15;
      pose.eLRx = -0.15; pose.eRRx = -0.15;
      pose.hLRx = 0; pose.hLRz = 0;
      pose.hRRx = 0; pose.hRRy = 0; pose.hRRz = 0;
      pose.lLRx = 0; pose.lLRz = 0.015;
      pose.lRRx = 0; pose.lRRz = -0.015;
      pose.kLRx = 0.02; pose.kRRx = 0.02;
      pose.fLRx = 0; pose.fLRz = -0.015;
      pose.fRRx = 0; pose.fRRz = 0.015;
      pose.swordPitch = DEFAULT_SWORD_PITCH;
      pose.swordRoll = 0;
      pose.spin = 0;
      pose.flipPitch = 0;
      pose.leapY = 0;
      return pose;
    }

    let restHipY = sk.pelvisY;
    function applyModelProportions(cfg) {
      const srcP = (cfg && cfg.proportions) || cfg || {};
      const srcF = (cfg && cfg.faceScales) || cfg || {};
      modelProps.headScale = clampModelNum("headScale", srcP.headScale, modelProps.headScale);
      modelProps.torsoLength = clampModelNum("torsoLength", srcP.torsoLength, modelProps.torsoLength);
      modelProps.armLength = clampModelNum("armLength", srcP.armLength, modelProps.armLength);
      modelProps.legLength = clampModelNum("legLength", srcP.legLength, modelProps.legLength);
      modelProps.shoulderWidth = clampModelNum("shoulderWidth", srcP.shoulderWidth, modelProps.shoulderWidth);
      modelProps.waistWidth = clampModelNum("waistWidth", srcP.waistWidth, modelProps.waistWidth);
      modelProps.legThickness = clampModelNum("legThickness", srcP.legThickness, modelProps.legThickness);
      modelProps.bladeLength = clampModelNum("bladeLength", srcP.bladeLength, modelProps.bladeLength);
      modelProps.bladeWidth = clampModelNum("bladeWidth", srcP.bladeWidth, modelProps.bladeWidth);
      modelProps.bladeThickness = clampModelNum("bladeThickness", srcP.bladeThickness, modelProps.bladeThickness);
      modelProps.eyeScale = clampModelNum("eyeScale", srcF.eyeScale, modelProps.eyeScale);
      modelProps.mouthScale = clampModelNum("mouthScale", srcF.mouthScale, modelProps.mouthScale);
      modelProps.ahogeScale = clampModelNum("ahogeScale", srcF.ahogeScale, modelProps.ahogeScale);
      if (cfg && typeof cfg.preset === "string") modelProps.preset = cfg.preset;

      const bodyMod = (typeof window !== "undefined") ? window.ToramHeroBodyOutfit : null;
      const computed = (bodyMod && typeof bodyMod.computeSkeleton === "function")
        ? bodyMod.computeSkeleton({
            headScale: modelProps.headScale,
            modelProps: {
              legLength: modelProps.legLength,
              torsoLength: modelProps.torsoLength,
              armLength: modelProps.armLength,
              shoulderWidth: modelProps.shoulderWidth,
              waistWidth: modelProps.waistWidth,
              legThickness: modelProps.legThickness,
            },
          })
        : null;
      if (computed) {
        const L = computed.landmarksY || {};
        const LB = computed.limbLengths || {};
        const R = computed.r16 || {};
        if (sk.landmarksY && computed.landmarksY) Object.assign(sk.landmarksY, computed.landmarksY);
        if (sk.limbLengths && computed.limbLengths) Object.assign(sk.limbLengths, computed.limbLengths);
        if (sk.r16 && computed.r16) Object.assign(sk.r16, computed.r16);
        sk.ankleY = L.ankleY ?? _baseLandmarks.ankleY;
        sk.kneeY = L.kneeY ?? _baseLandmarks.kneeY;
        sk.pelvisY = L.pelvisY ?? _baseLandmarks.pelvisY;
        sk.waistY = L.waistY ?? _baseLandmarks.waistY;
        sk.chestY = L.chestY ?? _baseLandmarks.chestY;
        sk.shoulderY = L.shoulderY ?? _baseLandmarks.shoulderY;
        sk.neckY = L.neckY ?? _baseLandmarks.neckY;
        sk.headCenterY = L.headCenterY ?? _baseLandmarks.headCenterY;
        sk.headSize = (R.headSize ?? _baseHeadSize) * modelProps.headScale;
        sk.upperArmLen = LB.upperArmLen ?? (_baseLandmarks.upperArmLen * modelProps.armLength);
        sk.lowerArmLen = R.lowerArmLen ?? LB.lowerArmLen ?? (_baseLandmarks.lowerArmLen * modelProps.armLength);
        sk.thighLen = LB.thighLen ?? (_baseLandmarks.thighLen * modelProps.legLength);
        sk.shinLen = LB.shinLen ?? (_baseLandmarks.shinLen * modelProps.legLength);
      } else {
        sk.pelvisY = _baseLandmarks.ankleY + (_baseLandmarks.pelvisY - _baseLandmarks.ankleY) * modelProps.legLength;
        sk.thighLen = _baseLandmarks.thighLen * modelProps.legLength;
        sk.shinLen = _baseLandmarks.shinLen * modelProps.legLength;
        sk.waistY = sk.pelvisY + (_baseLandmarks.waistY - _baseLandmarks.pelvisY) * modelProps.torsoLength;
        sk.chestY = sk.pelvisY + (_baseLandmarks.chestY - _baseLandmarks.pelvisY) * modelProps.torsoLength;
        sk.shoulderY = sk.pelvisY + (_baseLandmarks.shoulderY - _baseLandmarks.pelvisY) * modelProps.torsoLength;
        sk.neckY = sk.pelvisY + (_baseLandmarks.neckY - _baseLandmarks.pelvisY) * modelProps.torsoLength;
        sk.headSize = _baseHeadSize * modelProps.headScale;
        sk.upperArmLen = _baseLandmarks.upperArmLen * modelProps.armLength;
        sk.lowerArmLen = _baseLandmarks.lowerArmLen * modelProps.armLength;
      }
      restHipY = sk.pelvisY;
      _animFaceEngineRef.eyeScale = modelProps.eyeScale;
      _animFaceEngineRef.mouthScale = modelProps.mouthScale;
      _animHairSculptRef.ahogeScale = modelProps.ahogeScale;
      if (typeof animState !== "undefined" && animState) {
        animState.modelProps = modelProps;
        animState.faceEngine = _animFaceEngineRef;
        animState.hairSculpt = _animHairSculptRef;
        if (cfg && typeof cfg.solidMannequin === "boolean") {
          animState.solidMannequin = cfg.solidMannequin;
        }
      }
      return modelProps;
    }
    const targetPose = makePoseBuffer(restHipY);
    const curPose = makePoseBuffer(restHipY);
    const strikePhase = { windup: 0, strike: 0, arcPeak: 0, follow: 0, recover: 0 };
    const leftArmCoupled = { armX: 0, armY: 0, armZ: 0, elbowX: 0, wristX: 0, wristZ: 0 };

    // Phase 2 Heavy Greatsword Solvers (zero per-frame allocations)
    const _hasAnimMath = (typeof createExactInertializer === "function") && (typeof solveTwoBoneIK === "function");
    const inertHipY = _hasAnimMath ? createExactInertializer(0.08) : null;
    const inertChRy = _hasAnimMath ? createExactInertializer(0.065) : null;
    const inertSwordPitch = _hasAnimMath ? createExactInertializer(0.055) : null;
    const lagSpineYaw = _hasAnimMath ? createKinematicLagBuffer(32, 1.0 / 60.0) : null;
    const bladeRecoilSpring = _hasAnimMath ? createExactDamperSpring(0.06, 0.0) : null;
    const kneeCompressSpring = _hasAnimMath ? createExactDamperSpring(0.075, 0.0) : null;
    if (lagSpineYaw) lagSpineYaw.reset(0.0);
    const _inertOut = { x: 0, v: 0 };
    const swingCurveOut = { anticipation: 0, active: 0, velocityPeak: 0, followThrough: 0, recovery: 0, signedSwing: 0 };
    const footAnchorL = new Float32Array(3);
    const footAnchorR = new Float32Array(3);
    const _ikStepStartL = new Float32Array(3);
    const _ikStepStartR = new Float32Array(3);
    const footLocked = new Uint8Array(2);
    let _ikPrevStage = 0;
    let _ikSteppingPrev = 0;
    let _ikStepFootPrev = 0;
    const _ikOutL = new Float32Array(6);
    const _ikOutR = new Float32Array(6);
    const _ikAnglesL = new Float32Array(5);
    const _ikAnglesR = new Float32Array(5);
    const _ikSmoothL = new Float32Array(5);
    const _ikSmoothR = new Float32Array(5);
    let _ikSmoothInit = false;
    let _smoothPlantCorr = 0.0;
    let _ikBlend = 0.0;
    let prevHeavyStage = 0;
    let _kfClipActive = false;
    let _kfClipHasLegs = false;
    let _kfPrevAttackStage = 0;
    let _kfPrevMoveSeq = -1;
    let _kfPrevChargeReleaseSeq = 0;
    let _kfPrevPlungeAirHold = false;
    let _kfPrevLocomotionTag = 0; // 0=ground, 1=air, 2=dash, 3=attack
    let _prevSpinForIk = 0.0;
    let _spinIkWasLow = false;

    // Zero-Allocation 39-Channel C1 Critically-Damped Full-Rig PoseInertializer (Bolte/Orrick GDC 2018)
    // Eliminates ALL C0 position pops & C1 velocity snaps across idle/run <-> 12-move attacks, chains & cancels!
    const _inertKeys = [
      "hipX", "hipY", "hipZ", "hipRx", "hipRy", "hipRz",
      "chRx", "chRy", "chRz", "nkRx", "nkRy", "nkRz", "hdRx", "hdRy", "hdRz",
      "aLRx", "aLRy", "aLRz", "aRRx", "aRRy", "aRRz",
      "eLRx", "eRRx", "hLRx", "hLRz", "hRRx", "hRRz",
      "lLRx", "lLRz", "lRRx", "lRRz", "kLRx", "kRRx",
      "fLRx", "fLRz", "fRRx", "fRRz", "swordPitch", "swordRoll", "swordPitchL", "swordRollL",
    ];
    const combatPhysRig = (typeof createCombatPhysicsRig === "function") ? createCombatPhysicsRig({ enabled: true, strength: 1.0 }) : null;
    const _physTelem = { enabled: true, phaseCode: 0, bladeLagR: 0, bladeLagL: 0, torsoLag: 0, centrifugalLean: 0, maxOffsetMag: 0, bladeVelR: 0, bladeVelL: 0 };
    let _prevSpinForPhys = 0.0;
    if (typeof window !== "undefined") {
      window.__USE_COMBAT_PHYSICS__ = true;
      window.setCombatPhysics = (on) => {
        const v = !!on;
        window.__USE_COMBAT_PHYSICS__ = v;
        if (combatPhysRig) combatPhysRig.setEnabled(v);
        return v;
      };
    }
    const INERT_CH_COUNT = _inertKeys.length;
    const _inertOffX = new Float32Array(INERT_CH_COUNT);
    const _inertOffV = new Float32Array(INERT_CH_COUNT);
    const _inertPrevOut = new Float32Array(INERT_CH_COUNT);
    const _inertPrevVel = new Float32Array(INERT_CH_COUNT);
    const _inertPrevDst = new Float32Array(INERT_CH_COUNT);
    const _renderedPose = new Float32Array(INERT_CH_COUNT);
    const _renderedVel = new Float32Array(INERT_CH_COUNT);
    let _renderedInit = false;
    let _renderedSpin = 0.0, _renderedSpinVel = 0.0;
    let _renderedFlip = 0.0, _renderedFlipVel = 0.0;
    let _renderedLeap = 0.0, _renderedLeapVel = 0.0;
    let _spinOffX = 0.0, _spinOffV = 0.0;
    let _flipOffX = 0.0, _flipOffV = 0.0;
    let _leapOffX = 0.0, _leapOffV = 0.0;
    let _inertHalflife = 0.075;
    let _inertInit = false;
    let _inertMag = 0.0;

    function resetPoseInertializer(poseObj) {
      _inertOffX.fill(0.0);
      _inertOffV.fill(0.0);
      _inertPrevVel.fill(0.0);
      _renderedVel.fill(0.0);
      _spinOffX = 0.0; _spinOffV = 0.0;
      _flipOffX = 0.0; _flipOffV = 0.0;
      _leapOffX = 0.0; _leapOffV = 0.0;
      _renderedSpinVel = 0.0; _renderedFlipVel = 0.0; _renderedLeapVel = 0.0;
      _inertMag = 0.0;
      if (poseObj) {
        for (let i = 0; i < INERT_CH_COUNT; i++) {
          const v = Number.isFinite(poseObj[_inertKeys[i]]) ? poseObj[_inertKeys[i]] : 0.0;
          _inertPrevOut[i] = v;
          _inertPrevDst[i] = v;
          _renderedPose[i] = v;
        }
        _renderedSpin = Number.isFinite(poseObj.spin) ? poseObj.spin : 0.0;
        _renderedFlip = Number.isFinite(poseObj.flipPitch) ? poseObj.flipPitch : 0.0;
        _renderedLeap = Number.isFinite(poseObj.leapY) ? poseObj.leapY : 0.0;
        _inertInit = true;
        _renderedInit = true;
      }
    }

    function recordRenderedPose(poseObj, spinVal, dt) {
      const safeDt = Math.max(dt, 0.004);
      for (let i = 0; i < INERT_CH_COUNT; i++) {
        const v = Number.isFinite(poseObj[_inertKeys[i]]) ? poseObj[_inertKeys[i]] : 0.0;
        _renderedVel[i] = _renderedInit ? clamp((v - _renderedPose[i]) / safeDt, -14.0, 14.0) : 0.0;
        _renderedPose[i] = v;
      }
      const sp = Number.isFinite(spinVal) ? spinVal : 0.0;
      const fl = Number.isFinite(poseObj.flipPitch) ? poseObj.flipPitch : 0.0;
      const lp = Number.isFinite(poseObj.leapY) ? poseObj.leapY : 0.0;
      if (_renderedInit) {
        _renderedSpinVel = clamp(wrapAngle(sp - _renderedSpin) / safeDt, -18.0, 18.0);
        _renderedFlipVel = clamp(wrapAngle(fl - _renderedFlip) / safeDt, -18.0, 18.0);
        _renderedLeapVel = clamp((lp - _renderedLeap) / safeDt, -12.0, 12.0);
      } else {
        _renderedSpinVel = 0.0; _renderedFlipVel = 0.0; _renderedLeapVel = 0.0;
      }
      _renderedSpin = sp;
      _renderedFlip = fl;
      _renderedLeap = lp;
      _renderedInit = true;
    }

    function triggerPoseInertialize(dstPose, halflifeSec, dstVelArr) {
      if (!_inertInit) return;
      _inertHalflife = (Number.isFinite(halflifeSec) && halflifeSec > 0.01) ? halflifeSec : 0.075;
      const srcPosArr = _renderedInit ? _renderedPose : _inertPrevOut;
      const srcVelArr = _renderedInit ? _renderedVel : _inertPrevVel;
      let maxMag = 0.0;
      for (let i = 0; i < INERT_CH_COUNT; i++) {
        const k = _inertKeys[i];
        const dst = Number.isFinite(dstPose[k]) ? dstPose[k] : 0.0;
        const dv = dstVelArr ? dstVelArr[i] : 0.0;
        // Exact C0 + C1 transition from actual post-IK rendered pose: out(0) = dst + offX = srcPos
        const ox = srcPosArr[i] - dst;
        const ov = clamp(srcVelArr[i] - dv, -12.0, 12.0);
        _inertOffX[i] = ox;
        _inertOffV[i] = ov;
        const m = Math.max(Math.abs(ox), Math.abs(ov) * 0.04);
        if (m > maxMag) maxMag = m;
      }
      // Inertialize root spin (mod 2*PI), somersault flip (mod 2*PI), and leapY so mid-spin/air cancels NEVER snap!
      const dstSpin = Number.isFinite(dstPose.spin) ? dstPose.spin : 0.0;
      const dstFlip = Number.isFinite(dstPose.flipPitch) ? dstPose.flipPitch : 0.0;
      const dstLeap = Number.isFinite(dstPose.leapY) ? dstPose.leapY : 0.0;
      _spinOffX = wrapAngle(_renderedSpin - dstSpin);
      _spinOffV = clamp(_renderedSpinVel, -14.0, 14.0);
      _flipOffX = wrapAngle(_renderedFlip - dstFlip);
      _flipOffV = clamp(_renderedFlipVel, -14.0, 14.0);
      _leapOffX = _renderedLeap - dstLeap;
      _leapOffV = clamp(_renderedLeapVel, -10.0, 10.0);
      _inertMag = maxMag;
    }

    function stepPoseInertializer(dstPose, dt, outPose) {
      const safeDt = Math.max(dt, 0.001);
      if (!_inertInit) {
        resetPoseInertializer(dstPose);
        for (let i = 0; i < INERT_CH_COUNT; i++) {
          const k = _inertKeys[i];
          outPose[k] = _inertPrevOut[i];
        }
        return 0.0;
      }
      const y = (typeof animHalflifeToDamping === "function" ? animHalflifeToDamping(_inertHalflife) : (2.7725887 / Math.max(1e-4, _inertHalflife))) * 0.5;
      const eydt = Math.exp(-y * safeDt);
      let maxAbsOff = 0.0;
      for (let i = 0; i < INERT_CH_COUNT; i++) {
        const k = _inertKeys[i];
        const dst = Number.isFinite(dstPose[k]) ? dstPose[k] : 0.0;
        let x0 = _inertOffX[i];
        let v0 = _inertOffV[i];
        if (Math.abs(x0) > 1e-6 || Math.abs(v0) > 1e-5) {
          const j1 = v0 + x0 * y;
          x0 = eydt * (x0 + j1 * safeDt);
          v0 = eydt * (v0 - j1 * y * safeDt);
          if (Math.abs(x0) < 1e-5 && Math.abs(v0) < 1e-4) {
            x0 = 0.0;
            v0 = 0.0;
          }
          _inertOffX[i] = x0;
          _inertOffV[i] = v0;
          const ax = Math.max(Math.abs(x0), Math.abs(v0) * 0.04);
          if (ax > maxAbsOff) maxAbsOff = ax;
        }
        const outVal = dst + x0;
        outPose[k] = outVal;
        _inertPrevVel[i] = clamp((outVal - _inertPrevOut[i]) / safeDt, -14.0, 14.0);
        _inertPrevOut[i] = outVal;
        _inertPrevDst[i] = dst;
      }
      _inertMag = maxAbsOff;
      return maxAbsOff;
    }

    function stepScalarInertialize(x0, v0, y, eydt, safeDt, outPair) {
      if (Math.abs(x0) > 1e-6 || Math.abs(v0) > 1e-5) {
        const j1 = v0 + x0 * y;
        let nx = eydt * (x0 + j1 * safeDt);
        let nv = eydt * (v0 - j1 * y * safeDt);
        if (Math.abs(nx) < 1e-5 && Math.abs(nv) < 1e-4) {
          nx = 0.0; nv = 0.0;
        }
        outPair[0] = nx; outPair[1] = nv;
      } else {
        outPair[0] = 0.0; outPair[1] = 0.0;
      }
    }
    const _scInertPair = new Float32Array(2);

    let prevHeavyPX = 0.0, prevHeavyPZ = 0.0, prevHeavyInit = false;
    let prevHeavyHipY = restHipY, prevHeavyChRy = 0.0, prevHeavySwordPitch = DEFAULT_SWORD_PITCH;
    let heavyHitstopWasActive = false;
    const _heavyAnimDebug = {
      active: false,
      attackStage: 0,
      moveName: "Idle",
      attackProgress: 0,
      swordPitch: DEFAULT_SWORD_PITCH,
      swordRoll: 0,
      swordTipY: 0,
      swordGroundY: 0,
      swordClamped: false,
      bladeRecoil: 0,
      kneeCompress: 0,
      inertOffsetMag: 0,
      hipY: restHipY,
      footLockedL: 0,
      footLockedR: 0,
      activeStepFoot: 0,
      spinOffset: 0,
      flipPitch: 0,
      leapY: 0,
      bladeTipClearance: 0,
      trailWindowActive: false,
    };

    function solveLegAnglesFromIK(ikOut6, hipRx, out5) {
      const kx = ikOut6[0], ky = ikOut6[1], kz = ikOut6[2];
      const fx = ikOut6[3], fy = ikOut6[4], fz = ikOut6[5];
      const tLen = Math.hypot(kx, ky, kz) || 1.0;
      const sinRz = clamp(kx / tLen, -0.98, 0.98);
      const lRz = Math.asin(sinRz);
      const lRx = Math.atan2(-kz, -ky);
      const sx = fx - kx, sy = fy - ky, sz = fz - kz;
      const sLen = Math.hypot(sx, sy, sz) || 1.0;
      const dot = clamp((kx * sx + ky * sy + kz * sz) / (tLen * sLen), -1.0, 1.0);
      const kRx = clamp(Math.acos(dot), 0.0, 2.25);
      out5[0] = clamp(lRx, -1.45, 1.25);
      out5[1] = lRz;
      out5[2] = kRx;
      out5[3] = clamp(-(hipRx + out5[0] + kRx), -0.85, 0.95);
      out5[4] = -lRz;
      return out5;
    }

    function worldToHipLocal(wx, wy, wz, hipMat, out3) {
      const dx = wx - hipMat[12];
      const dy = wy - hipMat[13];
      const dz = wz - hipMat[14];
      out3[0] = hipMat[0] * dx + hipMat[1] * dy + hipMat[2] * dz;
      out3[1] = hipMat[4] * dx + hipMat[5] * dy + hipMat[6] * dz;
      out3[2] = hipMat[8] * dx + hipMat[9] * dy + hipMat[10] * dz;
      return out3;
    }
    const _localFootTarget = new Float32Array(3);

    // Secondary hair, ahoge, head kinematics & left chain-hook pendulum state
    const hairSpring = {
      pitch: 0, pitchV: 0,
      roll: 0, rollV: 0,
      ahoge: 0, ahogeV: 0,
      bounce: 0, bounceV: 0,
      prevYaw: 0,
      yawVel: 0,
      turnRate: 0,
      hookRx: 0,
      hookRz: 0,
    };

    // Exact 1:1 r16HairSprings head velocity/acceleration coupling state (lines 12844-12895)
    const headKinematics = {
      initialized: false,
      prevX: 0, prevY: 0, prevZ: 0,
      prevPitch: 0, prevYaw: 0, prevRoll: 0,
      vxLoc: 0, vyLoc: 0, vzLoc: 0,
      angPitchVel: 0, angYawVel: 0, angRollVel: 0,
      gravLocX: 0, gravLocY: -1, gravLocZ: 0,
      headYawVel: 0,
    };

    // 1:1 dynamic volume-preserving squash & stretch spring (lines 17902-17918)
    const squashState = {
      y: 1.0,
      vel: 0.0,
      prevGrounded: true,
      prevDashTimer: 0.0,
      prevAttackTimer: 0.0,
      animSpeed: 0.0,
      spinOffset: 0.0,
      combatMoodTimer: 0.0,
    };

    // Exact 3-phase asymmetric blink + expression state (lines 17843-17896)
    const faceState = {
      isBlinking: false,
      blinkStartTime: 0.0,
      nextBlinkTime: 1.6,
      blinkDur: 0.19,
      blinkQueuedDouble: false,
      jumpBlinkArmed: true,
      seriousness: 0.0,
      blinkCloseAmt: 0.0,
      eyeScaleX: 1.0,
      eyeScaleY: 1.0,
      browFloat: 0.0,
      browFurrowY: 0.0,
      browTilt: -0.06,
      expressionKey: "relaxed",
    };

    // Preallocated zero-GC rig & animState structs passed to Specialists 2 & 3 and exposed on window.__HERO_RIG__
    const rig = {
      mRoot,
      mHips,
      mPelvis: mHips,
      mTorso: mChest,
      mChest,
      mNeck,
      mHeadPivot,
      mHead,
      mShoulderL,
      mElbowL,
      mHandL,
      mShoulderR,
      mElbowR,
      mHandR,
      mHipL,
      mKneeL,
      mFootL,
      mHipR,
      mKneeR,
      mFootR,
      mSword,
      mSwordL,
      swordBaseWorld,
      swordTipWorld,
      swordBaseWorldL,
      swordTipWorldL,
      handRWorld,
      handLWorld,
      chainSwingX: 0,
      chainSwingZ: 0,
      attackPhase: strikePhase,
      attacking: false,
      dashing: false,
      airborne: false,
      swordPitch: DEFAULT_SWORD_PITCH,
      swordVisible: false,
      spinOffset: 0,
    };

    const animState = {
      dt: 0.016,
      elapsed: 0,
      normSpd: 0,
      smoothSpd: 0,
      runFactor: 0,
      idleMix: 1,
      bank: 0,
      yawVel: 0,
      turnRate: 0,
      breath: 0,
      walkCycle: 0,
      bounce: 0,
      bounceLag: 0,
      airborne: false,
      dashing: false,
      attacking: false,
      inCarryPose: false,
      inCombatStance: false,
      unarmedMode: true,
      attackStage: 0,
      attackProgress: 0,
      attackPhase: strikePhase,
      attackTwoHandLocked: false,
      twoHandLocked: false,
      twoHandSingleSword: true,
      resolvedLeftHandPose: null,
      chainPhase: null,
      isHurt: false,
      isClashPush: false,
      swordVisible: false,
      swordPitch: DEFAULT_SWORD_PITCH,
      spinOffset: 0,
      chainSwingX: 0,
      chainSwingZ: 0,
      hookRx: 0,
      hookRz: 0,
      hookCooldown: 0,
      squashY: 1.0,
      landDip: 0,
      seriousness: 0,
      blinkCloseAmt: 0,
      eyeScaleX: 1.0,
      eyeScaleY: 1.0,
      browFloat: 0,
      browFurrowY: 0,
      browTilt: -0.06,
      expressionKey: "relaxed",
      pose: curPose,
      headKinematics,
      hairSpring,
    };

    window.__HERO_RIG__ = rig;

    // ---- FULL 1:1 R16 CHARACTER ANIMATION CONTROLLER (toram_morning_hq_grass.html lines 17836-19190) ----
    function updateCharacterAnimation(dt, time, p) {
      const safeDt = Math.max(dt, 0.004);

      // 1) Yaw turn rate & bank (exact 1:1 lines 17955)
      const dyaw = wrapAngle(p.facingYaw - hairSpring.prevYaw);
      hairSpring.prevYaw = p.facingYaw;
      const rawYawVel = clamp(dyaw / safeDt, -12.0, 12.0);
      hairSpring.yawVel = dampVal(hairSpring.yawVel, rawYawVel, dt, 14.0);
      hairSpring.turnRate = dampVal(hairSpring.turnRate, clamp(dyaw / safeDt, -4.0, 4.0) * 0.45, dt, 10.0);
      const yawVel = hairSpring.yawVel;
      const turnRate = hairSpring.turnRate;

      // 2) Smooth speed, walk-to-run blend & dynamic squash/stretch spring (lines 17838-17918)
      const normSpd = Math.min(1.0, p.speed / 6.2);
      const runFactorInst = clamp((normSpd - 0.35) / 0.65, 0.0, 1.0);
      squashState.animSpeed = dampVal(squashState.animSpeed, normSpd, dt, 10.5);
      const smoothSpd = squashState.animSpeed;
      const smoothRun = clamp((smoothSpd - 0.30) / 0.70, 0.0, 1.0);
      const idleMix = 1.0 - smoothSpd;
      const bank = clamp(turnRate * (0.14 + 0.08 * smoothRun), -0.35, 0.35);

      const wc = p.walkCycle;
      const sinW = Math.sin(wc);
      const cosW = Math.cos(wc);
      const bounce = 0.5 - 0.5 * Math.cos(wc * 2.0);
      const bounceLag = 0.5 - 0.5 * Math.cos((wc - 0.36) * 2.0);
      const breath = Math.sin(time * 2.1);
      const breathLag = Math.sin(time * 2.1 - 0.65);
      const idleSway = Math.sin(time * 0.95);

      const airborne = !p.grounded;
      const dashing = p.dashTimer > 0;
      const attacking = p.attackTimer > 0;
      if (attacking) {
        squashState.combatMoodTimer = 2.6;
      } else if (squashState.combatMoodTimer > 0) {
        squashState.combatMoodTimer = Math.max(0.0, squashState.combatMoodTimer - dt);
      }

      // Keep proportions solid (no cartoony squash & stretch bounce on attack, jump, or landing)
      squashState.prevGrounded = p.grounded;
      squashState.prevDashTimer = p.dashTimer;
      squashState.prevAttackTimer = p.attackTimer;

      // Solid grounded proportions (no cartoony squash & stretch bounce while walking/running/fighting)
      let targetSquashY = 1.0;
      if (!airborne && !attacking && !dashing && smoothSpd <= 0.03) {
        targetSquashY = 1.0 + Math.sin(time * 2.2) * 0.004;
      }
      if (airborne || attacking || dashing || smoothSpd > 0.03) {
        squashState.y = dampVal(squashState.y, 1.0, dt, 24.0);
        squashState.vel = 0.0;
      } else {
        squashState.y = dampVal(squashState.y, targetSquashY, dt, 10.0);
        squashState.vel = 0.0;
      }

      // 3) Expression & Exact 3-Phase Asymmetric Blink Curve (lines 17842-17897)
      const inCombatMood = attacking || squashState.combatMoodTimer > 0;
      const targetSerious = inCombatMood
        ? 1.0
        : (runFactorInst > 0.25 ? 0.48 * Math.min(1.0, (runFactorInst - 0.25) / 0.55) : 0.0);
      faceState.seriousness = dampVal(faceState.seriousness, clamp(targetSerious, 0.0, 1.0), dt, inCombatMood ? 12.0 : 6.5);
      const ser = faceState.seriousness;
      faceState.expressionKey = ser >= 0.70 ? "combat" : (ser >= 0.26 ? "run" : "relaxed");

      // Quick-blink on jump takeoff
      if (p.vy > 5.0) {
        if (faceState.jumpBlinkArmed && !faceState.isBlinking) {
          faceState.isBlinking = true;
          faceState.blinkStartTime = time;
          faceState.blinkDur = 0.16;
          faceState.blinkQueuedDouble = false;
        }
        faceState.jumpBlinkArmed = false;
      } else if (p.grounded) {
        faceState.jumpBlinkArmed = true;
      }

      if (!faceState.isBlinking && time > faceState.nextBlinkTime) {
        faceState.isBlinking = true;
        faceState.blinkStartTime = time;
        faceState.blinkDur = 0.19;
        faceState.blinkQueuedDouble = Math.random() < 0.28;
      }

      let blinkCloseAmt = 0.0;
      if (faceState.isBlinking) {
        const bp = (time - faceState.blinkStartTime) / Math.max(0.05, faceState.blinkDur);
        if (bp >= 1.0) {
          faceState.isBlinking = false;
          if (faceState.blinkQueuedDouble) {
            faceState.blinkQueuedDouble = false;
            faceState.nextBlinkTime = time + 0.14;
          } else {
            faceState.nextBlinkTime = time + 2.2 + Math.random() * 2.1;
          }
        } else if (bp < 0.32) {
          blinkCloseAmt = Math.sin((bp / 0.32) * (Math.PI * 0.5));
        } else if (bp < 0.52) {
          blinkCloseAmt = 1.0;
        } else {
          blinkCloseAmt = Math.cos(((bp - 0.52) / 0.48) * (Math.PI * 0.5));
        }
      }

      const eyeFocusY = 1.0 - ser * 0.14;
      const eyeFocusX = 1.0 + ser * 0.035;
      faceState.blinkCloseAmt = blinkCloseAmt;
      faceState.eyeScaleY = Math.max(0.04, (1.0 - blinkCloseAmt * 0.96) * eyeFocusY);
      faceState.eyeScaleX = (1.0 + blinkCloseAmt * 0.08) * eyeFocusX;
      faceState.browFloat = Math.sin(time * 2.4 - 0.4) * 0.0014 * (1.0 - ser * 0.5) + (p.grounded ? 0.0 : 0.0024);
      faceState.browFurrowY = -ser * 0.0046 - blinkCloseAmt * 0.0044;
      faceState.browTilt = dampVal(faceState.browTilt, -0.06 + ser * 0.23, dt, 14.0);

      // 4) Secondary Hair, Ahoge & Exact Left Chain-Hook Pendulum (lines 19164-19168)
      const stepImpulse = (bounceLag - 0.5) * (0.14 + 0.10 * smoothRun) * smoothSpd;
      const targetHairPitch = clamp(smoothSpd * (0.24 + 0.16 * smoothRun) + (dashing ? 0.28 : 0.0) - p.vy * 0.038 + stepImpulse, -0.38, 0.62);
      const targetHairRoll = clamp(-yawVel * 0.048, -0.34, 0.34);
      hairSpring.pitchV += ((targetHairPitch - hairSpring.pitch) * 74.0 - hairSpring.pitchV * 9.2) * dt;
      hairSpring.pitch = clamp(hairSpring.pitch + hairSpring.pitchV * dt, -0.46, 0.68);
      hairSpring.rollV += ((targetHairRoll - hairSpring.roll) * 68.0 - hairSpring.rollV * 8.8) * dt;
      hairSpring.roll = clamp(hairSpring.roll + hairSpring.rollV * dt, -0.42, 0.42);

      const bounceTarget = (bounceLag - 0.5) * (0.20 + 0.14 * smoothRun) * smoothSpd - clamp(p.vy * 0.035, -0.25, 0.25);
      hairSpring.bounceV += ((bounceTarget - hairSpring.bounce) * 85.0 - hairSpring.bounceV * 9.0) * dt;
      hairSpring.bounce = clamp(hairSpring.bounce + hairSpring.bounceV * dt, -0.35, 0.35);

      const ahogeTarget = Math.sin(time * 3.1) * 0.095 + smoothSpd * (0.20 + 0.12 * smoothRun) - p.vy * 0.045 + hairSpring.bounce * 0.55;
      hairSpring.ahogeV += ((ahogeTarget - hairSpring.ahoge) * 96.0 - hairSpring.ahogeV * 8.0) * dt;
      hairSpring.ahoge = clamp(hairSpring.ahoge + hairSpring.ahogeV * dt, -0.52, 0.58);

      // Exact leftChainHook pendulum sway (toram_morning_hq_grass.html lines 19164-19168)
      const swayX = Math.sin(time * 4.4) * 0.08 + Math.min(0.65, p.speed * 0.085) + (attacking ? 0.32 : 0.0);
      const swayZ = Math.cos(time * 3.6) * 0.09 - turnRate * 0.28;
      hairSpring.hookRx = dampVal(hairSpring.hookRx, swayX, dt, 10.0);
      hairSpring.hookRz = dampVal(hairSpring.hookRz, swayZ, dt, 10.0);

      // 5) Compute Exact 1:1 Target Skeletal Pose (lines 17957-19064)
      const tp = resetPoseBuffer(targetPose, restHipY);
      const unarmedMode = window.__HIDE_SWORD__ !== false;
      const inCarryPose = !unarmedMode && p.grounded && !dashing && !attacking;
      let hasActiveSpin = false;
      let attackTwoHandLocked = false;
      let resolvedLeftHandPose = null;
      let attackProgress = 0.0;
      const landDip = p.landTimer > 0 ? Math.sin((p.landTimer / 0.22) * Math.PI) : 0.0;

      if (attacking) {
        // ---- EXACT 1:1 3-HIT SWORD COMBO (comboStep 0/1/2, lines 18870-19063) ----
        const t = clamp(1.0 - p.attackTimer / Math.max(1e-3, p.attackDur), 0.0, 1.0);
        attackProgress = t;
        const stage = p.attackStage;
        let atkTwoHandFactor = 1.0;

        if (stage === 1) {
          // Slash 1 (1:1 match to 6-frame strip: START -> WINDUP -> BREAKDOWN -> IMPACT -> FOLLOW-THRU -> RECOVER)
          evalStrikePhase(t, 0.34, 0.56, 0.80, strikePhase);
          const wind   = smoothstep(0.06, 0.34, t) * (1.0 - smoothstep(0.36, 0.48, t));
          const strike = easeOutCubic(smoothstep(0.36, 0.56, t));
          const follow = smoothstep(0.56, 0.78, t) * (1.0 - smoothstep(0.80, 1.00, t));
          const rec    = smoothstep(0.80, 1.00, t);
          const hipDrive = easeOutCubic(smoothstep(0.30, 0.54, t)) * (1.0 - 0.55 * rec);

          // Balanced wide athletic pelvis & upright spine (zero forward stumble)
          tp.hipX  = (-0.018 * wind + 0.036 * hipDrive) * (1.0 - rec);
          tp.hipZ  = (-0.025 * wind + 0.085 * hipDrive) * (1.0 - rec);
          tp.hipY += -0.024 - 0.016 * wind - 0.014 * hipDrive + 0.012 * rec;
          tp.hipRx = (-0.03 * wind + 0.07 * hipDrive) * (1.0 - rec);
          tp.hipRy = (-0.34 * wind + 0.56 * hipDrive + 0.14 * follow) * (1.0 - 0.80 * rec);
          tp.hipRz = (-0.04 * wind + 0.06 * hipDrive) * (1.0 - rec);
          tp.chRx  = (-0.05 * wind + 0.09 * strike + 0.02 * follow) * (1.0 - rec);
          tp.chRy  = (-0.48 * wind + 0.82 * strike + 0.18 * follow) * (1.0 - 0.85 * rec);
          tp.chRz  = (-0.05 * wind + 0.08 * strike) * (1.0 - rec);
          tp.nkRy  = -(tp.hipRy + tp.chRy) * 0.30;
          tp.hdRy  = -(tp.hipRy + tp.chRy) * 0.62;
          tp.hdRx  = -0.04 * wind + 0.03 * follow;

          // Wide braced legs staying stacked under center of mass
          tp.lRRx  = (0.14 * wind - 0.36 * hipDrive) * (1.0 - rec);
          tp.lRRz  = -0.20;
          tp.kRRx  = (0.12 + 0.06 * wind + 0.14 * hipDrive) * (1.0 - 0.4 * rec);
          tp.fRRx  = -(tp.hipRx + tp.lRRx + tp.kRRx) * 0.85;
          tp.lLRx  = (-0.22 - 0.06 * wind + 0.30 * hipDrive) * (1.0 - rec);
          tp.lLRz  = 0.20;
          tp.kLRx  = (0.16 + 0.05 * wind - 0.06 * hipDrive) * (1.0 - 0.4 * rec);
          tp.fLRx  = -(tp.hipRx + tp.lLRx + tp.kLRx) * 0.78;

          // Frame 2 (WINDUP): high-right chamber -> Frame 4 (IMPACT): extended diagonal slash -> Frame 5 (FOLLOW-THRU): low-left hip -> Frame 6 (RECOVER)
          const baseW = Math.max(0.0, 1.0 - wind - strike);
          tp.aRRx  = -0.30 * baseW - 2.08 * wind + (0.08 * strike + 0.22 * follow) * (1.0 - rec) + 0.25 * rec;
          tp.aRRy  = (-0.38 * wind + 0.86 * strike + 0.22 * follow) * (1.0 - 0.8 * rec);
          tp.aRRz  = (-0.34 * wind + 0.14 * strike + 0.08 * follow) * (1.0 - rec) - 0.20 * rec;
          tp.eRRx  = -0.92 * wind - 0.10 * strike - 0.18 * follow - 0.16 * rec;
          tp.hRRx  = (-0.16 * wind + 0.18 * strike) * (1.0 - rec);
          tp.hRRz  = -0.10 * (1.0 - strike);
          tp.swordPitch = Math.PI * (0.90 * baseW + 0.34 * wind + (0.78 * strike + 0.14 * follow) * (1.0 - rec) + 0.96 * rec);
          atkTwoHandFactor = 1.0;
        } else if (stage === 2) {
          // Slash 2 (1:1 match to 6-frame strip: START -> COIL -> ACCELERATE -> IMPACT -> FOLLOW-THRU -> RECOVER)
          evalStrikePhase(t, 0.30, 0.54, 0.78, strikePhase);
          const coil   = smoothstep(0.05, 0.30, t) * (1.0 - smoothstep(0.32, 0.44, t));
          const sweep  = easeOutCubic(smoothstep(0.32, 0.54, t));
          const follow = smoothstep(0.54, 0.78, t) * (1.0 - smoothstep(0.80, 1.00, t));
          const rec    = smoothstep(0.80, 1.00, t);
          const hipDrive = easeOutCubic(smoothstep(0.26, 0.50, t)) * (1.0 - 0.65 * rec);
          const baseW = Math.max(0.0, 1.0 - coil - sweep);

          // Low braced horse-like staggered stance, upright spine over wide feet (zero forward stumble)
          tp.hipX  = (0.020 * coil - 0.042 * hipDrive) * (1.0 - rec);
          tp.hipZ  = (-0.015 * coil + 0.088 * hipDrive) * (1.0 - rec);
          tp.hipY += -0.028 - 0.014 * coil - 0.012 * hipDrive + 0.014 * rec;
          tp.hipRx = (0.02 * coil + 0.05 * hipDrive) * (1.0 - rec);
          tp.hipRy = (0.42 * coil - 0.68 * hipDrive - 0.16 * follow) * (1.0 - 0.80 * rec);
          tp.hipRz = (0.04 * coil - 0.06 * hipDrive) * (1.0 - rec);
          tp.chRx  = (0.03 * coil + 0.06 * sweep) * (1.0 - rec);
          tp.chRy  = (0.58 * coil - 0.96 * sweep - 0.22 * follow) * (1.0 - 0.85 * rec);
          tp.chRz  = (0.05 * coil - 0.07 * sweep) * (1.0 - rec);
          tp.nkRy  = -(tp.hipRy + tp.chRy) * 0.30;
          tp.hdRy  = -(tp.hipRy + tp.chRy) * 0.62;
          tp.hdRx  = -0.03 * coil + 0.02 * follow;

          // Braced low stance legs
          tp.lLRx  = (0.12 * coil - 0.34 * hipDrive) * (1.0 - rec);
          tp.lLRz  = 0.22;
          tp.kLRx  = (0.15 + 0.05 * coil + 0.12 * hipDrive) * (1.0 - 0.35 * rec);
          tp.fLRx  = -(tp.hipRx + tp.lLRx + tp.kLRx) * 0.85;
          tp.lRRx  = (-0.22 + 0.28 * hipDrive) * (1.0 - rec);
          tp.lRRz  = -0.22;
          tp.kRRx  = (0.18 + 0.04 * coil - 0.05 * hipDrive) * (1.0 - 0.35 * rec);
          tp.fRRx  = -(tp.hipRx + tp.lRRx + tp.kRRx) * 0.78;

          // Waist-level horizontal plane sweep: coil left -> whip right at full two-handed extension -> settle
          tp.aRRx  = -0.36 * baseW - 0.42 * coil + (-0.34 * sweep - 0.22 * follow) * (1.0 - rec) - 0.20 * rec;
          tp.aRRy  = (0.72 * coil - 0.98 * sweep - 0.22 * follow) * (1.0 - 0.80 * rec);
          tp.aRRz  = (-0.18 * coil - 0.34 * sweep - 0.12 * follow) * (1.0 - rec) - 0.20 * rec;
          tp.eRRx  = -0.88 * coil - 0.10 * sweep - 0.18 * follow - 0.16 * rec;
          tp.hRRx  = (0.08 * coil - 0.06 * sweep) * (1.0 - rec);
          tp.hRRz  = -0.06 * sweep;
          tp.swordPitch = Math.PI * (0.68 * baseW + 0.50 * coil + (0.50 * sweep + 0.04 * follow) * (1.0 - rec) + 0.86 * rec);
          atkTwoHandFactor = 1.0;
        } else {
          // Finisher 3 (comboStep === 2): Heavy loaded cleave finisher
          evalStrikePhase(t, 0.28, 0.60, 0.84, strikePhase);
          const load = strikePhase.windup;
          const cleave = strikePhase.strike;
          // Stage 3/3: Heavy Two-Handed OVERHEAD SLAM (ทุบลงพื้นตรงๆ — zero horizontal spin)
          const pk = strikePhase.arcPeak;
          const fl = strikePhase.follow;
          const rc = strikePhase.recover;
          const settle = 1.0 - rc * 0.35;
          const slamDown = easeOutCubic(smoothstep(0.38, 0.60, t));
          const liftUp = smoothstep(0.06, 0.40, t) * (1.0 - slamDown);
          const impactHold = smoothstep(0.56, 0.66, t) * (1.0 - smoothstep(0.76, 0.96, t));

          tp.hipX  = 0.0;
          tp.hipZ  = (-0.04 * liftUp + 0.14 * slamDown) * settle;
          tp.hipY += -0.028 - 0.016 * liftUp - 0.048 * slamDown - 0.012 * impactHold + 0.032 * rc;
          // Balanced vertical crouch — slight backward arch on lift, controlled forward drive on slam
          tp.hipRx = (-0.09 * liftUp + 0.10 * slamDown) * settle;
          tp.hipRy = (-0.08 * liftUp) * settle;
          tp.hipRz = 0.0;
          tp.chRx  = (-0.12 * liftUp + 0.14 * slamDown) * settle;
          tp.chRy  = (-0.10 * liftUp) * settle;
          tp.chRz  = 0.0;
          tp.nkRy  = 0.0;
          tp.hdRy  = 0.0;
          tp.hdRx  = (-0.14 * liftUp + 0.10 * slamDown) * settle;

          // Deep braced knee-bend stance supporting the smash
          tp.lRRx  = (0.20 - 0.38 * slamDown) * settle;
          tp.lRRz  = -0.22;
          tp.kRRx  = (0.14 + 0.08 * liftUp + 0.16 * slamDown) * settle;
          tp.fRRx  = -(tp.hipRx + tp.lRRx + tp.kRRx) * 0.85;
          tp.lLRx  = (-0.28 + 0.12 * liftUp) * settle;
          tp.lLRz  = 0.22;
          tp.kLRx  = (0.18 + 0.06 * liftUp + 0.14 * slamDown) * settle;
          tp.fLRx  = -(tp.hipRx + tp.lLRx + tp.kLRx) * 0.78;

          // Arms: lift straight up behind the crown -> whip vertically down straight into the ground
          tp.aRRx  = -0.35 - 2.25 * liftUp + 0.65 * slamDown - 0.20 * impactHold;
          tp.aRRy  = -0.08 * (1.0 - slamDown);
          tp.aRRz  = -0.18 + 0.06 * slamDown;
          tp.eRRx  = -0.68 * liftUp - 0.10 * slamDown - 0.08 * pk;
          tp.hRRx  = 0.18 * liftUp - 0.24 * slamDown;
          tp.hRRz  = -0.04;
          // Blade points straight up/back overhead during lift, crashes down toward ground at impact
          tp.swordPitch = Math.PI * (0.28 * liftUp + 0.94 * slamDown + 0.06 * impactHold + 0.18 * (1.0 - liftUp - slamDown) + 0.04 * fl);
          atkTwoHandFactor = 1.0;
        }

        // Phase 2 Heavy Greatsword Curves, Kinematic Lag & Seamless Inertializer Transitions
        const _useHeavy = _hasAnimMath && (window.__USE_HEAVY_ANIM_SOLVER__ !== false);
        if (_useHeavy) {
          const wE = stage === 1 ? 0.44 : (stage === 2 ? 0.36 : 0.46);
          const sE = stage === 1 ? 0.56 : (stage === 2 ? 0.50 : 0.58);
          const fE = stage === 1 ? 0.80 : (stage === 2 ? 0.78 : 0.84);
          evalGreatswordSwingCurve(t, wE, sE, fE, swingCurveOut);
          const sgn = stage === 2 ? -1.0 : 1.0;
          // Feed hip yaw into kinematic lag buffer for staggered spine -> shoulder -> wrist -> blade delay
          lagSpineYaw.push(tp.hipRy);
          const spineLag = lagSpineYaw.sampleLag(0.025);
          const shoulderLag = lagSpineYaw.sampleLag(0.045);
          const bladeLag = lagSpineYaw.sampleLag(0.110);
          const _soulsOn = window.__SOULS_HEAVY_STYLE__ !== false;
          // Stronger spine -> shoulder -> blade kinematic whip in Souls Heavy mode
          tp.chRy = tp.chRy * (_soulsOn ? 0.56 : 0.65) + spineLag * (_soulsOn ? 0.44 : 0.35);
          tp.aRRy = tp.aRRy * (_soulsOn ? 0.60 : 0.72) + shoulderLag * (_soulsOn ? 0.40 : 0.28);
          // DS2/DS3/Elden Ring inspired deep crouch coil, hip-first launch, and heavy impact settle
          const _tune4 = window.__HEAVY_TUNING__;
          const coilSc = (_tune4 && Number.isFinite(_tune4.coilScale)) ? _tune4.coilScale : 1.5;
          const inWindup = t < wE ? Math.sin((t / wE) * Math.PI * 0.85) : 0.0;
          const inCleave = (t >= wE && t <= fE) ? Math.sin(((t - wE) / Math.max(0.05, fE - wE)) * Math.PI) : 0.0;
          const inLowRec = t > fE ? clamp((t - fE) / Math.max(0.08, 1.0 - fE), 0.0, 1.0) : 0.0;
          // Deep Souls stance drop during windup & impact compression, rising slightly through upward launch
          const _crouchArch = Math.sin(clamp(t / Math.max(0.1, fE), 0.0, 1.0) * Math.PI);
          const _baseDrop = _soulsOn ? 0.052 : 0.022;
          const _launchLift = (_soulsOn && stage === 2) ? (0.038 * inCleave) : 0.0;
          tp.hipY -= _baseDrop * _crouchArch * coilSc * (stage === 3 ? 1.32 : (stage === 2 ? 1.12 : 1.0)) - _launchLift;
          tp.hipRx += ((_soulsOn ? 0.032 : 0.015) * inCleave - (_soulsOn ? 0.058 : 0.035) * inWindup) * coilSc;
          tp.chRx  += ((_soulsOn ? 0.055 : 0.038) * inCleave - (_soulsOn ? 0.028 : 0.018) * inWindup) * coilSc;
          // Stage 1/2/3 chest twist authored directly to 6-frame breakdown strips
          // Hard anti-Michael-Jackson forward-lean cap keeping torso stacked over planted IK feet
          tp.hipRx = clamp(tp.hipRx, -0.22, 0.12);
          tp.chRx  = clamp(tp.chRx,  -0.18, 0.18);
          const totalPitch = tp.hipRx + tp.chRx;
          if (totalPitch > 0.24) {
            const excess = totalPitch - 0.24;
            tp.hipRx -= excess * 0.55;
            tp.chRx  -= excess * 0.45;
          }
          // Exact Blade-Edge Alignment (Hasuji): align wide cutting edge (±X) into each swing plane
          // Stage 1: diagonal overhead chop (~76°), Stage 2: horizontal sweep (~7°), Stage 3: dead-vertical slam (90°)
          tp.swordRoll = stage === 3 ? (Math.PI * 0.5) : (stage === 1 ? (Math.PI * 0.42) : 0.06);
          // Authentic Chamber-Close -> Snap-Extend-on-Impact biomechanics:
          // 1) Tuck hilt & bend elbow closer to torso axis during windup (lower moment of inertia)
          tp.eRRx -= 0.28 * inWindup * coilSc;
          tp.aRRy += 0.16 * inWindup * sgn * coilSc;
          tp.aRRz += 0.10 * inWindup * coilSc;
          // 2) Rapidly extend arm outward through impact for max blade-tip whip velocity & reach
          const extMix = clamp(0.62 * inCleave, 0.0, 0.72);
          tp.eRRx = tp.eRRx * (1.0 - extMix) + (-0.08) * extMix;
          tp.aRRx -= 0.15 * inCleave;
          tp.eRRx = clamp(tp.eRRx, -1.85, -0.05);
          // Emphasize loaded windup weight, heavy blade lag, and explosive cleave/launch arc
          const _lagGain = _soulsOn ? 0.11 : 0.04;
          const _arcGain = _soulsOn ? (stage === 3 ? 0.24 : (stage === 2 ? 0.18 : 0.14)) : (stage === 3 ? 0.14 : 0.08);
          tp.swordPitch += swingCurveOut.signedSwing * _arcGain * sgn + (bladeLag * _lagGain);
          // Elden Ring / DS3 Stage 2 diagonal upward launch tilt
          if (_soulsOn && stage === 2) {
            tp.swordRoll = 0.34;
            tp.aRRx -= 0.18 * inCleave;
          }
          // Smooth low-sweep overshoot recovery dipping toward ground-rest carry (no shoulder rest)
          if (inLowRec > 0.0) {
            const settleEase = inLowRec * inLowRec * (3.0 - 2.0 * inLowRec);
            tp.swordPitch = tp.swordPitch * (1.0 - 0.42 * settleEase) + (Math.PI * 0.99) * (0.42 * settleEase);
          }
          _heavyAnimDebug.trailWindowActive = (t >= Math.max(0.0, wE - 0.06) && t <= Math.min(1.0, fE + 0.04));
          // Keep firm two-handed grip locked through entire Hit 1-3 combo
          atkTwoHandFactor = 1.0;
          // Fire transition inertializers when entering a new combo stage
          if (stage !== prevHeavyStage) {
            if (inertHipY) inertHipY.transition(prevHeavyHipY, 0.0, tp.hipY, 0.0);
            if (inertChRy) inertChRy.transition(prevHeavyChRy, 0.0, tp.chRy, 0.0);
            if (inertSwordPitch) inertSwordPitch.transition(prevHeavySwordPitch, 0.0, tp.swordPitch, 0.0);
            prevHeavyStage = stage;
          }
        }

        // Phase 5: 12-Move Full-Body C1 Keyframe Clip Playback (zero per-frame allocations)
        let _kfHasLeftArm = false;
        _kfClipActive = false;
        _kfClipHasLegs = false;
        if (window.__USE_KEYFRAME_CLIPS__ && window.__KEYFRAME_CLIPS__ && window.evalKeyframeClip) {
          const _kfClip = window.__KEYFRAME_CLIPS__[stage];
          if (_kfClip) {
            if (!window._kfPoseBuf) window._kfPoseBuf = {};
            if (!window.__LAST_ATTACK_FRAME__) window.__LAST_ATTACK_FRAME__ = { stage: 1, u: 0 };
            window.__LAST_ATTACK_FRAME__.stage = stage;
            window.__LAST_ATTACK_FRAME__.u = t;
            const _kp = window.evalKeyframeClip(_kfClip, t, window._kfPoseBuf);
            const _mlS = (stage === 4 && window.__MOONLIGHT_SIDE__ === -1) ? -1.0 : 1.0;
            tp.hipX = Number.isFinite(_kp.hipX) ? (_kp.hipX * _mlS) : 0.0;
            tp.hipZ = Number.isFinite(_kp.hipZ) ? _kp.hipZ : 0.0;
            tp.hipY = restHipY + _kp.hipY;
            tp.hipRx = _kp.hipRx; tp.hipRy = _kp.hipRy * _mlS; tp.hipRz = 0.0;
            tp.chRx = _kp.chRx; tp.chRy = _kp.chRy * _mlS; tp.chRz = 0.0;
            tp.nkRx = 0.0; tp.nkRy = -(tp.hipRy + tp.chRy) * 0.25; tp.nkRz = 0.0;
            tp.hdRx = 0.0; tp.hdRy = -(tp.hipRy + tp.chRy) * 0.55; tp.hdRz = 0.0;
            tp.aRRx = _kp.aRRx; tp.aRRy = _kp.aRRy * _mlS; tp.aRRz = _kp.aRRz * _mlS;
            tp.eRRx = _kp.eRRx;
            tp.hRRx = 0.0; tp.hRRy = 0.0; tp.hRRz = 0.0;
            tp.swordPitch = _kp.swordPitch;
            tp.swordRoll = _kp.swordRoll * _mlS;
            if (Number.isFinite(_kp.aLRx) && Number.isFinite(_kp.eLRx)) {
              tp.aLRx = _kp.aLRx;
              tp.aLRy = (Number.isFinite(_kp.aLRy) ? _kp.aLRy : 0.0) * _mlS;
              tp.aLRz = (Number.isFinite(_kp.aLRz) ? _kp.aLRz : 0.16) * _mlS;
              tp.eLRx = _kp.eLRx;
              tp.hLRx = 0.0; tp.hLRz = 0.0;
              _kfHasLeftArm = true;
            }
            const _activeMoveDef = window.ATTACK_MOVES && window.ATTACK_MOVES[stage];
            if (
              Number.isFinite(_kp.lLRx) && Number.isFinite(_kp.lLRz) &&
              Number.isFinite(_kp.lRRx) && Number.isFinite(_kp.lRRz) &&
              Number.isFinite(_kp.kLRx) && Number.isFinite(_kp.kRRx)
            ) {
              if (_mlS > 0) {
                tp.lLRx = _kp.lLRx; tp.lLRz = _kp.lLRz;
                tp.lRRx = _kp.lRRx; tp.lRRz = _kp.lRRz;
                tp.kLRx = _kp.kLRx; tp.kRRx = _kp.kRRx;
              } else {
                tp.lLRx = _kp.lRRx; tp.lLRz = -_kp.lRRz;
                tp.lRRx = _kp.lLRx; tp.lRRz = -_kp.lLRz;
                tp.kLRx = _kp.kRRx; tp.kRRx = _kp.kLRx;
              }
              tp.fLRx = -(tp.hipRx + tp.lLRx + tp.kLRx) * 0.85;
              tp.fRRx = -(tp.hipRx + tp.lRRx + tp.kRRx) * 0.85;
              if (window.__USE_RAW_CLIP_LEGS__ === true) _kfClipHasLegs = true;
            }
            // Additive continuous spin (360° Spin / 720° Whirlwind), unclamped somersault flip (Lion's Claw), & leapY
            if (Number.isFinite(_kp.spin) && Math.abs(_kp.spin) > 1e-5) {
              tp.spin = _kp.spin;
              hasActiveSpin = true;
            } else {
              tp.spin = 0.0;
            }
            if (Number.isFinite(_kp.flip) && Math.abs(_kp.flip) > 1e-5) {
              tp.flipPitch = _kp.flip;
            } else {
              tp.flipPitch = 0.0;
            }
            tp.leapY = (Number.isFinite(_kp.leapY) && _kp.leapY > 0.0) ? _kp.leapY : 0.0;

            if (_activeMoveDef) {
              _heavyAnimDebug.trailWindowActive = (t >= _activeMoveDef.trailStartU && t <= _activeMoveDef.trailEndU);
            }
            atkTwoHandFactor = 1.0;
            _kfClipActive = true;
            prevHeavyStage = stage;
          }
        }

        // Two-hand left arm coupling during sword combo (disabled during Stage 13 left-hand Fireball cast)
        if (stage === 13) {
          atkTwoHandFactor = 0.0;
          attackTwoHandLocked = false;
          resolvedLeftHandPose = "Open";
        } else {
          if (!_kfHasLeftArm || animState.twoHandSingleSword) {
            solveTwoHandLeftArm(tp.aRRx, tp.aRRy, tp.aRRz, tp.eRRx, tp.hRRx, atkTwoHandFactor, leftArmCoupled);
            tp.aLRx = leftArmCoupled.armX;
            tp.aLRy = leftArmCoupled.armY;
            tp.aLRz = leftArmCoupled.armZ;
            tp.eLRx = leftArmCoupled.elbowX;
            tp.hLRx = leftArmCoupled.wristX;
            tp.hLRz = leftArmCoupled.wristZ;
          }
          attackTwoHandLocked = atkTwoHandFactor >= 0.48;
          resolvedLeftHandPose = attackTwoHandLocked ? "Grip" : "Fist";
        }
      } else if (airborne) {
        _kfClipActive = false;
        _kfClipHasLegs = false;
        // ---- EXACT 1:1 AIRBORNE JUMP / APEX / FALL POSE (lines 18388-18410) ----
        strikePhase.windup = 0; strikePhase.strike = 0; strikePhase.arcPeak = 0; strikePhase.follow = 0; strikePhase.recover = 0;
        const rising = p.vy > 0.0;
        const airBlend = clamp(p.vy / 6.5, -1.0, 1.0);
        tp.hipY += rising ? 0.035 : -0.020;
        tp.hipRx = rising ? -0.10 : 0.08;
        tp.chRx  = rising ? -0.06 : 0.14;
        tp.chRz  = -bank * 0.50;
        tp.hdRx  = rising ? -0.14 : 0.18;
        tp.hdRz  = bank * 0.35;
        tp.lLRx  = rising ? -0.68 : -0.32;
        tp.lRRx  = rising ?  0.32 : -0.08;
        tp.lLRz  = 0.07;
        tp.lRRz  = -0.07;
        tp.kLRx  = rising ? 1.05 : 0.62;
        tp.kRRx  = rising ? 0.45 : 0.38;
        tp.fLRx  = 0.35;
        tp.fRRx  = 0.25;
        tp.aLRx  = rising ? -0.95 : -0.45 - airBlend * 0.30;
        tp.aRRx  = rising ? -0.75 : -0.45 - airBlend * 0.30;
        tp.aLRz  = rising ? 0.48 : 0.68;
        tp.aRRz  = rising ? -0.48 : -0.68;
        tp.eLRx  = -0.42;
        tp.eRRx  = -0.42;
      } else if (dashing) {
        // ---- EXACT 1:1 DASH / SPRINT POSE (lines 18452-18469) ----
        strikePhase.windup = 0; strikePhase.strike = 0; strikePhase.arcPeak = 0; strikePhase.follow = 0; strikePhase.recover = 0;
        tp.hipY -= 0.070;
        tp.hipRx = 0.16;
        tp.chRx  = 0.38;
        tp.chRz  = -bank * 0.70;
        tp.hdRx  = -0.36;
        tp.hdRy  = bank * 0.40;
        tp.aRRx  = 0.42;
        tp.aRRy  = -0.28;
        tp.aRRz  = -0.22;
        tp.eRRx  = -0.44;
        tp.lLRx  = -0.58;
        tp.lRRx  = 0.66;
        tp.kLRx  = 0.72;
        tp.kRRx  = 0.85;
        tp.swordPitch = 1.72;
        solveTwoHandLeftArm(tp.aRRx, tp.aRRy, tp.aRRz, tp.eRRx, tp.hRRx, 1.0, leftArmCoupled);
        tp.aLRx = leftArmCoupled.armX;
        tp.aLRy = leftArmCoupled.armY;
        tp.aLRz = leftArmCoupled.armZ;
        tp.eLRx = leftArmCoupled.elbowX;
        tp.hLRx = leftArmCoupled.wristX;
        tp.hLRz = leftArmCoupled.wristZ;
        resolvedLeftHandPose = "Grip";
      } else {
        // ---- 3D BIOMECHANICAL GROUND LOCOMOTION + IDLE + LANDING + CARRY POSE ----
        strikePhase.windup = 0; strikePhase.strike = 0; strikePhase.arcPeak = 0; strikePhase.follow = 0; strikePhase.recover = 0;

        const sinChest = Math.sin(wc - 0.18); // thorax lags pelvis for organic 3D spine S-curve
        const sinArm   = Math.sin(wc - 0.24); // arms lag thorax slightly
        const sinWrist = Math.sin(wc - 0.78); // wrist/blade follow-through lag
        const strideLift = Math.pow(clamp(bounce, 0.0, 1.0), 1.35);
        const strikeDip  = Math.pow(clamp(1.0 - bounce, 0.0, 1.0), 2.2) * (0.004 + 0.006 * smoothRun) * smoothSpd;

        // Grounded 3D Pelvis & Spine (minimal bounce, zero waddle, smooth counter-rotation)
        tp.hipY += strideLift * (0.014 + 0.016 * smoothRun) * smoothSpd - strikeDip - 0.012 * smoothSpd + breath * 0.006 * idleMix - landDip * 0.05;
        tp.hipX  = sinW * (0.011 - 0.003 * smoothRun) * smoothSpd + idleSway * 0.006 * idleMix - bank * 0.020;
        tp.hipRx = (0.05 + 0.09 * smoothRun) * smoothSpd + landDip * 0.11;
        tp.hipRy = sinW * (0.085 + 0.055 * smoothRun) * smoothSpd + idleSway * 0.025 * idleMix;
        tp.hipRz = -sinW * (0.022 + 0.010 * smoothRun) * smoothSpd + idleSway * 0.010 * idleMix - bank * 0.30;
        tp.chRx  = (0.07 + 0.13 * smoothRun) * smoothSpd + breathLag * 0.025 * idleMix + landDip * 0.14;
        tp.chRy  = -sinChest * (0.105 + 0.065 * smoothRun) * smoothSpd + Math.sin(time * 0.65) * 0.025 * idleMix;
        tp.chRz  = sinChest * (0.016 + 0.008 * smoothRun) * smoothSpd - idleSway * 0.012 * idleMix - bank * 0.26;

        const headBobNod = (bounceLag - 0.5) * 0.025 * smoothSpd;
        tp.nkRx  = (-0.04 - 0.06 * smoothRun) * smoothSpd + headBobNod * 0.35;
        tp.nkRy  = bank * 0.22;
        tp.hdRx  = (-0.04 - 0.05 * smoothRun) * smoothSpd + headBobNod * 0.65 + (0.015 + Math.sin(time * 2.1 - 0.8) * 0.022) * idleMix;
        tp.hdRy  = bank * 0.48 + Math.sin(time * 0.60) * 0.08 * idleMix;
        tp.hdRz  = sinW * 0.016 * smoothSpd + Math.sin(time * 0.80) * 0.024 * idleMix + bank * 0.14;

        // Athletic asymmetric leg stride (2nd harmonic drive) + stance-knee cushion
        const strideAmp = (0.58 + 0.36 * smoothRun) * smoothSpd;
        const kFlexIdle = (0.022 + (0.5 - 0.5 * breath) * 0.022) * idleMix + landDip * 0.42;
        const legWaveL = Math.sin(wc) + 0.09 * Math.sin(2.0 * wc - 0.35) * smoothRun;
        const legWaveR = -Math.sin(wc) + 0.09 * Math.sin(2.0 * wc - 0.35 + Math.PI) * smoothRun;
        tp.lLRx  = legWaveL * strideAmp - kFlexIdle * 0.48;
        tp.lRRx  = legWaveR * strideAmp - kFlexIdle * 0.48;
        tp.lLRz  = 0.016 + 0.028 * smoothSpd + landDip * 0.055;
        tp.lRRz  = -0.016 - 0.028 * smoothSpd - landDip * 0.055;

        const kneeWaveL = Math.pow(0.5 + 0.5 * Math.sin(wc - 0.72), 2.2) * (0.76 + 0.50 * smoothRun) * smoothSpd;
        const kneeWaveR = Math.pow(0.5 - 0.5 * Math.sin(wc - 0.72), 2.2) * (0.76 + 0.50 * smoothRun) * smoothSpd;
        const cushionL = Math.pow(0.5 + 0.5 * Math.sin(wc + 0.65), 3.2) * (0.10 + 0.08 * smoothRun) * smoothSpd;
        const cushionR = Math.pow(0.5 - 0.5 * Math.sin(wc + 0.65), 3.2) * (0.10 + 0.08 * smoothRun) * smoothSpd;
        tp.kLRx  = kFlexIdle + kneeWaveL + cushionL;
        tp.kRRx  = kFlexIdle + kneeWaveR + cushionR;

        const toeOffL = Math.pow(0.5 - 0.5 * sinW, 1.8);
        const toeOffR = Math.pow(0.5 + 0.5 * sinW, 1.8);
        tp.fLRx  = (-cosW * 0.26 + toeOffL * 0.26) * smoothSpd - kFlexIdle * 0.45;
        tp.fRRx  = (cosW * 0.26 + toeOffR * 0.26) * smoothSpd - kFlexIdle * 0.45;

        const armSwingAmp = (0.60 + 0.34 * smoothRun) * smoothSpd;
        const armOut = 0.16 + 0.055 * smoothSpd + Math.sin(time * 2.1 - 0.35) * 0.026 * idleMix + landDip * 0.26;
        tp.aLRx  = -sinW * armSwingAmp + 0.045 * idleMix;
        tp.aRRx  = sinW * armSwingAmp + 0.045 * idleMix;
        tp.aLRy  = Math.pow(0.5 - 0.5 * sinW, 1.6) * 0.22 * smoothSpd;
        tp.aRRy  = -Math.pow(0.5 + 0.5 * sinW, 1.6) * 0.22 * smoothSpd;
        tp.aLRz  = armOut + bounce * 0.045 * smoothSpd;
        tp.aRRz  = -armOut - bounce * 0.045 * smoothSpd;
        tp.eLRx  = -0.15 * idleMix - (0.46 + 0.46 * smoothRun + Math.pow(0.5 - 0.5 * sinW, 1.6) * 0.36) * smoothSpd;
        tp.eRRx  = -0.15 * idleMix - (0.46 + 0.46 * smoothRun + Math.pow(0.5 + 0.5 * sinW, 1.6) * 0.36) * smoothSpd;
        tp.hLRx  = Math.sin(wc - 0.85) * 0.18 * smoothSpd + Math.sin(time * 2.1 - 1.2) * 0.04 * idleMix;
        tp.hRRx  = -Math.sin(wc - 0.85) * 0.18 * smoothSpd + Math.sin(time * 2.1 - 1.2) * 0.04 * idleMix;
        tp.hLRz  = 0.05;
        tp.hRRz  = -0.05;

        if (unarmedMode) {
          // Exact 1:1 Unarmed Idle / Walk / Run overlay (lines 18516-18557)
          const sinHip = sinW;
          const strideDouble = bounce;
          const uBreath = Math.sin(time * 2.15);
          const uShift = Math.sin(time * 0.72);
          const uLook = Math.sin(time * 0.48) * 0.14;
          const uIdleArm = 0.17 + Math.sin(time * 2.15 - 0.5) * 0.025;
          const uIdleElbow = -0.22 + Math.sin(time * 2.15 - 0.9) * 0.032;
          const uIdleRx = 0.03 + uBreath * 0.018;
          const uSwing = (0.48 + 0.58 * smoothRun) * smoothSpd;
          const uFwdL = Math.pow(0.5 - 0.5 * sinArm, 1.35);
          const uFwdR = Math.pow(0.5 + 0.5 * sinArm, 1.35);
          const uElbowL = -(0.24 + uFwdL * 0.34) * (1.0 - smoothRun) - (0.86 + uFwdL * 1.08) * smoothRun;
          const uElbowR = -(0.24 + uFwdR * 0.34) * (1.0 - smoothRun) - (0.86 + uFwdR * 1.08) * smoothRun;

          tp.hipX  = sinHip * (0.010 + 0.006 * smoothRun) * smoothSpd + uShift * 0.016 * idleMix;
          tp.hipY  = restHipY + (strideDouble * (0.014 + 0.018 * smoothRun) * smoothSpd - (0.008 + 0.012 * smoothRun) * smoothSpd) + uBreath * 0.006 * idleMix - landDip * 0.075;
          tp.hipRx = (0.04 + 0.16 * smoothRun) * smoothSpd + landDip * 0.11;
          tp.hipRy = sinHip * (0.10 + 0.08 * smoothRun) * smoothSpd + uShift * 0.035 * idleMix;
          tp.hipRz = -sinHip * (0.018 + 0.012 * smoothRun) * smoothSpd + uShift * 0.018 * idleMix - bank * 0.16;

          tp.chRx  = (0.05 + 0.20 * smoothRun) * smoothSpd + uBreath * 0.028 * idleMix + landDip * 0.12;
          tp.chRy  = -sinChest * (0.14 + 0.12 * smoothRun) * smoothSpd - uShift * 0.032 * idleMix;
          tp.chRz  = sinChest * (0.016 + 0.010 * smoothRun) * smoothSpd - uShift * 0.016 * idleMix - bank * 0.14;

          tp.nkRx  = (-0.03 - 0.12 * smoothRun) * smoothSpd + uBreath * 0.010 * idleMix;
          tp.nkRy  = -(tp.hipRy + tp.chRy) * 0.30 + uLook * 0.35 * idleMix;
          tp.hdRx  = (-0.04 - 0.14 * smoothRun) * smoothSpd + (0.015 + uBreath * 0.020) * idleMix;
          tp.hdRy  = -(tp.hipRy + tp.chRy) * 0.55 + uLook * 0.65 * idleMix + bank * 0.38;
          tp.hdRz  = -(tp.hipRz + tp.chRz) * 0.45 + bank * 0.08;

          tp.aLRx  = uIdleRx * idleMix + (-sinArm * uSwing) - 0.06 * smoothRun * smoothSpd;
          tp.aRRx  = uIdleRx * idleMix + (sinArm * uSwing) - 0.06 * smoothRun * smoothSpd;
          tp.aLRy  = (uFwdL * (0.24 + 0.18 * smoothRun) - (1.0 - uFwdL) * 0.08) * smoothSpd;
          tp.aRRy  = (-uFwdR * (0.24 + 0.18 * smoothRun) + (1.0 - uFwdR) * 0.08) * smoothSpd;
          tp.aLRz  = uIdleArm * idleMix + (0.16 + 0.08 * smoothRun + uFwdL * 0.04) * smoothSpd + bank * 0.10;
          tp.aRRz  = -uIdleArm * idleMix - (0.16 + 0.08 * smoothRun + uFwdR * 0.04) * smoothSpd + bank * 0.10;
          tp.eLRx  = uIdleElbow * idleMix + uElbowL * smoothSpd;
          tp.eRRx  = uIdleElbow * idleMix + uElbowR * smoothSpd;
          tp.hLRx  = Math.sin(time * 2.15 - 1.35) * 0.05 * idleMix + Math.sin(wc - 0.95) * (0.18 + 0.10 * smoothRun) * smoothSpd;
          tp.hRRx  = Math.sin(time * 2.15 - 1.35) * 0.05 * idleMix - Math.sin(wc - 0.95) * (0.18 + 0.10 * smoothRun) * smoothSpd;
          tp.hLRz  = 0.05 * idleMix + Math.cos(wc - 0.85) * 0.06 * smoothSpd;
          tp.hRRz  = -0.05 * idleMix - Math.cos(wc - 0.85) * 0.06 * smoothSpd;
          resolvedLeftHandPose = smoothRun > 0.35 ? "Fist" : "Relaxed";
        } else if (inCarryPose) {
          // Dynamic Heroic Dual-Sword Carry (3D spine flow, alive arm pump, horizon-locked gaze)
          const dragBlend = Math.min(1.0, smoothSpd / 0.28);
          const sway = Math.sin(time * 2.2) * (0.018 + 0.025 * smoothSpd);
          const idleStanceMix = 1.0 - Math.min(1.0, smoothSpd / 0.20);
          const carrySwing = (0.15 + 0.16 * smoothRun) * smoothSpd;
          const carryBounce = (strideLift - 0.45) * (0.06 + 0.07 * smoothRun) * smoothSpd;

          // Grounded wide staggered 3/4 swordsman footing — slight +yaw brings left shoulder forward so BOTH hands reach hilt comfortably
          tp.hipY -= 0.036 * idleStanceMix + 0.014 + (0.014 + 0.008 * smoothSpd) * dragBlend;
          tp.hipRx += 0.05 * idleStanceMix + (0.02 + 0.02 * smoothSpd) * dragBlend;
          tp.hipRy = tp.hipRy * (1.0 - 0.18 * dragBlend) + 0.16 * idleStanceMix;
          tp.chRx += 0.03 * idleStanceMix - (0.03 + 0.02 * smoothSpd) * dragBlend;
          tp.chRy  = tp.chRy * (1.0 - 0.15 * dragBlend) + 0.10 * idleStanceMix - 0.04 * dragBlend - 0.03 * smoothRun * dragBlend;

          const carryTorsoYaw = tp.hipRy + tp.chRy;
          // Horizon gaze lock: neck+head cancel spine pitch so eyes stay ~3deg below horizon
          const carrySpinePitch = tp.hipRx + tp.chRx;
          const gazeNeed = 0.05 - carrySpinePitch;
          const gazeBob = (bounceLag - 0.5) * 0.012 * smoothSpd;
          tp.nkRx = clamp(gazeNeed * 0.40, -0.40, 0.15) + gazeBob * 0.35;
          tp.nkRy  = bank * 0.22 - carryTorsoYaw * 0.35;
          tp.hdRx = clamp(gazeNeed * 0.60, -0.50, 0.15) + gazeBob * 0.65 + (0.010 + Math.sin(time * 2.1 - 0.8) * 0.015) * idleMix;
          tp.hdRy  = bank * 0.48 - carryTorsoYaw * 0.65;
          tp.hdRz  = -(tp.hipRz + tp.chRz) * 0.42 + bank * 0.10;

          tp.lLRx += -0.22 * idleStanceMix - (0.010 + 0.006 * smoothSpd) * dragBlend;
          tp.lRRx +=  0.20 * idleStanceMix - (0.010 + 0.006 * smoothSpd) * dragBlend;
          tp.lLRz +=  0.13 * idleStanceMix;
          tp.lRRz -=  0.13 * idleStanceMix;
          tp.kLRx +=  0.24 * idleStanceMix;
          tp.kRRx +=  0.20 * idleStanceMix;
          tp.fLRx -=  0.04 * idleStanceMix;
          tp.fRRx -=  0.22 * idleStanceMix;

          // Two-Handed Single Sword (Elucidator): raised closer to chest so left hand reaches lower hilt naturally
          const walkArrX = -0.52 + 0.10 * smoothRun + sinArm * carrySwing * 0.48 + sway * 0.5;
          const walkArrY =  0.28 - 0.04 * smoothRun;
          const walkArrZ = -0.10 - 0.03 * smoothRun + Math.min(0.0, bank) * 0.10;
          const walkErrX = -1.02 - 0.08 * smoothRun + Math.max(0.0, sinArm) * 0.05 * smoothSpd;
          const walkHrrX =  0.10 - sinWrist * (0.04 + 0.03 * smoothRun) * smoothSpd;
          const walkHrrZ = -0.26 + bank * 0.10;
          const walkSwordPitch = 1.66 - 0.05 * smoothRun - sinWrist * (0.04 + 0.03 * smoothRun) * smoothSpd;

          const idleArrX = -0.50;
          const idleArrY =  0.36;
          const idleArrZ = -0.04;
          const idleErrX = -1.18;
          const idleHrrX =  0.10;
          const idleHrrZ = -0.26;
          const idleSwordPitch = 1.72;

          const mvMix = dragBlend;
          tp.aRRx  = idleArrX * (1.0 - mvMix) + walkArrX * mvMix;
          tp.aRRy  = idleArrY * (1.0 - mvMix) + walkArrY * mvMix;
          tp.aRRz  = idleArrZ * (1.0 - mvMix) + walkArrZ * mvMix;
          tp.eRRx  = idleErrX * (1.0 - mvMix) + walkErrX * mvMix;
          tp.hRRx  = idleHrrX * (1.0 - mvMix) + walkHrrX * mvMix;
          tp.hRRz  = idleHrrZ * (1.0 - mvMix) + walkHrrZ * mvMix;

          tp.swordPitch  = (idleSwordPitch * (1.0 - mvMix)) + (walkSwordPitch * mvMix) + Math.sin(time * 2.2) * 0.015 * idleMix;
          tp.swordRoll   = -1.60 * (1.0 - mvMix) + (-1.52 - bank * 0.14 + sinArm * (0.025 + 0.025 * smoothRun) * smoothSpd) * mvMix;
          tp.swordPitchL = tp.swordPitch;
          tp.swordRollL  = -tp.swordRoll;

          // Couple left hand onto Elucidator's lower hilt
          solveTwoHandLeftArm(tp.aRRx, tp.aRRy, tp.aRRz, tp.eRRx, tp.hRRx, 1.0, leftArmCoupled);
          tp.aLRx = leftArmCoupled.armX;
          tp.aLRy = leftArmCoupled.armY;
          tp.aLRz = leftArmCoupled.armZ;
          tp.eLRx = leftArmCoupled.elbowX;
          tp.hLRx = leftArmCoupled.wristX;
          tp.hLRz = -0.18;
          resolvedLeftHandPose = "Grip";
        }
      }

      // Counter-roll ankles to keep boot soles level (lines 19113-19114)
      tp.fLRz = -tp.lLRz;
      tp.fRRz = -tp.lRRz;

      // Phase 5: Live Pose Editor frozen keyframe preview override (supports all 12 moves + spin/flip/leapY!)
      const _peOv = window.__POSE_EDITOR_OVERRIDE__;
      const _peActive = !!(_peOv && _peOv.active && _peOv.pose);
      if (_peActive) {
        const _op = _peOv.pose;
        tp.hipX = _op.hipX || 0;
        tp.hipZ = _op.hipZ || 0;
        tp.hipY = restHipY + (_op.hipY || 0);
        tp.hipRx = _op.hipRx || 0; tp.hipRy = _op.hipRy || 0; tp.hipRz = 0;
        tp.chRx = _op.chRx || 0; tp.chRy = _op.chRy || 0; tp.chRz = 0;
        tp.nkRy = -(tp.hipRy + tp.chRy) * 0.25;
        tp.hdRy = -(tp.hipRy + tp.chRy) * 0.55;
        tp.aRRx = _op.aRRx || 0; tp.aRRy = _op.aRRy || 0; tp.aRRz = _op.aRRz || 0;
        tp.eRRx = _op.eRRx || -0.15;
        tp.swordPitch = _op.swordPitch || DEFAULT_SWORD_PITCH;
        tp.swordRoll = _op.swordRoll || 0;
        if (Number.isFinite(_op.swordPitchL)) tp.swordPitchL = _op.swordPitchL;
        if (Number.isFinite(_op.swordRollL)) tp.swordRollL = _op.swordRollL;
        tp.spin = _op.spin || 0;
        tp.flipPitch = _op.flip || 0;
        tp.leapY = (_op.leapY && _op.leapY > 0) ? _op.leapY : 0;
        if (Math.abs(tp.spin) > 1e-5) hasActiveSpin = true;
        if (Number.isFinite(_op.aLRx) && Number.isFinite(_op.eLRx)) {
          tp.aLRx = _op.aLRx; tp.aLRy = _op.aLRy || 0; tp.aLRz = _op.aLRz || 0;
          tp.eLRx = _op.eLRx; tp.hLRx = 0; tp.hLRz = 0;
        } else {
          solveTwoHandLeftArm(tp.aRRx, tp.aRRy, tp.aRRz, tp.eRRx, tp.hRRx, 1.0, leftArmCoupled);
          tp.aLRx = leftArmCoupled.armX; tp.aLRy = leftArmCoupled.armY; tp.aLRz = leftArmCoupled.armZ;
          tp.eLRx = leftArmCoupled.elbowX; tp.hLRx = leftArmCoupled.wristX; tp.hLRz = leftArmCoupled.wristZ;
        }
        if (Number.isFinite(_op.lLRx) && Number.isFinite(_op.lRRx) && Number.isFinite(_op.kLRx) && Number.isFinite(_op.kRRx)) {
          tp.lLRx = _op.lLRx; tp.lLRz = _op.lLRz || 0.16;
          tp.lRRx = _op.lRRx; tp.lRRz = _op.lRRz || -0.16;
          tp.kLRx = _op.kLRx; tp.kRRx = _op.kRRx;
          tp.fLRx = -(tp.hipRx + tp.lLRx + tp.kLRx) * 0.85;
          tp.fRRx = -(tp.hipRx + tp.lRRx + tp.kRRx) * 0.85;
        }
        resolvedLeftHandPose = (_peOv.stage === 13) ? "Open" : "Grip";
        animState.swordVisible = true;
      }

      clampHumanoidPose(tp);
      if (!attacking && !_peActive && !animState.twoHandSingleSword) {
        tp.swordRoll = 0.0;
        tp.swordRollL = 0.0;
      }
      if (!Number.isFinite(tp.swordPitchL)) tp.swordPitchL = (Number.isFinite(tp.swordPitch) ? tp.swordPitch : DEFAULT_SWORD_PITCH) * 0.96;
      if (!Number.isFinite(tp.swordRollL)) tp.swordRollL = -(tp.swordRoll || 0.0);

      // 6) Full-Rig C1 PoseInertializer + Smooth State Transitions (Works in Keyframe Mode AND Locomotion!)
      const inActiveCombat = attacking;
      const inActionBurst = dashing;
      const _directKF = _kfClipActive && attacking;
      const _curLocoTag = attacking ? 3 : (dashing ? 2 : (airborne ? 1 : 0));
      const _curMoveSeq = p.attackMoveSeq || 0;
      const _curChargeRelSeq = p.chargeReleaseSeq || 0;
      const _curPlungeHold = !!p.plungeAirHold;

      const cp = curPose;
      if (_peActive) {
        // Frozen Pose Editor preview: apply target pose directly with zero lag
        resetPoseInertializer(tp);
        if (combatPhysRig) combatPhysRig.reset(tp);
        for (let i = 0; i < INERT_CH_COUNT; i++) {
          const k = _inertKeys[i];
          cp[k] = tp[k];
        }
        cp.flipPitch = tp.flipPitch;
        cp.leapY = tp.leapY;
        squashState.spinOffset = tp.spin;
      } else {
        // Detect ANY combat/locomotion state transition and fire exact C0+C1 inertialization!
        const _moveChanged = attacking && (_curMoveSeq !== _kfPrevMoveSeq || p.attackStage !== _kfPrevAttackStage);
        const _exitedAttack = !attacking && _kfPrevAttackStage !== 0;
        const _locoChanged = !attacking && (_curLocoTag !== _kfPrevLocomotionTag);
        const _chargeReleased = attacking && (_curChargeRelSeq !== _kfPrevChargeReleaseSeq);
        const _plungeLanded = attacking && _kfPrevPlungeAirHold && !_curPlungeHold;

        if (_moveChanged) {
          // Snappy entry from idle/run/dash (0.068s), silky chain between combo moves (0.072s)
          const hl = (_kfPrevAttackStage === 0) ? 0.068 : 0.072;
          triggerPoseInertialize(tp, hl, null);
        } else if (_exitedAttack) {
          // Exiting ANY attack into idle, run, jump, or dash cancel: exact C1 inertialization, zero snap!
          const hl = dashing ? 0.055 : 0.095;
          triggerPoseInertialize(tp, hl, null);
          if (inertHipY) inertHipY.reset();
          if (inertChRy) inertChRy.reset();
          if (inertSwordPitch) inertSwordPitch.reset();
          prevHeavyStage = 0;
        } else if (_chargeReleased) {
          triggerPoseInertialize(tp, 0.045, null);
        } else if (_plungeLanded) {
          triggerPoseInertialize(tp, 0.050, null);
        } else if (_locoChanged && _kfPrevLocomotionTag !== 3) {
          // Smooth locomotion mode switches (ground <-> dash <-> air)
          triggerPoseInertialize(tp, dashing ? 0.055 : 0.075, null);
        }

        if (_directKF) {
          // Direct C1 keyframe playback WITH exact C1 critically-damped inertialization overlay (no 1000.0 snap!)
          stepPoseInertializer(tp, dt, cp);
        } else {
          // Procedural locomotion / non-keyframe mode: smooth exponential tracking + inertializer sync
          const kCore      = inActiveCombat ? 24.0 : (inActionBurst ? 20.0 : 15.0);
          const kSpine     = inActiveCombat ? 22.0 : (inActionBurst ? 18.0 : 13.5);
          const kHead      = inActiveCombat ? 14.0 : (inActionBurst ? 13.0 : 11.0);
          const kLimb      = inActiveCombat ? 30.0 : (inActionBurst ? 22.0 : 15.5);
          const kExtremity = inActiveCombat ? 24.0 : (inActionBurst ? 18.0 : 12.0);
          const kSword     = inActiveCombat ? 28.0 : (inActionBurst ? 22.0 : 18.0);

          // If inertializer still has active offset (e.g., exiting keyframe attack into idle/run/dash), decay it smoothly onto tp!
          if (_inertMag > 1e-4) {
            stepPoseInertializer(tp, dt, cp);
          } else {
            cp.hipX  = dampVal(cp.hipX,  tp.hipX,  dt, kCore);
            cp.hipY  = dampVal(cp.hipY,  tp.hipY,  dt, kCore);
            cp.hipZ  = dampVal(cp.hipZ,  tp.hipZ,  dt, kCore);
            cp.hipRx = dampVal(cp.hipRx, tp.hipRx, dt, kCore);
            cp.hipRy = dampVal(cp.hipRy, tp.hipRy, dt, kCore);
            cp.hipRz = dampVal(cp.hipRz, tp.hipRz, dt, kCore);

            cp.chRx  = dampVal(cp.chRx,  tp.chRx,  dt, kSpine);
            cp.chRy  = dampVal(cp.chRy,  tp.chRy,  dt, kSpine);
            cp.chRz  = dampVal(cp.chRz,  tp.chRz,  dt, kSpine);

            cp.nkRx  = dampVal(cp.nkRx,  tp.nkRx,  dt, kHead);
            cp.nkRy  = dampVal(cp.nkRy,  tp.nkRy,  dt, kHead);
            cp.nkRz  = dampVal(cp.nkRz,  tp.nkRz,  dt, kHead);

            cp.hdRx  = dampVal(cp.hdRx,  tp.hdRx,  dt, kHead);
            cp.hdRy  = dampVal(cp.hdRy,  tp.hdRy,  dt, kHead);
            cp.hdRz  = dampVal(cp.hdRz,  tp.hdRz,  dt, kHead);

            cp.aLRx  = dampVal(cp.aLRx,  tp.aLRx,  dt, kLimb);
            cp.aLRy  = dampVal(cp.aLRy,  tp.aLRy,  dt, kLimb);
            cp.aLRz  = dampVal(cp.aLRz,  tp.aLRz,  dt, kLimb);
            cp.aRRx  = dampVal(cp.aRRx,  tp.aRRx,  dt, kLimb);
            cp.aRRy  = dampVal(cp.aRRy,  tp.aRRy,  dt, kLimb);
            cp.aRRz  = dampVal(cp.aRRz,  tp.aRRz,  dt, kLimb);
            cp.eLRx  = dampVal(cp.eLRx,  tp.eLRx,  dt, kLimb);
            cp.eRRx  = dampVal(cp.eRRx,  tp.eRRx,  dt, kLimb);
            cp.hLRx  = dampVal(cp.hLRx,  tp.hLRx,  dt, kExtremity);
            cp.hLRz  = dampVal(cp.hLRz,  tp.hLRz,  dt, kExtremity);
            cp.hRRx  = dampVal(cp.hRRx,  tp.hRRx,  dt, kExtremity);
            cp.hRRy  = dampVal(cp.hRRy,  tp.hRRy,  dt, kExtremity);
            cp.hRRz  = dampVal(cp.hRRz,  tp.hRRz,  dt, kExtremity);

            cp.lLRx  = dampVal(cp.lLRx,  tp.lLRx,  dt, kLimb);
            cp.lLRz  = dampVal(cp.lLRz,  tp.lLRz,  dt, kLimb);
            cp.lRRx  = dampVal(cp.lRRx,  tp.lRRx,  dt, kLimb);
            cp.lRRz  = dampVal(cp.lRRz,  tp.lRRz,  dt, kLimb);
            cp.kLRx  = dampVal(cp.kLRx,  tp.kLRx,  dt, kLimb);
            cp.kRRx  = dampVal(cp.kRRx,  tp.kRRx,  dt, kLimb);
            cp.fLRx  = dampVal(cp.fLRx,  tp.fLRx,  dt, kExtremity);
            cp.fLRz  = dampVal(cp.fLRz,  tp.fLRz,  dt, kExtremity);
            cp.fRRx  = dampVal(cp.fRRx,  tp.fRRx,  dt, kExtremity);
            cp.fRRz  = dampVal(cp.fRRz,  tp.fRRz,  dt, kExtremity);
            cp.swordPitch = dampVal(cp.swordPitch, tp.swordPitch, dt, kSword);
            cp.swordRoll  = dampVal(cp.swordRoll || 0.0, tp.swordRoll || 0.0, dt, kSword);

            // Keep inertializer velocity trackers continuously hot during locomotion for seamless next-attack entry!
            const safeDtLoc = Math.max(dt, 0.004);
            for (let i = 0; i < INERT_CH_COUNT; i++) {
              const val = Number.isFinite(cp[_inertKeys[i]]) ? cp[_inertKeys[i]] : 0.0;
              _inertPrevVel[i] = _inertInit ? clamp((val - _inertPrevOut[i]) / safeDtLoc, -14.0, 14.0) : 0.0;
              _inertPrevOut[i] = val;
              _inertPrevDst[i] = val;
            }
            _inertInit = true;
          }
        }

        // Additive Biomechanics active in BOTH Keyframe Mode and Procedural Mode!
        if (_hasAnimMath && (window.__USE_HEAVY_ANIM_SOLVER__ !== false)) {
          const inHitstopNow = !!(p.hitstopTimer && p.hitstopTimer > 0);
          const _mvBio = (window.ATTACK_MOVES && p.attackStage > 0) ? window.ATTACK_MOVES[p.attackStage] : null;
          if (combatPhysRig) {
            const physOn = (window.__USE_COMBAT_PHYSICS__ !== false);
            if (combatPhysRig.isEnabled() !== physOn) combatPhysRig.setEnabled(physOn);
            if (physOn) {
              let pCode = 0;
              if (attacking && _mvBio) {
                const au = animState.attackProgress || 0.0;
                pCode = (au < _mvBio.windupEnd) ? 1 : (au <= _mvBio.strikeEnd ? 2 : 3);
              } else if (attacking) {
                pCode = 2;
              }
              const safeDtPhys = Math.max(dt, 1e-4);
              const spinVelPhys = clamp(((squashState.spinOffset || 0.0) - _prevSpinForPhys) / safeDtPhys, -25.0, 25.0);
              _prevSpinForPhys = squashState.spinOffset || 0.0;
              combatPhysRig.step(cp, dt, pCode, spinVelPhys, attacking);
              combatPhysRig.getTelemetry(_physTelem);
            }
          }
          if (inHitstopNow && !heavyHitstopWasActive) {
            const wImp = _mvBio ? (_mvBio.heavyImpact ? 1.15 : 0.72) : (p.attackStage === 3 ? 1.15 : 0.72);
            if (bladeRecoilSpring) bladeRecoilSpring.impulse(-3.6 * wImp);
            if (kneeCompressSpring) kneeCompressSpring.impulse(-1.25 * wImp);
            if (combatPhysRig && combatPhysRig.isEnabled()) {
              const dualH = !!(_mvBio && _mvBio.hits && _mvBio.hits.length >= 2);
              combatPhysRig.applyImpactImpulse(wImp, dualH, (p.attackStage & 1) ? 1 : -1);
            }
          }
          heavyHitstopWasActive = inHitstopNow;
          const recoil = bladeRecoilSpring ? bladeRecoilSpring.decay(dt) : 0.0;
          const kComp = kneeCompressSpring ? kneeCompressSpring.decay(dt) : 0.0;
          // Crisp hitstop impact blade tremor while frozen in monster flesh
          const hitstopTremor = inHitstopNow ? (Math.sin(time * 95.0) * 0.014) : 0.0;
          // Alive physical straining micro-tremor while holding Stage 9 Charged Colossal Cleave
          const chargeTremor = (attacking && p.chargeActive)
            ? (Math.sin(time * (28.0 + (p.chargeTier || 0) * 14.0)) * (0.006 + (p.chargeTier || 0) * 0.005))
            : 0.0;
          cp.swordPitch += recoil + hitstopTremor + chargeTremor * 1.4;
          cp.chRx += chargeTremor * 0.5;
          cp.hipY += kComp * 0.055;
          prevHeavyHipY = cp.hipY;
          prevHeavyChRy = cp.chRy;
          prevHeavySwordPitch = cp.swordPitch;
        }

        // Continuous unwrapped spin (360° Spin / 720° Whirlwind), unclamped flip (Lion's Claw), & leapY
        // Critically-damped inertialization overlay ensures ZERO single-frame snap across mid-spin/air cancels!
        const _safeDtSfl = Math.max(dt, 0.001);
        const _ySfl = (typeof animHalflifeToDamping === "function" ? animHalflifeToDamping(_inertHalflife) : (2.7725887 / Math.max(1e-4, _inertHalflife))) * 0.5;
        const _eySfl = Math.exp(-_ySfl * _safeDtSfl);
        stepScalarInertialize(_spinOffX, _spinOffV, _ySfl, _eySfl, _safeDtSfl, _scInertPair);
        _spinOffX = _scInertPair[0]; _spinOffV = _scInertPair[1];
        stepScalarInertialize(_flipOffX, _flipOffV, _ySfl, _eySfl, _safeDtSfl, _scInertPair);
        _flipOffX = _scInertPair[0]; _flipOffV = _scInertPair[1];
        stepScalarInertialize(_leapOffX, _leapOffV, _ySfl, _eySfl, _safeDtSfl, _scInertPair);
        _leapOffX = _scInertPair[0]; _leapOffV = _scInertPair[1];

        const _baseSpin = hasActiveSpin ? tp.spin : 0.0;
        squashState.spinOffset = _baseSpin + _spinOffX;
        const _baseFlip = (attacking && Math.abs(tp.flipPitch) > 1e-5) ? tp.flipPitch : 0.0;
        cp.flipPitch = _baseFlip + _flipOffX;
        const _baseLeap = (attacking && tp.leapY > 0.0) ? tp.leapY : 0.0;
        cp.leapY = Math.max(0.0, _baseLeap + _leapOffX);
        if (Math.abs(_spinOffX) > _inertMag) _inertMag = Math.abs(_spinOffX);
        if (Math.abs(_flipOffX) > _inertMag) _inertMag = Math.abs(_flipOffX);
        if (Math.abs(_leapOffX) > _inertMag) _inertMag = Math.abs(_leapOffX);

        _kfPrevAttackStage = attacking ? p.attackStage : 0;
        _kfPrevMoveSeq = _curMoveSeq;
        _kfPrevChargeReleaseSeq = _curChargeRelSeq;
        _kfPrevPlungeAirHold = _curPlungeHold;
        _kfPrevLocomotionTag = _curLocoTag;
        if (!attacking) {
          _kfClipActive = false;
          _kfClipHasLegs = false;
        }
      }

      // Populate shared animState
      animState.dt = dt;
      animState.elapsed = time;
      animState.normSpd = normSpd;
      animState.smoothSpd = smoothSpd;
      animState.runFactor = smoothRun;
      animState.idleMix = idleMix;
      animState.bank = bank;
      animState.yawVel = yawVel;
      animState.turnRate = turnRate;
      animState.breath = breath;
      animState.walkCycle = wc;
      animState.bounce = bounce;
      animState.bounceLag = bounceLag;
      animState.airborne = airborne;
      animState.dashing = dashing;
      animState.attacking = attacking;
      animState.inCarryPose = inCarryPose;
      animState.inCombatStance = !!p.inCombatStance;
      animState.unarmedMode = unarmedMode;
      animState.attackStage = p.attackStage;
      animState.attackProgress = attackProgress;
      animState.attackTwoHandLocked = attackTwoHandLocked;
      animState.resolvedLeftHandPose = resolvedLeftHandPose;
      animState.swordVisible = (!window.__HIDE_SWORD__) || attacking;
      animState.chainPhase = p.chainPhase || null;
      animState.isHurt = !!(p.hurtTimer > 0);
      animState.isClashPush = !!p.isClashPush;
      const _isFireball13 = ((_peActive && _peOv.stage === 13) || (attacking && p.attackStage === 13));
      animState.isFireball13 = _isFireball13;
      animState.twoHandLocked = !!(!_isFireball13 && animState.swordVisible && !animState.chainPhase && ((attacking && attackTwoHandLocked) || inCarryPose || dashing || (p.castTimer > 0) || !!p.twoHandLocked));
      animState.swordPitch = cp.swordPitch;
      animState.swordPitchL = Number.isFinite(cp.swordPitchL) ? cp.swordPitchL : ((Number.isFinite(cp.swordPitch) ? cp.swordPitch : Math.PI * 0.46) * 0.96);
      animState.swordRoll = cp.swordRoll || 0.0;
      animState.swordRollL = Number.isFinite(cp.swordRollL) ? cp.swordRollL : -(cp.swordRoll || 0.0);
      animState.spinOffset = squashState.spinOffset;
      animState.chainSwingX = hairSpring.hookRx;
      animState.chainSwingZ = hairSpring.hookRz;
      animState.hookRx = hairSpring.hookRx;
      animState.hookRz = hairSpring.hookRz;
      animState.hookCooldown = p.hookCooldown || 0;
      animState.squashY = squashState.y;
      animState.landDip = landDip;
      animState.seriousness = faceState.seriousness;
      animState.blinkCloseAmt = faceState.blinkCloseAmt;
      animState.eyeScaleX = faceState.eyeScaleX;
      animState.eyeScaleY = faceState.eyeScaleY;
      animState.browFloat = faceState.browFloat;
      animState.browFurrowY = faceState.browFurrowY;
      animState.browTilt = faceState.browTilt;
      animState.expressionKey = faceState.expressionKey;
    }

    // Exact 3D 2-Bone Left-Arm Hilt IK: locks left hand physically onto Elucidator's lower handle
    function solveTwoHandHiltIK() {
      const shRelY    = (sk.shoulderY - sk.waistY) - sk.armW * 0.48;
      const elbowRelY = -sk.upperArmLen + sk.armW * 0.22;
      const setBone = (m, ox, oy, oz, dx, dy, dz, rx, ry, rz) => {
        // Arm meshes extend along local -Y, so local +Y = -dir
        const yx = -dx, yy = -dy, yz = -dz;
        let xx = yy * rz - yz * ry;
        let xy = yz * rx - yx * rz;
        let xz = yx * ry - yy * rx;
        let xLen = Math.hypot(xx, xy, xz);
        if (xLen < 1e-5) {
          // Fallback reference axis if nearly parallel
          xx = yy * 0.0 - yz * 1.0;
          xy = yz * 0.0 - yx * 0.0;
          xz = yx * 1.0 - yy * 0.0;
          xLen = Math.max(1e-5, Math.hypot(xx, xy, xz));
        }
        xx /= xLen; xy /= xLen; xz /= xLen;
        const zx = xy * yz - xz * yy;
        const zy = xz * yx - xx * yz;
        const zz = xx * yy - xy * yx;
        m[0] = xx; m[1] = xy; m[2] = xz; m[3] = 0;
        m[4] = yx; m[5] = yy; m[6] = yz; m[7] = 0;
        m[8] = zx; m[9] = zy; m[10] = zz; m[11] = 0;
        m[12] = ox; m[13] = oy; m[14] = oz; m[15] = 1;
      };
      const sx = mChest[12] + mChest[0] * sk.shoulderX + mChest[4] * shRelY;
      const sy = mChest[13] + mChest[1] * sk.shoulderX + mChest[5] * shRelY;
      const sz = mChest[14] + mChest[2] * sk.shoulderX + mChest[6] * shRelY;
      // Exact handle centerline target: 15.5 cm below right hand center, nudged forward along +mChest.Z so fist wraps directly around shaft
      const tx = mSword[12] - mSword[4] * 0.155 + mChest[8]  * 0.038;
      const ty = mSword[13] - mSword[5] * 0.155 + mChest[9]  * 0.038;
      const tz = mSword[14] - mSword[6] * 0.155 + mChest[10] * 0.038;
      // First build desired left-fist orthonormal axes aligned with right fist so fingers curl around the shaft
      const rRx = mHandR[8], rRy = mHandR[9], rRz = mHandR[10];
      let hx0 = -mHandR[4];
      let hy0 = -mHandR[5];
      let hz0 = -mHandR[6];
      const h0Len = Math.max(1e-5, Math.hypot(hx0, hy0, hz0));
      hx0 /= h0Len; hy0 /= h0Len; hz0 /= h0Len;
      // Compute local->world hand axes matching setBone() convention (local +Y = -h)
      const tmpH = _charTmpMat;
      setBone(tmpH, 0, 0, 0, hx0, hy0, hz0, rRx, rRy, rRz);
      // Exact fist grip pocket in mHandL local space (mirror of mHandR sword mount: -0.014, -0.048, +0.030)
      const gx = -0.014, gy = -0.048, gz = 0.030;
      const offX = tmpH[0] * gx + tmpH[4] * gy + tmpH[8]  * gz;
      const offY = tmpH[1] * gx + tmpH[5] * gy + tmpH[9]  * gz;
      const offZ = tmpH[2] * gx + tmpH[6] * gy + tmpH[10] * gz;
      // Solve 2-bone IK directly to the EXACT WRIST position W_target = T - R_handL * gripPocket
      const wtx = tx - offX;
      const wty = ty - offY;
      const wtz = tz - offZ;
      const L1 = Math.max(0.05, -elbowRelY);
      const L2 = Math.max(0.05, sk.lowerArmLen);
      const vx = wtx - sx, vy = wty - sy, vz = wtz - sz;
      const rawDist = Math.hypot(vx, vy, vz);
      const invR = 1.0 / Math.max(rawDist, 1e-5);
      const dirX = vx * invR, dirY = vy * invR, dirZ = vz * invR;
      const minD = Math.abs(L1 - L2) + 0.015;
      const maxD = L1 + L2 - 0.008;
      const dist = clamp(rawDist, minD, maxD);
      const cosA = clamp((L1 * L1 + dist * dist - L2 * L2) / (2.0 * L1 * dist), -1.0, 1.0);
      const sinA = Math.sqrt(Math.max(0.0, 1.0 - cosA * cosA));
      // Pole vector: outward-left (+X), down (-Y), slightly forward (+Z) so left forearm never clips right forearm
      let px = mChest[0] * 0.78 - mChest[4] * 0.45 + mChest[8] * 0.18;
      let py = mChest[1] * 0.78 - mChest[5] * 0.45 + mChest[9] * 0.18;
      let pz = mChest[2] * 0.78 - mChest[6] * 0.45 + mChest[10] * 0.18;
      const pDot = px * dirX + py * dirY + pz * dirZ;
      px -= dirX * pDot; py -= dirY * pDot; pz -= dirZ * pDot;
      const pLen = Math.max(1e-5, Math.hypot(px, py, pz));
      px /= pLen; py /= pLen; pz /= pLen;
      const ex = sx + dirX * (L1 * cosA) + px * (L1 * sinA);
      const ey = sy + dirY * (L1 * cosA) + py * (L1 * sinA);
      const ez = sz + dirZ * (L1 * cosA) + pz * (L1 * sinA);
      const wx = sx + dirX * dist;
      const wy = sy + dirY * dist;
      const wz = sz + dirZ * dist;
      const uLen = Math.max(1e-5, Math.hypot(ex - sx, ey - sy, ez - sz));
      const fLen = Math.max(1e-5, Math.hypot(wx - ex, wy - ey, wz - ez));
      const fx = (wx - ex) / fLen, fy = (wy - ey) / fLen, fz = (wz - ez) / fLen;
      const rx = mChest[8], ry = mChest[9], rz = mChest[10];
      setBone(mShoulderL, sx, sy, sz, (ex - sx) / uLen, (ey - sy) / uLen, (ez - sz) / uLen, rx, ry, rz);
      setBone(mElbowL,    ex, ey, ez, fx, fy, fz, rx, ry, rz);
      // Place left wrist at (wx, wy, wz) with exact hand orientation -> grip pocket locks onto handle with 0.000m gap
      setBone(mHandL, wx, wy, wz, hx0, hy0, hz0, rRx, rRy, rRz);
      handLWorld[0] = wx + offX; handLWorld[1] = wy + offY; handLWorld[2] = wz + offZ;
    }

    // ---- COMPUTE EXACT R16 HIERARCHICAL BONE MATRICES (1:1 buildR16BlockyCharacter) ----
    function computeRigMatrices(p, hipsYOverride) {
      const cp = curPose;
      const sqY = squashState.y;
      const sqXZ = 1.0 / Math.sqrt(Math.max(0.5, sqY));
      const hipsY = hipsYOverride !== undefined ? hipsYOverride : cp.hipY;

      charMatTRS(mRoot, p.x, p.worldY + (cp.leapY || 0.0), p.z, 0, p.facingYaw + squashState.spinOffset, 0, sqXZ, sqY, sqXZ);
      charMatChild(mHips, mRoot, cp.hipX, hipsY, cp.hipZ, cp.hipRx + (cp.flipPitch || 0.0), cp.hipRy, cp.hipRz, 1, 1, 1);

      // Legs (children of mHips: exact lines 14458-14505)
      charMatChild(mHipL,  mHips,  sk.hipXAbs, 0, 0, cp.lLRx, 0, cp.lLRz, 1, 1, 1);
      charMatChild(mKneeL, mHipL,  0, -sk.thighLen, 0, cp.kLRx, 0, 0, 1, 1, 1);
      charMatChild(mFootL, mKneeL, 0, -sk.shinLen,  0, cp.fLRx, 0, cp.fLRz, 1, 1, 1);

      charMatChild(mHipR,  mHips, -sk.hipXAbs, 0, 0, cp.lRRx, 0, cp.lRRz, 1, 1, 1);
      charMatChild(mKneeR, mHipR,  0, -sk.thighLen, 0, cp.kRRx, 0, 0, 1, 1, 1);
      charMatChild(mFootR, mKneeR, 0, -sk.shinLen,  0, cp.fRRx, 0, cp.fRRz, 1, 1, 1);

      // Spine -> Chest -> Neck -> HeadPivot -> Head (exact lines 13938-14014)
      const chestRelY = sk.waistY - sk.pelvisY;
      const neckRelY  = sk.shoulderY - sk.waistY;
      const hs = sk.headSize;
      const neckVisibleGap = hs * 0.125;
      const headPivotY = Math.min(sk.neckY - sk.shoulderY, neckVisibleGap * 0.48);
      const headCenterLocalY = (neckVisibleGap - headPivotY) + hs * 0.5;

      charMatChild(mChest,     mHips,      0, chestRelY, 0, cp.chRx, cp.chRy, cp.chRz, 1, 1, 1);
      charMatChild(mNeck,      mChest,     0, neckRelY,  0, cp.nkRx, cp.nkRy, cp.nkRz, 1, 1, 1);
      charMatChild(mHeadPivot, mNeck,      0, headPivotY, 0, cp.hdRx, cp.hdRy, cp.hdRz, 1, 1, 1);
      charMatChild(mHead,      mHeadPivot, 0, headCenterLocalY, 0, 0, 0, 0, 1, 1, 1);

      // Arms (children of mChest: exact lines 14350-14410)
      const shRelY    = (sk.shoulderY - sk.waistY) - sk.armW * 0.48;
      const elbowRelY = -sk.upperArmLen + sk.armW * 0.22;

      charMatChild(mShoulderL, mChest,      sk.shoulderX, shRelY, 0, cp.aLRx, cp.aLRy, cp.aLRz, 1, 1, 1);
      charMatChild(mElbowL,    mShoulderL,  0, elbowRelY, 0, cp.eLRx, 0, 0, 1, 1, 1);
      charMatChild(mHandL,     mElbowL,     0, -sk.lowerArmLen, 0, cp.hLRx, 0, cp.hLRz, 1, 1, 1);

      charMatChild(mShoulderR, mChest,     -sk.shoulderX, shRelY, 0, cp.aRRx, cp.aRRy, cp.aRRz, 1, 1, 1);
      charMatChild(mElbowR,    mShoulderR,  0, elbowRelY, 0, cp.eRRx, 0, 0, 1, 1, 1);
      charMatChild(mHandR,     mElbowR,     0, -sk.lowerArmLen, 0, cp.hRRx, cp.hRRy, cp.hRRz, 1, 1, 1);

      // Sword mount matrix & world endpoints matching 16c_hero_body_outfit.js renderFlaredGreatsword 1:1
      // Obsidian Cleaver local axes: +Y = blade length (0.14 root -> 1.56 crown apex), ±X = sharp edges, ±Z = flat face
      charMatChild(mSword, mHandR, 0.014, -0.048, 0.030, cp.swordPitch, cp.swordRoll || 0.0, 0.0, 1, 1, 1);
      if (animState.twoHandSingleSword && animState.twoHandLocked && !animState.unarmedMode) {
        solveTwoHandHiltIK();
      } else {
        handLWorld[0] = mHandL[12]; handLWorld[1] = mHandL[13]; handLWorld[2] = mHandL[14];
      }
      handRWorld[0] = mHandR[12]; handRWorld[1] = mHandR[13]; handRWorld[2] = mHandR[14];
      const tipOffR = 0.14 + 0.94 * (modelProps.bladeLength || 1.0);
      swordBaseWorld[0] = mSword[12] + mSword[4] * 0.14;
      swordBaseWorld[1] = mSword[13] + mSword[5] * 0.14;
      swordBaseWorld[2] = mSword[14] + mSword[6] * 0.14;
      swordTipWorld[0]  = mSword[12] + mSword[4] * tipOffR;
      swordTipWorld[1]  = mSword[13] + mSword[5] * tipOffR;
      swordTipWorld[2]  = mSword[14] + mSword[6] * tipOffR;
      // Left-hand Dark Repulser (1.06m crystal blade) exact transform parity with 16c_hero_body_outfit.js
      if (mHandL) {
        const pitchL = Number.isFinite(cp.swordPitchL) ? cp.swordPitchL : ((Number.isFinite(cp.swordPitch) ? cp.swordPitch : Math.PI * 0.46) * 0.96);
        const rollL = Number.isFinite(cp.swordRollL) ? cp.swordRollL : -(cp.swordRoll || 0.0);
        charMatChild(mSwordL, mHandL, -0.014, -0.048, 0.030, pitchL, rollL, 0.0, 1, 1, 1);
        const tipOffL = 0.14 + 0.92 * (modelProps.bladeLength || 1.0);
        swordBaseWorldL[0] = mSwordL[12] + mSwordL[4] * 0.14;
        swordBaseWorldL[1] = mSwordL[13] + mSwordL[5] * 0.14;
        swordBaseWorldL[2] = mSwordL[14] + mSwordL[6] * 0.14;
        swordTipWorldL[0]  = mSwordL[12] + mSwordL[4] * tipOffL;
        swordTipWorldL[1]  = mSwordL[13] + mSwordL[5] * tipOffL;
        swordTipWorldL[2]  = mSwordL[14] + mSwordL[6] * tipOffL;
      }
    }

    // Exact 1:1 head velocity/acceleration coupling for r16HairSprings (lines 12844-12872)
    function updateHeadKinematics(dt, p) {
      const safeDt = Math.min(0.045, Math.max(0.004, dt));
      const cp = curPose;
      const hx = mHead[12], hy = mHead[13], hz = mHead[14];
      const totalPitch = cp.hipRx + cp.chRx + cp.nkRx + cp.hdRx;
      const totalYaw   = p.facingYaw + squashState.spinOffset + cp.hipRy + cp.chRy + cp.nkRy + cp.hdRy;
      const totalRoll  = cp.hipRz + cp.chRz + cp.nkRz + cp.hdRz;

      if (!headKinematics.initialized) {
        headKinematics.prevX = hx;
        headKinematics.prevY = hy;
        headKinematics.prevZ = hz;
        headKinematics.prevPitch = totalPitch;
        headKinematics.prevYaw = totalYaw;
        headKinematics.prevRoll = totalRoll;
        headKinematics.initialized = true;
        headKinematics.headYawVel = 0;
        return 0;
      }

      const wx = (hx - headKinematics.prevX) / safeDt;
      const wy = (hy - headKinematics.prevY) / safeDt;
      const wz = (hz - headKinematics.prevZ) / safeDt;

      // Extract orthonormal head basis from mHead columns
      const rLen = Math.hypot(mHead[0], mHead[1], mHead[2]) || 1.0;
      const uLen = Math.hypot(mHead[4], mHead[5], mHead[6]) || 1.0;
      const fLen = Math.hypot(mHead[8], mHead[9], mHead[10]) || 1.0;
      const rx = mHead[0] / rLen, ry = mHead[1] / rLen, rz = mHead[2] / rLen;
      const ux = mHead[4] / uLen, uy = mHead[5] / uLen, uz = mHead[6] / uLen;
      const fx = mHead[8] / fLen, fy = mHead[9] / fLen, fz = mHead[10] / fLen;

      headKinematics.vxLoc = clamp(wx * rx + wy * ry + wz * rz, -2.2, 2.2);
      headKinematics.vyLoc = clamp(wx * ux + wy * uy + wz * uz, -2.2, 2.2);
      headKinematics.vzLoc = clamp(wx * fx + wy * fy + wz * fz, -2.2, 2.2);

      headKinematics.gravLocX = -ry;
      headKinematics.gravLocY = -uy;
      headKinematics.gravLocZ = -fy;

      headKinematics.angPitchVel = clamp((totalPitch - headKinematics.prevPitch) / safeDt, -4.0, 4.0);
      headKinematics.angYawVel   = clamp(wrapAngle(totalYaw - headKinematics.prevYaw) / safeDt, -4.0, 4.0);
      headKinematics.angRollVel  = clamp((totalRoll - headKinematics.prevRoll) / safeDt, -4.0, 4.0);
      headKinematics.headYawVel  = headKinematics.angYawVel;

      headKinematics.prevX = hx;
      headKinematics.prevY = hy;
      headKinematics.prevZ = hz;
      headKinematics.prevPitch = totalPitch;
      headKinematics.prevYaw = totalYaw;
      headKinematics.prevRoll = totalRoll;
      return headKinematics.headYawVel;
    }

    // ---- FALLBACK RENDERERS (USED ONLY WHEN 16b / 16c MODULES ARE NOT YET LOADED) ----
    const BACK_STRANDS = Object.freeze([
      { x: -0.108, z: -0.002, yOff: -0.052, h: 0.205, w: 0.025, d: 0.026, ry: -0.26, rz:  0.05 },
      { x: -0.083, z: -0.014, yOff: -0.060, h: 0.222, w: 0.026, d: 0.027, ry: -0.18, rz:  0.03 },
      { x: -0.056, z: -0.022, yOff: -0.066, h: 0.236, w: 0.027, d: 0.028, ry: -0.11, rz:  0.02 },
      { x: -0.028, z: -0.027, yOff: -0.070, h: 0.244, w: 0.028, d: 0.028, ry: -0.05, rz:  0.01 },
      { x:  0.000, z: -0.029, yOff: -0.073, h: 0.250, w: 0.029, d: 0.029, ry:  0.00, rz:  0.00 },
      { x:  0.028, z: -0.027, yOff: -0.070, h: 0.244, w: 0.028, d: 0.028, ry:  0.05, rz: -0.01 },
      { x:  0.056, z: -0.022, yOff: -0.066, h: 0.236, w: 0.027, d: 0.028, ry:  0.11, rz: -0.02 },
      { x:  0.083, z: -0.014, yOff: -0.060, h: 0.222, w: 0.026, d: 0.027, ry:  0.18, rz: -0.03 },
      { x:  0.108, z: -0.002, yOff: -0.052, h: 0.205, w: 0.025, d: 0.026, ry:  0.26, rz: -0.05 },
      { x: -0.126, z:  0.022, yOff: -0.044, h: 0.190, w: 0.024, d: 0.026, ry: -0.42, rz:  0.07 },
      { x:  0.126, z:  0.022, yOff: -0.044, h: 0.190, w: 0.024, d: 0.026, ry:  0.42, rz: -0.07 },
      { x: -0.132, z:  0.052, yOff: -0.038, h: 0.178, w: 0.023, d: 0.025, ry: -0.60, rz:  0.08 },
      { x:  0.132, z:  0.052, yOff: -0.038, h: 0.178, w: 0.023, d: 0.025, ry:  0.60, rz: -0.08 },
    ]);

    const SIDE_LOCKS = Object.freeze([
      { side: -1, xMul: -0.50, yOff: -0.012, z: 0.072, h: 0.168, w: 0.030, d: 0.034, rx: 0.02, ry: -0.10, rz:  0.04, phase: 0.0 },
      { side:  1, xMul:  0.50, yOff: -0.012, z: 0.072, h: 0.168, w: 0.030, d: 0.034, rx: 0.02, ry:  0.10, rz: -0.04, phase: 1.3 },
      { side: -1, xMul: -0.52, yOff: -0.006, z: 0.024, h: 0.176, w: 0.028, d: 0.034, rx: 0.02, ry: -0.16, rz:  0.05, phase: 2.5 },
      { side:  1, xMul:  0.52, yOff: -0.006, z: 0.024, h: 0.176, w: 0.028, d: 0.034, rx: 0.02, ry:  0.16, rz: -0.05, phase: 3.8 },
    ]);

    function drawFallbackRectGlasses(parent, cx, cy, cz, w, h, barT, col) {
      const barD = 0.009;
      const halfW = w * 0.5;
      const halfH = h * 0.5;
      pushPartBox(parent, cx, cy + halfH, cz, 0, 0, 0, w + barT, barT, barD, col, 0.18, 0.0, 0.0, 0.0);
      pushPartBox(parent, cx, cy - halfH, cz, 0, 0, 0, w + barT, barT, barD, col, 0.18, 0.0, 0.0, 0.0);
      pushPartBox(parent, cx - halfW, cy, cz, 0, 0, 0, barT, h, barD, col, 0.18, 0.0, 0.0, 0.0);
      pushPartBox(parent, cx + halfW, cy, cz, 0, 0, 0, barT, h, barD, col, 0.18, 0.0, 0.0, 0.0);
      pushTranslucentBox(parent, cx, cy, cz - 0.0015, 0, 0, 0, w - barT * 0.6, h - barT * 0.6, 0.003, PAL.glassesLens, 0.24, 0.35, 0.06);
    }

    function renderFallbackBodyOutfit(r, s, elapsed, p, aState) {
      // Pelvis, belt, buckle & right-hip pouch
      const pelvisW = s.hipBotW + 0.024;
      const pelvisD = s.hipBotD + 0.024;
      const beltW = s.waistW + 0.038;
      const beltD = s.waistD + 0.038;
      const beltY = s.waistY - s.pelvisY - 0.018;

      pushPartBox(r.mHips, 0, 0.034, 0, 0, 0, 0, pelvisW, 0.104, pelvisD, PAL.pants, 0.18, 0.0, 1.0, 0.0);
      pushPartBox(r.mHips, 0, beltY, 0, 0, 0, 0, beltW, 0.042, beltD, PAL.leather, 0.22, 0.0, 0.90, 0.0);
      pushPartBox(r.mHips, 0, beltY, beltD * 0.5 + 0.005, 0, 0, 0, 0.054, 0.048, 0.016, PAL.gold, 0.45, 0.06, 0.70, 0.22);
      pushPartBox(r.mHips, 0, beltY, beltD * 0.5 + 0.007, 0, 0, 0, 0.025, 0.022, 0.014, PAL.darkLeather, 0.14, 0.0, 0.0, 0.0);
      pushPartBox(r.mHips, -(beltW * 0.5 + 0.014), beltY - 0.044, 0.012, 0, 0, -0.08, 0.042, 0.088, 0.068, PAL.leather, 0.22, 0.0, 0.90, 0.05);
      pushPartBox(r.mHips, -(beltW * 0.5 + 0.016), beltY - 0.016, 0.012, 0, 0, -0.08, 0.046, 0.030, 0.072, PAL.accent,  0.22, 0.0, 0.0,  0.04);

      // Legs & boots
      const thighH = s.thighLen;
      const shinH = s.shinLen;
      const bootH = s.ankleY;
      const footLen = s.footLen;

      for (let side = 0; side < 2; side++) {
        const sgn = side === 0 ? 1 : -1;
        const mHip  = side === 0 ? r.mHipL  : r.mHipR;
        const mKnee = side === 0 ? r.mKneeL : r.mKneeR;
        const mFoot = side === 0 ? r.mFootL : r.mFootR;
        pushPartBox(mHip, 0, -thighH * 0.5, 0, 0, 0, 0, 0.114, thighH + 0.022, 0.124, PAL.pants, 0.18, 0.0, 1.0, 0.0);
        pushPartBox(mHip, sgn * 0.056, -thighH * 0.5, 0, 0, 0, 0, 0.005, thighH + 0.008, 0.010, PAL.pantsSeam, 0.14, 0.0, 0.0, 0.0);
        pushPartBox(mKnee, 0, -shinH * 0.44, -0.002, 0, 0, 0, 0.092, shinH * 0.88, 0.100, PAL.pants, 0.18, 0.0, 1.0, 0.0);
        pushPartBox(mKnee, sgn * 0.045, -shinH * 0.44, -0.002, 0, 0, 0, 0.005, shinH * 0.82, 0.010, PAL.pantsSeam, 0.14, 0.0, 0.0, 0.0);
        pushPartBox(mKnee, 0, -shinH * 0.88 + 0.012, -0.002, 0, 0, 0, 0.094, 0.026, 0.102, PAL.pantsHem, 0.16, 0.0, 0.90, 0.0);
        pushPartBox(mFoot, 0, 0.024, 0.004, 0, 0, 0, 0.080, 0.044, 0.088, PAL.bootCollar, 0.20, 0.0, 0.90, 0.0);
        pushPartBox(mFoot, 0, -bootH * 0.36, footLen * 0.18, 0, 0, 0, 0.108, bootH * 0.72, footLen * 0.98, PAL.bootUpper, 0.24, 0.0, 1.0, 0.06);
        pushPartBox(mFoot, 0, -bootH * 0.84, footLen * 0.18, 0, 0, 0, 0.122, 0.022, footLen * 1.12, PAL.bootSole, 0.16, 0.0, 0.90, 0.0);
      }

      // Upper torso cream shirt (mounted on mChest at waistY, exact 1:1 lines 13941-13966)
      const upperTorsoH = s.shoulderY - s.waistY;
      const shirtBotW = s.waistW + 0.021;
      const shirtBotD = s.waistD + 0.021;
      const shirtTopW = s.shoulderTopW + 0.020;
      const shirtTopD = s.shoulderTopD + 0.020;
      const frontZ = shirtTopD * 0.5;
      const colY = upperTorsoH - 0.016;

      pushPartBox(r.mChest, 0, 0.068, 0, 0, 0, 0, shirtBotW, 0.140, shirtBotD, PAL.shirt, 0.22, 0.0, 1.0, 0.05);
      pushPartBox(r.mChest, 0, 0.010, 0, 0, 0, 0, shirtBotW + 0.008, 0.026, shirtBotD + 0.008, PAL.accent, 0.20, 0.0, 0.90, 0.03);
      pushPartBox(r.mChest, 0, upperTorsoH * 0.62, 0, 0, 0, 0, shirtTopW, 0.260, shirtTopD, PAL.shirt, 0.22, 0.0, 1.0, 0.06);
      pushPartBox(r.mChest, 0, upperTorsoH * 0.52, frontZ + 0.002, 0, 0, 0, 0.018, 0.200, 0.005, PAL.shirtPlacket, 0.14, 0.0, 0.0, 0.0);
      pushPartBox(r.mChest, 0, upperTorsoH * 0.58, frontZ + 0.005, 0, 0, 0, 0.013, 0.013, 0.007, PAL.gold, 0.38, 0.04, 0.0, 0.15);
      pushPartBox(r.mChest, 0, upperTorsoH * 0.40, frontZ + 0.005, 0, 0, 0, 0.013, 0.013, 0.007, PAL.gold, 0.38, 0.04, 0.0, 0.15);
      pushPartBox(r.mChest, 0, upperTorsoH * 0.22, frontZ + 0.005, 0, 0, 0, 0.013, 0.013, 0.007, PAL.gold, 0.38, 0.04, 0.0, 0.15);
      pushPartBox(r.mChest, s.shoulderTopW * 0.24, upperTorsoH * 1.08, frontZ + 0.004, 0, 0, 0, 0.042, 0.046, 0.008, PAL.pocket, 0.18, 0.0, 0.0, 0.0);
      pushPartBox(r.mChest, 0, colY + 0.016, -0.008, 0, 0, 0, s.shoulderTopW * 0.54, 0.032, s.shoulderTopD * 0.62, PAL.collar, 0.20, 0.0, 0.85, 0.02);
      pushPartBox(r.mChest, -0.034, colY - 0.028, frontZ + 0.004, 0, 0, -0.34, 0.030, 0.088, 0.012, PAL.accent, 0.20, 0.0, 0.0, 0.03);
      pushPartBox(r.mChest,  0.034, colY - 0.028, frontZ + 0.004, 0, 0,  0.34, 0.030, 0.088, 0.012, PAL.accent, 0.20, 0.0, 0.0, 0.03);

      // Neck (mounted on mNeck)
      pushPartBox(r.mNeck, 0, 0.018, 0, 0, 0, 0, 0.074, 0.082, 0.072, PAL.skin, 0.22, 0.0, 0.0, -1.0);

      // Arms, sleeves, hands
      const uaL = s.upperArmLen;
      const laL = s.lowerArmLen;
      const hdL = s.handLen;
      const slvW = s.armW * 0.98 + 0.011;
      const slvD = s.armD * 0.96 + 0.011;
      const slvH = uaL * 0.84 + 0.011;
      const elbowRelY = -uaL + s.armW * 0.22;

      for (let side = 0; side < 2; side++) {
        const mSh = side === 0 ? r.mShoulderL : r.mShoulderR;
        const mEl = side === 0 ? r.mElbowL    : r.mElbowR;
        const mHd = side === 0 ? r.mHandL     : r.mHandR;
        pushPartBox(mSh, 0, -slvH * 0.5 + s.armW * 0.24 + 0.011, 0, 0, 0, 0, slvW, slvH, slvD, PAL.shirt, 0.22, 0.0, 1.0, 0.05);
        pushPartBox(mSh, 0, -slvH + s.armW * 0.24 + 0.021, 0, 0, 0, 0, slvW + 0.004, 0.020, slvD + 0.004, PAL.sleeveCuff, 0.20, 0.0, 0.90, 0.0);
        pushPartBox(mSh, 0, elbowRelY + 0.036, 0, 0, 0, 0, s.armW * 0.80, 0.072, s.armD * 0.82, PAL.skin, 0.24, 0.0, 0.90, -1.0);
        pushPartBox(mEl, 0, -laL * 0.50, 0, 0, 0, 0, s.armW * 0.72, laL + 0.006, s.armD * 0.78, PAL.skin, 0.26, 0.0, 0.95, -1.0);
        pushPartBox(mEl, 0, -laL + 0.017, 0, 0, 0, 0, s.armW * 0.86, 0.020, s.armD * 0.92, PAL.leather, 0.20, 0.0, 0.85, 0.0);
        pushPartBox(mHd, 0, -hdL * 0.36, 0, 0, 0, 0, 0.056, hdL * 0.72, 0.060, PAL.darkLeather, 0.22, 0.0, 0.90, 0.0);
        pushPartBox(mHd, 0, -hdL * 0.82, 0, 0, 0, 0, 0.048, hdL * 0.32, 0.050, PAL.skin, 0.24, 0.0, 0.75, -1.0);
      }

      // Left-wrist crimson gauntlet & chain-hook pendulum
      pushPartBox(r.mElbowL, 0, -0.115, 0, 0, 0, 0, 0.080, 0.108, 0.080, PAL.gauntletRed, 0.28, 0.08, 0.85, 0.0);
      for (let i = 0; i < 6; i++) {
        const yPos = -0.025 - i * 0.026;
        const diam = (0.062 - i * 0.0018) * 1.48;
        const col = (i & 1) === 0 ? PAL.gauntletSteel : PAL.gauntletSteelHi;
        const tiltX = (i & 1) === 0 ? 0.24 : -0.22;
        pushPartTorus(r.mElbowL, 0, yPos, 0, tiltX, i * 0.55, 0, diam, 0.017, diam, col, 0.28, 0.0, 0.70, 0.0);
      }
      pushPartSphere(r.mElbowL, 0.050, -0.145, 0.018, 0, 0, 0, 0.032, 0.032, 0.032, PAL.gauntletGlow, 0.40, 0.72, 0.45, 0.0);

      charMatChild(mCharm, r.mHandL, 0.042, -0.012, -0.010, r.chainSwingX, 0, r.chainSwingZ, 1, 1, 1);
      for (let k = 0; k < 4; k++) {
        const col = (k & 1) === 0 ? PAL.gauntletSteel : PAL.gauntletSteelHi;
        pushPartTorus(mCharm, 0, -0.022 - k * 0.026, 0, 0, (k & 1) * (Math.PI * 0.5), 0, 0.018, 0.024, 0.013, col, 0.26, 0.0, 0.60, 0.0);
      }
      const headY = -0.132;
      pushPartBox(mCharm, 0, headY, 0, 0, 0, 0, 0.028, 0.036, 0.028, PAL.gauntletSteel, 0.28, 0.0, 0.65, 0.0);
      pushPartSphere(mCharm, 0, headY - 0.024, 0, 0, 0, 0, 0.026, 0.026, 0.026, PAL.gauntletGlow, 0.35, 0.78, 0.40, 0.0);
      pushPartBox(mCharm, 0, headY - 0.064, 0, 0, 0.785, 0, 0.022, 0.064, 0.022, PAL.charmWhite, 0.35, 0.14, 0.75, 0.0);
      pushPartBox(mCharm, 0.044, headY - 0.044, 0.004, 0.06, 0, 0.88, 0.017, 0.064, 0.015, PAL.charmWhite, 0.35, 0.14, 0.72, 0.0);
      pushPartBox(mCharm, -0.044, headY - 0.044, -0.004, -0.06, 0, -0.88, 0.017, 0.064, 0.015, PAL.charmWhite, 0.35, 0.14, 0.72, 0.0);

      // Toggleable Greatsword
      if (aState.swordVisible) {
        pushPartSphere(r.mSword, 0, 0, -0.11, 0, 0, 0, 0.046, 0.046, 0.046, PAL.guard, 0.35, 0.0, 0.7, 0.0);
        pushPartBox(r.mSword, 0, 0, 0.02, 0, 0, 0, 0.028, 0.032, 0.22, PAL.fuller, 0.18, 0.0, 0.65, 0.0);
        pushPartBox(r.mSword, 0, 0, 0.145, 0, 0, 0, 0.22, 0.042, 0.038, PAL.guard, 0.40, 0.04, 0.85, 0.18);
        pushPartBox(r.mSword, 0, 0, 0.61, 0, 0, 0, 0.092, 0.018, 0.88, PAL.blade, 0.48, 0.04, 0.9, 0.28);
        pushPartBox(r.mSword, 0, 0, 0.56, 0, 0, 0, 0.030, 0.022, 0.72, PAL.fuller, 0.22, 0.0, 0.0, 0.0);
        pushPartBox(r.mSword, 0, 0, 1.09, 0, 0, 0, 0.064, 0.015, 0.12, PAL.blade, 0.52, 0.05, 0.85, 0.32);
        pushPartBox(r.mSword, 0, 0, 1.175, 0, 0, 0, 0.032, 0.012, 0.09, PAL.blade, 0.55, 0.06, 0.8, 0.35);
      }
    }

    function renderFallbackHairFace(headMat, hs, elapsed, p, aState) {
      pushPartBox(headMat, 0, 0.002, 0, 0, 0, 0, hs * 0.94, hs * 0.92, hs * 0.90, PAL.skin, 0.22, 0.0, 1.0, -1.0);
      pushPartSphere(headMat, -hs * 0.49, -0.015, -0.005, 0, 0, 0, 0.036, 0.052, 0.028, PAL.skin, 0.22, 0.0, 0.70, -1.0);
      pushPartSphere(headMat,  hs * 0.49, -0.015, -0.005, 0, 0, 0, 0.036, 0.052, 0.028, PAL.skin, 0.22, 0.0, 0.70, -1.0);

      const blinkAmt = aState.blinkCloseAmt;
      const eyeOpenY = aState.eyeScaleY;
      const eyeOpenX = aState.eyeScaleX;
      const eyeZ = hs * 0.465;
      const eyeX = hs * 0.205;
      const eyeY = -0.010;
      const eyeMidY = eyeY - blinkAmt * 0.006;

      pushPartBox(headMat,  eyeX, eyeMidY, eyeZ, 0,  0.14, 0, 0.044 * eyeOpenX, 0.044 * eyeOpenY, 0.010, PAL.sclera, 0.10, 0.08, 0.0, 0.0);
      pushPartBox(headMat, -eyeX, eyeMidY, eyeZ, 0, -0.14, 0, 0.044 * eyeOpenX, 0.044 * eyeOpenY, 0.010, PAL.sclera, 0.10, 0.08, 0.0, 0.0);
      pushPartBox(headMat,  eyeX - 0.002, eyeMidY - 0.002 * eyeOpenY, eyeZ + 0.005, 0,  0.14, 0, 0.032 * eyeOpenX, 0.036 * eyeOpenY, 0.008, PAL.eyeLeft,  0.15, 0.28, 0.0, 0.0);
      pushPartBox(headMat, -eyeX + 0.002, eyeMidY - 0.002 * eyeOpenY, eyeZ + 0.005, 0, -0.14, 0, 0.032 * eyeOpenX, 0.036 * eyeOpenY, 0.008, PAL.eyeRight, 0.15, 0.28, 0.0, 0.0);
      pushPartBox(headMat,  eyeX - 0.002, eyeMidY - 0.004 * eyeOpenY, eyeZ + 0.008, 0,  0.14, 0, 0.015 * eyeOpenX, 0.019 * eyeOpenY, 0.006, PAL.pupil, 0.05, 0.0, 0.0, 0.0);
      pushPartBox(headMat, -eyeX + 0.002, eyeMidY - 0.004 * eyeOpenY, eyeZ + 0.008, 0, -0.14, 0, 0.015 * eyeOpenX, 0.019 * eyeOpenY, 0.006, PAL.pupil, 0.05, 0.0, 0.0, 0.0);
      pushPartBox(headMat,  eyeX + 0.006, eyeMidY + 0.008 * eyeOpenY, eyeZ + 0.011, 0,  0.14, 0, 0.010 * eyeOpenX, 0.010 * eyeOpenY, 0.004, PAL.eyeGlint, 0.0, 0.65, 0.0, 0.0);
      pushPartBox(headMat, -eyeX + 0.008, eyeMidY + 0.008 * eyeOpenY, eyeZ + 0.011, 0, -0.14, 0, 0.010 * eyeOpenX, 0.010 * eyeOpenY, 0.004, PAL.eyeGlint, 0.0, 0.65, 0.0, 0.0);

      const lashY = eyeMidY + 0.022 * eyeOpenY + 0.002;
      const lashZ = eyeZ + 0.0105;
      pushPartBox(headMat,  eyeX, lashY, lashZ, 0,  0.14, -0.06, 0.049 * eyeOpenX, 0.0095, 0.011, PAL.eyelash, 0.05, 0.0, 0.0, 0.0);
      pushPartBox(headMat, -eyeX, lashY, lashZ, 0, -0.14,  0.06, 0.049 * eyeOpenX, 0.0095, 0.011, PAL.eyelash, 0.05, 0.0, 0.0, 0.0);

      const browY = eyeY + 0.045 + aState.browFloat + aState.browFurrowY;
      const browZ = eyeZ + 0.0165;
      pushPartBox(headMat,  eyeX - 0.002, browY, browZ, 0,  0.12,  aState.browTilt, 0.042, 0.0072, 0.006, PAL.eyebrow, 0.08, 0.0, 0.0, 0.0);
      pushPartBox(headMat, -eyeX + 0.002, browY, browZ, 0, -0.12, -aState.browTilt, 0.042, 0.0072, 0.006, PAL.eyebrow, 0.08, 0.0, 0.0, 0.0);

      const mouthY = eyeY - 0.049;
      const mouthZ = eyeZ + 0.006;
      pushPartBox(headMat, 0, mouthY, mouthZ, 0, 0, aState.attacking ? 0.06 : 0.0, aState.attacking ? 0.016 : 0.021, aState.attacking ? 0.0072 : 0.0046, 0.005, PAL.mouth, 0.06, 0.0, 0.0, 0.0);

      const glZ = eyeZ + 0.018;
      drawFallbackRectGlasses(headMat,  eyeX, eyeY, glZ, 0.064, 0.058, 0.0076, PAL.glassesFrame);
      drawFallbackRectGlasses(headMat, -eyeX, eyeY, glZ, 0.064, 0.058, 0.0076, PAL.glassesFrame);
      pushPartBox(headMat, 0, eyeY + 0.007, glZ, 0, 0, 0, Math.max(0.018, eyeX * 2.0 - 0.064) + 0.004, 0.0076, 0.009, PAL.glassesFrame, 0.16, 0.0, 0.0, 0.0);

      // Hair cap, bangs, side locks, back strands, ahoge
      pushPartBox(headMat, 0, hs * 0.365, -0.008, 0, 0, 0, hs * 1.07, hs * 0.24,  hs * 1.07, PAL.hair, 0.26, 0.0, 1.0,  0.52);
      pushPartBox(headMat, 0, hs * 0.500, -0.010, 0, 0, 0, hs * 0.93, hs * 0.044, hs * 0.93, PAL.hair, 0.28, 0.0, 0.85, 0.52);
      pushPartBox(headMat, 0, hs * 0.14,  -0.014, 0, 0, 0, hs * 1.04, hs * 0.36,  hs * 1.02, PAL.hair, 0.22, 0.0, 0.0,  0.52);

      const bangFlutter = Math.sin(elapsed * 2.5) * 0.012 + hairSpring.bounce * 0.08;
      for (let b = -3; b <= 3; b++) {
        const bx = b * 0.031;
        const bh = b === 0 ? 0.096 : (Math.abs(b) === 3 ? 0.102 : 0.090);
        pushPartHairStrand(headMat, bx, 0.046, hs * 0.495 - Math.abs(b) * 0.008, -0.045 + bangFlutter, b * 0.045, -b * 0.018, 0.032, bh, 0.024, PAL.hair, 0.26, 0.0, 0.85, 0.52);
      }

      const spdGain = 0.045 + aState.smoothSpd * 0.14;
      for (let i = 0; i < SIDE_LOCKS.length; i++) {
        const sl = SIDE_LOCKS[i];
        const pivotY = sl.yOff + sl.h * 0.5;
        const windRx = Math.sin(elapsed * 2.3 + sl.phase) * 0.035 + hairSpring.pitch * 0.42 + hairSpring.bounce * 0.25;
        const windRz = Math.cos(elapsed * 1.9 + sl.phase) * 0.028 + hairSpring.roll * 0.55 + sl.side * (spdGain * 0.35 + Math.max(0, -p.vy) * 0.015);
        charMatChild(mStrand, headMat, hs * sl.xMul, pivotY, sl.z, sl.rx + windRx, sl.ry, sl.rz + windRz, 1, 1, 1);
        pushPartHairStrand(mStrand, 0, -sl.h * 0.5, 0, 0, 0, 0, sl.w, sl.h, sl.d, PAL.hair, 0.26, 0.0, 0.90, 0.88);
        pushPartSphere(mStrand, 0, -sl.h - 0.008, 0.002, 0, 0, 0, 0.026, 0.034, 0.026, PAL.hairTipRed, 0.34, 0.46, 0.70, 0.0);
      }

      charMatChild(mHairRoot, headMat, 0, hs * 0.24, -hs * 0.44, hairSpring.pitch * 0.65, 0, hairSpring.roll * 0.65, 1, 1, 1);
      for (let i = 0; i < BACK_STRANDS.length; i++) {
        const s = BACK_STRANDS[i];
        const pivotY = s.yOff + s.h * 0.5;
        const lateralFrac = s.x / 0.132;
        const phase = elapsed * 2.45 + i * 0.58;
        const rippleRx = Math.sin(phase) * (0.032 + 0.045 * aState.smoothSpd)
          + hairSpring.pitch * (0.35 + 0.14 * Math.abs(lateralFrac))
          + hairSpring.bounce * (0.38 + 0.12 * Math.cos(i * 0.7));
        const rippleRz = Math.cos(phase * 0.82) * (0.022 + 0.028 * aState.smoothSpd)
          + hairSpring.roll * 0.48
          + lateralFrac * (aState.smoothSpd * 0.09 + Math.max(0.0, -p.vy) * 0.018);
        charMatChild(mStrand, mHairRoot, s.x, pivotY, s.z, 0.04 + rippleRx, s.ry, s.rz + rippleRz, 1, 1, 1);
        pushPartHairStrand(mStrand, 0, -s.h * 0.5, 0, 0, 0, 0, s.w, s.h, s.d, PAL.hair, 0.28, 0.0, 0.95, 0.90);
        pushPartSphere(mStrand, 0, -s.h - 0.012, -0.003, 0, 0, 0, s.w * 1.02, 0.036, s.d * 0.98, PAL.hairTipRed, 0.36, 0.50, 0.70, 0.0);
      }

      const ahPitch = 0.18 + hairSpring.ahoge;
      const ahRoll = -0.22 + hairSpring.roll * 0.85 + Math.cos(elapsed * 2.7) * 0.04;
      charMatChild(mAhogeBase, headMat, 0.004, hs * 0.525, -0.004, ahPitch, 0, ahRoll, 1, 1, 1);
      pushPartHairStrand(mAhogeBase, 0, 0.024, 0, 0, 0, 0, 0.011, 0.048, 0.011, PAL.hair, 0.30, 0.0, 0.75, 0.52);
      charMatChild(mAhogeTip, mAhogeBase, 0, 0.046, 0, 0.42 + hairSpring.ahoge * 0.45, 0, 0.62 + hairSpring.roll * 0.35, 1, 1, 1);
      pushPartHairStrand(mAhogeTip, 0, 0.021, 0, 0, 0, 0, 0.009, 0.042, 0.009, PAL.hair, 0.32, 0.0, 0.70, 0.94);
      pushPartSphere(mAhogeTip, 0, 0.044, 0, 0, 0, 0, 0.011, 0.013, 0.011, PAL.hairTipRed, 0.36, 0.44, 0.55, 0.0);
    }

    // ---- MAIN PER-FRAME HERO UPDATE ----
    function updateHero(ctxOrDt, elapsedArg, playerArg) {
      let dt, elapsed, p;
      if (ctxOrDt && typeof ctxOrDt === "object") {
        dt = ctxOrDt.dt;
        elapsed = ctxOrDt.elapsed;
        p = ctxOrDt.inputCam.playerPos;
      } else {
        dt = ctxOrDt || 0.016;
        elapsed = elapsedArg || 0.0;
        p = playerArg || (engine.inputCam && engine.inputCam.playerPos);
      }
      if (!p) return;

      batcher.reset();
      if (faceDecalRenderer) faceDecalRenderer.reset();

      // 1) Step 1:1 R16 Animation Controller
      updateCharacterAnimation(dt, elapsed, p);

      // 2) Compute exact R16 hierarchical bone matrices
      computeRigMatrices(p);

      // 3) Smart Per-Move Alternating Stepping Footwork + 2-Bone Leg IK (All 12 Moves)
      let ikApplied = false;
      let activeStepFoot = 0;
      const _heavyOn = _hasAnimMath && (window.__USE_HEAVY_ANIM_SOLVER__ !== false);
      const teleported = prevHeavyInit && (Math.hypot(p.x - prevHeavyPX, p.z - prevHeavyPZ) > 1.5);
      prevHeavyPX = p.x;
      prevHeavyPZ = p.z;
      prevHeavyInit = true;
      const _moveDefIk = (window.ATTACK_MOVES && !!window.ATTACK_MOVES[p.attackStage]) ? window.ATTACK_MOVES[p.attackStage] : null;
      const _ikMode = _moveDefIk ? _moveDefIk.ikMode : "grounded_step";
      const _isAirborneLeapOrFlip = ((curPose.leapY || 0.0) > 0.06) || (Math.abs(wrapAngle(curPose.flipPitch || 0.0)) > 0.22) || !!p.plungeAirHold;
      const _spinVelAbs = Math.abs((squashState.spinOffset - _prevSpinForIk) / Math.max(dt, 0.004));
      _prevSpinForIk = squashState.spinOffset;
      const _spinIkWeight = (_ikMode === "spin_root") ? clamp(1.0 - smoothstep(1.2, 3.0, _spinVelAbs), 0.0, 1.0) : 1.0;

      if (teleported || !p.grounded || animState.dashing || _isAirborneLeapOrFlip || _spinIkWeight < 0.12) {
        footLocked[0] = 0;
        footLocked[1] = 0;
        _spinIkWasLow = (_spinIkWeight < 0.12);
        if (teleported) {
          resetPoseInertializer(curPose);
          if (inertHipY) inertHipY.reset();
          if (inertChRy) inertChRy.reset();
          if (inertSwordPitch) inertSwordPitch.reset();
          if (lagSpineYaw) lagSpineYaw.reset(0.0);
          if (bladeRecoilSpring) bladeRecoilSpring.reset(0.0, 0.0);
          if (kneeCompressSpring) kneeCompressSpring.reset(0.0, 0.0);
        }
      }

      if (
        _heavyOn &&
        !_kfClipHasLegs &&
        !(window.__POSE_EDITOR_OVERRIDE__ && window.__POSE_EDITOR_OVERRIDE__.active) &&
        p.grounded &&
        !_isAirborneLeapOrFlip &&
        _spinIkWeight >= 0.12 &&
        animState.attacking &&
        !animState.dashing &&
        p.attackStage >= 1 &&
        p.attackStage <= 12
      ) {
        const atkT = animState.attackProgress;
        const stg = p.attackStage;
        const getSurf = typeof window.getWalkableSurfaceY === "function" ? window.getWalkableSurfaceY : null;
        let pivotIsR = _moveDefIk ? !!_moveDefIk.pivotIsR : (stg === 1 || stg === 3);
        if (stg === 4 && window.__MOONLIGHT_SIDE__ === -1) pivotIsR = !pivotIsR;
        const stepStart = _moveDefIk ? _moveDefIk.stepFootStart : 0.30;
        const stepEnd = _moveDefIk ? _moveDefIk.stepFootEnd : 0.56;
        const steppingNow = (atkT >= stepStart && atkT <= stepEnd && !p.chargeActive);
        const maxLegReach = Math.max(0.25, (sk.thighLen + sk.shinLen) * 0.96);
        const maxReachSq = maxLegReach * maxLegReach * 1.45;
        const ankleRest = Math.max(0.055, sk.ankleY + 0.008);

        // World basis for athletic staggered greatsword stance (L = +X at yaw=0, Fwd = +Z at yaw=0)
        const _fy = (p.facingYaw || 0) + (_ikMode === "spin_root" ? squashState.spinOffset : 0.0);
        const _fwdX = Math.sin(_fy), _fwdZ = Math.cos(_fy);
        const _leftX = Math.cos(_fy), _leftZ = -Math.sin(_fy);
        const _heavyStance = !!(_moveDefIk && _moveDefIk.heavyImpact);
        const _latW = _heavyStance ? 0.23 : 0.20;
        const _leadF = _heavyStance ? 0.23 : 0.16;
        const _rearB = _heavyStance ? -0.20 : -0.15;
        const _lFwd = pivotIsR ? _leadF : _rearB;
        const _rFwd = pivotIsR ? _rearB : _leadF;

        const _desLX = p.x + _leftX * _latW + _fwdX * _lFwd;
        const _desLZ = p.z + _leftZ * _latW + _fwdZ * _lFwd;
        const _desLY = (getSurf ? getSurf(_desLX, _desLZ, 0) : p.worldY) + ankleRest;
        const _desRX = p.x - _leftX * _latW + _fwdX * _rFwd;
        const _desRZ = p.z - _leftZ * _latW + _fwdZ * _rFwd;
        const _desRY = (getSurf ? getSurf(_desRX, _desRZ, 0) : p.worldY) + ankleRest;

        // First grounded attack frame (or re-plant after spin/air): seed anchors from current rendered foot positions
        if (!footLocked[0] || !footLocked[1] || _spinIkWasLow) {
          footAnchorL[0] = mFootL[12];
          footAnchorL[2] = mFootL[14];
          footAnchorL[1] = (getSurf ? getSurf(footAnchorL[0], footAnchorL[2], 0) : p.worldY) + ankleRest;
          footAnchorR[0] = mFootR[12];
          footAnchorR[2] = mFootR[14];
          footAnchorR[1] = (getSurf ? getSurf(footAnchorR[0], footAnchorR[2], 0) : p.worldY) + ankleRest;
          footLocked[0] = 1;
          footLocked[1] = 1;
          _spinIkWasLow = false;
          _ikPrevStage = stg;
          _ikSteppingPrev = 0;
          _ikStepFootPrev = 0;
        }

        if (stg !== _ikPrevStage) {
          _ikPrevStage = stg;
          _ikSteppingPrev = 0;
          _ikStepFootPrev = 0;
        }

        const _lLagFwd = (footAnchorL[0] - p.x) * _fwdX + (footAnchorL[2] - p.z) * _fwdZ;
        const _rLagFwd = (footAnchorR[0] - p.x) * _fwdX + (footAnchorR[2] - p.z) * _fwdZ;
        const _maxLag = _heavyStance ? 0.32 : 0.25;
        const dLSq = (footAnchorL[0] - mHipL[12]) ** 2 + (footAnchorL[1] - mHipL[13]) ** 2 + (footAnchorL[2] - mHipL[14]) ** 2;
        const dRSq = (footAnchorR[0] - mHipR[12]) ** 2 + (footAnchorR[1] - mHipR[13]) ** 2 + (footAnchorR[2] - mHipR[14]) ** 2;
        const _pullL = (dLSq > maxReachSq || _lLagFwd < -_maxLag) ? 14.0 : (atkT < stepStart ? 8.5 : 4.5);
        const _pullR = (dRSq > maxReachSq || _rLagFwd < -_maxLag) ? 14.0 : (atkT < stepStart ? 8.5 : 4.5);

        const _curStepFoot = steppingNow ? (pivotIsR ? 1 : 2) : 0;
        if (steppingNow) {
          if (!_ikSteppingPrev || _ikStepFootPrev !== _curStepFoot) {
            if (_curStepFoot === 1) {
              _ikStepStartL[0] = footAnchorL[0];
              _ikStepStartL[1] = footAnchorL[1];
              _ikStepStartL[2] = footAnchorL[2];
            } else {
              _ikStepStartR[0] = footAnchorR[0];
              _ikStepStartR[1] = footAnchorR[1];
              _ikStepStartR[2] = footAnchorR[2];
            }
          }
          const uStep = clamp((atkT - stepStart) / Math.max(1e-4, stepEnd - stepStart), 0.0, 1.0);
          const uS = uStep * uStep * (3.0 - 2.0 * uStep);
          const arcLift = Math.sin(uStep * Math.PI) * (_heavyStance ? 0.10 : 0.07);
          if (pivotIsR) {
            activeStepFoot = 1;
            const landX = _desLX + _fwdX * 0.05;
            const landZ = _desLZ + _fwdZ * 0.05;
            footAnchorL[0] = _ikStepStartL[0] + (landX - _ikStepStartL[0]) * uS;
            footAnchorL[2] = _ikStepStartL[2] + (landZ - _ikStepStartL[2]) * uS;
            footAnchorL[1] = (getSurf ? getSurf(footAnchorL[0], footAnchorL[2], 0) : p.worldY) + ankleRest + arcLift;
            footAnchorR[0] = dampVal(footAnchorR[0], _desRX, dt, _pullR);
            footAnchorR[2] = dampVal(footAnchorR[2], _desRZ, dt, _pullR);
            footAnchorR[1] = (getSurf ? getSurf(footAnchorR[0], footAnchorR[2], 0) : p.worldY) + ankleRest;
          } else {
            activeStepFoot = 2;
            const landX = _desRX + _fwdX * 0.05;
            const landZ = _desRZ + _fwdZ * 0.05;
            footAnchorR[0] = _ikStepStartR[0] + (landX - _ikStepStartR[0]) * uS;
            footAnchorR[2] = _ikStepStartR[2] + (landZ - _ikStepStartR[2]) * uS;
            footAnchorR[1] = (getSurf ? getSurf(footAnchorR[0], footAnchorR[2], 0) : p.worldY) + ankleRest + arcLift;
            footAnchorL[0] = dampVal(footAnchorL[0], _desLX, dt, _pullL);
            footAnchorL[2] = dampVal(footAnchorL[2], _desLZ, dt, _pullL);
            footAnchorL[1] = (getSurf ? getSurf(footAnchorL[0], footAnchorL[2], 0) : p.worldY) + ankleRest;
          }
        } else {
          footAnchorL[0] = dampVal(footAnchorL[0], _desLX, dt, _pullL);
          footAnchorL[2] = dampVal(footAnchorL[2], _desLZ, dt, _pullL);
          footAnchorL[1] = (getSurf ? getSurf(footAnchorL[0], footAnchorL[2], 0) : p.worldY) + ankleRest;
          footAnchorR[0] = dampVal(footAnchorR[0], _desRX, dt, _pullR);
          footAnchorR[2] = dampVal(footAnchorR[2], _desRZ, dt, _pullR);
          footAnchorR[1] = (getSurf ? getSurf(footAnchorR[0], footAnchorR[2], 0) : p.worldY) + ankleRest;
        }
        _ikSteppingPrev = steppingNow ? 1 : 0;
        _ikStepFootPrev = _curStepFoot;

        // Solve hip-local 2-Bone IK with persistent cross-frame smoothing & smooth blend (converges 100% to ground ankle height!)
        worldToHipLocal(footAnchorL[0], footAnchorL[1], footAnchorL[2], mHips, _localFootTarget);
        solveTwoBoneIK(0, 0, 0, _localFootTarget[0] - sk.hipXAbs, _localFootTarget[1], _localFootTarget[2], 0.08, -0.15, 0.85, sk.thighLen, sk.shinLen, _ikOutL);
        solveLegAnglesFromIK(_ikOutL, curPose.hipRx, _ikAnglesL);
        _ikAnglesL[1] = clamp(_ikAnglesL[1], -0.25, 0.65);

        worldToHipLocal(footAnchorR[0], footAnchorR[1], footAnchorR[2], mHips, _localFootTarget);
        solveTwoBoneIK(0, 0, 0, _localFootTarget[0] + sk.hipXAbs, _localFootTarget[1], _localFootTarget[2], -0.08, -0.15, 0.85, sk.thighLen, sk.shinLen, _ikOutR);
        solveLegAnglesFromIK(_ikOutR, curPose.hipRx, _ikAnglesR);
        _ikAnglesR[1] = clamp(_ikAnglesR[1], -0.65, 0.25);

        if (!_ikSmoothInit) {
          _ikSmoothL[0] = curPose.lLRx; _ikSmoothL[1] = curPose.lLRz; _ikSmoothL[2] = curPose.kLRx; _ikSmoothL[3] = curPose.fLRx; _ikSmoothL[4] = curPose.fLRz;
          _ikSmoothR[0] = curPose.lRRx; _ikSmoothR[1] = curPose.lRRz; _ikSmoothR[2] = curPose.kRRx; _ikSmoothR[3] = curPose.fRRx; _ikSmoothR[4] = curPose.fRRz;
          _ikSmoothInit = true;
        }
        const _kIkTrack = 28.0;
        for (let j = 0; j < 5; j++) {
          _ikSmoothL[j] = dampVal(_ikSmoothL[j], _ikAnglesL[j], dt, _kIkTrack);
          _ikSmoothR[j] = dampVal(_ikSmoothR[j], _ikAnglesR[j], dt, _kIkTrack);
        }
        _ikBlend = dampVal(_ikBlend, _spinIkWeight, dt, 22.0);
        const _ib = clamp(_ikBlend, 0.0, 1.0);
        curPose.lLRx += (_ikSmoothL[0] - curPose.lLRx) * _ib;
        curPose.lLRz += (_ikSmoothL[1] - curPose.lLRz) * _ib;
        curPose.kLRx += (_ikSmoothL[2] - curPose.kLRx) * _ib;
        curPose.fLRx += (_ikSmoothL[3] - curPose.fLRx) * _ib;
        curPose.fLRz += (_ikSmoothL[4] - curPose.fLRz) * _ib;
        curPose.lRRx += (_ikSmoothR[0] - curPose.lRRx) * _ib;
        curPose.lRRz += (_ikSmoothR[1] - curPose.lRRz) * _ib;
        curPose.kRRx += (_ikSmoothR[2] - curPose.kRRx) * _ib;
        curPose.fRRx += (_ikSmoothR[3] - curPose.fRRx) * _ib;
        curPose.fRRz += (_ikSmoothR[4] - curPose.fRRz) * _ib;

        computeRigMatrices(p, curPose.hipY);
        ikApplied = true;
      } else {
        footLocked[0] = 0;
        footLocked[1] = 0;
        _ikPrevStage = 0;
        _ikSteppingPrev = 0;
        _ikStepFootPrev = 0;
        _ikSmoothInit = false;
        _ikBlend = 0.0;
      }

      let renderHipY = curPose.hipY;
      // 3b) Exact 1:1 Ground-Plant Foot Correction & Anti-Sink Terrain Guard (boots NEVER sink below terrain on any move!)
      const _peOvActive = !!(window.__POSE_EDITOR_OVERRIDE__ && window.__POSE_EDITOR_OVERRIDE__.active);
      // Active on ALL grounded states (idle / walk / run / combat) — previously idle & locomotion skipped this and
      // boots sank ~4.5cm into the bare-dirt spawn clearing where no grass hides the feet.
      // Use temporary renderHipY (NEVER mutate curPose.hipY) to avoid dampVal <-> ground-plant vertical bounce loops.
      const shouldGroundPlant = !_peOvActive && !_kfClipHasLegs && !_isAirborneLeapOrFlip && p.grounded && (p.y || 0) <= 1e-4;
      if (shouldGroundPlant) {
        const sy = squashState.y || 1.0;
        const restAnkleY = Math.max(0.055, sk.ankleY + 0.008);
        const fLLen = Math.hypot(mFootL[8], mFootL[9], mFootL[10]) || 1.0;
        const fRLen = Math.hypot(mFootR[8], mFootR[9], mFootR[10]) || 1.0;
        const fwdLY = mFootL[9] / fLLen;
        const fwdRY = mFootR[9] / fRLen;
        const bootDropL = Math.sqrt(Math.max(0.2, 1.0 - fwdLY * fwdLY)) * restAnkleY * sy
          + (fwdLY < 0 ? -fwdLY * 0.105 * sy : fwdLY * 0.045 * sy);
        const bootDropR = Math.sqrt(Math.max(0.2, 1.0 - fwdRY * fwdRY)) * restAnkleY * sy
          + (fwdRY < 0 ? -fwdRY * 0.105 * sy : fwdRY * 0.045 * sy);
        const getSurfGp = typeof window.getWalkableSurfaceY === "function" ? window.getWalkableSurfaceY : null;
        const surfLY = getSurfGp ? getSurfGp(mFootL[12], mFootL[14], 0) : p.worldY;
        const surfRY = getSurfGp ? getSurfGp(mFootR[12], mFootR[14], 0) : p.worldY;
        const minBootAboveGround = Math.min(
          (mFootL[13] - surfLY) - bootDropL,
          (mFootR[13] - surfRY) - bootDropR
        );
        if (!ikApplied) {
          const rawCorr = clamp(minBootAboveGround / Math.max(0.5, sy), -0.45, 0.45);
          // Smooth downward grounding so swinging feet during sword carry walk/run never bounce the pelvis
          const gpRate = rawCorr < _smoothPlantCorr ? 26.0 : 9.0;
          _smoothPlantCorr = dampVal(_smoothPlantCorr, rawCorr, dt, gpRate);
          if (Math.abs(_smoothPlantCorr) > 5e-4) {
            renderHipY -= _smoothPlantCorr;
            computeRigMatrices(p, renderHipY);
          }
        } else if (ikApplied && minBootAboveGround < -0.003) {
          _smoothPlantCorr = 0.0;
          const lift = clamp(minBootAboveGround / Math.max(0.5, sy), -0.35, 0.0);
          renderHipY -= lift;
          computeRigMatrices(p, renderHipY);
        } else {
          _smoothPlantCorr = 0.0;
        }
      } else {
        _smoothPlantCorr = 0.0;
      }

      // 3b-hard) Hard Floor Collision Anti-Sink Guard (prevents feet from EVER penetrating terrain/studio floor,
      // including Anim Studio override previews & keyframe clips with explicit leg angles; toggle via window.__FLOOR_COLLISION__)
      const floorCollisionOn = (window.__FLOOR_COLLISION__ !== false);
      if (floorCollisionOn && !_isAirborneLeapOrFlip && p.grounded && (p.y || 0) <= 1e-4) {
        const syFc = squashState.y || 1.0;
        const restAnkleFc = Math.max(0.055, sk.ankleY + 0.008);
        const fLLenFc = Math.hypot(mFootL[8], mFootL[9], mFootL[10]) || 1.0;
        const fRLenFc = Math.hypot(mFootR[8], mFootR[9], mFootR[10]) || 1.0;
        const fwdLYFc = mFootL[9] / fLLenFc;
        const fwdRYFc = mFootR[9] / fRLenFc;
        const bootDropLFc = Math.sqrt(Math.max(0.2, 1.0 - fwdLYFc * fwdLYFc)) * restAnkleFc * syFc
          + (fwdLYFc < 0 ? -fwdLYFc * 0.105 * syFc : fwdLYFc * 0.045 * syFc);
        const bootDropRFc = Math.sqrt(Math.max(0.2, 1.0 - fwdRYFc * fwdRYFc)) * restAnkleFc * syFc
          + (fwdRYFc < 0 ? -fwdRYFc * 0.105 * syFc : fwdRYFc * 0.045 * syFc);
        const getSurfFc = typeof window.getWalkableSurfaceY === "function" ? window.getWalkableSurfaceY : null;
        const surfLFc = getSurfFc ? getSurfFc(mFootL[12], mFootL[14], 0) : (p.worldY || 0);
        const surfRFc = getSurfFc ? getSurfFc(mFootR[12], mFootR[14], 0) : (p.worldY || 0);
        const minPen = Math.min(
          (mFootL[13] - surfLFc) - bootDropLFc,
          (mFootR[13] - surfRFc) - bootDropRFc
        );
        if (minPen < -0.0005) {
          const liftFc = clamp(minPen / Math.max(0.5, syFc), -0.60, 0.0);
          renderHipY -= liftFc;
          computeRigMatrices(p, renderHipY);
        }
      }

      // 3c) Same-frame Blade-Tip Ground Clamp (active across ALL 12 moves including Keyframe Clips!)
      // Allows crisp ground-kiss (0.025m) on vertical crater slams while never letting the blade clip beneath hills
      let swordClamped = false;
      let swordGroundY = p.worldY;
      if (_heavyOn && animState.swordVisible && !_isAirborneLeapOrFlip && typeof window.getWalkableSurfaceY === "function") {
        swordGroundY = window.getWalkableSurfaceY(swordTipWorld[0], swordTipWorld[2], 0);
        const minClear = (_moveDefIk && _moveDefIk.allowGroundBladeKiss) ? 0.025 : 0.055;
        const minTipY = swordGroundY + minClear;
        if (swordTipWorld[1] < minTipY) {
          const pen = minTipY - swordTipWorld[1];
          const tipOffR = 0.14 + 0.94 * (modelProps.bladeLength || 1.0);
          const pitchLift = Math.asin(clamp(pen / tipOffR, 0.0, 0.95));
          const liftedPitch = curPose.swordPitch - pitchLift;
          if (bladeRecoilSpring && animState.attacking && !(_moveDefIk && _moveDefIk.allowGroundBladeKiss)) {
            bladeRecoilSpring.impulse(-pitchLift * 2.4);
          }
          charMatChild(mSword, mHandR, 0.014, -0.048, 0.030, liftedPitch, curPose.swordRoll || 0.0, 0.0, 1, 1, 1);
          swordBaseWorld[0] = mSword[12] + mSword[4] * 0.14;
          swordBaseWorld[1] = mSword[13] + mSword[5] * 0.14;
          swordBaseWorld[2] = mSword[14] + mSword[6] * 0.14;
          swordTipWorld[0]  = mSword[12] + mSword[4] * tipOffR;
          swordTipWorld[1]  = mSword[13] + mSword[5] * tipOffR;
          swordTipWorld[2]  = mSword[14] + mSword[6] * tipOffR;
          curPose.swordPitch = liftedPitch;
          swordClamped = true;
          if (animState.twoHandSingleSword && animState.twoHandLocked && !animState.unarmedMode) {
            solveTwoHandHiltIK();
          }
        }
      }
      let swordClampedL = false;
      let swordGroundYL = p.worldY;
      const basePitchForL = Number.isFinite(animState.swordPitchL) ? animState.swordPitchL : ((Number.isFinite(animState.swordPitch) ? animState.swordPitch : Math.PI * 0.46) * 0.96);
      let finalPitchL = basePitchForL;
      if (_heavyOn && animState.swordVisible && !_isAirborneLeapOrFlip && mHandL && typeof window.getWalkableSurfaceY === "function") {
        swordGroundYL = window.getWalkableSurfaceY(swordTipWorldL[0], swordTipWorldL[2], 0);
        const minClearL = (_moveDefIk && _moveDefIk.allowGroundBladeKiss) ? 0.025 : 0.055;
        const minTipYL = swordGroundYL + minClearL;
        if (swordTipWorldL[1] < minTipYL) {
          const penL = minTipYL - swordTipWorldL[1];
          const tipOffL = 0.14 + 0.92 * (modelProps.bladeLength || 1.0);
          const pitchLiftL = Math.asin(clamp(penL / tipOffL, 0.0, 0.95));
          finalPitchL = basePitchForL - pitchLiftL;
          const curRollL = Number.isFinite(curPose.swordRollL) ? curPose.swordRollL : -(curPose.swordRoll || 0.0);
          charMatChild(mSwordL, mHandL, -0.014, -0.048, 0.030, finalPitchL, curRollL, 0.0, 1, 1, 1);
          swordBaseWorldL[0] = mSwordL[12] + mSwordL[4] * 0.14;
          swordBaseWorldL[1] = mSwordL[13] + mSwordL[5] * 0.14;
          swordBaseWorldL[2] = mSwordL[14] + mSwordL[6] * 0.14;
          swordTipWorldL[0]  = mSwordL[12] + mSwordL[4] * tipOffL;
          swordTipWorldL[1]  = mSwordL[13] + mSwordL[5] * tipOffL;
          swordTipWorldL[2]  = mSwordL[14] + mSwordL[6] * tipOffL;
          swordClampedL = true;
        }
      }
      // Sync clamped R & L pitches to animState so rendered blades in 16c match trail endpoints 1:1
      animState.swordPitch = curPose.swordPitch;
      const finalRollL = Number.isFinite(curPose.swordRollL) ? curPose.swordRollL : -(curPose.swordRoll || 0.0);
      animState.swordPitchL = finalPitchL;
      animState.swordRollL = finalRollL;
      curPose.swordPitchL = finalPitchL;
      curPose.swordRollL = finalRollL;
      _heavyAnimDebug.swordTipYL = swordTipWorldL[1];
      _heavyAnimDebug.swordClampedL = swordClampedL;
      _heavyAnimDebug.bladeTipClearanceL = swordTipWorldL[1] - swordGroundYL;
      _heavyAnimDebug.active = _heavyOn;
      _heavyAnimDebug.attackStage = p.attackStage;
      _heavyAnimDebug.moveName = _moveDefIk ? _moveDefIk.name : (animState.dashing ? "Dash" : (animState.airborne ? "Airborne" : "Idle"));
      _heavyAnimDebug.attackProgress = animState.attackProgress;
      _heavyAnimDebug.swordPitch = curPose.swordPitch;
      _heavyAnimDebug.swordRoll = curPose.swordRoll || 0.0;
      _heavyAnimDebug.swordTipY = swordTipWorld[1];
      _heavyAnimDebug.swordGroundY = swordGroundY;
      _heavyAnimDebug.swordClamped = swordClamped;
      _heavyAnimDebug.bladeRecoil = bladeRecoilSpring ? bladeRecoilSpring.getValue() : 0;
      _heavyAnimDebug.physEnabled = !!(combatPhysRig && combatPhysRig.isEnabled());
      _heavyAnimDebug.physPhase = _physTelem.phaseCode;
      _heavyAnimDebug.physBladeLagR = _physTelem.bladeLagR;
      _heavyAnimDebug.physBladeLagL = _physTelem.bladeLagL;
      _heavyAnimDebug.physTorsoLag = _physTelem.torsoLag;
      _heavyAnimDebug.physCentrifugalLean = _physTelem.centrifugalLean;
      _heavyAnimDebug.kneeCompress = kneeCompressSpring ? kneeCompressSpring.getValue() : 0;
      _heavyAnimDebug.inertOffsetMag = _inertMag;
      _heavyAnimDebug.hipY = curPose.hipY;
      _heavyAnimDebug.footLockedL = footLocked[0];
      _heavyAnimDebug.footLockedR = footLocked[1];
      _heavyAnimDebug.activeStepFoot = activeStepFoot;
      _heavyAnimDebug.spinOffset = squashState.spinOffset;
      _heavyAnimDebug.flipPitch = curPose.flipPitch || 0.0;
      _heavyAnimDebug.leapY = curPose.leapY || 0.0;
      _heavyAnimDebug.bladeTipClearance = swordTipWorld[1] - swordGroundY;
      _heavyAnimDebug.footLX = mFootL[12]; _heavyAnimDebug.footLY = mFootL[13]; _heavyAnimDebug.footLZ = mFootL[14];
      _heavyAnimDebug.footRX = mFootR[12]; _heavyAnimDebug.footRY = mFootR[13]; _heavyAnimDebug.footRZ = mFootR[14];
      _heavyAnimDebug.ankleRest = Math.max(0.055, sk.ankleY + 0.008);

      // Record final post-IK / post-ground-plant / post-blade-clamp rendered pose for zero-pop next inertialization!
      if (!_peOvActive) {
        recordRenderedPose(curPose, squashState.spinOffset, dt);
      }

      // 4) Sync rig telemetry fields for Specialists 2, 3 & Combat VFX
      rig.chainSwingX = hairSpring.hookRx;
      rig.chainSwingZ = hairSpring.hookRz;
      rig.attacking = animState.attacking;
      rig.dashing = animState.dashing;
      rig.airborne = animState.airborne;
      rig.swordPitch = curPose.swordPitch;
      rig.swordPitchL = finalPitchL;
      rig.swordVisible = animState.swordVisible;
      rig.spinOffset = squashState.spinOffset;

      // 5) Compute exact head world velocity / angular velocity coupling & step Specialist 2 springs
      const headYawVel = updateHeadKinematics(dt, p);
      if (hairFace && typeof hairFace.updateSprings === "function") {
        hairFace.updateSprings(dt, elapsed, p, headYawVel);
      }

      // 6) Render GPU-skinned Planar Puppet C GLB (when loaded & enabled) OR procedural R16 Body/Outfit + Hair/Face
      const _useGlbPuppet = !!(glbPuppetEnabled && glbHeroRenderer && glbHeroRenderer.isReady());
      if (_useGlbPuppet) {
        glbHeroRenderer.updateFromHeroRig(rig, sk, curPose, animState, renderHipY);
        // Keep greatsword(s) mounted directly on the GLB puppet's hands so grips & trails stay locked
        const _lVis = animState.layerVis || null;
        const _showWep = !_lVis || _lVis.weapon !== false;
        const _swordVis = !(typeof window !== "undefined" && window.__HIDE_SWORD__) || !!(p && p.attackTimer > 0);
        const _glbHandR = glbHeroRenderer.getHandWorldMat(true) || rig.mHandR;
        const _glbHandL = glbHeroRenderer.getHandWorldMat(false) || rig.mHandL;
        if (_showWep && _swordVis && _glbHandR && bodyOutfit && typeof bodyOutfit.renderFlaredGreatsword === "function") {
          const _leftHandForSword = (animState.twoHandSingleSword || animState.unarmedMode || animState.isFireball13) ? null : _glbHandL;
          bodyOutfit.renderFlaredGreatsword(_glbHandR, curPose.swordPitch, curPose.swordRoll || 0.0, _leftHandForSword, finalPitchL, curPose.swordRollL || 0.0);
        }
      } else {
        if (bodyOutfit && typeof bodyOutfit.render === "function") {
          bodyOutfit.render(rig, sk, elapsed, p, animState);
        } else {
          renderFallbackBodyOutfit(rig, sk, elapsed, p, animState);
        }

        if (hairFace && typeof hairFace.render === "function") {
          hairFace.render(rig.mHead, sk.headSize, elapsed, p, animState);
        } else {
          renderFallbackHairFace(rig.mHead, sk.headSize, elapsed, p, animState);
        }
      }

      batcher.upload();
      if (faceDecalRenderer) faceDecalRenderer.upload();
    }

    // Apply saved/default Hero Model Proportions at startup (zero per-frame GC)
    applyModelProportions(_readSavedHeroModelCfg());
    engine.registerUpdate(updateHero);
    if (typeof engine.registerShadowPass === "function" && typeof batcher.drawShadow === "function") {
      engine.registerShadowPass((shadowPass) => {
        if (glbPuppetEnabled && glbHeroRenderer && glbHeroRenderer.isReady()) {
          glbHeroRenderer.drawShadow(shadowPass);
        }
        batcher.drawShadow(shadowPass);
      });
    }
    if (useHeroHybrid4x) {
      engine.registerHeroHybridPass((rPass) => {
        if (glbPuppetEnabled && glbHeroRenderer && glbHeroRenderer.isReady()) {
          glbHeroRenderer.drawOpaque(rPass);
        }
        batcher.drawOpaque(rPass);
        if (faceDecalRenderer) faceDecalRenderer.draw(rPass);
        batcher.drawTranslucent(rPass);
      });
    } else {
      engine.registerRenderPass("hero_opaque", engine.EARLY_Z_LAYERS.HERO_PLAYER, (rPass) => {
        if (glbPuppetEnabled && glbHeroRenderer && glbHeroRenderer.isReady()) {
          glbHeroRenderer.drawOpaque(rPass);
        }
        batcher.drawOpaque(rPass);
        if (faceDecalRenderer) faceDecalRenderer.draw(rPass);
      });
      engine.registerRenderPass("hero_translucent", engine.EARLY_Z_LAYERS.TRANSPARENT_VFX, (rPass) => batcher.drawTranslucent(rPass));
    }

    return {
      batcher,
      BIO: sk,
      PAL,
      rig,
      swordBaseWorld,
      swordTipWorld,
      swordBaseWorldL,
      swordTipWorldL,
      setSwordHidden(hidden) { window.__HIDE_SWORD__ = !!hidden; },
      isSwordHidden() { return !!window.__HIDE_SWORD__; },
      getHeavyAnimDebug() { return _heavyAnimDebug; },
      applyModelProportions,
      getModelProportions() { return modelProps; },
      getModelConfig() {
        return {
          version: 1,
          preset: modelProps.preset || "default",
          proportions: {
            headScale: modelProps.headScale,
            torsoLength: modelProps.torsoLength,
            armLength: modelProps.armLength,
            legLength: modelProps.legLength,
            shoulderWidth: modelProps.shoulderWidth,
            waistWidth: modelProps.waistWidth,
            legThickness: modelProps.legThickness,
            bladeLength: modelProps.bladeLength,
            bladeWidth: modelProps.bladeWidth,
            bladeThickness: modelProps.bladeThickness,
          },
          faceScales: {
            eyeScale: modelProps.eyeScale,
            mouthScale: modelProps.mouthScale,
            ahogeScale: modelProps.ahogeScale,
          },
        };
      },
      resetModelProportions() { return applyModelProportions(_modelBaseRef || HERO_MODEL_DEFAULT_BASE); },
      getBladeTipOffsetR() { return 0.14 + 0.94 * (modelProps.bladeLength || 1.0); },
      getBladeTipOffsetL() { return 0.14 + 0.92 * (modelProps.bladeLength || 1.0); },
      setSolidMannequin(on) {
        animState.solidMannequin = !!on;
        return animState.solidMannequin;
      },
      isSolidMannequin() { return !!animState.solidMannequin; },
      setLayerVis(partial) {
        if (!animState.layerVis) animState.layerVis = { outfit: true, hairFace: true, weapon: true };
        if (partial && typeof partial === "object") Object.assign(animState.layerVis, partial);
        return animState.layerVis;
      },
      getLayerVis() {
        return animState.layerVis || { outfit: true, hairFace: true, weapon: true };
      },
      setClayShade(key) {
        animState.clayShade = (key === "sand" || key === "charcoal") ? key : "neutral";
        return animState.clayShade;
      },
      getClayShade() { return animState.clayShade || "neutral"; },
      setGlbPuppetEnabled(on, customUrl) {
        glbPuppetEnabled = !!on;
        try {
          if (typeof localStorage !== "undefined") localStorage.setItem("toram_hero_glb", glbPuppetEnabled ? "1" : "0");
        } catch (_) {}
        if (glbPuppetEnabled && glbHeroRenderer && !glbHeroRenderer.isReady()) {
          glbHeroRenderer.loadFromUrl(customUrl || window.ToramGlbHero.DEFAULT_GLB_URL);
        }
        return glbPuppetEnabled;
      },
      isGlbPuppetEnabled() { return !!(glbPuppetEnabled && glbHeroRenderer && glbHeroRenderer.isReady()); },
      getGlbPuppetStatus() {
        return glbHeroRenderer ? Object.assign({ enabled: glbPuppetEnabled }, glbHeroRenderer.getStatus()) : { enabled: false, status: "unavailable", ready: false };
      },
      HERO_MODEL_LIMITS,
      HERO_MODEL_STORAGE_KEY,
      sampleClipBladeArc(stage, hand, u0, u1, outArr, count, outMeta) {
        const clip = window.__KEYFRAME_CLIPS__ && window.__KEYFRAME_CLIPS__[stage];
        const pNow = (engine.inputCam && engine.inputCam.playerPos) ? engine.inputCam.playerPos : null;
        if (!clip || !pNow || typeof window.evalKeyframeClip !== "function" || !outArr) return 0;
        const n = Math.max(2, Math.min(24, count || 16));
        const savedPose = Object.assign({}, curPose);
        const savedSpin = squashState.spinOffset;
        const savedTip = [swordTipWorld[0], swordTipWorld[1], swordTipWorld[2]];
        const savedTipL = [swordTipWorldL[0], swordTipWorldL[1], swordTipWorldL[2]];
        const scratchOp = {};
        let leapSum = 0.0;
        for (let i = 0; i < n; i++) {
          const frac = i / (n - 1);
          const u = u0 + (u1 - u0) * frac;
          window.evalKeyframeClip(clip, u, scratchOp);
          curPose.hipX = scratchOp.hipX || 0;
          curPose.hipZ = scratchOp.hipZ || 0;
          curPose.hipY = restHipY + (scratchOp.hipY || 0);
          curPose.hipRx = scratchOp.hipRx || 0;
          curPose.hipRy = scratchOp.hipRy || 0;
          curPose.hipRz = 0;
          curPose.chRx = scratchOp.chRx || 0;
          curPose.chRy = scratchOp.chRy || 0;
          curPose.chRz = 0;
          curPose.nkRy = -(curPose.hipRy + curPose.chRy) * 0.25;
          curPose.hdRy = -(curPose.hipRy + curPose.chRy) * 0.55;
          curPose.aRRx = scratchOp.aRRx || 0;
          curPose.aRRy = scratchOp.aRRy || 0;
          curPose.aRRz = scratchOp.aRRz || 0;
          curPose.eRRx = scratchOp.eRRx || -0.15;
          curPose.swordPitch = scratchOp.swordPitch || DEFAULT_SWORD_PITCH;
          curPose.swordRoll = scratchOp.swordRoll || 0;
          curPose.swordPitchL = Number.isFinite(scratchOp.swordPitchL) ? scratchOp.swordPitchL : curPose.swordPitch * 0.96;
          curPose.swordRollL = Number.isFinite(scratchOp.swordRollL) ? scratchOp.swordRollL : -curPose.swordRoll;
          curPose.flipPitch = scratchOp.flip || 0;
          curPose.leapY = (scratchOp.leapY && scratchOp.leapY > 0) ? scratchOp.leapY : 0;
          squashState.spinOffset = scratchOp.spin || 0;
          leapSum += curPose.leapY;
          if (Number.isFinite(scratchOp.aLRx) && Number.isFinite(scratchOp.eLRx)) {
            curPose.aLRx = scratchOp.aLRx;
            curPose.aLRy = scratchOp.aLRy || 0;
            curPose.aLRz = scratchOp.aLRz || 0;
            curPose.eLRx = scratchOp.eLRx;
          } else {
            solveTwoHandLeftArm(curPose.aRRx, curPose.aRRy, curPose.aRRz, curPose.eRRx, curPose.hRRx, 1.0, leftArmCoupled);
            curPose.aLRx = leftArmCoupled.armX;
            curPose.aLRy = leftArmCoupled.armY;
            curPose.aLRz = leftArmCoupled.armZ;
            curPose.eLRx = leftArmCoupled.elbowX;
          }
          computeRigMatrices(pNow, curPose.hipY);
          const tip = hand === "L" ? swordTipWorldL : swordTipWorld;
          outArr[i * 3] = tip[0];
          outArr[i * 3 + 1] = tip[1];
          outArr[i * 3 + 2] = tip[2];
        }
        if (outMeta) {
          outMeta.avgLeapY = leapSum / n;
          outMeta.baseX = pNow.x;
          outMeta.baseY = pNow.worldY + outMeta.avgLeapY;
          outMeta.baseZ = pNow.z;
          outMeta.yaw = pNow.facingYaw || 0;
        }
        Object.assign(curPose, savedPose);
        squashState.spinOffset = savedSpin;
        swordTipWorld[0] = savedTip[0]; swordTipWorld[1] = savedTip[1]; swordTipWorld[2] = savedTip[2];
        swordTipWorldL[0] = savedTipL[0]; swordTipWorldL[1] = savedTipL[1]; swordTipWorldL[2] = savedTipL[2];
        computeRigMatrices(pNow, curPose.hipY);
        return n;
      },
    };
  }


