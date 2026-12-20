#!/usr/bin/env node
/**
 * Static, WGSL, Anti-AI-Slop HUD, and C1 Pose-Handoff verifier.
 * Usage: node tools/verify_combat.mjs [path-to-bundle.html]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const HTML_PATH = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, "toram_v2_webgpu.html");

if (!fs.existsSync(HTML_PATH)) {
  console.error(`Missing bundle: ${HTML_PATH}\nUsage: node tools/verify_combat.mjs [path-to-game.html]`);
  process.exit(2);
}

const html = fs.readFileSync(HTML_PATH, "utf8");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "toram-combat-audit-"));
let fail = 0;

function check(label, cond, detail) {
  console.log((cond ? "[PASS] " : "[FAIL] ") + label + (detail ? " — " + detail : ""));
  if (!cond) fail++;
}

try {
  // 1. JS syntax across every <script> block
  const scriptRe = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m, idx = 0;
  while ((m = scriptRe.exec(html)) !== null) {
    const tmp = path.join(tmpDir, `s${idx}.js`);
    fs.writeFileSync(tmp, m[1], "utf8");
    execFileSync(process.execPath, ["--check", tmp]);
    check(`Script #${idx} syntax`, true, `${m[1].length} chars`);
    idx++;
  }

  // 2. WebGPU pipeline invariant: zero layout: 'auto'
  const autoLayouts = (html.match(/layout\s*:\s*['"]auto['"]/g) || []).length;
  check("Zero layout:'auto'", autoLayouts === 0, `count=${autoLayouts}`);

  // 3. Unique DOM IDs
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]);
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  const dups = [...counts.entries()].filter(([, c]) => c > 1);
  check("Zero duplicate DOM IDs", dups.length === 0, `unique=${counts.size}, dups=${JSON.stringify(dups)}`);

  // 4. Anti-AI-Slop checks on Skill HUD
  const hudStart = html.indexOf('id="combat-skill-hud"');
  if (hudStart >= 0) {
    const hudEnd = html.indexOf('id="hint"', hudStart);
    const hudHtml = html.slice(hudStart, hudEnd > hudStart ? hudEnd : hudStart + 4000);
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    check("Anti-AI-Slop: zero emojis in Skill HUD", !emojiRe.test(hudHtml));
  }

  // 5. Evaluate 00f_keyframe_clips.js and check monotonic phases + exact pose handoffs
  const kfPath = path.join(ROOT, "src/engine/00f_keyframe_clips.js");
  const kfSrc = fs.existsSync(kfPath)
    ? fs.readFileSync(kfPath, "utf8")
    : (() => {
        const s = html.indexOf("// ================= engine/00f_keyframe_clips.js");
        const e = html.indexOf("// ================= engine/01_", s);
        return s >= 0 && e > s ? html.slice(s, e) : "";
      })();

  if (kfSrc) {
    const win = {};
    new Function("window", "localStorage", kfSrc)(win, {
      getItem: () => null,
      setItem: () => {},
    });

    const stages = Object.keys(win.ATTACK_MOVES || {}).map(Number).sort((a, b) => a - b);
    check("ATTACK_MOVES populated", stages.length > 0, `stages=${stages.join(",")}`);

    for (const s of stages) {
      const mv = win.ATTACK_MOVES[s];
      const mono =
        mv.windupEnd > 0 &&
        mv.windupEnd < mv.strikeEnd &&
        mv.strikeEnd < mv.followEnd &&
        mv.followEnd <= mv.cancelMoveU &&
        mv.cancelMoveU <= 1.0;
      check(
        `Move #${s} (${mv.name}) monotonic phases & hits`,
        mono && mv.hits.length >= 1,
        `hits=${mv.hits.length}, dur=${mv.dur}`
      );
      if (mv.delayBranchStage > 0) {
        const dOk = Boolean(win.ATTACK_MOVES[mv.delayBranchStage]) && mv.delayWindowStartU >= mv.followEnd && mv.delayWindowEndU > mv.delayWindowStartU && mv.delayWindowEndU <= 1.0;
        check(`Move #${s} delay branch -> #${mv.delayBranchStage} valid window`, dOk, `[${mv.delayWindowStartU}..${mv.delayWindowEndU}]`);
      }

      const clip = win.DEFAULT_GREATSWORD_CLIPS[s];
      let clipOk = Array.isArray(clip) && clip.length >= 2;
      if (clipOk) {
        for (let i = 1; i < clip.length; i++) {
          if (!(clip[i].t > clip[i - 1].t)) clipOk = false;
        }
        for (let u = 0; u <= 1.0001; u += 0.05) {
          const pose = win.evalKeyframeClip(clip, Math.min(1, u), {});
          for (const ch of win.POSE_CHANNELS) {
            if (pose[ch] !== undefined && !Number.isFinite(pose[ch])) clipOk = false;
          }
        }
      }
      check(`Clip #${s} finite Hermite sweep`, clipOk);
    }

    const maxDiff = (a, b, modSpin) => {
      let md = 0, worst = "";
      for (const ch of win.POSE_CHANNELS) {
        const va = Number.isFinite(a[ch]) ? a[ch] : 0;
        const vb = Number.isFinite(b[ch]) ? b[ch] : 0;
        let d = Math.abs(va - vb);
        if (modSpin && ch === "spin") {
          d = Math.abs((((va - vb + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
        }
        if (d > md) {
          md = d;
          worst = ch;
        }
      }
      return { md, worst };
    };

    const mirrorPose = (p) => {
      const out = Object.assign({}, p);
      for (const k of ["hipRy", "chRy", "aRRy", "aRRz", "swordRoll", "aLRy", "aLRz", "hipX", "spin"]) {
        if (Number.isFinite(out[k])) out[k] = -out[k];
      }
      const lLRx = out.lLRx, lLRz = out.lLRz, kLRx = out.kLRx;
      out.lLRx = out.lRRx; out.lLRz = -out.lRRz; out.kLRx = out.kRRx;
      out.lRRx = lLRx; out.lRRz = -lLRz; out.kRRx = kLRx;
      return out;
    };

    for (const s of stages) {
      const mv = win.ATTACK_MOVES[s];
      if (!mv.chainStartT || !Array.isArray(mv.chainFrom)) continue;
      for (let pi = 0; pi < mv.chainFrom.length; pi++) {
        const prev = mv.chainFrom[pi];
        const pMv = win.ATTACK_MOVES[prev];
        const a = win.evalKeyframeClip(
          win.DEFAULT_GREATSWORD_CLIPS[prev],
          prev === s ? pMv.strikeEnd : pMv.followEnd,
          {}
        );
        const bRaw = win.evalKeyframeClip(win.DEFAULT_GREATSWORD_CLIPS[s], mv.chainStartT, {});
        const b = prev === s ? mirrorPose(bRaw) : bRaw;
        const d = maxDiff(a, b, true);
        check(`Exact pose-matched handoff ${prev} -> ${s}`, d.md < 1e-5, `maxDelta=${d.md.toExponential(2)} (${d.worst})`);
      }
    }
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}


// === Dual Swords v2 & P0 Static Parity Assertions ===
{
  const s16 = fs.readFileSync(path.join(process.cwd(), "src/game/16_hero_character.js"), "utf8");
  const s16c = fs.readFileSync(path.join(process.cwd(), "src/game/16c_hero_body_outfit.js"), "utf8");
  const s18 = fs.readFileSync(path.join(process.cwd(), "src/game/18_combat_vfx.js"), "utf8");
  const s20 = fs.readFileSync(path.join(process.cwd(), "src/game/20_audio_system.js"), "utf8");

  check("16 vs 16c mSword mount offset parity", s16.includes("0.014, -0.048, 0.030") && s16c.includes("0.014, -0.048, 0.030"));
  check("16 vs 16c mSwordL mount offset parity", s16.includes("-0.014, -0.048, 0.030") && s16c.includes("-0.014, -0.048, 0.030"));
  check("16 syncs animState.swordPitchL post-clamp", s16.includes("animState.swordPitchL = finalPitchL;"));
  check("16c accepts independent swordPitchL & swordRollL", s16c.includes("function renderFlaredGreatsword(handMat, swordPitch, swordRoll, handMatL, swordPitchL, swordRollL)"));
  check("18 dual trailVertData capacity (TRAIL_MAX_VERTS * 2)", s18.includes("TRAIL_MAX_VERTS * 2"));
  const regIdx = s18.indexOf("engine.registerUpdate(");
  const emitIdx = s18.indexOf("function emitCatmullRomRibbon(");
  check("18 emitCatmullRomRibbon hoisted outside registerUpdate", emitIdx >= 0 && regIdx > emitIdx);
  check("18 no hardcoded <= 12 stage caps", !s18.includes("<= 12"));
  check("20 no hardcoded <= 12 stage caps", !s20.includes("<= 12"));
  check("20 master soft limiter attached", s20.includes("limiter.ratio.value = 12;"));
  const s04 = fs.readFileSync(path.join(process.cwd(), "src/engine/04_input_camera.js"), "utf8");
  const s17 = fs.readFileSync(path.join(process.cwd(), "src/game/17_monsters_and_lod.js"), "utf8");
  check("P1 swept dual-blade midpoint + 1024 epoch dedupe", s18.includes("_waveHitEpoch = new Uint16Array(1024)") && s18.includes("hitByLeftBlade"));
  check("P2 monster poise & directional hit-react wired", s17.includes("maxPoise: 180") && s17.includes("hitReactTimer") && s18.includes("poiseBroken"));
  check("P2 dodge i-frames & isPlayerInvulnerable exported", s04.includes("DASH_IFRAME_DURATION = 0.18") && s04.includes("isPlayerInvulnerable:"));
  const sTrail = fs.readFileSync(path.join(process.cwd(), "src/shaders/world/sword_trail.wgsl"), "utf8");
  check("VFX spawnSlashArc not gated behind trailEnabled === false", !s18.includes("trailEnabled === false) {"));
  check("VFX sword_trail.wgsl uses NaN-safe pow(max(", sTrail.includes("pow(max(1e-5, uT)"));
  const sHtml = fs.readFileSync(path.join(process.cwd(), "src/app/index.template.html"), "utf8");
  check("P3 monster attack state machine & damagePlayer dispatch", s17.includes("atkState") && s17.includes("atkTimer") && s17.includes("window.damagePlayer("));
  check("P3 player damagePlayer, i-frame & perfectDodgeFlash wired", s04.includes("window.damagePlayer = damagePlayer") && s04.includes("isPlayerInvulnerable()") && s04.includes("perfectDodgeFlash"));
  check("P3 detached outer slash arc disabled, legacy ribbon disabled (pure v6 crescent mode) & dodge sparks wired", s18.includes("OUTER_SLASH_ARC_ENABLED = false") && s18.includes("INNER_BLADE_TRAIL_ENABLED = false") && s18.includes("spawnPerfectDodgeSparks"));
  check("P3 audio playPerfectDodge & playPlayerHurt wired", s20.includes("function playPerfectDodge()") && s20.includes("function playPlayerHurt()"));
  check("P3 matte player HP HUD present", sHtml.includes("id=\"player-hp-hud\"") && sHtml.includes("id=\"player-hp-fill\""));

  // === v6 Clean Fusion Dark Purple Slash 1:1 Integration Assertions ===
  const sSlash = fs.readFileSync(path.join(process.cwd(), "src/shaders/world/slash_crescent.wgsl"), "utf8");
  const sCombat = fs.readFileSync(path.join(process.cwd(), "src/shaders/world/combat_vfx.wgsl"), "utf8");
  const sPost = fs.readFileSync(path.join(process.cwd(), "src/engine/06c_hdr_postprocess.js"), "utf8");
  const sPreview = fs.readFileSync(path.join(process.cwd(), "slash_preview.html"), "utf8");

  check("v6 slash_crescent.wgsl alpha-lock guards & zero fracture lines",
    sSlash.includes("inArc * inBand") &&
    /rFinLip\s*=\s*silkyRibbon\([^;]*\*\s*rOuterMain/.test(sSlash) &&
    sSlash.includes("* 0.72") &&
    sSlash.indexOf("* 0.72") < sSlash.indexOf("inkTopA = max(inkTopA,") &&
    !sSlash.includes("isFracture") &&
    !sSlash.includes("lineDistT"));
  check("v6 slash_crescent.wgsl HDR c2/c3 synced with slash_preview.html",
    sSlash.includes("vec3<f32>(1.18,  0.76,  1.72)") &&
    sPreview.includes("vec3<f32>(1.18,  0.76,  1.72)") &&
    sSlash.includes("vec3<f32>(2.35, 2.12, 3.25)") &&
    sPreview.includes("vec3<f32>(2.35, 2.12, 3.25)") &&
    sSlash.includes("let groundFade ="));
  check("v6 combat_vfx.wgsl kind 6 shockwave removes warm cream hardcode",
    !sCombat.includes("vec3<f32>(1.0, 0.93, 0.80)") &&
    sCombat.includes("vec3<f32>(0.92, 0.86, 1.00)"));

  const dispStart = s18.indexOf("function dispatchMoveHit(");
  const dispEnd = s18.indexOf("function emitCatmullRomRibbon(", dispStart);
  const dispBody = (dispStart >= 0 && dispEnd > dispStart) ? s18.slice(dispStart, dispEnd) : "";
  const dispCrescentCalls = (dispBody.match(/spawnCrescentSlash\s*\(/g) || []).length;
  const specStart = s18.indexOf("const SLASH_PLANE_SPECS = Object.freeze(");
  const specEnd = s18.indexOf("\n    });", specStart);
  const specBlock = (specStart >= 0 && specEnd > specStart) ? s18.slice(specStart, specEnd) : "";
  const hasAll12Specs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].every((st) => new RegExp(`\\b${st}\\s*:\\s*Object\\.freeze\\(`).test(specBlock));

  check("v6 18_combat_vfx.js SLASH_PLANE_SPECS covers stages 1..12", hasAll12Specs);
  check("v6 18_combat_vfx.js zero spawnCrescentSlash calls in dispatchMoveHit",
    dispStart >= 0 && dispEnd > dispStart && dispCrescentCalls === 0, `count=${dispCrescentCalls}`);
  check("v6 18_combat_vfx.js windupEnd slashFiredMask, tuning hook, violet palette & 1.04 under-wash",
    s18.includes("slashFiredMask") &&
    s18.includes("moveDef.windupEnd") &&
    s18.includes("window.__SLASH_VFX_TUNING__") &&
    s18.includes("PAL_DARK_VIOLET") &&
    s18.includes("PAL_VIOLET_MAIN") &&
    /\b(?:c\.widthMul|effWidth)\s*\*\s*1\.04\b/.test(s18) &&
    s18.includes("const trailEnabled = INNER_BLADE_TRAIL_ENABLED &&"));
  check("v6 06c_hdr_postprocess.js preserves BLOOM_STRENGTH=0.28 & BLOOM_THRESHOLD=0.88",
    sPost.includes("const BLOOM_STRENGTH = 0.28;") &&
    sPost.includes("const BLOOM_THRESHOLD = 0.88;"));
  check("v6 slash_preview.html post-process matches game topology & tone map (no bind-group RW hazard)",
    sPreview.includes("mix(soft, aces, 0.65)") &&
    sPreview.includes("bloom: 0.28") &&
    sPreview.includes("const bloomThresh = 0.88;") &&
    sPreview.includes("w >> 2") &&
    sPreview.includes("postSingleBGL") &&
    sPreview.includes("postCompBGL") &&
    !/bgExtract\s*=\s*device\.createBindGroup\([\s\S]{0,220}bloomAView/.test(sPreview) &&
    !sPreview.includes('mode === "fracture"') &&
    !sPreview.includes("pow(clamp(aces"));
}

// === Headless Animation Graph + Active PD-Torque Physics Rig Verification ===
{
  const vmMod = await import("node:vm");
  const mathSrc = fs.readFileSync(path.join(process.cwd(), "src/engine/00e_anim_math.js"), "utf8");
  const kfSrc = fs.readFileSync(path.join(process.cwd(), "src/engine/00f_keyframe_clips.js"), "utf8");
  const agSrc = fs.readFileSync(path.join(process.cwd(), "src/engine/00g_anim_graph_physics.js"), "utf8");
  const sandbox = {
    Math, Number, Object, Array, Float32Array, Uint8Array, Int8Array, console,
    window: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vmMod.runInNewContext(mathSrc + "\n" + kfSrc + "\n" + agSrc, sandbox, { filename: "headless_engine_bundle.js" });

  check("Headless engine exports createCombatPhysicsRig & createHeadlessAnimGraph",
    typeof sandbox.createCombatPhysicsRig === "function" && typeof sandbox.createHeadlessAnimGraph === "function");

  const graph = sandbox.createHeadlessAnimGraph({
    attackMoves: sandbox.ATTACK_MOVES,
    evalClip: (stage, u, out) => sandbox.evalKeyframeClip(sandbox.DEFAULT_GREATSWORD_CLIPS[stage], u, out),
    physicsEnabled: true,
    physicsStrength: 1.0,
  });

  const seq = [
    { state: "IDLE", dur: 0.12 },
    { stage: 1, startU: 0.0, endU: 0.78, autoImpactOnHit: true },
    { stage: 2, startU: sandbox.ATTACK_MOVES[2].chainStartT, endU: 0.78, autoImpactOnHit: true },
    { stage: 3, startU: sandbox.ATTACK_MOVES[3].chainStartT, endU: 0.76, autoImpactOnHit: true },
    { stage: 11, startU: sandbox.ATTACK_MOVES[11].chainStartT, endU: 0.90, autoImpactOnHit: true },
    { state: "DASH", dur: 0.18 },
    { state: "IDLE", dur: 0.30 },
  ];

  const sim1x = graph.simulateSequence(seq, { timeScale: 1.0, dt: 1 / 60 });
  const simSlow = graph.simulateSequence(seq, { timeScale: 0.25, dt: 1 / 60 });

  check("Headless AnimGraph 1.0x simulation: 0 NaNs & expected hit notifies",
    sim1x.nanCount === 0 && sim1x.hitEvents >= 5 && sim1x.finalState === "IDLE",
    `frames=${sim1x.totalFrames}, hits=${sim1x.hitEvents}, maxBladeLagR=${sim1x.maxBladeLagR.toFixed(3)}, maxBladeLagL=${sim1x.maxBladeLagL.toFixed(3)}, finalOff=${sim1x.finalOffsetMag.toFixed(3)}`);

  check("Headless AnimGraph 0.25x slow-mo simulation: 0 NaNs & whip parity",
    simSlow.nanCount === 0 && simSlow.hitEvents === sim1x.hitEvents && simSlow.maxBladeLagR > 0.03 && simSlow.maxBladeLagL > 0.03,
    `frames=${simSlow.totalFrames}, hits=${simSlow.hitEvents}, maxBladeLagR=${simSlow.maxBladeLagR.toFixed(3)}, maxBladeLagL=${simSlow.maxBladeLagL.toFixed(3)}`);

  check("Physics rig whip lag bounded within keyframe fidelity clamp (<= 0.37 rad) & settles cleanly",
    sim1x.maxBladeLagR > 0.03 && sim1x.maxBladeLagR <= 0.37 && sim1x.finalOffsetMag < 0.06,
    `maxBladeLagR=${sim1x.maxBladeLagR.toFixed(3)}, finalOff=${sim1x.finalOffsetMag.toFixed(3)}`);

  // Dual-blade impact impulse test
  const physOnly = sandbox.createCombatPhysicsRig({ enabled: true });
  const testPose = {
    hipRx: 0, hipRy: 0, hipRz: 0, chRx: 0, chRy: 0, chRz: 0, hdRx: 0, hdRy: 0,
    aRRx: 0, aRRy: 0, aRRz: 0, eRRx: 0, hRRx: 0, hRRz: 0, swordPitch: 1.4, swordRoll: 0,
    aLRx: 0, aLRy: 0, aLRz: 0, eLRx: 0, hLRx: 0, hLRz: 0, swordPitchL: 1.35, swordRollL: 0,
  };
  physOnly.reset(testPose);
  physOnly.applyImpactImpulse(1.1, true, 1);
  physOnly.step(testPose, 1 / 60, 2, 0, true);
  const tImp = physOnly.getTelemetry({});
  check("Dual-blade impact recoil perturbs both R & L blades",
    tImp.bladeLagR < -0.02 && tImp.bladeLagL < -0.02,
    `bladeLagR=${tImp.bladeLagR.toFixed(4)}, bladeLagL=${tImp.bladeLagL.toFixed(4)}`);

  check("Built HTML bundles 00g_anim_graph_physics, setCombatPhysics & phys-toggle-btn",
    html.includes("createHeadlessAnimGraph") && html.includes("createCombatPhysicsRig") && html.includes("setCombatPhysics") && html.includes("phys-toggle-btn"));
}

console.log(`\nTOTAL FAILURES: ${fail}`);
process.exit(fail > 0 ? 1 : 0);
