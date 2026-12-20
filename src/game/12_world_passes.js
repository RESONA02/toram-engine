  // ================= game/12_world_passes.js =================
  // ================= GAME STEP 1: TERRAIN & MONSOON SKY PASSES =================
  function createWorldPasses(engine, groundTextures, terrainMesh) {
    const { device, format, globalBGL, globalBG } = engine.gpu;

    // 1) One-shot 1024x512 Monsoon Sky Dome Bake Texture
    const skyTex = device.createTexture({
      label: "BakedMonsoonSky",
      size: [CFG.rendering.sky.bakeWidth, CFG.rendering.sky.bakeHeight, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });

    const skyBakeMod = device.createShaderModule({ label: "SkyBakeWGSL", code: WGSL.skyBake });
    const skyBakePipe = device.createRenderPipeline({
      label: "SkyBakePipeline",
      layout: device.createPipelineLayout({ bindGroupLayouts: [globalBGL] }),
      vertex: { module: skyBakeMod, entryPoint: "vsMain" },
      fragment: { module: skyBakeMod, entryPoint: "fsMain", targets: [{ format: "rgba8unorm" }] },
      primitive: { topology: "triangle-list" },
    });

    function bakeSkyOnce() {
      const enc = device.createCommandEncoder({ label: "SkyBakeEncoder" });
      const pass = enc.beginRenderPass({
        colorAttachments: [{
          view: skyTex.createView(),
          clearValue: { r: 0.43, g: 0.45, b: 0.48, a: 1 },
          loadOp: "clear",
          storeOp: "store",
        }],
      });
      pass.setPipeline(skyBakePipe);
      pass.setBindGroup(0, globalBG);
      pass.draw(3);
      pass.end();
      device.queue.submit([enc.finish()]);
    }

    // 2) Post-opaque World-Ray Sky Pipeline (EARLY_Z_LAYERS.SKY_BACKGROUND = 60)
    const skyBGL = device.createBindGroupLayout({
      label: "SkyBGL",
      entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } }],
    });
    const skyBG = device.createBindGroup({
      label: "SkyBG",
      layout: skyBGL,
      entries: [{ binding: 0, resource: skyTex.createView() }],
    });
    const skyMod = device.createShaderModule({ label: "SkyWGSL", code: WGSL.sky });
    const skyPipe = device.createRenderPipeline({
      label: "SkyPipeline",
      layout: device.createPipelineLayout({ bindGroupLayouts: [globalBGL, skyBGL] }),
      vertex: { module: skyMod, entryPoint: "vsMain" },
      fragment: { module: skyMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
    });

    // Pre-recorded GPURenderBundle for static sky dome draw (skips per-frame command validation)
    let skyBundle = null;
    if (typeof device.createRenderBundleEncoder === "function") {
      try {
        const skyBundleEnc = device.createRenderBundleEncoder({
          label: "SkyRenderBundle",
          colorFormats: [format],
          depthStencilFormat: "depth24plus",
          sampleCount: engine.gpu.sampleCount,
        });
        skyBundleEnc.setPipeline(skyPipe);
        skyBundleEnc.setBindGroup(0, globalBG);
        skyBundleEnc.setBindGroup(1, skyBG);
        skyBundleEnc.draw(3);
        skyBundle = skyBundleEnc.finish();
      } catch (e) {
        skyBundle = null;
      }
    }

    // 3) 1:1 Terrain Pipeline (EARLY_Z_LAYERS.GROUND_TERRAIN = 50)
    const terrainMod = device.createShaderModule({ label: "TerrainWGSL", code: WGSL.terrain });

    // One-shot GPU bake of static (macroN, midN, sharpPath, dMid) at 2048x2048 (~17cm/texel)
    const terrainSplatTex = device.createTexture({
      label: "TerrainSplatBaked",
      size: [((window.__TORAM_RES__ && window.__TORAM_RES__.splat) || 4096), ((window.__TORAM_RES__ && window.__TORAM_RES__.splat) || 4096), 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const terrainSplatView = terrainSplatTex.createView({ label: "TerrainSplatBakedView" });
    {
      const splatBakePL = device.createPipelineLayout({ label: "TerrainSplatBakePL", bindGroupLayouts: [] });
      const splatBakePipe = device.createRenderPipeline({
        label: "TerrainSplatBakePipe",
        layout: splatBakePL,
        vertex: { module: terrainMod, entryPoint: "vsBakeSplat" },
        fragment: { module: terrainMod, entryPoint: "fsBakeSplat", targets: [{ format: "rgba8unorm" }] },
        primitive: { topology: "triangle-list", cullMode: "none" },
      });
      const bakeEnc = device.createCommandEncoder({ label: "TerrainSplatBakeEnc" });
      const bakePass = bakeEnc.beginRenderPass({
        label: "TerrainSplatBakePass",
        colorAttachments: [{
          view: terrainSplatView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        }],
      });
      bakePass.setPipeline(splatBakePipe);
      bakePass.draw(3, 1, 0, 0);
      bakePass.end();
      device.queue.submit([bakeEnc.finish()]);
    }

    // One-shot GPU bake of seamless 1024x1024 detail tile (gTuft, gFine, pebbleMask, pebbleShade)
    const terrainDetailTex = device.createTexture({
      label: "TerrainDetailBaked",
      size: [((window.__TORAM_RES__ && window.__TORAM_RES__.detail) || 1024), ((window.__TORAM_RES__ && window.__TORAM_RES__.detail) || 1024), 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const terrainDetailView = terrainDetailTex.createView({ label: "TerrainDetailBakedView" });
    {
      const detBakePL = device.createPipelineLayout({ label: "TerrainDetailBakePL", bindGroupLayouts: [] });
      const detBakePipe = device.createRenderPipeline({
        label: "TerrainDetailBakePipe",
        layout: detBakePL,
        vertex: { module: terrainMod, entryPoint: "vsBakeSplat" },
        fragment: { module: terrainMod, entryPoint: "fsBakeDetail", targets: [{ format: "rgba8unorm" }] },
        primitive: { topology: "triangle-list", cullMode: "none" },
      });
      const detEnc = device.createCommandEncoder({ label: "TerrainDetailBakeEnc" });
      const detPass = detEnc.beginRenderPass({
        label: "TerrainDetailBakePass",
        colorAttachments: [{
          view: terrainDetailView,
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0.5, g: 0.5, b: 0, a: 0 },
        }],
      });
      detPass.setPipeline(detBakePipe);
      detPass.draw(3, 1, 0, 0);
      detPass.end();
      device.queue.submit([detEnc.finish()]);
    }

    // One-shot GPU Mega Bake: 4096x4096 Albedo + 4096x4096 Normal (128 MB VRAM -> 2-tap terrain fsMain)
    const terrainBakedAlbedoTex = device.createTexture({
      label: "TerrainBakedAlbedo",
      size: [((window.__TORAM_RES__ && window.__TORAM_RES__.megaBake) || 4096), ((window.__TORAM_RES__ && window.__TORAM_RES__.megaBake) || 4096), 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const terrainBakedAlbedoView = terrainBakedAlbedoTex.createView({ label: "TerrainBakedAlbedo4096View" });
    const terrainBakedNormalTex = device.createTexture({
      label: "TerrainBakedNormal",
      size: [((window.__TORAM_RES__ && window.__TORAM_RES__.megaBake) || 4096), ((window.__TORAM_RES__ && window.__TORAM_RES__.megaBake) || 4096), 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const terrainBakedNormalView = terrainBakedNormalTex.createView({ label: "TerrainBakedNormal4096View" });
    {
      const megaInBGL = device.createBindGroupLayout({
        label: "TerrainMegaBakeInBGL",
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        ],
      });
      const megaPL = device.createPipelineLayout({ label: "TerrainMegaBakePL", bindGroupLayouts: [globalBGL, megaInBGL] });
      const megaPipe = device.createRenderPipeline({
        label: "TerrainMegaBakePipe",
        layout: megaPL,
        vertex: { module: terrainMod, entryPoint: "vsBakeSplat" },
        fragment: {
          module: terrainMod,
          entryPoint: "fsBakeMega",
          targets: [{ format: "rgba8unorm" }, { format: "rgba8unorm" }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
      });
      const megaBG = device.createBindGroup({
        label: "TerrainMegaBakeBG",
        layout: megaInBGL,
        entries: [
          { binding: 0, resource: groundTextures.dirtAlbedo.createView() },
          { binding: 1, resource: groundTextures.dirtNormal.createView() },
          { binding: 2, resource: groundTextures.grassAlbedo.createView() },
          { binding: 3, resource: groundTextures.grassNormal.createView() },
          { binding: 5, resource: terrainSplatView },
          { binding: 6, resource: terrainDetailView },
        ],
      });
      const mEnc = device.createCommandEncoder({ label: "TerrainMegaBakeEnc" });
      const mPass = mEnc.beginRenderPass({
        label: "TerrainMegaBakePass",
        colorAttachments: [
          { view: terrainBakedAlbedoView, loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } },
          { view: terrainBakedNormalView, loadOp: "clear", storeOp: "store", clearValue: { r: 0.5, g: 0.5, b: 0, a: 0 } },
        ],
      });
      mPass.setPipeline(megaPipe);
      mPass.setBindGroup(0, engine.gpu.globalBG);
      mPass.setBindGroup(1, megaBG);
      mPass.draw(3, 1, 0, 0);
      mPass.end();
      device.queue.submit([mEnc.finish()]);
    }

    const terrainBGL = device.createBindGroupLayout({
      label: "TerrainBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
        { binding: 8, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      ],
    });
    function buildTerrainBG(shadowTex) {
      return device.createBindGroup({
        label: "TerrainBG",
        layout: terrainBGL,
        entries: [
          { binding: 0, resource: groundTextures.dirtAlbedo.createView() },
          { binding: 1, resource: groundTextures.dirtNormal.createView() },
          { binding: 2, resource: groundTextures.grassAlbedo.createView() },
          { binding: 3, resource: groundTextures.grassNormal.createView() },
          { binding: 4, resource: shadowTex.createView() },
          { binding: 5, resource: terrainSplatView },
          { binding: 6, resource: terrainDetailView },
          { binding: 7, resource: terrainBakedAlbedoView },
          { binding: 8, resource: terrainBakedNormalView },
        ],
      });
    }
    let terrainBG = buildTerrainBG(groundTextures.sceneShadow);

    function setSceneShadowTexture(tex) {
      if (!tex) return;
      terrainBG = buildTerrainBG(tex);
      if (engine.activeLight) {
        engine.activeLight.hasSceneShadow = 1.0;
      }
    }
    const terrainLayout = device.createPipelineLayout({ bindGroupLayouts: [globalBGL, terrainBGL] });
    const terrainVBufs = [{
      arrayStride: 24,
      attributes: [
        { shaderLocation: 0, offset: 0,  format: "float32x3" },
        { shaderLocation: 1, offset: 12, format: "float32x3" },
      ],
    }];
    const terrainZPrePassPipe = device.createRenderPipeline({
      label: "TerrainZPrePassPipeline",
      layout: terrainLayout,
      vertex: { module: terrainMod, entryPoint: "vsMain", buffers: terrainVBufs },
      primitive: { topology: "triangle-list", cullMode: "back" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });
    const terrainPipe = device.createRenderPipeline({
      label: "TerrainPipeline",
      layout: terrainLayout,
      vertex: { module: terrainMod, entryPoint: "vsMain", buffers: terrainVBufs },
      fragment: { module: terrainMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
    });

    let lastTerrainVisibleChunks = terrainMesh.chunks ? terrainMesh.chunks.length : 1;
    const totalTerrainChunks = terrainMesh.chunks ? terrainMesh.chunks.length : 1;
    // Zero-alloc cached contiguous draw runs shared between Z-PrePass & main terrain pass
    const cachedRunStarts = new Uint32Array(totalTerrainChunks);
    const cachedRunCounts = new Uint32Array(totalTerrainChunks);
    let cachedRunLen = 0;
    let cachedVisCount = 0;
    let cachedRunsReady = false;

    function buildAndDrawTerrainRuns(pass, chunks, planes) {
      let visCount = 0;
      let runStart = -1;
      let runCount = 0;
      let runIdx = 0;
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        if (isSphereInFrustum(planes, c.cx, c.cy, c.cz, c.radius)) {
          visCount++;
          if (runStart < 0) {
            runStart = c.firstIndex;
            runCount = c.indexCount;
          } else {
            runCount += c.indexCount;
          }
        } else if (runStart >= 0) {
          cachedRunStarts[runIdx] = runStart;
          cachedRunCounts[runIdx] = runCount;
          runIdx++;
          pass.drawIndexed(runCount, 1, runStart, 0, 0);
          runStart = -1;
          runCount = 0;
        }
      }
      if (runStart >= 0) {
        cachedRunStarts[runIdx] = runStart;
        cachedRunCounts[runIdx] = runCount;
        runIdx++;
        pass.drawIndexed(runCount, 1, runStart, 0, 0);
      }
      cachedRunLen = runIdx;
      cachedVisCount = visCount;
      return visCount;
    }

    function drawTerrainChunks(pass, pipe, ctx, updateCount, isZPrePass) {
      pass.setPipeline(pipe);
      pass.setBindGroup(1, terrainBG);
      pass.setVertexBuffer(0, terrainMesh.vbo);
      pass.setIndexBuffer(terrainMesh.ibo, "uint32");
      const chunks = terrainMesh.chunks;
      const doCull = !!(chunks && ctx && ctx.frustumPlanes && ctx.optimizer && ctx.optimizer.getPreset().frustumCull);
      if (!doCull) {
        cachedRunsReady = false;
        if (updateCount) lastTerrainVisibleChunks = totalTerrainChunks;
        pass.drawIndexed(terrainMesh.indexCount);
        return;
      }
      if (!isZPrePass && cachedRunsReady) {
        // Reuse contiguous chunk runs computed during this frame's Z-PrePass (cuts 256 frustum checks/frame)
        for (let r = 0; r < cachedRunLen; r++) {
          pass.drawIndexed(cachedRunCounts[r], 1, cachedRunStarts[r], 0, 0);
        }
        if (updateCount) lastTerrainVisibleChunks = cachedVisCount;
        cachedRunsReady = false;
        return;
      }
      const visCount = buildAndDrawTerrainRuns(pass, chunks, ctx.frustumPlanes);
      cachedRunsReady = !!isZPrePass;
      if (updateCount) lastTerrainVisibleChunks = visCount;
    }

    if (typeof engine.registerZPrePass === "function") {
      engine.registerZPrePass((zPass, ctx) => drawTerrainChunks(zPass, terrainZPrePassPipe, ctx, false, true));
    }

    // Mount cleanly onto Engine Early-Z Bucketizer (with 16x16 chunk frustum culling + contiguous run coalescing)
    engine.registerRenderPass("world:terrain", EARLY_Z_LAYERS.GROUND_TERRAIN, (rPass, ctx) => {
      drawTerrainChunks(rPass, terrainPipe, ctx, true, false);
    });

    engine.registerRenderPass("world:sky", EARLY_Z_LAYERS.SKY_BACKGROUND, (rPass) => {
      if (skyBundle) {
        rPass.executeBundles([skyBundle]);
        rPass.setBindGroup(0, globalBG);
      } else {
        rPass.setPipeline(skyPipe);
        rPass.setBindGroup(1, skyBG);
        rPass.draw(3);
      }
    });

    return {
      bakeSkyOnce,
      setSceneShadowTexture,
      getTerrainChunkCounts: () => ({ visible: lastTerrainVisibleChunks, total: totalTerrainChunks }),
    };
  }


