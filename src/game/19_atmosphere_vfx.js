  // ================= game/19_atmosphere_vfx.js =================
  // ================= GAME STEP 9: LIVING ATMOSPHERE VFX (1:1 WIND, POLLEN, MIST, FIREFLIES, LEAVES, SKY BIRDS) =================
  function createAtmosphereVfxSystem(engine) {
    const { device, format, globalBGL } = engine.gpu;

    const WIND_COUNT    = 26;
    const POLLEN_COUNT  = 190;
    const MIST_COUNT    = 12;
    const FIREFLY_COUNT = 44;
    const LEAF_COUNT    = 65;
    const NEAR_BIRDS    = 6;
    const FAR_BIRDS     = 20;
    const BIRD_COUNT    = NEAR_BIRDS + FAR_BIRDS;

    const ALPHA_TOTAL   = WIND_COUNT + POLLEN_COUNT + MIST_COUNT + LEAF_COUNT + BIRD_COUNT; // 319
    const ADD_TOTAL     = FIREFLY_COUNT; // 44
    const FLOATS_PER_INST = 16; // 64 bytes: instA(4) + instB(4) + instC(4) + instD(4)

    // 1) Strip meshes: 28-segment silky ribbon for Anime Wind Trails + 10-segment shared mesh for pollen/mist/leaves/birds
    function buildStripVBO(segs, label) {
      const verts = new Float32Array(segs * 6 * 4);
      let sv = 0;
      for (let s = 0; s < segs; s++) {
        const u0 = s / segs;
        const u1 = (s + 1) / segs;
        const x0 = u0 - 0.5;
        const x1 = u1 - 0.5;
        // Tri 1
        verts[sv++] = x0; verts[sv++] = -0.5; verts[sv++] = u0; verts[sv++] = 0.0;
        verts[sv++] = x1; verts[sv++] = -0.5; verts[sv++] = u1; verts[sv++] = 0.0;
        verts[sv++] = x1; verts[sv++] =  0.5; verts[sv++] = u1; verts[sv++] = 1.0;
        // Tri 2
        verts[sv++] = x0; verts[sv++] = -0.5; verts[sv++] = u0; verts[sv++] = 0.0;
        verts[sv++] = x1; verts[sv++] =  0.5; verts[sv++] = u1; verts[sv++] = 1.0;
        verts[sv++] = x0; verts[sv++] =  0.5; verts[sv++] = u0; verts[sv++] = 1.0;
      }
      const vbo = device.createBuffer({
        label,
        size: verts.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(vbo, 0, verts);
      return { vbo, vertCount: segs * 6 };
    }
    const windStrip = buildStripVBO(28, "AtmosphereWindRibbonVBO");
    const sharedStrip = buildStripVBO(10, "AtmosphereStripVBO");
    const stripVBO = sharedStrip.vbo;
    const stripVertCount = sharedStrip.vertCount;

    // 2) Populate static GPU-animated instance buffers once (ZERO per-frame CPU allocations!)
    const alphaData = new Float32Array(ALPHA_TOTAL * FLOATS_PER_INST);
    const addData   = new Float32Array(ADD_TOTAL * FLOATS_PER_INST);

    function writeInst(buf, idx, a0, a1, a2, a3, b0, b1, b2, b3, c0, c1, c2, c3, r, g, b, kind) {
      const o = idx * FLOATS_PER_INST;
      buf[o]      = a0; buf[o + 1]  = a1; buf[o + 2]  = a2; buf[o + 3]  = a3;
      buf[o + 4]  = b0; buf[o + 5]  = b1; buf[o + 6]  = b2; buf[o + 7]  = b3;
      buf[o + 8]  = c0; buf[o + 9]  = c1; buf[o + 10] = c2; buf[o + 11] = c3;
      buf[o + 12] = r;  buf[o + 13] = g;  buf[o + 14] = b;  buf[o + 15] = kind;
    }

    // Exact shared windRng(994411) call sequence: 26 ribbons -> 190 pollen -> 12 mist
    const windRng = createRng(994411);
    const baseWindRotY = -Math.atan2(0.36, 1.0);
    let aCursor = 0;

    // --- A. 26 Anime S-Curve & Spiral-Curl Wind Trails (kind = 0, #d2dee8 -> cool-white core) ---
    // Separate RNG for curl/gust style so windRng sequence for pollen & mist stays 100% deterministic
    const windStyleRng = createRng(994477);
    for (let i = 0; i < WIND_COUNT; i++) {
      const rx    = (windRng() - 0.5) * 52.0;
      const rz    = (windRng() - 0.5) * 52.0;
      const rh    = 0.45 + windRng() * 2.9;
      const speed = 4.5 + windRng() * 5.2;
      const phase = windRng() * TAU;
      const rotY  = baseWindRotY + (windRng() - 0.5) * 0.06;
      const scX   = 0.75 + windRng() * 1.15;
      const scY   = 0.75 + windRng() * 0.6;
      // Soft flowing misty wind streams (gentle sweeping air currents, no hard spiral squiggles)
      const curlStyle = 0.0;
      const gustCycle = windStyleRng(); // 0..1 controls travelling gust speed variation
      writeInst(
        alphaData, aCursor++,
        rx, rh, rz, curlStyle,
        speed, phase, scX, scY,
        rotY, gustCycle, 0.25, 28.0,
        0.8235, 0.8706, 0.9098, 0.0 // #d2dee8
      );
    }

    // --- B. 190 Sunlit Floating Pollen & Drifting Leaf Motes (kind = 1, exact #b4beb0, opacity 0.34) ---
    for (let i = 0; i < POLLEN_COUNT; i++) {
      const ox    = (windRng() - 0.5) * 46.0;
      const oy    = 0.25 + windRng() * 4.2;
      const oz    = (windRng() - 0.5) * 46.0;
      const speed = 1.8 + windRng() * 2.8;
      const phase = windRng() * 6.28;
      writeInst(
        alphaData, aCursor++,
        ox, oy, oz, 24.0,
        speed, phase, 0.06, 0.34,
        0.0, 0.0, 0.0, 0.0,
        0.7059, 0.7451, 0.6902, 1.0 // #b4beb0
      );
    }

    // --- C. 12 Low Ground Mist Wisps (kind = 2, PlaneGeometry(18.0, 4.2), opacity 0.13) ---
    for (let i = 0; i < MIST_COUNT; i++) {
      const ox    = (windRng() - 0.5) * 68.0;
      const oy    = 0.9 + windRng() * 2.2;
      const oz    = (windRng() - 0.5) * 68.0;
      const speed = 2.6 + windRng() * 2.2;
      const phase = windRng() * TAU;
      const wid   = 18.0 * (0.85 + windRng() * 0.95);
      const hgt   = 4.2 * (0.75 + windRng() * 0.45);
      const rotY  = baseWindRotY + (windRng() - 0.5) * 0.22;
      writeInst(
        alphaData, aCursor++,
        ox, oy, oz, 36.0,
        speed, phase, wid, hgt,
        rotY, 0.13, 0.0, 0.0,
        0.847, 0.878, 0.910, 2.0
      );
    }

    // --- D. 65 Gently Falling Leaves around Ancient Tree (34, -64) (kind = 4, exact lRng(449201)) ---
    const lRng = createRng(449201);
    const treeX = 34.0;
    const treeZ = -64.0;
    const groundAtTree = getTerrainHeight(treeX, treeZ);
    const leafPal = [
      [0.435, 0.541, 0.298], // #6f8a4c
      [0.353, 0.459, 0.251], // #5a7540
      [0.620, 0.533, 0.306], // #9e884e
      [0.486, 0.569, 0.341], // #7c9157
    ];
    for (let i = 0; i < LEAF_COUNT; i++) {
      const ang   = lRng() * TAU;
      const rad   = lRng() * 9.5;
      const initY = groundAtTree + 1.2 + lRng() * 15.5;
      const c     = leafPal[(lRng() * leafPal.length) | 0];
      const ox    = treeX + Math.cos(ang) * (rad * 0.85);
      const oz    = treeZ + Math.sin(ang) * (rad * 0.85);
      const fallSpeed  = 0.72 + lRng() * 0.65;
      const driftSpeed = 1.15 + lRng() * 1.45;
      const phase      = lRng() * TAU;

      const startY = groundAtTree + 13.5 + (i % 5) * 0.9;
      const fallSpan = Math.max(2.0, startY - (groundAtTree + 0.08));
      const initFrac = Math.min(0.99, Math.max(0.0, (startY - initY) / fallSpan));
      writeInst(
        alphaData, aCursor++,
        ox, startY, oz, fallSpan,
        fallSpeed, driftSpeed, phase, 0.42,
        i, initFrac, 0.0, 0.0,
        c[0], c[1], c[2], 4.0
      );
    }

    // --- E. 2-Tier Sky Birds: 6 Near Hero + 20 Distant Gliding Flock (kind = 5, exact bRng(884213)) ---
    const bRng = createRng(884213);
    for (let i = 0; i < NEAR_BIRDS; i++) {
      const orbitR   = 16.0 + bRng() * 24.0;
      const speed    = 0.16 + bRng() * 0.12;
      const sc       = 0.85 + bRng() * 0.40;
      const cx       = 28.0 + (bRng() - 0.5) * 26.0;
      const cz       = -52.0 + (bRng() - 0.5) * 32.0;
      const rx       = orbitR;
      const rz       = orbitR * (0.72 + bRng() * 0.45);
      const baseY    = 16.0 + bRng() * 14.0;
      const yAmp     = 1.6 + bRng() * 2.4;
      const dir      = (i % 2 === 0) ? 1.0 : -1.0;
      const phase    = bRng() * TAU;
      const flapFreq = 4.8 + bRng() * 1.8;
      const glideOff = bRng() * 10.0;
      writeInst(
        alphaData, aCursor++,
        cx, cz, rx, rz,
        baseY, yAmp, speed * dir, phase,
        sc, flapFreq, glideOff, 1.0,
        0.224, 0.259, 0.294, 5.0 // #39424b
      );
    }

    const flocks = [
      { cx: 12.0,  cz: -98.0,  baseY: 42.0, count: 7 },
      { cx: 74.0,  cz: -112.0, baseY: 54.0, count: 7 },
      { cx: -38.0, cz: -84.0,  baseY: 48.0, count: 6 },
    ];
    for (let f = 0; f < flocks.length; f++) {
      const fl = flocks[f];
      for (let j = 0; j < fl.count; j++) {
        const sc       = (0.95 + bRng() * 0.45) * 1.25;
        const rx       = 38.0 + bRng() * 34.0;
        const rz       = 26.0 + bRng() * 26.0;
        const cx       = fl.cx + (bRng() - 0.5) * 24.0;
        const cz       = fl.cz + (bRng() - 0.5) * 24.0;
        const baseY    = fl.baseY + (bRng() - 0.5) * 14.0;
        const yAmp     = 2.2 + bRng() * 3.0;
        const speed    = 0.08 + bRng() * 0.05;
        const phase    = j * 0.28 + bRng() * 0.6;
        const flapFreq = 4.0 + bRng() * 1.4;
        const glideOff = bRng() * 12.0;
        const dir      = (j % 3 === 0) ? -1.0 : 1.0;
        writeInst(
          alphaData, aCursor++,
          cx, cz, rx, rz,
          baseY, yAmp, speed * dir, phase,
          sc, flapFreq, glideOff, 0.0,
          0.169, 0.200, 0.235, 5.0 // #2b333c
        );
      }
    }

    // --- F. 44 Warm Glowing Fireflies around Ancient Tree (34, -64) (kind = 3, Additive, exact fRng(774129)) ---
    const fRng = createRng(774129);
    const ffPal = [
      [1.000, 0.914, 0.600], // #ffe999
      [0.965, 0.941, 0.714], // #f6f0b6
      [0.851, 0.961, 0.596], // #d9f598
      [1.000, 0.851, 0.502], // #ffd980
    ];
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const ang      = fRng() * TAU;
      const rad      = 2.0 + Math.pow(fRng(), 0.72) * 11.2;
      const wx       = treeX + Math.cos(ang) * rad;
      const wz       = treeZ + Math.sin(ang) * rad;
      const gy       = getTerrainHeight(wx, wz);
      const wy       = gy + 0.55 + Math.pow(fRng(), 1.35) * 6.2;
      const phase    = fRng() * TAU;
      const driftRad = 0.45 + fRng() * 1.15;
      const speed    = 0.32 + fRng() * 0.48;
      const aSize    = 1.15 + fRng() * 1.35;
      const c        = ffPal[(fRng() * ffPal.length) | 0];
      writeInst(
        addData, i,
        wx, wy, wz, aSize,
        phase, driftRad, speed, 0.0,
        0.0, 0.0, 0.0, 0.0,
        c[0], c[1], c[2], 3.0
      );
    }

    const alphaInstVBO = device.createBuffer({
      label: "AtmosphereAlphaInstVBO",
      size: alphaData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(alphaInstVBO, 0, alphaData);

    const addInstVBO = device.createBuffer({
      label: "AtmosphereAddInstVBO",
      size: addData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(addInstVBO, 0, addData);

    // 3) Explicit GPUPipelineLayout bound to globalBGL (zero explicit layout)
    const pipeLayout = device.createPipelineLayout({
      label: "AtmosphereVfxPipeLayout",
      bindGroupLayouts: [globalBGL],
    });

    const vertexBuffers = [
      {
        arrayStride: 16,
        stepMode: "vertex",
        attributes: [
          { shaderLocation: 0, offset: 0, format: "float32x2" },
          { shaderLocation: 1, offset: 8, format: "float32x2" },
        ],
      },
      {
        arrayStride: 64,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 2, offset: 0,  format: "float32x4" },
          { shaderLocation: 3, offset: 16, format: "float32x4" },
          { shaderLocation: 4, offset: 32, format: "float32x4" },
          { shaderLocation: 5, offset: 48, format: "float32x4" },
        ],
      },
    ];

    let alphaPipe = null;
    let addPipe = null;
    if (WGSL.atmosphereVfx) {
      const mod = device.createShaderModule({
        label: "AtmosphereVfxWGSL",
        code: WGSL.atmosphereVfx,
      });

      // Draw Call 1: Alpha-blended Wind Ribbons, Pollen, Mist, Falling Leaves & 2-Tier Sky Birds
      alphaPipe = device.createRenderPipeline({
        label: "AtmosphereVfxAlphaPipeline",
        layout: pipeLayout,
        vertex: {
          module: mod,
          entryPoint: "vsMain",
          buffers: vertexBuffers,
        },
        fragment: {
          module: mod,
          entryPoint: "fsMain",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        multisample: { count: engine.gpu.sampleCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
      });

      // Draw Call 2: Additive-blended Warm Glowing Fireflies
      addPipe = device.createRenderPipeline({
        label: "AtmosphereVfxAddPipeline",
        layout: pipeLayout,
        vertex: {
          module: mod,
          entryPoint: "vsMain",
          buffers: vertexBuffers,
        },
        fragment: {
          module: mod,
          entryPoint: "fsMain",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
              alpha: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        multisample: { count: engine.gpu.sampleCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
      });
    }

    // 4) Register 2 GPU-animated instanced draw calls at EARLY_Z_LAYERS.TRANSPARENT_VFX
    engine.registerRenderPass("world:atmosphereVfx", engine.EARLY_Z_LAYERS.TRANSPARENT_VFX, (rPass) => {
      if (alphaPipe) {
        rPass.setPipeline(alphaPipe);
        rPass.setVertexBuffer(1, alphaInstVBO);
        // Soft Misty Wind Streams (18 wispy air currents, zero distracting dot/leaf clutter)
        rPass.setVertexBuffer(0, windStrip.vbo);
        rPass.draw(windStrip.vertCount, 18, 0, 0);
        // Mist, Falling Leaves (Ancient Tree) & Sky Birds (pollen stays disabled)
        rPass.setVertexBuffer(0, stripVBO);
        rPass.draw(stripVertCount, ALPHA_TOTAL - WIND_COUNT - POLLEN_COUNT, 0, WIND_COUNT + POLLEN_COUNT);
      }
      if (addPipe) {
        rPass.setPipeline(addPipe);
        rPass.setVertexBuffer(0, stripVBO);
        rPass.setVertexBuffer(1, addInstVBO);
        rPass.draw(stripVertCount, ADD_TOTAL);
      }
    });

    const counts = {
      wind: 18,
      pollen: 0,
      mist: MIST_COUNT,
      fireflies: FIREFLY_COUNT,
      leaves: LEAF_COUNT,
      birds: BIRD_COUNT,
    };

    return {
      getCounts: () => counts,
    };
  }


