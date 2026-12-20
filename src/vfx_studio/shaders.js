// src/vfx_studio/shaders.js
// AAA HDR stylized VFX layer shaders and explicit-layout WebGPU pipelines.
// Explicit bind group layouts only — no automatic pipeline layouts.

import { VERTEX_BUFFER_LAYOUT } from "./meshes.js";

export const FRAME_UNI_BYTES = 96; // mat4x4<f32> (64) + camPos vec4<f32> (16) + timeBg vec4<f32> (16)
export const CURVE_SAMPLES = 16;
export const CURVE_FLOAT_OFFSET = 44; // curve starts at float index 44 (byte 176)
export const CURVE_BYTE_OFFSET = 176;
export const LAYER_UNI_BYTES = 432; // 11 x vec4<f32> (176) + curve 16 x vec4<f32> (256)

// Writes the neutral curve (scaleMul, alphaMul, erosionAdd, intensityMul) = (1, 1, 0, 1) x 16
// into a Float32Array starting at float index `offset` (default CURVE_FLOAT_OFFSET).
export function fillDefaultCurve(f32, offset = CURVE_FLOAT_OFFSET) {
  for (let i = 0; i < CURVE_SAMPLES; i++) {
    const k = offset + i * 4;
    f32[k] = 1;
    f32[k + 1] = 1;
    f32[k + 2] = 0;
    f32[k + 3] = 1;
  }
  return f32;
}

