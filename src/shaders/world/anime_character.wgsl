// --- world/anime_character.wgsl ---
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
// --- engine/anime_lighting.wgsl ---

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

// 1:1 Interleaved Gradient Noise (IGN) for temporal 3D<->2D LOD dither & alpha-to-coverage
fn ignDither(fragCoord : vec2<f32>) -> f32 {
  return fract(52.9829189 * fract(dot(fragCoord, vec2<f32>(0.06711056, 0.00583715))));
}

// 1:1 makeAnimeMat cel shading: hybrid world/view light, warm SSS terminator, chromatic cool sky shadow, hemisphere GI & stepped rim
fn evalAnimeCel(
  albedo : vec3<f32>,
  N : vec3<f32>,
  V : vec3<f32>,
  L : vec3<f32>,
  shadowTint : vec3<f32>,
  lightCol : vec3<f32>,
  rimStrength : f32
) -> vec3<f32> {
  let NW = normalize(N);
  let VN = normalize((u.viewMat * vec4<f32>(NW, 0.0)).xyz);
  let Vview = normalize((u.viewMat * vec4<f32>(normalize(V), 0.0)).xyz);
  let Lworld = normalize(L);
  let Lview = normalize(vec3<f32>(Lworld.x * 0.85, Lworld.y * 0.75 + 0.25, abs(Lworld.z) + 0.55));

  let underStep = 1.0 - smoothstep(-0.38, -0.32, NW.y);
  let ndlWorld = dot(NW, Lworld);
  let ndlView = dot(VN, Lview);
  let ndl = mix(ndlWorld, ndlView, 0.36);

  let cel = smoothstep(-0.025, 0.030, ndl) * (1.0 - underStep * 0.85);
  let term = cel * (1.0 - cel) * 4.0 * (1.0 - underStep * 0.5);
  let deepStep = (1.0 - smoothstep(-0.46, -0.38, ndl)) * 0.42;

  let baseShadowTint = mix(vec3<f32>(0.58, 0.62, 0.72), max(shadowTint * 1.65, vec3<f32>(0.52, 0.56, 0.64)), 0.45);
  let hueShiftedTint = mix(baseShadowTint, baseShadowTint * vec3<f32>(0.88, 0.98, 1.14) + baseShadowTint * 0.08, 0.42);
  let shadowCol = albedo * hueShiftedTint;
  let deepShadowCol = shadowCol * 0.78;

  var base = mix(shadowCol, albedo, cel);
  base = base + albedo * vec3<f32>(0.16, 0.08, 0.035) * term;

  let groundBounce = clamp(-NW.y * 0.5 + 0.5, 0.0, 1.0) * (1.0 - cel) * 0.14;
  let skyBounce = clamp(NW.y * 0.5 + 0.5, 0.0, 1.0) * (1.0 - cel) * 0.08;
  base = base + albedo * (vec3<f32>(0.24, 0.38, 0.16) * groundBounce + mix(baseShadowTint, vec3<f32>(0.68, 0.82, 0.98), 0.45) * skyBounce);
  base = mix(base, deepShadowCol, clamp(underStep * 0.62 + deepStep * 0.48, 0.0, 0.74));

  let rim = pow(max(1.0 - max(dot(VN, Vview), 0.0), 0.0001), 3.0);
  let rimStep = smoothstep(0.56, 0.66, rim) * (0.35 + 0.65 * cel) * (1.0 - underStep) * rimStrength;
  let rimColor = mix(lightCol, vec3<f32>(0.84, 0.90, 0.98), 0.35);
  base = (base + rimColor * rimStep) * u.zoneTint.rgb;
  return base;
}

// 1:1 Height-aware Mie aerial perspective fog + toggleable Atmospheric Height Fog (monsoon valley mist)
fn evalAerialFog(col : vec3<f32>, worldPos : vec3<f32>, fogDepth : f32, L : vec3<f32>) -> vec3<f32> {
  let fd = u.shadowTint.w * fogDepth;
  let valleyMist = 0.0;
  let fogFactor = 0.0;
  var depthFogCol = mix(
    u.fogColor.rgb * vec3<f32>(0.90, 0.94, 1.02),
    u.fogColor.rgb * vec3<f32>(1.06, 1.07, 1.08),
    smoothstep(-2.0, 12.0, worldPos.y)
  );
  let viewRay = normalize(worldPos - u.camPos.xyz);
  let sunMie = pow(max(dot(viewRay, L), 0.0001), 6.0);
  depthFogCol = mix(depthFogCol, vec3<f32>(0.96, 0.92, 0.80), sunMie * 0.38 * smoothstep(18.0, 95.0, fogDepth));
  var outCol = mix(col, depthFogCol, fogFactor);

  if (uShadow.extraParams.x > 0.5) {
    let heightFactor = 1.0 - smoothstep(-1.5, 6.5, worldPos.y);
    let distFactor = smoothstep(14.0, 95.0, fogDepth);
    let drift = 0.85 + 0.15 * sin(worldPos.x * 0.045 + u.playerPos.w * 0.22) * cos(worldPos.z * 0.045 - u.playerPos.w * 0.18);
    let hFogAmt = clamp(heightFactor * distFactor * drift * 0.36, 0.0, 0.42);
    let valleyMistCol = mix(u.fogColor.rgb, vec3<f32>(0.76, 0.82, 0.85), 0.25);
    outCol = mix(outCol, valleyMistCol, hFogAmt);
  }
  return outCol;
}

