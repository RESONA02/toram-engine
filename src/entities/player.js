import { SFX } from '../core/audio.js';
import { grabHudEl, grabFillEl, grabTimeFillEl, hpFillEl, koCountEl, kataReadoutEl, showToast, appState, charRefs, combatState } from '../core/state.js';
import { scene, camera } from '../core/scene.js';
import { playerContainer, makeAnimeMat } from '../engine/toram-core.js';
import { resolveObstacles } from '../world/graveyard.js';
import { activeVfx, spawnStylizedSlashMesh, swordTrail, spawnSlashArc, spawnMagicBurst, spawnDustPuff, spawnRunDust, spawnFloatingText } from '../vfx/vfx.js';
import { enemies } from './enemies.js';
import { triggerQuickBlink } from './animation.js';

// 9. PLAYER PHYSICS, COMBAT & R16 LOCOMOTION
// =========================================================================
export const player = {
  pos: new THREE.Vector3(0, 0, 2.2),
  yaw: 0, // Facing toward camera initially so user immediately sees their exact face & eyes!
  vy: 0,
  grounded: true,
  speed: 0,
  walkCycle: 0,
  stepTimer: 0,
  dustTimer: 0,
  attackTimer: 0,
  attackDuration: 0.30,
  comboStep: 0,
  comboWindow: 0,
  airHangTimer: 0,
  airComboStep: 0,
  isAirAttack: false,
  airAnimStep: 0,
  dashTimer: 0,
  dashCooldown: 0,
  castTimer: 0,
  castCooldown: 0,
  invulnTimer: 0,
  velX: 0,
  velZ: 0,
  animSpeed: 0,
  turnRate: 0,
  landTimer: 0,
  squashY: 1.0,
  squashVel: 0.0,
  spinOffset: 0.0,
  smoothDt: 0.016,
  combatMoodTimer: 0.0,
  seriousness: 0.0,
  hurtTimer: 0.0,
  hurtFlash: 0.0,
  hurtShake: 0.0,
  hurtShakePhase: 0.0
};
combatState.hitstopTimer = 0.0;
combatState.slowMoTimer = 0.0;
combatState.slowMoDur = 0.45;
combatState.slowMoScale = 0.24;
export function triggerSlowMo(dur, scale) {
  combatState.slowMoDur = Math.max(0.15, dur || 0.42);
  combatState.slowMoTimer = Math.max(combatState.slowMoTimer, combatState.slowMoDur);
  combatState.slowMoScale = scale || 0.24;
}

export const camState = {
  yaw: 0,
  pitch: 0.14,
  distance: 3.65,
  targetYaw: 0,
  targetPitch: 0.14,
  targetDist: 3.65,
  dynDist: 0,
  roll: 0,
  shoulderOffset: 0,
  leadX: 0,
  leadZ: 0,
  shakeAmp: 0,
  shakePhase: 0,
  manualDragTimer: 0,
  lookPos: new THREE.Vector3(0, 0.94, 2.2)
};

export function addCameraPunch(amount) {
  camState.shakeAmp = Math.min(0.28, Math.max(camState.shakeAmp, amount));
  camState.shakePhase = Math.random() * 10;
}

const impactSparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.28);
export function spawnImpactBurst(pos, hexColor, count) {
  const n = count || 6;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
    const spd = 4.2 + Math.random() * 4.5;
    const mat = new THREE.MeshBasicMaterial({ color: hexColor, transparent: true, opacity: 0.95 });
    const mesh = new THREE.Mesh(impactSparkGeo, mat);
    mesh.position.set(pos.x, pos.y + 0.55 + Math.random() * 0.35, pos.z);
    mesh.rotation.set((Math.random() - 0.5) * 1.1, ang, 0);
    scene.add(mesh);
    const vx = Math.sin(ang) * spd;
    const vy = 1.6 + Math.random() * 2.8;
    const vz = Math.cos(ang) * spd;
    activeVfx.push({
      mesh, sharedGeo: true, life: 0, maxLife: 0.22 + Math.random() * 0.08,
      update(dt, t) {
        mesh.position.x += vx * dt;
        mesh.position.y += vy * dt - 6.0 * t * dt;
        mesh.position.z += vz * dt;
        mesh.scale.setScalar(1 - t * 0.85);
        mat.opacity = (1 - t) * 0.95;
      }
    });
  }
}

const crimsonDropGeo = new THREE.OctahedronGeometry(0.065, 0);
export function spawnCrimsonSpray(pos, dirX, dirZ, count) {
  const n = count || 10;
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i % 3 === 0 ? 0xff1e3c : 0x990f24, transparent: true, opacity: 0.92, depthWrite: false
    });
    const mesh = new THREE.Mesh(crimsonDropGeo, mat);
    mesh.position.set(pos.x, pos.y, pos.z);
    const s = 0.65 + Math.random() * 0.9;
    mesh.scale.set(s, s * 1.4, s);
    scene.add(mesh);
    let vx = (dirX || 0) * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * 4.2;
    let vy = 2.0 + Math.random() * 4.2;
    let vz = (dirZ || 0) * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * 4.2;
    activeVfx.push({
      mesh, sharedGeo: true, life: 0, maxLife: 0.52 + Math.random() * 0.25,
      update(dt, t) {
        vy -= 14.5 * dt;
        mesh.position.x += vx * dt;
        mesh.position.y = Math.max(0.04, mesh.position.y + vy * dt);
        mesh.position.z += vz * dt;
        if (mesh.position.y <= 0.045) { vx *= 0.82; vz *= 0.82; vy = 0; }
        mesh.rotation.x += dt * 7; mesh.rotation.z += dt * 5;
        mat.opacity = 0.92 * (1 - t * t);
      }
    });
  }
}

