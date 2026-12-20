// --- foliage/grass_near.wgsl ---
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
// --- engine/terrain_math.wgsl ---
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

const WATER_LEVEL : f32 = -0.62;

fn evalRiverCenterZ(x : f32) -> f32 {
  return -86.0 + 9.5 * sin(x * 0.020 - 0.25) + 3.2 * cos(x * 0.047 + 0.8);
}

fn evalRiverHalfWidth(x : f32) -> f32 {
  return 6.8 + 1.5 * sin(x * 0.038 + 1.1);
}

// Signed distance in meters to water shoreline (<0 inside Pond or River, 0 at shore, >0 dry land)
fn evalWaterSignedDist(x : f32, z : f32) -> f32 {
  // A) Scenic Meadow Pond at (-18, -18)
  let pdx = (x + 18.0) / 10.2;
  let pdz = (z + 18.0) / 8.0;
  let pang = atan2(pdz, pdx);
  let lobe = 1.0 + 0.14 * sin(pang * 2.0 + 0.6) + 0.08 * cos(pang * 3.0 - 0.9);
  let pondDist = (length(vec2<f32>(pdx, pdz)) / lobe - 1.0) * 9.0;

  // B) Winding River behind Ancient Tree (34, -64)
  let rZ = evalRiverCenterZ(x);
  let rHalfW = evalRiverHalfWidth(x);
  let riverDist = abs(z - rZ) - rHalfW;

  return min(pondDist, riverDist);
}

// Exact 1:1 port of getTerrainHeight + smooth carved Pond & River basins
fn getTerrainHeight(x : f32, z : f32) -> f32 {
  let w1 = sin(x * 0.022 + 0.4) * cos(z * 0.019 - 0.3);
  let w2 = sin((x * 0.041 - z * 0.033) + 1.2) * 0.52;
  let w3 = cos((x * 0.073 + z * 0.064) - 0.8) * 0.24;
  let micro = sin(x * 0.14 + z * 0.09) * cos(z * 0.13 - x * 0.07) * 0.14;
  let r = length(vec2<f32>(x, z));
  let tInner = clamp((r - 4.0) / 18.0, 0.0, 1.0);
  let innerFade = tInner * tInner * (3.0 - 2.0 * tInner);
  let meadow = (w1 * 1.15 + w2 * 0.85 + w3 * 0.48) * innerFade + micro * (0.28 + 0.72 * innerFade);
  var hills = 0.0;
  if (r > 70.0) {
    let tOuter = min(1.0, (r - 70.0) / 195.0);
    let outerLift = tOuter * tOuter * (3.0 - 2.0 * tOuter);
    let ang = atan2(z, x);
    let ridgeWave = 0.55 + 0.45 * sin(ang * 5.0 + 0.9) + 0.25 * cos(ang * 9.0 - 0.4);
    hills = outerLift * (4.2 + ridgeWave * 6.8);
  }
  return meadow + hills;
}

// Exact 1:1 rolling cloud shadow modulation (0.81..1.0)
fn evalCloudShadow(wp : vec2<f32>, uTimeVal : f32) -> f32 {
  let csUv = wp * 0.0115 + vec2<f32>(uTimeVal * 0.014, uTimeVal * 0.008);
  let csWave = sin(csUv.x * 6.28318 + sin(csUv.y * 3.14159) * 1.15) * 0.5 + 0.5;
  let csDetail = cos(csUv.y * 5.2 - csUv.x * 2.7) * 0.5 + 0.5;
  return mix(0.81, 1.0, smoothstep(0.22, 0.78, csWave * 0.65 + csDetail * 0.35));
}

