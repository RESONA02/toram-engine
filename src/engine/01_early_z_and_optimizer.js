  // ================= engine/01_early_z_and_optimizer.js =================
  // ================= ENGINE: EARLY-Z LAYERS, OPTIMIZER, DRS & LOD =================
  // 1:1 Early-Z pass ordering (near opaque first -> impostors -> terrain -> sky -> transparent VFX)
  const EARLY_Z_LAYERS = Object.freeze({
    OCCLUDERS_WALLS: 10,
    HERO_PLAYER: 20,
    NEAR_OPAQUE_3D_CLOSE: 30, // <= 100 m^2
    NEAR_OPAQUE_3D_MID: 31,   // <= 324 m^2
    NEAR_OPAQUE_3D_FAR: 32,   // > 324 m^2
    ALPHA_TEST_IMPOSTORS: 40,
    GROUND_TERRAIN: 50,
    SHADOW_CATCHER: 55,
    SKY_BACKGROUND: 60,
    TRANSPARENT_VFX: 70,
  });

  // 1:1 Optimizer Presets (+ Dedicated Desktop PC Preset)
  const OPTIMIZER_PRESETS = Object.freeze({
    PC: {
      name: "PC",
      drsEnabled: false,
      frustumCull: true,
      shadowDist: 32,
      impostorDist: 50,
      frustumMargin: 1.2,
      grassCullDist: CFG.grass.cullDist,
    },
    Off: {
      name: "Off",
      drsEnabled: false,
      frustumCull: false,
      shadowDist: 28,
      impostorDist: 44,
      frustumMargin: 3.5,
      grassCullDist: CFG.grass.cullDist,
    },
    Balanced: {
      name: "Balanced",
      drsEnabled: false,
      frustumCull: true,
      shadowDist: 16,
      impostorDist: 24,
      frustumMargin: 1.0,
      grassCullDist: CFG.grass.cullDist,
    },
    Ultra: {
      name: "Ultra",
      drsEnabled: true,
      frustumCull: true,
      shadowDist: 11,
      impostorDist: 16,
      frustumMargin: 0.75,
      grassCullDist: Math.min(CFG.grass.cullDist, 84.0),
    },
  });
  const OPTIMIZER_CYCLE = ["PC", "Balanced", "Ultra", "Off"];

  // 1:1 3D<->2D Diablo Impostor LOD Hysteresis constants
  const LOD_BIND_DIST = IS_MOBILE ? 28.0 : 44.0;
  const LOD_UNBIND_DIST = LOD_BIND_DIST + 8.0;
  const LOD_BIND_DIST_SQ = LOD_BIND_DIST * LOD_BIND_DIST;
  const LOD_UNBIND_DIST_SQ = LOD_UNBIND_DIST * LOD_UNBIND_DIST;
  const LOD_CROSSFADE_RATE = 6.2; // ~0.16s IGN cross-fade

  function evalLodHysteresis(isCurrently2D, distSq) {
    if (isCurrently2D) return distSq >= LOD_BIND_DIST_SQ;
    return distSq > LOD_UNBIND_DIST_SQ;
  }

  function stepLodBlend(curBlend, is2D, dt) {
    const target = is2D ? 1.0 : 0.0;
    const step = dt * LOD_CROSSFADE_RATE;
    if (curBlend < target) return Math.min(target, curBlend + step);
    if (curBlend > target) return Math.max(target, curBlend - step);
    return target;
  }

  // Maps squared camera distance to one of the three near-opaque 3D Early-Z buckets
  function computeNear3DBucket(camDistSq) {
    if (camDistSq <= 100.0) return EARLY_Z_LAYERS.NEAR_OPAQUE_3D_CLOSE;
    if (camDistSq <= 324.0) return EARLY_Z_LAYERS.NEAR_OPAQUE_3D_MID;
    return EARLY_Z_LAYERS.NEAR_OPAQUE_3D_FAR;
  }

  // 1:1 Zero-allocation O(N) front-to-back entity depth bucketizer (TypedArray counting sort)
  function createEntityDepthBucketizer(maxCount, numBuckets = 8, maxDist = 110.0) {
    const safeMax = Math.max(0, maxCount | 0);
    const safeBuckets = Math.max(1, Math.min(255, numBuckets | 0));
    const safeMaxDist = (typeof maxDist === "number" && maxDist > 1e-4) ? maxDist : 110.0;
    const _counts = new Uint16Array(safeBuckets);
    const _offsets = new Uint16Array(safeBuckets);
    const _startOffsets = new Uint16Array(safeBuckets);
    const _endOffsets = new Uint16Array(safeBuckets);
    const _itemIdx = new Uint16Array(safeMax);
    const _itemBucket = new Uint8Array(safeMax);
    const _sortedIndices = new Uint16Array(safeMax);
    const _invMaxDistBuckets = safeBuckets / safeMaxDist;
    const _lastBucket = safeBuckets - 1;
    let _count = 0;

    return {
      begin() {
        _count = 0;
        _counts.fill(0);
      },

      add(localIdx, distSq) {
        if (_count >= safeMax) return;
        const dist = Math.sqrt(distSq > 0 ? distSq : 0);
        let b = Math.floor(dist * _invMaxDistBuckets);
        if (b < 0 || b !== b) b = 0;
        else if (b > _lastBucket) b = _lastBucket;
        _itemIdx[_count] = localIdx;
        _itemBucket[_count] = b;
        _counts[b]++;
        _count++;
      },

      build() {
        let acc = 0;
        for (let b = 0; b < safeBuckets; b++) {
          _startOffsets[b] = acc;
          _offsets[b] = acc;
          acc += _counts[b];
          _endOffsets[b] = acc;
        }
        for (let k = 0; k < _count; k++) {
          const b = _itemBucket[k];
          _sortedIndices[_offsets[b]++] = _itemIdx[k];
        }
        return _count;
      },

      getSortedIndices() {
        return _sortedIndices;
      },

      getCount() {
        return _count;
      },

      getNumBuckets() {
        return safeBuckets;
      },

      getBucketStart(b) {
        if (b < 0 || b >= safeBuckets) return 0;
        return _startOffsets[b];
      },

      getBucketEnd(b) {
        if (b < 0 || b >= safeBuckets) return 0;
        return _endOffsets[b];
      },
    };
  }

  // Zero-alloc Early-Z Depth Bucketizer
  function createDepthBucketizer() {
    const entries = [];
    let dirty = false;

    function register(id, layer, drawFn) {
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].id === id) {
          entries[i].layer = layer;
          entries[i].drawFn = drawFn;
          dirty = true;
          return;
        }
      }
      entries.push({ id, layer, drawFn });
      dirty = true;
    }

    function unregister(id) {
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i].id === id) entries.splice(i, 1);
      }
    }

    function executeAll(rPass, ctx) {
      if (dirty) {
        entries.sort((a, b) => a.layer - b.layer);
        dirty = false;
      }
      for (let i = 0; i < entries.length; i++) {
        entries[i].drawFn(rPass, ctx);
      }
    }

    function getSortedEntries() {
      if (dirty) {
        entries.sort((a, b) => a.layer - b.layer);
        dirty = false;
      }
      return entries;
    }
    return { register, unregister, executeAll, getSortedEntries, getCount: () => entries.length };
  }

  // 1:1 Render Optimizer: EMA FPS, Desktop DRS (0.6s cooldown), FPS Pacing Cap
  function createRenderOptimizer(onPixelRatioChange) {
    let targetFps = 60;
    let targetFrameMs = targetFps > 0 ? (1000.0 / targetFps) : 0;
    let activePreset = IS_MOBILE ? OPTIMIZER_PRESETS.Balanced : OPTIMIZER_PRESETS.PC;

    let dprCap = IS_MOBILE ? CFG.rendering.dprMobileMax : CFG.rendering.dprDesktopMax;
    let basePR = Math.min(window.devicePixelRatio || 1, dprCap);
    let currentPR = basePR;
    let drsCooldown = 0;

    let emaFrameMs = 16.67;
    let emaFps = 60.0;
    let lastDrawTime = 0;
    let nextFrameDueMs = 0;

    // Power & Thermal Governor: Adaptive Idle FPS Cap, Thermal-Drift Detector & Battery-Aware Eco Hook
    const IDLE_TIMEOUT_MS = 8000.0;
    const IDLE_FPS_CAP = 30;
    const LOW_BATTERY_THRESHOLD = 0.25;
    let powerSavingEnabled = true;
    let lastActivityMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : 0;
    let idleActive = false;
    let effectiveFpsCap = targetFps;
    const heldKeys = new Set();

    // Indirect thermal-drift detector (sustained frame-time rise while active)
    let baselineFrameMs = 16.67;
    let thermalFrameMs = 16.67;
    let thermalDriftAccum = 0.0;
    let thermalCoolAccum = 0.0;
    let thermalThrottling = false;

    // Battery Status API (graceful no-op on browsers without navigator.getBattery)
    let batteryLevel = 1.0;
    let batteryCharging = true;
    let batterySupported = false;
    let lowBatteryEco = false;

    function updateBatteryState() {
      lowBatteryEco = (!batteryCharging && batteryLevel <= LOW_BATTERY_THRESHOLD);
    }

    function markActivity() {
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      lastActivityMs = now;
      if (idleActive) {
        idleActive = false;
        nextFrameDueMs = 0;
      }
    }

    if (typeof window !== "undefined" && window.addEventListener) {
      const _evOpts = { passive: true };
      window.addEventListener("pointerdown", markActivity, _evOpts);
      window.addEventListener("pointermove", markActivity, _evOpts);
      window.addEventListener("wheel", markActivity, _evOpts);
      window.addEventListener("keydown", (e) => {
        if (e && e.code) heldKeys.add(e.code);
        markActivity();
      }, _evOpts);
      window.addEventListener("keyup", (e) => {
        if (e && e.code) heldKeys.delete(e.code);
        markActivity();
      }, _evOpts);
      window.addEventListener("blur", () => { heldKeys.clear(); }, _evOpts);
      window.addEventListener("touchstart", markActivity, _evOpts);
    }

    if (typeof navigator !== "undefined" && typeof navigator.getBattery === "function") {
      navigator.getBattery().then((bat) => {
        if (!bat) return;
        batterySupported = true;
        batteryLevel = typeof bat.level === "number" ? bat.level : 1.0;
        batteryCharging = !!bat.charging;
        updateBatteryState();
        bat.addEventListener("levelchange", () => {
          batteryLevel = typeof bat.level === "number" ? bat.level : 1.0;
          updateBatteryState();
        });
        bat.addEventListener("chargingchange", () => {
          batteryCharging = !!bat.charging;
          updateBatteryState();
        });
      }).catch(() => {});
    }

    const _powerState = {
      enabled: true,
      mode: "active",
      idleActive: false,
      idleTimeoutMs: IDLE_TIMEOUT_MS,
      effectiveFpsCap: targetFps,
      thermalThrottling: false,
      baselineFrameMs: 16.67,
      thermalFrameMs: 16.67,
      batterySupported: false,
      batteryLevel: 1.0,
      batteryCharging: true,
      lowBatteryEco: false,
    };

    function computeEffectiveFrameMs(nowMs) {
      if (!powerSavingEnabled) {
        idleActive = false;
        effectiveFpsCap = targetFps;
        return targetFrameMs;
      }
      if (heldKeys.size > 0) lastActivityMs = nowMs;
      const isIdle = (nowMs - lastActivityMs) >= IDLE_TIMEOUT_MS;
      idleActive = isIdle;
      let eff = targetFps;
      if (isIdle) {
        eff = (eff > 0) ? Math.min(eff, IDLE_FPS_CAP) : IDLE_FPS_CAP;
      } else if (thermalThrottling) {
        const tCap = IS_MOBILE ? 45 : 60;
        eff = (eff > 0) ? Math.min(eff, tCap) : tCap;
      } else if (lowBatteryEco) {
        eff = (eff > 0) ? Math.min(eff, 60) : 60;
      }
      effectiveFpsCap = eff;
      return eff > 0 ? (1000.0 / eff) : 0;
    }

    function setPowerSavingEnabled(v) {
      powerSavingEnabled = !!v;
      nextFrameDueMs = 0;
      if (!powerSavingEnabled) {
        idleActive = false;
        thermalThrottling = false;
        thermalDriftAccum = 0.0;
        thermalCoolAccum = 0.0;
      }
      return powerSavingEnabled;
    }

    function getPowerState() {
      _powerState.enabled = powerSavingEnabled;
      _powerState.idleActive = idleActive;
      _powerState.effectiveFpsCap = effectiveFpsCap;
      _powerState.thermalThrottling = thermalThrottling;
      _powerState.baselineFrameMs = baselineFrameMs;
      _powerState.thermalFrameMs = thermalFrameMs;
      _powerState.batterySupported = batterySupported;
      _powerState.batteryLevel = batteryLevel;
      _powerState.batteryCharging = batteryCharging;
      _powerState.lowBatteryEco = lowBatteryEco;
      if (!powerSavingEnabled) _powerState.mode = "off";
      else if (idleActive) _powerState.mode = "idle";
      else if (thermalThrottling) _powerState.mode = "thermal";
      else if (lowBatteryEco) _powerState.mode = "eco";
      else _powerState.mode = "active";
      return _powerState;
    }

    // Reusable zero-alloc sphere evaluation result and lightweight frame telemetry counters
    const _evalResult = {
      tier: 0,
      dist: 0,
      distSq: 0,
      inFrustum: true,
      shouldSkipAnim: false,
      allowShadow: true,
      useImpostor: false,
    };
    const _counters = {
      evaluated: 0,
      culled: 0,
      impostor: 0,
      mid: 0,
      near: 0,
    };

    function resetCounters() {
      _counters.evaluated = 0;
      _counters.culled = 0;
      _counters.impostor = 0;
      _counters.mid = 0;
      _counters.near = 0;
    }

    function getCounters() {
      return _counters;
    }

    function evaluateSphere(planes24, camPos, x, y, z, radius) {
      const r = radius !== undefined ? radius : 1.0;
      const cx = camPos ? (camPos.x !== undefined ? camPos.x : camPos[0]) : 0.0;
      const cy = camPos ? (camPos.y !== undefined ? camPos.y : camPos[1]) : 0.0;
      const cz = camPos ? (camPos.z !== undefined ? camPos.z : camPos[2]) : 0.0;
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;
      const dist = Math.sqrt(distSq);

      _counters.evaluated++;
      _evalResult.dist = dist;
      _evalResult.distSq = distSq;

      let inFrustum = true;
      if (activePreset.frustumCull && planes24) {
        inFrustum = isSphereInFrustum(planes24, x, y, z, r + activePreset.frustumMargin);
      }

      if (!inFrustum) {
        _evalResult.tier = 3;
        _evalResult.inFrustum = false;
        _evalResult.shouldSkipAnim = true;
        _evalResult.allowShadow = false;
        _evalResult.useImpostor = false;
        _counters.culled++;
      } else if (dist >= ((typeof window.__IMPOSTOR_DIST__ === "number") ? window.__IMPOSTOR_DIST__ : activePreset.impostorDist)) {
        _evalResult.tier = 2;
        _evalResult.inFrustum = true;
        _evalResult.shouldSkipAnim = true;
        _evalResult.allowShadow = false;
        _evalResult.useImpostor = true;
        _counters.impostor++;
      } else if (dist >= activePreset.shadowDist) {
        _evalResult.tier = 1;
        _evalResult.inFrustum = true;
        _evalResult.shouldSkipAnim = false;
        _evalResult.allowShadow = false;
        _evalResult.useImpostor = false;
        _counters.mid++;
      } else {
        _evalResult.tier = 0;
        _evalResult.inFrustum = true;
        _evalResult.shouldSkipAnim = false;
        _evalResult.allowShadow = true;
        _evalResult.useImpostor = false;
        _counters.near++;
      }

      return _evalResult;
    }

    function setFpsLimit(fps) {
      const n = Number(fps);
      if (!Number.isFinite(n) || n <= 0) {
        targetFps = 0;
        targetFrameMs = 0;
      } else {
        targetFps = Math.round(clamp(n, 30, 240));
        targetFrameMs = 1000.0 / targetFps;
      }
      nextFrameDueMs = 0;
      return targetFps;
    }

    function getFpsLimit() { return targetFps; }

    function setPreset(name) {
      const next = OPTIMIZER_PRESETS[name] || OPTIMIZER_PRESETS.Balanced;
      activePreset = next;
      if (!activePreset.drsEnabled && Math.abs(currentPR - basePR) > 0.01) {
        currentPR = basePR;
        if (onPixelRatioChange) onPixelRatioChange(currentPR);
      }
      return activePreset;
    }

    function cyclePreset() {
      const idx = OPTIMIZER_CYCLE.indexOf(activePreset.name);
      const nextName = OPTIMIZER_CYCLE[(idx + 1) % OPTIMIZER_CYCLE.length];
      return setPreset(nextName);
    }

    // Drift-free phase-locked FPS cap accumulator (resyncs on tab resume or >1 frame stall)
    function shouldRenderFrame(nowMs) {
      const effFrameMs = computeEffectiveFrameMs(nowMs);
      if (effFrameMs <= 0) {
        lastDrawTime = nowMs;
        nextFrameDueMs = 0;
        return true;
      }
      if (nextFrameDueMs <= 0 || nowMs - nextFrameDueMs > effFrameMs) {
        lastDrawTime = nowMs;
        nextFrameDueMs = nowMs + effFrameMs;
        return true;
      }
      const tol = Math.min(1.5, effFrameMs * 0.12);
      if (nowMs + tol >= nextFrameDueMs) {
        lastDrawTime = nowMs;
        nextFrameDueMs += effFrameMs;
        return true;
      }
      return false;
    }

    function recordFrame(rawMs, dt) {
      const clampedMs = clamp(rawMs, 1.0, 200.0);
      const alpha = 1.0 - Math.exp(-dt * 5.0);
      emaFrameMs = emaFrameMs * (1.0 - alpha) + clampedMs * alpha;
      emaFps = 1000.0 / Math.max(1.0, emaFrameMs);

      // Update thermal-drift detector only during active (non-idle) rendering
      if (powerSavingEnabled && !idleActive) {
        const fastA = 1.0 - Math.exp(-dt * 1.0);
        thermalFrameMs = thermalFrameMs * (1.0 - fastA) + clampedMs * fastA;
        if (!thermalThrottling && clampedMs < baselineFrameMs * 1.15) {
          const slowA = 1.0 - Math.exp(-dt * 0.08);
          baselineFrameMs = baselineFrameMs * (1.0 - slowA) + clampedMs * slowA;
        }
        if (thermalFrameMs > baselineFrameMs * 1.28 && thermalFrameMs > 17.5) {
          thermalDriftAccum += dt;
          thermalCoolAccum = 0.0;
          if (!thermalThrottling && thermalDriftAccum >= 12.0) {
            thermalThrottling = true;
            nextFrameDueMs = 0;
          }
        } else if (thermalFrameMs <= baselineFrameMs * 1.10) {
          thermalDriftAccum = 0.0;
          if (thermalThrottling) {
            thermalCoolAccum += dt;
            if (thermalCoolAccum >= 4.0) {
              thermalThrottling = false;
              thermalCoolAccum = 0.0;
              nextFrameDueMs = 0;
            }
          }
        }
      }

      // Desktop-only DRS
      if (!IS_MOBILE && activePreset.drsEnabled) {
        drsCooldown += dt;
        if (drsCooldown >= 0.6) {
          drsCooldown = 0;
          const adaptiveTarget = targetFps > 0 ? Math.min(targetFps, 60) : 60;
          const minPR = Math.min(basePR, 1.0);
          let nextPR = currentPR;
          if (emaFps < adaptiveTarget - 6) {
            nextPR = Math.max(minPR, currentPR - 0.06);
          } else if (emaFps > adaptiveTarget + 2) {
            nextPR = Math.min(basePR, currentPR + 0.04);
          }
          if (Math.abs(nextPR - currentPR) >= 0.01) {
            currentPR = nextPR;
            if (onPixelRatioChange) onPixelRatioChange(currentPR);
          }
        }
      }
    }

    function resetClock(nowMs) {
      lastDrawTime = nowMs;
      nextFrameDueMs = 0;
      drsCooldown = 0;
    }

    // Expose 1:1 global FPS API
    window.setFpsLimit = setFpsLimit;
    window.getFpsLimit = getFpsLimit;

    function setBaseDprCap(cap) {
      dprCap = clamp(cap, 1.0, 2.5);
      basePR = Math.min(window.devicePixelRatio || 1, dprCap);
      currentPR = basePR;
      if (onPixelRatioChange) onPixelRatioChange(currentPR);
      return currentPR;
    }

    return {
      setBaseDprCap,
      setPreset,
      cyclePreset,
      getPreset: () => activePreset,
      setFpsLimit,
      getFpsLimit,
      shouldRenderFrame,
      recordFrame,
      resetClock,
      evaluateSphere,
      resetCounters,
      getCounters,
      getEmaFps: () => emaFps,
      getEmaFrameMs: () => emaFrameMs,
      getCurrentPR: () => currentPR,
      getRenderScale: () => (basePR > 0 ? Math.min(1.0, currentPR / basePR) : 1.0),
      setPowerSavingEnabled,
      isPowerSavingEnabled: () => powerSavingEnabled,
      wakePowerGovernor: markActivity,
      getPowerState,
    };
  }


