// =========================================================================
// SHARED STYLIZED 5-FINGER BLOCKY HAND BUILDER & PROCEDURAL POSE DRIVER
// Preserves R15 / 16-Bone rig compatibility (all sub-nodes under Rig_Hand_L/R)
// =========================================================================

export const HAND_POSE_GROUPS = [
  {
    label: 'Basic',
    poses: ['Relaxed', 'Open', 'Flat', 'Fist']
  },
  {
    label: 'Combat & Grips',
    poses: ['Grip', 'Trigger', 'Sphere', 'Pinch', 'Claw', 'PenGrip']
  },
  {
    label: 'VR & Gestures',
    poses: ['Point', 'Peace', 'ThumbsUp', 'FingerGun', 'Rock', 'Love', 'OK', 'Shaka']
  },
  {
    label: 'Magic & Emotes',
    poses: ['SpellSeal', 'Snap', 'FingerHeart', 'Vulcan', 'Crossed', 'Three', 'Four', 'PinkyPromise']
  }
];

export const HAND_POSES = ['Auto', ...HAND_POSE_GROUPS.flatMap((g) => g.poses)];
export const GLOVE_STYLES = ['None', 'Fingerless', 'Tactical', 'Gauntlet'];

/**
 * Biomechanical curl presets for stylized 2-segment fingers (26 complete poses).
 * Positive base/tip curls fingers inward toward the palm (-sideSign * Z).
 * Positive splay fans fingers toward +Z (thumb/index side); negative fans toward -Z (pinky side).
 * Thumb baseX < 0 tilts forward (+Z); baseY > 0 opposes fingers; baseZ > 0 folds across palm.
 */
