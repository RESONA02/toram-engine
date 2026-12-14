import { SFX } from '../core/audio.js';
import { modelBadgeEl, showToast, LIGHT_PRESETS, appState, charRefs } from '../core/state.js';
import { scene, hemiLight, dirLight } from '../core/scene.js';
import { state, charRoot, worldAnimeMats, inkShaderMat } from '../engine/toram-core.js';
import { makeWorldCelMat, makeSoftGlowTexture, shadowCatcherMat, moonMat, moonHaloMat, stoneTex, darkStoneTex } from './graveyard.js';
import { clearCharRoot, attachCombatSword, attachLeftChainHook, snapshotRestTransforms, prepareMaterialsForToggle, cachePlayerHitMaterials, applyShaderAndOutlineVisibility, buildExactToramCharacter } from '../entities/character-loader.js';

// 6B. GAME MENU 3D SCENE: IMPALED WALL, CHEST SWORD, RAINSTORM & RED-EYE AWAKENING
// =========================================================================
export const menuState = {
  mode: 'playing', // 'menu' | 'awakening' | 'playing'
  awakeTimer: 0,
  awakeDur: 2.35,
  lightning: 0,
  nextLightning: 1.8
};

export const menuWallGroup = new THREE.Group();
(function buildMenuImpaleWall() {
  const wallStone = makeWorldCelMat('#ffffff', { map: stoneTex });
  const wallDark = makeWorldCelMat('#ffffff', { map: darkStoneTex });
  const wallBody = new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.2, 0.9), wallStone);
  wallBody.position.set(0, 2.6, 1.40);
  wallBody.castShadow = true; wallBody.receiveShadow = true;
  const wOut = new THREE.Mesh(wallBody.geometry, inkShaderMat);
  wOut.userData.isOutline = true;
  wallBody.add(wOut);
  menuWallGroup.add(wallBody);

  [-2.5, 2.5].forEach((bx) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.95, 5.6, 1.25), wallDark);
    col.position.set(bx, 2.8, 1.48);
    col.castShadow = true; col.receiveShadow = true;
    menuWallGroup.add(col);
  });
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.36, 1.2), wallDark);
  ledge.position.set(0, 5.25, 1.45);
  menuWallGroup.add(ledge);

  const stainMat = new THREE.MeshBasicMaterial({ color: 0x7f1d1d, transparent: true, opacity: 0.88, depthWrite: false });
  const stain = new THREE.Mesh(new THREE.CircleGeometry(0.46, 16), stainMat);
  stain.position.set(0, 1.12, 1.86);
  menuWallGroup.add(stain);
  const trickle = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 1.05), stainMat);
  trickle.position.set(0, 0.56, 1.862);
  menuWallGroup.add(trickle);
})();
menuWallGroup.visible = false;
scene.add(menuWallGroup);

export const impaleSwordGroup = new THREE.Group();
(function buildImpaleSword() {
  const steel = new THREE.MeshStandardMaterial({ color: 0x71717a, roughness: 0.28, metalness: 0.85 });
  const bloodSteel = new THREE.MeshBasicMaterial({ color: 0x991b1b });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 });
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.024, 1.45), steel);
  blade.position.set(0, 0, -0.05);
  impaleSwordGroup.add(blade);
  const bloodEdge = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.016, 0.58), bloodSteel);
  bloodEdge.position.set(0, 0, -0.15);
  impaleSwordGroup.add(bloodEdge);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.05), gripMat);
  guard.position.set(0, 0, 0.62);
  impaleSwordGroup.add(guard);
  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.34, 8), gripMat);
  hilt.rotation.x = Math.PI / 2;
  hilt.position.set(0, 0, 0.80);
  impaleSwordGroup.add(hilt);
  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), bloodSteel);
  pommel.position.set(0, 0, 0.99);
  impaleSwordGroup.add(pommel);
})();
impaleSwordGroup.position.set(0, 1.08, 2.38);
impaleSwordGroup.rotation.x = 0.14;
impaleSwordGroup.visible = false;
scene.add(impaleSwordGroup);

