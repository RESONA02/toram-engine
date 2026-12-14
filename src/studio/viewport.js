import { state, studioRefs } from './state.js';

export const clock = new THREE.Clock();

// 2. THREE.JS STUDIO VIEWPORT & ANIME CEL SHADERS
// =========================================================
export const container = document.getElementById('viewport');
export const scene = new THREE.Scene();

export const STUDIO_FOG_COLOR = new THREE.Color(0x3e4148);
scene.fog = new THREE.FogExp2(0x3e4148, 0.048);

export const perspCamera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);
studioRefs.activeCamera = perspCamera;
export const orthoCamera = new THREE.OrthographicCamera(-1.2, 1.2, 1.2, -1.2, 0.1, 400);
export const camTargetY = 0.92;
export const camLerp = {
  active: false,
  theta: 0.22,
  phi: 1.32,
  dist: 3.9,
  target: new THREE.Vector3(0, camTargetY, 0),
  curTarget: new THREE.Vector3(0, camTargetY, 0)
};
export const CAM_VIEWS = ['Persp', 'Front', 'Side', 'Back', 'Top', 'Quad'];
export const cageGroup = new THREE.Group();
scene.add(cageGroup);

export const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

export const LIGHT_PRESETS = [
  { name: 'Studio', dir: new THREE.Vector3(-0.48, 0.52, 0.70).normalize(), rim: new THREE.Color(0x93c5fd), shadowTint: new THREE.Color(0xc2bed1) },
  { name: 'Sunset', dir: new THREE.Vector3(0.68, 0.38, 0.62).normalize(), rim: new THREE.Color(0xfdba74), shadowTint: new THREE.Color(0xcbb3be) },
  { name: 'Cool',   dir: new THREE.Vector3(-0.62, 0.60, 0.50).normalize(), rim: new THREE.Color(0x60a5fa), shadowTint: new THREE.Color(0xb0bdd4) }
];