const _sevPos = new THREE.Vector3();
const _sevQuat = new THREE.Quaternion();
export function severEnemyLimb(e, limbKey, vx, vy, vz) {
  if (!e || !e.limbs || !e.limbs[limbKey]) return;
  const orig = e.limbs[limbKey];
  if (!orig.visible) return;
  e.group.updateMatrixWorld(true);
  orig.getWorldPosition(_sevPos);
  orig.getWorldQuaternion(_sevQuat);
  orig.visible = false;

  // If head is severed, immediately turn off eye trails too!
  if (limbKey === 'head' && e.eyeTrails) {
    for (let ti = 0; ti < e.eyeTrails.length; ti++) {
      e.eyeTrails[ti].trail.mesh.visible = false;
      e.eyeTrails[ti].trail.inited = false;
    }
  }

  // Clone exact 3D cel-shaded + ink-outlined limb & launch with tumbling bounce physics!
  const chunk = orig.clone(true);
  chunk.visible = true;
  // Remove additive eye sprites from detached head so severed skull reads cleanly
  const toRemove = [];
  chunk.traverse((n) => { if (n.isSprite) toRemove.push(n); });
  toRemove.forEach((n) => { if (n.parent) n.parent.remove(n); });

  chunk.position.copy(_sevPos);
  chunk.quaternion.copy(_sevQuat);
  scene.add(chunk);

  let cvx = vx + (Math.random() - 0.5) * 1.6;
  let cvy = vy;
  let cvz = vz + (Math.random() - 0.5) * 1.6;
  let rvx = (Math.random() - 0.5) * 16 + 7;
  let rvy = (Math.random() - 0.5) * 14;
  let rvz = (Math.random() - 0.5) * 16 - 6;
  let bounced = false;

  spawnCrimsonSpray(_sevPos, Math.sign(cvx || 1) * 0.6, Math.sign(cvz || 1) * 0.6, limbKey === 'head' ? 14 : 9);

  activeVfx.push({
    mesh: chunk, sharedGeo: true, sharedMat: true, life: 0, maxLife: 2.8,
    update(dt, t) {
      cvy -= 18.5 * dt;
      chunk.position.x += cvx * dt;
      chunk.position.y += cvy * dt;
      chunk.position.z += cvz * dt;
      chunk.rotation.x += rvx * dt;
      chunk.rotation.y += rvy * dt;
      chunk.rotation.z += rvz * dt;
      if (chunk.position.y <= 0.12) {
        chunk.position.y = 0.12;
        if (!bounced && Math.abs(cvy) > 2.2) {
          bounced = true;
          spawnDustPuff(chunk.position, 0x991b1b);
        }
        cvy = Math.abs(cvy) > 1.2 ? -cvy * 0.42 : 0;
        cvx *= Math.pow(0.08, dt);
        cvz *= Math.pow(0.08, dt);
        rvx *= Math.pow(0.06, dt);
        rvy *= Math.pow(0.06, dt);
        rvz *= Math.pow(0.06, dt);
      }
      if (t > 0.72) {
        const u = (t - 0.72) / 0.28;
        chunk.position.y -= 0.28 * dt;
        chunk.scale.setScalar(Math.max(0.01, 1 - u * u));
      }
    }
  });
}

const clashSparkGeo = new THREE.BoxGeometry(0.022, 0.022, 0.24);
export function spawnBladeClashSparks(pos, count, spreadBoost) {
  const n = count || 6;
  const boost = spreadBoost || 1.0;
  for (let i = 0; i < n; i++) {
    const col = i % 3 === 0 ? 0xffffff : (i % 3 === 1 ? 0xfde047 : 0xfb923c);
    const mat = new THREE.MeshBasicMaterial({
      color: col, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false
    });
    const mesh = new THREE.Mesh(clashSparkGeo, mat);
    mesh.position.set(
      pos.x + (Math.random() - 0.5) * 0.14,
      pos.y + (Math.random() - 0.5) * 0.14,
      pos.z + (Math.random() - 0.5) * 0.14
    );
    const ang = Math.random() * Math.PI * 2;
    const spd = (3.4 + Math.random() * 5.8) * boost;
    let vx = Math.cos(ang) * spd;
    let vy = (1.6 + Math.random() * 4.4) * boost;
    let vz = Math.sin(ang) * spd;
    mesh.rotation.set(Math.random() * 3, ang, Math.random() * 3);
    scene.add(mesh);
    activeVfx.push({
      mesh, sharedGeo: true, life: 0, maxLife: 0.26 + Math.random() * 0.20,
      update(dt, t) {
        vy -= 15.5 * dt;
        mesh.position.x += vx * dt;
        mesh.position.y += vy * dt;
        mesh.position.z += vz * dt;
        if (mesh.position.y <= 0.03) {
          mesh.position.y = 0.03;
          vy = Math.abs(vy) * 0.45;
          vx *= 0.72; vz *= 0.72;
        }
        mesh.lookAt(mesh.position.x + vx, mesh.position.y + vy, mesh.position.z + vz);
        mesh.scale.set(1 - t * 0.6, 1 - t * 0.6, 1.15 - t * 0.4);
        mat.opacity = 0.98 * (1 - t * t);
      }
    });
  }
}

const boneShardGeo = new THREE.BoxGeometry(0.045, 0.032, 0.14);
export function spawnBoneShards(pos, count) {
  const n = count || 10;
  for (let i = 0; i < n; i++) {
    const col = i % 3 === 0 ? 0xf5f2e6 : (i % 3 === 1 ? 0xd6d1c0 : 0xa8a29e);
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 1.0 });
    const mesh = new THREE.Mesh(boneShardGeo, mat);
    mesh.position.set(
      pos.x + (Math.random() - 0.5) * 0.24,
      pos.y + (Math.random() - 0.5) * 0.28,
      pos.z + (Math.random() - 0.5) * 0.24
    );
    const ang = Math.random() * Math.PI * 2;
    const spd = 2.8 + Math.random() * 4.8;
    let vx = Math.cos(ang) * spd;
    let vy = 2.6 + Math.random() * 4.6;
    let vz = Math.sin(ang) * spd;
    let rx = (Math.random() - 0.5) * 16, ry = (Math.random() - 0.5) * 16, rz = (Math.random() - 0.5) * 16;
    mesh.scale.set(0.7 + Math.random() * 0.7, 0.7 + Math.random() * 0.7, 0.6 + Math.random() * 1.1);
    scene.add(mesh);
    activeVfx.push({
      mesh, sharedGeo: true, life: 0, maxLife: 1.15 + Math.random() * 0.45,
      update(dt, t) {
        vy -= 17.5 * dt;
        mesh.position.x += vx * dt;
        mesh.position.y += vy * dt;
        mesh.position.z += vz * dt;
        mesh.rotation.x += rx * dt;
        mesh.rotation.y += ry * dt;
        mesh.rotation.z += rz * dt;
        if (mesh.position.y <= 0.035) {
          mesh.position.y = 0.035;
          vy = Math.abs(vy) > 1.2 ? Math.abs(vy) * 0.36 : 0;
          vx *= Math.pow(0.08, dt); vz *= Math.pow(0.08, dt);
          rx *= Math.pow(0.08, dt); ry *= Math.pow(0.08, dt); rz *= Math.pow(0.08, dt);
        }
        if (t > 0.72) mat.opacity = Math.max(0, 1 - (t - 0.72) / 0.28);
      }
    });
  }
}

