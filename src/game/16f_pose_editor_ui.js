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

    const peBtnSt = "background:#16161a;color:#d4d4d8;border:1px solid rgba(255,255,255,0.12);border-radius:6px;padding:4px 0;font-size:11px;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease;";

    panel.innerHTML = [
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">',
      '<strong style="font-size:12px;font-weight:600;color:#f4f4f5;">Pose Editor (12 Moves)</strong>',
      '<button id="pe-close" type="button" style="background:transparent;color:#a1a1aa;border:none;font-size:13px;cursor:pointer;padding:2px 4px;">Close</button>',
      '</div>',
      '<div style="margin-bottom:8px;">',
      '<select id="pe-stage-select" style="width:100%;background:#16161a;color:#f4f4f5;border:1px solid rgba(255,255,255,0.16);border-radius:6px;padding:5px 8px;font-size:11px;cursor:pointer;">',
      stageOptionsHtml.join(""),
      '</select>',
      '</div>',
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
      '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">',
      '<button id="pe-freeze" type="button" style="background:rgba(184,115,58,0.22);color:#f4f4f5;border:1px solid #b8733a;border-radius:6px;padding:4px 9px;font-size:11px;font-weight:500;cursor:pointer;">Freeze</button>',
      '<input id="pe-time" type="range" min="0" max="1" step="0.01" value="0" style="flex:1;accent-color:#b8733a;" />',
      '<span id="pe-time-v" style="width:32px;text-align:right;font-family:ui-monospace,monospace;color:#e4e4e7;">0.00</span>',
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
      '<div id="pe-json-box" style="display:none;margin:6px 0;">',
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">',
      '<span style="font-size:10px;color:#a1a1aa;">JSON (Ctrl+C / Select All)</span>',
      '<button id="pe-json-close" type="button" style="background:none;border:none;color:#a1a1aa;font-size:10px;cursor:pointer;">Hide</button>',
      '</div>',
      '<textarea id="pe-json-out" readonly style="width:100%;height:110px;box-sizing:border-box;background:#121214;color:#e4e4e7;border:1px solid rgba(255,255,255,0.14);border-radius:6px;padding:6px;font-family:monospace;font-size:10px;resize:vertical;"></textarea>',
      '</div>',
      '<div style="display:flex;gap:5px;">',
      '<button id="pe-reset-kf" type="button" style="flex:1;background:rgba(185,68,68,0.16);color:#f4d0d0;border:1px solid rgba(185,68,68,0.38);border-radius:6px;padding:4px 0;cursor:pointer;">Reset KF</button>',
      '<button id="pe-reset-all" type="button" style="flex:1;background:rgba(185,68,68,0.24);color:#fde2e2;border:1px solid rgba(185,68,68,0.48);border-radius:6px;padding:4px 0;cursor:pointer;">Reset All</button>',
      '</div>',
      '<div id="pe-status" style="margin-top:6px;font-size:10.5px;color:#d6945c;min-height:14px;"></div>',
    ].join("");

    root.appendChild(toggleBtn);
    document.body.appendChild(root);
    document.body.appendChild(panel);

    let open = false;
    let curStage = 1;
    let curKf = 0;
    let frozen = false;
    let curTime = 0.0;
    const stageSelect = panel.querySelector("#pe-stage-select");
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
      if (typeof engine.wakePowerGovernor === "function") engine.wakePowerGovernor();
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
        const frames = window.__KEYFRAME_CLIPS__[curStage] || window.__KEYFRAME_CLIPS__[1];
        if (curKf >= frames.length) curKf = frames.length - 1;
        curTime = frames[curKf].t;
        frozen = true;
        syncUI();
      });
    }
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

    return { root, panel, toggleBtn, isOpen: () => open };
  }