// Blender-Style Infinite Procedural Grid + Thick Atmospheric Horizon Fog
const studioGridMat = new THREE.ShaderMaterial({
  uniforms: {
    uFogColor:    { value: STUDIO_FOG_COLOR },
    uSubColor:    { value: new THREE.Color(0x4b4e57) },
    uMinorColor:  { value: new THREE.Color(0x575b64) },
    uMeterColor:  { value: new THREE.Color(0x6a6e78) },
    uMajorColor:  { value: new THREE.Color(0x828794) },
    uAxisXColor:  { value: new THREE.Color(0xe04656) }, // Blender Red (+X / -X)
    uAxisZColor:  { value: new THREE.Color(0x3a8af5) }, // Godot/Three Blue (+Z / -Z)
    uFogDensity:  { value: 0.056 }
  },
  vertexShader: `
    varying vec3 vWorldPos;
    varying vec2 vLocalXZ;
    void main() {
      vLocalXZ = position.xy;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform vec3 uFogColor;
    uniform vec3 uSubColor;
    uniform vec3 uMinorColor;
    uniform vec3 uMeterColor;
    uniform vec3 uMajorColor;
    uniform vec3 uAxisXColor;
    uniform vec3 uAxisZColor;
    uniform float uFogDensity;
    varying vec3 vWorldPos;
    varying vec2 vLocalXZ;

    float gridLine(vec2 coord, float stepSize, float widthPx) {
      vec2 scaled = coord / stepSize;
      vec2 deriv = max(fwidth(scaled), vec2(0.0001));
      vec2 distToLine = abs(fract(scaled - 0.5) - 0.5) / deriv;
      float line = 1.0 - min(min(distToLine.x, distToLine.y) / widthPx, 1.0);
      // Anti-moire damping when cells shrink below ~2px at grazing horizon angles
      float nyquist = smoothstep(0.65, 0.08, max(deriv.x, deriv.y));
      return line * nyquist;
    }

    void main() {
      vec2 coord = vWorldPos.xz;
      vec3 toCam = cameraPosition - vWorldPos;
      float dist = length(toCam);
      vec3 viewDir = toCam / max(dist, 0.0001);

      // Multi-scale Blender grid: 0.1m close-up sub-grid, 0.5m cells, 1.0m meters, 5.0m major blocks
      float subFade = smoothstep(6.5, 1.8, dist);
      float gSub   = gridLine(coord, 0.1, 0.95) * 0.28 * subFade;
      float gMinor = gridLine(coord, 0.5, 1.05) * 0.50;
      float gMeter = gridLine(coord, 1.0, 1.12) * 0.72;
      float gMajor = gridLine(coord, 5.0, 1.25) * 0.90;

      // Infinite crisp Blender-style colored origin axes (X = Red, Z = Blue)
      vec2 axisDeriv = max(fwidth(coord), vec2(0.0001));
      float xAxis = (1.0 - min(abs(coord.y) / (axisDeriv.y * 1.7), 1.0)) * smoothstep(0.75, 0.06, axisDeriv.y);
      float zAxis = (1.0 - min(abs(coord.x) / (axisDeriv.x * 1.7), 1.0)) * smoothstep(0.75, 0.06, axisDeriv.x);

      // Thick atmospheric fog curves (lines dissolve smoothly into dense mist toward horizon)
      float fogLin = 1.0 - exp(-pow(max(0.0, dist - 2.2) * uFogDensity, 1.55));
      float axisFog = 1.0 - exp(-pow(max(0.0, dist - 3.5) * (uFogDensity * 0.78), 1.48));
      float planeRadius = length(vLocalXZ);
      float edgeFade = smoothstep(168.0, 88.0, planeRadius);
      float angleFade = smoothstep(0.008, 0.12, abs(viewDir.y));

      // Combine grid hierarchy color & alpha
      vec3 lineCol = uSubColor;
      float lineAlpha = gSub;

      if (gMinor > lineAlpha) {
        lineCol = mix(lineCol, uMinorColor, gMinor);
        lineAlpha = max(lineAlpha, gMinor);
      }
      if (gMeter > 0.01) {
        lineCol = mix(lineCol, uMeterColor, gMeter);
        lineAlpha = max(lineAlpha, gMeter);
      }
      if (gMajor > 0.01) {
        lineCol = mix(lineCol, uMajorColor, gMajor);
        lineAlpha = max(lineAlpha, gMajor);
      }

      // Blend grid lines into thick fog color + attenuate opacity
      lineCol = mix(lineCol, uFogColor, fogLin * 0.82);
      lineAlpha *= (1.0 - fogLin) * angleFade * edgeFade;

      // Layer colored X / Z axes cleanly on top of grey grid lines
      float axisStrength = max(xAxis, zAxis);
      if (axisStrength > 0.001) {
        vec3 axisCol = xAxis >= zAxis ? uAxisXColor : uAxisZColor;
        axisCol = mix(axisCol, uFogColor, axisFog * 0.72);
        float axisAlpha = axisStrength * (1.0 - axisFog) * smoothstep(0.005, 0.08, abs(viewDir.y)) * edgeFade;
        lineCol = mix(lineCol, axisCol, clamp(axisStrength * 1.15, 0.0, 1.0));
        lineAlpha = max(lineAlpha, axisAlpha);
      }

      // Visible thick low-lying atmospheric horizon mist veil (only when viewing from above ground)
      float aboveGround = smoothstep(-0.02, 0.18, cameraPosition.y);
      float mistDensity = smoothstep(4.5, 24.0, dist) * 0.76 * edgeFade * aboveGround;

      float outAlpha = clamp(max(lineAlpha, mistDensity), 0.0, 1.0);
      if (outAlpha < 0.003) discard;

      vec3 outCol = mix(uFogColor, lineCol, clamp(lineAlpha / max(outAlpha, 0.001), 0.0, 1.0));
      gl_FragColor = vec4(outCol, outAlpha);
    }
  `,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  extensions: { derivatives: true }
});

const studioGridGeo = new THREE.PlaneGeometry(360, 360, 1, 1);
export const studioGrid = new THREE.Mesh(studioGridGeo, studioGridMat);
studioGrid.rotation.x = -Math.PI / 2;
studioGrid.position.y = -0.002;
studioGrid.renderOrder = 1;
studioGrid.frustumCulled = false;
scene.add(studioGrid);

