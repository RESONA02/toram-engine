import { LIGHT_PRESETS, charRefs } from '../core/state.js';
import { scene, camera } from '../core/scene.js';

// 4. EXACT TORAM ENGINE CORE (Biometrics + State + Hybrid Cel-Shader + R16 Builder)
// =========================================================================
export const Biometrics = {
  BASE_HEIGHT_CM: 158,
  MAX_ANIME_HEIGHT_CM: 165,
  BASE_BMI: 19.2,
  solveBodyFromWeight: (heightCm, weightKg, headUnitsTall = 5.7) => {
    const hCm = Math.max(120, Math.min(165, Number(heightCm) || 158));
    const wKg = Math.max(28, Math.min(110, Number(weightKg) || 48));
    const heads = Math.max(4.2, Math.min(6.5, Number(headUnitsTall) || 5.7));
    const hM = hCm / 100;
    const bmi = wKg / (hM * hM);
    const rawWidth = Math.sqrt(bmi / 19.2);
    const bodyWidth = Math.max(0.78, Math.min(1.36, rawWidth));
    return {
      heightCm: Number(hCm.toFixed(1)),
      weightKg: Number(wKg.toFixed(1)),
      headUnitsTall: Number(heads.toFixed(2)),
      bmi: Number(bmi.toFixed(2)),
      heightScale: Number((hCm / 158).toFixed(3)),
      bodyWidth: Number(bodyWidth.toFixed(3))
    };
  },
  computeSkeletonPlan: (heightCm, bodyWidth, headUnitsTall = 5.7, bodyType = 'Female') => {
    const H = (Math.max(120, Math.min(165, heightCm)) / 100); // meters
    const bw = bodyWidth;
    const isMale = bodyType === 'Male';
    const heads = Math.max(4.2, Math.min(6.5, headUnitsTall));
    const headH = H / heads;
    const headR = headH * 0.50;

    const ankleY = H * (isMale ? 0.048 : 0.044);
    const pelvisY = H * (isMale ? 0.495 : 0.422);
    const kneeY = ankleY + (pelvisY - ankleY) * 0.50;
    const chinY = H - headH;
    const torsoSpan = chinY - pelvisY;
    const waistY = pelvisY + torsoSpan * (isMale ? 0.20 : 0.145);
    const chestY = pelvisY + torsoSpan * (isMale ? 0.66 : 0.66);
    const shoulderY = pelvisY + torsoSpan * (isMale ? 0.865 : 0.855);
    const neckY = shoulderY + headH * 0.06;
    const headCenterY = chinY + headR;

    // Grounded in semi-realistic anime Male (6.0H) vs Female (5.7H) turnaround proportions
    const shoulderHalfW = headR * (isMale ? 1.70 : 1.14) * bw;
    const waistHalfW = headR * (isMale ? 0.98 : 0.72) * bw;
    const hipHalfW = headR * (isMale ? 1.12 : 1.06) * bw;
    const armTotal = (shoulderY - pelvisY) + H * (isMale ? 0.045 : 0.078);
    const upperArmLen = armTotal * 0.51;
    const forearmLen = armTotal * 0.49;
    const thighLen = pelvisY - kneeY;
    const shinLen = kneeY - ankleY;

    const cm = (m) => Number((m * 100).toFixed(2));
    const hu = (m) => Number((m / headH).toFixed(2));

    return {
      bodyType: isMale ? 'Male' : 'Female',
      totalHeightM: Number(H.toFixed(4)),
      headUnitsTall: heads,
      headHeightM: Number(headH.toFixed(4)),
      headRadius: Number(headR.toFixed(4)),
      landmarksY: {
        ankleY: Number(ankleY.toFixed(4)),
        kneeY: Number(kneeY.toFixed(4)),
        pelvisY: Number(pelvisY.toFixed(4)),
        waistY: Number(waistY.toFixed(4)),
        chestY: Number(chestY.toFixed(4)),
        shoulderY: Number(shoulderY.toFixed(4)),
        neckY: Number(neckY.toFixed(4)),
        chinY: Number(chinY.toFixed(4)),
        headCenterY: Number(headCenterY.toFixed(4))
      },
      widths: {
        shoulderHalfW: Number(shoulderHalfW.toFixed(4)),
        waistHalfW: Number(waistHalfW.toFixed(4)),
        hipHalfW: Number(hipHalfW.toFixed(4))
      },
      limbLengths: {
        upperArmLen: Number(upperArmLen.toFixed(4)),
        forearmLen: Number(forearmLen.toFixed(4)),
        thighLen: Number(thighLen.toFixed(4)),
        shinLen: Number(shinLen.toFixed(4))
      },
      scaleMetrics: {
        totalHeightCm: cm(H),
        headHeightCm: cm(headH),
        headWidthCm: cm(headR * 2 * 0.96),
        neckHeightCm: cm(chinY - shoulderY),
        torsoHeightCm: cm(shoulderY - pelvisY),
        shoulderWidthCm: cm(shoulderHalfW * 2),
        waistWidthCm: cm(waistHalfW * 2),
        hipWidthCm: cm(hipHalfW * 2),
        armLengthCm: cm(armTotal),
        upperArmCm: cm(upperArmLen),
        forearmCm: cm(forearmLen),
        legLengthCm: cm(pelvisY),
        thighCm: cm(thighLen),
        shinCm: cm(shinLen),
        ankleHeightCm: cm(ankleY),
        shoulderToHeadRatio: Number(((shoulderHalfW * 2) / (headR * 2 * 0.96)).toFixed(3)),
        waistToHipRatio: Number((waistHalfW / hipHalfW).toFixed(3)),
        legToHeightPct: Number(((pelvisY / H) * 100).toFixed(1)),
        landmarksHeadUnits: {
          crown: heads,
          chin: hu(chinY),
          shoulder: hu(shoulderY),
          chest: hu(chestY),
          waist: hu(waistY),
          pelvis: hu(pelvisY),
          knee: hu(kneeY),
          ankle: hu(ankleY)
        }
      }
    };
  },
  solveWeightFromScale: (heightScale, bodyWidth) => {
    const hCm = 158 * heightScale;
    const hM = hCm / 100;
    const wKg = 19.2 * (hM * hM) * (bodyWidth * bodyWidth);
    return {
      heightCm: Number(hCm.toFixed(1)),
      weightKg: Number(wKg.toFixed(1)),
      bmi: Number((19.2 * bodyWidth * bodyWidth).toFixed(2))
    };
  }
};


