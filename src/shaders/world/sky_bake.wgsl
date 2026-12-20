// --- world/sky_bake.wgsl ---
// --- engine/uniforms.wgsl ---
struct FrameUniforms {
  viewProj      : mat4x4<f32>,
  invViewProj   : mat4x4<f32>,
  viewMat       : mat4x4<f32>,
  camPos        : vec4<f32>, // xyz = camera world pos, w = skyRotY
  camForward    : vec4<f32>, // xyz = normalized camera forward, w = frustumMargin
  sunDir        : vec4<f32>, // xyz = normalized sun dir, w = 0
  lightColor    : vec4<f32>, // rgb = light color, w = exposure (1.06)
  shadowTint    : vec4<f32>, // rgb = shadow tint, w = fogDensity (0.0038)
  fogColor      : vec4<f32>, // rgb = fog color (#868b8f), w = hasSceneShadow
  zoneTint      : vec4<f32>, // rgb = zone tint, w = elapsed seconds
  playerPos     : vec4<f32>, // xyz = player world pos, w = uTime (elapsed * 1.45)
  cullParams    : vec4<f32>, // x = totalTufts, y = cullDist, z = frustumCullEnabled, w = activePusherCount
  frustumPlanes : array<vec4<f32>, 6>, // Gribb-Hartmann normalized planes (nx, ny, nz, d)
};

struct PusherUniforms {
  pushers : array<vec4<f32>, 16>, // xy = xz world pos, z = radMul, w = airH
};

struct ShadowUniforms {
  lightViewProj0 : mat4x4<f32>, // Cascade 0 (tight ~13m around player)
  lightViewProj1 : mat4x4<f32>, // Cascade 1 (wide ~42m covering Ancient Tree & hills)
  shadowParams   : vec4<f32>,   // x = invMapSize, y = depthBias, z = shadowStrength (0.38), w = csmEnabled (1.0 or 0.0)
  extraParams    : vec4<f32>,   // x = heightFogEnabled (1.0 or 0.0), y = charShadowEnabled (1.0 or 0.0), z = csm0PerpRadiusSq, w = csm1PerpRadiusSq
};

@group(0) @binding(0) var<uniform> u : FrameUniforms;
@group(0) @binding(1) var sampRepeat : sampler;
@group(0) @binding(2) var sampClamp  : sampler;
@group(0) @binding(3) var<uniform> uPushers : PusherUniforms;
@group(0) @binding(4) var<uniform> uShadow : ShadowUniforms;
@group(0) @binding(5) var dirShadowMap : texture_depth_2d_array;
@group(0) @binding(6) var dirShadowSamp : sampler_comparison;
// --- engine/math_noise.wgsl ---
const PI : f32 = 3.14159265359;
const TAU : f32 = 6.28318530718;

fn hash21(p : vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.x, p.y, p.x) * 0.1031);
  p3 = p3 + vec3<f32>(dot(p3, p3.yzx + vec3<f32>(33.33)));
  return fract((p3.x + p3.y) * p3.z);
}

fn hash22(p : vec2<f32>) -> vec2<f32> {
  var p3 = fract(vec3<f32>(p.x, p.y, p.x) * vec3<f32>(0.1031, 0.1030, 0.0973));
  p3 = p3 + vec3<f32>(dot(p3, p3.yzx + vec3<f32>(33.33)));
  return fract((p3.xx + p3.yz) * p3.zy);
}

fn hash31(p_in : vec3<f32>) -> f32 {
  var p = fract(p_in * 0.1031);
  p = p + vec3<f32>(dot(p, p.yzx + vec3<f32>(33.33)));
  return fract((p.x + p.y) * p.z);
}

fn vnoise(p : vec2<f32>) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

fn fbm(p_in : vec2<f32>) -> f32 {
  var p = p_in;
  var sum = 0.0;
  var amp = 0.5;
  let rot = mat2x2<f32>(vec2<f32>(0.80, -0.60), vec2<f32>(0.60, 0.80));
  for (var i : i32 = 0; i < 4; i = i + 1) {
    sum = sum + amp * vnoise(p);
    p = rot * p * 2.03 + vec2<f32>(13.1, 7.7);
    amp = amp * 0.5;
  }
  return sum;
}

fn voronoi(p : vec2<f32>) -> vec2<f32> {
  let n = floor(p);
  let f = fract(p);
  var minDist = 1.0;
  var idVal = 0.0;
  for (var j : i32 = -1; j <= 1; j = j + 1) {
    for (var i : i32 = -1; i <= 1; i = i + 1) {
      let g = vec2<f32>(f32(i), f32(j));
      let o = hash22(n + g);
      let r = g + o - f;
      let d = dot(r, r);
      if (d < minDist) {
        minDist = d;
        idVal = o.x;
      }
    }
  }
  return vec2<f32>(sqrt(minDist), idVal);
}

