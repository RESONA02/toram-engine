  // ================= game/16b_hero_hair_face.js =================
// ================= GAME STEP 5B: R16 HERO HAIR & FACE ENGINE (1:1 PORT) =================
// Exclusive modular 1:1 port of src/engine/r16-hair.js + Canvas2D FaceEngine from toram_morning_hq_grass.html
// Default Hero Preset: DefaultAnime / Spiky, bangsLength=1.6, gradientRatio=0.52, shadowDepth=0.64,
// highlightBoost=0.25, oddEye (#10b981 left / #f59e0b right), Starry eyes (createCrispAnimeEyeTexture),
// Arched floating brows, Soft blush (createRobloxFaceBaseTexture), Blep/Run/Battle dynamic mouth
// (createDynamicRobloxMouthRig), RoundGlasses, and per-group damped r16HairSprings physics.
(function () {
  "use strict";

  // Exact default Hero Hair & Face configuration (toram_morning_hq_grass.html lines 1435-1568)
  const DEFAULT_CONFIG = Object.freeze({
    oddEye: true,
    leftEyeColor: "#10b981",   // Emerald (+X anatomical left, viewer's right)
    rightEyeColor: "#f59e0b",  // Amber   (-X anatomical right, viewer's left)
    skinColor: "#f7cbb0",
    hairColor: "#1c1f28",
    hairHighlight: "#dc2626",
    hairStyle: "Spiky",
    hairBangs: "Default",
    hairPreset: "DefaultAnime",
    hairGradient: true,
    ahoge: true,
    faceEngine: Object.freeze({
      headShape: "Roblox",
      eyeStyle: "Starry",
      eyeSpacing: 1.0,
      eyeScale: 1.0,
      eyeY: 0.0,
      pupilScale: 1.0,
      browStyle: "Arched",
      noseStyle: "None",
      mouthStyle: "Blep",
      mouthScale: 1.0,
      blushStyle: "Soft",
      accessory: "RoundGlasses",
    }),
    hairSculpt: Object.freeze({
      bangsLength: 1.6,
      sideLength: 1.0,
      backLength: 1.0,
      crownVolume: 1.0,
      strandThickness: 1.0,
      spikeFlare: 0.0,
      partOffset: 0.0,
      bangsSweep: 0.0,
      windStrength: 1.0,
      springStiffness: 1.0,
      physicsSway: 1.0,
      gradientRatio: 0.52,
      shadowDepth: 0.64,
      highlightBoost: 0.25,
      ahogeScale: 1.0,
      showCrown: 1,
      showCrownTiers: 1,
      showCrownPeak: 1,
      crownOutline: 1,
      crownWidth: 1.0,
      crownDepth: 1.0,
      crownHeight: 1.0,
      crownY: 0.0,
      crownZ: 0.0,
      crownTierHeight: 1.0,
      crownTierGap: 0.0,
      crownTierTilt: 0.0,
      crownPeakScale: 1.0,
      showBangs: 1,
      showInnerBangs: 1,
      bangsOutline: 1,
      bangsCount: 9,
      bangsWidth: 1.0,
      bangsDepth: 1.0,
      bangsTaper: 1.0,
      bangsSpread: 1.0,
      bangsYOffset: 0.0,
      bangsZOffset: 0.0,
      bangsStagger: 1.0,
      bangsArch: 0.0,
      bangsTiltX: 0.0,
      showSides: 1,
      showInnerSides: 1,
      showCheekLocks: 1,
      showSideSub: 1,
      sidesOutline: 1,
      sideColsCount: 3,
      sideWidth: 1.0,
      sideDepthScale: 1.0,
      sideXOffset: 0.0,
      sideTaper: 1.0,
      sideTiltZ: 0.0,
      cheekLockLength: 1.0,
      cheekLockWidth: 1.0,
      cheekLockZ: 0.0,
      cheekLockTilt: 0.0,
      sideSubLength: 1.0,
      showBack: 1,
      showBackInner: 1,
      showBackOuter: 1,
      backOutline: 1,
      backColsCount: 5,
      backOuterCount: 4,
      backOuterLength: 1.0,
      backWidthScale: 1.0,
      backDepthScale: 1.0,
      backSpreadX: 1.0,
      backZOffset: 0.0,
      backTaper: 1.0,
      backTiltX: 0.0,
      backArch: 0.0,
      showAhogeSub: 1,
      showTempleTip: 1,
      showBackFlip: 1,
      ahogeOutline: 1,
      ahogeX: 0.0,
      ahogeY: 0.0,
      ahogeZ: 0.0,
      ahogeTiltZ: 0.0,
      ahogeCurl: 0.0,
      edgeFlipScale: 1.0,
    }),
  });

  // Exact deterministic strandHash from src/engine/r16-hair.js (line 11436)
  function strandHash(seed) {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  function clampNum(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function dampNum(cur, target, dt, rate) {
    const t = 1.0 - Math.exp(-rate * dt);
    return cur + (target - cur) * t;
  }

  function fallbackHexToRgb3(hex) {
    const clean = String(hex || "#ffffff").replace("#", "");
    const n = parseInt(clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean, 16);
    if (!Number.isFinite(n)) return [1, 1, 1];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function scaleRgb(rgb, s) {
    return [
      clampNum(rgb[0] * s, 0, 1),
      clampNum(rgb[1] * s, 0, 1),
      clampNum(rgb[2] * s, 0, 1),
    ];
  }

  function lerpRgb(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
  }

  function rgb3ToHex(rgb) {
    const r = clampNum(Math.round(rgb[0] * 255), 0, 255).toString(16).padStart(2, "0");
    const g = clampNum(Math.round(rgb[1] * 255), 0, 255).toString(16).padStart(2, "0");
    const b = clampNum(Math.round(rgb[2] * 255), 0, 255).toString(16).padStart(2, "0");
    return "#" + r + g + b;
  }

  // Exact Roblox superellipsoid head front surface evaluator (toram_morning_hq_grass.html lines 13146-13156)
  // For w = headSize * 0.96, h = headSize * 0.94, d = headSize * 0.92 => rx = 0.48*hs, ry = 0.47*hs, rz = 0.46*hs
  function evalRobloxHeadAtXY(x, y, rx, ry, rz, e1, e2) {
    const p1 = e1 === undefined ? 0.42 : e1;
    const p2 = e2 === undefined ? 0.62 : e2;
    const ay = Math.min(0.995, Math.abs(y) / ry);
    const A = Math.max(0, 1 - Math.pow(ay, 2 / p1));
    const ax = Math.min(0.995, Math.abs(x) / rx);
    const B = Math.max(0, Math.pow(A, p1 / p2) - Math.pow(ax, 2 / p2));
    const z = rz * Math.pow(B, p2 * 0.5);
    return [x, y, z];
  }

  // =========================================================================
  // EXACT 1:1 VERBATIM CANVAS2D FACE / EYE / MOUTH TEXTURE GENERATORS
  // Ported directly from toram_morning_hq_grass.html lines 13231-13683
  // =========================================================================

  // 1) createCrispAnimeEyeTexture (lines 13231-13334) — used for eyeStyle === "Starry" (and Anime/Sharp/Cute/Sleepy/Minimal)
  function createCrispAnimeEyeCanvas(opts) {
    const o = opts || {};
    const irisHex = o.irisHex || "#10b981";
    const eyeStyle = o.eyeStyle || "Starry";
    const pupilScale = o.pupilScale === undefined ? 1 : o.pupilScale;
    const isLeft = !!o.isLeft;
    const skinColor = o.skinColor || DEFAULT_CONFIG.skinColor;

    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, 512, 512);

    const sgn = isLeft ? 1 : -1;
    const baseCol = fallbackHexToRgb3(irisHex);
    const darkCol = scaleRgb(baseCol, 0.52);
    const glowCol = lerpRgb(baseCol, [1, 1, 1], 0.45);
    const hexMain = rgb3ToHex(baseCol);
    const hexDark = rgb3ToHex(darkCol);
    const hexGlow = rgb3ToHex(glowCol);

    const w = eyeStyle === "Minimal" ? 240 : 310;
    const h = eyeStyle === "Sharp" ? 275 : eyeStyle === "Cute" ? 370 : eyeStyle === "Minimal" ? 280 : 340;
    const cx = 256, cy = 266;
    const x0 = cx - w * 0.5, y0 = cy - h * 0.5;

    const rRect = (x, y, rw, rh, rad) => {
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.lineTo(x + rw - rad, y);
      ctx.quadraticCurveTo(x + rw, y, x + rw, y + rad);
      ctx.lineTo(x + rw, y + rh - rad);
      ctx.quadraticCurveTo(x + rw, y + rh, x + rw - rad, y + rh);
      ctx.lineTo(x + rad, y + rh);
      ctx.quadraticCurveTo(x, y + rh, x, y + rh - rad);
      ctx.lineTo(x, y + rad);
      ctx.quadraticCurveTo(x, y, x + rad, y);
      ctx.closePath();
    };

    if (eyeStyle === "Minimal") {
      ctx.fillStyle = "#161820";
      rRect(x0, y0, w, h, 36);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      rRect(cx - w * 0.26, cy - h * 0.28, w * 0.3, w * 0.3, 10);
      ctx.fill();
    } else {
      ctx.fillStyle = "#161820";
      rRect(x0 - 16, y0 - 14, w + 32, h + 24, 24);
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      rRect(x0, y0 + 8, w, h - 14, 16);
      ctx.fill();

      const irisW = w * 0.68;
      const irisH = h * 0.8;
      const ix = cx - sgn * w * 0.04 - irisW * 0.5;
      const iy = cy + h * 0.03 - irisH * 0.5;

      ctx.fillStyle = hexMain;
      rRect(ix, iy, irisW, irisH, 18);
      ctx.fill();

      ctx.fillStyle = hexDark;
      rRect(ix, iy, irisW, irisH * 0.44, 14);
      ctx.fill();

      ctx.fillStyle = hexGlow;
      ctx.globalAlpha = (eyeStyle === "Cute" || eyeStyle === "Starry") ? 0.92 : 0.45;
      rRect(ix + irisW * 0.1, iy + irisH * 0.68, irisW * 0.8, irisH * 0.24, 10);
      ctx.fill();
      ctx.globalAlpha = 1;

      const pW = irisW * 0.46 * pupilScale;
      const pH = irisH * 0.44 * pupilScale;
      ctx.fillStyle = "#11131a";
      rRect(cx - sgn * w * 0.04 - pW * 0.5, cy + h * 0.02 - pH * 0.5, pW, pH, 10);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      rRect(cx - w * 0.24, cy - h * 0.26, w * 0.22, w * 0.22, 6);
      ctx.fill();
      rRect(cx + w * 0.08, cy + h * 0.14, w * 0.12, w * 0.12, 4);
      ctx.fill();

      if (eyeStyle === "Starry") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - sgn * w * 0.04 - irisW * 0.28, cy + h * 0.02 - 10, irisW * 0.56, 20);
        ctx.fillRect(cx - sgn * w * 0.04 - 10, cy + h * 0.02 - irisH * 0.26, 20, irisH * 0.52);
      }

      ctx.save();
      ctx.translate(cx + sgn * w * 0.02, y0 - 2);
      if (eyeStyle === "Sharp") ctx.rotate(-sgn * 0.12);
      ctx.fillStyle = "#14161e";
      rRect(-w * 0.6, -24, w * 1.2, h * 0.2, 12);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sgn * w * 0.5, -18);
      ctx.lineTo(sgn * w * 0.68, -28);
      ctx.lineTo(sgn * w * 0.58, 22);
      ctx.lineTo(sgn * w * 0.46, 16);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (eyeStyle === "Sleepy") {
        ctx.fillStyle = skinColor;
        ctx.fillRect(x0 - 10, y0 - 6, w + 20, h * 0.34);
        ctx.fillStyle = "#14161e";
        rRect(x0 - 14, y0 + h * 0.28, w + 28, 22, 8);
        ctx.fill();
      }
    }

    return c;
  }

  // 2) createRobloxEyeTexture (lines 13335-13486) — used when eyeStyle === "Roblox"
  function createRobloxEyeCanvas(opts) {
    const o = opts || {};
    const irisHex = o.irisHex || "#7bb8e8";
    const eyeStyle = o.eyeStyle || "Roblox";
    const pupilScale = o.pupilScale === undefined ? 1 : o.pupilScale;
    const isLeft = !!o.isLeft;
    const skinColor = o.skinColor || DEFAULT_CONFIG.skinColor;

    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, 512, 512);

    ctx.save();
    if (!isLeft) {
      ctx.translate(512, 0);
      ctx.scale(-1, 1);
    }

    const cx = 248, cy = 285;
    const rx = eyeStyle === "Minimal" ? 110 : 162;
    const ry = eyeStyle === "Sharp" ? 105 : eyeStyle === "Cute" ? 148 : eyeStyle === "Minimal" ? 120 : 128;

    if (eyeStyle === "Minimal") {
      ctx.fillStyle = "#1d2230";
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.72, ry * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(cx - 28, cy - 36, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return c;
    }

    const baseCol = fallbackHexToRgb3(irisHex);
    const darkCol = scaleRgb(baseCol, 0.55);
    const lightCol = lerpRgb(baseCol, [1, 1, 1], 0.62);
    const paleCol = lerpRgb(baseCol, [1, 1, 1], 0.82);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - rx, cy + 8);
    ctx.bezierCurveTo(cx - rx * 0.72, cy - ry * 1.06, cx + rx * 0.62, cy - ry * 1.02, cx + rx * 1.02, cy + 4);
    ctx.bezierCurveTo(cx + rx * 0.68, cy + ry * 0.96, cx - rx * 0.65, cy + ry * 0.96, cx - rx, cy + 8);
    ctx.closePath();

    const scGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
    scGrad.addColorStop(0, "#c8d4e3");
    scGrad.addColorStop(0.32, "#f2f6fb");
    scGrad.addColorStop(1, "#ffffff");
    ctx.fillStyle = scGrad;
    ctx.fill();
    ctx.clip();

    const irX = cx - 8;
    const irY = cy + 6;
    const irR = ry * 0.92;
    const irGrad = ctx.createLinearGradient(irX, irY - irR, irX, irY + irR);
    irGrad.addColorStop(0, rgb3ToHex(darkCol));
    irGrad.addColorStop(0.45, rgb3ToHex(baseCol));
    irGrad.addColorStop(0.8, rgb3ToHex(lightCol));
    irGrad.addColorStop(1, rgb3ToHex(paleCol));
    ctx.fillStyle = irGrad;
    ctx.beginPath();
    ctx.ellipse(irX, irY, irR * 0.95, irR * 1.02, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(" + Math.round(darkCol[0] * 255) + ", " + Math.round(darkCol[1] * 255) + ", " + Math.round(darkCol[2] * 255) + ", 0.65)";
    ctx.lineWidth = 7;
    ctx.stroke();

    const pR = irR * 0.42 * pupilScale;
    const pGrad = ctx.createRadialGradient(irX, irY - 4, pR * 0.15, irX, irY, pR * 1.25);
    pGrad.addColorStop(0, "rgba(" + Math.round(darkCol[0] * 210) + ", " + Math.round(darkCol[1] * 210) + ", " + Math.round(darkCol[2] * 225) + ", 0.85)");
    pGrad.addColorStop(0.65, "rgba(" + Math.round(baseCol[0] * 255) + ", " + Math.round(baseCol[1] * 255) + ", " + Math.round(baseCol[2] * 255) + ", 0.45)");
    pGrad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.arc(irX, irY, pR * 1.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 255, 255, 0.58)";
    ctx.beginPath();
    ctx.ellipse(irX, irY + irR * 0.46, irR * 0.58, irR * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(72, 88, 118, 0.24)";
    ctx.fillRect(cx - rx - 10, cy - ry - 10, rx * 2 + 20, ry * 0.64);

    ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
    ctx.beginPath();
    ctx.ellipse(irX - irR * 0.38, irY - irR * 0.42, 22, 16, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(irX - irR * 0.72, irY + irR * 0.32, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(irX + irR * 0.05, irY + irR * 0.52, 9, 15, 0.08, 0, Math.PI * 2);
    ctx.fill();

    if (eyeStyle === "Starry") {
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      ctx.beginPath();
      for (let si = 0; si < 8; si++) {
        const ang = si * Math.PI / 4;
        const rad = si % 2 === 0 ? 34 : 11;
        const sx = irX + Math.cos(ang) * rad, sy = irY + Math.sin(ang) * rad;
        if (si === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
    }

    if (eyeStyle === "Sleepy") {
      ctx.fillStyle = skinColor;
      ctx.fillRect(cx - rx - 10, cy - ry - 10, rx * 2 + 20, ry * 0.85);
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(105, 118, 138, 0.58)";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.85, cy + ry * 0.42);
    ctx.bezierCurveTo(cx - rx * 0.35, cy + ry * 0.94, cx + rx * 0.45, cy + ry * 0.92, cx + rx * 0.94, cy + ry * 0.25);
    ctx.stroke();

    const lashCol = "#5c6b7c";
    const lashEdgeCol = "#3b4654";
    ctx.fillStyle = lashCol;
    ctx.strokeStyle = lashEdgeCol;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - rx * 1.04, cy + 12);
    ctx.bezierCurveTo(cx - rx * 0.72, cy - ry * 1.24, cx + rx * 0.65, cy - ry * 1.18, cx + rx * 1.16, cy - 18);
    ctx.lineTo(cx + rx * 1.32, cy - 34);
    ctx.lineTo(cx + rx * 1.04, cy + 20);
    ctx.bezierCurveTo(cx + rx * 0.6, cy - ry * 0.86, cx - rx * 0.64, cy - ry * 0.9, cx - rx * 1.04, cy + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const tufts = [
      { x: cx - rx * 0.42, y: cy - ry * 0.9, dx: -16, dy: -46, w: 18 },
      { x: cx - rx * 0.08, y: cy - ry * 1.02, dx: 4, dy: -56, w: 20 },
      { x: cx + rx * 0.28, y: cy - ry * 0.94, dx: 24, dy: -54, w: 20 },
      { x: cx + rx * 0.64, y: cy - ry * 0.74, dx: 46, dy: -46, w: 22 },
      { x: cx + rx * 0.94, y: cy - ry * 0.44, dx: 62, dy: -30, w: 24 },
    ];
    for (let i = 0; i < tufts.length; i++) {
      const tf = tufts[i];
      ctx.beginPath();
      ctx.moveTo(tf.x - tf.w * 0.55, tf.y + 8);
      ctx.quadraticCurveTo(tf.x + tf.dx * 0.35, tf.y + tf.dy * 0.65, tf.x + tf.dx, tf.y + tf.dy);
      ctx.quadraticCurveTo(tf.x + tf.w * 0.55 + tf.dx * 0.25, tf.y + tf.dy * 0.45, tf.x + tf.w * 0.65, tf.y + 12);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = "rgba(110, 122, 138, 0.45)";
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.72, cy - ry * 1.08);
    ctx.quadraticCurveTo(cx + rx * 0.05, cy - ry * 1.48, cx + rx * 0.88, cy - ry * 0.95);
    ctx.stroke();

    ctx.restore();
    return c;
  }

  // 3) drawStylizedMouthPath (lines 13538-13640)
  function drawStylizedMouthPath(ctx, mouthStyle, expression, open, smile, tension) {
    const op = Math.max(0, Math.min(1, open || 0));
    const sm = Math.max(-0.4, Math.min(1, smile || 0));
    const tn = Math.max(0, Math.min(1, tension || 0));
    const widthMul = 1 + sm * 0.14 - tn * 0.12 - op * 0.08;
    const cornerLift = -sm * 18 + tn * 4;
    ctx.strokeStyle = "#48515e";
    ctx.lineWidth = 11.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (op > 0.14 && expression !== "Surprised") {
      const effOpen = (op - 0.14) / 0.86;
      const hw = (36 + sm * 14 - tn * 8) * widthMul;
      const topY = -8 - effOpen * 4 + cornerLift * 0.25;
      const botY = 6 + effOpen * 32;
      const midTopY = -12 - effOpen * 5 + sm * 3;
      ctx.fillStyle = "#cf6d7a";
      ctx.beginPath();
      ctx.moveTo(-hw, topY + cornerLift * 0.35);
      ctx.quadraticCurveTo(0, midTopY, hw, topY + cornerLift * 0.35);
      ctx.quadraticCurveTo(hw * 0.78, botY, 0, botY + 2);
      ctx.quadraticCurveTo(-hw * 0.78, botY, -hw, topY + cornerLift * 0.35);
      ctx.closePath();
      ctx.fill();
      if (effOpen > 0.35) {
        ctx.fillStyle = "#e58a96";
        ctx.beginPath();
        ctx.ellipse(0, botY - 5, hw * 0.44, 5 + effOpen * 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "#535d6b";
      ctx.lineWidth = 9.5;
      ctx.stroke();
      return;
    }

    if (expression === "Surprised") {
      ctx.fillStyle = "#c86b74";
      ctx.beginPath();
      ctx.ellipse(0, 6, 26 * widthMul, 30 * (1 + op * 0.25), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (expression === "Happy" || mouthStyle === "Open") {
      const openH = 42 + sm * 10 + op * 14 - tn * 10;
      ctx.fillStyle = "#d4707c";
      ctx.beginPath();
      ctx.moveTo(-58 * widthMul, -10 + cornerLift * 0.3);
      ctx.quadraticCurveTo(0, -18, 58 * widthMul, -10 + cornerLift * 0.3);
      ctx.quadraticCurveTo(44 * widthMul, openH, 0, openH);
      ctx.quadraticCurveTo(-44 * widthMul, openH, -58 * widthMul, -10 + cornerLift * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-38 * widthMul, -10, 76 * widthMul, 14);
    } else if (mouthStyle === "Blep" || mouthStyle === "Cat") {
      if (mouthStyle === "Blep" && tn < 0.55) {
        const blepAlpha = Math.max(0.15, 1 - tn * 1.4);
        ctx.save();
        ctx.globalAlpha = blepAlpha;
        ctx.fillStyle = "#e58a96";
        ctx.strokeStyle = "#a85a68";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(-46 * widthMul, 8);
        ctx.bezierCurveTo(-56 * widthMul, 38, -28 * widthMul, 46, -12 * widthMul, 16);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = "#48515e";
      ctx.lineWidth = 11.5;
      const dip = 26 * (1 - tn * 0.42) + sm * 6;
      ctx.beginPath();
      ctx.moveTo(-64 * widthMul, -2 + cornerLift);
      ctx.quadraticCurveTo(-36 * widthMul, dip, 0, 2 - tn * 2);
      ctx.quadraticCurveTo(36 * widthMul, dip, 64 * widthMul, -2 + cornerLift);
      ctx.stroke();
    } else if (mouthStyle === "Smile") {
      const curve = 28 + sm * 18 - tn * 18;
      ctx.beginPath();
      ctx.moveTo(-52 * widthMul, -4 + cornerLift * 0.65);
      ctx.quadraticCurveTo(0, curve, 52 * widthMul, -4 + cornerLift * 0.65);
      ctx.stroke();
    } else if (mouthStyle === "Smirk") {
      ctx.beginPath();
      ctx.moveTo(-48 * widthMul, 8 + cornerLift * 0.3);
      ctx.quadraticCurveTo(8, 12 + sm * 8 - tn * 6, 56 * widthMul, -12 + cornerLift * 0.7);
      ctx.stroke();
    } else if (mouthStyle === "Pout") {
      const arch = -8 + sm * 20;
      ctx.beginPath();
      ctx.moveTo(-34 * widthMul, 8 + cornerLift * 0.5);
      ctx.quadraticCurveTo(0, arch, 34 * widthMul, 8 + cornerLift * 0.5);
      ctx.stroke();
    } else {
      const curve = 4 + sm * 22 - tn * 6;
      ctx.beginPath();
      ctx.moveTo(-46 * widthMul, 4 + cornerLift * 0.6);
      ctx.quadraticCurveTo(0, curve, 46 * widthMul, 4 + cornerLift * 0.6);
      ctx.stroke();
    }
  }

  // 4) createRobloxFaceBaseTexture (lines 13487-13537)
  function createRobloxFaceBaseCanvas(opts) {
    const o = opts || {};
    const mouthStyle = o.mouthStyle || "Blep";
    const mouthScale = o.mouthScale === undefined ? 1 : o.mouthScale;
    const blushStyle = o.blushStyle || "Soft";
    const expression = o.expression || "Neutral";
    const eyeSpacing = o.eyeSpacing === undefined ? 1 : o.eyeSpacing;
    const eyeY = o.eyeY === undefined ? 0 : o.eyeY;
    const drawMouth = o.drawMouth !== undefined ? !!o.drawMouth : false;

    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 1024;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, 1024, 1024);

    const toCy = (yh) => (1 - (yh + 0.42) / 0.76) * 1024;
    const eyeYh = -0.035 + eyeY;
    const sp = 0.205 * eyeSpacing / 0.92 * 1024;
    const cheekY = toCy(eyeYh - 0.14);
    const mouthY = toCy(eyeYh - 0.215);

    if (blushStyle !== "None") {
      const signs = [-1, 1];
      for (let si = 0; si < signs.length; si++) {
        const sgn = signs[si];
        const bx = 512 + sgn * (sp + 26);
        const rad = blushStyle === "Full" ? 145 : 118;
        const bGrad = ctx.createRadialGradient(bx, cheekY, 10, bx, cheekY, rad);
        bGrad.addColorStop(0, "rgba(246, 146, 164, 0.64)");
        bGrad.addColorStop(0.55, "rgba(246, 146, 164, 0.30)");
        bGrad.addColorStop(1, "rgba(246, 146, 164, 0.0)");
        ctx.fillStyle = bGrad;
        ctx.beginPath();
        ctx.ellipse(bx, cheekY, rad * 1.15, rad * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        if (blushStyle === "Lines" || blushStyle === "Soft") {
          ctx.strokeStyle = "rgba(234, 122, 144, 0.46)";
          ctx.lineWidth = 4.6;
          ctx.lineCap = "round";
          const cnt = blushStyle === "Lines" ? 5 : 4;
          for (let li = 0; li < cnt; li++) {
            const lx = bx - 48 + li * 26;
            ctx.beginPath();
            ctx.moveTo(lx + 4, cheekY - 22);
            ctx.lineTo(lx - 4, cheekY + 24);
            ctx.stroke();
          }
        }
      }
    }

    if (drawMouth) {
      ctx.save();
      ctx.translate(512, mouthY);
      ctx.scale(mouthScale, mouthScale);
      drawStylizedMouthPath(ctx, mouthStyle, expression, 0, 0, 0);
      ctx.restore();
    }

    return c;
  }

  // 5) createDynamicRobloxMouthCanvas (lines 13641-13683 — exact 256x128 translate(128, 60.5) scale(0.639, 0.528))
  function createDynamicRobloxMouthCanvas(opts) {
    const o = opts || {};
    const mouthStyle = o.mouthStyle || "Blep";
    const mouthScale = o.mouthScale === undefined ? 1 : o.mouthScale;
    const expression = o.expression || "Neutral";
    const open = o.open || 0;
    const smile = o.smile || 0;
    const tension = o.tension || 0;

    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.translate(128, 60.5);
    ctx.scale(0.639 * mouthScale, 0.528 * mouthScale);
    drawStylizedMouthPath(ctx, mouthStyle, expression, open, smile, tension);
    ctx.restore();
    return c;
  }

  // Exact 8 Inner Bangs gap spikes (DefaultAnime / Default bangs, lines 11840-11849)
  const INNER_BANG_SPECS = Object.freeze([
    { x: -0.37, w: 0.090, h: 0.29, rz:  0.03 },
    { x: -0.25, w: 0.088, h: 0.25, rz:  0.02 },
    { x: -0.13, w: 0.085, h: 0.24, rz:  0.00 },
    { x: -0.02, w: 0.088, h: 0.28, rz: -0.01 },
    { x:  0.09, w: 0.085, h: 0.25, rz:  0.01 },
    { x:  0.20, w: 0.088, h: 0.24, rz: -0.01 },
    { x:  0.31, w: 0.090, h: 0.27, rz: -0.02 },
    { x:  0.41, w: 0.088, h: 0.30, rz: -0.03 },
  ]);

  // Exact 9 Outer Bangs strands (DefaultAnime / Default bangs, lines 11990-12000)
  const OUTER_BANG_SPECS = Object.freeze([
    { x: -0.43, w: 0.13, bw: 0.09, h: 0.34, z: 0.525, rz:  0.04, hi: true  },
    { x: -0.31, w: 0.14, bw: 0.10, h: 0.27, z: 0.538, rz:  0.02, hi: false },
    { x: -0.19, w: 0.13, bw: 0.08, h: 0.22, z: 0.548, rz:  0.01, hi: true  },
    { x: -0.08, w: 0.12, bw: 0.07, h: 0.29, z: 0.556, rz: -0.02, hi: false },
    { x:  0.03, w: 0.13, bw: 0.08, h: 0.33, z: 0.562, rz:  0.03, hi: true  },
    { x:  0.14, w: 0.12, bw: 0.07, h: 0.24, z: 0.550, rz: -0.02, hi: false },
    { x:  0.25, w: 0.13, bw: 0.09, h: 0.21, z: 0.544, rz: -0.01, hi: true  },
    { x:  0.36, w: 0.14, bw: 0.10, h: 0.29, z: 0.534, rz: -0.03, hi: false },
    { x:  0.45, w: 0.12, bw: 0.08, h: 0.35, z: 0.522, rz: -0.04, hi: true  },
  ]);

  // Exact 3 Side Columns per side (sideColsCount = 3, lines 12085-12089)
  const SIDE_COL_SPECS = Object.freeze([
    { z: -0.32, d: 0.26, h: 1.14 },
    { z: -0.05, d: 0.26, h: 1.02 },
    { z:  0.21, d: 0.22, h: 0.88 },
  ]);

  // Exact 3 Inner Side Gap spikes per side (derived from SIDE_COL_SPECS, lines 12120-12131)
  const SIDE_INNER_GAPS = Object.freeze([
    { z: -0.32 - Math.max(0.11, 0.26 * 0.46), h: 1.14 * 0.74 },
    { z: (-0.32 + -0.05) * 0.5,               h: Math.min(1.14, 1.02) * 0.79 },
    { z: (-0.05 +  0.21) * 0.5,               h: Math.min(1.02, 0.88) * 0.79 },
  ]);

  // Exact 5 Back Mid Columns (backColsCount = 5, lines 12318-12324)
  const BACK_MID_SPECS = Object.freeze([
    { x: -0.39, w: 0.22, h: 1.22 },
    { x: -0.20, w: 0.22, h: 1.34 },
    { x:  0.00, w: 0.23, h: 1.40 },
    { x:  0.20, w: 0.22, h: 1.34 },
    { x:  0.39, w: 0.22, h: 1.22 },
  ]);

  // Exact 4 Back Inner Gap Spikes (derived from BACK_MID_SPECS, lines 12350-12356)
  const BACK_INNER_GAPS = Object.freeze([
    { x: -0.295, h: 1.22 * 0.76 },
    { x: -0.100, h: 1.34 * 0.76 },
    { x:  0.100, h: 1.34 * 0.76 },
    { x:  0.295, h: 1.22 * 0.76 },
  ]);

  // Exact 4 Back Outer Layer Spikes (backOuterCount = 4, lines 12449-12454)
  const BACK_OUTER_SPECS = Object.freeze([
    { x: -0.31, w: 0.17, h: 1.02, z: -0.595 },
    { x: -0.10, w: 0.19, h: 1.18, z: -0.610 },
    { x:  0.11, w: 0.19, h: 1.15, z: -0.608 },
    { x:  0.32, w: 0.17, h: 1.00, z: -0.595 },
  ]);

  // Precomputed parametric Ahoge spine points (exact createCurvedAhogeGeo equations, lines 11344-11350)
  function sampleAhogeSpine(len, archX, archZ, curlTipY, segs) {
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const y = len * (Math.sin(t * Math.PI * 0.64) * 0.96 + t * 0.14 - curlTipY * Math.pow(t, 2.6));
      const x = archX * Math.pow(t, 1.45);
      const z = archZ * Math.sin(t * Math.PI * 0.85);
      pts.push([x, y, z, t]);
    }
    return pts;
  }

  function create(helpers) {
    if (!helpers || typeof helpers.charMatChild !== "function" || typeof helpers.pushPartBox !== "function") {
      throw new Error("ToramHeroHairFace.create(helpers) requires charMatChild and pushPartBox.");
    }

    const charMatChild = helpers.charMatChild;
    const pushPartBox = helpers.pushPartBox;
    const pushPartSphere = typeof helpers.pushPartSphere === "function" ? helpers.pushPartSphere : pushPartBox;
    const pushPartCylinder = typeof helpers.pushPartCylinder === "function" ? helpers.pushPartCylinder : pushPartBox;
    const hasTorus = typeof helpers.pushPartTorus === "function";
    const pushPartTorus = hasTorus ? helpers.pushPartTorus : null;
    const pushPartHairStrand = typeof helpers.pushPartHairStrand === "function" ? helpers.pushPartHairStrand : pushPartBox;
    const registerCustomMesh = typeof helpers.registerCustomMesh === "function" ? helpers.registerCustomMesh : null;
    const pushPartCustomMesh = typeof helpers.pushPartCustomMesh === "function" ? helpers.pushPartCustomMesh : null;

    // 1:1 Port of createCurvedSpikeStrandGeo (toram_morning_hq_grass.html lines 11440-11550)
    // Normalized by invH = 1 / h so localPos.y spans [-0.52, +0.50] for anime_character.wgsl crimson tip gradient,
    // and rendered at uniform scale (h, h, h) to preserve 100% exact normals, widths, depths & curve arcs!
    function buildCurvedSpikeStrandMesh(opts) {
      const h = Math.max(0.01, opts.h || 0.45);
      const invH = 1.0 / h;
      const topW = (opts.topW || 0.08) * invH;
      const topD = (opts.topD || 0.05) * invH;
      const flickX = (opts.flickX || 0) * invH;
      const flickZ = (opts.flickZ || 0) * invH;
      const upturnY = (opts.upturnY !== undefined ? opts.upturnY : 0) * invH;
      const tipTaper = opts.tipTaper !== undefined ? opts.tipTaper : 0.12;
      const bendStart = opts.bendStart !== undefined ? opts.bendStart : 0.36;
      const taperStart = opts.taperStart !== undefined ? opts.taperStart : 0.55;
      const seg = Math.max(6, opts.segments || 10);
      const bDenom = Math.max(0.05, 1.0 - bendStart);
      const tDenom = Math.max(0.05, 1.0 - taperStart);

      const pts = [];
      for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        const bendT = Math.max(0, (t - bendStart) / bDenom);
        const hookT = Math.max(0, (t - 0.5) / 0.5);
        const y = (0.5 - 1.02 * Math.sin(t * Math.PI * 0.56)) + upturnY * Math.pow(hookT, 2.1);
        const x = flickX * Math.pow(bendT, 1.55);
        const z = flickZ * Math.pow(bendT, 1.55);
        pts.push([x, y, z]);
      }

      const tangents = [];
      for (let i = 0; i <= seg; i++) {
        const p0 = pts[Math.max(0, i - 1)];
        const p1 = pts[Math.min(seg, i + 1)];
        let tx = p1[0] - p0[0], ty = p1[1] - p0[1], tz = p1[2] - p0[2];
        const l2 = tx * tx + ty * ty + tz * tz;
        if (l2 < 1e-8) { tx = 0; ty = -1; tz = 0; }
        else { const il = 1.0 / Math.sqrt(l2); tx *= il; ty *= il; tz *= il; }
        tangents.push([tx, ty, tz]);
      }

      const U = [];
      const V = [];
      const t0 = tangents[0];
      const ref0 = Math.abs(t0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      let ux = ref0[1] * t0[2] - ref0[2] * t0[1];
      let uy = ref0[2] * t0[0] - ref0[0] * t0[2];
      let uz = ref0[0] * t0[1] - ref0[1] * t0[0];
      let ul = Math.hypot(ux, uy, uz) || 1;
      U.push([ux / ul, uy / ul, uz / ul]);
      let vx = t0[1] * U[0][2] - t0[2] * U[0][1];
      let vy = t0[2] * U[0][0] - t0[0] * U[0][2];
      let vz = t0[0] * U[0][1] - t0[1] * U[0][0];
      let vl = Math.hypot(vx, vy, vz) || 1;
      V.push([vx / vl, vy / vl, vz / vl]);

      for (let i = 1; i <= seg; i++) {
        const ti = tangents[i];
        const prevU = U[i - 1];
        const dotUT = prevU[0] * ti[0] + prevU[1] * ti[1] + prevU[2] * ti[2];
        let px = prevU[0] - ti[0] * dotUT;
        let py = prevU[1] - ti[1] * dotUT;
        let pz = prevU[2] - ti[2] * dotUT;
        const pl2 = px * px + py * py + pz * pz;
        if (pl2 > 1e-6) {
          const ipl = 1.0 / Math.sqrt(pl2);
          U.push([px * ipl, py * ipl, pz * ipl]);
        } else {
          U.push([prevU[0], prevU[1], prevU[2]]);
        }
        const ui = U[i];
        vx = ti[1] * ui[2] - ti[2] * ui[1];
        vy = ti[2] * ui[0] - ti[0] * ui[2];
        vz = ti[0] * ui[1] - ti[1] * ui[0];
        vl = Math.hypot(vx, vy, vz) || 1;
        V.push([vx / vl, vy / vl, vz / vl]);
      }

      const profile = [
        [1, 0], [0.42, 1], [-0.42, 1], [-1, 0], [-0.42, -1], [0.42, -1]
      ];
      const K = profile.length;
      const pos = [];
      for (let i = 0; i < seg; i++) {
        const t = i / seg;
        const bodyEnv = 1.0 - 0.16 * Math.min(1.0, t / Math.max(0.05, taperStart));
        const tipEnv = t <= taperStart ? 1.0 : Math.pow(Math.max(0.02, 1.0 - ((t - taperStart) / tDenom) * (1.0 - tipTaper)), 1.05);
        const taper = bodyEnv * tipEnv;
        const hw = topW * 0.5 * taper;
        const hd = topD * 0.5 * taper;
        const p = pts[i], uVec = U[i], vVec = V[i];
        for (let k = 0; k < K; k++) {
          const lx = profile[k][0] * hw;
          const lz = profile[k][1] * hd;
          pos.push(
            p[0] + uVec[0] * lx + vVec[0] * lz,
            p[1] + uVec[1] * lx + vVec[1] * lz,
            p[2] + uVec[2] * lx + vVec[2] * lz
          );
        }
      }
      const tipIdx = pos.length / 3;
      pos.push(pts[seg][0], pts[seg][1], pts[seg][2]);
      const topIdx = pos.length / 3;
      pos.push(pts[0][0], pts[0][1], pts[0][2]);

      const idxArr = [];
      for (let i = 0; i < seg - 1; i++) {
        for (let k = 0; k < K; k++) {
          const kNext = (k + 1) % K;
          const a = i * K + k, b = i * K + kNext;
          const c = (i + 1) * K + kNext, d = (i + 1) * K + k;
          idxArr.push(a, b, c, a, c, d);
        }
      }
      const lastRing = (seg - 1) * K;
      for (let k = 0; k < K; k++) {
        const kNext = (k + 1) % K;
        idxArr.push(lastRing + k, lastRing + kNext, tipIdx);
        idxArr.push(topIdx, kNext, k);
      }

      // Compute smooth vertex normals
      const vCount = pos.length / 3;
      const nrm = new Float32Array(vCount * 3);
      for (let i = 0; i < idxArr.length; i += 3) {
        const i0 = idxArr[i] * 3, i1 = idxArr[i + 1] * 3, i2 = idxArr[i + 2] * 3;
        const ax = pos[i1] - pos[i0], ay = pos[i1 + 1] - pos[i0 + 1], az = pos[i1 + 2] - pos[i0 + 2];
        const bx = pos[i2] - pos[i0], by = pos[i2 + 1] - pos[i0 + 1], bz = pos[i2 + 2] - pos[i0 + 2];
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        nrm[i0] += nx; nrm[i0 + 1] += ny; nrm[i0 + 2] += nz;
        nrm[i1] += nx; nrm[i1 + 1] += ny; nrm[i1 + 2] += nz;
        nrm[i2] += nx; nrm[i2 + 1] += ny; nrm[i2 + 2] += nz;
      }
      const vertices = new Float32Array(vCount * 6);
      for (let v = 0; v < vCount; v++) {
        const v3 = v * 3, v6 = v * 6;
        let nx = nrm[v3], ny = nrm[v3 + 1], nz = nrm[v3 + 2];
        const nl = Math.hypot(nx, ny, nz) || 1;
        vertices[v6] = pos[v3]; vertices[v6 + 1] = pos[v3 + 1]; vertices[v6 + 2] = pos[v3 + 2];
        vertices[v6 + 3] = nx / nl; vertices[v6 + 4] = ny / nl; vertices[v6 + 5] = nz / nl;
      }
      return { vertices, indices: new Uint16Array(idxArr) };
    }

    // 1:1 Crisp Beveled Box Mesh for Hair Crown (exact 5mm bevel = 0.005 instead of oversized unit bevel)
    function buildSharpBeveledBoxMesh(w, h, d, bevel) {
      const b = Math.min(bevel || 0.005, Math.min(w, h, d) * 0.24);
      const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
      const ix = hx - b, iy = hy - b, iz = hz - b;
      // 3-ring rounded cube subdivision (smooth shading on bevels, crisp flat faces)
      const seg = 2;
      const pos = [];
      const nrm = [];
      const idx = [];
      const faces = [
        { ax: 0, ay: 1, az: 2, sx: 1, sy: 1, sz: 1 },   // +Z
        { ax: 0, ay: 1, az: 2, sx: -1, sy: 1, sz: -1 }, // -Z
        { ax: 2, ay: 1, az: 0, sx: -1, sy: 1, sz: 1 },  // +X
        { ax: 2, ay: 1, az: 0, sx: 1, sy: 1, sz: -1 },  // -X
        { ax: 0, ay: 2, az: 1, sx: 1, sy: -1, sz: 1 },  // +Y
        { ax: 0, ay: 2, az: 1, sx: 1, sy: 1, sz: -1 },  // -Y
      ];
      const half = [hx, hy, hz];
      const inner = [ix, iy, iz];
      const N = 4; // 4x4 grid per face -> crisp bevel corners
      const uStops = [-1.0, -0.82, 0.0, 0.82, 1.0];
      for (let f = 0; f < 6; f++) {
        const fc = faces[f];
        const base = pos.length / 3;
        for (let r = 0; r <= N; r++) {
          for (let c = 0; c <= N; c++) {
            const p = [0, 0, 0];
            p[fc.ax] = uStops[c] * fc.sx * half[fc.ax];
            p[fc.ay] = uStops[r] * fc.sy * half[fc.ay];
            p[fc.az] = fc.sz * half[fc.az];
            // Clamp to inner box and project remaining delta onto sphere of radius b
            const cx = clampNum(p[0], -ix, ix);
            const cy = clampNum(p[1], -iy, iy);
            const cz = clampNum(p[2], -iz, iz);
            let dx = p[0] - cx, dy = p[1] - cy, dz = p[2] - cz;
            const dl = Math.hypot(dx, dy, dz);
            if (dl > 1e-6) {
              const s = b / dl;
              dx *= s; dy *= s; dz *= s;
              pos.push(cx + dx, cy + dy, cz + dz);
              nrm.push(dx / b, dy / b, dz / b);
            } else {
              pos.push(p[0], p[1], p[2]);
              const fn = [0, 0, 0];
              fn[fc.az] = fc.sz;
              nrm.push(fn[0], fn[1], fn[2]);
            }
          }
        }
        const stride = N + 1;
        for (let r = 0; r < N; r++) {
          for (let c = 0; c < N; c++) {
            const a = base + r * stride + c;
            const b0 = a + 1;
            const c0 = a + stride + 1;
            const d0 = a + stride;
            idx.push(a, b0, c0, a, c0, d0);
          }
        }
      }
      const vCount = pos.length / 3;
      const vertices = new Float32Array(vCount * 6);
      for (let v = 0; v < vCount; v++) {
        const v3 = v * 3, v6 = v * 6;
        vertices[v6] = pos[v3]; vertices[v6 + 1] = pos[v3 + 1]; vertices[v6 + 2] = pos[v3 + 2];
        vertices[v6 + 3] = nrm[v3]; vertices[v6 + 4] = nrm[v3 + 1]; vertices[v6 + 5] = nrm[v3 + 2];
      }
      return { vertices, indices: new Uint16Array(idx) };
    }

    const curvedMeshCache = new Map();
    function pushCurvedHairStrand(key, parentMat, px, py, pz, rx, ry, rz, spec, col, rim, em, inkScale, gradMode) {
      if (registerCustomMesh && pushPartCustomMesh) {
        let mId = curvedMeshCache.get(key);
        if (mId === undefined) {
          mId = registerCustomMesh(buildCurvedSpikeStrandMesh(spec), 2);
          curvedMeshCache.set(key, mId);
        }
        if (mId >= 0) {
          const h = spec.h;
          pushPartCustomMesh(mId, parentMat, px, py, pz, rx, ry, rz, h, h, h, col, rim, em, inkScale, gradMode);
          return;
        }
      }
      pushPartHairStrand(parentMat, px, py, pz, rx, ry, rz, spec.topW, spec.h, spec.topD, col, rim, em, inkScale, gradMode);
    }

    function pushCrownBeveledBox(key, parentMat, px, py, pz, rx, ry, rz, w, h, d, col, rim, em, inkScale, gradMode) {
      if (registerCustomMesh && pushPartCustomMesh) {
        let mId = curvedMeshCache.get(key);
        if (mId === undefined) {
          mId = registerCustomMesh(buildSharpBeveledBoxMesh(w, h, d, 0.005), 2);
          curvedMeshCache.set(key, mId);
        }
        if (mId >= 0) {
          pushPartCustomMesh(mId, parentMat, px, py, pz, rx, ry, rz, 1, 1, 1, col, rim, em, inkScale, gradMode);
          return;
        }
      }
      pushPartBox(parentMat, px, py, pz, rx, ry, rz, w, h, d, col, rim, em, inkScale, gradMode);
    }
    const rawTranslucentBox = typeof helpers.pushTranslucentBox === "function" ? helpers.pushTranslucentBox : null;
    const rawTranslucentSphere = typeof helpers.pushTranslucentSphere === "function" ? helpers.pushTranslucentSphere : null;
    const hexToRgb3 = typeof helpers.hexToRgb3 === "function" ? helpers.hexToRgb3 : fallbackHexToRgb3;
    const registerFaceTexture = typeof helpers.registerFaceTexture === "function" ? helpers.registerFaceTexture : null;
    const pushFaceDecal = typeof helpers.pushFaceDecal === "function" ? helpers.pushFaceDecal : null;

    // Register the 6 crisp Canvas2D face/eye/mouth textures ONCE with WebGPU FaceDecalRenderer
    const TEX_KEYS = Object.freeze({
      faceBase: "hero_face_base",
      eyeL: "hero_eye_l",
      eyeR: "hero_eye_r",
      mouthIdle: "hero_mouth_idle",
      mouthRun: "hero_mouth_run",
      mouthAtk: "hero_mouth_atk",
    });

    let hasFaceDecals = false;
    if (registerFaceTexture && pushFaceDecal && typeof document !== "undefined") {
      const feDef = DEFAULT_CONFIG.faceEngine;
      const isPainterlyEye = feDef.eyeStyle === "Roblox";
      const makeEyeCanvas = isPainterlyEye ? createRobloxEyeCanvas : createCrispAnimeEyeCanvas;

      const faceBaseCanvas = createRobloxFaceBaseCanvas({
        browStyle: feDef.browStyle,
        mouthStyle: feDef.mouthStyle,
        mouthScale: feDef.mouthScale,
        blushStyle: feDef.blushStyle,
        expression: "Neutral",
        eyeSpacing: feDef.eyeSpacing,
        eyeY: feDef.eyeY,
        drawMouth: false,
      });

      const eyeLCanvas = makeEyeCanvas({
        irisHex: DEFAULT_CONFIG.leftEyeColor,
        eyeStyle: feDef.eyeStyle,
        pupilScale: feDef.pupilScale,
        isLeft: true,
        skinColor: DEFAULT_CONFIG.skinColor,
      });

      const eyeRCanvas = makeEyeCanvas({
        irisHex: DEFAULT_CONFIG.oddEye ? DEFAULT_CONFIG.rightEyeColor : DEFAULT_CONFIG.leftEyeColor,
        eyeStyle: feDef.eyeStyle,
        pupilScale: feDef.pupilScale,
        isLeft: false,
        skinColor: DEFAULT_CONFIG.skinColor,
      });

      const mouthIdleCanvas = createDynamicRobloxMouthCanvas({
        mouthStyle: feDef.mouthStyle,
        mouthScale: feDef.mouthScale,
        expression: "Neutral",
        open: 0.0,
        smile: 0.0,
        tension: 0.0,
      });

      const mouthRunCanvas = createDynamicRobloxMouthCanvas({
        mouthStyle: feDef.mouthStyle,
        mouthScale: feDef.mouthScale,
        expression: "Neutral",
        open: 0.0,
        smile: 0.0,
        tension: 0.75,
      });

      const mouthAtkCanvas = createDynamicRobloxMouthCanvas({
        mouthStyle: feDef.mouthStyle,
        mouthScale: feDef.mouthScale,
        expression: "Neutral",
        open: 0.72,
        smile: 0.0,
        tension: 0.65,
      });

      registerFaceTexture(TEX_KEYS.faceBase, faceBaseCanvas, true);
      registerFaceTexture(TEX_KEYS.eyeL, eyeLCanvas, true);
      registerFaceTexture(TEX_KEYS.eyeR, eyeRCanvas, true);
      registerFaceTexture(TEX_KEYS.mouthIdle, mouthIdleCanvas, true);
      registerFaceTexture(TEX_KEYS.mouthRun, mouthRunCanvas, true);
      registerFaceTexture(TEX_KEYS.mouthAtk, mouthAtkCanvas, true);
      hasFaceDecals = true;
    }

    // Preallocated zero-GC scratch matrices
    const mGroup = new Float32Array(16);
    const mSub = new Float32Array(16);
    const mEye = new Float32Array(16);
    const mBrow = new Float32Array(16);
    const mTrans = new Float32Array(16);

    // Unified translucent helper supporting both batcher-style (m16, r, g, b, a, rim, em)
    // and pushPart-style (parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, a, rim, em)
    function emitTranslucentSphere(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, alpha, rim, emissive) {
      if (rawTranslucentSphere) {
        if (rawTranslucentSphere.length >= 11) {
          rawTranslucentSphere(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, alpha, rim, emissive);
        } else {
          charMatChild(mTrans, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
          rawTranslucentSphere(mTrans, col[0], col[1], col[2], alpha, rim, emissive);
        }
      } else if (rawTranslucentBox) {
        if (rawTranslucentBox.length >= 11) {
          rawTranslucentBox(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, alpha, rim, emissive);
        } else {
          charMatChild(mTrans, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
          rawTranslucentBox(mTrans, col[0], col[1], col[2], alpha, rim, emissive);
        }
      }
    }

    function emitTranslucentBox(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, alpha, rim, emissive) {
      if (rawTranslucentBox) {
        if (rawTranslucentBox.length >= 11) {
          rawTranslucentBox(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, alpha, rim, emissive);
        } else {
          charMatChild(mTrans, parent, px, py, pz, rx, ry, rz, sx, sy, sz);
          rawTranslucentBox(mTrans, col[0], col[1], col[2], alpha, rim, emissive);
        }
      } else {
        pushPartBox(parent, px, py, pz, rx, ry, rz, sx, sy, sz, col, rim, emissive, 0.0, 0.0);
      }
    }

    // ---- EXACT 1:1 PALETTE (createHairPalette + FaceEngine colors) ----
    const hairBase = hexToRgb3(DEFAULT_CONFIG.hairColor);        // #1c1f28
    const hairTip = hexToRgb3(DEFAULT_CONFIG.hairHighlight);     // #dc2626
    const shadowMul = clampNum(DEFAULT_CONFIG.hairSculpt.shadowDepth, 0.32, 0.95); // 0.64
    const hiBoost = clampNum(DEFAULT_CONFIG.hairSculpt.highlightBoost, 0.0, 1.0);  // 0.25
    const hairDeep = scaleRgb(hairBase, Math.max(0.56, 0.58 + shadowMul * 0.30));  // * 0.772
    const hairHi = lerpRgb(hairBase, [1.0, 1.0, 1.0], 0.018 + hiBoost * 0.036);    // +2.7% lift

    const leftIris = hexToRgb3(DEFAULT_CONFIG.leftEyeColor);     // #10b981 Emerald
    const rightIris = hexToRgb3(DEFAULT_CONFIG.rightEyeColor);   // #f59e0b Amber

    const PAL = Object.freeze({
      hairMain: hairBase,
      hairDeep: hairDeep,
      hairHi: hairHi,
      hairTip: hairTip,
      skin: hexToRgb3(DEFAULT_CONFIG.skinColor),
      // Starry Odd-Eyes (3D fallback palette)
      eyeLeft: leftIris,
      eyeLeftDark: scaleRgb(leftIris, 0.55),
      eyeLeftGlow: lerpRgb(leftIris, [1.0, 1.0, 1.0], 0.45),
      eyeRight: rightIris,
      eyeRightDark: scaleRgb(rightIris, 0.55),
      eyeRightGlow: lerpRgb(rightIris, [1.0, 1.0, 1.0], 0.45),
      sclera: hexToRgb3("#f8fafc"),
      pupil: hexToRgb3("#11131a"),
      shine: [1.0, 1.0, 1.0],
      lash: hexToRgb3("#161820"),
      lowerLash: hexToRgb3("#69768a"),
      // Arched Eyebrows: hairColor lerped 45% toward #1e222b (line 14211)
      browInk: lerpRgb(hairBase, hexToRgb3("#1e222b"), 0.45),
      browSketch: lerpRgb(hairBase, hexToRgb3("#4b5263"), 0.35),
      // Soft Cheek Blush (lines 13505, 13513)
      blush: hexToRgb3("#f498a6"),
      blushLine: hexToRgb3("#e88092"),
      // Dynamic Blep Mouth (lines 13544, 13554, 13597)
      mouthStroke: hexToRgb3("#535d6b"),
      mouthInner: hexToRgb3("#cf6d7a"),
      mouthBlep: hexToRgb3("#e58a96"),
      mouthBlepEdge: hexToRgb3("#a85a68"),
      // RoundGlasses (lines 14132-14133: 0x1e2028, 0x93c5fd)
      glassesFrame: hexToRgb3("#1e2028"),
      glassesLens: hexToRgb3("#93c5fd"),
    });

    // ---- EXACT 1:1 PER-GROUP DAMPED HAIR SPRINGS (r16HairSprings, lines 12767-12895) ----
    const hairSprings = {
      back: {
        stiffness: 42.0, damping: 6.2, linGain: 0.45, angGain: 0.52, gravGain: 0.24, breeze: 0.018,
        minRx: -0.02, maxRx: 0.24, maxRz: 0.14, rx: 0, rz: 0, vx: 0, vz: 0, phaseIdx: 0,
      },
      sideburns: {
        stiffness: 52.0, damping: 6.8, linGain: 0.28, angGain: 0.36, gravGain: 0.14, breeze: 0.012,
        minRx: -0.07, maxRx: 0.09, maxRz: 0.11, rx: 0, rz: 0, vx: 0, vz: 0, phaseIdx: 1,
      },
      bangs: {
        stiffness: 68.0, damping: 8.2, linGain: 0.14, angGain: 0.20, gravGain: 0.06, breeze: 0.008,
        minRx: -0.05, maxRx: 0.04, maxRz: 0.045, rx: 0, rz: 0, vx: 0, vz: 0, phaseIdx: 2,
      },
      edgeTips: {
        stiffness: 34.0, damping: 5.2, linGain: 0.48, angGain: 0.56, gravGain: 0.18, breeze: 0.022,
        minRx: -0.04, maxRx: 0.18, maxRz: 0.14, rx: 0, rz: 0, vx: 0, vz: 0, phaseIdx: 3,
      },
      ahoge: {
        stiffness: 48.0, damping: 4.5, linGain: 0.55, angGain: 0.65, gravGain: 0.12, breeze: 0.032,
        minRx: -0.22, maxRx: 0.22, maxRz: 0.22, rx: 0, rz: 0, vx: 0, vz: 0, phaseIdx: 4,
      },
    };
    const springList = [
      hairSprings.back,
      hairSprings.sideburns,
      hairSprings.bangs,
      hairSprings.edgeTips,
      hairSprings.ahoge,
    ];

    // Kinematic history for head acceleration & jump/land bounce
    const kinState = {
      prevVy: 0.0,
      prevSpeed: 0.0,
      prevYawVel: 0.0,
      bounce: 0.0,
      bounceV: 0.0,
    };

    // Exact 3-phase asymmetric blink + brow + mouth expression state (lines 17843-17896)
    const faceState = {
      isBlinking: false,
      blinkStartTime: 0.0,
      nextBlinkTime: 1.6,
      blinkDur: 0.19,
      blinkQueuedDouble: false,
      jumpBlinkArmed: true,
      seriousness: 0.0,
      blinkCloseAmt: 0.0,
      eyeScaleX: 1.0,
      eyeScaleY: 1.0,
      browFloat: 0.0,
      browFurrowY: 0.0,
      browFurrowTilt: 0.0,
      mouthTension: 0.0,
      mouthOpen: 0.0,
    };

    // ---- UPDATE HAIR SPRINGS & EYE BLINK / EXPRESSION STATE ----
    function updateSprings(dt, elapsed, p, headYawVel) {
      const safeDt = clampNum(dt || 0.016, 0.002, 0.045);
      const t = elapsed || 0.0;
      const pl = p || {};
      const normSpd = clampNum(pl.smoothSpeed || 0.0, 0.0, 1.0);
      const runFactor = clampNum(Math.max(pl.smoothRun || 0.0, (normSpd - 0.30) / 0.70), 0.0, 1.0);
      const vy = pl.vy || 0.0;
      const grounded = pl.grounded !== undefined ? !!pl.grounded : true;
      const dashing = (pl.dashTimer || 0) > 0;
      const attacking = (pl.attackTimer || 0) > 0;
      const landDip = (pl.landTimer || 0) > 0 ? Math.sin((pl.landTimer / 0.22) * Math.PI) : 0.0;
      const wc = pl.walkCycle || 0.0;
      const bounceLag = 0.5 - 0.5 * Math.cos((wc - 0.36) * 2.0);

      // 1) Local head velocity & angular velocity approximation matching updateHairKinematics (lines 12858-12885)
      const angYawVel = clampNum(headYawVel || 0.0, -4.0, 4.0);
      const yawAcc = clampNum((angYawVel - kinState.prevYawVel) / safeDt, -12.0, 12.0);
      kinState.prevYawVel = angYawVel;

      const spdAcc = clampNum((normSpd - kinState.prevSpeed) / safeDt, -6.0, 6.0);
      kinState.prevSpeed = normSpd;

      const vyAcc = clampNum((vy - kinState.prevVy) / safeDt, -18.0, 18.0);
      kinState.prevVy = vy;

      // Jump/land + footstep vertical bounce impulse
      const bounceTarget = (bounceLag - 0.5) * (0.20 + 0.14 * runFactor) * normSpd
        - clampNum(vy * 0.035, -0.25, 0.25)
        + landDip * 0.26;
      kinState.bounceV += ((bounceTarget - kinState.bounce) * 85.0 - kinState.bounceV * 9.0) * safeDt;
      kinState.bounce = clampNum(kinState.bounce + kinState.bounceV * safeDt, -0.35, 0.35);

      // Local forward/vertical/lateral velocity terms fed into r16HairSprings
      const vzLoc = clampNum(-(normSpd * (1.2 + 0.85 * runFactor) + (dashing ? 0.95 : 0.0) + spdAcc * 0.12), -2.2, 2.2);
      const vyLoc = clampNum(vy * 0.28 + kinState.bounce * 1.4 - vyAcc * 0.02, -2.2, 2.2);
      const vxLoc = clampNum(-angYawVel * 0.32 - yawAcc * 0.04, -2.2, 2.2);
      const angPitchVel = clampNum(spdAcc * 0.18 - landDip * 1.4, -4.0, 4.0);
      const angRollVel = clampNum(angYawVel * 0.35, -4.0, 4.0);
      const gravLocalZ = normSpd * (0.08 + 0.16 * runFactor) + (dashing ? 0.28 : 0.0);
      const gravLocalX = clampNum(angYawVel * 0.05, -0.30, 0.30);

      for (let i = 0; i < springList.length; i++) {
        const sp = springList[i];
        const phase = t * 2.2 + sp.phaseIdx * 0.9;
        const microWindX = Math.sin(phase) * sp.breeze;
        const microWindZ = Math.cos(phase * 0.85) * sp.breeze * 0.8;

        let targetX = (-vzLoc * 0.22 + Math.abs(vyLoc) * 0.16) * sp.linGain
          + (-angPitchVel * 0.12 + Math.abs(angYawVel) * 0.04) * sp.angGain
          + gravLocalZ * sp.gravGain
          + microWindX;
        let targetZ = (vxLoc * 0.24) * sp.linGain
          + (-angYawVel * 0.14 - angRollVel * 0.12) * sp.angGain
          + (-gravLocalX) * sp.gravGain
          + microWindZ;

        targetX = clampNum(targetX, sp.minRx, sp.maxRx);
        targetZ = clampNum(targetZ, -sp.maxRz, sp.maxRz);

        sp.vx += (targetX - sp.rx) * sp.stiffness * safeDt;
        sp.vz += (targetZ - sp.rz) * sp.stiffness * safeDt;
        const damp = Math.exp(-sp.damping * safeDt);
        sp.vx *= damp;
        sp.vz *= damp;
        sp.rx = clampNum(sp.rx + sp.vx * safeDt, sp.minRx, sp.maxRx);
        sp.rz = clampNum(sp.rz + sp.vz * safeDt, -sp.maxRz, sp.maxRz);
      }

      // 2) Expression & Exact 3-Phase Asymmetric Blink Curve (lines 17843-17896)
      const targetSerious = attacking
        ? 1.0
        : ((runFactor > 0.25 || dashing)
          ? 0.48 * clampNum((runFactor - 0.25) / 0.55, 0.0, 1.0) + (dashing ? 0.35 : 0.0)
          : 0.0);
      faceState.seriousness = dampNum(faceState.seriousness, clampNum(targetSerious, 0.0, 1.0), safeDt, attacking ? 12.0 : 6.5);
      const ser = faceState.seriousness;

      // Quick blink on jump takeoff
      if (vy > 5.0) {
        if (faceState.jumpBlinkArmed && !faceState.isBlinking) {
          faceState.isBlinking = true;
          faceState.blinkStartTime = t;
          faceState.blinkDur = 0.16;
          faceState.blinkQueuedDouble = false;
        }
        faceState.jumpBlinkArmed = false;
      } else if (grounded) {
        faceState.jumpBlinkArmed = true;
      }

      if (!faceState.isBlinking && t > faceState.nextBlinkTime) {
        faceState.isBlinking = true;
        faceState.blinkStartTime = t;
        faceState.blinkDur = 0.19;
        faceState.blinkQueuedDouble = Math.random() < 0.28;
      }

      let blinkCloseAmt = 0.0;
      if (faceState.isBlinking) {
        const bp = (t - faceState.blinkStartTime) / Math.max(0.05, faceState.blinkDur);
        if (bp >= 1.0) {
          faceState.isBlinking = false;
          if (faceState.blinkQueuedDouble) {
            faceState.blinkQueuedDouble = false;
            faceState.nextBlinkTime = t + 0.14;
          } else {
            faceState.nextBlinkTime = t + 2.2 + Math.random() * 2.1;
          }
        } else if (bp < 0.32) {
          // Fast snap close
          blinkCloseAmt = Math.sin((bp / 0.32) * (Math.PI * 0.5));
        } else if (bp < 0.52) {
          // Brief natural hold closed
          blinkCloseAmt = 1.0;
        } else {
          // Soft relaxed open
          blinkCloseAmt = Math.cos(((bp - 0.52) / 0.48) * (Math.PI * 0.5));
        }
      }

      const eyeFocusY = 1.0 - ser * 0.14;
      const eyeFocusX = 1.0 + ser * 0.035;
      faceState.blinkCloseAmt = blinkCloseAmt;
      faceState.eyeScaleY = Math.max(0.04, (1.0 - blinkCloseAmt * 0.96) * eyeFocusY);
      faceState.eyeScaleX = (1.0 + blinkCloseAmt * 0.08) * eyeFocusX;

      faceState.browFloat = Math.sin(t * 2.4 - 0.4) * 0.0014 * (1.0 - ser * 0.5) + (grounded ? 0.0 : 0.0024);
      faceState.browFurrowY = -ser * 0.0046 - blinkCloseAmt * 0.0044;
      faceState.browFurrowTilt = dampNum(faceState.browFurrowTilt, ser * 0.23, safeDt, 14.0);

      faceState.mouthTension = dampNum(faceState.mouthTension, ser, safeDt, 12.0);
      faceState.mouthOpen = dampNum(faceState.mouthOpen, attacking ? 0.55 : 0.0, safeDt, 16.0);
    }

    // ---- 1:1 GLASSES RENDERER (exact 4-bar BoxGeometry frame + rectangular lens from toram_morning_hq_grass.html L14305-14319) ----
    function drawRoundGlassesLensRim(parent, cx, cy, cz, gW, gH, fT, col) {
      const barD = 0.009;
      pushPartBox(parent, cx, cy + gH * 0.5, cz, 0, 0, 0, gW, fT, barD, col, 0.20, 0.0, 0.0, 0.0);
      pushPartBox(parent, cx, cy - gH * 0.5, cz, 0, 0, 0, gW, fT, barD, col, 0.20, 0.0, 0.0, 0.0);
      pushPartBox(parent, cx - gW * 0.5, cy, cz, 0, 0, 0, fT, gH, barD, col, 0.20, 0.0, 0.0, 0.0);
      pushPartBox(parent, cx + gW * 0.5, cy, cz, 0, 0, 0, fT, gH, barD, col, 0.20, 0.0, 0.0, 0.0);
      // Translucent tinted rectangular lens (opacity 0.26 matching accGlassMat)
      emitTranslucentBox(
        parent,
        cx, cy, cz - 0.001,
        0, 0, 0,
        gW - fT, gH - fT, 0.003,
        PAL.glassesLens, 0.26, 0.35, 0.06
      );
    }

    // ---- RENDER CURVED AHOGE ARC (exact createCurvedAhogeGeo parametric curve) ----
    function drawAhogeArc(parent, rootX, rootY, rootZ, rotX, rotZ, len, rootW, rootD, archX, archZ, curlTipY, segs, inkScale, useGrad) {
      charMatChild(mSub, parent, rootX, rootY, rootZ, rotX, 0, rotZ, 1, 1, 1);
      const pts = sampleAhogeSpine(len, archX, archZ, curlTipY, segs);
      for (let i = 0; i < segs; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const mx = (p0[0] + p1[0]) * 0.5;
        const my = (p0[1] + p1[1]) * 0.5;
        const mz = (p0[2] + p1[2]) * 0.5;
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const dz = p1[2] - p0[2];
        const segLen = Math.max(0.004, Math.hypot(dx, dy, dz));
        const tMid = (p0[3] + p1[3]) * 0.5;
        const taper = Math.pow(Math.max(0.04, 1.0 - tMid * 0.94), 0.72);
        const w = Math.max(0.003, rootW * taper);
        const d = Math.max(0.003, rootD * taper);

        // Align local +Y(root)->-Y(tip) strand taper outward along segment tangent (dx, dy, dz)
        const pitchX = -Math.atan2(dz, Math.max(1e-4, Math.hypot(dx, dy)));
        const rollZ = -Math.atan2(dx, dy) + Math.PI;

        // Root dark navy -> tip crimson gradient (keep hair shading 0.52 on pre-colored tip segment)
        const isTipSeg = i >= segs - 2;
        const segCol = (useGrad && i === segs - 1) ? PAL.hairTip : PAL.hairMain;
        const segTopGrad = !useGrad ? 0.52 : (i === segs - 1 ? 0.52 : (isTipSeg ? 0.92 : 0.52));
        const segEmissive = (useGrad && i === segs - 1) ? 0.24 : 0.0;

        pushPartHairStrand(
          mSub,
          mx, my, mz,
          pitchX, 0, rollZ,
          w, segLen * 1.16, d,
          segCol, 0.30, segEmissive, inkScale, segTopGrad
        );
      }
    }

    // ---- MAIN RENDER: CANVAS2D FACE DECALS + FLOATING BROWS + ROUND GLASSES + FULL R16 HAIR ----
    function render(mHead, hs, elapsed, p, state) {
      const st = state || {};
      if (st.solidMannequin || (st.layerVis && st.layerVis.hairFace === false)) return;
      const headSize = hs || 0.2477;
      const t = elapsed || 0.0;
      const pl = p || {};
      const fe = Object.assign({}, DEFAULT_CONFIG.faceEngine, st.faceEngine || {});
      const sc = Object.assign({}, DEFAULT_CONFIG.hairSculpt, st.hairSculpt || {});
      const useGrad = st.hairGradient !== undefined ? !!st.hairGradient : DEFAULT_CONFIG.hairGradient;
      const showAhoge = st.ahoge !== undefined ? !!st.ahoge : DEFAULT_CONFIG.ahoge;

      // Exact Roblox head superellipsoid half-extents (w = hs*1.04, h = hs*1.02, d = hs*1.02, matching createRobloxHeadGeo L14007)
      const headRx = headSize * 0.52;
      const headRy = headSize * 0.51;
      const headRz = headSize * 0.51;
      const headFrontZ = headRz;
      const fu = headSize / 0.2345;

      // Shared FaceEngine coordinates (exact lines 14042-14129)
      const eyeSpacing = headSize * 0.205 * (fe.eyeSpacing || 1.0);
      const eyeY = -headSize * 0.035 + headSize * (fe.eyeY || 0.0);
      const eScale = fe.eyeScale || 1.0;
      const eyeW = headSize * 0.175 * eScale;
      const eyeH = headSize * 0.215 * eScale;
      const pScale = fe.pupilScale || 1.0;
      const mouthScale = fe.mouthScale || 1.0;

      const blinkAmt = faceState.blinkCloseAmt;
      const eyeOpenY = faceState.eyeScaleY;
      const eyeOpenX = faceState.eyeScaleX;
      const eyeMidY = eyeY - blinkAmt * 0.005;

      const attacking = (pl.attackTimer || 0) > 0;
      const dashing = (pl.dashTimer || 0) > 0;
      const running = (pl.smoothSpeed || 0) > 0.35 || dashing;

      // =========================================================================
      // 1) FACE ENGINE — 1:1 CANVAS2D DECAL PATH (WITH 3D FALLBACK IF ABSENT)
      // =========================================================================
      if (hasFaceDecals && pushFaceDecal) {
        // 1A) Curved FaceBase Decal (Soft Cheek Blush + 4 Hatch Lines, lines 14042-14044)
        // Reference patch: x in [-0.46*hs, +0.46*hs], y in [-0.42*hs, +0.34*hs] -> w=0.92*hs, h=0.76*hs, cy=-0.04*hs
        const faceBaseY = -headSize * 0.04;
        const pFaceBase = evalRobloxHeadAtXY(0, faceBaseY, headRx, headRy, headRz);
        const faceBaseZ = pFaceBase[2] + 0.0032 * fu;
        pushFaceDecal(
          TEX_KEYS.faceBase,
          mHead,
          0.0, faceBaseY, faceBaseZ,
          0.0, 0.0, 0.0,
          headSize * 0.92, headSize * 0.76, headSize * 0.92,
          1.0
        );

        // 1B) Dynamic Mouth Decal (Idle Blep / Running Flat / Battle Open, lines 14045-14067)
        // Reference patch: x in [-0.18*hs, +0.18*hs], y in [(mouthYh-0.095)*hs, (mouthYh+0.085)*hs]
        // -> w = 0.36*hs, h = 0.18*hs, cy = (mouthYh - 0.005)*hs
        const mouthYh = -0.035 + (fe.eyeY || 0.0) - 0.215;
        const mouthCenterY = headSize * (mouthYh - 0.005);
        const pMouth = evalRobloxHeadAtXY(0, mouthCenterY, headRx, headRy, headRz);
        const mouthDecalZ = Math.max(pMouth[2] + 0.0044 * fu, faceBaseZ + 0.0012 * fu);
        const activeMouthKey = (attacking || faceState.mouthOpen > 0.25)
          ? TEX_KEYS.mouthAtk
          : ((running || faceState.mouthTension >= 0.55) ? TEX_KEYS.mouthRun : TEX_KEYS.mouthIdle);

        pushFaceDecal(
          activeMouthKey,
          mHead,
          0.0, mouthCenterY, mouthDecalZ,
          0.0, 0.0, 0.0,
          headSize * 0.36 * mouthScale, headSize * 0.18 * mouthScale, headSize * 0.36,
          1.0
        );

        // 1C) Crisp Starry Odd-Eye Decals (lines 14068-14111 + blink scaleY lines 17881-17885)
        // Reference patch: isPainterly ? (0.155, 0.145) : (0.135, 0.155) half-extents -> full (0.270*hs, 0.310*hs)
        const isPainterly = (fe.eyeStyle || "Starry") === "Roblox";
        const eyeQuadW = headSize * (isPainterly ? 0.310 : 0.270) * eScale;
        const eyeQuadH = headSize * (isPainterly ? 0.290 : 0.310) * eScale;

        for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? 1 : -1;
          const ex = sgn * eyeSpacing;
          const pEye = evalRobloxHeadAtXY(ex, eyeMidY, headRx, headRy, headRz);
          const pEyeX = evalRobloxHeadAtXY(ex + 0.006, eyeMidY, headRx, headRy, headRz);
          const eyeRotY = Math.atan2(-(pEyeX[2] - pEye[2]), pEyeX[0] - pEye[0]);
          const eyeDecalZ = Math.max(pEye[2] + 0.0068 * fu, faceBaseZ + 0.0020 * fu);
          const eyeKey = sgn > 0 ? TEX_KEYS.eyeL : TEX_KEYS.eyeR;

          pushFaceDecal(
            eyeKey,
            mHead,
            ex, eyeMidY, eyeDecalZ,
            0.0, eyeRotY, 0.0,
            eyeQuadW * eyeOpenX, eyeQuadH * eyeOpenY, eyeQuadW,
            1.0
          );
        }
      } else {
        // ---- FALLBACK 3D BOX EYES / BLUSH / MOUTH (ONLY IF registerFaceTexture/pushFaceDecal MISSING) ----
        const eyeZ = headSize * 0.464;
        for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? 1 : -1;
          const isLeft = sgn > 0;
          const ex = sgn * eyeSpacing;
          const faceYaw = sgn * 0.13;
          const irisCol = isLeft ? PAL.eyeLeft : PAL.eyeRight;
          const irisDark = isLeft ? PAL.eyeLeftDark : PAL.eyeRightDark;
          const irisGlow = isLeft ? PAL.eyeLeftGlow : PAL.eyeRightGlow;

          charMatChild(mEye, mHead, ex, eyeMidY, eyeZ, 0, faceYaw, 0, eyeOpenX, eyeOpenY, 1.0);
          pushPartBox(mEye, 0, -eyeH * 0.02, 0.001, 0, 0, 0, eyeW * 1.02, eyeH * 0.90, 0.008, PAL.sclera, 0.10, 0.08, 0.0, 0.0);

          const irisW = eyeW * 0.68;
          const irisH = eyeH * 0.80;
          const irisOffX = -sgn * eyeW * 0.04;
          pushPartBox(mEye, irisOffX, -eyeH * 0.03, 0.0045, 0, 0, 0, irisW, irisH, 0.007, irisCol, 0.16, 0.26, 0.0, 0.0);
          pushPartBox(mEye, irisOffX,  irisH * 0.22, 0.0062, 0, 0, 0, irisW * 1.02, irisH * 0.40, 0.005, irisDark, 0.08, 0.04, 0.0, 0.0);
          pushPartBox(mEye, irisOffX, -irisH * 0.28, 0.0065, 0, 0, 0, irisW * 0.80, irisH * 0.24, 0.005, irisGlow, 0.12, 0.36, 0.0, 0.0);
          pushPartBox(mEye, irisOffX, -eyeH * 0.02, 0.0078, 0, 0, 0, irisW * 0.46 * pScale, irisH * 0.44 * pScale, 0.005, PAL.pupil, 0.04, 0.0, 0.0, 0.0);
          pushPartBox(mEye, irisOffX, -eyeH * 0.02, 0.0098, 0, 0, 0, irisW * 0.56, irisH * 0.11, 0.0035, PAL.shine, 0.0, 0.92, 0.0, 0.0);
          pushPartBox(mEye, irisOffX, -eyeH * 0.02, 0.0098, 0, 0, 0, irisW * 0.11, irisH * 0.52, 0.0035, PAL.shine, 0.0, 0.92, 0.0, 0.0);
          pushPartBox(mEye, -eyeW * 0.16,  eyeH * 0.18, 0.0095, 0, 0, 0, eyeW * 0.22, eyeW * 0.22, 0.0035, PAL.shine, 0.0, 0.78, 0.0, 0.0);
          pushPartBox(mEye,  eyeW * 0.14, -eyeH * 0.18, 0.0095, 0, 0, 0, eyeW * 0.12, eyeW * 0.12, 0.0035, PAL.shine, 0.0, 0.65, 0.0, 0.0);
          pushPartBox(mEye, 0, -eyeH * 0.46, 0.0068, 0, 0, 0, eyeW * 0.86, eyeH * 0.055, 0.004, PAL.lowerLash, 0.04, 0.0, 0.0, 0.0);

          const lashY = eyeMidY + eyeH * 0.44 * eyeOpenY + 0.002;
          const lashZ = eyeZ + 0.0095;
          pushPartBox(mHead, ex,                     lashY,               lashZ, 0, faceYaw, -sgn * 0.05, eyeW * 0.72 * eyeOpenX, eyeH * 0.16, 0.010, PAL.lash, 0.05, 0.0, 0.0, 0.0);
          pushPartBox(mHead, ex - sgn * eyeW * 0.36, lashY - eyeH * 0.06, lashZ, 0, faceYaw,  sgn * 0.24, eyeW * 0.36 * eyeOpenX, eyeH * 0.13, 0.009, PAL.lash, 0.05, 0.0, 0.0, 0.0);
          pushPartBox(mHead, ex + sgn * eyeW * 0.40, lashY - eyeH * 0.05, lashZ, 0, faceYaw, -sgn * 0.26, eyeW * 0.38 * eyeOpenX, eyeH * 0.14, 0.009, PAL.lash, 0.05, 0.0, 0.0, 0.0);
          pushPartBox(mHead, ex + sgn * eyeW * 0.56, lashY - eyeH * 0.11, lashZ, 0, faceYaw + sgn * 0.04, -sgn * 0.34, eyeW * 0.22, eyeH * 0.13, 0.009, PAL.lash, 0.05, 0.0, 0.0, 0.0);
        }

        const blushY = eyeY - eyeH * 0.62;
        const blushZ = eyeZ + 0.0015;
        for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? 1 : -1;
          const blx = sgn * eyeSpacing + sgn * eyeW * 0.20;
          const blYaw = sgn * 0.20;
          emitTranslucentBox(mHead, blx, blushY, blushZ, 0, blYaw, -sgn * 0.04, eyeW * 0.76, headSize * 0.046, 0.004, PAL.blush, 0.46, 0.04, 0.06);
          for (let hi = -1; hi <= 1; hi++) {
            pushPartBox(mHead, blx + hi * eyeW * 0.17, blushY, blushZ + 0.0018, 0, blYaw, -0.30, headSize * 0.0085, headSize * 0.032, 0.003, PAL.blushLine, 0.04, 0.05, 0.0, 0.0);
          }
        }

        const mouthY = eyeY - headSize * 0.215;
        const mouthZ = eyeZ + 0.0055;
        const mW = headSize * 0.115 * mouthScale;
        if (attacking || faceState.mouthOpen > 0.25) {
          const opH = headSize * (0.044 + faceState.mouthOpen * 0.022) * mouthScale;
          pushPartBox(mHead, 0, mouthY, mouthZ, 0, 0, 0.0, mW * 0.78, opH, 0.005, PAL.mouthInner, 0.05, 0.04, 0.0, 0.0);
          pushPartBox(mHead, 0, mouthY + opH * 0.42, mouthZ + 0.001, 0, 0, 0.0, mW * 0.84, headSize * 0.011, 0.0055, PAL.mouthStroke, 0.04, 0.0, 0.0, 0.0);
        } else if (running || faceState.mouthTension >= 0.55) {
          pushPartBox(mHead, 0, mouthY, mouthZ, 0, 0, 0.0, mW * 0.88, headSize * 0.015, 0.005, PAL.mouthStroke, 0.05, 0.0, 0.0, 0.0);
        } else {
          pushPartBox(mHead, -mW * 0.25, mouthY - headSize * 0.004, mouthZ, 0, 0,  0.24, mW * 0.52, headSize * 0.014, 0.005, PAL.mouthStroke, 0.05, 0.0, 0.0, 0.0);
          pushPartBox(mHead,  mW * 0.25, mouthY - headSize * 0.004, mouthZ, 0, 0, -0.24, mW * 0.52, headSize * 0.014, 0.005, PAL.mouthStroke, 0.05, 0.0, 0.0, 0.0);
          pushPartSphere(mHead, -mW * 0.22, mouthY - headSize * 0.020, mouthZ + 0.0015, 0, 0, 0.14, mW * 0.34, headSize * 0.028, 0.007, PAL.mouthBlep, 0.08, 0.06, 0.0, 0.0);
        }
      }

      // 1D) Floating Arched Anime Eyebrows (always 3D floating in reference lines 14211-14248)
      const browBaseY = eyeY + eyeH * 0.76 + faceState.browFloat + faceState.browFurrowY;
      const browW = eyeW * 1.06;
      const browT = headSize * 0.0115;
      const browArch = headSize * 0.032;
      const browTilt = faceState.browFurrowTilt;

      for (let side = 0; side < 2; side++) {
        const sgn = side === 0 ? 1 : -1;
        const bx = sgn * eyeSpacing;
        const pBrow = evalRobloxHeadAtXY(bx, browBaseY, headRx, headRy, headRz);
        const pBrowX = evalRobloxHeadAtXY(bx + 0.006, browBaseY, headRx, headRy, headRz);
        const browRotY = Math.atan2(-(pBrowX[2] - pBrow[2]), pBrowX[0] - pBrow[0]);
        const browZ = pBrow[2] + 0.0105 * fu;

        charMatChild(mBrow, mHead, bx, browBaseY, browZ, 0, browRotY, sgn * browTilt, 1, 1, 1);
        pushPartBox(mBrow, -sgn * browW * 0.30, browArch * 0.38,  0.000, 0, 0,  sgn * 0.24, browW * 0.38, browT * 0.92, 0.0045, PAL.browInk, 0.06, 0.0, 0.0, 0.0);
        pushPartBox(mBrow,  0.000,              browArch * 0.62,  0.001, 0, 0, -sgn * 0.04, browW * 0.38, browT * 1.05, 0.0048, PAL.browInk, 0.06, 0.0, 0.0, 0.0);
        pushPartBox(mBrow,  sgn * browW * 0.32, browArch * 0.28, -0.001, 0, 0, -sgn * 0.32, browW * 0.36, browT * 0.76, 0.0042, PAL.browInk, 0.06, 0.0, 0.0, 0.0);
        pushPartBox(mBrow, -sgn * browW * 0.06, browArch * 0.62 + browT * 0.85, 0.0015, 0, 0, sgn * 0.035, browW * 0.60, browT * 0.48, 0.0032, PAL.browSketch, 0.04, 0.0, 0.0, 0.0);
      }

      // =========================================================================
      // 2) ROUND GLASSES (accessory: "RoundGlasses", lines 14305-14319)
      // =========================================================================
      if (fe.accessory === "RoundGlasses" || fe.accessory === "Glasses") {
        const gW = eyeW * 1.38;
        const gH = fe.accessory === "RoundGlasses" ? (gW * 0.96) : (eyeH * 1.18);
        const fT = 0.009;
        const gZ = headFrontZ + 0.018;

        drawRoundGlassesLensRim(mHead,  eyeSpacing, eyeY, gZ, gW, gH, fT, PAL.glassesFrame);
        drawRoundGlassesLensRim(mHead, -eyeSpacing, eyeY, gZ, gW, gH, fT, PAL.glassesFrame);

        // Exact Nose Bridge (toram_morning_hq_grass.html L14319)
        const bridgeW = Math.max(0.02, eyeSpacing * 2.0 - gW);
        pushPartBox(mHead, 0, eyeY + gH * 0.12, gZ, 0, 0, 0, bridgeW, fT, 0.009, PAL.glassesFrame, 0.18, 0.0, 0.0, 0.0);

        // Exact Temple Arms (toram_morning_hq_grass.html L14317)
        for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? 1 : -1;
          pushPartBox(mHead, sgn * (headSize * 0.51), eyeY + gH * 0.22, headFrontZ - headSize * 0.16, 0, 0, 0, 0.008, 0.010, headSize * 0.42, PAL.glassesFrame, 0.18, 0.0, 0.0, 0.0);
        }
      }

      // =========================================================================
      // 3) R16 ANIME HAIR SYSTEM (buildR16Hair DefaultAnime / Spiky, lines 11669-12835)
      // =========================================================================
      const hsW = headSize;
      const crownVol = sc.crownVolume;
      const thick = sc.strandThickness;
      const flare = sc.spikeFlare;
      const partX = sc.partOffset;
      const sweep = sc.bangsSweep;
      const crownWScale = sc.crownWidth;
      const crownDScale = sc.crownDepth;
      const crownHScale = sc.crownHeight;
      const crownYOff = hsW * sc.crownY;
      const crownZOff = hsW * sc.crownZ;
      const crownLine = sc.crownOutline >= 0.5 ? 1.0 : 0.0;
      const crownHeightMul = crownVol * crownHScale;
      const shellW = hsW * (1.08 + (crownVol - 1.0) * 0.08) * crownWScale;
      const shellD = hsW * (1.08 + (crownVol - 1.0) * 0.08) * crownDScale;
      const layerT = hsW * 0.12 * thick;
      const crownLift = (crownVol - 1.0) * hsW * 0.14;
      const partShift = hsW * partX * 0.14;

      // Shader matParams.w encoding (anime_character.wgsl):
      // 0.52 => isHair silky sheen WITHOUT crimson gradient (crown / inner caps)
      // 0.76 => isHair subtle crimson tip gradient (inner shadow strands)
      // 0.92 => isHair rich crimson tip gradient (outer bangs, sides, back, cheek locks)
      const gradNone = 0.52;
      const gradDeep = useGrad ? 0.76 : 0.52;
      const gradFull = useGrad ? 0.92 : 0.52;

      // ---- 3A) CROWN LAYERS (1:1 5mm Bevel: Hair_CrownInnerCap, Hair_CrownMain, Hair_CrownTier, Hair_CrownPeak) ----
      if (sc.showCrown >= 0.5) {
        pushCrownBeveledBox(
          "crown_inner", mHead,
          0, hsW * 0.42 + crownLift * 0.2 + crownYOff, -hsW * 0.01 + crownZOff,
          0, 0, 0,
          hsW * 1.04 * crownWScale, hsW * 0.24 * crownHeightMul, hsW * 1.04 * crownDScale,
          PAL.hairDeep, 0.18, 0.0, 0.0, gradNone
        );
        pushCrownBeveledBox(
          "crown_main", mHead,
          0, hsW * 0.47 + crownLift * 0.4 + crownYOff, -hsW * 0.01 + crownZOff,
          0, 0, 0,
          shellW, hsW * 0.24 * crownHeightMul, shellD,
          PAL.hairMain, 0.26, 0.0, crownLine, gradNone
        );
      }

      if (sc.showCrownTiers >= 0.5 && sc.crownTierHeight > 0.01) {
        const tierH = sc.crownTierHeight;
        const tierGap = shellW * sc.crownTierGap * 0.5;
        const tierTilt = sc.crownTierTilt;
        const tierY = hsW * 0.588 + crownLift * 0.75 + crownYOff;
        const tierZ = -hsW * 0.02 + crownZOff;
        if (Math.abs(sc.crownTierGap) <= 0.005) {
          pushCrownBeveledBox(
            "crown_tier", mHead,
            partShift, tierY, tierZ,
            0, 0, tierTilt,
            shellW * 0.88, hsW * 0.085 * crownHeightMul * tierH, shellD * 0.88,
            PAL.hairMain, 0.28, 0.0, crownLine, gradNone
          );
        } else {
          pushCrownBeveledBox(
            "crown_tier_r", mHead,
            -shellW * 0.22 + partShift - tierGap, tierY, tierZ,
            0, 0, tierTilt,
            shellW * 0.43, hsW * 0.085 * crownHeightMul * tierH, shellD * 0.88,
            PAL.hairMain, 0.28, 0.0, crownLine, gradNone
          );
          pushCrownBeveledBox(
            "crown_tier_l", mHead,
            shellW * 0.22 + partShift + tierGap, tierY, tierZ,
            0, 0, -tierTilt,
            shellW * 0.43, hsW * 0.085 * crownHeightMul * tierH, shellD * 0.88,
            PAL.hairMain, 0.28, 0.0, crownLine, gradNone
          );
        }
      }

      if (sc.showCrownPeak >= 0.5 && sc.crownPeakScale > 0.01) {
        const pkS = sc.crownPeakScale;
        pushCrownBeveledBox(
          "crown_peak", mHead,
          partShift * 0.5, hsW * 0.635 + crownLift + crownYOff, -hsW * 0.04 + crownZOff,
          0, 0, 0,
          shellW * 0.72 * pkS, hsW * 0.055 * crownHeightMul * pkS, shellD * 0.66 * pkS,
          PAL.hairMain, 0.28, 0.0, crownLine, gradNone
        );
      }

      // ---- 3B) FRONT BANGS (grpBangs pivot [0, hs*0.48, hs*0.48], bangsLength = 1.6!) ----
      const bLen = sc.bangsLength;
      const bangsLine = sc.bangsOutline >= 0.5 ? 0.85 : 0.0;
      const bangsWScale = sc.bangsWidth;
      const bangsDScale = sc.bangsDepth;
      const bangsSpread = sc.bangsSpread;
      const bangsYOff = hsW * sc.bangsYOffset;
      const bangsZOff = hsW * sc.bangsZOffset;
      const bangsArch = sc.bangsArch;
      const bangsTiltX = sc.bangsTiltX;

      const bgPivX = 0.0;
      const bgPivY = hsW * 0.48 + bangsYOff;
      const bgPivZ = hsW * 0.48 + bangsZOff;
      const spBangs = hairSprings.bangs;
      charMatChild(mGroup, mHead, bgPivX, bgPivY, bgPivZ, spBangs.rx, 0, spBangs.rz, 1, 1, 1);

      if (sc.showInnerBangs >= 0.5) {
        // Hair_BangInnerCap
        const capH = Math.max(hsW * 0.04, hsW * 0.095 * bLen);
        pushPartBox(
          mGroup,
          hsW * sweep * 0.04 - bgPivX,
          (hsW * 0.495 + bangsYOff - capH * 0.5) - bgPivY,
          (hsW * 0.468 + bangsZOff) - bgPivZ,
          bangsTiltX * 0.45, 0, 0,
          hsW * 0.92 * bangsSpread, capH, hsW * 0.044 * bangsDScale,
          PAL.hairDeep, 0.16, 0.0, 0.0, gradNone
        );

        // 8 Hair_BangInner_0..7 tapered shadow spikes
        for (let idx = 0; idx < INNER_BANG_SPECS.length; idx++) {
          const ib = INNER_BANG_SPECS[idx];
          const archMul = 1.0 + bangsArch * (1.0 - Math.min(1.0, Math.abs(ib.x) / 0.45)) * 0.55;
          const bh = Math.max(hsW * 0.06, hsW * ib.h * bLen * archMul);
          const u = ib.x / 0.45;
          const h1 = strandHash(idx * 6.1 + 11.7);
          const altTip = (idx % 2 === 0 ? -1 : 1) * (0.006 + 0.005 * h1);
          const flickX = hsW * (-u * 0.016 + sweep * 0.036 + altTip);
          const flickZ = -hsW * (0.042 + Math.abs(u) * 0.018);
          const curveRx = clampNum(-Math.atan2(flickZ, bh * 1.15), -0.22, 0.22);
          const curveRz = clampNum(Math.atan2(flickX, bh * 1.15), -0.18, 0.18);

          const px = hsW * (ib.x * bangsSpread + sweep * 0.04) - bgPivX;
          const py = (hsW * 0.495 + bangsYOff - bh * 0.5) - bgPivY;
          const pz = (hsW * 0.482 + bangsZOff) - bgPivZ;

          pushCurvedHairStrand(
            "bang_in_" + idx, mGroup,
            px, py, pz,
            -flare * 0.08 + bangsTiltX * 0.65, 0, ib.rz + sweep * 0.16,
            {
              topW: hsW * ib.w * thick * bangsWScale,
              topD: hsW * 0.06 * thick * bangsDScale,
              h: bh, flickX, flickZ, upturnY: 0,
              tipTaper: Math.max(0.03, Math.min(0.18, 0.045 * sc.bangsTaper)),
              bendStart: 0.18, taperStart: 0.22, segments: 10,
            },
            PAL.hairDeep, 0.20, 0.0, 0.0, gradDeep
          );
        }
      }

      if (sc.showBangs >= 0.5) {
        // 9 Hair_BangOuter_0..8 tapered outer bangs with bangsLength = 1.6
        for (let idx = 0; idx < OUTER_BANG_SPECS.length; idx++) {
          const ob = OUTER_BANG_SPECS[idx];
          const archDelta = bangsArch * (1.0 - Math.min(1.0, Math.abs(ob.x) / 0.45)) * 0.36;
          const bh = Math.max(hsW * 0.05, hsW * (ob.h + archDelta) * bLen);
          const topW = hsW * ob.w * thick * bangsWScale;
          const topD = hsW * 0.105 * thick * bangsDScale;
          const u = ob.x / 0.45;
          const h1 = strandHash(idx * 4.7 + 3.1);
          const altTip = (idx % 2 === 0 ? 1 : -1) * (0.008 + 0.006 * h1);
          const flickX = hsW * (-u * 0.02 + sweep * 0.04 + altTip);
          const flickZ = -hsW * (0.046 + Math.abs(u) * 0.022);
          const curveRx = clampNum(-Math.atan2(flickZ, bh * 1.2), -0.24, 0.24);
          const curveRz = clampNum(Math.atan2(flickX, bh * 1.2), -0.18, 0.18);

          const px = hsW * (ob.x * bangsSpread + sweep * 0.05) - bgPivX;
          const py = (hsW * 0.50 + bangsYOff - bh * 0.5) - bgPivY;
          const pz = (hsW * (ob.z + flare * 0.025) + bangsZOff) - bgPivZ;

          pushCurvedHairStrand(
            "bang_out_" + idx, mGroup,
            px, py, pz,
            -flare * 0.12 + bangsTiltX, 0, ob.rz + sweep * 0.18,
            {
              topW, topD, h: bh, flickX, flickZ, upturnY: 0,
              tipTaper: Math.max(0.05, Math.min(0.32, 0.12 * sc.bangsTaper)),
              bendStart: 0.22, taperStart: 0.36, segments: 9,
            },
            ob.hi ? PAL.hairHi : PAL.hairMain,
            ob.hi ? 0.30 : 0.26, 0.0, bangsLine, gradFull
          );
        }
      }

      // ---- 3C) SIDE LOCKS & TEMPLE STRANDS (grpSideburns pivot [0, hs*0.46, hs*0.06]) ----
      const sideScale = sc.sideLength;
      const sideBaseH = hsW * 1.04 * sideScale;
      const sidesLine = sc.sidesOutline >= 0.5 ? 0.88 : 0.0;
      const sideW = sc.sideWidth;
      const sideDScale = sc.sideDepthScale;
      const sideXOff = hsW * sc.sideXOffset;
      const sideTiltZ = sc.sideTiltZ;
      const cheekLen = sc.cheekLockLength;
      const cheekW = sc.cheekLockWidth;
      const cheekZOff = hsW * sc.cheekLockZ;
      const cheekTilt = sc.cheekLockTilt;
      const flareScale = Math.max(0.35, 1.0 + flare * 0.9);

      const sbPivX = 0.0;
      const sbPivY = hsW * 0.46;
      const sbPivZ = hsW * 0.06;
      const spSides = hairSprings.sideburns;
      charMatChild(mGroup, mHead, sbPivX, sbPivY, sbPivZ, spSides.rx, 0, spSides.rz, 1, 1, 1);

      for (let side = 0; side < 2; side++) {
        const sgn = side === 0 ? -1 : 1;

        if (sc.showSides >= 0.5 && sc.showInnerSides >= 0.5) {
          // Hair_TempleInnerCap_L/R
          const templeCapH = Math.min(sideBaseH * 0.36, hsW * 0.34);
          pushPartBox(
            mGroup,
            sgn * (hsW * 0.478 + sideXOff) - sbPivX,
            (hsW * 0.49 - templeCapH * 0.5) - sbPivY,
            (-hsW * 0.06) - sbPivZ,
            0, 0, -sgn * sideTiltZ * 0.35,
            layerT * 0.72 * sideW, templeCapH, shellD * 0.68 * sideDScale,
            PAL.hairDeep, 0.16, 0.0, 0.0, gradNone
          );

          // 3 Hair_TempleInner_L/R_0..2 inner gap spikes
          for (let gIdx = 0; gIdx < SIDE_INNER_GAPS.length; gIdx++) {
            const gap = SIDE_INNER_GAPS[gIdx];
            const h1 = strandHash(gIdx * 6.7 + sgn * 4.3 + 3.1);
            const h2 = strandHash(gIdx * 11.3 + sgn * 2.9 + 7.7);
            const innerH = Math.max(hsW * 0.24, hsW * gap.h * sideScale * (0.94 + 0.10 * h1));
            const flickX = sgn * hsW * (0.048 + 0.022 * h2) * Math.max(0.4, flareScale * 0.85);
            const curveRz = clampNum(Math.atan2(flickX, innerH * 0.95), -0.26, 0.26);

            pushCurvedHairStrand(
              "side_in_" + side + "_" + gIdx, mGroup,
              sgn * (hsW * 0.495 + sideXOff) - sbPivX,
              (hsW * 0.49 - innerH * 0.5) - sbPivY,
              (hsW * gap.z) - sbPivZ,
              0, 0, -sgn * sideTiltZ * 0.4,
              {
                topW: layerT * 0.56 * sideW, topD: hsW * 0.105 * sideDScale,
                h: innerH, flickX, flickZ: 0, upturnY: hsW * 0.025,
                tipTaper: Math.max(0.03, Math.min(0.18, 0.05 * sc.sideTaper)),
                bendStart: 0.38, taperStart: 0.46, segments: 9,
              },
              PAL.hairDeep, 0.20, 0.0, 0.0, gradDeep
            );
          }
        }

        if (sc.showSides >= 0.5) {
          // 3 Hair_SideMid_L/R_0..2 outer side columns with outward anime spike flare
          for (let cIdx = 0; cIdx < SIDE_COL_SPECS.length; cIdx++) {
            const scol = SIDE_COL_SPECS[cIdx];
            const ch = hsW * scol.h * sideScale;
            const topW = layerT * 0.92 * sideW;
            const topD = hsW * scol.d * sideDScale;
            const h1 = strandHash(cIdx * 5.3 + sgn * 2.1);
            const h2 = strandHash(cIdx * 9.7 + sgn * 3.7);
            const flickX = sgn * hsW * (0.115 + 0.052 * h2) * flareScale;
            const laneZ = cIdx === 0 ? -(0.02 + 0.018 * h1)
              : (cIdx === 2 ? -(0.015 + 0.015 * h1) : (0.014 + 0.016 * h1));
            const flickZ = hsW * laneZ * flareScale;
            const curveRz = clampNum(Math.atan2(flickX, ch * 0.92), -0.32, 0.32);
            const curveRx = clampNum(-Math.atan2(flickZ, ch * 1.15), -0.18, 0.18);
            const isHi = cIdx % 2 === 1;

            pushCurvedHairStrand(
              "side_mid_" + side + "_" + cIdx, mGroup,
              sgn * (hsW * 0.545 + sideXOff) - sbPivX,
              (hsW * 0.50 - ch * 0.5) - sbPivY,
              (hsW * scol.z) - sbPivZ,
              0, 0, -sgn * sideTiltZ * 0.6,
              {
                topW, topD, h: ch, flickX, flickZ, upturnY: hsW * 0.048 * flareScale,
                tipTaper: Math.max(0.04, Math.min(0.28, 0.09 * sc.sideTaper)),
                bendStart: 0.34, taperStart: 0.48, segments: 10,
              },
              isHi ? PAL.hairHi : PAL.hairMain,
              isHi ? 0.30 : 0.26, 0.0, sidesLine, gradFull
            );
          }
        }

        // Hair_CheekLock_L/R framing cheeks & RoundGlasses (curves INWARD toward jawline!)
        if (sc.showCheekLocks >= 0.5 && cheekLen > 0.01) {
          const lockH = hsW * 0.92 * sideScale * cheekLen;
          const flickX = -sgn * hsW * (0.145 + Math.max(0, -flare) * 0.05);
          const flickZ = hsW * 0.062;
          const curveRz = clampNum(Math.atan2(flickX, lockH * 0.95), -0.28, 0.28);
          const curveRx = clampNum(-Math.atan2(flickZ, lockH * 1.1), -0.20, 0.20);

          pushCurvedHairStrand(
            "cheek_" + side, mGroup,
            sgn * (hsW * 0.495 + sideXOff) - sbPivX,
            (hsW * 0.46 - lockH * 0.5) - sbPivY,
            (hsW * 0.435 + cheekZOff) - sbPivZ,
            0, 0, sgn * cheekTilt,
            {
              topW: hsW * 0.15 * thick * cheekW, topD: hsW * 0.16 * thick * cheekW,
              h: lockH, flickX, flickZ, upturnY: hsW * 0.025,
              tipTaper: Math.max(0.04, Math.min(0.26, 0.085 * sc.sideTaper)),
              bendStart: 0.32, taperStart: 0.44, segments: 10,
            },
            PAL.hairHi, 0.30, 0.0, sidesLine, gradFull
          );
        }
      }

      // ---- 3D) EDGE TIPS & TEMPLE ACCENTS (grpEdgeTips pivot [0, hs*0.44, -hs*0.12]) ----
      const etPivX = 0.0;
      const etPivY = hsW * 0.44;
      const etPivZ = -hsW * 0.12;
      const spEdge = hairSprings.edgeTips;
      charMatChild(mGroup, mHead, etPivX, etPivY, etPivZ, spEdge.rx, 0, spEdge.rz, 1, 1, 1);

      const subLen = sc.sideSubLength;
      const accentLine = sc.ahogeOutline >= 0.5 ? 0.85 : 0.0;
      for (let side = 0; side < 2; side++) {
        const sgn = side === 0 ? -1 : 1;

        // Hair_EdgeSideTip_L/R
        if (sc.showSideSub >= 0.5 && subLen > 0.01) {
          const subLockH = hsW * 0.72 * sideScale * subLen;
          const flickX = sgn * hsW * 0.095 * flareScale;
          const flickZ = hsW * 0.025 * flareScale;
          const curveRz = clampNum(Math.atan2(flickX, subLockH * 0.90), -0.32, 0.32);
          const curveRx = clampNum(-Math.atan2(flickZ, subLockH * 1.15), -0.18, 0.18);

          pushCurvedHairStrand(
            "edge_side_" + side, mGroup,
            sgn * (hsW * 0.545 + sideXOff) - etPivX,
            (hsW * 0.44 - subLockH * 0.5) - etPivY,
            (hsW * 0.35 + cheekZOff * 0.5) - etPivZ,
            0, 0, -sgn * sideTiltZ * 0.5,
            {
              topW: hsW * 0.105 * thick * cheekW, topD: hsW * 0.105 * thick * cheekW,
              h: subLockH, flickX, flickZ, upturnY: hsW * 0.04 * flareScale,
              tipTaper: Math.max(0.04, Math.min(0.26, 0.08 * sc.sideTaper)),
              bendStart: 0.35, taperStart: 0.46, segments: 9,
            },
            PAL.hairMain, 0.26, 0.0, sidesLine, gradFull
          );
        }

        // Hair_EdgeTemple_L/R
        if (sc.showTempleTip >= 0.5) {
          pushPartBox(
            mGroup,
            sgn * (hsW * 0.505 + sideXOff) - etPivX,
            (hsW * 0.45) - etPivY,
            (hsW * 0.44 + cheekZOff * 0.4) - etPivZ,
            0, 0, -sgn * 0.03,
            hsW * 0.09, hsW * 0.14, hsW * 0.12,
            PAL.hairHi, 0.28, 0.0, accentLine, gradNone
          );
        }
      }

      // ---- 3E) BACK HAIR STRANDS (grpBack pivot [0, hs*0.48, -hs*0.48]) ----
      const backScale = sc.backLength;
      const backLine = sc.backOutline >= 0.5 ? 0.90 : 0.0;
      const bOutLen = sc.backOuterLength;
      const bWScale = sc.backWidthScale;
      const bDScale = sc.backDepthScale;
      const bSpreadX = sc.backSpreadX;
      const bZOff = hsW * sc.backZOffset;
      const bTiltX = sc.backTiltX;
      const bArch = sc.backArch;

      const bkPivX = 0.0;
      const bkPivY = hsW * 0.48;
      const bkPivZ = -hsW * 0.48 + bZOff;
      const spBack = hairSprings.back;
      charMatChild(mGroup, mHead, bkPivX, bkPivY, bkPivZ, spBack.rx, 0, spBack.rz, 1, 1, 1);

      if (sc.showBack >= 0.5 && sc.showBackInner >= 0.5) {
        // Hair_BackInnerCap
        const backCapH = Math.min(hsW * 1.04 * backScale * 0.36, hsW * 0.38);
        pushPartBox(
          mGroup,
          0 - bkPivX,
          (hsW * 0.50 - backCapH * 0.5) - bkPivY,
          (-hsW * 0.478 + bZOff) - bkPivZ,
          bTiltX * 0.4, 0, 0,
          shellW * 0.88 * bSpreadX, backCapH, layerT * 0.80 * bDScale,
          PAL.hairDeep, 0.16, 0.0, 0.0, gradNone
        );

        // 4 Hair_BackInner_0..3 inner nape gap spikes
        for (let gIdx = 0; gIdx < BACK_INNER_GAPS.length; gIdx++) {
          const gap = BACK_INNER_GAPS[gIdx];
          const h1 = strandHash(gIdx * 8.3 + 19.7);
          const h2 = strandHash(gIdx * 14.9 + 5.3);
          const uNorm = Math.min(1.0, Math.abs(gap.x) / 0.39);
          const archMod = 1.0 + bArch * (1.0 - 2.0 * uNorm) * 0.42;
          const innerH = Math.max(hsW * 0.24, hsW * gap.h * backScale * archMod * (0.94 + 0.10 * h1));
          const flickX = hsW * ((h1 - 0.5) * 0.022);
          const flickZ = -hsW * (0.048 + 0.022 * h2) * Math.max(0.4, flareScale * 0.8);
          const curveRx = clampNum(-Math.atan2(flickZ, innerH * 0.95), -0.26, 0.26);
          const curveRz = clampNum(Math.atan2(flickX, innerH * 1.10), -0.14, 0.14);

          pushCurvedHairStrand(
            "back_in_" + gIdx, mGroup,
            hsW * gap.x * bSpreadX - bkPivX,
            (hsW * 0.50 - innerH * 0.5) - bkPivY,
            (-hsW * 0.485 + bZOff) - bkPivZ,
            bTiltX * 0.45, 0, 0,
            {
              topW: hsW * 0.11 * thick * bWScale, topD: layerT * 0.62 * bDScale,
              h: innerH, flickX, flickZ, upturnY: hsW * 0.025,
              tipTaper: Math.max(0.03, Math.min(0.18, 0.05 * sc.backTaper)),
              bendStart: 0.36, taperStart: 0.44, segments: 9,
            },
            PAL.hairDeep, 0.20, 0.0, 0.0, gradDeep
          );
        }
      }

      if (sc.showBack >= 0.5) {
        // 5 Hair_BackMid_0..4 mid rear layered strands with subtle per-strand wave ripple
        for (let idx = 0; idx < BACK_MID_SPECS.length; idx++) {
          const bc = BACK_MID_SPECS[idx];
          const uNorm = Math.min(1.0, Math.abs(bc.x) / 0.39);
          const archMod = 1.0 + bArch * (1.0 - 2.0 * uNorm) * 0.42;
          const ch = Math.max(hsW * 0.12, hsW * bc.h * backScale * archMod);
          const topW = hsW * bc.w * thick * bWScale;
          const topD = layerT * 1.05 * bDScale;
          const h1 = strandHash(idx * 7.1 + 11.3);
          const h2 = strandHash(idx * 13.7 + 4.9);
          const altX = (idx % 2 === 0 ? -1 : 1) * (0.50 + 0.55 * h1);
          const flickX = hsW * altX * 0.04 * flareScale;
          const flickZ = -hsW * (0.068 + 0.03 * h2) * flareScale;
          const waveRipple = Math.sin(t * 2.4 + idx * 0.65) * 0.018;
          const curveRx = clampNum(-Math.atan2(flickZ, ch * 0.92), -0.32, 0.32) + waveRipple;
          const curveRz = clampNum(Math.atan2(flickX, ch * 1.05), -0.18, 0.18);

          pushCurvedHairStrand(
            "back_mid_" + idx, mGroup,
            hsW * bc.x * bSpreadX - bkPivX,
            (hsW * 0.51 - ch * 0.5) - bkPivY,
            (-hsW * 0.545 + bZOff) - bkPivZ,
            bTiltX * 0.6 + waveRipple, 0, 0,
            {
              topW, topD, h: ch, flickX, flickZ, upturnY: hsW * 0.038 * flareScale,
              tipTaper: Math.max(0.04, Math.min(0.28, 0.095 * sc.backTaper)),
              bendStart: 0.36, taperStart: 0.50, segments: 10,
            },
            PAL.hairMain, 0.28, 0.0, backLine, gradFull
          );
        }
      }

      if (sc.showBackOuter >= 0.5) {
        // 4 Hair_BackOuter_0..3 outer flared crimson-tipped spikes
        for (let idx = 0; idx < BACK_OUTER_SPECS.length; idx++) {
          const bo = BACK_OUTER_SPECS[idx];
          const uNorm = Math.min(1.0, Math.abs(bo.x) / 0.32);
          const archMod = 1.0 + bArch * (1.0 - 2.0 * uNorm) * 0.42;
          const ch = Math.max(hsW * 0.10, hsW * bo.h * backScale * bOutLen * archMod);
          const topW = hsW * bo.w * thick * bWScale;
          const topD = layerT * 0.82 * bDScale;
          const h1 = strandHash(idx * 11.7 + 23.1);
          const h2 = strandHash(idx * 17.3 + 8.9);
          const altX = (idx % 2 === 0 ? 1 : -1) * (0.55 + 0.55 * h1);
          const flickX = hsW * altX * 0.052 * flareScale;
          const flickZ = -hsW * (0.135 + 0.055 * h2) * flareScale;
          const waveRipple = Math.sin(t * 2.5 + idx * 0.85 + 0.4) * 0.024;
          const curveRx = clampNum(-Math.atan2(flickZ, ch * 0.85), -0.40, 0.40) + waveRipple;
          const curveRz = clampNum(Math.atan2(flickX, ch * 0.98), -0.22, 0.22);
          const isHi = idx % 2 === 0;

          pushCurvedHairStrand(
            "back_out_" + idx, mGroup,
            hsW * bo.x * bSpreadX - bkPivX,
            (hsW * 0.49 - ch * 0.5) - bkPivY,
            (hsW * bo.z + bZOff) - bkPivZ,
            bTiltX * 0.6 + waveRipple, 0, 0,
            {
              topW, topD, h: ch, flickX, flickZ, upturnY: hsW * 0.058 * flareScale,
              tipTaper: Math.max(0.04, Math.min(0.26, 0.08 * sc.backTaper)),
              bendStart: 0.32, taperStart: 0.46, segments: 10,
            },
            isHi ? PAL.hairHi : PAL.hairMain,
            isHi ? 0.30 : 0.28, 0.0, backLine, gradFull
          );
        }
      }

      // ---- 3F) AHOGE (Hair_AhogeMain + Hair_AhogeSub, grpAhoge pivot [hs*0.05, hs*0.62, hs*0.01]) ----
      if (showAhoge && sc.ahogeScale > 0.001) {
        const aS = sc.ahogeScale;
        const ahX = hsW * sc.ahogeX;
        const ahY = hsW * sc.ahogeY + crownYOff;
        const ahZ = hsW * sc.ahogeZ + crownZOff;
        const ahLean = sc.ahogeTiltZ;
        const ahCurl = sc.ahogeCurl;
        const axOff = hsW * partX * 0.16 + ahX;
        const ayOff = crownLift + ahY;
        const ahogeLine = sc.ahogeOutline >= 0.5 ? 0.78 : 0.0;

        const ahPivX = hsW * 0.05 + axOff;
        const ahPivY = hsW * 0.62 + ayOff;
        const ahPivZ = hsW * 0.01 + ahZ;
        const spAhoge = hairSprings.ahoge;
        charMatChild(mGroup, mHead, ahPivX, ahPivY, ahPivZ, spAhoge.rx, 0, spAhoge.rz, 1, 1, 1);

        // Hair_AhogeMain (5-segment curved arch matching createCurvedAhogeGeo lines 12717-12734)
        drawAhogeArc(
          mGroup,
          (hsW * 0.015 + axOff) - ahPivX,
          (hsW * 0.635 + ayOff) - ahPivY,
          (hsW * 0.01 + ahZ) - ahPivZ,
          0.04, sweep * 0.16 + ahLean,
          hsW * 0.29 * aS,
          hsW * 0.068 * aS,
          hsW * 0.044 * aS,
          hsW * (0.21 * aS * (1.0 + ahCurl * 0.65) + sweep * 0.10),
          hsW * 0.045 * aS,
          0.22 + Math.max(0.0, ahCurl) * 0.14,
          5,
          ahogeLine,
          useGrad
        );

        // Hair_AhogeSub (4-segment counter-arch matching lines 12735-12754)
        if (sc.showAhogeSub >= 0.5) {
          drawAhogeArc(
            mGroup,
            (-hsW * 0.015 + axOff) - ahPivX,
            (hsW * 0.635 + ayOff) - ahPivY,
            (hsW * 0.025 + ahZ) - ahPivZ,
            0.06, sweep * 0.12 + ahLean * 0.6,
            hsW * 0.175 * aS,
            hsW * 0.044 * aS,
            hsW * 0.030 * aS,
            -hsW * (0.115 * aS * (1.0 - ahCurl * 0.40) - sweep * 0.06),
            hsW * 0.040 * aS,
            0.16,
            4,
            ahogeLine * 0.90,
            useGrad
          );
        }
      }
    }

    return {
      updateSprings,
      render,
      hairSprings,
      faceState,
      DEFAULT_CONFIG,
      PAL,
      TEX_KEYS,
      hasFaceDecals,
    };
  }

  window.ToramHeroHairFace = {
    create,
    evalRobloxHeadAtXY,
    createCrispAnimeEyeCanvas,
    createRobloxEyeCanvas,
    createRobloxFaceBaseCanvas,
    drawStylizedMouthPath,
    createDynamicRobloxMouthCanvas,
  };
})();


