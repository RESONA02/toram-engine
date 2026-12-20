// --- world/ancient_tree.wgsl ---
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


@group(1) @binding(0) var barkTex    : texture_2d<f32>;
@group(1) @binding(1) var foliageTex : texture_2d<f32>;

// ---- 1) ANCIENT TREE BARK + VARIABLE-WIDTH INK OUTLINE (1:1 barkMat & barkInk) ----
struct BarkIn {
  @location(0) worldPos  : vec3<f32>,
  @location(1) normal    : vec3<f32>,
  @location(2) uv        : vec2<f32>,
  @location(3) localYInk : vec2<f32>, // x = localY, y = aInkWeight
};

struct BarkOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) normal        : vec3<f32>,
  @location(2) uv            : vec2<f32>,
  @location(3) localY        : f32,
  @location(4) fogDepth      : f32,
};

@vertex
fn vsBark(in : BarkIn) -> BarkOut {
  let mv = u.viewMat * vec4<f32>(in.worldPos, 1.0);
  var out : BarkOut;
  out.clipPos = u.viewProj * vec4<f32>(in.worldPos, 1.0);
  out.worldPos = in.worldPos;
  out.normal = in.normal;
  out.uv = in.uv;
  out.localY = in.localYInk.x;
  out.fogDepth = max(0.0, -mv.z);
  return out;
}

@fragment
fn fsBark(in : BarkOut) -> @location(0) vec4<f32> {
  // Direct rgba8unorm canvas sample (repeat 2x2 matching barkTex.repeat.set(2, 2))
  let texCol = textureSample(barkTex, sampRepeat, in.uv * 2.0).rgb;
  applyCameraPlayerOcclusion(in.worldPos, in.clipPos.xy, true);

  let L = normalize(u.sunDir.xyz);
  let V = normalize(u.camPos.xyz - in.worldPos);
  let N = normalize(in.normal);

  let uBaseColor   = vec3<f32>(0.86667, 0.82353, 0.76863); // #ddd2c4
  let uShadowColor = vec3<f32>(0.40000, 0.35294, 0.31373); // #665a50
  let uRimColor    = vec3<f32>(0.73725, 0.76863, 0.78431); // #bcc4c8

  let ndl = dot(N, L) * 0.5 + 0.5;
  let b1 = smoothstep(0.28, 0.34, ndl);
  let b2 = smoothstep(0.48, 0.54, ndl);
  let b3 = smoothstep(0.70, 0.77, ndl);
  let band = 0.62 + b1 * 0.14 + b2 * 0.16 + b3 * 0.14;

  let groundAO = mix(0.68, 1.0, smoothstep(-0.25, 3.4, in.localY));
  let soilBlendCol = vec3<f32>(0.24, 0.30, 0.17);
  let soilMask = 1.0 - smoothstep(-0.12, 0.58, in.localY);
  let base = mix(uBaseColor * texCol, soilBlendCol, soilMask * 0.48);

  var col = mix(mix(base * 0.68, base * uShadowColor * 1.35, 0.36), base * mix(0.92, 1.16, b3), clamp(band * groundAO, 0.0, 1.0));
  col = mix(col, col * vec3<f32>(0.92, 0.96, 1.02), (1.0 - b2) * 0.18);

  let rim = smoothstep(0.55, 0.85, 1.0 - max(dot(N, V), 0.0)) * smoothstep(0.18, 0.85, ndl);
  col = col + uRimColor * rim * 0.26;

  // 1:1 barkMat depth-tinted fog
  let fd = min(u.shadowTint.w * in.fogDepth, 8.0);
  let depthFogCol = mix(
    u.fogColor.rgb * vec3<f32>(0.90, 0.94, 1.02),
    u.fogColor.rgb * vec3<f32>(1.06, 1.07, 1.08),
    smoothstep(-2.0, 12.0, in.worldPos.y)
  );
  col = mix(col, depthFogCol, clamp(1.0 - exp(-fd * fd), 0.0, 1.0));

  let mapped = clamp(col, vec3<f32>(0.0), vec3<f32>(1.0));
  return vec4<f32>(mapped, 1.0);
}

struct BarkInkOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) inkAlpha      : f32,
  @location(1) fogDepth      : f32,
};

@vertex
fn vsBarkInk(in : BarkIn) -> BarkInkOut {
  let mvBase = u.viewMat * vec4<f32>(in.worldPos, 1.0);
  let dist = max(1.0, -mvBase.z);
  let inkW = in.localYInk.y;
  let w = 0.022 * inkW * clamp(dist * 0.032, 0.45, 1.85);
  let wp = in.worldPos + normalize(in.normal) * w;
  let mv = u.viewMat * vec4<f32>(wp, 1.0);
  var out : BarkInkOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.inkAlpha = mix(0.28, 0.78, clamp(inkW, 0.0, 1.0));
  out.fogDepth = max(0.0, -mv.z);
  return out;
}

@fragment
fn fsBarkInk(in : BarkInkOut) -> @location(0) vec4<f32> {
  let fd = min(u.shadowTint.w * in.fogDepth, 8.0);
  let lineCol = vec3<f32>(0.15686, 0.12941, 0.10980); // #28211c
  let col = mix(lineCol, u.fogColor.rgb, clamp(1.0 - exp(-fd * fd), 0.0, 1.0));
  let mapped = clamp(col, vec3<f32>(0.0), vec3<f32>(1.0));
  return vec4<f32>(mapped, in.inkAlpha);
}