fn vnoise3(p : vec3<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let uu = f * f * (3.0 - 2.0 * f);
  let n000 = hash31(i + vec3<f32>(0.0, 0.0, 0.0));
  let n100 = hash31(i + vec3<f32>(1.0, 0.0, 0.0));
  let n010 = hash31(i + vec3<f32>(0.0, 1.0, 0.0));
  let n110 = hash31(i + vec3<f32>(1.0, 1.0, 0.0));
  let n001 = hash31(i + vec3<f32>(0.0, 0.0, 1.0));
  let n101 = hash31(i + vec3<f32>(1.0, 0.0, 1.0));
  let n011 = hash31(i + vec3<f32>(0.0, 1.0, 1.0));
  let n111 = hash31(i + vec3<f32>(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, uu.x), mix(n010, n110, uu.x), uu.y),
    mix(mix(n001, n101, uu.x), mix(n011, n111, uu.x), uu.y),
    uu.z
  );
}

fn fbm7(p_in : vec3<f32>) -> f32 {
  var p = p_in;
  var val = 0.0;
  var amp = 0.50;
  for (var i : i32 = 0; i < 7; i = i + 1) {
    val = val + amp * vnoise3(p);
    p = p * 2.08 + vec3<f32>(13.7, -7.3, 9.1);
    amp = amp * 0.50;
  }
  return val;
}

fn fbm4(p_in : vec3<f32>) -> f32 {
  var p = p_in;
  var val = 0.0;
  var amp = 0.52;
  for (var i : i32 = 0; i < 4; i = i + 1) {
    val = val + amp * vnoise3(p);
    p = p * 2.04 + vec3<f32>(-5.2, 11.4, 3.8);
    amp = amp * 0.49;
  }
  return val;
}

// ACES Filmic tone mapping matching Three.js ACESFilmicToneMapping + sRGB output
fn acesFilmic(x_in : vec3<f32>) -> vec3<f32> {
  let x = pow(max(x_in, vec3<f32>(0.0001)), vec3<f32>(2.2));
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linearToSrgb(c : vec3<f32>) -> vec3<f32> {
  let cl = max(c, vec3<f32>(0.0001));
  return pow(cl, vec3<f32>(1.0 / 2.2));
}

struct SkyBakeOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid : u32) -> SkyBakeOut {
  var pts = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  let p = pts[vid];
  var out : SkyBakeOut;
  out.pos = vec4<f32>(p, 0.0, 1.0);
  out.uv = p * 0.5 + vec2<f32>(0.5, 0.5);
  return out;
}