// Exact 1:1 dirt path + center clearing mask (lines 8830-8853)
fn evalSharpPath(wp : vec2<f32>) -> f32 {
  let pathNoise = fbm(wp * 0.075 + vec2<f32>(-3.5, 5.8));
  let rCenter = length(wp);
  let centerClearing = 1.0 - smoothstep(5.5, 16.5, rCenter + (pathNoise - 0.5) * 7.5);
  var pathMask = clamp(centerClearing * 0.72 + smoothstep(0.61, 0.75, pathNoise) * 0.58, 0.0, 1.0);
  let edgeNoise = fbm(wp * 1.45) * 0.35 + vnoise(wp * 5.2) * 0.18;
  pathMask = smoothstep(0.32, 0.62, pathMask + (edgeNoise - 0.25) * 0.55);

  let pA = vec2<f32>(0.0, 0.0);
  let pB = vec2<f32>(34.0, -64.0);
  let ab = pB - pA;
  let tTrail = clamp(dot(wp - pA, ab) / dot(ab, ab), 0.0, 1.0);
  let perp = normalize(vec2<f32>(-ab.y, ab.x));
  let curve = sin(tTrail * 3.14159265) * 4.2 + sin(tTrail * 6.2831853) * 1.8;
  let trailCenter = mix(pA, pB, tTrail) + perp * curve;
  let dTrail = length(wp - trailCenter);
  let trailWidth = mix(1.85, 2.55, tTrail) + sin(tTrail * 18.0 + dTrail * 0.4) * 0.35;
  let edgeBreak = (edgeNoise - 0.25) * 1.15;
  let trailMask = (1.0 - smoothstep(trailWidth * 0.52, trailWidth + 0.85, dTrail + edgeBreak))
                * (1.0 - smoothstep(0.96, 1.06, tTrail));
  pathMask = max(pathMask, trailMask * 0.86);
  return smoothstep(0.26, 0.56, pathMask);
}

// Shared Engine-First Organic Rolling Meadow Wind Field (2D Domain-Warped Gusts)
// Synchronized with monsoon windDir (0.941, 0.339) across near 3D grass & far flipbook grass.
// Returns vec2(macroGust [0..1], waveDetail [-1..1]).
fn evalMeadowWindField(posXZ : vec2<f32>, uTime : f32) -> vec2<f32> {
  let windDir  = vec2<f32>(0.941, 0.339);
  let crossDir = vec2<f32>(-0.339, 0.941);
  let along  = dot(posXZ, windDir);
  let across = dot(posXZ, crossDir);

  // 2D domain warp curves straight wave fronts into organic drifting wind pockets
  let warp1 = sin(across * 0.068 + along * 0.024 - uTime * 0.52) * 3.8
            + cos(across * 0.135 - along * 0.031 - uTime * 0.37) * 1.9;
  let warp2 = sin(across * 0.042 - along * 0.018 + uTime * 0.28) * 5.2;

  let warpedAlong = along + warp1;
  // Two interfering rolling gust trains so gusts swell, merge, and calm naturally
  let g1 = 0.5 + 0.5 * sin(uTime * 1.15 - warpedAlong * 0.072 + across * 0.015);
  let g2 = 0.5 + 0.5 * sin(uTime * 0.72 - (along + warp2) * 0.043 - across * 0.028 + 1.7);
  let rawGust = g1 * 0.68 + g2 * 0.32;
  let macroGust = pow(max(0.0001, rawGust), 2.15);

  let waveA = sin(uTime * 2.75 - (along + warp1 * 0.55) * 0.165 + across * 0.035);
  return vec2<f32>(macroGust, waveA);
}
// --- engine/anime_lighting.wgsl ---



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


struct TuftInstance {
  posScale   : vec4<f32>, // xyz = world pos, w = scaleY
  rotScaleXZ : vec4<f32>, // x = rotX, y = rotY, z = rotZ, w = scaleX
  extra      : vec4<f32>, // x = scaleZ, y = colorSeed, z = alive, w = unused
};

@group(1) @binding(0) var<storage, read> allTufts : array<TuftInstance>;
@group(1) @binding(1) var<storage, read> visibleIndices : array<u32>;
@group(1) @binding(2) var tSceneShadow : texture_2d<f32>;

struct GrassIn {
  @location(0) localPos : vec3<f32>,
  @location(1) normal   : vec3<f32>,
  @location(2) uv       : vec2<f32>,
  @location(3) sideData : vec4<f32>, // xy = sideDir.xz, z = aSide (-1,0,+1), w = aBladeSeed
};

struct GrassOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) normal        : vec3<f32>,
  @location(2) uv            : vec2<f32>,
  @location(3) bladeSeed     : f32,
  @location(4) fogDepth      : f32,
  @location(5) lodFade       : f32,
  @location(6) gust          : f32,
  @location(7) distFade      : f32,
};