const groundDecalGeo = new THREE.CircleGeometry(0.52, 16);
groundDecalGeo.rotateX(-Math.PI / 2);
export function spawnGroundDecal(pos, isBone) {
  const col = isBone ? 0x261d2e : 0x5c0916;
  const mat = new THREE.MeshBasicMaterial({
    color: col, transparent: true, opacity: isBone ? 0.52 : 0.68, depthWrite: false
  });
  const mesh = new THREE.Mesh(groundDecalGeo, mat);
  mesh.position.set(pos.x, 0.022, pos.z);
  mesh.rotation.y = Math.random() * Math.PI * 2;
  const maxScale = (isBone ? 1.15 : 1.05) + Math.random() * 0.45;
  mesh.scale.set(0.2, 1, 0.2);
  scene.add(mesh);
  activeVfx.push({
    mesh, sharedGeo: true, life: 0, maxLife: 6.5,
    update(dt, t) {
      const grow = Math.min(1, t * 14);
      const s = 0.2 + (maxScale - 0.2) * (1 - Math.pow(1 - grow, 3));
      mesh.scale.set(s, 1, s * 0.88);
      if (t > 0.65) {
        mat.opacity = (isBone ? 0.52 : 0.68) * Math.max(0, 1 - (t - 0.65) / 0.35);
      }
    }
  });
}

export function bisectEnemyTorso(e, fwdX, fwdZ, rightX, rightZ) {
  if (!e || !e.limbs || !e.limbs.torso || !e.limbs.torso.visible) return;
  const origTorso = e.limbs.torso;
  e.group.updateMatrixWorld(true);
  origTorso.getWorldPosition(_sevPos);
  origTorso.getWorldQuaternion(_sevQuat);
  origTorso.visible = false;

  if (e.eyeTrails) {
    for (let ti = 0; ti < e.eyeTrails.length; ti++) {
      e.eyeTrails[ti].trail.mesh.visible = false;
      e.eyeTrails[ti].trail.inited = false;
    }
  }

  // Clone the entire upper half (ribcage/armor + skull + remaining left arm) to slide diagonally off the waist!
  const upperHalf = origTorso.clone(true);
  upperHalf.visible = true;
  const toRemove = [];
  upperHalf.traverse((n) => { if (n.isSprite) toRemove.push(n); });
  toRemove.forEach((n) => { if (n.parent) n.parent.remove(n); });
  upperHalf.position.copy(_sevPos);
  upperHalf.quaternion.copy(_sevQuat);
  scene.add(upperHalf);

  // Diagonal slide vector along the 45-degree Kesa-giri cut plane, then launch tumbling!
  let slideVx = (fwdX * 2.2 - rightX * 3.8);
  let slideVy = 3.4;
  let slideVz = (fwdZ * 2.2 - rightZ * 3.8);
  let rvx = 5.5, rvy = -4.2, rvz = -9.5;
  let bounced = false;

  spawnCrimsonSpray(_sevPos, -rightX * 0.8 + fwdX * 0.5, -rightZ * 0.8 + fwdZ * 0.5, 16);
  spawnBladeClashSparks(_sevPos, 14, 1.35);
  spawnBoneShards(_sevPos, 14);
  spawnGroundDecal(e.group.position, true);

  activeVfx.push({
    mesh: upperHalf, sharedGeo: true, sharedMat: true, life: 0, maxLife: 3.0,
    update(dt, t) {
      if (t < 0.07) {
        // Iconic anime diagonal slide along the 45° cut line right before tumbling!
        upperHalf.position.x += (-rightX * 1.4 + fwdX * 0.8) * dt;
        upperHalf.position.y -= 0.45 * dt;
        upperHalf.position.z += (-rightZ * 1.4 + fwdZ * 0.8) * dt;
        upperHalf.rotation.z -= 1.8 * dt;
      } else {
        slideVy -= 18.0 * dt;
        upperHalf.position.x += slideVx * dt;
        upperHalf.position.y += slideVy * dt;
        upperHalf.position.z += slideVz * dt;
        upperHalf.rotation.x += rvx * dt;
        upperHalf.rotation.y += rvy * dt;
        upperHalf.rotation.z += rvz * dt;
        if (upperHalf.position.y <= 0.22) {
          upperHalf.position.y = 0.22;
          if (!bounced && Math.abs(slideVy) > 2.0) {
            bounced = true;
            spawnDustPuff(upperHalf.position, 0xd4d4d8);
          }
          slideVy = Math.abs(slideVy) > 1.2 ? -slideVy * 0.36 : 0;
          slideVx *= Math.pow(0.06, dt);
          slideVz *= Math.pow(0.06, dt);
          rvx *= Math.pow(0.05, dt);
          rvy *= Math.pow(0.05, dt);
          rvz *= Math.pow(0.05, dt);
        }
      }
      if (t > 0.72) {
        const u = (t - 0.72) / 0.28;
        upperHalf.position.y -= 0.32 * dt;
        upperHalf.scale.setScalar(Math.max(0.01, 1 - u * u));
      }
    }
  });
}

export function dealAreaDamage(origin, range, forwardDir, minDot, dmgMin, dmgMax, knockForce) {
  let hitCount = 0;
  const isHeavy = knockForce >= 6.0 || player.comboStep === 5 || player.castTimer > 0;
  enemies.forEach((e) => {
    if (e.dead) return;
    const dx = e.group.position.x - origin.x;
    const dz = e.group.position.z - origin.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range + e.radius) return;
    if (forwardDir && dist > 0.25) {
      const dot = (dx / dist) * forwardDir.x + (dz / dist) * forwardDir.z;
      if (dot < minDot) return;
    }
    const dmg = Math.round(dmgMin + Math.random() * (dmgMax - dmgMin));
    e.hp = Math.max(0, e.hp - dmg);
    e.hitFlash = 1.0;
    e.staggerTimer = isHeavy ? 0.44 : 0.28;
    const isBoss = e.type === 'deathknight';
    e.shakeAmp = (isHeavy ? 0.22 : 0.14) * (isBoss ? 0.85 : 1.0);
    e.shakePhase = Math.random() * 12;
    e.hitSquash = isHeavy ? 1.0 : 0.72;
    e.hitTilt = (isHeavy ? 0.48 : 0.30) * (isBoss ? 0.72 : 1.0);
    e.hitVy = (isHeavy ? 4.4 : 2.8) * (isBoss ? 0.55 : 1.0);

    const invD = dist > 0.001 ? 1 / dist : 1;
    const kMult = isBoss ? 1.08 : 1.48;
    e.vx += dx * invD * knockForce * kMult;
    e.vz += dz * invD * knockForce * kMult;
    // Face toward the impact briefly so recoil tilt bends backward away from the player
    e.group.rotation.y = Math.atan2(-dx, -dz);
    hitCount++;

    spawnImpactBurst(e.group.position, isHeavy ? 0xff4d5a : 0xfef08a, isHeavy ? 8 : 5);
    if (isHeavy) spawnDustPuff(e.group.position, 0xe4e4e7);

    spawnFloatingText(
      new THREE.Vector3(e.group.position.x, e.group.position.y + 1.25, e.group.position.z),
      '-' + dmg,
      dmg >= dmgMax - 4 ? '#fbbf24' : '#ffffff',
      dmg >= dmgMax - 4 ? 21 : 17
    );

    const lowHpExecute = !counterSeq.active && !grabState.active && (
      e.hp <= 0 || (isHeavy && e.hp <= e.maxHp * 0.26)
    );
    if (lowHpExecute && (isBoss || isHeavy || Math.random() < 0.58)) {
      // Seamless Combat Finish Kill! Lock player onto target and launch full Slow-Mo Semi-Side-View Execution!
      e.hp = Math.max(1, e.hp);
      player.yaw = Math.atan2(dx, dz);
      startCounterSequence(e, true);
    } else if (e.hp <= 0) {
      const dirX = dx * invD, dirZ = dz * invD;
      if (isHeavy) {
        severEnemyLimb(e, 'head', dirX * 6.5, 7.2, dirZ * 6.5);
        severEnemyLimb(e, Math.random() < 0.5 ? 'armL' : 'armR', -dirZ * 5.2 + dirX * 3.0, 5.4, dirX * 5.2 + dirZ * 3.0);
      }
      spawnGroundDecal(e.group.position, e.type !== 'zombie');
      if (e.type !== 'zombie') spawnBoneShards(new THREE.Vector3(e.group.position.x, 0.9, e.group.position.z), 10);
      e.dead = true;
      e.respawnTimer = 6.0;
      e.group.visible = false;
      e.barEl.style.display = 'none';
      appState.kos++;
      koCountEl.textContent = 'KO ' + appState.kos;
      spawnDustPuff(e.group.position, 0xfde047);
      spawnDustPuff(e.group.position, 0xff2a44);
    }
  });
  if (hitCount > 0) {
    SFX.hit(isHeavy);
    combatState.hitstopTimer = Math.max(combatState.hitstopTimer, isHeavy ? 0.072 : 0.042);
    addCameraPunch(isHeavy ? 0.19 : 0.095);
  }
}

