  // ================= game/16c_hero_body_outfit.js =================
// ================= HERO R16 BODY, ADVENTURER VEST OUTFIT, STYLIZED HANDS, LEFT CHAIN HOOK & FLARED GREATSWORD =================
// Pure WebGPU 1:1 port from toram_morning_hq_grass.html:
//   1. Biometrics (lines 1303-1435) + LEG_SCULPT_DEFAULTS (lines 1278-1300) + default Hero state (lines 1431-1665)
//   2. 1:1 Geometry Builders:
//      - buildRobloxHeadMesh (lines 13085-13145) smooth superellipsoid Roblox head with optional eye socket indents
//      - buildTaperedBlockMesh (lines 13691-13830) tapered rounded-corner beveled block with shoulderSlope & organic contours
//   3. buildStylizedBlockyHand (lines 10114-10516) with Fingerless gloves, palm arch, articulated thumb & 4 fingers
//   4. buildR16BlockyCharacter (lines 13684-14550) Adventurer Vest outfit, collar, lapels, tie, belt, buckle, hip pouch, trousers & boots
//   5. attachLeftChainHook (lines 15349-15428) + dynamic swing (lines 19164-19175)
//   6. buildFlaredGreatsword (lines 14775-15115) with flared silhouette, fuller, crossguard, escutcheon & braided grip
//
// Coordinate convention: +Z forward, +Y up, +X character-left (sideSign = +1 Left, -1 Right).
// Zero-GC per-frame rendering using preallocated Float32Array(16) scratch matrices and baked custom meshes.

