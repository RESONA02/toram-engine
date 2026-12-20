  // ================= engine/03_gpu_device.js =================
  // ================= ENGINE: WEBGPU DEVICE, GLOBAL @group(0) & MIPMAPS =================
  function showFallback(msg) {
    const fb = document.getElementById("fallback");
    const fm = document.getElementById("fallback-msg");
    if (fm && msg) fm.textContent = msg;
    if (fb) fb.style.display = "flex";
  }

  // Portable CPU-generated mip chain upload via writeTexture (100% compatible with sRGB & linear formats)
  function createMipmappedTextureFromCanvas(device, srcCanvas, format, label) {
    const w0 = srcCanvas.width;
    const h0 = srcCanvas.height;
    const mipCount = Math.floor(Math.log2(Math.max(w0, h0))) + 1;
    const tex = device.createTexture({
      label,
      size: [w0, h0, 1],
      mipLevelCount: mipCount,
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });

    let curCanvas = srcCanvas;
    let cw = w0, ch = h0;
    for (let level = 0; level < mipCount; level++) {
      const pixels = curCanvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, cw, ch).data;
      device.queue.writeTexture(
        { texture: tex, mipLevel: level },
        pixels,
        { bytesPerRow: cw * 4, rowsPerImage: ch },
        [cw, ch, 1]
      );
      if (level + 1 < mipCount) {
        const nw = Math.max(1, cw >> 1);
        const nh = Math.max(1, ch >> 1);
        const nextC = document.createElement("canvas");
        nextC.width = nw; nextC.height = nh;
        const nctx = nextC.getContext("2d", { willReadFrequently: true });
        nctx.imageSmoothingEnabled = true;
        nctx.imageSmoothingQuality = "high";
        nctx.drawImage(curCanvas, 0, 0, nw, nh);
        curCanvas = nextC;
        cw = nw; ch = nh;
      }
    }
    return tex;
  }

  async function initWebGPUCore(canvas) {
    if (!navigator.gpu) {
      showFallback("เบราว์เซอร์นี้ยังไม่รองรับ WebGPU (navigator.gpu ไม่พร้อมใช้งาน)");
      return null;
    }
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) {
      showFallback("ไม่พบการ์ดจอที่รองรับ WebGPU บนอุปกรณ์นี้");
      return null;
    }
    let hasTimestampQuery = !!(adapter.features && adapter.features.has("timestamp-query"));
    let device;
    try {
      device = await adapter.requestDevice({
        requiredFeatures: hasTimestampQuery ? ["timestamp-query"] : [],
      });
    } catch (e) {
      console.warn("[WebGPU] requestDevice with timestamp-query failed, falling back:", e);
      hasTimestampQuery = false;
      device = await adapter.requestDevice();
    }

    // Track VRAM allocations for buffers & textures with idempotent destroy() guards
    let vramBuffersBytes = 0;
    let vramTexturesBytes = 0;
    let bufferCount = 0;
    let textureCount = 0;

    function estimateFormatBpp(fmt) {
      if (!fmt) return 4;
      switch (fmt) {
        case "r8unorm": case "r8snorm": case "r8uint": case "r8sint":
          return 1;
        case "rg8unorm": case "rg8snorm": case "rg8uint": case "rg8sint":
        case "r16uint": case "r16sint": case "r16float": case "depth16unorm":
          return 2;
        case "rgba8unorm": case "rgba8unorm-srgb": case "rgba8snorm": case "rgba8uint": case "rgba8sint":
        case "bgra8unorm": case "bgra8unorm-srgb":
        case "rgb10a2uint": case "rgb10a2unorm": case "rg11b10ufloat": case "rgb9e5ufloat":
        case "rg16uint": case "rg16sint": case "rg16float":
        case "r32uint": case "r32sint": case "r32float":
        case "depth24plus": case "depth32float":
          return 4;
        case "depth24plus-stencil8":
          return 5;
        case "rgba16uint": case "rgba16sint": case "rgba16float":
        case "rg32uint": case "rg32sint": case "rg32float":
        case "depth32float-stencil8":
          return 8;
        case "rgba32uint": case "rgba32sint": case "rgba32float":
          return 16;
        default:
          if (fmt.indexOf("bc1") === 0 || fmt.indexOf("bc4") === 0) return 0.5;
          if (fmt.indexOf("bc2") === 0 || fmt.indexOf("bc3") === 0 || fmt.indexOf("bc5") === 0 || fmt.indexOf("bc6") === 0 || fmt.indexOf("bc7") === 0) return 1;
          return 4;
      }
    }

    function estimateTextureBytes(desc) {
      if (!desc || !desc.size) return 0;
      const sz = desc.size;
      const w = Math.max(1, (Array.isArray(sz) ? sz[0] : sz.width) || 1);
      const h = Math.max(1, (Array.isArray(sz) ? sz[1] : sz.height) || 1);
      const d = Math.max(1, (Array.isArray(sz) ? sz[2] : sz.depthOrArrayLayers) || 1);
      const samples = Math.max(1, desc.sampleCount || 1);
      const mipMult = (desc.mipLevelCount && desc.mipLevelCount > 1) ? 1.333 : 1.0;
      return Math.round(estimateFormatBpp(desc.format) * w * h * d * samples * mipMult);
    }

    const origCreateBuffer = device.createBuffer.bind(device);
    device.createBuffer = function trackedCreateBuffer(desc) {
      const buf = origCreateBuffer(desc);
      const bytes = (desc && desc.size) ? Number(desc.size) : 0;
      vramBuffersBytes += bytes;
      bufferCount++;
      let destroyed = false;
      const origDestroy = buf.destroy.bind(buf);
      buf.destroy = function trackedBufferDestroy() {
        if (destroyed) return;
        destroyed = true;
        vramBuffersBytes = Math.max(0, vramBuffersBytes - bytes);
        bufferCount = Math.max(0, bufferCount - 1);
        return origDestroy();
      };
      return buf;
    };

    const origCreateTexture = device.createTexture.bind(device);
    device.createTexture = function trackedCreateTexture(desc) {
      const tex = origCreateTexture(desc);
      const bytes = estimateTextureBytes(desc);
      vramTexturesBytes += bytes;
      textureCount++;
      let destroyed = false;
      const origDestroy = tex.destroy.bind(tex);
      tex.destroy = function trackedTextureDestroy() {
        if (destroyed) return;
        destroyed = true;
        vramTexturesBytes = Math.max(0, vramTexturesBytes - bytes);
        textureCount = Math.max(0, textureCount - 1);
        return origDestroy();
      };
      return tex;
    };

    let gpuErrorCount = 0;
    let deviceLost = false;
    let deviceLostInfo = null;
    device.addEventListener("uncapturederror", (e) => {
      gpuErrorCount++;
      console.error("[Toram WebGPU Error]", e.error ? e.error.message : e);
    });
    if (device.lost && typeof device.lost.then === "function") {
      device.lost.then((info) => {
        deviceLost = true;
        deviceLostInfo = info || null;
        window.__WEBGPU_DEVICE_LOST__ = (info && (info.message || info.reason)) || "lost";
        if (!info || info.reason !== "destroyed") console.warn("[WebGPU device lost]", window.__WEBGPU_DEVICE_LOST__, info || null);
        if (info && info.reason !== "destroyed") {
          showFallback("WebGPU Device Lost: " + (info.message || info.reason));
        }
      });
    }

    const context = canvas.getContext("webgpu");
    const swapchainFormat = navigator.gpu.getPreferredCanvasFormat();
    context.configure({
      device,
      format: swapchainFormat,
      alphaMode: "opaque",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    const format = "rgba16float";

    // Explicit global @group(0) BindGroupLayout shared across all compute & render pipelines
    // binding 0: FrameUniforms (432B, includes 6 frustumPlanes)
    // binding 1: sampRepeat (anisotropic repeat)
    // binding 2: sampClamp (linear clamp)
    // binding 3: PusherUniforms (256B, 16-slot monster/entity grass pushers)
    // binding 4: ShadowUniforms (160B, 2-cascade lightViewProj0/1 + shadowParams + extraParams)
    // binding 5: dirShadowMap (depth32float 2-layer 2d-array, 2048x2048 PC / 1024x1024 mobile)
    // binding 6: dirShadowSamp (comparison sampler for 3x3 PCF)
    const globalBGL = device.createBindGroupLayout({
      label: "GlobalEngineBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE,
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
          sampler: { type: "filtering" },
        },
        {
          binding: 3,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" },
        },
        {
          binding: 4,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform" },
        },
        {
          binding: 5,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          texture: { sampleType: "depth", viewDimension: "2d-array" },
        },
        {
          binding: 6,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          sampler: { type: "comparison" },
        },
      ],
    });

    const uniformByteSize = 432; // 108 floats (16-byte aligned FrameUniforms)
    const uniformBuf = device.createBuffer({
      label: "FrameUniforms432B",
      size: uniformByteSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const pusherBuf = device.createBuffer({
      label: "PusherUniforms256B",
      size: 256, // 16 * vec4<f32>
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const sampRepeat = device.createSampler({
      label: "SampRepeatAniso",
      addressModeU: "repeat",
      addressModeV: "repeat",
      magFilter: "linear",
      minFilter: "linear",
      mipmapFilter: "linear",
      maxAnisotropy: IS_MOBILE ? 4 : 8,
    });

    const sampClamp = device.createSampler({
      label: "SampClampLinear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
      mipmapFilter: "linear",
    });

    // Real-Time 2-Cascade Directional Shadow Map resources (depth32float 2-layer array, 2048x2048 PC / 1024x1024 mobile)
    const dirShadowSize = IS_MOBILE ? 1024 : 2048;
    const dirShadowTex = device.createTexture({
      label: "DirShadowDepth32F_CSM2",
      size: [dirShadowSize, dirShadowSize, 2],
      format: "depth32float",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const dirShadowCascadeViews = [
      dirShadowTex.createView({ label: "DirShadowCascade0View", dimension: "2d", baseArrayLayer: 0, arrayLayerCount: 1 }),
      dirShadowTex.createView({ label: "DirShadowCascade1View", dimension: "2d", baseArrayLayer: 1, arrayLayerCount: 1 }),
    ];
    const dirShadowArrayView = dirShadowTex.createView({
      label: "DirShadowArrayView",
      dimension: "2d-array",
      baseArrayLayer: 0,
      arrayLayerCount: 2,
    });
    const dirShadowView = dirShadowCascadeViews[0];
    const dirShadowSamp = device.createSampler({
      label: "DirShadowCompareSamp",
      compare: "less-equal",
      magFilter: "linear",
      minFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
    });
    const shadowUniformBuf = device.createBuffer({
      label: "ShadowUniforms160B",
      size: 160, // 2 * mat4x4<f32> (128B) + shadowParams (16B) + extraParams (16B)
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const shadowCascadeBuf0 = device.createBuffer({
      label: "ShadowCascadeUniforms0_64B",
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const shadowCascadeBuf1 = device.createBuffer({
      label: "ShadowCascadeUniforms1_64B",
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // Minimal depth-only shadow pass @group(0) (does NOT bind dirShadowMap to avoid read/write hazard)
    const shadowPassBGL = device.createBindGroupLayout({
      label: "DirShadowPassBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: "uniform" },
        },
      ],
    });
    const shadowPassBG0 = device.createBindGroup({
      label: "DirShadowPassBG0",
      layout: shadowPassBGL,
      entries: [
        { binding: 0, resource: { buffer: shadowCascadeBuf0 } },
      ],
    });
    const shadowPassBG1 = device.createBindGroup({
      label: "DirShadowPassBG1",
      layout: shadowPassBGL,
      entries: [
        { binding: 0, resource: { buffer: shadowCascadeBuf1 } },
      ],
    });

    const globalBG = device.createBindGroup({
      label: "GlobalEngineBG",
      layout: globalBGL,
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: sampRepeat },
        { binding: 2, resource: sampClamp },
        { binding: 3, resource: { buffer: pusherBuf } },
        { binding: 4, resource: { buffer: shadowUniformBuf } },
        { binding: 5, resource: dirShadowArrayView },
        { binding: 6, resource: dirShadowSamp },
      ],
    });

    // Startup AA Mode: "msaa4" (4x Hardware MSAA) | "smaa_rcas" (1x + SMAA 1x + FSR 1.0 RCAS) | "off" (1x No AA)
    let aaMode = "msaa4";
    try {
      const qsAa = (new URLSearchParams(window.location.search).get("aa") || "").toLowerCase();
      const storedAa = (window.localStorage ? (window.localStorage.getItem("toram_aa_mode_v3") || "") : "").toLowerCase();
      const pick = (qsAa === "msaa4" || qsAa === "smaa_rcas" || qsAa === "off") ? qsAa : storedAa;
      if (pick === "msaa4" || pick === "smaa_rcas" || pick === "off") aaMode = pick;
    } catch (_) {}
    window.__AA_MODE__ = aaMode;
    const sampleCount = (aaMode === "msaa4") ? 4 : 1;
    // User-tunable Terrain & Texture resolution config (highest -> down to 12x12; 16x16 min for chunked terrain grid)
    const _readRes = (key, allowed, defVal) => {
      try {
        const raw = window.localStorage ? parseInt(window.localStorage.getItem(key) || "", 10) : NaN;
        if (allowed.includes(raw)) return raw;
      } catch (_) {}
      return defVal;
    };
    const TORAM_RES_LISTS = {
      megaBake: [4096, 2048, 1024, 512, 256, 128, 64, 32, 12],
      splat:    [4096, 2048, 1024, 512, 256, 128, 64, 32, 12],
      detail:   [1024, 512, 256, 128, 64, 32, 12],
      dirt:     [1024, 512, 256, 128, 64, 32, 12],
      grass:    [1024, 512, 256, 128, 64, 32, 12],
      shadow:   [1024, 512, 256, 128, 64, 32, 12],
      grid:     [384, 224, 160, 128, 96, 64, 48, 32, 16],
    };
    const TORAM_RES = {
      megaBake: _readRes("toram_res_megabake_v2", TORAM_RES_LISTS.megaBake, 512),
      splat:    _readRes("toram_res_splat_v2",    TORAM_RES_LISTS.splat,    1024),
      detail:   _readRes("toram_res_detail_v2",   TORAM_RES_LISTS.detail,   12),
      dirt:     _readRes("toram_res_dirt_v2",     TORAM_RES_LISTS.dirt,     1024),
      grass:    _readRes("toram_res_grass_v2",    TORAM_RES_LISTS.grass,    512),
      shadow:   _readRes("toram_res_shadow_v2",   TORAM_RES_LISTS.shadow,   256),
      grid:     _readRes("toram_res_grid_v2",     TORAM_RES_LISTS.grid,     64),
    };
    window.__TORAM_RES__ = TORAM_RES;
    window.__TORAM_RES_LISTS__ = TORAM_RES_LISTS;
    const supportsTransientAttachment = (typeof GPUTextureUsage !== "undefined" && "TRANSIENT_ATTACHMENT" in GPUTextureUsage);
    let msaaIsTransient = false;
    let msaaColorTex = null;
    let msaaColorView = null;
    let hdrResolveTex = null;
    let hdrResolveView = null;
    let depthTex = null;
    let depthView = null;
    let depthGeneration = 0;
    let dprMax = IS_MOBILE ? CFG.rendering.dprMobileMax : CFG.rendering.dprDesktopMax;
    let activePR = Math.min(window.devicePixelRatio || 1, dprMax);

    function resize() {
      const w = Math.max(1, Math.floor(canvas.clientWidth * activePR));
      const h = Math.max(1, Math.floor(canvas.clientHeight * activePR));
      if (canvas.width === w && canvas.height === h && depthTex && hdrResolveTex && (sampleCount <= 1 || msaaColorTex)) return;
      canvas.width = w;
      canvas.height = h;
      if (msaaColorTex) msaaColorTex.destroy();
      if (sampleCount > 1) {
        msaaIsTransient = false;
        if (supportsTransientAttachment) {
          try {
            msaaColorTex = device.createTexture({
              label: "MsaaColor4xHdr",
              size: [w, h, 1],
              dimension: "2d",
              mipLevelCount: 1,
              sampleCount,
              format,
              viewFormats: [],
              usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TRANSIENT_ATTACHMENT,
            });
            msaaIsTransient = true;
          } catch (_e) {
            msaaColorTex = null;
            msaaIsTransient = false;
          }
        }
        if (!msaaColorTex) {
          msaaColorTex = device.createTexture({
            label: "MsaaColor4xHdr",
            size: [w, h],
            sampleCount,
            format,
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
          });
        }
        msaaColorView = msaaColorTex.createView();
      } else {
        msaaIsTransient = false;
        msaaColorTex = null;
        msaaColorView = null;
      }
      if (hdrResolveTex) hdrResolveTex.destroy();
      hdrResolveTex = device.createTexture({
        label: "HdrResolveRgba16F",
        size: [w, h],
        sampleCount: 1,
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      hdrResolveView = hdrResolveTex.createView();
      if (depthTex) depthTex.destroy();
      depthTex = device.createTexture({
        label: "Depth24PlusMsaa",
        size: [w, h],
        sampleCount,
        format: "depth24plus",
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      depthView = depthTex.createView();
      depthGeneration++;
    }

    function setPixelRatio(pr) {
      const clamped = clamp(pr, 0.75, dprMax);
      if (Math.abs(clamped - activePR) < 0.005) return;
      activePR = clamped;
      resize();
    }

    function setDprCap(newCap) {
      dprMax = clamp(newCap, 1.0, 2.5);
      activePR = Math.min(window.devicePixelRatio || 1, dprMax);
      resize();
      return activePR;
    }

    resize();
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(resize).observe(canvas);
    }
    window.addEventListener("resize", resize);

    const adapterLabel = (adapter.info && (adapter.info.architecture || adapter.info.vendor)) || "WebGPU Hardware";
    return {
      adapter, device, context, format, swapchainFormat, sampleCount, aaMode,
      globalBGL, globalBG, uniformBuf, pusherBuf,
      dirShadowSize, dirShadowTex, dirShadowView, dirShadowCascadeViews, dirShadowArrayView, dirShadowSamp,
      shadowUniformBuf, shadowCascadeBuf0, shadowCascadeBuf1,
      shadowPassBGL, shadowPassBG: shadowPassBG0, shadowPassBG0, shadowPassBG1,
      sampRepeat, sampClamp,
      getMsaaView: () => msaaColorView,
      hasTransientAttachment: () => msaaIsTransient,
      getHdrResolveView: () => hdrResolveView,
      getDepthView: () => depthView,
      getDepthTexture: () => depthTex,
      getDepthGeneration: () => depthGeneration,
      setPixelRatio,
      setDprCap,
      getPixelRatio: () => activePR,
      getGpuErrorCount: () => gpuErrorCount,
      isDeviceLost: () => deviceLost,
      getDeviceLostInfo: () => deviceLostInfo,
      hasTimestampQuery,
      getVramStats: () => ({
        buffersBytes: vramBuffersBytes,
        texturesBytes: vramTexturesBytes,
        totalBytes: vramBuffersBytes + vramTexturesBytes,
        bufferCount,
        textureCount,
      }),
      adapterLabel,
    };
  }