// Minimalist 3D Target Lock-On Reticle (Ground Ring + Floating Diamond Marker)
export const lockReticleGrp = new THREE.Group();
export const lockRing = new THREE.Mesh(
  new THREE.RingGeometry(0.62, 0.70, 24),
  new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
);
lockRing.rotation.x = -Math.PI / 2;
lockRing.position.y = 0.03;
lockReticleGrp.add(lockRing);

export const lockDiamond = new THREE.Mesh(
  new THREE.OctahedronGeometry(0.11, 0),
  new THREE.MeshBasicMaterial({ color: 0xfef08a, wireframe: true })
);
lockDiamond.position.y = 1.55;
lockReticleGrp.add(lockDiamond);
lockReticleGrp.visible = false;
scene.add(lockReticleGrp);

export const rushState = {
  active: false,
  phase: 'shoot', // 'shoot' | 'latch' | 'zip'
  timer: 0,
  cooldown: 0,
  isAir: false,
  phaseDur: 0.13,
  hookPos: new THREE.Vector3(),
  startPos: new THREE.Vector3(),
  targetPos: new THREE.Vector3()
};

// Scene-Space 3D Flying Chain Hook & 18 Articulated Steel Links + Glowing Energy Thread!
export const chainHookVfx = (() => {
  const grp = new THREE.Group();
  grp.visible = false;

  const steelMat = makeAnimeMat('#3f3f46');
  const tipMat = makeAnimeMat('#e2e8f0');
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xff2ea6, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });

  // 3-prong flying grappling hook head
  const head = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.032, 0.20, 8), steelMat);
  body.rotation.x = Math.PI / 2;
  head.add(body);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.22, 4), tipMat);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.18;
  head.add(tip);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const p = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.19, 4), tipMat);
    p.position.set(Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0.02);
    p.rotation.z = a - Math.PI / 2;
    p.rotation.x = -0.95;
    head.add(p);
  }
  const headGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), glowMat);
  headGlow.position.z = 0.04;
  head.add(headGlow);
  grp.add(head);

  // 18 articulated alternating steel chain links
  const linkGeo = new THREE.TorusGeometry(0.038, 0.011, 6, 10);
  const links = [];
  for (let i = 0; i < 18; i++) {
    const m = new THREE.Mesh(linkGeo, steelMat);
    grp.add(m);
    links.push(m);
  }

  // Glowing magenta-crimson tension beam along chain centerline
  const beamGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.0, 6);
  beamGeo.rotateX(Math.PI / 2);
  const beam = new THREE.Mesh(beamGeo, glowMat);
  grp.add(beam);

  scene.add(grp);
  return { grp, head, links, beam, tmpA: new THREE.Vector3(), tmpB: new THREE.Vector3(), tmpDir: new THREE.Vector3() };
})();

export function getLeftHandWorldPos(out) {
  if (charRefs.rig && charRefs.rig.Rig_Hand_L) {
    playerContainer.updateMatrixWorld(true);
    charRefs.rig.Rig_Hand_L.getWorldPosition(out);
    return out;
  }
  const fwdX = Math.sin(player.yaw), fwdZ = Math.cos(player.yaw);
  const rgtX = Math.cos(player.yaw), rgtZ = -Math.sin(player.yaw);
  return out.set(player.pos.x + rgtX * 0.28 + fwdX * 0.32, player.pos.y + 0.92, player.pos.z + rgtZ * 0.28 + fwdZ * 0.32);
}

export function updateChainHookVfx(show, startP, endP, whipSag) {
  chainHookVfx.grp.visible = show;
  if (!show) return;
  const dist = startP.distanceTo(endP);
  if (dist < 0.08) { chainHookVfx.grp.visible = false; return; }

  chainHookVfx.head.position.copy(endP);
  chainHookVfx.head.lookAt(endP.x + (endP.x - startP.x), endP.y + (endP.y - startP.y), endP.z + (endP.z - startP.z));

  // Glowing tension beam
  chainHookVfx.beam.position.copy(startP).lerp(endP, 0.5);
  chainHookVfx.beam.scale.set(1, 1, dist);
  chainHookVfx.beam.lookAt(endP);

  // Position & orient articulated alternating chain links along subtle whip arc
  const n = chainHookVfx.links.length;
  const visibleLinks = Math.max(3, Math.min(n, Math.floor(dist * 3.8)));
  for (let i = 0; i < n; i++) {
    const m = chainHookVfx.links[i];
    if (i >= visibleLinks) { m.visible = false; continue; }
    m.visible = true;
    const t = (i + 0.5) / visibleLinks;
    m.position.copy(startP).lerp(endP, t);
    const arc = Math.sin(t * Math.PI) * whipSag;
    m.position.y -= arc;
    m.lookAt(endP);
    if (i % 2 === 1) m.rotateZ(Math.PI * 0.5);
  }
}
export const grabState = {
  active: false,
  mode: 'zombie_grab', // 'zombie_grab' | 'sword_clash'
  enemy: null,
  progress: 0,
  timer: 0,
  maxTime: 2.85,
  cooldown: 0,
  pushPulse: 0,
  sparkTimer: 0,
  originX: 0,
  originZ: 0
};