export const playerCrimsonEyes = (() => {
  const grp = new THREE.Group();
  const flareTex = makeSoftGlowTexture('rgba(255,235,238,0.95)', 'rgba(255,20,56,0.55)');
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffe4e8, transparent: true, opacity: 0 });
  const auraMat = new THREE.SpriteMaterial({ map: flareTex, color: 0xff1e38, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const eyes = [];
  [-0.068, 0.068].forEach((ex) => {
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.042, 0.024), coreMat);
    core.position.set(ex, 0.01, 0.158);
    grp.add(core);
    const aura = new THREE.Sprite(auraMat);
    aura.position.set(ex, 0.01, 0.17);
    aura.scale.set(0.28, 0.22, 1);
    grp.add(aura);
    const streak = new THREE.Sprite(auraMat);
    streak.position.set(ex, 0.01, 0.172);
    streak.scale.set(0.46, 0.045, 1);
    grp.add(streak);
    eyes.push({ core, aura, streak });
  });
  grp.visible = false;
  return { grp, coreMat, auraMat, eyes };
})();
if (charRefs.boneRigRef && charRefs.boneRigRef.head) {
  charRefs.boneRigRef.head.add(playerCrimsonEyes.grp);
}

// Raging 3D Rainstorm System (1 single LineSegments draw call!)
const rainCount = 380;
const rainPositions = new Float32Array(rainCount * 6);
const rainSeeds = new Float32Array(rainCount * 3);
for (let i = 0; i < rainCount; i++) {
  const rx = (Math.random() - 0.5) * 26;
  const ry = Math.random() * 14;
  const rz = (Math.random() - 0.5) * 22 + 2.0;
  rainSeeds[i * 3] = rx;
  rainSeeds[i * 3 + 1] = ry;
  rainSeeds[i * 3 + 2] = rz;
  rainPositions[i * 6] = rx;
  rainPositions[i * 6 + 1] = ry;
  rainPositions[i * 6 + 2] = rz;
  rainPositions[i * 6 + 3] = rx - 0.18;
  rainPositions[i * 6 + 4] = ry + 0.72;
  rainPositions[i * 6 + 5] = rz - 0.08;
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
const rainMat = new THREE.LineBasicMaterial({ color: 0xbcd0f7, transparent: true, opacity: 0.46, depthWrite: false });
export const rainLines = new THREE.LineSegments(rainGeo, rainMat);
rainLines.visible = false;
scene.add(rainLines);

export function updateRainstorm(dt, centerX, centerZ) {
  if (!rainLines.visible) return;
  const arr = rainGeo.attributes.position.array;
  const windX = -5.2, fallY = -21.5, windZ = -1.6;
  for (let i = 0; i < rainCount; i++) {
    let rx = rainSeeds[i * 3] + windX * dt;
    let ry = rainSeeds[i * 3 + 1] + fallY * dt;
    let rz = rainSeeds[i * 3 + 2] + windZ * dt;
    if (ry < 0) {
      ry = 12 + Math.random() * 3.5;
      rx = centerX + (Math.random() - 0.5) * 22;
      rz = centerZ + (Math.random() - 0.5) * 20;
    }
    rainSeeds[i * 3] = rx;
    rainSeeds[i * 3 + 1] = ry;
    rainSeeds[i * 3 + 2] = rz;
    arr[i * 6] = rx;
    arr[i * 6 + 1] = ry;
    arr[i * 6 + 2] = rz;
    arr[i * 6 + 3] = rx - windX * 0.036;
    arr[i * 6 + 4] = ry - fallY * 0.036;
    arr[i * 6 + 5] = rz - windZ * 0.036;
  }
  rainGeo.attributes.position.needsUpdate = true;
}

// Menu Blood-Soaked Chain Hook Canvas & Slow Gravity Blood Drips Controller
(function initGameMenuController() {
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

  function updateAndDrawMenuBlood(dt) {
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
  }

  window._updateMenuBloodCanvas = updateAndDrawMenuBlood;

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
})();

// Sync light uniforms across all Anime Cel materials
export function syncAllLightUniforms() {
  const lp = LIGHT_PRESETS[state.lightMode];
  scene.background = new THREE.Color(lp.sky);
  scene.fog.color.setHex(lp.fog);
  if (lp.moonColor) {
    moonMat.color.setHex(lp.moonColor);
    moonHaloMat.color.setHex(lp.moonColor);
  }
  hemiLight.color.setHex(lp.hemiSky);
  hemiLight.groundColor.setHex(lp.hemiGround);
  dirLight.position.copy(lp.dir).multiplyScalar(26);
  shadowCatcherMat.opacity = lp.name === 'Night' ? 0.44 : 0.34;

  const updateMat = (m) => {
    if (m && m.isShaderMaterial && m.uniforms && m.uniforms.uLightDir) {
      m.uniforms.uLightDir.value.copy(lp.dir);
      if (m.uniforms.uShadowTint) m.uniforms.uShadowTint.value.copy(lp.shadowTint);
      if (m.uniforms.uRimColor) m.uniforms.uRimColor.value.copy(lp.rim);
    }
  };
  worldAnimeMats.forEach(updateMat);
  charRoot.traverse((node) => {
    if (!node.isMesh) return;
    const list = [];
    if (node.material) list.push(...(Array.isArray(node.material) ? node.material : [node.material]));
    if (node.userData.celMaterial) list.push(...(Array.isArray(node.userData.celMaterial) ? node.userData.celMaterial : [node.userData.celMaterial]));
    list.forEach(updateMat);
  });
}

// GLB / GLTF / Toram Engine JSON Importer
const gltfLoader = new THREE.GLTFLoader();
const glbInput = document.getElementById('glb-input');
glbInput.addEventListener('change', (ev) => {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  SFX.unlock();

  // Support Toram Engine .json character preset import for 100% exact rebuild!
  if (/\.json$/i.test(file.name)) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (data.identity && data.identity.name) state.name = data.identity.name;
        if (data.appearance) {
          Object.assign(state, {
            skinColor: data.appearance.skinColor || state.skinColor,
            hairColor: data.appearance.hairColor || state.hairColor,
            hairHighlight: data.appearance.hairHighlight || state.hairHighlight,
            hairStyle: data.appearance.hairStyle || state.hairStyle,
            outfitPrimary: data.appearance.outfitPrimary || state.outfitPrimary,
            outfitSecondary: data.appearance.outfitSecondary || state.outfitSecondary,
            outfitAccent: data.appearance.outfitAccent || state.outfitAccent,
            leftEyeColor: data.appearance.leftEyeColor || state.leftEyeColor,
            rightEyeColor: data.appearance.rightEyeColor || state.rightEyeColor,
            oddEye: data.appearance.oddEye !== undefined ? data.appearance.oddEye : state.oddEye
          });
        }
        if (data.faceEngine) Object.assign(state.faceEngine, data.faceEngine);
        if (data.biometrics) {
          if (data.biometrics.heightCm) state.heightCm = data.biometrics.heightCm;
          if (data.biometrics.weightKg) state.weightKg = data.biometrics.weightKg;
          if (data.biometrics.headUnitsTall) state.headUnitsTall = data.biometrics.headUnitsTall;
          if (data.biometrics.bodyType) state.bodyType = data.biometrics.bodyType;
        }
        buildExactToramCharacter(file.name.replace(/\.json$/i, '').slice(0, 12));
        showToast('โหลดไฟล์ Toram JSON ตรงรุ่น 100% แล้ว');
      } catch (err) {
        showToast('อ่านไฟล์ JSON ไม่สำเร็จ');
      }
    };
    reader.readAsText(file);
    glbInput.value = '';
    return;
  }

  // GLB / GLTF import
  showToast('กำลังโหลด ' + file.name + '...', 3000);
  const url = URL.createObjectURL(file);
  gltfLoader.load(
    url,
    (gltf) => {
      URL.revokeObjectURL(url);
      const sceneRoot = gltf.scene || (gltf.scenes && gltf.scenes[0]);
      if (!sceneRoot) {
        showToast('ไม่พบโมเดลในไฟล์นี้');
        return;
      }
      clearCharRoot();
      charRefs.isImportedGLB = true;
      charRoot.position.set(0, 0, 0);
      charRoot.add(sceneRoot);

      // Normalize scale only if outside normal humanoid range, always ground feet to y = 0
      sceneRoot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(sceneRoot);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      if (size.y > 0.001) {
        if (size.y < 0.85 || size.y > 2.2) {
          sceneRoot.scale.multiplyScalar(1.42 / size.y);
          sceneRoot.updateMatrixWorld(true);
        }
        const b2 = new THREE.Box3().setFromObject(sceneRoot);
        const c2 = new THREE.Vector3();
        b2.getCenter(c2);
        sceneRoot.position.x -= c2.x;
        sceneRoot.position.z -= c2.z;
        sceneRoot.position.y -= b2.min.y;
      }

      prepareMaterialsForToggle(sceneRoot, true);
      cachePlayerHitMaterials();
      charRefs.rig = snapshotRestTransforms(sceneRoot);
      charRefs.boneRigRef = { head: charRefs.rig.Rig_Head || null };

      // Bind EyeUnit nodes on imported GLB for blinking
      sceneRoot.traverse((node) => {
        if (node.name && /EyeUnit/i.test(node.name)) {
          charRefs.r16EyeGroups.push(node);
        }
      });
      // Bind HairLayer_* nodes on imported GLB to spring physics
      const hairConfigs = [
        { key: 'Back', stiffness: 46, damping: 8.5, linGain: 1.0, angGain: 0.9, gravGain: 0.25, breeze: 0.015, minRx: -0.25, maxRx: 0.55, maxRz: 0.28 },
        { key: 'Sideburns', stiffness: 58, damping: 9.5, linGain: 0.7, angGain: 0.7, gravGain: 0.16, breeze: 0.01, minRx: -0.18, maxRx: 0.35, maxRz: 0.2 },
        { key: 'Bangs', stiffness: 75, damping: 11, linGain: 0.45, angGain: 0.45, gravGain: 0.08, breeze: 0.008, minRx: -0.12, maxRx: 0.2, maxRz: 0.12 },
        { key: 'EdgeTips', stiffness: 52, damping: 8.8, linGain: 0.85, angGain: 0.8, gravGain: 0.2, breeze: 0.014, minRx: -0.2, maxRx: 0.45, maxRz: 0.24 },
        { key: 'Ahoge', stiffness: 42, damping: 6.5, linGain: 1.2, angGain: 1.1, gravGain: 0.12, breeze: 0.025, minRx: -0.35, maxRx: 0.45, maxRz: 0.35 }
      ];
      sceneRoot.traverse((node) => {
        if (!node.name || node.name.indexOf('HairLayer_') !== 0) return;
        const cfg = hairConfigs.find((c) => node.name.indexOf(c.key) >= 0) || hairConfigs[0];
        charRefs.r16HairSprings.push({
          grp: node,
          rx: 0, rz: 0, vx: 0, vz: 0,
          stiffness: cfg.stiffness, damping: cfg.damping,
          linGain: cfg.linGain, angGain: cfg.angGain, gravGain: cfg.gravGain,
          breeze: cfg.breeze, minRx: cfg.minRx, maxRx: cfg.maxRx, maxRz: cfg.maxRz
        });
      });

      attachCombatSword(charRefs.rig.Rig_Hand_R || null);
      attachLeftChainHook(charRefs.rig.Rig_Elbow_L || null, charRefs.rig.Rig_Hand_L || null);
      applyShaderAndOutlineVisibility();

      const hasR16 = !!(charRefs.rig.Rig_Leg_L && charRefs.rig.Rig_Leg_R && charRefs.rig.Rig_Arm_L && charRefs.rig.Rig_Arm_R);
      const shortName = file.name.replace(/\.(glb|gltf)$/i, '').slice(0, 12);
      modelBadgeEl.textContent = shortName;
      showToast(hasR16
        ? 'นำเข้า .GLB + ผูกกระดูก R16 และใส่ Toram Cel-Shader แล้ว'
        : 'นำเข้า .GLB และใส่ Toram Cel-Shader แล้ว');
    },
    undefined,
    () => {
      URL.revokeObjectURL(url);
      showToast('โหลดไฟล์ .GLB/.GLTF ไม่สำเร็จ');
    }
  );
  glbInput.value = '';
});

