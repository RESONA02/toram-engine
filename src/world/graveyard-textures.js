import { renderer } from '../core/scene.js';

// =========================================================================
// PROCEDURAL CANVAS TEXTURES FOR DARK FANTASY GRAVEYARD
// =========================================================================
export const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4);

// Deterministic pseudo-random helper for crisp repeatable procedural textures
export function hash2(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// 5A. High-Resolution 1024x1024 Painterly Graveyard Ground Texture (Flagstones, Moss, Cracks, Runes)
export function makeArenaGroundTexture() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2, cy = S / 2;

  // Rich damp cursed earth base with subtle radial depth gradient
  const bgGrad = g.createRadialGradient(cx, cy, 40, cx, cy, S * 0.52);
  bgGrad.addColorStop(0, '#2a2d3c');
  bgGrad.addColorStop(0.45, '#202330');
  bgGrad.addColorStop(1, '#141620');
  g.fillStyle = bgGrad;
  g.fillRect(0, 0, S, S);

  // Painterly soil patches, weathered ash & muted dark moss
  for (let i = 0; i < 680; i++) {
    const x = hash2(i * 1.13) * S;
    const y = hash2(i * 2.37 + 9.1) * S;
    const r = 6 + hash2(i * 3.71) * 26;
    const pick = i % 5;
    if (pick === 0) g.fillStyle = 'rgba(18, 20, 29, 0.52)';
    else if (pick === 1) g.fillStyle = 'rgba(48, 53, 68, 0.30)';
    else if (pick === 2) g.fillStyle = 'rgba(38, 54, 48, 0.24)'; // subtle damp cemetery moss
    else if (pick === 3) g.fillStyle = 'rgba(64, 68, 86, 0.18)';
    else g.fillStyle = 'rgba(15, 16, 24, 0.42)';
    g.beginPath();
    g.ellipse(x, y, r, r * (0.65 + hash2(i * 4.9) * 0.5), hash2(i * 5.2) * Math.PI, 0, Math.PI * 2);
    g.fill();
  }

  // 4 Cardinal Weathered Flagstone Walkways radiating from central sanctuary
  const drawFlagstone = (x, y, w, h, ang, tone) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.fillStyle = '#151722';
    g.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
    const shade = Math.round(52 + tone * 20);
    g.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 16})`;
    g.fillRect(-w / 2, -h / 2, w, h);
    // Top-left bevel highlight & bottom-right shadow
    g.fillStyle = 'rgba(185, 195, 225, 0.14)';
    g.fillRect(-w / 2, -h / 2, w, 2.5);
    g.fillRect(-w / 2, -h / 2, 2.5, h);
    g.fillStyle = 'rgba(10, 12, 18, 0.34)';
    g.fillRect(-w / 2, h / 2 - 2.5, w, 2.5);
    // Hairline crack
    if (tone > 0.55) {
      g.strokeStyle = 'rgba(16, 18, 26, 0.65)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-w * 0.25, -h * 0.4);
      g.lineTo(w * 0.05, 0);
      g.lineTo(w * 0.28, h * 0.35);
      g.stroke();
    }
    g.restore();
  };

  for (let dir = 0; dir < 4; dir++) {
    const baseAng = dir * (Math.PI / 2);
    for (let row = 0; row < 11; row++) {
      const dist = 225 + row * 24;
      for (let col = -1; col <= 1; col++) {
        const seed = dir * 100 + row * 7 + col * 3;
        if (row > 7 && hash2(seed) > 0.58) continue; // fractured outer path
        const along = dist + (hash2(seed + 1) - 0.5) * 4;
        const perp = col * 24 + (hash2(seed + 2) - 0.5) * 5;
        const px = cx + Math.cos(baseAng) * along - Math.sin(baseAng) * perp;
        const py = cy + Math.sin(baseAng) * along + Math.cos(baseAng) * perp;
        drawFlagstone(px, py, 19 + hash2(seed + 3) * 4, 19 + hash2(seed + 4) * 4, baseAng + (hash2(seed + 5) - 0.5) * 0.14, hash2(seed + 6));
      }
    }
  }

  // Central Gothic Obsidian Sanctuary Stone Circle (individually shaded radial wedge blocks!)
  g.fillStyle = '#181a25';
  g.beginPath();
  g.arc(cx, cy, 232, 0, Math.PI * 2);
  g.fill();

  const rings = [
    { r0: 158, r1: 224, segs: 24 },
    { r0: 96, r1: 154, segs: 16 },
    { r0: 54, r1: 92, segs: 12 }
  ];
  rings.forEach((rg, rIdx) => {
    for (let s = 0; s < rg.segs; s++) {
      const a0 = (s / rg.segs) * Math.PI * 2 + 0.015;
      const a1 = ((s + 1) / rg.segs) * Math.PI * 2 - 0.015;
      const hVal = hash2(rIdx * 43 + s * 7.3);
      const base = Math.round(54 + hVal * 22);
      g.fillStyle = `rgb(${base}, ${base + 4}, ${base + 17})`;
      g.beginPath();
      g.arc(cx, cy, rg.r1, a0, a1);
      g.arc(cx, cy, rg.r0, a1, a0, true);
      g.closePath();
      g.fill();

      // Subtle inner stone bevel highlight
      g.strokeStyle = 'rgba(175, 188, 220, 0.13)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(cx, cy, rg.r1 - 2, a0 + 0.02, a1 - 0.02);
      g.stroke();

      // Occasional mossy seam on outer ring
      if (rIdx === 0 && hVal < 0.34) {
        const am = (a0 + a1) * 0.5;
        g.fillStyle = 'rgba(46, 72, 60, 0.42)';
        g.beginPath();
        g.arc(cx + Math.cos(am) * rg.r1, cy + Math.sin(am) * rg.r1, 8 + hVal * 12, 0, Math.PI * 2);
        g.fill();
      }
    }
  });

  // Inner altar disc
  g.fillStyle = '#363a4d';
  g.beginPath();
  g.arc(cx, cy, 50, 0, Math.PI * 2);
  g.fill();

  // Subtle glowing violet-indigo arcane compass sigil in center
  g.strokeStyle = 'rgba(167, 139, 250, 0.42)';
  g.lineWidth = 2.6;
  g.beginPath(); g.arc(cx, cy, 48, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(167, 139, 250, 0.24)';
  g.lineWidth = 1.6;
  g.beginPath(); g.arc(cx, cy, 62, 0, Math.PI * 2); g.stroke();
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(ang) * 18, cy + Math.sin(ang) * 18);
    g.lineTo(cx + Math.cos(ang) * 48, cy + Math.sin(ang) * 48);
    g.stroke();
  }

  // Fine surface pebbles & weathered stone grain across whole ground
  for (let i = 0; i < 1400; i++) {
    const px = hash2(i * 9.17 + 3.3) * S;
    const py = hash2(i * 4.61 + 7.9) * S;
    g.fillStyle = i % 3 === 0 ? 'rgba(195,205,225,0.09)' : 'rgba(10,12,18,0.22)';
    g.fillRect(px, py, 2.2, 2.2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = maxAniso;
  return tex;
}

// 5B. Procedural Gothic Ashlar Stone Texture (for pillars, arches, tombstones)
export function makeStoneTexture(baseColor, mortarColor, withMoss) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = mortarColor;
  g.fillRect(0, 0, S, S);

  const rows = 6, cols = 4;
  const bh = S / rows, bw = S / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * bw + off;
      const y = r * bh;
      const v = hash2(r * 19 + col * 7.1);
      g.fillStyle = baseColor;
      g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      // Per-block subtle tonal variation
      g.fillStyle = v > 0.5 ? `rgba(210,220,245,${(v - 0.5) * 0.16})` : `rgba(10,12,20,${(0.5 - v) * 0.24})`;
      g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      // Chiseled top highlight
      g.fillStyle = 'rgba(220,230,255,0.12)';
      g.fillRect(x + 2, y + 2, bw - 4, 2);
      // Micro crack
      if (v > 0.68) {
        g.strokeStyle = 'rgba(14,16,24,0.55)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(x + bw * 0.3, y + 3);
        g.lineTo(x + bw * 0.45, y + bh * 0.55);
        g.lineTo(x + bw * 0.38, y + bh - 3);
        g.stroke();
      }
    }
  }
  // Weathering speckles
  for (let i = 0; i < 320; i++) {
    g.fillStyle = i % 2 === 0 ? 'rgba(12,14,22,0.20)' : 'rgba(210,220,240,0.08)';
    g.fillRect(hash2(i * 3.1) * S, hash2(i * 6.7) * S, 2.5, 2.5);
  }
  if (withMoss) {
    for (let i = 0; i < 28; i++) {
      const mx = hash2(i * 8.3) * S;
      const my = S * (0.64 + hash2(i * 2.9) * 0.36);
      const mr = 8 + hash2(i * 5.4) * 18;
      g.fillStyle = 'rgba(48, 82, 66, 0.36)';
      g.beginPath();
      g.arc(mx, my, mr, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

// 5C. Procedural Gnarled Dead Bark Texture
export function makeBarkTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#2b2429';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 95; i++) {
    const x = hash2(i * 4.3) * S;
    const w = 2 + hash2(i * 2.1) * 5;
    g.fillStyle = i % 3 === 0 ? 'rgba(14,11,15,0.65)' : (i % 3 === 1 ? 'rgba(66,58,64,0.34)' : 'rgba(56,74,66,0.20)');
    g.fillRect(x, 0, w, S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// 5D. Soft Painterly Mist Puff Texture & Radial Glow Sprite Texture
export function makeMistTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  const puffs = [[64, 64, 56], [42, 68, 38], [86, 62, 40], [58, 46, 36], [70, 78, 34]];
  puffs.forEach(([x, y, r]) => {
    const gr = g.createRadialGradient(x, y, 2, x, y, r);
    gr.addColorStop(0, 'rgba(205, 218, 245, 0.34)');
    gr.addColorStop(0.55, 'rgba(170, 186, 224, 0.14)');
    gr.addColorStop(1, 'rgba(150, 165, 210, 0.0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

export function makeSoftGlowTexture(innerRgba, midRgba) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  gr.addColorStop(0, innerRgba);
  gr.addColorStop(0.42, midRgba);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}
