import { charRefs, combatState } from '../core/state.js';
import { scene } from '../core/scene.js';
import { playerContainer, makeAnimeMat } from '../engine/toram-core.js';
import { player } from '../entities/player-state.js';

// =========================================================================
// 3D LOCK-ON RETICLE & SCENE-SPACE CHAIN HOOK PROPS
// =========================================================================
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

export function updateLockReticle(elapsed) {
  if (combatState.lockedEnemy && !combatState.lockedEnemy.dead) {
    const lDist = Math.hypot(
      combatState.lockedEnemy.group.position.x - player.pos.x,
      combatState.lockedEnemy.group.position.z - player.pos.z
    );
    if (lDist > 18) {
      combatState.lockedEnemy = null;
      lockReticleGrp.visible = false;
    } else {
      lockReticleGrp.visible = true;
      lockReticleGrp.position.set(combatState.lockedEnemy.group.position.x, 0, combatState.lockedEnemy.group.position.z);
      const rScale = combatState.lockedEnemy.type === 'deathknight' ? 1.25 : 0.92;
      lockRing.scale.setScalar(rScale * (1 + Math.sin(elapsed * 5.0) * 0.06));
      lockRing.rotation.z = elapsed * 1.4;
      lockDiamond.position.y = (combatState.lockedEnemy.type === 'deathknight' ? 2.42 : 1.86) + Math.sin(elapsed * 4.5) * 0.08;
      lockDiamond.rotation.y = elapsed * 2.6;
    }
  } else {
    combatState.lockedEnemy = null;
    lockReticleGrp.visible = false;
  }
}