export const HAND_POSE_SPECS = {
  // --- Basic ---
  Relaxed: {
    thumb: { baseX: -0.34, baseY: 0.18, baseZ: 0.34, tipZ: 0.24 },
    fingers: [
      { base: 0.26, tip: 0.34, splay:  0.04 }, // Index
      { base: 0.32, tip: 0.40, splay:  0.01 }, // Middle
      { base: 0.38, tip: 0.46, splay: -0.02 }, // Ring
      { base: 0.44, tip: 0.52, splay: -0.06 }  // Pinky
    ]
  },
  Open: {
    thumb: { baseX: -0.54, baseY: 0.06, baseZ: 0.12, tipZ: 0.05 },
    fingers: [
      { base: 0.04, tip: 0.05, splay:  0.16 },
      { base: 0.03, tip: 0.04, splay:  0.05 },
      { base: 0.04, tip: 0.05, splay: -0.06 },
      { base: 0.06, tip: 0.06, splay: -0.17 }
    ]
  },
  Flat: {
    // Knife Hand / Karate Chop: fingers straight & tightly pressed together, thumb tucked
    thumb: { baseX: -0.12, baseY: 0.42, baseZ: 0.56, tipZ: 0.36 },
    fingers: [
      { base: 0.02, tip: 0.02, splay: -0.03 },
      { base: 0.02, tip: 0.02, splay:  0.00 },
      { base: 0.02, tip: 0.02, splay:  0.02 },
      { base: 0.03, tip: 0.03, splay:  0.04 }
    ]
  },
  Fist: {
    thumb: { baseX: -0.06, baseY: 0.54, baseZ: 0.96, tipZ: 0.88 },
    fingers: [
      { base: 1.46, tip: 1.48, splay:  0.00 },
      { base: 1.50, tip: 1.52, splay:  0.00 },
      { base: 1.52, tip: 1.54, splay:  0.00 },
      { base: 1.54, tip: 1.56, splay:  0.00 }
    ]
  },

  // --- Combat & Functional Grips ---
  Grip: {
    // Sword hilt / cylindrical power grip
    thumb: { baseX: -0.18, baseY: 0.44, baseZ: 0.78, tipZ: 0.62 },
    fingers: [
      { base: 1.24, tip: 1.18, splay:  0.02 },
      { base: 1.32, tip: 1.24, splay:  0.00 },
      { base: 1.36, tip: 1.26, splay: -0.01 },
      { base: 1.40, tip: 1.28, splay: -0.03 }
    ]
  },
  Trigger: {
    // Gun / crossbow trigger grip: index lightly arched, rest gripping tightly
    thumb: { baseX: -0.22, baseY: 0.42, baseZ: 0.72, tipZ: 0.50 },
    fingers: [
      { base: 0.46, tip: 0.68, splay:  0.06 },
      { base: 1.36, tip: 1.34, splay:  0.00 },
      { base: 1.42, tip: 1.38, splay: -0.01 },
      { base: 1.46, tip: 1.40, splay: -0.02 }
    ]
  },
  Sphere: {
    // Holding a magic orb / apple / ball
    thumb: { baseX: -0.44, baseY: 0.30, baseZ: 0.42, tipZ: 0.48 },
    fingers: [
      { base: 0.52, tip: 0.62, splay:  0.14 },
      { base: 0.56, tip: 0.66, splay:  0.04 },
      { base: 0.58, tip: 0.68, splay: -0.05 },
      { base: 0.62, tip: 0.70, splay: -0.14 }
    ]
  },
  Pinch: {
    // Precision pinch: thumb & index tips meet, remaining fingers gently relaxed
    thumb: { baseX: -0.22, baseY: 0.52, baseZ: 0.64, tipZ: 0.52 },
    fingers: [
      { base: 0.86, tip: 0.92, splay:  0.08 },
      { base: 0.38, tip: 0.46, splay:  0.00 },
      { base: 0.48, tip: 0.56, splay: -0.03 },
      { base: 0.56, tip: 0.64, splay: -0.06 }
    ]
  },
  Claw: {
    // Dark magic / beast claw
    thumb: { baseX: -0.38, baseY: 0.28, baseZ: 0.54, tipZ: 0.78 },
    fingers: [
      { base: 0.42, tip: 1.18, splay:  0.16 },
      { base: 0.46, tip: 1.24, splay:  0.05 },
      { base: 0.50, tip: 1.26, splay: -0.06 },
      { base: 0.54, tip: 1.28, splay: -0.16 }
    ]
  },
  PenGrip: {
    // Holding a stylus / wand / brush between thumb, index & middle
    thumb: { baseX: -0.20, baseY: 0.54, baseZ: 0.68, tipZ: 0.46 },
    fingers: [
      { base: 0.76, tip: 0.88, splay:  0.06 },
      { base: 0.92, tip: 0.96, splay:  0.02 },
      { base: 1.38, tip: 1.36, splay: -0.02 },
      { base: 1.44, tip: 1.42, splay: -0.04 }
    ]
  },

  // --- VRChat / VRM & Standard Gestures ---
  Point: {
    thumb: { baseX: -0.12, baseY: 0.48, baseZ: 0.86, tipZ: 0.72 },
    fingers: [
      { base: 0.04, tip: 0.04, splay:  0.02 },
      { base: 1.42, tip: 1.44, splay:  0.00 },
      { base: 1.48, tip: 1.48, splay:  0.00 },
      { base: 1.50, tip: 1.50, splay:  0.00 }
    ]
  },
  Peace: {
    thumb: { baseX: -0.10, baseY: 0.50, baseZ: 0.88, tipZ: 0.74 },
    fingers: [
      { base: 0.04, tip: 0.04, splay:  0.19 },
      { base: 0.04, tip: 0.04, splay: -0.13 },
      { base: 1.46, tip: 1.48, splay: -0.02 },
      { base: 1.50, tip: 1.52, splay: -0.04 }
    ]
  },
  ThumbsUp: {
    thumb: { baseX: -0.58, baseY: 0.02, baseZ: 0.06, tipZ: 0.04 },
    fingers: [
      { base: 1.44, tip: 1.46, splay:  0.00 },
      { base: 1.48, tip: 1.50, splay:  0.00 },
      { base: 1.50, tip: 1.52, splay:  0.00 },
      { base: 1.52, tip: 1.54, splay:  0.00 }
    ]
  },
  FingerGun: {
    // Thumb up (hammer) + index straight (barrel), others curled
    thumb: { baseX: -0.58, baseY: 0.04, baseZ: 0.08, tipZ: 0.04 },
    fingers: [
      { base: 0.04, tip: 0.04, splay:  0.02 },
      { base: 1.44, tip: 1.46, splay:  0.00 },
      { base: 1.48, tip: 1.50, splay:  0.00 },
      { base: 1.52, tip: 1.54, splay:  0.00 }
    ]
  },
  Rock: {
    // Sign of the Horns: index + pinky extended, middle + ring held by thumb
    thumb: { baseX: -0.10, baseY: 0.52, baseZ: 0.90, tipZ: 0.74 },
    fingers: [
      { base: 0.05, tip: 0.05, splay:  0.12 },
      { base: 1.46, tip: 1.48, splay:  0.00 },
      { base: 1.48, tip: 1.50, splay:  0.00 },
      { base: 0.06, tip: 0.06, splay: -0.16 }
    ]
  },
  Love: {
    // ILY / Web-Slinger: thumb + index + pinky extended, middle + ring curled
    thumb: { baseX: -0.56, baseY: 0.06, baseZ: 0.12, tipZ: 0.06 },
    fingers: [
      { base: 0.05, tip: 0.05, splay:  0.12 },
      { base: 1.46, tip: 1.48, splay:  0.00 },
      { base: 1.48, tip: 1.50, splay:  0.00 },
      { base: 0.06, tip: 0.06, splay: -0.16 }
    ]
  },
  OK: {
    // Thumb + index form O-circle, middle/ring/pinky extended & fanned
    thumb: { baseX: -0.22, baseY: 0.52, baseZ: 0.66, tipZ: 0.56 },
    fingers: [
      { base: 0.94, tip: 1.06, splay:  0.08 },
      { base: 0.06, tip: 0.06, splay:  0.08 },
      { base: 0.06, tip: 0.06, splay: -0.04 },
      { base: 0.08, tip: 0.08, splay: -0.16 }
    ]
  },
  Shaka: {
    // Hang Loose / Call Me: thumb + pinky out, middle 3 curled tight
    thumb: { baseX: -0.58, baseY: 0.04, baseZ: 0.08, tipZ: 0.04 },
    fingers: [
      { base: 1.44, tip: 1.46, splay:  0.00 },
      { base: 1.48, tip: 1.50, splay:  0.00 },
      { base: 1.50, tip: 1.52, splay:  0.00 },
      { base: 0.06, tip: 0.06, splay: -0.20 }
    ]
  },

  // --- Magic, Anime & Emotes ---
  SpellSeal: {
    // Two-finger Sword/Ninja Spell Seal: index + middle straight & pressed tightly together
    thumb: { baseX: -0.10, baseY: 0.52, baseZ: 0.92, tipZ: 0.78 },
    fingers: [
      { base: 0.02, tip: 0.02, splay: -0.04 },
      { base: 0.02, tip: 0.02, splay:  0.04 },
      { base: 1.48, tip: 1.50, splay: -0.02 },
      { base: 1.52, tip: 1.54, splay: -0.04 }
    ]
  },
  Snap: {
    // Magic Snap / Activation: thumb pressed against middle finger, index raised
    thumb: { baseX: -0.16, baseY: 0.56, baseZ: 0.78, tipZ: 0.56 },
    fingers: [
      { base: 0.24, tip: 0.28, splay:  0.08 },
      { base: 0.96, tip: 1.02, splay:  0.04 },
      { base: 1.34, tip: 1.38, splay: -0.02 },
      { base: 1.42, tip: 1.46, splay: -0.05 }
    ]
  },
  FingerHeart: {
    // K-Style Mini Finger Heart: thumb & index crossed closely, other 3 curled tight
    thumb: { baseX: -0.20, baseY: 0.58, baseZ: 0.70, tipZ: 0.42 },
    fingers: [
      { base: 0.72, tip: 0.78, splay:  0.14 },
      { base: 1.46, tip: 1.48, splay:  0.00 },
      { base: 1.50, tip: 1.52, splay:  0.00 },
      { base: 1.52, tip: 1.54, splay:  0.00 }
    ]
  },
  Vulcan: {
    // Star Trek Vulcan Salute: wide V split between middle and ring fingers
    thumb: { baseX: -0.54, baseY: 0.06, baseZ: 0.12, tipZ: 0.05 },
    fingers: [
      { base: 0.03, tip: 0.03, splay:  0.14 },
      { base: 0.03, tip: 0.03, splay:  0.16 },
      { base: 0.03, tip: 0.03, splay: -0.16 },
      { base: 0.04, tip: 0.04, splay: -0.14 }
    ]
  },
  Crossed: {
    // Crossed Fingers (Hope / Luck): index & middle angled tightly together
    thumb: { baseX: -0.10, baseY: 0.50, baseZ: 0.88, tipZ: 0.74 },
    fingers: [
      { base: 0.06, tip: 0.08, splay: -0.10 },
      { base: 0.16, tip: 0.14, splay:  0.12 },
      { base: 1.46, tip: 1.48, splay: -0.02 },
      { base: 1.50, tip: 1.52, splay: -0.04 }
    ]
  },
  Three: {
    // Count 3: index, middle, ring extended & fanned; thumb holding pinky
    thumb: { baseX: -0.10, baseY: 0.56, baseZ: 0.94, tipZ: 0.82 },
    fingers: [
      { base: 0.04, tip: 0.04, splay:  0.15 },
      { base: 0.03, tip: 0.03, splay:  0.02 },
      { base: 0.05, tip: 0.05, splay: -0.12 },
      { base: 1.46, tip: 1.48, splay:  0.04 }
    ]
  },
  Four: {
    // Count 4: all 4 fingers straight & fanned, thumb folded tight across palm
    thumb: { baseX: -0.06, baseY: 0.56, baseZ: 0.98, tipZ: 0.88 },
    fingers: [
      { base: 0.04, tip: 0.04, splay:  0.14 },
      { base: 0.03, tip: 0.03, splay:  0.04 },
      { base: 0.04, tip: 0.04, splay: -0.05 },
      { base: 0.06, tip: 0.06, splay: -0.15 }
    ]
  },
  PinkyPromise: {
    // Pinky Swear: only pinky extended straight, rest curled into fist
    thumb: { baseX: -0.08, baseY: 0.52, baseZ: 0.92, tipZ: 0.80 },
    fingers: [
      { base: 1.46, tip: 1.48, splay:  0.00 },
      { base: 1.50, tip: 1.52, splay:  0.00 },
      { base: 1.52, tip: 1.54, splay:  0.00 },
      { base: 0.04, tip: 0.04, splay: -0.12 }
    ]
  }
};