// 1:1 Player + 16-slot uMonsterPushers grass parting displacement (returns vec3(dx, dy, dz))
fn evalGrassPushers(basePos : vec3<f32>, h : f32) -> vec3<f32> {
  var disp = vec3<f32>(0.0, 0.0, 0.0);

  // Hero / player parting
  let diff = basePos.xz - u.playerPos.xz;
  let pd = length(diff);
  let pPush = (1.0 - smoothstep(0.20, 1.35, pd)) * h;
  let pDir = diff / max(pd, 0.001);
  disp.x = disp.x + pDir.x * pPush * 0.55;
  disp.z = disp.z + pDir.y * pPush * 0.55;
  disp.y = disp.y - pPush * 0.24;

  // Monster / entity pushers (packed xz, radMul, airH)
  let count = min(u32(u.cullParams.w), 16u);
  if (count > 0u) {
    let distToCam = length(basePos - u.camPos.xyz);
    let monsterFade = 1.0 - smoothstep(24.0, 36.0, distToCam);
    if (monsterFade > 0.001) {
      var mPushXZ = vec2<f32>(0.0, 0.0);
      var mDrop = 0.0;
      for (var i : u32 = 0u; i < 16u; i = i + 1u) {
        if (i >= count) { break; }
        let mp = uPushers.pushers[i];
        let outerR = 1.42 * max(mp.z, 0.35);
        let dXZ = basePos.xz - mp.xy;
        let d = length(dXZ);
        if (d < outerR) {
          let groundGate = 1.0 - smoothstep(0.35, 1.45, mp.w);
          let w = (1.0 - smoothstep(0.18, outerR, d)) * 0.72 * groundGate * monsterFade * h;
          let dir = dXZ / max(d, 0.001);
          mPushXZ = mPushXZ + dir * w;
          mDrop = mDrop + w * 0.35;
        }
      }
      let mLen = length(mPushXZ);
      if (mLen > 0.92) {
        mPushXZ = mPushXZ * (0.92 / mLen);
      }
      disp.x = disp.x + mPushXZ.x;
      disp.z = disp.z + mPushXZ.y;
      disp.y = disp.y - min(mDrop, 0.42);
    }
  }
  return disp;
}

// 1:1 Bayer 4x4 ordered dither threshold matching game-style.js
fn bayer4x4(p : vec2<f32>) -> f32 {
  let c = floor(p - 4.0 * floor(p * 0.25));
  let cx2 = c.x - 2.0 * floor(c.x * 0.5);
  let cy2 = c.y - 2.0 * floor(c.y * 0.5);
  let q = cx2 * 2.0 + cy2;
  var b0 : f32 = 4.0;
  if (q < 0.5) {
    b0 = 0.0;
  } else if (q < 1.5) {
    b0 = 8.0;
  } else if (q < 2.5) {
    b0 = 12.0;
  }
  let c2 = floor(c * 0.5);
  let q2 = c2.x * 2.0 + c2.y;
  var b1 : f32 = 1.0;
  if (q2 < 0.5) {
    b1 = 0.0;
  } else if (q2 < 1.5) {
    b1 = 2.0;
  } else if (q2 < 2.5) {
    b1 = 3.0;
  }
  return (b0 + b1 + 0.5) / 16.0;
}

// 1:1 Camera-to-player capsule Bayer 4x4 occlusion dither
fn applyCameraPlayerOcclusion(worldPos : vec3<f32>, clipPosXY : vec2<f32>, enabled : bool) {
  if (!enabled) { return; }
  let camPos = u.camPos.xyz;
  let playerFocus = u.playerPos.xyz + vec3<f32>(0.0, 1.15, 0.0);
  let seg = playerFocus - camPos;
  let segLenSq = dot(seg, seg);
  if (segLenSq < 0.25) { return; }
  let toFrag = worldPos - camPos;
  let t = dot(toFrag, seg) / segLenSq;
  if (t > 0.06 && t < 0.94) {
    let closest = camPos + seg * t;
    var d = worldPos - closest;
    d.y = d.y * 0.72;
    let dist = length(d);
    let fade = smoothstep(0.35, 1.55, dist);
    if (fade < 0.999) {
      let endFade = smoothstep(0.06, 0.16, t) * (1.0 - smoothstep(0.84, 0.94, t));
      let visibility = mix(1.0, fade, endFade);
      if (visibility < bayer4x4(clipPosXY)) {
        discard;
      }
    }
  }
}

// Single-cascade PCF helper returning vec2(pcf, borderFade) via textureSampleCompareLevel
fn evalCascadePCF(
  biasPos : vec3<f32>,
  lightVP : mat4x4<f32>,
  layerIdx : i32,
  spreadScale : f32,
  use9Tap : bool
) -> vec2<f32> {
  let clip = lightVP * vec4<f32>(biasPos, 1.0);
  let ndc = clip.xyz / max(clip.w, 1e-6);

  let edgeDist = max(abs(ndc.x), abs(ndc.y));
  if (edgeDist >= 0.98 || ndc.z < 0.0 || ndc.z > 1.0) {
    return vec2<f32>(1.0, 0.0);
  }

  let uvRaw = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let zRef = clamp(ndc.z - uShadow.shadowParams.y, 0.0, 1.0);
  let spread = uShadow.shadowParams.x * spreadScale;

  var pcf = 1.0;
  if (use9Tap) {
    var sum = 0.0;
    for (var dy : i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx : i32 = -1; dx <= 1; dx = dx + 1) {
        let sampleUv = clamp(
          uvRaw + vec2<f32>(f32(dx) * spread, f32(dy) * spread),
          vec2<f32>(0.001, 0.001),
          vec2<f32>(0.999, 0.999)
        );
        sum = sum + textureSampleCompareLevel(dirShadowMap, dirShadowSamp, sampleUv, layerIdx, zRef);
      }
    }
    pcf = sum * (1.0 / 9.0);
  } else {
    let ht = spread * 0.7;
    let s0 = textureSampleCompareLevel(dirShadowMap, dirShadowSamp, clamp(uvRaw + vec2<f32>(-ht, -ht), vec2<f32>(0.001), vec2<f32>(0.999)), layerIdx, zRef);
    let s1 = textureSampleCompareLevel(dirShadowMap, dirShadowSamp, clamp(uvRaw + vec2<f32>( ht, -ht), vec2<f32>(0.001), vec2<f32>(0.999)), layerIdx, zRef);
    let s2 = textureSampleCompareLevel(dirShadowMap, dirShadowSamp, clamp(uvRaw + vec2<f32>(-ht,  ht), vec2<f32>(0.001), vec2<f32>(0.999)), layerIdx, zRef);
    let s3 = textureSampleCompareLevel(dirShadowMap, dirShadowSamp, clamp(uvRaw + vec2<f32>( ht,  ht), vec2<f32>(0.001), vec2<f32>(0.999)), layerIdx, zRef);
    pcf = (s0 + s1 + s2 + s3) * 0.25;
  }

  let borderFade = 1.0 - smoothstep(0.82, 0.98, edgeDist);
  return vec2<f32>(pcf, borderFade);
}

