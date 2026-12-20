// --- engine/octahedral_impostor.wgsl ---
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


// =========================================================================
// HEMI-OCTAHEDRAL IMPOSTOR RUNTIME SHADER (WebGPU + WGSL)
// 1-step depth parallax, w^6 anti-ghosting 3-frame blend vs 1-frame far LOD,
// 4x MSAA Alpha-to-Coverage sub-pixel edge AA, 4-tap CAS unsharp mask,
// evalAnimeCel + evalAerialFog, SDF outer lineart + 4-tap interior depth ink,
// and Bayer camera-to-player occlusion dither.
// =========================================================================

struct OctParamsUniforms {
  centerRadius : vec4<f32>, // xyz = centerOffset, w = radius
  atlasParams  : vec4<f32>, // x = gridSize, y = atlasSize, z = cellPadPx, w = blendMode (0=1-frame, 1=3-frame)
  shadeParams  : vec4<f32>, // x = parallaxScale, y = farFastDist, z = rimStrength, w = shadowDepth
  inkParams    : vec4<f32>, // rgb = inkColor, w = inkStrength
  lineParams   : vec4<f32>, // x = linePx, y = opacity, z = occlusionEnabled (> 0.5), w = reserved
};

struct OctInstance {
  posScale : vec4<f32>, // xyz = world position, w = uniform scale (<= 0.0001 culled)
  yawFlags : vec4<f32>, // x = yaw radians, y = lodAlpha (<= 0.0001 defaults to 1.0), z = walkBobPhase, w = reserved
};

@group(1) @binding(0) var<uniform> oct              : OctParamsUniforms;
@group(1) @binding(1) var albedoAtlas               : texture_2d<f32>;
@group(1) @binding(2) var normalDepthAtlas          : texture_2d<f32>;
@group(1) @binding(3) var<storage, read> octInstances : array<OctInstance>;

struct OctVertIn {
  @location(0) cornerXY : vec2<f32>,
};

struct OctVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) cell01        : vec4<f32>, // xy = cell0, zw = cell1
  @location(2) cell2YawFog   : vec4<f32>, // xy = cell2, z = yaw, w = fogDepth
  @location(3) weights       : vec3<f32>,
  @location(4) offsetLocal   : vec3<f32>,
  @location(5) viewDirObj    : vec3<f32>,
  @location(6) lodAlpha      : f32,
};