const FINGER_LAYOUT = [
  { name: 'Index',  zFrac:  0.37, yOff: -0.0005, lenMul: 0.92, rMul: 0.96 },
  { name: 'Middle', zFrac:  0.12, yOff: -0.0020, lenMul: 1.00, rMul: 1.00 },
  { name: 'Ring',   zFrac: -0.13, yOff: -0.0005, lenMul: 0.94, rMul: 0.94 },
  { name: 'Pinky',  zFrac: -0.37, yOff:  0.0032, lenMul: 0.74, rMul: 0.82 }
];

/**
 * Builds a stylized chamfered blocky 5-finger hand inside an existing Rig_Hand_L/R group.
 * Keeps 100% R15 / 16-Bone parent hierarchy intact while exposing procedural finger handles.
 */
export function buildStylizedBlockyHand({
  hand,
  sideSign,
  label,
  armW,
  armD,
  handLen,
  overlap,
  isMale,
  isBare,
  gloveStyle = 'Fingerless',
  handScale = 1.0,
  palmWidth = 1.0,
  fingerLength = 1.0,
  fingerThickness = 1.0,
  skinMat,
  gloveMat,
  gloveTrimMat,
  gauntletPlateMat,
  addPart,
  addJointPlug,
  createTaperedBlockGeo
}) {
  const effectiveGlove = isBare ? 'None' : (GLOVE_STYLES.includes(gloveStyle) ? gloveStyle : 'Fingerless');
  const palmMat = effectiveGlove === 'None' ? skinMat : (gloveMat || skinMat);
  const proxMat = (effectiveGlove === 'None') ? skinMat : (gloveMat || skinMat);
  const tipMat  = (effectiveGlove === 'Tactical' || effectiveGlove === 'Gauntlet') ? (gloveMat || skinMat) : skinMat;
  const trimMat = gloveTrimMat || palmMat;
  const plateMat = gauntletPlateMat || trimMat;

  const hScale = Math.max(0.70, Math.min(1.45, Number(handScale) || 1.0));
  const pWidth = Math.max(0.75, Math.min(1.40, Number(palmWidth) || 1.0));
  const fLenMul = Math.max(0.70, Math.min(1.45, Number(fingerLength) || 1.0));
  const fThickMul = Math.max(0.70, Math.min(1.45, Number(fingerThickness) || 1.0));

  // Wrist joint plug bridging forearm -> palm smoothly
  addJointPlug(hand, armW * 0.31, armW * 0.26, armD * 0.32, palmMat, [0, 0, 0], `WristJoint_${label}`);

  // Stylized palm proportions harmonized with blocky forearm width
  const palmH = Math.max(0.044, handLen * 0.84 * hScale) + overlap * 0.35;
  const palmTopX = armW * (isMale ? 0.60 : 0.56) * hScale;
  const palmBotX = armW * (isMale ? 0.48 : 0.44) * hScale;
  const palmTopZ = armD * (isMale ? 0.80 : 0.76) * hScale * pWidth;
  const palmBotZ = armD * (isMale ? 0.98 : 0.94) * hScale * pWidth;
  const palmCenterY = -(palmH - overlap * 0.35) * 0.5;
  const palmBottomY = -(palmH - overlap * 0.35);

  // 1) Chamfered Tapered-Block Palm
  addPart(
    hand,
    createTaperedBlockGeo(palmBotX, palmBotZ, palmTopX, palmTopZ, palmH, 0.0055, 0.0035),
    palmMat,
    [0, palmCenterY, 0],
    [0, 0, 0],
    true,
    `Body_HandPalm_${label}`
  );

  // 2) Glove Styling Accents (Fingerless knuckle guard / Tactical cuff / Armored Gauntlet plate)
  if (effectiveGlove === 'Fingerless') {
    // Sleek wrist trim cuff + low-profile back-of-hand knuckle strap
    addPart(
      hand,
      createTaperedBlockGeo(palmTopX * 1.12, palmTopZ * 1.10, palmTopX * 1.14, palmTopZ * 1.12, 0.012, 0.004, 0.002),
      trimMat,
      [0, -0.005, 0],
      [0, 0, 0],
      true,
      `Cloth_GloveCuff_${label}`
    );
    addPart(
      hand,
      createTaperedBlockGeo(palmBotX * 0.32, palmBotZ * 0.96, palmBotX * 0.32, palmBotZ * 0.96, 0.011, 0.003, 0.002),
      trimMat,
      [sideSign * palmBotX * 0.44, palmBottomY + 0.009, 0],
      [0, 0, 0],
      false,
      `Cloth_KnuckleStrap_${label}`
    );
  } else if (effectiveGlove === 'Tactical') {
    addPart(
      hand,
      createTaperedBlockGeo(palmTopX * 1.14, palmTopZ * 1.12, palmTopX * 1.16, palmTopZ * 1.14, 0.015, 0.004, 0.002),
      trimMat,
      [0, -0.006, 0],
      [0, 0, 0],
      true,
      `Cloth_GloveCuff_${label}`
    );
    addPart(
      hand,
      createTaperedBlockGeo(palmBotX * 0.28, palmBotZ * 0.88, palmTopX * 0.24, palmTopZ * 0.82, palmH * 0.56, 0.0035, 0.002),
      trimMat,
      [sideSign * palmBotX * 0.44, palmCenterY - 0.003, 0],
      [0, 0, 0],
      false,
      `Cloth_GloveBackPad_${label}`
    );
  } else if (effectiveGlove === 'Gauntlet') {
    // Flared armored cuff + beveled dorsal armor plate + knuckle ridge
    addPart(
      hand,
      createTaperedBlockGeo(palmTopX * 1.18, palmTopZ * 1.16, palmTopX * 1.34, palmTopZ * 1.30, 0.028, 0.005, 0.003),
      plateMat,
      [0, 0.004, 0],
      [0, 0, 0],
      true,
      `Armor_GauntletCuff_${label}`
    );
    addPart(
      hand,
      createTaperedBlockGeo(palmBotX * 0.44, palmBotZ * 1.02, palmTopX * 0.40, palmTopZ * 0.96, palmH * 0.82, 0.0045, 0.003),
      plateMat,
      [sideSign * palmBotX * 0.44, palmCenterY - 0.001, 0],
      [0, 0, 0],
      true,
      `Armor_GauntletPlate_${label}`
    );
    addPart(
      hand,
      createTaperedBlockGeo(palmBotX * 0.36, palmBotZ * 1.04, palmBotX * 0.36, palmBotZ * 1.04, 0.012, 0.003, 0.002),
      trimMat,
      [sideSign * palmBotX * 0.52, palmBottomY + 0.007, 0],
      [0, 0, 0],
      false,
      `Armor_KnuckleGuard_${label}`
    );
  }

  // 3) Articulated 2-Segment Chamfered Thumb (Mounted anterior-palmward +Z)
  const fingerTotalLen = Math.max(0.044, handLen * 0.84 * hScale) * fLenMul;
  const thumbLen = fingerTotalLen * 0.78;
  const thumbSeg1H = thumbLen * 0.54;
  const thumbSeg2H = thumbLen * 0.50;
  const thumbW = Math.max(0.010, palmBotX * 0.44 * fThickMul);
  const thumbD = Math.max(0.011, (palmBotZ / pWidth) * 0.21 * fThickMul);

  const thumbBase = new THREE.Group();
  thumbBase.name = `HandThumbBase_${label}`;
  thumbBase.position.set(
    -sideSign * palmBotX * 0.28,
    palmCenterY + palmH * 0.06,
    palmBotZ * 0.44
  );
  hand.add(thumbBase);

  addPart(
    thumbBase,
    createTaperedBlockGeo(thumbW * 0.90, thumbD * 0.90, thumbW * 1.06, thumbD * 1.04, thumbSeg1H, 0.003, 0.002),
    proxMat,
    [0, -thumbSeg1H * 0.46, 0],
    [0, 0, 0],
    true,
    `HandThumbProx_${label}`
  );

  const thumbTip = new THREE.Group();
  thumbTip.name = `HandThumbTip_${label}`;
  thumbTip.position.set(0, -thumbSeg1H * 0.88, 0);
  thumbBase.add(thumbTip);

  addPart(
    thumbTip,
    createTaperedBlockGeo(thumbW * 0.68, thumbD * 0.72, thumbW * 0.88, thumbD * 0.88, thumbSeg2H, 0.0028, 0.002),
    tipMat,
    [0, -thumbSeg2H * 0.48, 0],
    [0, 0, 0],
    true,
    `HandThumbDist_${label}`
  );

  // 4) Four Articulated 2-Segment Chamfered Fingers (Index -> Pinky across +Z to -Z)
  const baseFingerThick = Math.max(0.0085, palmBotX * 0.36 * fThickMul);
  const baseFingerWidthZ = Math.max(0.0085, ((palmBotZ * 0.88) / 4.55) * (0.45 + 0.55 * fThickMul));
  const fingers = [];

  for (let i = 0; i < FINGER_LAYOUT.length; i++) {
    const spec = FINGER_LAYOUT[i];
    const fLen = fingerTotalLen * spec.lenMul;
    const seg1H = fLen * 0.56;
    const seg2H = fLen * 0.49;
    const fX = baseFingerThick * spec.rMul;
    const fZ = baseFingerWidthZ * spec.rMul;

    const fBase = new THREE.Group();
    fBase.name = `Hand${spec.name}Base_${label}`;
    fBase.position.set(
      -sideSign * palmBotX * 0.04,
      palmBottomY + 0.004 + spec.yOff,
      spec.zFrac * palmBotZ * 0.92
    );
    hand.add(fBase);

    addPart(
      fBase,
      createTaperedBlockGeo(fX * 0.88, fZ * 0.90, fX * 1.02, fZ * 1.00, seg1H, 0.0026, 0.0018),
      proxMat,
      [0, -seg1H * 0.47, 0],
      [0, 0, 0],
      true,
      `Hand${spec.name}Prox_${label}`
    );

    const fTip = new THREE.Group();
    fTip.name = `Hand${spec.name}Tip_${label}`;
    fTip.position.set(0, -seg1H * 0.88, 0);
    fBase.add(fTip);

    addPart(
      fTip,
      createTaperedBlockGeo(fX * 0.66, fZ * 0.72, fX * 0.86, fZ * 0.88, seg2H, 0.0024, 0.0018),
      tipMat,
      [0, -seg2H * 0.48, 0],
      [0, 0, 0],
      true,
      `Hand${spec.name}Dist_${label}`
    );

    fingers.push({ base: fBase, tip: fTip });
  }

  const handle = {
    sideSign,
    label,
    hand,
    thumb: { base: thumbBase, tip: thumbTip },
    fingers,
    cur: {
      tBaseX: 0, tBaseY: 0, tBaseZ: 0, tTipZ: 0,
      fBase: [0, 0, 0, 0],
      fTip: [0, 0, 0, 0],
      fSplay: [0, 0, 0, 0]
    }
  };

  // Initialize cleanly into Relaxed pose on creation
  applyHandPose(handle, 'Relaxed', 0, true);
  return handle;
}