// 2-Cascade CSM directional shadow PCF (with 1-cascade fallback & zero-trade-off early-outs)
fn evalDirShadowPCF(worldPos : vec3<f32>, worldNormal : vec3<f32>) -> f32 {
  let strength = uShadow.shadowParams.z;
  if (strength <= 0.001) {
    return 1.0;
  }

  // Analytical bounding-cylinder check around sun ray through playerPos before mat4 muls & PCF
  let dPlayer = worldPos - u.playerPos.xyz;
  let sunProj = dot(dPlayer, u.sunDir.xyz);
  let perpSq = max(0.0, dot(dPlayer, dPlayer) - sunProj * sunProj);
  let c1RadSq = uShadow.extraParams.w;
  if (sunProj < -82.0 || sunProj > 62.0 || (c1RadSq > 0.0 && perpSq > c1RadSq)) {
    return 1.0;
  }

  let nLen = max(length(worldNormal), 1e-5);
  let biasPos = worldPos + (worldNormal / nLen) * 0.05;
  let toCam = worldPos - u.camPos.xyz;
  let camDistSq = dot(toCam, toCam);

  if (uShadow.shadowParams.w > 0.5) {
    let c0RadSq = uShadow.extraParams.z;
    if (c0RadSq <= 0.0 || perpSq <= c0RadSq) {
      let res0 = evalCascadePCF(biasPos, uShadow.lightViewProj0, 0, 3.6, true);
      if (res0.y >= 0.999) {
        return mix(1.0, res0.x, strength);
      }
      let res1 = evalCascadePCF(biasPos, uShadow.lightViewProj1, 1, 2.6, camDistSq <= 900.0);
      let pcf = mix(res1.x, res0.x, res0.y);
      let fade = max(res0.y, res1.y);
      return mix(1.0, pcf, fade * strength);
    }
    // Outside Cascade 0 cylinder: jump straight to Cascade 1 (skips Cascade 0 matmul & check)
    let res1 = evalCascadePCF(biasPos, uShadow.lightViewProj1, 1, 2.6, camDistSq <= 900.0);
    return mix(1.0, res1.x, res1.y * strength);
  }

  let res1 = evalCascadePCF(biasPos, uShadow.lightViewProj1, 1, 1.8, camDistSq <= 400.0);
  return mix(1.0, res1.x, res1.y * strength);
}

// --- engine/tbn_triplanar.wgsl ---
// ============================================================================
// WebGPU / WGSL Surface Shading Helpers
//   - perturbNormalCotangent: Schüler cotangent-frame bump perturbation
//   - evalTriplanarWeight:    Normalized 3-axis triplanar blend weights
//   - evalTriplanarColor:     Control-flow-safe triplanar texture sampling
//   - evalAnimeCavityCurvature: Anime crevice darkening, bevel rim & valley shadow
//
// Compliance notes:
//   - Zero `vec3` in uniform structs (pure stateless helper functions).
//   - Zero WGSL reserved keywords.
//   - Clamps power base and exponent to >= 1e-4 for numerical safety.
//   - `evalTriplanarColor` uses `textureSampleLevel` (safe in any control flow).
//   - `perturbNormalCotangent` evaluates `dpdx`/`dpdy` before any branch;
//     call it from uniform control flow in fragment shaders.
// ============================================================================

fn perturbNormalCotangent(
  N : vec3<f32>,
  wp : vec3<f32>,
  uv : vec2<f32>,
  dHdu : f32,
  dHdv : f32
) -> vec3<f32> {
  // Compute screen-space derivatives up front for uniform control flow.
  let dp1 = dpdx(wp);
  let dp2 = dpdy(wp);
  let duv1 = dpdx(uv);
  let duv2 = dpdy(uv);

  let nLen = length(N);
  if (nLen <= 1e-6) {
    return vec3<f32>(0.0, 1.0, 0.0);
  }
  let nUnit = N / nLen;

  // Schüler's cotangent frame (no precomputed vertex tangents required).
  let dp2perp = cross(dp2, nUnit);
  let dp1perp = cross(nUnit, dp1);

  let T = dp2perp * duv1.x + dp1perp * duv2.x;
  let B = dp2perp * duv1.y + dp1perp * duv2.y;

  let maxLenSq = max(dot(T, T), dot(B, B));
  if (maxLenSq <= 1e-10) {
    return nUnit;
  }

  let invMax = inverseSqrt(maxLenSq);
  let tFrame = T * invMax;
  let bFrame = B * invMax;

  let perturbed = nUnit - tFrame * dHdu - bFrame * dHdv;
  let pLen = length(perturbed);
  if (pLen <= 1e-6) {
    return nUnit;
  }
  return perturbed / pLen;
}

fn evalTriplanarWeight(N : vec3<f32>, sharpness : f32) -> vec3<f32> {
  let safeSharpness = max(sharpness, 1e-4);
  let wRaw = pow(max(abs(N), vec3<f32>(1e-4)), vec3<f32>(safeSharpness));
  let wSum = max(wRaw.x + wRaw.y + wRaw.z, 1e-6);
  return wRaw / wSum;
}

fn evalTriplanarColor(
  tex : texture_2d<f32>,
  samp : sampler,
  wp : vec3<f32>,
  N : vec3<f32>,
  scale : f32,
  sharpness : f32
) -> vec3<f32> {
  let w = evalTriplanarWeight(N, sharpness);
  let p = wp * scale;
  let cYZ = textureSampleLevel(tex, samp, p.yz, 0.0).rgb;
  let cXZ = textureSampleLevel(tex, samp, p.xz, 0.0).rgb;
  let cXY = textureSampleLevel(tex, samp, p.xy, 0.0).rgb;
  return cYZ * w.x + cXZ * w.y + cXY * w.z;
}