fn octRotateY(v : vec3<f32>, angle : f32) -> vec3<f32> {
  let c = cos(angle);
  let s = sin(angle);
  return vec3<f32>(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

fn octDirToHemiOctahedron(rawDir : vec3<f32>) -> vec2<f32> {
  var d = vec3<f32>(rawDir.x, max(rawDir.y, 0.0), rawDir.z);
  let denom = max(abs(d.x) + abs(d.y) + abs(d.z), 0.0001);
  d = d / denom;
  return vec2<f32>(d.x + d.z, d.x - d.z) * 0.5 + vec2<f32>(0.5);
}

fn octHemiOctahedronToDir(uv : vec2<f32>) -> vec3<f32> {
  let o = uv * 2.0 - vec2<f32>(1.0);
  let xz = vec2<f32>(o.x + o.y, o.x - o.y) * 0.5;
  let y = max(0.0, 1.0 - abs(xz.x) - abs(xz.y));
  return normalize(vec3<f32>(xz.x, y, xz.y));
}

@vertex
fn vsMain(in : OctVertIn, @builtin(instance_index) instIdx : u32) -> OctVertOut {
  var out : OctVertOut;
  let inst = octInstances[instIdx];
  let instScale = inst.posScale.w;

  if (instScale <= 0.0001) {
    out.clipPos = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    out.worldPos = vec3<f32>(0.0);
    out.cell01 = vec4<f32>(0.0);
    out.cell2YawFog = vec4<f32>(0.0);
    out.weights = vec3<f32>(1.0, 0.0, 0.0);
    out.offsetLocal = vec3<f32>(0.0);
    out.viewDirObj = vec3<f32>(0.0, 0.0, 1.0);
    out.lodAlpha = 0.0;
    return out;
  }

  let yaw = inst.yawFlags.x;
  let centerOffset = oct.centerRadius.xyz;
  let radius = oct.centerRadius.w;
  let gridSize = oct.atlasParams.x;

  let worldCenter = inst.posScale.xyz + octRotateY(centerOffset * instScale, yaw);

  // Spherical camera-facing billboard basis
  let camToCenter = u.camPos.xyz - worldCenter;
  let camDist = length(camToCenter);
  let billboardForward = select(
    vec3<f32>(0.0, 0.0, 1.0),
    camToCenter / max(camDist, 0.0001),
    camDist > 0.0001
  );
  let worldUp = select(
    vec3<f32>(0.0, 1.0, 0.0),
    vec3<f32>(0.0, 0.0, 1.0),
    abs(billboardForward.y) > 0.999
  );
  let billboardRight = normalize(cross(worldUp, billboardForward));
  let billboardUp = cross(billboardForward, billboardRight);

  let worldRadius = radius * instScale;
  let billboardOffsetUnit = billboardRight * in.cornerXY.x + billboardUp * in.cornerXY.y;
  let worldPos = worldCenter + billboardOffsetUnit * worldRadius;

  // Undo instance Y-rotation to get view direction & billboard offset in object-local space
  let viewDirObj = normalize(octRotateY(billboardForward, -yaw));
  let offsetLocal = octRotateY(billboardOffsetUnit, -yaw);

  // Hemi-octahedral UV -> 3-frame triangle cell indices & exact barycentric weights
  let octUV = octDirToHemiOctahedron(viewDirObj);
  let maxIndex = max(gridSize - 1.0, 1.0);
  let grid = clamp(octUV, vec2<f32>(0.0), vec2<f32>(1.0)) * maxIndex;

  let cell0 = min(floor(grid), vec2<f32>(maxIndex - 1.0));
  let f = grid - cell0;

  // Split cell quad along diagonal f.x == f.y (w1 == 0 on diagonal -> zero seam pop)
  let triMask = step(f.y, f.x);
  let cell1 = cell0 + mix(vec2<f32>(0.0, 1.0), vec2<f32>(1.0, 0.0), triMask);
  let cell2 = cell0 + vec2<f32>(1.0, 1.0);

  let w0 = 1.0 - max(f.x, f.y);
  let w1 = abs(f.x - f.y);
  let w2 = min(f.x, f.y);

  let mvPos = u.viewMat * vec4<f32>(worldPos, 1.0);
  let fogDepth = max(0.0, -mvPos.z);

  out.clipPos = u.viewProj * vec4<f32>(worldPos, 1.0);
  out.worldPos = worldPos;
  out.cell01 = vec4<f32>(cell0, cell1);
  out.cell2YawFog = vec4<f32>(cell2, yaw, fogDepth);
  out.weights = vec3<f32>(w0, w1, w2);
  let lodA = select(inst.yawFlags.y, 1.0, inst.yawFlags.y <= 0.0001);
  out.offsetLocal = offsetLocal;
  out.viewDirObj = viewDirObj;
  out.lodAlpha = lodA;
  return out;
}

// Projects billboard ray onto frame's orthographic plane, applies WebGPU Y-flip alignment
// and 1-step orthographic depth parallax, clamping strictly inside the padded cell.
fn projectFrameUV(cellIdx : vec2<f32>, worldOffsetLocal : vec3<f32>, viewDirObj : vec3<f32>) -> vec2<f32> {
  let gridSize = oct.atlasParams.x;
  let atlasSize = max(oct.atlasParams.y, 1.0);
  let cellPadPx = oct.atlasParams.z;
  let parallaxScale = oct.shadeParams.x;

  let maxIndex = max(gridSize - 1.0, 1.0);
  let frameDir = octHemiOctahedronToDir(cellIdx / maxIndex);

  let upVec = select(
    vec3<f32>(0.0, 1.0, 0.0),
    vec3<f32>(0.0, 0.0, 1.0),
    abs(frameDir.y) > 0.999
  );
  let rightVec = normalize(cross(upVec, frameDir));
  let orthoUp = cross(frameDir, rightVec);

  let vDotN = max(dot(viewDirObj, frameDir), 0.15);
  let planeDist = dot(worldOffsetLocal, frameDir);
  let projectedLocal = worldOffsetLocal - viewDirObj * (planeDist / vDotN);

  // WebGPU Y-flip alignment: NDC +Y (+orthoUp) maps to top of cell (localUV.y = 0)
  let localUV = vec2<f32>(
    dot(projectedLocal, rightVec) * 0.5 + 0.5,
    0.5 - dot(projectedLocal, orthoUp) * 0.5
  );

  let cellStep = 1.0 / gridSize;
  let padUV = cellPadPx / atlasSize;
  let halfTexel = 0.5 / atlasSize;
  let cellMin = cellIdx * cellStep + vec2<f32>(padUV);
  let cellMax = (cellIdx + vec2<f32>(1.0)) * cellStep - vec2<f32>(padUV);
  let cellSpan = max(cellMax - cellMin, vec2<f32>(halfTexel * 2.0));
  let uvMin = cellMin + vec2<f32>(halfTexel);
  let uvMax = cellMax - vec2<f32>(halfTexel);

  let baseAtlasUV = clamp(cellMin + localUV * cellSpan, uvMin, uvMax);

  // 1-step orthographic depth parallax offset (near..far span = 2.3 * radius -> 1.15 in UV space)
  if (parallaxScale > 0.0001) {
    let depth = textureSampleLevel(normalDepthAtlas, sampClamp, baseAtlasUV, 0.0).a;
    let parallaxVec = vec2<f32>(dot(viewDirObj, rightVec), -dot(viewDirObj, orthoUp));
    let parallaxOffset = (0.5 - depth) * (parallaxScale * 1.15) * (parallaxVec / vDotN);
    let warpedLocalUV = localUV + parallaxOffset;
    return clamp(cellMin + warpedLocalUV * cellSpan, uvMin, uvMax);
  }

  return baseAtlasUV;
}

@fragment
fn fsMain(in : OctVertOut) -> @location(0) vec4<f32> {
  let gridSize = oct.atlasParams.x;
  let atlasSize = max(oct.atlasParams.y, 1.0);
  let cellPadPx = oct.atlasParams.z;
  let blendMode = oct.atlasParams.w;

  let farFastDist = oct.shadeParams.y;
  let rimStrength = oct.shadeParams.z;

  let inkColor = oct.inkParams.rgb;
  let inkStrength = oct.inkParams.w;

  let linePx = oct.lineParams.x;
  let opacity = oct.lineParams.y;

  let cell0 = in.cell01.xy;
  let cell1 = in.cell01.zw;
  let cell2 = in.cell2YawFog.xy;
  let yaw = in.cell2YawFog.z;
  let fogDepth = in.cell2YawFog.w;

  let viewDirObj = normalize(in.viewDirObj);
  let worldOffsetLocal = in.offsetLocal;

  var albedoPremul = vec3<f32>(0.0);
  var alpha = 0.0;
  var nAccum = vec3<f32>(0.0);

  // Track dominant frame cell for CAS & interior depth ink
  var domCell = cell0;
  var domW = in.weights.x;
  if (in.weights.y > domW) {
    domCell = cell1;
    domW = in.weights.y;
  }
  if (in.weights.z > domW) {
    domCell = cell2;
  }
  var domUV = vec2<f32>(0.0);
  var domND = vec4<f32>(0.5, 1.0, 0.5, 0.5);

  // Distance-adaptive fragment LOD: 1-frame fast mode on mobile or far distance
  let useFastFar = (blendMode < 0.5) || (farFastDist > 1.0 && fogDepth > farFastDist);

  if (useFastFar) {
    domUV = projectFrameUV(domCell, worldOffsetLocal, viewDirObj);
    let albSample = textureSampleLevel(albedoAtlas, sampClamp, domUV, 0.0);
    domND = textureSampleLevel(normalDepthAtlas, sampClamp, domUV, 0.0);

    albedoPremul = albSample.rgb * albSample.a;
    alpha = albSample.a;
    nAccum = domND.rgb * 2.0 - vec3<f32>(1.0);
  } else {
    // High 3-frame barycentric blend with w^6 sharpening (anti-ghosting for thin protruding swords/limbs)
    let wSq = in.weights * in.weights;
    let q = wSq * wSq * wSq;
    let qSum = max(q.x + q.y + q.z, 0.0001);
    let wb = mix(in.weights, q / qSum, 0.94);
    let w0 = wb.x;
    let w1 = wb.y;
    let w2 = wb.z;

    if (w0 >= 0.005) {
      let uv0 = projectFrameUV(cell0, worldOffsetLocal, viewDirObj);
      let alb0 = textureSampleLevel(albedoAtlas, sampClamp, uv0, 0.0);
      let nd0 = textureSampleLevel(normalDepthAtlas, sampClamp, uv0, 0.0);
      let n0 = nd0.rgb * 2.0 - vec3<f32>(1.0);
      albedoPremul = albedoPremul + alb0.rgb * alb0.a * w0;
      alpha = alpha + alb0.a * w0;
      nAccum = nAccum + n0 * (w0 * max(alb0.a, 0.01));
      if (in.weights.x >= in.weights.y && in.weights.x >= in.weights.z) {
        domUV = uv0;
        domND = nd0;
      }
    }

    if (w1 >= 0.005) {
      let uv1 = projectFrameUV(cell1, worldOffsetLocal, viewDirObj);
      let alb1 = textureSampleLevel(albedoAtlas, sampClamp, uv1, 0.0);
      let nd1 = textureSampleLevel(normalDepthAtlas, sampClamp, uv1, 0.0);
      let n1 = nd1.rgb * 2.0 - vec3<f32>(1.0);
      albedoPremul = albedoPremul + alb1.rgb * alb1.a * w1;
      alpha = alpha + alb1.a * w1;
      nAccum = nAccum + n1 * (w1 * max(alb1.a, 0.01));
      if (in.weights.y > in.weights.x && in.weights.y >= in.weights.z) {
        domUV = uv1;
        domND = nd1;
      }
    }

    if (w2 >= 0.005) {
      let uv2 = projectFrameUV(cell2, worldOffsetLocal, viewDirObj);
      let alb2 = textureSampleLevel(albedoAtlas, sampClamp, uv2, 0.0);
      let nd2 = textureSampleLevel(normalDepthAtlas, sampClamp, uv2, 0.0);
      let n2 = nd2.rgb * 2.0 - vec3<f32>(1.0);
      albedoPremul = albedoPremul + alb2.rgb * alb2.a * w2;
      alpha = alpha + alb2.a * w2;
      nAccum = nAccum + n2 * (w2 * max(alb2.a, 0.01));
      if (in.weights.z > in.weights.x && in.weights.z > in.weights.y) {
        domUV = uv2;
        domND = nd2;
      }
    }
  }

  // Screen-space derivatives MUST run in uniform control flow before discard
  let rawAA = fwidth(alpha);
  let uvFootprint = max(fwidth(domUV.x), fwidth(domUV.y));
  let aa = clamp(rawAA, 0.018, 0.14);
  if (alpha < 0.14) {
    discard;
  }

  // Camera-to-player occlusion dither (reads in.clipPos.xy, never redeclares @builtin(position))
  applyCameraPlayerOcclusion(in.worldPos, in.clipPos.xy, oct.lineParams.z > 0.5);

  var albedo = albedoPremul / max(alpha, 0.0001);

  // Smooth cell-dominance weight so single-cell effects (CAS & depthInk) never snap across cell seams
  let domMaxW = max(max(in.weights.x, in.weights.y), in.weights.z);
  let domDominance = smoothstep(0.45, 0.88, domMaxW);

  // Gentle distance-faded CAS unsharp mask (fades out before mid/far to eliminate sub-pixel shimmer)
  let casFade = (1.0 - smoothstep(18.0, 52.0, fogDepth)) * domDominance;
  if (!useFastFar && casFade > 0.02) {
    let sTex = 1.05 / atlasSize;
    let sCell = 1.0 / gridSize;
    let sPad = (cellPadPx + 0.5) / atlasSize;
    let sMin = domCell * sCell + vec2<f32>(sPad);
    let sMax = (domCell + vec2<f32>(1.0)) * sCell - vec2<f32>(sPad);

    let sL = textureSampleLevel(albedoAtlas, sampClamp, clamp(domUV - vec2<f32>(sTex, 0.0), sMin, sMax), 0.0);
    let sR = textureSampleLevel(albedoAtlas, sampClamp, clamp(domUV + vec2<f32>(sTex, 0.0), sMin, sMax), 0.0);
    let sD = textureSampleLevel(albedoAtlas, sampClamp, clamp(domUV - vec2<f32>(0.0, sTex), sMin, sMax), 0.0);
    let sU = textureSampleLevel(albedoAtlas, sampClamp, clamp(domUV + vec2<f32>(0.0, sTex), sMin, sMax), 0.0);
    let blurAvg = (sL.rgb + sR.rgb + sD.rgb + sU.rgb) * 0.25;
    let detail = albedo - blurAvg;
    albedo = clamp(albedo + clamp(detail * (0.28 * casFade), vec3<f32>(-0.10), vec3<f32>(0.10)), vec3<f32>(0.0), vec3<f32>(1.0));
  }

  let nLen = length(nAccum);
  let nObj = select(vec3<f32>(0.0, 1.0, 0.0), nAccum / max(nLen, 0.0001), nLen > 0.0001);
  let NW = normalize(octRotateY(nObj, yaw));
  let V = normalize(u.camPos.xyz - in.worldPos);
  let L = normalize(u.sunDir.xyz);

  // Shared Toram anime cel-shading + Foot Grounding AO + Real-Time Shadow Receiving
  var base = evalAnimeCel(albedo, NW, V, L, u.shadowTint.rgb, u.lightColor.rgb, rimStrength);
  let footAO = mix(0.76, 1.0, smoothstep(-0.95, -0.22, in.offsetLocal.y));
  base = base * footAO;
  if (uShadow.extraParams.y > 0.5) {
    let impDirSh = evalDirShadowPCF(in.worldPos, NW);
    let softImpSh = mix(1.0, impDirSh, 0.42);
    let impShTint = min(u.shadowTint.rgb * 1.15, vec3<f32>(1.0));
    base = mix(base * impShTint, base, softImpSh);
  }

  // Anti-shimmer SDF outer lineart + footprint-adaptive, seam-faded interior depth ink
  if (inkStrength > 0.01) {
    let distInkFade = mix(1.0, 0.48, smoothstep(28.0, 92.0, fogDepth));
    let depthDistFade = mix(1.0, 0.18, smoothstep(24.0, 68.0, fogDepth));
    let effLinePx = linePx * mix(1.0, 0.64, smoothstep(30.0, 84.0, fogDepth));
    // Anchor line thickness to SDF alpha gradient + clamped aa so sub-pixel edges stay temporally steady
    let aaHalf = max(aa * 0.85, 0.025);
    let lineEdge = 0.48 + clamp(effLinePx * 0.058, 0.016, 0.090) + aa * 0.35;
    let outerLineart = (1.0 - smoothstep(lineEdge - aaHalf, lineEdge + aaHalf, alpha)) * 0.78 * distInkFade;

    // Footprint-adaptive depth tap step (prevents mip-0 sub-pixel aliasing when camera moves)
    let stepUV = clamp(uvFootprint * 0.75, 1.0 / atlasSize, 2.2 / atlasSize);
    let cellStepInk = 1.0 / gridSize;
    let padInk = (cellPadPx + 0.5) / atlasSize;
    let domMin = domCell * cellStepInk + vec2<f32>(padInk);
    let domMax = (domCell + vec2<f32>(1.0)) * cellStepInk - vec2<f32>(padInk);

    let ndR = textureSampleLevel(normalDepthAtlas, sampClamp, clamp(domUV + vec2<f32>(stepUV, 0.0), domMin, domMax), 0.0);
    let ndL = textureSampleLevel(normalDepthAtlas, sampClamp, clamp(domUV - vec2<f32>(stepUV, 0.0), domMin, domMax), 0.0);
    let ndU = textureSampleLevel(normalDepthAtlas, sampClamp, clamp(domUV + vec2<f32>(0.0, stepUV), domMin, domMax), 0.0);
    let ndD = textureSampleLevel(normalDepthAtlas, sampClamp, clamp(domUV - vec2<f32>(0.0, stepUV), domMin, domMax), 0.0);

    // Mask out taps hitting background clear value (0.5, 1.0, 0.5, 0.5)
    let validR = select(1.0, 0.0, abs(ndR.a - 0.5) < 0.004 && abs(ndR.g - 1.0) < 0.02);
    let validL = select(1.0, 0.0, abs(ndL.a - 0.5) < 0.004 && abs(ndL.g - 1.0) < 0.02);
    let validU = select(1.0, 0.0, abs(ndU.a - 0.5) < 0.004 && abs(ndU.g - 1.0) < 0.02);
    let validD = select(1.0, 0.0, abs(ndD.a - 0.5) < 0.004 && abs(ndD.g - 1.0) < 0.02);

    let dEdge = max(
      max(abs(domND.a - ndR.a) * validR, abs(domND.a - ndL.a) * validL),
      max(abs(domND.a - ndU.a) * validU, abs(domND.a - ndD.a) * validD)
    );

    let interiorMask = smoothstep(0.64, 0.84, alpha);
    let depthScale = clamp(effLinePx / 1.05, 0.25, 1.10);
    let depthInk = smoothstep(0.065, 0.145, dEdge) * 0.36 * depthScale * interiorMask * depthDistFade * domDominance;
    let inkMask = clamp(max(outerLineart, depthInk) * inkStrength, 0.0, 0.78);
    let softInkColor = mix(inkColor, base * 0.34, 0.38);
    base = mix(base, softInkColor, inkMask);
  }

  // Complementary IGN dither cutout (after fwidth & all texture sampling to preserve uniform control flow)
  if (in.lodAlpha < 0.995) {
    let d = ignDither(in.clipPos.xy);
    if (d < (1.0 - in.lodAlpha)) {
      discard;
    }
  }

  // Height-aware Mie aerial perspective fog
  base = evalAerialFog(base, in.worldPos, fogDepth, L);

  // Sub-pixel coverage alpha for 4x MSAA Alpha-to-Coverage
  let edgeAA = smoothstep(0.48 - aa * 0.95, 0.48 + aa * 0.95, alpha);
  let outAlpha = opacity * edgeAA;
  let mapped = clamp(base, vec3<f32>(0.0), vec3<f32>(1.0));
  return vec4<f32>(mapped, outAlpha);
}