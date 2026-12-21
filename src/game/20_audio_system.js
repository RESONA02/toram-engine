  // ================= game/20_audio_system.js =================
  // ================= GAME STEP 9: PROCEDURAL WEBAUDIO MONSOON AMBIENCE & COMBAT SFX =================
  function createAudioSystem(engine) {
    const AudioCtxCtor = (typeof window !== "undefined")
      ? (window.AudioContext || window.webkitAudioContext || null)
      : null;

    // Safe zero-WebAudio HTMLAudioElement engine (default ON):
    // Bypasses Chromium's real-time WebAudio thread / BiquadFilter / DynamicsCompressor NaN-latch
    // and WASAPI buffer-underrun siren bugs completely, even under 11 FPS WebView WebGPU load.
    let useHtmlAudio = (typeof window !== "undefined" && typeof window.Audio === "function" && typeof Blob === "function" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function");
    let htmlInitDone = false;
    let htmlUnlocked = false;
    let htmlWindEl = null;
    let htmlGrassEl = null;
    const htmlPools = {
      slash1: null, slash2: null, slash3: null, slashSub: null,
      hitBlunt: null, hitSub: null, hitFlesh: null, hitCut1: null, hitCut2: null,
      edgeSlice: null, slapThud: null, poiseBreak: null, severSnap: null, shockwaveTail: null, dodgeWhoosh: null,
      stepDirt: null, stepGrass: null, jump: null, land: null, dash: null, dodge: null, hurt: null,
    };
    let hitCutToggle = 0;
    const htmlAllPools = [];
    let htmlPlays = 0;

    // Shared runtime Audio Studio config (persisted to localStorage, edited in anim_studio.html Audio tab)
    const AUDIO_CFG_LS_KEY = "toram_v2_audio_cfg_v2";
    const AUDIO_CFG_DEFAULTS = Object.freeze({
      masterVol: 0.72,
      ambienceVol: 0.45,
      sfxVol: 0.85,
      slashPitchMul: 0.68,
      subWeight: 1.00,
      flurryRamp: 0.06,
      sidechainDuck: 0.42,
      duckRecovery: 0.36,
      slowMoSync: true,
      t1Gain: 0.90,
      t2Gain: 1.00,
      t3Gain: 1.15,
      edgeSlapEnabled: true,
      poiseBreakEnabled: true,
      severEnabled: true,
      shockwaveEnabled: true,
    });
    // Per-key safe ranges (used for localStorage load, live API patches & cross-tab sync)
    const AUDIO_CFG_RANGES = Object.freeze({
      masterVol: [0.0, 1.0],
      ambienceVol: [0.0, 1.0],
      sfxVol: [0.0, 1.0],
      slashPitchMul: [0.50, 1.30],
      subWeight: [0.0, 1.6],
      flurryRamp: [0.0, 0.16],
      sidechainDuck: [0.0, 0.85],
      duckRecovery: [0.08, 1.5],
      t1Gain: [0.4, 1.6],
      t2Gain: [0.4, 1.6],
      t3Gain: [0.4, 1.6],
    });
    const audioCfg = Object.assign({}, AUDIO_CFG_DEFAULTS);
    let _ambForceRefresh = true;
    function applyAudioPatch(patch) {
      if (!patch || typeof patch !== "object") return;
      for (const k of Object.keys(AUDIO_CFG_DEFAULTS)) {
        if (patch[k] === undefined) continue;
        if (typeof AUDIO_CFG_DEFAULTS[k] === "boolean") {
          audioCfg[k] = !!patch[k];
        } else if (Number.isFinite(Number(patch[k]))) {
          const r = AUDIO_CFG_RANGES[k] || [0.0, 2.0];
          audioCfg[k] = safeNum(Number(patch[k]), AUDIO_CFG_DEFAULTS[k], r[0], r[1]);
        }
      }
      _ambForceRefresh = true;
    }
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(AUDIO_CFG_LS_KEY);
        if (raw) applyAudioPatch(JSON.parse(raw));
      }
    } catch (_) {}

    // Soft-knee volume mapping: keeps headroom so gain stacking (subWeight x tierGain) never flattens at 1.0
    function softVolume(v) {
      const x = Number.isFinite(v) ? Math.max(0.0, v) : 0.0;
      const knee = 0.82;
      if (x <= knee) return x;
      return knee + (1.0 - knee) * Math.tanh((x - knee) / (1.0 - knee));
    }

    // Instant per-frame sidechain ducking on cached ambience base volumes (no 250 ms tick latency)
    let duckEnv = 0.0;
    let _windBaseVol = 0.0;
    let _grassBaseVol = 0.0;
    function applyDuckVolumes() {
      if (!useHtmlAudio || !htmlInitDone || muted || tabHidden) return;
      const duckMul = 1.0 - clamp01(duckEnv);
      if (htmlWindEl && !htmlWindEl.paused) {
        try { htmlWindEl.volume = clamp01(_windBaseVol * duckMul); } catch (_) {}
      }
      if (htmlGrassEl && !htmlGrassEl.paused) {
        try { htmlGrassEl.volume = clamp01(_grassBaseVol * duckMul); } catch (_) {}
      }
    }
    function triggerAmbienceDuck(amount) {
      const target = clamp01(safeNum(amount, 0.4, 0.0, 1.0) * safeNum(audioCfg.sidechainDuck, 0.42, 0.0, 0.85));
      if (target > duckEnv) {
        duckEnv = target;
        applyDuckVolumes();
      }
    }
    function getSlowMoRateMul() {
      if (!audioCfg.slowMoSync) return 1.0;
      const ts = (typeof window !== "undefined" && window.combatFeel && Number.isFinite(window.combatFeel.timeScale))
        ? window.combatFeel.timeScale
        : 1.0;
      return safeNum(0.76 + 0.24 * Math.min(1.5, Math.max(0.05, ts)), 1.0, 0.76, 1.15);
    }
    function getCombatToneMul() {
      return safeNum(audioCfg.slashPitchMul, 0.68, 0.50, 1.30) * getSlowMoRateMul();
    }
    function getTierGain(stage, hitIdx) {
      if (stage === 9 || stage === 10 || (stage === 12 && (hitIdx | 0) >= 2)) return safeNum(audioCfg.t3Gain, 1.15, 0.4, 1.6);
      if (stage === 5 || stage === 8 || stage === 11 || stage === 12) return safeNum(audioCfg.t2Gain, 1.00, 0.4, 1.6);
      return safeNum(audioCfg.t1Gain, 0.90, 0.4, 1.6);
    }
    function setAudioConfig(patch, persist) {
      if (!patch || typeof patch !== "object") return Object.assign({}, audioCfg);
      applyAudioPatch(patch);
      if (persist && typeof localStorage !== "undefined") {
        try { localStorage.setItem(AUDIO_CFG_LS_KEY, JSON.stringify(audioCfg)); } catch (_) {}
      }
      return Object.assign({}, audioCfg);
    }
    function resetAudioConfig() {
      Object.assign(audioCfg, AUDIO_CFG_DEFAULTS);
      _ambForceRefresh = true;
      if (typeof localStorage !== "undefined") {
        try { localStorage.removeItem(AUDIO_CFG_LS_KEY); } catch (_) {}
      }
      return Object.assign({}, audioCfg);
    }
    function getAudioConfig() {
      return Object.assign({}, audioCfg);
    }

    function b64ToBlobUrl(b64, mime) {
      if (typeof b64 !== "string" || b64.length < 64) return null;
      try {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return URL.createObjectURL(new Blob([bytes], { type: mime || "audio/mpeg" }));
      } catch (_) {
        return null;
      }
    }

    function makeWavBlobUrl(samples, sr) {
      try {
        const n = samples.length;
        const buf = new ArrayBuffer(44 + n * 2);
        const v = new DataView(buf);
        const wStr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
        wStr(0, "RIFF");
        v.setUint32(4, 36 + n * 2, true);
        wStr(8, "WAVE");
        wStr(12, "fmt ");
        v.setUint32(16, 16, true);
        v.setUint16(20, 1, true);
        v.setUint16(22, 1, true);
        v.setUint32(24, sr, true);
        v.setUint32(28, sr * 2, true);
        v.setUint16(32, 2, true);
        v.setUint16(34, 16, true);
        wStr(36, "data");
        v.setUint32(40, n * 2, true);
        for (let i = 0; i < n; i++) {
          let s = samples[i];
          if (!Number.isFinite(s)) s = 0;
          if (s > 0.92) s = 0.92;
          else if (s < -0.92) s = -0.92;
          v.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32767) : Math.round(s * 32767), true);
        }
        return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
      } catch (_) {
        return null;
      }
    }

    // One-pole low-pass filtered procedural PCM WAV generator (zero runtime DSP / zero siren risk)
    function synthProceduralWavUrls() {
      const sr = 24000;
      const gen = (durSec, fn) => {
        const len = Math.max(64, Math.floor(sr * durSec));
        const out = new Float32Array(len);
        fn(out, len, sr);
        // Smooth cosine edge fade to guarantee zero click
        const fade = Math.min(Math.floor(sr * 0.008), Math.floor(len * 0.15));
        for (let i = 0; i < fade; i++) {
          const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
          out[i] *= g;
          out[len - 1 - i] *= g;
        }
        return makeWavBlobUrl(out, sr);
      };

      // 1) Seamless 3.0s warm low-passed valley wind loop (<= 380 Hz)
      const windUrl = (() => {
        const len = Math.floor(sr * 3.0);
        const out = new Float32Array(len);
        let lp1 = 0, lp2 = 0, hp = 0, prevIn = 0, maxA = 0.001;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          lp1 += 0.055 * (w - lp1);
          lp2 += 0.075 * (lp1 - lp2);
          hp = 0.988 * (hp + lp2 - prevIn);
          prevIn = lp2;
          out[i] = hp;
          const a = Math.abs(hp);
          if (a > maxA) maxA = a;
        }
        const inv = 0.34 / maxA;
        for (let i = 0; i < len; i++) out[i] *= inv;
        const xf = Math.floor(sr * 0.25);
        for (let i = 0; i < xf; i++) {
          const t = i / xf;
          const tail = len - xf + i;
          out[tail] = out[tail] * (1 - t) + out[i] * t;
        }
        return makeWavBlobUrl(out, sr);
      })();

      // 2) Dirt footstep (0.085s): warm thud + muffled gravel tap
      const stepDirtUrl = gen(0.085, (out, len, s) => {
        let lp = 0, ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const f = 115 * Math.pow(50 / 115, Math.min(1, t / 0.055));
          ph += (2 * Math.PI * f) / s;
          const thud = Math.sin(ph) * Math.exp(-t * 48) * 0.26;
          lp += 0.14 * ((Math.random() * 2 - 1) - lp);
          const tap = lp * Math.exp(-t * 58) * 0.22;
          out[i] = thud + tap;
        }
      });

      // 3) Grass footstep (0.16s): soft muffled brush + turf thud
      const stepGrassUrl = gen(0.16, (out, len, s) => {
        let lp = 0, hp = 0, prev = 0, ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const f = 104 * Math.pow(46 / 104, Math.min(1, t / 0.06));
          ph += (2 * Math.PI * f) / s;
          const thud = Math.sin(ph) * Math.exp(-t * 42) * 0.20;
          lp += 0.26 * ((Math.random() * 2 - 1) - lp);
          hp = 0.88 * (hp + lp - prev);
          prev = lp;
          const env = Math.min(1, t / 0.02) * Math.exp(-Math.max(0, t - 0.02) * 24);
          out[i] = thud + hp * env * 0.28;
        }
      });

      // 4) Jump lift (0.17s): soft warm air puff
      const jumpUrl = gen(0.17, (out, len, s) => {
        let lp = 0, ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const f = 138 * Math.pow(178 / 138, Math.min(1, t / 0.13));
          ph += (2 * Math.PI * f) / s;
          lp += 0.16 * ((Math.random() * 2 - 1) - lp);
          const env = Math.min(1, t / 0.024) * Math.exp(-Math.max(0, t - 0.024) * 24);
          out[i] = (lp * 0.28 + Math.sin(ph) * 0.07) * env;
        }
      });

      // 5) Landing thud (0.18s): deep dual-foot earth impact
      const landUrl = gen(0.18, (out, len, s) => {
        let lp = 0, ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const f = 120 * Math.pow(38 / 120, Math.min(1, t / 0.11));
          ph += (2 * Math.PI * f) / s;
          lp += 0.10 * ((Math.random() * 2 - 1) - lp);
          out[i] = Math.sin(ph) * Math.exp(-t * 28) * 0.42 + lp * Math.exp(-t * 32) * 0.36;
        }
      });

      // 6) Dash swoosh (0.25s): warm low-mid air burst
      const dashUrl = gen(0.25, (out, len, s) => {
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const alpha = 0.09 + 0.16 * Math.sin(Math.min(1, t / 0.22) * Math.PI);
          lp += alpha * ((Math.random() * 2 - 1) - lp);
          const env = Math.min(1, t / 0.025) * Math.exp(-Math.max(0, t - 0.025) * 16);
          out[i] = lp * env * 0.56;
        }
      });

      // 7) Perfect dodge (0.26s): warm low-mid downward resonance (zero siren)
      const dodgeUrl = gen(0.26, (out, len, s) => {
        let lp = 0, ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const f = 215 * Math.pow(155 / 215, Math.min(1, t / 0.20));
          ph += (2 * Math.PI * f) / s;
          lp += 0.18 * ((Math.random() * 2 - 1) - lp);
          const env = Math.min(1, t / 0.016) * Math.exp(-Math.max(0, t - 0.016) * 14);
          out[i] = (Math.sin(ph) * 0.20 + lp * 0.30) * env;
        }
      });

      // 8) Player hurt (0.21s): muted deep chest thud
      const hurtUrl = gen(0.21, (out, len, s) => {
        let lp = 0, ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const f = 116 * Math.pow(46 / 116, Math.min(1, t / 0.17));
          ph += (2 * Math.PI * f) / s;
          lp += 0.14 * ((Math.random() * 2 - 1) - lp);
          const env = Math.min(1, t / 0.010) * Math.exp(-Math.max(0, t - 0.010) * 18);
          out[i] = (Math.sin(ph) * 0.44 + lp * 0.28) * env;
        }
      });

      return { windUrl, stepDirtUrl, stepGrassUrl, jumpUrl, landUrl, dashUrl, dodgeUrl, hurtUrl };
    }

    function createHtmlPool(url, count) {
      if (!url) return null;
      const els = [];
      for (let i = 0; i < count; i++) {
        const a = new window.Audio(url);
        a.preload = "auto";
        try { a.preservesPitch = false; } catch (_) {}
        els.push(a);
      }
      const pool = { els, idx: 0 };
      htmlAllPools.push(pool);
      return pool;
    }

    function initHtmlAudio() {
      if (htmlInitDone || !useHtmlAudio) return;
      htmlInitDone = true;
      const wavs = synthProceduralWavUrls();

      if (wavs.windUrl) {
        htmlWindEl = new window.Audio(wavs.windUrl);
        htmlWindEl.loop = true;
        _windBaseVol = 0.22 * safeNum(audioCfg.masterVol, MASTER_VOL, 0.0, 1.0) * safeNum(audioCfg.ambienceVol, AMBIENCE_VOL, 0.0, 1.0);
        htmlWindEl.volume = clamp01(_windBaseVol);
        mountainWindActive = true;
      }

      const grassUrl = (typeof EMBEDDED_GRASS_AUDIO_B64 === "string") ? b64ToBlobUrl(EMBEDDED_GRASS_AUDIO_B64, "audio/mpeg") : null;
      if (grassUrl) {
        htmlGrassEl = new window.Audio(grassUrl);
        htmlGrassEl.loop = true;
        _grassBaseVol = 0.32 * safeNum(audioCfg.masterVol, MASTER_VOL, 0.0, 1.0) * safeNum(audioCfg.ambienceVol, AMBIENCE_VOL, 0.0, 1.0);
        htmlGrassEl.volume = clamp01(_grassBaseVol);
        customGrassLoaded = true;
      }

      const s1 = (typeof EMBEDDED_SLASH_1_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SLASH_1_B64, "audio/mpeg") : null;
      const s2 = (typeof EMBEDDED_SLASH_2_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SLASH_2_B64, "audio/mpeg") : null;
      const s3 = (typeof EMBEDDED_SLASH_3_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SLASH_3_B64, "audio/mpeg") : null;
      const sSub = (typeof EMBEDDED_SLASH_SUB_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SLASH_SUB_B64, "audio/mpeg") : null;
      const hBlunt = (typeof EMBEDDED_HIT_BLUNT_B64 === "string") ? b64ToBlobUrl(EMBEDDED_HIT_BLUNT_B64, "audio/mpeg") : null;
      const hSub = (typeof EMBEDDED_HIT_SUB_B64 === "string") ? b64ToBlobUrl(EMBEDDED_HIT_SUB_B64, "audio/mpeg") : null;
      const hFlesh = (typeof EMBEDDED_HIT_FLESH_B64 === "string") ? b64ToBlobUrl(EMBEDDED_HIT_FLESH_B64, "audio/mpeg") : null;
      const hCut1 = (typeof EMBEDDED_HIT_CUT_1_B64 === "string") ? b64ToBlobUrl(EMBEDDED_HIT_CUT_1_B64, "audio/wav") : null;
      const hCut2 = (typeof EMBEDDED_HIT_CUT_2_B64 === "string") ? b64ToBlobUrl(EMBEDDED_HIT_CUT_2_B64, "audio/wav") : null;
      const vEdge = (typeof EMBEDDED_SFX_EDGE_SLICE_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SFX_EDGE_SLICE_B64, "audio/wav") : null;
      const vSlap = (typeof EMBEDDED_SFX_SLAP_THUD_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SFX_SLAP_THUD_B64, "audio/wav") : null;
      const vPoise = (typeof EMBEDDED_SFX_POISE_BREAK_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SFX_POISE_BREAK_B64, "audio/wav") : null;
      const vSever = (typeof EMBEDDED_SFX_SEVER_SNAP_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SFX_SEVER_SNAP_B64, "audio/wav") : null;
      const vShock = (typeof EMBEDDED_SFX_SHOCKWAVE_TAIL_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SFX_SHOCKWAVE_TAIL_B64, "audio/wav") : null;
      const vDodge = (typeof EMBEDDED_SFX_DODGE_WHOOSH_B64 === "string") ? b64ToBlobUrl(EMBEDDED_SFX_DODGE_WHOOSH_B64, "audio/wav") : null;

      htmlPools.slash1 = createHtmlPool(s1, 3);
      htmlPools.slash2 = createHtmlPool(s2 || s1, 3);
      htmlPools.slash3 = createHtmlPool(s3 || s1, 3);
      htmlPools.slashSub = createHtmlPool(sSub, 2);
      htmlPools.hitBlunt = createHtmlPool(hBlunt, 3);
      htmlPools.hitSub = createHtmlPool(hSub, 3);
      htmlPools.hitFlesh = createHtmlPool(hFlesh, 2);
      htmlPools.hitCut1 = createHtmlPool(hCut1, 3);
      htmlPools.hitCut2 = createHtmlPool(hCut2 || hCut1, 3);
      htmlPools.edgeSlice = createHtmlPool(vEdge, 3);
      htmlPools.slapThud = createHtmlPool(vSlap, 2);
      htmlPools.poiseBreak = createHtmlPool(vPoise, 2);
      htmlPools.severSnap = createHtmlPool(vSever, 2);
      htmlPools.shockwaveTail = createHtmlPool(vShock, 2);
      htmlPools.dodgeWhoosh = createHtmlPool(vDodge || wavs.dodgeUrl, 2);
      htmlPools.stepDirt = createHtmlPool(wavs.stepDirtUrl, 2);
      htmlPools.stepGrass = createHtmlPool(wavs.stepGrassUrl, 2);
      htmlPools.jump = createHtmlPool(wavs.jumpUrl, 2);
      htmlPools.land = createHtmlPool(wavs.landUrl, 2);
      htmlPools.dash = createHtmlPool(wavs.dashUrl, 2);
      htmlPools.dodge = createHtmlPool(wavs.dodgeUrl, 2);
      htmlPools.hurt = createHtmlPool(wavs.hurtUrl, 2);

      if (s1 || s2 || s3) customSlashLoaded = true;
    }

    function syncHtmlAmbiencePlayback() {
      if (!useHtmlAudio || !htmlInitDone) return;
      const active = !muted && !tabHidden;
      const loops = [htmlWindEl, htmlGrassEl];
      for (let i = 0; i < loops.length; i++) {
        const el = loops[i];
        if (!el) continue;
        if (active) {
          if (el.paused) {
            try {
              const p = el.play();
              if (p && typeof p.then === "function") {
                p.then(() => { htmlUnlocked = true; unbindGestureListeners(); }).catch(() => {});
              } else {
                htmlUnlocked = true;
              }
            } catch (_) {}
          }
        } else {
          try { el.pause(); } catch (_) {}
        }
      }
      if (!active) {
        for (let i = 0; i < htmlAllPools.length; i++) {
          const els = htmlAllPools[i].els;
          for (let j = 0; j < els.length; j++) {
            try { els[j].pause(); } catch (_) {}
          }
        }
      }
    }

    function playHtmlPool(pool, vol, rate) {
      if (!useHtmlAudio || !htmlInitDone || !pool || muted || tabHidden) return false;
      const el = pool.els[pool.idx];
      pool.idx = (pool.idx + 1) % pool.els.length;
      try {
        const mVol = safeNum(audioCfg.masterVol, MASTER_VOL, 0.0, 1.0);
        const sVol = safeNum(audioCfg.sfxVol, SFX_VOL, 0.0, 1.0);
        el.volume = clamp01(softVolume(safeNum(vol, 0.5, 0.0, 2.5) * mVol * sVol));
        el.playbackRate = safeNum(rate, 1.0, 0.50, 1.40);
        el.currentTime = 0;
        const p = el.play();
        if (p && typeof p.then === "function") {
          p.then(() => { htmlUnlocked = true; }).catch(() => {});
        }
        htmlPlays++;
        return true;
      } catch (_) {
        return false;
      }
    }

    function checkHtmlDebounce(category) {
      const cat = category || "ui";
      const minGapMs = (typeof SFX_DEBOUNCE_MS[cat] === "number") ? SFX_DEBOUNCE_MS[cat] : 0;
      const nowMs = getAudioNowMs();
      const lastMs = sfxLastPlayMs[cat] || 0;
      if (minGapMs > 0 && lastMs > 0 && (nowMs - lastMs) < minGapMs) {
        droppedSfxVoices++;
        return false;
      }
      sfxLastPlayMs[cat] = nowMs;
      return true;
    }

    let muted = false;
    let audioCtx = null;
    let masterGain = null;
    let ambienceGain = null;
    let sfxGain = null;
    let killBus = null;

    let pinkNoiseBuf = null;
    let whiteNoiseBuf = null;
    let stereoBrownBuf = null;
    let stereoPinkBuf = null;

    let initialized = false;
    let mountainWindActive = false;
    let customGrassLoaded = false;
    let customSlashLoaded = false;
    const customSlashBufs = [null, null, null];
    let customSlashSubBuf = null;
    let customHitBluntBuf = null;
    let customHitSubBuf = null;
    let customHitFleshBuf = null;
    let mtnSubFilter = null;
    let mtnSubGain = null;
    let mtnBodyFilter = null;
    let mtnBodyGain = null;
    let mtnRidgeFilter = null;
    let mtnRidgeGain = null;
    let mtnAirFilter = null;
    let mtnAirGain = null;
    let mtnPan = null;
    let grassPan = null;
    let customGrassSrcB = null;
    let customGrassFilterB = null;
    let customGrassGainB = null;
    let smoothedWindGust = 0.32;

    // Master output stage refs + live NaN / silent-latch self-healing watchdog
    let masterClipper = null;
    let masterLimiter = null;
    let sfxDcGuardNode = null;
    let sfxSafetyLpfNode = null;
    let wdAnalyser = null;
    const _wdBuf = new Float32Array(256);
    let wdAccum = 0.0;
    let wdSilentStreak = 0;
    let wdRecoveries = 0;
    let wdLastRecoveryMs = -99999;
    let wdLastRms = 0;
    let wdLastPeak = 0;
    let wdLastNans = 0;

    function createSoftClipCurve() {
      const n = 2048;
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = (i * 2) / (n - 1) - 1;
        curve[i] = Math.tanh(x * 1.18) * 0.92;
      }
      return curve;
    }

    function safeNum(v, fb, lo, hi) {
      if (!Number.isFinite(v)) return fb;
      return v < lo ? lo : (v > hi ? hi : v);
    }

    function safeFreq(hz, fb) {
      const nyq = audioCtx ? Math.min(4400, audioCtx.sampleRate * 0.42) : 4400;
      return safeNum(hz, fb || 440, 35, nyq);
    }

    function safeGain(g, fb) {
      return safeNum(g, fb || 0.0001, 0.0001, 1.5);
    }

    function safeTarget(param, val, now, tau, lo, hi) {
      if (!param || typeof param.setTargetAtTime !== "function") return;
      const v = safeNum(val, lo, lo, hi);
      const t = Number.isFinite(now) ? now : (audioCtx ? audioCtx.currentTime : 0);
      const tc = safeNum(tau, 0.25, 0.02, 2.0);
      try { param.setTargetAtTime(v, t, tc); } catch (_) {}
    }

    function setStereoPan(panner, panVal, now) {
      if (!panner || !panner.pan) return;
      safeTarget(panner.pan, panVal, now, 0.25, -0.65, 0.65);
    }
    let customGrassGain = null;
    let customGrassFilter = null;
    let customGrassSrc = null;
    let customGrassBuf = null;
    let smoothedGrassVol = 0.6;
    let audioElapsed = 0;
    let stepSide = 1;

    // Pre-allocated 2-float scratch buffers for zero-allocation meadow wind sampling
    const _windFieldOut = new Float32Array(2);
    const _windFieldHere = new Float32Array(2);
    const _windFieldNear = new Float32Array(2);
    const _windFieldDown = new Float32Array(2);

    // Exact 1:1 JS mirror of evalMeadowWindField in shaders/engine/terrain_math.wgsl
    function evalMeadowWindFieldJS(x, z, uTime, out2 = _windFieldOut) {
      const along  = x * 0.941 + z * 0.339;
      const across = -x * 0.339 + z * 0.941;
      const warp1 = Math.sin(across * 0.068 + along * 0.024 - uTime * 0.52) * 3.8
                  + Math.cos(across * 0.135 - along * 0.031 - uTime * 0.37) * 1.9;
      const warp2 = Math.sin(across * 0.042 - along * 0.018 + uTime * 0.28) * 5.2;
      const warpedAlong = along + warp1;
      const g1 = 0.5 + 0.5 * Math.sin(uTime * 1.15 - warpedAlong * 0.072 + across * 0.015);
      const g2 = 0.5 + 0.5 * Math.sin(uTime * 0.72 - (along + warp2) * 0.043 - across * 0.028 + 1.7);
      const rawGust = g1 * 0.68 + g2 * 0.32;
      const macroGust = Math.pow(Math.max(0.0001, rawGust), 2.15);
      const waveA = Math.sin(uTime * 2.75 - (along + warp1 * 0.55) * 0.165 + across * 0.035);
      out2[0] = macroGust;
      out2[1] = waveA;
      return out2;
    }
    let gestureBound = false;
    let tabHidden = (typeof document !== "undefined") ? !!document.hidden : false;

    const MASTER_VOL = 0.72;
    const AMBIENCE_VOL = 0.45; // Matches reference masterGain target 0.45 for monsoon ambience
    const SFX_VOL = 0.85;

    // ---- SFX VOICE LIMITER & PER-CATEGORY DEBOUNCE ----
    const MAX_SFX_VOICES = (typeof IS_MOBILE !== "undefined" && IS_MOBILE) ? 5 : 6;
    let activeSfxVoices = 0;
    let droppedSfxVoices = 0;
    const SFX_DEBOUNCE_MS = {
      hit: 95,
      slash: 100,
      footstep: 110,
      slime: 80,
      ui: 40,
      vfxEdge: 60,
      vfxPoise: 140,
      vfxSever: 90,
      vfxShock: 160,
    };
    const sfxLastPlayMs = {
      hit: 0,
      slash: 0,
      footstep: 0,
      slime: 0,
      ui: 0,
      vfxEdge: 0,
      vfxPoise: 0,
      vfxSever: 0,
      vfxShock: 0,
    };

    function getAudioNowMs() {
      return (typeof performance !== "undefined" && typeof performance.now === "function")
        ? performance.now()
        : Date.now();
    }

    function tryAcquireSfxVoice(category, priority, durationSec) {
      const cat = category || "ui";
      const minGapMs = (typeof SFX_DEBOUNCE_MS[cat] === "number") ? SFX_DEBOUNCE_MS[cat] : 0;
      const nowMs = getAudioNowMs();
      const lastMs = sfxLastPlayMs[cat] || 0;
      if (minGapMs > 0 && lastMs > 0 && (nowMs - lastMs) < minGapMs) {
        droppedSfxVoices++;
        return null;
      }
      if (activeSfxVoices >= MAX_SFX_VOICES) {
        droppedSfxVoices++;
        return null;
      }
      sfxLastPlayMs[cat] = nowMs;
      activeSfxVoices++;

      let released = false;
      const dur = (typeof durationSec === "number" && durationSec > 0) ? durationSec : 0.5;
      const fallbackMs = Math.max(50, (dur + 0.1) * 1000);
      let timerId = null;
      const release = () => {
        if (released) return;
        released = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (activeSfxVoices > 0) activeSfxVoices--;
      };
      if (typeof setTimeout === "function") {
        timerId = setTimeout(release, fallbackMs);
      }
      return release;
    }

    // Helper to cleanly disconnect one-shot WebAudio node graphs so rapid Auto-V never leaks nodes
    function bindCleanup(triggerNode, nodes, releaseFn, fallbackSec) {
      let cleaned = false;
      let timerId = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n && typeof n.disconnect === "function") {
            try { n.disconnect(); } catch (_) {}
          }
        }
        if (typeof releaseFn === "function") releaseFn();
      };
      if (triggerNode) triggerNode.onended = cleanup;
      if (typeof setTimeout === "function") {
        const ms = Math.max(120, Math.round(((typeof fallbackSec === "number" && fallbackSec > 0) ? fallbackSec : 0.8) * 1000) + 180);
        timerId = setTimeout(cleanup, ms);
      }
      return cleanup;
    }

    function clamp01(v) {
      if (!Number.isFinite(v)) return 0;
      return v < 0 ? 0 : (v > 1 ? 1 : v);
    }

    function applyMasterGain(rampSec) {
      if (useHtmlAudio) {
        syncHtmlAmbiencePlayback();
        return;
      }
      if (!audioCtx || !masterGain) return;
      const now = audioCtx.currentTime;
      const target = (muted || tabHidden) ? 0.0 : MASTER_VOL;
      try {
        if (typeof masterGain.gain.cancelAndHoldAtTime === "function") {
          masterGain.gain.cancelAndHoldAtTime(now);
        } else {
          masterGain.gain.cancelScheduledValues(now);
          masterGain.gain.setValueAtTime(masterGain.gain.value, now);
        }
        masterGain.gain.setTargetAtTime(target, now, rampSec || 0.03);
      } catch (_) {
        masterGain.gain.value = target;
      }
    }

    // Build compact crossfaded seamless noise buffers once on lazy init (fast boot, low GC)
    function createNoiseBuffers(ctx) {
      const sr = ctx.sampleRate;

      // 1) Seamless 2s Pink Noise (exact reference Paul Kellet filter)
      const pinkLen = Math.floor(sr * 2.0);
      pinkNoiseBuf = ctx.createBuffer(1, pinkLen, sr);
      const pink = pinkNoiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < pinkLen; i++) {
        const w = Math.random() * 2.0 - 1.0;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.04;
        b6 = w * 0.115926;
      }
      // Smooth loop seam crossfade (last 0.12s blended with start)
      const fadeSamples = Math.min(Math.floor(sr * 0.12), Math.floor(pinkLen * 0.25));
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const tailIdx = pinkLen - fadeSamples + i;
        pink[tailIdx] = pink[tailIdx] * (1.0 - t) + pink[i] * t;
      }

      // 2) 0.8s Crisp White Noise for percussive / rustle transients
      const whiteLen = Math.floor(sr * 0.8);
      whiteNoiseBuf = ctx.createBuffer(1, whiteLen, sr);
      const white = whiteNoiseBuf.getChannelData(0);
      for (let i = 0; i < whiteLen; i++) {
        white[i] = Math.random() * 2.0 - 1.0;
      }

      // 3) Seamless 3s Decorrelated Stereo Brown Noise (Deep Mountain Valley Air Mass)
      const stLen = Math.floor(sr * 3.0);
      const stFade = Math.floor(sr * 0.20);
      stereoBrownBuf = ctx.createBuffer(2, stLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = stereoBrownBuf.getChannelData(ch);
        let last = 0.0;
        let maxAbs = 0.001;
        for (let i = 0; i < stLen; i++) {
          const w = Math.random() * 2.0 - 1.0;
          last = (last + 0.022 * w) / 1.022;
          d[i] = last;
          const a = Math.abs(last);
          if (a > maxAbs) maxAbs = a;
        }
        const inv = 0.72 / maxAbs;
        for (let i = 0; i < stLen; i++) d[i] *= inv;
        for (let i = 0; i < stFade; i++) {
          const t = i / stFade;
          const tail = stLen - stFade + i;
          d[tail] = d[tail] * (1.0 - t) + d[i] * t;
        }
      }

      // Reuse pinkNoiseBuf alias to avoid unused 576k-sample stereo allocation stall on first gesture
      stereoPinkBuf = pinkNoiseBuf;
    }

    function buildMasterOutputStage(reason) {
      if (!audioCtx || !masterGain || !sfxGain) return;
      try { masterGain.disconnect(); } catch (_) {}
      try { sfxGain.disconnect(); } catch (_) {}
      try { if (sfxDcGuardNode) sfxDcGuardNode.disconnect(); } catch (_) {}
      try { if (sfxSafetyLpfNode) sfxSafetyLpfNode.disconnect(); } catch (_) {}
      try { if (masterClipper) masterClipper.disconnect(); } catch (_) {}
      try { if (masterLimiter) masterLimiter.disconnect(); } catch (_) {}
      try { if (wdAnalyser) wdAnalyser.disconnect(); } catch (_) {}

      // Memoryless tanh soft-clipper before limiter guarantees zero runaway peaks into the compressor
      const clipper = audioCtx.createWaveShaper();
      clipper.curve = createSoftClipCurve();
      clipper.oversample = "none";

      // Single clean master soft limiter (no cascaded compressors that can double-pump or latch)
      const limiter = audioCtx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.09;

      masterGain.connect(clipper);
      clipper.connect(limiter);
      limiter.connect(audioCtx.destination);

      // Passive zero-cost watchdog tap to detect NaN-latch / runaway / silent lock
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      limiter.connect(analyser);

      // Static-frequency SFX guards (never modulated -> mathematically impossible to destabilize)
      const sfxDcGuard = audioCtx.createBiquadFilter();
      sfxDcGuard.type = "highpass";
      sfxDcGuard.frequency.value = 40;
      sfxDcGuard.Q.value = 0.5;
      const sfxSafetyLpf = audioCtx.createBiquadFilter();
      sfxSafetyLpf.type = "lowpass";
      sfxSafetyLpf.frequency.value = 2200;
      sfxSafetyLpf.Q.value = 0.5;
      sfxGain.connect(sfxDcGuard);
      sfxDcGuard.connect(sfxSafetyLpf);
      sfxSafetyLpf.connect(masterGain);

      masterClipper = clipper;
      masterLimiter = limiter;
      sfxDcGuardNode = sfxDcGuard;
      sfxSafetyLpfNode = sfxSafetyLpf;
      wdAnalyser = analyser;
      if (reason && typeof console !== "undefined" && typeof console.warn === "function") {
        console.warn("[AudioWatchdog] Rebuilt master output stage:", reason);
      }
    }

    function initAudioGraph() {
      if (useHtmlAudio) {
        initHtmlAudio();
        syncHtmlAmbiencePlayback();
        return;
      }
      if (initialized || !AudioCtxCtor) return;
      try {
        // Use string enum "playback" (never numeric latencyHint which can trigger Chromium WASAPI ring-buffer bugs)
        audioCtx = new AudioCtxCtor({ latencyHint: "playback" });
      } catch (_) {
        try { audioCtx = new AudioCtxCtor(); } catch (_2) { audioCtx = null; return; }
      }
      initialized = true;

      createNoiseBuffers(audioCtx);

      masterGain = audioCtx.createGain();
      masterGain.gain.value = (muted || tabHidden) ? 0.0 : MASTER_VOL;

      ambienceGain = audioCtx.createGain();
      ambienceGain.gain.value = AMBIENCE_VOL;
      ambienceGain.connect(masterGain);

      sfxGain = audioCtx.createGain();
      sfxGain.gain.value = SFX_VOL;

      buildMasterOutputStage(null);

      // Shared persistent shockwave kill bus (acyclic, zero nested DynamicsCompressorNode)
      killBus = audioCtx.createGain();
      killBus.gain.value = 0.85;
      const kSubGuard = audioCtx.createBiquadFilter();
      kSubGuard.type = "highpass";
      kSubGuard.frequency.value = 35;
      kSubGuard.Q.value = 0.5;
      const kBassLift = audioCtx.createBiquadFilter();
      kBassLift.type = "lowshelf";
      kBassLift.frequency.value = 82;
      kBassLift.gain.value = 3.5;
      killBus.connect(kSubGuard);
      kSubGuard.connect(kBassLift);
      kBassLift.connect(sfxGain);

      // ---- ACYCLIC ULTRA-LIGHT MOUNTAIN SUMMIT WIND SYNTHESIZER ----
      // Zero feedback delay cycles, zero a-rate LFO biquad modulation, zero 3D PannerNodes
      (function startMountainSummitWind() {
        if (!audioCtx || !ambienceGain || !stereoBrownBuf || !pinkNoiseBuf) return;
        const now = audioCtx.currentTime;

        const windMaster = audioCtx.createGain();
        windMaster.gain.setValueAtTime(0.0001, now);
        windMaster.gain.linearRampToValueAtTime(1.0, now + 0.85);
        const dcGuard = audioCtx.createBiquadFilter();
        dcGuard.type = "highpass";
        dcGuard.frequency.value = 42;
        dcGuard.Q.value = 0.5;
        windMaster.connect(dcGuard);
        dcGuard.connect(ambienceGain);

        // Single lightweight stereo drift panner for organic wind movement
        mtnPan = (typeof audioCtx.createStereoPanner === "function") ? audioCtx.createStereoPanner() : null;
        if (mtnPan) mtnPan.connect(windMaster);
        const panOut = mtnPan || windMaster;

        // Layer 1: Deep Mountain Valley Sub-Air Bed (Wide Decorrelated Stereo Brown Noise)
        const subSrc = audioCtx.createBufferSource();
        subSrc.buffer = stereoBrownBuf;
        subSrc.loop = true;
        mtnSubFilter = audioCtx.createBiquadFilter();
        mtnSubFilter.type = "lowpass";
        mtnSubFilter.frequency.value = 210;
        mtnSubFilter.Q.value = 0.55;
        mtnSubGain = audioCtx.createGain();
        mtnSubGain.gain.value = 0.52;
        subSrc.connect(mtnSubFilter);
        mtnSubFilter.connect(mtnSubGain);
        mtnSubGain.connect(windMaster);
        subSrc.start(0);

        // Layer 2A: Slow Valley Body Swell (260..540 Hz, modulated safely at 4 Hz without a-rate LFO)
        const bodySrc = audioCtx.createBufferSource();
        bodySrc.buffer = pinkNoiseBuf;
        bodySrc.loop = true;
        bodySrc.playbackRate.value = 0.97;
        mtnBodyFilter = audioCtx.createBiquadFilter();
        mtnBodyFilter.type = "bandpass";
        mtnBodyFilter.frequency.value = 340;
        mtnBodyFilter.Q.value = 0.60;
        mtnBodyGain = audioCtx.createGain();
        mtnBodyGain.gain.value = 0.65;
        bodySrc.connect(mtnBodyFilter);
        mtnBodyFilter.connect(mtnBodyGain);
        mtnBodyGain.connect(panOut);
        bodySrc.start(0, 0.7);

        // Layer 2B: Elevated Mountain Ridge Current (480..860 Hz, critically damped Q=0.60)
        const ridgeSrc = audioCtx.createBufferSource();
        ridgeSrc.buffer = pinkNoiseBuf;
        ridgeSrc.loop = true;
        ridgeSrc.playbackRate.value = 1.03;
        mtnRidgeFilter = audioCtx.createBiquadFilter();
        mtnRidgeFilter.type = "bandpass";
        mtnRidgeFilter.frequency.value = 600;
        mtnRidgeFilter.Q.value = 0.60;
        mtnRidgeGain = audioCtx.createGain();
        mtnRidgeGain.gain.value = 0.36;
        ridgeSrc.connect(mtnRidgeFilter);
        mtnRidgeFilter.connect(mtnRidgeGain);
        mtnRidgeGain.connect(panOut);
        ridgeSrc.start(0, 1.3);

        // Layer 3: Warm open-air breeze (580..900 Hz, Q=0.55, zero whistle)
        const airSrc = audioCtx.createBufferSource();
        airSrc.buffer = pinkNoiseBuf;
        airSrc.loop = true;
        mtnAirFilter = audioCtx.createBiquadFilter();
        mtnAirFilter.type = "bandpass";
        mtnAirFilter.frequency.value = 680;
        mtnAirFilter.Q.value = 0.55;
        mtnAirGain = audioCtx.createGain();
        mtnAirGain.gain.value = 0.04;
        airSrc.connect(mtnAirFilter);
        mtnAirFilter.connect(mtnAirGain);
        mtnAirGain.connect(windMaster);
        airSrc.start(0, 0.3);

        mountainWindActive = true;
      })();

      // Trim MP3 encoder delay padding & apply smooth equal-power seam crossfade for click-free infinite loop
      function makeSeamlessLoopBuffer(ctx, srcBuf) {
        const sr = srcBuf.sampleRate;
        const chCount = srcBuf.numberOfChannels;
        const trim = Math.min(Math.floor(sr * 0.05), Math.floor(srcBuf.length * 0.05));
        const xfade = Math.min(Math.floor(sr * 0.14), Math.floor(srcBuf.length * 0.10));
        const outLen = Math.max(sr, srcBuf.length - trim * 2 - xfade);
        const outBuf = ctx.createBuffer(chCount, outLen, sr);
        for (let ch = 0; ch < chCount; ch++) {
          const src = srcBuf.getChannelData(ch);
          const dst = outBuf.getChannelData(ch);
          for (let i = 0; i < outLen; i++) {
            dst[i] = src[trim + i];
          }
          for (let i = 0; i < xfade; i++) {
            const t = i / xfade;
            const gIn = Math.sin(t * Math.PI * 0.5);
            const gOut = Math.cos(t * Math.PI * 0.5);
            const tailSample = src[trim + outLen + i];
            dst[i] = dst[i] * gIn + tailSample * gOut;
          }
        }
        return outBuf;
      }

      // Custom ElevenLabs Stereo Tall Grass Rustling (acyclic, staggered 350ms, zero delay feedback cycles)
      const hasCustomGrass = (typeof EMBEDDED_GRASS_AUDIO_B64 === "string" && EMBEDDED_GRASS_AUDIO_B64.length > 64);
      const startGrassDecode = () => {
        if (!audioCtx || !ambienceGain || !hasCustomGrass) return;
        try {
          const gBin = atob(EMBEDDED_GRASS_AUDIO_B64);
          const gBytes = new Uint8Array(gBin.length);
          for (let i = 0; i < gBin.length; i++) gBytes[i] = gBin.charCodeAt(i);
          audioCtx.decodeAudioData(gBytes.buffer.slice(0), (decoded) => {
            if (!audioCtx || !ambienceGain) return;
            const loopBuf = makeSeamlessLoopBuffer(audioCtx, decoded);
            customGrassBuf = loopBuf;
            customGrassSrc = audioCtx.createBufferSource();
            customGrassSrc.buffer = loopBuf;
            customGrassSrc.loop = true;

            customGrassFilter = audioCtx.createBiquadFilter();
            customGrassFilter.type = "lowpass";
            customGrassFilter.frequency.value = 2000;
            customGrassFilter.Q.value = 0.50;

            customGrassGain = audioCtx.createGain();
            const now = audioCtx.currentTime;
            customGrassGain.gain.setValueAtTime(0.0001, now);
            customGrassGain.gain.linearRampToValueAtTime(0.65, now + 0.55);

            grassPan = (typeof audioCtx.createStereoPanner === "function") ? audioCtx.createStereoPanner() : null;
            customGrassSrc.connect(customGrassFilter);
            customGrassFilter.connect(customGrassGain);
            if (grassPan) {
              customGrassGain.connect(grassPan);
              grassPan.connect(ambienceGain);
            } else {
              customGrassGain.connect(ambienceGain);
            }

            customGrassSrc.start(0);
            customGrassLoaded = true;
          }, () => {});
        } catch (_) {}
      };
      if (hasCustomGrass) {
        if (typeof setTimeout === "function") setTimeout(startGrassDecode, 350);
        else startGrassDecode();
      }

      // Decode ElevenLabs 3-Stage Heavy Greatsword Air-Cleave Whooshes (#2=Hit1, #3=Hit2, #4=Heavy)
      const slashB64s = [
        (typeof EMBEDDED_SLASH_1_B64 === "string" && EMBEDDED_SLASH_1_B64.length > 64) ? EMBEDDED_SLASH_1_B64 : null,
        (typeof EMBEDDED_SLASH_2_B64 === "string" && EMBEDDED_SLASH_2_B64.length > 64) ? EMBEDDED_SLASH_2_B64 : null,
        (typeof EMBEDDED_SLASH_3_B64 === "string" && EMBEDDED_SLASH_3_B64.length > 64) ? EMBEDDED_SLASH_3_B64 : null,
      ];
      for (let si = 0; si < 3; si++) {
        const s64 = slashB64s[si];
        if (!s64) continue;
        try {
          const sBin = atob(s64);
          const sBytes = new Uint8Array(sBin.length);
          for (let i = 0; i < sBin.length; i++) sBytes[i] = sBin.charCodeAt(i);
          audioCtx.decodeAudioData(sBytes.buffer.slice(0), (decoded) => {
            if (!audioCtx) return;
            customSlashBufs[si] = decoded;
            customSlashLoaded = true;
          }, () => {});
        } catch (_) {}
      }

      // Decode ElevenLabs Sub-Bass Air Pressure Impact Layer (layered across Hit 1 / 2 / Heavy 3)
      if (typeof EMBEDDED_SLASH_SUB_B64 === "string" && EMBEDDED_SLASH_SUB_B64.length > 64) {
        try {
          const subBin = atob(EMBEDDED_SLASH_SUB_B64);
          const subBytes = new Uint8Array(subBin.length);
          for (let i = 0; i < subBin.length; i++) subBytes[i] = subBin.charCodeAt(i);
          audioCtx.decodeAudioData(subBytes.buffer.slice(0), (decoded) => {
            if (!audioCtx) return;
            customSlashSubBuf = decoded;
          }, () => {});
        } catch (_) {}
      }

      // Decode 3-Layer Zombie Hit Stack (Blunt Slam + Ultra Sub-Bass Air + Wet Flesh Punch)
      const hitLayers = [
        { b64: (typeof EMBEDDED_HIT_BLUNT_B64 === "string" && EMBEDDED_HIT_BLUNT_B64.length > 64) ? EMBEDDED_HIT_BLUNT_B64 : null, set: (b) => { customHitBluntBuf = b; } },
        { b64: (typeof EMBEDDED_HIT_SUB_B64 === "string" && EMBEDDED_HIT_SUB_B64.length > 64) ? EMBEDDED_HIT_SUB_B64 : null, set: (b) => { customHitSubBuf = b; } },
        { b64: (typeof EMBEDDED_HIT_FLESH_B64 === "string" && EMBEDDED_HIT_FLESH_B64.length > 64) ? EMBEDDED_HIT_FLESH_B64 : null, set: (b) => { customHitFleshBuf = b; } },
      ];
      for (let li = 0; li < hitLayers.length; li++) {
        const hl = hitLayers[li];
        if (!hl.b64) continue;
        try {
          const bin = atob(hl.b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          audioCtx.decodeAudioData(bytes.buffer.slice(0), (decoded) => {
            if (!audioCtx) return;
            hl.set(decoded);
          }, () => {});
        } catch (_) {}
      }
    }

    function unbindGestureListeners() {
      if (!gestureBound || typeof window === "undefined") return;
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
      gestureBound = false;
    }

    function ensureAudioReady() {
      if (useHtmlAudio) {
        initHtmlAudio();
        syncHtmlAmbiencePlayback();
        return;
      }
      if (!AudioCtxCtor) return;
      if (!initialized) {
        initAudioGraph();
      }
      if (audioCtx && audioCtx.state === "suspended") {
        try {
          const p = audioCtx.resume();
          if (p && typeof p.then === "function") {
            p.then(() => {
              if (audioCtx && audioCtx.state === "running") unbindGestureListeners();
            }).catch(() => {});
          }
        } catch (_) {}
      } else if (audioCtx && audioCtx.state === "running") {
        unbindGestureListeners();
      }
    }

    function onFirstGesture() {
      ensureAudioReady();
    }

    if (typeof window !== "undefined" && (useHtmlAudio || AudioCtxCtor)) {
      gestureBound = true;
      window.addEventListener("pointerdown", onFirstGesture, { passive: true });
      window.addEventListener("keydown", onFirstGesture, { passive: true });
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        tabHidden = !!document.hidden;
        if (tabHidden) stopChargeHum();
        applyMasterGain(0.06);
      });
    }

    function canPlaySfx() {
      return !!(audioCtx && audioCtx.state === "running" && !muted && !tabHidden);
    }

    // ---- GAMEPLAY SFX: SURFACE-AWARE FOOTSTEPS (GRAVEL/DIRT CLEARING VS GRASS RUSTLE) ----
    function sampleGrassFactor(x, z) {
      if (typeof bareClearingFactor === "function") {
        return clamp01(bareClearingFactor(x, z));
      }
      return Math.hypot(x, z) < 9.5 ? 0.0 : 1.0;
    }

    function playFootstep(x, z, normSpeed) {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden) return;
        if (!checkHtmlDebounce("footstep")) return;
        const spd = clamp01(normSpeed);
        const gf = sampleGrassFactor(x, z);
        const jit = 0.92 + Math.random() * 0.16;
        playHtmlPool(gf < 0.35 ? htmlPools.stepDirt : htmlPools.stepGrass, 0.24 + 0.24 * spd, (0.94 + 0.12 * spd) * jit);
        return;
      }
      if (!canPlaySfx() || !whiteNoiseBuf || !sfxGain) return;
      const spd = clamp01(normSpeed);
      const isRun = spd > 0.58;
      const grassFactor = sampleGrassFactor(x, z);
      const estDur = grassFactor < 0.35 ? 0.08 : (isRun ? 0.25 : 0.26);
      const releaseVoice = tryAcquireSfxVoice("footstep", 1, estDur);
      if (!releaseVoice) return;
      const now = audioCtx.currentTime;
      stepSide = -stepSide;

      // Subtle human gait asymmetry + left/right stereo grounding
      const sideBias = stepSide > 0 ? 1.03 : 0.97;
      const jitter = (0.91 + Math.random() * 0.18) * sideBias;
      const volScale = 0.42 + 0.68 * spd;

      const stepNodes = [];
      let stepOut = sfxGain;
      if (typeof audioCtx.createStereoPanner === "function") {
        const pan = audioCtx.createStereoPanner();
        pan.pan.value = stepSide * (0.09 + 0.04 * spd);
        pan.connect(sfxGain);
        stepNodes.push(pan);
        stepOut = pan;
      }

      if (grassFactor < 0.35) {
        // Dirt clearing / footpath: soft muffled soil-gravel tap
        const src = audioCtx.createBufferSource();
        src.buffer = whiteNoiseBuf;

        const bpf = audioCtx.createBiquadFilter();
        bpf.type = "bandpass";
        bpf.frequency.value = safeFreq((520 + 180 * spd) * jitter, 600);
        bpf.Q.value = 0.8;

        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(0.09 * volScale, now + 0.007);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.062);

        src.connect(bpf);
        bpf.connect(env);
        env.connect(stepOut);
        stepNodes.push(src, bpf, env);

        const osc = audioCtx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime((122 + 24 * spd) * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(52, now + 0.048);

        const oEnv = audioCtx.createGain();
        oEnv.gain.setValueAtTime(0.0001, now);
        oEnv.gain.exponentialRampToValueAtTime(0.075 * volScale, now + 0.005);
        oEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);

        osc.connect(oEnv);
        oEnv.connect(stepOut);
        stepNodes.push(osc, oEnv);
        bindCleanup(src, stepNodes, releaseVoice, 0.09);
        src.start(now, Math.random() * 0.55, 0.075);
        osc.start(now);
        osc.stop(now + 0.06);
        return;
      }

      // ---- HYBRID GRASS FOOTSTEP & BRUSH (3 LAYERS) ----
      let stepTrigger = null;
      let stepMaxDur = 0.14;
      // Layer 1: Granular micro-slice from embedded ElevenLabs grass ambience (100% timbre match)
      const brushDur = isRun ? (0.14 + Math.random() * 0.05) : (0.18 + Math.random() * 0.06);
      if (customGrassBuf && customGrassBuf.duration > 0.6) {
        const gSrc = audioCtx.createBufferSource();
        gSrc.buffer = customGrassBuf;
        gSrc.playbackRate.value = (0.94 + spd * 0.16) * (0.94 + Math.random() * 0.14);

        const gHpf = audioCtx.createBiquadFilter();
        gHpf.type = "highpass";
        gHpf.frequency.value = 460;
        gHpf.Q.value = 0.55;

        const gLpf = audioCtx.createBiquadFilter();
        gLpf.type = "lowpass";
        gLpf.frequency.value = 1950;
        gLpf.Q.value = 0.55;

        const gEnv = audioCtx.createGain();
        const peakGain = (0.30 + 0.30 * spd) * (0.75 + 0.25 * grassFactor);
        gEnv.gain.setValueAtTime(0.0001, now);
        gEnv.gain.linearRampToValueAtTime(peakGain, now + (isRun ? 0.018 : 0.028));
        gEnv.gain.exponentialRampToValueAtTime(peakGain * 0.45, now + brushDur * 0.55);
        gEnv.gain.exponentialRampToValueAtTime(0.0001, now + brushDur);

        gSrc.connect(gHpf);
        gHpf.connect(gLpf);
        gLpf.connect(gEnv);
        gEnv.connect(stepOut);
        stepNodes.push(gSrc, gHpf, gLpf, gEnv);

        const maxOff = Math.max(0.05, customGrassBuf.duration - brushDur - 0.15);
        gSrc.start(now, Math.random() * maxOff, brushDur + 0.02);
        stepTrigger = gSrc;
        stepMaxDur = Math.max(stepMaxDur, brushDur + 0.04);
      } else {
        // Fallback procedural grass brush if customGrassBuf is not yet decoded
        const fbSrc = audioCtx.createBufferSource();
        fbSrc.buffer = whiteNoiseBuf;
        const fbBpf = audioCtx.createBiquadFilter();
        fbBpf.type = "bandpass";
        fbBpf.frequency.value = safeFreq(1800 * jitter, 1800);
        fbBpf.Q.value = 0.75;
        const fbEnv = audioCtx.createGain();
        fbEnv.gain.setValueAtTime(0.0001, now);
        fbEnv.gain.exponentialRampToValueAtTime(0.08 * volScale, now + 0.016);
        fbEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        fbSrc.connect(fbBpf);
        fbBpf.connect(fbEnv);
        fbEnv.connect(stepOut);
        stepNodes.push(fbSrc, fbBpf, fbEnv);
        fbSrc.start(now, Math.random() * 0.55, 0.12);
        stepTrigger = fbSrc;
      }

      // Layer 2: Soft Soil / Turf Weight Thud (grounds the character physically)
      const turf = audioCtx.createOscillator();
      turf.type = "sine";
      turf.frequency.setValueAtTime((108 + 28 * spd) * jitter, now);
      turf.frequency.exponentialRampToValueAtTime(46, now + 0.052);

      const tEnv = audioCtx.createGain();
      tEnv.gain.setValueAtTime(0.0001, now);
      tEnv.gain.exponentialRampToValueAtTime((0.055 + 0.055 * spd), now + 0.006);
      tEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.058);

      turf.connect(tEnv);
      tEnv.connect(stepOut);
      stepNodes.push(turf, tEnv);
      turf.start(now);
      turf.stop(now + 0.065);

      if (pinkNoiseBuf) {
        const soilSrc = audioCtx.createBufferSource();
        soilSrc.buffer = pinkNoiseBuf;
        const soilLpf = audioCtx.createBiquadFilter();
        soilLpf.type = "lowpass";
        soilLpf.frequency.value = safeFreq((290 + 140 * spd) * jitter, 340);
        soilLpf.Q.value = 0.65;

        const soilEnv = audioCtx.createGain();
        soilEnv.gain.setValueAtTime(0.0001, now);
        soilEnv.gain.exponentialRampToValueAtTime(0.11 * volScale, now + 0.008);
        soilEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

        soilSrc.connect(soilLpf);
        soilLpf.connect(soilEnv);
        soilEnv.connect(stepOut);
        stepNodes.push(soilSrc, soilLpf, soilEnv);
        soilSrc.start(now, Math.random() * 1.4, 0.075);
      }

      // Layer 3: Crisp Grass Blade Compression Crunch at heel-strike (critically damped static BPF)
      const crDelay = 0.005;
      const crSrc = audioCtx.createBufferSource();
      crSrc.buffer = whiteNoiseBuf;
      const crBpf = audioCtx.createBiquadFilter();
      crBpf.type = "bandpass";
      crBpf.frequency.value = safeFreq(1900 * jitter, 1900);
      crBpf.Q.value = 0.75;

      const crEnv = audioCtx.createGain();
      crEnv.gain.setValueAtTime(0.0001, now + crDelay);
      crEnv.gain.exponentialRampToValueAtTime((0.038 + 0.036 * spd), now + crDelay + 0.009);
      crEnv.gain.exponentialRampToValueAtTime(0.0001, now + crDelay + 0.055);

      crSrc.connect(crBpf);
      crBpf.connect(crEnv);
      crEnv.connect(stepOut);
      stepNodes.push(crSrc, crBpf, crEnv);
      crSrc.start(now + crDelay, Math.random() * 0.55, 0.065);
      bindCleanup(stepTrigger, stepNodes, releaseVoice, stepMaxDur);
    }

    // ---- GAMEPLAY SFX: MULTI-PROFILE 12-MOVE GREATSWORD WHOOSHES, THRUSTS, SPINS, CRATER SLAMS, WARM CHARGE RUMBLE ----
    let chargeHumNodes = null;
    function stopChargeHum() {
      if (!chargeHumNodes) return;
      const nodes = chargeHumNodes;
      chargeHumNodes = null;
      try {
        const now = audioCtx ? audioCtx.currentTime : 0;
        const gParam = nodes.gain.gain;
        if (typeof gParam.cancelAndHoldAtTime === "function") {
          gParam.cancelAndHoldAtTime(now);
        } else {
          gParam.cancelScheduledValues(now);
          gParam.setValueAtTime(gParam.value, now);
        }
        gParam.setTargetAtTime(0.0001, now, 0.025);
        const stopAt = now + 0.12;
        nodes.o1.onended = () => {
          try {
            nodes.o1.disconnect();
            nodes.o2.disconnect();
            nodes.o2Gain.disconnect();
            nodes.lpf.disconnect();
            nodes.gain.disconnect();
          } catch (_) {}
        };
        nodes.o1.stop(stopAt);
        nodes.o2.stop(stopAt);
      } catch (_) {}
    }

    function updateChargeHum(active, chargeTime, tier) {
      if (!active || muted || tabHidden || !canPlaySfx() || !sfxGain) {
        if (chargeHumNodes) stopChargeHum();
        return;
      }
      const now = audioCtx.currentTime;
      const prog = clamp01((chargeTime || 0) / 1.15);
      // Warm deep sub-resonant steel rumble (pure sines + soft LPF, zero high-frequency buzz/whine)
      const baseFreq = 68 + prog * 30 + (tier >= 2 ? 8 : 0);
      const targetVol = 0.028 + prog * 0.030 + (tier >= 2 ? 0.010 : 0);
      if (!chargeHumNodes) {
        try {
          const o1 = audioCtx.createOscillator();
          const o2 = audioCtx.createOscillator();
          o1.type = "sine";
          o2.type = "sine";
          o1.frequency.setValueAtTime(baseFreq, now);
          o2.frequency.setValueAtTime(baseFreq * 1.5, now);

          const lpf = audioCtx.createBiquadFilter();
          lpf.type = "lowpass";
          lpf.frequency.setValueAtTime(220 + prog * 140, now);
          lpf.Q.value = 0.7;

          const o2Gain = audioCtx.createGain();
          o2Gain.gain.value = 0.20;

          const env = audioCtx.createGain();
          env.gain.setValueAtTime(0.0001, now);
          env.gain.linearRampToValueAtTime(targetVol, now + 0.09);

          o1.connect(lpf);
          o2.connect(o2Gain);
          o2Gain.connect(lpf);
          lpf.connect(env);
          env.connect(sfxGain);
          o1.start(now);
          o2.start(now);
          chargeHumNodes = { o1, o2, o2Gain, lpf, gain: env };
        } catch (_) {
          chargeHumNodes = null;
        }
      } else {
        try {
          chargeHumNodes.o1.frequency.setTargetAtTime(baseFreq, now, 0.06);
          chargeHumNodes.o2.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.06);
          chargeHumNodes.lpf.frequency.setTargetAtTime(220 + prog * 160, now, 0.07);
          chargeHumNodes.gain.gain.setTargetAtTime(targetVol, now, 0.06);
        } catch (_) {}
      }
    }

    function playChargeGlint(tier) {
      if (!canPlaySfx() || !sfxGain) return;
      const releaseVoice = tryAcquireSfxVoice("ui", 2, 0.36);
      if (!releaseVoice) return;
      const now = audioCtx.currentTime;
      const isT2 = tier >= 2;
      // Warm low-mid iron tension pulse (filtered pure sines + soft pink air breath — zero piercing beep/triangle harmonics)
      const bodyF = isT2 ? 110 : 82.5;
      const overF = isT2 ? 220 : 165;

      const lpf = audioCtx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.setValueAtTime(isT2 ? 380 : 310, now);
      lpf.Q.value = 0.65;
      lpf.connect(sfxGain);

      const o1 = audioCtx.createOscillator();
      o1.type = "sine";
      o1.frequency.setValueAtTime(bodyF, now);
      o1.frequency.exponentialRampToValueAtTime(bodyF * 1.04, now + 0.24);

      const o2 = audioCtx.createOscillator();
      o2.type = "sine";
      o2.frequency.setValueAtTime(overF, now);
      o2.frequency.exponentialRampToValueAtTime(overF * 1.03, now + 0.22);

      const g1 = audioCtx.createGain();
      g1.gain.setValueAtTime(0.0001, now);
      g1.gain.linearRampToValueAtTime(isT2 ? 0.11 : 0.08, now + 0.014);
      g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      const g2 = audioCtx.createGain();
      g2.gain.setValueAtTime(0.0001, now);
      g2.gain.linearRampToValueAtTime(isT2 ? 0.055 : 0.04, now + 0.016);
      g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      o1.connect(g1); g1.connect(lpf);
      o2.connect(g2); g2.connect(lpf);
      const glintNodes = [o1, o2, g1, g2, lpf];
      if (pinkNoiseBuf) {
        const aSrc = audioCtx.createBufferSource();
        aSrc.buffer = pinkNoiseBuf;
        const aLpf = audioCtx.createBiquadFilter();
        aLpf.type = "lowpass";
        aLpf.frequency.setValueAtTime(isT2 ? 520 : 420, now);
        aLpf.Q.value = 0.7;
        const aEnv = audioCtx.createGain();
        aEnv.gain.setValueAtTime(0.0001, now);
        aEnv.gain.linearRampToValueAtTime(isT2 ? 0.09 : 0.065, now + 0.012);
        aEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        aSrc.connect(aLpf); aLpf.connect(aEnv); aEnv.connect(sfxGain);
        glintNodes.push(aSrc, aLpf, aEnv);
        aSrc.start(now, Math.random() * 1.5, 0.20);
      }
      bindCleanup(o1, glintNodes, releaseVoice, 0.32);
      o1.start(now); o1.stop(now + 0.30);
      o2.start(now); o2.stop(now + 0.26);
    }

    function playSwordSlash(stage, hitIdx, profile) {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden) return;
        if (!checkHtmlDebounce("slash")) return;
        const prof = profile || "light_1";
        const isHeavySlam = (prof === "heavy_slam" || prof === "charged_slam" || prof === "lions_claw");
        const isMoon = (prof === "moonlight");
        const isThrust = (prof === "thrust");
        const isSky = (prof === "skybreaker");
        const isSpin = (prof === "spin" || prof === "whirlwind_0" || prof === "whirlwind_1" || prof === "whirlwind_2");
        const s = (isHeavySlam || isMoon || prof === "whirlwind_2" || (stage === 12 && hitIdx === 2)) ? 3 : ((isSpin || isSky || isThrust || prof === "light_2") ? 2 : 1);
        const pool = s === 3 ? htmlPools.slash3 : (s === 2 ? htmlPools.slash2 : htmlPools.slash1);
        const rateBase = isThrust ? 1.10 : (prof === "lions_claw" || prof === "charged_slam" ? 0.88 : (s === 3 ? 0.96 : 1.02));
        const flurryRamp = ((stage === 9 || stage === 12 || stage === 8) ? (Math.max(0, hitIdx | 0) * safeNum(audioCfg.flurryRamp, 0.06, 0.0, 0.16)) : 0.0);
        const effRate = rateBase * getCombatToneMul() * (1.0 + flurryRamp) * (0.97 + Math.random() * 0.06);
        const tierG = getTierGain(stage, hitIdx);
        playHtmlPool(pool, ((isHeavySlam || isMoon) ? 0.68 : (s === 2 ? 0.56 : 0.50)) * tierG, effRate);
        if (htmlPools.slashSub && (isHeavySlam || isMoon || s >= 2)) {
          const subW = safeNum(audioCfg.subWeight, 1.0, 0.0, 1.6);
          playHtmlPool(htmlPools.slashSub, (isHeavySlam ? 0.44 : 0.28) * subW * tierG, (isHeavySlam ? 0.86 : 1.04) * getCombatToneMul() * (0.98 + Math.random() * 0.04));
        }
        if (isHeavySlam || isMoon || stage === 9 || stage === 10 || (stage === 12 && (hitIdx | 0) >= 2)) {
          triggerAmbienceDuck(isHeavySlam ? 0.75 : 0.45);
        }
        return;
      }
      if (!canPlaySfx() || !sfxGain) return;
      const prof = profile || "light_1";
      const isHeavySlam = (prof === "heavy_slam" || prof === "charged_slam" || prof === "lions_claw");
      const isMoon = (prof === "moonlight");
      const isThrust = (prof === "thrust");
      const isSky = (prof === "skybreaker");
      const isSpin = (prof === "spin" || prof === "whirlwind_0" || prof === "whirlwind_1" || prof === "whirlwind_2");
      const isFlurryEarly = ((stage === 9 && hitIdx < 3) || (stage === 12 && hitIdx < 2));
      const s = (isHeavySlam || isMoon || prof === "whirlwind_2" || (stage === 12 && hitIdx === 2)) ? 3 : ((isSpin || isSky || isThrust || prof === "light_2") ? 2 : 1);
      const buf = customSlashBufs[s - 1] || customSlashBufs[0];
      if (!(buf && buf.duration > 0.15) && !whiteNoiseBuf) return;
      const estDur = (buf && buf.duration > 0.15)
        ? Math.min(0.42, buf.duration)
        : (s === 3 ? 0.34 : 0.22);
      const releaseVoice = tryAcquireSfxVoice("slash", (isHeavySlam || isMoon) ? 3 : 2, estDur);
      if (!releaseVoice) return;
      const now = audioCtx.currentTime;

      // Dynamic stereo swing trajectory per move profile
      const slashNodes = [];
      let slashOut = sfxGain;
      if (typeof audioCtx.createStereoPanner === "function") {
        const pan = audioCtx.createStereoPanner();
        if (prof === "light_1" || prof === "run_slash" || prof === "whirlwind_0") {
          pan.pan.setValueAtTime(-0.42, now);
          pan.pan.linearRampToValueAtTime(0.42, now + 0.26);
        } else if (prof === "light_2" || prof === "whirlwind_1") {
          pan.pan.setValueAtTime(0.44, now);
          pan.pan.linearRampToValueAtTime(-0.44, now + 0.28);
        } else if (prof === "spin" || prof === "whirlwind_2") {
          pan.pan.setValueAtTime(-0.55, now);
          pan.pan.linearRampToValueAtTime(0.55, now + 0.18);
          pan.pan.linearRampToValueAtTime(0.0, now + 0.36);
        } else {
          pan.pan.setValueAtTime(0.0, now);
        }
        pan.connect(sfxGain);
        slashNodes.push(pan);
        slashOut = pan;
      }

      // Layer A: Warm, grounded acoustic accents matched to ElevenLabs heavy greatsword mix (no high-Q whistles or harsh sine beeps)
      let maxSlashDur = estDur;
      if (isThrust && pinkNoiseBuf) {
        const tSrc = audioCtx.createBufferSource();
        tSrc.buffer = pinkNoiseBuf;
        const tBpf = audioCtx.createBiquadFilter();
        tBpf.type = "bandpass";
        tBpf.frequency.setValueAtTime(980, now);
        tBpf.frequency.exponentialRampToValueAtTime(260, now + 0.15);
        tBpf.Q.value = 0.9;
        const tEnv = audioCtx.createGain();
        tEnv.gain.setValueAtTime(0.0001, now);
        tEnv.gain.linearRampToValueAtTime(0.24, now + 0.010);
        tEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
        tSrc.connect(tBpf); tBpf.connect(tEnv); tEnv.connect(slashOut);
        tSrc.start(now, Math.random() * 1.4, 0.19);
        const pOsc = audioCtx.createOscillator();
        pOsc.type = "sine";
        pOsc.frequency.setValueAtTime(118, now);
        pOsc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
        const pEnv = audioCtx.createGain();
        pEnv.gain.setValueAtTime(0.0001, now);
        pEnv.gain.linearRampToValueAtTime(0.16, now + 0.008);
        pEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        pOsc.connect(pEnv); pEnv.connect(sfxGain);
        slashNodes.push(tSrc, tBpf, tEnv, pOsc, pEnv);
        pOsc.start(now); pOsc.stop(now + 0.12);
      } else if (isSky && pinkNoiseBuf) {
        const uSrc = audioCtx.createBufferSource();
        uSrc.buffer = pinkNoiseBuf;
        const uBpf = audioCtx.createBiquadFilter();
        uBpf.type = "bandpass";
        uBpf.frequency.setValueAtTime(220, now);
        uBpf.frequency.exponentialRampToValueAtTime(760, now + 0.22);
        uBpf.Q.value = 0.85;
        const uEnv = audioCtx.createGain();
        uEnv.gain.setValueAtTime(0.0001, now);
        uEnv.gain.linearRampToValueAtTime(0.24, now + 0.03);
        uEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
        uSrc.connect(uBpf); uBpf.connect(uEnv); uEnv.connect(slashOut);
        slashNodes.push(uSrc, uBpf, uEnv);
        uSrc.start(now, Math.random() * 1.4, 0.27);
      } else if (isHeavySlam) {
        // Colossal Earth-Impact Sub-Bass Crater Thud + Gravel Burst
        const thudOsc = audioCtx.createOscillator();
        thudOsc.type = "sine";
        const thudF0 = prof === "lions_claw" ? 105 : 92;
        thudOsc.frequency.setValueAtTime(thudF0, now + 0.03);
        thudOsc.frequency.exponentialRampToValueAtTime(32, now + 0.34);
        const thudEnv = audioCtx.createGain();
        thudEnv.gain.setValueAtTime(0.0001, now + 0.03);
        thudEnv.gain.linearRampToValueAtTime(prof === "lions_claw" ? 0.38 : 0.30, now + 0.042);
        thudEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
        thudOsc.connect(thudEnv); thudEnv.connect(sfxGain);
        slashNodes.push(thudOsc, thudEnv);
        thudOsc.start(now + 0.03); thudOsc.stop(now + 0.40);
        maxSlashDur = Math.max(maxSlashDur, 0.42);
        if (pinkNoiseBuf) {
          const gSrc = audioCtx.createBufferSource();
          gSrc.buffer = pinkNoiseBuf;
          const gLpf = audioCtx.createBiquadFilter();
          gLpf.type = "lowpass";
          gLpf.frequency.setValueAtTime(620, now + 0.03);
          gLpf.frequency.exponentialRampToValueAtTime(160, now + 0.30);
          const gEnv = audioCtx.createGain();
          gEnv.gain.setValueAtTime(0.0001, now + 0.03);
          gEnv.gain.linearRampToValueAtTime(0.24, now + 0.045);
          gEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
          gSrc.connect(gLpf); gLpf.connect(gEnv); gEnv.connect(sfxGain);
          slashNodes.push(gSrc, gLpf, gEnv);
          gSrc.start(now + 0.03, Math.random() * 1.5, 0.34);
        }
      } else if (isMoon) {
        // Subtle warm low-mid moonlight resonance (no shrill 740 Hz sine beep)
        const mLpf = audioCtx.createBiquadFilter();
        mLpf.type = "lowpass";
        mLpf.frequency.setValueAtTime(420, now);
        mLpf.Q.value = 0.6;
        mLpf.connect(sfxGain);
        const mOsc = audioCtx.createOscillator();
        mOsc.type = "sine";
        mOsc.frequency.setValueAtTime(220, now);
        mOsc.frequency.exponentialRampToValueAtTime(146, now + 0.42);
        const mEnv = audioCtx.createGain();
        mEnv.gain.setValueAtTime(0.0001, now);
        mEnv.gain.linearRampToValueAtTime(0.055, now + 0.025);
        mEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
        mOsc.connect(mEnv); mEnv.connect(mLpf);
        slashNodes.push(mOsc, mEnv, mLpf);
        maxSlashDur = Math.max(maxSlashDur, 0.48);
        mOsc.start(now); mOsc.stop(now + 0.46);
      }

      if (buf && buf.duration > 0.15) {
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        const rateBase = isThrust ? 1.12
          : (prof === "run_slash" ? 1.06
          : (prof === "whirlwind_0" ? 1.04
          : (prof === "whirlwind_1" ? 1.08
          : (prof === "whirlwind_2" ? 0.94
          : (prof === "lions_claw" ? 0.86
          : (prof === "charged_slam" ? 0.88
          : (isSky ? 1.04 : 1.00)))))));
        const srcRate = rateBase * (0.97 + Math.random() * 0.06);
        src.playbackRate.value = srcRate;

        const g = audioCtx.createGain();
        const peak = (isHeavySlam || isMoon) ? 1.08 : (s === 2 ? 0.92 : 0.86);
        g.gain.setValueAtTime(peak, now);

        const sLpf = audioCtx.createBiquadFilter();
        sLpf.type = "lowpass";
        sLpf.frequency.value = s === 3 ? 3600 : (s === 2 ? 4200 : 4600);
        sLpf.Q.value = 0.6;
        src.connect(sLpf);
        sLpf.connect(g);
        g.connect(slashOut);
        slashNodes.push(src, sLpf, g);
        const srcOffset = Math.min(0.024, buf.duration * 0.05);
        const srcDur = (buf.duration - srcOffset) / Math.max(0.25, srcRate);
        src.start(now, srcOffset);
        maxSlashDur = Math.max(maxSlashDur, srcDur);

        if (customSlashSubBuf && customSlashSubBuf.duration > 0.2) {
          const subDelay = isHeavySlam ? 0.08 : (s === 3 ? 0.10 : (s === 2 ? 0.05 : 0.04));
          const subDur = isFlurryEarly ? 0.22 : ((isHeavySlam || isMoon) ? 0.85 : (s === 2 ? 0.38 : 0.28));
          const subGainPeak = isFlurryEarly ? 0.20 : (isHeavySlam ? 0.56 : (s === 3 ? 0.48 : (s === 2 ? 0.34 : 0.26)));
          const subRate = (isHeavySlam ? 0.82 : (s === 3 ? 0.88 : (s === 2 ? 1.04 : 1.18))) * (0.98 + Math.random() * 0.04);

          const subSrc = audioCtx.createBufferSource();
          subSrc.buffer = customSlashSubBuf;
          subSrc.playbackRate.value = subRate;

          const subEnv = audioCtx.createGain();
          const t0 = now + subDelay;
          subEnv.gain.setValueAtTime(0.0001, t0);
          subEnv.gain.linearRampToValueAtTime(subGainPeak, t0 + 0.012);
          subEnv.gain.setValueAtTime(subGainPeak, t0 + Math.min(0.14, subDur * 0.35));
          subEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + subDur);

          subSrc.connect(subEnv);
          subEnv.connect(sfxGain);
          slashNodes.push(subSrc, subEnv);
          const subEnd = subDelay + subDur + 0.04;
          maxSlashDur = Math.max(maxSlashDur, subEnd);
          bindCleanup(subEnd >= srcDur ? subSrc : src, slashNodes, releaseVoice, maxSlashDur);
          subSrc.start(t0, Math.min(0.024, customSlashSubBuf.duration * 0.04), subDur + 0.04);
        } else {
          bindCleanup(src, slashNodes, releaseVoice, maxSlashDur);
        }
        return;
      }

      // Clean warm pink-noise-only fallback before buffers finish decoding
      const dur = s === 3 ? 0.28 : 0.20;
      const fSrc = audioCtx.createBufferSource();
      fSrc.buffer = pinkNoiseBuf || whiteNoiseBuf;
      const bpf = audioCtx.createBiquadFilter();
      bpf.type = "bandpass";
      bpf.frequency.setValueAtTime(s === 3 ? 720 : 900, now);
      bpf.frequency.exponentialRampToValueAtTime(200, now + dur);
      bpf.Q.value = 0.85;
      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      fSrc.connect(bpf);
      bpf.connect(env);
      env.connect(slashOut);
      slashNodes.push(fSrc, bpf, env);
      bindCleanup(fSrc, slashNodes, releaseVoice, Math.max(maxSlashDur, dur + 0.04));
      fSrc.start(now, Math.random() * 0.9, dur + 0.02);
    }

    // ---- GAMEPLAY SFX: LOUD SHOCKWAVE BASS GREATSWORD KILL FINISHER (CLEAN, ZERO CLIPPING) ----
    // Boosted loudness via low-shelf + tight soft limiter, with sweeping filter & pulsing sub-wave ripple
    function playMonsterKill() {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden) return false;
        if (!checkHtmlDebounce("hit")) return false;
        const jit = (0.97 + Math.random() * 0.06) * getCombatToneMul();
        const subW = safeNum(audioCfg.subWeight, 1.0, 0.0, 1.6);
        const t3 = safeNum(audioCfg.t3Gain, 1.15, 0.4, 1.6);
        let ok = false;
        if (playHtmlPool(htmlPools.hitBlunt, 0.62 * t3, 0.78 * jit)) ok = true;
        if (playHtmlPool(htmlPools.hitSub, 0.56 * subW * t3, 0.74 * jit)) ok = true;
        if (playHtmlPool(htmlPools.slash3, 0.42 * t3, 0.80 * jit)) ok = true;
        if (ok) triggerAmbienceDuck(0.80);
        return ok;
      }
      if (!canPlaySfx() || !sfxGain || !killBus) return false;
      const releaseVoice = tryAcquireSfxVoice("hit", 5, 1.65);
      if (!releaseVoice) return false;
      const now = audioCtx.currentTime;
      const jit = 0.97 + Math.random() * 0.06;
      let anyPlayed = false;
      let releaseSrc = null;
      let maxKillDur = 0.5;
      const killNodes = [];

      // Layer 1: Loud Pitch-dropped Heavy Greatsword Blunt Slam
      if (customHitBluntBuf && customHitBluntBuf.duration > 0.15) {
        const bSrc = audioCtx.createBufferSource();
        bSrc.buffer = customHitBluntBuf;
        const bRate = 0.76 * jit;
        bSrc.playbackRate.value = bRate;

        const bLpf = audioCtx.createBiquadFilter();
        bLpf.type = "lowpass";
        bLpf.frequency.value = 1800;
        bLpf.Q.value = 0.60;

        const bGain = audioCtx.createGain();
        bGain.gain.setValueAtTime(0.82, now);

        bSrc.connect(bLpf);
        bLpf.connect(bGain);
        bGain.connect(killBus);
        killNodes.push(bSrc, bLpf, bGain);
        const bOff = Math.min(0.024, customHitBluntBuf.duration * 0.04);
        bSrc.start(now, bOff);
        maxKillDur = Math.max(maxKillDur, (customHitBluntBuf.duration - bOff) / bRate);
        anyPlayed = true;
        releaseSrc = bSrc;
      }

      // Layer 2: Deep Sub-Bass Shockwave Boom (static critically-damped LPF, zero oscillator)
      if (customHitSubBuf && customHitSubBuf.duration > 0.2) {
        const subDur = 1.25;
        const sSrc = audioCtx.createBufferSource();
        sSrc.buffer = customHitSubBuf;
        sSrc.playbackRate.value = 0.72 * jit;

        const sLpf = audioCtx.createBiquadFilter();
        sLpf.type = "lowpass";
        sLpf.frequency.value = 145;
        sLpf.Q.value = 0.70;

        const sEnv = audioCtx.createGain();
        sEnv.gain.setValueAtTime(0.0001, now);
        sEnv.gain.linearRampToValueAtTime(0.78, now + 0.014);
        sEnv.gain.setValueAtTime(0.72, now + 0.16);
        sEnv.gain.exponentialRampToValueAtTime(0.0001, now + subDur);

        sSrc.connect(sLpf);
        sLpf.connect(sEnv);
        sEnv.connect(killBus);
        killNodes.push(sSrc, sLpf, sEnv);
        sSrc.start(now, Math.min(0.024, customHitSubBuf.duration * 0.04), subDur + 0.04);

        // Layer 2b: Delayed Secondary Sub-Ripple Wave (+0.16s)
        const rippleStart = now + 0.16;
        const rippleDur = 1.05;
        const rSrc = audioCtx.createBufferSource();
        rSrc.buffer = customHitSubBuf;
        rSrc.playbackRate.value = 0.62 * jit;

        const rLpf = audioCtx.createBiquadFilter();
        rLpf.type = "lowpass";
        rLpf.frequency.value = 100;
        rLpf.Q.value = 0.65;

        const rEnv = audioCtx.createGain();
        rEnv.gain.setValueAtTime(0.0001, rippleStart);
        rEnv.gain.linearRampToValueAtTime(0.46, rippleStart + 0.09);
        rEnv.gain.exponentialRampToValueAtTime(0.0001, rippleStart + rippleDur);

        rSrc.connect(rLpf);
        rLpf.connect(rEnv);
        rEnv.connect(killBus);
        killNodes.push(rSrc, rLpf, rEnv);
        rSrc.start(rippleStart, Math.min(0.024, customHitSubBuf.duration * 0.04), rippleDur + 0.04);
        maxKillDur = Math.max(maxKillDur, subDur + 0.08);
        anyPlayed = true;
        releaseSrc = sSrc;
      }

      // Layer 3: Low-tuned Heavy Flesh Thud
      if (customHitFleshBuf && customHitFleshBuf.duration > 0.1) {
        const fSrc = audioCtx.createBufferSource();
        fSrc.buffer = customHitFleshBuf;
        fSrc.playbackRate.value = 0.80 * jit;

        const fLpf = audioCtx.createBiquadFilter();
        fLpf.type = "lowpass";
        fLpf.frequency.value = 1600;
        fLpf.Q.value = 0.55;

        const fGain = audioCtx.createGain();
        fGain.gain.setValueAtTime(0.55, now);

        fSrc.connect(fLpf);
        fLpf.connect(fGain);
        fGain.connect(killBus);
        killNodes.push(fSrc, fLpf, fGain);
        fSrc.start(now, Math.min(0.024, customHitFleshBuf.duration * 0.04));
        anyPlayed = true;
        if (!releaseSrc) releaseSrc = fSrc;
      }

      // Layer 4: Pitch-dropped Greatsword Heavy Air Shockwave Sweep Tail
      const heavySlash = customSlashBufs[2] || customSlashBufs[0];
      if (heavySlash && heavySlash.duration > 0.2) {
        const wSrc = audioCtx.createBufferSource();
        wSrc.buffer = heavySlash;
        const wRate = 0.78 * jit;
        wSrc.playbackRate.value = wRate;

        const wLpf = audioCtx.createBiquadFilter();
        wLpf.type = "lowpass";
        wLpf.frequency.value = 1200;
        wLpf.Q.value = 0.60;

        const wGain = audioCtx.createGain();
        wGain.gain.setValueAtTime(0.62, now);

        wSrc.connect(wLpf);
        wLpf.connect(wGain);
        wGain.connect(killBus);
        killNodes.push(wSrc, wLpf, wGain);
        const wOff = Math.min(0.024, heavySlash.duration * 0.04);
        const wDur = (heavySlash.duration - wOff) / wRate;
        wSrc.start(now, wOff);
        if (wDur > maxKillDur) {
          maxKillDur = wDur;
          releaseSrc = wSrc;
        }
        anyPlayed = true;
        if (!releaseSrc) releaseSrc = wSrc;
      }

      if (anyPlayed && releaseSrc) {
        bindCleanup(releaseSrc, killNodes, releaseVoice, maxKillDur);
      } else {
        releaseVoice();
      }
      return anyPlayed;
    }

    // ---- GAMEPLAY SFX: 3-LAYER STAGE-SCULPTED ZERO-METAL ZOMBIE HIT STACK ----
    // Distinct pitch, EQ contour & sub-bass weight for Combo Stage 1 / Stage 2 / Heavy Stage 3
    function playMonsterHit(stageOrBool, hitIdx) {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden) return;
        if (!checkHtmlDebounce("hit")) return;
        const mvH = (typeof stageOrBool === "number" && window.ATTACK_MOVES) ? window.ATTACK_MOVES[stageOrBool] : null;
        const hitObj = (mvH && mvH.hits && mvH.hits.length) ? mvH.hits[Math.min(mvH.hits.length - 1, Math.max(0, hitIdx | 0))] : null;
        const hProf = hitObj ? hitObj.sfxProfile : "";
        const isFlurryEarly = ((stageOrBool === 9 && (hitIdx | 0) < 3) || (stageOrBool === 12 && (hitIdx | 0) < 2));
        const isHeavyHit = (stageOrBool === true || hProf === "lions_claw" || hProf === "whirlwind_2" || (stageOrBool === 12 && (hitIdx | 0) === 2) || (mvH && mvH.heavyImpact && !isFlurryEarly && mvH.hits.length === 1));
        const isMidHit = (!isHeavyHit && (hProf === "light_2" || hProf === "spin" || hProf === "thrust" || hProf === "whirlwind_0" || hProf === "whirlwind_1"));
        const s = isHeavyHit ? 3 : (isMidHit ? 2 : 1);
        const fScale = isFlurryEarly ? 0.74 : 1.0;
        const stageNum = (typeof stageOrBool === "number") ? stageOrBool : (stageOrBool === true ? 10 : 1);
        const hIdx = Math.max(0, hitIdx | 0);
        const flurry = (stageNum === 8 || stageNum === 9 || stageNum === 12) ? hIdx * safeNum(audioCfg.flurryRamp, 0.06, 0.0, 0.16) : 0.0;
        const tierG = getTierGain(stageNum, hIdx);
        const subW = safeNum(audioCfg.subWeight, 1.0, 0.0, 1.6);
        const jit = 0.97 + Math.random() * 0.06;
        const rate = (s === 3 ? 0.85 : (s === 2 ? 0.99 : 1.10)) * (1.0 + flurry) * getCombatToneMul() * jit;
        playHtmlPool(htmlPools.hitBlunt, (s === 3 ? 0.54 : (s === 2 ? 0.46 : 0.40)) * fScale * tierG, rate);
        playHtmlPool(htmlPools.hitSub, (s === 3 ? 0.44 : (s === 2 ? 0.34 : 0.26)) * fScale * tierG * subW, rate);
        playHtmlPool(htmlPools.hitFlesh, (s === 3 ? 0.24 : 0.20) * fScale * tierG, rate);
        const cutPool = (hitCutToggle++ & 1) ? htmlPools.hitCut2 : htmlPools.hitCut1;
        if (cutPool) {
          playHtmlPool(cutPool, (s === 3 ? 0.36 : (s === 2 ? 0.32 : 0.29)) * fScale * tierG, rate);
        }
        if (s === 3) triggerAmbienceDuck(0.55);
        return;
      }
      if (!canPlaySfx() || !sfxGain) return;
      const mvH = (typeof stageOrBool === "number" && window.ATTACK_MOVES) ? window.ATTACK_MOVES[stageOrBool] : null;
      const hitObj = (mvH && mvH.hits && mvH.hits.length) ? mvH.hits[Math.min(mvH.hits.length - 1, Math.max(0, hitIdx | 0))] : null;
      const hProf = hitObj ? hitObj.sfxProfile : "";
      const isFlurryEarly = ((stageOrBool === 9 && (hitIdx | 0) < 3) || (stageOrBool === 12 && (hitIdx | 0) < 2));
      const isHeavyHit = (stageOrBool === true || hProf === "lions_claw" || hProf === "whirlwind_2" || (stageOrBool === 12 && (hitIdx | 0) === 2) || (mvH && mvH.heavyImpact && !isFlurryEarly && mvH.hits.length === 1));
      const isMidHit = (!isHeavyHit && (hProf === "light_2" || hProf === "spin" || hProf === "thrust" || hProf === "whirlwind_0" || hProf === "whirlwind_1"));
      const s = isHeavyHit ? 3 : (isMidHit ? 2 : 1);
      const hasCustom = (customHitBluntBuf && customHitBluntBuf.duration > 0.15)
        || (customHitSubBuf && customHitSubBuf.duration > 0.2)
        || (customHitFleshBuf && customHitFleshBuf.duration > 0.1);
      if (!hasCustom && !whiteNoiseBuf) return;

      // Per-stage frequency & envelope profiles (bright/snappy -> full mid -> deep heavy slam)
      const fScale = isFlurryEarly ? 0.72 : 1.0;
      const prof = s === 3
        ? { bluntRate: 0.84, bluntLpf: 1650, bluntGain: 0.72 * fScale, subRate: 0.84, subDur: 0.55, subPeak: 0.50 * fScale, fleshRate: 0.86, fleshHpf: 180, fleshGain: 0.62 * fScale }
        : (s === 2
          ? { bluntRate: 0.99, bluntLpf: 1900, bluntGain: 0.62 * fScale, subRate: 1.00, subDur: isFlurryEarly ? 0.22 : 0.36, subPeak: (isFlurryEarly ? 0.28 : 0.40), fleshRate: 1.00, fleshHpf: 220, fleshGain: 0.54 * fScale }
          : { bluntRate: 1.11, bluntLpf: 2100, bluntGain: 0.54 * fScale, subRate: 1.14, subDur: isFlurryEarly ? 0.18 : 0.26, subPeak: (isFlurryEarly ? 0.24 : 0.32), fleshRate: 1.12, fleshHpf: 260, fleshGain: 0.48 * fScale });

      const estDur = hasCustom ? Math.min(0.32, prof.subDur + 0.04) : 0.11;
      const releaseVoice = tryAcquireSfxVoice("hit", s === 3 ? 4 : 3, estDur);
      if (!releaseVoice) return;
      const now = audioCtx.currentTime;
      const jit = 0.97 + Math.random() * 0.06;

      let anyPlayed = false;
      let releaseSrc = null;
      const hitNodes = [];

      // Layer 1: Heavy Blunt Slam (distinct per-stage pitch & lowpass tone)
      if (customHitBluntBuf && customHitBluntBuf.duration > 0.15) {
        const bSrc = audioCtx.createBufferSource();
        bSrc.buffer = customHitBluntBuf;
        bSrc.playbackRate.value = prof.bluntRate * jit;

        const bLpf = audioCtx.createBiquadFilter();
        bLpf.type = "lowpass";
        bLpf.frequency.value = prof.bluntLpf;
        bLpf.Q.value = 0.65;

        const bGain = audioCtx.createGain();
        bGain.gain.setValueAtTime(prof.bluntGain, now);

        bSrc.connect(bLpf);
        bLpf.connect(bGain);
        bGain.connect(sfxGain);
        hitNodes.push(bSrc, bLpf, bGain);
        bSrc.start(now, Math.min(0.024, customHitBluntBuf.duration * 0.04));
        anyPlayed = true;
        releaseSrc = bSrc;
      }

      // Layer 2: Ultra-Deep Sub-Bass Air Pressure Boom (tight punch on Hit 1 -> massive drop on Hit 3)
      if (customHitSubBuf && customHitSubBuf.duration > 0.2) {
        const sSrc = audioCtx.createBufferSource();
        sSrc.buffer = customHitSubBuf;
        sSrc.playbackRate.value = prof.subRate * jit;

        const sEnv = audioCtx.createGain();
        sEnv.gain.setValueAtTime(0.0001, now);
        sEnv.gain.linearRampToValueAtTime(prof.subPeak, now + 0.009);
        sEnv.gain.setValueAtTime(prof.subPeak, now + Math.min(0.12, prof.subDur * 0.30));
        sEnv.gain.exponentialRampToValueAtTime(0.0001, now + prof.subDur);

        sSrc.connect(sEnv);
        sEnv.connect(sfxGain);
        hitNodes.push(sSrc, sEnv);
        sSrc.start(now, Math.min(0.024, customHitSubBuf.duration * 0.04), prof.subDur + 0.04);
        anyPlayed = true;
        releaseSrc = sSrc;
      }

      // Layer 3: Wet Meaty Flesh Punch (distinct highpass crunch per combo stage)
      if (customHitFleshBuf && customHitFleshBuf.duration > 0.1) {
        const fSrc = audioCtx.createBufferSource();
        fSrc.buffer = customHitFleshBuf;
        fSrc.playbackRate.value = prof.fleshRate * jit;

        const fHpf = audioCtx.createBiquadFilter();
        fHpf.type = "highpass";
        fHpf.frequency.value = prof.fleshHpf;
        fHpf.Q.value = 0.55;

        // Tame hit_flesh.mp3 high-frequency energy (50.7% > 2 kHz, avg ZC 4788 Hz)
        const fLpf = audioCtx.createBiquadFilter();
        fLpf.type = "lowpass";
        fLpf.frequency.value = 1600;
        fLpf.Q.value = 0.55;

        const fGain = audioCtx.createGain();
        fGain.gain.setValueAtTime(prof.fleshGain, now);

        fSrc.connect(fHpf);
        fHpf.connect(fLpf);
        fLpf.connect(fGain);
        fGain.connect(sfxGain);
        hitNodes.push(fSrc, fHpf, fLpf, fGain);
        fSrc.start(now, Math.min(0.024, customHitFleshBuf.duration * 0.04));
        anyPlayed = true;
        if (!releaseSrc) releaseSrc = fSrc;
      }

      if (anyPlayed) {
        if (releaseSrc) bindCleanup(releaseSrc, hitNodes, releaseVoice, Math.max(0.6, prof.subDur + 0.1));
        else releaseVoice();
        return;
      }

      // Clean noise-only fallback before buffers finish decoding
      const crackSrc = audioCtx.createBufferSource();
      crackSrc.buffer = whiteNoiseBuf;
      const crackBpf = audioCtx.createBiquadFilter();
      crackBpf.type = "bandpass";
      crackBpf.frequency.setValueAtTime(s === 3 ? 480 : (s === 2 ? 720 : 980), now);
      crackBpf.Q.value = 1.1;
      const crackEnv = audioCtx.createGain();
      crackEnv.gain.setValueAtTime(0.0001, now);
      crackEnv.gain.exponentialRampToValueAtTime(0.22 * (s === 3 ? 1.18 : 1.0), now + 0.006);
      crackEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      crackSrc.connect(crackBpf);
      crackBpf.connect(crackEnv);
      crackEnv.connect(sfxGain);
      bindCleanup(crackSrc, [crackSrc, crackBpf, crackEnv], releaseVoice, 0.14);
      crackSrc.start(now, Math.random() * 0.6, 0.11);
    }

    // ---- GAMEPLAY SFX: JUMP AIRY LIFT ----
    function playJumpLift() {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden || !checkHtmlDebounce("ui")) return;
        playHtmlPool(htmlPools.jump, 0.34, 0.96 + Math.random() * 0.08);
        return;
      }
      if (!canPlaySfx() || !whiteNoiseBuf || !sfxGain) return;
      const releaseVoice = tryAcquireSfxVoice("ui", 1, 0.17);
      if (!releaseVoice) return;
      const now = audioCtx.currentTime;

      const src = audioCtx.createBufferSource();
      src.buffer = pinkNoiseBuf || whiteNoiseBuf;

      const bpf = audioCtx.createBiquadFilter();
      bpf.type = "bandpass";
      bpf.frequency.setValueAtTime(260, now);
      bpf.frequency.exponentialRampToValueAtTime(680, now + 0.14);
      bpf.Q.value = 0.85;

      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.09, now + 0.024);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

      src.connect(bpf);
      bpf.connect(env);
      env.connect(sfxGain);

      const osc = audioCtx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(185, now + 0.12);

      const oEnv = audioCtx.createGain();
      oEnv.gain.setValueAtTime(0.0001, now);
      oEnv.gain.exponentialRampToValueAtTime(0.024, now + 0.02);
      oEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

      osc.connect(oEnv);
      oEnv.connect(sfxGain);
      bindCleanup(src, [src, bpf, env, osc, oEnv], releaseVoice, 0.20);
      src.start(now, Math.random() * 1.0, 0.17);
      osc.start(now);
      osc.stop(now + 0.14);
    }

    // ---- GAMEPLAY SFX: LANDING SOFT THUD + HYBRID GRASS CUSHION ----
    function playLandThud(x, z) {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden || !checkHtmlDebounce("footstep")) return;
        playHtmlPool(htmlPools.land, 0.42, 0.94 + Math.random() * 0.12);
        return;
      }
      if (!canPlaySfx() || !whiteNoiseBuf || !sfxGain) return;
      const grassFactor = sampleGrassFactor(x, z);
      const useCustomGrass = grassFactor >= 0.35 && customGrassBuf && customGrassBuf.duration > 0.6;
      const releaseVoice = tryAcquireSfxVoice("footstep", 2, useCustomGrass ? 0.30 : 0.13);
      if (!releaseVoice) return;
      const now = audioCtx.currentTime;
      const jitter = 0.94 + Math.random() * 0.12;

      const landNodes = [];
      // Grounded dual-foot earth impact
      const osc = audioCtx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(124 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.105);

      const oEnv = audioCtx.createGain();
      oEnv.gain.setValueAtTime(0.0001, now);
      oEnv.gain.exponentialRampToValueAtTime(0.18, now + 0.006);
      oEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

      osc.connect(oEnv);
      oEnv.connect(sfxGain);
      landNodes.push(osc, oEnv);
      osc.start(now);
      osc.stop(now + 0.13);

      if (pinkNoiseBuf) {
        const earthSrc = audioCtx.createBufferSource();
        earthSrc.buffer = pinkNoiseBuf;
        const earthLpf = audioCtx.createBiquadFilter();
        earthLpf.type = "lowpass";
        earthLpf.frequency.setValueAtTime(340 * jitter, now);
        const eEnv = audioCtx.createGain();
        eEnv.gain.setValueAtTime(0.0001, now);
        eEnv.gain.exponentialRampToValueAtTime(0.22, now + 0.008);
        eEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        earthSrc.connect(earthLpf);
        earthLpf.connect(eEnv);
        eEnv.connect(sfxGain);
        landNodes.push(earthSrc, earthLpf, eEnv);
        earthSrc.start(now, Math.random() * 1.5, 0.12);
      }

      if (useCustomGrass) {
        // Lush grass cushion compression swoosh from ElevenLabs grass buffer
        const cushionDur = 0.28;
        const gSrc = audioCtx.createBufferSource();
        gSrc.buffer = customGrassBuf;
        gSrc.playbackRate.setValueAtTime(0.95 * jitter, now);
        gSrc.playbackRate.exponentialRampToValueAtTime(0.78, now + cushionDur);

        const gHpf = audioCtx.createBiquadFilter();
        gHpf.type = "highpass";
        gHpf.frequency.value = 380;

        const gEnv = audioCtx.createGain();
        gEnv.gain.setValueAtTime(0.0001, now);
        gEnv.gain.linearRampToValueAtTime(0.55 * grassFactor, now + 0.018);
        gEnv.gain.exponentialRampToValueAtTime(0.0001, now + cushionDur);

        gSrc.connect(gHpf);
        gHpf.connect(gEnv);
        gEnv.connect(sfxGain);
        landNodes.push(gSrc, gHpf, gEnv);
        bindCleanup(gSrc, landNodes, releaseVoice, cushionDur + 0.06);
        const maxOff = Math.max(0.05, customGrassBuf.duration - cushionDur - 0.15);
        gSrc.start(now, Math.random() * maxOff, cushionDur + 0.02);
      } else {
        const src = audioCtx.createBufferSource();
        src.buffer = whiteNoiseBuf;
        const flt = audioCtx.createBiquadFilter();
        flt.type = "bandpass";
        flt.frequency.setValueAtTime(grassFactor < 0.45 ? 480 : 1950, now);
        flt.Q.value = 1.1;
        const nEnv = audioCtx.createGain();
        nEnv.gain.setValueAtTime(0.0001, now);
        nEnv.gain.exponentialRampToValueAtTime(0.095, now + 0.01);
        nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
        src.connect(flt);
        flt.connect(nEnv);
        nEnv.connect(sfxGain);
        landNodes.push(src, flt, nEnv);
        bindCleanup(src, landNodes, releaseVoice, 0.16);
        src.start(now, Math.random() * 0.6, 0.11);
      }
    }

    // ---- GAMEPLAY SFX: DASH WIND-BURST SWOOSH ----
    function playDashSwoosh() {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden || !checkHtmlDebounce("ui")) return;
        playHtmlPool(htmlPools.dash, 0.42, 0.96 + Math.random() * 0.08);
        return;
      }
      if (!canPlaySfx() || !pinkNoiseBuf || !whiteNoiseBuf || !sfxGain) return;
      const releaseVoice = tryAcquireSfxVoice("ui", 2, 0.26);
      if (!releaseVoice) return;
      const now = audioCtx.currentTime;

      const src = audioCtx.createBufferSource();
      src.buffer = pinkNoiseBuf || whiteNoiseBuf;

      const bpf = audioCtx.createBiquadFilter();
      bpf.type = "bandpass";
      bpf.frequency.setValueAtTime(240, now);
      bpf.frequency.exponentialRampToValueAtTime(880, now + 0.065);
      bpf.frequency.exponentialRampToValueAtTime(300, now + 0.22);
      bpf.Q.value = 0.85;

      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.20, now + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      src.connect(bpf);
      bpf.connect(env);
      env.connect(sfxGain);

      const rushSrc = audioCtx.createBufferSource();
      rushSrc.buffer = pinkNoiseBuf;

      const lpf = audioCtx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.setValueAtTime(640, now);
      lpf.frequency.exponentialRampToValueAtTime(180, now + 0.20);

      const rEnv = audioCtx.createGain();
      rEnv.gain.setValueAtTime(0.0001, now);
      rEnv.gain.exponentialRampToValueAtTime(0.24, now + 0.018);
      rEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      rushSrc.connect(lpf);
      lpf.connect(rEnv);
      rEnv.connect(sfxGain);
      bindCleanup(src, [src, bpf, env, rushSrc, lpf, rEnv], releaseVoice, 0.30);
      src.start(now, Math.random() * 0.9, 0.26);
      rushSrc.start(now, Math.random() * 1.4, 0.24);
    }

    // ---- GAMEPLAY SFX: PERFECT DODGE WARM WHOOSH-CHIME (LPF max 3800 Hz) ----
    let lastPerfectDodgeSfxTime = -10;
    function playEdgeHit(stage, hitIdx) {
      if (!audioCfg.edgeSlapEnabled) return false;
      if (useHtmlAudio && htmlInitDone && !muted && !tabHidden && checkHtmlDebounce("vfxEdge")) {
        const rate = (1.02 + Math.min(3, Math.max(0, hitIdx | 0)) * safeNum(audioCfg.flurryRamp, 0.06, 0.0, 0.16)) * getCombatToneMul() * (0.96 + Math.random() * 0.08);
        const ok = playHtmlPool(htmlPools.edgeSlice, 0.48 * getTierGain(stage, hitIdx), rate);
        const cutPool = (hitCutToggle++ & 1) ? htmlPools.hitCut2 : htmlPools.hitCut1;
        if (cutPool) {
          playHtmlPool(cutPool, 0.32 * getTierGain(stage, hitIdx), rate);
        }
        return ok;
      }
      return false;
    }
    function playSlapHit(stage, hitIdx) {
      if (!audioCfg.edgeSlapEnabled) return false;
      if (useHtmlAudio && htmlInitDone && !muted && !tabHidden && checkHtmlDebounce("vfxEdge")) {
        const rate = 0.96 * getCombatToneMul() * (0.95 + Math.random() * 0.10);
        return playHtmlPool(htmlPools.slapThud, 0.42, rate);
      }
      return false;
    }
    function playPoiseBreak() {
      if (!audioCfg.poiseBreakEnabled) return false;
      if (useHtmlAudio && htmlInitDone && !muted && !tabHidden && checkHtmlDebounce("vfxPoise")) {
        triggerAmbienceDuck(0.85);
        return playHtmlPool(htmlPools.poiseBreak, 0.62 * safeNum(audioCfg.subWeight, 1.0, 0.3, 1.6), 0.98 * getCombatToneMul());
      }
      return false;
    }
    function playSever() {
      if (!audioCfg.severEnabled) return false;
      if (useHtmlAudio && htmlInitDone && !muted && !tabHidden && checkHtmlDebounce("vfxSever")) {
        triggerAmbienceDuck(0.60);
        return playHtmlPool(htmlPools.severSnap, 0.56, (0.97 + Math.random() * 0.06) * getCombatToneMul());
      }
      return false;
    }
    function playShockwave() {
      if (!audioCfg.shockwaveEnabled) return false;
      if (useHtmlAudio && htmlInitDone && !muted && !tabHidden && checkHtmlDebounce("vfxShock")) {
        triggerAmbienceDuck(0.90);
        return playHtmlPool(htmlPools.shockwaveTail, 0.68 * safeNum(audioCfg.subWeight, 1.0, 0.3, 1.6), 0.96 * getCombatToneMul());
      }
      return false;
    }

    function playPerfectDodge() {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden || !checkHtmlDebounce("ui")) return;
        triggerAmbienceDuck(0.50);
        playHtmlPool(htmlPools.dodgeWhoosh || htmlPools.dodge, 0.54, (0.98 + Math.random() * 0.04) * getCombatToneMul());
        return;
      }
      if (!canPlaySfx() || !sfxGain) return;
      const now = audioCtx.currentTime;
      if (now - lastPerfectDodgeSfxTime < 0.12) return;
      lastPerfectDodgeSfxTime = now;
      const releaseVoice = tryAcquireSfxVoice("ui", 3, 0.34);
      if (!releaseVoice) return;

      const lpf = audioCtx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.setValueAtTime(1100, now);
      lpf.frequency.exponentialRampToValueAtTime(420, now + 0.30);
      lpf.Q.value = 0.6;
      lpf.connect(sfxGain);

      // Warm low-mid dodge resonance (replaces piercing 528->792 Hz upward sine siren)
      const o1 = audioCtx.createOscillator();
      o1.type = "sine";
      o1.frequency.setValueAtTime(220, now);
      o1.frequency.exponentialRampToValueAtTime(165, now + 0.18);
      const o1Env = audioCtx.createGain();
      o1Env.gain.setValueAtTime(0.0001, now);
      o1Env.gain.linearRampToValueAtTime(0.09, now + 0.015);
      o1Env.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      o1.connect(o1Env);
      o1Env.connect(lpf);
      const dodgeNodes = [lpf, o1, o1Env];

      if (pinkNoiseBuf) {
        const nSrc = audioCtx.createBufferSource();
        nSrc.buffer = pinkNoiseBuf;
        const bpf = audioCtx.createBiquadFilter();
        bpf.type = "bandpass";
        bpf.frequency.setValueAtTime(420, now);
        bpf.frequency.exponentialRampToValueAtTime(960, now + 0.11);
        bpf.Q.value = 0.85;
        const nEnv = audioCtx.createGain();
        nEnv.gain.setValueAtTime(0.0001, now);
        nEnv.gain.linearRampToValueAtTime(0.18, now + 0.018);
        nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        nSrc.connect(bpf);
        bpf.connect(nEnv);
        nEnv.connect(lpf);
        dodgeNodes.push(nSrc, bpf, nEnv);
        nSrc.start(now, Math.random() * 1.4, 0.24);
      }
      bindCleanup(o1, dodgeNodes, releaseVoice, 0.32);
      o1.start(now);
      o1.stop(now + 0.28);
    }

    // ---- GAMEPLAY SFX: PLAYER HURT MUTED THUD (LPF max 1200 Hz) ----
    let lastPlayerHurtSfxTime = -10;
    function playPlayerHurt() {
      if (useHtmlAudio) {
        if (!htmlInitDone || muted || tabHidden || !checkHtmlDebounce("hit")) return;
        playHtmlPool(htmlPools.hurt, 0.52, 0.96 + Math.random() * 0.08);
        return;
      }
      if (!canPlaySfx() || !sfxGain) return;
      const now = audioCtx.currentTime;
      if (now - lastPlayerHurtSfxTime < 0.14) return;
      lastPlayerHurtSfxTime = now;
      const releaseVoice = tryAcquireSfxVoice("hit", 3, 0.24);
      if (!releaseVoice) return;

      const lpf = audioCtx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.setValueAtTime(980, now);
      lpf.frequency.exponentialRampToValueAtTime(280, now + 0.20);
      lpf.Q.value = 0.65;
      lpf.connect(sfxGain);

      const osc = audioCtx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.18);
      const oEnv = audioCtx.createGain();
      oEnv.gain.setValueAtTime(0.0001, now);
      oEnv.gain.linearRampToValueAtTime(0.28, now + 0.010);
      oEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
      osc.connect(oEnv);
      oEnv.connect(lpf);
      const hurtNodes = [lpf, osc, oEnv];

      if (pinkNoiseBuf) {
        const nSrc = audioCtx.createBufferSource();
        nSrc.buffer = pinkNoiseBuf;
        const nEnv = audioCtx.createGain();
        nEnv.gain.setValueAtTime(0.0001, now);
        nEnv.gain.linearRampToValueAtTime(0.18, now + 0.008);
        nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        nSrc.connect(nEnv);
        nEnv.connect(lpf);
        hurtNodes.push(nSrc, nEnv);
        nSrc.start(now, Math.random() * 1.4, 0.16);
      }
      bindCleanup(osc, hurtNodes, releaseVoice, 0.26);
      osc.start(now);
      osc.stop(now + 0.22);
    }
    if (typeof window !== "undefined") {
      window.__PLAY_PERFECT_DODGE_SFX__ = playPerfectDodge;
      window.__PLAY_PLAYER_HURT_SFX__ = playPlayerHurt;
    }

    // ---- STATE TRACKING FOR ENGINE UPDATE LOOP (ZERO PER-FRAME ALLOCATIONS) ----
    let trackingInitialized = false;
    let stepTimer = 0;
    let prevGrounded = true;
    let prevLandTimer = 0;
    let prevDashTimer = 0;
    let prevAttackStage = 0;
    let prevAttackTimer = 0;
    let prevAudioMoveSeq = -1;
    let firedSfxMask = 0;
    let prevAudioChargeTier = 0;

    let prevHitFlash = new Float32Array(0);
    let prevDead = new Uint8Array(0);
    let hitCooldown = 0;
    let ambientUpdateAccum = 0.26; // Throttle AudioParam updates to ~4 Hz (ultra-light, smooth against 250-550ms tau)


    if (engine && typeof engine.registerUpdate === "function") {
      engine.registerUpdate((ctx) => {
        const dt = (typeof ctx === "number")
          ? ctx
          : ((ctx && typeof ctx.dt === "number") ? ctx.dt : 0.016);
        const safeDt = safeNum(dt, 0.016, 0.0, 0.25);

        if (hitCooldown > 0) hitCooldown = Math.max(0, hitCooldown - safeDt);
        ambientUpdateAccum += safeDt;
        wdAccum += safeDt;

        // Per-frame smooth sidechain duck recovery (instant attack happens in triggerAmbienceDuck)
        if (duckEnv > 0.0) {
          const recTau = Math.max(0.08, safeNum(audioCfg.duckRecovery, 0.36, 0.08, 1.5));
          duckEnv = Math.max(0.0, duckEnv - safeDt / recTau);
          applyDuckVolumes();
        }

        audioElapsed = (ctx && typeof ctx.elapsed === "number" && Number.isFinite(ctx.elapsed))
          ? ctx.elapsed
          : (audioElapsed + safeDt);

        // Live 1 Hz NaN-latch / runaway / silent-lock self-healing audio watchdog
        if (wdAccum >= 1.0 && wdAnalyser && audioCtx && audioCtx.state === "running" && !muted && !tabHidden) {
          wdAccum = 0.0;
          try {
            wdAnalyser.getFloatTimeDomainData(_wdBuf);
            let nans = 0, peak = 0, sq = 0, sum = 0;
            for (let i = 0; i < _wdBuf.length; i++) {
              const s = _wdBuf[i];
              if (!Number.isFinite(s)) { nans++; continue; }
              const a = Math.abs(s);
              if (a > peak) peak = a;
              sq += s * s;
              sum += s;
            }
            const rms = Math.sqrt(sq / _wdBuf.length);
            const mean = sum / _wdBuf.length;
            wdLastRms = rms;
            wdLastPeak = peak;
            wdLastNans = nans;
            const isRunaway = (nans > 0 || peak > 1.8 || Math.abs(mean) > 0.45);
            if (mountainWindActive && peak < 1e-6 && rms < 1e-6) {
              wdSilentStreak++;
            } else {
              wdSilentStreak = 0;
            }
            const nowMs = getAudioNowMs();
            if ((isRunaway || wdSilentStreak >= 2) && wdRecoveries < 4 && (nowMs - wdLastRecoveryMs) > 4000) {
              wdLastRecoveryMs = nowMs;
              wdRecoveries++;
              wdSilentStreak = 0;
              buildMasterOutputStage(isRunaway ? ("runaway_nans=" + nans + "_peak=" + peak.toFixed(2)) : "silent_latch");
            }
          } catch (_) {}
        }

        // 2) Observe playerPos for locomotion, wind-synchronized grass ambience & combat SFX
        const p = engine.inputCam && engine.inputCam.playerPos;
        if (p) {
          // 1:1 synchronized meadow wind gust wave (Safe HTMLAudioElement volume-only OR 4 Hz WebAudio)
          if (useHtmlAudio && htmlInitDone && !muted && !tabHidden && (ambientUpdateAccum >= 0.25 || _ambForceRefresh)) {
            _ambForceRefresh = false;
            const ambDt = ambientUpdateAccum;
            ambientUpdateAccum = 0.0;
            const px = safeNum(p.x, 0, -2000, 2000);
            const pz = safeNum(p.z, 0, -2000, 2000);
            const uTimeWind = audioElapsed * 1.45;
            const wfHere = evalMeadowWindFieldJS(px, pz, uTimeWind, _windFieldHere);
            const wfNear = evalMeadowWindFieldJS(px - 2.8, pz - 1.0, uTimeWind, _windFieldNear);
            const gust = clamp01(wfHere[0] * 0.72 + wfNear[0] * 0.28);
            const wTau = gust > smoothedWindGust ? 0.48 : 1.15;
            smoothedWindGust = clamp01(smoothedWindGust + (gust - smoothedWindGust) * Math.min(1.0, ambDt / wTau));
            const mVolA = safeNum(audioCfg.masterVol, MASTER_VOL, 0.0, 1.0);
            const aVolA = safeNum(audioCfg.ambienceVol, AMBIENCE_VOL, 0.0, 1.0);
            _windBaseVol = (0.16 + smoothedWindGust * 0.22) * mVolA * aVolA;
            if (htmlGrassEl) {
              const gf = sampleGrassFactor(px, pz);
              const spdP = safeNum(p.speed, 0, 0, 30);
              const moveBoost = (p.grounded && spdP > 1.2) ? clamp01(spdP / 6.2) * 0.22 * gf : 0.0;
              _grassBaseVol = ((0.22 + smoothedWindGust * 0.34) * (0.55 + 0.45 * gf) + moveBoost) * mVolA * aVolA;
            }
            applyDuckVolumes();
          } else if (!useHtmlAudio && ambientUpdateAccum >= 0.25 && audioCtx && audioCtx.state === "running" && (customGrassLoaded || mountainWindActive)) {
            const ambDt = ambientUpdateAccum;
            ambientUpdateAccum = 0.0;
            const px = safeNum(p.x, 0, -2000, 2000);
            const pz = safeNum(p.z, 0, -2000, 2000);
            const uTimeWind = audioElapsed * 1.45;
            const wfHere = evalMeadowWindFieldJS(px, pz, uTimeWind, _windFieldHere);
            const wfNear = evalMeadowWindFieldJS(px - 2.8, pz - 1.0, uTimeWind, _windFieldNear);
            const gust = clamp01(wfHere[0] * 0.72 + wfNear[0] * 0.28);
            const waveRipple = clamp01(0.5 + 0.5 * wfHere[1]);
            const nowA = audioCtx.currentTime;
            const camYaw = (engine.inputCam && engine.inputCam.camState && Number.isFinite(engine.inputCam.camState.yaw))
              ? engine.inputCam.camState.yaw
              : 0.0;

            if (customGrassLoaded && customGrassGain && customGrassFilter) {
              const gf = sampleGrassFactor(px, pz);
              const wfDown = evalMeadowWindFieldJS(px + 7.5, pz + 2.7, uTimeWind, _windFieldDown);
              const downGust = clamp01(wfDown[0]);
              const spdP = safeNum(p.speed, 0, 0, 30);
              const moveBoost = (p.grounded && spdP > 1.2) ? clamp01(spdP / 6.2) * 0.45 * gf : 0.0;
              const gustCurve = 0.38 + 0.62 * Math.pow(Math.max(0.0001, gust), 0.85) * (0.92 + 0.08 * waveRipple);
              const surfaceScale = 0.55 + 0.45 * gf;
              const targetGrassVol = safeGain((0.52 + 0.92 * gustCurve) * surfaceScale + moveBoost * 0.55, 0.55);
              const isRising = targetGrassVol > smoothedGrassVol;
              const tau = isRising ? 0.30 : 0.65;
              smoothedGrassVol = safeGain(smoothedGrassVol + (targetGrassVol - smoothedGrassVol) * Math.min(1.0, ambDt / tau), 0.55);
              const targetGrassFreq = safeFreq(1150 + gust * 950 + downGust * 180, 1600);
              safeTarget(customGrassGain.gain, smoothedGrassVol, nowA, 0.24, 0.0001, 1.4);
              safeTarget(customGrassFilter.frequency, targetGrassFreq, nowA, isRising ? 0.26 : 0.48, 200, 2400);
              if (grassPan) {
                setStereoPan(grassPan, Math.sin(audioElapsed * 0.34 - camYaw) * 0.42, nowA);
              }
            }

            if (mountainWindActive && mtnSubGain && mtnBodyGain && mtnRidgeGain && mtnAirGain) {
              const wRising = gust > smoothedWindGust;
              const wTau = wRising ? 0.48 : 1.15;
              smoothedWindGust = clamp01(smoothedWindGust + (gust - smoothedWindGust) * Math.min(1.0, ambDt / wTau));
              const w = smoothedWindGust;
              const t8 = audioElapsed;
              // Fold gentle organic LFO sway safely at 4 Hz (zero a-rate biquad audio-thread modulation)
              const bodyLfoOffset = Math.sin(t8 * 0.53) * 40;
              const ridgeLfoOffset = Math.sin(t8 * 0.78) * 65;

              safeTarget(mtnSubFilter.frequency, 165 + w * 140, nowA, 0.30, 80, 420);
              safeTarget(mtnSubGain.gain, 0.40 + w * 0.40, nowA, 0.30, 0.05, 1.0);

              safeTarget(mtnBodyFilter.frequency, 280 + w * 220 + bodyLfoOffset, nowA, 0.30, 180, 620);
              safeTarget(mtnBodyGain.gain, 0.52 + w * 0.62, nowA, 0.30, 0.05, 1.2);

              safeTarget(mtnRidgeFilter.frequency, 520 + w * 320 + ridgeLfoOffset, nowA, 0.34, 340, 960);
              safeTarget(mtnRidgeGain.gain, 0.26 + w * 0.44, nowA, 0.34, 0.05, 0.9);

              safeTarget(mtnAirFilter.frequency, 600 + w * 280, nowA, 0.30, 400, 960);
              safeTarget(mtnAirGain.gain, 0.03 + w * 0.07, nowA, 0.30, 0.01, 0.16);

              if (mtnPan) {
                setStereoPan(mtnPan, Math.sin(t8 * 0.26 - camYaw) * 0.48, nowA);
              }
            }
          }
          if (!trackingInitialized) {
            trackingInitialized = true;
            prevGrounded = p.grounded !== false;
            prevLandTimer = p.landTimer || 0;
            prevDashTimer = p.dashTimer || 0;
            prevAttackStage = p.attackStage || 0;
            prevAttackTimer = p.attackTimer || 0;
          } else {
            // Surface-aware hybrid footsteps (smooth walk-to-run cadence synced to movement speed)
            if (p.grounded && p.speed > 0.9 && p.dashTimer <= 0) {
              stepTimer -= dt;
              if (stepTimer <= 0) {
                playFootstep(p.x, p.z, p.speed / 6.2);
                stepTimer = Math.max(0.24, 0.48 - p.speed * 0.032);
              }
            } else {
              stepTimer = Math.min(stepTimer, 0.07);
            }

            // Jump airy lift
            if (prevGrounded && !p.grounded && p.vy > 2.0) {
              playJumpLift();
            }

            // Landing soft thud
            if (p.landTimer > prevLandTimer + 0.05 || (!prevGrounded && p.grounded)) {
              playLandThud(p.x, p.z);
            }

            // Dash wind-burst swoosh
            if (p.dashTimer > prevDashTimer + 0.05) {
              playDashSwoosh();
            }

            // Multi-event 12-move sword slash SFX synced to p.attackMoveSeq & ATTACK_MOVES hits[]
            const heavyAnim = window.__USE_HEAVY_ANIM_SOLVER__ !== false;
            const curSeq = p.attackMoveSeq || 0;
            const newAttack =
              p.attackTimer > 0 &&
              p.attackStage > 0 &&
              (curSeq !== prevAudioMoveSeq || p.attackStage !== prevAttackStage || p.attackTimer > prevAttackTimer + 0.05);
            if (newAttack || p.attackTimer <= 0 || p.attackStage <= 0) {
              firedSfxMask = 0;
              prevAudioMoveSeq = curSeq;
            }

            // Charge resonant hum & Tier 1/2 harmonic glint pings during Stage 9 Charged Colossal Cleave hold
            const isChargingNow = false; // Charge disabled on Dual Swords v2
            updateChargeHum(isChargingNow, p.chargeTime || 0, p.chargeTier || 0);
            if (isChargingNow) {
              const curCT = p.chargeTier || 0;
              if (curCT > prevAudioChargeTier) {
                playChargeGlint(curCT);
              }
              prevAudioChargeTier = curCT;
            } else {
              prevAudioChargeTier = 0;
            }

            const atkU = (p.attackTimer > 0 && p.attackDur > 0) ? (1.0 - p.attackTimer / p.attackDur) : 0.0;
            const mvAudio = (window.ATTACK_MOVES && window.ATTACK_MOVES[p.attackStage]) ? window.ATTACK_MOVES[p.attackStage] : null;
            if (mvAudio && p.attackTimer > 0 && !p.chargeActive && !p.plungeAirHold) {
              const hitsA = mvAudio.hits;
              for (let h = 0; h < hitsA.length; h++) {
                const bit = 1 << h;
                if ((firedSfxMask & bit) !== 0) continue;
                const hitU = Math.max(0.05, hitsA[h].u - 0.03);
                if ((heavyAnim && atkU >= hitU) || (!heavyAnim && newAttack && h === 0)) {
                  firedSfxMask |= bit;
                  playSwordSlash(p.attackStage, h, hitsA[h].sfxProfile);
                }
              }
            }

            prevGrounded = p.grounded;
            prevLandTimer = p.landTimer;
            prevDashTimer = p.dashTimer;
            prevAttackStage = p.attackStage;
            prevAttackTimer = p.attackTimer;
          }
        }

        // 3) Observe monster hitFlash spikes for crisp impact thud + metallic ring
        const monstersSys = engine.worldSystems && engine.worldSystems.monsters;
        const monsters = (monstersSys && typeof monstersSys.getMonsters === "function")
          ? monstersSys.getMonsters()
          : null;

        if (monsters && monsters.length > 0) {
          if (prevHitFlash.length !== monsters.length) {
            prevHitFlash = new Float32Array(monsters.length);
            prevDead = new Uint8Array(monsters.length);
            for (let i = 0; i < monsters.length; i++) {
              prevHitFlash[i] = monsters[i].hitFlash || 0;
              prevDead[i] = monsters[i].dead ? 1 : 0;
            }
          } else {
            let hitSpiked = false;
            let anyKill = false;
            for (let i = 0; i < monsters.length; i++) {
              const m = monsters[i];
              const hf = m.hitFlash || 0;
              const isDead = m.dead ? 1 : 0;
              if (!prevDead[i] && isDead) {
                anyKill = true;
                hitSpiked = true;
              } else if (!prevDead[i] && hf > prevHitFlash[i] + 0.15) {
                hitSpiked = true;
              }
              prevHitFlash[i] = hf;
              prevDead[i] = isDead;
            }
            if (anyKill) {
              const playedCustomKill = playMonsterKill();
              if (!playedCustomKill) {
                playMonsterHit(3);
              }
              hitCooldown = 0.08;
            } else if (hitSpiked && hitCooldown <= 0) {
              hitCooldown = 0.04;
              const atkStage = (p && window.ATTACK_MOVES && window.ATTACK_MOVES[p.attackStage]) ? p.attackStage : 1;
              let lastH = 0;
              for (let bh = 0; bh < 8; bh++) { if ((firedSfxMask & (1 << bh)) !== 0) lastH = bh; }
              playMonsterHit(atkStage, lastH);
            }
          }
        }
      });
    }

    function setMuted(flag) {
      muted = !!flag;
      if (muted) {
        stopChargeHum();
      } else {
        ensureAudioReady();
      }
      applyMasterGain(muted ? 0.25 : 0.35);
      return muted;
    }

    function isMuted() {
      return muted;
    }

    function toggleMute() {
      return setMuted(!muted);
    }

    const api = {
      setMuted,
      isMuted,
      toggleMute,
      isCustomWindLoaded: () => mountainWindActive,
      isMountainWindActive: () => mountainWindActive,
      isCustomGrassLoaded: () => customGrassLoaded,
      isCustomSlashLoaded: () => customSlashLoaded,
      isCustomSlashSubLoaded: () => useHtmlAudio ? !!htmlPools.slashSub : !!customSlashSubBuf,
      isCustomMonsterKillLoaded: () => useHtmlAudio ? !!(htmlPools.hitBlunt && htmlPools.hitSub && customSlashLoaded) : !!(customHitBluntBuf && customHitSubBuf && customSlashLoaded),
      isCustomMonsterHitLoaded: () => useHtmlAudio ? !!(htmlPools.hitBlunt && htmlPools.hitSub && htmlPools.hitFlesh) : !!(customHitBluntBuf && customHitSubBuf && customHitFleshBuf),
      playPerfectDodge,
      playPlayerHurt,
      playEdgeHit,
      playSlapHit,
      playPoiseBreak,
      playSever,
      playShockwave,
      playSwordSlash,
      playMonsterHit,
      playMonsterKill,
      getAudioConfig,
      setAudioConfig,
      resetAudioConfig,
      getAudioStats: () => ({
        buildTag: "v7-studio-safe-audio",
        backend: useHtmlAudio ? "html-audio" : "webaudio",
        state: useHtmlAudio ? (htmlUnlocked ? "running" : (htmlInitDone ? "ready" : "uninit")) : (audioCtx ? audioCtx.state : "uninit"),
        sr: audioCtx ? audioCtx.sampleRate : 0,
        baseLat: audioCtx ? audioCtx.baseLatency : 0,
        outLat: audioCtx ? audioCtx.outputLatency : 0,
        htmlPlays,
        duckEnv: Number(duckEnv.toFixed(3)),
        activeSfxVoices,
        maxSfxVoices: MAX_SFX_VOICES,
        droppedSfxVoices,
        wdRecoveries,
        wdLastRms: Number(wdLastRms.toFixed(4)),
        wdLastPeak: Number(wdLastPeak.toFixed(4)),
        wdLastNans,
      }),
    };
    if (typeof window !== "undefined") {
      window.__AUDIO_DIAG__ = api.getAudioStats;
      window.__TORAM_AUDIO_CONFIG__ = {
        get: getAudioConfig,
        update: setAudioConfig,
        reset: resetAudioConfig,
        defaults: AUDIO_CFG_DEFAULTS,
        ranges: AUDIO_CFG_RANGES,
        storageKey: AUDIO_CFG_LS_KEY,
      };
      // Live cross-tab sync: Anim Studio "Save Shared" updates the running game instantly
      window.addEventListener("storage", (ev) => {
        if (!ev || ev.key !== AUDIO_CFG_LS_KEY) return;
        if (ev.newValue === null) {
          Object.assign(audioCfg, AUDIO_CFG_DEFAULTS);
          _ambForceRefresh = true;
          return;
        }
        try { applyAudioPatch(JSON.parse(ev.newValue)); } catch (_) {}
      });
    }
    return api;
  }


