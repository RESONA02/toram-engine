// src/vfx_studio/refraction.js
// Screen-Space Grab-Pass Heat / Space-Tear Refraction renderer for WebGPU VFX Studio.
// Explicit bind group layout only (zero automatic pipeline layouts), zero per-frame allocations.

import { VERTEX_BUFFER_LAYOUT } from "./meshes.js";

export const REFRACT_FRAME_UNI_BYTES = 96; // mat4x4<f32> (64) + camPos vec4<f32> (16) + timeBg vec4<f32> (16)
export const REFRACT_LAYER_UNI_BYTES = 432; // 11 x vec4<f32> (color0..3, params0..6) + curve 16 x vec4<f32> (byte 176)
export const REFRACT_SCREEN_UNI_BYTES = 16; // vec4<f32>(screenW, screenH, invW, invH)

export const REFRACTION_WGSL = /* wgsl */ `
struct FrameUni {
  viewProj : mat4x4<f32>,
  camPos   : vec4<f32>,
  timeBg   : vec4<f32>,
};

struct LayerUni {
  color0  : vec4<f32>, // darkInk.rgb, hdrBoost
  color1  : vec4<f32>, // midTone.rgb, rampMode
  color2  : vec4<f32>, // brightEdge.rgb, coreBias
  color3  : vec4<f32>, // hotCore.rgb, alpha
  params0 : vec4<f32>, // radius, widthMul, life, spinDir
  params1 : vec4<f32>, // yawOff, roll, pitch, yOff
  params2 : vec4<f32>, // erosion, erosionSoft, distort, shapeId
  params3 : vec4<f32>, // scrollU, scrollV, fresnelPow, fresnelAmt
  params4 : vec4<f32>, // blendMode, darkness, packedMode, groundFade
  params5 : vec4<f32>, // seed, playTime, uvScaleU, uvScaleV
  params6 : vec4<f32>, // vtxDisp, burnWidth, rgbSplit, refractAmt
  curve   : array<vec4<f32>, 16>, // lifetime LUT: (scaleMul, alphaMul, erosionAdd, intensityMul), byte offset 176
};

struct RefractUni {
  screen : vec4<f32>, // x = width, y = height, z = 1/width, w = 1/height
};

@group(0) @binding(0) var<uniform> uFrame         : FrameUni;
@group(0) @binding(1) var<uniform> uLayer         : LayerUni;
@group(0) @binding(2) var          maskTex        : texture_2d<f32>;
@group(0) @binding(3) var          maskSamp       : sampler;
@group(0) @binding(4) var<uniform> uRefract       : RefractUni;
@group(0) @binding(5) var          opaqueSnapTex  : texture_2d<f32>;
@group(0) @binding(6) var          opaqueSnapSamp : sampler;

struct VOut {
  @builtin(position) pos         : vec4<f32>,
  @location(0)       uv          : vec2<f32>,
  @location(1)       worldPos    : vec3<f32>,
  @location(2)       worldNormal : vec3<f32>,
};

fn sampleCurve(t : f32) -> vec4<f32> {
  let x  = clamp(t, 0.0, 1.0) * 15.0;
  let i0 = u32(floor(x));
  let i1 = min(i0 + 1u, 15u);
  let fr = x - floor(x);
  return mix(uLayer.curve[i0], uLayer.curve[i1], fr);
}

fn rotX(p : vec3<f32>, a : f32) -> vec3<f32> {
  let c = cos(a);
  let s = sin(a);
  return vec3<f32>(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}

fn rotY(p : vec3<f32>, a : f32) -> vec3<f32> {
  let c = cos(a);
  let s = sin(a);
  return vec3<f32>(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}

fn rotZ(p : vec3<f32>, a : f32) -> vec3<f32> {
  let c = cos(a);
  let s = sin(a);
  return vec3<f32>(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}

fn safeNormalize3(v : vec3<f32>, fallback : vec3<f32>) -> vec3<f32> {
  let lenSq = dot(v, v);
  if (lenSq > 1e-8) {
    return v * inverseSqrt(lenSq);
  }
  return fallback;
}

fn safeNormalize2(v : vec2<f32>, fallback : vec2<f32>) -> vec2<f32> {
  let lenSq = dot(v, v);
  if (lenSq > 1e-8) {
    return v * inverseSqrt(lenSq);
  }
  return fallback;
}

fn safePow(x : f32, e : f32) -> f32 {
  let base = max(x, 0.0);
  if (base <= 1e-6) {
    return 0.0;
  }
  return pow(base, max(e, 0.001));
}

fn hash21(p : vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

fn valueNoise(p : vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbmNoise(p : vec2<f32>) -> f32 {
  var v = 0.0;
  var amp = 0.5;
  var q = p;
  for (var i = 0; i < 3; i = i + 1) {
    v += amp * valueNoise(q);
    q = q * 2.03 + vec2<f32>(17.1, 9.2);
    amp *= 0.5;
  }
  return clamp(v, 0.0, 1.0);
}

@vertex
fn vsMain(
  @location(0) pos    : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) uv     : vec2<f32>
) -> VOut {
  var o : VOut;
  let radius   = max(0.05, uLayer.params0.x);
  let widthMul = max(0.1, uLayer.params0.y);
  let life     = clamp(uLayer.params0.z, 0.0, 1.0);
  let snapLife = safePow(life, 0.48);
  let spin     = select(-1.0, 1.0, uLayer.params0.w >= 0.0);
  let yawOff   = uLayer.params1.x;
  let roll     = uLayer.params1.y;
  let pitch    = uLayer.params1.z;
  let yOff     = uLayer.params1.w;
  let shapeId  = uLayer.params2.w;

  // Dynamic spin curve tailored per shape category (matches shaders.js 1:1)
  var twist = life * 1.8 * spin;
  if (shapeId < 0.5) {
    // crescent
    twist = (snapLife * 1.45 - 0.52) * spin;
  } else if (shapeId < 1.5) {
    // swirl
    twist = life * 2.6 * spin;
  } else if (shapeId < 2.5) {
    // ring
    twist = life * 1.35 * spin;
  } else if (shapeId < 3.5) {
    // glow
    twist = life * 0.45 * spin;
  } else if (shapeId < 4.5) {
    // dome
    twist = snapLife * 0.95 * spin;
  } else if (shapeId < 5.5) {
    // cone (thrust spins around local Z before yaw/pitch/roll)
    twist = 0.0;
  } else {
    // arc_bolt
    twist = (snapLife * 1.65 - 0.42) * spin;
  }

  var p = pos * radius;
  var n = normal;

  if (shapeId < 0.5) {
    let zScale = 0.72 + 0.35 * widthMul;
    p = vec3<f32>(p.x, p.y, p.z * zScale);
    n = vec3<f32>(n.x, n.y, n.z / max(0.25, zScale));
  } else if (shapeId > 4.5 && shapeId < 5.5) {
    let zTwist = snapLife * 3.1 * spin;
    p = rotZ(p, zTwist);
    n = rotZ(n, zTwist);
    p.z += (snapLife - 0.25) * 0.55 * radius;
    let rScale = 0.55 + 0.45 * widthMul;
    p = vec3<f32>(p.x * rScale, p.y * rScale, p.z);
    n = vec3<f32>(n.x / max(0.25, rScale), n.y / max(0.25, rScale), n.z);
  } else if (shapeId > 1.5 && shapeId < 2.5) {
    let expScale = 0.78 + smoothstep(0.0, 1.0, life) * 0.42;
    p = vec3<f32>(p.x * expScale, p.y, p.z * expScale);
  } else if (shapeId > 3.5 && shapeId < 4.5) {
    let popScale = 0.88 + 0.12 * smoothstep(0.0, 0.35, snapLife);
    let hScale = (0.65 + 0.45 * widthMul) * popScale;
    p = vec3<f32>(p.x * popScale, p.y * hScale, p.z * popScale);
    n = vec3<f32>(n.x, n.y / max(0.25, hScale), n.z);
  }

  // Lifetime curve: scaleMul modulates radial expansion
  let cvV = sampleCurve(life);
  let cScale = clamp(cvV.x, 0.0, 4.0);
  if (shapeId > 1.5 && shapeId < 2.5) {
    p = vec3<f32>(p.x * cScale, p.y, p.z * cScale);
  } else {
    p = p * cScale;
  }

  p = rotY(p, twist);
  p = rotX(p, pitch);
  p = rotZ(p, roll);
  p = rotY(p, yawOff);
  p.y += yOff;

  n = rotY(n, twist);
  n = rotX(n, pitch);
  n = rotZ(n, roll);
  n = rotY(n, yawOff);

  let worldN = safeNormalize3(n, vec3<f32>(0.0, 1.0, 0.0));

  // Normal-extrusion vertex displacement matching shaders.js params6.x (vtxDisp)
  let vtxDisp = clamp(uLayer.params6.x, -0.5, 0.5);
  if (abs(vtxDisp) > 1e-4) {
    let scrollU  = uLayer.params3.x;
    let scrollV  = uLayer.params3.y;
    let seed     = uLayer.params5.x;
    let playTime = uLayer.params5.y;
    let uvScaleU = max(0.1, uLayer.params5.z);
    let uvScaleV = max(0.1, uLayer.params5.w);
    let seedOff  = vec2<f32>(fract(seed * 0.137), fract(seed * 0.293));
    let nUv = uv * vec2<f32>(uvScaleU, uvScaleV)
            - vec2<f32>(life * scrollU, life * scrollV * 0.35)
            + seedOff * 3.1;
    let dispNoise = (fbmNoise(nUv * 4.0 + vec2<f32>(-playTime * 1.1, playTime * 0.7)) - 0.5) * 2.0;
    let dispEnv = smoothstep(0.0, 0.12, snapLife) * (1.0 - smoothstep(0.75, 1.0, life));
    let tipGuard = smoothstep(0.0, 0.08, uv.x) * (1.0 - smoothstep(0.92, 1.0, uv.x));
    p = p + worldN * (dispNoise * vtxDisp * 0.28 * radius * dispEnv * tipGuard);
  }

  o.worldPos = p;
  o.worldNormal = worldN;
  o.uv = uv;
  o.pos = uFrame.viewProj * vec4<f32>(p, 1.0);
  return o;
}

@fragment
fn fsMain(in : VOut) -> @location(0) vec4<f32> {
  let refractAmt = clamp(uLayer.params6.w, 0.0, 2.0);
  let rgbSplit   = clamp(uLayer.params6.z, 0.0, 1.0);
  if (refractAmt <= 0.001 && rgbSplit <= 0.001) {
    discard;
  }

  let brightEdge = uLayer.color2.rgb;
  let hotCore    = uLayer.color3.rgb;
  let layerAlpha = clamp(uLayer.color3.w, 0.0, 2.0);

  let life        = clamp(uLayer.params0.z, 0.0, 1.0);
  let cvF         = sampleCurve(life);
  let snapLife    = safePow(life, 0.48);
  let erosion     = clamp(uLayer.params2.x, 0.0, 1.0);
  let erosionSoft = max(0.004, uLayer.params2.y);
  let distortAmt  = clamp(uLayer.params2.z, 0.0, 0.65);
  let shapeId     = uLayer.params2.w;

  let scrollU    = uLayer.params3.x;
  let scrollV    = uLayer.params3.y;
  let fresnelPow = max(0.25, uLayer.params3.z);
  let fresnelAmt = max(0.0, uLayer.params3.w);

  let packedMode = uLayer.params4.z;
  let groundFade = uLayer.params4.w;

  let seed     = uLayer.params5.x;
  let playTime = uLayer.params5.y;
  let uvScaleU = max(0.1, uLayer.params5.z);
  let uvScaleV = max(0.1, uLayer.params5.w);
  let burnWidth = clamp(uLayer.params6.y, 0.0, 1.0);

  let seedOff = vec2<f32>(
    fract(seed * 0.137),
    fract(seed * 0.293)
  );

  // Dual-scroll UV panners
  let baseUv = in.uv * vec2<f32>(uvScaleU, uvScaleV);
  let tFlow = life + playTime * 0.12;
  let uvB = vec2<f32>(
    fract(baseUv.x * 1.15 - tFlow * scrollU * 1.35 + seedOff.x),
    fract(baseUv.y * 1.15 - tFlow * scrollV * 0.85 + seedOff.y)
  );

  let texB = textureSampleLevel(maskTex, maskSamp, uvB, 0.0);
  let usePacked = packedMode >= 0.5;

  var distSample = vec2<f32>(0.0);
  if (usePacked) {
    distSample = vec2<f32>(texB.b - 0.5, texB.g - 0.5) * 2.0;
  } else {
    let n1 = valueNoise(baseUv * 5.2 + seedOff * 11.0 + vec2<f32>(-playTime * 1.1, playTime * 0.7));
    let n2 = valueNoise(baseUv * 6.7 + seedOff * 19.0 + vec2<f32>(playTime * 0.8, -playTime * 0.9));
    distSample = vec2<f32>(n1 - 0.5, n2 - 0.5) * 2.0;
  }

  let distortedUv = baseUv + distSample * distortAmt * (0.28 + 0.72 * life);
  let uvA = vec2<f32>(
    fract(distortedUv.x - life * scrollU),
    clamp(distortedUv.y - life * scrollV * 0.35, 0.002, 0.998)
  );

  let texA = textureSampleLevel(maskTex, maskSamp, uvA, 0.0);
  let maskVal = clamp(texA.r, 0.0, 1.0);

  var erodeNoise = 1.0;
  var bristleEdge = 0.0;
  if (usePacked) {
    let uvDetail = vec2<f32>(
      fract(distortedUv.x * 2.35 - life * scrollU * 1.65 + seedOff.x * 1.7),
      clamp(distortedUv.y * 1.65 - life * scrollV * 0.42, 0.002, 0.998)
    );
    let texD = textureSampleLevel(maskTex, maskSamp, uvDetail, 0.0);
    let bristleA = clamp(mix(texA.a, texD.a, 0.55), 0.0, 1.0);
    erodeNoise = clamp(mix(texA.g, texB.g, 0.45), 0.0, 1.0);
    bristleEdge = smoothstep(0.26, 0.78, bristleA) * (1.0 - smoothstep(0.72, 0.98, maskVal));
  } else {
    let pNoise = fbmNoise(uvA * 7.5 + seedOff * 23.0 + vec2<f32>(-life * 2.4, life * 1.1));
    erodeNoise = clamp(0.28 + 0.72 * pNoise, 0.0, 1.0);
  }

  // Per-shape geometric visibility window matching shaders.js
  var win = 1.0;
  if (shapeId < 0.5) {
    let head = smoothstep(0.0, 0.26, snapLife) * 1.24;
    let tail = smoothstep(0.28, 1.0, life) * 1.02;
    let uWin = (1.0 - smoothstep(head - 0.16, head + 0.045, in.uv.x))
             * smoothstep(tail - 0.24, tail + 0.06, in.uv.x);
    let vWin = smoothstep(0.0, 0.13, in.uv.y) * (1.0 - smoothstep(0.86, 1.0, in.uv.y));
    win = uWin * vWin;
  } else if (shapeId < 1.5) {
    win = smoothstep(0.0, 0.16, in.uv.y) * (1.0 - smoothstep(0.84, 1.0, in.uv.y));
  } else if (shapeId < 2.5) {
    win = smoothstep(0.0, 0.18, in.uv.y) * (1.0 - smoothstep(0.80, 1.0, in.uv.y));
  } else if (shapeId < 3.5) {
    let d = length(in.uv - vec2<f32>(0.5)) * 2.0;
    win = safePow(max(0.0, 1.0 - d), 1.65);
  } else if (shapeId < 4.5) {
    let domeHead = smoothstep(0.0, 0.28, snapLife) * 1.18;
    let domeTail = smoothstep(0.36, 1.0, life) * 0.58;
    let vHead = 1.0 - smoothstep(domeHead - 0.22, domeHead + 0.06, in.uv.y);
    let vTail = smoothstep(domeTail - 0.22, domeTail + 0.08, in.uv.y);
    let vRim  = smoothstep(0.0, 0.11, in.uv.y) * (1.0 - smoothstep(0.76, 1.0, in.uv.y));
    win = vHead * vTail * vRim;
  } else if (shapeId < 5.5) {
    let head = smoothstep(0.0, 0.24, snapLife) * 1.24;
    let tail = smoothstep(0.30, 1.0, life) * 0.96;
    let vSweep = (1.0 - smoothstep(head - 0.18, head + 0.05, in.uv.y))
               * smoothstep(tail - 0.22, tail + 0.08, in.uv.y);
    let vFade = smoothstep(0.0, 0.09, in.uv.y) * (1.0 - smoothstep(0.72, 1.0, in.uv.y));
    win = vSweep * vFade;
  } else {
    let head = smoothstep(0.0, 0.22, snapLife) * 1.24;
    let tail = smoothstep(0.32, 1.0, life) * 0.95;
    let uSweep = (1.0 - smoothstep(head - 0.15, head + 0.045, in.uv.x))
               * smoothstep(tail - 0.22, tail + 0.06, in.uv.x);
    let uFade = smoothstep(0.0, 0.07, in.uv.x) * (1.0 - smoothstep(0.92, 1.0, in.uv.x));
    let vCore = 1.0 - abs(in.uv.y * 2.0 - 1.0);
    let flicker = 0.72 + 0.28 * sin(playTime * 38.0 + in.uv.x * 26.0 + seed * 1.7);
    win = uSweep * uFade * smoothstep(0.0, 0.45, vCore) * flicker;
  }

  let env = smoothstep(0.0, 0.09, snapLife) * (1.0 - smoothstep(0.68, 1.0, life)) * clamp(cvF.y, 0.0, 2.0);

  let thresh = clamp(erosion * 0.55 + smoothstep(0.42, 1.0, life) * (0.48 + 0.35 * erosion) - 0.12 + cvF.z, 0.0, 0.96);
  let erodeSignal = maskVal * (0.35 + 0.65 * erodeNoise) + bristleEdge * 0.14;
  let eroded = smoothstep(thresh - erosionSoft, thresh + erosionSoft, erodeSignal);

  // Cutting-edge bands: eroded lip + optional burn ribbon + razor inner ridge
  let contourFrame = clamp(smoothstep(0.04, 0.34, eroded) * (1.0 - smoothstep(0.42, 0.88, eroded)), 0.0, 1.0);
  let burnBand = clamp(
    smoothstep(thresh - erosionSoft, thresh + max(0.02, burnWidth * 0.28), erodeSignal) *
    (1.0 - smoothstep(thresh + max(0.02, burnWidth * 0.28), thresh + max(0.05, burnWidth * 0.62), erodeSignal)),
    0.0,
    1.0
  );
  let razorInner = clamp(
    smoothstep(0.52, 0.74, maskVal) * (1.0 - smoothstep(0.76, 0.96, maskVal)) * smoothstep(0.28, 0.80, win),
    0.0,
    1.0
  );

  // View-space Fresnel rim
  let N = safeNormalize3(in.worldNormal, vec3<f32>(0.0, 1.0, 0.0));
  let toCam = uFrame.camPos.xyz - in.worldPos;
  let V = safeNormalize3(toCam, vec3<f32>(0.0, 0.0, 1.0));
  let ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  let fresnel = clamp(safePow(max(0.0, 1.0 - ndotv), fresnelPow) * fresnelAmt, 0.0, 2.0);

  let floorSoft = smoothstep(-0.62, -0.35, in.worldPos.y);
  let floorNarrow = smoothstep(-0.66, -0.58, in.worldPos.y);
  let gFade = select(floorNarrow, floorSoft, groundFade > 0.5);

  let edgePeak = clamp(max(contourFrame, max(burnBand * 0.85, razorInner * 0.9)) + fresnel * 0.32, 0.0, 1.5);
  let rawAlpha = (eroded * 0.78 + edgePeak * 0.55) * win * env * clamp(layerAlpha, 0.15, 1.6) * gFade;
  let strengthGate = smoothstep(0.005, 0.22, refractAmt + rgbSplit);
  let finalAlpha = clamp(rawAlpha * strengthGate, 0.0, 0.92);
  if (finalAlpha < 0.006) {
    discard;
  }

  // Construct NaN-safe camera-aligned tangent basis to project world normal into screen UV offset
  let worldUp = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(V.y) > 0.96);
  let camRight = safeNormalize3(cross(worldUp, V), vec3<f32>(1.0, 0.0, 0.0));
  let camUp = safeNormalize3(cross(V, camRight), vec3<f32>(0.0, 1.0, 0.0));
  let normScreen = vec2<f32>(dot(N, camRight), -dot(N, camUp));

  // Heat / space-tear noise warp combined with normal-driven lens bend
  let heatNoise = vec2<f32>(
    fbmNoise(uvA * 6.5 + seedOff * 13.0 + vec2<f32>(playTime * 1.4, -playTime * 0.9)) - 0.5,
    fbmNoise(uvB * 7.2 + seedOff * 29.0 + vec2<f32>(-playTime * 1.1, playTime * 1.3)) - 0.5
  ) * 2.0;

  let screenSize = max(uRefract.screen.xy, vec2<f32>(1.0, 1.0));
  let aspectFix = vec2<f32>(clamp(screenSize.y * max(uRefract.screen.z, 1e-6), 0.25, 4.0), 1.0);

  // Radial shockwave ripple: expanding front measured from layer centre in world XZ, projected to screen
  let shockCenter = vec2<f32>(0.0, 0.0);
  let radial2 = in.worldPos.xz - shockCenter;
  let shockR = length(radial2) / max(0.05, uLayer.params0.x * clamp(cvF.x, 0.2, 4.0) * 1.15);
  let shockFront = smoothstep(0.0, 1.0, snapLife) * 1.15;
  let shockD = shockR - shockFront;
  let shockBand = exp(-shockD * shockD * 14.0);
  let shockRipple = sin(shockD * 26.0 - playTime * 6.0) * shockBand;
  let shockWeight = select(0.5, 1.0, shapeId > 1.5 && shapeId < 4.5);
  let radialDir3 = safeNormalize3(vec3<f32>(radial2.x, 0.0, radial2.y), vec3<f32>(1.0, 0.0, 0.0));
  let radialScreen = vec2<f32>(dot(radialDir3, camRight), -dot(radialDir3, camUp));
  let shockVec = radialScreen * shockRipple * shockWeight;

  let dirVec = normScreen * 0.72 + (distSample * 0.55 + heatNoise * 0.45) * 0.85 + shockVec * 0.95;
  let edgeGain = 0.35 + 1.15 * edgePeak + 0.45 * shockBand * shockWeight;
  let distortScale = refractAmt * 0.036 * edgeGain * env * win;
  let distortOffset = clamp(dirVec * aspectFix * distortScale, vec2<f32>(-0.08), vec2<f32>(0.08));

  // Screen-space UV of current fragment
  let baseScreenUv = in.pos.xy / screenSize;
  let centerUv = clamp(baseScreenUv + distortOffset, vec2<f32>(0.002), vec2<f32>(0.998));

  // Local RGB chromatic refraction split concentrated right along the cutting edge
  let splitDir = safeNormalize2(distortOffset, safeNormalize2(normScreen, vec2<f32>(1.0, 0.0)));
  let splitMag = rgbSplit * (0.12 + 0.88 * clamp(edgePeak + 0.5 * shockBand * shockWeight, 0.0, 1.0)) * env * win * 0.011;
  let splitOffset = clamp(splitDir * aspectFix * splitMag, vec2<f32>(-0.025), vec2<f32>(0.025));

  let snapUvR = clamp(centerUv + splitOffset, vec2<f32>(0.002), vec2<f32>(0.998));
  let snapUvG = centerUv;
  let snapUvB = clamp(centerUv - splitOffset, vec2<f32>(0.002), vec2<f32>(0.998));

  let sR = textureSampleLevel(opaqueSnapTex, opaqueSnapSamp, snapUvR, 0.0).r;
  let sG = textureSampleLevel(opaqueSnapTex, opaqueSnapSamp, snapUvG, 0.0).g;
  let sB = textureSampleLevel(opaqueSnapTex, opaqueSnapSamp, snapUvB, 0.0).b;

  var refrCol = clamp(vec3<f32>(sR, sG, sB), vec3<f32>(0.0), vec3<f32>(16.0));

  // Subtle cutting-edge specular tear sheen so space-tear reads over low-contrast dark scenes
  let tearTint = mix(brightEdge, hotCore, clamp(razorInner + burnBand * 0.5, 0.0, 1.0));
  let tearSheen = clamp(edgePeak * (refractAmt * 0.09 + rgbSplit * 0.14), 0.0, 0.35) * clamp(cvF.w, 0.0, 4.0) * env * win;
  refrCol = min(refrCol + tearTint * tearSheen, vec3<f32>(16.0));

  return vec4<f32>(refrCol, finalAlpha);
}
`;