const CUSTOM_SPLAY_WEIGHTS = [1.0, 0.32, -0.32, -1.0];

/**
 * Smoothly drives a built stylized hand into a named preset pose or custom finger spec (Zero GC).
 */
export function applyHandPose(handle, poseOrSpec, dt = 0.016, snap = false) {
  if (!handle || !handle.thumb || !handle.fingers) return;
  const alpha = snap ? 1.0 : (1.0 - Math.exp(-16.0 * Math.max(0.001, Math.min(0.05, dt))));
  const s = handle.sideSign;
  const c = handle.cur;

  if (poseOrSpec && typeof poseOrSpec === 'object') {
    // Zero-GC custom 5-finger articulation spec
    const tCurl = Math.max(0, Math.min(1.5, Number(poseOrSpec.thumbCurl) || 0));
    const spread = Math.max(-0.15, Math.min(0.40, Number(poseOrSpec.spread) || 0));
    const tBaseX = -0.52 + tCurl * 0.42;
    const tBaseY = 0.06 + tCurl * 0.44;
    const tBaseZ = tCurl * 0.88;
    const tTipZ  = tCurl * 0.80;

    c.tBaseX += (tBaseX - c.tBaseX) * alpha;
    c.tBaseY += (tBaseY - c.tBaseY) * alpha;
    c.tBaseZ += (tBaseZ - c.tBaseZ) * alpha;
    c.tTipZ  += (tTipZ  - c.tTipZ)  * alpha;

    handle.thumb.base.rotation.set(c.tBaseX, s * c.tBaseY, -s * c.tBaseZ);
    handle.thumb.tip.rotation.set(0.08 * c.tTipZ, 0, -s * c.tTipZ);

    const curls0 = Math.max(0, Math.min(1.65, Number(poseOrSpec.indexCurl)  || 0));
    const curls1 = Math.max(0, Math.min(1.65, Number(poseOrSpec.middleCurl) || 0));
    const curls2 = Math.max(0, Math.min(1.65, Number(poseOrSpec.ringCurl)   || 0));
    const curls3 = Math.max(0, Math.min(1.65, Number(poseOrSpec.pinkyCurl)  || 0));

    for (let i = 0; i < handle.fingers.length; i++) {
      const fCurl = i === 0 ? curls0 : (i === 1 ? curls1 : (i === 2 ? curls2 : curls3));
      const fBaseT = fCurl;
      const fTipT  = Math.min(1.62, fCurl * 1.04 + 0.04);
      const fSplayT = CUSTOM_SPLAY_WEIGHTS[i] * (0.04 + spread);
      const fNode = handle.fingers[i];

      c.fBase[i]  += (fBaseT  - c.fBase[i])  * alpha;
      c.fTip[i]   += (fTipT   - c.fTip[i])   * alpha;
      c.fSplay[i] += (fSplayT - c.fSplay[i]) * alpha;

      fNode.base.rotation.set(-c.fSplay[i], 0, -s * c.fBase[i]);
      fNode.tip.rotation.set(0, 0, -s * c.fTip[i]);
    }
    return;
  }

  const spec = HAND_POSE_SPECS[poseOrSpec] || HAND_POSE_SPECS.Relaxed;

  // Thumb damping & mirrored orientation
  c.tBaseX += (spec.thumb.baseX - c.tBaseX) * alpha;
  c.tBaseY += (spec.thumb.baseY - c.tBaseY) * alpha;
  c.tBaseZ += (spec.thumb.baseZ - c.tBaseZ) * alpha;
  c.tTipZ  += (spec.thumb.tipZ  - c.tTipZ)  * alpha;

  handle.thumb.base.rotation.set(c.tBaseX, s * c.tBaseY, -s * c.tBaseZ);
  handle.thumb.tip.rotation.set(0.08 * c.tTipZ, 0, -s * c.tTipZ);

  // Four fingers damping & inward palm curl (-sideSign * Z)
  for (let i = 0; i < handle.fingers.length; i++) {
    const fSpec = spec.fingers[i];
    const fNode = handle.fingers[i];
    c.fBase[i]  += (fSpec.base  - c.fBase[i])  * alpha;
    c.fTip[i]   += (fSpec.tip   - c.fTip[i])   * alpha;
    c.fSplay[i] += (fSpec.splay - c.fSplay[i]) * alpha;

    fNode.base.rotation.set(-c.fSplay[i], 0, -s * c.fBase[i]);
    fNode.tip.rotation.set(0, 0, -s * c.fTip[i]);
  }
}