export const state = {
  name: 'ToramAdventurer',
  faceStyle: 'Normal',
  eyeStyle: 'Light',
  expression: 'Neutral',
  oddEye: true,
  leftEyeColor: '#10b981',
  rightEyeColor: '#f59e0b',
  skinColor: '#f7cbb0',
  faceFocus: false,
  faceEngine: {
    headShape: 'Roblox',
    eyeStyle: 'Anime',
    eyeSpacing: 1.0,
    eyeScale: 1.0,
    eyeY: 0.0,
    pupilScale: 1.0,
    browStyle: 'Arched',
    noseStyle: 'None',
    mouthStyle: 'Blep',
    mouthScale: 1.0,
    blushStyle: 'Soft',
    accessory: 'None'
  },
  hairStyle: 'Spiky',
  ahoge: true,
  hairColor: '#252932',
  hairHighlight: '#475569',
  outfitStyle: 'Adventurer Vest',
  outfitPrimary: '#dfd8c8',
  outfitSecondary: '#2d3138',
  outfitAccent: '#8c7a64',
  backSlot: 'None',
  weaponColor: '#7c4a2d',
  pose: 'Idle',
  handPose: 'Auto',
  gloveStyle: 'Fingerless',
  heightCm: 142,
  weightKg: 39,
  bodyType: 'Female',
  headUnitsTall: 4.85,
  meshStyle: 'R16',
  mannequinMode: false,
  showSkeleton: false,
  showCage: false,
  camView: 'Persp',
  heightScale: 1.0,
  headScale: 1.0,
  bodyWidth: 1.0,
  outline: true,
  autoSpin: false,
  wireframe: false,
  lightMode: 0,
  groundSnap: true,
  ikMode: false,
  ikHandles: { Hand_L: null, Hand_R: null, Foot_L: null, Foot_R: null, LookAt: null },
  ikTarget: { enabled: false, arm: 'R', target: [0.35, 1.25, 0.45] },
  customParts: []
};


export const playerContainer = new THREE.Group();
scene.add(playerContainer);
export const charRoot = new THREE.Group();
charRoot.name = 'ToramCharacterRoot';
playerContainer.add(charRoot);

export const allMeshes = [];
export const worldAnimeMats = [];

export function makeClayMat(colorHex) {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(colorHex), roughness: 0.85, metalness: 0.05 });
}