fn rotEulerXYZ(v : vec3<f32>, r : vec3<f32>) -> vec3<f32> {
  let cz = cos(r.z); let sz = sin(r.z);
  let v1 = vec3<f32>(v.x * cz - v.y * sz, v.x * sz + v.y * cz, v.z);
  let cy = cos(r.y); let sy = sin(r.y);
  let v2 = vec3<f32>(v1.x * cy + v1.z * sy, v1.y, -v1.x * sy + v1.z * cy);
  let cx = cos(r.x); let sx = sin(r.x);
  return vec3<f32>(v2.x, v2.y * cx - v2.z * sx, v2.y * sx + v2.z * cx);
}

@vertex
fn vsMain(in : GrassIn, @builtin(instance_index) iIdx : u32) -> GrassOut {
  let realIdx = visibleIndices[iIdx];
  let inst = allTufts[realIdx];
  let basePos = inst.posScale.xyz;
  let sx = inst.rotScaleXZ.w;
  let sy = inst.posScale.w;
  let sz = inst.extra.x;
  let rotXYZ = inst.rotScaleXZ.xyz;
  let bladeSeed = in.sideData.w;

  let distToCam = length(u.camPos.xyz - basePos);
  let lodFade = 1.0 - smoothstep(36.0, 48.0, distToCam);
  let distFade = 1.0 - smoothstep(95.0, 185.0, distToCam);

  // Local scale + smooth 36m..48m LOD sink/taper (restores 100% Hardware Early-Z with zero discard)
  let lodScaleXZ = mix(0.45, 1.0, lodFade);
  let lodScaleY  = mix(0.02, 1.0, lodFade);
  var lp = vec3<f32>(
    in.localPos.x * sx * mix(0.35, 1.0, distFade) * lodScaleXZ,
    in.localPos.y * sy * mix(0.06, 1.0, distFade) * lodScaleY,
    in.localPos.z * sz * mix(0.35, 1.0, distFade) * lodScaleXZ
  );
  lp = rotEulerXYZ(lp, rotXYZ);

  let invScaleNorm = vec3<f32>(in.normal.x / max(sx, 0.001), in.normal.y / max(sy, 0.001), in.normal.z / max(sz, 0.001));
  let worldNorm = normalize(rotEulerXYZ(invScaleNorm, rotXYZ));
  let worldSideDir = normalize(rotEulerXYZ(vec3<f32>(in.sideData.x * sx, 0.0, in.sideData.y * sz), rotXYZ) + vec3<f32>(0.0001));

  // Organic Domain-Warped Rolling Wind Waves + Player & 16-slot monster grass parting
  let h = in.uv.y;
  let uTime = u.playerPos.w;
  let windDistFade = 1.0 - smoothstep(42.0, 62.0, distToCam);
  let windField = evalMeadowWindField(basePos.xz, uTime);
  let vGust = windField.x;
  var bentNorm = worldNorm;
  if (windDistFade > 0.005) {
    let hMask = pow(max(h, 0.0001), 1.68);
    let windDir = vec2<f32>(0.941, 0.339);
    let crossDir = vec2<f32>(-0.339, 0.941);
    let along = dot(basePos.xz, windDir);
    let across = dot(basePos.xz, crossDir);
    let waveA = windField.y;
    let waveB = sin(uTime * 4.35 - along * 0.28 + bladeSeed * 6.2831);
    let windAmp = windDistFade * (0.52 + 1.85 * vGust);
    let push = (0.12 + 0.16 * waveA + 0.042 * waveB) * windAmp;
    let flutter = sin(uTime * 3.3 + across * 0.24 + bladeSeed * 6.2831) * 0.055 * windAmp;

    var swayX = windDir.x * push + crossDir.x * flutter;
    var swayZ = windDir.y * push + crossDir.y * flutter;

    // Exact 1:1 player-walk + 16-slot monster grass parting (reference lines 26194-26234)
    let fromPlayer = basePos.xz - u.playerPos.xz;
    let pDist = length(fromPlayer);
    let groundGate = 1.0 - smoothstep(0.35, 1.45, max(0.0, u.playerPos.y));
    let pushMask = (1.0 - smoothstep(0.18, 1.42, pDist)) * groundGate;
    var mPushX = 0.0;
    var mPushZ = 0.0;
    if (pushMask > 0.001) {
      let pushDir = select(vec2<f32>(1.0, 0.0), fromPlayer / pDist, pDist > 0.001);
      let pushAmt = pushMask * 0.72;
      mPushX = mPushX + pushDir.x * pushAmt;
      mPushZ = mPushZ + pushDir.y * pushAmt;
    }
    let mCount = min(u32(u.cullParams.w), 16u);
    let monsterFade = 1.0 - smoothstep(24.0, 36.0, distToCam);
    if (mCount > 0u && monsterFade > 0.005) {
      for (var mi : u32 = 0u; mi < 16u; mi = mi + 1u) {
        if (mi >= mCount) { break; }
        let mp = uPushers.pushers[mi];
        let fm = basePos.xz - mp.xy;
        let outerR = 1.42 * mp.z;
        let d2 = dot(fm, fm);
        if (d2 < outerR * outerR) {
          let md = sqrt(d2);
          let mGate = 1.0 - smoothstep(0.35, 1.45, mp.w);
          let mMask = (1.0 - smoothstep(0.18 * mp.z, outerR, md)) * mGate * monsterFade;
          if (mMask > 0.001) {
            let mDir = select(vec2<f32>(1.0, 0.0), fm / md, md > 0.001);
            let mAmt = mMask * 0.72;
            mPushX = mPushX + mDir.x * mAmt;
            mPushZ = mPushZ + mDir.y * mAmt;
          }
        }
      }
    }
    let mLen = length(vec2<f32>(mPushX, mPushZ));
    if (mLen > 0.92) {
      let sClamp = 0.92 / mLen;
      mPushX = mPushX * sClamp;
      mPushZ = mPushZ * sClamp;
    }
    swayX = swayX + mPushX;
    swayZ = swayZ + mPushZ;

    // Arc-preserving bend + wind-bent blade normal so rolling gusts catch shimmering light
    lp.x = lp.x + swayX * hMask;
    lp.z = lp.z + swayZ * hMask;
    lp.y = lp.y - min(0.48, (swayX * swayX + swayZ * swayZ) * 0.48) * hMask;
    let bendTilt = vec3<f32>(swayX, 0.0, swayZ) * (0.72 * hMask);
    bentNorm = normalize(worldNorm + bendTilt);
  }

  var worldPos = basePos + lp;

  // 1:1 View-space edge-on blade thickening (Ghost of Tsushima GDC 2021)
  let viewDirV = normalize(u.camPos.xyz - worldPos + vec3<f32>(0.0001));
  let edgeOn = 1.0 - abs(dot(worldNorm, viewDirV));
  let thicken = edgeOn * edgeOn * (1.0 - h * 0.72) * 0.015 * distFade;
  worldPos = worldPos + worldSideDir * (in.sideData.z * thicken);

  let mv = u.viewMat * vec4<f32>(worldPos, 1.0);
  var out : GrassOut;
  out.clipPos = u.viewProj * vec4<f32>(worldPos, 1.0);
  out.worldPos = worldPos;
  out.normal = bentNorm;
  out.uv = in.uv;
  out.bladeSeed = bladeSeed;
  out.fogDepth = max(0.0, -mv.z);
  out.lodFade = lodFade;
  out.gust = vGust;
  out.distFade = distFade;
  return out;
}