const floorShadowCanvas = document.createElement('canvas');
floorShadowCanvas.width = 128; floorShadowCanvas.height = 128;
const fctx = floorShadowCanvas.getContext('2d');
// Crisp 2-band Anime Cel Ground Shadow (sharp stylized oval, zero blurry 3D gradient!)
fctx.clearRect(0, 0, 128, 128);
fctx.fillStyle = 'rgba(10, 10, 18, 0.30)';
fctx.beginPath();
fctx.ellipse(64, 64, 52, 40, 0, 0, Math.PI * 2);
fctx.fill();
fctx.fillStyle = 'rgba(8, 8, 16, 0.40)';
fctx.beginPath();
fctx.ellipse(64, 64, 34, 24, 0, 0, Math.PI * 2);
fctx.fill();
const floorShadowTex = new THREE.CanvasTexture(floorShadowCanvas);
export const floorShadowMat = new THREE.MeshBasicMaterial({ map: floorShadowTex, transparent: true, depthWrite: false });
export const floorShadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), floorShadowMat);
floorShadowMesh.rotation.x = -Math.PI / 2;
floorShadowMesh.position.y = 0.002;
floorShadowMesh.renderOrder = 2;
scene.add(floorShadowMesh);

export const charRoot = new THREE.Group();
scene.add(charRoot);

export const allMeshes = [];