function resolveAutoHandPose(bodyPose, side) {
  switch (bodyPose) {
    case 'Attack':
      return side === 'L' ? 'Fist' : 'Grip';
    case 'Cast':
      return side === 'L' ? 'Open' : 'Point';
    case 'T-Pose':
      return 'Open';
    case 'Walk':
      return 'Relaxed';
    default:
      return 'Relaxed';
  }
}

/**
 * Resolves Studio Left/Right hand poses from current Studio character state.
 */
export function resolveStudioHandPoses(studioState) {
  const he = studioState.handEngine;
  if (he) {
    const poseR = he.poseR || studioState.handPose || 'Auto';
    const poseL = he.mirror ? poseR : (he.poseL || 'Auto');

    const resolveOne = (pName, side) => {
      if (pName === 'Custom') {
        return he.mirror ? he.customR : (side === 'L' ? he.customL : he.customR);
      }
      if (pName === 'Auto') return resolveAutoHandPose(studioState.pose, side);
      return HAND_POSE_SPECS[pName] ? pName : 'Relaxed';
    };

    return {
      L: resolveOne(poseL, 'L'),
      R: resolveOne(poseR, 'R')
    };
  }

  const mode = studioState.handPose || 'Auto';
  if (mode !== 'Auto' && HAND_POSE_SPECS[mode]) {
    return { L: mode, R: mode };
  }
  return {
    L: resolveAutoHandPose(studioState.pose, 'L'),
    R: resolveAutoHandPose(studioState.pose, 'R')
  };
}

