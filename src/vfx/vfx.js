import { charRefs } from '../core/state.js';
import { scene, camera } from '../core/scene.js';
import { playerContainer, worldAnimeMats, inkShaderMat } from '../engine/toram-core.js';
import { player, counterSeq } from '../entities/player-state.js';

// 7. VFX SYSTEM (Slash Arcs, Magic Ring, Dust Puffs, Floating Damage)
// =========================================================================
export const activeVfx = [];

// =========================================================================
// STYLIZED ANIME MULTI-LAYERED CRESCENT SLASH VFX SHADER ENGINE
// =========================================================================
export function createAnimeSlashRibbonGeo(innerR, outerR, arcSpan, segs, reverseDir) {
  const s = segs || 44;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array((s + 1) * 2 * 3);
  const uvs = new Float32Array((s + 1) * 2 * 2);
  const indices = [];
  const startAng = -arcSpan * 0.5;
  for (let i = 0; i <= s; i++) {
    const uRaw = i / s;
    const u = reverseDir ? (1 - uRaw) : uRaw;
    const ang = startAng + uRaw * arcSpan;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    // Sculpted anime crescent width profile: razor tail -> lush curved belly -> spear tip!
    const belly = Math.pow(Math.sin(Math.min(1, u) * Math.PI), 0.55) * (0.48 + 0.68 * Math.pow(u, 0.72));
    const halfW = (outerR - innerR) * 0.52 * (0.14 + 0.94 * belly);
    const midR = innerR + (outerR - innerR) * (0.46 + 0.14 * Math.pow(u, 0.9));
    const rIn = Math.max(0.18, midR - halfW);
    const rOut = midR + halfW * 1.12;
    // Subtle 3D cupped camber so slash reads with depth from every camera angle
    const zCup = Math.sin(u * Math.PI) * 0.08;
    const idx0 = i * 2;
    const idx1 = i * 2 + 1;
    positions[idx0 * 3]     = ca * rIn;
    positions[idx0 * 3 + 1] = sa * rIn;
    positions[idx0 * 3 + 2] = -zCup;
    uvs[idx0 * 2]           = u;
    uvs[idx0 * 2 + 1]       = 0.0;

    positions[idx1 * 3]     = ca * rOut;
    positions[idx1 * 3 + 1] = sa * rOut;
    positions[idx1 * 3 + 2] = zCup;
    uvs[idx1 * 2]           = u;
    uvs[idx1 * 2 + 1]       = 1.0;

    if (i < s) {
      indices.push(idx0, idx1, idx0 + 2);
      indices.push(idx1, idx1 + 2, idx0 + 2);
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

const ANIME_SLASH_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ANIME_SLASH_FRAG = `
  uniform float uProgress;
  uniform vec3 uColorMain;
  uniform vec3 uColorEdge;
  uniform float uOpacity;
  uniform float uSeed;
  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);

    // 8-frame anime whip-in & whip-out progression
    float head = smoothstep(0.0, 0.36, p) * 1.04;
    float tail = smoothstep(0.14, 0.96, p) * 0.96;
    float span = max(0.08, head - tail);
    float lu = (vUv.x - tail) / span;
    if (lu < 0.0 || lu > 1.0) discard;

    // Organic angular flow & jagged leading-edge energy crown
    float nFlow = vnoise(vec2(lu * 7.5 - p * 5.0 + uSeed, vUv.y * 4.5));
    float nFine = vnoise(vec2(lu * 19.0 - p * 8.0 + uSeed * 2.1, vUv.y * 9.0));
    float tipSpike = smoothstep(0.78, 1.0, lu) * (0.14 * sin(vUv.y * 22.0 + uSeed * 6.0) + 0.10 * nFine);
    float v = clamp(vUv.y + tipSpike * (1.0 - p * 0.6), 0.0, 1.0);

    // 1. Primary outer razor-crescent blade arc (thickest near leading 58-88%, sharp tail & tip)
    float outerWidth = smoothstep(0.0, 0.45, lu) * smoothstep(1.02, 0.84, lu);
    float outerEdgeMin = mix(0.86, 0.42, outerWidth) - nFlow * 0.09;
    float outerEdgeMax = 0.96 + 0.04 * sin(lu * 12.0 + uSeed);
    float outerBand = smoothstep(outerEdgeMin - 0.06, outerEdgeMin + 0.05, v)
                    * smoothstep(outerEdgeMax + 0.02, outerEdgeMax - 0.07, v);

    // 2. Iconic anime hollow inner cutout + secondary wispy inner crescent ribbon!
    float innerWidth = smoothstep(0.08, 0.56, lu) * smoothstep(0.92, 0.62, lu);
    float cutoutCenter = 0.48 + 0.06 * sin(lu * 9.0 + uSeed);
    float cutout = smoothstep(0.09, 0.02, abs(v - cutoutCenter)) * smoothstep(0.25, 0.72, lu) * (1.0 - p * 0.35);
    float innerRibbon = smoothstep(0.14 + (1.0 - innerWidth) * 0.32, 0.34, v)
                      * smoothstep(0.50, 0.34, v)
                      * smoothstep(0.05, 0.35, lu) * smoothstep(0.94, 0.68, lu)
                      * (0.65 + 0.55 * nFine);

    // 3. Jagged anime shockwave crown flare right at leading spear tip
    float crown = smoothstep(0.80, 0.96, lu) * smoothstep(1.0, 0.94, lu)
                * smoothstep(0.28, 0.65, v) * smoothstep(1.0, 0.72, v)
                * (0.65 + 0.75 * abs(sin(v * 26.0 + uSeed * 4.0)));

    // 4. Feathery speed-streaks & tail-end fractured filament dissolve (frames 6-7!)
    float streakLines = smoothstep(0.42, 0.78, vnoise(vec2(lu * 24.0 - p * 4.0 + uSeed, v * 14.0)));
    float dissolveAmt = smoothstep(0.42, 0.96, p);
    float dissolveMask = mix(1.0, smoothstep(dissolveAmt * 0.85, dissolveAmt * 0.85 + 0.22, nFine * 0.65 + streakLines * 0.55), dissolveAmt);

    float shape = clamp((outerBand * (1.0 - cutout * 0.85) + innerRibbon * 0.78 + crown * 1.15) * dissolveMask, 0.0, 1.0);

    // 5. Blazing white-hot incandescent core inside the leading outer blade rim
    float coreMask = smoothstep(0.56, 0.86, v) * smoothstep(0.96, 0.82, v)
                   * smoothstep(0.18, 0.68, lu) * smoothstep(1.0, 0.84, lu)
                   * (1.0 - cutout * 0.6) * (1.0 - dissolveAmt * 0.55);
    float whiteCore = smoothstep(0.28, 0.78, coreMask + crown * 0.55);

    // 6. Soft outer neon bloom halo
    float halo = smoothstep(0.12, 0.82, v) * smoothstep(1.0, 0.78, v)
               * smoothstep(0.0, 0.35, lu) * smoothstep(1.0, 0.75, lu)
               * 0.34 * (1.0 - dissolveAmt * 0.85);

    float alpha = clamp((shape * 0.98 + halo) * uOpacity * (1.0 - smoothstep(0.76, 1.0, p)), 0.0, 1.0);
    if (alpha < 0.015) discard;

    vec3 col = mix(uColorEdge, uColorMain, clamp(shape * 0.85 + streakLines * 0.35, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.98, 1.0), clamp(whiteCore * 1.15, 0.0, 1.0));
    // Subtle hot boost on peak impact frames
    col *= (1.12 + 0.35 * sin(p * 3.14159));

    gl_FragColor = vec4(col, alpha);
  }
`;

const slashSparkGeo = new THREE.BoxGeometry(0.018, 0.018, 0.20);
function spawnSlashTrailSparks(center, rotY, rotX, radius, colorHex, count, reverseDir) {
  const n = count || 7;
  const euler = new THREE.Euler(rotX, rotY, 0, 'YXZ');
  for (let i = 0; i < n; i++) {
    const ang = (-0.55 + Math.random() * 1.15) * Math.PI;
    const r = radius * (0.72 + Math.random() * 0.38);
    const localPos = new THREE.Vector3(Math.cos(ang) * r, Math.sin(ang) * r, (Math.random() - 0.5) * 0.14);
    localPos.applyEuler(euler);
    const tang = new THREE.Vector3(-Math.sin(ang), Math.cos(ang), 0).multiplyScalar(reverseDir ? -1 : 1);
    tang.applyEuler(euler).normalize();
    const mat = new THREE.MeshBasicMaterial({
      color: i % 3 === 0 ? 0xffffff : colorHex,
      transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false
    });
    const mesh = new THREE.Mesh(slashSparkGeo, mat);
    mesh.position.copy(center).add(localPos);
    const spd = 3.2 + Math.random() * 4.5;
    let vx = tang.x * spd + (Math.random() - 0.5) * 1.2;
    let vy = tang.y * spd + 0.8 + Math.random() * 1.5;
    let vz = tang.z * spd + (Math.random() - 0.5) * 1.2;
    mesh.lookAt(mesh.position.x + vx, mesh.position.y + vy, mesh.position.z + vz);
    scene.add(mesh);
    activeVfx.push({
      mesh, sharedGeo: true, life: 0, maxLife: 0.22 + Math.random() * 0.16,
      update(dt, t) {
        vy -= 6.5 * dt;
        mesh.position.x += vx * dt;
        mesh.position.y += vy * dt;
        mesh.position.z += vz * dt;
        mesh.lookAt(mesh.position.x + vx, mesh.position.y + vy, mesh.position.z + vz);
        mesh.scale.set(1 - t * 0.65, 1 - t * 0.65, 1.2 - t * 0.5);
        mat.opacity = 0.96 * (1 - t * t);
      }
    });
  }
}

export function spawnStylizedSlashMesh(center, rotY, rotX, innerR, outerR, colorMainHex, colorEdgeHex, maxLife, spinDir, reverseDir, sparkCount) {
  const geo = createAnimeSlashRibbonGeo(innerR, outerR, Math.PI * 1.18, 44, reverseDir);
  const mat = new THREE.ShaderMaterial({
    vertexShader: ANIME_SLASH_VERT,
    fragmentShader: ANIME_SLASH_FRAG,
    uniforms: {
      uProgress: { value: 0.0 },
      uColorMain: { value: new THREE.Color(colorMainHex) },
      uColorEdge: { value: new THREE.Color(colorEdgeHex) },
      uOpacity: { value: 1.0 },
      uSeed: { value: Math.random() * 10.0 }
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(center);
  mesh.rotation.order = 'YXZ';
  mesh.rotation.y = rotY;
  mesh.rotation.x = rotX;
  mesh.rotation.z = reverseDir ? 0.35 : -0.35;
  scene.add(mesh);

  activeVfx.push({
    mesh, life: 0, maxLife: maxLife || 0.28,
    update(dt, t) {
      mat.uniforms.uProgress.value = t;
      const s = 0.94 + 0.34 * (1 - Math.pow(1 - t, 2.4));
      mesh.scale.setScalar(s);
      mesh.rotation.z += dt * (spinDir || 4.2) * (1 - t * 0.55);
    }
  });

  if (sparkCount > 0) {
    spawnSlashTrailSparks(center, rotY, rotX, (innerR + outerR) * 0.52, colorMainHex, sparkCount, reverseDir);
  }
}

// =========================================================================
// SEAMLESS 1:1 BLADE-LOCKED REAL-TIME ANIME SWORD TRAIL RIBBON
// =========================================================================
const SWORD_TRAIL_MAX = 36;
const SWORD_TRAIL_FRAG = `
  uniform vec3 uColorMain;
  uniform vec3 uColorEdge;
  uniform float uIntensity;
  uniform float uTime;
  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    // vUv.x: 0 = oldest tail, 1 = live physical 3D sword blade edge!
    // vUv.y: 0 = sword hilt base, 1 = outer razor blade tip!
    float lu = vUv.x;
    float v = vUv.y;

    float nFlow = vnoise(vec2(lu * 8.0 - uTime * 7.0, v * 5.0));
    float nFine = vnoise(vec2(lu * 22.0 - uTime * 11.0, v * 11.0));

    // 1. Primary razor-sharp outer crescent glued to the blade tip -> tapering to sharp tail
    float tailTaper = smoothstep(0.0, 0.42, lu);
    float outerMin = mix(0.84, 0.36, tailTaper) - nFlow * 0.08;
    float outerBand = smoothstep(outerMin - 0.06, outerMin + 0.05, v)
                    * smoothstep(1.0, 0.90, v);

    // 2. Iconic anime hollow inner cutout + wispy secondary inner ribbon!
    float cutoutCenter = 0.46 + 0.05 * sin(lu * 10.0 + uTime * 4.0);
    float cutout = smoothstep(0.085, 0.02, abs(v - cutoutCenter)) * smoothstep(0.18, 0.72, lu);
    float innerRibbon = smoothstep(0.12 + (1.0 - tailTaper) * 0.28, 0.30, v)
                      * smoothstep(0.48, 0.32, v)
                      * smoothstep(0.06, 0.40, lu) * (0.62 + 0.55 * nFine);

    // 3. Leading blade-edge crown spark right where the physical steel slices!
    float leadEdge = smoothstep(0.82, 1.0, lu) * smoothstep(0.24, 0.85, v) * (0.75 + 0.45 * abs(sin(v * 20.0 + uTime * 12.0)));

    // 4. Tail-end fractured anime speed-strands dissolve
    float tailFade = smoothstep(0.0, 0.34, lu);
    float strands = smoothstep(0.32, 0.75, nFine * 0.65 + nFlow * 0.5);
    float dissolve = mix(strands, 1.0, smoothstep(0.10, 0.58, lu));

    float shape = clamp((outerBand * (1.0 - cutout * 0.86) + innerRibbon * 0.78 + leadEdge * 0.85) * dissolve * tailFade, 0.0, 1.0);

    // 5. Blazing incandescent white-hot core along the leading outer blade edge
    float core = smoothstep(0.58, 0.90, v) * smoothstep(1.0, 0.88, v)
               * smoothstep(0.24, 0.82, lu) * (1.0 - cutout * 0.55);
    float whiteCore = smoothstep(0.24, 0.72, core + leadEdge * 0.45);

    // 6. Soft outer neon bloom aura
    float halo = smoothstep(0.10, 0.84, v) * smoothstep(1.0, 0.80, v) * tailFade * 0.32;

    float alpha = clamp((shape * 0.98 + halo) * uIntensity, 0.0, 1.0);
    if (alpha < 0.015) discard;

    vec3 col = mix(uColorEdge, uColorMain, clamp(shape * 0.85 + strands * 0.3, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.98, 1.0), clamp(whiteCore * 1.15, 0.0, 1.0));
    col *= 1.18;

    gl_FragColor = vec4(col, alpha);
  }
`;

export const swordTrail = (() => {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(SWORD_TRAIL_MAX * 2 * 3);
  const uvs = new Float32Array(SWORD_TRAIL_MAX * 2 * 2);
  const indices = [];
  for (let i = 0; i < SWORD_TRAIL_MAX - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.setDrawRange(0, 0);

  const mat = new THREE.ShaderMaterial({
    vertexShader: ANIME_SLASH_VERT,
    fragmentShader: SWORD_TRAIL_FRAG,
    uniforms: {
      uColorMain: { value: new THREE.Color(0xff2ea6) },
      uColorEdge: { value: new THREE.Color(0x9d174d) },
      uIntensity: { value: 1.0 },
      uTime: { value: 0.0 }
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  scene.add(mesh);

  return {
    mesh, geo, mat,
    points: [], // { base: Vector3, tip: Vector3, age: number }
    lastBase: new THREE.Vector3(),
    lastTip: new THREE.Vector3(),
    hasLast: false,
    tmpBase: new THREE.Vector3(),
    tmpTip: new THREE.Vector3(),
    maxAge: 0.19
  };
})();

export function updateSwordBladeTrail(dt, time) {
  const st = swordTrail;
  st.mat.uniforms.uTime.value = time;

  // Age existing samples and prune expired ones
  for (let i = st.points.length - 1; i >= 0; i--) {
    st.points[i].age += dt;
    if (st.points[i].age >= st.maxAge) st.points.splice(i, 1);
  }

  // Determine if the sword is actively slicing right now!
  const isSwingingNormal = player.attackTimer > 0 && player.comboStep !== 3 && (player.attackTimer / Math.max(0.01, player.attackDuration)) > 0.10;
  const isSwingingCounter = counterSeq.active && (counterSeq.timer / Math.max(0.01, counterSeq.dur)) > 0.14;
  const emitting = !!(charRefs.combatSword && charRefs.combatSword.visible && charRefs.combatSword.userData.baseMarker && (isSwingingNormal || isSwingingCounter));

  if (emitting) {
    playerContainer.updateMatrixWorld(true);
    charRefs.combatSword.userData.baseMarker.getWorldPosition(st.tmpBase);
    charRefs.combatSword.userData.tipMarker.getWorldPosition(st.tmpTip);

    // Switch blade-trail palette seamlessly for Heavy Finisher / Counter vs Normal Combo
    const isGoldCrimson = isSwingingCounter || player.comboStep === 5;
    st.mat.uniforms.uColorMain.value.setHex(isGoldCrimson ? 0xff1e56 : 0xff2ea6);
    st.mat.uniforms.uColorEdge.value.setHex(isGoldCrimson ? 0xfbbf24 : 0x9d174d);
    st.maxAge = isGoldCrimson ? 0.24 : 0.18;

    // Sub-step interpolate between last frame & current frame for silky-smooth curved anime arcs!
    if (st.hasLast) {
      const tipStepDist = st.lastTip.distanceTo(st.tmpTip);
      const subSteps = Math.max(1, Math.min(4, Math.ceil(tipStepDist / 0.16)));
      for (let s = 1; s <= subSteps; s++) {
        const frac = s / subSteps;
        const b = new THREE.Vector3().lerpVectors(st.lastBase, st.tmpBase, frac);
        const t = new THREE.Vector3().lerpVectors(st.lastTip, st.tmpTip, frac);
        // Slight outward arc bulge on midpoint sub-steps so curved swings stay round, never flat chords!
        if (subSteps > 1 && s < subSteps && tipStepDist > 0.22) {
          const dir = new THREE.Vector3().subVectors(t, b).normalize();
          t.addScaledVector(dir, Math.sin(frac * Math.PI) * 0.08);
        }
        st.points.push({ base: b, tip: t, age: (1 - frac) * dt });
      }
      // Emit crisp micro-sparks directly off the live sword tip during fast swings!
      if (tipStepDist > 0.14 && Math.random() < 0.45) {
        const mat = new THREE.MeshBasicMaterial({
          color: Math.random() < 0.35 ? 0xffffff : (isGoldCrimson ? 0xfbbf24 : 0xff2ea6),
          transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false
        });
        const sm = new THREE.Mesh(slashSparkGeo, mat);
        sm.position.copy(st.tmpTip);
        const mv = new THREE.Vector3().subVectors(st.tmpTip, st.lastTip).normalize();
        let vx = mv.x * 4.5 + (Math.random() - 0.5) * 2.2;
        let vy = mv.y * 4.5 + 1.2 + Math.random() * 1.8;
        let vz = mv.z * 4.5 + (Math.random() - 0.5) * 2.2;
        sm.lookAt(sm.position.x + vx, sm.position.y + vy, sm.position.z + vz);
        scene.add(sm);
        activeVfx.push({
          mesh: sm, sharedGeo: true, life: 0, maxLife: 0.20 + Math.random() * 0.14,
          update(sdt, stProg) {
            vy -= 6.5 * sdt;
            sm.position.x += vx * sdt; sm.position.y += vy * sdt; sm.position.z += vz * sdt;
            sm.lookAt(sm.position.x + vx, sm.position.y + vy, sm.position.z + vz);
            sm.scale.set(1 - stProg * 0.65, 1 - stProg * 0.65, 1.15 - stProg * 0.45);
            mat.opacity = 0.95 * (1 - stProg * stProg);
          }
        });
      }
    } else {
      st.points.push({ base: st.tmpBase.clone(), tip: st.tmpTip.clone(), age: 0 });
    }
    st.lastBase.copy(st.tmpBase);
    st.lastTip.copy(st.tmpTip);
    st.hasLast = true;
  } else {
    st.hasLast = false;
  }

  while (st.points.length > SWORD_TRAIL_MAX) st.points.shift();

  const count = st.points.length;
  if (count < 2) {
    st.mesh.visible = false;
    st.geo.setDrawRange(0, 0);
    return;
  }

  st.mesh.visible = true;
  const posAttr = st.geo.attributes.position;
  const uvAttr = st.geo.attributes.uv;
  for (let i = 0; i < count; i++) {
    const pt = st.points[i];
    const u = i / (count - 1);
    const ageFade = 1.0 - Math.min(1.0, pt.age / st.maxAge);
    const uVal = u * (0.25 + 0.75 * ageFade);
    const idx0 = i * 2;
    const idx1 = idx0 + 1;
    posAttr.setXYZ(idx0, pt.base.x, pt.base.y, pt.base.z);
    posAttr.setXYZ(idx1, pt.tip.x, pt.tip.y, pt.tip.z);
    uvAttr.setXY(idx0, uVal, 0.0);
    uvAttr.setXY(idx1, uVal, 1.0);
  }
  posAttr.needsUpdate = true;
  uvAttr.needsUpdate = true;
  st.geo.setDrawRange(0, (count - 1) * 6);
  st.mat.uniforms.uIntensity.value = emitting ? 1.0 : Math.max(0, 1.0 - (st.points[count - 1].age / st.maxAge));
}

// Authentic Kenjutsu Cut-Plane VFX (Blade-Locked Trail handles swings; Tsuki uses Piercing Lance!)
export function spawnSlashArc(pos, yaw, moveIdx) {
  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);

  // Move 3 (index 3) = TSUKI high-detail anime piercing lance + shockwave ring!
  if (moveIdx === 3) {
    const thrustOrigin = new THREE.Vector3(pos.x + fwdX * 1.12, pos.y + 0.88, pos.z + fwdZ * 1.12);
    const coneGeo = new THREE.ConeGeometry(0.24, 2.55, 16, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false
    });
    const outerGeo = new THREE.ConeGeometry(0.42, 2.35, 16, 1, true);
    outerGeo.rotateX(Math.PI / 2);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xff2ea6, transparent: true, opacity: 0.68, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false
    });
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(coneGeo, mat));
    grp.add(new THREE.Mesh(outerGeo, outerMat));
    grp.position.copy(thrustOrigin);
    grp.rotation.y = yaw;
    scene.add(grp);

    const ringGeo = new THREE.RingGeometry(0.18, 0.38, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff47b6, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(pos.x + fwdX * 0.85, pos.y + 0.88, pos.z + fwdZ * 0.85);
    ringMesh.rotation.y = yaw;
    scene.add(ringMesh);

    activeVfx.push({
      mesh: grp, life: 0, maxLife: 0.24,
      update(dt, t) {
        grp.position.x += fwdX * dt * 3.8;
        grp.position.z += fwdZ * dt * 3.8;
        grp.rotation.z += dt * 14.0;
        grp.scale.set(1 - t * 0.62, 1 - t * 0.62, 1 + t * 0.42);
        mat.opacity = 0.95 * (1 - t);
        outerMat.opacity = 0.68 * (1 - t * t);
      }
    });
    activeVfx.push({
      mesh: ringMesh, life: 0, maxLife: 0.24,
      update(dt, t) {
        ringMesh.scale.setScalar(1 + t * 2.1);
        ringMat.opacity = 0.88 * (1 - t);
      }
    });
    spawnSlashTrailSparks(thrustOrigin, yaw, 0, 0.45, 0xff2ea6, 8, false);
    return;
  }

  const isFinisher = moveIdx === 5;
  const colorMain = isFinisher ? 0xff1e56 : (moveIdx === 4 ? 0xf43f8e : 0xff2ea6);
  const colorEdge = isFinisher ? 0xfbbf24 : 0x9d174d;
  const innerR = isFinisher ? 0.56 : 0.62;
  const outerR = isFinisher ? 1.98 : 1.66;
  const center = new THREE.Vector3(pos.x + fwdX * 0.28, pos.y + (isFinisher ? 0.98 : 0.86), pos.z + fwdZ * 0.28);

  // Align cut plane to authentic sword path:
  // 0: Kesa-giri (45° down-left), 1: Gyaku-kesa (45° up-right), 2: Yoko-giri (flat horizontal),
  // 4: Kiri-age (vertical rising), 5: Makko-giri (vertical overhead cleave)
  let rotY = yaw + Math.PI / 2;
  let rotX = Math.PI / 2;
  let spinDir = 4.2;
  let reverseDir = false;
  if (moveIdx === 0) {
    rotX = Math.PI / 2 + 0.62;
    spinDir = 4.4;
  } else if (moveIdx === 1) {
    rotX = Math.PI / 2 - 0.62;
    spinDir = -4.4;
    reverseDir = true;
  } else if (moveIdx === 2) {
    rotX = Math.PI / 2;
    spinDir = 5.0;
  } else if (moveIdx === 4) {
    rotX = 0.08;
    spinDir = -4.8;
    reverseDir = true;
  } else {
    rotX = 0.04;
    spinDir = 5.2;
  }

  // Reset blade-trail continuity cleanly on new swing start so every slash begins razor-sharp on the sword edge!
  swordTrail.hasLast = false;
  // Add a dramatic outer shockwave echo crescent ONLY on Heavy Makko-giri finisher (normal combos use pure 1:1 blade-locked trail!)
  if (isFinisher) {
    spawnStylizedSlashMesh(center, rotY, rotX, innerR * 0.92, outerR * 1.08, 0xfbbf24, 0xff1e56, 0.30, spinDir * 0.75, reverseDir, 10);
  }
}

export function spawnMagicBurst(pos) {
  const ringGeo = new THREE.RingGeometry(0.4, 0.72, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xa78bfa, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pos.x, 0.08, pos.z);
  scene.add(ring);

  const domeGeo = new THREE.SphereGeometry(1.0, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const domeMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc, transparent: true, opacity: 0.42, wireframe: true
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.position.set(pos.x, 0.05, pos.z);
  scene.add(dome);

  activeVfx.push({
    mesh: ring, life: 0, maxLife: 0.55,
    update(dt, t) {
      ring.scale.setScalar(1 + t * 5.2);
      ring.rotation.z += dt * 3.5;
      ringMat.opacity = 0.95 * (1 - t);
    }
  });
  activeVfx.push({
    mesh: dome, life: 0, maxLife: 0.48,
    update(dt, t) {
      dome.scale.setScalar(0.6 + t * 3.6);
      dome.rotation.y += dt * 4.0;
      domeMat.opacity = 0.42 * (1 - t);
    }
  });
}

const sharedDustGeo = new THREE.IcosahedronGeometry(0.14, 1);

export function spawnDustPuff(pos, colorHex) {
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex || 0xffffff, transparent: true, opacity: 0.78, depthWrite: false
  });
  const mesh = new THREE.Mesh(sharedDustGeo, mat);
  mesh.position.set(pos.x + (Math.random() - 0.5) * 0.3, pos.y + 0.12, pos.z + (Math.random() - 0.5) * 0.3);
  scene.add(mesh);
  activeVfx.push({
    mesh, sharedGeo: true, life: 0, maxLife: 0.42,
    update(dt, t) {
      mesh.position.y += dt * 0.65;
      mesh.scale.setScalar(0.85 + t * 1.55);
      mat.opacity = 0.78 * (1 - t) * (1 - t);
    }
  });
}

let dustFootSide = 1;
export function spawnRunDust(pos, yaw, count) {
  const n = count || 2;
  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  dustFootSide *= -1;

  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xffffff : 0xf4f4f6,
      transparent: true,
      opacity: 0.76,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(sharedDustGeo, mat);
    const sideOff = dustFootSide * (0.09 + Math.random() * 0.08) + (Math.random() - 0.5) * 0.12;
    const backOff = 0.14 + Math.random() * 0.16;
    mesh.position.set(
      pos.x - fwdX * backOff + rightX * sideOff,
      0.09 + Math.random() * 0.07,
      pos.z - fwdZ * backOff + rightZ * sideOff
    );
    const startScale = 0.55 + Math.random() * 0.45;
    mesh.scale.setScalar(startScale);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    scene.add(mesh);

    const kickVx = -fwdX * (0.55 + Math.random() * 0.65) + (Math.random() - 0.5) * 0.5;
    const kickVz = -fwdZ * (0.55 + Math.random() * 0.65) + (Math.random() - 0.5) * 0.5;
    const liftVy = 0.48 + Math.random() * 0.45;
    const maxLife = 0.42 + Math.random() * 0.18;

    activeVfx.push({
      mesh, sharedGeo: true, life: 0, maxLife,
      update(dt, t) {
        const drag = 1 - t * 0.65;
        mesh.position.x += kickVx * drag * dt;
        mesh.position.z += kickVz * drag * dt;
        mesh.position.y += liftVy * (1 - t * 0.5) * dt;
        mesh.rotation.x += dt * 1.8;
        mesh.rotation.y += dt * 1.4;
        const s = startScale * (1 + t * 1.85);
        mesh.scale.setScalar(s);
        mat.opacity = 0.76 * (1 - t) * (1 - t);
      }
    });
  }
}

export const floatingTexts = [];
export function spawnFloatingText() {
  // Hidden per user preference for clean cinematic combat
}

const _vfxProjVec = new THREE.Vector3();

// Recursively dispose GPU geometries & unique materials (prevents THREE.Group VFX VRAM leaks)
export function disposeVfxNode(rootObj, sharedGeo, sharedMat) {
  scene.remove(rootObj);
  const disposeSingle = (node) => {
    if (node.geometry && !sharedGeo && !(node.geometry.userData && node.geometry.userData.shared)) {
      node.geometry.dispose();
    }
    if (node.material && !sharedMat) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let m = 0; m < mats.length; m++) {
        const mat = mats[m];
        if (mat && !(mat.userData && mat.userData.shared) && mat !== inkShaderMat && worldAnimeMats.indexOf(mat) === -1) {
          mat.dispose();
        }
      }
    }
  };
  if (rootObj.isGroup || (rootObj.children && rootObj.children.length > 0)) {
    rootObj.traverse(disposeSingle);
  } else {
    disposeSingle(rootObj);
  }
}

export function updateActiveVfxAndTexts(dt) {
  // Cap active VFX count so multi-enemy AoE combos never spike draw calls or VRAM
  while (activeVfx.length > 110) {
    const oldest = activeVfx.shift();
    disposeVfxNode(oldest.mesh, oldest.sharedGeo, oldest.sharedMat);
  }

  for (let i = activeVfx.length - 1; i >= 0; i--) {
    const v = activeVfx[i];
    v.life += dt;
    const t = v.life / v.maxLife;
    if (t >= 1) {
      disposeVfxNode(v.mesh, v.sharedGeo, v.sharedMat);
      activeVfx.splice(i, 1);
    } else {
      v.update(dt, t);
    }
  }

  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const f = floatingTexts[i];
    f.life += dt;
    const t = f.life / f.maxLife;
    if (t >= 1) {
      f.el.remove();
      floatingTexts.splice(i, 1);
      continue;
    }
    f.pos.y += dt * 1.1;
    _vfxProjVec.copy(f.pos).project(camera);
    if (_vfxProjVec.z < 1) {
      f.el.style.left = ((_vfxProjVec.x * 0.5 + 0.5) * window.innerWidth) + 'px';
      f.el.style.top = ((-_vfxProjVec.y * 0.5 + 0.5) * window.innerHeight) + 'px';
      f.el.style.opacity = String(1 - t * t);
    } else {
      f.el.style.opacity = '0';
    }
  }
}


