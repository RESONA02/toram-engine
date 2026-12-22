  // ================= game/99_game_bootstrap.js =================
  // ================= GAME BOOTSTRAP (MOUNTS STEPS 1-8 ONTO TORAM ENGINE) =================
  async function main() {
    const canvas = document.getElementById("gpu-canvas");
    const engine = await createToramEngine(canvas);
    if (!engine) return;
    window.ToramEngine = engine;

    // Step 1: Terrain, Curved Dirt Path & Monsoon Sky Dome
    const groundTextures = buildGroundProceduralTextures(engine.gpu.device);
    const terrainMesh = buildTerrainMesh(engine.gpu.device);
    const world = createWorldPasses(engine, groundTextures, terrainMesh);

    // Step 2: 2-Layer Grass (9-Blade Near 3D + 6-Frame Far Cards) & 450 Wild Wheat
    const nearGrassMesh = buildGrassTuftMesh1to1(engine.gpu.device);
    const farCardMesh = buildFarGrassCardMesh(engine.gpu.device);
    const farCardTex = buildFarTuftCardTexture(engine.gpu.device);
    const wheatMesh = buildWildWheatMesh(engine.gpu.device);
    const grass = createGrassSystem(engine, nearGrassMesh, farCardMesh, farCardTex, wheatMesh);


    // Step 4: Walkable Mossy Boulders, Solitary Ancient Tree (34,-64) & Volumetric Sun Shafts
    const ancientTree = createAncientTreeSystem(engine);

    // Step 8A: Bake 512x512 Scene Shadow + Grass AO Map (after boulders populate __WALKABLE_STONES__)
    const sceneShadow = bakeSceneShadowMap(engine.gpu.device, engine.activeLight.sunDir);
    world.setSceneShadowTexture(sceneShadow.texture);

    // Step 5 & 8B: Hero Character (R16 rig, 1:1 blinking/starry eyes/brows/mouth/blush, jump/dash/3-hit combo)
    const hero = createHeroCharacterSystem(engine);
    // Keep live game HUD clean; Anim Lab & Pose Editor now live in anim_studio.html (pass ?debug_ui=1 to mount in-game)
    const _mountDebugUi = new URLSearchParams(window.location.search).has("debug_ui");
    if (_mountDebugUi && typeof createAnimTuningUI === "function") createAnimTuningUI(engine, hero);
    if (_mountDebugUi && typeof createPoseEditorUI === "function") createPoseEditorUI(engine, hero);

    // Step 6, 7 & 8B: 100-Unit Monster Horde, Eye Flares, 5 Sleeping Slimes, Contact Shadows, 3D<->2D LOD & Hit Reaction
    const monsters = createMonstersAndLodSystem(engine);

    // Step 8B: Combat Hit Loop, Stylized Slash Arcs, Hit Sparks & Movement Dust Puffs
    const deathGibs = createDeathGibsSystem(engine);
    const combatVfx = createCombatVfxSystem(engine, monsters, hero);

    // Step 9: Living Atmosphere VFX (26 Wind Ribbons, 190 Pollen, 12 Mist, 44 Fireflies, 65 Leaves, 26 Birds)
    const atmosphereVfx = createAtmosphereVfxSystem(engine);

    // Engine: Ghost of Tsushima-inspired 3-Layer GPU Wind Motes & Tumbling Leaf Flakes

    // Step 9: Procedural WebAudio Monsoon Ambience & Combat SFX
    const audioSys = createAudioSystem(engine);
    engine.audio = audioSys;
    let _fixedStepTicks = 0;
    if (typeof engine.registerFixedUpdate === "function") {
      engine.registerFixedUpdate(() => { _fixedStepTicks++; });
    }

    engine.worldSystems = {
      world, grass, ancientTree,
      sceneShadow, hero, monsters, deathGibs, combatVfx, atmosphereVfx, audioSys,
    };

    // On-demand synchronous frame capture right after queue.submit for visual QA
    let captureResolver = null;
    window.__CAPTURE_WEBGPU_FRAME__ = () => new Promise((resolve) => { captureResolver = resolve; });
    engine.registerPostSubmit(() => {
      if (captureResolver) {
        const fn = captureResolver;
        captureResolver = null;
        try { fn(canvas.toDataURL("image/png")); } catch (_) { fn(null); }
      }
    });

    // Initial uniform upload + one-shot Monsoon Sky Dome bake
    engine.inputCam.update(0.016);
    engine.writeGlobalUniforms(0, 0);
    world.bakeSkyOnce();

    // Collapsible Mobile-Friendly HUD Toggle (single canonical listener)
    const hudEl = document.getElementById("hud");
    const hudToggleBtn = document.getElementById("btn-hud-toggle");
    if (hudEl && hudToggleBtn) {
      hudToggleBtn.addEventListener("click", () => {
        const collapsed = hudEl.classList.toggle("collapsed");
        hudToggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
        hudToggleBtn.textContent = collapsed ? "DEV +" : "DEV −";
      });
    }

    // Step 8A: Mobile Virtual Joystick & Action Pad Wiring
    const joyZone = document.getElementById("joystick-zone");
    const joyNub = document.getElementById("joy-nub");
    if (joyZone && joyNub) {
      let joyPointerId = -1;
      const maxRadius = 36;
      const updateStick = (clientX, clientY) => {
        const rect = joyZone.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        let dx = clientX - cx;
        let dy = clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxRadius) {
          dx = (dx / dist) * maxRadius;
          dy = (dy / dist) * maxRadius;
        }
        joyNub.style.transform = "translate(calc(-50% + " + dx.toFixed(1) + "px), calc(-50% + " + dy.toFixed(1) + "px))";
        engine.inputCam.touchStick.active = dist > 4;
        engine.inputCam.touchStick.dx = dx / maxRadius;
        engine.inputCam.touchStick.dy = dy / maxRadius;
      };
      const resetStick = () => {
        joyPointerId = -1;
        engine.inputCam.touchStick.active = false;
        engine.inputCam.touchStick.dx = 0;
        engine.inputCam.touchStick.dy = 0;
        joyNub.style.transform = "translate(-50%, -50%)";
      };
      joyZone.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        e.preventDefault();
        joyPointerId = e.pointerId;
        try { joyZone.setPointerCapture(e.pointerId); } catch (_) {}
        updateStick(e.clientX, e.clientY);
      });
      joyZone.addEventListener("pointermove", (e) => {
        if (e.pointerId !== joyPointerId) return;
        e.stopPropagation();
        e.preventDefault();
        updateStick(e.clientX, e.clientY);
      });
      joyZone.addEventListener("pointerup", (e) => {
        if (e.pointerId !== joyPointerId) return;
        e.stopPropagation();
        resetStick();
      });
      joyZone.addEventListener("pointercancel", (e) => {
        if (e.pointerId !== joyPointerId) return;
        e.stopPropagation();
        resetStick();
      });
    }

    const bindActionBtn = (id, fn) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        e.preventDefault();
        btn.classList.add("pressed");
        fn();
      });
      const clearPressed = (e) => {
        e.stopPropagation();
        btn.classList.remove("pressed");
      };
      btn.addEventListener("pointerup", clearPressed);
      btn.addEventListener("pointercancel", clearPressed);
      btn.addEventListener("pointerleave", clearPressed);
    };
    // Attack button supports press-and-hold Charged Colossal Cleave + quick tap contextual Light Combo
    const atkTouchBtn = document.getElementById("btn-attack");
    if (atkTouchBtn) {
      let atkTouchPointerId = -1;
      atkTouchBtn.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        e.preventDefault();
        atkTouchPointerId = e.pointerId;
        try { atkTouchBtn.setPointerCapture(e.pointerId); } catch (_) {}
        atkTouchBtn.classList.add("pressed");
        if (typeof engine.inputCam.startTouchAttackHold === "function") {
          engine.inputCam.startTouchAttackHold();
        } else {
          engine.inputCam.triggerAttack();
        }
      });
      const finishAtkTouch = (e) => {
        if (atkTouchPointerId !== -1 && e.pointerId !== atkTouchPointerId) return;
        e.stopPropagation();
        atkTouchPointerId = -1;
        atkTouchBtn.classList.remove("pressed");
        if (typeof engine.inputCam.endTouchAttackHold === "function") {
          engine.inputCam.endTouchAttackHold();
        }
      };
      atkTouchBtn.addEventListener("pointerup", finishAtkTouch);
      atkTouchBtn.addEventListener("pointercancel", finishAtkTouch);
    }
    bindActionBtn("btn-jump", () => engine.inputCam.triggerJump());
    bindActionBtn("btn-dash", () => engine.inputCam.triggerDash());
    bindActionBtn("btn-art-sky", () => engine.inputCam.triggerMove && engine.inputCam.triggerMove(10));
    bindActionBtn("btn-art-spin", () => engine.inputCam.triggerMove && engine.inputCam.triggerMove(11));
    bindActionBtn("btn-art-claw", () => engine.inputCam.triggerMove && engine.inputCam.triggerMove(12));
    bindActionBtn("btn-art-moon", () => engine.inputCam.triggerMove && engine.inputCam.triggerMove(5));

    // Minimalist Skill Bar HUD Wiring & Dirty-Checked Active / Combo / Charge Indicator
    const skSlots = [
      { stage: 10, el: document.getElementById("sk-btn-10"), activeCls: "active-copper" },
      { stage: 11, el: document.getElementById("sk-btn-11"), activeCls: "active-copper" },
      { stage: 12, el: document.getElementById("sk-btn-12"), activeCls: "active-copper" },
      { stage: 4,  el: document.getElementById("sk-btn-4"),  activeCls: "active-moon" },
    ];
    for (let i = 0; i < skSlots.length; i++) {
      const slot = skSlots[i];
      if (!slot.el) continue;
      slot.el.addEventListener("pointerdown", (e) => e.stopPropagation());
      slot.el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
        if (slot.stage === 4) {
          if (engine.inputCam.triggerMoonlightArt) engine.inputCam.triggerMoonlightArt();
        } else if (engine.inputCam.triggerMove) {
          engine.inputCam.triggerMove(slot.stage);
        }
      });
    }
    const movePillEl = document.getElementById("combat-move-pill");
    const moveNameEl = document.getElementById("combat-move-name");
    const moveStageEl = document.getElementById("combat-move-stage");
    const chargeWrapEl = document.getElementById("combat-charge-wrap");
    const chargeFillEl = document.getElementById("combat-charge-fill");
    let hudPrevActiveStage = -1;
    let hudPrevPillVisible = false;
    let hudPrevPillName = "";
    let hudPrevPillBadge = "";
    let hudPrevChargeVis = false;
    let hudPrevChargePct = -1;
    let hudPrevChargeTier = -1;
    engine.registerUpdate(() => {
      const p = engine.inputCam.playerPos;
      const attackingNow = p.attackTimer > 0 && p.attackStage > 0;
      const activeStage = attackingNow ? p.attackStage : 0;

      if (activeStage !== hudPrevActiveStage) {
        hudPrevActiveStage = activeStage;
        for (let i = 0; i < skSlots.length; i++) {
          const s = skSlots[i];
          if (s.el) s.el.classList.toggle(s.activeCls, activeStage === s.stage);
        }
      }

      const showPill = attackingNow && !!(window.ATTACK_MOVES && window.ATTACK_MOVES[activeStage]);
      if (movePillEl) {
        if (showPill !== hudPrevPillVisible) {
          movePillEl.classList.toggle("visible", showPill);
          hudPrevPillVisible = showPill;
        }
        if (showPill) {
          const mv = window.ATTACK_MOVES[activeStage];
          const badge = (activeStage === 9 && p.chargeActive)
            ? ("T" + (p.chargeTier || 0))
            : (mv.shortLabel || "");
          if (mv.name !== hudPrevPillName && moveNameEl) {
            moveNameEl.textContent = mv.name;
            hudPrevPillName = mv.name;
          }
          if (badge !== hudPrevPillBadge && moveStageEl) {
            moveStageEl.textContent = badge;
            hudPrevPillBadge = badge;
          }
          movePillEl.classList.toggle("accent-moon", activeStage === 4);
          movePillEl.classList.toggle("accent-copper", activeStage !== 4);
        }
      }

      if (chargeWrapEl && chargeFillEl) {
        const chgVis = !!(p.chargeActive && p.attackStage === 9);
        if (chgVis !== hudPrevChargeVis) {
          chargeWrapEl.classList.toggle("visible", chgVis);
          hudPrevChargeVis = chgVis;
        }
        if (chgVis) {
          const pct = Math.min(100, Math.round((p.chargeTime / 1.35) * 100));
          if (pct !== hudPrevChargePct) {
            chargeFillEl.style.width = pct + "%";
            hudPrevChargePct = pct;
          }
          const tNow = p.chargeTier || 0;
          if (tNow !== hudPrevChargeTier) {
            chargeWrapEl.classList.toggle("tier-2", tNow >= 2);
            hudPrevChargeTier = tNow;
          }
        }
      }
    });

    // Live Dash Cooldown Badge Updater (hooked to engine update loop)
    const cdDashEl = document.getElementById("cd-dash");
    let lastCdText = "";
    let lastCdActive = false;
    if (cdDashEl) {
      engine.registerUpdate(() => {
        const cd = engine.inputCam.playerPos.dashCooldown;
        const active = cd > 0.05;
        if (active !== lastCdActive) {
          cdDashEl.classList.toggle("active", active);
          lastCdActive = active;
        }
        const txt = active ? cd.toFixed(1) : "";
        if (txt !== lastCdText) {
          cdDashEl.textContent = txt;
          lastCdText = txt;
        }
      });
    }

    // Dirty-checked 4 Hz Telemetry HUD
    const gpuValEl = document.getElementById("gpu-val");
    const fpsEl = document.getElementById("fps-val");
    const fpsMiniEl = document.getElementById("fps-mini");
    const visEl = document.getElementById("vis-val");
    const hordeEl = document.getElementById("horde-val");
    const drsEl = document.getElementById("drs-val");
    const densLabel = document.getElementById("dens-label");
    if (gpuValEl) gpuValEl.textContent = engine.gpu.adapterLabel;
    if (densLabel) densLabel.textContent = grass.getActiveCount().toLocaleString();

    // Cache all 7 #godcam-stats DOM elements once at boot
    const gcBox = document.getElementById("godcam-stats");
    const gcModeBadge = document.getElementById("gc-mode-badge");
    const gcMarginBadge = document.getElementById("gc-margin-badge");
    const gcTerrainVal = document.getElementById("gc-terrain-val");
    const gcGrassVal = document.getElementById("gc-grass-val");
    const gcHordeVal = document.getElementById("gc-horde-val");
    const gcVfxVal = document.getElementById("gc-vfx-val");

    // Cache #profiler-hud DOM elements once at boot
    const pfHud = document.getElementById("profiler-hud");
    const pfBoundBadge = document.getElementById("pf-bound-badge");
    const pfCpuTotal = document.getElementById("pf-cpu-total");
    const pfCpuSim = document.getElementById("pf-cpu-sim");
    const pfCpuEnc = document.getElementById("pf-cpu-enc");
    const pfGpuTotal = document.getElementById("pf-gpu-total");
    const pfGpuCs = document.getElementById("pf-gpu-cs");
    const pfGpuMhh = document.getElementById("pf-gpu-mhh");
    const pfVramVal = document.getElementById("pf-vram-val");
    const pfAaMeta = document.getElementById("pf-aa-meta");
    const pfDetailTitle = document.getElementById("pf-detail-title");
    const pfPassCount = document.getElementById("pf-pass-count");
    const pfPassesEl = document.getElementById("pf-passes");
    let lastPfPassesTick = 0;

    let lastFpsStr = "", lastFpsMini = "", lastVisStr = "", lastHordeStr = "", lastDrsStr = "";
    engine.registerTelemetry(() => {
      const fpsRound = Math.round(engine.optimizer.getEmaFps());
      const fpsStr = fpsRound + " FPS (" + engine.optimizer.getEmaFrameMs().toFixed(1) + "ms)";
      if (fpsEl && fpsStr !== lastFpsStr) { fpsEl.textContent = fpsStr; lastFpsStr = fpsStr; }

      const miniStr = fpsRound + " FPS";
      if (fpsMiniEl && miniStr !== lastFpsMini) { fpsMiniEl.textContent = miniStr; lastFpsMini = miniStr; }

      const visStr = grass.getNearVisibleCount().toLocaleString() + " 3D / " + grass.getFarVisibleCount().toLocaleString() + " Far";
      if (visEl && visStr !== lastVisStr) { visEl.textContent = visStr; lastVisStr = visStr; }

      const mc = monsters.getCounts();
      const hordeStr = mc.count3D + " 3D / " + mc.count2D + " 2D · " + mc.slimes + " Slimes";
      if (hordeEl && hordeStr !== lastHordeStr) { hordeEl.textContent = hordeStr; lastHordeStr = hordeStr; }

      const aaTag = engine.gpu.aaMode === "smaa_rcas" ? "SMAA+RCAS" : (engine.gpu.sampleCount > 1 ? (engine.gpu.sampleCount + "× MSAA") : "No AA");
      const presetNow = engine.optimizer.getPreset();
      const drsStr = presetNow.name + " · " + engine.gpu.getPixelRatio().toFixed(2) + "x · " + aaTag;
      if (drsEl && drsStr !== lastDrsStr) { drsEl.textContent = drsStr; lastDrsStr = drsStr; }

      // GodCam live Visible / Culled overlay (using cached DOM refs)
      if (gcBox) {
        const gMode = engine.getGodViewMode ? engine.getGodViewMode() : "off";
        if (gMode === "off") {
          if (gcBox.style.display !== "none") gcBox.style.display = "none";
        } else {
          if (gcBox.style.display === "none") gcBox.style.display = "block";
          if (gcTerrainVal && world.getTerrainChunkCounts) {
            const tc = world.getTerrainChunkCounts();
            const tCul = Math.max(0, tc.total - tc.visible);
            const tPct = Math.round((tCul / Math.max(1, tc.total)) * 100);
            gcTerrainVal.textContent = tc.visible + " / " + tc.total + " (" + tPct + "% culled)";
          }
          if (gcModeBadge) gcModeBadge.textContent = gMode === "follow" ? "GodCam: FOLLOW" : "GodCam: FREEZE";
          if (gcMarginBadge) gcMarginBadge.textContent = "Margin " + presetNow.frustumMargin.toFixed(1) + "m (" + presetNow.name + ")";
          const gTot = Math.max(1, grass.getActiveCount());
          const gVisRaw = (typeof grass.lastUniqueVisible === "number")
            ? grass.lastUniqueVisible
            : grass.getLastVisibleCount();
          const gVis = Math.min(gTot, gVisRaw);
          const gCul = Math.max(0, gTot - gVis);
          const gPct = Math.round((gCul / gTot) * 100);
          if (gcGrassVal) gcGrassVal.textContent = gVis.toLocaleString() + " / " + gTot.toLocaleString() + " (" + gPct + "% culled)";
          const hTot = Math.max(1, mc.total || 0);
          const hVis = Math.min(hTot, (mc.count3D || 0) + (mc.count2D || 0));
          const hCul = Math.max(0, hTot - hVis);
          const hPct = Math.round((hCul / hTot) * 100);
          if (gcHordeVal) gcHordeVal.textContent = hVis + " / " + hTot + " (" + hPct + "% culled · " + mc.count3D + " 3D / " + mc.count2D + " 2D)";
          if (gcVfxVal) gcVfxVal.textContent = presetNow.frustumCull ? "GPU Frustum Culled" : "Cull OFF";
        }
      }

      // Profiler HUD live readout (only when enabled)
      if (pfHud && engine.isProfilerEnabled && engine.isProfilerEnabled() && engine.getProfilerStats) {
        const ps = engine.getProfilerStats();
        if (pfBoundBadge) {
          pfBoundBadge.textContent = ps.boundStatus;
          pfBoundBadge.classList.toggle("bound-cpu", ps.boundStatus === "CPU");
          pfBoundBadge.classList.toggle("bound-gpu", ps.boundStatus === "GPU");
        }
        if (pfCpuTotal) pfCpuTotal.textContent = ps.cpuFrameMs.toFixed(2) + " ms";
        if (pfCpuSim) pfCpuSim.textContent = ps.fixedStepMs.toFixed(2) + " / " + ps.updateMs.toFixed(2) + " ms";
        if (pfCpuEnc) pfCpuEnc.textContent = ps.uniformsMs.toFixed(2) + " / " + ps.encodeSubmitMs.toFixed(2) + " ms";
        if (ps.hasTimestampQuery) {
          if (pfGpuTotal) pfGpuTotal.textContent = ps.gpuTotalMs.toFixed(2) + " ms";
          if (pfGpuCs) pfGpuCs.textContent = ps.gpuCullMs.toFixed(2) + " / " + ps.gpuShadowMs.toFixed(2) + " ms";
          if (pfGpuMhh) pfGpuMhh.textContent = (ps.gpuZPreMs || 0).toFixed(2) + " / " + ps.gpuMainMs.toFixed(2) + " / " + ps.gpuHiZMs.toFixed(2) + " / " + ps.gpuHdrMs.toFixed(2);
        } else {
          if (pfGpuTotal) pfGpuTotal.textContent = "N/A";
          if (pfGpuCs) pfGpuCs.textContent = "N/A";
          if (pfGpuMhh) pfGpuMhh.textContent = "N/A";
        }
        if (pfVramVal && ps.vram) {
          const bufMb = (ps.vram.buffersBytes / 1048576).toFixed(1);
          const texMb = (ps.vram.texturesBytes / 1048576).toFixed(1);
          pfVramVal.textContent = bufMb + " / " + texMb + " MB";
        }
        if (pfAaMeta) {
          const aaLbl = ps.aaMode === "smaa_rcas" ? "SMAA+RCAS" : (ps.sampleCount > 1 ? (ps.sampleCount + "x MSAA") : "No AA");
          const trLbl = ps.msaaTransient ? " · Trans" : "";
          pfAaMeta.textContent = aaLbl + " · " + ps.renderW + "x" + ps.renderH + trLbl;
        }
        const nowPf = performance.now();
        if (pfPassesEl && ps.passBreakdown && (nowPf - lastPfPassesTick > 220)) {
          lastPfPassesTick = nowPf;
          const list = ps.passBreakdown;
          if (pfPassCount) pfPassCount.textContent = list.length + " passes";
          if (pfDetailTitle) {
            pfDetailTitle.textContent = ps.subPassSplitActive
              ? "Main Passes (GPU / CPU ms)"
              : "Main Passes (CPU only" + (ps.msaaTransient ? " · trans" : "") + ")";
          }
          let maxVal = 0.01;
          for (let i = 0; i < list.length; i++) {
            const v = ps.subPassSplitActive ? list[i].gpuMs : list[i].cpuMs;
            if (v > maxVal) maxVal = v;
          }
          let html = "";
          for (let i = 0; i < list.length; i++) {
            const item = list[i];
            const v = ps.subPassSplitActive ? item.gpuMs : item.cpuMs;
            const pct = Math.min(100, Math.round((v / maxVal) * 100));
            const msTxt = ps.subPassSplitActive
              ? (item.gpuMs.toFixed(2) + " / " + item.cpuMs.toFixed(2))
              : item.cpuMs.toFixed(2) + " ms";
            html += `<div class="pf-pass-row"><div class="pf-pass-bar" style="width:${pct}%"></div><span class="pf-pass-name" title="${item.id}">${item.id}</span><span class="pf-pass-ms">${msTxt}</span></div>`;
          }
          pfPassesEl.innerHTML = html;
        }
      }
    });

    // Density slider
    const slider = document.getElementById("density-slider");
    if (slider) {
      slider.addEventListener("input", () => {
        const val = parseInt(slider.value, 10);
        grass.setActiveCount(val);
        if (densLabel) densLabel.textContent = val.toLocaleString();
      });
    }

    // 2D Grass Draw Distance slider (live GPU cull + grassFar fade via u.cullParams.y)
    const grassDistSlider = document.getElementById("grass-dist-slider");
    const grassDistLabel = document.getElementById("grass-dist-label");
    try {
      const savedGd = parseFloat(window.localStorage ? (window.localStorage.getItem("toram_grass_dist_v1") || "") : "");
      if (Number.isFinite(savedGd) && savedGd >= 60 && savedGd <= 560) {
        window.__GRASS_2D_DIST__ = savedGd;
        if (grassDistSlider) grassDistSlider.value = String(savedGd);
        if (grassDistLabel) grassDistLabel.textContent = `${Math.round(savedGd)} m`;
      }
    } catch (_) {}
    if (grassDistSlider) {
      grassDistSlider.addEventListener("input", () => {
        const val = parseFloat(grassDistSlider.value);
        window.__GRASS_2D_DIST__ = val;
        if (grassDistLabel) grassDistLabel.textContent = `${Math.round(val)} m`;
        try { if (window.localStorage) window.localStorage.setItem("toram_grass_dist_v1", String(val)); } catch (_) {}
      });
    }

    // Impostor LOD Switch Distance slider (live 3D <-> Impostor threshold)
    const impDistSlider = document.getElementById("impostor-dist-slider");
    const impDistLabel = document.getElementById("impostor-dist-label");
    try {
      const savedId = parseFloat(window.localStorage ? (window.localStorage.getItem("toram_impostor_dist_v1") || "") : "");
      if (Number.isFinite(savedId) && savedId >= 15 && savedId <= 160) {
        window.__IMPOSTOR_DIST__ = savedId;
        if (impDistSlider) impDistSlider.value = String(savedId);
        if (impDistLabel) impDistLabel.textContent = `${Math.round(savedId)} m`;
      }
    } catch (_) {}
    if (impDistSlider) {
      impDistSlider.addEventListener("input", () => {
        const val = parseFloat(impDistSlider.value);
        window.__IMPOSTOR_DIST__ = val;
        if (impDistLabel) impDistLabel.textContent = `${Math.round(val)} m`;
        try { if (window.localStorage) window.localStorage.setItem("toram_impostor_dist_v1", String(val)); } catch (_) {}
      });
    }

    // Terrain & Bake Resolution Buttons (highest -> lowest, down to 12x12; 16x16 min for chunked grid)
    const resBindings = [
      { id: "btn-mega-bake",    prop: "megaBake", key: "toram_res_megabake_v2", prefix: "Mega" },
      { id: "btn-splat-res",    prop: "splat",    key: "toram_res_splat_v2",    prefix: "Splat" },
      { id: "btn-detail-res",   prop: "detail",   key: "toram_res_detail_v2",   prefix: "Detail" },
      { id: "btn-dirt-res",     prop: "dirt",     key: "toram_res_dirt_v2",     prefix: "Dirt" },
      { id: "btn-grass-res",    prop: "grass",    key: "toram_res_grass_v2",    prefix: "Grass" },
      { id: "btn-shadow-res",   prop: "shadow",   key: "toram_res_shadow_v2",   prefix: "Shad" },
      { id: "btn-terrain-grid", prop: "grid",     key: "toram_res_grid_v2",     prefix: "Grid" },
    ];
    for (const rb of resBindings) {
      const btn = document.getElementById(rb.id);
      if (!btn || !window.__TORAM_RES__ || !window.__TORAM_RES_LISTS__) continue;
      const list = window.__TORAM_RES_LISTS__[rb.prop];
      const cur = window.__TORAM_RES__[rb.prop];
      btn.textContent = `${rb.prefix}: ${cur}`;
      if (cur >= list[0]) btn.classList.add("active");
      btn.addEventListener("click", () => {
        const idx = list.indexOf(cur);
        const nextVal = list[(idx + 1) % list.length];
        try { if (window.localStorage) window.localStorage.setItem(rb.key, String(nextVal)); } catch (_) {}
        window.location.reload();
      });
    }

    // 1:1 Lighting & Ground Shader Preset Buttons
    const presetButtons = [
      { id: "preset-monsoon",   name: "monsoon" },
      { id: "preset-morning",   name: "morningSun" },
      { id: "preset-storm",     name: "stormSilver" },
    ];
    for (const pb of presetButtons) {
      const btn = document.getElementById(pb.id);
      if (!btn) continue;
      btn.addEventListener("click", () => {
        engine.setGroundShaderPreset(pb.name);
        for (const o of presetButtons) {
          const el = document.getElementById(o.id);
          if (el) el.classList.toggle("active", o.id === pb.id);
        }
      });
    }

    // Step 6 Horde Formation Hold vs Patrol/Chase AI Toggle
    const hordeBtn = document.getElementById("btn-horde-ai");
    if (hordeBtn) {
      hordeBtn.addEventListener("click", () => {
        const nextHold = !monsters.getFormationHold();
        monsters.setFormationHold(nextHold);
        hordeBtn.textContent = nextHold ? "Horde: Hold" : "Horde: AI";
        hordeBtn.classList.toggle("active", !nextHold);
      });
    }

    // Horde 100 / 1,000 Density Toggle
    const hordeCountBtn = document.getElementById("btn-horde-count");
    if (hordeCountBtn) {
      let currentHordeCount =
        (monsters && typeof monsters.getHordeMode === "function") ? monsters.getHordeMode() :
        (typeof window.__HORDE_MODE__ === "number" ? window.__HORDE_MODE__ : 0);
      const syncHordeCountBtn = (count) => {
        currentHordeCount = count === 1000 ? 1000 : (count === 100 ? 100 : 0);
        hordeCountBtn.textContent = currentHordeCount === 1000 ? "Horde: 1,000" : (currentHordeCount === 100 ? "Horde: 100" : "Horde: 0");
        hordeCountBtn.classList.toggle("active", currentHordeCount > 0);
      };
      syncHordeCountBtn(currentHordeCount);
      hordeCountBtn.addEventListener("click", () => {
        const nextCount = currentHordeCount === 0 ? 100 : (currentHordeCount === 100 ? 1000 : 0);
        if (typeof window.setHordeMode === "function") {
          const res = window.setHordeMode(nextCount);
          syncHordeCountBtn(typeof res === "number" ? res : nextCount);
        } else {
          syncHordeCountBtn(nextCount);
        }
      });
    }

    // Impostor Mode Toggle (Octahedral 3D vs 2D Diablo Sprite)
    const impostorModeBtn = document.getElementById("btn-impostor-mode");
    if (impostorModeBtn) {
      let currentImpostorMode =
        (monsters && typeof monsters.getImpostorMode === "function") ? monsters.getImpostorMode() :
        (typeof window.__IMPOSTOR_MODE__ === "string" ? window.__IMPOSTOR_MODE__ : "octahedral");
      const syncImpostorModeBtn = (mode) => {
        currentImpostorMode = mode === "diablo" ? "diablo" : "octahedral";
        impostorModeBtn.textContent = currentImpostorMode === "octahedral" ? "LOD: Oct3D" : "LOD: 2D";
        impostorModeBtn.classList.toggle("active", currentImpostorMode === "octahedral");
      };
      syncImpostorModeBtn(currentImpostorMode);
      impostorModeBtn.addEventListener("click", () => {
        const nextMode = currentImpostorMode === "octahedral" ? "diablo" : "octahedral";
        if (typeof window.setImpostorMode === "function") {
          const res = window.setImpostorMode(nextMode);
          syncImpostorModeBtn(typeof res === "string" ? res : nextMode);
        } else {
          syncImpostorModeBtn(nextMode);
        }
      });
    }

    // Engine-First GPU Hi-Z Occlusion Culling Toggle
    const hizToggleBtn = document.getElementById("btn-hiz-toggle");
    const syncHiZBtn = (enabled) => {
      if (!hizToggleBtn) return;
      hizToggleBtn.textContent = enabled ? "Hi-Z: ON" : "Hi-Z: OFF";
      hizToggleBtn.classList.toggle("active", !!enabled);
    };
    window.setHiZEnabled = (v) => {
      const next = !!v;
      if (engine.hizOcclusion && typeof engine.hizOcclusion.setEnabled === "function") {
        engine.hizOcclusion.setEnabled(next);
      }
      syncHiZBtn(next);
      return next;
    };
    if (hizToggleBtn) {
      const initOn = engine.hizOcclusion ? engine.hizOcclusion.isEnabled() : true;
      syncHiZBtn(initOn);
      hizToggleBtn.addEventListener("click", () => {
        const cur = engine.hizOcclusion ? engine.hizOcclusion.isEnabled() : true;
        window.setHiZEnabled(!cur);
      });
    }

    // HDR Post-FX (Soft Bloom & Filmic Tone Mapping) Toggle
    const postfxToggleBtn = document.getElementById("btn-postfx-toggle");
    let postfxState = (engine.isPostFXEnabled && typeof engine.isPostFXEnabled === "function") ? !!engine.isPostFXEnabled() : true;
    const syncPostFXBtn = (enabled) => {
      postfxState = !!enabled;
      if (!postfxToggleBtn) return;
      postfxToggleBtn.textContent = postfxState ? "HDR: ON" : "HDR: OFF";
      postfxToggleBtn.classList.toggle("active", postfxState);
    };
    window.setPostFXEnabled = (v) => {
      const next = !!v;
      if (engine.setPostFXEnabled && typeof engine.setPostFXEnabled === "function") {
        engine.setPostFXEnabled(next);
      }
      syncPostFXBtn(next);
      return next;
    };
    if (postfxToggleBtn) {
      syncPostFXBtn(postfxState);
      postfxToggleBtn.addEventListener("click", () => {
        const cur = (engine.isPostFXEnabled && typeof engine.isPostFXEnabled === "function") ? !!engine.isPostFXEnabled() : postfxState;
        window.setPostFXEnabled(!cur);
      });
    }

    // Anti-Aliasing Mode Toggle (4× MSAA / SMAA 1× + RCAS / Off) — persists to localStorage and reloads for 1×/4× GPU buffers
    const aaModeBtn = document.getElementById("btn-aa-mode");
    const aaModeNow = (engine.gpu && engine.gpu.aaMode) ? engine.gpu.aaMode : (window.__AA_MODE__ || "msaa4");
    const syncAABtn = (m) => {
      if (!aaModeBtn) return;
      aaModeBtn.textContent = m === "smaa_rcas" ? "AA: SMAA+RCAS" : (m === "off" ? "AA: Off" : "AA: 4× MSAA");
      aaModeBtn.classList.toggle("active", m !== "off");
    };
    window.getAAMode = () => aaModeNow;
    window.setAAMode = (nextMode, shouldReload = true) => {
      const m = (nextMode === "smaa_rcas" || nextMode === "off") ? nextMode : "msaa4";
      try { if (window.localStorage) window.localStorage.setItem("toram_aa_mode_v3", m); } catch (_) {}
      if (shouldReload) {
        try {
          const url = new URL(window.location.href);
          url.searchParams.set("aa", m);
          window.location.replace(url.toString());
        } catch (_) {
          window.location.reload();
        }
      }
      return m;
    };
    if (aaModeBtn) {
      syncAABtn(aaModeNow);
      aaModeBtn.addEventListener("click", () => {
        const next = aaModeNow === "msaa4" ? "smaa_rcas" : (aaModeNow === "smaa_rcas" ? "off" : "msaa4");
        window.setAAMode(next, true);
      });
    }

    // 2-Cascade Shadow Map (CSM) Toggle
    // God-View Frustum Culling Debug Camera (3-state cycle: OFF -> FOLLOW -> FREEZE -> OFF, button + hotkey G)
    const godCamBtn = document.getElementById("btn-godcam-toggle");
    const syncGodCamBtn = (mode) => {
      const m = (mode === "follow" || mode === "freeze") ? mode : "off";
      if (godCamBtn) {
        godCamBtn.textContent = m === "follow" ? "GodCam: Follow" : (m === "freeze" ? "GodCam: Freeze" : "GodCam: OFF");
        godCamBtn.classList.toggle("active", m !== "off");
      }
      if (gcBox) {
        gcBox.style.display = m === "off" ? "none" : "block";
        if (gcModeBadge && m !== "off") gcModeBadge.textContent = m === "follow" ? "GodCam: FOLLOW" : "GodCam: FREEZE";
      }
    };
    window.setGodCamMode = (mode) => {
      const next = engine.setGodViewMode ? engine.setGodViewMode(mode) : "off";
      syncGodCamBtn(next);
      return next;
    };
    window.setGodCamEnabled = (v) => window.setGodCamMode(v ? "follow" : "off") !== "off";
    const cycleGodCam = () => {
      const cur = engine.getGodViewMode ? engine.getGodViewMode() : "off";
      const next = cur === "off" ? "follow" : (cur === "follow" ? "freeze" : "off");
      return window.setGodCamMode(next);
    };
    if (godCamBtn) {
      syncGodCamBtn("off");
      godCamBtn.addEventListener("click", cycleGodCam);
    }

    // CPU/GPU/VRAM Profiler HUD Toggle (button + hotkey P)
    const profilerBtn = document.getElementById("btn-profiler-toggle");
    const syncProfilerBtn = (enabled) => {
      const on = !!enabled;
      if (profilerBtn) {
        profilerBtn.textContent = on ? "Prof: ON" : "Prof: OFF";
        profilerBtn.classList.toggle("active", on);
      }
      if (pfHud) pfHud.style.display = on ? "block" : "none";
    };
    window.setProfilerEnabled = (v) => {
      const next = engine.setProfilerEnabled ? engine.setProfilerEnabled(!!v) : false;
      syncProfilerBtn(next);
      return next;
    };
    const toggleProfiler = () => {
      const cur = engine.isProfilerEnabled ? engine.isProfilerEnabled() : false;
      return window.setProfilerEnabled(!cur);
    };
    if (profilerBtn) {
      syncProfilerBtn(false);
      profilerBtn.addEventListener("click", toggleProfiler);
    }

    window.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "KeyG" && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
        cycleGodCam();
      } else if (e.code === "KeyP" && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
        toggleProfiler();
      }
    });

    const csmToggleBtn = document.getElementById("btn-csm-toggle");
    let csmState = (engine.isCSMEnabled && typeof engine.isCSMEnabled === "function") ? !!engine.isCSMEnabled() : true;
    const syncCSMBtn = (enabled) => {
      csmState = !!enabled;
      if (!csmToggleBtn) return;
      csmToggleBtn.textContent = csmState ? "CSM: 2×" : "CSM: 1×";
      csmToggleBtn.classList.toggle("active", csmState);
    };
    window.setCSMEnabled = (v) => {
      const next = !!v;
      if (engine.setCSMEnabled && typeof engine.setCSMEnabled === "function") {
        engine.setCSMEnabled(next);
      }
      syncCSMBtn(next);
      return next;
    };
    if (csmToggleBtn) {
      syncCSMBtn(csmState);
      csmToggleBtn.addEventListener("click", () => {
        const cur = (engine.isCSMEnabled && typeof engine.isCSMEnabled === "function") ? !!engine.isCSMEnabled() : csmState;
        window.setCSMEnabled(!cur);
      });
    }

    // Atmospheric Height Fog Toggle
    const hfogToggleBtn = document.getElementById("btn-hfog-toggle");
    let hfogState = (engine.isHeightFogEnabled && typeof engine.isHeightFogEnabled === "function") ? !!engine.isHeightFogEnabled() : true;
    const syncHFogBtn = (enabled) => {
      hfogState = !!enabled;
      if (!hfogToggleBtn) return;
      hfogToggleBtn.textContent = hfogState ? "HFog: ON" : "HFog: OFF";
      hfogToggleBtn.classList.toggle("active", hfogState);
    };
    window.setHeightFogEnabled = (v) => {
      const next = !!v;
      if (engine.setHeightFogEnabled && typeof engine.setHeightFogEnabled === "function") {
        engine.setHeightFogEnabled(next);
      }
      syncHFogBtn(next);
      return next;
    };
    if (hfogToggleBtn) {
      syncHFogBtn(hfogState);
      hfogToggleBtn.addEventListener("click", () => {
        const cur = (engine.isHeightFogEnabled && typeof engine.isHeightFogEnabled === "function") ? !!engine.isHeightFogEnabled() : hfogState;
        window.setHeightFogEnabled(!cur);
      });
    }

    // Character Real-Time Shadow Receiving Toggle
    const charshToggleBtn = document.getElementById("btn-charsh-toggle");
    let charshState = (engine.isCharShadowEnabled && typeof engine.isCharShadowEnabled === "function") ? !!engine.isCharShadowEnabled() : true;
    const syncCharShBtn = (enabled) => {
      charshState = !!enabled;
      if (!charshToggleBtn) return;
      charshToggleBtn.textContent = charshState ? "CharSh: ON" : "CharSh: OFF";
      charshToggleBtn.classList.toggle("active", charshState);
    };
    window.setCharShadowEnabled = (v) => {
      const next = !!v;
      if (engine.setCharShadowEnabled && typeof engine.setCharShadowEnabled === "function") {
        engine.setCharShadowEnabled(next);
      }
      syncCharShBtn(next);
      return next;
    };
    if (charshToggleBtn) {
      syncCharShBtn(charshState);
      charshToggleBtn.addEventListener("click", () => {
        const cur = (engine.isCharShadowEnabled && typeof engine.isCharShadowEnabled === "function") ? !!engine.isCharShadowEnabled() : charshState;
        window.setCharShadowEnabled(!cur);
      });
    }

    // FPS Cap Cycle Toggle (0 = VSync uncapped, 60, 90, 120)
    const FPS_CAPS = [0, 60, 90, 120];
    const fpsCapBtn = document.getElementById("btn-fps-cap");
    const syncFpsCapBtn = (cap) => {
      if (!fpsCapBtn) return;
      const v = (cap === 60 || cap === 90 || cap === 120) ? cap : 0;
      fpsCapBtn.textContent = v === 0 ? "FPS: VSync" : ("FPS: " + v);
      fpsCapBtn.classList.toggle("active", v > 0);
    };
    window.setFpsCap = (cap) => {
      const next = (engine.setFpsCap && typeof engine.setFpsCap === "function")
        ? engine.setFpsCap(cap)
        : engine.optimizer.setFpsLimit(cap);
      syncFpsCapBtn(next);
      return next;
    };
    if (fpsCapBtn) {
      const initCap = (engine.getFpsCap && typeof engine.getFpsCap === "function")
        ? engine.getFpsCap()
        : engine.optimizer.getFpsLimit();
      syncFpsCapBtn(initCap);
      fpsCapBtn.addEventListener("click", () => {
        const cur = (engine.getFpsCap && typeof engine.getFpsCap === "function")
          ? engine.getFpsCap()
          : engine.optimizer.getFpsLimit();
        const idx = FPS_CAPS.indexOf(cur);
        window.setFpsCap(FPS_CAPS[(idx + 1) % FPS_CAPS.length]);
      });
    }

    // Step 5 Hero Greatsword Toggle
    const swordBtn = document.getElementById("btn-sword");
    if (swordBtn) {
      swordBtn.addEventListener("click", () => {
        window.__HIDE_SWORD__ = !window.__HIDE_SWORD__;
        const shown = !window.__HIDE_SWORD__;
        swordBtn.textContent = shown ? "Sword: On" : "Sword: Off";
        swordBtn.classList.toggle("active", shown);
      });
    }

    // Hero Rig Toggle (GLB Planar Puppet C <-> R16 Procedural)
    const heroModelBtn = document.getElementById("btn-hero-model");
    const heroModelLbl = document.getElementById("btn-hero-model-lbl");
    if (heroModelBtn && hero && typeof hero.setGlbPuppetEnabled === "function" && typeof hero.getGlbPuppetStatus === "function") {
      const syncHeroModelBtn = () => {
        const st = hero.getGlbPuppetStatus();
        const isGlb = !!(st && st.enabled);
        heroModelBtn.classList.toggle("glb-active", isGlb);
        heroModelBtn.setAttribute("aria-pressed", isGlb ? "true" : "false");
        if (heroModelLbl) {
          if (!isGlb) heroModelLbl.textContent = "Hero: R16";
          else if (st.ready) heroModelLbl.textContent = "Hero: GLB";
          else if (st.status === "fallback_r16") heroModelLbl.textContent = "Hero: R16 (Fallback)";
          else heroModelLbl.textContent = "Hero: GLB...";
        }
      };
      syncHeroModelBtn();
      // Refresh label once async GLB load completes
      const _glbPoll = setInterval(() => {
        syncHeroModelBtn();
        const st = hero.getGlbPuppetStatus();
        if (!st || st.ready || st.status === "fallback_r16" || st.status === "unavailable") {
          clearInterval(_glbPoll);
        }
      }, 250);
      heroModelBtn.addEventListener("click", () => {
        const st = hero.getGlbPuppetStatus();
        hero.setGlbPuppetEnabled(!(st && st.enabled));
        syncHeroModelBtn();
      });
    }

    // 1:1 Optimizer Preset Cycle Button (Balanced -> Ultra -> Off)
    const optBtn = document.getElementById("btn-opt-preset");
    if (optBtn) {
      optBtn.addEventListener("click", () => {
        const next = engine.optimizer.cyclePreset();
        optBtn.textContent = "Opt: " + next.name;
      });
    }

    // 1:1 1080p60 MediaRecorder Toggle
    const recBtn = document.getElementById("btn-rec");
    if (recBtn) {
      recBtn.addEventListener("click", () => {
        if (engine.isRecording()) {
          engine.stopRecording();
          recBtn.textContent = "REC 60fps";
          recBtn.classList.remove("active");
        } else if (engine.startRecording()) {
          recBtn.textContent = "STOP REC";
          recBtn.classList.add("active");
        }
      });
    }

    // Step 9 Procedural Audio Mute Toggle
    const audioBtn = document.getElementById("btn-audio");
    if (audioBtn) {
      audioBtn.addEventListener("click", () => {
        const muted = audioSys.toggleMute();
        audioBtn.textContent = muted ? "Sound: Off" : "Sound: On";
        audioBtn.classList.toggle("active", !muted);
      });
    }

    // Fullscreen Toggle Button (also hotkey F)
    const fsBtn = document.getElementById("btn-fullscreen");
    if (fsBtn) {
      const syncFsBtn = () => {
        const isFs = !!document.fullscreenElement;
        fsBtn.textContent = isFs ? "Exit Fullscreen" : "Fullscreen (F)";
        fsBtn.classList.toggle("active", isFs);
      };
      fsBtn.addEventListener("click", () => {
        if (!document.fullscreenElement) {
          if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
          }
        } else if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      });
      document.addEventListener("fullscreenchange", syncFsBtn);
      syncFsBtn();
    }

    // Dedicated PC Mode vs Mobile Mode Toggle
    const pcModeBtn = document.getElementById("btn-pc-mode");
    let isPcMode = !IS_MOBILE;
    function applyPlatformMode(pc) {
      isPcMode = !!pc;
      document.body.classList.toggle("pc-mode", isPcMode);
      document.body.classList.toggle("mobile-mode", !isPcMode);
      if (pcModeBtn) {
        pcModeBtn.textContent = isPcMode ? "Mode: PC" : "Mode: Mobile";
        pcModeBtn.classList.toggle("active", isPcMode);
      }
      if (isPcMode) {
        engine.gpu.setDprCap(CFG.rendering.dprDesktopMax);
        engine.optimizer.setBaseDprCap(CFG.rendering.dprDesktopMax);
        engine.optimizer.setPreset("PC");
        if (typeof window.setFpsCap === "function") window.setFpsCap(60); else engine.optimizer.setFpsLimit(60);
        const pcGrass = 30000;
        grass.setActiveCount(pcGrass);
        if (slider) slider.value = String(pcGrass);
        if (densLabel) densLabel.textContent = pcGrass.toLocaleString();
        if (optBtn) optBtn.textContent = "Opt: PC";
      } else {
        if (document.pointerLockElement) {
          try { document.exitPointerLock(); } catch (_) {}
        }
        engine.gpu.setDprCap(CFG.rendering.dprMobileMax);
        engine.optimizer.setBaseDprCap(CFG.rendering.dprMobileMax);
        engine.optimizer.setPreset("Balanced");
        if (typeof window.setFpsCap === "function") window.setFpsCap(60); else engine.optimizer.setFpsLimit(60);
        const mobGrass = 18000;
        grass.setActiveCount(mobGrass);
        if (slider) slider.value = String(mobGrass);
        if (densLabel) densLabel.textContent = mobGrass.toLocaleString();
        if (optBtn) optBtn.textContent = "Opt: Balanced";
      }
      window.__TORAM_PC_MODE__ = isPcMode;
    }
    window.setPcMode = applyPlatformMode;
    applyPlatformMode(isPcMode);
    if (pcModeBtn) {
      pcModeBtn.addEventListener("click", () => applyPlatformMode(!isPcMode));
    }

    if (engine.pipelinePrewarmer && typeof engine.pipelinePrewarmer.compileAll === "function") {
      try {
        window.__PREWARM_STATS__ = await engine.pipelinePrewarmer.compileAll();
      } catch (err) {
        window.__PREWARM_STATS__ = { error: err && err.message ? err.message : String(err) };
      }
    }

    engine.start();
  }

  main().catch((err) => showFallback("WebGPU Init Error: " + (err && err.message ? err.message : String(err))));