fn evalAnimeCavityCurvature(
  albedo : vec3<f32>,
  ao : f32,
  curvature : f32
) -> vec3<f32> {
  let clampedAo = clamp(ao, 0.0, 1.0);
  let creviceMask = 1.0 - clampedAo;

  // Cool slate-indigo crevice darkening where ao < 1.0.
  let creviceTint = mix(
    vec3<f32>(1.0, 1.0, 1.0),
    vec3<f32>(0.52, 0.56, 0.72),
    creviceMask * 0.78
  );
  var col = albedo * creviceTint;

  // Crisp cool-silver ridge highlight on convex bevels (curvature > 0.0).
  let ridge = smoothstep(0.08, 0.62, clamp(curvature, 0.0, 1.0));
  let ridgeColor = vec3<f32>(0.84, 0.90, 0.98);
  col = col + ridgeColor * (ridge * 0.24 * (0.35 + 0.65 * clampedAo));

  // Subtle inner shadow accent on concave fuller valleys (curvature < 0.0).
  let valley = smoothstep(0.06, 0.58, clamp(-curvature, 0.0, 1.0));
  let valleyTint = mix(
    vec3<f32>(1.0, 1.0, 1.0),
    vec3<f32>(0.62, 0.65, 0.80),
    valley * 0.55
  );
  col = col * valleyTint;

  return clamp(col, vec3<f32>(0.0), vec3<f32>(1.5));
}

// Shared Instanced Anime Character Shader (Hero, Monsters, NPCs)
// Exact 1:1 WebGPU port of makeAnimeMat (L1707-1899), inkShaderMat (L1900-1947),
// and SHARED_ANIME_UNIFORMS (L5007-5031) from toram_morning_hq_grass.html.
//
// Slot 0 (vertex, 24B): pos (vec3), normal (vec3)
// Slot 1 (instance, 96B): col0..col3 (mat4x4), baseColor (rgb + lodAlpha/alpha), matParams (rim, emissive, inkScale, matMode)
//   matParams.w encoding (100% backward compatible with 17_monsters_and_lod.js where w >= 0):
//     w < -0.5         => isFace (smooth ellipsoidal anime face proxy + warm skin shadow)
//     0.0 <= w <= 0.5  => Cloth / Armor / Monsters (optional subtle top highlight when w > 0.01)
//     0.5 < w <= 0.56  => isHair without gradient (e.g. crown hair, silky matte sheen only)
//     0.56 < w <= 1.5  => isHair with 3-stop crimson tip gradient + glazed clear-coat tips (full at w = 1.0)
//     w > 1.5          => isHair with gradient + uTipGlow enabled (exact glowMask * 0.86)

@group(1) @binding(0) var outfitTexArray : texture_2d_array<f32>;
@group(1) @binding(1) var weaponNormalTexArray : texture_2d_array<f32>;

struct CharVertIn {
  @location(0) pos       : vec3<f32>,
  @location(1) normal    : vec3<f32>,
  @location(2) uv        : vec2<f32>,
  @location(3) col0      : vec4<f32>,
  @location(4) col1      : vec4<f32>,
  @location(5) col2      : vec4<f32>,
  @location(6) col3      : vec4<f32>,
  @location(7) baseColor : vec4<f32>,
  @location(8) matParams : vec4<f32>,
};

struct CharOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) worldNorm     : vec3<f32>,
  @location(2) baseColor     : vec4<f32>,
  @location(3) matParams     : vec4<f32>,
  @location(4) localPos      : vec3<f32>,
  @location(5) fogDepth      : f32,
  @location(6) uv            : vec2<f32>,
  @location(7) localNorm     : vec3<f32>,
};

struct CharInkOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) fogDepth      : f32,
  @location(2) lodAlpha      : f32,
};

fn transformCharDir(in : CharVertIn, localDir : vec3<f32>) -> vec3<f32> {
  let sx2 = max(dot(in.col0.xyz, in.col0.xyz), 1e-8);
  let sy2 = max(dot(in.col1.xyz, in.col1.xyz), 1e-8);
  let sz2 = max(dot(in.col2.xyz, in.col2.xyz), 1e-8);
  let wn = in.col0.xyz * (localDir.x / sx2)
         + in.col1.xyz * (localDir.y / sy2)
         + in.col2.xyz * (localDir.z / sz2);
  let nLen = max(length(wn), 1e-6);
  return wn / nLen;
}

fn transformCharNormal(in : CharVertIn) -> vec3<f32> {
  return transformCharDir(in, in.normal);
}

fn swordH21(p_in : vec2<f32>) -> f32 {
  var p = fract(p_in * vec2<f32>(123.34, 456.21));
  p = p + vec2<f32>(dot(p, p + vec2<f32>(45.32)));
  return fract(p.x * p.y);
}

fn swordVNoise(p : vec2<f32>) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (vec2<f32>(3.0) - 2.0 * f);
  return mix(
    mix(swordH21(i), swordH21(i + vec2<f32>(1.0, 0.0)), f.x),
    mix(swordH21(i + vec2<f32>(0.0, 1.0)), swordH21(i + vec2<f32>(1.0, 1.0)), f.x),
    f.y
  );
}

fn swordFbm(p_in : vec2<f32>) -> f32 {
  var p = p_in;
  var v = 0.0;
  var a = 0.5;
  let rot = mat2x2<f32>(0.8, 0.6, -0.6, 0.8);
  for (var i = 0; i < 4; i = i + 1) {
    v = v + a * swordVNoise(p);
    p = rot * p * 2.05 + vec2<f32>(11.3, 7.7);
    a = a * 0.5;
  }
  return v;
}