export function createRefractionPass(device, hdrFormat = "rgba16float", depthFormat = "depth24plus") {
  const bgl = device.createBindGroupLayout({
    label: "vfx-refract-bgl",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 6, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    ],
  });

  const pipelineLayout = device.createPipelineLayout({
    label: "vfx-refract-pl",
    bindGroupLayouts: [bgl],
  });

  const module = device.createShaderModule({
    label: "vfx-refract-wgsl",
    code: REFRACTION_WGSL,
  });

  const pipeline = device.createRenderPipeline({
    label: "vfx-refract-pipe",
    layout: pipelineLayout,
    vertex: {
      module,
      entryPoint: "vsMain",
      buffers: VERTEX_BUFFER_LAYOUT,
    },
    fragment: {
      module,
      entryPoint: "fsMain",
      targets: [
        {
          format: hdrFormat,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "zero", dstFactor: "one", operation: "add" },
          },
        },
      ],
    },
    primitive: {
      topology: "triangle-list",
      cullMode: "none",
    },
    depthStencil: {
      format: depthFormat,
      depthWriteEnabled: false,
      depthCompare: "less-equal",
    },
  });

  const opaqueSnapSamp = device.createSampler({
    label: "vfx-refract-snap-samp",
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  });

  const screenData = new Float32Array(4);
  const refractUB = device.createBuffer({
    label: "vfx-refract-screen-ub",
    size: REFRACT_SCREEN_UNI_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  let lastW = -1;
  let lastH = -1;
  let destroyed = false;

  // Zero per-frame allocation bind-group cache: WeakMap<opaqueSnapView, WeakMap<layerUB, entry>>
  const bgCache = new WeakMap();

  function getBindGroup(opaqueSnapView, frameUB, layerUB, maskView, sampler) {
    let byLayer = bgCache.get(opaqueSnapView);
    if (!byLayer) {
      byLayer = new WeakMap();
      bgCache.set(opaqueSnapView, byLayer);
    }
    let entry = byLayer.get(layerUB);
    if (
      entry &&
      entry.frameUB === frameUB &&
      entry.maskView === maskView &&
      entry.sampler === sampler
    ) {
      return entry.bg;
    }

    const bg = device.createBindGroup({
      label: "vfx-refract-bg",
      layout: bgl,
      entries: [
        { binding: 0, resource: { buffer: frameUB } },
        { binding: 1, resource: { buffer: layerUB } },
        { binding: 2, resource: maskView },
        { binding: 3, resource: sampler },
        { binding: 4, resource: { buffer: refractUB } },
        { binding: 5, resource: opaqueSnapView },
        { binding: 6, resource: opaqueSnapSamp },
      ],
    });

    entry = { bg, frameUB, maskView, sampler };
    byLayer.set(layerUB, entry);
    return bg;
  }

  function updateScreenUniform(screenW, screenH) {
    const w = Number.isFinite(screenW) && screenW > 0 ? screenW : 1;
    const h = Number.isFinite(screenH) && screenH > 0 ? screenH : 1;
    if (w !== lastW || h !== lastH) {
      lastW = w;
      lastH = h;
      screenData[0] = w;
      screenData[1] = h;
      screenData[2] = 1.0 / w;
      screenData[3] = 1.0 / h;
      device.queue.writeBuffer(refractUB, 0, screenData);
    }
  }

  function draw(passEncoder, frameUB, opaqueSnapView, items, screenW, screenH) {
    if (destroyed || !passEncoder || !frameUB || !opaqueSnapView || !items || items.length === 0) {
      return;
    }

    updateScreenUniform(screenW, screenH);
    passEncoder.setPipeline(pipeline);

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it || !it.mesh || !it.layerUB || !it.maskView || !it.sampler) {
        continue;
      }
      const mesh = it.mesh;
      if (!mesh.vb || !mesh.ib || !mesh.count) {
        continue;
      }
      const bg = getBindGroup(opaqueSnapView, frameUB, it.layerUB, it.maskView, it.sampler);
      passEncoder.setBindGroup(0, bg);
      passEncoder.setVertexBuffer(0, mesh.vb);
      passEncoder.setIndexBuffer(mesh.ib, "uint16");
      passEncoder.drawIndexed(mesh.count, 1, 0, 0, 0);
    }
  }

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    refractUB.destroy();
  }

  return { draw, destroy };
}
