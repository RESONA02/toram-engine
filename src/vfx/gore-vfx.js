import { scene } from '../core/scene.js';
import { activeVfx, spawnStylizedSlashMesh, spawnDustPuff } from './vfx.js';

// =========================================================================
// COMBAT IMPACT BURSTS, CLASH SPARKS, DISMEMBERMENT & FINISHER VFX
// =========================================================================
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