/**
 * Resolves 3D Game Left/Right hand poses automatically from live combat/movement flags.
 */
export function resolveGameHandPoses({
  swordVisible = false,
  twoHandLocked = false,
  inCombatStance = false,
  isAttacking = false,
  chainPhase = null,
  isDashing = false,
  isAirborne = false,
  isHurt = false,
  isClashPush = false
}) {
  // Hurt / stagger flinch: fingers open defensively unless gripping drawn sword
  if (isHurt) {
    return { L: 'Open', R: swordVisible ? 'Grip' : 'Open' };
  }

  // Zombie clash brace push: both hands braced in fists/push
  if (isClashPush) {
    return { L: 'Fist', R: swordVisible ? 'Grip' : 'Fist' };
  }

  // Chain Hook firing / latching / grappling zip: Left hand thrusts open/point forward, Right grips sword
  if (chainPhase === 'shoot' || chainPhase === 'latch') {
    return { L: 'Point', R: swordVisible ? 'Grip' : 'Fist' };
  }
  if (chainPhase === 'zip') {
    return { L: 'Open', R: swordVisible ? 'Grip' : 'Fist' };
  }

  // Combat sword active (two-handed guard, combo attacks, or carry)
  if (swordVisible || isAttacking || inCombatStance) {
    return {
      L: (twoHandLocked || inCombatStance || isAttacking) ? 'Grip' : (isAirborne || isDashing ? 'Open' : 'Relaxed'),
      R: 'Grip'
    };
  }

  // High-speed dash or mid-air jump without weapon
  if (isDashing || isAirborne) {
    return { L: 'Open', R: 'Open' };
  }

  return { L: 'Relaxed', R: 'Relaxed' };
}
