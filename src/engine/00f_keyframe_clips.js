// ================= engine/00f_keyframe_clips.js =================
// ================= ENGINE 00F: DUAL SWORDS V4 — TRUE ASYMMETRIC 8-HIT SPINE + 4 ARTS/BRANCHES (12 MOVES) =================
// Independent Left/Right blade channels (swordPitchL, swordRollL) ensure Elucidator (R) and Dark Repulser (L)
// NEVER move in parallel unison like a Two-Handed Sword. Every move has a distinct dual-blade silhouette!
(function () {
  "use strict";

  const STORAGE_KEY = "toram_v2_pose_clips_dual_swords_v4_asym";
  const POSE_CHANNELS = [
    "hipY", "hipRx", "hipRy", "chRx", "chRy",
    "aRRx", "aRRy", "aRRz", "eRRx", "swordPitch", "swordRoll",
    "aLRx", "aLRy", "aLRz", "eLRx", "swordPitchL", "swordRollL",
    "lLRx", "lLRz", "lRRx", "lRRz", "kLRx", "kRRx",
    "hipX", "hipZ", "spin", "flip", "leapY",
  ];

  const ATTACK_MOVES = Object.freeze({
    1: Object.freeze({
      stage: 1, id: "ds_kesa_solo_guard", name: "R-Kesa Solo + L-Guard", shortLabel: "1/8", category: "light", keyHint: "LMB",
      dur: 0.66, windupEnd: 0.24, strikeEnd: 0.46, followEnd: 0.62, cancelMoveU: 0.66,
      cancelDashU: 0.42, cancelArtU: 0.44,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.0, chainFrom: Object.freeze([]), nextLightStage: 2,
      stepStart: 0.14, stepEnd: 0.44, stepDist: 0.56,
      ikMode: "grounded_step", pivotIsR: true, stepFootStart: 0.14, stepFootEnd: 0.46, allowGroundBladeKiss: false,
      trailStartU: 0.16, trailEndU: 0.64, trailColor: Object.freeze([0.84, 0.90, 0.98]), trailWidthScale: 0.96,
      camFovOffset: 1.4, camDistOffset: -0.04, camShake: 0.0, heavyImpact: false,
      hits: Object.freeze([
        Object.freeze({ u: 0.35, dmgMin: 22, dmgSpan: 7, range: 1.95, minDot: 0.10, knock: 2.6, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.032, shake: 0.0, vfxKind: "slash", dustCount: 3, sfxProfile: "light_1" }),
      ]),
    }),
    2: Object.freeze({
      stage: 2, id: "ds_left_backhand_horizon", name: "L-Backhand Horizon", shortLabel: "2/8", category: "light", keyHint: "LMB",
      dur: 0.72, windupEnd: 0.22, strikeEnd: 0.52, followEnd: 0.66, cancelMoveU: 0.70,
      cancelDashU: 0.46, cancelArtU: 0.48,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.200, chainFrom: Object.freeze([1]), nextLightStage: 3,
      stepStart: 0.16, stepEnd: 0.50, stepDist: 0.62,
      ikMode: "grounded_step", pivotIsR: false, stepFootStart: 0.16, stepFootEnd: 0.52, allowGroundBladeKiss: false,
      trailStartU: 0.18, trailEndU: 0.66, trailColor: Object.freeze([0.24, 0.92, 0.90]), trailWidthScale: 1.04,
      camFovOffset: 1.8, camDistOffset: -0.06, camShake: 0.0, heavyImpact: false,
      hits: Object.freeze([
        Object.freeze({ u: 0.38, dmgMin: 24, dmgSpan: 7, range: 2.00, minDot: 0.05, knock: 2.4, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.030, shake: 0.0, vfxKind: "slash", dustCount: 4, sfxProfile: "light_2" }),
      ]),
    }),
    3: Object.freeze({
      stage: 3, id: "ds_opposite_scissor_shear", name: "Opposite Scissor Shear", shortLabel: "3/8", category: "light", keyHint: "LMB",
      dur: 0.76, windupEnd: 0.22, strikeEnd: 0.54, followEnd: 0.66, cancelMoveU: 0.72,
      cancelDashU: 0.48, cancelArtU: 0.50,
      delayBranchStage: 11, delayWindowStartU: 0.66, delayWindowEndU: 0.90,
      chainStartT: 0.200, chainFrom: Object.freeze([2]), nextLightStage: 4,
      stepStart: 0.16, stepEnd: 0.52, stepDist: 0.68,
      ikMode: "grounded_step", pivotIsR: true, stepFootStart: 0.16, stepFootEnd: 0.54, allowGroundBladeKiss: false,
      trailStartU: 0.18, trailEndU: 0.68, trailColor: Object.freeze([0.34, 0.92, 0.96]), trailWidthScale: 1.10,
      camFovOffset: 2.2, camDistOffset: 0.02, camShake: 0.0, heavyImpact: false,
      hits: Object.freeze([
        Object.freeze({ u: 0.34, dmgMin: 22, dmgSpan: 6, range: 2.05, minDot: 0.05, knock: 2.0, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.024, shake: 0.0, vfxKind: "slash", dustCount: 3, sfxProfile: "light_1" }),
        Object.freeze({ u: 0.48, dmgMin: 28, dmgSpan: 8, range: 2.10, minDot: 0.05, knock: 2.6, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.036, shake: 0.0, vfxKind: "slash", dustCount: 5, sfxProfile: "light_2" }),
      ]),
    }),
    4: Object.freeze({
      stage: 4, id: "ds_hammer_and_wing", name: "Hammer & Wing", shortLabel: "4/8", category: "light", keyHint: "LMB",
      dur: 0.88, windupEnd: 0.26, strikeEnd: 0.58, followEnd: 0.68, cancelMoveU: 0.74,
      cancelDashU: 0.52, cancelArtU: 0.54,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.200, chainFrom: Object.freeze([3]), nextLightStage: 5,
      stepStart: 0.18, stepEnd: 0.54, stepDist: 0.74,
      ikMode: "grounded_step", pivotIsR: false, stepFootStart: 0.18, stepFootEnd: 0.58, allowGroundBladeKiss: false,
      trailStartU: 0.20, trailEndU: 0.70, trailColor: Object.freeze([0.28, 0.94, 0.94]), trailWidthScale: 1.12,
      camFovOffset: 2.4, camDistOffset: -0.06, camShake: 0.0, heavyImpact: false,
      hits: Object.freeze([
        Object.freeze({ u: 0.40, dmgMin: 28, dmgSpan: 8, range: 2.05, minDot: 0.15, knock: 2.4, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.032, shake: 0.0, vfxKind: "slash", dustCount: 4, sfxProfile: "light_2" }),
        Object.freeze({ u: 0.52, dmgMin: 32, dmgSpan: 9, range: 2.10, minDot: 0.00, knock: 3.0, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.044, shake: 0.0, vfxKind: "spin", dustCount: 6, sfxProfile: "spin" }),
      ]),
    }),
    5: Object.freeze({
      stage: 5, id: "ds_dual_plane_halo", name: "Dual-Plane 360 Halo", shortLabel: "5/8", category: "light", keyHint: "LMB",
      dur: 0.64, windupEnd: 0.20, strikeEnd: 0.60, followEnd: 0.68, cancelMoveU: 0.74,
      cancelDashU: 0.56, cancelArtU: 0.58,
      delayBranchStage: 12, delayWindowStartU: 0.68, delayWindowEndU: 0.92,
      chainStartT: 0.200, chainFrom: Object.freeze([4]), nextLightStage: 6,
      stepStart: 0.14, stepEnd: 0.58, stepDist: 0.86,
      ikMode: "spin_root", pivotIsR: true, stepFootStart: 0.14, stepFootEnd: 0.60, allowGroundBladeKiss: false,
      trailStartU: 0.16, trailEndU: 0.74, trailColor: Object.freeze([0.20, 0.94, 0.92]), trailWidthScale: 1.18,
      camFovOffset: 2.8, camDistOffset: 0.16, camShake: 0.0, heavyImpact: false,
      hits: Object.freeze([
        Object.freeze({ u: 0.34, dmgMin: 24, dmgSpan: 7, range: 2.15, minDot: -1.0, knock: 2.6, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.026, shake: 0.0, vfxKind: "whirlwind", dustCount: 5, sfxProfile: "whirlwind_0" }),
        Object.freeze({ u: 0.54, dmgMin: 34, dmgSpan: 9, range: 2.20, minDot: -1.0, knock: 3.2, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.044, shake: 0.0, vfxKind: "spin", dustCount: 7, sfxProfile: "spin" }),
      ]),
    }),
    6: Object.freeze({
      stage: 6, id: "ds_sinawali_alt_8", name: "Sinawali Alternating 8", shortLabel: "6/8", category: "light", keyHint: "LMB",
      dur: 0.70, windupEnd: 0.20, strikeEnd: 0.58, followEnd: 0.68, cancelMoveU: 0.74,
      cancelDashU: 0.52, cancelArtU: 0.54,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.200, chainFrom: Object.freeze([5]), nextLightStage: 7,
      stepStart: 0.14, stepEnd: 0.54, stepDist: 0.78,
      ikMode: "grounded_step", pivotIsR: false, stepFootStart: 0.14, stepFootEnd: 0.58, allowGroundBladeKiss: false,
      trailStartU: 0.16, trailEndU: 0.72, trailColor: Object.freeze([0.32, 0.90, 0.98]), trailWidthScale: 1.14,
      camFovOffset: 2.4, camDistOffset: 0.06, camShake: 0.0, heavyImpact: false,
      hits: Object.freeze([
        Object.freeze({ u: 0.34, dmgMin: 24, dmgSpan: 7, range: 2.05, minDot: 0.05, knock: 2.2, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.026, shake: 0.0, vfxKind: "slash", dustCount: 4, sfxProfile: "light_1" }),
        Object.freeze({ u: 0.52, dmgMin: 32, dmgSpan: 9, range: 2.10, minDot: 0.05, knock: 2.8, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.038, shake: 0.0, vfxKind: "slash", dustCount: 5, sfxProfile: "light_2" }),
      ]),
    }),
    7: Object.freeze({
      stage: 7, id: "ds_split_skewer_lunge", name: "Split Skewer Lunge", shortLabel: "7/8", category: "light", keyHint: "LMB",
      dur: 0.59, windupEnd: 0.22, strikeEnd: 0.56, followEnd: 0.70, cancelMoveU: 0.76,
      cancelDashU: 0.52, cancelArtU: 0.54,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.200, chainFrom: Object.freeze([6]), nextLightStage: 8,
      stepStart: 0.14, stepEnd: 0.52, stepDist: 1.12,
      ikMode: "grounded_step", pivotIsR: true, stepFootStart: 0.14, stepFootEnd: 0.56, allowGroundBladeKiss: false,
      trailStartU: 0.18, trailEndU: 0.74, trailColor: Object.freeze([0.42, 0.94, 0.92]), trailWidthScale: 1.18,
      camFovOffset: 3.0, camDistOffset: -0.10, camShake: 0.0, heavyImpact: false,
      hits: Object.freeze([
        Object.freeze({ u: 0.40, dmgMin: 34, dmgSpan: 9, range: 2.25, minDot: 0.35, knock: 3.0, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.042, shake: 0.0, vfxKind: "thrust", dustCount: 6, sfxProfile: "thrust" }),
      ]),
    }),
    8: Object.freeze({
      stage: 8, id: "ds_grand_outward_scissors", name: "Grand Outward X-Scissors", shortLabel: "8/8", category: "light", keyHint: "LMB",
      dur: 0.52, windupEnd: 0.22, strikeEnd: 0.66, followEnd: 0.78, cancelMoveU: 0.82,
      cancelDashU: 0.64, cancelArtU: 0.66,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.200, chainFrom: Object.freeze([7]), nextLightStage: 1,
      stepStart: 0.16, stepEnd: 0.64, stepDist: 1.18,
      ikMode: "spin_root", pivotIsR: false, stepFootStart: 0.16, stepFootEnd: 0.66, allowGroundBladeKiss: false,
      trailStartU: 0.18, trailEndU: 0.80, trailColor: Object.freeze([0.92, 0.74, 0.38]), trailWidthScale: 1.28,
      camFovOffset: 3.8, camDistOffset: 0.28, camShake: 0.0, heavyImpact: true,
      hits: Object.freeze([
        Object.freeze({ u: 0.38, dmgMin: 28, dmgSpan: 8, range: 2.25, minDot: -1.0, knock: 3.2, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.032, shake: 0.0, vfxKind: "whirlwind", dustCount: 6, sfxProfile: "whirlwind_1" }),
        Object.freeze({ u: 0.60, dmgMin: 62, dmgSpan: 16, range: 2.40, minDot: -1.0, knock: 10.8, launchVy: 2.2, bossLaunchVy: 0.0, hitstop: 0.088, shake: 0.0, vfxKind: "whirlwind_fin", dustCount: 12, sfxProfile: "whirlwind_2" }),
      ]),
    }),
    9: Object.freeze({
      stage: 9, id: "ds_starburst_stream", name: "Starburst Stream", shortLabel: "ART", category: "art", keyHint: "RMB",
      dur: 1.10, windupEnd: 0.14, strikeEnd: 0.76, followEnd: 0.86, cancelMoveU: 0.88,
      cancelDashU: 0.74, cancelArtU: 0.86,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.0, chainFrom: Object.freeze([]), nextLightStage: 2,
      stepStart: 0.12, stepEnd: 0.74, stepDist: 1.55,
      ikMode: "spin_root", pivotIsR: true, stepFootStart: 0.12, stepFootEnd: 0.76, allowGroundBladeKiss: false,
      trailStartU: 0.12, trailEndU: 0.84, trailColor: Object.freeze([0.16, 0.92, 0.90]), trailWidthScale: 1.24,
      camFovOffset: 3.8, camDistOffset: 0.28, camShake: 0.0, heavyImpact: true,
      hits: Object.freeze([
        Object.freeze({ u: 0.20, dmgMin: 22, dmgSpan: 6, range: 2.15, minDot: -1.0, knock: 2.0, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.022, shake: 0.0, vfxKind: "slash", dustCount: 4, sfxProfile: "light_1" }),
        Object.freeze({ u: 0.36, dmgMin: 24, dmgSpan: 7, range: 2.20, minDot: -1.0, knock: 2.4, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.024, shake: 0.0, vfxKind: "whirlwind", dustCount: 5, sfxProfile: "whirlwind_0" }),
        Object.freeze({ u: 0.54, dmgMin: 28, dmgSpan: 8, range: 2.25, minDot: -1.0, knock: 3.2, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.028, shake: 0.0, vfxKind: "whirlwind", dustCount: 6, sfxProfile: "whirlwind_1" }),
        Object.freeze({ u: 0.72, dmgMin: 56, dmgSpan: 15, range: 2.40, minDot: -1.0, knock: 10.6, launchVy: 2.4, bossLaunchVy: 0.0, hitstop: 0.084, shake: 0.0, vfxKind: "whirlwind_fin", dustCount: 12, sfxProfile: "whirlwind_2" }),
      ]),
    }),
    10: Object.freeze({
      stage: 10, id: "ds_eclipse_dive", name: "Eclipse Dive", shortLabel: "AIR/Q", category: "art", keyHint: "Q",
      dur: 0.87, windupEnd: 0.42, strikeEnd: 0.60, followEnd: 0.78, cancelMoveU: 0.82,
      cancelDashU: 0.64, cancelArtU: 0.78,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.0, chainFrom: Object.freeze([]), nextLightStage: 1,
      stepStart: 0.14, stepEnd: 0.56, stepDist: 1.95,
      ikMode: "airborne_free", pivotIsR: true, stepFootStart: 0.50, stepFootEnd: 0.64, allowGroundBladeKiss: true,
      trailStartU: 0.16, trailEndU: 0.72, trailColor: Object.freeze([0.96, 0.58, 0.24]), trailWidthScale: 1.26,
      camFovOffset: 4.0, camDistOffset: 0.30, camShake: 0.0, heavyImpact: true,
      hits: Object.freeze([
        Object.freeze({ u: 0.54, dmgMin: 68, dmgSpan: 18, range: 2.45, minDot: -1.0, knock: 11.2, launchVy: 4.4, bossLaunchVy: 2.0, hitstop: 0.092, shake: 0.0, vfxKind: "lions_claw", dustCount: 14, sfxProfile: "lions_claw" }),
      ]),
    }),
    11: Object.freeze({
      stage: 11, id: "ds_rising_twin_fang", name: "Rising Twin-Fang", shortLabel: "DLY-A", category: "light", keyHint: "PAUSE",
      dur: 0.59, windupEnd: 0.22, strikeEnd: 0.54, followEnd: 0.70, cancelMoveU: 0.74,
      cancelDashU: 0.48, cancelArtU: 0.52,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.200, chainFrom: Object.freeze([3]), nextLightStage: 10,
      stepStart: 0.16, stepEnd: 0.48, stepDist: 0.55,
      ikMode: "grounded_step", pivotIsR: false, stepFootStart: 0.16, stepFootEnd: 0.54, allowGroundBladeKiss: false,
      trailStartU: 0.18, trailEndU: 0.68, trailColor: Object.freeze([0.38, 0.96, 0.88]), trailWidthScale: 1.12,
      camFovOffset: 2.4, camDistOffset: 0.06, camShake: 0.0, heavyImpact: false,
      hits: Object.freeze([
        Object.freeze({ u: 0.32, dmgMin: 24, dmgSpan: 6, range: 2.00, minDot: 0.10, knock: 1.8, launchVy: 2.6, bossLaunchVy: 0.0, hitstop: 0.028, shake: 0.0, vfxKind: "slash", dustCount: 4, sfxProfile: "light_1" }),
        Object.freeze({ u: 0.48, dmgMin: 38, dmgSpan: 10, range: 2.05, minDot: 0.10, knock: 2.2, launchVy: 4.8, bossLaunchVy: 1.4, hitstop: 0.072, shake: 0.0, vfxKind: "slash", dustCount: 8, sfxProfile: "light_2" }),
      ]),
    }),
    12: Object.freeze({
      stage: 12, id: "ds_klum_flurry_breaker", name: "Klum Tri Pop Breaker", shortLabel: "DLY-B", category: "light", keyHint: "PAUSE",
      dur: 0.94, windupEnd: 0.20, strikeEnd: 0.64, followEnd: 0.78, cancelMoveU: 0.82,
      cancelDashU: 0.60, cancelArtU: 0.62,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.200, chainFrom: Object.freeze([5]), nextLightStage: 1,
      stepStart: 0.14, stepEnd: 0.60, stepDist: 1.08,
      ikMode: "grounded_step", pivotIsR: true, stepFootStart: 0.14, stepFootEnd: 0.64, allowGroundBladeKiss: false,
      trailStartU: 0.16, trailEndU: 0.76, trailColor: Object.freeze([0.88, 0.74, 0.44]), trailWidthScale: 1.20,
      camFovOffset: 3.4, camDistOffset: -0.14, camShake: 0.0, heavyImpact: true,
      hits: Object.freeze([
        Object.freeze({ u: 0.28, dmgMin: 20, dmgSpan: 5, range: 2.05, minDot: 0.10, knock: 1.4, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.022, shake: 0.0, vfxKind: "slash", dustCount: 3, sfxProfile: "light_1" }),
        Object.freeze({ u: 0.42, dmgMin: 24, dmgSpan: 6, range: 2.15, minDot: 0.10, knock: 1.6, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.024, shake: 0.0, vfxKind: "slash", dustCount: 4, sfxProfile: "light_2" }),
        Object.freeze({ u: 0.60, dmgMin: 62, dmgSpan: 16, range: 2.35, minDot: 0.35, knock: 10.8, launchVy: 0.0, bossLaunchVy: 0.0, hitstop: 0.088, shake: 0.0, vfxKind: "thrust", dustCount: 11, sfxProfile: "thrust" }),
      ]),
    }),
    13: Object.freeze({
      stage: 13, id: "art_inferno_fireball", name: "Inferno Fireball", shortLabel: "ART-F", category: "art", keyHint: "X",
      dur: 1.56, windupEnd: 0.58, strikeEnd: 0.72, followEnd: 0.86, cancelMoveU: 0.90,
      cancelDashU: 0.72, cancelArtU: 0.78,
      delayBranchStage: 0, delayWindowStartU: 0.0, delayWindowEndU: 0.0,
      chainStartT: 0.0, chainFrom: Object.freeze([]), nextLightStage: 1,
      stepStart: 0.56, stepEnd: 0.68, stepDist: 0.56,
      ikMode: "grounded_step", pivotIsR: true, stepFootStart: 0.56, stepFootEnd: 0.70, allowGroundBladeKiss: false,
      trailStartU: 0.56, trailEndU: 0.74, trailColor: Object.freeze([1.00, 0.455, 0.149]), trailWidthScale: 1.15,
      camFovOffset: 3.6, camDistOffset: 0.22, camShake: 0.10, heavyImpact: true,
      hits: Object.freeze([
        Object.freeze({ u: 0.62, dmgMin: 68, dmgSpan: 18, range: 2.6, minDot: 0.25, knock: 8.5, launchVy: 3.2, bossLaunchVy: 0.6, hitstop: 0.045, shake: 0.12, vfxKind: "fireball", dustCount: 10, sfxProfile: "lions_claw" }),
      ]),
    }),
  });

  // Neutral Dual-Wield Guard: R forward-low threatening centerline, L chambered high-rear behind left shoulder!
  const STANCE_DUAL = Object.freeze({
    hipY: -0.062, hipRx: 0.090, hipRy: -0.180, chRx: 0.100, chRy: -0.220,
    aRRx: -0.920, aRRy: 0.240, aRRz: 0.280, eRRx: -0.920, swordPitch: 1.620, swordRoll: 0.300,
    aLRx: -0.380, aLRy: -0.560, aLRz: -0.680, eLRx: -1.180, swordPitchL: 1.240, swordRollL: -0.820,
    lLRx: -0.420, lLRz: 0.190, lRRx: 0.200, lRRz: -0.190, kLRx: 0.560, kRRx: 0.460,
    hipX: 0.0, hipZ: 0.0, spin: 0.0, flip: 0.0, leapY: 0.0,
  });

  // Asymmetric 0.000-delta handoff guards (one blade forward/active, the other chambered opposite/tiered!)
  const H_1_TO_2 = {
    hipY: -0.112, hipRx: 0.140, hipRy: 0.620, chRx: 0.160, chRy: 0.780,
    aRRx: -0.880, aRRy: 0.860, aRRz: 0.320, eRRx: -0.420, swordPitch: 1.720, swordRoll: 0.940,
    aLRx: -0.340, aLRy: -0.780, aLRz: -0.860, eLRx: -1.240, swordPitchL: 1.180, swordRollL: -1.040,
    lLRx: -0.660, lLRz: 0.200, lRRx: 0.380, lRRz: -0.200, kLRx: 0.840, kRRx: 0.700,
    hipX: 0.0, hipZ: 0.0, spin: 0.0, flip: 0.0, leapY: 0.0,
  };
  const H_2_TO_3 = {
    hipY: -0.104, hipRx: 0.120, hipRy: -0.640, chRx: 0.140, chRy: -0.800,
    aRRx: -1.560, aRRy: -0.720, aRRz: 0.440, eRRx: -0.640, swordPitch: 1.480, swordRoll: 0.880,
    aLRx: -0.960, aLRy: 0.840, aLRz: -0.260, eLRx: -0.260, swordPitchL: 1.760, swordRollL: -0.920,
    lLRx: 0.300, lLRz: 0.220, lRRx: -0.640, lRRz: -0.220, kLRx: 0.680, kRRx: 0.820,
    hipX: 0.0, hipZ: 0.0, spin: 0.0, flip: 0.0, leapY: 0.0,
  };
  const H_3_TO_4 = {
    hipY: -0.114, hipRx: 0.130, hipRy: 0.580, chRx: 0.150, chRy: 0.740,
    aRRx: -1.860, aRRy: 0.340, aRRz: 0.260, eRRx: -0.580, swordPitch: 1.380, swordRoll: 0.240,
    aLRx: -0.740, aLRy: -0.920, aLRz: -0.920, eLRx: -0.280, swordPitchL: 1.740, swordRollL: -1.080,
    lLRx: -0.620, lLRz: 0.210, lRRx: 0.340, lRRz: -0.210, kLRx: 0.800, kRRx: 0.680,
    hipX: 0.0, hipZ: 0.0, spin: 0.0, flip: 0.0, leapY: 0.0,
  };
  const H_4_TO_5 = {
    hipY: -0.126, hipRx: 0.160, hipRy: -0.520, chRx: 0.180, chRy: -0.660,
    aRRx: -0.960, aRRy: -0.660, aRRz: 0.480, eRRx: -0.680, swordPitch: 1.740, swordRoll: 1.120,
    aLRx: -1.960, aLRy: 0.480, aLRz: -0.520, eLRx: -0.660, swordPitchL: 1.340, swordRollL: -0.440,
    lLRx: -0.600, lLRz: 0.220, lRRx: 0.400, lRRz: -0.220, kLRx: 0.880, kRRx: 0.760,
    hipX: 0.0, hipZ: 0.0, spin: 0.0, flip: 0.0, leapY: 0.0,
  };
  const H_5_TO_6 = {
    hipY: -0.118, hipRx: 0.150, hipRy: 0.560, chRx: 0.170, chRy: 0.720,
    aRRx: -0.540, aRRy: -0.820, aRRz: 0.680, eRRx: -1.240, swordPitch: 1.240, swordRoll: 0.820,
    aLRx: -1.160, aLRy: 0.680, aLRz: -0.320, eLRx: -0.280, swordPitchL: 1.720, swordRollL: -0.960,
    lLRx: -0.640, lLRz: 0.220, lRRx: 0.380, lRRz: -0.220, kLRx: 0.840, kRRx: 0.720,
    hipX: 0.0, hipZ: 0.0, spin: 0.0, flip: 0.0, leapY: 0.0,
  };
  const H_6_TO_7 = {
    hipY: -0.110, hipRx: 0.130, hipRy: -0.660, chRx: 0.150, chRy: -0.820,
    aRRx: -0.620, aRRy: -0.220, aRRz: 0.220, eRRx: -1.420, swordPitch: 1.560, swordRoll: 0.080,
    aLRx: -1.180, aLRy: -0.880, aLRz: -0.840, eLRx: -0.320, swordPitchL: 1.740, swordRollL: -1.120,
    lLRx: 0.280, lLRz: 0.220, lRRx: -0.640, lRRz: -0.220, kLRx: 0.700, kRRx: 0.840,
    hipX: 0.0, hipZ: 0.0, spin: 0.0, flip: 0.0, leapY: 0.0,
  };
  const H_7_TO_8 = {
    hipY: -0.130, hipRx: 0.160, hipRy: -0.200, chRx: 0.180, chRy: -0.280,
    aRRx: -0.840, aRRy: -1.240, aRRz: 0.920, eRRx: -0.440, swordPitch: 1.740, swordRoll: 1.160,
    aLRx: -0.840, aLRy: 1.240, aLRz: -0.920, eLRx: -0.440, swordPitchL: 1.740, swordRollL: -1.160,
    lLRx: -0.660, lLRz: 0.230, lRRx: 0.420, lRRz: -0.230, kLRx: 0.920, kRRx: 0.780,
    hipX: 0.0, hipZ: 0.0, spin: 0.0, flip: 0.0, leapY: 0.0,
  };

  function kf(t, patch) {
    return Object.assign({ t }, STANCE_DUAL, patch);
  }

  const DEFAULT_DUAL_SWORDS_CLIPS = {
    // 1/8: R-Kesa Solo + L-Guard — Easy, wide horizontal-diagonal chest-height opener straight across TORSO bullseye!
    1: [
      kf(0.000, {}),
      kf(0.180, { hipY: -0.072, hipRx: 0.020, hipRy: -0.460, chRx: 0.030, chRy: -0.560, aRRx: -1.360, aRRy: -0.580, aRRz: 0.340, eRRx: -0.420, swordPitch: 2.240, swordRoll: -1.450, aLRx: -0.180, aLRy: -0.720, aLRz: -0.820, eLRx: -1.260, swordPitchL: 1.080, swordRollL: -0.960 }),
      kf(0.350, { hipY: -0.096, hipRx: 0.110, hipRy: -0.040, chRx: 0.120, chRy: -0.060, aRRx: -1.240, aRRy: -0.080, aRRz: 0.340, eRRx: -0.060, swordPitch: 2.620, swordRoll: -1.450, aLRx: -0.320, aLRy: -0.920, aLRz: -1.020, eLRx: -1.160, swordPitchL: 1.200, swordRollL: -1.100, leapY: 0.04 }),
      kf(0.620, H_1_TO_2),
      kf(1.000, {}),
    ],
    // 2/8: L-Backhand Horizon — wide horizontal slash forward across target (tip extended outward!)
    2: [
      kf(0.000, {}),
      kf(0.200, H_1_TO_2),
      kf(0.380, { hipY: -0.098, hipRx: 0.130, hipRy: -0.600, chRx: 0.150, chRy: -0.780, aRRx: -0.880, aRRy: -0.860, aRRz: 0.420, eRRx: -0.100, swordPitch: 2.620, swordRoll: -1.450, aLRx: -1.260, aLRy: 1.060, aLRz: -0.680, eLRx: -0.040, swordPitchL: 2.550, swordRollL: -1.060, lLRx: 0.220, lRRx: -0.580, kLRx: 0.660, kRRx: 0.800, leapY: 0.08 }),
      kf(0.660, H_2_TO_3),
      kf(1.000, {}),
    ],
    // 3/8: Opposite Scissor Shear — diagonal high R->L slicing forward-downward through target!
    3: [
      kf(0.000, {}),
      kf(0.200, H_2_TO_3),
      kf(0.340, { hipY: -0.100, hipRx: 0.140, hipRy: 0.220, chRx: 0.160, chRy: 0.280, aRRx: -1.120, aRRy: 0.380, aRRz: 0.560, eRRx: -0.060, swordPitch: 2.680, swordRoll: -1.450, aLRx: -0.880, aLRy: -0.440, aLRz: -0.880, eLRx: -0.060, swordPitchL: 2.620, swordRollL: -1.140, leapY: 0.10 }),
      kf(0.480, { hipY: -0.106, hipRx: 0.140, hipRy: 0.740, chRx: 0.160, chRy: 0.900, aRRx: -1.040, aRRy: 0.960, aRRz: 0.560, eRRx: -0.060, swordPitch: 2.740, swordRoll: -1.450, aLRx: -0.840, aLRy: -1.120, aLRz: -1.060, eLRx: -0.040, swordPitchL: 2.660, swordRollL: -1.120, leapY: 0.06 }),
      kf(0.660, H_3_TO_4),
      kf(1.000, {}),
    ],
    // 4/8: Hammer & Wing — cocked high overhead (0.30) -> full downward vertical slam tip-down (0.40)!
    4: [
      kf(0.000, {}),
      kf(0.200, H_3_TO_4),
      kf(0.300, { hipY: -0.044, hipRx: -0.040, hipRy: -0.160, chRx: -0.050, chRy: -0.200, aRRx: -2.420, aRRy: 0.080, aRRz: 0.120, eRRx: -0.440, swordPitch: 1.320, swordRoll: -0.100, aLRx: -1.040, aLRy: -1.180, aLRz: -1.120, eLRx: -0.140, swordPitchL: 1.720, swordRollL: -1.160 }),
      kf(0.400, { hipY: -0.096, hipRx: 0.180, hipRy: 0.140, chRx: 0.200, chRy: 0.180, aRRx: -1.160, aRRy: 0.140, aRRz: 0.260, eRRx: -0.080, swordPitch: 2.760, swordRoll: -0.100, aLRx: -1.240, aLRy: -1.120, aLRz: -1.360, eLRx: -0.040, swordPitchL: 2.650, swordRollL: -1.140, leapY: 0.16 }),
      kf(0.520, { hipY: -0.132, hipRx: 0.240, hipRy: -0.340, chRx: 0.260, chRy: -0.440, aRRx: -0.820, aRRy: -0.380, aRRz: 0.240, eRRx: -0.640, swordPitch: 2.720, swordRoll: -0.350, aLRx: -1.680, aLRy: 0.260, aLRz: -0.880, eLRx: -0.320, swordPitchL: 2.380, swordRollL: -0.620 }),
      kf(0.680, H_4_TO_5),
      kf(1.000, {}),
    ],
    // 5/8: Dual-Plane 360 Halo — extended flat sweeping orbit (no upright flagpole)!
    5: [
      kf(0.000, {}),
      kf(0.200, H_4_TO_5),
      kf(0.340, { hipY: -0.090, hipRx: 0.140, hipRy: -0.320, chRx: 0.160, chRy: -0.440, aRRx: -1.040, aRRy: -1.060, aRRz: 0.960, eRRx: -0.060, swordPitch: 2.620, swordRoll: -1.450, aLRx: -2.080, aLRy: 0.780, aLRz: -0.880, eLRx: -0.180, swordPitchL: 2.480, swordRollL: -0.620, spin: -2.100, leapY: 0.22 }),
      kf(0.540, { hipY: -0.106, hipRx: 0.170, hipRy: 0.540, chRx: 0.190, chRy: 0.700, aRRx: -0.920, aRRy: -0.860, aRRz: 0.940, eRRx: -0.220, swordPitch: 2.580, swordRoll: -1.450, aLRx: -1.200, aLRy: 1.060, aLRz: -0.680, eLRx: -0.040, swordPitchL: 2.580, swordRollL: -1.060, spin: -6.283185, leapY: 0.10 }),
      kf(0.680, Object.assign({}, H_5_TO_6, { spin: -6.283185 })),
      kf(1.000, { spin: -6.283185 }),
    ],
    // 6/8: Sinawali Alternating 8 — clean cross-body downward cuts tip-forward!
    6: [
      kf(0.000, {}),
      kf(0.200, H_5_TO_6),
      kf(0.340, { hipY: -0.086, hipRx: 0.120, hipRy: 0.520, chRx: 0.140, chRy: 0.660, aRRx: -1.200, aRRy: 0.920, aRRz: 0.580, eRRx: -0.040, swordPitch: 2.640, swordRoll: -1.450, aLRx: -0.540, aLRy: -0.880, aLRz: -1.020, eLRx: -0.960, swordPitchL: 2.380, swordRollL: -0.920 }),
      kf(0.520, { hipY: -0.106, hipRx: 0.150, hipRy: -0.640, chRx: 0.170, chRy: -0.800, aRRx: -0.880, aRRy: -0.840, aRRz: 0.640, eRRx: -0.120, swordPitch: 2.660, swordRoll: -1.450, aLRx: -1.260, aLRy: -1.080, aLRz: -0.740, eLRx: -0.040, swordPitchL: 2.660, swordRollL: -1.120 }),
      kf(0.680, H_6_TO_7),
      kf(1.000, {}),
    ],
    // 7/8: Split Skewer Lunge — razor-straight forward lunge thrust (horizontal level blade)!
    7: [
      kf(0.000, {}),
      kf(0.200, H_6_TO_7),
      kf(0.400, { hipY: -0.114, hipRx: 0.220, hipRy: 0.320, chRx: 0.240, chRy: 0.420, aRRx: -1.580, aRRy: 0.080, aRRz: 0.240, eRRx: -0.040, swordPitch: 2.980, swordRoll: 0.000, aLRx: -1.100, aLRy: -1.460, aLRz: -1.340, eLRx: -0.040, swordPitchL: 2.660, swordRollL: -1.180, lLRx: -0.760, lRRx: 0.480, kLRx: 0.880, kRRx: 0.560, leapY: 0.18 }),
      kf(0.700, H_7_TO_8),
      kf(1.000, {}),
    ],
    // 8/8: Grand Outward X-Scissors — wide extended sweeping arcs!
    8: [
      kf(0.000, {}),
      kf(0.200, H_7_TO_8),
      kf(0.380, { hipY: -0.094, hipRx: 0.160, hipRy: -0.220, chRx: 0.180, chRy: -0.280, aRRx: -1.160, aRRy: -0.920, aRRz: 0.620, eRRx: -0.040, swordPitch: 2.660, swordRoll: -1.450, aLRx: -1.200, aLRy: 0.960, aLRz: -0.680, eLRx: -0.040, swordPitchL: 2.660, swordRollL: -1.260, spin: -2.450, leapY: 0.22 }),
      kf(0.600, { hipY: -0.112, hipRx: 0.180, hipRy: 0.000, chRx: 0.200, chRy: 0.000, aRRx: -1.240, aRRy: 0.420, aRRz: 0.360, eRRx: -0.040, swordPitch: 2.660, swordRoll: -1.450, aLRx: -1.240, aLRy: -0.440, aLRz: -0.380, eLRx: -0.040, swordPitchL: 2.660, swordRollL: -1.040, spin: -6.283185, leapY: 0.14 }),
      kf(0.780, { hipY: -0.098, hipRx: 0.140, hipRy: 0.180, chRx: 0.160, chRy: 0.240, spin: -6.283185 }),
      kf(1.000, { spin: -6.283185 }),
    ],
    // 9 (ART / RMB): Starburst Stream — 4-hit extended forward-cutting flurry!
    9: [
      kf(0.000, {}),
      kf(0.110, { hipY: -0.136, hipRx: 0.200, hipRy: -0.680, chRx: 0.220, chRy: -0.840, aRRx: -1.040, aRRy: -1.100, aRRz: 0.320, eRRx: -0.180, swordPitch: 2.550, swordRoll: -1.450, aLRx: -0.440, aLRy: -0.880, aLRz: -0.780, eLRx: -1.160, swordPitchL: 1.240, swordRollL: -0.840 }),
      kf(0.200, { hipY: -0.112, hipRx: 0.160, hipRy: 0.540, chRx: 0.180, chRy: 0.680, aRRx: -1.040, aRRy: 0.780, aRRz: 0.340, eRRx: -0.120, swordPitch: 2.740, swordRoll: -1.450, aLRx: -1.540, aLRy: -0.720, aLRz: -0.520, eLRx: -0.340, swordPitchL: 2.520, swordRollL: -0.920, spin: -1.050 }),
      kf(0.360, { hipY: -0.090, hipRx: 0.140, hipRy: -0.620, chRx: 0.160, chRy: -0.760, aRRx: -0.920, aRRy: -0.940, aRRz: 0.880, eRRx: -0.180, swordPitch: 2.660, swordRoll: -1.450, aLRx: -1.260, aLRy: 1.020, aLRz: -0.740, eLRx: -0.040, swordPitchL: 2.660, swordRollL: -1.140, spin: -2.850, leapY: 0.20 }),
      kf(0.540, { hipY: -0.086, hipRx: 0.130, hipRy: 0.560, chRx: 0.150, chRy: 0.700, aRRx: -1.080, aRRy: 0.960, aRRz: 0.720, eRRx: -0.060, swordPitch: 2.720, swordRoll: -1.450, aLRx: -0.920, aLRy: -1.040, aLRz: -1.060, eLRx: -0.040, swordPitchL: 2.660, swordRollL: -1.100, spin: -4.850, leapY: 0.24 }),
      kf(0.720, { hipY: -0.128, hipRx: 0.200, hipRy: 0.000, chRx: 0.220, chRy: 0.000, aRRx: -1.360, aRRy: 0.720, aRRz: 0.360, eRRx: -0.080, swordPitch: 2.520, swordRoll: -1.450, aLRx: -1.360, aLRy: -0.760, aLRz: -0.360, eLRx: -0.100, swordPitchL: 2.480, swordRollL: -1.000, spin: -6.283185 }),
      kf(0.860, Object.assign({}, H_1_TO_2, { spin: -6.283185 })),
      kf(1.000, { spin: -6.283185 }),
    ],
    // 10 (AIR / Q): Eclipse Dive — corkscrew airborne downward slam!
    10: [
      kf(0.000, {}),
      kf(0.140, { hipY: -0.150, hipRx: 0.260, hipRy: -0.240, chRx: 0.280, chRy: -0.300, aRRx: -0.480, aRRy: 0.160, aRRz: 0.280, eRRx: -1.320, swordPitch: 1.480, swordRoll: -0.100, aLRx: -0.460, aLRy: -0.160, aLRz: -0.280, eLRx: -1.300, swordPitchL: 1.480, swordRollL: -0.240, leapY: 0.0 }),
      kf(0.300, { hipY: 0.040, hipRx: -0.220, hipRy: 0.180, chRx: -0.260, chRy: 0.220, aRRx: -2.620, aRRy: 0.320, aRRz: 0.280, eRRx: -0.420, swordPitch: 1.380, swordRoll: -0.100, aLRx: -2.420, aLRy: -0.360, aLRz: -0.320, eLRx: -0.460, swordPitchL: 1.460, swordRollL: -0.420, flip: -3.14159, leapY: 1.90 }),
      kf(0.540, { hipY: -0.140, hipRx: 0.240, hipRy: 0.000, chRx: 0.260, chRy: 0.000, aRRx: -1.320, aRRy: 0.240, aRRz: 0.220, eRRx: -0.120, swordPitch: 2.380, swordRoll: -0.100, aLRx: -1.320, aLRy: -0.280, aLRz: -0.240, eLRx: -0.220, swordPitchL: 2.360, swordRollL: -0.180, flip: -6.283185, leapY: 0.0 }),
      kf(1.000, { flip: -6.283185, leapY: 0.0 }),
    ],
    // 11 (Delay A: 3 -> pause -> LMB): Rising Twin-Fang (low-forward scoop -> sky upward cut!)
    11: [
      kf(0.000, {}),
      kf(0.200, H_3_TO_4),
      kf(0.320, { hipY: -0.064, hipRx: -0.040, hipRy: 0.080, chRx: -0.060, chRy: 0.120, aRRx: -1.120, aRRy: 0.060, aRRz: 0.220, eRRx: -0.180, swordPitch: 2.580, swordRoll: -1.450, aLRx: -1.140, aLRy: 0.560, aLRz: -0.680, eLRx: -0.320, swordPitchL: 2.480, swordRollL: -0.780, leapY: 0.06 }),
      kf(0.480, { hipY: 0.004, hipRx: -0.120, hipRy: -0.080, chRx: -0.160, chRy: -0.120, aRRx: -1.800, aRRy: 0.140, aRRz: 0.240, eRRx: -0.180, swordPitch: 1.720, swordRoll: -1.450, aLRx: -1.720, aLRy: -0.620, aLRz: -0.780, eLRx: -0.260, swordPitchL: 1.780, swordRollL: -0.840, leapY: 0.08 }),
      kf(1.000, {}),
    ],
    // 12 (Delay B: 5 -> pause -> LMB): Klum Tri Pop Breaker (extended double cut -> level skewer thrust!)
    12: [
      kf(0.000, {}),
      kf(0.200, H_5_TO_6),
      kf(0.280, { hipY: -0.104, hipRx: 0.140, hipRy: 0.420, chRx: 0.160, chRy: 0.520, aRRx: -1.040, aRRy: 0.720, aRRz: 0.340, eRRx: -0.140, swordPitch: 2.720, swordRoll: -1.450, aLRx: -0.380, aLRy: -0.740, aLRz: -0.860, eLRx: -1.180, swordPitchL: 2.280, swordRollL: -0.820 }),
      kf(0.420, { hipY: -0.110, hipRx: 0.150, hipRy: -0.480, chRx: 0.170, chRy: -0.600, aRRx: -0.920, aRRy: -0.780, aRRz: 0.620, eRRx: -0.160, swordPitch: 2.680, swordRoll: -1.450, aLRx: -1.240, aLRy: 0.780, aLRz: -0.280, eLRx: -0.180, swordPitchL: 2.640, swordRollL: -1.040 }),
      kf(0.600, { hipY: -0.122, hipRx: 0.320, hipRy: 0.000, chRx: 0.340, chRy: 0.000, aRRx: -1.580, aRRy: 0.080, aRRz: 0.180, eRRx: -0.060, swordPitch: 2.980, swordRoll: 0.000, aLRx: -1.160, aLRy: -1.080, aLRz: -0.920, eLRx: -0.120, swordPitchL: 2.660, swordRollL: -1.120 }),
      kf(1.000, {}),
    ],
    // 13 (Art [X]): Inferno Fireball — right sword hand LOCKED STILL at side; left shoulder coils back to charge, snaps FORWARD on cast
    13: [
      kf(0.000, { hipY: -0.070, hipRx: 0.060, hipRy: -0.100, chRx: 0.060, chRy: -0.120, aRRx: 0.140, aRRy: 0.120, aRRz: -0.260, eRRx: -0.340, swordPitch: 1.650, swordRoll: 0.120, aLRx: -0.520, aLRy: -0.180, aLRz: -0.180, eLRx: -0.820, swordPitchL: 1.100, swordRollL: -0.300, lLRx: -0.440, lRRx: 0.220, kLRx: 0.580, kRRx: 0.460 }),
      kf(0.200, { hipY: -0.110, hipRx: 0.080, hipRy:  0.160, chRx: 0.090, chRy:  0.220, aRRx: 0.140, aRRy: 0.120, aRRz: -0.260, eRRx: -0.340, swordPitch: 1.650, swordRoll: 0.120, aLRx: -0.820, aLRy: -0.320, aLRz: -0.220, eLRx: -1.380, swordPitchL: 0.880, swordRollL: -0.680, lLRx: -0.520, lRRx: 0.280, kLRx: 0.720, kRRx: 0.600 }),
      kf(0.580, { hipY: -0.135, hipRx: 0.100, hipRy:  0.200, chRx: 0.110, chRy:  0.260, aRRx: 0.140, aRRy: 0.120, aRRz: -0.260, eRRx: -0.340, swordPitch: 1.650, swordRoll: 0.120, aLRx: -0.940, aLRy: -0.260, aLRz: -0.160, eLRx: -1.480, swordPitchL: 0.820, swordRollL: -0.720, lLRx: -0.580, lRRx: 0.320, kLRx: 0.800, kRRx: 0.660 }),
      kf(0.625, { hipY: -0.095, hipRx: 0.110, hipRy: -0.260, chRx: 0.110, chRy: -0.360, aRRx: 0.140, aRRy: 0.120, aRRz: -0.260, eRRx: -0.340, swordPitch: 1.650, swordRoll: 0.120, aLRx: -1.480, aLRy:  0.040, aLRz: -0.020, eLRx: -0.060, swordPitchL: 1.240, swordRollL: -0.220, lLRx: -0.680, lRRx: 0.440, kLRx: 0.840, kRRx: 0.540 }),
      kf(0.685, { hipY: -0.088, hipRx: 0.060, hipRy: -0.240, chRx: -0.040, chRy: -0.320, aRRx: 0.140, aRRy: 0.120, aRRz: -0.260, eRRx: -0.340, swordPitch: 1.650, swordRoll: 0.120, aLRx: -1.440, aLRy:  0.050, aLRz: -0.030, eLRx: -0.140, swordPitchL: 1.220, swordRollL: -0.240, lLRx: -0.620, lRRx: 0.380, kLRx: 0.780, kRRx: 0.520 }),
      kf(0.810, { hipY: -0.080, hipRx: 0.070, hipRy: -0.180, chRx: 0.040, chRy: -0.240, aRRx: 0.140, aRRy: 0.120, aRRz: -0.260, eRRx: -0.340, swordPitch: 1.650, swordRoll: 0.120, aLRx: -1.360, aLRy:  0.040, aLRz: -0.040, eLRx: -0.260, swordPitchL: 1.180, swordRollL: -0.260, lLRx: -0.520, lRRx: 0.300, kLRx: 0.660, kRRx: 0.500 }),
      kf(1.000, { hipY: -0.070, hipRx: 0.060, hipRy: -0.100, chRx: 0.060, chRy: -0.120, aRRx: 0.140, aRRy: 0.120, aRRz: -0.260, eRRx: -0.340, swordPitch: 1.650, swordRoll: 0.120, aLRx: -0.520, aLRy: -0.180, aLRz: -0.180, eLRx: -0.820, swordPitchL: 1.100, swordRollL: -0.300, lLRx: -0.440, lRRx: 0.220, kLRx: 0.580, kRRx: 0.460 }),
    ],
  };

  function cloneClips(src) {
    const out = {};
    const keys = Object.keys(DEFAULT_DUAL_SWORDS_CLIPS);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const arr = (src && Array.isArray(src[k]) && src[k].length >= 2) ? src[k] : DEFAULT_DUAL_SWORDS_CLIPS[k];
      out[k] = arr.map((f) => Object.assign({}, f));
    }
    return out;
  }

  function loadSavedClips() {
    try {
      if (typeof window === "undefined" || !window.localStorage) return cloneClips(DEFAULT_DUAL_SWORDS_CLIPS);
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneClips(DEFAULT_DUAL_SWORDS_CLIPS);
      return cloneClips(JSON.parse(raw));
    } catch (_e) {
      return cloneClips(DEFAULT_DUAL_SWORDS_CLIPS);
    }
  }

  const clipLibrary = loadSavedClips();

  function evalKeyframeClip(arr, tNorm, out) {
    const dest = out || {};
    if (!arr || arr.length === 0) return dest;
    const t = Math.max(0.0, Math.min(1.0, Number.isFinite(tNorm) ? tNorm : 0.0));
    const n = arr.length;
    if (n === 1 || t <= arr[0].t) {
      const f = arr[0];
      for (let i = 0; i < POSE_CHANNELS.length; i++) {
        const ch = POSE_CHANNELS[i];
        dest[ch] = Number.isFinite(f[ch]) ? f[ch] : 0.0;
      }
      return dest;
    }
    if (t >= arr[n - 1].t) {
      const f = arr[n - 1];
      for (let i = 0; i < POSE_CHANNELS.length; i++) {
        const ch = POSE_CHANNELS[i];
        dest[ch] = Number.isFinite(f[ch]) ? f[ch] : 0.0;
      }
      return dest;
    }
    let idx = 0;
    while (idx < n - 2 && t > arr[idx + 1].t) idx++;
    const k1 = arr[idx];
    const k2 = arr[idx + 1];
    const k0 = idx > 0 ? arr[idx - 1] : k1;
    const k3 = idx + 2 < n ? arr[idx + 2] : k2;
    const dt12 = Math.max(1e-5, k2.t - k1.t);
    const s = (t - k1.t) / dt12;
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;
    const dt02 = Math.max(1e-5, k2.t - k0.t);
    const dt13 = Math.max(1e-5, k3.t - k1.t);
    for (let i = 0; i < POSE_CHANNELS.length; i++) {
      const ch = POSE_CHANNELS[i];
      const v0 = Number.isFinite(k0[ch]) ? k0[ch] : 0.0;
      const v1 = Number.isFinite(k1[ch]) ? k1[ch] : 0.0;
      const v2 = Number.isFinite(k2[ch]) ? k2[ch] : 0.0;
      const v3 = Number.isFinite(k3[ch]) ? k3[ch] : 0.0;
      const sec = (v2 - v1) / dt12;
      let m1 = idx > 0 ? ((v2 - v0) / dt02) * dt12 : sec * dt12;
      let m2 = idx + 2 < n ? ((v3 - v1) / dt13) * dt12 : sec * dt12;
      const d = v2 - v1;
      if (Math.abs(d) < 1e-6) {
        m1 = 0.0; m2 = 0.0;
      } else {
        if (m1 * d < 0) m1 = 0.0;
        if (m2 * d < 0) m2 = 0.0;
        const maxM = 3.0 * Math.abs(d);
        if (Math.abs(m1) > maxM) m1 = Math.sign(m1) * maxM;
        if (Math.abs(m2) > maxM) m2 = Math.sign(m2) * maxM;
      }
      dest[ch] = h00 * v1 + h10 * m1 + h01 * v2 + h11 * m2;
    }
    return dest;
  }

  window.ACTIVE_WEAPON_ARCHETYPE = "dual_swords";
  window.ATTACK_MOVES = ATTACK_MOVES;
  window.POSE_CHANNELS = POSE_CHANNELS;
  window.DEFAULT_POSE_CLIPS = DEFAULT_DUAL_SWORDS_CLIPS;
  window.DEFAULT_GREATSWORD_CLIPS = DEFAULT_DUAL_SWORDS_CLIPS;
  window.__USE_KEYFRAME_CLIPS__ = true;
  window.__KEYFRAME_CLIPS__ = clipLibrary;
  window.clonePoseClips = cloneClips;
  window.evalKeyframeClip = evalKeyframeClip;
  window.poseClips = {
    STORAGE_KEY,
    channels: POSE_CHANNELS,
    defaults: DEFAULT_DUAL_SWORDS_CLIPS,
    clips: clipLibrary,
    eval: function (stage, tNorm, out) { return evalKeyframeClip(clipLibrary[stage] || clipLibrary[1], tNorm, out); },
    save: function () {
      try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clipLibrary)); } catch (_e) {}
    },
    reset: function () {
      const fresh = cloneClips(DEFAULT_DUAL_SWORDS_CLIPS);
      Object.keys(fresh).forEach((k) => { clipLibrary[k] = fresh[k]; });
      try { window.localStorage.removeItem(STORAGE_KEY); } catch (_e) {}
    },
  };
})();