export function applyPlayerDamage(attacker, dmg, kbForce, customLabel) {
  player.invulnTimer = 0.78;
  player.combatMoodTimer = 2.2;
  player.hurtTimer = 0.28;
  player.hurtFlash = 1.0;
  player.hurtShake = 0.14;
  player.hurtShakePhase = Math.random() * 10;
  player.attackTimer = 0;
  rushState.active = false;
  const dxP = player.pos.x - attacker.group.position.x;
  const dzP = player.pos.z - attacker.group.position.z;
  const distP = Math.hypot(dxP, dzP);
  const pInv = distP > 0.001 ? 1 / distP : 1;
  player.velX = dxP * pInv * kbForce;
  player.velZ = dzP * pInv * kbForce;
  player.squashY = 0.86;
  player.squashVel = -1.5;

  appState.hp = Math.max(10, appState.hp - dmg);
  hpFillEl.style.width = (appState.hp / appState.maxHp * 100) + '%';
  combatState.hitstopTimer = Math.max(combatState.hitstopTimer, 0.065);
  addCameraPunch(attacker.type === 'deathknight' ? 0.20 : 0.15);
  SFX.hurt();
  spawnImpactBurst(player.pos, 0xff4d5a, 7);
  spawnFloatingText(
    new THREE.Vector3(player.pos.x, player.pos.y + 1.58, player.pos.z),
    customLabel || ('-' + dmg),
    '#fb7185',
    18
  );
}

export function startSwordClash(e) {
  if (grabState.active || counterSeq.active || grabState.cooldown > 0 || e.dead) return;
  grabState.active = true;
  grabState.mode = 'sword_clash';
  grabState.enemy = e;
  grabState.progress = 0.42;
  grabState.timer = 3.10;
  grabState.maxTime = 3.10;
  grabState.pushPulse = 0;
  grabState.sparkTimer = 0;
  grabState.originX = player.pos.x;
  grabState.originZ = player.pos.z;
  player.attackTimer = 0;
  player.dashTimer = 0;
  rushState.active = false;
  player.velX = 0;
  player.velZ = 0;
  player.combatMoodTimer = 3.5;
  combatState.lockedEnemy = e;

  const dx = e.group.position.x - player.pos.x;
  const dz = e.group.position.z - player.pos.z;
  const ang = Math.atan2(dx, dz);
  player.yaw = ang;
  e.group.rotation.y = ang + Math.PI;
  e.attackAnimTimer = 0;
  e.eyeStreakTimer = 0.34;
  e.eyeStreakDir = 1;

  if (grabHudEl) {
    grabHudEl.classList.remove('hidden');
    grabFillEl.style.width = '42%';
    grabTimeFillEl.style.width = '100%';
  }
  const midPos = new THREE.Vector3(
    player.pos.x + Math.sin(ang) * 0.48,
    1.02,
    player.pos.z + Math.cos(ang) * 0.48
  );
  spawnBladeClashSparks(midPos, 14, 1.3);
  addCameraPunch(0.14);
  SFX.clash(true);
}

export function startZombieGrab(e) {
  if (grabState.active || counterSeq.active || grabState.cooldown > 0 || e.dead) return;
  grabState.active = true;
  grabState.mode = 'zombie_grab';
  grabState.enemy = e;
  grabState.progress = 0.22;
  grabState.maxTime = 2.85;
  grabState.timer = grabState.maxTime;
  grabState.pushPulse = 0;
  player.attackTimer = 0;
  player.dashTimer = 0;
  rushState.active = false;
  player.velX = 0;
  player.velZ = 0;
  player.combatMoodTimer = 3.0;
  combatState.lockedEnemy = e;

  // Face each other closely for dramatic neck-bite struggle
  const dx = e.group.position.x - player.pos.x;
  const dz = e.group.position.z - player.pos.z;
  const ang = Math.atan2(dx, dz);
  player.yaw = ang;
  e.group.rotation.y = ang + Math.PI;
  e.attackAnimTimer = 0;
  e.eyeStreakTimer = 0.30;
  e.eyeStreakDir = 1;

  if (grabHudEl) {
    grabHudEl.classList.remove('hidden');
    grabFillEl.style.width = '22%';
    grabTimeFillEl.style.width = '100%';
  }
  addCameraPunch(0.14);
  SFX.hurt();
  // Pure slider-only QTE (no guide toast)
}

export function endGrabUI() {
  grabState.active = false;
  grabState.enemy = null;
  grabState.cooldown = 2.2;
  if (grabHudEl) grabHudEl.classList.add('hidden');
}

export const counterSeq = {
  active: false,
  type: 'arm_spin_head', // 'arm_spin_head' | 'leg_sweep_stab'
  enemy: null,
  timer: 0,
  dur: 1.08,
  hit1Done: false,
  hit2Done: false,
  originX: 0,
  originZ: 0,
  yaw: 0
};

export function spawnCounterSlashAt(pos, yaw, heightY, colorHex, tiltX, radius) {
  const r = radius || 1.58;
  const center = new THREE.Vector3(pos.x, heightY, pos.z);
  const rotY = yaw + Math.PI / 2;
  const rotX = tiltX !== undefined ? tiltX : Math.PI / 2;
  const mainCol = colorHex || 0xff2ea6;
  const edgeCol = mainCol === 0xfbbf24 || mainCol === 0xfde047 ? 0xff1e56 : 0xbe185d;
  spawnStylizedSlashMesh(center, rotY, rotX, r * 0.34, r * 1.12, mainCol, edgeCol, 0.36, 4.6, false, 10);
  spawnStylizedSlashMesh(center, rotY, rotX - 0.08, r * 0.26, r * 1.24, 0xff2ea6, edgeCol, 0.34, 3.6, false, 0);
}