// Custom 2D-Illusion Anime Cel Shader (Face Shadow Smoothing + Hair Specular Ring + Rim Light)
// Studio Clay Sculpting Shader (ZBrush/Blender 3-point soft lighting for form inspection)
export function makeClayMat(colorHex) {
  const mat = new THREE.ShaderMaterial({
    wireframe: state.wireframe,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uFogColor: { value: STUDIO_FOG_COLOR },
      uFogDensity: { value: 0.052 }
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vFogDist;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        vFogDist = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vFogDist;
      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewDir);
        vec3 keyDir = normalize(vec3(-0.45, 0.65, 0.75));
        vec3 fillDir = normalize(vec3(0.75, 0.15, 0.45));
        vec3 bounceDir = normalize(vec3(0.0, -0.85, 0.35));

        float key = max(dot(N, keyDir), 0.0);
        float wrapKey = clamp((dot(N, keyDir) + 0.35) / 1.35, 0.0, 1.0);
        float fill = max(dot(N, fillDir), 0.0) * 0.28;
        float bounce = max(dot(N, bounceDir), 0.0) * 0.16;

        // Subtle soft specular sheen like matte sculpting clay
        vec3 H = normalize(keyDir + V);
        float spec = pow(max(dot(N, H), 0.0), 22.0) * 0.14;

        // Gentle rim + grazing silhouette clarity
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);
        float rim = fresnel * 0.16;

        vec3 lit = uColor * (0.20 + wrapKey * 0.72 + fill * 0.85 + bounce * 0.7);
        lit += vec3(0.96, 0.94, 0.90) * spec * 1.35;
        lit += vec3(0.80, 0.84, 0.90) * rim * 0.9;

        // Richer underside occlusion (under-bust, under-chin, under-glute)
        float ao = mix(0.68, 1.04, smoothstep(-0.7, 0.65, N.y));
        vec3 finalCol = lit * ao;
        float fogAmt = 1.0 - exp(-pow(max(0.0, vFogDist - 5.5) * uFogDensity, 1.5));
        finalCol = mix(finalCol, uFogColor, clamp(fogAmt, 0.0, 0.96));
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `
  });
  mat.userData.baseColor = colorHex;
  return mat;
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
      uUseMap: { value: map ? 1.0 : 0.0 },
      uFogColor: { value: STUDIO_FOG_COLOR },
      uFogDensity: { value: 0.052 }
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying float vFogDist;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(-mvPos.xyz);
        vFogDist = length(mvPos.xyz);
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
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vNormalView;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying float vFogDist;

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

        float fogAmt = 1.0 - exp(-pow(max(0.0, vFogDist - 5.5) * uFogDensity, 1.5));
        base = mix(base, uFogColor, clamp(fogAmt, 0.0, 0.96));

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
    uAspect: { value: 1.0 },
    uFogColor: { value: STUDIO_FOG_COLOR },
    uFogDensity: { value: 0.052 }
  },
  vertexShader: `
    uniform float uThickness;
    uniform float uAspect;
    varying float vFogDist;
    void main() {
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vFogDist = length(mvPos.xyz);
      vec4 clipPos = projectionMatrix * mvPos;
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
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    varying float vFogDist;
    void main() {
      float fogAmt = 1.0 - exp(-pow(max(0.0, vFogDist - 5.5) * uFogDensity, 1.5));
      vec3 col = mix(uColor, uFogColor, clamp(fogAmt, 0.0, 0.96));
      gl_FragColor = vec4(col, 1.0);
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
export function createFaceTexture(blinkOverride = false) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);

  ctx.fillStyle = 'rgba(244, 114, 182, 0.24)';
  ctx.beginPath(); ctx.ellipse(178, 174, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(334, 174, 22, 10, 0, 0, Math.PI * 2); ctx.fill();

  const expr = state.expression;

  function drawEye(cx, cy, color, isRight) {
    ctx.save();
    ctx.translate(cx, cy);

    if (blinkOverride || expr === 'Happy') {
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (expr === 'Happy' && !blinkOverride) {
        ctx.arc(0, 8, 22, Math.PI * 1.15, Math.PI * 1.85);
      } else {
        ctx.moveTo(-22, 4); ctx.quadraticCurveTo(0, 12, 22, 4);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    const hScale = expr === 'Surprised' ? 1.14 : state.eyeStyle === 'Sharp' ? 0.82 : state.eyeStyle === 'Droopy' ? 1.05 : state.eyeStyle === 'Cat' ? 0.92 : 1.0;
    const tilt = (expr === 'Angry' ? (isRight ? -0.22 : 0.22) : 0) + (state.eyeStyle === 'Sharp' ? (isRight ? -0.15 : 0.15) : state.eyeStyle === 'Droopy' ? (isRight ? 0.12 : -0.12) : 0);

    ctx.rotate(tilt);
    ctx.scale(1, hScale);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(0, 0, 26, 28, 0, 0, Math.PI * 2); ctx.fill();

    const grad = ctx.createLinearGradient(0, -24, 0, 24);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.45, color);
    grad.addColorStop(1, '#ffffff');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(0, 2, 18, 22, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#090d16';
    const pScale = expr === 'Surprised' ? 0.72 : 1.0;
    ctx.beginPath(); ctx.ellipse(0, 3, 8 * pScale, 10 * pScale, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(-7, -7, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(6, 9, 2.8, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 2, 27, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();

    // Eyebrow
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    if (expr === 'Angry') {
      ctx.moveTo(-22, isRight ? -34 : -44);
      ctx.lineTo(22, isRight ? -44 : -34);
    } else if (expr === 'Surprised') {
      ctx.moveTo(-20, -44); ctx.quadraticCurveTo(0, -52, 20, -44);
    } else {
      ctx.moveTo(-20, -36); ctx.quadraticCurveTo(0, -42, 20, -34);
    }
    ctx.stroke();

    ctx.restore();
  }

  const leftCol = state.leftEyeColor;
  const rightCol = state.oddEye ? state.rightEyeColor : state.leftEyeColor;
  drawEye(184, 138, leftCol, false);
  drawEye(328, 138, rightCol, true);

  ctx.fillStyle = 'rgba(150, 90, 70, 0.45)';
  ctx.beginPath(); ctx.arc(256, 174, 2.5, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = '#7c4a3a';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (expr === 'Happy') {
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(256, 192, 10, 0, Math.PI);
    ctx.fill();
    ctx.stroke();
  } else if (expr === 'Surprised') {
    ctx.ellipse(256, 198, 6, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (expr === 'Angry') {
    ctx.moveTo(244, 199); ctx.quadraticCurveTo(256, 192, 268, 199);
    ctx.stroke();
  } else if (state.faceStyle === 'Stoic') {
    ctx.moveTo(244, 196); ctx.lineTo(268, 196);
    ctx.stroke();
  } else {
    ctx.moveTo(245, 195); ctx.quadraticCurveTo(256, 200, 267, 195);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createGeometryByShape(shape) {
  switch ((shape || 'box').toLowerCase()) {
    case 'sphere': return new THREE.SphereGeometry(0.5, 12, 10);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1.0, 10);
    case 'cone': return new THREE.ConeGeometry(0.5, 1.0, 6);
    case 'octahedron': return new THREE.OctahedronGeometry(0.5, 0);
    case 'torus': return new THREE.TorusGeometry(0.4, 0.12, 8, 16);
    default: return new THREE.BoxGeometry(1, 1, 1);
  }
}