(function () {
  "use strict";

  // ---- 1. EXACT BIOMETRICS & DEFAULT HERO PARAMETERS (toram_morning_hq_grass.html lines 1278-1435, 1574-1665) ----
  const LEG_SCULPT_DEFAULTS = Object.freeze({
    // 1. Frame & Length
    legLength: 1,
    kneeHeight: 0.58,
    hipGap: 1.21,
    hipWidth: 0.85,
    // 2. Thigh & Knee
    thighTopWidth: 1.17,
    thighDepth: 1.22,
    thighCurve: 0,
    kneeWidth: 1,
    kneeDepth: 1,
    // 3. Shin, Calf & Ankle Taper
    ankleTaper: 1,
    ankleDepth: 1,
    shinCalfDepth: 1,
    calfCurve: 0,
    trouserLen: 1,
    // 4. Foot & Boot
    footWidth: 1,
    footLength: 1,
    bootHeight: 1,
  });

  const DEFAULT_HERO_STATE = Object.freeze({
    heightCm: 142,
    weightKg: 39,
    bodyType: "Female",
    headUnitsTall: 4.85,
    headScale: 1,
    bodyWidth: 1,
    skinColor: "#f7cbb0",
    outfitStyle: "Adventurer Vest",
    outfitPrimary: "#dfd8c8",
    outfitSecondary: "#2d3138",
    outfitAccent: "#8c7a64",
    gloveStyle: "Fingerless",
    gloveColor: "#2c221c",
    gloveTrimColor: "#4a3222",
    gauntletColor: "#7b8494",
    showWristband: true,
    pianistErgonomics: true,
    handScale: 1,
    palmWidth: 1,
    fingerLength: 1,
    fingerThickness: 1,
    mannequinMode: false,
    legSculpt: LEG_SCULPT_DEFAULTS,
  });

  const FINGER_LAYOUT = Object.freeze([
    Object.freeze({ name: "Index",  zFrac:  0.37, yOff: -0.0005, lenMul: 0.92, rMul: 0.96, restCurl: 0.26, spreadDeg:  2 }),
    Object.freeze({ name: "Middle", zFrac:  0.12, yOff: -0.0020, lenMul: 1.00, rMul: 1.00, restCurl: 0.32, spreadDeg:  1 }),
    Object.freeze({ name: "Ring",   zFrac: -0.13, yOff: -0.0005, lenMul: 0.94, rMul: 0.94, restCurl: 0.38, spreadDeg: -1 }),
    Object.freeze({ name: "Pinky",  zFrac: -0.37, yOff:  0.0032, lenMul: 0.74, rMul: 0.82, restCurl: 0.44, spreadDeg:  3 }),
  ]);

  // Exact 1:1 Hand Pose Library & Game Hand Pose Resolver (toram_morning_hq_grass.html lines 9848-10113, 10697-10732)
  const HAND_POSES = Object.freeze([
    "Relaxed", "Open", "Flat", "Fist", "Grip", "Point",
    "Trigger", "Sphere", "Pinch", "Claw", "PenGrip",
    "Peace", "ThumbsUp", "FingerGun", "Rock", "Love", "OK", "Shaka",
    "SpellSeal", "Snap", "FingerHeart", "Vulcan", "Crossed", "Three", "Four", "PinkyPromise",
  ]);

  const HAND_POSE_SPECS = Object.freeze({
    Relaxed: {
      thumb: { baseX: -0.34, baseY: 0.18, baseZ: 0.34, tipZ: 0.24 },
      fingers: [
        { base: 0.26, tip: 0.34, splay:  0.04 },
        { base: 0.32, tip: 0.40, splay:  0.01 },
        { base: 0.38, tip: 0.46, splay: -0.02 },
        { base: 0.44, tip: 0.52, splay: -0.06 },
      ],
    },
    Open: {
      thumb: { baseX: -0.54, baseY: 0.06, baseZ: 0.12, tipZ: 0.05 },
      fingers: [
        { base: 0.04, tip: 0.05, splay:  0.16 },
        { base: 0.03, tip: 0.04, splay:  0.05 },
        { base: 0.04, tip: 0.05, splay: -0.06 },
        { base: 0.06, tip: 0.06, splay: -0.17 },
      ],
    },
    Flat: {
      thumb: { baseX: -0.12, baseY: 0.42, baseZ: 0.56, tipZ: 0.36 },
      fingers: [
        { base: 0.02, tip: 0.02, splay: -0.03 },
        { base: 0.02, tip: 0.02, splay:  0.00 },
        { base: 0.02, tip: 0.02, splay:  0.02 },
        { base: 0.03, tip: 0.03, splay:  0.04 },
      ],
    },
    Fist: {
      thumb: { baseX: -0.06, baseY: 0.54, baseZ: 0.96, tipZ: 0.88 },
      fingers: [
        { base: 1.46, tip: 1.48, splay: 0 },
        { base: 1.50, tip: 1.52, splay: 0 },
        { base: 1.52, tip: 1.54, splay: 0 },
        { base: 1.54, tip: 1.56, splay: 0 },
      ],
    },
    Grip: {
      thumb: { baseX: -0.18, baseY: 0.44, baseZ: 0.78, tipZ: 0.62 },
      fingers: [
        { base: 1.24, tip: 1.18, splay:  0.02 },
        { base: 1.32, tip: 1.24, splay:  0.00 },
        { base: 1.36, tip: 1.26, splay: -0.01 },
        { base: 1.40, tip: 1.28, splay: -0.03 },
      ],
    },
    Point: {
      thumb: { baseX: -0.12, baseY: 0.48, baseZ: 0.86, tipZ: 0.72 },
      fingers: [
        { base: 0.04, tip: 0.04, splay: 0.02 },
        { base: 1.42, tip: 1.44, splay: 0 },
        { base: 1.48, tip: 1.48, splay: 0 },
        { base: 1.50, tip: 1.50, splay: 0 },
      ],
    },
    Trigger: {
      thumb: { baseX: -0.22, baseY: 0.42, baseZ: 0.72, tipZ: 0.50 },
      fingers: [
        { base: 0.46, tip: 0.68, splay:  0.06 },
        { base: 1.36, tip: 1.34, splay:  0.00 },
        { base: 1.42, tip: 1.38, splay: -0.01 },
        { base: 1.46, tip: 1.40, splay: -0.02 },
      ],
    },
    Sphere: {
      thumb: { baseX: -0.44, baseY: 0.30, baseZ: 0.42, tipZ: 0.48 },
      fingers: [
        { base: 0.52, tip: 0.62, splay:  0.14 },
        { base: 0.56, tip: 0.66, splay:  0.04 },
        { base: 0.58, tip: 0.68, splay: -0.05 },
        { base: 0.62, tip: 0.70, splay: -0.14 },
      ],
    },
    Pinch: {
      thumb: { baseX: -0.22, baseY: 0.52, baseZ: 0.64, tipZ: 0.52 },
      fingers: [
        { base: 0.86, tip: 0.92, splay:  0.08 },
        { base: 0.38, tip: 0.46, splay:  0.00 },
        { base: 0.48, tip: 0.56, splay: -0.03 },
        { base: 0.56, tip: 0.64, splay: -0.06 },
      ],
    },
    Claw: {
      thumb: { baseX: -0.38, baseY: 0.28, baseZ: 0.54, tipZ: 0.78 },
      fingers: [
        { base: 0.42, tip: 1.18, splay:  0.16 },
        { base: 0.46, tip: 1.24, splay:  0.05 },
        { base: 0.50, tip: 1.26, splay: -0.06 },
        { base: 0.54, tip: 1.28, splay: -0.16 },
      ],
    },
    PenGrip: {
      thumb: { baseX: -0.20, baseY: 0.54, baseZ: 0.68, tipZ: 0.46 },
      fingers: [
        { base: 0.76, tip: 0.88, splay:  0.06 },
        { base: 0.92, tip: 0.96, splay:  0.02 },
        { base: 1.38, tip: 1.36, splay: -0.02 },
        { base: 1.44, tip: 1.42, splay: -0.04 },
      ],
    },
    Peace: {
      thumb: { baseX: -0.10, baseY: 0.50, baseZ: 0.88, tipZ: 0.74 },
      fingers: [
        { base: 0.04, tip: 0.04, splay:  0.19 },
        { base: 0.04, tip: 0.04, splay: -0.13 },
        { base: 1.46, tip: 1.48, splay: -0.02 },
        { base: 1.50, tip: 1.52, splay: -0.04 },
      ],
    },
    ThumbsUp: {
      thumb: { baseX: -0.58, baseY: 0.02, baseZ: 0.06, tipZ: 0.04 },
      fingers: [
        { base: 1.44, tip: 1.46, splay: 0 },
        { base: 1.48, tip: 1.50, splay: 0 },
        { base: 1.50, tip: 1.52, splay: 0 },
        { base: 1.52, tip: 1.54, splay: 0 },
      ],
    },
    FingerGun: {
      thumb: { baseX: -0.58, baseY: 0.04, baseZ: 0.08, tipZ: 0.04 },
      fingers: [
        { base: 0.04, tip: 0.04, splay: 0.02 },
        { base: 1.44, tip: 1.46, splay: 0 },
        { base: 1.48, tip: 1.50, splay: 0 },
        { base: 1.52, tip: 1.54, splay: 0 },
      ],
    },
    Rock: {
      thumb: { baseX: -0.10, baseY: 0.52, baseZ: 0.90, tipZ: 0.74 },
      fingers: [
        { base: 0.05, tip: 0.05, splay:  0.12 },
        { base: 1.46, tip: 1.48, splay:  0.00 },
        { base: 1.48, tip: 1.50, splay:  0.00 },
        { base: 0.06, tip: 0.06, splay: -0.16 },
      ],
    },
    Love: {
      thumb: { baseX: -0.56, baseY: 0.06, baseZ: 0.12, tipZ: 0.06 },
      fingers: [
        { base: 0.05, tip: 0.05, splay:  0.12 },
        { base: 1.46, tip: 1.48, splay:  0.00 },
        { base: 1.48, tip: 1.50, splay:  0.00 },
        { base: 0.06, tip: 0.06, splay: -0.16 },
      ],
    },
    OK: {
      thumb: { baseX: -0.22, baseY: 0.52, baseZ: 0.66, tipZ: 0.56 },
      fingers: [
        { base: 0.94, tip: 1.06, splay:  0.08 },
        { base: 0.06, tip: 0.06, splay:  0.08 },
        { base: 0.06, tip: 0.06, splay: -0.04 },
        { base: 0.08, tip: 0.08, splay: -0.16 },
      ],
    },
    Shaka: {
      thumb: { baseX: -0.58, baseY: 0.04, baseZ: 0.08, tipZ: 0.04 },
      fingers: [
        { base: 1.44, tip: 1.46, splay:  0.00 },
        { base: 1.48, tip: 1.50, splay:  0.00 },
        { base: 1.50, tip: 1.52, splay:  0.00 },
        { base: 0.06, tip: 0.06, splay: -0.20 },
      ],
    },
    SpellSeal: {
      thumb: { baseX: -0.10, baseY: 0.52, baseZ: 0.92, tipZ: 0.78 },
      fingers: [
        { base: 0.02, tip: 0.02, splay: -0.04 },
        { base: 0.02, tip: 0.02, splay:  0.04 },
        { base: 1.48, tip: 1.50, splay: -0.02 },
        { base: 1.52, tip: 1.54, splay: -0.04 },
      ],
    },
    Snap: {
      thumb: { baseX: -0.16, baseY: 0.56, baseZ: 0.78, tipZ: 0.56 },
      fingers: [
        { base: 0.24, tip: 0.28, splay:  0.08 },
        { base: 0.96, tip: 1.02, splay:  0.04 },
        { base: 1.34, tip: 1.38, splay: -0.02 },
        { base: 1.42, tip: 1.46, splay: -0.05 },
      ],
    },
    FingerHeart: {
      thumb: { baseX: -0.20, baseY: 0.58, baseZ: 0.70, tipZ: 0.42 },
      fingers: [
        { base: 0.72, tip: 0.78, splay: 0.14 },
        { base: 1.46, tip: 1.48, splay: 0.00 },
        { base: 1.50, tip: 1.52, splay: 0.00 },
        { base: 1.52, tip: 1.54, splay: 0.00 },
      ],
    },
    Vulcan: {
      thumb: { baseX: -0.54, baseY: 0.06, baseZ: 0.12, tipZ: 0.05 },
      fingers: [
        { base: 0.03, tip: 0.03, splay:  0.14 },
        { base: 0.03, tip: 0.03, splay:  0.16 },
        { base: 0.03, tip: 0.03, splay: -0.16 },
        { base: 0.04, tip: 0.04, splay: -0.14 },
      ],
    },
    Crossed: {
      thumb: { baseX: -0.10, baseY: 0.50, baseZ: 0.88, tipZ: 0.74 },
      fingers: [
        { base: 0.06, tip: 0.08, splay: -0.10 },
        { base: 0.16, tip: 0.14, splay:  0.12 },
        { base: 1.46, tip: 1.48, splay: -0.02 },
        { base: 1.50, tip: 1.52, splay: -0.04 },
      ],
    },
    Three: {
      thumb: { baseX: -0.10, baseY: 0.56, baseZ: 0.94, tipZ: 0.82 },
      fingers: [
        { base: 0.04, tip: 0.04, splay:  0.15 },
        { base: 0.03, tip: 0.03, splay:  0.02 },
        { base: 0.05, tip: 0.05, splay: -0.12 },
        { base: 1.46, tip: 1.48, splay:  0.04 },
      ],
    },
    Four: {
      thumb: { baseX: -0.06, baseY: 0.56, baseZ: 0.98, tipZ: 0.88 },
      fingers: [
        { base: 0.04, tip: 0.04, splay:  0.14 },
        { base: 0.03, tip: 0.03, splay:  0.04 },
        { base: 0.04, tip: 0.04, splay: -0.05 },
        { base: 0.06, tip: 0.06, splay: -0.15 },
      ],
    },
    PinkyPromise: {
      thumb: { baseX: -0.08, baseY: 0.52, baseZ: 0.92, tipZ: 0.80 },
      fingers: [
        { base: 1.46, tip: 1.48, splay:  0.00 },
        { base: 1.50, tip: 1.52, splay:  0.00 },
        { base: 1.52, tip: 1.54, splay:  0.00 },
        { base: 0.04, tip: 0.04, splay: -0.12 },
      ],
    },
  });

  function resolveGameHandPoses(opts, out) {
    const o = opts || {};
    const res = out || { L: "Relaxed", R: "Relaxed" };
    const swordVisible = !!o.swordVisible;
    const twoHandLocked = !!o.twoHandLocked;
    const inCombatStance = !!o.inCombatStance;
    const isAttacking = !!o.isAttacking;
    const chainPhase = o.chainPhase || null;
    const isDashing = !!o.isDashing;
    const isAirborne = !!o.isAirborne;
    const isHurt = !!o.isHurt;
    const isClashPush = !!o.isClashPush;
    const leftHandPose = o.leftHandPose || null;

    if (isHurt) {
      res.L = "Open";
      res.R = swordVisible ? "Grip" : "Open";
      return res;
    }
    if (isClashPush) {
      res.L = "Fist";
      res.R = swordVisible ? "Grip" : "Fist";
      return res;
    }
    if (chainPhase === "shoot" || chainPhase === "latch") {
      res.L = "Point";
      res.R = swordVisible ? "Grip" : "Fist";
      return res;
    }
    if (chainPhase === "zip") {
      res.L = "Open";
      res.R = swordVisible ? "Grip" : "Fist";
      return res;
    }
    if (swordVisible || isAttacking || inCombatStance) {
      res.L = leftHandPose
        ? leftHandPose
        : twoHandLocked
          ? "Grip"
          : inCombatStance
            ? "Fist"
            : (isAirborne || isDashing)
              ? "Open"
              : "Relaxed";
      res.R = "Grip";
      return res;
    }
    if (isDashing || isAirborne) {
      res.L = "Open";
      res.R = "Open";
      return res;
    }
    res.L = "Relaxed";
    res.R = "Relaxed";
    return res;
  }

  const Biometrics = {
    BASE_HEIGHT_CM: 158,
    MAX_ANIME_HEIGHT_CM: 165,
    BASE_BMI: 19.2,

    solveBodyFromWeight(heightCm, weightKg, headUnitsTall = 5.7) {
      const hCm = Math.max(120, Math.min(165, Number(heightCm) || 158));
      const wKg = Math.max(28, Math.min(110, Number(weightKg) || 48));
      const heads = Math.max(4.2, Math.min(6.5, Number(headUnitsTall) || 5.7));
      const hM = hCm / 100;
      const bmi = wKg / (hM * hM);
      const rawWidth = Math.sqrt(bmi / 19.2);
      const bodyWidth = Math.max(0.78, Math.min(1.36, rawWidth));
      return {
        heightCm: Number(hCm.toFixed(1)),
        weightKg: Number(wKg.toFixed(1)),
        headUnitsTall: Number(heads.toFixed(2)),
        bmi: Number(bmi.toFixed(2)),
        heightScale: Number((hCm / 158).toFixed(3)),
        bodyWidth: Number(bodyWidth.toFixed(3)),
      };
    },

    computeSkeletonPlan(heightCm, bodyWidth, headUnitsTall = 5.7, bodyType = "Female", legSculpt = null, modelProps = null) {
      const baseH = Math.max(120, Math.min(165, heightCm)) / 100;
      const bw = bodyWidth;
      const isMale = bodyType === "Male";
      const heads = Math.max(4.2, Math.min(6.5, headUnitsTall));
      const headH = baseH / heads;
      const headR = headH * 0.5;
      const ls = legSculpt || LEG_SCULPT_DEFAULTS;
      const mp = modelProps || {};
      const legLenS = Math.max(0.7, Math.min(1.4, Number(mp.legLength ?? ls.legLength) || LEG_SCULPT_DEFAULTS.legLength));
      const torsoLenS = Math.max(0.75, Math.min(1.35, Number(mp.torsoLength) || 1.0));
      const armLenS = Math.max(0.75, Math.min(1.35, Number(mp.armLength) || 1.0));
      const shoulderWS = Math.max(0.70, Math.min(1.45, Number(mp.shoulderWidth) || 1.0));
      const waistWS = Math.max(0.65, Math.min(1.40, Number(mp.waistWidth) || 1.0));
      const legThkS = Math.max(0.65, Math.min(1.45, Number(mp.legThickness) || 1.0));
      const kneePos = Math.max(0.35, Math.min(0.65, Number(ls.kneeHeight) || LEG_SCULPT_DEFAULTS.kneeHeight));
      const bootHS = Math.max(0.65, Math.min(1.55, Number(ls.bootHeight) || LEG_SCULPT_DEFAULTS.bootHeight));
      const hipWS = Math.max(0.7, Math.min(1.5, Number(ls.hipWidth) || LEG_SCULPT_DEFAULTS.hipWidth));

      const baseAnkleY = baseH * (isMale ? 0.048 : 0.044);
      const basePelvisY = baseH * (isMale ? 0.495 : 0.422);
      const baseTorsoSpan = baseH - headH - basePelvisY;
      const ankleY = baseAnkleY * bootHS;
      const pelvisY = ankleY + (basePelvisY - baseAnkleY) * legLenS;
      const kneeY = ankleY + (pelvisY - ankleY) * kneePos;
      const torsoSpan = baseTorsoSpan * torsoLenS;
      const chinY = pelvisY + torsoSpan;
      const H = chinY + headH;
      const waistY = pelvisY + torsoSpan * (isMale ? 0.2 : 0.145);
      const chestY = pelvisY + torsoSpan * (isMale ? 0.66 : 0.66);
      const shoulderY = pelvisY + torsoSpan * (isMale ? 0.865 : 0.855);
      const neckY = shoulderY + headH * 0.06;
      const headCenterY = chinY + headR;

      const shoulderHalfW = headR * (isMale ? 1.7 : 1.14) * bw * shoulderWS;
      const waistHalfW = headR * (isMale ? 0.98 : 0.72) * bw * waistWS;
      const hipHalfW = headR * (isMale ? 1.12 : 1.06) * bw * hipWS * Math.sqrt(legThkS);

      const armTotal = (shoulderY - pelvisY + baseH * (isMale ? 0.045 : 0.078)) * armLenS;
      const upperArmLen = armTotal * 0.51;
      const forearmLen = armTotal * 0.49;
      const thighLen = pelvisY - kneeY;
      const shinLen = kneeY - ankleY;

      const cm = (m) => Number((m * 100).toFixed(2));
      const hu = (m) => Number((m / headH).toFixed(2));

      return {
        bodyType: isMale ? "Male" : "Female",
        totalHeightM: Number(H.toFixed(4)),
        headUnitsTall: heads,
        headHeightM: Number(headH.toFixed(4)),
        headRadius: Number(headR.toFixed(4)),
        landmarksY: {
          ankleY: Number(ankleY.toFixed(4)),
          kneeY: Number(kneeY.toFixed(4)),
          pelvisY: Number(pelvisY.toFixed(4)),
          waistY: Number(waistY.toFixed(4)),
          chestY: Number(chestY.toFixed(4)),
          shoulderY: Number(shoulderY.toFixed(4)),
          neckY: Number(neckY.toFixed(4)),
          chinY: Number(chinY.toFixed(4)),
          headCenterY: Number(headCenterY.toFixed(4)),
        },
        widths: {
          shoulderHalfW: Number(shoulderHalfW.toFixed(4)),
          waistHalfW: Number(waistHalfW.toFixed(4)),
          hipHalfW: Number(hipHalfW.toFixed(4)),
        },
        limbLengths: {
          upperArmLen: Number(upperArmLen.toFixed(4)),
          forearmLen: Number(forearmLen.toFixed(4)),
          thighLen: Number(thighLen.toFixed(4)),
          shinLen: Number(shinLen.toFixed(4)),
        },
        scaleMetrics: {
          totalHeightCm: cm(H),
          headHeightCm: cm(headH),
          headWidthCm: cm(headR * 2 * 0.96),
          neckHeightCm: cm(chinY - shoulderY),
          torsoHeightCm: cm(shoulderY - pelvisY),
          shoulderWidthCm: cm(shoulderHalfW * 2),
          waistWidthCm: cm(waistHalfW * 2),
          hipWidthCm: cm(hipHalfW * 2),
          armLengthCm: cm(armTotal),
          upperArmCm: cm(upperArmLen),
          forearmCm: cm(forearmLen),
          legLengthCm: cm(pelvisY),
          thighCm: cm(thighLen),
          shinCm: cm(shinLen),
          ankleHeightCm: cm(ankleY),
          shoulderToHeadRatio: Number(((shoulderHalfW * 2) / (headR * 2 * 0.96)).toFixed(3)),
          waistToHipRatio: Number((waistHalfW / hipHalfW).toFixed(3)),
          legToHeightPct: Number(((pelvisY / H) * 100).toFixed(1)),
          landmarksHeadUnits: {
            crown: heads,
            chin: hu(chinY),
            shoulder: hu(shoulderY),
            chest: hu(chestY),
            waist: hu(waistY),
            pelvis: hu(pelvisY),
            knee: hu(kneeY),
            ankle: hu(ankleY),
          },
        },
      };
    },

    solveWeightFromScale(heightScale, bodyWidth) {
      const hCm = 158 * heightScale;
      const hM = hCm / 100;
      const wKg = 19.2 * (hM * hM) * (bodyWidth * bodyWidth);
      return {
        heightCm: Number(hCm.toFixed(1)),
        weightKg: Number(wKg.toFixed(1)),
        bmi: Number((19.2 * bodyWidth * bodyWidth).toFixed(2)),
      };
    },
  };

  // ---- 1B. 1:1 PURE-JS MESH BUILDERS (createRobloxHeadGeo & createTaperedBlockGeo) ----
  // Zero Three.js dependency; outputs { vertices: Float32Array(px,py,pz,nx,ny,nz), indices: Uint16Array }
  // with smooth outward vertex normals and mathematically guaranteed CCW outward winding.

  function evalRobloxHeadSurface(theta, phi, rx, ry, rz, e1, e2) {
    const exp1 = e1 === undefined ? 0.42 : e1;
    const exp2 = e2 === undefined ? 0.62 : e2;
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    const st = Math.sin(theta);
    const ct = Math.cos(theta);
    const y = ry * Math.sign(sp) * Math.pow(Math.abs(sp), exp1);
    const rRing = Math.sign(cp) * Math.pow(Math.abs(cp), exp1);
    const x = rx * rRing * Math.sign(st) * Math.pow(Math.abs(st), exp2);
    const z = rz * rRing * Math.sign(ct) * Math.pow(Math.abs(ct), exp2);
    return [x, y, z];
  }

  function evalEyeSocketIndent(x, y, z, eyeSockets) {
    if (!eyeSockets || z <= 0) return 0;
    const dx = (Math.abs(x) - eyeSockets.eyeX) / eyeSockets.sx;
    const dy = (y - eyeSockets.eyeY) / eyeSockets.sy;
    const d = Math.pow(Math.pow(Math.abs(dx), 2.4) + Math.pow(Math.abs(dy), 2.4), 1 / 2.4);
    if (d >= 1) return 0;
    const t = Math.max(0, Math.min(1, (1 - d) / 0.34));
    const smooth = t * t * (3 - 2 * t);
    return eyeSockets.depth * smooth;
  }

  // Exact 1:1 port of createRobloxHeadGeo (toram_morning_hq_grass.html lines 13106-13145)
  function buildRobloxHeadMesh(w, h, d, segU, segV, eyeSockets) {
    const sU = Math.max(8, (segU === undefined ? 32 : segU) | 0);
    const sV = Math.max(6, (segV === undefined ? 24 : segV) | 0);
    const rx = w * 0.5;
    const ry = h * 0.5;
    const rz = d * 0.5;
    const stride = sU + 1;
    const vertCount = stride * (sV + 1);
    const pos = new Float32Array(vertCount * 3);
    const nrm = new Float32Array(vertCount * 3);

    for (let iv = 0; iv <= sV; iv++) {
      const v = iv / sV;
      const phi = (v - 0.5) * Math.PI;
      for (let iu = 0; iu <= sU; iu++) {
        const u = iu / sU;
        const theta = (u - 0.5) * Math.PI * 2;
        const pt = evalRobloxHeadSurface(theta, phi, rx, ry, rz, 0.42, 0.62);
        let x = pt[0];
        const y = pt[1];
        let z = pt[2];
        if (eyeSockets && z > 0) {
          z -= evalEyeSocketIndent(x, y, z, eyeSockets);
        }
        const idx3 = (iv * stride + iu) * 3;
        pos[idx3] = x;
        pos[idx3 + 1] = y;
        pos[idx3 + 2] = z;
      }
    }

    // Build non-degenerate CCW outward triangles (skipping zero-area polar fans)
    const idxList = [];
    for (let iv = 0; iv < sV; iv++) {
      for (let iu = 0; iu < sU; iu++) {
        const a = iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const dIdx = c + 1;
        if (iv > 0) {
          idxList.push(a, b, dIdx);
        }
        if (iv < sV - 1) {
          idxList.push(a, dIdx, c);
        }
      }
    }

    // Accumulate area-weighted outward face normals
    for (let t = 0; t < idxList.length; t += 3) {
      const i0 = idxList[t] * 3;
      const i1 = idxList[t + 1] * 3;
      const i2 = idxList[t + 2] * 3;
      const e1x = pos[i1] - pos[i0];
      const e1y = pos[i1 + 1] - pos[i0 + 1];
      const e1z = pos[i1 + 2] - pos[i0 + 2];
      const e2x = pos[i2] - pos[i0];
      const e2y = pos[i2 + 1] - pos[i0 + 1];
      const e2z = pos[i2 + 2] - pos[i0 + 2];
      const fnx = e1y * e2z - e1z * e2y;
      const fny = e1z * e2x - e1x * e2z;
      const fnz = e1x * e2y - e1y * e2x;
      nrm[i0] += fnx; nrm[i0 + 1] += fny; nrm[i0 + 2] += fnz;
      nrm[i1] += fnx; nrm[i1 + 1] += fny; nrm[i1 + 2] += fnz;
      nrm[i2] += fnx; nrm[i2 + 1] += fny; nrm[i2 + 2] += fnz;
    }

    // Weld seam normals (iu = 0 and iu = sU) and exact polar normals
    for (let iv = 1; iv < sV; iv++) {
      const a3 = (iv * stride) * 3;
      const b3 = (iv * stride + sU) * 3;
      const sx = nrm[a3] + nrm[b3];
      const sy = nrm[a3 + 1] + nrm[b3 + 1];
      const sz = nrm[a3 + 2] + nrm[b3 + 2];
      nrm[a3] = sx; nrm[a3 + 1] = sy; nrm[a3 + 2] = sz;
      nrm[b3] = sx; nrm[b3 + 1] = sy; nrm[b3 + 2] = sz;
    }
    for (let iu = 0; iu <= sU; iu++) {
      const bot3 = iu * 3;
      nrm[bot3] = 0; nrm[bot3 + 1] = -1; nrm[bot3 + 2] = 0;
      const top3 = (sV * stride + iu) * 3;
      nrm[top3] = 0; nrm[top3 + 1] = 1; nrm[top3 + 2] = 0;
    }

    // Interleave [px, py, pz, nx, ny, nz]
    const vertices = new Float32Array(vertCount * 6);
    for (let i = 0; i < vertCount; i++) {
      const p3 = i * 3;
      const v6 = i * 6;
      let nx = nrm[p3];
      let ny = nrm[p3 + 1];
      let nz = nrm[p3 + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-8) {
        nx /= len; ny /= len; nz /= len;
      } else {
        nx = 0; ny = 1; nz = 0;
      }
      vertices[v6]     = pos[p3];
      vertices[v6 + 1] = pos[p3 + 1];
      vertices[v6 + 2] = pos[p3 + 2];
      vertices[v6 + 3] = nx;
      vertices[v6 + 4] = ny;
      vertices[v6 + 5] = nz;
    }

    // Ensure Uint16Array byte length is a multiple of 4 (even index count)
    const indexCount = idxList.length;
    const indices = new Uint16Array(indexCount);
    for (let i = 0; i < indexCount; i++) indices[i] = idxList[i];
    return { vertices, indices };
  }

  // Exact 1:1 port of createTaperedBlockGeo (toram_morning_hq_grass.html lines 13691-13830)
  function buildTaperedBlockMesh(wBot, dBot, wTop, dTop, h, cornerR, capBevel, opts) {
    const cR = cornerR === undefined ? 0.016 : cornerR;
    const cB = capBevel === undefined ? 0.005 : capBevel;
    const wMid = Math.max(0.01, (wBot + wTop) * 0.5);
    const dMid = Math.max(0.01, (dBot + dTop) * 0.5);
    const r = Math.min(cR, wMid * 0.34, dMid * 0.34);
    const hw = wMid * 0.5;
    const hd = dMid * 0.5;

    const outerBevelSide = opts && opts.outerBevelSide ? opts.outerBevelSide : 0;
    const outerBevelAmt  = opts && opts.outerBevelAmt  ? opts.outerBevelAmt  : 0;
    const shoulderSlope  = opts && opts.shoulderSlope  ? opts.shoulderSlope  : 0;
    const midCurveX      = opts && opts.midCurveX      ? opts.midCurveX      : 0;
    const midCurveZ      = opts && opts.midCurveZ      ? opts.midCurveZ      : 0;
    const calfRearCurve  = opts && opts.calfRearCurve  ? opts.calfRearCurve  : 0;
    const forearmContour = opts && opts.forearmContour ? opts.forearmContour : 0;
    const bowSideSign    = opts && opts.bowSideSign    ? opts.bowSideSign    : 0;
    const bowAmt         = opts && opts.bowAmt         ? opts.bowAmt         : 0;
    const handArchSide   = opts && opts.handArchSide   ? opts.handArchSide   : 0;
    const handArchAmt    = opts && opts.handArchAmt    ? opts.handArchAmt    : 0;
    const handDomeAmt    = opts && opts.handDomeAmt    ? opts.handDomeAmt    : 0;
    const handCupAmt     = opts && opts.handCupAmt     ? opts.handCupAmt     : 0;

    const hasOrganicCurve =
      Math.abs(midCurveX) > 1e-3 ||
      Math.abs(midCurveZ) > 1e-3 ||
      Math.abs(calfRearCurve) > 1e-3 ||
      Math.abs(forearmContour) > 1e-3 ||
      Math.abs(bowAmt) > 5e-4 ||
      Math.abs(handArchAmt) > 5e-4 ||
      Math.abs(handDomeAmt) > 5e-4 ||
      Math.abs(handCupAmt) > 5e-4;

    const bevel = Math.min(cB, r * 0.48, h * 0.16);
    const bevelSegs = (outerBevelAmt > 0 || shoulderSlope > 0 || hasOrganicCurve) ? 2 : 1;
    const bodySteps = hasOrganicCurve ? 5 : ((outerBevelAmt > 0 || shoulderSlope > 0) ? 4 : 2);
    const cornerSegs = 4; // 4 segments per rounded corner (exact match to curveSegments: 4)

    // Precompute unit corner arc samples (4 corners, CCW when viewed from +Y so side normals point outward)
    // Corner centers: (+cx, +cz), (+cx, -cz), (-cx, -cz), (-cx, +cz)
    // Arc angles (x = cos(a), z = sin(a)):
    //   0: Front-Right (+cx, +cz): a from +PI/2 (+Z) -> 0 (+X)
    //   1: Back-Right  (+cx, -cz): a from 0 (+X) -> -PI/2 (-Z)
    //   2: Back-Left   (-cx, -cz): a from -PI/2 (-Z) -> -PI (-X)
    //   3: Front-Left  (-cx, +cz): a from +PI (-X) -> +PI/2 (+Z)
    const cxCore = Math.max(0, hw - r);
    const czCore = Math.max(0, hd - r);
    const cornerDef = [
      { cx:  cxCore, cz:  czCore, a0:  Math.PI * 0.5, a1:  0 },
      { cx:  cxCore, cz: -czCore, a0:  0,             a1: -Math.PI * 0.5 },
      { cx: -cxCore, cz: -czCore, a0: -Math.PI * 0.5, a1: -Math.PI },
      { cx: -cxCore, cz:  czCore, a0:  Math.PI,       a1:  Math.PI * 0.5 },
    ];
    const loopCos = [];
    const loopSin = [];
    const loopCx  = [];
    const loopCz  = [];
    for (let c = 0; c < 4; c++) {
      const cd = cornerDef[c];
      for (let s = 0; s <= cornerSegs; s++) {
        const a = cd.a0 + (cd.a1 - cd.a0) * (s / cornerSegs);
        loopCx.push(cd.cx);
        loopCz.push(cd.cz);
        loopCos.push(Math.cos(a));
        loopSin.push(Math.sin(a));
      }
    }
    const ringN = loopCx.length; // 4 * (cornerSegs + 1) = 20 (even -> cap index count always even)

    // Vertical rings from bottom cap (-h/2) to top cap (+h/2), matching THREE.ExtrudeGeometry
    // outward bevelSize expansion (caps at r, side walls expanded outward to r + bevel)
    const ringsY = [];
    const ringsOutset = [];
    const halfH = h * 0.5;
    const bodyH = Math.max(1e-4, h - bevel * 2);

    // Bottom bevel: k = 0 (bottom cap edge, outset = 0) .. bevelSegs (body bottom, outset = bevel)
    for (let k = 0; k <= bevelSegs; k++) {
      const ang = (k / bevelSegs) * (Math.PI * 0.5);
      ringsY.push(-halfH + bevel * (1 - Math.cos(ang)));
      ringsOutset.push(bevel * Math.sin(ang));
    }
    // Interior body subdivisions (outset = bevel)
    for (let s = 1; s < bodySteps; s++) {
      ringsY.push(-halfH + bevel + bodyH * (s / bodySteps));
      ringsOutset.push(bevel);
    }
    // Top bevel: k = 0 (body top, outset = bevel) .. bevelSegs (top cap edge, outset = 0)
    for (let k = 0; k <= bevelSegs; k++) {
      const ang = (k / bevelSegs) * (Math.PI * 0.5);
      ringsY.push(halfH - bevel + bevel * Math.sin(ang));
      ringsOutset.push(bevel * Math.cos(ang));
    }

    const numRings = ringsY.length;
    const invH = 1 / Math.max(1e-3, h);

    // Exact 1:1 vertex deformation from createTaperedBlockGeo (lines 13736-13801)
    function deformVertex(x0, y0, z0, outArr, outIdx) {
      let x = x0;
      let y = y0;
      let z = z0;
      const t = Math.max(0, Math.min(1, (y + halfH) * invH));
      const sx = (wBot + (wTop - wBot) * t) / wMid;
      const sz = (dBot + (dTop - dBot) * t) / dMid;
      x *= sx;
      z *= sz;

      if (hasOrganicCurve) {
        const bell = Math.sin(Math.PI * t);
        if (midCurveX !== 0) x *= 1 + midCurveX * bell;
        if (midCurveZ !== 0) z *= 1 + midCurveZ * bell;
        if (calfRearCurve !== 0) {
          const calfBell = Math.sin(Math.PI * Math.pow(t, 0.72));
          if (z < 0) z *= 1 + calfRearCurve * 1.35 * calfBell;
          else z *= 1 + calfRearCurve * 0.45 * calfBell;
        }
        if (forearmContour !== 0) {
          const upperSwell = Math.sin(Math.PI * Math.pow(t, 0.62));
          const wristSlim = Math.pow(1 - t, 1.65);
          x *= 1 + forearmContour * 0.95 * upperSwell - forearmContour * 0.52 * wristSlim;
          z *= 1 + forearmContour * 0.72 * upperSwell - forearmContour * 0.24 * wristSlim;
        }
        if (bowAmt !== 0 && bowSideSign !== 0) {
          x += bowSideSign * bowAmt * Math.sin(Math.PI * Math.pow(t, 0.85));
        }
        if ((handArchAmt !== 0 || handDomeAmt !== 0 || handCupAmt !== 0) && handArchSide !== 0) {
          const dHere = Math.max(0.01, dBot + (dTop - dBot) * t);
          const zSigned = Math.max(-1, Math.min(1, z / (dHere * 0.5)));
          const zArchCoord = Math.min(1.15, Math.abs(zSigned - 0.14) / 1.14);
          const archProfile = Math.max(0, 1 - zArchCoord * zArchCoord);
          const isDorsal = x * handArchSide >= 0;
          const knuckleDrop = Math.pow(1 - t, 1.48);
          const midArchLift = Math.sin(Math.PI * Math.pow(t, 0.82));
          const knuckleCrest = Math.exp(-Math.pow((t - 0.16) / 0.18, 2));
          x += handArchSide * (handDomeAmt * 0.44 * midArchLift - handArchAmt * knuckleDrop);
          if (isDorsal) {
            x += handArchSide * (handDomeAmt * 0.84 * archProfile * (0.42 + 0.58 * midArchLift) + handDomeAmt * 0.36 * knuckleCrest * (0.45 + 0.55 * archProfile));
          } else {
            const cupDepth = handCupAmt > 0 ? handCupAmt : handDomeAmt * 0.72;
            const cupMask = Math.sin(Math.PI * Math.pow(t, 0.78)) * Math.max(0, 1 - zSigned * zSigned * 0.92);
            x += handArchSide * (cupDepth * 0.92 * cupMask + handDomeAmt * 0.28 * archProfile * midArchLift);
          }
          if (t < 0.32) {
            const rimT = (0.32 - t) / 0.32;
            const pinkSlope = zSigned < 0 ? -zSigned * 0.0046 : 0;
            y -= rimT * (0.0052 * archProfile - pinkSlope);
          }
        }
      }

      if (outerBevelAmt > 0 && outerBevelSide !== 0 && t > 0.68) {
        const topT = (t - 0.68) / 0.32;
        const outRatio = Math.max(0, Math.min(1, (x * outerBevelSide) / Math.max(0.01, wTop * 0.5) * 0.5 + 0.5));
        const chamfer = Math.pow(topT, 1.6) * Math.pow(outRatio, 1.5);
        y -= outerBevelAmt * chamfer;
        x -= outerBevelSide * outerBevelAmt * 0.62 * chamfer;
      }

      if (shoulderSlope > 0 && t > 0.68) {
        const topT = (t - 0.68) / 0.32;
        const lat = Math.min(1, Math.abs(x) / Math.max(0.01, wTop * 0.5));
        y -= shoulderSlope * Math.pow(lat, 1.8) * topT * topT;
        x *= 1 - 0.08 * topT * topT * lat;
      }

      outArr[outIdx]     = x;
      outArr[outIdx + 1] = y;
      outArr[outIdx + 2] = z;
    }

    const vertCount = numRings * ringN + 2; // +2 for bottom center & top center
    const botCenterIdx = numRings * ringN;
    const topCenterIdx = botCenterIdx + 1;
    const pos = new Float32Array(vertCount * 3);
    const nrm = new Float32Array(vertCount * 3);

    for (let ri = 0; ri < numRings; ri++) {
      const ry = ringsY[ri];
      const rRad = Math.max(1e-4, r + ringsOutset[ri]);
      const baseV = ri * ringN;
      for (let i = 0; i < ringN; i++) {
        const px = loopCx[i] + loopCos[i] * rRad;
        const pz = loopCz[i] + loopSin[i] * rRad;
        deformVertex(px, ry, pz, pos, (baseV + i) * 3);
      }
    }
    deformVertex(0, -halfH, 0, pos, botCenterIdx * 3);
    deformVertex(0,  halfH, 0, pos, topCenterIdx * 3);

    // Build guaranteed CCW outward triangle list
    const idxList = [];
    // Side & bevel quads
    for (let ri = 0; ri < numRings - 1; ri++) {
      const r0 = ri * ringN;
      const r1 = (ri + 1) * ringN;
      for (let i = 0; i < ringN; i++) {
        const next = (i + 1) % ringN;
        const a = r0 + i;
        const b = r0 + next;
        const c = r1 + i;
        const dIdx = r1 + next;
        idxList.push(a, b, dIdx, a, dIdx, c);
      }
    }
    // Bottom cap (-Y outward: botCenter -> next -> i)
    for (let i = 0; i < ringN; i++) {
      const next = (i + 1) % ringN;
      idxList.push(botCenterIdx, next, i);
    }
    // Top cap (+Y outward: topCenter -> i -> next)
    const topRingBase = (numRings - 1) * ringN;
    for (let i = 0; i < ringN; i++) {
      const next = (i + 1) % ringN;
      idxList.push(topCenterIdx, topRingBase + i, topRingBase + next);
    }

    // Accumulate area-weighted outward vertex normals
    for (let t = 0; t < idxList.length; t += 3) {
      const i0 = idxList[t] * 3;
      const i1 = idxList[t + 1] * 3;
      const i2 = idxList[t + 2] * 3;
      const e1x = pos[i1] - pos[i0];
      const e1y = pos[i1 + 1] - pos[i0 + 1];
      const e1z = pos[i1 + 2] - pos[i0 + 2];
      const e2x = pos[i2] - pos[i0];
      const e2y = pos[i2 + 1] - pos[i0 + 1];
      const e2z = pos[i2 + 2] - pos[i0 + 2];
      const fnx = e1y * e2z - e1z * e2y;
      const fny = e1z * e2x - e1x * e2z;
      const fnz = e1x * e2y - e1y * e2x;
      nrm[i0] += fnx; nrm[i0 + 1] += fny; nrm[i0 + 2] += fnz;
      nrm[i1] += fnx; nrm[i1 + 1] += fny; nrm[i1 + 2] += fnz;
      nrm[i2] += fnx; nrm[i2 + 1] += fny; nrm[i2 + 2] += fnz;
    }

    // Interleave [px, py, pz, nx, ny, nz]
    const vertices = new Float32Array(vertCount * 6);
    for (let i = 0; i < vertCount; i++) {
      const p3 = i * 3;
      const v6 = i * 6;
      let nx = nrm[p3];
      let ny = nrm[p3 + 1];
      let nz = nrm[p3 + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-8) {
        nx /= len; ny /= len; nz /= len;
      } else {
        nx = 0; ny = 1; nz = 0;
      }
      vertices[v6]     = pos[p3];
      vertices[v6 + 1] = pos[p3 + 1];
      vertices[v6 + 2] = pos[p3 + 2];
      vertices[v6 + 3] = nx;
      vertices[v6 + 4] = ny;
      vertices[v6 + 5] = nz;
    }

    const indices = new Uint16Array(idxList.length);
    for (let i = 0; i < idxList.length; i++) indices[i] = idxList[i];
    return { vertices, indices };
  }

  // Compute exact derived R16 body & outfit dimensions from sk (1:1 buildR16BlockyCharacter lines 13881-14528)
  function computeR16Metrics(sk, cfg) {
    const L = sk.landmarksY;
    const W = sk.widths;
    const LB = sk.limbLengths;
    const isMale = (cfg && cfg.bodyType ? cfg.bodyType : sk.bodyType) === "Male";
    const bw = cfg && Number.isFinite(cfg.bodyWidth) ? cfg.bodyWidth : DEFAULT_HERO_STATE.bodyWidth;
    const hs = cfg && Number.isFinite(cfg.headScale) ? cfg.headScale : DEFAULT_HERO_STATE.headScale;
    const isBare = !!(cfg && cfg.mannequinMode);
    const overlap = 0.018;
    const ls = Object.assign({}, LEG_SCULPT_DEFAULTS, (cfg && cfg.legSculpt) || {});

    const hipWS = Math.max(0.7, Math.min(1.5, Number(ls.hipWidth) || 1));
    const baseTorsoW = isMale ? W.shoulderHalfW * 1.44 : W.shoulderHalfW * 1.28;
    const baseTorsoD = W.shoulderHalfW * 0.78;
    const baseHipBotW = baseTorsoW * (isMale ? 0.98 : 1.28);
    const baseHipBotD = baseTorsoD * (isMale ? 0.96 : 1.10);
    const hipBotW = baseHipBotW * hipWS;
    const hipBotD = baseHipBotD * (1 + (hipWS - 1) * 0.65);
    const waistW = isMale ? baseTorsoW * 0.84 : baseHipBotW * 0.80;
    const waistD = isMale ? baseTorsoD * 0.86 : baseHipBotD * 0.86;
    const shoulderTopW = isMale ? baseTorsoW * 1.15 : baseHipBotW * 0.84;
    const shoulderTopD = isMale ? baseTorsoD * 1.05 : baseHipBotD * 0.88;

    const legW = isMale ? 0.124 * bw : Math.min(0.098 * bw, baseHipBotW * 0.39);
    const legD = legW * 1.02;
    const hipGapS = Math.max(0.65, Math.min(1.5, Number(ls.hipGap) || 1));
    const thighTopWS = Math.max(0.6, Math.min(1.6, Number(ls.thighTopWidth) || 1));
    const thighDS = Math.max(0.6, Math.min(1.6, Number(ls.thighDepth) || 1));
    const legClothPad = isBare ? 0 : (isMale ? 0.020 : 0.014);
    const thighTopW = legW * 1.02 * thighTopWS;
    const thighTopD = legD * 1.00 * thighDS;
    const clothThighTopW = thighTopW + legClothPad;
    const clothThighTopD = isBare ? thighTopD : legD * 1.02 * thighDS + legClothPad;
    const rawHipX = (hipBotW + (isBare ? 0 : 0.014)) * (isMale ? 0.26 : 0.265) * hipGapS;
    const hipXAbs = Math.max(rawHipX, clothThighTopW * 0.5 + 0.006);

    const bareThighOuterSpan = 2 * (hipXAbs + thighTopW * 0.5);
    const clothThighOuterSpan = 2 * (hipXAbs + clothThighTopW * 0.5);
    const pelvisBotW = Math.max(hipBotW, bareThighOuterSpan - 0.006);
    const pelvisBotD = hipBotD * 0.25 + (thighTopD + 0.002) * 0.75;
    const torsoTopY = L.waistY - L.pelvisY + 0.004;
    const pelvisBotY = -0.010;
    const lowerTorsoH = Math.max(0.076, torsoTopY - pelvisBotY);
    const lowerTorsoY = (torsoTopY + pelvisBotY) * 0.5;

    const upperTorsoH = Math.max(0.20, L.shoulderY - L.waistY) + overlap;
    const upperTorsoY = (upperTorsoH - overlap) * 0.5;

    const headR = sk.headRadius * (isMale ? 0.94 : 0.90);
    const headSize = headR * (isMale ? 1.92 : 1.88);
    const neckVisibleGap = headSize * (isMale ? 0.145 : 0.125);
    const headPivotY = Math.min(L.neckY - L.shoulderY, neckVisibleGap * 0.48);
    const headCenterLocalY = (neckVisibleGap - headPivotY) / hs + headSize * 0.5;
    const headWorldY = L.shoulderY + headPivotY + headCenterLocalY * hs;
    const neckTopY = headPivotY + (headCenterLocalY - headSize * 0.5 + 0.020) * hs;
    const neckBotY = -0.022;
    const neckH = Math.max(0.036, neckTopY - neckBotY);
    const neckW = headR * (isMale ? 0.72 : 0.62) * hs;

    const armW = (isMale ? 0.12 : 0.072) * bw;
    const armD = armW * 0.96;
    const uArmLen = LB.upperArmLen;
    const fArmLen = LB.forearmLen;
    const handLen = fArmLen * 0.25;
    const lowerArmLen = fArmLen - handLen;
    const shoulderX = (shoulderTopW + (isBare ? 0 : (isMale ? 0.022 : 0.012))) * 0.5 + armW * (isBare ? 0.42 : (isMale ? 0.48 : 0.37));

    const footH = Math.max(0.052, L.ankleY) + overlap * 0.5;
    const footLen = (isMale ? 0.205 : 0.168) * bw;

    return {
      isMale,
      isBare,
      hs,
      bw,
      overlap,
      ls,
      hipBotW,
      hipBotD,
      waistW,
      waistD,
      shoulderTopW,
      shoulderTopD,
      legW,
      legD,
      legClothPad,
      thighTopW,
      thighTopD,
      clothThighTopW,
      clothThighTopD,
      hipXAbs,
      clothThighOuterSpan,
      pelvisBotW,
      pelvisBotD,
      lowerTorsoH,
      lowerTorsoY,
      upperTorsoH,
      upperTorsoY,
      headR,
      headSize,
      neckVisibleGap,
      headPivotY,
      headCenterLocalY,
      headWorldY,
      neckTopY,
      neckBotY,
      neckH,
      neckW,
      armW,
      armD,
      uArmLen,
      fArmLen,
      handLen,
      lowerArmLen,
      shoulderX,
      footH,
      footLen,
    };
  }

  // Exact computeSkeleton() entry point using reference default Hero parameters (142cm, bodyWidth=1, 4.85 heads, Female, LEG_SCULPT_DEFAULTS)
  function computeSkeleton(overrides) {
    const cfg = overrides ? Object.assign({}, DEFAULT_HERO_STATE, overrides) : DEFAULT_HERO_STATE;
    const ls = overrides && overrides.legSculpt
      ? Object.assign({}, LEG_SCULPT_DEFAULTS, overrides.legSculpt)
      : LEG_SCULPT_DEFAULTS;
    const mp = (overrides && overrides.modelProps) || null;
    const sk = Biometrics.computeSkeletonPlan(cfg.heightCm, cfg.bodyWidth, cfg.headUnitsTall, cfg.bodyType, ls, mp);
    sk.r16 = computeR16Metrics(sk, cfg);
    return sk;
  }

  // Flared Greatsword profile functions (toram_morning_hq_grass.html lines 14775-14792)
  function bladeHalfWidthAt(t) {
    const ct = Math.max(0, Math.min(1, t));
    if (ct <= 0.54) {
      const u2 = ct / 0.54;
      return 0.148 - 0.066 * Math.sin(u2 * Math.PI * 0.5);
    }
    if (ct <= 0.83) {
      const u2 = (ct - 0.54) / 0.29;
      const s = u2 * u2 * (3 - 2 * u2);
      return 0.082 + 0.108 * s;
    }
    const u = Math.max(0, Math.min(1, (ct - 0.83) / 0.17));
    return Math.max(0.0008, 0.19 * Math.pow(Math.max(0, 1 - u), 0.84));
  }

  function bladeHalfThickAt(t) {
    const ct = Math.max(0, Math.min(1, t));
    return 0.0175 * (1 - 0.52 * Math.pow(ct, 1.55));
  }

  // Precomputed flared greatsword blade slices (zero-GC per frame)
  const BLADE_SLICES = [];
  const BLADE_SLICE_COUNT = 8;
  for (let i = 0; i < BLADE_SLICE_COUNT; i++) {
    const t0 = i / BLADE_SLICE_COUNT;
    const t1 = (i + 1) / BLADE_SLICE_COUNT;
    const tMid = (t0 + t1) * 0.5;
    const y0 = 0.13 + (1.21 - 0.13) * t0;
    const y1 = 0.13 + (1.21 - 0.13) * t1;
    const wOuter = bladeHalfWidthAt(tMid) * 2.0;
    const dOuter = bladeHalfThickAt(tMid) * 2.0;
    const flareMix = Math.max(0, (tMid - 0.65) / 0.35);
    const bevelInset = 0.029 + 0.019 * flareMix;
    const tipPinch = tMid > 0.84 ? Math.max(0.04, 1 - Math.pow((tMid - 0.84) / 0.16, 1.35)) : 1.0;
    const wInner = Math.max(0.004, (bladeHalfWidthAt(tMid) - bevelInset) * 2.0 * tipPinch);
    const dInner = dOuter * 0.98 + 0.004;
    BLADE_SLICES.push(Object.freeze({
      yMid: (y0 + y1) * 0.5,
      h: (y1 - y0) + 0.006,
      wOuter,
      dOuter,
      wInner,
      dInner,
      hasInner: tMid >= 0.02 && tMid <= 0.90 && wInner > 0.010,
      hasFuller: tMid >= 0.09 && tMid <= 0.84,
      fullerW: 0.022 * (1 - 0.62 * Math.pow(Math.max(0, (tMid - 0.09) / 0.75), 1.3)),
      fullerD: dOuter + 0.0068,
    }));
  }

  function create(helpers) {
    if (!helpers || typeof helpers.charMatChild !== "function" || typeof helpers.pushPartBox !== "function") {
      throw new Error("ToramHeroBodyOutfit.create requires helpers { charMatChild, pushPartBox, pushPartSphere, pushPartCylinder, pushPartTorus, hexToRgb3 }");
    }

    const charMatChild = helpers.charMatChild;
    const pushPartBox = helpers.pushPartBox;
    const pushPartSphere = helpers.pushPartSphere || helpers.pushPartBox;
    const pushPartCylinder = helpers.pushPartCylinder || helpers.pushPartBox;
    const pushPartTorus = helpers.pushPartTorus || helpers.pushPartBox;
    const registerCustomMesh = typeof helpers.registerCustomMesh === "function" ? helpers.registerCustomMesh : null;
    const pushPartCustomMesh = typeof helpers.pushPartCustomMesh === "function" ? helpers.pushPartCustomMesh : null;
    const hexToRgb3 = helpers.hexToRgb3 || function fallbackHexToRgb3(hex) {
      const h = String(hex || "#ffffff").replace("#", "");
      const n = parseInt(h, 16) || 0xffffff;
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    };

    function regMesh(meshData, maxInstances) {
      if (!registerCustomMesh || !pushPartCustomMesh) return -1;
      const id = registerCustomMesh(meshData, maxInstances);
      return (typeof id === "number" && id >= 0) ? id : -1;
    }

    function pushCustomOrBox(mId, parentMat, px, py, pz, rx, ry, rz, fbW, fbH, fbD, col, rim, emissive, inkScale, topGrad) {
      if (mId >= 0 && pushPartCustomMesh) {
        pushPartCustomMesh(mId, parentMat, px, py, pz, rx, ry, rz, 1, 1, 1, col, rim, emissive, inkScale, topGrad);
      } else {
        pushPartBox(parentMat, px, py, pz, rx, ry, rz, fbW, fbH, fbD, col, rim, emissive, inkScale, topGrad);
      }
    }

    // ---- 1C. BAKE & REGISTER 1:1 CUSTOM MESHES FROM DEFAULT SKELETON ----
    const bakedSk = computeSkeleton();
    const bR16 = bakedSk.r16;
    const bLB = bakedSk.limbLengths;
    const bIsMale = bR16.isMale;
    const bLs = bR16.ls;
    const bOverlap = bR16.overlap;

    // Head (exact createRobloxHeadGeo(headSize*1.04, headSize*1.02, headSize*1.02))
    const mIdHead = regMesh(
      buildRobloxHeadMesh(bR16.headSize * 1.04, bR16.headSize * 1.02, bR16.headSize * 1.02, 32, 24, null),
      4
    );

    // Lower torso & Belt (buildR16BlockyCharacter lines 13922-13930)
    const bClothPad = 0.020;
    const bClothPelvisBotW = Math.max(bR16.pelvisBotW + bClothPad, bR16.clothThighOuterSpan - 0.004);
    const bClothPelvisBotD = Math.max(bR16.pelvisBotD + bR16.legClothPad + 0.002, bR16.clothThighTopD + 0.002);
    const mIdLowerTorso = regMesh(
      buildTaperedBlockMesh(bClothPelvisBotW, bClothPelvisBotD, bR16.waistW + bClothPad, bR16.waistD + bClothPad, bR16.lowerTorsoH + 0.004, 0.026, 0.007, null),
      4
    );

    const bBeltH = 0.042;
    const bBeltW = bR16.waistW + bClothPad + 0.018;
    const bBeltD = bR16.waistD + bClothPad + 0.018;
    const mIdBelt = regMesh(
      buildTaperedBlockMesh(bBeltW * 1.03, bBeltD * 1.03, bBeltW, bBeltD, bBeltH, 0.014, 0.004, null),
      4
    );

    // Upper torso Shirt (exact shoulderSlope: 0.025 & pinched waist!) & Shirt Hem (lines 13945-13951)
    const bShirtPad = bIsMale ? 0.024 : 0.020;
    const bShirtH = bR16.upperTorsoH + 0.008;
    const bWaistPadMult = bIsMale ? 1.15 : 1.04;
    const mIdShirt = regMesh(
      buildTaperedBlockMesh(
        bR16.waistW + bShirtPad * bWaistPadMult,
        bR16.waistD + bShirtPad * bWaistPadMult,
        bR16.shoulderTopW + bShirtPad,
        bR16.shoulderTopD + bShirtPad,
        bShirtH,
        0.028,
        0.008,
        { shoulderSlope: bIsMale ? 0.015 : 0.025 }
      ),
      4
    );

    const bHemW = bR16.waistW + bShirtPad * (bIsMale ? 1.38 : 1.18);
    const bHemD = bR16.waistD + bShirtPad * (bIsMale ? 1.38 : 1.18);
    const mIdShirtHem = regMesh(
      buildTaperedBlockMesh(bHemW * 1.04, bHemD * 1.04, bHemW, bHemD, 0.026, 0.018, 0.004, null),
      4
    );

    // Neck & AO_NeckCastShadow (lines 13989-13991)
    const mIdNeck = regMesh(
      buildTaperedBlockMesh(bR16.neckW * 1.12, bR16.neckW * 1.06, bR16.neckW * 0.94, bR16.neckW * 0.92, bR16.neckH, 0.016, 0.005, null),
      4
    );
    const bNeckShadowH = bR16.neckH * 0.52;
    const mIdNeckShadow = regMesh(
      buildTaperedBlockMesh(bR16.neckW * 1.05, bR16.neckW * 1.02, bR16.neckW * 0.98, bR16.neckW * 0.96, bNeckShadowH, 0.014, 0.002, null),
      4
    );

    // Arms: Cloth_Sleeve (L/R asymmetric outerBevelSide), Cloth_SleeveCuff, Body_LowerArm (L/R asymmetric bowSideSign) (lines 14363-14393)
    const bArmW = bR16.armW;
    const bArmD = bR16.armD;
    const bSlvPad = bIsMale ? 0.022 : 0.011;
    const bSlvH = bR16.uArmLen * 0.84 + bOverlap * 0.62;
    const bSlvBotMult = bIsMale ? 1.08 : 0.98;
    const bSlvTopMult = bIsMale ? 0.94 : 0.90;
    const bSlvBevelAmt = bIsMale ? 0.018 : 0.024;
    const mIdSleeveL = regMesh(
      buildTaperedBlockMesh(
        bArmW * bSlvBotMult + bSlvPad,
        bArmD * (bSlvBotMult - 0.02) + bSlvPad,
        bArmW * bSlvTopMult + bSlvPad * 0.55,
        bArmD * bSlvTopMult + bSlvPad * 0.50,
        bSlvH, 0.007, 0.004,
        { outerBevelSide: 1, outerBevelAmt: bSlvBevelAmt }
      ),
      4
    );
    const mIdSleeveR = regMesh(
      buildTaperedBlockMesh(
        bArmW * bSlvBotMult + bSlvPad,
        bArmD * (bSlvBotMult - 0.02) + bSlvPad,
        bArmW * bSlvTopMult + bSlvPad * 0.55,
        bArmD * bSlvTopMult + bSlvPad * 0.50,
        bSlvH, 0.007, 0.004,
        { outerBevelSide: -1, outerBevelAmt: bSlvBevelAmt }
      ),
      4
    );

    const bCuffMult = bIsMale ? 1.12 : 1.03;
    const mIdSleeveCuff = regMesh(
      buildTaperedBlockMesh(
        bArmW * bCuffMult + bSlvPad,
        bArmD * bCuffMult + bSlvPad,
        bArmW * (bCuffMult - 0.02) + bSlvPad,
        bArmD * (bCuffMult - 0.02) + bSlvPad,
        0.020, 0.006, 0.003, null
      ),
      4
    );

    const bLBlockH = Math.max(0.08, bR16.lowerArmLen) + bOverlap * 0.35;
    const bForearmCornerR = Math.min(0.015, bArmW * 0.24);
    const mIdLowerArmL = regMesh(
      buildTaperedBlockMesh(
        bArmW * 0.46, bArmD * 0.60, bArmW * 0.78, bArmD * 0.80,
        bLBlockH, bForearmCornerR, 0.004,
        { forearmContour: 0.14, bowSideSign: 1, bowAmt: 0.004 }
      ),
      4
    );
    const mIdLowerArmR = regMesh(
      buildTaperedBlockMesh(
        bArmW * 0.46, bArmD * 0.60, bArmW * 0.78, bArmD * 0.80,
        bLBlockH, bForearmCornerR, 0.004,
        { forearmContour: 0.14, bowSideSign: -1, bowAmt: 0.004 }
      ),
      4
    );

    // UpperArm inner bare skin (r16-builder.js L1764-1767) & Wristband cuff (L1815)
    const bUBlockH = Math.max(0.09, bR16.uArmLen * 0.90) + bOverlap;
    const bUBlockBevelAmt = bIsMale ? 0.022 : 0.034;
    const mIdUpperArmL = regMesh(
      buildTaperedBlockMesh(
        bArmW * 0.78, bArmD * 0.80, bArmW * 0.78, bArmD * 0.80,
        bUBlockH, Math.min(0.014, bArmW * 0.20), 0.004,
        { midCurveX: 0.06, midCurveZ: 0.05, outerBevelSide: 1, outerBevelAmt: bUBlockBevelAmt }
      ),
      4
    );
    const mIdUpperArmR = regMesh(
      buildTaperedBlockMesh(
        bArmW * 0.78, bArmD * 0.80, bArmW * 0.78, bArmD * 0.80,
        bUBlockH, Math.min(0.014, bArmW * 0.20), 0.004,
        { midCurveX: 0.06, midCurveZ: 0.05, outerBevelSide: -1, outerBevelAmt: bUBlockBevelAmt }
      ),
      4
    );
    const mIdWristband = regMesh(
      buildTaperedBlockMesh(
        bArmW * 0.59, bArmD * 0.72, bArmW * 0.65, bArmD * 0.76,
        0.020, Math.min(0.011, bArmW * 0.18), 0.003, null
      ),
      4
    );

    // Legs & Boots: Cloth_UpperLeg (L/R asymmetric outerBevelSide), Cloth_LowerLeg, Cloth_BootCollar, Cloth_Boot, Cloth_BootSole (lines 14443-14526)
    const bLegW = bR16.legW;
    const bLegD = bR16.legD;
    const bPPad = bR16.legClothPad;
    const bThighCurve = Number(bLs.thighCurve) || 0;
    const bKneeWS = Math.max(0.55, Math.min(1.55, Number(bLs.kneeWidth) || 1));
    const bKneeDS = Math.max(0.55, Math.min(1.55, Number(bLs.kneeDepth) || 1));
    const bAnkleWS = Math.max(0.40, Math.min(1.60, Number(bLs.ankleTaper) || 1));
    const bAnkleDS = Math.max(0.40, Math.min(1.60, Number(bLs.ankleDepth) || 1));
    const bCalfDS = Math.max(0.60, Math.min(1.60, Number(bLs.shinCalfDepth) || 1));
    const bCalfCurve = Number(bLs.calfCurve) || 0;
    const bCalfRearAmt = bCalfCurve + (bCalfDS - 1) * 0.28;
    const bTrouserLenS = Math.max(0.42, Math.min(1.10, Number(bLs.trouserLen) || 1));
    const bFootWS = Math.max(0.68, Math.min(1.50, Number(bLs.footWidth) || 1));
    const bFootLS = Math.max(0.68, Math.min(1.50, Number(bLs.footLength) || 1));

    const bULegH = Math.max(0.14, bLB.thighLen) + bOverlap * 0.85;
    const mIdUpperLegL = regMesh(
      buildTaperedBlockMesh(
        bLegW * 0.86 * bKneeWS + bPPad,
        bLegD * 0.88 * bKneeDS + bPPad,
        bR16.clothThighTopW,
        bR16.clothThighTopD,
        bULegH, 0.022, 0.005,
        { midCurveX: bThighCurve, midCurveZ: bThighCurve * 0.75, outerBevelSide: 1, outerBevelAmt: 0.012 }
      ),
      4
    );
    const mIdUpperLegR = regMesh(
      buildTaperedBlockMesh(
        bLegW * 0.86 * bKneeWS + bPPad,
        bLegD * 0.88 * bKneeDS + bPPad,
        bR16.clothThighTopW,
        bR16.clothThighTopD,
        bULegH, 0.022, 0.005,
        { midCurveX: bThighCurve, midCurveZ: bThighCurve * 0.75, outerBevelSide: -1, outerBevelAmt: 0.012 }
      ),
      4
    );

    const bTrH = bLB.shinLen * Math.min(1.02, 0.88 * bTrouserLenS);
    const bTrT = Math.max(0, Math.min(1, bTrH / Math.max(0.01, bLB.shinLen) / 0.88));
    const bCKneeW = bLegW * 0.86 * bKneeWS;
    const bCKneeD = bLegD * 0.88 * (bKneeDS * 0.65 + bCalfDS * 0.35);
    const bCAnkleW = bLegW * 0.62 * bAnkleWS;
    const bCAnkleD = bLegD * 0.64 * bAnkleDS;
    const bTrBotW = bCKneeW * (1 - bTrT) + bCAnkleW * bTrT;
    const bTrBotD = bCKneeD * (1 - bTrT) + bCAnkleD * bTrT;
    const mIdLowerLeg = regMesh(
      buildTaperedBlockMesh(
        bTrBotW + bPPad, bTrBotD + bPPad,
        bCKneeW + bPPad, bCKneeD + bPPad,
        bTrH, 0.017, 0.005,
        { midCurveX: bCalfCurve * 0.45 * bTrT, calfRearCurve: bCalfRearAmt * bTrT }
      ),
      4
    );

    const bEffFootW = bLegW * bFootWS;
    const bEffFootL = bR16.footLen * bFootLS;
    const bColTopW = bLegW * 0.58 * bAnkleWS + 0.010;
    const bColTopD = bLegD * 0.60 * bAnkleDS + 0.010;
    const bColBotW = bLegW * 0.72 * (0.45 * bAnkleWS + 0.55 * bFootWS) + 0.010;
    const bColBotD = bLegD * 0.74 * (0.45 * bAnkleDS + 0.55 * bFootLS) + 0.010;
    const mIdBootCollar = regMesh(
      buildTaperedBlockMesh(bColBotW, bColBotD, bColTopW, bColTopD, 0.044, 0.012, 0.004, null),
      4
    );

    const bBPad = 0.018;
    const bSoleH = 0.020 * Math.max(0.80, Math.min(1.35, Number(bLs.bootHeight) || 1));
    const bBootUpperH = Math.max(0.036, bR16.footH + 0.006 - bSoleH + 0.002);
    const mIdBootUpper = regMesh(
      buildTaperedBlockMesh(
        bEffFootW * 1.01 + bBPad, bEffFootL * 1.01 + bBPad,
        bEffFootW * 0.82 + bBPad, bEffFootL * 0.80 + bBPad,
        bBootUpperH, 0.014, 0.008, null
      ),
      4
    );
    const mIdBootSole = regMesh(
      buildTaperedBlockMesh(
        bEffFootW * 1.12 + bBPad, bEffFootL * 1.10 + bBPad,
        bEffFootW * 1.09 + bBPad, bEffFootL * 1.08 + bBPad,
        bSoleH, 0.012, 0.004, null
      ),
      4
    );

    // Hands: 1:1 Sculpted Tapered Meshes (buildStylizedBlockyHand lines 10150-10487)
    // Pre-registered for Left (sideSign = +1) and Right (sideSign = -1) with exact handArchSide/handArchAmt/handDomeAmt/handCupAmt
    const bHandLen = bR16.handLen;
    const bPianistErg = true;
    const bHScale = 1.12;
    const bPWidth = 1.14;
    const bFLenMul = 1.16;
    const bFThickMul = 0.94;
    const bThickScale = Math.pow(bHScale, 0.55);
    const bPalmH = Math.max(0.044, bHandLen * 0.85 * bHScale) + bOverlap * 0.35;
    const bPalmTopX = bArmW * (bIsMale ? 0.39 : 0.35) * bThickScale;
    const bPalmBotX = bArmW * (bIsMale ? 0.32 : 0.29) * bThickScale;
    const bPalmTopZ = bArmD * (bIsMale ? 0.66 : 0.62) * bHScale * bPWidth;
    const bPalmBotZ = bArmD * (bIsMale ? 0.98 : 0.94) * bHScale * bPWidth;
    const bPalmArchAmt = bPalmBotX * 0.48;
    const bPalmDomeAmt = bPalmBotX * 0.36;
    const bPalmCupAmt  = bPalmBotX * 0.34;
    const bPalmCornerR = Math.min(0.0088, bPalmBotX * 0.36);

    const mIdHandPalmL = regMesh(
      buildTaperedBlockMesh(bPalmBotX, bPalmBotZ, bPalmTopX, bPalmTopZ, bPalmH, bPalmCornerR, 0.0034, {
        handArchSide: 1,
        handArchAmt: bPalmArchAmt,
        handDomeAmt: bPalmDomeAmt,
        handCupAmt: bPalmCupAmt,
      }),
      2
    );
    const mIdHandPalmR = regMesh(
      buildTaperedBlockMesh(bPalmBotX, bPalmBotZ, bPalmTopX, bPalmTopZ, bPalmH, bPalmCornerR, 0.0034, {
        handArchSide: -1,
        handArchAmt: bPalmArchAmt,
        handDomeAmt: bPalmDomeAmt,
        handCupAmt: bPalmCupAmt,
      }),
      2
    );

    const mIdGloveCuff = regMesh(
      buildTaperedBlockMesh(
        bPalmTopX * 1.13, bPalmTopZ * 1.09,
        bPalmTopX * 1.15, bPalmTopZ * 1.11,
        0.014, Math.min(0.007, bPalmTopX * 0.28), 0.002, null
      ),
      4
    );

    const mIdKnuckleStrapL = regMesh(
      buildTaperedBlockMesh(
        bPalmBotX * 0.18, bPalmBotZ * 0.84,
        bPalmBotX * 0.18, bPalmBotZ * 0.84,
        0.009, 0.003, 0.0018,
        { handArchSide: 1, handArchAmt: 0, handDomeAmt: bPalmDomeAmt * 0.95 }
      ),
      2
    );
    const mIdKnuckleStrapR = regMesh(
      buildTaperedBlockMesh(
        bPalmBotX * 0.18, bPalmBotZ * 0.84,
        bPalmBotX * 0.18, bPalmBotZ * 0.84,
        0.009, 0.003, 0.0018,
        { handArchSide: -1, handArchAmt: 0, handDomeAmt: bPalmDomeAmt * 0.95 }
      ),
      2
    );

    // Thenar, ThumbWeb & Hypothenar sculpted palm pads (lines 10271-10315)
    const bThenarH = bPalmH * 0.65;
    const bThenarBotX = bPalmBotX * 0.90;
    const bThenarTopX = bPalmTopX * 0.76;
    const bThenarBotZ = bPalmBotZ * 0.43;
    const bThenarTopZ = bPalmTopZ * 0.32;
    const bThenarCornerR = Math.min(0.0092, bThenarBotX * 0.44);
    const mIdHandThenarL = regMesh(
      buildTaperedBlockMesh(bThenarBotX, bThenarBotZ, bThenarTopX, bThenarTopZ, bThenarH, bThenarCornerR, 0.0032, {
        midCurveX: 0.16,
        midCurveZ: 0.18,
        handArchSide: 1,
        handArchAmt: bPalmArchAmt * 0.48,
        handDomeAmt: bPalmDomeAmt * 0.18,
      }),
      2
    );
    const mIdHandThenarR = regMesh(
      buildTaperedBlockMesh(bThenarBotX, bThenarBotZ, bThenarTopX, bThenarTopZ, bThenarH, bThenarCornerR, 0.0032, {
        midCurveX: 0.16,
        midCurveZ: 0.18,
        handArchSide: -1,
        handArchAmt: bPalmArchAmt * 0.48,
        handDomeAmt: bPalmDomeAmt * 0.18,
      }),
      2
    );

    const mIdThumbWeb = regMesh(
      buildTaperedBlockMesh(
        bPalmBotX * 0.56, bPalmBotZ * 0.27,
        bPalmBotX * 0.70, bPalmBotZ * 0.32,
        bPalmH * 0.31, Math.min(0.0072, bPalmBotX * 0.36), 0.0026, null
      ),
      4
    );

    const bHypoH = bPalmH * 0.62;
    const bHypoCornerR = Math.min(0.0072, bPalmBotX * 0.38);
    const mIdHandHypoL = regMesh(
      buildTaperedBlockMesh(
        bPalmBotX * 0.62, bPalmBotZ * 0.26,
        bPalmTopX * 0.58, bPalmTopZ * 0.24,
        bHypoH, bHypoCornerR, 0.0026,
        {
          midCurveX: 0.14,
          midCurveZ: 0.10,
          handArchSide: 1,
          handArchAmt: bPalmArchAmt * 0.44,
          handDomeAmt: bPalmDomeAmt * 0.12,
        }
      ),
      2
    );
    const mIdHandHypoR = regMesh(
      buildTaperedBlockMesh(
        bPalmBotX * 0.62, bPalmBotZ * 0.26,
        bPalmTopX * 0.58, bPalmTopZ * 0.24,
        bHypoH, bHypoCornerR, 0.0026,
        {
          midCurveX: 0.14,
          midCurveZ: 0.10,
          handArchSide: -1,
          handArchAmt: bPalmArchAmt * 0.44,
          handDomeAmt: bPalmDomeAmt * 0.12,
        }
      ),
      2
    );

    // 3-segment sculpted tapered Thumb (HandThumbMeta, HandThumbProx, HandThumbDist — lines 10264-10394)
    const bFingerTotalLen = Math.max(0.045, bHandLen * 0.86 * bHScale) * bFLenMul;
    const bThumbLen = bFingerTotalLen * (bPianistErg ? 0.81 : 0.75);
    const bThumbSeg1H = bThumbLen * 0.41;
    const bThumbSeg2H = bThumbLen * 0.34;
    const bThumbSeg3H = bThumbLen * 0.29;
    const bThumbW = Math.max(0.0108, bPalmBotX * 0.60 * bFThickMul);
    const bThumbD = Math.max(0.0118, (bPalmBotZ / Math.sqrt(Math.max(0.75, bPWidth))) * 0.255 * bFThickMul);

    const mIdThumbMeta = regMesh(
      buildTaperedBlockMesh(
        bThumbW * 0.94, bThumbD * 0.96,
        bThumbW * 1.20, bThumbD * 1.34,
        bThumbSeg1H * 1.14, Math.min(0.0046, bThumbW * 0.34), 0.0026,
        { midCurveX: 0.08, midCurveZ: 0.12 }
      ),
      4
    );
    const mIdThumbProx = regMesh(
      buildTaperedBlockMesh(
        bThumbW * 0.78, bThumbD * 0.82,
        bThumbW * 0.94, bThumbD * 0.98,
        bThumbSeg2H * 1.06, Math.min(0.0042, bThumbW * 0.32), 0.0024,
        { midCurveX: 0.03, midCurveZ: 0.04 }
      ),
      4
    );
    const mIdThumbDist = regMesh(
      buildTaperedBlockMesh(
        bThumbW * 0.44, bThumbD * 0.54,
        bThumbW * 0.78, bThumbD * 0.84,
        bThumbSeg3H * 1.04, Math.min(0.0046, bThumbW * 0.36), 0.0034,
        { midCurveX: 0.04, midCurveZ: 0.05 }
      ),
      4
    );

    // 4-finger x 3-segment sculpted tapered phalanges (Index, Middle, Ring, Pinky — lines 10395-10487)
    const bBaseFingerThick = Math.max(0.0074, bPalmBotX * 0.44 * bFThickMul);
    const bBaseFingerWidthZ = Math.max(0.0080, (bPalmBotZ * 0.88 / 4.55) * (0.45 + 0.55 * bFThickMul));
    const mIdFingerProx = [-1, -1, -1, -1];
    const mIdFingerMid  = [-1, -1, -1, -1];
    const mIdFingerDist = [-1, -1, -1, -1];
    for (let i = 0; i < 4; i++) {
      const spec = FINGER_LAYOUT[i];
      const effLenMul = (bPianistErg && i === 3) ? 0.83 : ((bPianistErg && i === 0) ? 0.95 : spec.lenMul);
      const fLen = bFingerTotalLen * effLenMul;
      const seg1H = fLen * 0.46;
      const seg2H = fLen * 0.32;
      const seg3H = fLen * 0.24;
      const fX = bBaseFingerThick * spec.rMul;
      const fZ = bBaseFingerWidthZ * spec.rMul;
      mIdFingerProx[i] = regMesh(
        buildTaperedBlockMesh(fX * 0.86, fZ * 0.88, fX * 1.00, fZ * 0.98, seg1H * 1.04, 0.0032, 0.0018, null),
        4
      );
      mIdFingerMid[i] = regMesh(
        buildTaperedBlockMesh(fX * 0.74, fZ * 0.78, fX * 0.86, fZ * 0.88, seg2H * 1.06, 0.0028, 0.0017, null),
        4
      );
      mIdFingerDist[i] = regMesh(
        buildTaperedBlockMesh(fX * 0.56, fZ * 0.62, fX * 0.73, fZ * 0.77, seg3H * 1.05, 0.0026, 0.0018, null),
        4
      );
    }

    // Exact 1:1 Reference Palette (toram_morning_hq_grass.html state + buildR16BlockyCharacter + attachLeftChainHook + buildFlaredGreatsword)
    // =========================================================================
    // 1:1 PROCEDURAL FABRIC TEXTURES (createR16OutfitTextures, toram_morning_hq_grass.html L12899-13052)
    // Generates 5 Canvas2D 256x256 textures uploaded to WebGPU Texture2DArray:
    //   Layer 0 (-2.0): shirtTex      — woven cream fabric, creases, V-neck, placket, 3 gold buttons, pocket, hem stitches
    //   Layer 1 (-3.0): sleeveTex     — woven cream fabric, accent cuff, dashed stitches (also used for shirt back/sides)
    //   Layer 2 (-4.0): beltPantsTex  — charcoal woven trousers, leather waistband, dashed curved pocket seams
    //   Layer 3 (-5.0): trouserTex    — charcoal woven leg fabric, vertical dashed side seam, dark ankle cuff
    //   Layer 4 (-6.0): bootTex       — tan leather weave, dark sole, welt, top cuff, tongue, 4 cream laces
    // =========================================================================
    function createR16OutfitTextures(priHex, secHex, accHex) {
      function mkCanvas(w, h) {
        const c = document.createElement("canvas");
        c.width = w || 256;
        c.height = h || 256;
        return { c, ctx: c.getContext("2d"), w: c.width, h: c.height };
      }

      function addFabricWeave(ctx, w, h, alpha) {
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255," + (alpha * 0.55) + ")";
        for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 1);
        ctx.fillStyle = "rgba(0,0,0," + (alpha * 0.45) + ")";
        for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 1, h);
        ctx.restore();
      }

      // Layer 0: Shirt Front (V-neck, placket, 3 gold buttons, chest pocket, waist creases, hem band)
      const sh = mkCanvas(256, 256);
      sh.ctx.fillStyle = priHex;
      sh.ctx.fillRect(0, 0, sh.w, sh.h);
      addFabricWeave(sh.ctx, sh.w, sh.h, 0.05);
      const shGrad = sh.ctx.createLinearGradient(0, 0, 0, sh.h);
      shGrad.addColorStop(0, "rgba(255,255,255,0.06)");
      shGrad.addColorStop(0.5, "rgba(0,0,0,0.0)");
      shGrad.addColorStop(1, "rgba(0,0,0,0.12)");
      sh.ctx.fillStyle = shGrad;
      sh.ctx.fillRect(0, 0, sh.w, sh.h);
      sh.ctx.fillStyle = accHex;
      sh.ctx.fillRect(0, sh.h - 18, sh.w, 8);
      sh.ctx.strokeStyle = "rgba(255,255,255,0.30)";
      sh.ctx.lineWidth = 2;
      sh.ctx.setLineDash([7, 5]);
      sh.ctx.beginPath();
      sh.ctx.moveTo(0, sh.h - 14);
      sh.ctx.lineTo(sh.w, sh.h - 14);
      sh.ctx.stroke();
      sh.ctx.setLineDash([]);
      sh.ctx.strokeStyle = "rgba(70,60,50,0.16)";
      sh.ctx.lineWidth = 2.5;
      for (let i = 0; i < 3; i++) {
        const cy = sh.h * (0.48 + i * 0.14);
        sh.ctx.beginPath();
        sh.ctx.moveTo(sh.w * 0.14, cy);
        sh.ctx.quadraticCurveTo(sh.w * 0.5, cy + 7, sh.w * 0.86, cy - 3);
        sh.ctx.stroke();
      }
      sh.ctx.fillStyle = "#3b3733";
      sh.ctx.beginPath();
      sh.ctx.moveTo(sh.w * 0.36, 0);
      sh.ctx.lineTo(sh.w * 0.50, sh.h * 0.24);
      sh.ctx.lineTo(sh.w * 0.64, 0);
      sh.ctx.closePath();
      sh.ctx.fill();
      sh.ctx.strokeStyle = accHex;
      sh.ctx.lineWidth = 7;
      sh.ctx.beginPath();
      sh.ctx.moveTo(sh.w * 0.35, 0);
      sh.ctx.lineTo(sh.w * 0.50, sh.h * 0.25);
      sh.ctx.lineTo(sh.w * 0.65, 0);
      sh.ctx.stroke();
      sh.ctx.fillStyle = "rgba(0,0,0,0.08)";
      sh.ctx.fillRect(sh.w * 0.475, sh.h * 0.24, sh.w * 0.05, sh.h * 0.68);
      const btnYs = [0.36, 0.54, 0.72];
      for (let bi = 0; bi < btnYs.length; bi++) {
        const py = btnYs[bi];
        sh.ctx.fillStyle = "#b48a4e";
        sh.ctx.beginPath();
        sh.ctx.arc(sh.w * 0.50, sh.h * py, 5.5, 0, Math.PI * 2);
        sh.ctx.fill();
        sh.ctx.fillStyle = "#f3d59b";
        sh.ctx.beginPath();
        sh.ctx.arc(sh.w * 0.495, sh.h * py - 1.5, 2.0, 0, Math.PI * 2);
        sh.ctx.fill();
      }
      sh.ctx.fillStyle = "rgba(0,0,0,0.06)";
      sh.ctx.fillRect(sh.w * 0.60, sh.h * 0.36, sh.w * 0.14, sh.h * 0.15);
      sh.ctx.fillStyle = accHex;
      sh.ctx.fillRect(sh.w * 0.60, sh.h * 0.36, sh.w * 0.14, 5);

      // Layer 1: Sleeve & Shirt Back/Sides (clean woven cream + accent cuff + dashed stitches)
      const sl = mkCanvas(256, 256);
      sl.ctx.fillStyle = priHex;
      sl.ctx.fillRect(0, 0, sl.w, sl.h);
      addFabricWeave(sl.ctx, sl.w, sl.h, 0.05);
      const slGrad = sl.ctx.createLinearGradient(0, 0, 0, sl.h);
      slGrad.addColorStop(0, "rgba(255,255,255,0.05)");
      slGrad.addColorStop(1, "rgba(0,0,0,0.12)");
      sl.ctx.fillStyle = slGrad;
      sl.ctx.fillRect(0, 0, sl.w, sl.h);
      sl.ctx.fillStyle = accHex;
      sl.ctx.fillRect(0, sl.h - 24, sl.w, 14);
      sl.ctx.strokeStyle = "rgba(255,255,255,0.28)";
      sl.ctx.lineWidth = 2;
      sl.ctx.setLineDash([6, 4]);
      sl.ctx.beginPath();
      sl.ctx.moveTo(0, sl.h - 17);
      sl.ctx.lineTo(sl.w, sl.h - 17);
      sl.ctx.stroke();
      sl.ctx.setLineDash([]);

      // Layer 2: Pelvis / Belt-Pants (charcoal weave + leather waistband + curved pocket seams)
      const bp = mkCanvas(256, 256);
      bp.ctx.fillStyle = secHex;
      bp.ctx.fillRect(0, 0, bp.w, bp.h);
      addFabricWeave(bp.ctx, bp.w, bp.h, 0.045);
      const bpGrad = bp.ctx.createLinearGradient(0, 0, 0, bp.h);
      bpGrad.addColorStop(0, "rgba(0,0,0,0.18)");
      bpGrad.addColorStop(0.5, "rgba(255,255,255,0.04)");
      bpGrad.addColorStop(1, "rgba(0,0,0,0.16)");
      bp.ctx.fillStyle = bpGrad;
      bp.ctx.fillRect(0, 0, bp.w, bp.h);
      bp.ctx.fillStyle = "#3a281c";
      bp.ctx.fillRect(0, 0, bp.w, 24);
      bp.ctx.fillStyle = "rgba(0,0,0,0.22)";
      bp.ctx.fillRect(0, 24, bp.w, 6);
      bp.ctx.strokeStyle = "rgba(255,255,255,0.16)";
      bp.ctx.lineWidth = 2.5;
      bp.ctx.setLineDash([6, 5]);
      bp.ctx.beginPath();
      bp.ctx.moveTo(bp.w * 0.14, 34);
      bp.ctx.quadraticCurveTo(bp.w * 0.24, 96, bp.w * 0.14, 140);
      bp.ctx.moveTo(bp.w * 0.86, 34);
      bp.ctx.quadraticCurveTo(bp.w * 0.76, 96, bp.w * 0.86, 140);
      bp.ctx.stroke();
      bp.ctx.setLineDash([]);

      // Layer 3: Trousers (charcoal weave + vertical dashed side seam + dark ankle cuff)
      const tr = mkCanvas(256, 256);
      tr.ctx.fillStyle = secHex;
      tr.ctx.fillRect(0, 0, tr.w, tr.h);
      addFabricWeave(tr.ctx, tr.w, tr.h, 0.045);
      const trGrad = tr.ctx.createLinearGradient(0, 0, 0, tr.h);
      trGrad.addColorStop(0, "rgba(255,255,255,0.05)");
      trGrad.addColorStop(0.6, "rgba(0,0,0,0.0)");
      trGrad.addColorStop(1, "rgba(0,0,0,0.18)");
      tr.ctx.fillStyle = trGrad;
      tr.ctx.fillRect(0, 0, tr.w, tr.h);
      tr.ctx.strokeStyle = "rgba(255,255,255,0.14)";
      tr.ctx.lineWidth = 2.2;
      tr.ctx.setLineDash([6, 5]);
      tr.ctx.beginPath();
      tr.ctx.moveTo(tr.w * 0.10, 0);
      tr.ctx.lineTo(tr.w * 0.10, tr.h - 24);
      tr.ctx.stroke();
      tr.ctx.setLineDash([]);
      tr.ctx.fillStyle = "rgba(0,0,0,0.22)";
      tr.ctx.fillRect(0, tr.h - 22, tr.w, 22);
      tr.ctx.fillStyle = "rgba(255,255,255,0.10)";
      tr.ctx.fillRect(0, tr.h - 22, tr.w, 2);

      // Layer 4: Boot Upper (tan leather weave + dark sole + welt + cuff + tongue + 4 cream laces)
      const bt = mkCanvas(256, 256);
      bt.ctx.fillStyle = accHex;
      bt.ctx.fillRect(0, 0, bt.w, bt.h);
      addFabricWeave(bt.ctx, bt.w, bt.h, 0.04);
      bt.ctx.fillStyle = "#2a2420";
      bt.ctx.fillRect(0, bt.h - 46, bt.w, 46);
      bt.ctx.fillStyle = "#473d36";
      bt.ctx.fillRect(0, bt.h - 48, bt.w, 4);
      bt.ctx.fillStyle = "#634f3d";
      bt.ctx.fillRect(0, 0, bt.w, 34);
      bt.ctx.fillStyle = "#33251c";
      bt.ctx.fillRect(bt.w * 0.40, 26, bt.w * 0.20, bt.h * 0.46);
      bt.ctx.fillStyle = "#e5d8c5";
      const laceYs = [0.18, 0.29, 0.40, 0.51];
      for (let li = 0; li < laceYs.length; li++) {
        bt.ctx.fillRect(bt.w * 0.42, bt.h * laceYs[li], bt.w * 0.16, 6);
      }

      return [sh.c, sl.c, bp.c, tr.c, bt.c];
    }

    const TEX_SHIRT = -2.0;
    const TEX_SLEEVE = -3.0;
    const TEX_BELTP = -4.0;
    const TEX_TROUS = -5.0;
    const TEX_BOOT = -6.0;

    if (typeof helpers.setOutfitTextures === "function" && typeof document !== "undefined") {
      helpers.setOutfitTextures(createR16OutfitTextures("#dfd8c8", "#2d3138", "#8c7a64"));
    }

    const PAL = Object.freeze({
      skin:             hexToRgb3("#f7cbb0"),
      skinShadow:       hexToRgb3("#c9927c"),
      shirt:            hexToRgb3("#dfd8c8"),
      shirtPlacket:     hexToRgb3("#cec5b2"),
      shirtVInner:      hexToRgb3("#3b3733"),
      accent:           hexToRgb3("#8c7a64"),
      pocketTrim:       hexToRgb3("#756655"),
      collar:           hexToRgb3("#34302d"),
      leather:          hexToRgb3("#4a3222"),
      darkLeather:      hexToRgb3("#2c221c"),
      gold:             hexToRgb3("#d4a853"),
      pants:            hexToRgb3("#2d3138"),
      pantsSeam:        hexToRgb3("#3d434d"),
      aoShadow:         hexToRgb3("#161022"),
      aoDeep:           hexToRgb3("#0c0814"),
      bootUpper:        hexToRgb3("#8c7a64"),
      bootTongue:       hexToRgb3("#33251c"),
      bootLace:         hexToRgb3("#e5d8c5"),
      bootSole:         hexToRgb3("#2c221c"),
      gloveBase:        hexToRgb3("#2c221c"),
      gloveTrim:        hexToRgb3("#4a3222"),
      gauntletPlate:    hexToRgb3("#7b8494"),
      // Left Chain Hook (attachLeftChainHook lines 15350-15353, 15376, 15407, 19173)
      darkSteel:        hexToRgb3("#3f3f46"),
      linkSteel:        hexToRgb3("#52525b"),
      bladeSteel:       hexToRgb3("#e2e8f0"),
      wrapCrimson:      hexToRgb3("#be123c"),
      coreGlow:         hexToRgb3("#ff2e66"), // 16723622
      coreCooldown:     hexToRgb3("#3f3f46"), // 4144966
      // Flared Greatsword (buildFlaredGreatsword lines 15040-15046)
      honedSteel:       hexToRgb3("#e4edf7"),
      darkIron:         hexToRgb3("#3a424e"),
      fullerSpine:      hexToRgb3("#1c2028"),
      antiqueBronze:    hexToRgb3("#b8975d"),
      burnishedGold:    hexToRgb3("#cfa968"),
      braidedGrip:      hexToRgb3("#b4925a"),
      rivetSilver:      hexToRgb3("#eef4fc"),
    });

    // Preallocated zero-GC scratch matrices for articulated hands, chain hook & sword
    const mThumbBase = new Float32Array(16);
    const mThumbMid  = new Float32Array(16);
    const mThumbTip  = new Float32Array(16);
    const mFingBase  = new Float32Array(16);
    const mFingMid   = new Float32Array(16);
    const mFingTip   = new Float32Array(16);
    const mHookGrp   = new Float32Array(16);
    const mSword     = new Float32Array(16);
    const mSwordL    = new Float32Array(16);

    // Cached default skeleton & R16 metrics (if caller passes sk without sk.r16)
    let cachedSkRef = null;
    let cachedR16 = null;
    function getR16(sk) {
      if (sk && sk.r16) return sk.r16;
      if (sk === cachedSkRef && cachedR16) return cachedR16;
      cachedSkRef = sk;
      cachedR16 = computeR16Metrics(sk, DEFAULT_HERO_STATE);
      return cachedR16;
    }

    // ---- 2. STYLIZED BLOCKY HAND & SMOOTH DAMPED HAND POSE SYSTEM (1:1 lines 10120-10732) ----
    function createHandPoseState() {
      return {
        tBaseX: 0,
        tBaseY: 0,
        tBaseZ: 0,
        tMidZ: 0,
        tMidX: 0,
        tTipZ: 0,
        tTipX: 0,
        thumbUnder: 0,
        fBase: [0, 0, 0, 0],
        fMid: [0, 0, 0, 0],
        fTip: [0, 0, 0, 0],
        fSplay: [0, 0, 0, 0],
        poseName: "Relaxed",
        initialized: false,
      };
    }

    function stepHandPoseState(c, poseName, dt, snap) {
      const resolvedName = HAND_POSE_SPECS[poseName] ? poseName : "Relaxed";
      const spec = HAND_POSE_SPECS[resolvedName];
      const clampedDt = Math.max(1e-3, Math.min(0.05, Number.isFinite(dt) ? dt : 0.016));
      const doSnap = !!snap || !c.initialized;
      const alpha = doSnap ? 1.0 : (1.0 - Math.exp(-16.0 * clampedDt));
      const tMidZTarget = spec.thumb.tipZ * 0.56;
      const tTipZTarget = spec.thumb.tipZ * 0.52;

      c.tBaseX += (spec.thumb.baseX - c.tBaseX) * alpha;
      c.tBaseY += (spec.thumb.baseY - c.tBaseY) * alpha;
      c.tBaseZ += (spec.thumb.baseZ * 0.88 - c.tBaseZ) * alpha;
      c.tMidZ  += (tMidZTarget - c.tMidZ) * alpha;
      c.tMidX  += (0.06 + 0.04 * tMidZTarget - c.tMidX) * alpha;
      c.tTipZ  += (tTipZTarget - c.tTipZ) * alpha;
      c.tTipX  += (0.06 + 0.05 * tTipZTarget - c.tTipX) * alpha;
      c.thumbUnder += (0 - c.thumbUnder) * alpha;

      for (let i = 0; i < 4; i++) {
        const fSpec = spec.fingers[i];
        const fBaseTarget = fSpec.base * 0.92;
        const fMidTarget = Math.min(1.52, fSpec.tip * 0.78);
        const fTipTarget = Math.min(1.18, fSpec.tip * 0.56);
        const conv = (1.3 - i) * 0.022 * Math.min(1.0, fSpec.base * 0.65);
        c.fBase[i]  += (fBaseTarget - c.fBase[i]) * alpha;
        c.fMid[i]   += (fMidTarget - c.fMid[i]) * alpha;
        c.fTip[i]   += (fTipTarget - c.fTip[i]) * alpha;
        c.fSplay[i] += (fSpec.splay - conv - c.fSplay[i]) * alpha;
      }
      c.poseName = resolvedName;
      c.initialized = true;
    }

    const handPoseStateL = createHandPoseState();
    const handPoseStateR = createHandPoseState();
    const handPoseScratch = createHandPoseState();
    stepHandPoseState(handPoseStateL, "Relaxed", 0.016, true);
    stepHandPoseState(handPoseStateR, "Relaxed", 0.016, true);

    const _handPoseOpts = {
      swordVisible: false,
      twoHandLocked: false,
      inCombatStance: false,
      isAttacking: false,
      chainPhase: null,
      isDashing: false,
      isAirborne: false,
      isHurt: false,
      isClashPush: false,
      leftHandPose: null,
    };
    const _handPoseOut = { L: "Relaxed", R: "Relaxed" };

    function renderStylizedBlockyHand(handMat, sideSign, r16, poseStateOrGrip) {
      const isMale = r16.isMale;
      const armW = r16.armW;
      const armD = r16.armD;
      const handLen = r16.handLen;
      const overlap = r16.overlap;
      const isLeft = sideSign > 0;

      // Resolve damped per-hand pose state (accepts state object, pose string, or numeric grip fallback)
      let c = poseStateOrGrip;
      if (!c || typeof c !== "object" || !c.fBase) {
        const poseName = typeof poseStateOrGrip === "string"
          ? poseStateOrGrip
          : (Number(poseStateOrGrip) >= 0.5 ? "Grip" : "Relaxed");
        stepHandPoseState(handPoseScratch, poseName, 0.016, true);
        c = handPoseScratch;
      }

      // Exact ergonomic multipliers from buildR16BlockyCharacter lines 14426-14430
      const pianistErgonomics = true;
      const hScale = 1.12;
      const pWidth = 1.14;
      const fLenMul = 1.16;
      const fThickMul = 0.94;

      const palmCol = PAL.gloveBase;
      const proxCol = PAL.gloveBase;
      const trimCol = PAL.gloveTrim;
      const skinCol = PAL.skin;

      // Wrist joint plug (WristJoint_L/R)
      pushPartSphere(handMat, 0, 0.001, 0, 0, 0, 0, armW * 0.42, armW * 0.40, armD * 0.56, palmCol, 0.20, 0.0, 0.0, 0.0);

      const thickScale = Math.pow(hScale, 0.55);
      const palmH = Math.max(0.044, handLen * 0.85 * hScale) + overlap * 0.35;
      const palmTopX = armW * (isMale ? 0.39 : 0.35) * thickScale;
      const palmBotX = armW * (isMale ? 0.32 : 0.29) * thickScale;
      const palmTopZ = armD * (isMale ? 0.66 : 0.62) * hScale * pWidth;
      const palmBotZ = armD * (isMale ? 0.98 : 0.94) * hScale * pWidth;
      const palmCenterY = -(palmH - overlap * 0.35) * 0.5;
      const palmBottomY = -(palmH - overlap * 0.35);
      const palmArchAmt = palmBotX * 0.48;
      const palmDomeAmt = palmBotX * 0.36;

      // Main sculpted arched palm block (Body_HandPalm_L/R)
      const palmMidX = (palmTopX + palmBotX) * 0.5;
      const palmMidZ = (palmTopZ + palmBotZ) * 0.5;
      pushCustomOrBox(
        isLeft ? mIdHandPalmL : mIdHandPalmR,
        handMat,
        0, palmCenterY, 0,
        0, 0, 0,
        palmMidX, palmH, palmMidZ,
        palmCol, 0.22, 0.0, 0.85, 0.0
      );

      // Fingerless glove details (lines 10181-10203): sculpted Cloth_GloveCuff + Cloth_KnuckleStrap
      pushCustomOrBox(
        mIdGloveCuff,
        handMat,
        0, -0.002, 0,
        0, 0, 0,
        palmTopX * 1.14, 0.014, palmTopZ * 1.10,
        trimCol, 0.22, 0.0, 0.70, 0.0
      );
      pushCustomOrBox(
        isLeft ? mIdKnuckleStrapL : mIdKnuckleStrapR,
        handMat,
        sideSign * (palmBotX * 0.36 - palmArchAmt * 0.62 + palmDomeAmt * 0.32),
        palmBottomY + 0.009,
        0,
        0, 0, 0,
        palmBotX * 0.18, 0.009, palmBotZ * 0.84,
        trimCol, 0.20, 0.0, 0.0, 0.0
      );

      // Sculpted Thenar pad, ThumbWeb & Hypothenar pad (lines 10271-10315)
      const thenarH = palmH * 0.65;
      pushCustomOrBox(
        isLeft ? mIdHandThenarL : mIdHandThenarR,
        handMat,
        -sideSign * (palmBotX * 0.28 + palmArchAmt * 0.18),
        -palmH * 0.38,
        palmBotZ * 0.30,
        -0.22, 0, -sideSign * 0.12,
        (palmBotX * 0.90 + palmTopX * 0.76) * 0.5,
        thenarH,
        (palmBotZ * 0.43 + palmTopZ * 0.32) * 0.5,
        palmCol, 0.20, 0.0, 0.65, 0.0
      );
      pushCustomOrBox(
        mIdThumbWeb,
        handMat,
        -sideSign * (palmBotX * 0.30 + palmArchAmt * 0.38),
        palmBottomY + palmH * 0.24,
        palmBotZ * 0.34,
        -0.30, 0, -sideSign * 0.10,
        palmBotX * 0.63,
        palmH * 0.31,
        palmBotZ * 0.295,
        palmCol, 0.20, 0.0, 0.55, 0.0
      );
      pushCustomOrBox(
        isLeft ? mIdHandHypoL : mIdHandHypoR,
        handMat,
        -sideSign * (palmBotX * 0.24 + palmArchAmt * 0.22),
        -palmH * 0.44,
        -palmBotZ * 0.35,
        0.06, 0, -sideSign * 0.08,
        (palmBotX * 0.62 + palmTopX * 0.58) * 0.5,
        palmH * 0.62,
        (palmBotZ * 0.26 + palmTopZ * 0.24) * 0.5,
        palmCol, 0.20, 0.0, 0.55, 0.0
      );

      // Articulated 3-segment sculpted tapered Thumb (lines 10264-10394, 10673-10680)
      const fingerTotalLen = Math.max(0.045, handLen * 0.86 * hScale) * fLenMul;
      const thumbLen = fingerTotalLen * (pianistErgonomics ? 0.81 : 0.75);
      const thumbSeg1H = thumbLen * 0.41;
      const thumbSeg2H = thumbLen * 0.34;
      const thumbSeg3H = thumbLen * 0.29;
      const thumbW = Math.max(0.0108, palmBotX * 0.60 * fThickMul);
      const thumbD = Math.max(0.0118, (palmBotZ / Math.sqrt(Math.max(0.75, pWidth))) * 0.255 * fThickMul);

      const thumbBaseRestX = -sideSign * (palmBotX * 0.42 + palmArchAmt * 0.34);
      charMatChild(
        mThumbBase,
        handMat,
        thumbBaseRestX - sideSign * (c.thumbUnder * 0.0028),
        palmCenterY + palmH * -0.04,
        palmBotZ * 0.39,
        c.tBaseX,
        sideSign * c.tBaseY,
        -sideSign * c.tBaseZ,
        1, 1, 1
      );
      // ThumbCMCJoint + sculpted HandThumbMeta (gloved)
      pushPartSphere(mThumbBase, 0, 0.002, -thumbD * 0.08, 0, 0, 0, thumbW * 1.32, thumbW * 1.36, thumbD * 1.48, palmCol, 0.18, 0.0, 0.0, 0.0);
      pushCustomOrBox(mIdThumbMeta, mThumbBase, 0, -thumbSeg1H * 0.42, -thumbD * 0.03, 0, 0, 0, thumbW * 1.07, thumbSeg1H * 1.14, thumbD * 1.15, proxCol, 0.20, 0.0, 0.60, 0.0);

      // ThumbMid + ThumbMCPJoint + sculpted HandThumbProx (gloved)
      charMatChild(mThumbMid, mThumbBase, 0, -thumbSeg1H * 0.88, 0, c.tMidX, 0, -sideSign * c.tMidZ, 1, 1, 1);
      pushPartSphere(mThumbMid, 0, 0.0005, 0, 0, 0, 0, thumbW * 0.96, thumbW * 0.96, thumbD * 1.00, proxCol, 0.18, 0.0, 0.0, 0.0);
      pushCustomOrBox(mIdThumbProx, mThumbMid, 0, -thumbSeg2H * 0.48, 0, 0, 0, 0, thumbW * 0.86, thumbSeg2H * 1.06, thumbD * 0.90, proxCol, 0.20, 0.0, 0.55, 0.0);

      // ThumbTip + ThumbIPJoint + sculpted HandThumbDist (bare skin tip, isFace = -1.0)
      charMatChild(mThumbTip, mThumbMid, 0, -thumbSeg2H * 0.90, 0, c.tTipX, 0, -sideSign * c.tTipZ, 1, 1, 1);
      pushPartSphere(mThumbTip, 0, 0.0004, 0, 0, 0, 0, thumbW * 0.80, thumbW * 0.80, thumbD * 0.86, skinCol, 0.22, 0.0, 0.0, -1.0);
      pushCustomOrBox(mIdThumbDist, mThumbTip, 0, -thumbSeg3H * 0.49, 0, 0, 0, 0, thumbW * 0.61, thumbSeg3H * 1.04, thumbD * 0.69, skinCol, 0.24, 0.0, 0.55, -1.0);

      // Articulated 4-Finger Cluster (Index, Middle, Ring, Pinky — lines 10395-10493, 10681-10695)
      const baseFingerThick = Math.max(0.0074, palmBotX * 0.44 * fThickMul);
      const baseFingerWidthZ = Math.max(0.0080, (palmBotZ * 0.88 / 4.55) * (0.45 + 0.55 * fThickMul));

      for (let i = 0; i < 4; i++) {
        const spec = FINGER_LAYOUT[i];
        const effLenMul = i === 3 ? 0.83 : (i === 0 ? 0.95 : spec.lenMul);
        const effZFrac = i === 3 ? -0.40 : (i === 0 ? 0.39 : spec.zFrac);
        const fLen = fingerTotalLen * effLenMul;
        const seg1H = fLen * 0.46;
        const seg2H = fLen * 0.32;
        const seg3H = fLen * 0.24;
        const fX = baseFingerThick * spec.rMul;
        const fZ = baseFingerWidthZ * spec.rMul;
        const yOff = i === 3 ? 0.0014 : spec.yOff;
        const zSigned = Math.max(-1, Math.min(1, effZFrac / 0.42));
        const zArchCoord = Math.min(1.15, Math.abs(zSigned - 0.14) / 1.14);
        const archProfile = Math.max(0, 1 - zArchCoord * zArchCoord);
        const knuckleDomeX = sideSign * (palmDomeAmt * 0.36 * archProfile);
        const archDropX = -sideSign * (palmArchAmt * 0.82) + knuckleDomeX;
        const rimDropY = -0.0038 * archProfile + (zSigned < 0 ? -zSigned * 0.0028 : 0);
        const zPos = effZFrac * palmBotZ * 0.92;

        // MCPKnuckleDome
        pushPartSphere(
          handMat,
          archDropX + sideSign * (fX * 0.30),
          palmBottomY + 0.006 + yOff + rimDropY,
          zPos,
          0, 0, 0,
          fX * 1.12, fX * 1.08, fZ * 1.08,
          palmCol, 0.20, 0.0, 0.0, 0.0
        );

        // Base / Proximal Phalanx (gloved)
        charMatChild(
          mFingBase,
          handMat,
          archDropX,
          palmBottomY + 0.004 + yOff + rimDropY,
          zPos,
          -c.fSplay[i],
          0,
          -sideSign * c.fBase[i],
          1, 1, 1
        );
        pushCustomOrBox(mIdFingerProx[i], mFingBase, 0, -seg1H * 0.47, 0, 0, 0, 0, fX * 0.93, seg1H * 1.04, fZ * 0.93, proxCol, 0.20, 0.0, 0.55, 0.0);

        // Mid / Middle Phalanx + PIPJoint (bare skin for Fingerless gloves, isFace = -1.0)
        charMatChild(mFingMid, mFingBase, 0, -seg1H * 0.90, 0, 0, 0, -sideSign * c.fMid[i], 1, 1, 1);
        pushPartSphere(mFingMid, 0, 0.0005, 0, 0, 0, 0, fX * 0.88, fX * 0.88, fZ * 0.90, proxCol, 0.18, 0.0, 0.0, 0.0);
        pushCustomOrBox(mIdFingerMid[i], mFingMid, 0, -seg2H * 0.48, 0, 0, 0, 0, fX * 0.80, seg2H * 1.06, fZ * 0.83, skinCol, 0.24, 0.0, 0.50, -1.0);

        // Tip / Distal Phalanx + DIPJoint (bare skin, isFace = -1.0)
        charMatChild(mFingTip, mFingMid, 0, -seg2H * 0.90, 0, 0, 0, -sideSign * c.fTip[i], 1, 1, 1);
        pushPartSphere(mFingTip, 0, 0.0004, 0, 0, 0, 0, fX * 0.74, fX * 0.74, fZ * 0.78, skinCol, 0.22, 0.0, 0.0, -1.0);
        pushCustomOrBox(mIdFingerDist[i], mFingTip, 0, -seg3H * 0.49, 0, 0, 0, 0, fX * 0.645, seg3H * 1.05, fZ * 0.695, skinCol, 0.24, 0.0, 0.45, -1.0);
      }
    }

    // ---- 4. LEFT CHAIN HOOK & FOREARM GAUNTLET (1:1 attachLeftChainHook lines 15349-15428 + swing 19164-19175) ----
    function renderLeftChainHook(elbowMat, handMat, elapsed, p, state) {
      const halfPi = Math.PI * 0.5;

      // 4A. LeftArmChains mounted on left elbow/forearm (rig.mElbowL)
      if (elbowMat) {
        // Crimson wrap band: CylinderGeometry(0.056, 0.052, 0.11, 10) at [0, -0.115, 0]
        pushPartCylinder(elbowMat, 0, -0.115, 0, 0, 0, 0, 0.108, 0.110, 0.108, PAL.wrapCrimson, 0.28, 0.08, 0.85, 0.0);

        // 6 alternating steel gauntlet coil rings + outer link studs
        for (let i = 0; i < 6; i++) {
          const yPos = -0.025 - i * 0.026;
          const rad = 0.062 - i * 0.0018;
          const diam = rad * 2.0;
          const coilCol = (i & 1) === 0 ? PAL.darkSteel : PAL.linkSteel;
          const tiltX = halfPi + ((i & 1) === 0 ? 0.24 : -0.22);
          const rotY = i * 0.55;
          pushPartTorus(elbowMat, 0, yPos, 0, tiltX, rotY, 0, diam, diam, 0.023 / 0.14, coilCol, 0.30, 0.0, 0.70, 0.0);

          const studAng = i * 1.15;
          pushPartTorus(
            elbowMat,
            Math.cos(studAng) * rad,
            yPos,
            Math.sin(studAng) * rad,
            0, studAng + halfPi, 0,
            0.032, 0.032, 0.012 / 0.14,
            PAL.linkSteel, 0.28, 0.0, 0.45, 0.0
          );
        }

        // Glowing crimson clasp octahedron at [0.058, -0.145, 0.022]
        pushPartSphere(elbowMat, 0.058, -0.145, 0.022, 0, 0, 0, 0.038, 0.038, 0.038, PAL.coreGlow, 0.42, 0.76, 0.45, 0.0);

        // 3 hanging wrist tail chain links at [0.062 + j*0.008, -0.17 - j*0.024, -0.012]
        for (let j = 0; j < 3; j++) {
          pushPartTorus(
            elbowMat,
            0.062 + j * 0.008,
            -0.170 - j * 0.024,
            -0.012,
            0, (j & 1) * halfPi, 0,
            0.034, 0.034, 0.011 / 0.14,
            PAL.darkSteel, 0.26, 0.0, 0.50, 0.0
          );
        }
      }

      // 4B. LeftChainHook mounted on left hand (rig.mHandL) with dynamic swing
      const mountMat = handMat || elbowMat;
      if (!mountMat) return;

      const t = Number.isFinite(elapsed) ? elapsed : 0;
      const spd = p ? (Number.isFinite(p.speed) ? p.speed : (p.smoothSpeed || 0) * 6.0) : 0;
      const attacking = !!(p && p.attackTimer > 0);
      const turnRate = p && Number.isFinite(p.turnRate) ? p.turnRate : 0;

      const hookRx = (state && Number.isFinite(state.hookRx))
        ? state.hookRx
        : (Math.sin(t * 4.4) * 0.08 + Math.min(0.65, spd * 0.085) + (attacking ? 0.32 : 0.0));
      const hookRz = (state && Number.isFinite(state.hookRz))
        ? state.hookRz
        : (Math.cos(t * 3.6) * 0.09 - turnRate * 0.28);

      charMatChild(mHookGrp, mountMat, 0.042, -0.025, -0.010, hookRx, 0, hookRz, 1, 1, 1);

      // 4 descending alternating steel chain links
      for (let k = 0; k < 4; k++) {
        const linkCol = (k & 1) === 0 ? PAL.darkSteel : PAL.linkSteel;
        pushPartTorus(
          mHookGrp,
          0, -0.024 - k * 0.028, 0,
          0, (k & 1) * halfPi, 0,
          0.034, 0.034, 0.011 / 0.14,
          linkCol, 0.26, 0.0, 0.55, 0.0
        );
      }

      // Socket cylinder + glowing crimson core (dims to #3f3f46 during rush cooldown)
      const headY = -0.145;
      const onCooldown = !!(state && state.hookCooldown > 0);
      const coreCol = onCooldown ? PAL.coreCooldown : PAL.coreGlow;
      const coreEmissive = onCooldown ? 0.05 : 0.80;

      pushPartCylinder(mHookGrp, 0, headY, 0, 0, 0, 0, 0.045, 0.045, 0.045, PAL.darkSteel, 0.28, 0.0, 0.65, 0.0);
      pushPartSphere(mHookGrp, 0, headY - 0.030, 0, 0, 0, 0, 0.036, 0.036, 0.036, coreCol, 0.38, coreEmissive, 0.40, 0.0);

      // 3-Prong Grappling Hook Claws (bladeSteel #e2e8f0)
      // Center downward spear tip (ConeGeometry(0.028, 0.135, 4) at y = headY - 0.105, ry = PI/4)
      pushPartBox(mHookGrp, 0, headY - 0.072, 0, 0, Math.PI * 0.25, 0, 0.030, 0.076, 0.030, PAL.bladeSteel, 0.36, 0.14, 0.75, 0.18);
      pushPartBox(mHookGrp, 0, headY - 0.128, 0, 0, Math.PI * 0.25, 0, 0.014, 0.058, 0.014, PAL.bladeSteel, 0.38, 0.16, 0.65, 0.22);

      // Left & Right fanned claw prongs (ConeGeometry(0.018, 0.115, 4) at [side*0.056, headY-0.045, 0], rz = side*0.88)
      for (let s = -1; s <= 1; s += 2) {
        pushPartBox(mHookGrp, s * 0.044, headY - 0.038, 0, 0, 0, s * 0.88, 0.022, 0.068, 0.020, PAL.bladeSteel, 0.36, 0.14, 0.72, 0.18);
        pushPartBox(mHookGrp, s * 0.078, headY - 0.060, 0, 0, 0, s * 0.88, 0.011, 0.046, 0.011, PAL.bladeSteel, 0.38, 0.16, 0.62, 0.22);
      }
    }

    // ---- 5. KIRITO DUAL SWORDS: ELUCIDATOR (R, 1.08m) & DARK REPULSER (L, 1.06m) ----
    let obsSwordParts = null;
    let obsSwordPartsL = null;

    function _registerWeaponList(rawParts, classifyMatMode) {
      const dst = [];
      for (let i = 0; i < rawParts.length; i++) {
        const pt = rawParts[i];
        const mId = registerCustomMesh({ vertices: pt.vertices, indices: pt.indices }, 2);
        if (mId >= 0) {
          dst.push({
            mId,
            color: pt.color,
            rim: pt.rim,
            emissive: pt.emissive,
            inkScale: pt.inkScale * 0.70,
            matMode: classifyMatMode(pt.name),
            isBlade: !/(hilt|grip|guard|pommel|bolster|collar|ring|rivet|wrap|lanyard|ferrule|tassel)/i.test(pt.name || ""),
          });
        }
      }
      return dst;
    }

    function ensureObsidianCleaverMeshes() {
      if (obsSwordParts !== null) return;
      obsSwordParts = [];
      obsSwordPartsL = [];
      if (!registerCustomMesh) return;
      const W = typeof window !== 'undefined' ? window.ToramWeapons : null;
      if (!W) return;
      const classifyMatMode = typeof W.classifyObsidianSwordMatMode === 'function'
        ? W.classifyObsidianSwordMatMode
        : (() => 10.0);
      if (typeof W.buildElucidatorAllParts === 'function') {
        obsSwordParts = _registerWeaponList(W.buildElucidatorAllParts(), classifyMatMode);
      }
      if (typeof W.buildDarkRepulserAllParts === 'function') {
        obsSwordPartsL = _registerWeaponList(W.buildDarkRepulserAllParts(), classifyMatMode);
      }
    }

    let _activeModelProps = null;
    function renderFlaredGreatsword(handMat, swordPitch, swordRoll, handMatL, swordPitchL, swordRollL) {
      if (!handMat) return;
      ensureObsidianCleaverMeshes();
      const pitch = Number.isFinite(swordPitch) ? swordPitch : Math.PI * 0.46;
      const edgeYaw = Number.isFinite(swordRoll) ? swordRoll : 0.0;
      const mp = _activeModelProps || null;
      const bLen = (mp && Number.isFinite(mp.bladeLength)) ? mp.bladeLength : 1.0;
      const bWid = (mp && Number.isFinite(mp.bladeWidth)) ? mp.bladeWidth : 1.0;
      const bThk = (mp && Number.isFinite(mp.bladeThickness)) ? mp.bladeThickness : 1.0;
      const bladePivotY = 0.14;
      const bladeYComp = bladePivotY * (1.0 - bLen);
      // Right hand: Elucidator (matte obsidian knight sword)
      charMatChild(mSword, handMat, 0.014, -0.048, 0.030, pitch, edgeYaw, 0, 1, 1, 1);
      if (obsSwordParts && obsSwordParts.length > 0 && pushPartCustomMesh) {
        const yShift = !handMatL ? -0.048 : 0.0; // snug right hand under crossguard for 2H grip room
        for (let i = 0; i < obsSwordParts.length; i++) {
          const pt = obsSwordParts[i];
          if (pt.isBlade) {
            pushPartCustomMesh(pt.mId, mSword, 0, yShift + bladeYComp, 0, 0, 0, 0, bWid, bLen, bThk, pt.color, pt.rim, pt.emissive, pt.inkScale, pt.matMode);
          } else {
            pushPartCustomMesh(pt.mId, mSword, 0, yShift, 0, 0, 0, 0, 1, 1, 1, pt.color, pt.rim, pt.emissive, pt.inkScale, pt.matMode);
          }
        }
      }
      // Left hand: Dark Repulser (translucent cyan/aqua crystal sword)
      if (handMatL && obsSwordPartsL && obsSwordPartsL.length > 0 && pushPartCustomMesh) {
        const pitchL = Number.isFinite(swordPitchL) ? swordPitchL : (pitch * 0.96);
        const edgeYawL = Number.isFinite(swordRollL) ? swordRollL : (-edgeYaw);
        charMatChild(mSwordL, handMatL, -0.014, -0.048, 0.030, pitchL, edgeYawL, 0, 1, 1, 1);
        for (let i = 0; i < obsSwordPartsL.length; i++) {
          const pt = obsSwordPartsL[i];
          if (pt.isBlade) {
            pushPartCustomMesh(pt.mId, mSwordL, 0, bladeYComp, 0, 0, 0, 0, bWid, bLen, bThk, pt.color, pt.rim, pt.emissive, pt.inkScale, pt.matMode);
          } else {
            pushPartCustomMesh(pt.mId, mSwordL, 0, 0, 0, 0, 0, 0, 1, 1, 1, pt.color, pt.rim, pt.emissive, pt.inkScale, pt.matMode);
          }
        }
      }
    }

    // ---- 3. MAIN RENDER: R16 BODY + ADVENTURER VEST OUTFIT + HANDS + CHAIN HOOK + LEGS + BOOTS + SWORD ----
    function render(rig, sk, elapsed, p, state) {
      if (!rig || !sk) return;

      const L = sk.landmarksY;
      const LB = sk.limbLengths;
      const r16 = getR16(sk);
      const isMale = r16.isMale;
      const isSolid = !!(state && state.solidMannequin);
      const lVis = (state && state.layerVis) || null;
      const showWeaponLayer = !lVis || lVis.weapon !== false;
      const showOutfitLayer = !isSolid && (!lVis || lVis.outfit !== false);
      const clayKey = (state && state.clayShade) || "neutral";
      const solidCol = clayKey === "sand"
        ? [0.76, 0.70, 0.62]
        : (clayKey === "charcoal" ? [0.34, 0.36, 0.40] : [0.72, 0.74, 0.78]);
      const solidColJoint = clayKey === "sand"
        ? [0.60, 0.54, 0.47]
        : (clayKey === "charcoal" ? [0.24, 0.26, 0.30] : [0.56, 0.59, 0.64]);
      const ls = r16.ls;
      const attacking = !!(p && p.attackTimer > 0);
      const swordVisible = !(typeof window !== "undefined" && window.__HIDE_SWORD__) || attacking;

      // ---- 3A. PELVIS / LOWER TORSO / BELT / GOLD BUCKLE / HIP POUCH (rig.mPelvis) ----
      const mPelvis = rig.mPelvis;
      if (mPelvis && showOutfitLayer) {
        const clothPad = 0.020;
        const clothPelvisBotW = Math.max(r16.pelvisBotW + clothPad, r16.clothThighOuterSpan - 0.004);
        const clothPelvisBotD = Math.max(r16.pelvisBotD + r16.legClothPad + 0.002, r16.clothThighTopD + 0.002);
        const pelvisW = (clothPelvisBotW + r16.waistW + clothPad) * 0.5;
        const pelvisD = (clothPelvisBotD + r16.waistD + clothPad) * 0.5;

        // Cloth_LowerTorso (#2d3138) — 1:1 tapered block custom mesh
        pushCustomOrBox(mIdLowerTorso, mPelvis, 0, r16.lowerTorsoY, 0, 0, 0, 0, pelvisW, r16.lowerTorsoH + 0.004, pelvisD, PAL.pants, 0.18, 0.0, 1.0, TEX_BELTP);

        // Cloth_Belt (#4a3222) — 1:1 tapered block custom mesh
        const beltY = L.waistY - L.pelvisY - 0.018;
        const beltH = 0.042;
        const beltW = r16.waistW + clothPad + 0.018;
        const beltD = r16.waistD + clothPad + 0.018;
        pushCustomOrBox(mIdBelt, mPelvis, 0, beltY, 0, 0, 0, 0, beltW * 1.015, beltH, beltD * 1.015, PAL.leather, 0.22, 0.0, 0.90, 0.0);

        // Cloth_BeltBuckle (#d4a853) + Cloth_BeltBuckleInner (#2c221c)
        pushPartBox(mPelvis, 0, beltY, beltD * 0.5 + 0.005, 0, 0, 0, 0.056, beltH * 1.18, 0.018, PAL.gold, 0.45, 0.06, 0.70, 0.22);
        pushPartBox(mPelvis, 0, beltY, beltD * 0.5 + 0.007, 0, 0, 0, 0.026, beltH * 0.55, 0.021, PAL.darkLeather, 0.14, 0.0, 0.0, 0.0);

        // 4 Dark-Leather Belt Loops (ink = 0)
        pushPartBox(mPelvis, -0.066, beltY,  beltD * 0.5 + 0.002, 0, 0, 0, 0.012, 0.046, 0.008, PAL.darkLeather, 0.16, 0.0, 0.0, 0.0);
        pushPartBox(mPelvis,  0.066, beltY,  beltD * 0.5 + 0.002, 0, 0, 0, 0.012, 0.046, 0.008, PAL.darkLeather, 0.16, 0.0, 0.0, 0.0);
        pushPartBox(mPelvis, -0.064, beltY, -beltD * 0.5 - 0.002, 0, 0, 0, 0.012, 0.046, 0.008, PAL.darkLeather, 0.16, 0.0, 0.0, 0.0);
        pushPartBox(mPelvis,  0.064, beltY, -beltD * 0.5 - 0.002, 0, 0, 0, 0.012, 0.046, 0.008, PAL.darkLeather, 0.16, 0.0, 0.0, 0.0);

        // Cloth_HipPouch (#4a3222) + Cloth_HipPouchFlap (#8c7a64) on right hip (-X)
        pushPartBox(mPelvis, -(beltW * 0.5 + 0.014), beltY - 0.044, 0.012, 0, 0, -0.08, 0.042, 0.088, 0.068, PAL.leather, 0.22, 0.0, 0.90, 0.05);
        pushPartBox(mPelvis, -(beltW * 0.5 + 0.016), beltY - 0.016, 0.012, 0, 0, -0.08, 0.046, 0.030, 0.072, PAL.accent,  0.22, 0.0, 0.0,  0.04);

        // AO_UnderBelt dark shadow rim
        pushPartBox(mPelvis, 0, beltY - beltH * 0.5 - 0.003, 0, 0, 0, 0, beltW * 0.965, 0.008, beltD * 0.965, PAL.aoShadow, 0.08, 0.0, 0.0, 0.0);
      }

      const mpLive = (state && state.modelProps) || null;
      const shWM = (mpLive && Number.isFinite(mpLive.shoulderWidth)) ? mpLive.shoulderWidth : 1.0;
      const waWM = (mpLive && Number.isFinite(mpLive.waistWidth)) ? mpLive.waistWidth : 1.0;
      const lgTM = (mpLive && Number.isFinite(mpLive.legThickness)) ? mpLive.legThickness : 1.0;
      // ---- 3B. SOLID MANNEQUIN SHORT-CIRCUIT (zero outfit/hair/weapon assets) ----
      if (!showOutfitLayer) {
        const mPelvisS = rig.mPelvis || rig.mHips;
        const mTorsoS = rig.mTorso || rig.mChest;
        const mChestS = rig.mChest || rig.mTorso;
        const hasSplitS = !!(rig.mTorso && rig.mChest && rig.mTorso !== rig.mChest);
        const chestOrgYS = hasSplitS ? L.chestY : L.waistY;
        const waistRelS = L.waistY - chestOrgYS;
        const shRelS = L.shoulderY - chestOrgYS;
        if (mPelvisS) {
          const pelH = Math.max(0.08, L.waistY - L.pelvisY);
          pushCustomOrBox(mIdLowerTorso, mPelvisS, 0, pelH * 0.5, 0, 0, 0, 0, r16.waistW * waWM, pelH, r16.waistD * (0.85 + 0.15 * waWM), solidCol, 0.20, 0.0, 0.85, 0.0);
        }
        if (mTorsoS && hasSplitS) {
          pushPartBox(mTorsoS, 0, 0.068, 0, 0, 0, 0, r16.waistW * waWM, 0.142, r16.waistD * (0.85 + 0.15 * waWM), solidCol, 0.20, 0.0, 0.85, 0.0);
        }
        if (mChestS) {
          const torsoH = hasSplitS ? 0.262 : (r16.upperTorsoH + 0.004);
          const torsoY = hasSplitS ? -0.028 : r16.upperTorsoY;
          pushCustomOrBox(mIdShirt, mChestS, 0, torsoY, 0, 0, 0, 0, r16.shoulderTopW * shWM, torsoH, r16.shoulderTopD * (0.88 + 0.12 * shWM), solidCol, 0.22, 0.0, 0.90, 0.0);
          const mNeckP = rig.mNeck || mChestS;
          const neckRefY = rig.mNeck ? 0.0 : shRelS;
          const neckBaseY = neckRefY + (r16.neckTopY + r16.neckBotY) * 0.5;
          pushCustomOrBox(mIdNeck, mNeckP, 0, neckBaseY, 0, 0, 0, 0, r16.neckW, r16.neckH, r16.neckW * 0.96, solidCol, 0.20, 0.0, 0.70, 0.0);
        }
        if (rig.mHead) {
          const hs = r16.headSize;
          pushCustomOrBox(mIdHead, rig.mHead, 0, 0, 0, 0, 0, 0, hs * 0.92, hs * 0.92, hs * 0.88, solidCol, 0.22, 0.0, 0.90, 0.0);
        }
        const aw = r16.armW, ad = r16.armD, uL = r16.uArmLen, lL = r16.lowerArmLen, ov = r16.overlap;
        for (let side = 0; side < 2; side++) {
          const mSh = side === 0 ? rig.mShoulderL : rig.mShoulderR;
          const mEl = side === 0 ? rig.mElbowL : rig.mElbowR;
          const mHd = side === 0 ? rig.mHandL : rig.mHandR;
          const mUA = side === 0 ? mIdUpperArmL : mIdUpperArmR;
          const mLA = side === 0 ? mIdLowerArmL : mIdLowerArmR;
          if (mSh) {
            pushPartSphere(mSh, 0, 0, 0, 0, 0, 0, aw * 0.66, aw * 0.66, ad * 0.66, solidColJoint, 0.16, 0.0, 0.4, 0.0);
            const uBH = Math.max(0.09, uL * 0.90) + ov;
            pushCustomOrBox(mUA, mSh, 0, -(uBH - ov) * 0.5 + aw * 0.12, 0, 0, 0, 0, aw * 0.82, uBH, ad * 0.82, solidCol, 0.20, 0.0, 0.85, 0.0);
          }
          if (mEl) {
            pushPartSphere(mEl, 0, 0, 0, 0, 0, 0, aw * 0.58, aw * 0.58, ad * 0.58, solidColJoint, 0.16, 0.0, 0.4, 0.0);
            pushCustomOrBox(mLA, mEl, 0, -lL * 0.5 + ov * 0.14, 0, 0, 0, 0, aw * 0.68, Math.max(0.08, lL) + ov * 0.35, ad * 0.72, solidCol, 0.20, 0.0, 0.85, 0.0);
          }
          if (mHd) {
            pushPartBox(mHd, 0, -0.032, 0, 0, 0, 0, aw * 0.62, 0.064, ad * 0.52, solidColJoint, 0.18, 0.0, 0.7, 0.0);
          }
        }
        const lw = r16.legW * lgTM, ld = r16.legD * lgTM, tL = LB.thighLen, sL = LB.shinLen;
        const uLH = Math.max(0.14, tL) + ov * 0.6;
        const lLH = Math.max(0.14, sL) + ov * 0.5;
        const fH = r16.footH, fL = r16.footLen;
        for (let side = 0; side < 2; side++) {
          const mHp = side === 0 ? rig.mHipL : rig.mHipR;
          const mKn = side === 0 ? rig.mKneeL : rig.mKneeR;
          const mFt = side === 0 ? rig.mFootL : rig.mFootR;
          const mUL = side === 0 ? mIdUpperLegL : mIdUpperLegR;
          if (mHp) {
            pushPartSphere(mHp, 0, 0, 0, 0, 0, 0, lw * 0.68, 0.064, ld * 0.68, solidColJoint, 0.16, 0.0, 0.4, 0.0);
            pushCustomOrBox(mUL, mHp, 0, -(uLH - ov * 0.3) * 0.5, 0, 0, 0, 0, lw * 0.86, uLH, ld * 0.86, solidCol, 0.20, 0.0, 0.85, 0.0);
          }
          if (mKn) {
            pushPartSphere(mKn, 0, 0, 0, 0, 0, 0, lw * 0.60, lw * 0.60, ld * 0.60, solidColJoint, 0.16, 0.0, 0.4, 0.0);
            pushCustomOrBox(mIdLowerLeg, mKn, 0, -lLH * 0.5, 0, 0, 0, 0, lw * 0.72, lLH, ld * 0.72, solidCol, 0.20, 0.0, 0.85, 0.0);
          }
          if (mFt) {
            const footLocalY = -(fH - ov * 0.5) * 0.5;
            pushPartBox(mFt, 0, footLocalY, fL * 0.18, 0, 0, 0, lw * 0.86, fH, fL * 0.94, solidColJoint, 0.18, 0.0, 0.85, 0.0);
          }
        }
        if (!isSolid && showWeaponLayer && swordVisible && rig.mHandR) {
          const swordPitch = state && Number.isFinite(state.swordPitch) ? state.swordPitch : Math.PI * 0.46;
          const swordPitchL = state && Number.isFinite(state.swordPitchL) ? state.swordPitchL : (swordPitch * 0.96);
          const swordRollL = state && Number.isFinite(state.swordRollL) ? state.swordRollL : -(state.swordRoll || 0.0);
          const leftHandForSword = (state && state.twoHandSingleSword) ? null : rig.mHandL;
          _activeModelProps = state.modelProps || null;
          renderFlaredGreatsword(rig.mHandR, swordPitch, state.swordRoll || 0.0, leftHandForSword, swordPitchL, swordRollL);
        }
        return;
      }

      // ---- 3B. UPPER TORSO / ADVENTURER VEST SHIRT / COLLAR / LAPELS / TIE / BUTTONS / POCKET ----
      const mTorso = rig.mTorso || rig.mChest;
      const mChest = rig.mChest || rig.mTorso;
      const hasSplitSpine = !!(rig.mTorso && rig.mChest && rig.mTorso !== rig.mChest);
      const chestOriginY = hasSplitSpine ? L.chestY : L.waistY;

      const shirtPad = isMale ? 0.024 : 0.020;
      const waistPadMult = isMale ? 1.15 : 1.04;
      const shirtBotW = r16.waistW + shirtPad * waistPadMult;
      const shirtBotD = r16.waistD + shirtPad * waistPadMult;
      const shirtTopW = r16.shoulderTopW + shirtPad;
      const shirtTopD = r16.shoulderTopD + shirtPad;
      const hemW = r16.waistW + shirtPad * (isMale ? 1.38 : 1.18);
      const hemD = r16.waistD + shirtPad * (isMale ? 1.38 : 1.18);

      if (mTorso) {
        if (hasSplitSpine) {
          // Lower waist cream shirt segment when split spine is active
          pushPartBox(mTorso, 0, 0.068, 0, 0, 0, 0, shirtBotW, 0.142, shirtBotD, PAL.shirt, 0.22, 0.0, 1.0, 0.05);
        }
        // Cloth_ShirtHem (#8c7a64) — 1:1 tapered block custom mesh + AO_UnderShirtHem
        pushCustomOrBox(mIdShirtHem, mTorso, 0, 0.012, 0, 0, 0, 0, hemW * 1.02, 0.026, hemD * 1.02, PAL.accent, 0.20, 0.0, 0.90, 0.03);
        pushPartBox(mTorso, 0, -0.004, 0, 0, 0, 0, hemW * 1.00, 0.014, hemD * 1.00, PAL.aoDeep, 0.06, 0.0, 0.0, 0.0);
      }

      if (mChest) {
        const waistRelToChest = L.waistY - chestOriginY;
        const shoulderRelToChest = L.shoulderY - chestOriginY;
        const shirtH = hasSplitSpine ? 0.262 : (r16.upperTorsoH + 0.008);
        const shirtY = hasSplitSpine ? -0.028 : (r16.upperTorsoY + 0.002);

        // Cloth_Shirt (#dfd8c8) — 1:1 tapered block with procedural shirtTex (weave, creases, V-neck, placket, buttons, pocket)
        pushCustomOrBox(mIdShirt, mChest, 0, shirtY, 0, 0, 0, 0, shirtTopW, shirtH, shirtTopD, PAL.shirt, 0.22, 0.0, 1.0, TEX_SHIRT);

        const frontZ = shirtTopD * 0.5;
        const colY = waistRelToChest + (r16.upperTorsoH - r16.overlap - 0.016);

        // 3 Gold Shirt Buttons (Cloth_Button_0/1/2 at f = 0.58, 0.40, 0.22 of upperTorsoH)
        const btnFracs = [0.58, 0.40, 0.22];
        for (let bi = 0; bi < 3; bi++) {
          const f = btnFracs[bi];
          const by = waistRelToChest + r16.upperTorsoH * f;
          const zAtY = (r16.waistD + (r16.shoulderTopD - r16.waistD) * f + shirtPad) * 0.5;
          pushPartBox(mChest, 0, by, zAtY + 0.004, 0, 0, 0, 0.014, 0.014, 0.010, PAL.gold, 0.40, 0.04, 0.0, 0.16);
        }

        // Cloth_ChestPocket (+X character left) + top accent trim
        const pktY = waistRelToChest + r16.upperTorsoH * 0.56;
        const pktZ = (r16.waistD + (r16.shoulderTopD - r16.waistD) * 0.60 + shirtPad) * 0.5;
        pushPartBox(mChest, r16.shoulderTopW * 0.24, pktY,         pktZ + 0.003, 0, 0, 0, 0.044, 0.048, 0.012, PAL.accent,     0.18, 0.0, 0.0, 0.0);
        pushPartBox(mChest, r16.shoulderTopW * 0.24, pktY + 0.021, pktZ + 0.004, 0, 0, 0, 0.046, 0.008, 0.013, PAL.pocketTrim, 0.14, 0.0, 0.0, 0.0);

        // 1:1 Cloth_CollarBack (#34302d) + Cloth_Lapel_R / Cloth_Lapel_L (#8c7a64, outlined) + AO_LapelShadow (toram_morning_hq_grass.html L13955-13959)
        pushPartBox(mChest,  0.000, colY + 0.018, -0.010,        0, 0,  0.00, r16.shoulderTopW * 0.54, 0.032, r16.shoulderTopD * 0.58, PAL.collar, 0.20, 0.0, 1.0, 0.02);
        pushPartBox(mChest, -0.034, colY - 0.028, frontZ + 0.004, 0, 0, -0.34, 0.032, 0.095, 0.018, PAL.accent, 0.20, 0.0, 1.0, 0.03);
        pushPartBox(mChest,  0.034, colY - 0.028, frontZ + 0.004, 0, 0,  0.34, 0.032, 0.095, 0.018, PAL.accent, 0.20, 0.0, 1.0, 0.03);

        // ---- 3C. NECK (attached to rig.mNeck so neck rotates with head/combat turns; isFace = -1.0) ----
        const mNeckParent = rig.mNeck || mChest;
        const neckRefY = rig.mNeck ? 0.0 : shoulderRelToChest;
        const neckBaseY = neckRefY + (r16.neckTopY + r16.neckBotY) * 0.5;
        const neckShadowH = r16.neckH * 0.52;
        pushCustomOrBox(mIdNeck, mNeckParent, 0, neckBaseY, 0, 0, 0, 0, r16.neckW * 1.03, r16.neckH, r16.neckW * 0.99, PAL.skin, 0.22, 0.0, 0.0, -1.0);
        // Subtle chin-cast neck shadow band (AO_NeckCastShadow)
        pushCustomOrBox(mIdNeckShadow, mNeckParent, 0, neckRefY + r16.neckTopY - neckShadowH * 0.46, 0, 0, 0, 0, r16.neckW * 1.02, neckShadowH, r16.neckW * 0.99, PAL.skinShadow, 0.14, 0.0, 0.0, -1.0);
      }

      // ---- 3D. HEAD BASE & EARS (rig.mHead, isFace = -1.0 warm anime skin shading) ----
      if (rig.mHead) {
        const hs = r16.headSize;
        pushCustomOrBox(mIdHead, rig.mHead, 0, 0, 0, 0, 0, 0, hs * 0.94, hs * 0.92, hs * 0.90, PAL.skin, 0.22, 0.0, 1.0, -1.0);
        pushPartSphere(rig.mHead, -hs * 0.50, -0.015, -0.005, 0, 0, 0, 0.036, 0.052, 0.028, PAL.skin, 0.22, 0.0, 0.70, -1.0);
        pushPartSphere(rig.mHead,  hs * 0.50, -0.015, -0.005, 0, 0, 0, 0.036, 0.052, 0.028, PAL.skin, 0.22, 0.0, 0.70, -1.0);
      }

      // ---- 3E. UPPER / LOWER ARMS, SLEEVES, WRISTBANDS & STYLIZED HANDS (L & R) ----
      // Resolve & damp per-hand finger poses (1:1 toram_morning_hq_grass.html lines 19091-19108)
      const handDt = (state && Number.isFinite(state.dt)) ? state.dt : 0.016;
      const chainPhase = (state && state.chainPhase) || (p && p.chainPhase) || null;
      const isAtk = attacking || !!(state && state.attacking);
      _handPoseOpts.swordVisible = swordVisible;
      _handPoseOpts.twoHandLocked = !!(state && (
        state.twoHandLocked ||
        (swordVisible && !chainPhase && ((isAtk && state.attackTwoHandLocked) || (p && p.castTimer > 0)))
      ));
      _handPoseOpts.inCombatStance = !!(state && state.inCombatStance);
      _handPoseOpts.isAttacking = isAtk;
      _handPoseOpts.chainPhase = chainPhase;
      _handPoseOpts.isDashing = !!(state && state.dashing) || !!(p && p.dashTimer > 0);
      _handPoseOpts.isAirborne = (state && typeof state.airborne === "boolean") ? state.airborne : !!(p && !p.grounded);
      _handPoseOpts.isHurt = !!(state && state.isHurt) || !!(p && p.hurtTimer > 0);
      _handPoseOpts.isClashPush = !!(state && state.isClashPush) || !!(p && p.isClashPush);
      _handPoseOpts.leftHandPose = (state && state.resolvedLeftHandPose) || null;
      resolveGameHandPoses(_handPoseOpts, _handPoseOut);
      stepHandPoseState(handPoseStateL, _handPoseOut.L, handDt, false);
      stepHandPoseState(handPoseStateR, _handPoseOut.R, handDt, false);
      const armW = r16.armW;
      const armD = r16.armD;
      const uArmLen = r16.uArmLen;
      const lowerArmLen = r16.lowerArmLen;
      const overlap = r16.overlap;
      const slvPad = isMale ? 0.022 : 0.011;
      const slvH = uArmLen * 0.84 + overlap * 0.62;
      const slvY = -slvH * 0.5 + armW * 0.24 + overlap * 0.62;
      const slvBotMult = isMale ? 1.08 : 0.98;
      const slvTopMult = isMale ? 0.94 : 0.90;
      const slvW = (armW * slvBotMult + slvPad + armW * slvTopMult + slvPad * 0.55) * 0.5;
      const slvD = (armD * (slvBotMult - 0.02) + slvPad + armD * slvTopMult + slvPad * 0.50) * 0.5;
      const cuffY = slvY - slvH * 0.5 + 0.010;
      const cuffMult = isMale ? 1.12 : 1.03;
      const cuffW = armW * (cuffMult - 0.01) + slvPad;
      const cuffD = armD * (cuffMult - 0.01) + slvPad;
      const elbowRelY = -uArmLen + armW * 0.22;
      const lBlockH = Math.max(0.08, lowerArmLen) + overlap * 0.35;

      for (let side = 0; side < 2; side++) {
        const sideSign = side === 0 ? 1 : -1; // +1 = Left, -1 = Right
        const mShoulder = side === 0 ? rig.mShoulderL : rig.mShoulderR;
        const mElbow = side === 0 ? rig.mElbowL : rig.mElbowR;
        const mHand = side === 0 ? rig.mHandL : rig.mHandR;
        const mIdSlv = side === 0 ? mIdSleeveL : mIdSleeveR;
        const mIdLArm = side === 0 ? mIdLowerArmL : mIdLowerArmR;

        if (mShoulder) {
          const mIdUArm = side === 0 ? mIdUpperArmL : mIdUpperArmR;
          const uBlockH = Math.max(0.09, uArmLen * 0.90) + overlap;
          const uBlockY = -(uBlockH - overlap) * 0.5 + armW * 0.12;
          // ShoulderJoint plug (#dfd8c8, hasOutline = false)
          pushPartSphere(mShoulder, -sideSign * armW * 0.14, armW * 0.04, 0, 0, 0, 0, armW * 0.72, armW * 0.68, armD * 0.72, PAL.shirt, 0.20, 0.0, 0.0, 0.04);
          // Bare inner upper-arm tapered block tucked inside sleeve (r16-builder.js L1767, hasOutline = false)
          pushCustomOrBox(mIdUArm, mShoulder, 0, uBlockY, 0, 0, 0, 0, armW * 0.78, uBlockH, armD * 0.80, PAL.skin, 0.24, 0.0, 0.0, -1.0);
          // Cloth_Sleeve (#dfd8c8) — 1:1 tapered block with procedural sleeveTex (weave + cuff stitches)
          pushCustomOrBox(mIdSlv, mShoulder, 0, slvY, 0, 0, 0, 0, slvW, slvH, slvD, PAL.shirt, 0.22, 0.0, 1.0, TEX_SLEEVE);
          // Cloth_SleeveCuff (#8c7a64) — 1:1 tapered block + AO_SleeveHollow
          pushCustomOrBox(mIdSleeveCuff, mShoulder, 0, cuffY, 0, 0, 0, 0, cuffW, 0.020, cuffD, PAL.accent, 0.20, 0.0, 0.90, 0.0);
          pushPartBox(mShoulder, 0, cuffY - 0.008, 0, 0, 0, 0, armW * 0.91, 0.026, armD * 0.91, PAL.aoDeep, 0.06, 0.0, 0.0, 0.0);
        }

        if (mElbow) {
          // ElbowJoint plug (hasOutline = false) + Body_LowerArm (1:1 tapered forearm with organic contour & bow; isFace = -1.0)
          pushPartSphere(mElbow, 0, 0, 0, 0, 0, 0, armW * 0.70, armW * 0.68, armD * 0.72, PAL.skin, 0.24, 0.0, 0.0, -1.0);
          pushCustomOrBox(mIdLArm, mElbow, 0, -lowerArmLen * 0.5 + overlap * 0.14, 0, 0, 0, 0, armW * 0.64, lBlockH, armD * 0.72, PAL.skin, 0.26, 0.0, 0.95, -1.0);
          // Cloth_Wristband (#4a3222) — 1:1 tapered rounded cuff (r16-builder.js L1815)
          pushCustomOrBox(mIdWristband, mElbow, sideSign * 0.0012, -lowerArmLen + 0.017, 0, 0, 0, 0, armW * 0.62, 0.020, armD * 0.74, PAL.gloveTrim, 0.20, 0.0, 0.85, 0.0);
        }

        if (mHand) {
          renderStylizedBlockyHand(mHand, sideSign, r16, side === 0 ? handPoseStateL : handPoseStateR);
        }
      }

      // ---- 3F. LEFT CHAIN HOOK ON rig.mElbowL & rig.mHandL ----
      // Left chain hook hidden while dual-wielding Dark Repulser on rig.mHandL

      // ---- 3G. UPPER / LOWER LEGS, TROUSERS & ARTICULATED BOOTS (L & R) ----
      const legW = r16.legW;
      const legD = r16.legD;
      const tLen = LB.thighLen;
      const sLen = LB.shinLen;
      const pPad = r16.legClothPad;
      const kneeWS = Math.max(0.55, Math.min(1.55, Number(ls.kneeWidth) || 1));
      const kneeDS = Math.max(0.55, Math.min(1.55, Number(ls.kneeDepth) || 1));
      const ankleWS = Math.max(0.40, Math.min(1.60, Number(ls.ankleTaper) || 1));
      const ankleDS = Math.max(0.40, Math.min(1.60, Number(ls.ankleDepth) || 1));
      const calfDS = Math.max(0.60, Math.min(1.60, Number(ls.shinCalfDepth) || 1));
      const trouserLenS = Math.max(0.42, Math.min(1.10, Number(ls.trouserLen) || 1));
      const footWS = Math.max(0.68, Math.min(1.50, Number(ls.footWidth) || 1));
      const footLS = Math.max(0.68, Math.min(1.50, Number(ls.footLength) || 1));

      const uLegH = Math.max(0.14, tLen) + overlap * 0.85;
      const uLegY = -(uLegH - overlap * 0.40) * 0.5;
      const uLegClothW = (legW * 0.86 * kneeWS + pPad + r16.clothThighTopW) * 0.5;
      const uLegClothD = (legD * 0.88 * kneeDS + pPad + r16.clothThighTopD) * 0.5;

      const trH = sLen * Math.min(1.02, 0.88 * trouserLenS);
      const trY = -trH * 0.5;
      const trT = Math.max(0, Math.min(1, trH / Math.max(0.01, sLen) / 0.88));
      const cKneeW = legW * 0.86 * kneeWS;
      const cKneeD = legD * 0.88 * (kneeDS * 0.65 + calfDS * 0.35);
      const cAnkleW = legW * 0.62 * ankleWS;
      const cAnkleD = legD * 0.64 * ankleDS;
      const trBotW = cKneeW * (1 - trT) + cAnkleW * trT;
      const trBotD = cKneeD * (1 - trT) + cAnkleD * trT;
      const lLegClothW = (trBotW + cKneeW) * 0.5 + pPad;
      const lLegClothD = (trBotD + cKneeD) * 0.5 + pPad;

      const footH = r16.footH;
      const effFootW = legW * footWS;
      const effFootL = r16.footLen * footLS;
      const footLocalY = -(footH - overlap * 0.5) * 0.5;
      const colTopW = legW * 0.58 * ankleWS + 0.010;
      const colTopD = legD * 0.60 * ankleDS + 0.010;
      const colBotW = legW * 0.72 * (0.45 * ankleWS + 0.55 * footWS) + 0.010;
      const colBotD = legD * 0.74 * (0.45 * ankleDS + 0.55 * footLS) + 0.010;
      const bPad = 0.018;
      const soleH = 0.020 * Math.max(0.80, Math.min(1.35, Number(ls.bootHeight) || 1));
      const bootBotY = footLocalY - footH * 0.5;
      const soleY = bootBotY + soleH * 0.5;
      const bootUpperH = Math.max(0.036, footH + 0.006 - soleH + 0.002);
      const bootUpperY = bootBotY + soleH - 0.002 + bootUpperH * 0.5;
      const bootUpperW = (effFootW * 1.01 + effFootW * 0.82) * 0.5 + bPad;
      const bootUpperL = (effFootL * 1.01 + effFootL * 0.80) * 0.5 + bPad;

      for (let side = 0; side < 2; side++) {
        const sideSign = side === 0 ? 1 : -1;
        const mHip = side === 0 ? rig.mHipL : rig.mHipR;
        const mKnee = side === 0 ? rig.mKneeL : rig.mKneeR;
        const mFoot = side === 0 ? rig.mFootL : rig.mFootR;
        const mIdULeg = side === 0 ? mIdUpperLegL : mIdUpperLegR;

        if (mHip) {
          // HipJoint plug + Cloth_UpperLeg (#2d3138, 1:1 tapered block) + outer trouser seam (#3d434d)
          pushPartSphere(mHip, 0, 0.002, 0, 0, 0, 0, r16.clothThighTopW * 0.84, 0.072, r16.clothThighTopD * 0.84, PAL.pants, 0.18, 0.0, 0.65, 0.0);
          pushCustomOrBox(mIdULeg, mHip, 0, uLegY, 0, 0, 0, 0, uLegClothW, uLegH, uLegClothD, PAL.pants, 0.18, 0.0, 1.0, TEX_TROUS);
          pushPartBox(mHip, sideSign * (uLegClothW * 0.5 + 0.001), uLegY, 0, 0, 0, 0, 0.005, uLegH - 0.014, 0.010, PAL.pantsSeam, 0.14, 0.0, 0.0, 0.0);
        }

        if (mKnee) {
          // KneeJoint plug + Cloth_LowerLeg (#2d3138, 1:1 tapered block) + outer seam + Cloth_TrouserCuff (#2c221c)
          pushPartSphere(mKnee, 0, 0, 0, 0, 0, 0, legW * 0.96 * kneeWS, legW * 0.94 * kneeWS, legD * 0.96 * kneeDS, PAL.pants, 0.18, 0.0, 0.65, 0.0);
          pushCustomOrBox(mIdLowerLeg, mKnee, 0, trY, -0.002, 0, 0, 0, lLegClothW, trH, lLegClothD, PAL.pants, 0.18, 0.0, 1.0, TEX_TROUS);
          pushPartBox(mKnee, sideSign * (lLegClothW * 0.5 + 0.001), trY, -0.002, 0, 0, 0, 0.005, trH * 0.92, 0.010, PAL.pantsSeam, 0.14, 0.0, 0.0, 0.0);
          pushPartBox(mKnee, 0, -trH + 0.012, -0.002, 0, 0, 0, trBotW + pPad + 0.003, 0.026, trBotD + pPad + 0.003, PAL.darkLeather, 0.16, 0.0, 0.90, 0.0);
        }

        if (mFoot) {
          // Cloth_BootCollar (#4a3222) — 1:1 tapered block
          pushCustomOrBox(mIdBootCollar, mFoot, 0, 0.026, 0.004, 0, 0, 0, (colBotW + colTopW) * 0.5, 0.044, (colBotD + colTopD) * 0.5, PAL.leather, 0.20, 0.0, 0.90, 0.0);
          // Cloth_Boot (#8c7a64) — 1:1 tapered block with procedural bootTex (leather weave + laces + cuff)
          pushCustomOrBox(mIdBootUpper, mFoot, 0, bootUpperY, effFootL * 0.18, 0, 0, 0, bootUpperW, bootUpperH, bootUpperL, PAL.bootUpper, 0.24, 0.0, 1.0, TEX_BOOT);
          // Cloth_BootSole (#2c221c) — 1:1 tapered block
          pushCustomOrBox(mIdBootSole, mFoot, 0, soleY, effFootL * 0.18, 0, 0, 0, effFootW * 1.105 + bPad, soleH, effFootL * 1.09 + bPad, PAL.bootSole, 0.16, 0.0, 0.90, 0.0);
          // Boot tongue (#33251c) + 3 cream lace bars (#e5d8c5) from bootTex (lines 13044-13050)
          const laceZ = effFootL * 0.18 + bootUpperL * 0.5 + 0.002;
          pushPartBox(mFoot, 0, bootUpperY + 0.005, laceZ - 0.002, 0.30, 0, 0, 0.032, bootUpperH * 0.68, 0.010, PAL.bootTongue, 0.14, 0.0, 0.0, 0.0);
          pushPartBox(mFoot, 0, bootUpperY + 0.014, laceZ + 0.002, 0.30, 0, 0, 0.026, 0.0045, 0.005, PAL.bootLace, 0.18, 0.0, 0.0, 0.0);
          pushPartBox(mFoot, 0, bootUpperY + 0.004, laceZ + 0.004, 0.30, 0, 0, 0.028, 0.0045, 0.005, PAL.bootLace, 0.18, 0.0, 0.0, 0.0);
          pushPartBox(mFoot, 0, bootUpperY - 0.006, laceZ + 0.006, 0.30, 0, 0, 0.030, 0.0045, 0.005, PAL.bootLace, 0.18, 0.0, 0.0, 0.0);
        }
      }

      // ---- 3H. HERO FLARED GREATSWORD ON rig.mHandR ----
      if (showWeaponLayer && swordVisible && rig.mHandR) {
        const swordPitch = state && Number.isFinite(state.swordPitch) ? state.swordPitch : Math.PI * 0.46;
        const swordPitchL = state && Number.isFinite(state.swordPitchL) ? state.swordPitchL : (swordPitch * 0.96);
        const swordRollL = state && Number.isFinite(state.swordRollL) ? state.swordRollL : -(state.swordRoll || 0.0);
        const leftHandForSword = (state && state.twoHandSingleSword) ? null : rig.mHandL;
        _activeModelProps = state.modelProps || null;
        renderFlaredGreatsword(rig.mHandR, swordPitch, state.swordRoll || 0.0, leftHandForSword, swordPitchL, swordRollL);
      }
    }

    return {
      PAL,
      meshIds: Object.freeze({
        head: mIdHead,
        lowerTorso: mIdLowerTorso,
        belt: mIdBelt,
        shirt: mIdShirt,
        shirtHem: mIdShirtHem,
        neck: mIdNeck,
        neckShadow: mIdNeckShadow,
        sleeveL: mIdSleeveL,
        sleeveR: mIdSleeveR,
        sleeveCuff: mIdSleeveCuff,
        lowerArmL: mIdLowerArmL,
        lowerArmR: mIdLowerArmR,
        upperLegL: mIdUpperLegL,
        upperLegR: mIdUpperLegR,
        lowerLeg: mIdLowerLeg,
        bootCollar: mIdBootCollar,
        bootUpper: mIdBootUpper,
        bootSole: mIdBootSole,
        handPalmL: mIdHandPalmL,
        handPalmR: mIdHandPalmR,
        gloveCuff: mIdGloveCuff,
        knuckleStrapL: mIdKnuckleStrapL,
        knuckleStrapR: mIdKnuckleStrapR,
        handThenarL: mIdHandThenarL,
        handThenarR: mIdHandThenarR,
        thumbWeb: mIdThumbWeb,
        handHypoL: mIdHandHypoL,
        handHypoR: mIdHandHypoR,
        thumbMeta: mIdThumbMeta,
        thumbProx: mIdThumbProx,
        thumbDist: mIdThumbDist,
        fingerProx: mIdFingerProx,
        fingerMid: mIdFingerMid,
        fingerDist: mIdFingerDist,
      }),
      handPoseState: { L: handPoseStateL, R: handPoseStateR },
      stepHandPoseState,
      render,
      renderStylizedBlockyHand,
      renderLeftChainHook,
      renderFlaredGreatsword,
    };
  }

  window.ToramHeroBodyOutfit = {
    Biometrics,
    LEG_SCULPT_DEFAULTS,
    DEFAULT_HERO_STATE,
    FINGER_LAYOUT,
    HAND_POSES,
    HAND_POSE_SPECS,
    resolveGameHandPoses,
    evalRobloxHeadSurface,
    evalEyeSocketIndent,
    buildRobloxHeadMesh,
    buildTaperedBlockMesh,
    computeSkeleton,
    computeR16Metrics,
    create,
  };
})();


