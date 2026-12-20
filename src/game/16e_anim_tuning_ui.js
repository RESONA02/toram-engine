  // ================= game/16e_anim_tuning_ui.js =================
  // ================= GAME: PHASE 3 COLLAPSIBLE LIVE ANIMATION TUNING UI (ANIM LAB) =================
  function createAnimTuningUI(engine, hero) {
    if (typeof document === "undefined" || !document.body) return null;

    if (!window.__HEAVY_TUNING__) {
      window.__HEAVY_TUNING__ = { durScale: 1.00, stepScale: 1.00, hitstopScale: 1.40, coilScale: 1.50, trailEnabled: true };
    }
    const tuning = window.__HEAVY_TUNING__;

    const root = document.createElement("div");
    root.id = "anim-lab-root";
    root.style.cssText =
      "position:fixed;left:14px;bottom:38px;z-index:40;font:11.5px/1.35 Inter,'IBM Plex Sans Thai',system-ui,-apple-system,sans-serif;color:#e4e4e7;user-select:none;";

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.textContent = "Anim Lab";
    toggleBtn.style.cssText =
      "background:rgba(18,18,20,0.86);color:#e4e4e7;border:1px solid rgba(255,255,255,0.14);border-radius:8px;padding:6px 12px;font-weight:500;font-size:11px;letter-spacing:0.02em;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease;";

    const panel = document.createElement("div");
    panel.style.cssText =
      "display:none;position:fixed;left:14px;bottom:76px;width:272px;background:rgba(18,18,20,0.92);border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:12px;";

    const btnSt = "background:#16161a;color:#d4d4d8;border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:4px 6px;font-size:10.5px;font-weight:500;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease;";
    const btnCopperSt = "background:rgba(184,115,58,0.18);color:#f4f4f5;border:1px solid rgba(184,115,58,0.55);border-radius:6px;padding:4px 6px;font-size:10.5px;font-weight:500;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease;";
    const btnMoonSt = "background:rgba(38,184,178,0.16);color:#d7f9f7;border:1px solid rgba(38,184,178,0.55);border-radius:6px;padding:4px 6px;font-size:10.5px;font-weight:500;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease;";

    panel.innerHTML = [
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">',
      '<label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:500;color:#e4e4e7;">',
      '<input id="al-heavy" type="checkbox" checked /> Heavy Solver',
      '</label>',
      '<button id="al-swing" type="button" style="' + btnCopperSt + 'padding:4px 10px;">Combo</button>',
      '</div>',
      '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:8px;">',
      '<button id="al-ctx-run" type="button" style="' + btnSt + '">Run</button>',
      '<button id="al-ctx-dash" type="button" style="' + btnSt + '">Dash</button>',
      '<button id="al-ctx-plunge" type="button" style="' + btnSt + '">Plunge</button>',
      '<button id="al-ctx-charge" type="button" style="' + btnSt + '">Charge</button>',
      '<button id="al-art-sky" type="button" style="' + btnCopperSt + '">Sky (Q)</button>',
      '<button id="al-art-spin" type="button" style="' + btnCopperSt + '">Spin (E)</button>',
      '<button id="al-art-claw" type="button" style="' + btnCopperSt + '">Claw (X)</button>',
      '<button id="al-moonlight" type="button" style="' + btnMoonSt + '">Moon (K)</button>',
      '</div>',
      '<div style="margin-bottom:6px;">',
      '<div style="display:flex;justify-content:space-between;color:#a1a1aa;"><span>Duration</span><span id="al-dur-v" style="font-family:ui-monospace,monospace;color:#e4e4e7;">1.00x</span></div>',
      '<input id="al-dur" type="range" min="0.6" max="1.6" step="0.05" value="1.00" style="width:100%;accent-color:#b8733a;" />',
      '</div>',
      '<div style="margin-bottom:6px;">',
      '<div style="display:flex;justify-content:space-between;color:#a1a1aa;"><span>Step Lunge</span><span id="al-step-v" style="font-family:ui-monospace,monospace;color:#e4e4e7;">1.00x</span></div>',
      '<input id="al-step" type="range" min="0.0" max="1.8" step="0.05" value="1.00" style="width:100%;accent-color:#b8733a;" />',
      '</div>',
      '<div style="margin-bottom:6px;">',
      '<div style="display:flex;justify-content:space-between;color:#a1a1aa;"><span>Hitstop</span><span id="al-hit-v" style="font-family:ui-monospace,monospace;color:#e4e4e7;">1.40x</span></div>',
      '<input id="al-hit" type="range" min="0.0" max="2.0" step="0.05" value="1.40" style="width:100%;accent-color:#b8733a;" />',
      '</div>',
      '<div style="margin-bottom:6px;">',
      '<div style="display:flex;justify-content:space-between;color:#a1a1aa;"><span>Windup Coil</span><span id="al-coil-v" style="font-family:ui-monospace,monospace;color:#e4e4e7;">1.50x</span></div>',
      '<input id="al-coil" type="range" min="0.5" max="1.5" step="0.05" value="1.50" style="width:100%;accent-color:#b8733a;" />',
      '</div>',
      '<div style="display:flex;gap:12px;margin-bottom:8px;">',
      '<label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#d4d4d8;"><input id="al-trail" type="checkbox" checked /> Trail Ribbon</label>',
      '<label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#d4d4d8;"><input id="al-souls" type="checkbox" checked /> Souls Heavy</label>',
      '</div>',
      '<div id="al-tele" style="font-family:ui-monospace,SFMono-Regular,monospace;font-size:10px;color:#a1a1aa;background:#121214;border:1px solid rgba(255,255,255,0.08);border-radius:6px;padding:7px 8px;margin-bottom:8px;white-space:pre;">move: Idle (0) | t: 0.00\ninert: 0.000 | foot: - | clr: 0.00m</div>',
      '<div style="display:flex;gap:6px;">',
      '<button id="al-copy" type="button" style="flex:1;' + btnSt + '">Copy JSON</button>',
      '<button id="al-reset" type="button" style="' + btnSt + 'padding:4px 10px;">Reset</button>',
      '</div>',
    ].join("");

    root.appendChild(toggleBtn);
    root.appendChild(panel);
    document.body.appendChild(root);

    const chkHeavy = panel.querySelector("#al-heavy");
    const btnSwing = panel.querySelector("#al-swing");
    const btnMoon = panel.querySelector("#al-moonlight");
    const wakeAndTrigger = (fn) => {
      if (typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
      fn();
    };
    const bindAlBtn = (sel, fn) => {
      const b = panel.querySelector(sel);
      if (b) b.addEventListener("click", () => wakeAndTrigger(fn));
    };
    bindAlBtn("#al-ctx-run", () => { if (engine.inputCam && engine.inputCam.triggerMove) engine.inputCam.triggerMove(6); });
    bindAlBtn("#al-ctx-dash", () => { if (engine.inputCam && engine.inputCam.triggerMove) engine.inputCam.triggerMove(7); });
    bindAlBtn("#al-ctx-plunge", () => {
      if (engine.inputCam) {
        engine.inputCam.playerPos.y = Math.max(engine.inputCam.playerPos.y, 1.85);
        engine.inputCam.playerPos.grounded = false;
        if (engine.inputCam.triggerMove) engine.inputCam.triggerMove(8);
      }
    });
    bindAlBtn("#al-ctx-charge", () => { if (engine.inputCam && engine.inputCam.triggerMove) engine.inputCam.triggerMove(9, { skipChargeHold: true, chargeTier: 2 }); });
    bindAlBtn("#al-art-sky", () => { if (engine.inputCam && engine.inputCam.triggerMove) engine.inputCam.triggerMove(10); });
    bindAlBtn("#al-art-spin", () => { if (engine.inputCam && engine.inputCam.triggerMove) engine.inputCam.triggerMove(11); });
    bindAlBtn("#al-art-claw", () => { if (engine.inputCam && engine.inputCam.triggerMove) engine.inputCam.triggerMove(12); });
    if (btnMoon) {
      btnMoon.addEventListener("click", () => wakeAndTrigger(() => {
        if (typeof window.triggerMoonlightArt === "function") window.triggerMoonlightArt();
      }));
    }

    const slDur = panel.querySelector("#al-dur");
    const slStep = panel.querySelector("#al-step");
    const slHit = panel.querySelector("#al-hit");
    const lbDur = panel.querySelector("#al-dur-v");
    const lbStep = panel.querySelector("#al-step-v");
    const lbHit = panel.querySelector("#al-hit-v");
    const slCoil = panel.querySelector("#al-coil");
    const lbCoil = panel.querySelector("#al-coil-v");
    const chkTrail = panel.querySelector("#al-trail");
    const chkSouls = panel.querySelector("#al-souls");
    if (typeof window.__SOULS_HEAVY_STYLE__ === "undefined") window.__SOULS_HEAVY_STYLE__ = true;
    if (chkSouls) {
      chkSouls.checked = window.__SOULS_HEAVY_STYLE__ !== false;
      chkSouls.addEventListener("change", () => {
        window.__SOULS_HEAVY_STYLE__ = !!chkSouls.checked;
        if (typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
      });
    }
    const elTele = panel.querySelector("#al-tele");
    const btnCopy = panel.querySelector("#al-copy");
    const btnReset = panel.querySelector("#al-reset");

    let open = false;
    let lastTele = "";

    function syncLabels() {
      lbDur.textContent = tuning.durScale.toFixed(2) + "x";
      lbStep.textContent = tuning.stepScale.toFixed(2) + "x";
      lbHit.textContent = tuning.hitstopScale.toFixed(2) + "x";
      lbCoil.textContent = (Number.isFinite(tuning.coilScale) ? tuning.coilScale : 1.0).toFixed(2) + "x";
      chkTrail.checked = tuning.trailEnabled !== false;
    }

    chkHeavy.checked = window.__USE_HEAVY_ANIM_SOLVER__ !== false;
    chkHeavy.addEventListener("change", () => {
      window.__USE_HEAVY_ANIM_SOLVER__ = !!chkHeavy.checked;
      if (typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
    });
    btnSwing.addEventListener("click", () => wakeAndTrigger(() => {
      if (engine.inputCam) {
        if (typeof engine.inputCam.queueAttackInput === "function") {
          engine.inputCam.queueAttackInput();
        } else if (typeof engine.inputCam.triggerAttack === "function") {
          engine.inputCam.triggerAttack();
        }
      }
    }));
    slDur.addEventListener("input", () => { tuning.durScale = parseFloat(slDur.value) || 1.0; syncLabels(); });
    slStep.addEventListener("input", () => { tuning.stepScale = parseFloat(slStep.value) || 1.0; syncLabels(); });
    slHit.addEventListener("input", () => { tuning.hitstopScale = parseFloat(slHit.value) || 1.0; syncLabels(); });
    slCoil.addEventListener("input", () => { tuning.coilScale = parseFloat(slCoil.value) || 1.0; syncLabels(); });
    chkTrail.addEventListener("change", () => { tuning.trailEnabled = !!chkTrail.checked; });
    btnReset.addEventListener("click", () => {
      tuning.durScale = 1.00;
      tuning.stepScale = 1.00;
      tuning.hitstopScale = 1.40;
      tuning.coilScale = 1.50;
      tuning.trailEnabled = true;
      slDur.value = "1.00";
      slStep.value = "1.00";
      slHit.value = "1.40";
      slCoil.value = "1.50";
      chkTrail.checked = true;
      chkHeavy.checked = true;
      window.__USE_HEAVY_ANIM_SOLVER__ = true;
      syncLabels();
    });
    btnCopy.addEventListener("click", () => {
      const payload = JSON.stringify({
        heavySolver: window.__USE_HEAVY_ANIM_SOLVER__ !== false,
        durScale: tuning.durScale,
        stepScale: tuning.stepScale,
        hitstopScale: tuning.hitstopScale,
        coilScale: tuning.coilScale,
        trailEnabled: tuning.trailEnabled !== false,
      });
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(payload).catch(() => {});
      }
      btnCopy.textContent = "Copied";
      setTimeout(() => { btnCopy.textContent = "Copy JSON"; }, 900);
    });
    toggleBtn.addEventListener("click", () => {
      open = !open;
      panel.style.display = open ? "block" : "none";
      if (open && typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
    });

    engine.registerUpdate(() => {
      if (!open || !hero || typeof hero.getHeavyAnimDebug !== "function") return;
      const d = hero.getHeavyAnimDebug();
      const foot = d.activeStepFoot === 1 ? "L" : (d.activeStepFoot === 2 ? "R" : "-");
      const text =
        "move: " + (d.moveName || "Idle") + " (" + d.attackStage + ") | t: " + d.attackProgress.toFixed(2) +
        "\ninert: " + (d.inertOffsetMag || 0).toFixed(3) + " | foot: " + foot + " | clr: " + d.bladeTipClearance.toFixed(2) + "m" + (d.swordClamped ? " [C]" : "") +
        "\nrecoil: " + d.bladeRecoil.toFixed(3) + " | trail: " + (d.trailWindowActive ? "ON" : "off");
      if (text !== lastTele) {
        lastTele = text;
        elTele.textContent = text;
      }
    });

    return { root, toggleBtn, panel, isOpen: () => open };
  }