fn evalCharShading(in : CharOut, receiveShadow : bool) -> vec3<f32> {
  let dp1Surf = dpdx(in.worldPos);
  let dp2Surf = dpdy(in.worldPos);
  let duv1Surf = dpdx(in.localPos.xy);
  let duv2Surf = dpdy(in.localPos.xy);
  let matMode = in.matParams.w;
  let isSword = matMode >= 9.5;
  let isFace = (matMode < -0.5) && (matMode > -1.5);
  let isTexCloth = matMode <= -1.5;
  let isHair = (matMode > 0.5) && !isSword;
  let tipGlow = (matMode > 1.5) && !isSword;

  var NW = normalize(in.worldNorm);
  let VN = normalize((u.viewMat * vec4<f32>(NW, 0.0)).xyz);
  let Vworld = normalize(u.camPos.xyz - in.worldPos);
  let Vview = normalize((u.viewMat * vec4<f32>(Vworld, 0.0)).xyz);

  // Next-Gen Hybrid Anime Cel-Shader (1:1 makeAnimeMat & SHARED_ANIME_UNIFORMS)
  // Exact reference uLightDir = normalize(0.52, 0.84, 0.56)
  let Lworld = normalize(vec3<f32>(0.52, 0.84, 0.56));
  let Lview = normalize(vec3<f32>(Lworld.x * 0.85, Lworld.y * 0.75 + 0.25, abs(Lworld.z) + 0.55));

  // Smooth underside cel step (clean crevices without dark chin artifacts)
  var underStep = 0.0;
  if (isFace) {
    underStep = (1.0 - smoothstep(-0.84, -0.78, NW.y)) * 0.18;
  } else {
    underStep = 1.0 - smoothstep(-0.38, -0.32, NW.y);
  }

  // Hybrid light evaluation: 64% grounded world-space form + 36% gentle camera-follow / smooth face proxy
  let ndlWorld = dot(NW, Lworld);
  let ndlView = dot(VN, Lview);
  var ndl = 0.0;
  if (isFace) {
    let faceN = normalize(vec3<f32>(VN.x * 0.78, VN.y * 0.42 + 0.18, max(0.32, VN.z)));
    ndl = mix(dot(faceN, Lview), ndlWorld, 0.28);
  } else {
    ndl = mix(ndlWorld, ndlView, 0.36);
  }

  // Crisp AA cel shadow boundary + Genshin-style warm SSS terminator band
  let underMul = select(0.85, 0.28, isFace);
  let cel = smoothstep(-0.025, 0.030, ndl) * (1.0 - underStep * underMul);
  let term = cel * (1.0 - cel) * 4.0 * (1.0 - underStep * 0.5);
  let deepMul = select(0.42, 0.0, isFace);
  let deepStep = (1.0 - smoothstep(-0.46, -0.38, ndl)) * deepMul;

  var albedo = in.baseColor.rgb;
  if (isTexCloth) {
    var layerIdx = i32(round(-matMode - 2.0));
    // For shirtTex (layer 0), show front V-neck/buttons/pocket only on front face; wrap clean woven sleeveTex on back/sides
    if (layerIdx == 0 && in.localNorm.z < 0.25) {
      layerIdx = 1;
    }
    let uvClamped = clamp(in.uv, vec2<f32>(0.002), vec2<f32>(0.998));
    albedo = textureSampleLevel(outfitTexArray, sampClamp, uvClamped, clamp(layerIdx, 0, 4), 0.0).rgb;
  }
  let tipColor = vec3<f32>(220.0 / 255.0, 38.0 / 255.0, 38.0 / 255.0); // #dc2626 crimson tips
  var gMix = 0.0;
  var coatMask = 0.0;
  let hairGradStrength = clamp((matMode - 0.5) * 2.0, 0.0, 1.0);
  let useHairGradient = isHair && hairGradStrength > 0.12;

  var swordDetailMask = 1.0;

  if (useHairGradient) {
    let uvY = clamp(in.localPos.y + 0.5, 0.0, 1.0);
    let gradientRatio = 0.52;
    let gradSpan = max(0.24, gradientRatio * 1.18);
    let rawT = clamp((gradSpan - uvY) / max(0.06, gradSpan - 0.02), 0.0, 1.0);
    let softT = smoothstep(0.0, 1.0, rawT) * hairGradStrength;
    let midTone = mix(albedo, tipColor, 0.55) * vec3<f32>(1.08, 0.78, 0.86) + tipColor * 0.12;
    let tipRich = mix(tipColor, tipColor * vec3<f32>(1.12, 0.96, 1.02), smoothstep(0.55, 1.0, softT));
    let bridge = smoothstep(0.0, 0.52, softT);
    let tipPhase = smoothstep(0.32, 1.0, softT);
    albedo = mix(mix(albedo, midTone, bridge), tipRich, tipPhase);
    gMix = softT;
    coatMask = smoothstep(0.16, 0.88, softT);
  } else if (isSword) {
    swordDetailMask = 1.0 - smoothstep(4.5, 11.0, in.fogDepth);
    if (swordDetailMask > 0.01) {
      let swordKind = matMode - 10.0;
      let pXY = in.localPos.xy;
      let pXZ = in.localPos.xz;
      var detailedAlbedo = albedo;
      var detailedNW = NW;
      if (swordKind < 0.5) {
        // 0: Folded Damascus Obsidian-Black Steel Core & Fuller + Cavity AO + Normal Perturbation
        let warp = swordFbm(vec2<f32>(pXY.x * 26.0, pXY.y * 9.5));
        let damascus = smoothstep(0.24, 0.78, sin((pXY.x * 62.0 + pXY.y * 14.0) + warp * 10.5) * 0.5 + 0.5);
        let brushY = swordVNoise(vec2<f32>(pXY.x * 165.0, pXY.y * 18.0));
        let microPit = smoothstep(0.74, 0.94, swordFbm(pXY * 46.0));
        let scratch = smoothstep(0.87, 0.98, swordVNoise(vec2<f32>(pXY.x * 26.0 + pXY.y * 18.0, pXY.y * 88.0)));
        let inRecess = smoothstep(0.008, 0.001, abs(in.localPos.z)) * smoothstep(0.18, 0.35, pXY.y);
        let guardAO = smoothstep(0.26, 0.14, pXY.y);
        let ao = 1.0 - clamp(inRecess * 0.22 + guardAO * 0.28, 0.0, 0.38);
        detailedAlbedo = albedo * (0.84 + damascus * 0.28 + (brushY - 0.5) * 0.11 - microPit * 0.20) * ao
                       + vec3<f32>(0.16, 0.19, 0.26) * scratch * 0.36;
        detailedNW = normalize(NW + vec3<f32>((damascus - 0.5) * 0.075, (brushY - 0.5) * 0.04, 0.0));
      } else if (swordKind < 1.5) {
        // 1: Whetstone-Honed Steel Bevels + Curved Crown Anisotropy + Hamon + Battle Wear
        let crownBlend = smoothstep(1.22, 1.46, pXY.y);
        let crownDir = vec2<f32>(pXY.x, max(pXY.y - 1.18, 0.01));
        let crownAng = atan2(crownDir.y, crownDir.x);
        let crownRad = length(crownDir);
        let grindStraight = swordVNoise(vec2<f32>(pXY.x * 18.0, pXY.y * 190.0));
        let grindCurved = swordVNoise(vec2<f32>(crownRad * 180.0, crownAng * 26.0));
        let grind = mix(grindStraight, grindCurved, crownBlend);
        let fineGrind = mix(
          sin(pXY.y * 340.0 + pXY.x * 45.0) * 0.5 + 0.5,
          sin(crownRad * 310.0 + crownAng * 18.0) * 0.5 + 0.5,
          crownBlend
        );
        let hamonWave = 0.08 + 0.045 * sin(pXY.y * 34.0) + 0.03 * swordFbm(pXY * 18.0);
        let hamonDist = abs(abs(pXY.x) - hamonWave) * 32.0;
        let hamonMask = exp(-(hamonDist * hamonDist)) * smoothstep(0.18, 0.30, pXY.y);
        let flareZone = smoothstep(0.95, 1.42, pXY.y);
        let battleScratch = smoothstep(0.89, 0.98, swordVNoise(vec2<f32>(pXY.x * 38.0 - pXY.y * 28.0, pXY.y * 62.0 + pXY.x * 22.0)));
        let edgeNick = smoothstep(0.92, 0.99, swordVNoise(vec2<f32>(pXY.x * 95.0, pXY.y * 115.0))) * flareZone;
        let patina = swordFbm(pXY * 28.0);
        detailedAlbedo = albedo * (0.85 + grind * 0.20 + fineGrind * 0.07 + (patina - 0.5) * 0.11 - edgeNick * 0.26)
                       + vec3<f32>(0.14, 0.17, 0.23) * (hamonMask * 0.26 + battleScratch * 0.34);
        detailedNW = normalize(NW + vec3<f32>(edgeNick * 0.08, (grind - 0.5) * 0.095 - battleScratch * 0.06, 0.0));
      } else if (swordKind < 2.5) {
        // 2: Hammered Forged Gunmetal Steel + Normal Perturbation
        let hammer = swordFbm(pXY * 52.0 + pXZ * 38.0);
        let pits = smoothstep(0.66, 0.92, swordVNoise(pXY * 95.0 + pXZ * 95.0));
        let brushed = swordVNoise(vec2<f32>(pXY.x * 90.0, pXY.y * 35.0));
        let creviceAO = smoothstep(0.06, 0.14, abs(pXY.x)) * 0.08;
        detailedAlbedo = albedo * (0.80 + hammer * 0.34 - pits * 0.20 + (brushed - 0.5) * 0.08 - creviceAO);
        detailedNW = normalize(NW + vec3<f32>((hammer - 0.5) * 0.13, (brushed - 0.5) * 0.09, 0.0));
      } else if (swordKind < 3.5) {
        // 3: Pebbled Matte-Black Wrapped Leather Grip + Normal Perturbation
        let pebble = swordVNoise(vec2<f32>(atan2(in.localPos.z, in.localPos.x) * 28.0, in.localPos.y * 150.0));
        let grain = swordFbm(vec2<f32>(in.localPos.x * 85.0, in.localPos.y * 95.0));
        let crease = smoothstep(0.60, 0.88, grain);
        detailedAlbedo = albedo * (0.75 + pebble * 0.36 - crease * 0.18);
        detailedNW = normalize(NW + vec3<f32>((pebble - 0.5) * 0.16, (grain - 0.5) * 0.11, 0.0));
      } else {
        // 4: Chiseled Forged Silver-Steel Engraving Crest + Normal Perturbation
        let chisel = swordVNoise(vec2<f32>(pXY.x * 115.0, pXY.y * 115.0));
        detailedAlbedo = albedo * (0.92 + chisel * 0.24);
        detailedNW = normalize(NW + vec3<f32>((chisel - 0.5) * 0.06, (chisel - 0.5) * 0.06, 0.0));
      }
      albedo = mix(albedo, detailedAlbedo, swordDetailMask);
      NW = normalize(mix(NW, detailedNW, swordDetailMask));
    }
  } else if (!isFace && !isHair && !isSword && matMode > 0.01) {
    // Subtle top highlight for cloth/armor/monsters/blades
    let topMask = smoothstep(-0.20, 0.50, in.localPos.y);
    albedo = albedo * (1.0 + topMask * matMode * 0.35);
  }

  // Exact reference SHARED_ANIME_UNIFORMS.uShadowTint / LIGHT_PRESETS[0].shadowTint = (0.56, 0.60, 0.78)
  let baseShadowTint = vec3<f32>(0.56, 0.60, 0.78);
  let skinShadowTint = mix(baseShadowTint, vec3<f32>(0.88, 0.72, 0.70), 0.55);
  let shadowDepth = 0.64;
  let hairShadowTint = mix(baseShadowTint * 0.72, baseShadowTint * 1.14, clamp((shadowDepth - 0.35) / 0.55, 0.0, 1.0));
  var activeShadowTint = baseShadowTint;
  if (isFace) {
    activeShadowTint = skinShadowTint;
  } else if (isHair) {
    activeShadowTint = hairShadowTint;
  }
  let hueShiftMix = select(0.42, 0.16, isFace);
  let hueShiftedTint = mix(activeShadowTint, activeShadowTint * vec3<f32>(0.88, 0.98, 1.14) + baseShadowTint * 0.08, hueShiftMix);
  var shadowCol = albedo * hueShiftedTint;
  if (useHairGradient) {
    shadowCol = mix(shadowCol, tipColor * vec3<f32>(0.42, 0.14, 0.22), coatMask * 0.52);
  }
  let deepShadowCol = shadowCol * 0.78;

  var base = mix(shadowCol, albedo, cel);

  // Subtle warm SSS terminator band along the lit-to-shadow transition (toned down on faces)
  let sssTint = select(vec3<f32>(0.16, 0.08, 0.035), vec3<f32>(0.08, 0.035, 0.02), isFace);
  base = base + albedo * sssTint * term;

  // Sky/Ground Hemisphere Bounce GI (meadow green underside bounce + cool sky top bounce in shadow)
  let giFaceScale = select(1.0, 0.42, isFace);
  let groundBounce = clamp(-NW.y * 0.5 + 0.5, 0.0, 1.0) * (1.0 - cel) * 0.14 * giFaceScale;
  let skyBounce = clamp(NW.y * 0.5 + 0.5, 0.0, 1.0) * (1.0 - cel) * 0.08 * giFaceScale;
  base = base + albedo * (
    vec3<f32>(0.24, 0.38, 0.16) * groundBounce
    + mix(baseShadowTint, vec3<f32>(0.68, 0.82, 0.98), 0.45) * skyBounce
  );
  base = mix(base, deepShadowCol, clamp(underStep * 0.62 + deepStep * 0.48, 0.0, 0.74));

  // Subtle silky-matte anime hair sheen + glossy glazed clear-coat tips
  if (isHair) {
    let hairSheen = 0.36;
    let highlightBoost = 0.25;
    let H = normalize(Lview + Vview);
    let ndh = max(dot(VN, H), 0.0);
    let spec = pow(max(0.0001, ndh), 22.0);
    let specStep = smoothstep(0.58, 0.84, spec) * cel * (1.0 - underStep) * hairSheen;
    base = base + (albedo * 0.14 + vec3<f32>(0.022, 0.028, 0.040)) * specStep * (0.28 + highlightBoost * 0.45);

    if (useHairGradient && coatMask > 0.01) {
      let coatTight = smoothstep(0.46, 0.68, pow(max(0.0001, ndh), 38.0));
      let coatSoft = smoothstep(0.26, 0.72, pow(max(0.0001, ndh), 11.0));
      let coatRim = smoothstep(0.42, 0.78, pow(max(0.0001, 1.0 - max(dot(VN, Vview), 0.0)), 2.4));
      let glazeTint = mix(tipColor * 1.25, vec3<f32>(1.0, 0.92, 0.90), 0.48);
      let rimGlaze = mix(tipColor * 1.15, vec3<f32>(1.0, 0.82, 0.84), 0.25);
      let litFactor = mix(0.28, 1.0, cel) * (1.0 - underStep * 0.65);
      base = base + glazeTint * (coatTight * 0.36 + coatSoft * 0.12) * coatMask * litFactor * (0.75 + highlightBoost * 0.6);
      base = base + rimGlaze * coatRim * coatMask * (0.16 + 0.18 * cel) * (0.80 + highlightBoost * 0.4);
    }

    // Optional uTipGlow (state.hairTipGlow = false by default in reference; enabled when matMode > 1.5)
    if (tipGlow && useHairGradient) {
      let glowMask = smoothstep(0.28, 0.92, gMix);
      let glowCol = mix(tipColor, vec3<f32>(1.0, 1.0, 1.0), 0.16 + highlightBoost * 0.24);
      base = mix(base, glowCol * (1.06 + highlightBoost * 0.32), glowMask * 0.86);
    }
  }

  // Forged-metal specular glint & diagonal brushed-steel sheen for Obsidian Ultra-Cleaver
  if (isSword) {
    let swordKind = matMode - 10.0;
    let isLeather = (swordKind >= 2.5) && (swordKind < 3.5);
    let metalMask = select(1.0, 0.18, isLeather);
    let tbnMaxSq = max(dot(cross(dp2Surf, NW), cross(dp2Surf, NW)), dot(cross(NW, dp1Surf), cross(NW, dp1Surf)));
    if (tbnMaxSq > 1e-10) {
      let tVec = cross(dp2Surf, NW) * duv1Surf.x + cross(NW, dp1Surf) * duv2Surf.x;
      let bVec = cross(dp2Surf, NW) * duv1Surf.y + cross(NW, dp1Surf) * duv2Surf.y;
      let invL = inverseSqrt(max(max(dot(tVec, tVec), dot(bVec, bVec)), 1e-10));
      var nLayer = 0;
      if (swordKind >= 0.5 && swordKind < 1.5) {
        nLayer = 1;
      } else if (swordKind >= 1.5 && swordKind < 2.5) {
        nLayer = 2;
      }
      let nUV = fract(in.localPos.xy * 3.8);
      let mapN = textureSampleLevel(weaponNormalTexArray, sampRepeat, nUV, nLayer, 0.0).rgb * 2.0 - vec3<f32>(1.0);
      let nStr = select(0.18, 0.04, isLeather) * (0.35 + 0.65 * swordDetailMask);
      NW = normalize(NW + (tVec * invL) * (mapN.x * nStr) + (bVec * invL) * (mapN.y * nStr));
    }
    let swordVN = normalize((u.viewMat * vec4<f32>(NW, 0.0)).xyz);
    let H = normalize(Lview + Vview);
    let ndh = max(dot(swordVN, H), 0.0);
    let specTight = pow(max(0.0001, ndh), 38.0) * (0.20 + in.matParams.x * 0.58) * metalMask;
    let diagCoord = in.localPos.y * 5.2 + in.localPos.x * 6.5 + dot(Vview, vec3<f32>(0.6, 0.4, 0.5)) * 1.4;
    let sheenBand = smoothstep(0.66, 0.94, sin(diagCoord) * 0.5 + 0.5) * smoothstep(0.28, 0.72, in.matParams.x) * metalMask;
    let brushedTint = mix(vec3<f32>(0.28, 0.34, 0.44), vec3<f32>(0.76, 0.84, 0.94), clamp(albedo.b * 1.4, 0.0, 1.0));
    // World-space morning sky/meadow reflection tint so blade integrates with the outdoor field
    let swordFres = pow(max(0.0001, 1.0 - max(dot(swordVN, Vview), 0.0)), 2.6) * metalMask;
    let envRefl = mix(vec3<f32>(0.24, 0.36, 0.22), vec3<f32>(0.74, 0.84, 0.96), clamp(NW.y * 0.5 + 0.5, 0.0, 1.0)) * (0.08 + swordFres * 0.28);
    base = base + envRefl + vec3<f32>(0.90, 0.95, 1.0) * specTight * (0.35 + 0.65 * cel) + brushedTint * sheenBand * 0.24;
  }

  // Crisp view-dependent Anime Rim Light hugging lit silhouette edges
  // Exact reference SHARED_ANIME_UNIFORMS.uRimColor / LIGHT_PRESETS[0].rim = 10859772 (#a5b4fc)
  let rim = pow(max(0.0001, 1.0 - max(dot(VN, Vview), 0.0)), 3.0);
  var rimWeight = 0.0;
  if (in.matParams.x > 0.001) {
    if (isFace) {
      rimWeight = 0.09;
    } else if (isHair) {
      rimWeight = 0.16;
    } else {
      rimWeight = 0.30 * clamp(in.matParams.x / 0.28, 0.65, 1.50);
    }
  }
  let rimStep = smoothstep(0.56, 0.66, rim) * (0.35 + 0.65 * cel) * (1.0 - underStep) * rimWeight;
  let rimColor = vec3<f32>(165.0 / 255.0, 180.0 / 255.0, 252.0 / 255.0);
  base = base + rimColor * rimStep;
  base = base * u.zoneTint.rgb;

  // Real-time directional shadow receiving (softened to preserve anime cel-shading & skin tone)
  if (receiveShadow && uShadow.extraParams.y > 0.5) {
    let charDirSh = evalDirShadowPCF(in.worldPos, NW);
    let softSh = mix(1.0, charDirSh, 0.36);
    let shTint = min(u.shadowTint.rgb * 1.18, vec3<f32>(1.0));
    base = mix(base * shTint, base, softSh);
  }

  // Emissive accents (monster glowing eyes, gauntlet clasp gem, blade sheen)
  base = base + in.baseColor.rgb * in.matParams.y;

  // Gentle aerial perspective fog only beyond 14m so close-up Hero stays 100% crisp
  let distFogMix = smoothstep(14.0, 42.0, in.fogDepth);
  let fogged = evalAerialFog(base, in.worldPos, in.fogDepth, normalize(u.sunDir.xyz));
  base = mix(base, fogged, distFogMix);

  return clamp(base, vec3<f32>(0.0), vec3<f32>(1.0));
}

