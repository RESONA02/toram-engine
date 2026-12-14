import { SFX } from '../core/audio.js';
import { LIGHT_PRESETS, appState } from '../core/state.js';
import { state } from '../engine/toram-core.js';
import { menuState } from '../world/menu-scene.js';

// =========================================================================
// DARK-FANTASY MENU OVERLAY & BLOOD-DRIP CHAIN CANVAS CONTROLLER
// =========================================================================
let _updateBloodCanvasFn = null;

export function updateMenuBloodCanvas(dt) {
  if (_updateBloodCanvasFn) _updateBloodCanvasFn(dt);
}

export function initGameMenuUI() {
  const overlay = document.getElementById('game-menu-overlay');
  const canvas = document.getElementById('menu-blood-canvas');
  const btnStart = document.getElementById('menu-btn-start');
  const btnSet = document.getElementById('menu-btn-settings');
  const btnImp = document.getElementById('menu-btn-import');
  const btnCtrl = document.getElementById('menu-btn-controls');
  const subPanel = document.getElementById('menu-subpanel');
  const subSet = document.getElementById('menu-sub-settings');
  const subCtrl = document.getElementById('menu-sub-controls');
  const glbIn = document.getElementById('glb-input');
  if (!overlay || !canvas) return;

  const ctx = canvas.getContext('2d');
  const menuBtns = [btnStart, btnSet, btnImp, btnCtrl].filter(Boolean);
  const bloodDrops = [];
  let spawnTimer = 0;

  function resizeMenuCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  resizeMenuCanvas();
  window.addEventListener('resize', resizeMenuCanvas);

  function drawChainLink(x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return;
    const ang = Math.atan2(dy, dx);
    const step = 15;
    const count = Math.max(2, Math.floor(dist / step));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const cx = x1 + dx * t;
      const cy = y1 + dy * t;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang + (i % 2 === 0 ? 0.14 : -0.14));
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 4.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = i % 3 === 0 ? '#991b1b' : '#52525b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 4.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBarbedHook(x, y, ang) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = '#3f3f46';
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(14, 0);
    ctx.lineTo(4, 14);
    ctx.lineTo(-2, 5);
    ctx.lineTo(-10, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _updateBloodCanvasFn = function updateAndDrawMenuBlood(dt) {
    if (menuState.mode !== 'menu') return;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const anchors = menuBtns.map((b) => {
      const r = b.getBoundingClientRect();
      return { x: r.left + 22, y: r.top + r.height * 0.5, bottom: r.bottom, left: r.left, right: r.right, width: r.width };
    });

    if (anchors.length > 0) {
      drawChainLink(anchors[0].x - 10, -10, anchors[0].x, anchors[0].y);
      for (let i = 0; i < anchors.length - 1; i++) {
        drawChainLink(anchors[i].x + 6, anchors[i].y, anchors[i + 1].x + 6, anchors[i + 1].y);
        drawBarbedHook(anchors[i].x + 2, anchors[i].y + 8, 1.35);
      }
      const last = anchors[anchors.length - 1];
      drawChainLink(last.x + 4, last.y, last.x - 4, last.y + 72);
      drawBarbedHook(last.x - 4, last.y + 72, 1.55);

      spawnTimer -= dt;
      if (spawnTimer <= 0 && bloodDrops.length < 48) {
        spawnTimer = 0.14 + Math.random() * 0.22;
        const pick = Math.random();
        if (pick < 0.78) {
          const a = anchors[Math.floor(Math.random() * anchors.length)];
          bloodDrops.push({
            x: a.left + 8 + Math.random() * (a.width - 14),
            y: a.bottom - 2,
            vy: 6 + Math.random() * 14,
            r: 1.8 + Math.random() * 2.2
          });
        } else {
          bloodDrops.push({
            x: last.x - 4 + (Math.random() - 0.5) * 6,
            y: last.y + 76,
            vy: 8 + Math.random() * 10,
            r: 2.2 + Math.random() * 1.8
          });
        }
      }
    }

    for (let i = bloodDrops.length - 1; i >= 0; i--) {
      const d = bloodDrops[i];
      d.vy += 58.0 * dt;
      d.y += d.vy * dt;
      const tail = Math.min(26, d.vy * 0.22);

      const gr = ctx.createLinearGradient(d.x, d.y - tail, d.x, d.y + d.r);
      gr.addColorStop(0, 'rgba(127, 29, 29, 0.12)');
      gr.addColorStop(0.6, 'rgba(185, 28, 28, 0.85)');
      gr.addColorStop(1, 'rgba(239, 68, 68, 0.96)');
      ctx.fillStyle = gr;

      ctx.beginPath();
      ctx.moveTo(d.x, d.y - tail);
      ctx.quadraticCurveTo(d.x + d.r, d.y, d.x, d.y + d.r);
      ctx.quadraticCurveTo(d.x - d.r, d.y, d.x, d.y - tail);
      ctx.fill();

      if (d.y > H + 30) bloodDrops.splice(i, 1);
    }
  };

  if (btnStart) {
    btnStart.addEventListener('click', () => {
      if (menuState.mode !== 'menu') return;
      SFX.unlock();
      SFX.clash(true);
      menuState.mode = 'awakening';
      menuState.awakeTimer = 0;
      subPanel.classList.add('hidden');
      overlay.style.opacity = '0';
      overlay.style.pointerEvents = 'none';
      setTimeout(() => { overlay.style.display = 'none'; }, 720);
    });
  }

  function toggleSub(which) {
    SFX.unlock();
    const isSet = which === 'settings';
    const target = isSet ? subSet : subCtrl;
    const other = isSet ? subCtrl : subSet;
    other.classList.add('hidden');
    const willOpen = target.classList.contains('hidden');
    target.classList.toggle('hidden', !willOpen);
    subPanel.classList.toggle('hidden', !willOpen);
  }
  if (btnSet) btnSet.addEventListener('click', () => toggleSub('settings'));
  if (btnCtrl) btnCtrl.addEventListener('click', () => toggleSub('controls'));
  if (btnImp && glbIn) btnImp.addEventListener('click', () => { SFX.unlock(); glbIn.click(); });

  const mShader = document.getElementById('m-btn-shader');
  const mOutline = document.getElementById('m-btn-outline');
  const mLight = document.getElementById('m-btn-light');
  const mMute = document.getElementById('m-btn-mute');
  if (mShader) mShader.addEventListener('click', () => {
    document.getElementById('btn-shader').click();
    mShader.textContent = 'Shader: ' + (appState.useCelShader ? 'Cel' : 'PBR');
    mShader.classList.toggle('active', appState.useCelShader);
  });
  if (mOutline) mOutline.addEventListener('click', () => {
    document.getElementById('btn-outline').click();
    mOutline.textContent = 'Ink: ' + (appState.showOutlines ? 'ON' : 'OFF');
    mOutline.classList.toggle('active', appState.showOutlines);
  });
  if (mLight) mLight.addEventListener('click', () => {
    document.getElementById('btn-light').click();
    mLight.textContent = LIGHT_PRESETS[state.lightMode].name;
  });
  if (mMute) mMute.addEventListener('click', () => {
    document.getElementById('btn-mute').click();
    mMute.textContent = 'SFX: ' + (SFX.muted ? 'OFF' : 'ON');
    mMute.classList.toggle('active', !SFX.muted);
  });
}