// ---- 2) ANCIENT TREE CANOPY FOLIAGE CARDS (1:1 foliageCelMat: WIND SWAY + 4-BAND CEL + SSS) ----
struct LeafIn {
  @location(0) worldPos : vec3<f32>,
  @location(1) normal   : vec3<f32>,
  @location(2) uv       : vec2<f32>,
  @location(3) canopyAO : f32,
};

struct LeafOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) normal        : vec3<f32>,
  @location(2) uv            : vec2<f32>,
  @location(3) canopyAO      : f32,
  @location(4) fogDepth      : f32,
};

@vertex
fn vsLeaf(in : LeafIn) -> LeafOut {
  let uTime = u.playerPos.w;
  let tipMask = smoothstep(0.15, 1.0, in.uv.y);
  let phase = in.worldPos.x * 0.32 + in.worldPos.z * 0.24;
  let sway = (sin(uTime * 2.1 - phase) * 0.14 + sin(uTime * 3.8 + phase * 1.7) * 0.06) * tipMask;
  let wp = in.worldPos + vec3<f32>(0.941 * sway, 0.0, 0.339 * sway);
  let mv = u.viewMat * vec4<f32>(wp, 1.0);
  var out : LeafOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  out.normal = in.normal;
  out.uv = in.uv;
  out.canopyAO = in.canopyAO;
  out.fogDepth = max(0.0, -mv.z);
  return out;
}

@fragment
fn fsLeaf(in : LeafOut) -> @location(0) vec4<f32> {
  // Direct rgba8unorm sample (flip V for WebGPU canvas upload)
  let t = textureSample(foliageTex, sampClamp, vec2<f32>(in.uv.x, 1.0 - in.uv.y));
  if (t.a < 0.44) { discard; }
  applyCameraPlayerOcclusion(in.worldPos, in.clipPos.xy, true);

  let L = normalize(u.sunDir.xyz);
  let V = normalize(u.camPos.xyz - in.worldPos);
  let N = normalize(in.normal);
  let uTime = u.playerPos.w;

  let uBaseColor   = vec3<f32>(0.86667, 0.90196, 0.83922); // #dde6d6
  let uShadowColor = vec3<f32>(0.29020, 0.38431, 0.26667); // #4a6244
  let uRimColor    = vec3<f32>(0.86275, 0.89020, 0.84706); // #dce3d8

  let ndl = dot(N, L) * 0.5 + 0.5;
  let b1 = smoothstep(0.28, 0.35, ndl);
  let b2 = smoothstep(0.49, 0.56, ndl);
  let b3 = smoothstep(0.70, 0.78, ndl);
  let band = 0.60 + b1 * 0.14 + b2 * 0.16 + b3 * 0.16;

  let base = uBaseColor * t.rgb;
  var col = mix(mix(base * 0.68, uShadowColor, 0.34), base * mix(0.94, 1.18, b3), clamp(band * in.canopyAO, 0.0, 1.0));
  col = mix(col, col * vec3<f32>(0.92, 0.97, 1.02), (1.0 - b2) * 0.18);

  let cloudWave = sin(dot(in.worldPos.xz, vec2<f32>(0.036, 0.013)) - uTime * 0.24) * 0.55
                + sin(dot(in.worldPos.xz, vec2<f32>(-0.019, 0.042)) - uTime * 0.16) * 0.45;
  let cloudDrift = 1.0 + cloudWave * 0.065;
  col = col * cloudDrift * mix(vec3<f32>(0.88, 0.94, 1.03), vec3<f32>(1.03, 1.02, 0.97), b2);

  let rim = smoothstep(0.48, 0.84, 1.0 - max(dot(N, V), 0.0));
  col = col + mix(uRimColor, vec3<f32>(0.88, 0.92, 0.95), 0.4) * rim * 0.34 * cloudDrift;

  let sssH = normalize(L + N * 0.38);
  let treeSss = pow(max(dot(V, -sssH), 0.0001), 3.0) * smoothstep(0.32, 1.0, in.canopyAO);
  col = col + vec3<f32>(0.58, 0.82, 0.28) * treeSss * 0.20 * cloudDrift;

  // 1:1 foliageCelMat depth-tinted + sun Mie fog
  let fd = min(u.shadowTint.w * in.fogDepth, 8.0);
  var depthFogCol = mix(
    u.fogColor.rgb * vec3<f32>(0.90, 0.94, 1.02),
    u.fogColor.rgb * vec3<f32>(1.06, 1.07, 1.08),
    smoothstep(-2.0, 12.0, in.worldPos.y)
  );
  let viewRay = normalize(in.worldPos - u.camPos.xyz);
  let sunMie = pow(max(dot(viewRay, L), 0.0001), 6.0);
  depthFogCol = mix(depthFogCol, vec3<f32>(0.96, 0.92, 0.80), sunMie * 0.38 * smoothstep(18.0, 95.0, in.fogDepth));
  col = mix(col, depthFogCol, clamp(1.0 - exp(-fd * fd), 0.0, 1.0));

  let mapped = clamp(col, vec3<f32>(0.0), vec3<f32>(1.0));
  return vec4<f32>(mapped, 1.0);
}