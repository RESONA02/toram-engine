  // ================= game/16f_pose_editor_ui.js =================
  // ================= GAME: PHASE 5 LIVE 12-MOVE KEYFRAME POSE EDITOR (SAVE / RESET / UNDO / REDO) =================
  function createPoseEditorUI(engine, hero) {
    if (typeof document === "undefined" || !document.body) return null;
    if (!window.__KEYFRAME_CLIPS__ || !window.DEFAULT_GREATSWORD_CLIPS) return null;

    if (!window.__POSE_EDITOR_OVERRIDE__) {
      window.__POSE_EDITOR_OVERRIDE__ = { active: false, stage: 1, t: 0.0, pose: {} };
    }
    const ov = window.__POSE_EDITOR_OVERRIDE__;

    const SLIDER_SPECS = [
      { key: "hipY",       label: "Hip Drop",    min: -0.26,  max: 0.08,  step: 0.005 },
      { key: "hipRx",      label: "Hip Pitch",   min: -0.35,  max: 0.35,  step: 0.01 },
      { key: "hipRy",      label: "Hip Yaw",     min: -1.40,  max: 1.40,  step: 0.02 },
      { key: "chRx",       label: "Chest Pitch", min: -0.35,  max: 0.35,  step: 0.01 },
      { key: "chRy",       label: "Chest Yaw",   min: -1.60,  max: 1.60,  step: 0.02 },
      { key: "aRRx",       label: "Arm Pitch",   min: -2.85,  max: 1.20,  step: 0.02 },
      { key: "aRRy",       label: "Arm Yaw",     min: -1.60,  max: 1.60,  step: 0.02 },
      { key: "aRRz",       label: "Arm Roll",    min: -1.20,  max: 0.80,  step: 0.02 },
      { key: "eRRx",       label: "Elbow Bend",  min: -1.85,  max: -0.05, step: 0.02 },
      { key: "swordPitch", label: "Sword Pitch", min: 0.00,   max: 3.40,  step: 0.02 },
      { key: "swordRoll",  label: "Edge Angle",  min: -1.60,  max: 1.60,  step: 0.02 },
      { key: "spin",       label: "Root Spin",   min: -12.60, max: 12.60, step: 0.05 },
      { key: "flip",       label: "Flip Pitch",  min: -6.30,  max: 6.30,  step: 0.05 },
      { key: "leapY",      label: "Leap Height", min: 0.00,   max: 2.00,  step: 0.02 },
    ];

    const MAX_HIST = 40;
    const undoStack = [];
    const redoStack = [];
    function snapshotJson() {
      return JSON.stringify(window.__KEYFRAME_CLIPS__);
    }
    function pushUndo() {
      const snap = snapshotJson();
      if (undoStack.length && undoStack[undoStack.length - 1] === snap) return;
      undoStack.push(snap);
      if (undoStack.length > MAX_HIST) undoStack.shift();
      redoStack.length = 0;
      syncHistoryBtns();
    }

    const root = document.createElement("div");
    root.id = "pose-editor-root";
    root.style.cssText =
      "position:fixed;left:98px;bottom:38px;z-index:41;font:11.5px/1.35 Inter,'IBM Plex Sans Thai',system-ui,-apple-system,sans-serif;color:#e4e4e7;user-select:none;";

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.textContent = "Pose Editor";
    toggleBtn.style.cssText =
      "background:rgba(18,18,20,0.86);color:#e4e4e7;border:1px solid rgba(255,255,255,0.14);border-radius:8px;padding:6px 12px;font-weight:500;font-size:11px;letter-spacing:0.02em;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease;";

    const panel = document.createElement("div");
    panel.style.cssText =
      "display:none;position:fixed;right:14px;top:64px;width:284px;max-height:calc(100vh - 84px);overflow-y:auto;background:rgba(18,18,20,0.94);border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:12px;";

    const stageOptionsHtml = [];
    const stageOrder = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 4];
    for (let i = 0; i < stageOrder.length; i++) {
      const s = stageOrder[i];
      const mv = window.ATTACK_MOVES && window.ATTACK_MOVES[s];
      const label = mv ? (s + ". " + mv.name + " [" + mv.keyHint + "]") : ("Stage " + s);
      stageOptionsHtml.push('<option value="' + s + '">' + label + '</option>');
    }

    const slidersHtml = SLIDER_SPECS.map((s) => (
      '<div style="margin-bottom:5px;">' +
      '<div style="display:flex;justify-content:space-between;color:#a1a1aa;font-size:11px;"><span>' + s.label + '</span><span id="pe-v-' + s.key + '" style="font-family:ui-monospace,monospace;color:#e4e4e7;">0.00</span></div>' +
      '<input id="pe-s-' + s.key + '" type="range" min="' + s.min + '" max="' + s.max + '" step="' + s.step + '" value="0" style="width:100%;height:14px;accent-color:#b8733a;" />' +
      '</div>'
    )).join("");

    const SLASH_SLIDERS = [
      { key: "yawOff", label: "Yaw Off",  min: -3.14, max: 3.14, step: 0.01 },
      { key: "roll",   label: "Roll",     min: -1.57, max: 1.57, step: 0.01 },
      { key: "pitch",  label: "Pitch",    min: -1.57, max: 1.57, step: 0.01 },
      { key: "yOff",   label: "Y Off",    min:  0.20, max: 2.20, step: 0.01 },
      { key: "fwdOff", label: "Fwd Off",  min: -0.50, max: 1.20, step: 0.01 },
      { key: "radius", label: "Radius",   min:  1.00, max: 3.50, step: 0.02 },
      { key: "beatU",  label: "Beat U",   min:  0.00, max: 0.95, step: 0.01 },
      { key: "dur",    label: "Dur (s)",  min:  0.12, max: 0.60, step: 0.01 },
    ];
    const slashSlidersHtml = SLASH_SLIDERS.map((s) => (
      '<div style="margin-bottom:5px;">' +
      '<div style="display:flex;justify-content:space-between;color:#a1a1aa;font-size:11px;"><span>' + s.label + '</span><span id="pe-slv-' + s.key + '" style="font-family:ui-monospace,monospace;color:#e4e4e7;">0.00</span></div>' +
      '<input id="pe-sls-' + s.key + '" type="range" min="' + s.min + '" max="' + s.max + '" step="' + s.step + '" value="0" style="width:100%;height:14px;accent-color:#b8733a;" />' +
      '</div>'
    )).join("");

    const peBtnSt = "background:#16161a;color:#d4d4d8;border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:4px 0;font-size:11px;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease;";

    panel.innerHTML = [
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">',
      '<strong style="font-size:12px;font-weight:600;color:#f4f4f5;">Pose Editor (12 Moves)</strong>',
      '<button id="pe-close" type="button" style="background:transparent;color:#a1a1aa;border:none;font-size:13px;cursor:pointer;padding:2px 4px;">Close</button>',
      '</div>',
      '<div style="margin-bottom:6px;">',
      '<select id="pe-stage-select" style="width:100%;background:#16161a;color:#f4f4f5;border:1px solid rgba(255,255,255,0.16);border-radius:6px;padding:5px 8px;font-size:11px;cursor:pointer;">',
      stageOptionsHtml.join(""),
      '</select>',
      '</div>',
      '<div style="display:flex;gap:5px;margin-bottom:8px;">',
      '<button id="pe-tabbtn-pose" type="button" style="flex:1;' + peBtnSt + '">Pose</button>',
      '<button id="pe-tabbtn-slash" type="button" style="flex:1;' + peBtnSt + '">Slash</button>',
      '</div>',
      '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">',
      '<button id="pe-freeze" type="button" style="background:rgba(184,115,58,0.22);color:#f4f4f5;border:1px solid #b8733a;border-radius:6px;padding:4px 9px;font-size:11px;font-weight:500;cursor:pointer;">Freeze</button>',
      '<input id="pe-time" type="range" min="0" max="1" step="0.01" value="0" style="flex:1;accent-color:#b8733a;" />',
      '<span id="pe-time-v" style="width:32px;text-align:right;font-family:ui-monospace,monospace;color:#e4e4e7;">0.00</span>',
      '</div>',
      '<div id="pe-tab-pose">',
      '<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:4px;margin-bottom:8px;">',
      '<button class="pe-kf" data-kf="0" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F1</button>',
      '<button class="pe-kf" data-kf="1" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F2</button>',
      '<button class="pe-kf" data-kf="2" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F3</button>',
      '<button class="pe-kf" data-kf="3" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F4</button>',
      '<button class="pe-kf" data-kf="4" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F5</button>',
      '<button class="pe-kf" data-kf="5" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F6</button>',
      '<button class="pe-kf" data-kf="6" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F7</button>',
      '<button class="pe-kf" data-kf="7" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F8</button>',
      '<button class="pe-kf" data-kf="8" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F9</button>',
      '<button class="pe-kf" data-kf="9" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F10</button>',
      '<button class="pe-kf" data-kf="10" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F11</button>',
      '<button class="pe-kf" data-kf="11" type="button" style="padding:3px 0;border-radius:5px;border:1px solid rgba(255,255,255,0.12);cursor:pointer;font-size:10px;">F12</button>',
      '</div>',
      slidersHtml,
      '<div style="display:flex;gap:5px;margin-top:8px;margin-bottom:5px;">',
      '<button id="pe-undo" type="button" style="flex:1;' + peBtnSt + '">Undo</button>',
      '<button id="pe-redo" type="button" style="flex:1;' + peBtnSt + '">Redo</button>',
      '</div>',
      '<div style="display:flex;gap:5px;margin-bottom:5px;">',
      '<button id="pe-save" type="button" style="flex:1;background:rgba(184,115,58,0.22);color:#f4f4f5;border:1px solid #b8733a;border-radius:6px;padding:5px 0;font-weight:500;cursor:pointer;">Save</button>',
      '<button id="pe-copy" type="button" style="flex:1;' + peBtnSt + 'padding:5px 0;">Copy JSON</button>',
      '<button id="pe-dl" type="button" style="flex:1;' + peBtnSt + 'padding:5px 0;">Export .json</button>',
      '</div>',
      '<div style="display:flex;gap:5px;">',
      '<button id="pe-reset-kf" type="button" style="flex:1;background:rgba(185,68,68,0.16);color:#f4d0d0;border:1px solid rgba(185,68,68,0.38);border-radius:6px;padding:4px 0;cursor:pointer;">Reset KF</button>',
      '<button id="pe-reset-all" type="button" style="flex:1;background:rgba(185,68,68,0.24);color:#fde2e2;border:1px solid rgba(185,68,68,0.48);border-radius:6px;padding:4px 0;cursor:pointer;">Reset All</button>',
      '</div>',
      '</div>',
      '<div id="pe-tab-slash" style="display:none;">',
      '<div style="display:flex;align-items:center;gap:4px;margin-bottom:6px;">',
      '<div id="pe-sl-beats" style="display:flex;flex:1;gap:4px;"></div>',
      '<button id="pe-sl-hand" type="button" style="width:44px;' + peBtnSt + '">Hand: R</button>',
      '</div>',
      '<div style="display:flex;gap:5px;margin-bottom:8px;">',
      '<button id="pe-sl-arc" type="button" style="flex:1;' + peBtnSt + '">Blade Arc: ON</button>',
      '<button id="pe-sl-pin" type="button" style="flex:1;' + peBtnSt + '">Pin Preview: ON</button>',
      '</div>',
      slashSlidersHtml,
      '<div style="display:flex;gap:5px;margin-top:8px;margin-bottom:5px;">',
      '<button id="pe-sl-sample" type="button" style="flex:1;' + peBtnSt + 'padding:5px 0;">Sample Arc</button>',
      '<button id="pe-sl-autofit" type="button" style="flex:1;background:rgba(184,115,58,0.22);color:#f4f4f5;border:1px solid #b8733a;border-radius:6px;padding:5px 0;font-size:11px;font-weight:500;cursor:pointer;">Auto-Fit Blade</button>',
      '</div>',
      '<div style="display:flex;gap:5px;margin-bottom:5px;">',
      '<button id="pe-sl-copy" type="button" style="flex:1;' + peBtnSt + 'padding:5px 0;">Copy Spec</button>',
      '<button id="pe-sl-reset-beat" type="button" style="flex:1;background:rgba(185,68,68,0.16);color:#f4d0d0;border:1px solid rgba(185,68,68,0.38);border-radius:6px;padding:4px 0;font-size:11px;cursor:pointer;">Reset Beat</button>',
      '<button id="pe-sl-reset-all" type="button" style="flex:1;background:rgba(185,68,68,0.24);color:#fde2e2;border:1px solid rgba(185,68,68,0.48);border-radius:6px;padding:4px 0;font-size:11px;cursor:pointer;">Reset All</button>',
      '</div>',
      '</div>',
      '<div id="pe-json-box" style="display:none;margin:6px 0;">',
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">',
      '<span style="font-size:10px;color:#a1a1aa;">Output (Ctrl+C / Select All)</span>',
      '<button id="pe-json-close" type="button" style="background:none;border:none;color:#a1a1aa;font-size:10px;cursor:pointer;">Hide</button>',
      '</div>',
      '<textarea id="pe-json-out" readonly style="width:100%;height:110px;box-sizing:border-box;background:#121214;color:#e4e4e7;border:1px solid rgba(255,255,255,0.14);border-radius:6px;padding:6px;font-family:monospace;font-size:10px;resize:vertical;"></textarea>',
      '</div>',
      '<div id="pe-status" style="margin-top:6px;font-size:10.5px;color:#d6945c;min-height:14px;"></div>',
    ].join("");

    root.appendChild(toggleBtn);
    document.body.appendChild(root);
    document.body.appendChild(panel);

    let open = false;
    let curTab = "pose";
    let curStage = 1;
    let curKf = 0;
    let curBeat = 0;
    let frozen = false;
    let curTime = 0.0;
    const stageSelect = panel.querySelector("#pe-stage-select");
    const tabBtnPose = panel.querySelector("#pe-tabbtn-pose");
    const tabBtnSlash = panel.querySelector("#pe-tabbtn-slash");
    const tabPanePose = panel.querySelector("#pe-tab-pose");
    const tabPaneSlash = panel.querySelector("#pe-tab-slash");
    const slBeatsWrap = panel.querySelector("#pe-sl-beats");
    const btnSlHand = panel.querySelector("#pe-sl-hand");
    const btnSlArc = panel.querySelector("#pe-sl-arc");
    const btnSlPin = panel.querySelector("#pe-sl-pin");
    const btnSlSample = panel.querySelector("#pe-sl-sample");
    const btnSlAutoFit = panel.querySelector("#pe-sl-autofit");
    const btnSlCopy = panel.querySelector("#pe-sl-copy");
    const btnSlResetBeat = panel.querySelector("#pe-sl-reset-beat");
    const btnSlResetAll = panel.querySelector("#pe-sl-reset-all");
    const kfBtns = Array.from(panel.querySelectorAll(".pe-kf"));
    const btnClose = panel.querySelector("#pe-close");
    const btnFreeze = panel.querySelector("#pe-freeze");
    const slTime = panel.querySelector("#pe-time");
    const lbTime = panel.querySelector("#pe-time-v");
    const btnUndo = panel.querySelector("#pe-undo");
    const btnRedo = panel.querySelector("#pe-redo");
    const btnSave = panel.querySelector("#pe-save");
    const btnCopy = panel.querySelector("#pe-copy");
    const btnDl = panel.querySelector("#pe-dl");
    const jsonBox = panel.querySelector("#pe-json-box");
    const jsonOut = panel.querySelector("#pe-json-out");
    const btnJsonClose = panel.querySelector("#pe-json-close");
    const btnResetKf = panel.querySelector("#pe-reset-kf");
    const btnResetAll = panel.querySelector("#pe-reset-all");
    const elStatus = panel.querySelector("#pe-status");

    function setStatus(msg) {
      elStatus.textContent = msg;
      setTimeout(() => { if (elStatus.textContent === msg) elStatus.textContent = ""; }, 1800);
    }
    function syncHistoryBtns() {
      btnUndo.disabled = undoStack.length === 0;
      btnRedo.disabled = redoStack.length === 0;
      btnUndo.style.opacity = btnUndo.disabled ? "0.45" : "1";
      btnRedo.style.opacity = btnRedo.disabled ? "0.45" : "1";
    }
    function applyOverride() {
      ov.active = open && frozen;
      ov.stage = curStage;
      ov.t = curTime;
      if (ov.active && window.evalKeyframeClip && window.__KEYFRAME_CLIPS__[curStage]) {
        window.evalKeyframeClip(window.__KEYFRAME_CLIPS__[curStage], curTime, ov.pose);
      }
      const calSt = window.__SLASH_CALIBRATOR_STATE__;
      if (calSt) {
        calSt.previewActive = open && frozen && curTab === "slash";
        calSt.stage = curStage;
        calSt.beatIdx = curBeat;
        calSt.t = curTime;
      }
      if (typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
    }
    function getEffectiveBeatU(stage, beatIdx, sp) {
      if (sp && sp.beatU !== null && Number.isFinite(sp.beatU)) return sp.beatU;
      const mv = window.ATTACK_MOVES && window.ATTACK_MOVES[stage];
      if (!mv) return 0.25;
      if (beatIdx === 0) return mv.windupEnd;
      const hu = (mv.hits && mv.hits[beatIdx]) ? mv.hits[beatIdx].u : mv.windupEnd + 0.14;
      return Math.max(mv.windupEnd, hu - 0.06);
    }
    function sampleCurrentBladeArc(metaOut) {
      const cal = window.__SLASH_CALIBRATOR__;
      const calSt = window.__SLASH_CALIBRATOR_STATE__;
      if (!cal || !calSt || !hero || typeof hero.sampleClipBladeArc !== "function") return 0;
      const specs = cal.getSpecs(curStage);
      const sp = specs && specs[curBeat];
      if (!sp) { calSt.arcCount = 0; return 0; }
      const mv = window.ATTACK_MOVES && window.ATTACK_MOVES[curStage];
      const u0 = getEffectiveBeatU(curStage, curBeat, sp);
      const spanU = Math.min(0.45, Math.max(0.16, (sp.dur || 0.26) / Math.max(0.1, mv ? mv.dur : 0.6)));
      const u1 = Math.min(0.98, u0 + spanU);
      const n = hero.sampleClipBladeArc(curStage, sp.hand === "L" ? "L" : "R", u0, u1, calSt.arcPoints, 16, metaOut);
      calSt.arcCount = n;
      if (typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
      return n;
    }
    function autoFitSlashToBlade() {
      const cal = window.__SLASH_CALIBRATOR__;
      const calSt = window.__SLASH_CALIBRATOR_STATE__;
      if (!cal || !calSt) return false;
      const meta = { avgLeapY: 0, baseX: 0, baseY: 0, baseZ: 0, yaw: 0 };
      const n = sampleCurrentBladeArc(meta);
      if (n < 3) return false;
      const ap = calSt.arcPoints;
      const sy = Math.sin(meta.yaw), cy = Math.cos(meta.yaw);
      const local = [];
      let cx = 0, cyS = 0, cz = 0;
      for (let i = 0; i < n; i++) {
        const wx = ap[i * 3] - meta.baseX;
        const wy = ap[i * 3 + 1] - meta.baseY;
        const wz = ap[i * 3 + 2] - meta.baseZ;
        // Inverse Y rotation by hero facingYaw into hero-local frame
        const lx =  wx * cy - wz * sy;
        const lz =  wx * sy + wz * cy;
        local.push([lx, wy, lz]);
        cx += lx; cyS += wy; cz += lz;
      }
      cx /= n; cyS /= n; cz /= n;
      const mid = Math.floor(n / 2);
      const p0 = local[0], pm = local[mid], p1 = local[n - 1];
      const v1x = pm[0] - p0[0], v1y = pm[1] - p0[1], v1z = pm[2] - p0[2];
      const v2x = p1[0] - p0[0], v2y = p1[1] - p0[1], v2z = p1[2] - p0[2];
      let nx = v1y * v2z - v1z * v2y;
      let ny = v1z * v2x - v1x * v2z;
      let nz = v1x * v2y - v1y * v2x;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen < 1e-4) return false;
      nx /= nLen; ny /= nLen; nz /= nLen;
      const spinDir = ny >= 0 ? 1 : -1;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const pitch = Math.asin(Math.max(-0.98, Math.min(0.98, nz)));
      const roll = Math.atan2(-nx, Math.max(1e-4, ny));
      // Average radius from hero-center chest pivot to blade tip
      let rSum = 0;
      for (let i = 0; i < n; i++) {
        rSum += Math.hypot(local[i][0], local[i][1] - cyS, local[i][2]);
      }
      const radius = Math.max(1.2, Math.min(3.2, (rSum / n) * 1.12));
      const midYaw = Math.atan2(pm[0], pm[2]);
      cal.updateSpec(curStage, curBeat, {
        yawOff: Math.max(-3.14, Math.min(3.14, midYaw)),
        roll: Math.max(-1.57, Math.min(1.57, roll)),
        pitch: Math.max(-1.57, Math.min(1.57, pitch)),
        spinDir,
        radius,
        yOff: Math.max(0.20, Math.min(2.20, cyS)),
        fwdOff: Math.max(-0.50, Math.min(1.20, cz * 0.35)),
      });
      return true;
    }
    function syncSlashUI() {
      const cal = window.__SLASH_CALIBRATOR__;
      const calSt = window.__SLASH_CALIBRATOR_STATE__;
      const onPose = curTab === "pose";
      tabPanePose.style.display = onPose ? "block" : "none";
      tabPaneSlash.style.display = onPose ? "none" : "block";
      tabBtnPose.style.background = onPose ? "rgba(184,115,58,0.28)" : "#16161a";
      tabBtnPose.style.borderColor = onPose ? "#b8733a" : "rgba(255,255,255,0.12)";
      tabBtnPose.style.color = onPose ? "#f4f4f5" : "#a1a1aa";
      tabBtnSlash.style.background = !onPose ? "rgba(184,115,58,0.28)" : "#16161a";
      tabBtnSlash.style.borderColor = !onPose ? "#b8733a" : "rgba(255,255,255,0.12)";
      tabBtnSlash.style.color = !onPose ? "#f4f4f5" : "#a1a1aa";
      if (!cal || !calSt) return;
      const specs = cal.getSpecs(curStage) || [];
      if (curBeat >= specs.length) curBeat = Math.max(0, specs.length - 1);
      slBeatsWrap.innerHTML = "";
      for (let i = 0; i < specs.length; i++) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = "B" + (i + 1);
        const active = i === curBeat;
        b.style.cssText = "flex:1;padding:4px 0;font-size:10.5px;border-radius:6px;cursor:pointer;border:1px solid " + (active ? "#b8733a" : "rgba(255,255,255,0.12)") + ";background:" + (active ? "rgba(184,115,58,0.28)" : "#16161a") + ";color:" + (active ? "#f4f4f5" : "#a1a1aa") + ";";
        b.addEventListener("click", () => {
          curBeat = i;
          const spNow = specs[i];
          if (spNow) curTime = Math.min(0.98, getEffectiveBeatU(curStage, i, spNow) + 0.08);
          sampleCurrentBladeArc();
          syncUI();
        });
        slBeatsWrap.appendChild(b);
      }
      const sp = specs[curBeat];
      if (sp) {
        btnSlHand.textContent = sp.hand === "L" ? "L" : "R";
        for (const s of SLASH_SLIDERS) {
          const sl = panel.querySelector("#pe-sls-" + s.key);
          const lb = panel.querySelector("#pe-slv-" + s.key);
          const v = s.key === "beatU" ? getEffectiveBeatU(curStage, curBeat, sp) : (Number.isFinite(sp[s.key]) ? sp[s.key] : 0);
          sl.value = String(v);
          lb.textContent = v.toFixed(2);
        }
      }
      btnSlArc.textContent = calSt.showBladeArc ? "Blade Arc: ON" : "Blade Arc: OFF";
      btnSlArc.style.borderColor = calSt.showBladeArc ? "#b8733a" : "rgba(255,255,255,0.12)";
      btnSlPin.textContent = calSt.forceVisible ? "Pin Preview: ON" : "Pin Preview: OFF";
      btnSlPin.style.borderColor = calSt.forceVisible ? "#b8733a" : "rgba(255,255,255,0.12)";
    }
    function syncUI() {
      const frames = window.__KEYFRAME_CLIPS__[curStage] || window.__KEYFRAME_CLIPS__[1];
      if (curKf >= frames.length) curKf = frames.length - 1;
      if (stageSelect) stageSelect.value = String(curStage);
      for (const b of kfBtns) {
        const idx = parseInt(b.dataset.kf, 10);
        const visible = idx < frames.length;
        b.style.display = visible ? "" : "none";
        const active = idx === curKf;
        b.style.background = active ? "rgba(184,115,58,0.28)" : "#16161a";
        b.style.borderColor = active ? "#b8733a" : "rgba(255,255,255,0.12)";
        b.style.color = active ? "#f4f4f5" : "#a1a1aa";
      }
      const frame = frames[curKf];
      for (const s of SLIDER_SPECS) {
        const sl = panel.querySelector("#pe-s-" + s.key);
        const lb = panel.querySelector("#pe-v-" + s.key);
        const v = Number.isFinite(frame[s.key]) ? frame[s.key] : 0;
        sl.value = String(v);
        lb.textContent = v.toFixed(2);
      }
      slTime.value = String(curTime);
      lbTime.textContent = curTime.toFixed(2);
      btnFreeze.textContent = frozen ? "Unfreeze" : "Freeze";
      btnFreeze.style.background = frozen ? "rgba(184,115,58,0.34)" : "#16161a";
      btnFreeze.style.borderColor = frozen ? "#b8733a" : "rgba(255,255,255,0.16)";
      syncHistoryBtns();
      syncSlashUI();
      applyOverride();
    }

    function doUndo() {
      if (undoStack.length === 0) return;
      redoStack.push(snapshotJson());
      window.__KEYFRAME_CLIPS__ = JSON.parse(undoStack.pop());
      window.__USE_KEYFRAME_CLIPS__ = true;
      syncUI();
      setStatus("Undone");
    }
    function doRedo() {
      if (redoStack.length === 0) return;
      undoStack.push(snapshotJson());
      window.__KEYFRAME_CLIPS__ = JSON.parse(redoStack.pop());
      window.__USE_KEYFRAME_CLIPS__ = true;
      syncUI();
      setStatus("Redone");
    }

    if (stageSelect) {
      stageSelect.addEventListener("change", () => {
        curStage = parseInt(stageSelect.value, 10) || 1;
        curBeat = 0;
        const frames = window.__KEYFRAME_CLIPS__[curStage] || window.__KEYFRAME_CLIPS__[1];
        if (curKf >= frames.length) curKf = frames.length - 1;
        curTime = frames[curKf].t;
        frozen = true;
        if (curTab === "slash") {
          const specs = window.__SLASH_CALIBRATOR__ && window.__SLASH_CALIBRATOR__.getSpecs(curStage);
          if (specs && specs[0]) curTime = Math.min(0.98, getEffectiveBeatU(curStage, 0, specs[0]) + 0.08);
          sampleCurrentBladeArc();
        }
        syncUI();
      });
    }
    tabBtnPose.addEventListener("click", () => {
      curTab = "pose";
      syncUI();
    });
    tabBtnSlash.addEventListener("click", () => {
      curTab = "slash";
      frozen = true;
      const specs = window.__SLASH_CALIBRATOR__ && window.__SLASH_CALIBRATOR__.getSpecs(curStage);
      if (specs && specs[curBeat] && curTime < 0.05) {
        curTime = Math.min(0.98, getEffectiveBeatU(curStage, curBeat, specs[curBeat]) + 0.08);
      }
      sampleCurrentBladeArc();
      syncUI();
    });
    btnSlHand.addEventListener("click", () => {
      const cal = window.__SLASH_CALIBRATOR__;
      const specs = cal && cal.getSpecs(curStage);
      if (!specs || !specs[curBeat]) return;
      cal.updateSpec(curStage, curBeat, { hand: specs[curBeat].hand === "L" ? "R" : "L" });
      sampleCurrentBladeArc();
      syncUI();
    });
    btnSlArc.addEventListener("click", () => {
      const calSt = window.__SLASH_CALIBRATOR_STATE__;
      if (!calSt) return;
      calSt.showBladeArc = !calSt.showBladeArc;
      if (calSt.showBladeArc) sampleCurrentBladeArc();
      syncUI();
    });
    btnSlPin.addEventListener("click", () => {
      const calSt = window.__SLASH_CALIBRATOR_STATE__;
      if (!calSt) return;
      calSt.forceVisible = !calSt.forceVisible;
      syncUI();
    });
    for (const s of SLASH_SLIDERS) {
      const sl = panel.querySelector("#pe-sls-" + s.key);
      const lb = panel.querySelector("#pe-slv-" + s.key);
      sl.addEventListener("input", () => {
        const val = parseFloat(sl.value);
        lb.textContent = val.toFixed(2);
        const cal = window.__SLASH_CALIBRATOR__;
        if (cal) {
          const patch = {};
          patch[s.key] = val;
          cal.updateSpec(curStage, curBeat, patch);
        }
        frozen = true;
        applyOverride();
      });
    }
    btnSlSample.addEventListener("click", () => {
      const n = sampleCurrentBladeArc();
      setStatus(n > 0 ? ("Sampled " + n + " blade points") : "Sample unavailable");
      applyOverride();
    });
    btnSlAutoFit.addEventListener("click", () => {
      const ok = autoFitSlashToBlade();
      syncUI();
      setStatus(ok ? "Auto-fitted & saved" : "Auto-fit failed");
    });
    btnSlCopy.addEventListener("click", () => {
      const cal = window.__SLASH_CALIBRATOR__;
      if (!cal) return;
      const txt = cal.formatSpecsCode();
      showJsonBox(txt);
      let ok = false;
      try {
        if (typeof document.execCommand === "function") ok = document.execCommand("copy");
      } catch (_e) {}
      if (ok) { setStatus("Copied SLASH_PLANE_SPECS"); return; }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(txt).then(
          () => setStatus("Copied SLASH_PLANE_SPECS"),
          () => setStatus("Press Ctrl+C in box below")
        );
      } else {
        setStatus("Press Ctrl+C in box below");
      }
    });
    btnSlResetBeat.addEventListener("click", () => {
      const cal = window.__SLASH_CALIBRATOR__;
      if (!cal) return;
      cal.resetBeat(curStage, curBeat);
      sampleCurrentBladeArc();
      syncUI();
      setStatus("Reset S" + curStage + " B" + (curBeat + 1));
    });
    btnSlResetAll.addEventListener("click", () => {
      const cal = window.__SLASH_CALIBRATOR__;
      if (!cal) return;
      cal.resetAll();
      sampleCurrentBladeArc();
      syncUI();
      setStatus("Reset all slash specs");
    });
    for (const b of kfBtns) {
      b.addEventListener("click", () => {
        const frames = window.__KEYFRAME_CLIPS__[curStage];
        curKf = Math.min(frames.length - 1, parseInt(b.dataset.kf, 10) || 0);
        curTime = frames[curKf].t;
        frozen = true;
        syncUI();
      });
    }
    btnFreeze.addEventListener("click", () => {
      frozen = !frozen;
      syncUI();
    });
    slTime.addEventListener("input", () => {
      curTime = parseFloat(slTime.value) || 0;
      frozen = true;
      const frames = window.__KEYFRAME_CLIPS__[curStage];
      let best = 0, bestD = 99;
      for (let i = 0; i < frames.length; i++) {
        const d = Math.abs(frames[i].t - curTime);
        if (d < bestD) { bestD = d; best = i; }
      }
      curKf = best;
      syncUI();
    });

    for (const s of SLIDER_SPECS) {
      const sl = panel.querySelector("#pe-s-" + s.key);
      const lb = panel.querySelector("#pe-v-" + s.key);
      sl.addEventListener("pointerdown", () => pushUndo());
      sl.addEventListener("input", () => {
        const val = parseFloat(sl.value);
        window.__KEYFRAME_CLIPS__[curStage][curKf][s.key] = val;
        window.__USE_KEYFRAME_CLIPS__ = true;
        lb.textContent = val.toFixed(2);
        frozen = true;
        curTime = window.__KEYFRAME_CLIPS__[curStage][curKf].t;
        slTime.value = String(curTime);
        lbTime.textContent = curTime.toFixed(2);
        applyOverride();
      });
    }

    btnUndo.addEventListener("click", doUndo);
    btnRedo.addEventListener("click", doRedo);
    btnSave.addEventListener("click", () => {
      window.__USE_KEYFRAME_CLIPS__ = true;
      const ok = window.savePoseClips ? window.savePoseClips(window.__KEYFRAME_CLIPS__) : false;
      setStatus(ok ? "Saved to browser" : "Save failed");
    });
    function showJsonBox(txt) {
      jsonOut.value = txt;
      jsonBox.style.display = "block";
      try {
        jsonOut.focus();
        jsonOut.select();
        jsonOut.setSelectionRange(0, txt.length);
      } catch (_e) {}
    }
    btnJsonClose.addEventListener("click", () => { jsonBox.style.display = "none"; });
    btnCopy.addEventListener("click", () => {
      const txt = JSON.stringify(window.__KEYFRAME_CLIPS__, null, 2);
      showJsonBox(txt);
      let ok = false;
      try {
        if (typeof document.execCommand === "function") {
          ok = document.execCommand("copy");
        }
      } catch (_e) {}
      if (ok) { setStatus("Copied JSON"); return; }
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(txt).then(
          () => setStatus("Copied JSON"),
          () => setStatus("Press Ctrl+C in box below")
        );
      } else {
        setStatus("Press Ctrl+C in box below");
      }
    });
    btnDl.addEventListener("click", () => {
      const txt = JSON.stringify(window.__KEYFRAME_CLIPS__, null, 2);
      try {
        const blob = new Blob([txt], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "toram_poses_12moves.json";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus("Downloaded toram_poses_12moves.json");
      } catch (_e) {
        showJsonBox(txt);
        setStatus("Download blocked - copy from box");
      }
    });
    btnResetKf.addEventListener("click", () => {
      pushUndo();
      window.__KEYFRAME_CLIPS__[curStage][curKf] = Object.assign({}, window.DEFAULT_GREATSWORD_CLIPS[curStage][curKf]);
      window.__USE_KEYFRAME_CLIPS__ = true;
      syncUI();
      setStatus("Reset F" + (curKf + 1));
    });
    btnResetAll.addEventListener("click", () => {
      pushUndo();
      window.__KEYFRAME_CLIPS__ = window.clonePoseClips(window.DEFAULT_GREATSWORD_CLIPS);
      window.__USE_KEYFRAME_CLIPS__ = true;
      if (typeof localStorage !== "undefined") {
        try {
          if (window.POSE_CLIPS_STORAGE_KEY) localStorage.removeItem(window.POSE_CLIPS_STORAGE_KEY);
        } catch (_e) {}
      }
      syncUI();
      setStatus("Reset all 12 defaults");
    });

    function toggleOpen(next) {
      open = typeof next === "boolean" ? next : !open;
      panel.style.display = open ? "block" : "none";
      if (open) {
        frozen = true;
        const frames = window.__KEYFRAME_CLIPS__[curStage];
        if (curKf >= frames.length) curKf = frames.length - 1;
        curTime = frames[curKf].t;
      } else {
        ov.active = false;
        if (window.__SLASH_CALIBRATOR_STATE__) window.__SLASH_CALIBRATOR_STATE__.previewActive = false;
      }
      syncUI();
    }
    toggleBtn.addEventListener("click", () => toggleOpen());
    btnClose.addEventListener("click", () => toggleOpen(false));

    window.addEventListener("keydown", (e) => {
      if (!open || e.target === jsonOut) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) doRedo(); else doUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        doRedo();
      }
    });

    window.__POSE_EDITOR_OPEN_FRAME__ = function (stage, u) {
      if (window.__KEYFRAME_CLIPS__ && window.__KEYFRAME_CLIPS__[stage]) {
        curStage = stage;
      }
      const frames = window.__KEYFRAME_CLIPS__[curStage];
      if (frames && frames.length > 0 && Number.isFinite(u)) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < frames.length; i++) {
          const d = Math.abs(frames[i].t - u);
          if (d < bestDist) { bestDist = d; bestIdx = i; }
        }
        curKf = bestIdx;
        curTime = Math.max(0, Math.min(1, u));
      } else if (frames && frames.length > 0) {
        curKf = Math.min(curKf, frames.length - 1);
        curTime = frames[curKf].t;
      }
      frozen = true;
      open = true;
      panel.style.display = "block";
      ov.active = true;
      syncUI();
      setStatus("Grabbed S" + curStage + " F" + (curKf + 1) + " @ " + curTime.toFixed(2));
    };

    return { root, panel, toggleBtn, isOpen: () => open };
  }