// Fast 1-tap hardware bilinear PCF directional shadow for near grass (<= 24m);
// beyond 24m, grass relies on pre-baked tSceneShadow to save ALU & texture fetches.
fn evalGrassDirShadowFast(worldPos : vec3<f32>, worldNormal : vec3<f32>) -> f32 {
  let strength = uShadow.shadowParams.z;
  if (strength <= 0.001) {
    return 1.0;
  }
  let toCam = worldPos - u.camPos.xyz;
  let camDistSq = dot(toCam, toCam);
  if (camDistSq > 576.0) {
    return 1.0;
  }
  let dPlayer = worldPos - u.playerPos.xyz;
  let sunProj = dot(dPlayer, u.sunDir.xyz);
  let perpSq = max(0.0, dot(dPlayer, dPlayer) - sunProj * sunProj);
  let c1RadSq = uShadow.extraParams.w;
  if (sunProj < -82.0 || sunProj > 62.0 || (c1RadSq > 0.0 && perpSq > c1RadSq)) {
    return 1.0;
  }

  let nLen = max(length(worldNormal), 1e-5);
  let biasPos = worldPos + (worldNormal / nLen) * 0.05;
  let distFade = 1.0 - smoothstep(324.0, 576.0, camDistSq);

  var useC0 = false;
  if (uShadow.shadowParams.w > 0.5) {
    let c0RadSq = uShadow.extraParams.z;
    useC0 = (c0RadSq <= 0.0 || perpSq <= c0RadSq);
  }

  var clip : vec4<f32>;
  var layerIdx : i32 = 1;
  if (useC0) {
    clip = uShadow.lightViewProj0 * vec4<f32>(biasPos, 1.0);
    layerIdx = 0;
  } else {
    clip = uShadow.lightViewProj1 * vec4<f32>(biasPos, 1.0);
  }

  let ndc = clip.xyz / max(clip.w, 1e-6);
  let edgeDist = max(abs(ndc.x), abs(ndc.y));
  if (edgeDist >= 0.98 || ndc.z < 0.0 || ndc.z > 1.0) {
    return 1.0;
  }

  let uvRaw = clamp(
    vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5),
    vec2<f32>(0.001, 0.001),
    vec2<f32>(0.999, 0.999)
  );
  let zRef = clamp(ndc.z - uShadow.shadowParams.y, 0.0, 1.0);
  let pcf = textureSampleCompareLevel(dirShadowMap, dirShadowSamp, uvRaw, layerIdx, zRef);
  let borderFade = 1.0 - smoothstep(0.82, 0.98, edgeDist);
  return mix(1.0, pcf, borderFade * distFade * strength);
}

