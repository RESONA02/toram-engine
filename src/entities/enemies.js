import { charRefs } from '../core/state.js';
import { worldUiLayer } from '../ui/hud.js';
import { scene, camera } from '../core/scene.js';
import { inkShaderMat } from '../engine/toram-core.js';
import { makeWorldCelMat } from '../world/graveyard.js';

// 8. COLLECTIBLE MANA CRYSTALS & CEL-SHADED ENEMIES
// =========================================================================
// Floating mana gems disabled for a clean, uncluttered Dark Fantasy graveyard
export const crystals = [];

export const enemies = [];

// Procedural Goblin-Slayer Style Glowing Crimson Eye Core, Anamorphic Flare & Flowing Ribbon Textures
function makeEyeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const rad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  rad.addColorStop(0.00, 'rgba(255, 255, 255, 1.0)');
  rad.addColorStop(0.16, 'rgba(255, 225, 230, 0.96)');
  rad.addColorStop(0.34, 'rgba(255, 26, 56, 0.85)');
  rad.addColorStop(0.62, 'rgba(190, 0, 28, 0.34)');
  rad.addColorStop(1.00, 'rgba(120, 0, 16, 0.0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
function makeEyeFlareTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  // Soft crimson horizontal aura
  const hg = g.createLinearGradient(0, 32, 256, 32);
  hg.addColorStop(0.00, 'rgba(200, 0, 30, 0)');
  hg.addColorStop(0.28, 'rgba(255, 20, 50, 0.55)');
  hg.addColorStop(0.50, 'rgba(255, 240, 244, 0.95)');
  hg.addColorStop(0.72, 'rgba(255, 20, 50, 0.55)');
  hg.addColorStop(1.00, 'rgba(200, 0, 30, 0)');
  g.fillStyle = hg;
  g.fillRect(0, 26, 256, 12);
  // Razor-sharp bright horizontal core line
  const cg = g.createLinearGradient(0, 32, 256, 32);
  cg.addColorStop(0.00, 'rgba(255, 30, 60, 0)');
  cg.addColorStop(0.35, 'rgba(255, 80, 100, 0.75)');
  cg.addColorStop(0.50, 'rgba(255, 255, 255, 1.0)');
  cg.addColorStop(0.65, 'rgba(255, 80, 100, 0.75)');
  cg.addColorStop(1.00, 'rgba(255, 30, 60, 0)');
  g.fillStyle = cg;
  g.fillRect(0, 30, 256, 4);
  return new THREE.CanvasTexture(c);
}
function makeEyeRibbonTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  // Vertical cross-section: bright white-crimson core fading softly to blood-red outer flame
  const vg = g.createLinearGradient(0, 0, 0, 64);
  vg.addColorStop(0.00, 'rgba(180, 0, 24, 0.0)');
  vg.addColorStop(0.24, 'rgba(255, 22, 48, 0.68)');
  vg.addColorStop(0.46, 'rgba(255, 210, 216, 0.98)');
  vg.addColorStop(0.54, 'rgba(255, 210, 216, 0.98)');
  vg.addColorStop(0.76, 'rgba(255, 22, 48, 0.68)');
  vg.addColorStop(1.00, 'rgba(180, 0, 24, 0.0)');
  g.fillStyle = vg;
  g.fillRect(0, 0, 256, 64);
  // Longitudinal fade from eye (left U=0) to wispy tail (right U=1)
  g.globalCompositeOperation = 'destination-in';
  const lg = g.createLinearGradient(0, 0, 256, 0);
  lg.addColorStop(0.00, 'rgba(255,255,255,1.0)');
  lg.addColorStop(0.32, 'rgba(255,255,255,0.88)');
  lg.addColorStop(0.72, 'rgba(255,255,255,0.40)');
  lg.addColorStop(1.00, 'rgba(255,255,255,0.0)');
  g.fillStyle = lg;
  g.fillRect(0, 0, 256, 64);
  return new THREE.CanvasTexture(c);
}

const eyeGlowTex = makeEyeGlowTexture();
export const eyeFlareTex = makeEyeFlareTexture();
export const eyeRibbonTex = makeEyeRibbonTexture();
export const EYE_TRAIL_SEGS = 16;