// One-shot equirectangular monsoon sky dome bake (1:1 verbatim with reference bakeMat)
@fragment
fn fsMain(in : SkyBakeOut) -> @location(0) vec4<f32> {
  // Exact reference hex palette (baked linear into rgba8unorm; sky.wgsl applies Three.js r128 ACESFilmic + LinearToSRGB)
  let uZenith      = vec3<f32>(0.32157, 0.34118, 0.36078); // 0x52575c
  let uMidSky      = vec3<f32>(0.50980, 0.52941, 0.54510); // 0x82878b
  let uLowSky      = vec3<f32>(0.48627, 0.50980, 0.52941); // 0x7c8287
  let uHorizon     = vec3<f32>(0.43137, 0.45490, 0.47843); // 0x6e747a
  let uHorizonWarm = vec3<f32>(0.58039, 0.59608, 0.60000); // 0x949899
  let uCloudLit    = vec3<f32>(0.69020, 0.70588, 0.71373); // 0xb0b4b6
  let uCloudMid    = vec3<f32>(0.32941, 0.34902, 0.36863); // 0x54595e
  let uCloudShade  = vec3<f32>(0.10196, 0.11765, 0.14118); // 0x1a1e24
  let uCloudRim    = vec3<f32>(0.80392, 0.81569, 0.81569); // 0xcdd0d0

  let lon = (in.uv.x - 0.5) * TAU;
  let lat = (in.uv.y - 0.5) * PI;
  let d = normalize(vec3<f32>(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon)));
  let sun = normalize(u.sunDir.xyz);
  let h = clamp(d.y, 0.0, 1.0);
  let sunDot = max(dot(d, sun), 0.0);

  // Base vertical overcast dome gradient
  var sky = mix(uHorizon, uLowSky, smoothstep(0.0, 0.14, h));
  sky = mix(sky, uMidSky, smoothstep(0.14, 0.48, h));
  sky = mix(sky, uZenith, smoothstep(0.40, 0.94, h));

  // Soft misty silver-warm glow near horizon toward overcast sun direction
  let lowGlow = (1.0 - smoothstep(0.0, 0.34, h)) * (0.45 + 0.55 * pow(max(sunDot, 0.0001), 1.8));
  sky = mix(sky, uHorizonWarm, lowGlow * 0.50);

  if (d.y > 0.002) {
    let horizonFade = smoothstep(0.0, 0.032, d.y);
    let distHaze = 1.0 - smoothstep(0.0, 0.075, d.y);
    let projA = pow(max(d.y, 0.001), 0.78) + 0.32;
    let projB = pow(max(d.y, 0.001), 0.75) + 0.25;
    let projC = pow(max(d.y, 0.001), 0.72) + 0.20;

    // Layer A: Primary expansive billowing overcast monsoon sheet with silver-lined breaks (7-octave fbm7)
    let pA = vec3<f32>(d.x / projA, d.y * 0.42, d.z / projA) * 0.92;
    let wA = vec3<f32>(
      fbm4(pA * 0.9 + vec3<f32>(1.7, 0.4, 4.3)) - 0.5,
      0.0,
      fbm4(pA * 0.9 + vec3<f32>(6.2, -0.8, -2.1)) - 0.5
    );
    let pAW = pA + wA * 0.95;
    let macroN = fbm7(pAW);
    let fineWisp = fbm7(pAW * 2.8 + vec3<f32>(4.1, 1.2, -3.5));
    let cloudA = macroN * 0.72 + fineWisp * 0.28;

    let covA = smoothstep(0.24, 0.62, cloudA);
    let thickA = smoothstep(0.36, 0.78, cloudA);
    let litSample = fbm4(pAW + vec3<f32>(sun.x, 0.0, sun.z) * 0.22);
    let selfLit = clamp(0.56 - (litSample - macroN) * 2.1, 0.0, 1.0);

    var colA = mix(uCloudLit, uCloudMid, smoothstep(0.08, 0.54, thickA));
    colA = mix(colA, uCloudShade, smoothstep(0.42, 0.90, thickA * (1.16 - selfLit * 0.36)));
    let rimA = smoothstep(0.20, 0.42, cloudA) * (1.0 - smoothstep(0.42, 0.68, cloudA));
    colA = mix(colA, uCloudRim, rimA * 0.38);
    colA = mix(colA, uHorizon, distHaze * 0.14);
    sky = mix(sky, colA, covA * horizonFade * 0.95);

    // Layer B: Mid-altitude sculpted cumulus-stratus billows with strong lit-top vs dark-belly contrast
    let pB = vec3<f32>(d.x / projB, d.y * 0.55, d.z / projB) * 1.28 + vec3<f32>(3.4, 0.0, -1.8);
    let wB = vec3<f32>(
      fbm4(pB * 0.85 + vec3<f32>(2.3, 0.0, 5.1)) - 0.5,
      0.0,
      fbm4(pB * 0.85 + vec3<f32>(7.4, 0.0, 1.6)) - 0.5
    );
    let pBW = pB + wB * 0.68;
    let nB = fbm7(pBW);
    let covB = smoothstep(0.40, 0.72, nB);
    let sunB = fbm4(pBW + vec3<f32>(sun.x, 0.0, sun.z) * 0.18);
    let shadeB = clamp((sunB - nB + 0.36) * 2.0, 0.0, 1.0);

    var colB = mix(uCloudMid, uCloudShade * 0.90, smoothstep(0.14, 0.80, shadeB));
    colB = mix(colB, uCloudLit, (1.0 - shadeB) * 0.34);
    colB = mix(colB, uHorizon, distHaze * 0.16);
    sky = mix(sky, colB, smoothstep(0.04, 0.58, covB) * smoothstep(0.02, 0.18, d.y) * 0.80);

    // Layer C: Low brooding dark storm bellies drifting beneath the main canopy
    let pC = vec3<f32>(d.x / projC, d.y * 0.5, d.z / projC) * 2.25 + vec3<f32>(-4.2, 0.0, 6.1);
    let wC = fbm4(pC * 1.1 + vec3<f32>(1.3, 0.0, -2.7)) - 0.5;
    let nC = fbm7(pC + vec3<f32>(wC * 0.6, 0.0, -wC * 0.45));
    let maskC = smoothstep(0.56, 0.74, nC);
    var colC = mix(uCloudShade * 1.04, uCloudMid * 0.80, smoothstep(0.56, 0.82, nC) * 0.48);
    colC = mix(colC, uHorizon, distHaze * 0.16);
    let bandC = smoothstep(0.012, 0.075, d.y) * (1.0 - smoothstep(0.42, 0.84, d.y));
    sky = mix(sky, colC, maskC * bandC * 0.76);
  }

  // Smooth misty horizon blend right at and below the skyline
  let lowBlend = 1.0 - smoothstep(-0.03, 0.022, d.y);
  sky = mix(sky, uHorizon, lowBlend * 0.90);

  return vec4<f32>(clamp(sky, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}