export function spawnGroundPlungeVfx(pos) {
  // Vertical piercing crimson-gold light lance + ground shockwave ring!
  const lanceGeo = new THREE.CylinderGeometry(0.06, 0.22, 2.2, 10, 1, true);
  const lanceMat = new THREE.MeshBasicMaterial({
    color: 0xff2a44, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const lance = new THREE.Mesh(lanceGeo, lanceMat);
  lance.position.set(pos.x, 1.1, pos.z);
  scene.add(lance);
  activeVfx.push({
    mesh: lance, life: 0, maxLife: 0.30,
    update(dt, t) {
      lance.scale.set(1 - t * 0.65, 1 + t * 0.2, 1 - t * 0.65);
      lanceMat.opacity = 0.92 * (1 - t);
    }
  });
  const ringGeo = new THREE.RingGeometry(0.18, 0.45, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pos.x, 0.06, pos.z);
  scene.add(ring);
  activeVfx.push({
    mesh: ring, life: 0, maxLife: 0.34,
    update(dt, t) {
      ring.scale.setScalar(1 + t * 3.8);
      ringMat.opacity = 0.95 * (1 - t);
    }
  });
}

export function startCounterSequence(e, forceFatal) {
  const isSkeletonLike = e.type === 'skeleton' || e.type === 'deathknight';
  const isBossAliveAfter = e.type === 'deathknight' && !forceFatal && e.hp > e.maxHp * 0.35;
  const variant = isBossAliveAfter
    ? 'boss_parry_break'
    : (isSkeletonLike
      ? 'clash_sever_bisect'
      : (Math.random() < 0.5 ? 'arm_spin_head' : 'leg_sweep_stab'));
  counterSeq.active = true;
  counterSeq.type = variant;
  counterSeq.isFatal = !isBossAliveAfter;
  counterSeq.enemy = e;
  counterSeq.dur = variant === 'boss_parry_break'
    ? 1.04
    : (variant === 'clash_sever_bisect' ? 1.24 : (variant === 'arm_spin_head' ? 1.14 : 1.24));
  counterSeq.timer = counterSeq.dur;
  counterSeq.hit1Done = false;
  counterSeq.hit2Done = false;
  counterSeq.originX = player.pos.x;
  counterSeq.originZ = player.pos.z;
  counterSeq.yaw = player.yaw;

  player.invulnTimer = counterSeq.dur + 0.55;
  player.combatMoodTimer = 3.2;
  player.attackTimer = 0;
  player.velX = 0;
  player.velZ = 0;
  e.staggerTimer = counterSeq.dur + 0.5;
  e.attackCooldown = 2.2;
  e.vx = 0; e.vz = 0;
  if (grabState.active) endGrabUI();
}

export function mashGrabEscape() {
  if (!grabState.active || !grabState.enemy) return;
  const e = grabState.enemy;
  const isClash = grabState.mode === 'sword_clash';
  grabState.progress = Math.min(1.0, grabState.progress + (isClash ? 0.17 : 0.19));
  grabState.pushPulse = 1.0;
  e.shakeAmp = Math.max(e.shakeAmp, isClash ? 0.08 : 0.09);
  e.shakePhase = Math.random() * 10;
  addCameraPunch(isClash ? 0.052 : 0.055);
  if (isClash) {
    const midX = (player.pos.x + e.group.position.x) * 0.5;
    const midZ = (player.pos.z + e.group.position.z) * 0.5;
    spawnBladeClashSparks(new THREE.Vector3(midX, 1.04, midZ), 8, 1.15);
    SFX.clash(false);
  } else {
    SFX.step();
  }
  if (grabFillEl) grabFillEl.style.width = Math.round(grabState.progress * 100) + '%';

  if (grabState.progress >= 1.0) {
    startCounterSequence(e);
  }
}

export function failGrabBite() {
  if (!grabState.active || !grabState.enemy) return;
  const e = grabState.enemy;
  const isClash = grabState.mode === 'sword_clash';
  e.attackCooldown = 2.2;
  e.eyeStreakTimer = 0.28;
  if (isClash) SFX.clash(true);
  applyPlayerDamage(e, isClash ? 15 : 18, isClash ? 10.2 : 8.8);
  player.invulnTimer = 1.15;
  endGrabUI();
}

if (grabHudEl) {
  grabHudEl.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    SFX.unlock();
    mashGrabEscape();
  });
}

export function findNearestEnemy(maxRange) {
  let best = null;
  let bestDist = maxRange || 14.5;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.dead) continue;
    const d = Math.hypot(e.group.position.x - player.pos.x, e.group.position.z - player.pos.z);
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }
  return best;
}

// Authentic 6-Form Classical Kenjutsu Kata Sequence (Happo-giri + 5 Kamae Transitions)
export const KENJUTSU_KATA = [
  { label: '1/6 KESA-GIRI',  dur: 0.44, lunge: 0.38, range: 2.60, minDot: -0.25, dmg: 18, knock: 4.4 },
  { label: '2/6 GYAKU-KESA', dur: 0.44, lunge: 0.34, range: 2.60, minDot: -0.25, dmg: 20, knock: 4.6 },
  { label: '3/6 YOKO-GIRI',  dur: 0.50, lunge: 0.42, range: 2.85, minDot: -0.95, dmg: 24, knock: 6.0 },
  { label: '4/6 TSUKI',      dur: 0.40, lunge: 0.68, range: 3.05, minDot:  0.30, dmg: 26, knock: 6.4 },
  { label: '5/6 KIRI-AGE',   dur: 0.44, lunge: 0.36, range: 2.60, minDot: -0.10, dmg: 24, knock: 5.2 },
  { label: '6/6 MAKKO-GIRI', dur: 0.56, lunge: 0.52, range: 2.90, minDot: -0.20, dmg: 38, knock: 9.2 }
];

export function executeSwordSlash() {
  player.isAirAttack = false;
  player.comboStep = player.comboWindow > 0 ? (player.comboStep + 1) % KENJUTSU_KATA.length : 0;
  const move = KENJUTSU_KATA[player.comboStep];
  player.attackDuration = move.dur;
  player.attackTimer = move.dur;
  player.comboWindow = 1.15;
  player.combatMoodTimer = 2.4;
  player.squashY = player.comboStep === 5 ? 1.05 : 0.94;
  player.squashVel = player.comboStep === 5 ? 0.5 : -0.45;

  if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
    const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
    const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
    player.yaw = Math.atan2(dx, dz);
  }

  const fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  player.pos.x += fwd.x * move.lunge;
  player.pos.z += fwd.z * move.lunge;
  resolveObstacles(player.pos, 0.36);

  if (kataReadoutEl) {
    kataReadoutEl.textContent = move.label;
    kataReadoutEl.style.opacity = '1';
  }

  SFX.slash(player.comboStep % 3);
  spawnSlashArc(player.pos, player.yaw, player.comboStep);
  if (player.comboStep === 3 || player.comboStep === 5) {
    spawnRunDust(player.pos, player.yaw, player.comboStep === 5 ? 4 : 2);
  }
  dealAreaDamage(player.pos, move.range, fwd, move.minDot, move.dmg, move.dmg + 8, move.knock);
}

