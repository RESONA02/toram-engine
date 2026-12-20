  // ================= engine/06c_hdr_postprocess.js =================
  // ================= ENGINE: HYBRID 4x MSAA HERO PASS (1x WORLD + 4x HERO) =================
  function createHeroHybridMsaaSystem(gpu) {
    const device = gpu.device;
    const hdrFormat = gpu.format || "rgba16float";
    const shaderMod = device.createShaderModule({
      label: "HeroHybridMsaaShader",
      code: WGSL.heroHybridMsaa,
    });

    const depthSeedBGL = device.createBindGroupLayout({
      label: "HeroHybridDepthSeedBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "depth", viewDimension: "2d" } },
      ],
    });
    const compositeBGL = device.createBindGroupLayout({
      label: "HeroHybridCompositeBGL",
      entries: [
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d" } },
      ],
    });

    const depthSeedPL = device.createPipelineLayout({ label: "HeroHybridDepthSeedPL", bindGroupLayouts: [depthSeedBGL] });
    const compositePL = device.createPipelineLayout({ label: "HeroHybridCompositePL", bindGroupLayouts: [compositeBGL] });

    const depthSeedPipe = device.createRenderPipeline({
      label: "HeroHybridDepthSeedPipe",
      layout: depthSeedPL,
      vertex: { module: shaderMod, entryPoint: "vsFullScreen" },
      fragment: {
        module: shaderMod,
        entryPoint: "fsSeedDepth",
        targets: [{ format: hdrFormat, writeMask: 0 }],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: 4 },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "always" },
    });

    const compositePipe = device.createRenderPipeline({
      label: "HeroHybridCompositePipe",
      layout: compositePL,
      vertex: { module: shaderMod, entryPoint: "vsFullScreen" },
      fragment: {
        module: shaderMod,
        entryPoint: "fsCompositeHero",
        targets: [{
          format: hdrFormat,
          blend: {
            color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "zero", dstFactor: "one", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
    });

    let curW = 0;
    let curH = 0;
    let heroMsaaColorTex = null;
    let heroMsaaColorView = null;
    let heroResolveTex = null;
    let heroResolveView = null;
    let heroMsaaDepthTex = null;
    let heroMsaaDepthView = null;
    let compositeBG = null;
    let depthSeedBG = null;
    let lastDepthGen = -1;

    function ensureTargets(width, height) {
      const w = Math.max(1, width | 0);
      const h = Math.max(1, height | 0);
      if (w !== curW || h !== curH || !heroMsaaColorTex || !heroResolveTex || !heroMsaaDepthTex) {
        if (heroMsaaColorTex) heroMsaaColorTex.destroy();
        if (heroResolveTex) heroResolveTex.destroy();
        if (heroMsaaDepthTex) heroMsaaDepthTex.destroy();
        curW = w;
        curH = h;
        heroMsaaColorTex = device.createTexture({
          label: "HeroHybridMsaa4xHdr",
          size: [w, h, 1],
          sampleCount: 4,
          format: hdrFormat,
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
        heroMsaaColorView = heroMsaaColorTex.createView({ label: "HeroHybridMsaa4xHdrView" });
        heroResolveTex = device.createTexture({
          label: "HeroHybridResolveHdr",
          size: [w, h, 1],
          sampleCount: 1,
          format: hdrFormat,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        heroResolveView = heroResolveTex.createView({ label: "HeroHybridResolveHdrView" });
        heroMsaaDepthTex = device.createTexture({
          label: "HeroHybridDepth4x",
          size: [w, h, 1],
          sampleCount: 4,
          format: "depth24plus",
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
        heroMsaaDepthView = heroMsaaDepthTex.createView({ label: "HeroHybridDepth4xView" });
        compositeBG = device.createBindGroup({
          label: "HeroHybridCompositeBG",
          layout: compositeBGL,
          entries: [{ binding: 1, resource: heroResolveView }],
        });
      }

      const dGen = gpu.getDepthGeneration ? gpu.getDepthGeneration() : 0;
      if (!depthSeedBG || dGen !== lastDepthGen) {
        const dView = gpu.getDepthView ? gpu.getDepthView() : null;
        if (dView) {
          depthSeedBG = device.createBindGroup({
            label: "HeroHybridDepthSeedBG",
            layout: depthSeedBGL,
            entries: [{ binding: 0, resource: dView }],
          });
          lastDepthGen = dGen;
        }
      }
    }

    function render(encoder, hdrResolveView, width, height, callbacks, frameCtx) {
      if (!callbacks || callbacks.length === 0) return;
      ensureTargets(width, height);
      if (!depthSeedBG || !compositeBG) return;

      // Pass A: Seed 4x depth from 1x world depth + draw Hero at hardware 4x MSAA -> resolve premultiplied
      const heroPass = encoder.beginRenderPass({
        label: "HeroHybridMsaa4xPass",
        colorAttachments: [{
          view: heroMsaaColorView,
          resolveTarget: heroResolveView,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: "clear",
          storeOp: "discard",
        }],
        depthStencilAttachment: {
          view: heroMsaaDepthView,
          depthClearValue: 1.0,
          depthLoadOp: "clear",
          depthStoreOp: "discard",
        },
      });
      heroPass.setPipeline(depthSeedPipe);
      heroPass.setBindGroup(0, depthSeedBG);
      heroPass.draw(3, 1, 0, 0);

      heroPass.setBindGroup(0, gpu.globalBG);
      for (let i = 0; i < callbacks.length; i++) {
        callbacks[i](heroPass, frameCtx);
      }
      heroPass.end();

      // Pass B: Premultiplied composite of 4x-resolved hero onto 1x HDR world buffer
      const compPass = encoder.beginRenderPass({
        label: "HeroHybridCompositePass",
        colorAttachments: [{
          view: hdrResolveView,
          loadOp: "load",
          storeOp: "store",
        }],
      });
      compPass.setPipeline(compositePipe);
      compPass.setBindGroup(0, compositeBG);
      compPass.draw(3, 1, 0, 0);
      compPass.end();
    }

    return { render };
  }

  // ================= ENGINE: HDR POST-PROCESS (SOFT KAWASE BLOOM + ANIME FILMIC) =================
  function createHdrPostProcessSystem(gpu) {
    const device = gpu.device;
    const hdrFormat = gpu.format || "rgba16float";
    const swapchainFormat = gpu.swapchainFormat || gpu.format;
    const sampLin = gpu.sampClamp;

    const BLOOM_STRENGTH = 0.28;
    const BLOOM_THRESHOLD = 0.88;
    const VIGNETTE_STRENGTH = 0.14;
    const EXPOSURE = 1.0;

    // 4 dedicated 64-byte uniform buffers to eliminate uniform write races within one encoder
    function makeCfgBuf(label) {
      return device.createBuffer({
        label,
        size: 64,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
    }

    const extractCfgBuf = makeCfgBuf("HdrPostExtractCfg64B");
    const blurDownCfgBuf = makeCfgBuf("HdrPostBlurDownCfg64B");
    const blurUpCfgBuf = makeCfgBuf("HdrPostBlurUpCfg64B");
    const compCfgBuf = makeCfgBuf("HdrPostCompositeCfg64B");
    const cfgScratch = new Float32Array(16);

    function writeCfg(
      buf,
      enabledFlag,
      invW,
      invH,
      blurOffset,
      rcasStrength = 0.0,
      invRenderW = invW,
      invRenderH = invH,
      impactAmt = 0.0,
      impactTierVal = 0.0,
      chromaKickVal = 0.0,
      impactTimeVal = 0.0
    ) {
      cfgScratch[0] = enabledFlag;
      cfgScratch[1] = BLOOM_STRENGTH;
      cfgScratch[2] = BLOOM_THRESHOLD;
      cfgScratch[3] = VIGNETTE_STRENGTH;
      cfgScratch[4] = invW;
      cfgScratch[5] = invH;
      cfgScratch[6] = blurOffset;
      cfgScratch[7] = EXPOSURE;
      cfgScratch[8] = rcasStrength;
      cfgScratch[9] = invRenderW;
      cfgScratch[10] = invRenderH;
      cfgScratch[11] = 0.0;
      cfgScratch[12] = impactAmt;
      cfgScratch[13] = impactTierVal;
      cfgScratch[14] = chromaKickVal;
      cfgScratch[15] = impactTimeVal;
      device.queue.writeBuffer(buf, 0, cfgScratch);
    }

    // Explicit BindGroupLayouts (single-texture extract/blur + dual-texture composite)
    const singleTexBGL = device.createBindGroupLayout({
      label: "HdrPostSingleTexBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: "filtering" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float", viewDimension: "2d" },
        },
      ],
    });

    const compositeBGL = device.createBindGroupLayout({
      label: "HdrPostCompositeBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: "filtering" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float", viewDimension: "2d" },
        },
        {
          binding: 3,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float", viewDimension: "2d" },
        },
      ],
    });

    const singleTexPL = device.createPipelineLayout({
      label: "HdrPostSingleTexPL",
      bindGroupLayouts: [singleTexBGL],
    });

    const compositePL = device.createPipelineLayout({
      label: "HdrPostCompositePL",
      bindGroupLayouts: [compositeBGL],
    });

    const shaderMod = device.createShaderModule({
      label: "HdrPostProcessShader",
      code: WGSL.hdrPostProcess,
    });

    const extractPipe = device.createRenderPipeline({
      label: "HdrBloomExtractPipeline",
      layout: singleTexPL,
      vertex: {
        module: shaderMod,
        entryPoint: "vsFullScreen",
      },
      fragment: {
        module: shaderMod,
        entryPoint: "fsBloomExtract",
        targets: [{ format: hdrFormat }],
      },
      primitive: {
        topology: "triangle-list",
        cullMode: "none",
      },
    });

    const blurPipe = device.createRenderPipeline({
      label: "HdrKawaseBlurPipeline",
      layout: singleTexPL,
      vertex: {
        module: shaderMod,
        entryPoint: "vsFullScreen",
      },
      fragment: {
        module: shaderMod,
        entryPoint: "fsKawaseBlur",
        targets: [{ format: hdrFormat }],
      },
      primitive: {
        topology: "triangle-list",
        cullMode: "none",
      },
    });

    const compositePipe = device.createRenderPipeline({
      label: "HdrCompositePipeline",
      layout: compositePL,
      vertex: {
        module: shaderMod,
        entryPoint: "vsFullScreen",
      },
      fragment: {
        module: shaderMod,
        entryPoint: "fsComposite",
        targets: [{ format: swapchainFormat }],
      },
      primitive: {
        topology: "triangle-list",
        cullMode: "none",
      },
    });

    // Zero-LUT analytical SMAA 1x + AMD FSR 1.0 RCAS (active only when gpu.aaMode === "smaa_rcas")
    const useSmaaRcas = (gpu.aaMode === "smaa_rcas");
    const smaaCfgData = new Float32Array(8);
    let smaaCfgBuf = null;
    let smaaEdgeBGL = null;
    let smaaBlendBGL = null;
    let smaaTonemapPipe = null;
    let smaaEdgePipe = null;
    let smaaBlendRcasPipe = null;
    let smaaLdrTex = null;
    let smaaLdrView = null;
    let smaaEdgeTex = null;
    let smaaEdgeView = null;
    let smaaEdgeBG = null;
    let smaaBlendBG = null;
    let lastSmaaRcas = -1.0;

    if (useSmaaRcas) {
      const smaaMod = device.createShaderModule({
        label: "SmaaRcasShader",
        code: WGSL.smaaRcas,
      });
      smaaCfgBuf = device.createBuffer({
        label: "SmaaRcasUniformBuf",
        size: 32,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      smaaEdgeBGL = device.createBindGroupLayout({
        label: "SmaaEdgeBGL",
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
          { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d" } },
        ],
      });
      smaaBlendBGL = device.createBindGroupLayout({
        label: "SmaaBlendRcasBGL",
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
          { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d" } },
          { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float", viewDimension: "2d" } },
        ],
      });
      const smaaEdgePL = device.createPipelineLayout({ label: "SmaaEdgePL", bindGroupLayouts: [smaaEdgeBGL] });
      const smaaBlendPL = device.createPipelineLayout({ label: "SmaaBlendRcasPL", bindGroupLayouts: [smaaBlendBGL] });

      smaaTonemapPipe = device.createRenderPipeline({
        label: "SmaaTonemapLdrPipeline",
        layout: compositePL,
        vertex: { module: shaderMod, entryPoint: "vsFullScreen" },
        fragment: { module: shaderMod, entryPoint: "fsComposite", targets: [{ format: "rgba8unorm" }] },
        primitive: { topology: "triangle-list", cullMode: "none" },
      });
      smaaEdgePipe = device.createRenderPipeline({
        label: "SmaaEdgePipeline",
        layout: smaaEdgePL,
        vertex: { module: smaaMod, entryPoint: "vsFullScreen" },
        fragment: { module: smaaMod, entryPoint: "fsSmaaEdge", targets: [{ format: "rg8unorm" }] },
        primitive: { topology: "triangle-list", cullMode: "none" },
      });
      smaaBlendRcasPipe = device.createRenderPipeline({
        label: "SmaaBlendRcasPipeline",
        layout: smaaBlendPL,
        vertex: { module: smaaMod, entryPoint: "vsFullScreen" },
        fragment: { module: smaaMod, entryPoint: "fsSmaaBlendRcas", targets: [{ format: swapchainFormat }] },
        primitive: { topology: "triangle-list", cullMode: "none" },
      });
    }

    let enabled = true;
    let curW = 0;
    let curH = 0;
    let halfW = 1;
    let halfH = 1;
    let quarterW = 1;
    let quarterH = 1;

    let bloomTexA = null;
    let bloomViewA = null;
    let bloomTexB = null;
    let bloomViewB = null;

    let blurDownBG = null;
    let blurUpBG = null;
    let extractBG = null;
    let compositeBG = null;
    let lastHdrResolveView = null;
    let compCfgDirty = true;
    let rcasOverride = null; // null = auto (0.34 when renderScale < 0.98, else 0.0)
    let lastRcasStrength = -1.0;
    let lastInvRenderW = -1.0;
    let lastInvRenderH = -1.0;

    // Monsoon Eclipse Sakuga Impact Frame + Chromatic Kick runtime state
    let impactLevel = 0.0;
    let impactTier = 0;
    let impactDuration = 0.0;
    let impactRemaining = 0.0;
    let impactClock = 0.0;
    let impactTestLocked = false;
    let impactLastTimeMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : 0.0;

    function getImpactChromaKick(tier) {
      if (tier >= 3) return 0.0055;
      if (tier >= 2) return 0.0025;
      return 0.0;
    }

    function triggerImpact(tier = 2, durationSec) {
      const nTier = Number(tier);
      const t = (Number.isFinite(nTier) && nTier >= 3) ? 3 : 2;
      const defaultDur = (t === 3) ? 0.060 : 0.045;
      const nDur = Number(durationSec);
      const dur = (Number.isFinite(nDur) && nDur > 0.0)
        ? Math.max(0.016, Math.min(0.5, nDur))
        : defaultDur;
      impactTier = t;
      impactDuration = dur;
      impactRemaining = dur;
      if (!impactTestLocked) {
        impactLevel = 1.0;
      }
      compCfgDirty = true;
    }

    function setTestAmount(amt) {
      const n = Number(amt);
      const clamped = Number.isFinite(n) ? Math.max(0.0, Math.min(1.0, n)) : 0.0;
      if (clamped <= 0.0) {
        impactTestLocked = false;
        impactLevel = 0.0;
        impactRemaining = 0.0;
        impactDuration = 0.0;
        impactTier = 0;
      } else {
        impactTestLocked = true;
        impactLevel = clamped;
        if (impactTier < 2) impactTier = 3;
      }
      compCfgDirty = true;
      return getImpactState();
    }

    function getImpactState() {
      return {
        amount: impactLevel,
        tier: impactTier,
        remainingSec: impactRemaining,
        durationSec: impactDuration,
        chromaticKick: getImpactChromaKick(impactTier),
        testLocked: impactTestLocked,
      };
    }

    if (typeof window !== "undefined") {
      window.__TORAM_IMPACT_FX__ = {
        triggerImpact,
        getState: getImpactState,
        setTestAmount,
      };
    }

    function ensureTargets(width, height) {
      const w = Math.max(1, width | 0);
      const h = Math.max(1, height | 0);
      if (w === curW && h === curH && bloomTexA && bloomTexB) {
        return false;
      }

      if (bloomTexA) bloomTexA.destroy();
      if (bloomTexB) bloomTexB.destroy();

      curW = w;
      curH = h;
      halfW = Math.max(1, w >> 1);
      halfH = Math.max(1, h >> 1);
      quarterW = Math.max(1, w >> 2);
      quarterH = Math.max(1, h >> 2);

      bloomTexA = device.createTexture({
        label: "HdrBloomHalfResA",
        size: [halfW, halfH, 1],
        format: hdrFormat,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      bloomViewA = bloomTexA.createView({ label: "HdrBloomHalfResAView" });

      bloomTexB = device.createTexture({
        label: "HdrBloomQuarterResB",
        size: [quarterW, quarterH, 1],
        format: hdrFormat,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      bloomViewB = bloomTexB.createView({ label: "HdrBloomQuarterResBView" });

      blurDownBG = device.createBindGroup({
        label: "HdrBlurDownBG",
        layout: singleTexBGL,
        entries: [
          { binding: 0, resource: { buffer: blurDownCfgBuf } },
          { binding: 1, resource: sampLin },
          { binding: 2, resource: bloomViewA },
        ],
      });

      blurUpBG = device.createBindGroup({
        label: "HdrBlurUpBG",
        layout: singleTexBGL,
        entries: [
          { binding: 0, resource: { buffer: blurUpCfgBuf } },
          { binding: 1, resource: sampLin },
          { binding: 2, resource: bloomViewB },
        ],
      });

      if (useSmaaRcas) {
        if (smaaLdrTex) smaaLdrTex.destroy();
        if (smaaEdgeTex) smaaEdgeTex.destroy();
        smaaLdrTex = device.createTexture({
          label: "SmaaTonemapLdr",
          size: [curW, curH, 1],
          format: "rgba8unorm",
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        smaaLdrView = smaaLdrTex.createView({ label: "SmaaTonemapLdrView" });
        smaaEdgeTex = device.createTexture({
          label: "SmaaEdgeRG8",
          size: [curW, curH, 1],
          format: "rg8unorm",
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        smaaEdgeView = smaaEdgeTex.createView({ label: "SmaaEdgeRG8View" });
        smaaEdgeBG = device.createBindGroup({
          label: "SmaaEdgeBG",
          layout: smaaEdgeBGL,
          entries: [
            { binding: 0, resource: { buffer: smaaCfgBuf } },
            { binding: 1, resource: sampLin },
            { binding: 2, resource: smaaLdrView },
          ],
        });
        smaaBlendBG = device.createBindGroup({
          label: "SmaaBlendRcasBG",
          layout: smaaBlendBGL,
          entries: [
            { binding: 0, resource: { buffer: smaaCfgBuf } },
            { binding: 1, resource: sampLin },
            { binding: 2, resource: smaaLdrView },
            { binding: 3, resource: smaaEdgeView },
          ],
        });
        lastSmaaRcas = -1.0;
      }

      writeCfg(extractCfgBuf, 1.0, 1.0 / curW, 1.0 / curH, 0.0);
      writeCfg(blurDownCfgBuf, 1.0, 1.0 / halfW, 1.0 / halfH, 1.0);
      writeCfg(blurUpCfgBuf, 1.0, 1.0 / quarterW, 1.0 / quarterH, 1.5);
      compCfgDirty = true;
      lastHdrResolveView = null;
      return true;
    }

    function setEnabled(v) {
      const next = !!v;
      if (next !== enabled) {
        enabled = next;
        compCfgDirty = true;
      }
    }

    function isEnabled() {
      return enabled;
    }

    function setRcasStrength(v) {
      let next = null;
      if (v !== null && v !== undefined) {
        const n = Number(v);
        next = Number.isFinite(n) ? Math.max(0.0, Math.min(1.0, n)) : 0.0;
      }
      if (next !== rcasOverride) {
        rcasOverride = next;
        compCfgDirty = true;
      }
    }

    function getRcasStrength() {
      return rcasOverride;
    }

    function render(encoder, hdrResolveView, swapchainView, width, height, opts) {
      ensureTargets(width, height);

      const renderScale = (opts && Number.isFinite(opts.renderScale)) ? opts.renderScale : 1.0;
      const rcasStrength = (rcasOverride !== null)
        ? rcasOverride
        : (renderScale < 0.98 ? 0.34 : 0.0);
      const invRenderW = 1.0 / curW;
      const invRenderH = 1.0 / curH;

      const nowMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : impactLastTimeMs;
      let dt = (opts && Number.isFinite(opts.dt) && opts.dt > 0.0)
        ? opts.dt
        : (impactLastTimeMs > 0.0 ? (nowMs - impactLastTimeMs) * 0.001 : 0.016);
      impactLastTimeMs = nowMs;
      dt = Number.isFinite(dt) ? Math.max(0.0, Math.min(0.05, dt)) : 0.016;
      impactClock = (impactClock + dt) % 1000.0;

      if (!impactTestLocked && impactRemaining > 0.0) {
        impactRemaining = Math.max(0.0, impactRemaining - dt);
        const u = impactDuration > 1e-5 ? (impactRemaining / impactDuration) : 0.0;
        impactLevel = u;
        if (impactRemaining <= 0.0) {
          impactLevel = 0.0;
          impactTier = 0;
          impactDuration = 0.0;
        }
        compCfgDirty = true;
      } else if (impactLevel > 0.001) {
        compCfgDirty = true;
      }

      const activeImpactChroma = getImpactChromaKick(impactTier);
      const wasCompDirty = compCfgDirty;

      if (
        compCfgDirty ||
        rcasStrength !== lastRcasStrength ||
        invRenderW !== lastInvRenderW ||
        invRenderH !== lastInvRenderH
      ) {
        writeCfg(
          compCfgBuf,
          enabled ? 1.0 : 0.0,
          invRenderW,
          invRenderH,
          0.0,
          rcasStrength,
          invRenderW,
          invRenderH,
          impactLevel,
          impactTier,
          activeImpactChroma,
          impactClock
        );
        lastRcasStrength = rcasStrength;
        lastInvRenderW = invRenderW;
        lastInvRenderH = invRenderH;
        compCfgDirty = false;
      }

      if (hdrResolveView !== lastHdrResolveView || !extractBG || !compositeBG) {
        lastHdrResolveView = hdrResolveView;
        extractBG = device.createBindGroup({
          label: "HdrBloomExtractBG",
          layout: singleTexBGL,
          entries: [
            { binding: 0, resource: { buffer: extractCfgBuf } },
            { binding: 1, resource: sampLin },
            { binding: 2, resource: hdrResolveView },
          ],
        });
        compositeBG = device.createBindGroup({
          label: "HdrCompositeBG",
          layout: compositeBGL,
          entries: [
            { binding: 0, resource: { buffer: compCfgBuf } },
            { binding: 1, resource: sampLin },
            { binding: 2, resource: hdrResolveView },
            { binding: 3, resource: bloomViewA },
          ],
        });
      }

      const hasTs = !!(opts && opts.timestampWrites && opts.timestampWrites.querySet);
      if (enabled) {
        // Pass 1: Bright-pass extraction (full-res HDR -> half-res bloomTexA)
        const p1Desc = {
          label: "HdrPostBloomExtract",
          colorAttachments: [{
            view: bloomViewA,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
          }],
        };
        if (hasTs && typeof opts.timestampWrites.beginningOfPassWriteIndex === "number") {
          p1Desc.timestampWrites = {
            querySet: opts.timestampWrites.querySet,
            beginningOfPassWriteIndex: opts.timestampWrites.beginningOfPassWriteIndex,
          };
        }
        const p1 = encoder.beginRenderPass(p1Desc);
        p1.setPipeline(extractPipe);
        p1.setBindGroup(0, extractBG);
        p1.draw(3, 1, 0, 0);
        p1.end();

        // Pass 2: Kawase blur downsample (half-res bloomTexA -> quarter-res bloomTexB)
        const p2 = encoder.beginRenderPass({
          label: "HdrPostKawaseDown",
          colorAttachments: [{
            view: bloomViewB,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
          }],
        });
        p2.setPipeline(blurPipe);
        p2.setBindGroup(0, blurDownBG);
        p2.draw(3, 1, 0, 0);
        p2.end();

        // Pass 3: Kawase blur upsample (quarter-res bloomTexB -> half-res bloomTexA)
        const p3 = encoder.beginRenderPass({
          label: "HdrPostKawaseUp",
          colorAttachments: [{
            view: bloomViewA,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
          }],
        });
        p3.setPipeline(blurPipe);
        p3.setBindGroup(0, blurUpBG);
        p3.draw(3, 1, 0, 0);
        p3.end();
      }

      if (useSmaaRcas && enabled) {
        const smaaRcas = (rcasOverride !== null) ? rcasOverride : (renderScale < 0.98 ? 0.42 : 0.32);
        if (wasCompDirty || compCfgDirty || Math.abs(smaaRcas - lastSmaaRcas) > 1e-4) {
          // Disable RCAS & vignette in intermediate tonemap pass so SMAA edge detection sees clean LDR
          writeCfg(
            compCfgBuf,
            1.0,
            1.0 / curW,
            1.0 / curH,
            0.0,
            0.0,
            1.0 / curW,
            1.0 / curH,
            impactLevel,
            impactTier,
            activeImpactChroma,
            impactClock
          );
          cfgScratch[3] = 0.0; // vignetteStrength = 0 in tonemap intermediate
          device.queue.writeBuffer(compCfgBuf, 0, cfgScratch);

          smaaCfgData[0] = 1.0 / curW;
          smaaCfgData[1] = 1.0 / curH;
          smaaCfgData[2] = 0.065;             // crisper horizon/mountain skyline edge detection
          smaaCfgData[3] = smaaRcas;          // FSR 1.0 RCAS sharpness
          smaaCfgData[4] = VIGNETTE_STRENGTH; // subtle vignette strength
          smaaCfgData[5] = 2.0;      // local contrast adaptation
          smaaCfgData[6] = 12.0;     // longer analytical edge search for smooth mountain ridges
          smaaCfgData[7] = 0.0;
          device.queue.writeBuffer(smaaCfgBuf, 0, smaaCfgData);
          lastSmaaRcas = smaaRcas;
          compCfgDirty = false;
        }

        // Pass 4: Tonemap HDR + Bloom -> perceptual LDR rgba8unorm
        const p4 = encoder.beginRenderPass({
          label: "SmaaTonemapPass",
          colorAttachments: [{
            view: smaaLdrView,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
          }],
        });
        p4.setPipeline(smaaTonemapPipe);
        p4.setBindGroup(0, compositeBG);
        p4.draw(3, 1, 0, 0);
        p4.end();

        // Pass 5: Luma Edge Detection -> rg8unorm
        const p5 = encoder.beginRenderPass({
          label: "SmaaEdgePass",
          colorAttachments: [{
            view: smaaEdgeView,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
          }],
        });
        p5.setPipeline(smaaEdgePipe);
        p5.setBindGroup(0, smaaEdgeBG);
        p5.draw(3, 1, 0, 0);
        p5.end();

        // Pass 6: Analytical SMAA 1x Blend + AMD FSR 1.0 RCAS + Vignette -> Swapchain
        const smaaPassDesc = {
          label: "SmaaBlendRcasPass",
          colorAttachments: [{
            view: swapchainView,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
          }],
        };
        if (hasTs) {
          if (typeof opts.timestampWrites.endOfPassWriteIndex === "number") {
            smaaPassDesc.timestampWrites = {
              querySet: opts.timestampWrites.querySet,
              endOfPassWriteIndex: opts.timestampWrites.endOfPassWriteIndex,
            };
          } else {
            smaaPassDesc.timestampWrites = opts.timestampWrites;
          }
        }
        const p6 = encoder.beginRenderPass(smaaPassDesc);
        p6.setPipeline(smaaBlendRcasPipe);
        p6.setBindGroup(0, smaaBlendBG);
        p6.draw(3, 1, 0, 0);
        p6.end();
      } else {
        // Pass 4: Composite + Anime Filmic Tone Mapping + Optional FSR 1.0 RCAS (or clean passthrough when disabled)
        const compPassDesc = {
          label: "HdrPostComposite",
          colorAttachments: [{
            view: swapchainView,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
          }],
        };
        if (hasTs) {
          if (enabled && typeof opts.timestampWrites.endOfPassWriteIndex === "number") {
            compPassDesc.timestampWrites = {
              querySet: opts.timestampWrites.querySet,
              endOfPassWriteIndex: opts.timestampWrites.endOfPassWriteIndex,
            };
          } else {
            compPassDesc.timestampWrites = opts.timestampWrites;
          }
        }
        const p4 = encoder.beginRenderPass(compPassDesc);
        p4.setPipeline(compositePipe);
        p4.setBindGroup(0, compositeBG);
        p4.draw(3, 1, 0, 0);
        p4.end();
      }
    }

    return {
      setEnabled,
      isEnabled,
      setRcasStrength,
      getRcasStrength,
      render,
    };
  }


