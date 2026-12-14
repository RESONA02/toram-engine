import { state } from './toram-core.js';

// =========================================================================
// R16 PROCEDURAL 2D CANVAS EYE & EXPRESSION FACE TEXTURES
// =========================================================================
// Razor-Sharp High-Res Crisp Anime Eye Texture (matches original bold 3D anime eyes, zero clipping on curved recessed sockets!)
export function createCrispAnimeEyeTexture({ irisHex = '#10b981', eyeStyle = 'Anime', pupilScale = 1.0, isLeft = false }) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  const sgn = isLeft ? 1 : -1; // +1 for Left eye (+X), -1 for Right eye (-X)
  const baseCol = new THREE.Color(irisHex);
  const darkCol = baseCol.clone().multiplyScalar(0.52);
  const glowCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.45);
  const hexMain = '#' + baseCol.getHexString();
  const hexDark = '#' + darkCol.getHexString();
  const hexGlow = '#' + glowCol.getHexString();

  // Eye box bounds inside 512x512 canvas
  const w = eyeStyle === 'Minimal' ? 240 : 310;
  const h = eyeStyle === 'Sharp' ? 275 : eyeStyle === 'Cute' ? 370 : eyeStyle === 'Minimal' ? 280 : 340;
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

  if (eyeStyle === 'Minimal') {
    ctx.fillStyle = '#161820';
    rRect(x0, y0, w, h, 36);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    rRect(cx - w * 0.26, cy - h * 0.28, w * 0.30, w * 0.30, 10);
    ctx.fill();
  } else {
    // 1) Crisp dark eye outline/socket border
    ctx.fillStyle = '#161820';
    rRect(x0 - 16, y0 - 14, w + 32, h + 24, 24);
    ctx.fill();

    // 2) Pure bright white sclera
    ctx.fillStyle = '#f8fafc';
    rRect(x0, y0 + 8, w, h - 14, 16);
    ctx.fill();

    // 3) Vibrant iris (shifted slightly inward like classic anime eyes)
    const irisW = w * 0.68;
    const irisH = h * 0.80;
    const ix = cx - sgn * w * 0.04 - irisW * 0.5;
    const iy = cy + h * 0.03 - irisH * 0.5;
    ctx.fillStyle = hexMain;
    rRect(ix, iy, irisW, irisH, 18);
    ctx.fill();

    // 4) Rich dark upper iris shade
    ctx.fillStyle = hexDark;
    rRect(ix, iy, irisW, irisH * 0.44, 14);
    ctx.fill();

    // 5) Luminous lower iris glow crescent
    ctx.fillStyle = hexGlow;
    ctx.globalAlpha = (eyeStyle === 'Cute' || eyeStyle === 'Starry') ? 0.92 : 0.45;
    rRect(ix + irisW * 0.10, iy + irisH * 0.68, irisW * 0.80, irisH * 0.24, 10);
    ctx.fill();
    ctx.globalAlpha = 1.0;

    // 6) Crisp dark pupil
    const pW = irisW * 0.46 * pupilScale;
    const pH = irisH * 0.44 * pupilScale;
    ctx.fillStyle = '#11131a';
    rRect(cx - sgn * w * 0.04 - pW * 0.5, cy + h * 0.02 - pH * 0.5, pW, pH, 10);
    ctx.fill();

    // 7) Bright crisp square anime catchlights
    ctx.fillStyle = '#ffffff';
    rRect(cx - w * 0.24, cy - h * 0.26, w * 0.22, w * 0.22, 6);
    ctx.fill();
    rRect(cx + w * 0.08, cy + h * 0.14, w * 0.12, w * 0.12, 4);
    ctx.fill();

    if (eyeStyle === 'Starry') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx - sgn * w * 0.04 - irisW * 0.28, cy + h * 0.02 - 10, irisW * 0.56, 20);
      ctx.fillRect(cx - sgn * w * 0.04 - 10, cy + h * 0.02 - irisH * 0.26, 20, irisH * 0.52);
    }

    // 8) Bold crisp upper lash bar + outer wing flick (original crisp anime eye style)
    ctx.save();
    ctx.translate(cx + sgn * w * 0.02, y0 - 2);
    if (eyeStyle === 'Sharp') ctx.rotate(-sgn * 0.12);
    ctx.fillStyle = '#14161e';
    rRect(-w * 0.60, -24, w * 1.20, h * 0.20, 12);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(sgn * w * 0.50, -18);
    ctx.lineTo(sgn * w * 0.68, -28);
    ctx.lineTo(sgn * w * 0.58, 22);
    ctx.lineTo(sgn * w * 0.46, 16);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (eyeStyle === 'Sleepy') {
      ctx.fillStyle = state.skinColor || '#f7cbb0';
      ctx.fillRect(x0 - 10, y0 - 6, w + 20, h * 0.34);
      ctx.fillStyle = '#14161e';
      rRect(x0 - 14, y0 + h * 0.28, w + 28, 22, 8);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Painterly High-Res Roblox UGC Anime Eye Texture (Feathered Lashes + Watercolor Iris + Catchlights)
export function createRobloxEyeTexture({ irisHex = '#7bb8e8', eyeStyle = 'Roblox', pupilScale = 1.0, isLeft = false }) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);

  // Mirror cleanly for left vs right eye so outer lash wings always sweep outward!
  ctx.save();
  if (!isLeft) {
    ctx.translate(512, 0);
    ctx.scale(-1, 1);
  }
  // Now local +X is ALWAYS outer corner (temple), -X is inner corner (nose bridge)
  const cx = 248, cy = 285;
  const rx = eyeStyle === 'Minimal' ? 110 : 162;
  const ry = eyeStyle === 'Sharp' ? 105 : eyeStyle === 'Cute' ? 148 : eyeStyle === 'Minimal' ? 120 : 128;

  if (eyeStyle === 'Minimal') {
    ctx.fillStyle = '#1d2230';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.72, ry * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 28, cy - 36, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  const baseCol = new THREE.Color(irisHex);
  const darkCol = baseCol.clone().multiplyScalar(0.55);
  const lightCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.62);
  const paleCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.82);

  // 1) Soft almond sclera shape with clip mask
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy + 8);
  ctx.bezierCurveTo(cx - rx * 0.72, cy - ry * 1.06, cx + rx * 0.62, cy - ry * 1.02, cx + rx * 1.02, cy + 4);
  ctx.bezierCurveTo(cx + rx * 0.68, cy + ry * 0.96, cx - rx * 0.65, cy + ry * 0.96, cx - rx, cy + 8);
  ctx.closePath();

  // Sclera gradient (soft pearly white with subtle upper eyelid shadow)
  const scGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry);
  scGrad.addColorStop(0.0, '#c8d4e3');
  scGrad.addColorStop(0.32, '#f2f6fb');
  scGrad.addColorStop(1.0, '#ffffff');
  ctx.fillStyle = scGrad;
  ctx.fill();
  ctx.clip();

  // 2) Luminous Watercolor Multi-Layer Iris (matching 1000046456.webp!)
  const irX = cx - 8;
  const irY = cy + 6;
  const irR = ry * 0.92;

  const irGrad = ctx.createLinearGradient(irX, irY - irR, irX, irY + irR);
  irGrad.addColorStop(0.0, `#${darkCol.getHexString()}`);
  irGrad.addColorStop(0.45, `#${baseCol.getHexString()}`);
  irGrad.addColorStop(0.80, `#${lightCol.getHexString()}`);
  irGrad.addColorStop(1.0, `#${paleCol.getHexString()}`);
  ctx.fillStyle = irGrad;
  ctx.beginPath();
  ctx.ellipse(irX, irY, irR * 0.95, irR * 1.02, 0, 0, Math.PI * 2);
  ctx.fill();

  // Delicate iris outer rim ring
  ctx.strokeStyle = `rgba(${Math.round(darkCol.r * 255)}, ${Math.round(darkCol.g * 255)}, ${Math.round(darkCol.b * 255)}, 0.65)`;
  ctx.lineWidth = 7;
  ctx.stroke();

  // Soft inner translucent pupil & watercolor ring
  const pR = irR * 0.42 * pupilScale;
  const pGrad = ctx.createRadialGradient(irX, irY - 4, pR * 0.15, irX, irY, pR * 1.25);
  pGrad.addColorStop(0.0, `rgba(${Math.round(darkCol.r * 210)}, ${Math.round(darkCol.g * 210)}, ${Math.round(darkCol.b * 225)}, 0.85)`);
  pGrad.addColorStop(0.65, `rgba(${Math.round(baseCol.r * 255)}, ${Math.round(baseCol.g * 255)}, ${Math.round(baseCol.b * 255)}, 0.45)`);
  pGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = pGrad;
  ctx.beginPath();
  ctx.arc(irX, irY, pR * 1.2, 0, Math.PI * 2);
  ctx.fill();

  // Glowing lower watercolor crescent highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.beginPath();
  ctx.ellipse(irX, irY + irR * 0.46, irR * 0.58, irR * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Upper translucent eyelid shadow arc inside eye
  ctx.fillStyle = 'rgba(72, 88, 118, 0.24)';
  ctx.fillRect(cx - rx - 10, cy - ry - 10, rx * 2 + 20, ry * 0.64);

  // Glossy Anime Catchlights (main top-left oval + small bottom-center + rim dot)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.ellipse(irX - irR * 0.38, irY - irR * 0.42, 22, 16, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(irX - irR * 0.72, irY + irR * 0.32, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(irX + irR * 0.05, irY + irR * 0.52, 9, 15, 0.08, 0, Math.PI * 2);
  ctx.fill();

  if (eyeStyle === 'Starry') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    for (let si = 0; si < 8; si++) {
      const ang = (si * Math.PI) / 4;
      const rad = si % 2 === 0 ? 34 : 11;
      const sx = irX + Math.cos(ang) * rad, sy = irY + Math.sin(ang) * rad;
      if (si === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();
  }

  if (eyeStyle === 'Sleepy') {
    ctx.fillStyle = state.skinColor || '#f7cbb0';
    ctx.fillRect(cx - rx - 10, cy - ry - 10, rx * 2 + 20, ry * 0.85);
  }
  ctx.restore(); // end sclera clip

  // 3) Delicate Lower Eyelash Rim (soft dusty slate-blue/rose tint like reference)
  ctx.strokeStyle = 'rgba(105, 118, 138, 0.58)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - rx * 0.85, cy + ry * 0.42);
  ctx.bezierCurveTo(cx - rx * 0.35, cy + ry * 0.94, cx + rx * 0.45, cy + ry * 0.92, cx + rx * 0.94, cy + ry * 0.25);
  ctx.stroke();

  // 4) Iconic Curved Upper Eyelash + 5 Sweeping Feathered Lash Spikes + Wing (from 1000046456.webp!)
  const lashCol = '#5c6b7c';
  const lashEdgeCol = '#3b4654';
  ctx.fillStyle = lashCol;
  ctx.strokeStyle = lashEdgeCol;
  ctx.lineWidth = 4;

  // Main arched upper lash body
  ctx.beginPath();
  ctx.moveTo(cx - rx * 1.04, cy + 12);
  ctx.bezierCurveTo(cx - rx * 0.72, cy - ry * 1.24, cx + rx * 0.65, cy - ry * 1.18, cx + rx * 1.16, cy - 18);
  ctx.lineTo(cx + rx * 1.32, cy - 34); // sweeping outer wing tip!
  ctx.lineTo(cx + rx * 1.04, cy + 20);
  ctx.bezierCurveTo(cx + rx * 0.60, cy - ry * 0.86, cx - rx * 0.64, cy - ry * 0.90, cx - rx * 1.04, cy + 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 5 Feathered upward-sweeping lash tufts along the upper arch
  const tufts = [
    { x: cx - rx * 0.42, y: cy - ry * 0.90, dx: -16, dy: -46, w: 18 },
    { x: cx - rx * 0.08, y: cy - ry * 1.02, dx: 4,   dy: -56, w: 20 },
    { x: cx + rx * 0.28, y: cy - ry * 0.94, dx: 24,  dy: -54, w: 20 },
    { x: cx + rx * 0.64, y: cy - ry * 0.74, dx: 46,  dy: -46, w: 22 },
    { x: cx + rx * 0.94, y: cy - ry * 0.44, dx: 62,  dy: -30, w: 24 }
  ];
  tufts.forEach((tf) => {
    ctx.beginPath();
    ctx.moveTo(tf.x - tf.w * 0.55, tf.y + 8);
    ctx.quadraticCurveTo(tf.x + tf.dx * 0.35, tf.y + tf.dy * 0.65, tf.x + tf.dx, tf.y + tf.dy);
    ctx.quadraticCurveTo(tf.x + tf.w * 0.55 + tf.dx * 0.25, tf.y + tf.dy * 0.45, tf.x + tf.w * 0.65, tf.y + 12);
    ctx.closePath();
    ctx.fill();
  });

  // Delicate upper eyelid fold crease above the lash arch
  ctx.strokeStyle = 'rgba(110, 122, 138, 0.45)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(cx - rx * 0.72, cy - ry * 1.08);
  ctx.quadraticCurveTo(cx + rx * 0.05, cy - ry * 1.48, cx + rx * 0.88, cy - ry * 0.95);
  ctx.stroke();

  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// Painterly High-Res Roblox UGC Face Base Texture (Eyebrows, Airbrushed Cheek Blush, Cute :3 Blep Mouth)
export function createRobloxFaceBaseTexture({ browStyle = 'Arched', mouthStyle = 'Blep', mouthScale = 1.0, blushStyle = 'Soft', expression = 'Neutral', eyeSpacing = 1.0, eyeY = 0.0 }) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 1024, 1024);

  const toCy = (yh) => (1 - (yh + 0.42) / 0.76) * 1024;
  const eyeYh = -0.035 + eyeY;
  const sp = (0.205 * eyeSpacing / 0.92) * 1024;
  const browY = toCy(eyeYh + 0.168);
  const cheekY = toCy(eyeYh - 0.140);
  const mouthY = toCy(eyeYh - 0.215);

  // 1) Airbrushed Soft Pink Cheek Blush (matching 1000046456.webp!)
  if (blushStyle !== 'None') {
    [-1, 1].forEach((sgn) => {
      const bx = 512 + sgn * (sp + 26);
      const rad = blushStyle === 'Full' ? 145 : 118;
      const bGrad = ctx.createRadialGradient(bx, cheekY, 10, bx, cheekY, rad);
      bGrad.addColorStop(0.0, 'rgba(244, 152, 166, 0.56)');
      bGrad.addColorStop(0.55, 'rgba(244, 152, 166, 0.24)');
      bGrad.addColorStop(1.0, 'rgba(244, 152, 166, 0.0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.ellipse(bx, cheekY, rad * 1.15, rad * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      if (blushStyle === 'Lines' || blushStyle === 'Soft') {
        ctx.strokeStyle = 'rgba(232, 128, 146, 0.34)';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        const cnt = blushStyle === 'Lines' ? 5 : 4;
        for (let li = 0; li < cnt; li++) {
          const lx = bx - 48 + li * 26;
          ctx.beginPath();
          ctx.moveTo(lx + 4, cheekY - 22);
          ctx.lineTo(lx - 4, cheekY + 24);
          ctx.stroke();
        }
      }
    });
  }

  // 2) Eyebrows are now rendered as independent 3D floating thin line-stroke eyebrows (EyebrowFloat_L/R)

  // 3) Stylized Mouth (Blep :3 default matching 1000046456.webp, plus Smile/Line/Smirk/Open/Pout!)
  ctx.save();
  ctx.translate(512, mouthY);
  ctx.scale(mouthScale, mouthScale);
  ctx.strokeStyle = '#535d6b';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (expression === 'Surprised') {
    ctx.fillStyle = '#c86b74';
    ctx.beginPath();
    ctx.ellipse(0, 6, 26, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (expression === 'Happy' || mouthStyle === 'Open') {
    ctx.fillStyle = '#d4707c';
    ctx.beginPath();
    ctx.moveTo(-58, -10);
    ctx.quadraticCurveTo(0, -18, 58, -10);
    ctx.quadraticCurveTo(44, 42, 0, 42);
    ctx.quadraticCurveTo(-44, 42, -58, -10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-38, -10, 76, 14);
  } else if (mouthStyle === 'Blep' || mouthStyle === 'Cat') {
    // Cute pink blep tongue tucked cleanly under left curve of :3 mouth (from 1000046456.webp!)
    if (mouthStyle === 'Blep') {
      ctx.fillStyle = '#e58a96';
      ctx.strokeStyle = '#a85a68';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-46, 8);
      ctx.bezierCurveTo(-56, 38, -28, 46, -12, 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Crisp :3 w-shaped cat smile curve
    ctx.strokeStyle = '#535d6b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-64, -2);
    ctx.quadraticCurveTo(-36, 26, 0, 2);
    ctx.quadraticCurveTo(36, 26, 64, -2);
    ctx.stroke();
  } else if (mouthStyle === 'Smile') {
    ctx.beginPath();
    ctx.moveTo(-52, -4);
    ctx.quadraticCurveTo(0, 28, 52, -4);
    ctx.stroke();
  } else if (mouthStyle === 'Smirk') {
    ctx.beginPath();
    ctx.moveTo(-48, 8);
    ctx.quadraticCurveTo(8, 12, 56, -12);
    ctx.stroke();
  } else if (mouthStyle === 'Pout') {
    ctx.beginPath();
    ctx.moveTo(-34, 8);
    ctx.quadraticCurveTo(0, -8, 34, 8);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-46, 4);
    ctx.lineTo(46, 4);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}
