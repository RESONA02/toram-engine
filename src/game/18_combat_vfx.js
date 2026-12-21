  // ================= game/18_combat_vfx.js =================
  // ================= GAME STEP 8B: 1:1 COMBAT HIT LOOP, SLASH ARCS, HIT SPARKS & LOCOMOTION DUST VFX =================
  function createCombatVfxSystem(engine, monstersSys, heroSys) {
    const { device, format, globalBGL } = engine.gpu;

    const MAX_ADDITIVE = 256;
    const MAX_ALPHA = 192;
    const FLOATS_PER_INST = 12; // 48 bytes: posAndScale(4) + dirAndType(4) + colorAndLife(4)

    // Unit quad vertex buffer (pos.xy in [-0.5..0.5], uv in [0..1])
    const quadVerts = new Float32Array([
      -0.5, -0.5, 0.0, 0.0,
       0.5, -0.5, 1.0, 0.0,
       0.5,  0.5, 1.0, 1.0,
      -0.5, -0.5, 0.0, 0.0,
       0.5,  0.5, 1.0, 1.0,
      -0.5,  0.5, 0.0, 1.0,
    ]);
    const quadVBO = device.createBuffer({
      label: "CombatVfxQuadVBO",
      size: quadVerts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(quadVBO, 0, quadVerts);

    const addInstData = new Float32Array(MAX_ADDITIVE * FLOATS_PER_INST);
    const addInstVBO = device.createBuffer({
      label: "CombatVfxAddInstVBO",
      size: addInstData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    const alphaInstData = new Float32Array(MAX_ALPHA * FLOATS_PER_INST);
    const alphaInstVBO = device.createBuffer({
      label: "CombatVfxAlphaInstVBO",
      size: alphaInstData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    // Explicit PipelineLayout bound to globalBGL (explicit bind group layout)
    const pipeLayout = device.createPipelineLayout({
      label: "CombatVfxPipeLayout",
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
        arrayStride: 48,
        stepMode: "instance",
        attributes: [
          { shaderLocation: 2, offset: 0,  format: "float32x4" },
          { shaderLocation: 3, offset: 16, format: "float32x4" },
          { shaderLocation: 4, offset: 32, format: "float32x4" },
        ],
      },
    ];

    let additivePipe = null;
    let alphaPipe = null;
    if (WGSL.combatVfx) {
      const mod = device.createShaderModule({
        label: "CombatVfxWGSL",
        code: WGSL.combatVfx,
      });

      // Additive pipeline for Stylized Crescent Slash Arcs & Hit Sparks
      additivePipe = device.createRenderPipeline({
        label: "CombatVfxAdditivePipeline",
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

      // Alpha-blended pipeline for Soft Ground Dust Puffs
      alphaPipe = device.createRenderPipeline({
        label: "CombatVfxAlphaPipeline",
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
    }

    // Zero-alloc 4x sub-frame Catmull-Rom world-space weapon trail ribbon (smooth across 360°/720° spins & somersaults)
    const TRAIL_SAMPLES = 36;
    const TRAIL_SUBDIV = 4;
    const TRAIL_FLOATS_PER_VERT = 9; // pos(3) + uv(2) + rgba(4)
    const TRAIL_MAX_VERTS = (TRAIL_SAMPLES - 1) * TRAIL_SUBDIV * 6;
    // Capacity doubled for simultaneous Dual-Sword ribbons (Elucidator R + Dark Repulser L) in ONE draw call
    const trailVertData = new Float32Array((TRAIL_MAX_VERTS * 2) * TRAIL_FLOATS_PER_VERT);
    const trailBaseRing = new Float32Array(TRAIL_SAMPLES * 3);
    const trailTipRing  = new Float32Array(TRAIL_SAMPLES * 3);
    const trailBaseRingL = new Float32Array(TRAIL_SAMPLES * 3);
    const trailTipRingL  = new Float32Array(TRAIL_SAMPLES * 3);
    const trailTimeRing  = new Float32Array(TRAIL_SAMPLES);
    const trailTimeRingL = new Float32Array(TRAIL_SAMPLES);
    const TRAIL_MAX_AGE  = 0.16; // crisp 160ms world-space arc synced at 1.0x and 0.1x slow-mo
    let trailSimTime = 0.0;
    let trailHead = 0;
    let trailCount = 0;
    let trailFade = 0.0;
    let trailHeadL = 0;
    let trailCountL = 0;
    let trailFadeL = 0.0;
    let trailVertCount = 0;
    const PAL_ELUCIDATOR = Object.freeze([0.88, 0.91, 0.96]); // crisp silver-white
    const PAL_REPULSER   = Object.freeze([0.78, 0.88, 0.96]); // cool pearl-white
    let trailStageColor = PAL_ELUCIDATOR;
    let trailPrevMoveSeq = -1;
    let trailLastTipX = 0, trailLastTipY = 0, trailLastTipZ = 0, trailHasLast = false;
    let trailPrevMoveSeqL = -1;
    let trailLastTipXL = 0, trailLastTipYL = 0, trailLastTipZL = 0, trailHasLastL = false;
    function catmullRom1D(p0, p1, p2, p3, t) {
      const t2 = t * t;
      const t3 = t2 * t;
      return 0.5 * (
        (2.0 * p1) +
        (-p0 + p2) * t +
        (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 +
        (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
      );
    }
    const trailVBO = device.createBuffer({
      label: "SwordTrailVBO",
      size: trailVertData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    let swordTrailPipe = null;
    if (WGSL.swordTrail) {
      const tMod = device.createShaderModule({
        label: "SwordTrailWGSL",
        code: WGSL.swordTrail,
      });
      swordTrailPipe = device.createRenderPipeline({
        label: "SwordTrailPipeline",
        layout: pipeLayout,
        vertex: {
          module: tMod,
          entryPoint: "vsMain",
          buffers: [{
            arrayStride: TRAIL_FLOATS_PER_VERT * 4,
            stepMode: "vertex",
            attributes: [
              { shaderLocation: 0, offset: 0,  format: "float32x3" },
              { shaderLocation: 1, offset: 12, format: "float32x2" },
              { shaderLocation: 2, offset: 20, format: "float32x4" },
            ],
          }],
        },
        fragment: {
          module: tMod,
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
    }

    // ---- Zero-alloc Decoupled 3D HDR Crescent Slash + Fracture System ----
    // Renders on its own locked swing plane (no wrist/flag wobble, zero phase lag).
    // Uses an unclipped 12x12 cambered dome grid in [-1.28..1.28] so Cartesian fracture cuts,
    // painterly brush washes, outer wisps & pinpoint embers NEVER clip against mesh bounds.
    const CRESCENT_SEGS = 12;
    const CRESCENT_VERTS = CRESCENT_SEGS * CRESCENT_SEGS * 6;
    const CRESCENT_STRIDE_F = 5; // localPos(3) + uv(2)
    const crescentMesh = new Float32Array(CRESCENT_VERTS * CRESCENT_STRIDE_F);
    {
      const HALF = 1.28;
      let p = 0;
      const pushV = (u, v) => {
        const x = (u * 2.0 - 1.0) * HALF;
        const z = (v * 2.0 - 1.0) * HALF;
        const r2 = Math.min(1.8, (x * x + z * z) / (HALF * HALF));
        const dome = (1.0 - r2 * 0.55) * 0.14;
        crescentMesh[p++] = x;
        crescentMesh[p++] = dome;
        crescentMesh[p++] = z;
        crescentMesh[p++] = u;
        crescentMesh[p++] = v;
      };
      for (let iy = 0; iy < CRESCENT_SEGS; iy++) {
        const v0 = iy / CRESCENT_SEGS;
        const v1 = (iy + 1) / CRESCENT_SEGS;
        for (let ix = 0; ix < CRESCENT_SEGS; ix++) {
          const u0 = ix / CRESCENT_SEGS;
          const u1 = (ix + 1) / CRESCENT_SEGS;
          pushV(u0, v0); pushV(u1, v0); pushV(u1, v1);
          pushV(u0, v0); pushV(u1, v1); pushV(u0, v1);
        }
      }
    }
    const crescentVBO = device.createBuffer({
      label: "SlashCrescentVBO",
      size: crescentMesh.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(crescentVBO, 0, crescentMesh);

    const MAX_CRESCENTS = 48;
    const CRESCENT_INST_F = 16; // 64 bytes: posScale(4), rotLife(4), colorMode(4), arcParams(4)
    const crescentPool = [];
    for (let i = 0; i < MAX_CRESCENTS; i++) {
      crescentPool.push({
        active: false, age: 0, maxLife: 0.24,
        x: 0, y: 0, z: 0, radius: 2.2,
        yaw: 0, roll: 0, pitch: 0,
        r: 0.08, g: 0.90, b: 1.00,
        spinDir: 1.0, widthMul: 1.0, intensity: 1.0, seed: 1.7,
        shellTier: 2,
        vfxTier: 0.4,
        followStage: 0, offX: 0, offY: 0, offZ: 0,
      });
    }
    const crescentInkData = new Float32Array(MAX_CRESCENTS * CRESCENT_INST_F);
    const crescentAddData = new Float32Array(MAX_CRESCENTS * CRESCENT_INST_F);
    const crescentTopInkData = new Float32Array(MAX_CRESCENTS * CRESCENT_INST_F);
    const crescentInkVBO = device.createBuffer({
      label: "SlashCrescentInkInstVBO",
      size: crescentInkData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    const crescentAddVBO = device.createBuffer({
      label: "SlashCrescentAddInstVBO",
      size: crescentAddData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    const crescentTopInkVBO = device.createBuffer({
      label: "SlashCrescentTopInkInstVBO",
      size: crescentTopInkData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    let crescentInkCount = 0;
    let crescentAddCount = 0;
    let crescentTopInkCount = 0;
    let crescentAlphaPipe = null;
    let crescentAddPipe = null;
    let crescentTexBG = null;

    // ---- Round 5 Studio Bridge Uniforms & Runtime State (64-byte 16-byte aligned) ----
    const SLASH_STUDIO_DEFAULTS = Object.freeze({
      burnWidth: 0.065,
      burnStrength: 0.85,
      burnColor: Object.freeze([1.0, 0.95, 1.0]),
      rgbSplit: 0.010,
      erosion: 0.0,
      groundFade: 1.0,
      groundSoftLo: -0.02,
      groundSoftHi: 0.38,
      color: null,
      hex: null,
      hdrBoost: 1.0,
      radiusMul: 1.0,
      widthMul: 1.0,
      intensityMul: 1.0,
      durationMul: 1.0,
      source: "default",
    });
    const STUDIO_ELEMENT_COLORS = Object.freeze({
      void:      [0.47, 0.14, 0.88],
      abyss:     [0.36, 0.10, 0.78],
      dark:      [0.32, 0.10, 0.68],
      fire:      [0.98, 0.34, 0.08],
      ember:     [0.96, 0.42, 0.12],
      ice:       [0.24, 0.76, 0.98],
      frost:     [0.28, 0.80, 0.99],
      lightning: [0.36, 0.68, 1.00],
      storm:     [0.32, 0.64, 0.98],
      blood:     [0.90, 0.10, 0.22],
      crimson:   [0.92, 0.14, 0.26],
      wind:      [0.24, 0.92, 0.64],
      holy:      [0.98, 0.84, 0.36],
      celestial: [0.86, 0.78, 1.00],
      poison:    [0.36, 0.88, 0.18],
      sakura:    [0.98, 0.44, 0.72],
    });
    const _studioState = {
      burnWidth: SLASH_STUDIO_DEFAULTS.burnWidth,
      burnStrength: SLASH_STUDIO_DEFAULTS.burnStrength,
      burnColor: [SLASH_STUDIO_DEFAULTS.burnColor[0], SLASH_STUDIO_DEFAULTS.burnColor[1], SLASH_STUDIO_DEFAULTS.burnColor[2]],
      rgbSplit: SLASH_STUDIO_DEFAULTS.rgbSplit,
      erosion: SLASH_STUDIO_DEFAULTS.erosion,
      groundFade: SLASH_STUDIO_DEFAULTS.groundFade,
      groundSoftLo: SLASH_STUDIO_DEFAULTS.groundSoftLo,
      groundSoftHi: SLASH_STUDIO_DEFAULTS.groundSoftHi,
      color: null,
      hex: null,
      hdrBoost: SLASH_STUDIO_DEFAULTS.hdrBoost,
      radiusMul: SLASH_STUDIO_DEFAULTS.radiusMul,
      widthMul: SLASH_STUDIO_DEFAULTS.widthMul,
      intensityMul: SLASH_STUDIO_DEFAULTS.intensityMul,
      durationMul: SLASH_STUDIO_DEFAULTS.durationMul,
      source: "default",
    };
    let _studioDirty = true;
    let _lastGroundRefY = 0.0;
    const slashStudioData = new Float32Array(16); // 64 bytes: fxParams(4) + colorTint(4) + burnColor(4) + groundParams(4)
    const slashStudioUB = device.createBuffer({
      label: "SlashStudioUniformBuffer",
      size: slashStudioData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    function syncSlashStudioUniform(groundRefY) {
      const gy = Number.isFinite(groundRefY) ? groundRefY : _lastGroundRefY;
      _lastGroundRefY = gy;
      slashStudioData[0] = clamp(_studioState.burnWidth, 0.0, 0.28);
      slashStudioData[1] = clamp(_studioState.rgbSplit, 0.0, 0.06);
      slashStudioData[2] = clamp(_studioState.erosion, -0.45, 0.85);
      slashStudioData[3] = _studioState.groundFade > 0.5 ? 1.0 : 0.0;
      if (_studioState.color && _studioState.color.length >= 3) {
        slashStudioData[4] = clamp(_studioState.color[0], 0.0, 2.0);
        slashStudioData[5] = clamp(_studioState.color[1], 0.0, 2.0);
        slashStudioData[6] = clamp(_studioState.color[2], 0.0, 2.0);
        slashStudioData[7] = 1.0;
      } else {
        slashStudioData[4] = 1.0;
        slashStudioData[5] = 1.0;
        slashStudioData[6] = 1.0;
        slashStudioData[7] = 0.0;
      }
      slashStudioData[8]  = clamp(_studioState.burnColor[0], 0.0, 2.5);
      slashStudioData[9]  = clamp(_studioState.burnColor[1], 0.0, 2.5);
      slashStudioData[10] = clamp(_studioState.burnColor[2], 0.0, 2.5);
      slashStudioData[11] = clamp(_studioState.burnStrength, 0.0, 2.5);
      slashStudioData[12] = gy;
      slashStudioData[13] = clamp(_studioState.groundSoftLo, -1.5, 1.5);
      slashStudioData[14] = Math.max(slashStudioData[13] + 0.04, clamp(_studioState.groundSoftHi, -1.0, 2.5));
      slashStudioData[15] = clamp(_studioState.hdrBoost, 0.2, 4.0);
      device.queue.writeBuffer(slashStudioUB, 0, slashStudioData);
      _studioDirty = false;
    }
    syncSlashStudioUniform(0.0);

    function parseStudioColor(val) {
      if (Array.isArray(val) && val.length >= 3 && val.every((n) => Number.isFinite(n))) {
        const scale = (val[0] > 1.5 || val[1] > 1.5 || val[2] > 1.5) ? (1.0 / 255.0) : 1.0;
        return [clamp(val[0] * scale, 0.0, 2.0), clamp(val[1] * scale, 0.0, 2.0), clamp(val[2] * scale, 0.0, 2.0)];
      }
      if (typeof val === "string") {
        const s = val.trim().replace(/^#/, "");
        if (/^[0-9a-fA-F]{6}$/.test(s)) {
          return [
            parseInt(s.slice(0, 2), 16) / 255.0,
            parseInt(s.slice(2, 4), 16) / 255.0,
            parseInt(s.slice(4, 6), 16) / 255.0,
          ];
        }
        if (/^[0-9a-fA-F]{3}$/.test(s)) {
          return [
            parseInt(s[0] + s[0], 16) / 255.0,
            parseInt(s[1] + s[1], 16) / 255.0,
            parseInt(s[2] + s[2], 16) / 255.0,
          ];
        }
      }
      return null;
    }
    function rgbToHex(rgb) {
      if (!rgb || rgb.length < 3) return null;
      const toB = (v) => Math.round(clamp(v, 0.0, 1.0) * 255).toString(16).padStart(2, "0");
      return "#" + toB(rgb[0]) + toB(rgb[1]) + toB(rgb[2]);
    }
    function parseExportToramText(txt) {
      const out = {};
      const numField = (re) => {
        const m = re.exec(txt);
        return m ? Number(m[1]) : undefined;
      };
      const hexM = /\bhex\s*:\s*["']([^"']+)["']/.exec(txt);
      if (hexM) out.hex = hexM[1];
      const elM = /\[element:([a-zA-Z0-9_-]+)\]/.exec(txt);
      if (elM) out.element = elM[1];
      const er = numField(/\berosion\s*:\s*(-?\d+(?:\.\d+)?)/);
      if (Number.isFinite(er)) out.erosion = er;
      const bw = numField(/\bburnWidth\s*:\s*(-?\d+(?:\.\d+)?)/);
      if (Number.isFinite(bw)) out.burnWidth = bw;
      const rs = numField(/\brgbSplit\s*:\s*(-?\d+(?:\.\d+)?)/);
      if (Number.isFinite(rs)) out.rgbSplit = rs;
      const hb = numField(/\bhdrBoost\s*:\s*(-?\d+(?:\.\d+)?)/);
      if (Number.isFinite(hb)) out.hdrBoost = hb;
      const im = numField(/\bintensity\s*:\s*(-?\d+(?:\.\d+)?)/);
      if (Number.isFinite(im)) out.intensity = im;
      const wm = numField(/\bwidthMul\s*:\s*(-?\d+(?:\.\d+)?)/);
      if (Number.isFinite(wm)) out.widthMul = wm;
      const rd = numField(/\bradius\s*:\s*(-?\d+(?:\.\d+)?)/);
      if (Number.isFinite(rd)) out.radius = rd;
      const du = numField(/\bdur\s*:\s*(-?\d+(?:\.\d+)?)/);
      if (Number.isFinite(du)) out.dur = du;
      return out;
    }
    function getStudioSpecSnapshot() {
      return {
        burnWidth: _studioState.burnWidth,
        burnStrength: _studioState.burnStrength,
        burnColor: [_studioState.burnColor[0], _studioState.burnColor[1], _studioState.burnColor[2]],
        rgbSplit: _studioState.rgbSplit,
        erosion: _studioState.erosion,
        groundFade: _studioState.groundFade > 0.5,
        groundSoftLo: _studioState.groundSoftLo,
        groundSoftHi: _studioState.groundSoftHi,
        color: _studioState.color ? [_studioState.color[0], _studioState.color[1], _studioState.color[2]] : null,
        hex: _studioState.hex,
        hdrBoost: _studioState.hdrBoost,
        radiusMul: _studioState.radiusMul,
        widthMul: _studioState.widthMul,
        intensityMul: _studioState.intensityMul,
        durationMul: _studioState.durationMul,
        source: _studioState.source,
      };
    }
    function resetStudioSpec() {
      _studioState.burnWidth = SLASH_STUDIO_DEFAULTS.burnWidth;
      _studioState.burnStrength = SLASH_STUDIO_DEFAULTS.burnStrength;
      _studioState.burnColor[0] = SLASH_STUDIO_DEFAULTS.burnColor[0];
      _studioState.burnColor[1] = SLASH_STUDIO_DEFAULTS.burnColor[1];
      _studioState.burnColor[2] = SLASH_STUDIO_DEFAULTS.burnColor[2];
      _studioState.rgbSplit = SLASH_STUDIO_DEFAULTS.rgbSplit;
      _studioState.erosion = SLASH_STUDIO_DEFAULTS.erosion;
      _studioState.groundFade = SLASH_STUDIO_DEFAULTS.groundFade;
      _studioState.groundSoftLo = SLASH_STUDIO_DEFAULTS.groundSoftLo;
      _studioState.groundSoftHi = SLASH_STUDIO_DEFAULTS.groundSoftHi;
      _studioState.color = null;
      _studioState.hex = null;
      _studioState.hdrBoost = SLASH_STUDIO_DEFAULTS.hdrBoost;
      _studioState.radiusMul = SLASH_STUDIO_DEFAULTS.radiusMul;
      _studioState.widthMul = SLASH_STUDIO_DEFAULTS.widthMul;
      _studioState.intensityMul = SLASH_STUDIO_DEFAULTS.intensityMul;
      _studioState.durationMul = SLASH_STUDIO_DEFAULTS.durationMul;
      _studioState.source = "default";
      syncSlashStudioUniform(_lastGroundRefY);
      return getStudioSpecSnapshot();
    }
    function applyStudioSpec(rawSpec) {
      if (rawSpec === null || rawSpec === undefined) return getStudioSpecSnapshot();
      let src = rawSpec;
      if (typeof rawSpec === "string") {
        const trimmed = rawSpec.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          try { src = JSON.parse(trimmed); } catch (_e) { src = parseExportToramText(trimmed); }
        } else {
          src = parseExportToramText(trimmed);
        }
      }
      if (!src || typeof src !== "object") return getStudioSpecSnapshot();

      // Normalize VFX Studio export-toram arrays, full studio JSON graphs, or direct override objects
      let primaryLayer = src;
      if (Array.isArray(src)) {
        primaryLayer = src.find((x) => x && x.blend !== "alpha") || src[0] || {};
      } else if (Array.isArray(src.SLASH_SPECS) && src.SLASH_SPECS.length > 0) {
        primaryLayer = src.SLASH_SPECS.find((x) => x && x.blend !== "alpha") || src.SLASH_SPECS[0];
      } else if (Array.isArray(src.layers) && src.layers.length > 0) {
        primaryLayer = src.layers.find((x) => x && x.blend !== "alpha") || src.layers[0];
      } else if (Array.isArray(src.specs) && src.specs.length > 0) {
        primaryLayer = src.specs.find((x) => x && x.blend !== "alpha") || src.specs[0];
      } else if (src.graph && Array.isArray(src.graph.nodes)) {
        const lNode = src.graph.nodes.find((n) => n && n.type === "layer3d" && (!n.params || n.params.blend !== "alpha"))
          || src.graph.nodes.find((n) => n && n.type === "layer3d");
        const cNode = src.graph.nodes.find((n) => n && (n.type === "colorRamp" || n.type === "color"));
        primaryLayer = Object.assign(
          {},
          cNode && cNode.params ? cNode.params : {},
          lNode && lNode.params ? lNode.params : {},
          src
        );
      }

      const pickNum = (a, b, ...keys) => {
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (a && Number.isFinite(a[k])) return a[k];
          if (b && Number.isFinite(b[k])) return b[k];
        }
        return undefined;
      };

      const bw = pickNum(src, primaryLayer, "burnWidth", "burn");
      if (bw !== undefined) _studioState.burnWidth = clamp(bw, 0.0, 0.28);

      const bs = pickNum(src, primaryLayer, "burnStrength", "burnIntensity");
      if (bs !== undefined) _studioState.burnStrength = clamp(bs, 0.0, 2.5);

      const bcRaw = (src && src.burnColor !== undefined) ? src.burnColor : (primaryLayer && primaryLayer.burnColor);
      const bcParsed = parseStudioColor(bcRaw);
      if (bcParsed) {
        _studioState.burnColor[0] = bcParsed[0];
        _studioState.burnColor[1] = bcParsed[1];
        _studioState.burnColor[2] = bcParsed[2];
      }

      const rs = pickNum(src, primaryLayer, "rgbSplit", "chromSplit", "chromaticSplit");
      if (rs !== undefined) _studioState.rgbSplit = clamp(rs, 0.0, 0.06);

      const er = pickNum(src, primaryLayer, "erosionBias", "erosion");
      if (er !== undefined) {
        // Studio erosion is in [0..1] (baseline ~0.16..0.28); direct erosionBias can be negative or positive
        _studioState.erosion = (src.erosionBias !== undefined || primaryLayer.erosionBias !== undefined)
          ? clamp(er, -0.45, 0.85)
          : clamp(er - 0.16, -0.45, 0.85);
      }

      const gfRaw = (src && src.groundFade !== undefined) ? src.groundFade : (primaryLayer && primaryLayer.groundFade);
      if (typeof gfRaw === "boolean") _studioState.groundFade = gfRaw ? 1.0 : 0.0;
      else if (Number.isFinite(gfRaw)) _studioState.groundFade = gfRaw > 0.5 ? 1.0 : 0.0;

      const gLo = pickNum(src, primaryLayer, "groundSoftLo");
      if (gLo !== undefined) _studioState.groundSoftLo = clamp(gLo, -1.5, 1.5);
      const gHi = pickNum(src, primaryLayer, "groundSoftHi");
      if (gHi !== undefined) _studioState.groundSoftHi = clamp(gHi, -1.0, 2.5);

      const colRaw = (src && src.color !== undefined) ? src.color
        : (src && src.hex !== undefined) ? src.hex
        : (primaryLayer && primaryLayer.color !== undefined) ? primaryLayer.color
        : (primaryLayer && primaryLayer.hex !== undefined) ? primaryLayer.hex
        : (primaryLayer && primaryLayer.brightEdge !== undefined) ? primaryLayer.brightEdge
        : undefined;
      if (colRaw === null) {
        _studioState.color = null;
        _studioState.hex = null;
      } else {
        const parsedCol = parseStudioColor(colRaw);
        if (parsedCol) {
          _studioState.color = parsedCol;
          _studioState.hex = (typeof colRaw === "string" && colRaw.trim().startsWith("#")) ? colRaw.trim() : rgbToHex(parsedCol);
        } else {
          const elKey = (typeof src.element === "string" ? src.element : (typeof primaryLayer.element === "string" ? primaryLayer.element : "")).toLowerCase();
          if (elKey && STUDIO_ELEMENT_COLORS[elKey]) {
            const ec = STUDIO_ELEMENT_COLORS[elKey];
            _studioState.color = [ec[0], ec[1], ec[2]];
            _studioState.hex = rgbToHex(ec);
          }
        }
      }

      const hb = pickNum(src, primaryLayer, "hdrBoost");
      if (hb !== undefined) _studioState.hdrBoost = clamp(hb, 0.2, 4.0);

      const im = pickNum(src, primaryLayer, "intensityMul");
      if (im !== undefined) _studioState.intensityMul = clamp(im, 0.1, 4.0);
      else {
        const rawInt = pickNum(src, primaryLayer, "intensity");
        if (rawInt !== undefined) _studioState.intensityMul = clamp(rawInt / 1.25, 0.2, 4.0);
      }

      const rm = pickNum(src, primaryLayer, "radiusMul");
      if (rm !== undefined) _studioState.radiusMul = clamp(rm, 0.25, 3.0);
      else {
        const rawRad = pickNum(src, primaryLayer, "radius");
        if (rawRad !== undefined) _studioState.radiusMul = clamp(rawRad / 1.48, 0.35, 3.0);
      }

      const wm = pickNum(src, primaryLayer, "widthMul");
      if (wm !== undefined) _studioState.widthMul = clamp(wm, 0.35, 2.5);

      const dm = pickNum(src, primaryLayer, "durationMul");
      if (dm !== undefined) _studioState.durationMul = clamp(dm, 0.25, 3.0);
      else {
        const rawDur = pickNum(src, primaryLayer, "dur");
        if (rawDur !== undefined) _studioState.durationMul = clamp(rawDur / 0.28, 0.35, 3.0);
      }

      _studioState.source = (typeof src.preset === "string" && src.preset)
        ? ("studio:" + src.preset)
        : (typeof src.element === "string" && src.element)
          ? ("studio:" + src.element)
          : "studio:custom";

      syncSlashStudioUniform(_lastGroundRefY);
      return getStudioSpecSnapshot();
    }

    if (typeof window !== "undefined") {
      window.__TORAM_VFX_BRIDGE__ = {
        applyStudioSpec,
        resetStudioSpec,
        getStudioSpec: getStudioSpecSnapshot,
      };
    }

    if (WGSL.slashCrescent) {
      // Explicit @group(1) bind group layout for hand-painted 512x256 Sumi-e brush alpha mask + Studio uniform
      const crescentTexBGL = device.createBindGroupLayout({
        label: "SlashCrescentTexBGL",
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
          { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
        ],
      });
      const crescentPipeLayout = device.createPipelineLayout({
        label: "SlashCrescentPipeLayout",
        bindGroupLayouts: [globalBGL, crescentTexBGL],
      });
      const brushSamp = device.createSampler({
        label: "SlashBrushSamp",
        addressModeU: "repeat",
        addressModeV: "clamp-to-edge",
        magFilter: "linear",
        minFilter: "linear",
      });
      // Instant 1x1 white fallback texture so frame 0 renders safely before async bitmap decode
      const fallbackBrushTex = device.createTexture({
        label: "SlashBrushFallbackTex",
        size: [1, 1],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      device.queue.writeTexture(
        { texture: fallbackBrushTex },
        new Uint8Array([255, 255, 255, 255]),
        { bytesPerRow: 4 },
        [1, 1]
      );
      crescentTexBG = device.createBindGroup({
        label: "SlashCrescentTexBG_Fallback",
        layout: crescentTexBGL,
        entries: [
          { binding: 0, resource: fallbackBrushTex.createView() },
          { binding: 1, resource: brushSamp },
          { binding: 2, resource: { buffer: slashStudioUB } },
        ],
      });
      if (typeof window !== "undefined" && window.__SLASH_BRUSH_MASK_B64__ && typeof createImageBitmap === "function") {
        try {
          const bin = atob(window.__SLASH_BRUSH_MASK_B64__);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const blob = new Blob([bytes], { type: "image/jpeg" });
          createImageBitmap(blob).then((bmp) => {
            const tex = device.createTexture({
              label: "SlashBrushMaskTex",
              size: [bmp.width, bmp.height],
              format: "rgba8unorm",
              usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
            });
            device.queue.copyExternalImageToTexture({ source: bmp }, { texture: tex }, [bmp.width, bmp.height]);
            if (typeof bmp.close === "function") bmp.close();
            crescentTexBG = device.createBindGroup({
              label: "SlashCrescentTexBG",
              layout: crescentTexBGL,
              entries: [
                { binding: 0, resource: tex.createView() },
                { binding: 1, resource: brushSamp },
                { binding: 2, resource: { buffer: slashStudioUB } },
              ],
            });
          }).catch(() => {});
        } catch (_e) {}
      }

      const cMod = device.createShaderModule({
        label: "SlashCrescentWGSL",
        code: WGSL.slashCrescent,
      });
      const cBuffers = [
        {
          arrayStride: CRESCENT_STRIDE_F * 4,
          stepMode: "vertex",
          attributes: [
            { shaderLocation: 0, offset: 0,  format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x2" },
          ],
        },
        {
          arrayStride: CRESCENT_INST_F * 4,
          stepMode: "instance",
          attributes: [
            { shaderLocation: 2, offset: 0,  format: "float32x4" },
            { shaderLocation: 3, offset: 16, format: "float32x4" },
            { shaderLocation: 4, offset: 32, format: "float32x4" },
            { shaderLocation: 5, offset: 48, format: "float32x4" },
          ],
        },
      ];
      crescentAlphaPipe = device.createRenderPipeline({
        label: "SlashCrescentAlphaPipe",
        layout: crescentPipeLayout,
        vertex: { module: cMod, entryPoint: "vsMain", buffers: cBuffers },
        fragment: {
          module: cMod,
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
      crescentAddPipe = device.createRenderPipeline({
        label: "SlashCrescentAddPipe",
        layout: crescentPipeLayout,
        vertex: { module: cMod, entryPoint: "vsMain", buffers: cBuffers },
        fragment: {
          module: cMod,
          entryPoint: "fsMain",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "src-alpha", dstFactor: "one", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        multisample: { count: engine.gpu.sampleCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
      });
    }

    function allocCrescentSlot() {
      let oldest = crescentPool[0];
      for (let i = 0; i < MAX_CRESCENTS; i++) {
        const c = crescentPool[i];
        if (!c.active) return c;
        if (c.age / c.maxLife > oldest.age / oldest.maxLife) oldest = c;
      }
      return oldest;
    }

    function pushCrescentShell(x, y, z, yaw, roll, pitch, radius, color, spinDir, duration, widthMul, intensity, seed, shellTier, vfxTier) {
      const slot = allocCrescentSlot();
      slot.active = true;
      slot.age = 0.0;
      slot.maxLife = duration || 0.24;
      slot.x = x; slot.y = y; slot.z = z;
      slot.radius = radius || 1.42;
      slot.yaw = yaw || 0.0;
      slot.roll = roll || 0.0;
      slot.pitch = pitch || 0.0;
      slot.r = color ? color[0] : 0.47;
      slot.g = color ? color[1] : 0.14;
      slot.b = color ? color[2] : 0.88;
      slot.spinDir = spinDir < 0 ? -1.0 : 1.0;
      slot.widthMul = widthMul || 0.82;
      slot.intensity = intensity || 1.25;
      slot.seed = seed;
      slot.shellTier = shellTier === 3 ? 3 : 2;
      slot.vfxTier = Number.isFinite(vfxTier) ? clamp(vfxTier, 0.0, 0.8) : 0.4;
      slot.followStage = 0;
      slot.offX = 0;
      slot.offY = 0;
      slot.offZ = 0;
      return slot;
    }

    // Zero-alloc DevTools tuning hook (durationMul applies at spawn time only to avoid mid-life jumps)
    if (typeof window !== "undefined" && !window.__SLASH_VFX_TUNING__) {
      window.__SLASH_VFX_TUNING__ = {
        enabled: true,
        intensityMul: 1.0,
        radiusMul: 1.0,
        widthMul: 1.0,
        durationMul: 1.0,
        topInkEnabled: true,
        underWashEnabled: true,
      };
    }

    // "Monsoon Eclipse" 3-Tier Signature Palette (Cel-Ink x Obsidian Violet x Crimson-Amber Ember)
    const PAL_VIOLET_DEEP = [0.22, 0.06, 0.44];
    const PAL_VIOLET_MAIN = [0.47, 0.14, 0.88];
    const PAL_VIOLET_SOFT = [0.76, 0.48, 0.98];
    const PAL_VIOLET_CORE = [0.92, 0.84, 1.00];
    const PAL_DARK_VIOLET = PAL_VIOLET_MAIN;

    const PAL_MONSOON_T1_R = Object.freeze([0.82, 0.85, 0.90]); // Mist Silver-White (Elucidator normal)
    const PAL_MONSOON_T1_L = Object.freeze([0.78, 0.86, 0.92]); // Cool Pearl-White (Dark Repulser normal)
    const PAL_MONSOON_T2   = Object.freeze([0.92, 0.94, 0.98]); // Luminous Pure-White (Combo Crest / Horizon)
    const PAL_MONSOON_T3   = Object.freeze([0.98, 0.99, 1.00]); // Blazing Snow-White (Starburst / Eclipse Dive)
    const PAL_SPARK_MONSOON_STEEL   = Object.freeze([0.84, 0.86, 0.96]);
    const PAL_SPARK_MONSOON_CRIMSON = Object.freeze([0.92, 0.22, 0.28]);
    const PAL_SPARK_MONSOON_AMBER   = Object.freeze([0.98, 0.68, 0.16]);
    const PAL_TRAIL_T2_R = Object.freeze([0.92, 0.94, 0.98]);
    const PAL_TRAIL_T2_L = Object.freeze([0.86, 0.92, 0.98]);
    const PAL_TRAIL_T3_R = Object.freeze([0.98, 0.99, 1.00]);
    const PAL_TRAIL_T3_L = Object.freeze([0.94, 0.96, 1.00]);

    function getMonsoonTierProfile(stage, hand) {
      if (stage === 9 || stage === 10 || stage === 12) {
        return {
          tier: 3,
          tierFrac: 0.8,
          color: PAL_MONSOON_T3,
          widthMulScale: 1.0,
          intensityScale: 1.04,
          durScale: 1.25,
          wakeMul: 0.48,
          trailR: PAL_TRAIL_T3_R,
          trailL: PAL_TRAIL_T3_L,
        };
      }
      if (stage === 5 || stage === 8 || stage === 11) {
        return {
          tier: 2,
          tierFrac: 0.4,
          color: PAL_MONSOON_T2,
          widthMulScale: 0.96,
          intensityScale: 0.96,
          durScale: 1.10,
          wakeMul: 0.42,
          trailR: PAL_TRAIL_T2_R,
          trailL: PAL_TRAIL_T2_L,
        };
      }
      return {
        tier: 1,
        tierFrac: 0.0,
        color: (hand === "L") ? PAL_MONSOON_T1_L : PAL_MONSOON_T1_R,
        widthMulScale: 0.86,
        intensityScale: 0.84,
        durScale: 1.00,
        wakeMul: 0.32,
        trailR: PAL_ELUCIDATOR,
        trailL: PAL_REPULSER,
      };
    }

    // FK-calibrated per-move/per-beat swing plane specs validated by tools/calibrate_slash_planes.mjs
    // Rotation matches slash_crescent.wgsl: rotY(planeTwist) -> rotX(pitch) -> rotZ(roll) -> rotY(yaw + yawOff).
    // Active-swing follow uses live heroRootY (mRoot[13] = p.worldY + cp.leapY), so Stage 10 yOff = 0.71 excludes leapY.
    const SLASH_PLANE_SPECS = Object.freeze({
      1: Object.freeze([
        Object.freeze({ hand: "R", yawOff:  2.094, roll:  0.551, pitch:  0.028, spinDir: -1, radius: 1.48, yOff: 1.02, fwdOff: 0.28, shellTier: 2, dur: 0.28, widthMul: 0.80, intensity: 1.24, beatU: 0.25 }),
      ]),
      2: Object.freeze([
        Object.freeze({ hand: "R", yawOff: -2.234, roll: -0.465, pitch: -0.215, spinDir:  1, radius: 1.38, yOff: 1.08, fwdOff: 0.22, shellTier: 2, dur: 0.31, widthMul: 0.80, intensity: 1.22, beatU: 0.30 }),
      ]),
      3: Object.freeze([
        Object.freeze({ hand: "R", yawOff:  2.094, roll:  0.415, pitch:  0.571, spinDir: -1, radius: 1.42, yOff: 1.09, fwdOff: 0.24, shellTier: 2, dur: 0.24, widthMul: 0.80, intensity: 1.22, beatU: 0.27 }),
        Object.freeze({ hand: "R", yawOff: -1.047, roll:  2.397, pitch: -1.405, spinDir: -1, radius: 1.48, yOff: 0.90, fwdOff: 0.20, shellTier: 2, dur: 0.28, widthMul: 0.82, intensity: 1.25 }),
      ]),
      4: Object.freeze([
        Object.freeze({ hand: "R", yawOff: -1.396, roll: -0.137, pitch:  1.526, spinDir:  1, radius: 1.50, yOff: 1.13, fwdOff: 0.28, shellTier: 2, dur: 0.25, widthMul: 0.82, intensity: 1.25, beatU: 0.34 }),
        Object.freeze({ hand: "R", yawOff: -2.304, roll: -0.681, pitch: -0.466, spinDir:  1, radius: 1.54, yOff: 0.92, fwdOff: 0.24, shellTier: 2, dur: 0.30, widthMul: 0.82, intensity: 1.26, beatU: 0.45 }),
      ]),
      5: Object.freeze([
        Object.freeze({ hand: "L", yawOff: -2.234, roll:  0.111, pitch: -0.433, spinDir:  1, radius: 1.54, yOff: 1.32, fwdOff: 0.12, shellTier: 2, dur: 0.28, widthMul: 0.82, intensity: 1.25, beatU: 0.27 }),
        Object.freeze({ hand: "R", yawOff: -2.234, roll:  0.064, pitch: -0.062, spinDir:  1, radius: 1.58, yOff: 0.91, fwdOff: 0.12, shellTier: 2, dur: 0.32, widthMul: 0.84, intensity: 1.28 }),
      ]),
      6: Object.freeze([
        Object.freeze({ hand: "R", yawOff: -2.478, roll: -2.704, pitch:  1.356, spinDir: -1, radius: 1.46, yOff: 0.87, fwdOff: 0.22, shellTier: 2, dur: 0.24, widthMul: 0.80, intensity: 1.24, beatU: 0.27 }),
        Object.freeze({ hand: "R", yawOff: -2.164, roll: -0.396, pitch: -0.143, spinDir:  1, radius: 1.50, yOff: 0.82, fwdOff: 0.22, shellTier: 2, dur: 0.28, widthMul: 0.82, intensity: 1.25 }),
      ]),
      7: Object.freeze([
        Object.freeze({ hand: "R", yawOff:  2.129, roll:  0.445, pitch:  0.178, spinDir: -1, radius: 1.32, yOff: 1.15, fwdOff: 0.42, shellTier: 2, dur: 0.28, widthMul: 0.76, intensity: 1.26, beatU: 0.30 }),
      ]),
      8: Object.freeze([
        Object.freeze({ hand: "L", yawOff: -2.164, roll: -0.085, pitch: -0.084, spinDir:  1, radius: 1.68, yOff: 1.07, fwdOff: 0.18, shellTier: 3, dur: 0.30, widthMul: 0.88, intensity: 1.26, beatU: 0.29 }),
        Object.freeze({ hand: "L", yawOff: -2.199, roll: -0.278, pitch: -0.175, spinDir:  1, radius: 1.82, yOff: 0.65, fwdOff: 0.24, shellTier: 3, dur: 0.42, widthMul: 0.92, intensity: 1.32 }),
      ]),
      9: Object.freeze([
        Object.freeze({ hand: "R", yawOff:  2.304, roll:  0.284, pitch: -0.396, spinDir: -1, radius: 1.52, yOff: 0.94, fwdOff: 0.20, shellTier: 2, dur: 0.24, widthMul: 0.82, intensity: 1.22 }),
        Object.freeze({ hand: "R", yawOff: -2.199, roll: -0.136, pitch:  0.121, spinDir:  1, radius: 1.58, yOff: 0.96, fwdOff: 0.20, shellTier: 2, dur: 0.25, widthMul: 0.84, intensity: 1.24 }),
        Object.freeze({ hand: "R", yawOff:  2.304, roll:  0.689, pitch: -0.464, spinDir: -1, radius: 1.65, yOff: 0.94, fwdOff: 0.20, shellTier: 2, dur: 0.26, widthMul: 0.86, intensity: 1.26 }),
        Object.freeze({ hand: "R", yawOff: -2.059, roll:  0.367, pitch: -0.566, spinDir:  1, radius: 1.80, yOff: 0.94, fwdOff: 0.22, shellTier: 3, dur: 0.42, widthMul: 0.90, intensity: 1.34 }),
      ]),
      10: Object.freeze([
        Object.freeze({ hand: "R", yawOff: -1.326, roll: -0.756, pitch:  1.465, spinDir:  1, radius: 1.76, yOff: 0.73, fwdOff: 0.28, shellTier: 3, dur: 0.42, widthMul: 0.90, intensity: 1.34, beatU: 0.44 }),
      ]),
      11: Object.freeze([
        Object.freeze({ hand: "R", yawOff: -2.234, roll: -0.308, pitch: -0.298, spinDir:  1, radius: 1.44, yOff: 1.24, fwdOff: 0.24, shellTier: 2, dur: 0.26, widthMul: 0.80, intensity: 1.24, beatU: 0.26 }),
        Object.freeze({ hand: "R", yawOff:  1.606, roll: -0.779, pitch: -1.488, spinDir: -1, radius: 1.52, yOff: 1.28, fwdOff: 0.26, shellTier: 2, dur: 0.30, widthMul: 0.82, intensity: 1.28 }),
      ]),
      12: Object.freeze([
        Object.freeze({ hand: "R", yawOff: -2.548, roll:  0.113, pitch: -1.089, spinDir:  1, radius: 1.46, yOff: 0.94, fwdOff: 0.20, shellTier: 2, dur: 0.24, widthMul: 0.80, intensity: 1.22 }),
        Object.freeze({ hand: "R", yawOff: -2.269, roll: -0.132, pitch: -0.320, spinDir:  1, radius: 1.52, yOff: 0.92, fwdOff: 0.22, shellTier: 2, dur: 0.26, widthMul: 0.82, intensity: 1.24 }),
        Object.freeze({ hand: "L", yawOff: -2.618, roll: -0.458, pitch:  1.470, spinDir:  1, radius: 1.76, yOff: 0.96, fwdOff: 0.36, shellTier: 3, dur: 0.40, widthMul: 0.90, intensity: 1.32 }),
      ]),
      13: Object.freeze([
        Object.freeze({ hand: "L", yawOff:  0.000, roll:  0.080, pitch:  0.060, spinDir:  1, radius: 1.35, yOff: 1.05, fwdOff: 0.45, shellTier: 3, dur: 0.26, widthMul: 0.72, intensity: 1.15, beatU: 0.48 }),
      ]),
    });

    // Runtime mutable overrides + localStorage persistence for in-game Slash Plane Calibrator
    const SLASH_SPEC_LS_KEY = "toram_v2_slash_specs_v1";
    const SLASH_NUM_KEYS = ["yawOff", "roll", "pitch", "spinDir", "radius", "yOff", "fwdOff", "shellTier", "dur", "widthMul", "intensity"];
    function cloneDefaultSlashSpecs() {
      const out = {};
      for (const k of Object.keys(SLASH_PLANE_SPECS)) {
        out[k] = SLASH_PLANE_SPECS[k].map((sp) => Object.assign({ beatU: null }, sp));
      }
      return out;
    }
    function mergeSavedSlashSpec(dst, src) {
      if (!src || typeof src !== "object") return;
      if (src.hand === "L" || src.hand === "R") dst.hand = src.hand;
      if (src.beatU === null) dst.beatU = null;
      else if (Number.isFinite(src.beatU)) dst.beatU = clamp(src.beatU, 0.0, 0.95);
      for (let i = 0; i < SLASH_NUM_KEYS.length; i++) {
        const key = SLASH_NUM_KEYS[i];
        if (Number.isFinite(src[key])) dst[key] = src[key];
      }
    }
    const _runtimeSlashSpecs = cloneDefaultSlashSpecs();
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(SLASH_SPEC_LS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            for (const st of Object.keys(_runtimeSlashSpecs)) {
              const savedArr = parsed[st];
              if (!Array.isArray(savedArr)) continue;
              const dstArr = _runtimeSlashSpecs[st];
              for (let bi = 0; bi < dstArr.length && bi < savedArr.length; bi++) {
                mergeSavedSlashSpec(dstArr[bi], savedArr[bi]);
              }
            }
          }
        }
      }
    } catch (_e) {}
    function saveSlashSpecsToLS() {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(SLASH_SPEC_LS_KEY, JSON.stringify(_runtimeSlashSpecs));
          return true;
        }
      } catch (_e) {}
      return false;
    }
    function getSlashSpecs(stage) {
      return _runtimeSlashSpecs[stage] || SLASH_PLANE_SPECS[stage] || null;
    }
    function formatSlashSpecsCode() {
      const lines = ["const SLASH_PLANE_SPECS = Object.freeze({"];
      const stages = Object.keys(_runtimeSlashSpecs).map(Number).sort((a, b) => a - b);
      for (const st of stages) {
        lines.push("  " + st + ": Object.freeze([");
        for (const sp of _runtimeSlashSpecs[st]) {
          const parts = [
            'hand: "' + (sp.hand === "L" ? "L" : "R") + '"',
            "yawOff: " + sp.yawOff.toFixed(3),
            "roll: " + sp.roll.toFixed(3),
            "pitch: " + sp.pitch.toFixed(3),
            "spinDir: " + (sp.spinDir < 0 ? -1 : 1),
            "radius: " + sp.radius.toFixed(2),
            "yOff: " + sp.yOff.toFixed(2),
            "fwdOff: " + sp.fwdOff.toFixed(2),
            "shellTier: " + (sp.shellTier === 3 ? 3 : 2),
            "dur: " + sp.dur.toFixed(2),
            "widthMul: " + sp.widthMul.toFixed(2),
            "intensity: " + sp.intensity.toFixed(2),
          ];
          if (sp.beatU !== null && Number.isFinite(sp.beatU)) parts.push("beatU: " + sp.beatU.toFixed(2));
          lines.push("    Object.freeze({ " + parts.join(", ") + " }),");
        }
        lines.push("  ]),");
      }
      lines.push("});");
      return lines.join("\n");
    }
    const _slashCalState = {
      previewActive: false,
      showBladeArc: true,
      forceVisible: true,
      stage: 1,
      beatIdx: 0,
      t: 0.0,
      arcPoints: new Float32Array(24 * 3),
      arcCount: 0,
    };
    if (typeof window !== "undefined") {
      window.__SLASH_CALIBRATOR_STATE__ = _slashCalState;
      window.__SLASH_CALIBRATOR__ = {
        state: _slashCalState,
        storageKey: SLASH_SPEC_LS_KEY,
        getSpecs(stage) { return getSlashSpecs(stage); },
        getAllSpecs() { return _runtimeSlashSpecs; },
        updateSpec(stage, beatIdx, patch) {
          const arr = _runtimeSlashSpecs[stage];
          if (!arr || !arr[beatIdx]) return false;
          mergeSavedSlashSpec(arr[beatIdx], patch);
          return saveSlashSpecsToLS();
        },
        resetBeat(stage, beatIdx) {
          const def = SLASH_PLANE_SPECS[stage] && SLASH_PLANE_SPECS[stage][beatIdx];
          const arr = _runtimeSlashSpecs[stage];
          if (!def || !arr || !arr[beatIdx]) return false;
          arr[beatIdx] = Object.assign({ beatU: null }, def);
          return saveSlashSpecsToLS();
        },
        resetAll() {
          const fresh = cloneDefaultSlashSpecs();
          for (const st of Object.keys(fresh)) _runtimeSlashSpecs[st] = fresh[st];
          try { if (typeof localStorage !== "undefined") localStorage.removeItem(SLASH_SPEC_LS_KEY); } catch (_e) {}
          return true;
        },
        formatSpecsCode: formatSlashSpecsCode,
      };
    }

    // Zero-alloc shared placement & duration helpers so Live Combat and Calibrator Preview match 1:1
    const _slashPlaceOut = { offX: 0, offY: 0, offZ: 0, radius: 1.48 };
    function computeSlashDuration(moveDef, sp, mtp) {
      const tune = (typeof window !== "undefined") ? window.__SLASH_VFX_TUNING__ : null;
      const durMul = ((tune && Number.isFinite(tune.durationMul) && tune.durationMul > 0.05) ? tune.durationMul : 1.0) * _studioState.durationMul;
      const baseDur = moveDef ? ((moveDef.followEnd - moveDef.windupEnd) * moveDef.dur) : (sp.dur || 0.24);
      const syncedDur = clamp(baseDur * 1.12, (sp.dur || 0.24) * 0.90, 0.54);
      return syncedDur * (mtp ? mtp.durScale : 1.0) * durMul;
    }
    function computeSlashPlacement(stage, sp, beatU, sYaw, baseX, heroRootY, baseZ, out) {
      const sFwdX = Math.sin(sYaw);
      const sFwdZ = Math.cos(sYaw);
      let offX = sFwdX * (sp.fwdOff || 0.18);
      let offY = sp.yOff || 1.12;
      let offZ = sFwdZ * (sp.fwdOff || 0.18);
      let effRadius = sp.radius || 1.48;
      if (heroSys && typeof heroSys.sampleClipBladeArc === "function") {
        const uStart = clamp(beatU - 0.04, 0.0, 0.92);
        const uEnd = clamp(beatU + 0.24, uStart + 0.08, 0.98);
        const nPts = heroSys.sampleClipBladeArc(stage, sp.hand === "L" ? "L" : "R", uStart, uEnd, _b3ArcBuf, 9, _b3Meta);
        if (nPts >= 3) {
          let sumX = 0, sumY = 0, sumZ = 0;
          for (let bi = 0; bi < nPts; bi++) {
            sumX += _b3ArcBuf[bi * 3];
            sumY += _b3ArcBuf[bi * 3 + 1];
            sumZ += _b3ArcBuf[bi * 3 + 2];
          }
          const cx = sumX / nPts - baseX;
          const cy = sumY / nPts - heroRootY;
          const cz = sumZ / nPts - baseZ;
          const cHoriz = Math.hypot(cx, cz);
          const cScale = cHoriz > 0.72 ? (0.72 / cHoriz) : 1.0;
          const liveOffX = cx * cScale;
          const liveOffZ = cz * cScale;
          const liveOffY = clamp(cy, 0.35, 1.95);
          offX = offX * 0.35 + liveOffX * 0.65;
          offZ = offZ * 0.35 + liveOffZ * 0.65;
          offY = offY * 0.35 + liveOffY * 0.65;
          let rSum = 0;
          for (let bi = 0; bi < nPts; bi++) {
            const dx = _b3ArcBuf[bi * 3] - baseX;
            const dy = _b3ArcBuf[bi * 3 + 1] - (heroRootY + offY);
            const dz = _b3ArcBuf[bi * 3 + 2] - baseZ;
            rSum += Math.hypot(dx, dy, dz);
          }
          const liveRad = clamp((rSum / nPts) * 0.96, 1.24, 2.05);
          effRadius = effRadius * 0.45 + liveRad * 0.55;
        }
      }
      out.offX = offX;
      out.offY = offY;
      out.offZ = offZ;
      out.radius = effRadius;
      return out;
    }

    function spawnCrescentSlash(x, y, z, yaw, roll, pitch, radius, color, spinDir, duration, widthMul, intensity, shellTier, followMeta) {
      const tune = (typeof window !== "undefined") ? window.__SLASH_VFX_TUNING__ : null;
      const durMul = ((tune && Number.isFinite(tune.durationMul) && tune.durationMul > 0.05) ? tune.durationMul : 1.0) * _studioState.durationMul;
      const baseSeed = 0.5 + Math.random() * 14.0;
      const baseRad = radius || 1.42;
      const baseInt = intensity || 1.25;
      const baseWidth = widthMul || 0.82;
      const baseDur = (duration || 0.24) * durMul;
      const tier = shellTier === 3 ? 3 : 2;
      const vfxTierNum = (followMeta && Number.isFinite(followMeta.tier)) ? followMeta.tier : (tier === 3 ? 3 : 2);
      const vfxTierFrac = (followMeta && Number.isFinite(followMeta.tierFrac)) ? followMeta.tierFrac : (tier === 3 ? 0.8 : 0.4);
      const wakeMul = (followMeta && Number.isFinite(followMeta.wakeMul)) ? followMeta.wakeMul : 0.44;
      const isSingleSword = !!(heroSys && heroSys.animState && heroSys.animState.twoHandSingleSword);
      const violetCol = color || PAL_DARK_VIOLET;
      // Primary shell (carries pinpoint rim embers & outer dark needles)
      const slot = pushCrescentShell(x, y, z, yaw, roll, pitch, baseRad, violetCol, spinDir, baseDur, baseWidth, isSingleSword ? baseInt * 1.12 : baseInt, baseSeed, tier, vfxTierFrac);
      if (followMeta && followMeta.stage > 0) {
        slot.followStage = followMeta.stage;
        slot.offX = followMeta.offX;
        slot.offY = followMeta.offY;
        slot.offZ = followMeta.offZ;
      }
      // 1 Hit = 1 Crisp Crescent (stacked slot2/slot3 echo shells removed for visual clarity)

      // Tier-scaled rim sparks flying tangentially off the bright crescent edge (capped 2-5)
      const sparkCount = vfxTierNum === 1 ? 2 : (vfxTierNum === 2 ? 3 : 5);
      for (let i = 0; i < sparkCount; i++) {
        const pt = allocParticle();
        const u = 0.18 + (i / Math.max(1, sparkCount - 1)) * 0.68 + (Math.random() - 0.5) * 0.08;
        const ang = (-0.72 + 1.44 * u) * Math.PI * slot.spinDir + slot.yaw;
        const rSp = slot.radius * (0.94 + Math.random() * 0.14);
        const dirSign = slot.spinDir;
        pt.active = true;
        pt.kind = 1;
        pt.age = 0;
        pt.maxLife = 0.18 + Math.random() * 0.14;
        pt.x = x + Math.sin(ang) * rSp;
        pt.y = y + (Math.random() - 0.45) * 0.42;
        pt.z = z + Math.cos(ang) * rSp;
        const spd = 3.2 + Math.random() * 4.4;
        pt.vx = Math.cos(ang) * dirSign * spd + (Math.random() - 0.5) * 1.1;
        pt.vy = (Math.random() - 0.35) * 2.4;
        pt.vz = -Math.sin(ang) * dirSign * spd + (Math.random() - 0.5) * 1.1;
        pt.drag = 4.6;
        pt.gravity = 0.8;
        pt.floorY = y - 0.85;
        pt.scale0 = (vfxTierNum === 1 ? 0.068 : 0.085) + Math.random() * 0.04;
        pt.scale1 = 0.015;
        const spCol = (vfxTierNum === 3)
          ? ((i % 2 === 0) ? PAL_STEEL_WHITE : PAL_SPARK_MONSOON_STEEL)
          : PAL_SPARK_MONSOON_STEEL;
        pt.r = spCol[0]; pt.g = spCol[1]; pt.b = spCol[2];
        pt.alpha = vfxTierNum === 1 ? 0.82 : 0.95;
      }
    }

    // Grounded Steel & Warm Ember + Moonlight Teal VFX Palettes
    const PAL_STEEL_SILVER = [0.88, 0.92, 0.97];
    const PAL_STEEL_WHITE  = [0.94, 0.97, 1.00];
    const PAL_STEEL_AMBER  = [0.95, 0.84, 0.66];
    const PAL_COPPER_EMBER = [0.96, 0.58, 0.24];
    const PAL_COPPER_GOLD  = [0.98, 0.72, 0.30];
    const PAL_CRIMSON_MAIN = [0.910, 0.231, 0.427];
    const PAL_GOLD_MAIN    = [0.961, 0.620, 0.043];
    const PAL_SPARK_MAIN   = [0.984, 0.753, 0.141];
    const PAL_SPARK_HEAVY  = [0.992, 0.816, 0.780];
    const PAL_SPARK_CRIT   = [0.980, 0.560, 0.240];
    const PAL_DUST_MAIN    = [0.680, 0.660, 0.640]; // monsoon damp earth-slate
    const PAL_DUST_ACCENT  = [0.560, 0.540, 0.520];
    const PAL_DASH_AZURE   = [0.490, 0.827, 0.988];
    const PAL_DASH_WHITE   = [1.000, 1.000, 1.000];
    // VFX Studio "inferno" palette (#240804 -> #dc2626 -> #fb923c -> #fbbf24, fireEdge #ff7426, ring #ffae42)
    const PAL_INFERNO_DARK    = [0.141, 0.031, 0.016];
    const PAL_INFERNO_CRIMSON = [0.863, 0.149, 0.149];
    const PAL_INFERNO_ORANGE  = [1.000, 0.455, 0.149];
    const PAL_INFERNO_EMBER   = [0.984, 0.573, 0.235];
    const PAL_INFERNO_CORE    = [0.984, 0.749, 0.141];
    const PAL_INFERNO_RING    = [1.000, 0.682, 0.259];

    const fb3d = (typeof window.createFireball3DRenderer === "function")
      ? window.createFireball3DRenderer(device, format, globalBGL, engine.gpu.sampleCount)
      : null;

    // Zero-alloc Inferno Fireball Projectile Pool (Stage 13: Art [X])
    const MAX_FIREBALLS = 6;
    const fireballs = [];
    for (let i = 0; i < MAX_FIREBALLS; i++) {
      fireballs.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, life: 0, maxLife: 1.35, scale: 1.25, trailTimer: 0 });
    }
    let fbChargeTimer = 0.0;
    let fbChargeRingFired = false;

    function allocFireball() {
      for (let i = 0; i < MAX_FIREBALLS; i++) {
        if (!fireballs[i].active) return fireballs[i];
      }
      return fireballs[0];
    }

    function spawnFireball(x, y, z, yaw) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const fb = allocFireball();
      fb.active = true;
      fb.x = x; fb.y = y; fb.z = z;
      fb.yaw = yaw;
      fb.vx = fx * 26.0;
      fb.vy = 0.0;
      fb.vz = fz * 26.0;
      fb.life = 1.35;
      fb.maxLife = 1.35;
      fb.scale = 1.25;
      fb.trailTimer = 0.0;
      // Muzzle burst flash + ground ring + push dust
      const flash = allocParticle();
      flash.active = true; flash.kind = 4.0; flash.age = 0; flash.maxLife = 0.22;
      flash.x = x; flash.y = y; flash.z = z;
      flash.vx = 0; flash.vy = 0; flash.vz = 0;
      flash.dx = 1; flash.dy = 0; flash.dz = 1;
      flash.r = PAL_INFERNO_CORE[0]; flash.g = PAL_INFERNO_CORE[1]; flash.b = PAL_INFERNO_CORE[2];
      flash.scale0 = 0.9; flash.scale1 = 3.2; flash.alpha = 0.85; flash.drag = 0; flash.gravity = 0; flash.floorY = y - 1.0;
      const gy = (typeof window.getWalkableSurfaceY === "function") ? window.getWalkableSurfaceY(x, z, 0) : (y - 1.06);
      spawnGroundShockwaveRing(x, gy, z, 0.9, 3.8, 0.36, PAL_INFERNO_RING);
      spawnRadialDust(x - fx * 0.25, gy, z - fz * 0.25, 8, 0.28, 3.2, 0.34, 0.95, 0.52, PAL_INFERNO_DARK);
      if (engine.audio && typeof engine.audio.playShockwave === "function") engine.audio.playShockwave();
    }

    function detonateFireball(fb, monsters) {
      const fx = Math.sin(fb.yaw), fz = Math.cos(fb.yaw);
      const gy = (typeof window.getWalkableSurfaceY === "function") ? window.getWalkableSurfaceY(fb.x, fb.z, 0) : (fb.y - 1.0);
      // 1) AOE damage (3.4m radius)
      if (monsters && monsters.length > 0) {
        const AOE_R = 3.4;
        for (let i = 0; i < monsters.length; i++) {
          const m = monsters[i];
          if (!m || m.dead) continue;
          const dx = m.x - fb.x, dz = m.z - fb.z;
          const rr = AOE_R + (m.radius || 0.55);
          if (dx * dx + dz * dz > rr * rr) continue;
          const d = Math.hypot(dx, dz) || 1.0;
          const dirX = dx / d, dirZ = dz / d;
          const dmg = Math.round(68 + Math.random() * 18);
          if (m.isDummy) {
            m.hp = m.maxHp;
            m.dummyTotalDmg = (m.dummyTotalDmg || 0) + dmg;
            m.dummyLastDmg = dmg;
            m.dummyHitCount = (m.dummyHitCount || 0) + 1;
          } else {
            m.hp = Math.max(0, m.hp - dmg);
            m.knockVx = (m.knockVx || 0) + dirX * 9.5;
            m.knockVz = (m.knockVz || 0) + dirZ * 9.5;
            m.airVy = Math.max(m.airVy || 0, 3.6);
            m.airH = Math.max(m.airH || 0, 0.08);
          }
          m.hitFlash = 1.0;
          m.hitSquash = 1.08;
          m.poise = Math.max(0, (m.poise !== undefined ? m.poise : 40) - 85);
          if (m.poise <= 0) {
            m.poise = m.maxPoise || 40;
            m.staggerTimer = 0.65;
            if (engine.audio && typeof engine.audio.playPoiseBreak === "function") engine.audio.playPoiseBreak();
          }
          comboHits++;
          comboHitTimer = 3.2;
          if (!m.isDummy && m.hp <= 0) {
            m.hp = 0; m.dead = true; m.respawnTimer = 6.0; killCount++;
            if (engine.worldSystems && engine.worldSystems.deathGibs) {
              engine.worldSystems.deathGibs.spawnMonsterDeath(m, fx, fz);
            }
          }
        }
      }
      // 2) VFX Studio "inferno" detonation stack
      spawnGroundShockwaveRing(fb.x, gy, fb.z, 1.2, 6.2, 0.50, PAL_INFERNO_RING);
      spawnGroundShockwaveRing(fb.x, gy + 0.04, fb.z, 0.8, 4.6, 0.36, PAL_INFERNO_CRIMSON);
      const flash = allocParticle();
      flash.active = true; flash.kind = 4.0; flash.age = 0; flash.maxLife = 0.28;
      flash.x = fb.x; flash.y = fb.y; flash.z = fb.z;
      flash.vx = 0; flash.vy = 0; flash.vz = 0;
      flash.dx = 1; flash.dy = 0; flash.dz = 1;
      flash.r = PAL_INFERNO_CORE[0]; flash.g = PAL_INFERNO_CORE[1]; flash.b = PAL_INFERNO_CORE[2];
      flash.scale0 = 1.2; flash.scale1 = 5.4; flash.alpha = 0.95; flash.drag = 0; flash.gravity = 0; flash.floorY = gy;
      const orb = allocParticle();
      orb.active = true; orb.kind = 10.0; orb.age = 0; orb.maxLife = 0.42;
      orb.x = fb.x; orb.y = fb.y + 0.06; orb.z = fb.z;
      orb.vx = 0; orb.vy = 0.45; orb.vz = 0;
      orb.dx = 0; orb.dy = 1; orb.dz = 1.04;
      orb.r = 0.85; orb.g = 0.25; orb.b = 0.0;
      orb.scale0 = 0.95; orb.scale1 = 3.15; orb.alpha = 0.96; orb.drag = 2.0; orb.gravity = 0; orb.floorY = gy;
      for (let ei = 0; ei < 18; ei++) {
        const pt = allocParticle();
        const az = (ei / 18) * TAU + (Math.random() - 0.5) * 0.35;
        const spd = 2.8 + Math.random() * 5.2;
        pt.active = true; pt.kind = 1.0; pt.age = 0; pt.maxLife = 0.34 + Math.random() * 0.24;
        pt.x = fb.x; pt.y = fb.y; pt.z = fb.z;
        pt.vx = Math.cos(az) * spd; pt.vy = 2.4 + Math.random() * 4.2; pt.vz = Math.sin(az) * spd;
        pt.floorY = gy + 0.04; pt.drag = 2.2; pt.gravity = 6.5;
        pt.scale0 = 0.28 + Math.random() * 0.18; pt.scale1 = 0.04;
        pt.dx = Math.cos(az); pt.dy = Math.sin(az); pt.dz = 2.2;
        const c = (ei % 2 === 0) ? PAL_INFERNO_EMBER : PAL_INFERNO_CORE;
        pt.r = c[0]; pt.g = c[1]; pt.b = c[2]; pt.alpha = 0.95;
      }
      // 12 billowing crisp cel impact smoke clouds (kind = 12.0, alpha-blended)
      for (let si = 0; si < 12; si++) {
        const pt = allocParticle();
        const az = (si / 12) * TAU + (Math.random() - 0.5) * 0.42;
        const spd = 1.6 + Math.random() * 2.8;
        pt.active = true; pt.kind = 12.0; pt.age = 0; pt.maxLife = 0.68 + Math.random() * 0.37;
        pt.x = fb.x + Math.cos(az) * (0.18 + Math.random() * 0.28);
        pt.y = Math.max(gy + 0.35, fb.y + (Math.random() - 0.35) * 0.65);
        pt.z = fb.z + Math.sin(az) * (0.18 + Math.random() * 0.28);
        pt.vx = Math.cos(az) * spd;
        pt.vy = 0.7 + Math.random() * 1.9;
        pt.vz = Math.sin(az) * spd;
        pt.floorY = gy + 0.20; pt.drag = 2.6; pt.gravity = -0.35;
        pt.scale0 = 0.42 + Math.random() * 0.30;
        pt.scale1 = 1.55 + Math.random() * 0.80;
        pt.dx = si * 1.37 + Math.random() * 4.5;
        pt.dy = 0.0; pt.dz = 0.0;
        pt.r = 0.28; pt.g = 0.24; pt.b = 0.27;
        pt.alpha = 0.96;
      }
      spawnRadialDust(fb.x, gy, fb.z, 8, 0.45, 4.0, 0.55, 1.85, 0.58, PAL_INFERNO_DARK);
      triggerImpactFx(3, 0.055);
      if (engine.audio && typeof engine.audio.playShockwave === "function") engine.audio.playShockwave();
    }

    // Preallocated zero-GC particle pool
    const POOL_SIZE = MAX_ADDITIVE + MAX_ALPHA;
    const pool = new Array(POOL_SIZE);
    for (let i = 0; i < POOL_SIZE; i++) {
      pool[i] = {
        active: false,
        kind: 0, // 0 = slash, 1 = spark, 2 = dust
        age: 0,
        maxLife: 0.3,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        floorY: 0,
        drag: 0,
        gravity: 0,
        scale0: 1,
        scale1: 1,
        dx: 0, dy: 0, dz: 0,
        spinYaw: 0,
        r: 1, g: 1, b: 1,
        alpha: 1,
      };
    }
    let poolCursor = 0;

    function allocParticle() {
      for (let n = 0; n < POOL_SIZE; n++) {
        const idx = (poolCursor + n) % POOL_SIZE;
        if (!pool[idx].active) {
          poolCursor = (idx + 1) % POOL_SIZE;
          return pool[idx];
        }
      }
      const p = pool[poolCursor];
      poolCursor = (poolCursor + 1) % POOL_SIZE;
      return p;
    }

    function easeOutCubic(t) {
      const inv = 1.0 - t;
      return 1.0 - inv * inv * inv;
    }

    function easeOutExpo(t) {
      return t >= 1.0 ? 1.0 : (t <= 0.0 ? 0.0 : 1.0 - Math.pow(2.0, -10.0 * t));
    }

    // Stylized Slash Arcs, Ground Shockwave Rings (kind=6), & Piercing Thrust Cones (kind=7)
    const OUTER_SLASH_ARC_ENABLED = false;
    function spawnSlashArc(x, y, z, yaw, stage, customCol, customRoll, customPitch, customScale) {
      if (!OUTER_SLASH_ARC_ENABLED) return;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const _mvFin = (window.ATTACK_MOVES && window.ATTACK_MOVES[stage]) ? window.ATTACK_MOVES[stage] : null;
      const isFinisher = !!(_mvFin && _mvFin.heavyImpact);
      const pt = allocParticle();
      pt.active = true;
      pt.kind = 0;
      pt.age = 0;
      pt.x = x + fx * 0.28;
      pt.y = y + (isFinisher ? 0.96 : 0.86);
      pt.z = z + fz * 0.28;
      pt.vx = fx * 0.45;
      pt.vy = 0;
      pt.vz = fz * 0.45;
      pt.floorY = y;
      pt.drag = 4.0;
      pt.gravity = 0;

      if (customCol) {
        const baseSc = Math.max(4.10, (customScale || 3.85) * 1.24);
        pt.maxLife = 0.34;
        pt.scale0 = baseSc;
        pt.scale1 = baseSc * 1.14;
        pt.dx = yaw;
        pt.dy = customRoll !== undefined ? customRoll : 0.42;
        pt.dz = customPitch !== undefined ? customPitch : 0.0;
        pt.spinYaw = (customRoll !== undefined && Math.abs(customRoll) > 1.2) ? 0.0 : 4.2;
        pt.r = customCol[0]; pt.g = customCol[1]; pt.b = customCol[2];
        pt.alpha = 0.94;
      } else if (stage === 1 || stage === 6) {
        pt.maxLife = 0.24;
        pt.scale0 = 3.10;
        pt.scale1 = 3.85;
        pt.dx = yaw - 0.35;
        pt.dy = 0.62;
        pt.dz = 0.08;
        pt.spinYaw = 4.4;
        pt.r = PAL_STEEL_SILVER[0]; pt.g = PAL_STEEL_SILVER[1]; pt.b = PAL_STEEL_SILVER[2];
        pt.alpha = 0.78;
      } else if (stage === 2) {
        pt.maxLife = 0.26;
        pt.scale0 = 3.28;
        pt.scale1 = 4.05;
        pt.dx = yaw + 0.35;
        pt.dy = -0.35;
        pt.dz = -0.06;
        pt.spinYaw = -4.4;
        pt.r = PAL_STEEL_SILVER[0]; pt.g = PAL_STEEL_SILVER[1]; pt.b = PAL_STEEL_SILVER[2];
        pt.alpha = 0.78;
      } else {
        pt.maxLife = 0.28;
        pt.scale0 = 4.10;
        pt.scale1 = 5.10;
        pt.dx = yaw;
        pt.dy = Math.PI * 0.5;
        pt.dz = 0.0;
        pt.spinYaw = 0.0;
        pt.r = PAL_COPPER_EMBER[0]; pt.g = PAL_COPPER_EMBER[1]; pt.b = PAL_COPPER_EMBER[2];
        pt.alpha = 0.86;
      }
    }

    function triggerImpactFx(tier, durationSec) {
      if (typeof window !== "undefined" && window.__TORAM_IMPACT_FX__ && typeof window.__TORAM_IMPACT_FX__.triggerImpact === "function") {
        window.__TORAM_IMPACT_FX__.triggerImpact(tier, durationSec);
      }
    }

    function spawnMonsoonEclipseGroundShockwave(x, y, z, outerScale, innerScale, dustCount) {
      // Outer crisp silver-white shockwave rings
      spawnGroundShockwaveRing(x, y, z, 1.5, outerScale, 0.50, PAL_STEEL_SILVER);
      spawnGroundShockwaveRing(x, y + 0.02, z, 1.2, outerScale * 0.90, 0.42, PAL_STEEL_WHITE);
      // Inner luminous white-silver rings
      spawnGroundShockwaveRing(x, y + 0.04, z, 0.85, innerScale, 0.34, PAL_STEEL_SILVER);
      spawnGroundShockwaveRing(x, y + 0.06, z, 0.55, innerScale * 0.72, 0.26, PAL_STEEL_WHITE);
      // Soft monsoon dust puff ring
      spawnRadialDust(x, y, z, dustCount || 12, 0.32, 3.0, 0.44, 1.32, 0.58, PAL_DUST_MAIN);
      if (engine.audio && typeof engine.audio.playShockwave === "function") engine.audio.playShockwave();
    }

    function spawnGroundShockwaveRing(x, y, z, scale0, scale1, maxLife, rgb) {
      const pt = allocParticle();
      pt.active = true;
      pt.kind = 6.0;
      pt.age = 0;
      pt.maxLife = maxLife || 0.42;
      pt.x = x;
      pt.y = y + 0.14;
      pt.z = z;
      pt.vx = 0; pt.vy = 0; pt.vz = 0;
      pt.floorY = y;
      pt.drag = 0; pt.gravity = 0;
      pt.scale0 = scale0 || 1.6;
      pt.scale1 = scale1 || 5.4;
      pt.dx = Math.random() * TAU; // yaw seed
      pt.dy = 0.0; // flat horizontal XZ quad
      pt.dz = 0.0;
      pt.spinYaw = 0.0;
      const c = rgb || PAL_COPPER_EMBER;
      pt.r = c[0]; pt.g = c[1]; pt.b = c[2];
      pt.alpha = 1.0;
    }

    function spawnPiercingThrustCone(x, y, z, yaw, scale0, scale1, rgb) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const c = rgb || PAL_STEEL_WHITE;
      // Crossed horizontal + vertical world-space quads so the lance cone reads volumetrically from every camera pitch
      for (let q = 0; q < 2; q++) {
        const pt = allocParticle();
        pt.active = true;
        pt.kind = 7.0;
        pt.age = 0;
        pt.maxLife = 0.24;
        pt.x = x + fx * 1.65;
        pt.y = y + 0.90;
        pt.z = z + fz * 1.65;
        pt.vx = fx * 5.2;
        pt.vy = 0.0;
        pt.vz = fz * 5.2;
        pt.floorY = y;
        pt.drag = 4.5;
        pt.gravity = 0;
        pt.scale0 = scale0 || 2.6;
        pt.scale1 = scale1 || 4.1;
        pt.dx = yaw;
        pt.dy = q === 0 ? 0.0 : (Math.PI * 0.5);
        pt.dz = 0.0;
        pt.spinYaw = 0.0;
        pt.r = c[0]; pt.g = c[1]; pt.b = c[2];
        pt.alpha = q === 0 ? 0.92 : 0.72;
      }
    }

    let _sliceSeq = 0;
    function spawnHitSliceCuts(x, y, z, stage, isHeavy, hitIdx) {
      const mtp = getMonsoonTierProfile(stage);
      const deg = Math.PI / 180.0;
      const randDiagAng = (signHint) => {
        const sgn = signHint ? (signHint >= 0 ? 1.0 : -1.0) : (Math.random() < 0.5 ? 1.0 : -1.0);
        return sgn * (24.0 + Math.random() * 42.0) * deg; // strictly diagonal 24°..66°
      };
      const emitCut = (cx, cy, cz, ang, scale, stretch, dur) => {
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        // Anime Lineart + ink scratches + cel shadow fill (alpha-blended kind = 9.0)
        const sc = allocParticle();
        sc.active = true; sc.kind = 9.0; sc.age = 0; sc.maxLife = dur * 1.12;
        sc.x = cx; sc.y = cy; sc.z = cz;
        sc.vx = 0; sc.vy = 0; sc.vz = 0; sc.drag = 0; sc.gravity = 0; sc.floorY = -10;
        sc.scale0 = scale * 0.84; sc.scale1 = scale * 1.04;
        sc.dx = dx; sc.dy = dy; sc.dz = stretch; sc.spinYaw = 0;
        sc.r = 0.025; sc.g = 0.028; sc.b = 0.038; sc.alpha = 0.96;
        // Luminous core + silk streaks + 4-point center star + micro-glints (kind = 8.0)
        const fl = allocParticle();
        fl.active = true; fl.kind = 8.0; fl.age = 0; fl.maxLife = dur;
        fl.x = cx; fl.y = cy; fl.z = cz;
        fl.vx = 0; fl.vy = 0; fl.vz = 0; fl.drag = 0; fl.gravity = 0; fl.floorY = -10;
        fl.scale0 = scale * 0.80; fl.scale1 = scale * 1.00;
        fl.dx = dx; fl.dy = dy; fl.dz = stretch; fl.spinYaw = 0;
        fl.r = PAL_STEEL_WHITE[0]; fl.g = PAL_STEEL_WHITE[1]; fl.b = PAL_STEEL_WHITE[2]; fl.alpha = 0.96;
      };
      const baseSign = ((_sliceSeq++) % 2 === 0) ? 1.0 : -1.0;
      const jX = (Math.random() - 0.5) * 0.16;
      const jY = (Math.random() - 0.5) * 0.18;
      if (mtp.tier === 3 || isHeavy) {
        // 3 dramatic random diagonal slices (hero + opposing + steep accent)
        emitCut(x + jX,       y + jY,       z, randDiagAng(baseSign),  0.76, 3.8, 0.30);
        emitCut(x - jX * 0.8, y + jY * 0.5, z, randDiagAng(-baseSign), 0.68, 3.5, 0.32);
        emitCut(x + jX * 0.3, y - jY * 0.7, z, baseSign * (54.0 + Math.random() * 12.0) * deg, 0.60, 4.0, 0.26);
      } else if (mtp.tier === 2 || stage === 3) {
        // 2 intersecting random opposing diagonal slices
        emitCut(x + jX * 0.6, y + jY * 0.5, z, randDiagAng(baseSign),  0.66, 3.6, 0.26);
        emitCut(x - jX * 0.6, y - jY * 0.5, z, randDiagAng(-baseSign), 0.60, 3.4, 0.28);
      } else {
        // 1 crisp random diagonal slice + 1 slim echo sliver
        const ang = randDiagAng(0);
        const echoOff = (Math.random() < 0.5 ? 1.0 : -1.0) * 8.0 * deg;
        emitCut(x + jX,        y + jY,        z, ang,           0.60, 3.5, 0.24);
        emitCut(x + jX + 0.09, y + jY - 0.08, z, ang + echoOff, 0.38, 3.2, 0.27);
      }
    }

    function spawnHitSparks(x, y, z, floorY, count, isKill, stage) {
      const mtp = getMonsoonTierProfile(stage);
      const isHeavy = !!(isKill || mtp.tier === 3);
      for (let i = 0; i < count; i++) {
        const pt = allocParticle();
        const az = (i / count) * TAU + (Math.random() - 0.5) * 0.55;
        const elev = (Math.random() - 0.15) * 1.25;
        const spd = (isKill ? 4.8 : 4.2) + Math.random() * (isKill ? 5.2 : 4.5);
        const ca = Math.cos(az), sa = Math.sin(az);
        const ce = Math.cos(elev), se = Math.sin(elev);

        pt.active = true;
        pt.kind = 1;
        pt.age = 0;
        pt.maxLife = (isKill ? 0.28 : 0.22) + Math.random() * 0.08;
        pt.x = x + (Math.random() - 0.5) * 0.20;
        pt.y = y + (Math.random() - 0.5) * 0.22;
        pt.z = z + (Math.random() - 0.5) * 0.20;
        pt.vx = ca * ce * spd;
        pt.vy = Math.max(1.6, se * spd + 1.8);
        pt.vz = sa * ce * spd;
        pt.floorY = floorY + 0.03;
        pt.drag = 2.8;
        pt.gravity = 14.2;
        pt.scale0 = (isHeavy ? 0.42 : (mtp.tier === 2 ? 0.32 : 0.24)) + Math.random() * 0.14;
        pt.scale1 = 0.05;

        const screenAng = Math.random() * TAU;
        pt.dx = Math.cos(screenAng);
        pt.dy = Math.sin(screenAng);
        pt.dz = 1.8 + Math.random() * 1.6;
        pt.spinYaw = 0;

        if (isKill || mtp.tier === 3) {
          const c = (i % 2 === 0) ? PAL_SPARK_MONSOON_CRIMSON : PAL_SPARK_MONSOON_AMBER;
          pt.r = c[0]; pt.g = c[1]; pt.b = c[2];
        } else if (mtp.tier === 2) {
          const c = (i % 2 === 0) ? PAL_SPARK_MONSOON_AMBER : PAL_VIOLET_SOFT;
          pt.r = c[0]; pt.g = c[1]; pt.b = c[2];
        } else {
          const c = (i % 3 === 0) ? PAL_SPARK_MONSOON_AMBER : PAL_SPARK_MONSOON_STEEL;
          pt.r = c[0]; pt.g = c[1]; pt.b = c[2];
        }
        pt.alpha = isHeavy ? 0.90 : 0.80;
      }
    }

    let prevPerfectDodgeFlash = 0.0;
    function spawnPerfectDodgeSparks(x, y, z, floorY) {
      const count = 14;
      for (let i = 0; i < count; i++) {
        const pt = allocParticle();
        const az = (i / count) * TAU + (Math.random() - 0.5) * 0.25;
        const elev = (Math.random() - 0.1) * 0.65;
        const spd = 4.6 + Math.random() * 3.4;
        const ca = Math.cos(az), sa = Math.sin(az);
        const ce = Math.cos(elev), se = Math.sin(elev);
        pt.active = true;
        pt.kind = 1;
        pt.age = 0;
        pt.maxLife = 0.24 + Math.random() * 0.08;
        pt.x = x + ca * 0.28;
        pt.y = y + 0.85 + (Math.random() - 0.5) * 0.35;
        pt.z = z + sa * 0.28;
        pt.vx = ca * ce * spd;
        pt.vy = Math.max(0.8, se * spd + 1.2);
        pt.vz = sa * ce * spd;
        pt.floorY = floorY + 0.03;
        pt.drag = 3.2;
        pt.gravity = 9.5;
        pt.scale0 = 0.30 + Math.random() * 0.14;
        pt.scale1 = 0.04;
        const screenAng = Math.random() * TAU;
        pt.dx = Math.cos(screenAng);
        pt.dy = Math.sin(screenAng);
        pt.dz = 1.9 + Math.random() * 1.4;
        pt.spinYaw = 0;
        const isCore = (i % 2 === 0);
        pt.r = isCore ? 0.90 : 0.55;
        pt.g = isCore ? 0.98 : 0.91;
        pt.b = 1.00;
        pt.alpha = 0.90;
      }
    }

    function spawnDustPuff(x, y, z, vx, vy, vz, scale0, scale1, maxLife, alpha, rgb) {
      const pt = allocParticle();
      pt.active = true;
      pt.kind = 2;
      pt.age = 0;
      pt.maxLife = maxLife;
      pt.x = x;
      pt.y = y;
      pt.z = z;
      pt.vx = vx;
      pt.vy = vy;
      pt.vz = vz;
      pt.floorY = y;
      pt.drag = 2.8;
      pt.gravity = -0.35;
      pt.scale0 = scale0;
      pt.scale1 = scale1;
      const rot = Math.random() * TAU;
      pt.dx = Math.cos(rot);
      pt.dy = Math.sin(rot);
      pt.dz = 1.0;
      pt.spinYaw = 0;
      const c = rgb || PAL_DUST_MAIN;
      pt.r = c[0];
      pt.g = c[1];
      pt.b = c[2];
      pt.alpha = alpha;
    }

    function spawnRadialDust(x, y, z, count, radius, speed, scale0, scale1, alpha, rgb) {
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * TAU + (Math.random() - 0.5) * 0.55;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const spd = speed * (0.7 + Math.random() * 0.6);
        const c = rgb || (i % 2 === 0 ? PAL_DUST_MAIN : PAL_DUST_ACCENT);
        spawnDustPuff(
          x + ca * radius,
          y + 0.08 + Math.random() * 0.04,
          z + sa * radius,
          ca * spd,
          0.48 + Math.random() * 0.45,
          sa * spd,
          scale0 * (0.85 + Math.random() * 0.3),
          scale1 * (0.85 + Math.random() * 0.3),
          0.36 + Math.random() * 0.12,
          alpha,
          c
        );
      }
    }

    // Combat & locomotion tracking state (multi-hit bitmask synced to p.attackMoveSeq)
    let prevAttackStage = 0;
    let prevAttackTimer = 0;
    let prevMoveSeq = -1;
    let firedHitMask = 0;
    let slashFiredMask = 0;
    // Live crescent hitbox records indexed by beat/hitIdx: { offX, offZ, radius, stage, moveSeq }
    const _liveSlashArcs = [];
    const _b3ArcBuf = new Float32Array(9 * 3);
    const _b3Meta = {};

    // ---- HITBOX DEBUG OVERLAY (Default ON; toggle with key [B] or window.__HITBOX_DEBUG__) ----
    if (typeof window !== "undefined" && typeof window.__HITBOX_DEBUG__ === "undefined") {
      window.__HITBOX_DEBUG__ = true;
    }
    const _hbLastArc = { valid: false, cx: 0, cz: 0, y: 0, rFwd: 0, rSide: 0, fwdX: 0, fwdZ: 1, age: 99, stage: 0 };
    const _hbSnapR = { valid: false, b0x: 0, b0y: 0, b0z: 0, b1x: 0, b1y: 0, b1z: 0, hit: false, age: 99 };
    const _hbSnapL = { valid: false, b0x: 0, b0y: 0, b0z: 0, b1x: 0, b1y: 0, b1z: 0, hit: false, age: 99 };
    const _hbLastMsg = { text: "HITBOX READY - swing near a dummy", kind: "idle", age: 0 };
    function _setHbMsg(text, kind) {
      _hbLastMsg.text = text;
      _hbLastMsg.kind = kind;
      _hbLastMsg.age = 0;
    }
    if (typeof window !== "undefined" && !window.__hbDebugKeyBound) {
      window.__hbDebugKeyBound = true;
      window.addEventListener("keydown", (ev) => {
        if (ev.code === "KeyB" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
          const tag = ev.target && ev.target.tagName;
          if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
          window.__HITBOX_DEBUG__ = !window.__HITBOX_DEBUG__;
        }
      });
    }
    let chargeVfxTimer = 0.0;
    let prevChargeTier = 0;
    const PAL_MOON_TEAL = PAL_VIOLET_DEEP;
    const PAL_MOON_CYAN = PAL_VIOLET_MAIN;
    const PAL_MOON_CORE = PAL_VIOLET_CORE;
    let moonChargeTimer = 0.0;
    const MAX_MOON_WAVES = 6;
    const moonWaves = [];
    for (let i = 0; i < MAX_MOON_WAVES; i++) {
      moonWaves.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, life: 0, maxLife: 0.95, scale: 4.6, hitMask: 0, isCore: false });
    }
    function allocMoonWave() {
      for (let i = 0; i < MAX_MOON_WAVES; i++) {
        if (!moonWaves[i].active) return moonWaves[i];
      }
      return null;
    }
    function spawnMoonWave(x, y, z, yaw) {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const main = allocMoonWave();
      if (main) {
        main.active = true; main.x = x; main.y = y; main.z = z; main.yaw = yaw;
        main.vx = fx * 21.0; main.vz = fz * 21.0;
        main.life = 0.95; main.maxLife = 0.95; main.scale = 4.6;
        _waveEpochGen = (_waveEpochGen + 1) & 0xFFFF; if (_waveEpochGen === 0) { _waveHitEpoch.fill(0); _waveEpochGen = 1; }
        main.hitMask = _waveEpochGen; main.isCore = false;
      }
      const core = allocMoonWave();
      if (core) {
        core.active = true; core.x = x + fx * 0.35; core.y = y + 0.04; core.z = z + fz * 0.35; core.yaw = yaw;
        core.vx = fx * 22.8; core.vz = fz * 22.8;
        core.life = 0.72; core.maxLife = 0.72; core.scale = 3.6;
        core.hitMask = 0; core.isCore = true;
      }
    }
    let prevGrounded = true;
    let prevLandTimer = 0;
    let prevDashTimer = 0;
    let runDustTimer = 0;
    let footSide = 1;
    let comboHits = 0;
    let comboHitTimer = 0;

    let addCount = 0;
    let alphaCount = 0;
    let activeVfxCount = 0;
    let killCount = 0;

    if (typeof window !== "undefined") {
      window.__TORAM_VFX_DEBUG__ = {
        getTierProfile: (stage, hand) => getMonsoonTierProfile(stage, hand),
        getActiveCounts: () => ({ addCount, alphaCount, crescentAddCount }),
      };
    }

    // Zero-alloc Swept Dual-Blade Hit Detection (Elucidator R + Dark Repulser L) + 1024-mob Wave Epoch Dedupe
    const _prevBaseR = new Float32Array(3);
    const _prevTipR  = new Float32Array(3);
    const _prevBaseL = new Float32Array(3);
    const _prevTipL  = new Float32Array(3);
    const _waveHitEpoch = new Uint16Array(1024);
    let _waveEpochGen = 1;
    let _hasPrevBladeR = false;
    let _hasPrevBladeL = false;
    function closestDistSqSegPoint(px, py, pz, ax, ay, az, bx, by, bz) {
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const ab2 = abx * abx + aby * aby + abz * abz;
      let t = 0.0;
      if (ab2 > 1e-6) {
        t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / ab2;
        if (t < 0.0) t = 0.0;
        else if (t > 1.0) t = 1.0;
      }
      const dx = px - (ax + abx * t);
      const dy = py - (ay + aby * t);
      const dz = pz - (az + abz * t);
      return dx * dx + dy * dy + dz * dz;
    }

    function dispatchMoveHit(p, moveDef, hit, hitIdx, ctx, swBaseR, swTipR, swBaseL, swTipL) {
      const stage = p.attackStage;
      const isHeavy = !!moveDef.heavyImpact || hit.vfxKind === "whirlwind_fin";
      const yaw = p.targetYaw !== undefined ? p.targetYaw : p.facingYaw;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const tier = 0; // Charge disabled on Dual Swords v2 (Stage 9 is Jet-Step Cross)
      const chargeMult = tier === 2 ? 1.75 : (tier === 1 ? 1.35 : 1.0);
      const impactX = p.x + fwdX * 1.45;
      const impactZ = p.z + fwdZ * 1.45;
      const impactY = (typeof window.getWalkableSurfaceY === "function")
        ? window.getWalkableSurfaceY(impactX, impactZ, 0)
        : p.worldY;

      // 1) Move-specific companion visual effects (Dark Purple / Obsidian / Soft Lavender; crescents fire at windupEnd via slashFiredMask)
      const isFinalHit = !!(moveDef && Array.isArray(moveDef.hits) && hitIdx === moveDef.hits.length - 1);
      const hasActiveCrescent = slashFiredMask !== 0;
      let eclipseShockwaveSpawned = false;
      if ((stage === 9 && isFinalHit) || stage === 10 || (stage === 12 && isFinalHit)) {
        triggerImpactFx(3, 0.060);
      } else if (stage === 8 && (isHeavy || isFinalHit)) {
        triggerImpactFx(2, 0.045);
      }

      if (hit.vfxKind === "fireball") {
        const hL = heroSys && heroSys.rig && heroSys.rig.handLWorld;
        spawnFireball(
          hL ? (hL[0] + fwdX * 0.08) : (p.x + fwdX * 0.78 + fwdZ * 0.20),
          hL ? hL[1] : (p.worldY + 1.08),
          hL ? (hL[2] + fwdZ * 0.08) : (p.z + fwdZ * 0.78 - fwdX * 0.20),
          yaw
        );
        return;
      }
      if (hit.vfxKind === "moonlight") {
        const fx = p.x + fwdX * 1.35;
        const fz = p.z + fwdZ * 1.35;
        const fy = p.worldY + 1.00;
        for (let f = 0; f < 3; f++) {
          const slot = allocParticle();
          if (!slot) break;
          slot.active = true; slot.kind = 4.0;
          slot.age = 0.0; slot.alpha = f === 0 ? 0.62 : (f === 1 ? 0.50 : 0.42);
          slot.x = fx; slot.y = fy; slot.z = fz;
          slot.vx = 0; slot.vy = 0; slot.vz = 0;
          slot.dx = f === 0 ? 1 : (f === 1 ? 0.707 : 0.383);
          slot.dy = f === 0 ? 0 : (f === 1 ? 0.707 : -0.924);
          slot.dz = 1;
          const c = f === 0 ? PAL_MOON_CORE : (f === 1 ? PAL_MOON_CYAN : PAL_MOON_TEAL);
          slot.r = c[0]; slot.g = c[1]; slot.b = c[2];
          slot.maxLife = f === 0 ? 0.16 : (f === 1 ? 0.24 : 0.28);
          slot.scale0 = f === 0 ? 0.85 : (f === 1 ? 1.15 : 1.45);
          slot.scale1 = f === 0 ? 2.80 : (f === 1 ? 3.55 : 4.20);
          slot.drag = 0; slot.gravity = 0; slot.floorY = p.worldY;
        }
        spawnMoonWave(fx, p.worldY + 0.95, fz, yaw);
        spawnRadialDust(fx, impactY, fz, 10, 0.24, 2.2, 0.38, 1.05, 0.62, null);
      } else if (hit.vfxKind === "slam" || hit.vfxKind === "charged_slam" || hit.vfxKind === "lions_claw") {
        const ringScale = (hit.vfxKind === "lions_claw" ? 6.4 : 5.4) * (0.9 + 0.22 * tier);
        if (stage === 10 || (stage === 9 && isFinalHit) || (stage === 12 && isFinalHit) || hit.vfxKind === "lions_claw") {
          spawnMonsoonEclipseGroundShockwave(impactX, impactY, impactZ, ringScale, ringScale * 0.68, hit.dustCount || 14);
          eclipseShockwaveSpawned = true;
          if (!hasActiveCrescent && (hit.vfxKind === "lions_claw" || tier === 2)) {
            spawnSlashArc(p.x + fwdX * 0.35, p.worldY + 0.16, p.z + fwdZ * 0.35, yaw, stage, PAL_ELUCIDATOR, 1.32, -0.18, 4.45);
            spawnSlashArc(p.x + fwdX * 0.35, p.worldY + 0.16, p.z + fwdZ * 0.35, yaw, stage, PAL_REPULSER, -1.32, -0.18, 4.45);
          }
        } else {
          spawnGroundShockwaveRing(impactX, impactY, impactZ, 1.4, ringScale, 0.46, tier === 2 ? PAL_VIOLET_SOFT : PAL_VIOLET_MAIN);
          if (tier === 2) {
            spawnGroundShockwaveRing(impactX, impactY + 0.03, impactZ, 0.8, ringScale * 0.72, 0.32, PAL_VIOLET_CORE);
            if (!hasActiveCrescent) {
              spawnSlashArc(p.x + fwdX * 0.35, p.worldY + 0.16, p.z + fwdZ * 0.35, yaw, stage, PAL_ELUCIDATOR, 1.32, -0.18, 4.45);
              spawnSlashArc(p.x + fwdX * 0.35, p.worldY + 0.16, p.z + fwdZ * 0.35, yaw, stage, PAL_REPULSER, -1.32, -0.18, 4.45);
            }
          }
          spawnRadialDust(impactX, impactY, impactZ, hit.dustCount || 14, 0.32, 3.2, 0.44, 1.35, 0.66, null);
        }
      } else if (hit.vfxKind === "thrust") {
        const thrustScale = Math.max(2.40, (hit.range || 3.6) * 0.68);
        spawnPiercingThrustCone(p.x, p.worldY, p.z, yaw, 2.6, thrustScale + 0.6, PAL_VIOLET_SOFT);
        if (!hasActiveCrescent) {
          spawnSlashArc(p.x + fwdX * 0.45, p.worldY + 0.08, p.z + fwdZ * 0.45, yaw, stage, PAL_REPULSER, 0.14, 0.0, thrustScale);
        }
        spawnRadialDust(p.x - fwdX * 0.35, p.worldY, p.z - fwdZ * 0.35, hit.dustCount || 6, 0.18, 2.4, 0.32, 0.92, 0.56, null);
      } else if (hit.vfxKind === "skybreaker") {
        if (!hasActiveCrescent) {
          spawnSlashArc(p.x + fwdX * 0.4, p.worldY + 0.2, p.z + fwdZ * 0.4, yaw, stage, PAL_STEEL_AMBER, Math.PI * 0.5, -0.35, 4.3);
        }
        spawnRadialDust(impactX, impactY, impactZ, hit.dustCount || 10, 0.26, 2.6, 0.38, 1.10, 0.60, null);
      } else if (hit.vfxKind === "spin" || hit.vfxKind === "whirlwind" || hit.vfxKind === "whirlwind_fin") {
        const haloScale = Math.max(2.65, (hit.range || 3.8) * 0.76);
        const isFin = hit.vfxKind === "whirlwind_fin";
        const rightHaloCol = isFin ? PAL_VIOLET_SOFT : PAL_ELUCIDATOR;
        if (!hasActiveCrescent) {
          spawnSlashArc(p.x, p.worldY + 0.06, p.z, yaw + hitIdx * 0.9, stage, rightHaloCol, 0.10, 0.0, haloScale);
          spawnSlashArc(p.x, p.worldY + 0.14, p.z, yaw + Math.PI + hitIdx * 0.9, stage, PAL_REPULSER, -0.10, 0.0, haloScale * 0.96);
        }
        if (isFin) {
          spawnGroundShockwaveRing(p.x, p.worldY, p.z, 1.8, 5.4, 0.38, PAL_VIOLET_SOFT);
          spawnGroundShockwaveRing(p.x, p.worldY + 0.03, p.z, 1.1, 4.4, 0.28, PAL_VIOLET_MAIN);
        } else if (hit.vfxKind === "whirlwind") {
          spawnGroundShockwaveRing(p.x, p.worldY, p.z, 1.2, 4.0, 0.28, PAL_VIOLET_MAIN);
        }
        spawnRadialDust(p.x, p.worldY, p.z, hit.dustCount || 6, 1.35, 2.5, 0.36, 1.05, 0.50, null);
      } else {
        if (!hasActiveCrescent) {
          const arcScale = Math.max(2.35, (hit.range || 3.4) * 0.72);
          const altSign = (hitIdx % 2 === 0) ? 1.0 : -1.0;
          if (stage === 1) {
            spawnSlashArc(p.x, p.worldY + 0.08, p.z, yaw - 0.18, stage, PAL_ELUCIDATOR, 0.44, 0.06, arcScale);
          } else if (stage === 2) {
            spawnSlashArc(p.x, p.worldY + 0.06, p.z, yaw + 0.22, stage, PAL_REPULSER, 0.08, -0.04, arcScale);
          } else if (stage === 11) {
            spawnSlashArc(p.x + fwdX * 0.25, p.worldY + 0.16, p.z + fwdZ * 0.25, yaw, stage, PAL_ELUCIDATOR, 1.18, -0.22, arcScale * 0.96);
            spawnSlashArc(p.x + fwdX * 0.25, p.worldY + 0.16, p.z + fwdZ * 0.25, yaw, stage, PAL_REPULSER, -1.18, -0.22, arcScale * 0.96);
          } else {
            const rollA = (stage === 4 || stage === 9) ? 0.12 : 0.38 * altSign;
            const rollB = (stage === 4 || stage === 9) ? -0.14 : -0.36 * altSign;
            const colA = (hitIdx % 2 === 0) ? PAL_ELUCIDATOR : PAL_REPULSER;
            const colB = (hitIdx % 2 === 0) ? PAL_REPULSER : PAL_ELUCIDATOR;
            spawnSlashArc(p.x, p.worldY + 0.08, p.z, yaw - 0.22 * altSign, stage, colA, rollA, 0.04, arcScale);
            if (hitIdx > 0 || stage === 3 || stage === 6 || stage === 9) {
              spawnSlashArc(p.x, p.worldY + 0.14, p.z, yaw + 0.24 * altSign, stage, colB, rollB, -0.04, arcScale * 0.96);
            }
          }
        }
        if (hit.dustCount > 0) {
          spawnRadialDust(impactX, impactY, impactZ, hit.dustCount, 0.24, 2.1, 0.34, 0.95, 0.52, null);
        }
      }

      if (!eclipseShockwaveSpawned && (stage === 10 || (stage === 9 && isFinalHit))) {
        spawnMonsoonEclipseGroundShockwave(impactX, impactY, impactZ, 5.8, 3.9, 12);
      }

      // 2) Area Damage, Knockback, Vertical Air Launch & Hitstop
      const monsters = monstersSys && typeof monstersSys.getMonsters === "function"
        ? monstersSys.getMonsters()
        : null;
      if (!monsters || monsters.length === 0) return;

      // Drive hit range directly from the active rendered crescent (per hitIdx, falling back to beat 0 for single-sword multi-hit)
      const curMoveSeq = p.attackMoveSeq || 0;
      const arcByHit = _liveSlashArcs[hitIdx];
      const arcBeat0 = _liveSlashArcs[0];
      const liveArc = (arcByHit && arcByHit.stage === stage && arcByHit.moveSeq === curMoveSeq)
        ? arcByHit
        : ((arcBeat0 && arcBeat0.stage === stage && arcBeat0.moveSeq === curMoveSeq) ? arcBeat0 : null);
      const cxRef = liveArc ? (p.x + liveArc.offX) : p.x;
      const czRef = liveArc ? (p.z + liveArc.offZ) : p.z;
      const bladeLenMul = (heroSys && typeof heroSys.getModelProportions === "function")
        ? (heroSys.getModelProportions().bladeLength || 1.0)
        : 1.0;
      const range = liveArc ? (liveArc.radius * 0.96) : (Math.min(hit.range || 1.65, 1.85) * bladeLenMul);
      // Forward-elongated ellipse hitbox (spins stay 360° circular)
      const isWideSpin = hit.vfxKind === "spin" || hit.vfxKind === "whirlwind" || hit.vfxKind === "whirlwind_fin";
      // Narrow forward-pointing ellipse pushed ahead of the hero (back edge near heels, long forward reach)
      const ellFwdBias = isWideSpin ? 0.0 : 0.92;
      const ellCX = cxRef + fwdX * ellFwdBias;
      const ellCZ = czRef + fwdZ * ellFwdBias;
      const rFwd = isWideSpin ? range : (range * 1.18);
      const rSide = isWideSpin ? range : (range * 0.78);
      const dmgMin = hit.dmgMin || 26;
      const dmgSpan = hit.dmgSpan || 10;
      const minDot = hit.minDot !== undefined ? hit.minDot : 0.10;
      const knockForce = (hit.knock || 5.0) * (0.92 + 0.16 * tier);
      const isSingleSwordHit = !!(heroSys && heroSys.animState && heroSys.animState.twoHandSingleSword);
      let hitCount = 0;
      let _hbAnyDummyInLoop = false;
      let _hbClosestReason = "";
      let _hbClosestDist = Infinity;

      // Update frozen hit.u crescent & blade snapshots for Hitbox Debug
      if (liveArc) {
        _hbLastArc.valid = true;
        _hbLastArc.cx = ellCX;
        _hbLastArc.cz = ellCZ;
        _hbLastArc.y = p.worldY + 0.04;
        _hbLastArc.rFwd = rFwd;
        _hbLastArc.rSide = rSide;
        _hbLastArc.fwdX = fwdX;
        _hbLastArc.fwdZ = fwdZ;
        _hbLastArc.age = 0;
        _hbLastArc.stage = stage;
      }
      if (swBaseR && swTipR) {
        _hbSnapR.valid = true; _hbSnapR.hit = false; _hbSnapR.age = 0;
        _hbSnapR.b0x = swBaseR[0]; _hbSnapR.b0y = swBaseR[1]; _hbSnapR.b0z = swBaseR[2];
        _hbSnapR.b1x = swTipR[0];  _hbSnapR.b1y = swTipR[1];  _hbSnapR.b1z = swTipR[2];
      }
      if (!isSingleSwordHit && swBaseL && swTipL) {
        _hbSnapL.valid = true; _hbSnapL.hit = false; _hbSnapL.age = 0;
        _hbSnapL.b0x = swBaseL[0]; _hbSnapL.b0y = swBaseL[1]; _hbSnapL.b0z = swBaseL[2];
        _hbSnapL.b1x = swTipL[0];  _hbSnapL.b1y = swTipL[1];  _hbSnapL.b1z = swTipL[2];
      }

      for (let i = 0; i < monsters.length; i++) {
        const m = monsters[i];
        if (m.dead) continue;
        // Forward-elongated ellipse test in hero-facing frame (matches rendered crescent + lunge reach)
        const oxEll = m.x - ellCX;
        const ozEll = m.z - ellCZ;
        const locFwd = oxEll * fwdX + ozEll * fwdZ;
        const locSide = oxEll * fwdZ - ozEll * fwdX;
        const ellNorm = Math.hypot(locSide / (rSide + m.radius), locFwd / (rFwd + m.radius));
        const distArc = Math.hypot(m.x - cxRef, m.z - czRef);
        if (ellNorm > 1.0) {
          if (m.isDummy && distArc < _hbClosestDist) {
            _hbClosestDist = distArc;
            _hbClosestReason = "MISS ellipse: e=" + ellNorm.toFixed(2) + ">1 (f=" + locFwd.toFixed(2) + "/" + (rFwd + m.radius).toFixed(2) + " s=" + Math.abs(locSide).toFixed(2) + "/" + (rSide + m.radius).toFixed(2) + ")";
          }
          continue;
        }
        if (m.isDummy) _hbAnyDummyInLoop = true;
        // Knockback direction & forward cone remain hero-centric
        const dx = m.x - p.x;
        const dz = m.z - p.z;
        const dist = Math.hypot(dx, dz);

        const invD = dist > 0.001 ? 1.0 / dist : 1.0;
        const dirX = dist > 0.001 ? dx * invD : fwdX;
        const dirZ = dist > 0.001 ? dz * invD : fwdZ;
        let bladeHit = false;
        let hitByLeftBlade = false;
        const capY = m.y + 0.90 * (m.sc || 1.0);
        const capR2 = (m.radius + 0.22) * (m.radius + 0.22);
        if (swBaseR && swTipR) {
          if (closestDistSqSegPoint(m.x, capY, m.z, swBaseR[0], swBaseR[1], swBaseR[2], swTipR[0], swTipR[1], swTipR[2]) <= capR2) {
            bladeHit = true;
          } else if (_hasPrevBladeR) {
            const mbx = 0.5 * (_prevBaseR[0] + swBaseR[0]), mby = 0.5 * (_prevBaseR[1] + swBaseR[1]), mbz = 0.5 * (_prevBaseR[2] + swBaseR[2]);
            const mtx = 0.5 * (_prevTipR[0] + swTipR[0]), mty = 0.5 * (_prevTipR[1] + swTipR[1]), mtz = 0.5 * (_prevTipR[2] + swTipR[2]);
            if (closestDistSqSegPoint(m.x, capY, m.z, mbx, mby, mbz, mtx, mty, mtz) <= capR2
                || closestDistSqSegPoint(m.x, capY, m.z, _prevBaseR[0], _prevBaseR[1], _prevBaseR[2], _prevTipR[0], _prevTipR[1], _prevTipR[2]) <= capR2) {
              bladeHit = true;
            }
          }
        }
        if (!bladeHit && !isSingleSwordHit && swBaseL && swTipL) {
          if (closestDistSqSegPoint(m.x, capY, m.z, swBaseL[0], swBaseL[1], swBaseL[2], swTipL[0], swTipL[1], swTipL[2]) <= capR2) {
            bladeHit = true; hitByLeftBlade = true;
          } else if (_hasPrevBladeL) {
            const mbx = 0.5 * (_prevBaseL[0] + swBaseL[0]), mby = 0.5 * (_prevBaseL[1] + swBaseL[1]), mbz = 0.5 * (_prevBaseL[2] + swBaseL[2]);
            const mtx = 0.5 * (_prevTipL[0] + swTipL[0]), mty = 0.5 * (_prevTipL[1] + swTipL[1]), mtz = 0.5 * (_prevTipL[2] + swTipL[2]);
            if (closestDistSqSegPoint(m.x, capY, m.z, mbx, mby, mbz, mtx, mty, mtz) <= capR2
                || closestDistSqSegPoint(m.x, capY, m.z, _prevBaseL[0], _prevBaseL[1], _prevBaseL[2], _prevTipL[0], _prevTipL[1], _prevTipL[2]) <= capR2) {
              bladeHit = true; hitByLeftBlade = true;
            }
          }
        }
        if (!bladeHit) {
          // Ellipse gate above already enforces exact forward/side reach; keep tight cone check for non-spins
          if (dist > 0.25 && !isWideSpin) {
            const effMinDot = Math.max(minDot, 0.48);
            const dot = dirX * fwdX + dirZ * fwdZ;
            if (dot < effMinDot) {
              if (m.isDummy && distArc < _hbClosestDist) {
                _hbClosestDist = distArc;
                _hbClosestReason = "MISS cone: dot=" + dot.toFixed(2) + " < " + effMinDot.toFixed(2) + " (S" + stage + ":H" + hitIdx + ")";
              }
              continue;
            }
          }
        }

        hitCount++;
        const comboBonus = 1.0 + Math.min(0.45, comboHits * 0.035);
        let dmg = Math.round((dmgMin + Math.random() * dmgSpan) * chargeMult * comboBonus);
        let hitZoneY = m.y + 0.88 + (Math.random() - 0.5) * 0.22;
        const isBoss = m.type === 2;
        const kMult = isBoss ? 1.08 : 1.48;

        // Modern Combat Physics: Multi-Zone Body Hitbox + Hasuji Edge + Cleave Falloff + Sweet-Spot + Momentum + 5-Part Sever!
        if (m.isDummy) {
          const _zones = [
            { id: "HEAD",  dx:  0.00, radius: 0.24, yMin: 1.38, yMax: 1.72, mult: 1.50, maxHp: 100, cutDrag: 0.55 },
            { id: "TORSO", dx:  0.00, radius: 0.30, yMin: 0.71, yMax: 1.33, mult: 1.00, maxHp: 200, cutDrag: 0.70 },
            { id: "ARM_L", dx:  0.42, radius: 0.14, yMin: 1.12, yMax: 1.38, mult: 0.75, maxHp: 80,  cutDrag: 0.50 },
            { id: "ARM_R", dx: -0.42, radius: 0.14, yMin: 1.12, yMax: 1.38, mult: 0.75, maxHp: 80,  cutDrag: 0.50 },
            { id: "LEGS",  dx:  0.00, radius: 0.24, yMin: 0.00, yMax: 0.71, mult: 0.85, maxHp: 120, cutDrag: 0.40 },
          ];
          const _falloff = [1.00, 0.55, 0.30];
          const b0 = (hitByLeftBlade && swBaseL) ? swBaseL : swBaseR;
          const b1 = (hitByLeftBlade && swTipL)  ? swTipL  : swTipR;
          const pT = (hitByLeftBlade && _hasPrevBladeL) ? _prevTipL : _prevTipR;
          const mSw = (heroSys && heroSys.rig) ? (hitByLeftBlade && heroSys.rig.mSwordL ? heroSys.rig.mSwordL : heroSys.rig.mSword) : null;

          // Hasuji sharp-edge (±X) multiplier & initial momentum budget
          let hasujiMult = 1.0;
          let momentum = 1.0;
          let edgeIsSlap = false;
          if (mSw && b1 && pT) {
            const vx = b1[0] - pT[0], vy = b1[1] - pT[1], vz = b1[2] - pT[2];
            const bLen = Math.hypot(mSw[4], mSw[5], mSw[6]) || 1;
            const bx = mSw[4]/bLen, by = mSw[5]/bLen, bz = mSw[6]/bLen;
            const eLen = Math.hypot(mSw[0], mSw[1], mSw[2]) || 1;
            const ex = mSw[0]/eLen, ey = mSw[1]/eLen, ez = mSw[2]/eLen;
            const vd = vx*bx + vy*by + vz*bz;
            const px = vx - bx*vd, py = vy - by*vd, pz = vz - bz*vd;
            const pL = Math.hypot(px, py, pz);
            if (pL > 0.002) {
              const cosE = Math.min(1, Math.max(0, Math.abs((px*ex + py*ey + pz*ez) / pL)));
              const deg = Math.acos(cosE) * 57.2957795;
              if (deg <= 30) { hasujiMult = 1.25; momentum = 1.15; }
              else if (deg <= 60) { hasujiMult = 0.90; momentum = 0.85; }
              else { hasujiMult = 0.45; momentum = 0.50; edgeIsSlap = true; }
            }
          }

          // Forgiving gameplay blade thickness/width padding (+0.18m) so swings feel snappy, not razor-strict
          const BLADE_HIT_PAD = 0.18;
          // Analytic segment-vs-cylinder hit test across all 5 body zones (current + previous swept frame)
          const hitList = [];
          const testZoneSeg = (s0, s1) => {
            if (!s0 || !s1) return;
            const dx = s1[0]-s0[0], dy = s1[1]-s0[1], dz = s1[2]-s0[2];
            const a = dx*dx + dz*dz;
            for (let zi = 0; zi < _zones.length; zi++) {
              const z = _zones[zi];
              if (hitList.some((h) => h.z.id === z.id)) continue;
              const cx = m.x + z.dx, cz = m.z;
              const effR = z.radius + BLADE_HIT_PAD;
              const yLo = m.y + z.yMin - BLADE_HIT_PAD * 0.45, yHi = m.y + z.yMax + BLADE_HIT_PAD * 0.45;
              let bestT = Infinity;
              if (a > 1e-8) {
                const ox = s0[0]-cx, oz = s0[2]-cz;
                const bb = 2*(ox*dx + oz*dz), cc = ox*ox + oz*oz - effR*effR;
                const disc = bb*bb - 4*a*cc;
                if (disc >= 0) {
                  const sqD = Math.sqrt(disc);
                  for (const tt of [(-bb-sqD)/(2*a), (-bb+sqD)/(2*a)]) {
                    if (tt >= 0 && tt <= 1) {
                      const yy = s0[1] + dy*tt;
                      if (yy >= yLo && yy <= yHi && tt < bestT) bestT = tt;
                    }
                  }
                }
              }
              if (Math.abs(dy) > 1e-6) {
                for (const capY of [yLo, yHi]) {
                  const tt = (capY - s0[1]) / dy;
                  if (tt >= 0 && tt <= 1 && tt < bestT) {
                    if (Math.hypot(s0[0]+dx*tt-cx, s0[2]+dz*tt-cz) <= effR + 1e-4) bestT = tt;
                  }
                }
              }
              if (Number.isFinite(bestT)) hitList.push({ z, t: bestT, y: s0[1] + dy * bestT });
            }
          };
          testZoneSeg(b0, b1);
          if (hitList.length === 0 && !hitByLeftBlade && _hasPrevBladeR) testZoneSeg(_prevBaseR, _prevTipR);
          if (hitList.length === 0 && hitByLeftBlade && _hasPrevBladeL) testZoneSeg(_prevBaseL, _prevTipL);
          // Swept-arc recovery: if the single instant hit.u frame missed, test the real swept blade-tip arc
          // across the active swing window so fast horizontal/diagonal slashes connect on the actual crossed zone.
          if (hitList.length === 0 && heroSys && typeof heroSys.sampleClipBladeArc === "function") {
            const uMid = hit.u || 0.35;
            const uA = clamp(uMid - 0.14, 0.0, 0.90);
            const uB = clamp(uMid + 0.16, uA + 0.08, 0.98);
            const nArc = heroSys.sampleClipBladeArc(stage, hitByLeftBlade ? "L" : "R", uA, uB, _b3ArcBuf, 9, _b3Meta);
            const tmpA = [0, 0, 0], tmpB = [0, 0, 0];
            // 1) Tip-to-tip swept arc path
            for (let k = 0; k + 1 < nArc; k++) {
              tmpA[0] = _b3ArcBuf[k * 3];       tmpA[1] = _b3ArcBuf[k * 3 + 1];       tmpA[2] = _b3ArcBuf[k * 3 + 2];
              tmpB[0] = _b3ArcBuf[(k + 1) * 3]; tmpB[1] = _b3ArcBuf[(k + 1) * 3 + 1]; tmpB[2] = _b3ArcBuf[(k + 1) * 3 + 2];
              testZoneSeg(tmpA, tmpB);
            }
            // 2) Full-blade radial sweep (shoulder/hilt -> tip along active arc) for close-range hits inside tip radius
            if (hitList.length === 0) {
              tmpA[0] = p.x;
              tmpA[1] = p.worldY + 1.05;
              tmpA[2] = p.z;
              for (let k = 0; k < nArc; k++) {
                tmpB[0] = _b3ArcBuf[k * 3];
                tmpB[1] = _b3ArcBuf[k * 3 + 1];
                tmpB[2] = _b3ArcBuf[k * 3 + 2];
                testZoneSeg(tmpA, tmpB);
              }
            }
          }
          // TRUE HITBOX: if the blade segment AND swept arc missed all 5 body zones on a dummy, treat as a real MISS (no fake TORSO hit!)
          if (hitList.length === 0) {
            hitCount--;
            if (distArc < _hbClosestDist) {
              _hbClosestDist = distArc;
              _hbClosestReason = "MISS 5-zone: blade off body @ hit.u=" + (hit.u || 0).toFixed(2) + " (d=" + distArc.toFixed(2) + "/" + range.toFixed(2) + ")";
            }
            continue;
          }
          if (hitByLeftBlade) _hbSnapL.hit = true;
          else _hbSnapR.hit = true;
          hitList.sort((u, v) => u.t - v.t);

          if (!m.partHp) m.partHp = { HEAD: 100, TORSO: 200, ARM_L: 80, ARM_R: 80, LEGS: 120 };
          if (!m.brokenParts) m.brokenParts = {};

          let totSwingDmg = 0;
          hitZoneY = hitList[0].y;
          for (let hi = 0; hi < hitList.length; hi++) {
            const zh = hitList[hi];
            const z = zh.z;
            if (momentum <= 0) break; // non-blocking STOP CLEAVE: animation flows smoothly!
            const broken = !!m.brokenParts[z.id];
            const cleaveMult = _falloff[Math.min(_falloff.length - 1, hi)];
            const sweetMult = (zh.t >= 0.55 && zh.t <= 0.95) ? 1.00 : (zh.t < 0.25 ? 0.72 : 0.88);
            const partDmg = Math.max(1, Math.round(dmg * z.mult * hasujiMult * cleaveMult * sweetMult * (broken ? 1.30 : 1.00)));
            totSwingDmg += partDmg;
            if (!broken) {
              momentum = Math.max(0, momentum - z.cutDrag * (edgeIsSlap ? 1.35 : 1.00));
              m.partHp[z.id] = Math.max(0, (m.partHp[z.id] ?? z.maxHp) - partDmg);
              if (m.partHp[z.id] === 0 && m.partPhys && m.partPhys[z.id] && m.partPhys[z.id].state === "attached") {
                m.brokenParts[z.id] = true;
                const pp = m.partPhys[z.id];
                pp.state = "flying";
                pp.timer = 0;
                const spd = z.id === "HEAD" ? 3.2 : 2.4;
                pp.px = pp.py = pp.pz = pp.rx = pp.ry = pp.rz = 0;
                pp.vx = dirX * spd + (Math.random() - 0.5) * 0.8;
                pp.vy = (z.id === "HEAD" ? 3.6 : (z.id === "LEGS" ? 2.1 : 2.8));
                pp.vz = dirZ * spd + 0.6;
                pp.wx = (dirZ >= 0 ? -1 : 1) * (4.5 + Math.random() * 2.5);
                pp.wy = (Math.random() - 0.5) * 5.0;
                pp.wz = (dirX >= 0 ? 1 : -1) * (4.2 + Math.random() * 2.5);
                m.reviveFlash = 0.0;
                if (engine.audio && typeof engine.audio.playSever === "function") engine.audio.playSever();
              }
            }
          }
          dmg = Math.max(1, totSwingDmg);
          if (engine.audio) {
            if (edgeIsSlap && typeof engine.audio.playSlapHit === "function") engine.audio.playSlapHit(stage, hitIdx);
            else if (!edgeIsSlap && typeof engine.audio.playEdgeHit === "function") engine.audio.playEdgeHit(stage, hitIdx);
          }
          _setHbMsg(
            "HIT " + hitList.map((x) => x.z.id).join("+") + " (" + dmg + " dmg) [" + (edgeIsSlap ? "SLAP" : "EDGE") + "] d=" + distArc.toFixed(2) + "/" + range.toFixed(2),
            "hit"
          );
          m.hp = m.maxHp;
          m.dummyTotalDmg = (m.dummyTotalDmg || 0) + dmg;
          m.dummyLastDmg = dmg;
          m.dummyHitCount = (m.dummyHitCount || 0) + 1;
        } else {
          m.hp = Math.max(0, m.hp - dmg);
        }
        m.hitFlash = 1.0;
        // Poise / Stagger & Directional Hit-React
        const poiseDmg = isHeavy ? 62 : (hit.vfxKind === "thrust" ? 42 : 22);
        const maxPoise = m.maxPoise || (isBoss ? 180 : (m.type === 1 ? 65 : 40));
        if (m.poise === undefined) m.poise = maxPoise;
        m.poise = Math.max(0, m.poise - poiseDmg);
        m.poiseRegenDelay = isBoss ? 3.2 : (m.type === 1 ? 2.6 : 2.2);
        const poiseBroken = (m.poise <= 0);
        if (poiseBroken) {
          m.poise = maxPoise;
          if (engine.audio && typeof engine.audio.playPoiseBreak === "function") engine.audio.playPoiseBreak();
        }
        m.hitReactDur = poiseBroken ? 0.42 : (isHeavy ? 0.28 : 0.18);
        m.hitReactTimer = m.hitReactDur;
        m.hitReactSide = hitByLeftBlade ? -1 : 1;
        m.staggerTimer = poiseBroken ? (isBoss ? 0.65 : 0.85) : (isHeavy ? 0.48 : (isBoss ? 0.10 : 0.28));
        m.hitSquash = poiseBroken ? 1.15 : (isHeavy ? 0.96 : 0.68);
        if (!m.isDummy) {
          m.knockVx = (m.knockVx || 0) + dirX * knockForce * kMult;
          m.knockVz = (m.knockVz || 0) + dirZ * knockForce * kMult;
        }

        // Vertical Launch Physics (Rising Sky-Breaker & Lion's Claw shock bounce!)
        if (!m.isDummy && hit.launchVy > 0.0) {
          const lVy = isBoss ? (hit.bossLaunchVy || 0.0) : hit.launchVy;
          if (lVy > 0.0) {
            m.airVy = Math.max(m.airVy || 0.0, lVy);
            m.airH = Math.max(m.airH || 0.0, 0.05);
          }
        }

        const hitX = m.x - dirX * (m.radius * 0.52);
        const hitY = m.isDummy ? hitZoneY : (m.y + 0.88 + (Math.random() - 0.5) * 0.22);
        const hitZ = m.z - dirZ * (m.radius * 0.52);
        spawnHitSparks(hitX, hitY, hitZ, m.y, isHeavy ? 8 : 5, false, stage);
        spawnHitSliceCuts(hitX, hitY, hitZ, stage, isHeavy, hitIdx);
        if (isHeavy) {
          spawnDustPuff(m.x, m.y + 0.08, m.z, 0, 0.65, 0, 0.42, 1.15, 0.36, 0.38, PAL_DUST_MAIN);
        }

        if (!m.isDummy && m.hp <= 0) {
          m.hp = 0;
          m.dead = true;
          m.respawnTimer = 6.0;
          killCount++;
          spawnHitSparks(m.x, m.y + 0.9 * (m.sc || 1.0), m.z, m.y, 12, true, stage);
          spawnDustPuff(m.x, m.y + 0.08, m.z, 0, 0.65, 0, 0.48, 1.25, 0.36, 0.48, PAL_SPARK_HEAVY);
          spawnDustPuff(m.x, m.y + 0.08, m.z, 0, 0.75, 0, 0.45, 1.18, 0.36, 0.48, PAL_SPARK_CRIT);
          if (engine.worldSystems && engine.worldSystems.deathGibs) {
            engine.worldSystems.deathGibs.spawnMonsterDeath(m, fwdX, fwdZ);
          }
        }
      }

      if (hitCount === 0 && _hbClosestReason) {
        _setHbMsg(_hbClosestReason, "miss");
      } else if (hitCount === 0 && !_hbAnyDummyInLoop) {
        _setHbMsg("MISS: no target in range " + range.toFixed(2) + "m (S" + stage + ":H" + hitIdx + ")", "miss");
      }
      if (hitCount > 0) {
        comboHits += hitCount;
        comboHitTimer = 3.2;
        if (typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
        if (engine.combatFeel) {
          engine.combatFeel.triggerHitstop(isHeavy ? 0.024 : 0.016);
        }
        const heavyAnimNow = window.__USE_HEAVY_ANIM_SOLVER__ !== false;
        if (heavyAnimNow && engine.inputCam && typeof engine.inputCam.triggerHitstop === "function") {
          const _tHit = window.__HEAVY_TUNING__;
          const _hitSc = (_tHit && Number.isFinite(_tHit.hitstopScale)) ? _tHit.hitstopScale : 1.4;
          engine.inputCam.triggerHitstop((hit.hitstop || 0.06) * _hitSc * (tier === 2 ? 1.25 : 1.0));
        }
      }
    }

      // Reusable zero-alloc Catmull-Rom ribbon emitter
    function emitCatmullRomRibbon(baseRing, tipRing, timeRing, head, count, fade, color, ptrStart) {
      if (count < 2 || fade <= 0.01) return ptrStart;
      const segs = count - 1;
      const startIdx = (head - count + TRAIL_SAMPLES) % TRAIL_SAMPLES;
      const cr = color[0], cg = color[1], cb = color[2];
      const baseAlpha = fade * 0.94;
      let ptr = ptrStart;
      for (let s = 0; s < segs; s++) {
        const sM1 = s > 0 ? s - 1 : 0;
        const sP2 = s + 2 < count ? s + 2 : count - 1;
        const tIdx0 = (startIdx + s) % TRAIL_SAMPLES;
        const tIdx1 = (startIdx + s + 1) % TRAIL_SAMPLES;
        const iM1 = ((startIdx + sM1) % TRAIL_SAMPLES) * 3;
        const i0  = tIdx0 * 3;
        const i1  = tIdx1 * 3;
        const iP2 = ((startIdx + sP2) % TRAIL_SAMPLES) * 3;
        const uBase0 = Math.max(0.0, Math.min(1.0, 1.0 - (trailSimTime - timeRing[tIdx0]) / TRAIL_MAX_AGE));
        const uBase1 = Math.max(0.0, Math.min(1.0, 1.0 - (trailSimTime - timeRing[tIdx1]) / TRAIL_MAX_AGE));

        let prevBx = baseRing[i0], prevBy = baseRing[i0 + 1], prevBz = baseRing[i0 + 2];
        let prevTx = tipRing[i0],  prevTy = tipRing[i0 + 1],  prevTz = tipRing[i0 + 2];

        for (let sub = 1; sub <= TRAIL_SUBDIV; sub++) {
          const ft = sub / TRAIL_SUBDIV;
          const ftPrev = (sub - 1) / TRAIL_SUBDIV;
          const curBx = catmullRom1D(baseRing[iM1],     baseRing[i0],     baseRing[i1],     baseRing[iP2],     ft);
          const curBy = catmullRom1D(baseRing[iM1 + 1], baseRing[i0 + 1], baseRing[i1 + 1], baseRing[iP2 + 1], ft);
          const curBz = catmullRom1D(baseRing[iM1 + 2], baseRing[i0 + 2], baseRing[i1 + 2], baseRing[iP2 + 2], ft);
          const curTx = catmullRom1D(tipRing[iM1],      tipRing[i0],      tipRing[i1],      tipRing[iP2],      ft);
          const curTy = catmullRom1D(tipRing[iM1 + 1],  tipRing[i0 + 1],  tipRing[i1 + 1],  tipRing[iP2 + 1],  ft);
          const curTz = catmullRom1D(tipRing[iM1 + 2],  tipRing[i0 + 2],  tipRing[i1 + 2],  tipRing[iP2 + 2],  ft);

          const u0 = uBase0 + (uBase1 - uBase0) * ftPrev;
          const u1 = uBase0 + (uBase1 - uBase0) * ft;
          const ca0 = baseAlpha * (0.12 + 0.88 * Math.pow(Math.max(1e-5, u0), 0.72));
          const ca1 = baseAlpha * (0.12 + 0.88 * Math.pow(Math.max(1e-5, u1), 0.72));

          trailVertData[ptr++] = prevBx; trailVertData[ptr++] = prevBy; trailVertData[ptr++] = prevBz;
          trailVertData[ptr++] = u0;     trailVertData[ptr++] = 0.0;
          trailVertData[ptr++] = cr;     trailVertData[ptr++] = cg;     trailVertData[ptr++] = cb; trailVertData[ptr++] = ca0;
          trailVertData[ptr++] = prevTx; trailVertData[ptr++] = prevTy; trailVertData[ptr++] = prevTz;
          trailVertData[ptr++] = u0;     trailVertData[ptr++] = 1.0;
          trailVertData[ptr++] = cr;     trailVertData[ptr++] = cg;     trailVertData[ptr++] = cb; trailVertData[ptr++] = ca0;
          trailVertData[ptr++] = curTx;  trailVertData[ptr++] = curTy;  trailVertData[ptr++] = curTz;
          trailVertData[ptr++] = u1;     trailVertData[ptr++] = 1.0;
          trailVertData[ptr++] = cr;     trailVertData[ptr++] = cg;     trailVertData[ptr++] = cb; trailVertData[ptr++] = ca1;

          trailVertData[ptr++] = prevBx; trailVertData[ptr++] = prevBy; trailVertData[ptr++] = prevBz;
          trailVertData[ptr++] = u0;     trailVertData[ptr++] = 0.0;
          trailVertData[ptr++] = cr;     trailVertData[ptr++] = cg;     trailVertData[ptr++] = cb; trailVertData[ptr++] = ca0;
          trailVertData[ptr++] = curTx;  trailVertData[ptr++] = curTy;  trailVertData[ptr++] = curTz;
          trailVertData[ptr++] = u1;     trailVertData[ptr++] = 1.0;
          trailVertData[ptr++] = cr;     trailVertData[ptr++] = cg;     trailVertData[ptr++] = cb; trailVertData[ptr++] = ca1;
          trailVertData[ptr++] = curBx;  trailVertData[ptr++] = curBy;  trailVertData[ptr++] = curBz;
          trailVertData[ptr++] = u1;     trailVertData[ptr++] = 0.0;
          trailVertData[ptr++] = cr;     trailVertData[ptr++] = cg;     trailVertData[ptr++] = cb; trailVertData[ptr++] = ca1;
          trailVertCount += 6;

          prevBx = curBx; prevBy = curBy; prevBz = curBz;
          prevTx = curTx; prevTy = curTy; prevTz = curTz;
        }
      }
      return ptr;
    }


    // ---- Zero-allocation Geometric Crystal Wireframe Lock-On Overlay ----
    const LOCK_OCT_VERTS = new Float32Array([
       0.0,  1.25,  0.0,
       0.0, -1.25,  0.0,
       0.78, 0.0,   0.0,
      -0.78, 0.0,   0.0,
       0.0,  0.0,   0.78,
       0.0,  0.0,  -0.78,
    ]);
    const LOCK_OCT_EDGES = new Uint8Array([
      0,2, 0,3, 0,4, 0,5,
      1,2, 1,3, 1,4, 1,5,
      2,4, 4,3, 3,5, 5,2,
    ]);
    const LOCK_TET_VERTS = new Float32Array([
       0.0,  0.62,  0.0,
       0.56, -0.32, 0.0,
      -0.28, -0.32, 0.485,
      -0.28, -0.32, -0.485,
    ]);
    const LOCK_TET_EDGES = new Uint8Array([
      0,1, 0,2, 0,3, 1,2, 2,3, 3,1,
    ]);
    const _lockProjOctX = new Float32Array(6);
    const _lockProjOctY = new Float32Array(6);
    const _lockProjOctV = new Uint8Array(6);
    const _lockProjTetX = new Float32Array(4);
    const _lockProjTetY = new Float32Array(4);
    const _lockProjTetV = new Uint8Array(4);
    let _lockOverlayCanvas = null;
    let _lockOverlayCtx = null;
    let _lockOverlayW = 0;
    let _lockOverlayH = 0;
    let _lockOverlayDpr = 1;
    let _lockOverlayTime = 0.0;
    let _lockOverlayAlpha = 0.0;
    let _lockLastX = 0.0;
    let _lockLastY = 0.0;
    let _lockLastZ = 0.0;
    let _lockLastScale = 1.0;

    function _projectLockPoint(wx, wy, wz, ex, ey, ez, rx, ry, rz, ux, uy, uz, fx, fy, fz, focalY, halfW, halfH) {
      const dx = wx - ex;
      const dy = wy - ey;
      const dz = wz - ez;
      const zCam = dx * fx + dy * fy + dz * fz;
      if (zCam <= 0.15) return null;
      const xCam = dx * rx + dy * ry + dz * rz;
      const yCam = dx * ux + dy * uy + dz * uz;
      const invZ = focalY / zCam;
      _lockTmpSX = halfW + xCam * invZ;
      _lockTmpSY = halfH - yCam * invZ;
      return invZ;
    }
    let _lockTmpSX = 0.0;
    let _lockTmpSY = 0.0;

    function drawHitboxDebugOverlay(ctx2d, w, h, playerPos, camState) {
      const ex = camState.eye[0], ey = camState.eye[1], ez = camState.eye[2];
      let fx = camState.forward[0], fy = camState.forward[1], fz = camState.forward[2];
      const fLen = Math.hypot(fx, fy, fz) || 1.0;
      fx /= fLen; fy /= fLen; fz /= fLen;
      let rx = -fz, ry = 0.0, rz = fx;
      const rLen = Math.hypot(rx, ry, rz) || 1.0;
      rx /= rLen; ry /= rLen; rz /= rLen;
      const ux = ry * fz - rz * fy;
      const uy = rz * fx - rx * fz;
      const uz = rx * fy - ry * fx;
      const fovRad = ((camState.fov || 52) * Math.PI) / 180.0;
      const halfH = h * 0.5, halfW = w * 0.5;
      const focalY = halfH / Math.tan(fovRad * 0.5);

      const proj = (wx, wy, wz) => {
        const invZ = _projectLockPoint(wx, wy, wz, ex, ey, ez, rx, ry, rz, ux, uy, uz, fx, fy, fz, focalY, halfW, halfH);
        return invZ ? [_lockTmpSX, _lockTmpSY] : null;
      };
      const drawRing = (cx, cy, cz, rad, segs, stroke, lw, dash) => {
        ctx2d.beginPath();
        let started = false;
        for (let s = 0; s <= segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          const pt = proj(cx + Math.cos(a) * rad, cy, cz + Math.sin(a) * rad);
          if (!pt) { started = false; continue; }
          if (!started) { ctx2d.moveTo(pt[0], pt[1]); started = true; }
          else ctx2d.lineTo(pt[0], pt[1]);
        }
        ctx2d.strokeStyle = stroke;
        ctx2d.lineWidth = lw;
        ctx2d.setLineDash(dash || []);
        ctx2d.stroke();
        ctx2d.setLineDash([]);
      };
      const drawLine3 = (ax, ay, az, bx, by, bz, stroke, lw) => {
        const p0 = proj(ax, ay, az);
        const p1 = proj(bx, by, bz);
        if (!p0 || !p1) return;
        ctx2d.beginPath();
        ctx2d.moveTo(p0[0], p0[1]);
        ctx2d.lineTo(p1[0], p1[1]);
        ctx2d.strokeStyle = stroke;
        ctx2d.lineWidth = lw;
        ctx2d.stroke();
      };

      ctx2d.save();
      ctx2d.font = "10px 'IBM Plex Mono', monospace";
      ctx2d.textAlign = "center";

      // 1) Active / last forward-elongated ellipse hitbox ground ring
      if (_hbLastArc.valid && _hbLastArc.age < 0.75) {
        const a = Math.max(0, 1 - _hbLastArc.age / 0.75);
        const fX = _hbLastArc.fwdX, fZ = _hbLastArc.fwdZ;
        const sX = fZ, sZ = -fX;
        ctx2d.beginPath();
        let started = false;
        const segs = 36;
        for (let s = 0; s <= segs; s++) {
          const ang = (s / segs) * Math.PI * 2;
          const cf = Math.cos(ang) * _hbLastArc.rFwd;
          const cs = Math.sin(ang) * _hbLastArc.rSide;
          const wx = _hbLastArc.cx + fX * cf + sX * cs;
          const wz = _hbLastArc.cz + fZ * cf + sZ * cs;
          const pt = proj(wx, _hbLastArc.y, wz);
          if (!pt) { started = false; continue; }
          if (!started) { ctx2d.moveTo(pt[0], pt[1]); started = true; }
          else ctx2d.lineTo(pt[0], pt[1]);
        }
        ctx2d.strokeStyle = `rgba(125,211,252,${(a * 0.92).toFixed(2)})`;
        ctx2d.lineWidth = 1.9;
        ctx2d.setLineDash([6, 4]);
        ctx2d.stroke();
        ctx2d.setLineDash([]);
      }

      // 2) Live dummy 5-zone hitbox cylinders + center distance label
      const monsters = monstersSys && typeof monstersSys.getMonsters === "function" ? monstersSys.getMonsters() : null;
      const _dbgZones = [
        { id: "H",  dx:  0.00, r: 0.24, y0: 1.38, y1: 1.72, key: "HEAD" },
        { id: "T",  dx:  0.00, r: 0.30, y0: 0.71, y1: 1.33, key: "TORSO" },
        { id: "AL", dx:  0.42, r: 0.14, y0: 1.12, y1: 1.38, key: "ARM_L" },
        { id: "AR", dx: -0.42, r: 0.14, y0: 1.12, y1: 1.38, key: "ARM_R" },
        { id: "L",  dx:  0.00, r: 0.24, y0: 0.00, y1: 0.71, key: "LEGS" },
      ];
      if (monsters) {
        for (let i = 0; i < monsters.length; i++) {
          const m = monsters[i];
          if (m.dead || !m.isDummy) continue;
          const distHero = Math.hypot(m.x - playerPos.x, m.z - playerPos.z);
          if (distHero > 12) continue;
          for (let zi = 0; zi < _dbgZones.length; zi++) {
            const z = _dbgZones[zi];
            const broken = !!(m.brokenParts && m.brokenParts[z.key]);
            const col = broken ? "rgba(248,113,113,0.45)" : "rgba(212,154,106,0.75)";
            const cx = m.x + z.dx, cz = m.z;
            drawRing(cx, m.y + z.y0, cz, z.r, 12, col, 1.0);
            drawRing(cx, m.y + z.y1, cz, z.r, 12, col, 1.0);
            drawLine3(cx - z.r, m.y + z.y0, cz, cx - z.r, m.y + z.y1, cz, col, 1.0);
            drawLine3(cx + z.r, m.y + z.y0, cz, cx + z.r, m.y + z.y1, cz, col, 1.0);
          }
          const lbl = proj(m.x, m.y + 1.88, m.z);
          if (lbl) {
            ctx2d.fillStyle = "rgba(18,18,20,0.75)";
            ctx2d.fillRect(lbl[0] - 28, lbl[1] - 10, 56, 13);
            ctx2d.fillStyle = "#e4e4e7";
            ctx2d.fillText(distHero.toFixed(2) + "m", lbl[0], lbl[1]);
          }
        }
      }

      // 3) Live sword blade segments
      const swR0 = (heroSys && heroSys.swordBaseWorld) || (heroSys && heroSys.rig && heroSys.rig.swordBaseWorld);
      const swR1 = (heroSys && heroSys.swordTipWorld)  || (heroSys && heroSys.rig && heroSys.rig.swordTipWorld);
      const swL0 = (heroSys && heroSys.swordBaseWorldL) || (heroSys && heroSys.rig && heroSys.rig.swordBaseWorldL);
      const swL1 = (heroSys && heroSys.swordTipWorldL)  || (heroSys && heroSys.rig && heroSys.rig.swordTipWorldL);
      if (swR0 && swR1) drawLine3(swR0[0], swR0[1], swR0[2], swR1[0], swR1[1], swR1[2], "rgba(245,158,11,0.92)", 2.2);
      if (swL0 && swL1) drawLine3(swL0[0], swL0[1], swL0[2], swL1[0], swL1[1], swL1[2], "rgba(96,165,250,0.92)", 2.2);

      // 4) Frozen blade segments at exact instant hit.u ran (green=HIT, red=MISS)
      if (_hbSnapR.valid && _hbSnapR.age < 1.1) {
        const a = Math.max(0, 1 - _hbSnapR.age / 1.1);
        const c = _hbSnapR.hit ? `rgba(74,222,128,${a.toFixed(2)})` : `rgba(248,113,113,${a.toFixed(2)})`;
        drawLine3(_hbSnapR.b0x, _hbSnapR.b0y, _hbSnapR.b0z, _hbSnapR.b1x, _hbSnapR.b1y, _hbSnapR.b1z, c, 3.2);
      }
      if (_hbSnapL.valid && _hbSnapL.age < 1.1) {
        const a = Math.max(0, 1 - _hbSnapL.age / 1.1);
        const c = _hbSnapL.hit ? `rgba(74,222,128,${a.toFixed(2)})` : `rgba(248,113,113,${a.toFixed(2)})`;
        drawLine3(_hbSnapL.b0x, _hbSnapL.b0y, _hbSnapL.b0z, _hbSnapL.b1x, _hbSnapL.b1y, _hbSnapL.b1z, c, 3.2);
      }

      // 5) Compact matte diagnostic badge (top-center, Anti-AI-Slop)
      const txt = "HITBOX [B]: ON  |  " + _hbLastMsg.text;
      ctx2d.font = "11px 'IBM Plex Mono', monospace";
      const tw = ctx2d.measureText(txt).width + 22;
      const bx = Math.round((w - tw) * 0.5);
      const by = 52;
      ctx2d.fillStyle = "rgba(18,18,20,0.84)";
      ctx2d.strokeStyle = _hbLastMsg.kind === "hit" ? "rgba(74,222,128,0.55)" : (_hbLastMsg.kind === "miss" ? "rgba(248,113,113,0.55)" : "rgba(255,255,255,0.14)");
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      if (typeof ctx2d.roundRect === "function") ctx2d.roundRect(bx, by, tw, 24, 6);
      else ctx2d.rect(bx, by, tw, 24);
      ctx2d.fill();
      ctx2d.stroke();
      ctx2d.fillStyle = _hbLastMsg.kind === "hit" ? "#86efac" : (_hbLastMsg.kind === "miss" ? "#fca5a5" : "#d4d4d8");
      ctx2d.textAlign = "left";
      ctx2d.fillText(txt, bx + 11, by + 16);

      ctx2d.restore();
    }

    function drawLockCrystalOverlay(dt, playerPos, camState) {
      if (!_lockOverlayCanvas) {
        _lockOverlayCanvas = document.getElementById("lock-crystal-overlay");
        if (!_lockOverlayCanvas) return;
        _lockOverlayCtx = _lockOverlayCanvas.getContext("2d");
        if (!_lockOverlayCtx) return;
      }
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w !== _lockOverlayW || h !== _lockOverlayH || dpr !== _lockOverlayDpr) {
        _lockOverlayW = w;
        _lockOverlayH = h;
        _lockOverlayDpr = dpr;
        _lockOverlayCanvas.width = Math.max(1, Math.round(w * dpr));
        _lockOverlayCanvas.height = Math.max(1, Math.round(h * dpr));
      }
      const ctx2d = _lockOverlayCtx;
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

      const lm = (playerPos && playerPos.lockedMonster && !playerPos.lockedMonster.dead && playerPos.lockedMonster.hp > 0)
        ? playerPos.lockedMonster
        : null;

      if (lm) {
        _lockLastX = lm.x;
        _lockLastY = lm.y;
        _lockLastZ = lm.z;
        _lockLastScale = lm.scale || 1.0;
        _lockOverlayAlpha = Math.min(1.0, _lockOverlayAlpha + dt * 9.0);
      } else {
        _lockOverlayAlpha = Math.max(0.0, _lockOverlayAlpha - dt * 7.5);
      }

      ctx2d.clearRect(0, 0, w, h);

      // ---- HITBOX DEBUG OVERLAY (draws even when unlocked) ----
      const showHb = (typeof window !== "undefined" && window.__HITBOX_DEBUG__ === true);
      if (showHb && camState && camState.eye && camState.forward) {
        _hbLastArc.age += dt;
        _hbSnapR.age += dt;
        _hbSnapL.age += dt;
        _hbLastMsg.age += dt;
        drawHitboxDebugOverlay(ctx2d, w, h, playerPos, camState);
      }

      if (_lockOverlayAlpha <= 0.01 || !camState || !camState.eye || !camState.forward) return;

      _lockOverlayTime += dt;
      const t = _lockOverlayTime;

      const ex = camState.eye[0], ey = camState.eye[1], ez = camState.eye[2];
      let fx = camState.forward[0], fy = camState.forward[1], fz = camState.forward[2];
      const fLen = Math.hypot(fx, fy, fz) || 1.0;
      fx /= fLen; fy /= fLen; fz /= fLen;

      // right = normalize(forward x worldUp(0,1,0)) = (-fz, 0, fx)
      let rx = -fz, ry = 0.0, rz = fx;
      const rLen = Math.hypot(rx, ry, rz) || 1.0;
      rx /= rLen; ry /= rLen; rz /= rLen;

      // up = right x forward
      let ux = ry * fz - rz * fy;
      let uy = rz * fx - rx * fz;
      let uz = rx * fy - ry * fx;

      const fovRad = ((camState.fov || 52) * Math.PI) / 180.0;
      const halfH = h * 0.5;
      const halfW = w * 0.5;
      const focalY = halfH / Math.tan(fovRad * 0.5);

      // Compact, crisp, vertical white target diamond (zero rainbow glow / clutter)
      const bob = Math.sin(t * 3.2) * 0.045;
      const cx = _lockLastX;
      const cy = _lockLastY + 1.98 * _lockLastScale + bob;
      const cz = _lockLastZ;

      const centerInvZ = _projectLockPoint(cx, cy, cz, ex, ey, ez, rx, ry, rz, ux, uy, uz, fx, fy, fz, focalY, halfW, halfH);
      if (!centerInvZ) return;

      const sx = _lockTmpSX;
      const sy = _lockTmpSY;
      const pulse = 1.0 + 0.04 * Math.sin(t * 4.0);
      const halfTall = Math.max(8.5, Math.min(12.5, 0.055 * centerInvZ * 0.28 + 9.0)) * pulse;
      const halfWide = halfTall * 0.42;
      const a = _lockOverlayAlpha;

      ctx2d.save();
      ctx2d.lineJoin = "miter";
      ctx2d.lineCap = "round";

      // Crisp dark hairline outline for contrast on bright sky/terrain
      ctx2d.beginPath();
      ctx2d.moveTo(sx, sy - halfTall);
      ctx2d.lineTo(sx + halfWide, sy);
      ctx2d.lineTo(sx, sy + halfTall);
      ctx2d.lineTo(sx - halfWide, sy);
      ctx2d.closePath();
      ctx2d.fillStyle = `rgba(255, 255, 255, ${(a * 0.22).toFixed(3)})`;
      ctx2d.fill();
      ctx2d.strokeStyle = `rgba(12, 14, 18, ${(a * 0.65).toFixed(3)})`;
      ctx2d.lineWidth = 2.6;
      ctx2d.stroke();

      // Pure white vertical diamond stroke
      ctx2d.strokeStyle = `rgba(255, 255, 255, ${(a * 0.96).toFixed(3)})`;
      ctx2d.lineWidth = 1.35;
      ctx2d.stroke();

      // Tiny vertical center pip
      ctx2d.fillStyle = `rgba(255, 255, 255, ${(a * 0.98).toFixed(3)})`;
      ctx2d.beginPath();
      ctx2d.moveTo(sx, sy - 2.6);
      ctx2d.lineTo(sx + 1.2, sy);
      ctx2d.lineTo(sx, sy + 2.6);
      ctx2d.lineTo(sx - 1.2, sy);
      ctx2d.closePath();
      ctx2d.fill();

      ctx2d.restore();
    }

    engine.registerUpdate((ctx) => {
      const dt = ctx.dt;
      const p = ctx.inputCam.playerPos;
      const swBase  = (heroSys && heroSys.swordBaseWorld)  || (heroSys && heroSys.rig && heroSys.rig.swordBaseWorld);
      const swTip   = (heroSys && heroSys.swordTipWorld)   || (heroSys && heroSys.rig && heroSys.rig.swordTipWorld);
      const swBaseL = (heroSys && heroSys.swordBaseWorldL) || (heroSys && heroSys.rig && heroSys.rig.swordBaseWorldL);
      const swTipL  = (heroSys && heroSys.swordTipWorldL)  || (heroSys && heroSys.rig && heroSys.rig.swordTipWorldL);

      if (comboHitTimer > 0) {
        comboHitTimer = Math.max(0, comboHitTimer - dt);
        if (comboHitTimer <= 0) comboHits = 0;
      }
      const curDodgeFlash = p.perfectDodgeFlash || 0.0;
      if (curDodgeFlash > prevPerfectDodgeFlash + 0.05) {
        const floorY = (typeof p.worldY === "number") ? (p.worldY - (p.y || 0)) : 0.0;
        spawnPerfectDodgeSparks(p.x, p.worldY || 0.0, p.z, floorY);
        triggerImpactFx(2, 0.045);
      }
      prevPerfectDodgeFlash = curDodgeFlash;

      // ---- 1. MULTI-HIT ATTACK DISPATCHER & CHARGE / MOONLIGHT AURAS ----
      const heavyAnim = window.__USE_HEAVY_ANIM_SOLVER__ !== false;
      const curMoveSeq = p.attackMoveSeq || 0;
      const newAttack =
        p.attackTimer > 0 &&
        p.attackStage > 0 &&
        (curMoveSeq !== prevMoveSeq || p.attackStage !== prevAttackStage || p.attackTimer > prevAttackTimer + 0.05);
      if (newAttack || p.attackTimer <= 0 || p.attackStage <= 0) {
        firedHitMask = 0;
        slashFiredMask = 0;
        _liveSlashArcs.length = 0;
        fbChargeRingFired = false;
        prevMoveSeq = curMoveSeq;
      }
      const atkU = (p.attackTimer > 0 && p.attackDur > 0) ? (1.0 - p.attackTimer / p.attackDur) : 0.0;
      const moveDef = (window.ATTACK_MOVES && window.ATTACK_MOVES[p.attackStage]) ? window.ATTACK_MOVES[p.attackStage] : null;

      // 1a) DS3 Moonlight charge swirl along blade during Stage 4 windup coil (0.0 .. 0.575)
      if (false && p.attackTimer > 0 && p.attackStage === 4 && atkU < 0.575) {
        moonChargeTimer -= dt;
        if (moonChargeTimer <= 0.0) {
          moonChargeTimer = 0.040;
          const chargeAmt = clamp((atkU - 0.10) / 0.45, 0.0, 1.0);
          for (let s = 0; s < 3; s++) {
            const mixT = s === 2 ? (1.02 + Math.random() * 0.20) : (0.20 + s * 0.36 + (Math.random() - 0.5) * 0.10);
            const cx = (swBase && swTip) ? (swBase[0] + (swTip[0] - swBase[0]) * mixT) : p.x;
            const cy = (swBase && swTip) ? (swBase[1] + (swTip[1] - swBase[1]) * mixT) : (p.worldY + 0.95);
            const cz = (swBase && swTip) ? (swBase[2] + (swTip[2] - swBase[2]) * mixT) : p.z;
            const slot = allocParticle();
            if (!slot) break;
            slot.active = true; slot.kind = 3.0;
            slot.age = 0.0; slot.alpha = 0.36;
            slot.x = cx; slot.y = cy; slot.z = cz;
            slot.vx = (Math.random() - 0.5) * 0.28; slot.vy = 0.16 + Math.random() * 0.28; slot.vz = (Math.random() - 0.5) * 0.28;
            slot.dx = 1; slot.dy = 0; slot.dz = 1;
            const cc = s === 2 ? PAL_MOON_CORE : PAL_MOON_CYAN;
            slot.r = cc[0]; slot.g = cc[1]; slot.b = cc[2];
            slot.maxLife = 0.18;
            slot.scale0 = (0.45 + chargeAmt * 0.38) * (s === 2 ? 1.10 : 0.85);
            slot.scale1 = 0.10;
            slot.drag = 1.8; slot.gravity = 0.0; slot.floorY = p.worldY;
          }
          if (chargeAmt > 0.45 && swTip) {
            const tipSlot = allocParticle();
            if (tipSlot) {
              tipSlot.active = true; tipSlot.kind = 4.0;
              tipSlot.age = 0.0; tipSlot.alpha = 0.42;
              tipSlot.x = swTip[0]; tipSlot.y = swTip[1]; tipSlot.z = swTip[2];
              tipSlot.vx = 0; tipSlot.vy = 0; tipSlot.vz = 0;
              tipSlot.dx = 1; tipSlot.dy = 0; tipSlot.dz = 1;
              tipSlot.r = PAL_MOON_CYAN[0]; tipSlot.g = PAL_MOON_CYAN[1]; tipSlot.b = PAL_MOON_CYAN[2];
              tipSlot.maxLife = 0.08;
              tipSlot.scale0 = 0.36 + chargeAmt * 0.50; tipSlot.scale1 = 0.95 + chargeAmt * 0.65;
              tipSlot.drag = 0; tipSlot.gravity = 0; tipSlot.floorY = p.worldY;
            }
          }
        }
      } else {
        moonChargeTimer = 0.0;
      }

      // 1b) Progressive Warm Copper Charge Aura & Tier 1/2 Glint Pulses (Stage 9 Charged Colossal Cleave)
      if (false && p.attackTimer > 0 && p.chargeActive) {
        const curTier = p.chargeTier || 0;
        if (curTier > prevChargeTier && swTip) {
          // Crisp Tier 1 / Tier 2 glint pulse at blade tip
          const glint = allocParticle();
          if (glint) {
            glint.active = true; glint.kind = 4.0;
            glint.age = 0.0; glint.alpha = 0.95;
            glint.x = swTip[0]; glint.y = swTip[1]; glint.z = swTip[2];
            glint.vx = 0; glint.vy = 0; glint.vz = 0;
            glint.dx = 1; glint.dy = 0; glint.dz = 1;
            const gc = curTier >= 2 ? PAL_COPPER_GOLD : PAL_COPPER_EMBER;
            glint.r = gc[0]; glint.g = gc[1]; glint.b = gc[2];
            glint.maxLife = curTier >= 2 ? 0.24 : 0.16;
            glint.scale0 = curTier >= 2 ? 0.85 : 0.55;
            glint.scale1 = curTier >= 2 ? 2.65 : 1.75;
            glint.drag = 0; glint.gravity = 0; glint.floorY = p.worldY;
          }
        }
        prevChargeTier = curTier;
        chargeVfxTimer -= dt;
        if (chargeVfxTimer <= 0.0 && swBase && swTip) {
          chargeVfxTimer = curTier >= 2 ? 0.030 : 0.048;
          const tB = 0.20 + Math.random() * 0.80;
          const sp = allocParticle();
          if (sp) {
            sp.active = true; sp.kind = 1.0;
            sp.age = 0.0; sp.alpha = 0.82;
            sp.x = swBase[0] + (swTip[0] - swBase[0]) * tB + (Math.random() - 0.5) * 0.18;
            sp.y = swBase[1] + (swTip[1] - swBase[1]) * tB + (Math.random() - 0.5) * 0.14;
            sp.z = swBase[2] + (swTip[2] - swBase[2]) * tB + (Math.random() - 0.5) * 0.18;
            sp.vx = (Math.random() - 0.5) * 0.7;
            sp.vy = 1.1 + Math.random() * 1.2;
            sp.vz = (Math.random() - 0.5) * 0.7;
            sp.floorY = p.worldY + 0.03;
            sp.drag = 2.6; sp.gravity = -0.8;
            sp.scale0 = 0.18 + curTier * 0.08; sp.scale1 = 0.04;
            const ang = Math.random() * TAU;
            sp.dx = Math.cos(ang); sp.dy = Math.sin(ang); sp.dz = 1.6;
            const ec = curTier >= 2 ? PAL_COPPER_GOLD : PAL_COPPER_EMBER;
            sp.r = ec[0]; sp.g = ec[1]; sp.b = ec[2];
            sp.maxLife = 0.24 + Math.random() * 0.10;
          }
        }
      } else {
        chargeVfxTimer = 0.0;
        prevChargeTier = 0;
      }

      // 1c) windupEnd-triggered v6 Clean Fusion Crescent Dispatcher + Multi-Hit Event Dispatch across all 12 moves
      if (moveDef && p.attackTimer > 0 && !p.chargeActive && !p.plungeAirHold) {
        const hits = moveDef.hits;
        const slashTune = (typeof window !== "undefined") ? window.__SLASH_VFX_TUNING__ : null;
        if (!slashTune || slashTune.enabled !== false) {
          const specs = getSlashSpecs(p.attackStage);
          if (specs) {
            const sYaw = p.targetYaw !== undefined ? p.targetYaw : p.facingYaw;
            const heroRootY = (heroSys && heroSys.rig && heroSys.rig.mRoot) ? heroSys.rig.mRoot[13] : p.worldY;
            const singleSwordOneSlash = !!(heroSys && heroSys.animState && heroSys.animState.twoHandSingleSword) && (p.attackStage !== 9 && p.attackStage !== 12);
            for (let si = 0; si < hits.length && si < specs.length; si++) {
              if (singleSwordOneSlash && si > 0) continue;
              const sBit = 1 << si;
              if ((slashFiredMask & sBit) !== 0) continue;
              const sp = specs[si];
              const beatU = (sp.beatU !== null && Number.isFinite(sp.beatU))
                ? sp.beatU
                : ((si === 0) ? moveDef.windupEnd : Math.max(moveDef.windupEnd, hits[si].u - 0.06));
              if ((heavyAnim && atkU >= beatU) || (!heavyAnim && newAttack && si === 0)) {
                slashFiredMask |= sBit;
                const baseDur = (moveDef.followEnd - moveDef.windupEnd) * moveDef.dur;
                // Sync slash crescent lifetime to weighted moveDef.dur so VFX stays aligned through follow-through
                const syncedDur = clamp(baseDur * 1.12, (sp.dur || 0.24) * 0.90, 0.54);
                computeSlashPlacement(p.attackStage, sp, beatU, sYaw, p.x, heroRootY, p.z, _slashPlaceOut);
                const offX = _slashPlaceOut.offX;
                const offY = _slashPlaceOut.offY;
                const offZ = _slashPlaceOut.offZ;
                const effRadius = _slashPlaceOut.radius;

                const mtp = getMonsoonTierProfile(p.attackStage, sp.hand);
                const effShellTier = (mtp.tier === 3) ? 3 : (sp.shellTier || 2);
                _liveSlashArcs[si] = { offX, offZ, radius: effRadius, stage: p.attackStage, moveSeq: curMoveSeq };
                spawnCrescentSlash(
                  p.x + offX,
                  heroRootY + offY,
                  p.z + offZ,
                  sYaw + (sp.yawOff || 0.0),
                  sp.roll || 0.0,
                  sp.pitch || 0.0,
                  effRadius,
                  mtp.color,
                  sp.spinDir || 1.0,
                  syncedDur * mtp.durScale,
                  (sp.widthMul || 0.82) * mtp.widthMulScale,
                  (sp.intensity || 1.25) * mtp.intensityScale,
                  effShellTier,
                  { stage: p.attackStage, offX, offY, offZ, tier: mtp.tier, tierFrac: mtp.tierFrac, wakeMul: mtp.wakeMul }
                );
              }
            }
          }
        }
        for (let h = 0; h < hits.length; h++) {
          const bit = 1 << h;
          if ((firedHitMask & bit) !== 0) continue;
          const hit = hits[h];
          if ((heavyAnim && atkU >= hit.u) || (!heavyAnim && newAttack && h === 0)) {
            firedHitMask |= bit;
            dispatchMoveHit(p, moveDef, hit, h, ctx, swBase, swTip, swBaseL, swTipL);
          }
        }
      }

      prevAttackStage = p.attackStage;
      prevAttackTimer = p.attackTimer;

      // ---- 2. 1:1 LOCOMOTION DUST PUFFS (JUMP, LAND, DASH, RUNNING) ----
      // Jump takeoff
      if (prevGrounded && !p.grounded && p.vy > 2.0) {
        spawnRadialDust(p.x, p.worldY, p.z, 3, 0.14, 1.15, 0.30, 0.78, 0.48, PAL_DUST_MAIN);
      }

      // Landing trigger (matches reference spawnRunDust(3) + 2 dust puffs)
      if (p.landTimer > prevLandTimer + 0.05 || (!prevGrounded && p.grounded)) {
        spawnRadialDust(p.x, p.worldY, p.z, 5, 0.18, 1.55, 0.34, 0.92, 0.48, null);
      }

      // Dash burst (matches reference azure #7dd3fc + white #ffffff dual puffs behind feet)
      if (p.dashTimer > prevDashTimer + 0.05) {
        const backX = -(p.dashDirX || Math.sin(p.facingYaw));
        const backZ = -(p.dashDirZ || Math.cos(p.facingYaw));
        const sideX = -backZ;
        const sideZ = backX;
        spawnDustPuff(
          p.x + backX * 0.20 - sideX * 0.18,
          p.worldY + 0.10,
          p.z + backZ * 0.20 - sideZ * 0.18,
          backX * 2.1 - sideX * 0.6,
          0.55,
          backZ * 2.1 - sideZ * 0.6,
          0.36, 0.96, 0.36, 0.48,
          PAL_DASH_AZURE
        );
        spawnDustPuff(
          p.x + backX * 0.20 + sideX * 0.18,
          p.worldY + 0.10,
          p.z + backZ * 0.20 + sideZ * 0.18,
          backX * 2.1 + sideX * 0.6,
          0.55,
          backZ * 2.1 + sideZ * 0.6,
          0.34, 0.92, 0.36, 0.48,
          PAL_DASH_WHITE
        );
      }

      // Periodic planted-foot running dust (matches reference dustTimer: 0.095s fast / 0.16s normal)
      if (p.grounded && p.speed > 2.6) {
        runDustTimer -= dt;
        if (runDustTimer <= 0) {
          const isFast = p.speed > 4.6 || p.dashTimer > 0;
          runDustTimer = isFast ? 0.095 : 0.16;
          const cnt = isFast ? 2 : 1;
          footSide = -footSide;
          const fx = Math.sin(p.facingYaw);
          const fz = Math.cos(p.facingYaw);
          const rx = fz * footSide * 0.11;
          const rz = -fx * footSide * 0.11;
          for (let d = 0; d < cnt; d++) {
            const startSc = 0.22 + Math.random() * 0.14;
            spawnDustPuff(
              p.x - fx * (0.06 + Math.random() * 0.08) + rx + (Math.random() - 0.5) * 0.08,
              p.worldY + 0.04 + Math.random() * 0.04,
              p.z - fz * (0.06 + Math.random() * 0.08) + rz + (Math.random() - 0.5) * 0.08,
              -fx * (0.55 + Math.random() * 0.65) + (Math.random() - 0.5) * 0.5,
              0.48 + Math.random() * 0.45,
              -fz * (0.55 + Math.random() * 0.65) + (Math.random() - 0.5) * 0.5,
              startSc,
              startSc * 2.65,
              0.34 + Math.random() * 0.14,
              0.48,
              d % 2 === 0 ? PAL_DUST_MAIN : PAL_DUST_ACCENT
            );
          }
        }
      } else {
        runDustTimer = Math.min(runDustTimer, 0.05);
      }

      prevGrounded = p.grounded;
      prevLandTimer = p.landTimer;
      prevDashTimer = p.dashTimer;

      // ---- 3. STEP ACTIVE PARTICLES & PACK GPU INSTANCE BUFFERS ----
      addCount = 0;
      alphaCount = 0;
      if (fb3d) fb3d.reset();

      for (let i = 0; i < POOL_SIZE; i++) {
        const pt = pool[i];
        if (!pt.active) continue;

        pt.age += dt;
        if (pt.age >= pt.maxLife) {
          pt.active = false;
          continue;
        }

        const u = pt.age / pt.maxLife;
        const damp = Math.exp(-pt.drag * dt);
        pt.vx *= damp;
        pt.vz *= damp;
        pt.vy = (pt.vy - pt.gravity * dt) * (pt.kind === 2 ? damp : 1.0);

        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;

        // 1:1 Floor bounce for hit sparks (matches reference hit-sparks.js line 16684)
        if (pt.kind === 1 && pt.y < pt.floorY) {
          pt.y = pt.floorY;
          pt.vy = Math.abs(pt.vy) * 0.48;
          pt.vx *= 0.72;
          pt.vz *= 0.72;
        }

        if (pt.kind === 0) {
          pt.dx += pt.spinYaw * (1.0 - u * 0.55) * dt;
        } else if (pt.kind === 11.0) {
          // Pass 3D velocity tangent directly to vsMain GPU projection
          pt.dx = pt.vx * 0.72;
          pt.dy = pt.vy * 0.72;
          pt.dz = pt.vz * 0.72;
        }

        let scale;
        let alphaOrProg;
        if (pt.kind === 0) {
          scale = pt.scale0 + (pt.scale1 - pt.scale0) * easeOutExpo(u);
          alphaOrProg = u; // Slash shader expects uProgress in [0..1]
        } else if (pt.kind === 1) {
          scale = pt.scale0 + (pt.scale1 - pt.scale0) * u;
          alphaOrProg = pt.alpha * Math.max(0.0, 1.0 - u * u);
        } else if (pt.kind === 8.0 || pt.kind === 9.0) {
          scale = pt.scale0 + (pt.scale1 - pt.scale0) * easeOutExpo(u);
          const ft = Math.max(0.0, Math.min(1.0, (u - 0.25) / 0.75));
          alphaOrProg = pt.alpha * (1.0 - ft * ft * (3.0 - 2.0 * ft));
        } else {
          const e = easeOutCubic(u);
          scale = pt.scale0 + (pt.scale1 - pt.scale0) * e;
          alphaOrProg = pt.alpha * (1.0 - e);
          if (pt.kind === 10.0 && fb3d) {
            fb3d.pushSphere(pt.x, pt.y, pt.z, scale * 0.30, 0.0, 0.0, 1.0, Math.max(0.0, pt.r * (1.0 - u)), pt.g, 1.0, alphaOrProg);
            continue;
          }
        }

        if (pt.kind < 2 || (pt.kind > 2.5 && pt.kind < 8.5)) {
          if (addCount < MAX_ADDITIVE) {
            const o = addCount * FLOATS_PER_INST;
            addInstData[o]      = pt.x;
            addInstData[o + 1]  = pt.y;
            addInstData[o + 2]  = pt.z;
            addInstData[o + 3]  = scale;
            addInstData[o + 4]  = pt.dx;
            addInstData[o + 5]  = pt.dy;
            addInstData[o + 6]  = pt.dz;
            addInstData[o + 7]  = pt.kind;
            addInstData[o + 8]  = pt.r;
            addInstData[o + 9]  = pt.g;
            addInstData[o + 10] = pt.b;
            addInstData[o + 11] = alphaOrProg;
            addCount++;
          }
        } else {
          if (alphaCount < MAX_ALPHA) {
            const o = alphaCount * FLOATS_PER_INST;
            alphaInstData[o]      = pt.x;
            alphaInstData[o + 1]  = pt.y;
            alphaInstData[o + 2]  = pt.z;
            alphaInstData[o + 3]  = scale;
            alphaInstData[o + 4]  = pt.dx;
            alphaInstData[o + 5]  = pt.dy;
            alphaInstData[o + 6]  = pt.dz;
            alphaInstData[o + 7]  = pt.kind;
            alphaInstData[o + 8]  = pt.r;
            alphaInstData[o + 9]  = pt.g;
            alphaInstData[o + 10] = pt.b;
            alphaInstData[o + 11] = alphaOrProg;
            alphaCount++;
          }
        }
      }

      // Step & pack active DS3 Moonlight crescent waves (zero-alloc)
      const _mMonsters = (monstersSys && typeof monstersSys.getMonsters === "function") ? monstersSys.getMonsters() : null;

      // ---- 3A. STAGE 13 INFERNO FIREBALL: CRISP TEARDROP FLAME + COMPRESSION + SUPERHEAT + RIBBONS ----
      if (p.attackTimer > 0 && p.attackStage === 13 && atkU < 0.62) {
        const cYaw = p.targetYaw !== undefined ? p.targetYaw : p.facingYaw;
        const cFx = Math.sin(cYaw), cFz = Math.cos(cYaw);
        const hL = heroSys && heroSys.rig && heroSys.rig.handLWorld;
        const cFrac = clamp(atkU / 0.58, 0.0, 1.0);
        const s0 = clamp(cFrac / 0.55, 0.0, 1.0);
        const gather = s0 * s0 * (3.0 - 2.0 * s0);
        const s1 = clamp((cFrac - 0.55) / 0.37, 0.0, 1.0);
        const comp = s1 * s1 * (3.0 - 2.0 * s1);
        const s2 = clamp((cFrac - 0.92) / 0.08, 0.0, 1.0);
        const pinch = s2 * s2 * (3.0 - 2.0 * s2);

        const trT = p.attackTimer * 60.0 + cFrac * 42.0;
        const jx = (Math.sin(trT * 1.3) * 0.6 + Math.cos(trT * 2.1) * 0.4) * 0.016 * comp;
        const jy = (Math.cos(trT * 1.7) * 0.6 + Math.sin(trT * 2.5) * 0.4) * 0.014 * comp;
        const jz = (Math.sin(trT * 1.9 + 1.1)) * 0.012 * comp;

        const orbX = (hL ? (hL[0] + cFx * 0.05) : (p.x + cFx * 0.56 + cFz * 0.24)) + jx;
        const orbY = (hL ? (hL[1] + 0.04) : (((heroSys && heroSys.rig && heroSys.rig.mRoot) ? heroSys.rig.mRoot[13] : p.worldY) + 1.08)) + jy;
        const orbZ = (hL ? (hL[2] + cFz * 0.05) : (p.z + cFz * 0.56 - cFx * 0.24)) + jz;

        const orbSc = (0.22 + gather * 0.36) * (1.0 - comp * 0.20) * (1.0 - pinch * 0.26);
        if (!fbChargeRingFired && atkU >= 0.08) {
          fbChargeRingFired = true;
          spawnGroundShockwaveRing(p.x, p.worldY, p.z, 0.55, 2.2, 0.34, PAL_INFERNO_ORANGE);
        }
        // 3D displaced cel sphere core only + hero-avoiding 3D magnetic ribbons
        if (fb3d) {
          fb3d.pushSphere(orbX, orbY, orbZ, orbSc * 0.50, 0.0, 0.0, 1.0, comp, comp, 0.0, 0.98);
          fb3d.emitMagneticChargeRibbons(orbX, orbY, orbZ, p.x, p.worldY, p.z, cFrac, comp, pinch);
        }
        // Tight crisp spark glint right before release (no fuzzy bloom blowout)
        if (pinch > 0.15 && addCount < MAX_ADDITIVE) {
          const o = addCount * FLOATS_PER_INST;
          addInstData[o] = orbX; addInstData[o + 1] = orbY - 0.04; addInstData[o + 2] = orbZ; addInstData[o + 3] = 0.28 + pinch * 0.22;
          addInstData[o + 4] = 1; addInstData[o + 5] = 0; addInstData[o + 6] = 1; addInstData[o + 7] = 1.0;
          addInstData[o + 8] = PAL_INFERNO_CORE[0]; addInstData[o + 9] = PAL_INFERNO_CORE[1]; addInstData[o + 10] = PAL_INFERNO_CORE[2]; addInstData[o + 11] = 0.72 * pinch;
          addCount++;
        }
        fbChargeTimer = 0.0;
      } else {
        fbChargeTimer = 0.0;
      }

      for (let fi = 0; fi < MAX_FIREBALLS; fi++) {
        const fb = fireballs[fi];
        if (!fb.active) continue;
        fb.life -= dt;
        fb.x += fb.vx * dt;
        fb.z += fb.vz * dt;
        if (typeof window.getWalkableSurfaceY === "function") {
          const gy = window.getWalkableSurfaceY(fb.x, fb.z, 0);
          fb.y = Math.max(gy + 0.85, fb.y);
        }
        let hitTarget = false;
        if (_mMonsters && _mMonsters.length > 0) {
          for (let mi = 0; mi < _mMonsters.length; mi++) {
            const m = _mMonsters[mi];
            if (!m || m.dead) continue;
            const dx = m.x - fb.x, dz = m.z - fb.z;
            const rr = (m.radius || 0.55) + 0.72;
            if (dx * dx + dz * dz <= rr * rr) { hitTarget = true; break; }
          }
        }
        if (hitTarget || fb.life <= 0.0) {
          detonateFireball(fb, _mMonsters);
          fb.active = false;
          continue;
        }
        const prog = clamp(fb.life / fb.maxLife, 0.0, 1.0);
        const vLen = Math.hypot(fb.vx, fb.vy, fb.vz) || 1.0;
        const backX = -(fb.vx / vLen);
        const backY = -(fb.vy / vLen);
        const backZ = -(fb.vz / vLen);
        const fRad = fb.scale * 0.68;
        if (fb3d) {
          fb3d.pushSphere(fb.x, fb.y, fb.z, fRad * 0.50, backX, backY, backZ, 0.88, 0.72, 1.0, Math.max(0.80, prog));
          fb3d.emitCometTrailRibbons(fb.x, fb.y, fb.z, backX, backY, backZ, trailSimTime, fRad * 0.65);
        }
      }
      for (let wi = 0; wi < MAX_MOON_WAVES; wi++) {
        const w = moonWaves[wi];
        if (!w.active) continue;
        w.life -= dt;
        if (w.life <= 0.0) { w.active = false; continue; }
        w.x += w.vx * dt;
        w.z += w.vz * dt;
        if (typeof window.getWalkableSurfaceY === "function") {
          w.y = window.getWalkableSurfaceY(w.x, w.z, 0) + 0.95;
        }
        if (!w.isCore && _mMonsters && _mMonsters.length > 0) {
          const wDirX = Math.sin(w.yaw), wDirZ = Math.cos(w.yaw);
          for (let mi = 0; mi < _mMonsters.length && mi < 31; mi++) {
            if (mi < _waveHitEpoch.length && _waveHitEpoch[mi] === w.hitMask) continue;
            const m = _mMonsters[mi];
            if (!m || m.dead) continue;
            const dx = m.x - w.x, dz = m.z - w.z;
            const rr = w.scale * 0.58 + (m.radius || 0.6);
            if (dx * dx + dz * dz <= rr * rr) {
              if (mi < _waveHitEpoch.length) _waveHitEpoch[mi] = w.hitMask;
              const isBoss = m.type === 2;
              const kMult = isBoss ? 1.15 : 1.65;
              const dmg = Math.round(64 + Math.random() * 18.0);
              if (m.isDummy) {
                m.hp = m.maxHp;
                m.dummyTotalDmg = (m.dummyTotalDmg || 0) + dmg;
                m.dummyLastDmg = dmg;
                m.dummyHitCount = (m.dummyHitCount || 0) + 1;
              } else {
                m.hp = Math.max(0, m.hp - dmg);
              }
              m.hitFlash = 1.0;
              m.staggerTimer = 0.52;
              m.hitSquash = 1.0;
              if (!m.isDummy) {
                m.knockVx = (m.knockVx || 0) + wDirX * 13.5 * kMult;
                m.knockVz = (m.knockVz || 0) + wDirZ * 13.5 * kMult;
              }
              comboHits++;
              comboHitTimer = 3.2;
              spawnHitSparks(m.x, w.y, m.z, m.y || 0, 12, false, 4);
              spawnHitSliceCuts(m.x, w.y, m.z, 4, true, 0);
              if (!m.isDummy && m.hp <= 0) {
                m.hp = 0; m.dead = true; m.respawnTimer = 6.0; killCount++;
                spawnHitSparks(m.x, (m.y || 0) + 0.9 * (m.sc || 1.0), m.z, m.y || 0, 14, true, 4);
                if (engine.worldSystems && engine.worldSystems.deathGibs) {
                  engine.worldSystems.deathGibs.spawnMonsterDeath(m, wDirX, wDirZ);
                }
              }
            }
          }
        }
        if (addCount < MAX_ADDITIVE) {
          const prog = clamp(w.life / w.maxLife, 0.0, 1.0);
          const o = addCount * FLOATS_PER_INST;
          const wc = w.isCore ? PAL_MOON_CORE : PAL_MOON_TEAL;
          addInstData[o]      = w.x;
          addInstData[o + 1]  = w.y;
          addInstData[o + 2]  = w.z;
          addInstData[o + 3]  = w.scale + (1.0 - prog) * (w.isCore ? 1.3 : 2.1);
          addInstData[o + 4]  = w.yaw;
          addInstData[o + 5]  = 0.0;
          addInstData[o + 6]  = 0.06;
          addInstData[o + 7]  = 5.0;
          addInstData[o + 8]  = wc[0];
          addInstData[o + 9]  = wc[1];
          addInstData[o + 10] = wc[2];
          addInstData[o + 11] = prog;
          addCount++;
        }
      }

      // ---- 3B. UPDATE DECOUPLED 3D HDR CRESCENT SLASHES ----
      const _st = (typeof window !== "undefined") ? window.__SLASH_VFX_TUNING__ : null;
      const _stEnabled = !(_st && _st.enabled === false);
      const _stRadMul = ((_st && Number.isFinite(_st.radiusMul)) ? _st.radiusMul : 1.0) * _studioState.radiusMul;
      const _stWidthMul = ((_st && Number.isFinite(_st.widthMul)) ? _st.widthMul : 1.0) * _studioState.widthMul;
      const _stIntMul = ((_st && Number.isFinite(_st.intensityMul)) ? _st.intensityMul : 1.0) * _studioState.intensityMul;
      const _stUnderWash = _stEnabled && !(_st && _st.underWashEnabled === false);
      const _stTopInk = _stEnabled && !(_st && _st.topInkEnabled === false);
      const _groundRefY = (typeof window !== "undefined" && typeof window.getWalkableSurfaceY === "function")
        ? window.getWalkableSurfaceY(p.x, p.z, 0)
        : (p.worldY - Math.max(0.0, p.y || 0.0));
      if (_studioDirty || Math.abs(_groundRefY - _lastGroundRefY) > 0.005) {
        syncSlashStudioUniform(_groundRefY);
      }
      const crescentDt = ((p.hitstopTimer || 0) > 0) ? (dt * 0.06) : dt;
      const heroRootYNow = (heroSys && heroSys.rig && heroSys.rig.mRoot) ? heroSys.rig.mRoot[13] : p.worldY;
      const curMoveForFollow = (p.attackTimer > 0 && window.ATTACK_MOVES) ? window.ATTACK_MOVES[p.attackStage] : null;
      crescentInkCount = 0;
      crescentAddCount = 0;
      crescentTopInkCount = 0;
      for (let i = 0; i < MAX_CRESCENTS; i++) {
        const c = crescentPool[i];
        if (!c.active) continue;
        c.age += crescentDt;
        if (c.age >= c.maxLife) {
          c.active = false;
          c.followStage = 0;
          continue;
        }
        if (c.followStage > 0) {
          const followLimitU = curMoveForFollow ? (curMoveForFollow.activeEnd || curMoveForFollow.followEnd) : 0.0;
          if (curMoveForFollow && p.attackStage === c.followStage && atkU <= followLimitU && (c.age / c.maxLife) <= 0.22) {
            c.x = p.x + c.offX;
            c.y = heroRootYNow + c.offY;
            c.z = p.z + c.offZ;
          } else {
            c.followStage = 0;
          }
        }
        if (!_stEnabled) continue;
        const life = clamp(c.age / c.maxLife, 0.0, 1.0);
        const effRad = c.radius * _stRadMul;
        const effWidth = c.widthMul * _stWidthMul;
        const effInt = c.intensity * _stIntMul;

        // Layer A: Smoky obsidian-indigo under-wash (mode = 2.0, widthMul * 1.04 matches slash_preview.html)
        if (_stUnderWash) {
          const io = crescentInkCount * CRESCENT_INST_F;
          crescentInkData[io]      = c.x;
          crescentInkData[io + 1]  = c.y;
          crescentInkData[io + 2]  = c.z;
          crescentInkData[io + 3]  = effRad * 1.02;
          crescentInkData[io + 4]  = c.yaw;
          crescentInkData[io + 5]  = c.roll;
          crescentInkData[io + 6]  = c.pitch;
          crescentInkData[io + 7]  = life;
          crescentInkData[io + 8]  = c.r;
          crescentInkData[io + 9]  = c.g;
          crescentInkData[io + 10] = c.b;
          crescentInkData[io + 11] = 2.0 + c.vfxTier;
          crescentInkData[io + 12] = c.spinDir;
          crescentInkData[io + 13] = c.seed;
          crescentInkData[io + 14] = effWidth * 1.04;
          crescentInkData[io + 15] = effInt;
          crescentInkCount++;
        }

        // Layer B: v6 Clean Fusion HDR dark purple energy (mode = 0.0)
        const ao = crescentAddCount * CRESCENT_INST_F;
        crescentAddData[ao]      = c.x;
        crescentAddData[ao + 1]  = c.y;
        crescentAddData[ao + 2]  = c.z;
        crescentAddData[ao + 3]  = effRad;
        crescentAddData[ao + 4]  = c.yaw;
        crescentAddData[ao + 5]  = c.roll;
        crescentAddData[ao + 6]  = c.pitch;
        crescentAddData[ao + 7]  = life;
        crescentAddData[ao + 8]  = c.r;
        crescentAddData[ao + 9]  = c.g;
        crescentAddData[ao + 10] = c.b;
        crescentAddData[ao + 11] = 0.0 + c.vfxTier;
        crescentAddData[ao + 12] = c.spinDir;
        crescentAddData[ao + 13] = c.seed;
        crescentAddData[ao + 14] = effWidth;
        crescentAddData[ao + 15] = effInt;
        crescentAddCount++;

        // Layer C: Alpha-Locked obsidian plum-black Sumi-e brush cuts + dark needles (mode = 3.0)
        if (_stTopInk) {
          const to = crescentTopInkCount * CRESCENT_INST_F;
          crescentTopInkData[to]      = c.x;
          crescentTopInkData[to + 1]  = c.y;
          crescentTopInkData[to + 2]  = c.z;
          crescentTopInkData[to + 3]  = effRad;
          crescentTopInkData[to + 4]  = c.yaw;
          crescentTopInkData[to + 5]  = c.roll;
          crescentTopInkData[to + 6]  = c.pitch;
          crescentTopInkData[to + 7]  = life;
          crescentTopInkData[to + 8]  = c.r;
          crescentTopInkData[to + 9]  = c.g;
          crescentTopInkData[to + 10] = c.b;
          crescentTopInkData[to + 11] = 3.0 + c.vfxTier;
          crescentTopInkData[to + 12] = c.spinDir;
          crescentTopInkData[to + 13] = c.seed;
          crescentTopInkData[to + 14] = effWidth;
          crescentTopInkData[to + 15] = effInt;
          crescentTopInkCount++;
        }
      }
      // Live Calibrator preview crescent (zero pool mutation)
      if (_slashCalState.previewActive && window.__POSE_EDITOR_OVERRIDE__ && window.__POSE_EDITOR_OVERRIDE__.active && _stEnabled) {
        const cSpecs = getSlashSpecs(_slashCalState.stage);
        const csp = cSpecs && cSpecs[_slashCalState.beatIdx];
        const cmv = window.ATTACK_MOVES && window.ATTACK_MOVES[_slashCalState.stage];
        if (csp && crescentAddCount < MAX_CRESCENTS) {
          const defBeatU = (_slashCalState.beatIdx === 0)
            ? (cmv ? cmv.windupEnd : 0.25)
            : Math.max(cmv ? cmv.windupEnd : 0.25, ((cmv && cmv.hits && cmv.hits[_slashCalState.beatIdx]) ? cmv.hits[_slashCalState.beatIdx].u : 0.45) - 0.06);
          const effBeatU = (csp.beatU !== null && Number.isFinite(csp.beatU)) ? csp.beatU : defBeatU;
          const cMtp = getMonsoonTierProfile(_slashCalState.stage, csp.hand);
          const effDurSec = computeSlashDuration(cmv, csp, cMtp);
          const spanU = Math.max(0.05, effDurSec / Math.max(0.1, cmv ? cmv.dur : 0.6));
          const previewLife = clamp((_slashCalState.t - effBeatU) / spanU, 0.0, 1.0);
          if (_slashCalState.forceVisible || (_slashCalState.t >= effBeatU && previewLife < 1.0)) {
            const showLife = _slashCalState.forceVisible ? clamp(previewLife, 0.18, 0.55) : previewLife;
            const pyaw = p.targetYaw !== undefined ? p.targetYaw : p.facingYaw;
            computeSlashPlacement(_slashCalState.stage, csp, effBeatU, pyaw, p.x, heroRootYNow, p.z, _slashPlaceOut);
            const px = p.x + _slashPlaceOut.offX;
            const py = heroRootYNow + _slashPlaceOut.offY;
            const pz = p.z + _slashPlaceOut.offZ;
            const isSingleSwordPrev = !!(heroSys && heroSys.animState && heroSys.animState.twoHandSingleSword);
            const pRad = _slashPlaceOut.radius * _stRadMul;
            const pW = (csp.widthMul || 0.82) * _stWidthMul;
            const pInt = (csp.intensity || 1.25) * (isSingleSwordPrev ? 1.12 : 1.0) * _stIntMul;
            const pDir = csp.spinDir < 0 ? -1.0 : 1.0;
            const pSeed = 2.4;
            if (_stUnderWash && crescentInkCount < MAX_CRESCENTS) {
              const io = crescentInkCount * CRESCENT_INST_F;
              crescentInkData[io] = px; crescentInkData[io + 1] = py; crescentInkData[io + 2] = pz;
              crescentInkData[io + 3] = pRad * 1.02; crescentInkData[io + 4] = pyaw + (csp.yawOff || 0);
              crescentInkData[io + 5] = csp.roll || 0; crescentInkData[io + 6] = csp.pitch || 0;
              crescentInkData[io + 7] = showLife; crescentInkData[io + 8] = cMtp.color[0];
              crescentInkData[io + 9] = cMtp.color[1]; crescentInkData[io + 10] = cMtp.color[2];
              crescentInkData[io + 11] = 2.0 + cMtp.tierFrac; crescentInkData[io + 12] = pDir;
              crescentInkData[io + 13] = pSeed; crescentInkData[io + 14] = pW * cMtp.widthMulScale * 1.04;
              crescentInkData[io + 15] = pInt * cMtp.intensityScale;
              crescentInkCount++;
            }
            const ao = crescentAddCount * CRESCENT_INST_F;
            crescentAddData[ao] = px; crescentAddData[ao + 1] = py; crescentAddData[ao + 2] = pz;
            crescentAddData[ao + 3] = pRad; crescentAddData[ao + 4] = pyaw + (csp.yawOff || 0);
            crescentAddData[ao + 5] = csp.roll || 0; crescentAddData[ao + 6] = csp.pitch || 0;
            crescentAddData[ao + 7] = showLife; crescentAddData[ao + 8] = cMtp.color[0];
            crescentAddData[ao + 9] = cMtp.color[1]; crescentAddData[ao + 10] = cMtp.color[2];
            crescentAddData[ao + 11] = 0.0 + cMtp.tierFrac; crescentAddData[ao + 12] = pDir;
            crescentAddData[ao + 13] = pSeed; crescentAddData[ao + 14] = pW * cMtp.widthMulScale;
            crescentAddData[ao + 15] = pInt * cMtp.intensityScale;
            crescentAddCount++;
            if (_stTopInk && crescentTopInkCount < MAX_CRESCENTS) {
              const to = crescentTopInkCount * CRESCENT_INST_F;
              crescentTopInkData[to] = px; crescentTopInkData[to + 1] = py; crescentTopInkData[to + 2] = pz;
              crescentTopInkData[to + 3] = pRad; crescentTopInkData[to + 4] = pyaw + (csp.yawOff || 0);
              crescentTopInkData[to + 5] = csp.roll || 0; crescentTopInkData[to + 6] = csp.pitch || 0;
              crescentTopInkData[to + 7] = showLife; crescentTopInkData[to + 8] = cMtp.color[0];
              crescentTopInkData[to + 9] = cMtp.color[1]; crescentTopInkData[to + 10] = cMtp.color[2];
              crescentTopInkData[to + 11] = 3.0 + cMtp.tierFrac; crescentTopInkData[to + 12] = pDir;
              crescentTopInkData[to + 13] = pSeed; crescentTopInkData[to + 14] = pW * cMtp.widthMulScale;
              crescentTopInkData[to + 15] = pInt * cMtp.intensityScale;
              crescentTopInkCount++;
            }
          }
        }
        // 3D Blade-Tip Arc Overlay dots in additive particle buffer (uses existing kind = 1.0 spark dots)
        if (_slashCalState.showBladeArc && _slashCalState.arcCount > 0) {
          const ap = _slashCalState.arcPoints;
          const cnt = Math.min(24, _slashCalState.arcCount);
          for (let ai = 0; ai < cnt && addCount < MAX_ADDITIVE; ai++) {
            const frac = cnt > 1 ? ai / (cnt - 1) : 0.5;
            const o = addCount * FLOATS_PER_INST;
            addInstData[o]     = ap[ai * 3];
            addInstData[o + 1] = ap[ai * 3 + 1];
            addInstData[o + 2] = ap[ai * 3 + 2];
            addInstData[o + 3] = 0.085;
            addInstData[o + 4] = 0.0;
            addInstData[o + 5] = 1.0;
            addInstData[o + 6] = 0.0;
            addInstData[o + 7] = 1.0;
            addInstData[o + 8] = 0.25 + 0.75 * frac;
            addInstData[o + 9] = 0.92;
            addInstData[o + 10] = 1.0 - 0.55 * frac;
            addInstData[o + 11] = 0.95;
            addCount++;
          }
        }
      }
      if (crescentInkCount > 0 && crescentAlphaPipe) {
        device.queue.writeBuffer(crescentInkVBO, 0, crescentInkData, 0, crescentInkCount * CRESCENT_INST_F);
      }
      if (crescentAddCount > 0 && crescentAddPipe) {
        device.queue.writeBuffer(crescentAddVBO, 0, crescentAddData, 0, crescentAddCount * CRESCENT_INST_F);
      }
      if (crescentTopInkCount > 0 && crescentAlphaPipe) {
        device.queue.writeBuffer(crescentTopInkVBO, 0, crescentTopInkData, 0, crescentTopInkCount * CRESCENT_INST_F);
      }

      activeVfxCount = addCount + alphaCount + crescentAddCount;

      if (addCount > 0 && additivePipe) {
        device.queue.writeBuffer(addInstVBO, 0, addInstData, 0, addCount * FLOATS_PER_INST);
      }
      if (alphaCount > 0 && alphaPipe) {
        device.queue.writeBuffer(alphaInstVBO, 0, alphaInstData, 0, alphaCount * FLOATS_PER_INST);
      }

      // ---- 4. VELOCITY-GATED 4x CATMULL-ROM SLASH RIBBONS (DISABLED IN PURE v6 CRESCENT MODE) ----
      const INNER_BLADE_TRAIL_ENABLED = false;
      const _t4 = window.__HEAVY_TUNING__;
      const trailEnabled = INNER_BLADE_TRAIL_ENABLED && !(_t4 && _t4.trailEnabled === false);
      const hasSwordPts = !!(swBase && swTip);
      const hasSwordPtsL = !!(swBaseL && swTipL);
      // Gate strictly to the real cutting strike window (no lingering windup/recovery flags)
      const cutStartU = moveDef ? Math.max(moveDef.trailStartU, moveDef.windupEnd * 0.88) : 0.24;
      const cutEndU   = moveDef ? Math.min(moveDef.trailEndU, moveDef.strikeEnd + 0.05) : 0.62;
      trailSimTime += dt;
      const invDtTrail = 1.0 / Math.max(dt, 0.0005);
      const TRAIL_MIN_SPEED = 7.5;  // m/s: ignore parked off-hand guards & slow windups
      const TRAIL_FULL_SPEED = 20.0;
      const TRAIL_FAST_FADE = 8.5;  // crisp ~0.12s tail snap-out after cut finishes

      const inCutWindowR = trailEnabled && hasSwordPts && p.attackTimer > 0 && p.attackStage > 0 && !p.chargeActive && atkU >= cutStartU && atkU <= cutEndU;
      if (newAttack && trailFade <= 0.05) {
        trailCount = 0;
        trailHead = 0;
        trailHasLast = false;
      }
      if (inCutWindowR) {
        trailStageColor = (moveDef && moveDef.trailColor) ? moveDef.trailColor : PAL_STEEL_SILVER;
        const wSc = Math.min(1.03, (moveDef && moveDef.trailWidthScale) ? moveDef.trailWidthScale : 1.0);
        const bx = swBase[0], by = swBase[1], bz = swBase[2];
        const tx = bx + (swTip[0] - bx) * wSc;
        const ty = by + (swTip[1] - by) * wSc;
        const tz = bz + (swTip[2] - bz) * wSc;
        let tipSpdR = 0.0;
        if (trailHasLast) {
          const ddx = tx - trailLastTipX, ddy = ty - trailLastTipY, ddz = tz - trailLastTipZ;
          const dJumpSq = ddx * ddx + ddy * ddy + ddz * ddz;
          if (curMoveSeq !== trailPrevMoveSeq && (trailFade < 0.85 || dJumpSq > 2.25)) {
            trailCount = 0;
            trailHead = 0;
          } else {
            tipSpdR = Math.sqrt(dJumpSq) * invDtTrail;
          }
        }
        trailPrevMoveSeq = curMoveSeq;
        trailLastTipX = tx; trailLastTipY = ty; trailLastTipZ = tz; trailHasLast = true;

        if (tipSpdR >= TRAIL_MIN_SPEED) {
          const lastIdxR = (trailHead - 1 + TRAIL_SAMPLES) % TRAIL_SAMPLES;
          const slotR = (trailCount >= 2 && (trailSimTime - trailTimeRing[lastIdxR]) < 0.0045) ? lastIdxR : trailHead;
          const bi = slotR * 3;
          trailBaseRing[bi]     = bx;
          trailBaseRing[bi + 1] = by;
          trailBaseRing[bi + 2] = bz;
          trailTipRing[bi]      = tx;
          trailTipRing[bi + 1]  = ty;
          trailTipRing[bi + 2]  = tz;
          trailTimeRing[slotR]  = trailSimTime;
          if (slotR === trailHead) {
            trailHead = (trailHead + 1) % TRAIL_SAMPLES;
            if (trailCount < TRAIL_SAMPLES) trailCount++;
          }
          const spdFade = Math.min(1.0, (tipSpdR - TRAIL_MIN_SPEED) / (TRAIL_FULL_SPEED - TRAIL_MIN_SPEED));
          trailFade = Math.max(trailFade - dt * 3.5, spdFade);
        } else if (trailFade > 0.0) {
          trailFade = Math.max(0.0, trailFade - dt * TRAIL_FAST_FADE);
          if (trailFade <= 0.0) trailCount = 0;
        }
      } else if (trailFade > 0.0) {
        trailFade = Math.max(0.0, trailFade - dt * TRAIL_FAST_FADE);
        if (trailFade <= 0.0) {
          trailCount = 0;
          trailHasLast = false;
        }
      }

      // Left-hand Dark Repulser ring update (independent speed gate — stays invisible when parked as guard!)
      const inCutWindowL = trailEnabled && hasSwordPtsL && p.attackTimer > 0 && p.attackStage > 0 && !p.chargeActive && atkU >= cutStartU && atkU <= cutEndU;
      if (newAttack && trailFadeL <= 0.05) {
        trailCountL = 0;
        trailHeadL = 0;
        trailHasLastL = false;
      }
      if (inCutWindowL) {
        const wScL = Math.min(1.03, (moveDef && moveDef.trailWidthScale) ? moveDef.trailWidthScale : 1.0);
        const bxL = swBaseL[0], byL = swBaseL[1], bzL = swBaseL[2];
        const txL = bxL + (swTipL[0] - bxL) * wScL;
        const tyL = byL + (swTipL[1] - byL) * wScL;
        const tzL = bzL + (swTipL[2] - bzL) * wScL;
        let tipSpdL = 0.0;
        if (trailHasLastL) {
          const ddxL = txL - trailLastTipXL, ddyL = tyL - trailLastTipYL, ddzL = tzL - trailLastTipZL;
          const dJumpSqL = ddxL * ddxL + ddyL * ddyL + ddzL * ddzL;
          if (curMoveSeq !== trailPrevMoveSeqL && (trailFadeL < 0.85 || dJumpSqL > 2.25)) {
            trailCountL = 0;
            trailHeadL = 0;
          } else {
            tipSpdL = Math.sqrt(dJumpSqL) * invDtTrail;
          }
        }
        trailPrevMoveSeqL = curMoveSeq;
        trailLastTipXL = txL; trailLastTipYL = tyL; trailLastTipZL = tzL; trailHasLastL = true;

        if (tipSpdL >= TRAIL_MIN_SPEED) {
          const lastIdxL = (trailHeadL - 1 + TRAIL_SAMPLES) % TRAIL_SAMPLES;
          const slotL = (trailCountL >= 2 && (trailSimTime - trailTimeRingL[lastIdxL]) < 0.0045) ? lastIdxL : trailHeadL;
          const biL = slotL * 3;
          trailBaseRingL[biL]     = bxL;
          trailBaseRingL[biL + 1] = byL;
          trailBaseRingL[biL + 2] = bzL;
          trailTipRingL[biL]      = txL;
          trailTipRingL[biL + 1]  = tyL;
          trailTipRingL[biL + 2]  = tzL;
          trailTimeRingL[slotL]   = trailSimTime;
          if (slotL === trailHeadL) {
            trailHeadL = (trailHeadL + 1) % TRAIL_SAMPLES;
            if (trailCountL < TRAIL_SAMPLES) trailCountL++;
          }
          const spdFadeL = Math.min(1.0, (tipSpdL - TRAIL_MIN_SPEED) / (TRAIL_FULL_SPEED - TRAIL_MIN_SPEED));
          trailFadeL = Math.max(trailFadeL - dt * 3.5, spdFadeL);
        } else if (trailFadeL > 0.0) {
          trailFadeL = Math.max(0.0, trailFadeL - dt * TRAIL_FAST_FADE);
          if (trailFadeL <= 0.0) trailCountL = 0;
        }
      } else if (trailFadeL > 0.0) {
        trailFadeL = Math.max(0.0, trailFadeL - dt * TRAIL_FAST_FADE);
        if (trailFadeL <= 0.0) {
          trailCountL = 0;
          trailHasLastL = false;
        }
      }

      while (trailCount > 0 && (trailSimTime - trailTimeRing[(trailHead - trailCount + TRAIL_SAMPLES) % TRAIL_SAMPLES]) > TRAIL_MAX_AGE) {
        trailCount--;
      }
      while (trailCountL > 0 && (trailSimTime - trailTimeRingL[(trailHeadL - trailCountL + TRAIL_SAMPLES) % TRAIL_SAMPLES]) > TRAIL_MAX_AGE) {
        trailCountL--;
      }
      trailVertCount = 0;
      if (INNER_BLADE_TRAIL_ENABLED && swordTrailPipe) {
        const trailMtp = (p.attackTimer > 0) ? getMonsoonTierProfile(p.attackStage) : null;
        const rightColor = trailMtp ? trailMtp.trailR : PAL_ELUCIDATOR;
        const leftColor  = trailMtp ? trailMtp.trailL : PAL_REPULSER;
        let ptr = 0;
        ptr = emitCatmullRomRibbon(trailBaseRing,  trailTipRing,  trailTimeRing,  trailHead,  trailCount,  trailFade,  rightColor, ptr);
        if (!(heroSys && heroSys.animState && heroSys.animState.twoHandSingleSword)) {
          ptr = emitCatmullRomRibbon(trailBaseRingL, trailTipRingL, trailTimeRingL, trailHeadL, trailCountL, trailFadeL, leftColor,  ptr);
        }
        if (trailVertCount > 0) {
          device.queue.writeBuffer(trailVBO, 0, trailVertData, 0, trailVertCount * TRAIL_FLOATS_PER_VERT);
        }
      }
      if (swBase && swTip) {
        _prevBaseR[0] = swBase[0]; _prevBaseR[1] = swBase[1]; _prevBaseR[2] = swBase[2];
        _prevTipR[0]  = swTip[0];  _prevTipR[1]  = swTip[1];  _prevTipR[2]  = swTip[2];
        _hasPrevBladeR = true;
      } else { _hasPrevBladeR = false; }
      if (swBaseL && swTipL) {
        _prevBaseL[0] = swBaseL[0]; _prevBaseL[1] = swBaseL[1]; _prevBaseL[2] = swBaseL[2];
        _prevTipL[0]  = swTipL[0];  _prevTipL[1]  = swTipL[1];  _prevTipL[2]  = swTipL[2];
        _hasPrevBladeL = true;
      } else { _hasPrevBladeL = false; }

      drawLockCrystalOverlay(dt, p, ctx.inputCam && ctx.inputCam.camState);
    });

    // Register transparent VFX render pass at EARLY_Z_LAYERS.TRANSPARENT_VFX (70)
    engine.registerRenderPass("combat:vfx", engine.EARLY_Z_LAYERS.TRANSPARENT_VFX, (rPass) => {
      if (fb3d) {
        fb3d.draw(rPass, engine.gpu.globalBG);
      }
      if (alphaCount > 0 && alphaPipe) {
        rPass.setPipeline(alphaPipe);
        rPass.setVertexBuffer(0, quadVBO);
        rPass.setVertexBuffer(1, alphaInstVBO);
        rPass.draw(6, alphaCount);
      }
      if (addCount > 0 && additivePipe) {
        rPass.setPipeline(additivePipe);
        rPass.setVertexBuffer(0, quadVBO);
        rPass.setVertexBuffer(1, addInstVBO);
        rPass.draw(6, addCount);
      }
      if (crescentInkCount > 0 && crescentAlphaPipe && crescentTexBG) {
        rPass.setPipeline(crescentAlphaPipe);
        rPass.setBindGroup(1, crescentTexBG);
        rPass.setVertexBuffer(0, crescentVBO);
        rPass.setVertexBuffer(1, crescentInkVBO);
        rPass.draw(CRESCENT_VERTS, crescentInkCount);
      }
      if (crescentAddCount > 0 && crescentAddPipe && crescentTexBG) {
        rPass.setPipeline(crescentAddPipe);
        rPass.setBindGroup(1, crescentTexBG);
        rPass.setVertexBuffer(0, crescentVBO);
        rPass.setVertexBuffer(1, crescentAddVBO);
        rPass.draw(CRESCENT_VERTS, crescentAddCount);
      }
      if (crescentTopInkCount > 0 && crescentAlphaPipe && crescentTexBG) {
        rPass.setPipeline(crescentAlphaPipe);
        rPass.setBindGroup(1, crescentTexBG);
        rPass.setVertexBuffer(0, crescentVBO);
        rPass.setVertexBuffer(1, crescentTopInkVBO);
        rPass.draw(CRESCENT_VERTS, crescentTopInkCount);
      }
      if (trailVertCount > 0 && swordTrailPipe) {
        rPass.setPipeline(swordTrailPipe);
        rPass.setVertexBuffer(0, trailVBO);
        rPass.draw(trailVertCount);
      }
    });

    return {
      getActiveVfxCount: () => activeVfxCount,
      getKillCount: () => killCount,
    };
  }