export function executeLauncherSlash() {
  SFX.unlock();
  if (grabState.active || counterSeq.active || rushState.active) return;
  if (!combatState.lockedEnemy || combatState.lockedEnemy.dead) {
    const near = findNearestEnemy(5.5);
    if (near) combatState.lockedEnemy = near;
  }
  if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
    const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
    const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
    player.yaw = Math.atan2(dx, dz);
  }
  // Rising Dragon Uppercut Launcher (soaring Kiri-age animation + gold-magenta arc!)
  player.isAirAttack = false;
  player.comboStep = 4;
  player.attackDuration = 0.44;
  player.attackTimer = 0.44;
  player.comboWindow = 1.4;
  player.combatMoodTimer = 2.8;
  player.squashY = 1.07;
  player.squashVel = 0.65;
  swordTrail.hasLast = false;

  const fwdX = Math.sin(player.yaw);
  const fwdZ = Math.cos(player.yaw);
  SFX.slash(4);
  spawnRunDust(player.pos, player.yaw, 4);
  spawnStylizedSlashMesh(
    new THREE.Vector3(player.pos.x + fwdX * 0.55, player.pos.y + 1.05, player.pos.z + fwdZ * 0.55),
    player.yaw + Math.PI / 2, 0.08, 0.52, 1.92, 0xfbbf24, 0xff1e56, 0.34, -5.2, true, 12
  );

  let launchedCount = 0;
  enemies.forEach((e) => {
    if (e.dead) return;
    const dx = e.group.position.x - player.pos.x;
    const dz = e.group.position.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 3.25) return;
    const dot = d > 0.001 ? (dx / d) * fwdX + (dz / d) * fwdZ : 1;
    if (dot < -0.15) return;

    // Launch enemy to an ideal mid-air juggle height (~1.6m-2.0m) without bouncing too high!
    e.hp = Math.max(1, e.hp - 22);
    e.airY = Math.max(e.airY, 0.10);
    e.airVy = e.type === 'deathknight' ? 5.6 : 6.2;
    e.airFloatTimer = 0.85;
    e.slamPending = false;
    e.hitFlash = 1.0;
    e.shakeAmp = 0.22;
    e.staggerTimer = 1.85;
    e.vx = fwdX * 2.2;
    e.vz = fwdZ * 2.2;
    combatState.lockedEnemy = e;
    launchedCount++;
    spawnImpactBurst(new THREE.Vector3(e.group.position.x, e.airY + 0.9, e.group.position.z), 0xfbbf24, 12);
    spawnDustPuff(e.group.position, 0xe4e4e7);
  });
  if (launchedCount > 0) {
    SFX.hit(true);
    combatState.hitstopTimer = 0.062;
    addCameraPunch(0.18);
  }
}

export function executeAirComboSlash() {
  const step = player.airComboStep % 4;
  player.airComboStep = (player.airComboStep + 1) % 4;
  const isSlam = step === 3;
  player.isAirAttack = true;
  player.airAnimStep = step;
  player.comboStep = step === 0 ? 0 : (step === 1 ? 1 : (step === 2 ? 2 : 5));
  player.attackDuration = isSlam ? 0.48 : (step === 2 ? 0.42 : 0.35);
  player.attackTimer = player.attackDuration;
  player.comboWindow = 1.25;
  player.combatMoodTimer = 2.8;
  swordTrail.hasLast = false;

  if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
    const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
    const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
    player.yaw = Math.atan2(dx, dz);
  }
  const fwdX = Math.sin(player.yaw);
  const fwdZ = Math.cos(player.yaw);

  // Dedicated Anime Aerial Slash VFX for each of the 4 Air Combo forms
  const airSlashOrigin = new THREE.Vector3(player.pos.x + fwdX * 0.55, player.pos.y + 1.02, player.pos.z + fwdZ * 0.55);
  if (step === 0) {
    // 1/4 Aerial Cross-Reap: slanted diagonal crimson-magenta crescent
    spawnStylizedSlashMesh(airSlashOrigin, player.yaw, -0.58, 0.24, 1.72, 0xff2ea6, 0x9d174d, 0.26, 4.6, false, 8);
  } else if (step === 1) {
    // 2/4 Inverted Sky-Crescent: reverse-diagonal soaring rose-gold crescent
    spawnStylizedSlashMesh(airSlashOrigin, player.yaw, 0.62, -0.20, 1.78, 0xf472b6, 0xfbbf24, 0.28, -4.8, true, 9);
  } else if (step === 2) {
    // 3/4 Aerial Hurricane 360°: wide full-circle glowing halo sweep
    spawnStylizedSlashMesh(new THREE.Vector3(player.pos.x, player.pos.y + 0.96, player.pos.z), player.yaw, 0.16, 0.08, 2.08, 0xff2ea6, 0xfbbf24, 0.32, 6.2, false, 12);
  } else {
    // 4/4 Sky-Splitter Helm-Breaker: towering vertical meteor cleave
    spawnStylizedSlashMesh(airSlashOrigin, player.yaw + Math.PI / 2, 0.04, 0.52, 2.05, 0xfbbf24, 0xff1e56, 0.34, 5.4, false, 12);
  }

  if (isSlam) {
    player.vy = -12.8;
    player.airHangTimer = 0;
    SFX.slash(5);
  } else {
    // Brief realistic momentum check; landing hits slows descent slightly without hovering forever
    player.vy = Math.max(player.vy, -0.35);
    player.airHangTimer = Math.max(player.airHangTimer, 0.22);
    SFX.slash(step % 3);
  }

  let hitAny = false;
  let hitAirborne = false;
  enemies.forEach((e) => {
    if (e.dead) return;
    const dx = e.group.position.x - player.pos.x;
    const dz = e.group.position.z - player.pos.z;
    const dy = Math.abs((e.airY || 0) - player.pos.y);
    const d = Math.hypot(dx, dz);
    if (d > 3.35 || dy > 2.4) return;

    const wasAirborne = (e.airY || 0) > 0.28 || (e.airFloatTimer || 0) > 0;
    const dmg = isSlam ? 42 : (step === 2 ? 28 : 22);
    e.hp = Math.max(isSlam && wasAirborne ? 1 : 0, e.hp - dmg);
    e.hitFlash = 1.0;
    e.shakeAmp = isSlam ? 0.28 : 0.18;
    e.staggerTimer = wasAirborne ? 1.15 : 0.36;
    hitAny = true;

    const hitPos = new THREE.Vector3(e.group.position.x, (e.airY || 0) + 0.95, e.group.position.z);
    spawnImpactBurst(hitPos, isSlam ? 0xff1e56 : 0xff2ea6, isSlam ? 14 : 9);

    if (wasAirborne) {
      hitAirborne = true;
      if (isSlam) {
        // Helm-Breaker Slam: smash airborne monster straight down into the graveyard floor!
        e.airVy = -19.5;
        e.airFloatTimer = 0;
        e.slamPending = true;
        e.vx = fwdX * 3.5;
        e.vz = fwdZ * 3.5;
      } else {
        // Realistic weighted air-juggle ONLY for enemies already launched into the air!
        e.airY = Math.min(2.35, Math.max(e.airY, player.pos.y + 0.02));
        e.airVy = step === 2 ? 0.65 : 0.35;
        e.airFloatTimer = 0.52;
        e.vx = fwdX * 1.05;
        e.vz = fwdZ * 1.05;
        if (e.hp <= 0) {
          severEnemyLimb(e, 'head', fwdX * 6.8, 6.2, fwdZ * 6.8);
          e.dead = true;
          e.respawnTimer = 6.0;
          e.group.visible = false;
          e.barEl.style.display = 'none';
          appState.kos++;
          koCountEl.textContent = 'KO ' + appState.kos;
          spawnDustPuff(hitPos, 0xff2ea6);
        }
      }
    } else {
      // Grounded enemy hit by a normal jump-attack: stays firmly on the ground with recoil knockback!
      e.hitSquash = isSlam ? 0.95 : 0.65;
      e.hitTilt = isSlam ? 0.45 : 0.28;
      e.vx = fwdX * (isSlam ? 5.2 : 3.2);
      e.vz = fwdZ * (isSlam ? 5.2 : 3.2);
      if (e.hp <= 0) {
        spawnGroundDecal(e.group.position, e.type !== 'zombie');
        if (e.type !== 'zombie') spawnBoneShards(new THREE.Vector3(e.group.position.x, 0.7, e.group.position.z), 10);
        severEnemyLimb(e, 'head', fwdX * 5.8, 5.5, fwdZ * 5.8);
        e.dead = true;
        e.respawnTimer = 6.0;
        e.group.visible = false;
        e.barEl.style.display = 'none';
        appState.kos++;
        koCountEl.textContent = 'KO ' + appState.kos;
        spawnDustPuff(hitPos, 0xff2ea6);
      }
    }
  });
  if (hitAny) {
    if (!isSlam && hitAirborne) {
      // Reward connected AIR-COMBO hits on airborne monsters with brief hang check (not when jump-hitting grounded enemies!)
      player.vy = Math.min(0.45, Math.max(player.vy, step === 2 ? 0.35 : 0.10));
      player.airHangTimer = 0.48;
    }
    SFX.hit(isSlam);
    combatState.hitstopTimer = isSlam ? 0.072 : 0.045;
    addCameraPunch(isSlam ? 0.20 : 0.11);
  }
}

