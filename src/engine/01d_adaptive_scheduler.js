  // ================= engine/01d_adaptive_scheduler.js =================
  // ================= ENGINE: ADAPTIVE TIME-SLICED AI & ANIMATION SCHEDULER =================
  // Tiered update scheduler using flat TypedArrays and a single reusable output object
  // to guarantee zero per-frame and zero per-agent heap allocations.

  // In live view OR within Player Danger Zone (<= 16m from player): 60Hz stride 1, full AI + anim
  const TIER_HERO_60HZ = 0;

  // In predictive look-ahead frustum (VIS_PREWARM): 60Hz stride 1, pre-warmed AI + anim + 3D rig pre-warming
  const TIER_PREWARM_60HZ = 1;

  // Hidden, 16m-42m from player: 30Hz stride 2, staggered by ((frameIndex + idx) & 1)
  const TIER_OFFSCREEN_MID_30HZ = 2;

  // Hidden, > 42m from player: 12Hz stride 5, staggered by ((frameIndex + idx) % 5)
  const TIER_OFFSCREEN_FAR_12HZ = 3;

  const _AQS_DANGER_ZONE_DIST_SQ   = 256.0;  // 16m^2
  const _AQS_MID_OFFSCREEN_DIST_SQ = 1764.0; // 42m^2
  const _AQS_PREWARM_3D_CAM_DIST_SQ = 1024.0; // 32m^2
  const _AQS_MAX_FRAME_DT          = 0.05;
  const _AQS_MAX_STEP_DT           = 0.25;

  function createAdaptiveScheduler(maxAgents = 1000) {
    const tiers = new Uint8Array(maxAgents);
    const accDt = new Float32Array(maxAgents);

    const _evalOut = {
      shouldStepAI: true,
      stepDt: 0,
      tier: 0,
      wantsPrewarm3D: false,
    };

    const _statsOut = {
      t0: 0,
      t1Prewarm: 0,
      t2Mid: 0,
      t3Far: 0,
      aiSteps: 0,
      evaluated: 0,
      cpuSavingsPct: 0,
    };

    let _frameIndex = 0;
    let _dt = 0;
    let t0 = 0;
    let t1 = 0;
    let t2 = 0;
    let t3 = 0;
    let aiSteps = 0;
    let evaluated = 0;

    function beginFrame(dt) {
      _frameIndex++;
      _dt = Math.min(dt, _AQS_MAX_FRAME_DT);
      t0 = 0;
      t1 = 0;
      t2 = 0;
      t3 = 0;
      aiSteps = 0;
      evaluated = 0;
    }

    function evaluateAgent(idx, visClass, distToPlayerSq, distToCamSq) {
      let tier;
      if (visClass === 2 || distToPlayerSq <= _AQS_DANGER_ZONE_DIST_SQ) {
        tier = TIER_HERO_60HZ;
        t0++;
      } else if (visClass === 1) {
        tier = TIER_PREWARM_60HZ;
        t1++;
      } else if (distToPlayerSq <= _AQS_MID_OFFSCREEN_DIST_SQ) {
        tier = TIER_OFFSCREEN_MID_30HZ;
        t2++;
      } else {
        tier = TIER_OFFSCREEN_FAR_12HZ;
        t3++;
      }

      accDt[idx] += _dt;

      const prevTier = tiers[idx];
      let shouldStep;
      if (prevTier > tier && tier <= TIER_PREWARM_60HZ) {
        // Immediate catch-up step on promotion to prevent visual freeze on reveal
        shouldStep = true;
      } else if (tier <= TIER_PREWARM_60HZ) {
        shouldStep = true;
      } else if (tier === TIER_OFFSCREEN_MID_30HZ) {
        shouldStep = ((_frameIndex + idx) & 1) === 0;
      } else {
        shouldStep = ((_frameIndex + idx) % 5) === 0;
      }

      if (shouldStep) {
        _evalOut.stepDt = Math.min(accDt[idx], _AQS_MAX_STEP_DT);
        accDt[idx] = 0;
        aiSteps++;
      } else {
        _evalOut.stepDt = 0;
      }

      _evalOut.shouldStepAI = shouldStep;
      _evalOut.tier = tier;
      _evalOut.wantsPrewarm3D = visClass === 1 && distToCamSq <= _AQS_PREWARM_3D_CAM_DIST_SQ;

      tiers[idx] = tier;
      evaluated++;

      return _evalOut;
    }

    function getAgentTier(idx) {
      return tiers[idx];
    }

    function resetAgent(idx) {
      accDt[idx] = 0;
      tiers[idx] = 0;
    }

    function getStats() {
      _statsOut.t0 = t0;
      _statsOut.t1Prewarm = t1;
      _statsOut.t2Mid = t2;
      _statsOut.t3Far = t3;
      _statsOut.aiSteps = aiSteps;
      _statsOut.evaluated = evaluated;
      _statsOut.cpuSavingsPct = evaluated > 0 ? Math.round((1 - aiSteps / evaluated) * 100) : 0;
      return _statsOut;
    }

    return {
      beginFrame,
      evaluateAgent,
      getAgentTier,
      resetAgent,
      getStats,
    };
  }