export function createEyeRibbonTrail(sc) {
  const geo = new THREE.BufferGeometry();
  const posArr = new Float32Array(EYE_TRAIL_SEGS * 2 * 3);
  const uvArr = new Float32Array(EYE_TRAIL_SEGS * 2 * 2);
  const idxArr = [];
  for (let i = 0; i < EYE_TRAIL_SEGS; i++) {
    const u = i / (EYE_TRAIL_SEGS - 1);
    uvArr[i * 4 + 0] = u; uvArr[i * 4 + 1] = 0;
    uvArr[i * 4 + 2] = u; uvArr[i * 4 + 3] = 1;
    if (i < EYE_TRAIL_SEGS - 1) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      idxArr.push(a, b, c, b, d, c);
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  geo.setIndex(idxArr);
  const mat = new THREE.MeshBasicMaterial({
    map: eyeRibbonTex,
    color: 0xff2240,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const pts = [];
  for (let i = 0; i < EYE_TRAIL_SEGS; i++) pts.push(new THREE.Vector3(0, -10, 0));
  return { mesh, geo, mat, pts, inited: false, sc };
}

const _eyeWorldPos = new THREE.Vector3();
const _eyeTan = new THREE.Vector3();
const _eyeToCam = new THREE.Vector3();
const _eyeSide = new THREE.Vector3();

export function updateEyeRibbon(trail, anchor, dt, elapsed, phaseOff, boost, visible) {
  trail.mesh.visible = visible;
  if (!visible) { trail.inited = false; return; }
  anchor.getWorldPosition(_eyeWorldPos);
  if (!trail.inited) {
    for (let i = 0; i < EYE_TRAIL_SEGS; i++) trail.pts[i].copy(_eyeWorldPos);
    trail.inited = true;
  }
  // Head of ribbon stays pinned right on the glowing eye!
  trail.pts[0].copy(_eyeWorldPos);
  // Propagate smoothly through world space with ghostly upward crimson flame curl
  const followRate = 1 - Math.exp(-34.0 * dt);
  for (let i = 1; i < EYE_TRAIL_SEGS; i++) {
    const prev = trail.pts[i - 1];
    const cur = trail.pts[i];
    cur.lerp(prev, followRate);
    const frac = i / (EYE_TRAIL_SEGS - 1);
    // Sinuous Goblin-Slayer upward flame curl & wind drift
    const curlWave = Math.sin(elapsed * 8.5 - i * 0.62 + phaseOff);
    const curlWaveZ = Math.cos(elapsed * 7.2 - i * 0.54 + phaseOff);
    cur.y += (0.28 + boost * 0.16) * frac * dt;
    cur.x += curlWave * (0.24 + boost * 0.18) * frac * dt;
    cur.z += curlWaveZ * (0.24 + boost * 0.18) * frac * dt;
  }

  // Build camera-facing tapered glowing ribbon vertices
  const posAttr = trail.geo.attributes.position;
  const arr = posAttr.array;
  const baseHalfW = (0.048 + boost * 0.028) * trail.sc;
  for (let i = 0; i < EYE_TRAIL_SEGS; i++) {
    const p = trail.pts[i];
    if (i === 0) _eyeTan.subVectors(trail.pts[1], p);
    else if (i === EYE_TRAIL_SEGS - 1) _eyeTan.subVectors(p, trail.pts[i - 1]);
    else _eyeTan.subVectors(trail.pts[i + 1], trail.pts[i - 1]);
    if (_eyeTan.lengthSq() < 1e-6) _eyeTan.set(0, 1, 0);
    else _eyeTan.normalize();

    _eyeToCam.subVectors(camera.position, p).normalize();
    _eyeSide.crossVectors(_eyeTan, _eyeToCam);
    if (_eyeSide.lengthSq() < 1e-6) _eyeSide.set(1, 0, 0);
    else _eyeSide.normalize();

    const frac = i / (EYE_TRAIL_SEGS - 1);
    const w = baseHalfW * Math.pow(1 - frac, 0.85);
    const idx = i * 6;
    arr[idx + 0] = p.x + _eyeSide.x * w;
    arr[idx + 1] = p.y + _eyeSide.y * w;
    arr[idx + 2] = p.z + _eyeSide.z * w;
    arr[idx + 3] = p.x - _eyeSide.x * w;
    arr[idx + 4] = p.y - _eyeSide.y * w;
    arr[idx + 5] = p.z - _eyeSide.z * w;
  }
  posAttr.needsUpdate = true;
  trail.mat.opacity = Math.min(1.0, 0.72 + boost * 0.28);
}

export function createEnemy(type, x, z) {
  const group = new THREE.Group();
  const visual = new THREE.Group();
  group.add(visual);
  const isBoss = type === 'deathknight';
  const isSkeleton = type === 'skeleton' || isBoss;
  const sc = isBoss ? 1.28 : 1.0;
  const maxHp = isBoss ? 480 : (type === 'zombie' ? 225 : 195);
  const mats = [];

  function addEnemyMat(hex) {
    const m = makeWorldCelMat(hex);
    mats.push({ mat: m, baseColor: new THREE.Color(hex) });
    return m;
  }
  function makeOutlinedBox(w, h, d, m) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.castShadow = true; mesh.receiveShadow = true;
    const out = new THREE.Mesh(mesh.geometry, inkShaderMat);
    out.userData.isOutline = true;
    mesh.add(out);
    return mesh;
  }

  const limbs = {};
  const eyePupils = [];
  const eyeGlowSprites = [];
  const eyeFlareSprites = [];
  const eyeTrails = [];
  const redEyeMat = new THREE.MeshBasicMaterial({ color: 0xffe4e8 });
  const socketMat = new THREE.MeshBasicMaterial({ color: 0x090a10 });

  function buildRedEyes(parentHead, eyeY, eyeZ, spread) {
    [-spread, spread].forEach((ex) => {
      const sock = new THREE.Mesh(new THREE.BoxGeometry(0.088 * sc, 0.072 * sc, 0.038 * sc), socketMat);
      sock.position.set(ex * sc, eyeY * sc, eyeZ * sc);
      parentHead.add(sock);

      // White-hot glowing eye core cube inside socket
      const pupil = new THREE.Mesh(new THREE.BoxGeometry(0.038 * sc, 0.038 * sc, 0.046 * sc), redEyeMat);
      pupil.position.set(ex * sc, eyeY * sc, (eyeZ + 0.010) * sc);
      pupil.userData.baseX = ex * sc;
      parentHead.add(pupil);
      eyePupils.push(pupil);

      // Additive Radial Crimson + White-Hot Glow Sprite
      const gMat = new THREE.SpriteMaterial({
        map: eyeGlowTex, color: 0xff2a44, transparent: true, opacity: 0.92,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const gSpr = new THREE.Sprite(gMat);
      gSpr.position.set(0, 0, 0.025 * sc);
      gSpr.scale.set(0.24 * sc, 0.24 * sc, 1);
      pupil.add(gSpr);
      eyeGlowSprites.push(gSpr);

      // Additive Horizontal Anamorphic Crimson Lens Flare
      const fMat = new THREE.SpriteMaterial({
        map: eyeFlareTex, color: 0xff2240, transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const fSpr = new THREE.Sprite(fMat);
      fSpr.position.set(0, 0, 0.032 * sc);
      fSpr.scale.set(0.55 * sc, 0.095 * sc, 1);
      pupil.add(fSpr);
      eyeFlareSprites.push(fSpr);

      // Real 3D World-Space Flowing Crimson Ribbon Trail
      eyeTrails.push({ anchor: pupil, trail: createEyeRibbonTrail(sc) });
    });
  }

  if (isSkeleton) {
    const boneMat = addEnemyMat(isBoss ? '#d8d0c0' : '#ebe4d4');
    const darkBoneMat = addEnemyMat('#3a3844');
    const armorMat = isBoss ? addEnemyMat('#2f3344') : addEnemyMat('#4a4654');
    const capeMat = isBoss ? addEnemyMat('#6b1d2f') : null;
    const bladeMat = addEnemyMat(isBoss ? '#64748b' : '#94a3b8');

    // 2-Segment Articulated Legs (Thigh + Knee/Shin)
    const legL = new THREE.Group(); legL.position.set(0.14 * sc, 0.58 * sc, 0);
    const thighL = makeOutlinedBox(0.10 * sc, 0.28 * sc, 0.10 * sc, boneMat); thighL.position.y = -0.14 * sc; legL.add(thighL);
    const kneeL = new THREE.Group(); kneeL.position.set(0, -0.28 * sc, 0);
    const shinL = makeOutlinedBox(0.085 * sc, 0.30 * sc, 0.085 * sc, boneMat); shinL.position.y = -0.15 * sc; kneeL.add(shinL);
    legL.add(kneeL);
    visual.add(legL);

    const legR = new THREE.Group(); legR.position.set(-0.14 * sc, 0.58 * sc, 0);
    const thighR = makeOutlinedBox(0.10 * sc, 0.28 * sc, 0.10 * sc, boneMat); thighR.position.y = -0.14 * sc; legR.add(thighR);
    const kneeR = new THREE.Group(); kneeR.position.set(0, -0.28 * sc, 0);
    const shinR = makeOutlinedBox(0.085 * sc, 0.30 * sc, 0.085 * sc, boneMat); shinR.position.y = -0.15 * sc; kneeR.add(shinR);
    legR.add(kneeR);
    visual.add(legR);

    // Pelvis & Ribcage / Armored Torso
    const torso = new THREE.Group(); torso.position.set(0, 0.60 * sc, 0);
    torso.userData.baseY = 0.60 * sc;
    const pelvis = makeOutlinedBox(0.34 * sc, 0.12 * sc, 0.20 * sc, boneMat); pelvis.position.y = 0.04 * sc; torso.add(pelvis);
    const spine = makeOutlinedBox(0.11 * sc, 0.44 * sc, 0.11 * sc, darkBoneMat); spine.position.y = 0.28 * sc; torso.add(spine);
    let cape = null;
    if (isBoss) {
      const chest = makeOutlinedBox(0.46 * sc, 0.44 * sc, 0.28 * sc, armorMat); chest.position.y = 0.34 * sc; torso.add(chest);
      cape = new THREE.Group(); cape.position.set(0, 0.52 * sc, -0.16 * sc);
      const capeMesh = makeOutlinedBox(0.46 * sc, 0.74 * sc, 0.045 * sc, capeMat); capeMesh.position.y = -0.37 * sc; cape.add(capeMesh);
      torso.add(cape);
    } else {
      for (let r = 0; r < 3; r++) {
        const rib = makeOutlinedBox(0.36 * sc, 0.065 * sc, 0.22 * sc, boneMat);
        rib.position.y = (0.24 + r * 0.11) * sc;
        torso.add(rib);
      }
    }

    // Skull + Articulated Chattering Jaw + Glowing Red Eyes + Streaks
    const head = new THREE.Group(); head.position.set(0, 0.58 * sc, 0.02 * sc);
    const skull = makeOutlinedBox(0.34 * sc, 0.29 * sc, 0.32 * sc, boneMat); skull.position.y = 0.19 * sc; head.add(skull);
    const jaw = new THREE.Group(); jaw.position.set(0, 0.05 * sc, -0.02 * sc);
    const jawMesh = makeOutlinedBox(0.24 * sc, 0.08 * sc, 0.24 * sc, boneMat); jawMesh.position.set(0, -0.02 * sc, 0.05 * sc); jaw.add(jawMesh);
    head.add(jaw);
    buildRedEyes(head, 0.20, 0.155, 0.08);
    if (isBoss) {
      const helm = makeOutlinedBox(0.40 * sc, 0.16 * sc, 0.38 * sc, armorMat); helm.position.y = 0.32 * sc; head.add(helm);
      [-0.22, 0.22].forEach((hx) => {
        const horn = makeOutlinedBox(0.08 * sc, 0.26 * sc, 0.08 * sc, boneMat);
        horn.position.set(hx * sc, 0.41 * sc, 0.02 * sc);
        horn.rotation.z = hx > 0 ? -0.42 : 0.42;
        head.add(horn);
      });
    }
    torso.add(head);

    // 2-Segment Articulated Arms (Upper Arm + Elbow/Forearm + Weapon)
    const armL = new THREE.Group(); armL.position.set(0.27 * sc, 0.48 * sc, 0);
    if (isBoss) { const pL = makeOutlinedBox(0.20 * sc, 0.16 * sc, 0.22 * sc, armorMat); armL.add(pL); }
    const uArmL = makeOutlinedBox(0.09 * sc, 0.24 * sc, 0.09 * sc, boneMat); uArmL.position.y = -0.12 * sc; armL.add(uArmL);
    const elbowL = new THREE.Group(); elbowL.position.set(0, -0.24 * sc, 0);
    const fArmL = makeOutlinedBox(0.078 * sc, 0.24 * sc, 0.078 * sc, boneMat); fArmL.position.y = -0.12 * sc; elbowL.add(fArmL);
    armL.add(elbowL);
    torso.add(armL);

    const armR = new THREE.Group(); armR.position.set(-0.27 * sc, 0.48 * sc, 0);
    if (isBoss) { const pR = makeOutlinedBox(0.20 * sc, 0.16 * sc, 0.22 * sc, armorMat); armR.add(pR); }
    const uArmR = makeOutlinedBox(0.09 * sc, 0.24 * sc, 0.09 * sc, boneMat); uArmR.position.y = -0.12 * sc; armR.add(uArmR);
    const elbowR = new THREE.Group(); elbowR.position.set(0, -0.24 * sc, 0);
    const fArmR = makeOutlinedBox(0.078 * sc, 0.24 * sc, 0.078 * sc, boneMat); fArmR.position.y = -0.12 * sc; elbowR.add(fArmR);
    // Rusted Sword / Dark Greatsword mounted to forearm
    const wep = new THREE.Group(); wep.position.set(0, -0.22 * sc, 0.05 * sc); wep.rotation.x = Math.PI * 0.44;
    const guard = makeOutlinedBox((isBoss ? 0.28 : 0.18) * sc, 0.05 * sc, 0.07 * sc, armorMat); wep.add(guard);
    const blade = makeOutlinedBox((isBoss ? 0.12 : 0.07) * sc, (isBoss ? 0.96 : 0.66) * sc, 0.03 * sc, bladeMat);
    blade.position.y = (isBoss ? 0.50 : 0.35) * sc;
    wep.add(blade);
    elbowR.add(wep);
    armR.add(elbowR);
    torso.add(armR);

    visual.add(torso);
    limbs.legL = legL; limbs.legR = legR; limbs.kneeL = kneeL; limbs.kneeR = kneeR;
    limbs.armL = armL; limbs.armR = armR; limbs.elbowL = elbowL; limbs.elbowR = elbowR;
    limbs.torso = torso; limbs.head = head; limbs.jaw = jaw; limbs.cape = cape;
  } else {
    // Risen Undead / Zombie (2-segment hunched shambling charRefs.rig + glowing red eyes & streaks)
    const skinMat = addEnemyMat('#7d9178');
    const ragMat = addEnemyMat('#322c3b');
    const pantMat = addEnemyMat('#23222b');

    const legL = new THREE.Group(); legL.position.set(0.14, 0.56, 0);
    const lTh = makeOutlinedBox(0.16, 0.28, 0.16, pantMat); lTh.position.y = -0.14; legL.add(lTh);
    const kneeL = new THREE.Group(); kneeL.position.set(0, -0.28, 0);
    const lSh = makeOutlinedBox(0.14, 0.28, 0.14, pantMat); lSh.position.y = -0.14; kneeL.add(lSh);
    legL.add(kneeL);
    visual.add(legL);

    const legR = new THREE.Group(); legR.position.set(-0.14, 0.56, 0);
    const rTh = makeOutlinedBox(0.16, 0.28, 0.16, pantMat); rTh.position.y = -0.14; legR.add(rTh);
    const kneeR = new THREE.Group(); kneeR.position.set(0, -0.28, 0);
    const rSh = makeOutlinedBox(0.14, 0.28, 0.14, pantMat); rSh.position.y = -0.14; kneeR.add(rSh);
    legR.add(kneeR);
    visual.add(legR);

    const torso = new THREE.Group(); torso.position.set(0, 0.58, 0);
    torso.userData.baseY = 0.58;
    const body = makeOutlinedBox(0.42, 0.52, 0.26, ragMat); body.position.y = 0.26; torso.add(body);
    const tear = makeOutlinedBox(0.18, 0.18, 0.27, skinMat); tear.position.set(0.05, 0.22, 0.01); torso.add(tear);

    const head = new THREE.Group(); head.position.set(0, 0.54, 0.06);
    const hMesh = makeOutlinedBox(0.36, 0.34, 0.34, skinMat); hMesh.position.y = 0.17; head.add(hMesh);
    buildRedEyes(head, 0.19, 0.165, 0.08);
    torso.add(head);

    // 2-Segment Outstretched Shambling Zombie Arms
    const armL = new THREE.Group(); armL.position.set(0.28, 0.44, 0.02);
    const uLM = makeOutlinedBox(0.13, 0.26, 0.13, ragMat); uLM.position.y = -0.13; armL.add(uLM);
    const elbowL = new THREE.Group(); elbowL.position.set(0, -0.26, 0);
    const fLM = makeOutlinedBox(0.11, 0.26, 0.11, skinMat); fLM.position.y = -0.13; elbowL.add(fLM);
    armL.add(elbowL);
    torso.add(armL);

    const armR = new THREE.Group(); armR.position.set(-0.28, 0.44, 0.02);
    const uRM = makeOutlinedBox(0.13, 0.26, 0.13, ragMat); uRM.position.y = -0.13; armR.add(uRM);
    const elbowR = new THREE.Group(); elbowR.position.set(0, -0.26, 0);
    const fRM = makeOutlinedBox(0.11, 0.26, 0.11, skinMat); fRM.position.y = -0.13; elbowR.add(fRM);
    armR.add(elbowR);
    torso.add(armR);

    visual.add(torso);
    limbs.legL = legL; limbs.legR = legR; limbs.kneeL = kneeL; limbs.kneeR = kneeR;
    limbs.armL = armL; limbs.armR = armR; limbs.elbowL = elbowL; limbs.elbowR = elbowR;
    limbs.torso = torso; limbs.head = head;
  }

  group.position.set(x, 0, z);
  scene.add(group);

  const barEl = document.createElement('div');
  barEl.className = 'enemy-bar';
  barEl.innerHTML =
    '<div class="w-11 h-[3px] bg-black/65 border border-white/25 overflow-hidden">' +
    '<div class="h-full bg-red-400 transition-all duration-100" style="width:100%"></div></div>';
  worldUiLayer.appendChild(barEl);

  enemies.push({
    type, group, visual, limbs, mats, sc,
    eyePupils, eyeGlowSprites, eyeFlareSprites, eyeTrails,
    barEl, barFill: barEl.firstChild.firstChild,
    homeX: x, homeZ: z, vx: 0, vz: 0,
    patrolX: x, patrolZ: z, idlePause: 0.6 + Math.random() * 1.8,
    animSpeed: 0, wasAggro: false,
    lookYaw: 0, targetLookYaw: 0, lookTimer: 0.8 + Math.random() * 1.4,
    eyeStreakTimer: 0, eyeStreakDir: 1,
    hp: maxHp, maxHp, radius: isBoss ? 0.68 : 0.46,
    hitFlash: 0, staggerTimer: 0, shakeAmp: 0, shakePhase: 0,
    hitSquash: 0, hitTilt: 0, hitY: 0, hitVy: 0,
    airY: 0, airVy: 0, airFloatTimer: 0, slamPending: false,
    walkPhase: Math.random() * Math.PI * 2,
    phase: Math.random() * Math.PI * 2,
    attackAnimTimer: 0, attackAnimDur: 0.55, attackDidHit: false,
    dead: false, respawnTimer: 0, attackCooldown: 0
  });
}

// Undead & Skeleton Horde (Mostly Skeletons & Zombies + 1 Armored Death Knight)
createEnemy('skeleton', 7.8, -4.2);
createEnemy('skeleton', -7.2, -5.8);
createEnemy('zombie', -8.0, 4.2);
createEnemy('zombie', 2.4, 8.8);
createEnemy('zombie', 9.2, 4.5);
createEnemy('deathknight', -1.8, -10.2);