@fragment
fn fsMain(in : GrassOut) -> @location(0) vec4<f32> {
  // Zero discard anywhere in fsMain -> 100% Hardware Early-Z enabled on GrassNearPipeline
  let edgeDist = min(in.uv.x, 1.0 - in.uv.x);
  let aa = max(fwidth(edgeDist), 0.008);

  // Fast 1-tap directional shadow within <= 24m (tSceneShadow handles mid/far)
  let N = normalize(in.normal);
  let dirShadow = evalGrassDirShadowFast(in.worldPos, N);
  let h = clamp(in.uv.y, 0.0, 1.0);
  let midDist = abs(in.uv.x - 0.5);

  let L = normalize(u.sunDir.xyz);
  let V = normalize(u.camPos.xyz - in.worldPos);
  let uTime = u.playerPos.w;

  // 1:1 Monsoon overcast olive-emerald grass palette (reference lines 30345-30349 & #3f6c2b)
  let uRootColor = vec3<f32>(0.1961, 0.3176, 0.1490); // #325126
  let uMidColor  = vec3<f32>(0.2196, 0.3529, 0.1686); // #385a2b
  let uTipColor  = vec3<f32>(0.4863, 0.6157, 0.3294); // #7c9d54
  let bladeTint  = vec3<f32>(0.2471, 0.4235, 0.1686); // #3f6c2b unified meadow
  let uSkyTint   = vec3<f32>(0.6353, 0.6706, 0.6902); // #a2abb0
  let uSunColor  = vec3<f32>(0.8863, 0.9059, 0.8941); // #e2e7e4

  var baseCol = mix(uRootColor, mix(uMidColor, bladeTint, 0.68), smoothstep(0.0, 0.46, h));
  baseCol = mix(baseCol, uTipColor, smoothstep(0.48, 1.0, h) * 0.30);
  baseCol = baseCol * (1.0 + (1.0 - smoothstep(0.0, 0.09, midDist)) * smoothstep(0.18, 0.88, h) * 0.14);

  // Sample exact 512x512 pre-baked static scene shadow map + drifting cloud-light wave
  let shUv = clamp((in.worldPos.xz + vec2<f32>(175.0)) / 350.0, vec2<f32>(0.002), vec2<f32>(0.998));
  let bakedSample = textureSampleLevel(tSceneShadow, sampClamp, shUv, 0.0).r;
  let bakedScene = select(0.85, bakedSample, u.fogColor.w > 0.5);
  let cloudWave = sin(dot(in.worldPos.xz, vec2<f32>(0.036, 0.013)) - uTime * 0.24) * 0.55
                + sin(dot(in.worldPos.xz, vec2<f32>(-0.019, 0.042)) - uTime * 0.16) * 0.45;
  let cloudDrift = 1.0 + cloudWave * 0.065;
  let combinedShadow = min(bakedScene, dirShadow);
  let cloudLight = mix(0.66, 1.18, combinedShadow) * cloudDrift;

  let litRaw = max(dot(N, L), 0.0) * 0.52 * dirShadow + 0.44 * h + 0.14;
  let softLit = smoothstep(0.06, 0.78, litRaw);
  let grassHueShift = mix(vec3<f32>(0.84, 0.92, 1.04), vec3<f32>(1.04, 1.03, 0.96), clamp(softLit * combinedShadow, 0.0, 1.0));
  let dirShadowTint = mix(u.shadowTint.rgb * 1.18, vec3<f32>(1.0), dirShadow);
  var col = baseCol * mix(0.66, 1.12, softLit) * grassHueShift * cloudLight * dirShadowTint;

  // Sky fill & Root AO
  col = mix(col, col * uSkyTint * 1.12, (1.0 - softLit) * 0.32);
  col = col * mix(0.84, 1.0, smoothstep(0.0, 0.36, h));

  // Dew spec, Rim sheen, Gust tip sheen, Backlit SSS
  let H = normalize(L + V);
  let dewSpec = pow(max(dot(N, H), 0.0001), 22.0) * smoothstep(0.22, 0.92, h) * cloudLight;
  col = col + mix(vec3<f32>(0.84, 0.90, 0.92), uSunColor, 0.35) * dewSpec * 0.13 * (1.0 + in.gust * 0.45) * dirShadow;

  // Rolling meadow gust wave sheen + subtle trough contrast (Ghibli / Ghost of Tsushima grass waves)
  let gustTipMask = in.gust * smoothstep(0.26, 0.96, h);
  col = col * mix(0.95, 1.11, gustTipMask);
  let rim = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 2.20) * smoothstep(0.20, 1.0, h);
  col = col + mix(uSkyTint, vec3<f32>(0.89, 0.94, 0.96), 0.52) * rim * 0.17 * cloudDrift * (1.0 + in.gust * 1.15);
  col = col + vec3<f32>(0.78, 0.88, 0.76) * gustTipMask * 0.14 * cloudDrift * mix(0.55, 1.0, combinedShadow);

  let sssH = normalize(L + N * 0.42);
  let sss = pow(max(dot(V, -sssH), 0.0001), 3.0) * smoothstep(0.18, 0.95, h);
  col = col + mix(vec3<f32>(0.58, 0.82, 0.28), uSunColor, 0.42) * sss * 0.20 * cloudLight * dirShadow;


  // Upper tip darkening
  col = col * mix(1.0, 0.78, smoothstep(0.55, 1.0, h));

  // Tapered dark-ink 1-pass procedural anime lineart (crisp charcoal #0a0d0b at root -> feather-thin to zero at tip)
  let distLineFade = 1.0 - smoothstep(16.0, 38.0, in.fogDepth);
  let tipFade = 1.0 - smoothstep(0.24, 0.84, h);
  let lineWeight = 0.78 * tipFade * distLineFade;
  if (lineWeight > 0.001) {
    let wobble = sin(h * 15.0 + in.bladeSeed * 31.415) * 0.0045 * (1.0 - h);
    let localLineWidth = max(0.0, 0.068 * pow(max(1.0 - h, 0.0001), 1.85) + wobble);
    let edgeStroke = 1.0 - smoothstep(localLineWidth - aa, localLineWidth + aa, edgeDist);
    let inkCol = mix(vec3<f32>(0.0392, 0.0510, 0.0431), baseCol * 0.22, smoothstep(0.35, 0.90, h) * 0.35);
    col = mix(col, inkCol, edgeStroke * lineWeight);
  }

  // Distance blend + Macro drifting cloud shadow + Zone tint + Exact reference Mie fog
  let distGround = mix(uRootColor, vec3<f32>(0.42, 0.62, 0.25), 0.55);
  col = mix(distGround, col, clamp(in.distFade * 1.35, 0.0, 1.0));
  let gCloudSh = evalCloudShadow(in.worldPos.xz, uTime);
  col = col * gCloudSh * u.zoneTint.rgb;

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

  // Direct clamped sRGB output matching WebGL2 grassMat
  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}