export function makeAnimeMat(colorHex, opts = {}) {
  const { isFace = false, isHair = false, map = null } = opts;
  if (state.wireframe) {
    return new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex), wireframe: true });
  }
  const lp = LIGHT_PRESETS[state.lightMode];
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uShadowTint: { value: lp.shadowTint.clone() },
      uRimColor: { value: lp.rim.clone() },
      uLightDir: { value: lp.dir.clone() },
      uIsFace: { value: isFace ? 1.0 : 0.0 },
      uIsHair: { value: isHair ? 1.0 : 0.0 },
      uMap: { value: map },
      uUseMap: { value: map ? 1.0 : 0.0 }
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uShadowTint;
      uniform vec3 uRimColor;
      uniform vec3 uLightDir;
      uniform float uIsFace;
      uniform float uIsHair;
      uniform sampler2D uMap;
      uniform float uUseMap;
      varying vec3 vNormalView;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec2 vUv;

      void main() {
        vec3 V = normalize(vViewDir);
        vec3 VN = normalize(vNormalView);
        vec3 NW = normalize(vNormalWorld);

        // Next-Gen Hybrid Anime Cel-Shader (Grounded World Light + 35% Camera-Follow + Warm SSS Terminator + Smooth Face Proxy!)
        vec3 Lworld = normalize(uLightDir);
        vec3 Lview = normalize(vec3(uLightDir.x * 0.85, uLightDir.y * 0.75 + 0.25, abs(uLightDir.z) + 0.55));

        // Smooth underside cel step (clean crevices without dark chin artifacts)
        float underStep = uIsFace > 0.5
          ? smoothstep(-0.78, -0.84, NW.y) * 0.18
          : smoothstep(-0.32, -0.38, NW.y);

        // Hybrid light evaluation: 65% grounded world-space form + 35% gentle camera-follow so shadows glide smoothly on orbit
        float ndlWorld = dot(NW, Lworld);
        float ndlView  = dot(VN, Lview);
        float ndl;
        if (uIsFace > 0.5) {
          // Smooth ellipsoidal anime face proxy normal: eliminates socket facet noise, creates silky 3/4 cheek crescent shadow
          vec3 faceN = normalize(vec3(VN.x * 0.78, VN.y * 0.42 + 0.18, max(0.32, VN.z)));
          ndl = mix(dot(faceN, Lview), ndlWorld, 0.28);
        } else {
          ndl = mix(ndlWorld, ndlView, 0.36);
        }

        // Crisp AA cel shadow boundary + subtle warm subsurface-scatter (SSS) terminator band
        float cel = smoothstep(-0.025, 0.030, ndl) * (1.0 - underStep * (uIsFace > 0.5 ? 0.28 : 0.85));
        float sssBand = smoothstep(-0.08, 0.01, ndl) * (1.0 - smoothstep(0.01, 0.09, ndl)) * (1.0 - underStep);
        float deepStep = (1.0 - smoothstep(-0.46, -0.38, ndl)) * (uIsFace > 0.5 ? 0.0 : 0.42);

        vec3 albedo = uUseMap > 0.5 ? texture2D(uMap, vUv).rgb : uColor;
        // Warm skin shadow shift (peach-rose bounce) vs cool stylized cloth shadow tint
        vec3 skinShadowTint = mix(uShadowTint, vec3(0.88, 0.72, 0.70), 0.55);
        vec3 activeShadowTint = uIsFace > 0.5 ? skinShadowTint : uShadowTint;
        vec3 shadowCol = albedo * activeShadowTint;
        vec3 deepShadowCol = albedo * (activeShadowTint * 0.78);

        vec3 base = mix(shadowCol, albedo, cel);
        // Warm anime SSS edge glow right along the cel shadow terminator (makes transitions silky & hand-painted!)
        vec3 sssTint = uIsFace > 0.5 ? vec3(0.14, 0.04, 0.02) : vec3(0.05, 0.03, 0.02);
        base += albedo * sssTint * sssBand;
        base = mix(base, deepShadowCol, clamp(underStep * 0.62 + deepStep * 0.48, 0.0, 0.74));

        // Crisp view-dependent Anime Rim Light hugging lit silhouette edges
        float rim = pow(1.0 - max(dot(VN, V), 0.0), 3.6);
        float rimStep = smoothstep(0.62, 0.68, rim) * cel * (1.0 - underStep) * (uIsFace > 0.5 ? 0.07 : 0.20);
        base += uRimColor * rimStep;

        gl_FragColor = vec4(base, 1.0);
      }
    `
  });
  mat.userData.baseColor = colorHex;
  return mat;
}

// Screen-Space View-Dependent Outer Silhouette Outline
export const inkShaderMat = new THREE.ShaderMaterial({
  uniforms: {
    uColor: { value: new THREE.Color(0x050507) },
    uThickness: { value: 0.0022 },
    uAspect: { value: 1.0 }
  },
  vertexShader: `
    uniform float uThickness;
    uniform float uAspect;
    void main() {
      vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      vec3 viewNormal = normalize(normalMatrix * normal);
      vec2 projN = (projectionMatrix * vec4(viewNormal, 0.0)).xy;
      float lenN = length(projN);
      if (lenN > 0.0001) {
        vec2 dir = projN / lenN;
        clipPos.xy += dir * vec2(uThickness / max(uAspect, 0.25), uThickness) * clipPos.w;
      }
      gl_Position = clipPos;
    }
  `,
  fragmentShader: `
    uniform vec3 uColor;
    void main() {
      gl_FragColor = vec4(uColor, 1.0);
    }
  `,
  side: THREE.BackSide,
  depthWrite: true
});

export function addPart(parent, geo, mat, pos = [0,0,0], rot = [0,0,0], addOutline = true, partName = 'Part') {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = partName;
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(mesh);
  allMeshes.push(mesh);

  if (addOutline && state.outline && !state.wireframe && !state.mannequinMode) {
    const outMesh = new THREE.Mesh(geo, inkShaderMat);
    outMesh.userData.isOutline = true;
    mesh.add(outMesh);
  }
  return mesh;
}

// Procedural Anime Face Texture with Expressions & Blinking
export const hairKinState = {
  initialized: false,
  prevTime: 0,
  prevHeadPos: new THREE.Vector3(),
  prevHeadQuat: new THREE.Quaternion()
};


inkShaderMat.uniforms.uAspect.value = window.innerWidth / Math.max(1, window.innerHeight);

export function createR16OutfitTextures(priHex, secHex, accHex) {
  function makeTex(drawFn) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    drawFn(ctx, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  function addFabricWeave(ctx, w, h, alpha = 0.055) {
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = `rgba(0,0,0,${alpha * 0.9})`;
    for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 2, h);
  }

  // 1) UpperTorso Adventurer Shirt / Tunic Texture (Front focal collar/vest/buttons + clean wrap sides)
  const shirtTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = priHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.05);

    // Soft vertical cloth shading (AO at bottom hem & shoulders)
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(255,255,255,0.08)');
    g.addColorStop(0.75, 'rgba(0,0,0,0.0)');
    g.addColorStop(1.0, 'rgba(30,25,20,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Wrap-around stitched bottom hem trim
    ctx.fillStyle = accHex;
    ctx.fillRect(0, h - 18, w, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let x = 4; x < w; x += 12) ctx.fillRect(x, h - 15, 6, 2);

    // Subtle painted anime fabric folds near lower chest/waist
    ctx.strokeStyle = 'rgba(70,60,50,0.16)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w * 0.30, h * 0.72); ctx.quadraticCurveTo(w * 0.38, h * 0.64, w * 0.42, h * 0.84);
    ctx.moveTo(w * 0.70, h * 0.72); ctx.quadraticCurveTo(w * 0.62, h * 0.64, w * 0.58, h * 0.84);
    ctx.stroke();

    // Front-center Adventurer Vest straps & V-collar (drawn inside u = 0.25..0.75)
    ctx.fillStyle = '#3b3733';
    ctx.beginPath();
    ctx.moveTo(w * 0.36, 0);
    ctx.lineTo(w * 0.50, h * 0.24);
    ctx.lineTo(w * 0.64, 0);
    ctx.closePath();
    ctx.fill();

    // Inner cream collar lining & trim
    ctx.strokeStyle = accHex;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(w * 0.34, 0);
    ctx.lineTo(w * 0.50, h * 0.26);
    ctx.lineTo(w * 0.66, 0);
    ctx.stroke();

    // Center shirt placket + 3 brass buttons
    ctx.fillStyle = 'rgba(0,0,0,0.09)';
    ctx.fillRect(w * 0.475, h * 0.24, w * 0.05, h * 0.68);
    [0.36, 0.54, 0.72].forEach((py) => {
      ctx.fillStyle = '#b48a4e';
      ctx.beginPath(); ctx.arc(w * 0.50, h * py, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f3d59b';
      ctx.beginPath(); ctx.arc(w * 0.493, h * py - 2, 2.2, 0, Math.PI * 2); ctx.fill();
    });

    // Subtle chest pocket accent
    ctx.fillStyle = 'rgba(60,50,42,0.12)';
    ctx.fillRect(w * 0.60, h * 0.36, w * 0.14, h * 0.15);
    ctx.fillStyle = accHex;
    ctx.fillRect(w * 0.60, h * 0.36, w * 0.14, 5);
  });

  // 2) UpperArm Sleeve Texture (matching linen weave + cuff band)
  const sleeveTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = priHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.05);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(255,255,255,0.06)');
    g.addColorStop(0.8, 'rgba(0,0,0,0.04)');
    g.addColorStop(1.0, 'rgba(20,18,16,0.18)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Crisp dark-brown sleeve cuff trim
    ctx.fillStyle = accHex;
    ctx.fillRect(0, h - 24, w, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let x = 4; x < w; x += 14) ctx.fillRect(x, h - 18, 7, 2);
  });

  // 3) LowerTorso Pants + Leather Belt & Gold Buckle Texture
  const beltPantsTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = secHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.045);

    // Subtle denim/twill vertical highlight & shadow
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(0,0,0,0.22)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.04)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Wrap-around dark leather belt at waist top
    ctx.fillStyle = '#4a3222';
    ctx.fillRect(0, 6, w, 34);
    ctx.fillStyle = '#6b4932';
    ctx.fillRect(0, 10, w, 8);
    ctx.fillStyle = '#2e1e14';
    ctx.fillRect(0, 36, w, 4);

    // Belt loops
    [0.12, 0.34, 0.66, 0.88].forEach((bx) => {
      ctx.fillStyle = '#23262d';
      ctx.fillRect(w * bx - 5, 4, 10, 40);
    });

    // Front-center metallic brass belt buckle (u = 0.42..0.58)
    ctx.fillStyle = '#c89b52';
    ctx.fillRect(w * 0.42, 4, w * 0.16, 38);
    ctx.fillStyle = '#f2d38c';
    ctx.fillRect(w * 0.43, 6, w * 0.14, 6);
    ctx.fillStyle = '#3b2619';
    ctx.fillRect(w * 0.455, 13, w * 0.09, 20);
    ctx.fillStyle = '#e5be70';
    ctx.fillRect(w * 0.49, 13, 6, 20);

    // Front pocket stitch lines
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(w * 0.28, h * 0.28); ctx.quadraticCurveTo(w * 0.32, h * 0.56, w * 0.25, h * 0.62);
    ctx.moveTo(w * 0.72, h * 0.28); ctx.quadraticCurveTo(w * 0.68, h * 0.56, w * 0.75, h * 0.62);
    ctx.stroke();
    ctx.setLineDash([]);
  });

  // 4) Trouser Leg Texture (twill weave, side seam stitch, knee shading & cuff)
  const trouserTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = secHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.045);

    // Soft knee/thigh tonal gradient
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0.0, 'rgba(0,0,0,0.14)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.05)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.20)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Vertical outer-seam double stitch
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(w * 0.10, 0); ctx.lineTo(w * 0.10, h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Folded cuff trim at ankle
    ctx.fillStyle = 'rgba(15,17,22,0.32)';
    ctx.fillRect(0, h - 22, w, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, h - 22, w, 3);
  });

  // 5) Leather Boot Texture (leather grain, dark sole trim & front laces)
  const bootTex = makeTex((ctx, w, h) => {
    ctx.fillStyle = accHex;
    ctx.fillRect(0, 0, w, h);
    addFabricWeave(ctx, w, h, 0.04);

    // Dark rubber/leather sole band at bottom
    ctx.fillStyle = '#2a2420';
    ctx.fillRect(0, h - 46, w, 46);
    ctx.fillStyle = '#473d36';
    ctx.fillRect(0, h - 48, w, 6);

    // Upper boot collar cuff
    ctx.fillStyle = '#634f3d';
    ctx.fillRect(0, 0, w, 34);

    // Front laces (u = 0.36..0.64)
    ctx.fillStyle = '#33251c';
    ctx.fillRect(w * 0.40, 32, w * 0.20, h * 0.44);
    ctx.fillStyle = '#e5d8c5';
    [0.18, 0.29, 0.40, 0.51].forEach((ly) => {
      ctx.fillRect(w * 0.41, h * ly, w * 0.18, 6);
    });
  });

  return { shirtTex, sleeveTex, beltPantsTex, trouserTex, bootTex };
}