export const LAYER_WGSL = /* wgsl */ `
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

@group(0) @binding(0) var<uniform> uFrame   : FrameUni;
@group(0) @binding(1) var<uniform> uLayer   : LayerUni;
@group(0) @binding(2) var          maskTex  : texture_2d<f32>;
@group(0) @binding(3) var          maskSamp : sampler;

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

fn safeNormalize(v : vec3<f32>, fallback : vec3<f32>) -> vec3<f32> {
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
  let seed     = uLayer.params5.x;
  let playTime = uLayer.params5.y;
  let vtxDisp  = clamp(uLayer.params6.x, -0.45, 0.65);

  // Dynamic spin curve tailored per shape category (anime snap-in easing)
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
    // Snappy forward thrust push over lifetime
    p.z += (snapLife - 0.25) * 0.55 * radius;
    let rScale = 0.55 + 0.45 * widthMul;
    p = vec3<f32>(p.x * rScale, p.y * rScale, p.z);
    n = vec3<f32>(n.x / max(0.25, rScale), n.y / max(0.25, rScale), n.z);
  } else if (shapeId > 1.5 && shapeId < 2.5) {
    // Ring expands crisply with lifetime
    let expScale = 0.78 + smoothstep(0.0, 1.0, life) * 0.42;
    p = vec3<f32>(p.x * expScale, p.y, p.z * expScale);
  } else if (shapeId > 3.5 && shapeId < 4.5) {
    // Dome subtle vertical stretch from widthMul + snap-in pop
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

  // Normal-extrusion vertex displacement: dynamic impact bulge + erosion pinch
  if (abs(vtxDisp) > 0.0005) {
    let arcBell    = sin(clamp(uv.x, 0.0, 1.0) * 3.14159);
    let bulgePulse = smoothstep(0.0, 0.22, snapLife) * (1.0 - smoothstep(0.35, 1.0, life) * 1.18);
    let wave       = 0.72 + 0.28 * sin(uv.x * 12.56637 - playTime * 10.0 + seed * 0.7);
    let nDir       = safeNormalize(n, vec3<f32>(0.0, 1.0, 0.0));
    p += nDir * (vtxDisp * arcBell * bulgePulse * wave);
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

  o.worldPos = p;
  o.worldNormal = safeNormalize(n, vec3<f32>(0.0, 1.0, 0.0));
  o.uv = uv;
  o.pos = uFrame.viewProj * vec4<f32>(p, 1.0);
  return o;
}

@fragment
fn fsMain(in : VOut) -> @location(0) vec4<f32> {
  let darkInk    = uLayer.color0.rgb;
  let cvF        = sampleCurve(clamp(uLayer.params0.z, 0.0, 1.0));
  let hdrBoost   = clamp(uLayer.color0.w, 0.0, 8.0) * clamp(cvF.w, 0.0, 4.0);
  let midTone    = uLayer.color1.rgb;
  let rampMode   = uLayer.color1.w;
  let brightEdge = uLayer.color2.rgb;
  let coreBias   = clamp(uLayer.color2.w, 0.05, 0.95);
  let hotCore    = uLayer.color3.rgb;
  let layerAlpha = clamp(uLayer.color3.w, 0.0, 2.0);

  let life        = clamp(uLayer.params0.z, 0.0, 1.0);
  let snapLife    = safePow(life, 0.48);
  let erosion     = clamp(uLayer.params2.x, 0.0, 1.0);
  let erosionSoft = max(0.004, uLayer.params2.y);
  let distortAmt  = clamp(uLayer.params2.z, 0.0, 0.65);
  let shapeId     = uLayer.params2.w;

  let scrollU    = uLayer.params3.x;
  let scrollV    = uLayer.params3.y;
  let fresnelPow = max(0.25, uLayer.params3.z);
  let fresnelAmt = max(0.0, uLayer.params3.w);

  let blendMode  = uLayer.params4.x;
  let darkness   = clamp(uLayer.params4.y, 0.0, 1.0);
  let packedMode = uLayer.params4.z;
  let groundFade = uLayer.params4.w;

  let seed     = uLayer.params5.x;
  let playTime = uLayer.params5.y;
  let uvScaleU = max(0.1, uLayer.params5.z);
  let uvScaleV = max(0.1, uLayer.params5.w);

  let burnWidth = clamp(uLayer.params6.y, 0.0, 0.35);
  let rgbSplit  = clamp(uLayer.params6.z, 0.0, 0.08);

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

  // Sample secondary / distortion channel first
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

  // Local per-slash chromatic aberration (prismatic fringing on additive layers)
  var splitFringe = vec3<f32>(0.0);
  if (rgbSplit > 0.001 && blendMode < 0.5) {
    let splitDir = safeNormalize(vec3<f32>(distSample.x + 0.65, distSample.y * 0.45, 0.0), vec3<f32>(1.0, 0.0, 0.0)).xy;
    let uvR = vec2<f32>(
      fract(uvA.x + splitDir.x * rgbSplit),
      clamp(uvA.y + splitDir.y * rgbSplit * 0.6, 0.002, 0.998)
    );
    let uvB = vec2<f32>(
      fract(uvA.x - splitDir.x * rgbSplit),
      clamp(uvA.y - splitDir.y * rgbSplit * 0.6, 0.002, 0.998)
    );
    let maskR = clamp(textureSampleLevel(maskTex, maskSamp, uvR, 0.0).r, 0.0, 1.0);
    let maskB = clamp(textureSampleLevel(maskTex, maskSamp, uvB, 0.0).r, 0.0, 1.0);
    let edgeR = max(0.0, maskR - maskVal);
    let edgeB = max(0.0, maskB - maskVal);
    let edgeG = abs(maskR - maskB) * 0.18;
    splitFringe = vec3<f32>(edgeR, edgeG, edgeB);
  }

  // Erosion noise & packed-A bristle/micro-spark edge detail with graceful fallback
  var erodeNoise = 1.0;
  var sparkDetail = 0.0;
  var bristleEdge = 0.0;
  if (usePacked) {
    let uvDetail = vec2<f32>(
      fract(distortedUv.x * 2.35 - life * scrollU * 1.65 + seedOff.x * 1.7),
      clamp(distortedUv.y * 1.65 - life * scrollV * 0.42, 0.002, 0.998)
    );
    let texD = textureSampleLevel(maskTex, maskSamp, uvDetail, 0.0);
    let bristleA = clamp(mix(texA.a, texD.a, 0.55), 0.0, 1.0);
    erodeNoise = clamp(mix(texA.g, texB.g, 0.45), 0.0, 1.0);
    sparkDetail = clamp(max(texA.a, texB.a * 0.85) * 0.68 + smoothstep(0.56, 0.94, texD.a) * 0.52, 0.0, 1.0);
    bristleEdge = smoothstep(0.26, 0.78, bristleA) * (1.0 - smoothstep(0.72, 0.98, maskVal));
  } else {
    let pNoise = fbmNoise(uvA * 7.5 + seedOff * 23.0 + vec2<f32>(-life * 2.4, life * 1.1));
    erodeNoise = clamp(0.28 + 0.72 * pNoise, 0.0, 1.0);
    let sp = fbmNoise(uvB * 14.0 + seedOff * 37.0);
    sparkDetail = smoothstep(0.62, 0.94, sp);
  }

  // Per-shape geometric visibility window with anime snap-in easing
  var win = 1.0;
  if (shapeId < 0.5) {
    // crescent: fast snap-in head sweep & clean tail erosion along U
    let head = smoothstep(0.0, 0.26, snapLife) * 1.24;
    let tail = smoothstep(0.28, 1.0, life) * 1.02;
    let uWin = (1.0 - smoothstep(head - 0.16, head + 0.045, in.uv.x))
             * smoothstep(tail - 0.24, tail + 0.06, in.uv.x);
    let vWin = smoothstep(0.0, 0.13, in.uv.y) * (1.0 - smoothstep(0.86, 1.0, in.uv.y));
    win = uWin * vWin;
  } else if (shapeId < 1.5) {
    // swirl: soft top/bottom fade
    win = smoothstep(0.0, 0.16, in.uv.y) * (1.0 - smoothstep(0.84, 1.0, in.uv.y));
  } else if (shapeId < 2.5) {
    // ring: inner/outer annulus feather
    win = smoothstep(0.0, 0.18, in.uv.y) * (1.0 - smoothstep(0.80, 1.0, in.uv.y));
  } else if (shapeId < 3.5) {
    // glow: radial disc falloff
    let d = length(in.uv - vec2<f32>(0.5)) * 2.0;
    win = safePow(max(0.0, 1.0 - d), 1.65);
  } else if (shapeId < 4.5) {
    // dome: seamless 360 snap-in elevation sweep + crisp equator lip
    let domeHead = smoothstep(0.0, 0.28, snapLife) * 1.18;
    let domeTail = smoothstep(0.36, 1.0, life) * 0.58;
    let vHead = 1.0 - smoothstep(domeHead - 0.22, domeHead + 0.06, in.uv.y);
    let vTail = smoothstep(domeTail - 0.22, domeTail + 0.08, in.uv.y);
    let vRim  = smoothstep(0.0, 0.11, in.uv.y) * (1.0 - smoothstep(0.76, 1.0, in.uv.y));
    win = vHead * vTail * vRim;
  } else if (shapeId < 5.5) {
    // cone: snappy thrust tip sweep & clean open-base erosion
    let head = smoothstep(0.0, 0.24, snapLife) * 1.24;
    let tail = smoothstep(0.30, 1.0, life) * 0.96;
    let vSweep = (1.0 - smoothstep(head - 0.18, head + 0.05, in.uv.y))
               * smoothstep(tail - 0.22, tail + 0.08, in.uv.y);
    let vFade = smoothstep(0.0, 0.09, in.uv.y) * (1.0 - smoothstep(0.72, 1.0, in.uv.y));
    win = vSweep * vFade;
  } else {
    // arc_bolt: razor electric ribbon with snap-in head sweep along U
    let head = smoothstep(0.0, 0.22, snapLife) * 1.24;
    let tail = smoothstep(0.32, 1.0, life) * 0.95;
    let uSweep = (1.0 - smoothstep(head - 0.15, head + 0.045, in.uv.x))
               * smoothstep(tail - 0.22, tail + 0.06, in.uv.x);
    let uFade = smoothstep(0.0, 0.07, in.uv.x) * (1.0 - smoothstep(0.92, 1.0, in.uv.x));
    let vCore = 1.0 - abs(in.uv.y * 2.0 - 1.0);
    let flicker = 0.72 + 0.28 * sin(playTime * 38.0 + in.uv.x * 26.0 + seed * 1.7);
    win = uSweep * uFade * smoothstep(0.0, 0.45, vCore) * flicker;
  }

  // Lifetime envelope with crisp anime snap-in attack
  let env = smoothstep(0.0, 0.09, snapLife) * (1.0 - smoothstep(0.68, 1.0, life)) * clamp(cvF.y, 0.0, 2.0);

  // Hard-edge stylized alpha erosion driven by life + params2.x + packed bristle breakup
  let thresh = clamp(erosion * 0.55 + smoothstep(0.42, 1.0, life) * (0.48 + 0.35 * erosion) - 0.12 + cvF.z, 0.0, 0.96);
  let erodeSignal = maskVal * (0.35 + 0.65 * erodeNoise) + bristleEdge * 0.14;
  let eroded = smoothstep(thresh - erosionSoft, thresh + erosionSoft, erodeSignal);

  // Super-heated dissolve burn line hugging the active erosion threshold
  let burnW = max(0.004, burnWidth);
  let burnBand = select(
    0.0,
    clamp(smoothstep(thresh - burnW, thresh, erodeSignal) * (1.0 - smoothstep(thresh, thresh + burnW, erodeSignal)) * 4.0, 0.0, 1.0),
    burnWidth > 0.002
  );
  let activeBurn = clamp(burnBand * smoothstep(0.02, 0.22, life) * win * env, 0.0, 1.0);

  // Crisp anime contour framing & razor inner-edge highlight masks
  let contourFrame = clamp(smoothstep(0.05, 0.36, eroded) * (1.0 - smoothstep(0.42, 0.84, eroded)), 0.0, 1.0);
  let razorInner = clamp(
    smoothstep(0.54, 0.74, maskVal) * (1.0 - smoothstep(0.76, 0.96, maskVal)) * smoothstep(0.32, 0.82, win),
    0.0,
    1.0
  );

  // View-space Fresnel rim highlight
  let N = safeNormalize(in.worldNormal, vec3<f32>(0.0, 1.0, 0.0));
  let V = safeNormalize(uFrame.camPos.xyz - in.worldPos, vec3<f32>(0.0, 0.0, 1.0));
  let ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  let fresnel = clamp(safePow(max(0.0, 1.0 - ndotv), fresnelPow) * fresnelAmt, 0.0, 2.0);

  // Optional soft ground fade
  // Soft floor intersection fade: full ramp when groundFade is on, always a narrow soft clamp near y = -0.60
  let floorSoft = smoothstep(-0.62, -0.35, in.worldPos.y);
  let floorNarrow = smoothstep(-0.66, -0.58, in.worldPos.y);
  let gFade = select(floorNarrow, floorSoft, groundFade > 0.5);

  let rawAlpha = (eroded * win * env + fresnel * win * env * 0.22 * (0.4 + 0.6 * eroded) + activeBurn * 0.55) * layerAlpha * gFade;
  let finalAlpha = clamp(rawAlpha, 0.0, 1.0);
  if (finalAlpha < 0.006) {
    discard;
  }

  // 4-stop stylized color ramp: darkInk -> midTone -> brightEdge -> hotCore
  let rBias = clamp(coreBias, 0.12, 0.88);
  var rampT = clamp(maskVal * 0.78 + erodeNoise * 0.18 + sparkDetail * 0.22 + fresnel * 0.35, 0.0, 1.0);
  if (rampMode > 0.5) {
    // High-contrast cel-stepped ink/anime quantization
    rampT = clamp(floor(rampT * 4.5 + 0.25) / 4.0, 0.0, 1.0);
  }
  let s1 = rBias * 0.52;
  let s2 = rBias;
  let s3 = mix(rBias, 1.0, 0.56);

  var rampCol = mix(darkInk, midTone, smoothstep(0.0, max(0.05, s1), rampT));
  rampCol = mix(rampCol, brightEdge, smoothstep(s1, max(s1 + 0.05, s2), rampT));
  rampCol = mix(rampCol, hotCore, smoothstep(s2, max(s2 + 0.05, s3), rampT));

  // Add subtle hot spark flecks & bristle highlights on high-detail pixels
  rampCol += hotCore * (sparkDetail * 0.34 + bristleEdge * 0.18);

  if (blendMode > 0.5) {
    // Alpha-ink mode: crisp sumi-e black/white high-contrast ink slash with dark contour frame
    let deepInk = vec3<f32>(0.012, 0.012, 0.018);
    let inkBody = mix(darkInk * (0.42 - 0.30 * darkness), deepInk, 0.48 + 0.48 * darkness);
    let framedBody = mix(inkBody, deepInk * 0.75, contourFrame * (0.55 + 0.35 * darkness));
    let edgeMask = clamp(smoothstep(0.70, 0.96, rampT) * 0.68 + razorInner * 0.62 + fresnel * 0.50, 0.0, 1.0);
    let inkRim = mix(midTone, hotCore, clamp(smoothstep(0.74, 0.98, rampT + fresnel * 0.28) + razorInner * 0.45, 0.0, 1.0));
    let burnInk = mix(brightEdge, hotCore, 0.72) * (activeBurn * 0.85 * (1.0 - darkness * 0.25));
    let outInk = mix(framedBody, inkRim, edgeMask * (1.0 - darkness * 0.30)) + burnInk;
    return vec4<f32>(max(outInk, vec3<f32>(0.0)) * finalAlpha, finalAlpha);
  }

  // Additive HDR mode: dark-ink contour framing + razor inner-edge highlight + burn line + RGB split
  let bloomWeight = mix(0.62, 1.0, smoothstep(0.28, 0.92, rampT + fresnel * 0.25));
  let contourAtten = mix(1.0, 0.48, contourFrame * 0.72);
  let razorCol = mix(brightEdge, hotCore, 0.68) * (razorInner * 0.58 * hdrBoost);
  let burnCol = mix(brightEdge, hotCore, 0.78) * (activeBurn * (1.25 * hdrBoost));
  let fringeCol = splitFringe * ((0.95 + 0.65 * fresnel) * hdrBoost * 1.15);
  let outHdr = rampCol * (hdrBoost * bloomWeight * contourAtten)
             + brightEdge * fresnel * (0.32 * hdrBoost)
             + razorCol
             + burnCol
             + fringeCol;
  return vec4<f32>(max(outHdr, vec3<f32>(0.0)) * finalAlpha, finalAlpha);
}
`;

