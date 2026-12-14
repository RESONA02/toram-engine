import { charRefs } from '../core/state.js';
import { scene } from '../core/scene.js';
import { inkShaderMat } from '../engine/toram-core.js';
import { makeWorldCelMat, makeSoftGlowTexture, stoneTex, darkStoneTex } from './graveyard.js';

// =========================================================================
// GAME MENU 3D SCENE: IMPALED WALL, CHEST SWORD, RAINSTORM & RED EYES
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
charRefs.playerCrimsonEyes = playerCrimsonEyes;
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