export function triggerAttack() {
  SFX.unlock();
  if (grabState.active) { mashGrabEscape(); return; }
  if (player.attackTimer > 0.08 || rushState.active) return;

  // If player is ALREADY airborne, unleash 3-Hit Air Combo directly!
  if (!player.grounded && player.pos.y > 0.38) {
    executeAirComboSlash();
    return;
  }

  // Clear stale lock if enemy died or wandered too far
  if (combatState.lockedEnemy && (combatState.lockedEnemy.dead || Math.hypot(combatState.lockedEnemy.group.position.x - player.pos.x, combatState.lockedEnemy.group.position.z - player.pos.z) > 18)) {
    combatState.lockedEnemy = null;
  }

  // STEP 1: No target locked -> Lock onto nearest enemy within 14.5m!
  if (!combatState.lockedEnemy) {
    const target = findNearestEnemy(14.5);
    if (target) {
      combatState.lockedEnemy = target;
      const dx = target.group.position.x - player.pos.x;
      const dz = target.group.position.z - player.pos.z;
      player.yaw = Math.atan2(dx, dz);
      player.combatMoodTimer = 2.2;
      SFX.lock();
      return;
    }
    // No enemy nearby -> allow normal free sword swing
    executeSwordSlash();
    return;
  }

  // STEP 2: Target already locked -> Rush-Dash straight in & strike!
  const dx = combatState.lockedEnemy.group.position.x - player.pos.x;
  const dz = combatState.lockedEnemy.group.position.z - player.pos.z;
  const dist = Math.hypot(dx, dz);
  const strikeDist = combatState.lockedEnemy.radius + 1.35;

  player.yaw = Math.atan2(dx, dz);
  player.combatMoodTimer = 2.2;

  const isTargetAirborne = (combatState.lockedEnemy.airY || 0) > 0.45;
  if (isTargetAirborne) {
    // AERIAL CHAIN HOOK PURSUIT! Shoots hook diagonally upward to latch onto floating monster & zip up for Air Combo!
    rushState.active = true;
    rushState.isAir = true;
    rushState.phase = 'shoot';
    rushState.phaseDur = Math.max(0.08, Math.min(0.14, dist * 0.014));
    rushState.timer = rushState.phaseDur;
    getLeftHandWorldPos(rushState.startPos);
    rushState.hookPos.copy(rushState.startPos);
    rushState.targetPos.set(combatState.lockedEnemy.group.position.x, combatState.lockedEnemy.airY + 0.95, combatState.lockedEnemy.group.position.z);
    SFX.chainThrow();
    spawnRunDust(player.pos, player.yaw, 2);
  } else if (dist > strikeDist && rushState.cooldown <= 0) {
    rushState.active = true;
    rushState.isAir = false;
    rushState.cooldown = 4.0;
    rushState.phase = 'shoot';
    rushState.phaseDur = Math.max(0.09, Math.min(0.16, dist * 0.015));
    rushState.timer = rushState.phaseDur;
    getLeftHandWorldPos(rushState.startPos);
    rushState.hookPos.copy(rushState.startPos);
    rushState.targetPos.set(combatState.lockedEnemy.group.position.x, 0.96, combatState.lockedEnemy.group.position.z);
    SFX.chainThrow();
    spawnRunDust(player.pos, player.yaw, 2);
  } else if (dist > strikeDist) {
    // Hook on cooldown: short forward anime step-dash closing a bit of distance toward target!
    rushState.active = true;
    rushState.isAir = false;
    rushState.phase = 'step_dash';
    rushState.phaseDur = 0.15;
    rushState.timer = 0.15;
    SFX.dash();
    spawnRunDust(player.pos, player.yaw, 2);
  } else {
    executeSwordSlash();
  }
}

export function triggerJump() {
  SFX.unlock();
  if (grabState.active) { mashGrabEscape(); return; }
  if (!player.grounded) return;
  player.vy = 7.6;
  player.grounded = false;
  player.squashY = 1.045;
  player.squashVel = 0.30;
  triggerQuickBlink();
  SFX.jump();
  spawnDustPuff(player.pos, 0xe4e4e7);
}

export function triggerDash() {
  SFX.unlock();
  if (grabState.active) { mashGrabEscape(); return; }
  if (player.dashCooldown > 0) return;
  player.dashTimer = 0.24;
  player.dashCooldown = 1.4;
  player.invulnTimer = 0.35;
  player.combatMoodTimer = Math.max(player.combatMoodTimer, 1.1);
  player.squashY = 0.86;
  player.squashVel = -1.2;
  SFX.dash();
  spawnDustPuff(player.pos, 0x7dd3fc);
  spawnDustPuff(player.pos, 0xffffff);
}

export function triggerCast() {
  SFX.unlock();
  if (player.castCooldown > 0) return;
  player.castTimer = 0.52;
  player.combatMoodTimer = 2.0;
  player.castCooldown = 4.0;
  player.squashY = 1.15;
  player.squashVel = 1.2;
  triggerQuickBlink();
  SFX.cast();
  spawnMagicBurst(player.pos);
  dealAreaDamage(player.pos, 4.4, null, -1, 34, 48, 8.5);
  addCameraPunch(0.18);
  showToast('Astra Nova!', 900);
}

