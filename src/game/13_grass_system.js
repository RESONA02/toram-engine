  // ================= game/13_grass_system.js =================
  // ================= GAME STEP 2: 2-LAYER GRASS + 6-FRAME FAR CARDS + WILD WHEAT + CLOVER ROSETTES =================
  function createGrassSystem(engine, nearMesh, farCardMesh, farCardTex, wheatMesh) {
    const { device, format, globalBGL, globalBG } = engine.gpu;
    const MAX_TUFTS = CFG.grass.maxCount;
    let activeTufts = CFG.grass.defaultCount; // 24,000 Desktop default, slider up to 32,768

    // 1:1 Grass Distribution: 86% wind-aligned drifts (135 clusters) + 14% sparse wild (createRng(20261217))
    const tuftData = new Float32Array(MAX_TUFTS * 12); // 48B per tuft (3 x vec4)
    const rng = createRng(20261217);
    const windAng = Math.atan2(0.36, 1.0);
    const clusters = [];
    for (let c = 0; c < 135; c++) {
      // Exact 1:1 RNG call order matching toram_morning_hq_grass.html (lines 26760-26779)
      const a = rng() * TAU;
      let dist;
      if (c < 42) dist = 4.2 + Math.pow(rng(), 0.78) * 32.0;
      else if (c < 92) dist = 28.0 + Math.pow(rng(), 0.75) * 58.0;
      else dist = 76.0 + Math.pow(rng(), 0.74) * 194.0;
      const cx = Math.cos(a) * dist, cz = Math.sin(a) * dist;
      if (bareClearingFactor(cx, cz) < 0.25) continue;
      const isLongDrift = rng() < 0.62;
      clusters.push({
        cx, cz,
        rad: dist > 140 ? 7.5 + rng() * 10.5 : (dist > 60 ? 4.8 + rng() * 7.2 : 2.4 + rng() * 3.8),
        heightBias: 0.90 + rng() * 0.44,
        elongX: isLongDrift ? 1.85 + rng() * 1.45 : 0.95 + rng() * 0.65,
        elongZ: isLongDrift ? 0.48 + rng() * 0.34 : 0.72 + rng() * 0.45,
        rot: windAng + (rng() - 0.5) * (isLongDrift ? 0.48 : 1.8),
      });
    }

    let placed = 0;
    const driftTarget = Math.floor(MAX_TUFTS * 0.86);
    let guard = 0;
    while (placed < driftTarget && guard < driftTarget * 4 && clusters.length > 0) {
      guard++;
      const cl = clusters[(rng() * clusters.length) | 0];
      const a = rng() * TAU;
      const falloff = Math.pow(rng(), 1.32);
      const lx = Math.cos(a) * falloff * cl.rad * cl.elongX;
      const lz = Math.sin(a) * falloff * cl.rad * cl.elongZ;
      const cs = Math.cos(cl.rot), sn = Math.sin(cl.rot);
      const x = cl.cx + lx * cs - lz * sn;
      const z = cl.cz + lx * sn + lz * cs;
      const cf = bareClearingFactor(x, z);
      if (cf < 0.08 || (cf < 0.92 && rng() > cf * cf)) continue;

      const edgeT = Math.min(1.0, falloff * 1.15);
      const s = ((1.04 + rng() * 0.44) * (1.0 - edgeT) + (0.50 + rng() * 0.34) * edgeT) * cl.heightBias * (0.55 + 0.45 * cf);
      // Exact 1:1 RNG call order: rx, ry, rz, sx, sy, sz
      const rx = (rng() - 0.5) * 0.16;
      const ry = rng() * TAU;
      const rz = (rng() - 0.5) * 0.16;
      const sx = s * (0.90 + rng() * 0.34);
      const sy = s * (0.84 + rng() * 0.48);
      const sz = s * (0.90 + rng() * 0.34);
      const o = placed * 12;
      tuftData[o]      = x;
      tuftData[o + 1]  = getTerrainHeight(x, z) - 0.05;
      tuftData[o + 2]  = z;
      tuftData[o + 3]  = sy;
      tuftData[o + 4]  = rx;
      tuftData[o + 5]  = ry;
      tuftData[o + 6]  = rz;
      tuftData[o + 7]  = sx;
      tuftData[o + 8]  = sz;
      tuftData[o + 9]  = edgeT;
      tuftData[o + 10] = 1.0; // alive
      tuftData[o + 11] = 0.0;
      placed++;
    }

    guard = 0;
    while (placed < MAX_TUFTS && guard < MAX_TUFTS * 4) {
      guard++;
      const a = rng() * TAU;
      const r = 3.6 + Math.pow(rng(), 0.72) * 158.0;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const cf = bareClearingFactor(x, z);
      if (cf < 0.15 || rng() > cf) continue;
      const s = (0.48 + rng() * 0.40) * (0.55 + 0.45 * cf);
      // Exact 1:1 RNG call order: rx, ry, rz, sx, sy, sz, plus reference pickMeadowColor(0.55 + rng() * 0.45)
      const rx = (rng() - 0.5) * 0.14;
      const ry = rng() * TAU;
      const rz = (rng() - 0.5) * 0.14;
      const sx = s * (0.85 + rng() * 0.32);
      const sy = s * (0.72 + rng() * 0.36);
      const sz = s * (0.85 + rng() * 0.32);
      const cSeed = 0.55 + rng() * 0.45;
      const o = placed * 12;
      tuftData[o]      = x;
      tuftData[o + 1]  = getTerrainHeight(x, z) - 0.05;
      tuftData[o + 2]  = z;
      tuftData[o + 3]  = sy;
      tuftData[o + 4]  = rx;
      tuftData[o + 5]  = ry;
      tuftData[o + 6]  = rz;
      tuftData[o + 7]  = sx;
      tuftData[o + 8]  = sz;
      tuftData[o + 9]  = cSeed;
      tuftData[o + 10] = 1.0; // alive
      tuftData[o + 11] = 0.0;
      placed++;
    }

    const allTuftsBuf = device.createBuffer({
      label: "AllTuftsSSBO48B",
      size: tuftData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(allTuftsBuf, 0, tuftData);

    const nearIdxBuf = device.createBuffer({
      label: "NearVisibleIndicesSSBO",
      size: MAX_TUFTS * 4,
      usage: GPUBufferUsage.STORAGE,
    });
    const farIdxBuf = device.createBuffer({
      label: "FarVisibleIndicesSSBO",
      size: MAX_TUFTS * 4,
      usage: GPUBufferUsage.STORAGE,
    });

    // Near uses drawIndexedIndirect (5 u32 = 20B), Far uses drawIndirect (4 u32 = 16B)
    const nearIndirectBuf = device.createBuffer({
      label: "NearGrassIndirectArgs",
      size: 20,
      usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    const farIndirectBuf = device.createBuffer({
      label: "FarGrassIndirectArgs",
      size: 16,
      usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    const uniqueCountBuf = device.createBuffer({
      label: "GrassUniqueVisibleCount",
      size: 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    const readbackBuf = device.createBuffer({
      label: "GrassCountsReadback",
      size: 40,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const nearReset = new Uint32Array([nearMesh.indexCount, 0, 0, 0, 0]);
    const farReset = new Uint32Array([farCardMesh.vertexCount, 0, 0, 0]);
    const uniqueReset = new Uint32Array([0]);

    // 1x1 fallback scene shadow texture (R=0.85 matching reference fallback) until baked 512x512 map attaches
    const fallbackShadowTex = device.createTexture({
      label: "GrassFallbackSceneShadow1x1",
      size: [1, 1, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture: fallbackShadowTex },
      new Uint8Array([217, 255, 0, 255]),
      { bytesPerRow: 4, rowsPerImage: 1 },
      [1, 1, 1]
    );

    // Dual-bucket Compute Pipeline (@group(1))
    const cullBGL = device.createBindGroupLayout({
      label: "CullGrassDualBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    const cullBG = device.createBindGroup({
      label: "CullGrassDualBG",
      layout: cullBGL,
      entries: [
        { binding: 0, resource: { buffer: allTuftsBuf } },
        { binding: 1, resource: { buffer: nearIdxBuf } },
        { binding: 2, resource: { buffer: nearIndirectBuf } },
        { binding: 3, resource: { buffer: farIdxBuf } },
        { binding: 4, resource: { buffer: farIndirectBuf } },
        { binding: 5, resource: { buffer: uniqueCountBuf } },
      ],
    });
    const cullMod = device.createShaderModule({ label: "CullGrassDualWGSL", code: WGSL.cullGrass });
    const cullPipe = device.createComputePipeline({
      label: "CullGrassDualPipeline",
      layout: device.createPipelineLayout({ bindGroupLayouts: [globalBGL, cullBGL, engine.gpu.hizReadBGL] }),
      compute: { module: cullMod, entryPoint: "csMain" },
    });

    // Near 3D Grass Render Pipeline (EARLY_Z_LAYERS.NEAR_OPAQUE_3D_CLOSE = 30)
    const nearBGL = device.createBindGroupLayout({
      label: "GrassNearBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      ],
    });
    function buildNearBG(shadowTex) {
      return device.createBindGroup({
        label: "GrassNearBG",
        layout: nearBGL,
        entries: [
          { binding: 0, resource: { buffer: allTuftsBuf } },
          { binding: 1, resource: { buffer: nearIdxBuf } },
          { binding: 2, resource: shadowTex.createView() },
        ],
      });
    }
    let nearBG = buildNearBG(fallbackShadowTex);

    const nearMod = device.createShaderModule({ label: "GrassNearWGSL", code: WGSL.grassNear });
    const nearPipe = device.createRenderPipeline({
      label: "GrassNearPipeline",
      layout: device.createPipelineLayout({ bindGroupLayouts: [globalBGL, nearBGL] }),
      vertex: {
        module: nearMod,
        entryPoint: "vsMain",
        buffers: [{
          arrayStride: 48,
          attributes: [
            { shaderLocation: 0, offset: 0,  format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x3" },
            { shaderLocation: 2, offset: 24, format: "float32x2" },
            { shaderLocation: 3, offset: 32, format: "float32x4" },
          ],
        }],
      },
      fragment: { module: nearMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    // Far 6-Frame Billboard Grass Render Pipeline (renderOrder = GROUND_TERRAIN + 3 = 53)
    const farBGL = device.createBindGroupLayout({
      label: "GrassFarBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      ],
    });
    function buildFarBG(shadowTex) {
      return device.createBindGroup({
        label: "GrassFarBG",
        layout: farBGL,
        entries: [
          { binding: 0, resource: { buffer: allTuftsBuf } },
          { binding: 1, resource: { buffer: farIdxBuf } },
          { binding: 2, resource: farCardTex.createView() },
          { binding: 3, resource: shadowTex.createView() },
        ],
      });
    }
    let farBG = buildFarBG(fallbackShadowTex);

    let shadowBound = false;
    function setSceneShadowTexture(tex) {
      if (!tex) return;
      nearBG = buildNearBG(tex);
      farBG = buildFarBG(tex);
      shadowBound = true;
    }

    const farMod = device.createShaderModule({ label: "GrassFarWGSL", code: WGSL.grassFar });
    const farPipe = device.createRenderPipeline({
      label: "GrassFarPipeline",
      layout: device.createPipelineLayout({ bindGroupLayouts: [globalBGL, farBGL] }),
      vertex: {
        module: farMod,
        entryPoint: "vsMain",
        buffers: [{
          arrayStride: 20,
          attributes: [
            { shaderLocation: 0, offset: 0,  format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x2" },
          ],
        }],
      },
      fragment: { module: farMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount, alphaToCoverageEnabled: engine.gpu.sampleCount > 1 },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    // 1:1 Wild Wheat System (450 stalks, createRng(774129), 150 around tree (34,-64) + 300 around origin)
    const WHEAT_COUNT = 450;
    const wheatData = new Float32Array(WHEAT_COUNT * 12);
    const bRng = createRng(774129);
    const sPal = ["#cbbd93", "#b8a478", "#d4caa8", "#c2ae7e", "#b5aa78"].map(hexToRgb3);
    let wPlaced = 0, wGuard = 0;
    while (wPlaced < WHEAT_COUNT && wGuard < 2000) {
      wGuard++;
      const nearTree = wPlaced < 150;
      const a = bRng() * TAU;
      const r = nearTree ? (2.4 + Math.pow(bRng(), 0.72) * 18.0) : (2.8 + Math.pow(bRng(), 0.65) * 62.0);
      const x = (nearTree ? 34.0 : 0.0) + Math.cos(a) * r;
      const z = (nearTree ? -64.0 : 0.0) + Math.sin(a) * r;
      if (bareClearingFactor(x, z) < 0.55) continue;

      // Exact 1:1 RNG call order matching toram_morning_hq_grass.html (lines 27148-27155)
      const sc = 0.76 + bRng() * 0.56;
      const rx = (bRng() - 0.5) * 0.14;
      const ry = bRng() * TAU;
      const rz = (bRng() - 0.5) * 0.14;
      const scY = sc * (0.85 + bRng() * 0.35);
      const col = sPal[(bRng() * sPal.length) | 0];
      const o = wPlaced * 12;
      wheatData[o]      = x;
      wheatData[o + 1]  = getTerrainHeight(x, z) - 0.04;
      wheatData[o + 2]  = z;
      wheatData[o + 3]  = scY;
      wheatData[o + 4]  = rx;
      wheatData[o + 5]  = ry;
      wheatData[o + 6]  = rz;
      wheatData[o + 7]  = sc * 0.90;
      wheatData[o + 8]  = col[0];
      wheatData[o + 9]  = col[1];
      wheatData[o + 10] = col[2];
      wheatData[o + 11] = 1.0; // alive
      wPlaced++;
    }

    const wheatBuf = device.createBuffer({
      label: "WildWheatInstancesSSBO",
      size: wheatData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(wheatBuf, 0, wheatData);

    const wheatBounds = new Float32Array(Math.max(1, wPlaced) * 4);
    for (let i = 0; i < wPlaced; i++) {
      const o = i * 12;
      wheatBounds[i * 4]     = wheatData[o];
      wheatBounds[i * 4 + 1] = wheatData[o + 1] + 0.45 * wheatData[o + 3];
      wheatBounds[i * 4 + 2] = wheatData[o + 2];
      wheatBounds[i * 4 + 3] = 0.35;
    }
    const wheatCuller = createGpuIndirectCuller(engine, {
      label: "WildWheat",
      count: wPlaced,
      vertexCount: wheatMesh.vertexCount,
      indexed: false,
      maxDist: 58.0,
      minNoCullDist: 0.6,
      marginScale: 0.35,
      boundsData: wheatBounds,
    });
    const wheatBGL = device.createBindGroupLayout({
      label: "WildWheatBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      ],
    });
    const wheatBG = device.createBindGroup({
      label: "WildWheatBG",
      layout: wheatBGL,
      entries: [
        { binding: 0, resource: { buffer: wheatBuf } },
        { binding: 1, resource: { buffer: wheatCuller.visibleIndicesBuf } },
      ],
    });
    const wheatMod = device.createShaderModule({ label: "WildWheatWGSL", code: WGSL.wildWheat });
    const wheatPipe = device.createRenderPipeline({
      label: "WildWheatPipeline",
      layout: device.createPipelineLayout({ bindGroupLayouts: [globalBGL, wheatBGL] }),
      vertex: {
        module: wheatMod,
        entryPoint: "vsMain",
        buffers: [{
          arrayStride: 16,
          attributes: [
            { shaderLocation: 0, offset: 0,  format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32" },
          ],
        }],
      },
      fragment: { module: wheatMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    // ================= 1:1 GROUND CLOVER / BROAD-LEAF ROSETTES (500 instances, #355d24, zero wildflowers) =================
    // Matches toram_morning_hq_grass.html lines 27165-27225 & _sharedMeadowBasicMat (lines 26852-26893) verbatim
    const cloverVerts = [];
    for (let li = 0; li < 4; li++) {
      const a = (li / 4) * TAU + 0.35;
      const ca = Math.cos(a), sa = Math.sin(a);
      const px = -sa * 0.11, pz = ca * 0.11;
      const rx = ca * 0.24, rz = sa * 0.24;
      const ly = 0.08 + (li % 2) * 0.03;
      cloverVerts.push(
        0.0, 0.03, 0.0,
        ca * 0.11 + px, ly, sa * 0.11 + pz,
        rx, ly * 0.65, rz,
        0.0, 0.03, 0.0,
        rx, ly * 0.65, rz,
        ca * 0.11 - px, ly, sa * 0.11 - pz
      );
    }
    const cloverVboData = new Float32Array(cloverVerts);
    const cloverVbo = device.createBuffer({
      label: "CloverRosetteVBO",
      size: cloverVboData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(cloverVbo, 0, cloverVboData);

    const CLOVER_COUNT = 500;
    const cloverData = new Float32Array(CLOVER_COUNT * 12); // 48B per instance (3 x vec4)
    // Continues exact same bRng stream as toram_morning_hq_grass.html after wild wheat placement
    const cloverPal = ["#355d24"].map(hexToRgb3);
    let cPlaced = 0, cGuard = 0;
    while (cPlaced < CLOVER_COUNT && cGuard < 2200) {
      cGuard++;
      let x, z;
      if (cPlaced < 190) {
        const ang = bRng() * TAU;
        const r = 1.9 + Math.pow(bRng(), 0.72) * 14.0;
        x = 34.0 + Math.cos(ang) * r;
        z = -64.0 + Math.sin(ang) * r;
      } else {
        const ang = bRng() * TAU;
        const r = 2.0 + Math.pow(bRng(), 0.62) * 44.0;
        x = Math.cos(ang) * r;
        z = Math.sin(ang) * r;
      }
      if (bareClearingFactor(x, z) < 0.28) continue;
      const sc = 0.72 + bRng() * 0.85;
      const rx = (bRng() - 0.5) * 0.18;
      const ry = bRng() * TAU;
      const rz = (bRng() - 0.5) * 0.18;
      const scY = sc * (0.75 + bRng() * 0.5);
      const col = cloverPal[(bRng() * cloverPal.length) | 0];
      const o = cPlaced * 12;
      cloverData[o]      = x;
      cloverData[o + 1]  = getTerrainHeight(x, z) + 0.01;
      cloverData[o + 2]  = z;
      cloverData[o + 3]  = scY;
      cloverData[o + 4]  = rx;
      cloverData[o + 5]  = ry;
      cloverData[o + 6]  = rz;
      cloverData[o + 7]  = sc;
      cloverData[o + 8]  = col[0];
      cloverData[o + 9]  = col[1];
      cloverData[o + 10] = col[2];
      cloverData[o + 11] = 1.0; // alive
      cPlaced++;
    }

    const cloverInstBuf = device.createBuffer({
      label: "CloverRosetteInstancesSSBO",
      size: cloverData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(cloverInstBuf, 0, cloverData);

    const cloverWgsl = `
      struct FrameUniforms {
        viewProj      : mat4x4<f32>,
        invViewProj   : mat4x4<f32>,
        viewMat       : mat4x4<f32>,
        camPos        : vec4<f32>,
        camForward    : vec4<f32>,
        sunDir        : vec4<f32>,
        lightColor    : vec4<f32>,
        shadowTint    : vec4<f32>,
        fogColor      : vec4<f32>,
        zoneTint      : vec4<f32>,
        playerPos     : vec4<f32>,
        cullParams    : vec4<f32>,
        frustumPlanes : array<vec4<f32>, 6>,
      };
      @group(0) @binding(0) var<uniform> u : FrameUniforms;

      struct CloverInst {
        posScale   : vec4<f32>,
        rotScale   : vec4<f32>,
        colorAlive : vec4<f32>,
      };
      @group(1) @binding(0) var<storage, read> clovers : array<CloverInst>;
      @group(1) @binding(1) var<storage, read> visibleIndices : array<u32>;

      struct CloverIn {
        @location(0) localPos : vec3<f32>,
      };

      struct CloverOut {
        @builtin(position) clipPos : vec4<f32>,
        @location(0) leafCol       : vec3<f32>,
        @location(1) fogDepth      : f32,
      };

      @vertex
      fn vsMain(in : CloverIn, @builtin(instance_index) iIdx : u32) -> CloverOut {
        let inst = clovers[visibleIndices[iIdx]];
        var out : CloverOut;
        let origin = inst.posScale.xyz;
        let dist = length(u.camPos.xyz - origin);
        let lodScale = 1.0 - smoothstep(32.0, 50.0, dist);
        if (inst.colorAlive.w < 0.5 || lodScale <= 0.001) {
          out.clipPos = vec4<f32>(2.0, 2.0, 2.0, 1.0);
          out.leafCol = vec3<f32>(0.0);
          out.fogDepth = 0.0;
          return out;
        }
        let scXZ = inst.rotScale.w * lodScale;
        let scY  = inst.posScale.w * lodScale;
        var p = vec3<f32>(in.localPos.x * scXZ, in.localPos.y * scY, in.localPos.z * scXZ);

        // Exact Three.js Euler('XYZ') rotation: Rx * Ry * Rz
        let cz = cos(inst.rotScale.z); let sz = sin(inst.rotScale.z);
        let p1 = vec3<f32>(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
        let cy = cos(inst.rotScale.y); let sy = sin(inst.rotScale.y);
        let p2 = vec3<f32>(p1.x * cy + p1.z * sy, p1.y, -p1.x * sy + p1.z * cy);
        let cx = cos(inst.rotScale.x); let sx = sin(inst.rotScale.x);
        let p3 = vec3<f32>(p2.x, p2.y * cx - p2.z * sx, p2.y * sx + p2.z * cx);

        let wp = origin + p3;
        let mv = u.viewMat * vec4<f32>(wp, 1.0);
        out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
        out.leafCol = inst.colorAlive.rgb;
        out.fogDepth = max(0.0, -mv.z);
        return out;
      }

      @fragment
      fn fsMain(in : CloverOut) -> @location(0) vec4<f32> {
        let fd = min(u.shadowTint.w * in.fogDepth, 8.0);
        let col = mix(in.leafCol, u.fogColor.rgb, clamp(1.0 - exp(-fd * fd), 0.0, 1.0));
        return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
      }
    `;

    const cloverBounds = new Float32Array(Math.max(1, cPlaced) * 4);
    for (let i = 0; i < cPlaced; i++) {
      const o = i * 12;
      cloverBounds[i * 4]     = cloverData[o];
      cloverBounds[i * 4 + 1] = cloverData[o + 1];
      cloverBounds[i * 4 + 2] = cloverData[o + 2];
      cloverBounds[i * 4 + 3] = 0.75;
    }
    const cloverCuller = createGpuIndirectCuller(engine, {
      label: "CloverRosettes",
      count: cPlaced,
      vertexCount: 24,
      indexed: false,
      maxDist: 50.0,
      minNoCullDist: 1.6,
      marginScale: 1.0,
      boundsData: cloverBounds,
    });
    const cloverBGL = device.createBindGroupLayout({
      label: "CloverRosetteBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      ],
    });
    const cloverBG = device.createBindGroup({
      label: "CloverRosetteBG",
      layout: cloverBGL,
      entries: [
        { binding: 0, resource: { buffer: cloverInstBuf } },
        { binding: 1, resource: { buffer: cloverCuller.visibleIndicesBuf } },
      ],
    });
    const cloverMod = device.createShaderModule({ label: "CloverRosetteWGSL", code: cloverWgsl });
    const cloverPipe = device.createRenderPipeline({
      label: "CloverRosettePipeline",
      layout: device.createPipelineLayout({ bindGroupLayouts: [globalBGL, cloverBGL] }),
      vertex: {
        module: cloverMod,
        entryPoint: "vsMain",
        buffers: [{
          arrayStride: 12,
          attributes: [
            { shaderLocation: 0, offset: 0, format: "float32x3" },
          ],
        }],
      },
      fragment: { module: cloverMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    // Zero-out grass, wheat & clover rosettes overlapping mossy stones (called by Step 4)
    function purgeStoneOverlaps(stones) {
      if (!stones || stones.length === 0) return;
      for (let i = 0; i < placed; i++) {
        const o = i * 12;
        const wx = tuftData[o], wz = tuftData[o + 2];
        for (let s = 0; s < stones.length; s++) {
          const st = stones[s];
          const dx = wx - st.x, dz = wz - st.z;
          if (dx * dx + dz * dz < st.rGrass * st.rGrass) {
            tuftData[o + 10] = 0.0;
            break;
          }
        }
      }
      device.queue.writeBuffer(allTuftsBuf, 0, tuftData);

      for (let i = 0; i < wPlaced; i++) {
        const o = i * 12;
        const wx = wheatData[o], wz = wheatData[o + 2];
        for (let s = 0; s < stones.length; s++) {
          const st = stones[s];
          const r = st.rGrass + 0.18;
          const dx = wx - st.x, dz = wz - st.z;
          if (dx * dx + dz * dz < r * r) {
            wheatData[o + 11] = 0.0; wheatBounds[i * 4 + 3] = 0.0;
            break;
          }
        }
      }
      device.queue.writeBuffer(wheatBuf, 0, wheatData);
      wheatCuller.updateBounds(wheatBounds);

      for (let i = 0; i < cPlaced; i++) {
        const o = i * 12;
        const wx = cloverData[o], wz = cloverData[o + 2];
        for (let s = 0; s < stones.length; s++) {
          const st = stones[s];
          const r = st.rGrass + 0.15;
          const dx = wx - st.x, dz = wz - st.z;
          if (dx * dx + dz * dz < r * r) {
            cloverData[o + 11] = 0.0; cloverBounds[i * 4 + 3] = 0.0;
            break;
          }
        }
      }
      device.queue.writeBuffer(cloverInstBuf, 0, cloverData);
      cloverCuller.updateBounds(cloverBounds);
    }

    let readbackPending = false;
    let copyQueuedThisFrame = false;
    let lastNearVisible = Math.min(activeTufts, placed);
    let lastFarVisible = 0;
    let lastUniqueVisible = Math.min(activeTufts, placed);

    engine.setGrassCountProvider(() => Math.min(activeTufts, placed));

    engine.registerComputePass((enc, ctx) => {
      if (!shadowBound && engine.worldSystems && engine.worldSystems.sceneShadow && engine.worldSystems.sceneShadow.texture) {
        setSceneShadowTexture(engine.worldSystems.sceneShadow.texture);
      }
      device.queue.writeBuffer(nearIndirectBuf, 0, nearReset);
      device.queue.writeBuffer(farIndirectBuf, 0, farReset);
      device.queue.writeBuffer(uniqueCountBuf, 0, uniqueReset);
      const cPass = enc.beginComputePass({ label: "GrassDualCullPass" });
      cPass.setPipeline(cullPipe);
      cPass.setBindGroup(0, globalBG);
      cPass.setBindGroup(1, cullBG);
      cPass.setBindGroup(2, engine.gpu.hizReadBG);
      cPass.dispatchWorkgroups(Math.ceil(Math.min(activeTufts, placed) / 64));
      cPass.end();

      copyQueuedThisFrame = false;
      if (!readbackPending && (ctx.frameIndex % 20 === 0)) {
        enc.copyBufferToBuffer(nearIndirectBuf, 0, readbackBuf, 0, 20);
        enc.copyBufferToBuffer(farIndirectBuf, 0, readbackBuf, 20, 16);
        enc.copyBufferToBuffer(uniqueCountBuf, 0, readbackBuf, 36, 4);
        copyQueuedThisFrame = true;
      }
    });

    engine.registerRenderPass("foliage:grassNear", EARLY_Z_LAYERS.NEAR_OPAQUE_3D_CLOSE, (rPass) => {
      rPass.setPipeline(nearPipe);
      rPass.setBindGroup(1, nearBG);
      rPass.setVertexBuffer(0, nearMesh.vbo);
      rPass.setIndexBuffer(nearMesh.ibo, "uint16");
      rPass.drawIndexedIndirect(nearIndirectBuf, 0);
    });

    engine.registerRenderPass("foliage:cloverRosettes", EARLY_Z_LAYERS.NEAR_OPAQUE_3D_CLOSE + 0.1, (rPass) => {
      rPass.setPipeline(cloverPipe);
      rPass.setBindGroup(1, cloverBG);
      rPass.setVertexBuffer(0, cloverVbo);
      rPass.drawIndirect(cloverCuller.indirectArgsBuf, 0);
    });

    engine.registerRenderPass("foliage:wildWheat", EARLY_Z_LAYERS.NEAR_OPAQUE_3D_CLOSE + 0.2, (rPass) => {
      rPass.setPipeline(wheatPipe);
      rPass.setBindGroup(1, wheatBG);
      rPass.setVertexBuffer(0, wheatMesh.vbo);
      rPass.drawIndirect(wheatCuller.indirectArgsBuf, 0);
    });

    engine.registerRenderPass("foliage:grassFar", EARLY_Z_LAYERS.GROUND_TERRAIN + 3, (rPass) => {
      rPass.setPipeline(farPipe);
      rPass.setBindGroup(1, farBG);
      rPass.setVertexBuffer(0, farCardMesh.vbo);
      rPass.drawIndirect(farIndirectBuf, 0);
    });

    engine.registerPostSubmit(() => {
      if (!copyQueuedThisFrame) return;
      readbackPending = true;
      readbackBuf.mapAsync(GPUMapMode.READ).then(() => {
        const arr = new Uint32Array(readbackBuf.getMappedRange());
        const totalTufts = Math.min(activeTufts, placed);
        lastNearVisible = arr[1];
        lastFarVisible = arr[6];
        lastUniqueVisible = Math.min(totalTufts, arr[9]);
        readbackBuf.unmap();
        readbackPending = false;
      }).catch(() => { readbackPending = false; });
    });

    return {
      getActiveCount: () => activeTufts,
      setActiveCount: (n) => { activeTufts = clamp(n | 0, CFG.grass.minCount, MAX_TUFTS); },
      getLastVisibleCount: () => Math.min(lastUniqueVisible, Math.min(activeTufts, placed)),
      getLastUniqueVisibleCount: () => Math.min(lastUniqueVisible, Math.min(activeTufts, placed)),
      get lastUniqueVisible() { return Math.min(lastUniqueVisible, Math.min(activeTufts, placed)); },
      getNearVisibleCount: () => lastNearVisible,
      getFarVisibleCount: () => lastFarVisible,
      getStats: () => {
        const totalTufts = Math.min(activeTufts, placed);
        return {
          totalTufts,
          lastNearVisible,
          lastFarVisible,
          lastUniqueVisible: Math.min(lastUniqueVisible, totalTufts),
        };
      },
      setSceneShadowTexture,
      purgeStoneOverlaps,
    };
  }