export function createLayerPipelines(device, hdrFormat = "rgba16float", depthFormat = "depth24plus") {
  const layerBGL = device.createBindGroupLayout({
    label: "vfx-layer-bgl",
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "float" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
    ],
  });

  const pipelineLayout = device.createPipelineLayout({
    label: "vfx-layer-pl",
    bindGroupLayouts: [layerBGL],
  });

  const module = device.createShaderModule({
    label: "vfx-layer-wgsl",
    code: LAYER_WGSL,
  });

  const common = {
    layout: pipelineLayout,
    vertex: {
      module,
      entryPoint: "vsMain",
      buffers: VERTEX_BUFFER_LAYOUT,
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
  };

  const pipeAdd = device.createRenderPipeline({
    ...common,
    label: "vfx-layer-add",
    fragment: {
      module,
      entryPoint: "fsMain",
      targets: [
        {
          format: hdrFormat,
          blend: {
            color: { srcFactor: "one", dstFactor: "one", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
          },
        },
      ],
    },
  });

  const pipeAlpha = device.createRenderPipeline({
    ...common,
    label: "vfx-layer-alpha",
    fragment: {
      module,
      entryPoint: "fsMain",
      targets: [
        {
          format: hdrFormat,
          blend: {
            color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        },
      ],
    },
  });

  const sampRepeat = device.createSampler({
    label: "vfx-samp-repeat",
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "repeat",
    addressModeV: "repeat",
  });

  const sampClamp = device.createSampler({
    label: "vfx-samp-clamp",
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "repeat",
    addressModeV: "clamp-to-edge",
  });

  return { layerBGL, pipeAdd, pipeAlpha, sampRepeat, sampClamp };
}