@vertex
fn vsMain(in : CharVertIn) -> CharOut {
  let model = mat4x4<f32>(in.col0, in.col1, in.col2, in.col3);
  let wp = (model * vec4<f32>(in.pos, 1.0)).xyz;
  let wn = transformCharNormal(in);
  let mv = u.viewMat * vec4<f32>(wp, 1.0);

  var out : CharOut;
  out.clipPos   = u.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos  = wp;
  out.worldNorm = wn;
  out.baseColor = in.baseColor;
  out.matParams = in.matParams;
  out.localPos  = in.pos;
  out.fogDepth  = max(0.0, -mv.z);
  out.uv        = in.uv;
  out.localNorm = in.normal;
  return out;
}

@fragment
fn fsMain(in : CharOut) -> @location(0) vec4<f32> {
  if (in.baseColor.a < 0.999) {
    let d = ignDither(in.clipPos.xy);
    if (d >= in.baseColor.a) {
      discard;
    }
  }
  let mapped = evalCharShading(in, true);
  return vec4<f32>(mapped, 1.0);
}

// 1:1 inkShaderMat inverted-hull anime lineart pass (ultra-thin 0.0019, aspect-corrected, 18m-40m fade)
@vertex
fn vsInk(in : CharVertIn) -> CharInkOut {
  var out : CharInkOut;
  if (in.matParams.z <= 0.001) {
    out.clipPos  = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    out.worldPos = vec3<f32>(0.0, 0.0, 0.0);
    out.fogDepth = 0.0;
    out.lodAlpha = 0.0;
    return out;
  }

  let model = mat4x4<f32>(in.col0, in.col1, in.col2, in.col3);
  let wp = (model * vec4<f32>(in.pos, 1.0)).xyz;
  let mv = u.viewMat * vec4<f32>(wp, 1.0);
  var clipPos = u.viewProj * vec4<f32>(wp, 1.0);

  // Smoothly thin anime lineart to 0 between 18m-40m so 3D->2D LOD swap has zero outline pop
  let distFade = 1.0 - smoothstep(18.0, 40.0, clipPos.w);
  if (distFade < 0.005) {
    out.clipPos  = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    out.worldPos = wp;
    out.fogDepth = max(0.0, -mv.z);
    out.lodAlpha = 0.0;
    return out;
  }

  // Aspect-ratio correction derived directly from u.viewProj (row1Len / row0Len == width / height)
  let row0Len = length(vec3<f32>(u.viewProj[0].x, u.viewProj[1].x, u.viewProj[2].x));
  let row1Len = length(vec3<f32>(u.viewProj[0].y, u.viewProj[1].y, u.viewProj[2].y));
  let aspect = max(row1Len / max(row0Len, 0.0001), 0.25);

  // Pure smooth outward vertex normal (1:1 inkShaderMat; works cleanly on beveled boxes, spheres,
  // capped cylinders, concave torus rings, and tapered anime hair strands without inner-ring inversion)
  let worldOutDir = transformCharNormal(in);
  let projN = (u.viewProj * vec4<f32>(worldOutDir, 0.0)).xy;
  let lenN = length(projN);
  let width = 0.0019 * in.matParams.z;
  if (lenN > 0.0001) {
    let extrudeDir = projN / lenN;
    clipPos.x = clipPos.x + extrudeDir.x * (width / aspect) * clipPos.w * distFade;
    clipPos.y = clipPos.y + extrudeDir.y * width * clipPos.w * distFade;
  }
  clipPos.z = min(clipPos.z + 0.00012 * clipPos.w, clipPos.w);

  out.clipPos  = clipPos;
  out.worldPos = wp;
  out.fogDepth = max(0.0, -mv.z);
  out.lodAlpha = in.baseColor.a;
  return out;
}

@fragment
fn fsInk(in : CharInkOut) -> @location(0) vec4<f32> {
  if (in.lodAlpha < 0.999) {
    let d = ignDither(in.clipPos.xy);
    if (d >= in.lodAlpha) {
      discard;
    }
  }
  let L = normalize(u.sunDir.xyz);
  var inkCol = vec3<f32>(5.0 / 255.0, 5.0 / 255.0, 7.0 / 255.0);
  let distFogMix = smoothstep(14.0, 42.0, in.fogDepth);
  let fogged = evalAerialFog(inkCol, in.worldPos, in.fogDepth, L);
  inkCol = mix(inkCol, fogged, distFogMix);
  let mapped = clamp(inkCol, vec3<f32>(0.0), vec3<f32>(1.0));
  return vec4<f32>(mapped, 1.0);
}

@fragment
fn fsTranslucent(in : CharOut) -> @location(0) vec4<f32> {
  let mapped = evalCharShading(in, false);
  return vec4<f32>(mapped, in.baseColor.a);
}