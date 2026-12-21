  // ================= engine/05_engine_core.js =================
  // ================= ENGINE: CORE LOOP, COMBAT FEEL, TELEMETRY & RECORDER =================
  async function createToramEngine(canvas) {
    const gpu = await initWebGPUCore(canvas);
    if (!gpu) return null;

    const hizOcclusion = createHiZOcclusionSystem(gpu);
    gpu.hizReadBGL = hizOcclusion.readBGL;
    gpu.hizReadBG = hizOcclusion.readBG;

    const hdrPostProcess = createHdrPostProcessSystem(gpu);
    const heroHybridMsaa = (gpu.sampleCount === 1) ? createHeroHybridMsaaSystem(gpu) : null;
    const heroHybridCallbacks = [];

    let csmEnabled = true;
    let heightFogEnabled = false;
    let charShadowEnabled = false;

    function setCSMEnabled(v) { csmEnabled = !!v; return csmEnabled; }
    function isCSMEnabled() { return csmEnabled; }
    function setHeightFogEnabled(v) { heightFogEnabled = !!v; return heightFogEnabled; }
    function isHeightFogEnabled() { return heightFogEnabled; }
    function setCharShadowEnabled(v) { charShadowEnabled = !!v; return charShadowEnabled; }
    function isCharShadowEnabled() { return charShadowEnabled; }
    function setPostFXEnabled(v) { hdrPostProcess.setEnabled(!!v); return hdrPostProcess.isEnabled(); }
    function isPostFXEnabled() { return hdrPostProcess.isEnabled(); }

    const optimizer = createRenderOptimizer((pr) => gpu.setPixelRatio(pr));
    const wallSys = createWallOcclusionSystem(64);
    const collisionSolver = createAdaptiveCollisionSolver({ arenaRadius: ARENA_RADIUS, maxAgents: 512 });
    const grassPushers = createGrassPusherSystem();
    const bucketizer = createDepthBucketizer();
    const crowdOcclusion = createCrowdOcclusionSystem(256);
    const pipelinePrewarmer = createPipelinePrewarmer(gpu.device);
    const inputCam = createInputAndCamera(canvas, wallSys);

    // 1:1 Lighting & Zone Tint state
    const activeLight = {
      sunDir: CFG.rendering.sunDir.slice(),
      lightRgb: hexToRgb3(CFG.rendering.monsoon.lightColor),
      shadowRgb: hexToRgb3(CFG.rendering.monsoon.shadowTint),
      fogRgb: hexToRgb3(CFG.rendering.monsoon.fogColor),
      fogDensity: CFG.rendering.monsoon.fogDensity,
      exposure: CFG.rendering.exposure,
      hasSceneShadow: 0.0,
      presetName: "monsoon",
    };
    const sLen = Math.hypot(activeLight.sunDir[0], activeLight.sunDir[1], activeLight.sunDir[2]) || 1;
    activeLight.sunDir[0] /= sLen; activeLight.sunDir[1] /= sLen; activeLight.sunDir[2] /= sLen;

    const zoneTint = [1.0, 1.0, 1.0];
    window.__ZONE_TINT_COLOR__ = zoneTint;
    window.setZoneTint = (r, g, b) => {
      zoneTint[0] = r; zoneTint[1] = g; zoneTint[2] = b;
      return [r, g, b];
    };

    function setGroundShaderPreset(name) {
      const p = GROUND_SHADER_PRESETS[name] || GROUND_SHADER_PRESETS.monsoon;
      activeLight.presetName = GROUND_SHADER_PRESETS[name] ? name : "monsoon";
      activeLight.lightRgb = hexToRgb3(p.lightColor);
      activeLight.shadowRgb = hexToRgb3(p.shadowTint);
      activeLight.fogRgb = hexToRgb3(p.fogColor);
      activeLight.fogDensity = p.fogDensity;
      if (p.zoneTint) {
        zoneTint[0] = p.zoneTint[0]; zoneTint[1] = p.zoneTint[1]; zoneTint[2] = p.zoneTint[2];
      }
      return activeLight.presetName;
    }
    window.setGroundShaderPreset = setGroundShaderPreset;

    // 1:1 combatFeel hitstop / slow-mo stepDt
    const combatFeel = {
      hitstopTimer: 0,
      timeScale: 1.0,
      triggerHitstop(sec) { this.hitstopTimer = Math.max(this.hitstopTimer, sec || 0.06); },
      stepDt(rawDt) {
        if (this.hitstopTimer > 0) {
          this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
          return rawDt * 0.08;
        }
        return rawDt * this.timeScale;
      },
    };
    window.combatFeel = combatFeel;
    window.setTimeScale = (s) => {
      const v = Math.max(0.05, Math.min(2.0, Number(s) || 1.0));
      combatFeel.timeScale = v;
      return v;
    };

    // Preallocated zero-GC per-frame math & uniform staging buffers
    const proj = new Float32Array(16);
    const view = new Float32Array(16);
    const vp = new Float32Array(16);
    const invVp = new Float32Array(16);
    const frustumPlanes = new Float32Array(24);
    // God-View Frustum Culling Debug Camera state ("off" | "follow" | "freeze")
    let godViewMode = "off";
    const frozenFrustumPlanes = new Float32Array(24);
    const frozenVp = new Float32Array(16);
    const frozenView = new Float32Array(16);
    const playerView = new Float32Array(16);
    const playerVp = new Float32Array(16);
    const frozenEye = [0, 0, 0];
    const frozenLook = [0, 0, 0];
    const frozenForward = [0, 0, 1];
    const godEye = [0, 0, 0];
    const godLook = [0, 0, 0];
    const FRUSTUM_LINE_VERT_COUNT = 72; // 12 frustum + 3 eye cross + 1 player tether + 20 ground footprint = 36 lines = 72 verts
    const frustumLineVerts = new Float32Array(FRUSTUM_LINE_VERT_COUNT * 6);
    const frustumLineBuf = gpu.device.createBuffer({
      label: "GodViewFrustumLineVBO",
      size: frustumLineVerts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    const frustumPipeLayout = gpu.device.createPipelineLayout({
      label: "GodViewFrustumPipeLayout",
      bindGroupLayouts: [gpu.globalBGL],
    });
    const frustumShaderMod = gpu.device.createShaderModule({
      label: "DebugFrustumWGSL",
      code: WGSL.debugFrustum,
    });
    const frustumPipe = gpu.device.createRenderPipeline({
      label: "GodViewFrustumPipe",
      layout: frustumPipeLayout,
      vertex: {
        module: frustumShaderMod,
        entryPoint: "vsMain",
        buffers: [{
          arrayStride: 24,
          stepMode: "vertex",
          attributes: [
            { shaderLocation: 0, offset: 0, format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x3" },
          ],
        }],
      },
      fragment: {
        module: frustumShaderMod,
        entryPoint: "fsMain",
        targets: [{ format: gpu.format }],
      },
      primitive: { topology: "line-list" },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "always" },
      multisample: { count: gpu.sampleCount },
    });

    // Pre-allocated scratch for zero-allocation frustum wireframe assembly (8 corners * 3 = 24 floats)
    const _fc = new Float32Array(24);
    function buildFrustumWireframe(aspect, eyeSrc, lookSrc) {
      const ex = eyeSrc[0], ey = eyeSrc[1], ez = eyeSrc[2];
      const fx = lookSrc[0] - ex, fy = lookSrc[1] - ey, fz = lookSrc[2] - ez;
      const fLen = Math.hypot(fx, fy, fz) || 1;
      const fwX = fx / fLen, fwY = fy / fLen, fwZ = fz / fLen;
      const rLen = Math.hypot(-fwZ, fwX) || 1;
      const rX = -fwZ / rLen, rZ = fwX / rLen;
      const uX = -rZ * fwY, uY = rZ * fwX - rX * fwZ, uZ = rX * fwY;

      const tanHalf = Math.tan(((CFG.camera.fovDeg * Math.PI) / 180) * 0.5);
      const nearD = 0.45;
      const farD = Math.min(58.0, CFG.camera.far);
      const nh = nearD * tanHalf, nw = nh * aspect;
      const fh = farD * tanHalf, fw = fh * aspect;

      // Write 8 corners directly into _fc: 0=ntl, 1=ntr, 2=nbl, 3=nbr, 4=ftl, 5=ftr, 6=fbl, 7=fbr
      function setCorner(ci, dist, sx, sy) {
        const o = ci * 3;
        _fc[o]     = ex + fwX * dist + rX * sx + uX * sy;
        _fc[o + 1] = ey + fwY * dist + uY * sy;
        _fc[o + 2] = ez + fwZ * dist + rZ * sx + uZ * sy;
      }
      setCorner(0, nearD, -nw,  nh); setCorner(1, nearD,  nw,  nh);
      setCorner(2, nearD, -nw, -nh); setCorner(3, nearD,  nw, -nh);
      setCorner(4, farD,  -fw,  fh); setCorner(5, farD,   fw,  fh);
      setCorner(6, farD,  -fw, -fh); setCorner(7, farD,   fw, -fh);

      let vi = 0;
      function pushSeg6(ax, ay, az, bx, by, bz, r, g, bl) {
        frustumLineVerts[vi++] = ax; frustumLineVerts[vi++] = ay; frustumLineVerts[vi++] = az;
        frustumLineVerts[vi++] = r;  frustumLineVerts[vi++] = g;  frustumLineVerts[vi++] = bl;
        frustumLineVerts[vi++] = bx; frustumLineVerts[vi++] = by; frustumLineVerts[vi++] = bz;
        frustumLineVerts[vi++] = r;  frustumLineVerts[vi++] = g;  frustumLineVerts[vi++] = bl;
      }
      function pushCornerSeg(a, b, r, g, bl) {
        const oa = a * 3, ob = b * 3;
        pushSeg6(_fc[oa], _fc[oa + 1], _fc[oa + 2], _fc[ob], _fc[ob + 1], _fc[ob + 2], r, g, bl);
      }
      // Near plane (bright cyan)
      pushCornerSeg(0, 1, 0.25, 0.92, 1.0); pushCornerSeg(1, 3, 0.25, 0.92, 1.0);
      pushCornerSeg(3, 2, 0.25, 0.92, 1.0); pushCornerSeg(2, 0, 0.25, 0.92, 1.0);
      // Far plane (bright gold)
      pushCornerSeg(4, 5, 1.0, 0.88, 0.22); pushCornerSeg(5, 7, 1.0, 0.88, 0.22);
      pushCornerSeg(7, 6, 1.0, 0.88, 0.22); pushCornerSeg(6, 4, 1.0, 0.88, 0.22);
      // 4 Frustum rays (warm yellow-gold)
      pushCornerSeg(0, 4, 1.0, 0.78, 0.15); pushCornerSeg(1, 5, 1.0, 0.78, 0.15);
      pushCornerSeg(2, 6, 1.0, 0.78, 0.15); pushCornerSeg(3, 7, 1.0, 0.78, 0.15);
      // Eye origin cross (bright crimson-pink)
      const s = 0.75;
      pushSeg6(ex - s, ey, ez, ex + s, ey, ez, 1.0, 0.28, 0.45);
      pushSeg6(ex, ey - s, ez, ex, ey + s, ez, 1.0, 0.28, 0.45);
      pushSeg6(ex, ey, ez - s, ex, ey, ez + s, 1.0, 0.28, 0.45);
      // Camera-to-Player tether line (bright magenta)
      pushSeg6(ex, ey, ez, lookSrc[0], lookSrc[1], lookSrc[2], 1.0, 0.28, 0.92);
      // Ground-projected frustum footprint (neon lime, zero heap allocations)
      const hFwdLen = Math.hypot(fwX, fwZ) || 1;
      const hFwdX = fwX / hFwdLen, hFwdZ = fwZ / hFwdLen;
      const steps = 8;
      for (let side = -1; side <= 1; side += 2) {
        let px0 = 0, py0 = 0, pz0 = 0;
        for (let k = 0; k <= steps; k++) {
          const d = nearD + (farD - nearD) * (k / steps);
          const halfW = d * tanHalf * aspect;
          const gx = ex + hFwdX * d + rX * (side * halfW);
          const gz = ez + hFwdZ * d + rZ * (side * halfW);
          const gy = getTerrainHeight(gx, gz) + 0.25;
          if (k > 0) pushSeg6(px0, py0, pz0, gx, gy, gz, 0.22, 1.0, 0.45);
          px0 = gx; py0 = gy; pz0 = gz;
        }
      }
      const farHalfW = farD * tanHalf * aspect;
      let fx0 = 0, fy0 = 0, fz0 = 0;
      for (let k = 0; k <= 4; k++) {
        const sLerp = -1.0 + 2.0 * (k / 4);
        const gx = ex + hFwdX * farD + rX * (sLerp * farHalfW);
        const gz = ez + hFwdZ * farD + rZ * (sLerp * farHalfW);
        const gy = getTerrainHeight(gx, gz) + 0.25;
        if (k > 0) pushSeg6(fx0, fy0, fz0, gx, gy, gz, 0.22, 1.0, 0.45);
        fx0 = gx; fy0 = gy; fz0 = gz;
      }

      gpu.device.queue.writeBuffer(frustumLineBuf, 0, frustumLineVerts);
    }

    function setGodViewMode(mode) {
      const next = (mode === "follow" || mode === "freeze") ? mode : "off";
      const aspect = canvas.width / Math.max(1, canvas.height);
      if (next === "freeze" && godViewMode !== "freeze") {
        // Invalidate Hi-Z so switching into Freeze GodCam never culls against stale depth
        hizOcclusion.invalidate();
        // Snapshot current player camera frustum, matrices & origin
        mat4Perspective(proj, (CFG.camera.fovDeg * Math.PI) / 180, aspect, CFG.camera.near, CFG.camera.far);
        mat4LookAt(playerView, inputCam.camState.eye, inputCam.camState.look, upVec);
        mat4Mul(playerVp, proj, playerView);
        extractFrustumPlanes(frozenFrustumPlanes, playerVp);
        frozenVp.set(playerVp);
        frozenView.set(playerView);
        frozenEye[0] = inputCam.camState.eye[0];
        frozenEye[1] = inputCam.camState.eye[1];
        frozenEye[2] = inputCam.camState.eye[2];
        frozenLook[0] = inputCam.camState.look[0];
        frozenLook[1] = inputCam.camState.look[1];
        frozenLook[2] = inputCam.camState.look[2];
        frozenForward[0] = inputCam.camState.forward[0];
        frozenForward[1] = inputCam.camState.forward[1];
        frozenForward[2] = inputCam.camState.forward[2];
        buildFrustumWireframe(aspect, frozenEye, frozenLook);
      } else if (next === "follow") {
        // Invalidate Hi-Z so moving around in Follow GodCam never culls against stale depth
        hizOcclusion.invalidate();
        buildFrustumWireframe(aspect, inputCam.camState.eye, inputCam.camState.look);
      } else if (next === "off" && godViewMode !== "off") {
        hizOcclusion.invalidate();
      }
      godViewMode = next;
      return godViewMode;
    }

    function setGodViewEnabled(enabled) {
      return setGodViewMode(enabled ? "follow" : "off") !== "off";
    }

    function getGodViewMode() { return godViewMode; }
    function isGodViewEnabled() { return godViewMode !== "off"; }
    function getCullEye() { return godViewMode === "freeze" ? frozenEye : inputCam.camState.eye; }

    function drawGodViewFrustum(rPass) {
      rPass.setPipeline(frustumPipe);
      rPass.setBindGroup(0, gpu.globalBG);
      rPass.setVertexBuffer(0, frustumLineBuf);
      rPass.draw(FRUSTUM_LINE_VERT_COUNT, 1, 0, 0);
    }
    const upVec = [0, 1, 0];
    const uData = new Float32Array(108); // 432 bytes
    const shadowLightView = new Float32Array(16);
    const shadowLightProj = new Float32Array(16);
    const shadowLightVP0 = new Float32Array(16);
    const shadowLightVP1 = new Float32Array(16);
    const shadowData = new Float32Array(40); // 160 bytes: lightViewProj0 (16) + lightViewProj1 (16) + shadowParams (4) + extraParams (4)
    const shadowEye = [0, 0, 0];
    const shadowTarget = [0, 0, 0];
    const shadowUp = [0, 1, 0];

    function computeSnappedLightVP(outVP, halfExtent, sd, px, py, pz) {
      shadowTarget[0] = px; shadowTarget[1] = py; shadowTarget[2] = pz;
      shadowEye[0] = px + sd[0] * 60.0;
      shadowEye[1] = py + sd[1] * 60.0;
      shadowEye[2] = pz + sd[2] * 60.0;
      if (Math.abs(sd[1]) > 0.98) {
        shadowUp[0] = 0; shadowUp[1] = 0; shadowUp[2] = 1;
      } else {
        shadowUp[0] = 0; shadowUp[1] = 1; shadowUp[2] = 0;
      }
      mat4LookAt(shadowLightView, shadowEye, shadowTarget, shadowUp);
      const texelWorldSize = (2.0 * halfExtent) / gpu.dirShadowSize;
      shadowLightView[12] = Math.round(shadowLightView[12] / texelWorldSize) * texelWorldSize;
      shadowLightView[13] = Math.round(shadowLightView[13] / texelWorldSize) * texelWorldSize;
      mat4Ortho(shadowLightProj, -halfExtent, halfExtent, -halfExtent, halfExtent, 0.5, 140.0);
      mat4Mul(outVP, shadowLightProj, shadowLightView);
    }

    // Subsystems registered by game layer
    const fixedUpdateHooks = [];
    const updateHooks = [];
    const computeHooks = [];
    const shadowPassCallbacks = [];
    const zPrePassCallbacks = [];
    let csm1Valid = false;
    let csm1Age = 99;
    let csm1CenterX = 0, csm1CenterY = 0, csm1CenterZ = 0;
    let csm1SunX = 0, csm1SunY = 0, csm1SunZ = 0;
    let csm1ShouldRenderThisFrame = true;
    let csm1SkippedCount = 0;

    let hizPrevEyeX = 1e9, hizPrevEyeY = 1e9, hizPrevEyeZ = 1e9;
    let hizPrevTgtX = 1e9, hizPrevTgtY = 1e9, hizPrevTgtZ = 1e9;
    let hizPrevW = 0, hizPrevH = 0;
    let hizSkipStreak = 99;
    let hizSkippedCount = 0;
    // Zero-alloc dirty-check snapshots for uniform buffers that stay constant when stationary
    let prevPusherData = null;
    let prevPusherValid = false;
    const prevShadowVP0 = new Float32Array(16);
    let prevShadowVP0Valid = false;
    const prevShadowData = new Float32Array(40);
    let prevShadowDataValid = false;
    function floatsChanged(prev, next) {
      for (let i = 0; i < next.length; i++) {
        if (prev[i] !== next[i]) return true;
      }
      return false;
    }
    const postSubmitHooks = [];
    const telemetryHooks = [];
    let grassTotalGetter = () => 0;

    function registerFixedUpdate(fn) { fixedUpdateHooks.push(fn); }
    function registerUpdate(fn) { updateHooks.push(fn); }
    function registerComputePass(fn) { computeHooks.push(fn); }
    function registerShadowPass(fn) { shadowPassCallbacks.push(fn); }
    function registerZPrePass(fn) { if (typeof fn === "function") zPrePassCallbacks.push(fn); }
    function registerHeroHybridPass(fn) { if (typeof fn === "function") heroHybridCallbacks.push(fn); }
    function registerRenderPass(id, layer, fn) { bucketizer.register(id, layer, fn); }
    function registerPostSubmit(fn) { postSubmitHooks.push(fn); }
    function registerTelemetry(fn) { telemetryHooks.push(fn); }
    function setGrassCountProvider(fn) { grassTotalGetter = fn; }

    // Decoupled Fixed Timestep Accumulator (60 Hz sim, capped substeps)
    const FIXED_DT = 1.0 / 60.0;
    const MAX_SUBSTEPS = 3;
    let fixedAccum = 0;

    // Non-Blocking 3-Slot Ring Buffer GPU Timestamp-Query Profiler (disabled by default = 0% overhead)
    const PROF_BASE_QUERIES = 12; // 6 top-level passes * 2 timestamps
    const PROF_MAX_SUBPASSES = 32; // up to 32 individual registered render passes
    const PROF_QUERY_COUNT = PROF_BASE_QUERIES + PROF_MAX_SUBPASSES * 2; // 76
    const PROF_RING_SLOTS = 3;
    const PROF_BYTES = 768; // 256-byte aligned (>= 76 * 8 = 608 bytes)
    let profilerEnabled = false;
    let profQuerySet = null;
    const profResolveBufs = [null, null, null];
    const profReadbackBufs = [null, null, null];
    const profMappingInFlight = [false, false, false];
    const profWrittenMask = [0, 0, 0];
    const profSubCount = [0, 0, 0];
    const profSubIds = [[], [], []];
    const profSubSplitUsed = [false, false, false];
    let profRingCursor = 0;

    // Pass indices: 0=Cull(0,1), 1=Shadow(2,3), 2=Main(4,5), 3=HiZ(6,7), 4=HDR(8,9), 5=ZPre(10,11)
    const gpuPassMs = { cull: 0, shadow: 0, main: 0, hiz: 0, hdr: 0, zpre: 0, total: 0 };
    const cpuMs = { fixedStepMs: 0, updateMs: 0, uniformsMs: 0, encodeSubmitMs: 0, cpuFrameMs: 0 };
    const subPassGpuMs = Object.create(null);
    const subPassCpuMs = Object.create(null);
    let subPassOrder = [];
    let subPassSplitActive = false;
    let boundStatus = "Balanced";

    function ensureProfilerResources() {
      if (!gpu.hasTimestampQuery || profQuerySet) return;
      try {
        profQuerySet = gpu.device.createQuerySet({
          label: "ToramProfilerTimestamps10",
          type: "timestamp",
          count: PROF_QUERY_COUNT,
        });
        for (let s = 0; s < PROF_RING_SLOTS; s++) {
          profResolveBufs[s] = gpu.device.createBuffer({
            label: "ToramProfResolve_" + s,
            size: PROF_BYTES,
            usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
          });
          profReadbackBufs[s] = gpu.device.createBuffer({
            label: "ToramProfReadback_" + s,
            size: PROF_BYTES,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
        }
      } catch (e) {
        console.warn("[Profiler] Failed to allocate timestamp query resources:", e);
        profQuerySet = null;
      }
    }

    function setProfilerEnabled(v) {
      profilerEnabled = !!v;
      if (profilerEnabled) ensureProfilerResources();
      return profilerEnabled;
    }
    function isProfilerEnabled() { return profilerEnabled; }

    function decodeTimestampSlot(slot) {
      const readBuf = profReadbackBufs[slot];
      const mask = profWrittenMask[slot];
      if (!readBuf || profMappingInFlight[slot]) return;
      profMappingInFlight[slot] = true;
      readBuf.mapAsync(GPUMapMode.READ).then(() => {
        try {
          const range = readBuf.getMappedRange(0, PROF_QUERY_COUNT * 8);
          const ts = new BigUint64Array(range);
          const ema = 0.15;
          const keys = ["cull", "shadow", "main", "hiz", "hdr", "zpre"];
          let total = 0;
          for (let p = 0; p < 6; p++) {
            if ((mask & (1 << p)) !== 0) {
              const start = ts[p * 2];
              const end = ts[p * 2 + 1];
              if (end >= start) {
                const ms = Number(end - start) * 1e-6;
                if (Number.isFinite(ms) && ms >= 0 && ms < 1000) {
                  gpuPassMs[keys[p]] = gpuPassMs[keys[p]] > 0 ? (gpuPassMs[keys[p]] * (1 - ema) + ms * ema) : ms;
                }
              }
            } else {
              gpuPassMs[keys[p]] *= (1 - ema);
            }
            total += gpuPassMs[keys[p]];
          }
          // Decode per-pass GPU timestamps when Main pass was split for profiling
          if (profSubSplitUsed[slot]) {
            const subN = Math.min(profSubCount[slot], PROF_MAX_SUBPASSES);
            const ids = profSubIds[slot];
            let subSum = 0;
            for (let si = 0; si < subN; si++) {
              const id = ids[si];
              if (!id) continue;
              const start = ts[PROF_BASE_QUERIES + si * 2];
              const end = ts[PROF_BASE_QUERIES + si * 2 + 1];
              if (end >= start) {
                const ms = Number(end - start) * 1e-6;
                if (Number.isFinite(ms) && ms >= 0 && ms < 1000) {
                  subPassGpuMs[id] = subPassGpuMs[id] > 0 ? (subPassGpuMs[id] * (1 - ema) + ms * ema) : ms;
                  subSum += subPassGpuMs[id];
                }
              }
            }
            if ((mask & (1 << 2)) === 0 && subSum > 0) {
              gpuPassMs.main = gpuPassMs.main > 0 ? (gpuPassMs.main * (1 - ema) + subSum * ema) : subSum;
              total += gpuPassMs.main;
            }
          }
          gpuPassMs.total = total;
        } finally {
          try { readBuf.unmap(); } catch (_) {}
          profMappingInFlight[slot] = false;
        }
      }).catch(() => {
        try { readBuf.unmap(); } catch (_) {}
        profMappingInFlight[slot] = false;
      });
    }

    function getProfilerStats() {
      const vram = gpu.getVramStats ? gpu.getVramStats() : { buffersBytes: 0, texturesBytes: 0, totalBytes: 0, bufferCount: 0, textureCount: 0 };
      const passBreakdown = [];
      for (let i = 0; i < subPassOrder.length; i++) {
        const id = subPassOrder[i];
        passBreakdown.push({
          id,
          gpuMs: subPassGpuMs[id] || 0,
          cpuMs: subPassCpuMs[id] || 0,
        });
      }
      passBreakdown.sort((a, b) => {
        const va = subPassSplitActive ? a.gpuMs : a.cpuMs;
        const vb = subPassSplitActive ? b.gpuMs : b.cpuMs;
        return vb - va;
      });
      return {
        enabled: profilerEnabled,
        passBreakdown,
        subPassSplitActive,
        aaMode: gpu.aaMode || (gpu.sampleCount > 1 ? "msaa4" : "off"),
        sampleCount: gpu.sampleCount,
        msaaTransient: !!(gpu.hasTransientAttachment && gpu.hasTransientAttachment()),
        renderW: canvas.width,
        renderH: canvas.height,
        pixelRatio: gpu.getPixelRatio ? gpu.getPixelRatio() : 1,
        hasTimestampQuery: !!gpu.hasTimestampQuery,
        fixedStepMs: cpuMs.fixedStepMs,
        updateMs: cpuMs.updateMs,
        uniformsMs: cpuMs.uniformsMs,
        encodeSubmitMs: cpuMs.encodeSubmitMs,
        cpuFrameMs: cpuMs.cpuFrameMs,
        gpuCullMs: gpuPassMs.cull,
        gpuShadowMs: gpuPassMs.shadow,
        gpuZPreMs: gpuPassMs.zpre,
        gpuMainMs: gpuPassMs.main,
        gpuHiZMs: gpuPassMs.hiz,
        gpuHdrMs: gpuPassMs.hdr,
        gpuTotalMs: gpuPassMs.total,
        boundStatus,
        vram,
      };
    }

    function updateCameraMatrices() {
      const aspect = canvas.width / Math.max(1, canvas.height);
      mat4Perspective(proj, (CFG.camera.fovDeg * Math.PI) / 180, aspect, CFG.camera.near, CFG.camera.far);
      if (godViewMode === "follow") {
        // Live Follow God-View: frustum cone & culling stay attached to the Player camera every frame!
        mat4LookAt(playerView, inputCam.camState.eye, inputCam.camState.look, upVec);
        mat4Mul(playerVp, proj, playerView);
        extractFrustumPlanes(frustumPlanes, playerVp);
        buildFrustumWireframe(aspect, inputCam.camState.eye, inputCam.camState.look);
        const cx = inputCam.camState.look[0] + inputCam.camState.forward[0] * 14.0;
        const cy = inputCam.camState.look[1] + 1.5;
        const cz = inputCam.camState.look[2] + inputCam.camState.forward[2] * 14.0;
        const orbitDist = 24.0 + (inputCam.camState.distance || 5.8) * 4.2;
        const orbitYaw = (inputCam.camState.yaw || 0) + 0.55;
        const elev = Math.max(14.0, Math.min(68.0, 26.0 + (inputCam.camState.pitch || 0.22) * 26.0));
        godLook[0] = cx; godLook[1] = cy; godLook[2] = cz;
        godEye[0] = cx + Math.sin(orbitYaw) * orbitDist;
        godEye[1] = cy + elev;
        godEye[2] = cz + Math.cos(orbitYaw) * orbitDist;
        mat4LookAt(view, godEye, godLook, upVec);
        mat4Mul(vp, proj, view);
        mat4Invert(invVp, vp);
      } else if (godViewMode === "freeze") {
        // Freeze-Frustum God-View: orbit high above the frozen frustum while keeping frustumPlanes & Hi-Z frozen
        const cx = frozenEye[0] + frozenForward[0] * 18.0;
        const cy = frozenEye[1] + 2.0;
        const cz = frozenEye[2] + frozenForward[2] * 18.0;
        const orbitDist = 26.0 + (inputCam.camState.distance || 5.8) * 4.5;
        const orbitYaw = (inputCam.camState.yaw || 0) + 0.65;
        const elev = Math.max(14.0, Math.min(68.0, 28.0 + (inputCam.camState.pitch || 0.22) * 26.0));
        godLook[0] = cx; godLook[1] = cy; godLook[2] = cz;
        godEye[0] = cx + Math.sin(orbitYaw) * orbitDist;
        godEye[1] = cy + elev;
        godEye[2] = cz + Math.cos(orbitYaw) * orbitDist;
        mat4LookAt(view, godEye, godLook, upVec);
        mat4Mul(vp, proj, view);
        mat4Invert(invVp, vp);
        frustumPlanes.set(frozenFrustumPlanes);
      } else {
        mat4LookAt(view, inputCam.camState.eye, inputCam.camState.look, upVec);
        mat4Mul(vp, proj, view);
        mat4Invert(invVp, vp);
        extractFrustumPlanes(frustumPlanes, vp);
      }
      return aspect;
    }

    function uploadGlobalUniforms(elapsed, skyRotY) {
      const preset = optimizer.getPreset();

      uData.set(vp, 0);
      uData.set(invVp, 16);
      uData.set(view, 32);
      // camPos (48..51) — frozen in God-View so GPU grass/monster distance culling stays locked to player camera
      const activeEye = godViewMode === "freeze" ? frozenEye : inputCam.camState.eye;
      const activeFwd = godViewMode === "freeze" ? frozenForward : inputCam.camState.forward;
      uData[48] = activeEye[0];
      uData[49] = activeEye[1];
      uData[50] = activeEye[2];
      uData[51] = skyRotY;
      // camForward + frustumMargin (52..55)
      uData[52] = activeFwd[0];
      uData[53] = activeFwd[1];
      uData[54] = activeFwd[2];
      uData[55] = preset.frustumMargin;
      // sunDir (56..59)
      uData[56] = activeLight.sunDir[0];
      uData[57] = activeLight.sunDir[1];
      uData[58] = activeLight.sunDir[2];
      uData[59] = 0.0;
      // lightColor + exposure (60..63)
      uData[60] = activeLight.lightRgb[0];
      uData[61] = activeLight.lightRgb[1];
      uData[62] = activeLight.lightRgb[2];
      uData[63] = activeLight.exposure;
      // shadowTint + fogDensity (64..67)
      uData[64] = activeLight.shadowRgb[0];
      uData[65] = activeLight.shadowRgb[1];
      uData[66] = activeLight.shadowRgb[2];
      uData[67] = activeLight.fogDensity;
      // fogColor + hasSceneShadow (68..71)
      uData[68] = activeLight.fogRgb[0];
      uData[69] = activeLight.fogRgb[1];
      uData[70] = activeLight.fogRgb[2];
      uData[71] = activeLight.hasSceneShadow;
      // zoneTint + elapsed (72..75)
      uData[72] = zoneTint[0];
      uData[73] = zoneTint[1];
      uData[74] = zoneTint[2];
      uData[75] = elapsed;
      // playerPos + uTimeScaled (76..79)
      uData[76] = inputCam.playerPos.x;
      uData[77] = inputCam.playerPos.y;
      uData[78] = inputCam.playerPos.z;
      uData[79] = elapsed * 1.45;
      // cullParams (80..83)
      uData[80] = grassTotalGetter();
      uData[81] = (typeof window.__GRASS_2D_DIST__ === "number") ? window.__GRASS_2D_DIST__ : preset.grassCullDist;
      uData[82] = preset.frustumCull ? 1.0 : 0.0;
      uData[83] = grassPushers.getActiveCount();
      // frustumPlanes (84..107)
      uData.set(frustumPlanes, 84);

      gpu.device.queue.writeBuffer(gpu.uniformBuf, 0, uData);
      const _pusherBufData = grassPushers.getBufferData();
      if (!prevPusherData || prevPusherData.length !== _pusherBufData.length) {
        prevPusherData = new Float32Array(_pusherBufData.length);
        prevPusherValid = false;
      }
      if (!prevPusherValid || floatsChanged(prevPusherData, _pusherBufData)) {
        prevPusherData.set(_pusherBufData);
        prevPusherValid = true;
        gpu.device.queue.writeBuffer(gpu.pusherBuf, 0, _pusherBufData);
      }

      // Texel-snapped 2-Cascade directional shadow ortho projections centered on playerPos
      const sd = activeLight.sunDir;
      const px = inputCam.playerPos.x;
      const py = inputCam.playerPos.y;
      const pz = inputCam.playerPos.z;
      const halfExtent0 = IS_MOBILE ? 10.0 : 13.0;
      const halfExtent1 = IS_MOBILE ? 28.0 : 42.0;
      computeSnappedLightVP(shadowLightVP0, halfExtent0, sd, px, py, pz);
      const dx1 = px - csm1CenterX, dy1 = py - csm1CenterY, dz1 = pz - csm1CenterZ;
      const sunMoved = (Math.abs(sd[0] - csm1SunX) + Math.abs(sd[1] - csm1SunY) + Math.abs(sd[2] - csm1SunZ)) > 1e-4;
      const _psCsm = optimizer.getPowerState();
      const csm1MaxAge = _psCsm.idleActive ? 8 : ((_psCsm.thermalThrottling || _psCsm.lowBatteryEco) ? 5 : 2);
      csm1ShouldRenderThisFrame = !csmEnabled || (!csm1Valid || csm1Age >= csm1MaxAge || (dx1 * dx1 + dy1 * dy1 + dz1 * dz1) >= 0.25 || sunMoved);
      if (csm1ShouldRenderThisFrame) {
        csm1CenterX = px; csm1CenterY = py; csm1CenterZ = pz;
        csm1SunX = sd[0]; csm1SunY = sd[1]; csm1SunZ = sd[2];
        csm1Age = 0;
        csm1Valid = true;
        computeSnappedLightVP(shadowLightVP1, halfExtent1, sd, px, py, pz);
      } else {
        csm1Age++;
        csm1SkippedCount++;
      }

      shadowData.set(shadowLightVP0, 0);
      shadowData.set(shadowLightVP1, 16);
      shadowData[32] = 1.0 / gpu.dirShadowSize;        // invMapSize
      shadowData[33] = 0.00045;                        // depthBias
      shadowData[34] = 0.56;                           // shadowStrength (crisp rich shadows for hero & dummies)
      shadowData[35] = csmEnabled ? 1.0 : 0.0;         // csmEnabled
      const c0BoundR = halfExtent0 * 1.42 + 0.5;
      const c1BoundR = halfExtent1 * 1.42 + 1.2;
      shadowData[36] = heightFogEnabled ? 1.0 : 0.0;   // heightFogEnabled
      shadowData[37] = charShadowEnabled ? 1.0 : 0.0;  // charShadowEnabled
      shadowData[38] = c0BoundR * c0BoundR;            // csm0PerpRadiusSq (early-out bound)
      shadowData[39] = c1BoundR * c1BoundR;            // csm1PerpRadiusSq (early-out bound)

      if (!prevShadowVP0Valid || floatsChanged(prevShadowVP0, shadowLightVP0)) {
        prevShadowVP0.set(shadowLightVP0);
        prevShadowVP0Valid = true;
        gpu.device.queue.writeBuffer(gpu.shadowCascadeBuf0, 0, shadowLightVP0);
      }
      if (csm1ShouldRenderThisFrame) {
        gpu.device.queue.writeBuffer(gpu.shadowCascadeBuf1, 0, shadowLightVP1);
      }
      if (!prevShadowDataValid || floatsChanged(prevShadowData, shadowData)) {
        prevShadowData.set(shadowData);
        prevShadowDataValid = true;
        gpu.device.queue.writeBuffer(gpu.shadowUniformBuf, 0, shadowData);
      }
    }

    function writeGlobalUniforms(elapsed, skyRotY) {
      updateCameraMatrices();
      uploadGlobalUniforms(elapsed, skyRotY);
    }

    // 1:1 1080p60 MediaRecorder (16 Mbps video)
    let mediaRecorder = null;
    let recChunks = [];
    function startRecording() {
      if (mediaRecorder && mediaRecorder.state === "recording") return false;
      if (!canvas.captureStream || typeof MediaRecorder === "undefined") return false;
      const stream = canvas.captureStream(60);
      const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      recChunks = [];
      mediaRecorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: 16_000_000,
        audioBitsPerSecond: 192_000,
      });
      mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) recChunks.push(e.data); };
      mediaRecorder.onstop = () => {
        const blob = new Blob(recChunks, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "toram_v2_webgpu_60fps.webm";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      };
      mediaRecorder.start(250);
      return true;
    }
    function stopRecording() {
      if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder.stop();
        return true;
      }
      return false;
    }
    function isRecording() { return !!(mediaRecorder && mediaRecorder.state === "recording"); }

    // 1:1 Main Loop: visibilitychange clock reset, VSync pacing, rawDt<=0.05, smoothDt(20), 4 Hz dirty HUD
    let running = false;
    let prevT = performance.now();
    let smoothDt = 0.016;
    let skyRotY = 0;
    let frameIndex = 0;
    let prevActX = 1e9, prevActY = 1e9, prevActZ = 1e9;
    let hudAccum = 0;

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        const now = performance.now();
        prevT = now;
        optimizer.resetClock(now);
        hizOcclusion.invalidate();
      }
    });

    const frameCtx = {
      gpu, hizOcclusion, hdrPostProcess, optimizer, wallSys, collisionSolver, grassPushers, crowdOcclusion, getCullEye,
      shadowCascade: { index: 0, cx: 0, cz: 0, halfExtent: 13.0 },
      pipelinePrewarmer, engineTags, optEngine: null, inputCam,
      proj, view, vp, invVp, frustumPlanes, frameIndex: 0, dt: 0.016, elapsed: 0, fixedAlpha: 0,
      computeTimestampWrites: null,
    };

    function stepFrame(now) {
      if (!running) return;
      requestAnimationFrame(stepFrame);

      if (document.hidden || !optimizer.shouldRenderFrame(now)) return;

      const rawMs = now - prevT;
      prevT = now;
      const rawDt = Math.min(Math.max(rawMs * 0.001, 0.001), 0.05);
      smoothDt = dampVal(smoothDt, rawDt, rawDt, 20.0);
      const safeDt = Number.isFinite(smoothDt) ? clamp(smoothDt, 0.0, 0.1) : 0.016;
      const simDt = combatFeel.stepDt(safeDt);
      const elapsed = now * 0.001;

      optimizer.recordFrame(rawMs, safeDt);
      skyRotY = (skyRotY + simDt * CFG.rendering.sky.rotSpeed) % TAU;

      inputCam.update(simDt);
      const _ap = inputCam.playerPos;
      const _dxA = _ap.x - prevActX, _dyA = _ap.y - prevActY, _dzA = _ap.z - prevActZ;
      if ((_dxA * _dxA + _dyA * _dyA + _dzA * _dzA) > 1e-6 || _ap.attackTimer > 0 || _ap.dashTimer > 0) {
        prevActX = _ap.x; prevActY = _ap.y; prevActZ = _ap.z;
        optimizer.wakePowerGovernor();
      }
      const aspect = updateCameraMatrices();
      const cullVp = godViewMode === "freeze" ? frozenVp : (godViewMode === "follow" ? playerVp : vp);
      const cullView = godViewMode === "freeze" ? frozenView : (godViewMode === "follow" ? playerView : view);
      updatePredictiveFrustum(
        godViewMode === "freeze" ? frozenEye : inputCam.camState.eye,
        godViewMode === "freeze" ? frozenForward : inputCam.camState.forward,
        CFG.camera.fovDeg,
        aspect,
        CFG.camera.near,
        CFG.camera.far,
        cullVp,
        godViewMode === "freeze" ? 0.0 : simDt
      );
      crowdOcclusion.beginFrame(cullVp, cullView);
      if (optimizer.resetCounters) optimizer.resetCounters();
      frameCtx.frameIndex = frameIndex;
      frameCtx.elapsed = elapsed;
      if (frameCtx.optEngine && typeof frameCtx.optEngine.beginFrame === "function") {
        frameCtx.optEngine.beginFrame(frameCtx);
      }

      // Decoupled Fixed Timestep Accumulator (60 Hz fixed update, capped substeps)
      const tCpu0 = profilerEnabled ? performance.now() : 0;
      fixedAccum += Math.min(simDt, FIXED_DT * MAX_SUBSTEPS);
      if (fixedUpdateHooks.length > 0) {
        let steps = 0;
        frameCtx.dt = FIXED_DT;
        while (fixedAccum >= FIXED_DT && steps < MAX_SUBSTEPS) {
          for (let i = 0; i < fixedUpdateHooks.length; i++) fixedUpdateHooks[i](frameCtx);
          fixedAccum -= FIXED_DT;
          steps++;
        }
      } else {
        fixedAccum %= FIXED_DT;
      }
      const tCpu1 = profilerEnabled ? performance.now() : 0;
      frameCtx.fixedAlpha = fixedAccum / FIXED_DT;
      frameCtx.dt = simDt;

      for (let i = 0; i < updateHooks.length; i++) updateHooks[i](frameCtx);
      const tCpu2 = profilerEnabled ? performance.now() : 0;

      uploadGlobalUniforms(elapsed, skyRotY);
      hizOcclusion.prepareFrame(canvas.width, canvas.height);
      const tCpu3 = profilerEnabled ? performance.now() : 0;

      const useProf = profilerEnabled && gpu.hasTimestampQuery && !!profQuerySet;
      let profSlot = -1;
      let profMask = 0;
      if (useProf) {
        for (let k = 0; k < PROF_RING_SLOTS; k++) {
          const cand = (profRingCursor + k) % PROF_RING_SLOTS;
          if (!profMappingInFlight[cand]) {
            profSlot = cand;
            profRingCursor = (cand + 1) % PROF_RING_SLOTS;
            break;
          }
        }
      }
      const recordGpu = useProf && profSlot >= 0;

      const enc = gpu.device.createCommandEncoder({ label: "ToramEngineFrame" });
      if (recordGpu) {
        frameCtx.computeTimestampWrites = {
          querySet: profQuerySet,
          beginningOfPassWriteIndex: 0,
          endOfPassWriteIndex: 1,
        };
        let cullAttached = false;
        const origBeginCompute = enc.beginComputePass.bind(enc);
        const tsCullEndOnly = { querySet: profQuerySet, endOfPassWriteIndex: 1 };
        enc.beginComputePass = (desc) => {
          if (!cullAttached) {
            cullAttached = true;
            profMask |= (1 << 0);
            const nextDesc = desc ? Object.assign({}, desc, {
              timestampWrites: frameCtx.computeTimestampWrites,
            }) : { timestampWrites: frameCtx.computeTimestampWrites };
            return origBeginCompute(nextDesc);
          }
          const nextDesc = desc ? Object.assign({}, desc, {
            timestampWrites: tsCullEndOnly,
          }) : { timestampWrites: tsCullEndOnly };
          return origBeginCompute(nextDesc);
        };
        for (let i = 0; i < computeHooks.length; i++) computeHooks[i](enc, frameCtx);
        enc.beginComputePass = origBeginCompute;
      } else {
        frameCtx.computeTimestampWrites = null;
        for (let i = 0; i < computeHooks.length; i++) computeHooks[i](enc, frameCtx);
      }

      // 2-Cascade Depth-Only Directional Shadow Passes (runs before main pass; binds only shadowPassBG0/1)
      if (shadowPassCallbacks.length > 0 && gpu.dirShadowCascadeViews) {
        const scPx = inputCam.playerPos.x;
        const scPz = inputCam.playerPos.z;
        const scHalf0 = IS_MOBILE ? 10.0 : 13.0;
        const scHalf1 = IS_MOBILE ? 28.0 : 42.0;
        if (csmEnabled && gpu.dirShadowCascadeViews[0] && gpu.shadowPassBG0) {
          const sp0Desc = {
            label: "DirShadowCascade0Pass",
            colorAttachments: [],
            depthStencilAttachment: {
              view: gpu.dirShadowCascadeViews[0],
              depthClearValue: 1.0,
              depthLoadOp: "clear",
              depthStoreOp: "store",
            },
          };
          if (recordGpu) {
            sp0Desc.timestampWrites = {
              querySet: profQuerySet,
              beginningOfPassWriteIndex: 2,
              endOfPassWriteIndex: 3,
            };
            profMask |= (1 << 1);
          }
          const shadowPass0 = enc.beginRenderPass(sp0Desc);
          shadowPass0.setBindGroup(0, gpu.shadowPassBG0);
          frameCtx.shadowCascade.index = 0; frameCtx.shadowCascade.cx = scPx; frameCtx.shadowCascade.cz = scPz; frameCtx.shadowCascade.halfExtent = scHalf0;
          for (let i = 0; i < shadowPassCallbacks.length; i++) {
            shadowPassCallbacks[i](shadowPass0, frameCtx);
          }
          shadowPass0.end();
        }
        if (csm1ShouldRenderThisFrame && gpu.dirShadowCascadeViews[1] && gpu.shadowPassBG1) {
          const sp1Desc = {
            label: "DirShadowCascade1Pass",
            colorAttachments: [],
            depthStencilAttachment: {
              view: gpu.dirShadowCascadeViews[1],
              depthClearValue: 1.0,
              depthLoadOp: "clear",
              depthStoreOp: "store",
            },
          };
          if (recordGpu && !csmEnabled) {
            sp1Desc.timestampWrites = {
              querySet: profQuerySet,
              beginningOfPassWriteIndex: 2,
              endOfPassWriteIndex: 3,
            };
            profMask |= (1 << 1);
          }
          const shadowPass1 = enc.beginRenderPass(sp1Desc);
          shadowPass1.setBindGroup(0, gpu.shadowPassBG1);
          frameCtx.shadowCascade.index = 1; frameCtx.shadowCascade.cx = scPx; frameCtx.shadowCascade.cz = scPz; frameCtx.shadowCascade.halfExtent = scHalf1;
          for (let i = 0; i < shadowPassCallbacks.length; i++) {
            shadowPassCallbacks[i](shadowPass1, frameCtx);
          }
          shadowPass1.end();
        }
      }

      let readbackJob = null;
      let targetTex = gpu.context.getCurrentTexture();
      let offTex = null;
      if (window.__PENDING_READBACK__) {
        const resolveFn = window.__PENDING_READBACK__;
        window.__PENDING_READBACK__ = null;
        const w = targetTex.width, h = targetTex.height;
        offTex = gpu.device.createTexture({
          size: [w, h, 1],
          format: gpu.swapchainFormat,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        targetTex = offTex;
        const bpr = Math.ceil((w * 4) / 256) * 256;
        const readBuf = gpu.device.createBuffer({
          size: bpr * h,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        readbackJob = { offTex, readBuf, w, h, bpr, resolveFn, isBgra: gpu.swapchainFormat === "bgra8unorm" };
      }

      const hdrResolveView = gpu.getHdrResolveView();
      const colorAttach = gpu.sampleCount > 1
        ? {
            view: gpu.getMsaaView(),
            resolveTarget: hdrResolveView,
            clearValue: { r: activeLight.fogRgb[0], g: activeLight.fogRgb[1], b: activeLight.fogRgb[2], a: 1.0 },
            loadOp: "clear",
            storeOp: "discard",
          }
        : {
            view: hdrResolveView,
            clearValue: { r: activeLight.fogRgb[0], g: activeLight.fogRgb[1], b: activeLight.fogRgb[2], a: 1.0 },
            loadOp: "clear",
            storeOp: "store",
          };
      if (zPrePassCallbacks.length > 0) {
        const zPassDesc = {
          label: "OpaqueZPrePass",
          colorAttachments: [],
          depthStencilAttachment: {
            view: gpu.getDepthView(),
            depthClearValue: 1.0,
            depthLoadOp: "clear",
            depthStoreOp: "store",
          },
        };
        if (recordGpu) {
          zPassDesc.timestampWrites = {
            querySet: profQuerySet,
            beginningOfPassWriteIndex: 10,
            endOfPassWriteIndex: 11,
          };
          profMask |= (1 << 5);
        }
        const zPass = enc.beginRenderPass(zPassDesc);
        zPass.setBindGroup(0, gpu.globalBG);
        for (let i = 0; i < zPrePassCallbacks.length; i++) {
          zPrePassCallbacks[i](zPass, frameCtx);
        }
        zPass.end();
      }

      const isTransientMsaa = !!(gpu.hasTransientAttachment && gpu.hasTransientAttachment());
      const canSplitMainForProf = profilerEnabled && recordGpu && !isTransientMsaa;
      subPassSplitActive = canSplitMainForProf;
      profSubSplitUsed[profSlot] = canSplitMainForProf;

      if (profilerEnabled) {
        const sortedEntries = bucketizer.getSortedEntries();
        const nEntries = Math.min(sortedEntries.length, PROF_MAX_SUBPASSES);
        subPassOrder = new Array(nEntries);
        for (let si = 0; si < nEntries; si++) subPassOrder[si] = sortedEntries[si].id;

        if (canSplitMainForProf && nEntries > 0) {
          profSubCount[profSlot] = nEntries;
          const slotIds = profSubIds[profSlot];
          const isMsaa = gpu.sampleCount > 1;
          const msaaView = isMsaa ? gpu.getMsaaView() : null;
          const clearCol = { r: activeLight.fogRgb[0], g: activeLight.fogRgb[1], b: activeLight.fogRgb[2], a: 1.0 };

          for (let si = 0; si < nEntries; si++) {
            const entry = sortedEntries[si];
            const isFirst = (si === 0);
            const isLast = (si === nEntries - 1);
            slotIds[si] = entry.id;
            const passColor = isMsaa
              ? {
                  view: msaaView,
                  resolveTarget: isLast ? hdrResolveView : undefined,
                  clearValue: clearCol,
                  loadOp: isFirst ? "clear" : "load",
                  storeOp: isLast ? "discard" : "store",
                }
              : {
                  view: hdrResolveView,
                  clearValue: clearCol,
                  loadOp: isFirst ? "clear" : "load",
                  storeOp: "store",
                };
            const spDesc = {
              label: "ProfMain_" + entry.id,
              colorAttachments: [passColor],
              depthStencilAttachment: {
                view: gpu.getDepthView(),
                depthClearValue: 1.0,
                depthLoadOp: (isFirst && zPrePassCallbacks.length === 0) ? "clear" : "load",
                depthStoreOp: "store",
              },
              timestampWrites: {
                querySet: profQuerySet,
                beginningOfPassWriteIndex: PROF_BASE_QUERIES + si * 2,
                endOfPassWriteIndex: PROF_BASE_QUERIES + si * 2 + 1,
              },
            };
            const tSp0 = performance.now();
            const sp = enc.beginRenderPass(spDesc);
            sp.setBindGroup(0, gpu.globalBG);
            entry.drawFn(sp, frameCtx);
            if (isLast && godViewMode !== "off") drawGodViewFrustum(sp);
            sp.end();
            const spCpu = performance.now() - tSp0;
            subPassCpuMs[entry.id] = subPassCpuMs[entry.id] > 0 ? (subPassCpuMs[entry.id] * 0.85 + spCpu * 0.15) : spCpu;
          }
        } else {
          profSubCount[profSlot] = 0;
          const mainPassDesc = {
            colorAttachments: [colorAttach],
            depthStencilAttachment: {
              view: gpu.getDepthView(),
              depthClearValue: 1.0,
              depthLoadOp: zPrePassCallbacks.length > 0 ? "load" : "clear",
              depthStoreOp: "store",
            },
          };
          if (recordGpu) {
            mainPassDesc.timestampWrites = {
              querySet: profQuerySet,
              beginningOfPassWriteIndex: 4,
              endOfPassWriteIndex: 5,
            };
            profMask |= (1 << 2);
          }
          const rPass = enc.beginRenderPass(mainPassDesc);
          rPass.setBindGroup(0, gpu.globalBG);
          for (let si = 0; si < sortedEntries.length; si++) {
            const entry = sortedEntries[si];
            const tSp0 = performance.now();
            entry.drawFn(rPass, frameCtx);
            const spCpu = performance.now() - tSp0;
            subPassCpuMs[entry.id] = subPassCpuMs[entry.id] > 0 ? (subPassCpuMs[entry.id] * 0.85 + spCpu * 0.15) : spCpu;
          }
          if (godViewMode !== "off") drawGodViewFrustum(rPass);
          rPass.end();
        }
      } else {
        profSubCount[profSlot] = 0;
        const mainPassDesc = {
          colorAttachments: [colorAttach],
          depthStencilAttachment: {
            view: gpu.getDepthView(),
            depthClearValue: 1.0,
            depthLoadOp: zPrePassCallbacks.length > 0 ? "load" : "clear",
            depthStoreOp: "store",
          },
        };
        const rPass = enc.beginRenderPass(mainPassDesc);
        rPass.setBindGroup(0, gpu.globalBG);
        bucketizer.executeAll(rPass, frameCtx);
        if (godViewMode !== "off") drawGodViewFrustum(rPass);
        rPass.end();
      }

      if (godViewMode === "off") {
        const _ce = inputCam.camState.eye;
        const _cl = inputCam.camState.look;
        const eyeD = Math.abs(_ce[0] - hizPrevEyeX) + Math.abs(_ce[1] - hizPrevEyeY) + Math.abs(_ce[2] - hizPrevEyeZ);
        const tgtD = Math.abs(_cl[0] - hizPrevTgtX) + Math.abs(_cl[1] - hizPrevTgtY) + Math.abs(_cl[2] - hizPrevTgtZ);
        const sizeChanged = (canvas.width !== hizPrevW || canvas.height !== hizPrevH);
        const _psHiz = optimizer.getPowerState();
        const hizMaxSkip = _psHiz.idleActive ? 24 : ((_psHiz.thermalThrottling || _psHiz.lowBatteryEco) ? 16 : 10);
        const shouldBuildHiz = (eyeD > 1e-4 || tgtD > 1e-4 || sizeChanged || hizSkipStreak >= hizMaxSkip);
        if (!shouldBuildHiz) {
          hizSkipStreak++;
          hizSkippedCount++;
        } else {
          hizPrevEyeX = _ce[0]; hizPrevEyeY = _ce[1]; hizPrevEyeZ = _ce[2];
          hizPrevTgtX = _cl[0]; hizPrevTgtY = _cl[1]; hizPrevTgtZ = _cl[2];
          hizPrevW = canvas.width; hizPrevH = canvas.height;
          hizSkipStreak = 0;
        if (recordGpu) {
          let hizAttached = false;
          const origBeginCompute = enc.beginComputePass.bind(enc);
          const tsHizEndOnly = { querySet: profQuerySet, endOfPassWriteIndex: 7 };
          enc.beginComputePass = (desc) => {
            if (!hizAttached) {
              hizAttached = true;
              profMask |= (1 << 3);
              const tsHiz = {
                querySet: profQuerySet,
                beginningOfPassWriteIndex: 6,
                endOfPassWriteIndex: 7,
              };
              const nextDesc = desc ? Object.assign({}, desc, { timestampWrites: tsHiz }) : { timestampWrites: tsHiz };
              return origBeginCompute(nextDesc);
            }
            const nextDesc = desc ? Object.assign({}, desc, { timestampWrites: tsHizEndOnly }) : { timestampWrites: tsHizEndOnly };
            return origBeginCompute(nextDesc);
          };
          hizOcclusion.buildPyramid(enc);
          enc.beginComputePass = origBeginCompute;
        } else {
          hizOcclusion.buildPyramid(enc);
        }
        }
      } else {
        hizSkipStreak = 99;
      }

      const liveRenderScale = (optimizer && typeof optimizer.getRenderScale === "function")
        ? optimizer.getRenderScale()
        : 1.0;
      const hdrOpts = recordGpu ? {
        timestampWrites: {
          querySet: profQuerySet,
          beginningOfPassWriteIndex: 8,
          endOfPassWriteIndex: 9,
        },
        renderScale: liveRenderScale,
      } : { renderScale: liveRenderScale };
      if (heroHybridMsaa && heroHybridCallbacks.length > 0) {
        heroHybridMsaa.render(enc, hdrResolveView, canvas.width, canvas.height, heroHybridCallbacks, frameCtx);
      }
      if (recordGpu) profMask |= (1 << 4);
      hdrPostProcess.render(enc, hdrResolveView, targetTex.createView(), canvas.width, canvas.height, hdrOpts);

      if (recordGpu) {
        enc.resolveQuerySet(profQuerySet, 0, PROF_QUERY_COUNT, profResolveBufs[profSlot], 0);
        enc.copyBufferToBuffer(profResolveBufs[profSlot], 0, profReadbackBufs[profSlot], 0, PROF_QUERY_COUNT * 8);
        profWrittenMask[profSlot] = profMask;
      }

      if (readbackJob) {
        enc.copyTextureToBuffer(
          { texture: readbackJob.offTex },
          { buffer: readbackJob.readBuf, bytesPerRow: readbackJob.bpr, rowsPerImage: readbackJob.h },
          { width: readbackJob.w, height: readbackJob.h }
        );
      }

      gpu.device.queue.submit([enc.finish()]);
      if (godViewMode === "off") hizOcclusion.commitFrame(vp, inputCam.camState.eye);

      if (recordGpu) {
        decodeTimestampSlot(profSlot);
      }

      if (profilerEnabled) {
        const tCpu4 = performance.now();
        const ema = 0.15;
        const fMs = tCpu1 - tCpu0;
        const uMs = tCpu2 - tCpu1;
        const uniMs = tCpu3 - tCpu2;
        const eMs = tCpu4 - tCpu3;
        cpuMs.fixedStepMs = cpuMs.fixedStepMs > 0 ? (cpuMs.fixedStepMs * (1 - ema) + fMs * ema) : fMs;
        cpuMs.updateMs = cpuMs.updateMs > 0 ? (cpuMs.updateMs * (1 - ema) + uMs * ema) : uMs;
        cpuMs.uniformsMs = cpuMs.uniformsMs > 0 ? (cpuMs.uniformsMs * (1 - ema) + uniMs * ema) : uniMs;
        cpuMs.encodeSubmitMs = cpuMs.encodeSubmitMs > 0 ? (cpuMs.encodeSubmitMs * (1 - ema) + eMs * ema) : eMs;
        cpuMs.cpuFrameMs = cpuMs.fixedStepMs + cpuMs.updateMs + cpuMs.uniformsMs + cpuMs.encodeSubmitMs;
        if (gpu.hasTimestampQuery && gpuPassMs.total > 0.05) {
          if (cpuMs.cpuFrameMs > gpuPassMs.total * 1.15 && cpuMs.cpuFrameMs > 2.0) {
            boundStatus = "CPU";
          } else if (gpuPassMs.total > cpuMs.cpuFrameMs * 1.15) {
            boundStatus = "GPU";
          } else {
            boundStatus = "Balanced";
          }
        } else {
          boundStatus = cpuMs.cpuFrameMs > 12.0 ? "CPU" : "Balanced";
        }
      }

      if (readbackJob) {
        const { offTex: ot, readBuf, w, h, bpr, resolveFn, isBgra } = readbackJob;
        readBuf.mapAsync(GPUMapMode.READ).then(() => {
          const src = new Uint8Array(readBuf.getMappedRange());
          const tmp = document.createElement("canvas");
          tmp.width = w; tmp.height = h;
          const ctx = tmp.getContext("2d");
          const img = ctx.createImageData(w, h);
          const dst = img.data;
          for (let y = 0; y < h; y++) {
            const rowS = y * bpr, rowD = y * w * 4;
            for (let x = 0; x < w * 4; x += 4) {
              if (isBgra) {
                dst[rowD + x]     = src[rowS + x + 2];
                dst[rowD + x + 1] = src[rowS + x + 1];
                dst[rowD + x + 2] = src[rowS + x];
                dst[rowD + x + 3] = 255;
              } else {
                dst[rowD + x]     = src[rowS + x];
                dst[rowD + x + 1] = src[rowS + x + 1];
                dst[rowD + x + 2] = src[rowS + x + 2];
                dst[rowD + x + 3] = 255;
              }
            }
          }
          ctx.putImageData(img, 0, 0);
          readBuf.unmap();
          readBuf.destroy();
          ot.destroy();
          resolveFn(tmp.toDataURL("image/png"));
        }).catch((e) => { readBuf.destroy(); ot.destroy(); resolveFn("ERR:" + String(e)); });
      }
      for (let i = 0; i < postSubmitHooks.length; i++) postSubmitHooks[i](frameCtx);

      // 4 Hz (0.25s) dirty-checked HUD telemetry
      hudAccum += safeDt;
      if (hudAccum >= 0.25) {
        hudAccum = 0;
        for (let i = 0; i < telemetryHooks.length; i++) telemetryHooks[i](frameCtx);
      }

      frameIndex++;
    }

    window.__READBACK_WEBGPU_PNG__ = () => new Promise((resolve) => { window.__PENDING_READBACK__ = resolve; });
    function start() {
      if (running) return;
      running = true;
      prevT = performance.now();
      optimizer.resetClock(prevT);
      inputCam.update(0.016);
      writeGlobalUniforms(0, 0);
      requestAnimationFrame(stepFrame);
    }

    const engineApi = {
      gpu,
      hizOcclusion,
      hdrPostProcess,
      optimizer,
      wallSys,
      collisionSolver,
      grassPushers,
      crowdOcclusion,
      pipelinePrewarmer,
      engineTags,
      optEngine: null,
      inputCam,
      combatFeel,
      activeLight,
      proj,
      view,
      vp,
      invVp,
      frustumPlanes,
      EARLY_Z_LAYERS,
      setCSMEnabled,
      isCSMEnabled,
      setHeightFogEnabled,
      isHeightFogEnabled,
      setCharShadowEnabled,
      isCharShadowEnabled,
      setPostFXEnabled,
      isPostFXEnabled,
      setGodViewMode,
      getGodViewMode,
      setGodViewEnabled,
      isGodViewEnabled,
      getCullEye,
      registerFixedUpdate,
      registerUpdate,
      registerComputePass,
      registerShadowPass,
      registerZPrePass,
      registerHeroHybridPass,
      getThermalStats: () => {
        const ps = optimizer.getPowerState();
        return {
          zPrePassCount: zPrePassCallbacks.length,
          hizSkippedFrames: hizSkippedCount,
          csm1SkippedFrames: csm1SkippedCount,
          powerMode: ps.mode,
          idleActive: ps.idleActive,
          thermalThrottling: ps.thermalThrottling,
          lowBatteryEco: ps.lowBatteryEco,
          effectiveFpsCap: ps.effectiveFpsCap,
          msaaTransient: !!(gpu.hasTransientAttachment && gpu.hasTransientAttachment()),
        };
      },
      getPowerState: () => optimizer.getPowerState(),
      setPowerSavingEnabled: (v) => optimizer.setPowerSavingEnabled(v),
      isPowerSavingEnabled: () => optimizer.isPowerSavingEnabled(),
      wakePowerGovernor: () => optimizer.wakePowerGovernor(),
      registerRenderPass,
      registerPostSubmit,
      registerTelemetry,
      getProfilerStats,
      setProfilerEnabled,
      isProfilerEnabled,
      setFpsCap: (cap) => {
        const n = Number(cap);
        const valid = (n === 60 || n === 90 || n === 120) ? n : 0;
        return optimizer.setFpsLimit(valid);
      },
      getFpsCap: () => optimizer.getFpsLimit(),
      setGrassCountProvider,
      setGroundShaderPreset,
      updateCameraMatrices,
      uploadGlobalUniforms,
      writeGlobalUniforms,
      startRecording,
      stopRecording,
      isRecording,
      start,
    };
    const optEngine = createOptEngine(engineApi);
    engineApi.optEngine = optEngine;
    frameCtx.optEngine = optEngine;
    return engineApi;
  }


