// --- world/terrain.wgsl ---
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


@group(1) @binding(0) var tDirtMap     : texture_2d<f32>;
@group(1) @binding(1) var tDirtNormal  : texture_2d<f32>;
@group(1) @binding(2) var tGrassMap    : texture_2d<f32>;
@group(1) @binding(3) var tGrassNormal : texture_2d<f32>;
@group(1) @binding(4) var tSceneShadow : texture_2d<f32>;
@group(1) @binding(5) var tTerrainSplat : texture_2d<f32>;
@group(1) @binding(6) var tTerrainDetail : texture_2d<f32>;

@group(1) @binding(7) var tTerrainBakedAlbedo : texture_2d<f32>;
@group(1) @binding(8) var tTerrainBakedNormal : texture_2d<f32>;

struct MegaBakeMRT {
  @location(0) albedo : vec4<f32>,
  @location(1) norm   : vec4<f32>,
};

@fragment
fn fsBakeMega(in : SplatBakeOut) -> MegaBakeMRT {
  let wp = in.uv * 600.0 - vec2<f32>(300.0, 300.0);
  let splat = textureSampleLevel(tTerrainSplat, sampClamp, clamp(in.uv, vec2<f32>(0.0005), vec2<f32>(0.9995)), 0.0);
  let macroN    = splat.r;
  let midN      = splat.g;
  let sharpPath = splat.b;
  let dMid      = splat.a;

  let uvDirtNear = wp * 0.22;
  let uvDirtFar  = wp * 0.085 + vec2<f32>(0.37, 0.71);
  let uvGrNear   = wp * 0.24;
  let uvGrFar    = wp * 0.095 + vec2<f32>(0.51, 0.23);

  let detSample = textureSampleLevel(tTerrainDetail, sampRepeat, wp * 0.1, 0.0);
  let gTuft = detSample.r;
  let gFine = detSample.g;

  let grassDeep = vec3<f32>(0.18, 0.33, 0.16);
  let grassMid  = vec3<f32>(0.30, 0.49, 0.22);
  let grassTip  = vec3<f32>(0.49, 0.62, 0.28);
  let grassDry  = vec3<f32>(0.46, 0.51, 0.27);
  var colGrass  = mix(grassDeep, grassMid, smoothstep(0.25, 0.75, midN));
  colGrass = mix(colGrass, grassDry, smoothstep(0.52, 0.85, macroN) * 0.55);

  let gTexNear = textureSampleLevel(tGrassMap, sampRepeat, uvGrNear, 0.0).rgb;
  let gTexFar  = textureSampleLevel(tGrassMap, sampRepeat, uvGrFar,  0.0).rgb;
  // Match far-distance (nearFade = 0.0) grass tone so near->far transition has zero brightness seam
  let gN1Sample_unused = 0.0;
  let gN1Sample = textureSampleLevel(tGrassNormal, sampRepeat, uvGrNear, 0.0).rgb * 2.0 - vec3<f32>(1.0);
  let gN2Sample = textureSampleLevel(tGrassNormal, sampRepeat, uvGrFar,  0.0).rgb * 2.0 - vec3<f32>(1.0);
  let turfLuma  = dot(gTexNear, vec3<f32>(0.28, 0.59, 0.13));
  let crispGrass = mix(gTexNear, gTexFar, 0.46);
  colGrass = mix(colGrass, crispGrass, 0.94);

  let soilDark  = vec3<f32>(0.31, 0.26, 0.20);
  let soilMid   = vec3<f32>(0.47, 0.40, 0.31);
  let soilLight = vec3<f32>(0.58, 0.51, 0.40);
  var colDirt = mix(soilDark, soilMid, smoothstep(0.25, 0.72, dMid));
  colDirt = mix(colDirt, soilLight, smoothstep(0.62, 0.90, dMid) * 0.55);
  let dirtTexNear = textureSampleLevel(tDirtMap, sampRepeat, uvDirtNear, 0.0).rgb;
  let dirtTexFar  = textureSampleLevel(tDirtMap, sampRepeat, uvDirtFar,  0.0).rgb;
  let dGrain = detSample.g;
  let pebbleMask = 0.0;
  let dNSample = textureSampleLevel(tDirtNormal, sampRepeat, uvDirtNear, 0.0).rgb * 2.0 - vec3<f32>(1.0);
  let dirt1024 = mix(dirtTexNear, dirtTexFar, 0.46);
  colDirt = mix(colDirt, dirt1024, 0.88);

  var baseCol = mix(colGrass, colDirt, sharpPath);
  let edgeBand = sharpPath * (1.0 - sharpPath) * 4.0;
  let bankAO = 1.0 - edgeBand * 0.28;
  let lipLift = smoothstep(0.08, 0.28, sharpPath) * (1.0 - smoothstep(0.28, 0.50, sharpPath)) * 0.14;
  let pebPop = (pebbleMask * 0.12 - (1.0 - pebbleMask) * 0.03) * sharpPath;
  baseCol = baseCol * bankAO + vec3<f32>(0.09, 0.11, 0.06) * lipLift + vec3<f32>(pebPop);

  // Do NOT bake near-only turfCreviceAO into far albedo (prevents seam at transition ring)

  let gN = mix(gN1Sample, gN2Sample, 0.28);
  var nXZ = vec2<f32>(dNSample.x, dNSample.y) * ((1.85 + pebbleMask * 0.55) * sharpPath)
          + vec2<f32>(gN.x, gN.y) * (1.38 * (1.0 - sharpPath));
  let nEnc = clamp(nXZ * 0.25 + vec2<f32>(0.5, 0.5), vec2<f32>(0.0), vec2<f32>(1.0));

  var out : MegaBakeMRT;
  out.albedo = vec4<f32>(clamp(baseCol, vec3<f32>(0.0), vec3<f32>(1.0)), sharpPath);
  out.norm   = vec4<f32>(nEnc, clamp(pebbleMask, 0.0, 1.0), edgeBand);
  return out;
}


fn hash21Tile(p : vec2<f32>, period : f32) -> f32 {
  let m = p - floor(p / period) * period;
  return hash21(m);
}

fn hash22Tile(p : vec2<f32>, period : f32) -> vec2<f32> {
  let m = p - floor(p / period) * period;
  return hash22(m);
}

fn vnoiseTile(uv : vec2<f32>, period : f32) -> f32 {
  let p = uv * period;
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  let a = hash21Tile(i, period);
  let b = hash21Tile(i + vec2<f32>(1.0, 0.0), period);
  let c = hash21Tile(i + vec2<f32>(0.0, 1.0), period);
  let d = hash21Tile(i + vec2<f32>(1.0, 1.0), period);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

fn voronoiTile(uv : vec2<f32>, period : f32) -> vec2<f32> {
  let p = uv * period;
  let n = floor(p);
  let f = fract(p);
  var minDist = 1.0;
  var idVal = 0.0;
  for (var j : i32 = -1; j <= 1; j = j + 1) {
    for (var i : i32 = -1; i <= 1; i = i + 1) {
      let g = vec2<f32>(f32(i), f32(j));
      let o = hash22Tile(n + g, period);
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

@fragment
fn fsBakeDetail(in : SplatBakeOut) -> @location(0) vec4<f32> {
  // Seamless 10m x 10m world tile (~0.98cm/texel at 1024x1024)
  let gTuft = clamp(vnoiseTile(in.uv, 56.0), 0.0, 1.0);
  let gFine = clamp(vnoiseTile(in.uv, 160.0), 0.0, 1.0);
  let pebble = voronoiTile(in.uv, 48.0);
  let pMask = smoothstep(0.22, 0.11, pebble.x) * step(0.38, pebble.y);
  let pShade = clamp(pebble.y, 0.0, 1.0);
  return vec4<f32>(gTuft, gFine, pMask, pShade);
}

struct SplatBakeOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@vertex
fn vsBakeSplat(@builtin(vertex_index) vid : u32) -> SplatBakeOut {
  var out : SplatBakeOut;
  let x = f32((vid & 1u) << 2u) - 1.0;
  let y = f32((vid & 2u) << 1u) - 1.0;
  out.clipPos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

@fragment
fn fsBakeSplat(in : SplatBakeOut) -> @location(0) vec4<f32> {
  let wp = in.uv * 600.0 - vec2<f32>(300.0, 300.0);
  let macroN = clamp(fbm(wp * 0.035), 0.0, 1.0);
  let midN   = clamp(fbm(wp * 0.16 + vec2<f32>(4.2, -9.1)), 0.0, 1.0);
  let sharpPath = clamp(evalSharpPath(wp), 0.0, 1.0);
  let dMid   = clamp(vnoise(wp * 1.8 + vec2<f32>(-7.1, 3.4)), 0.0, 1.0);
  return vec4<f32>(macroN, midN, sharpPath, dMid);
}

struct TerrainIn {
  @location(0) pos  : vec3<f32>,
  @location(1) norm : vec3<f32>,
};

struct TerrainOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) fogDepth      : f32,
};

@vertex
fn vsMain(in : TerrainIn) -> TerrainOut {
  var out : TerrainOut;
  let wp = vec4<f32>(in.pos, 1.0);
  out.worldPos = wp.xyz;
  let mv = u.viewMat * wp;
  out.fogDepth = -mv.z;
  out.clipPos = u.viewProj * wp;
  return out;
}

// Exact 1:1 WGSL port of groundMat GLSL3 (lines 8746-9012) — direct sRGB display output matching WebGL2 reference
@fragment
fn fsMain(in : TerrainOut) -> @location(0) vec4<f32> {
  let wp = in.worldPos.xz;
  let toCam = u.camPos.xyz - in.worldPos;
  let dist = length(toCam);
  let nearFade  = 1.0 - smoothstep(10.0, 42.0, dist);
  let microFade = 1.0 - smoothstep(6.0, 26.0, dist);
  let midFade   = 1.0 - smoothstep(24.0, 120.0, dist);

  let shUv = clamp((wp + vec2<f32>(175.0)) / 350.0, vec2<f32>(0.0005), vec2<f32>(0.9995));
  let megaUv = clamp((wp + vec2<f32>(300.0)) / 600.0, vec2<f32>(0.0005), vec2<f32>(0.9995));

  // Precompute derivatives in uniform control flow BEFORE near/far branch (WGSL rule)
  let uvDirtNear = wp * 0.22;
  let uvDirtFar  = wp * 0.085 + vec2<f32>(0.37, 0.71);
  let uvGrNear   = wp * 0.24;
  let uvGrFar    = wp * 0.095 + vec2<f32>(0.51, 0.23);
  let dDirtNearX = dpdx(uvDirtNear); let dDirtNearY = dpdy(uvDirtNear);
  let dDirtFarX  = dpdx(uvDirtFar);  let dDirtFarY  = dpdy(uvDirtFar);
  let dGrNearX   = dpdx(uvGrNear);   let dGrNearY   = dpdy(uvGrNear);
  let dGrFarX    = dpdx(uvGrFar);    let dGrFarY    = dpdy(uvGrFar);

  var baseCol = vec3<f32>(0.0);
  var sharpPath = 0.0;
  var pebbleMask = 0.0;
  var hC = 0.5;
  var turfLuma = 0.35;
  var n = vec3<f32>(0.0, 1.0, 0.0);

  let farBlend = smoothstep(240.0, 340.0, dist); // Keep crisp mipmapped tiling ground across entire visible map
  if (farBlend >= 0.999) {
    // Far terrain (>= 38m): ultra-fast 2-tap 4K Mega Bake
    let megaAlb = textureSampleLevel(tTerrainBakedAlbedo, sampClamp, megaUv, 0.0);
    let megaNrm = textureSampleLevel(tTerrainBakedNormal, sampClamp, megaUv, 0.0);
    baseCol = megaAlb.rgb;
    sharpPath = megaAlb.a;
    let nXZ = (megaNrm.xy - vec2<f32>(0.5, 0.5)) * 4.0;
    pebbleMask = megaNrm.z;
    let edgeBand = megaNrm.w;
    if (nearFade > 0.01) {
      n = normalize(vec3<f32>(nXZ.x * nearFade + edgeBand * 0.22, 1.0, nXZ.y * nearFade - edgeBand * 0.16));
    }
  } else {
    // Near terrain (<= 38m): razor-sharp tiling albedo/normals + 4K Splat + 1K seamless Detail
    let splat = textureSampleLevel(tTerrainSplat, sampClamp, megaUv, 0.0);
    let macroN = splat.r;
    let midN   = splat.g;
    sharpPath  = splat.b;
    let detSample = textureSampleLevel(tTerrainDetail, sampRepeat, wp * 0.1, 0.0);

    var dNSample  = vec3<f32>(0.0, 0.0, 1.0);
    var gN1Sample = vec3<f32>(0.0, 0.0, 1.0);
    var gN2Sample = vec3<f32>(0.0, 0.0, 1.0);
    var gTuft = 0.5;
    var gFine = 0.5;

    let grassDeep = vec3<f32>(0.18, 0.33, 0.16);
    let grassMid  = vec3<f32>(0.30, 0.49, 0.22);
    let grassTip  = vec3<f32>(0.49, 0.62, 0.28);
    let grassDry  = vec3<f32>(0.46, 0.51, 0.27);
    var colGrass  = mix(grassDeep, grassMid, smoothstep(0.25, 0.75, midN));
    colGrass = mix(colGrass, grassDry, smoothstep(0.52, 0.85, macroN) * 0.55);

    if (sharpPath < 0.99) {
      let gTexNear = textureSampleGrad(tGrassMap, sampRepeat, uvGrNear, dGrNearX, dGrNearY).rgb;
      let gTexFar  = textureSampleGrad(tGrassMap, sampRepeat, uvGrFar,  dGrFarX,  dGrFarY).rgb;
      gTuft = detSample.r;
      gFine = detSample.g;
      colGrass = mix(colGrass, grassDeep * 0.88, (1.0 - gTuft) * 0.42 * nearFade);
      colGrass = mix(colGrass, grassTip, smoothstep(0.56, 0.90, gTuft) * 0.48 * nearFade);
      colGrass = colGrass + vec3<f32>((gFine - 0.5) * 0.075 * microFade);
      gN1Sample = textureSampleGrad(tGrassNormal, sampRepeat, uvGrNear, dGrNearX, dGrNearY).rgb * 2.0 - vec3<f32>(1.0);
      gN2Sample = textureSampleGrad(tGrassNormal, sampRepeat, uvGrFar,  dGrFarX,  dGrFarY).rgb * 2.0 - vec3<f32>(1.0);
      turfLuma  = dot(gTexNear, vec3<f32>(0.28, 0.59, 0.13));
      let crispGrass = mix(gTexNear, gTexFar, 0.30 + 0.16 * (1.0 - nearFade));
      colGrass = mix(colGrass, crispGrass, 0.94);
    }

    var dMid = 0.5;
    var dGrain = 0.5;
    let soilDark  = vec3<f32>(0.31, 0.26, 0.20);
    let soilMid   = vec3<f32>(0.47, 0.40, 0.31);
    let soilLight = vec3<f32>(0.58, 0.51, 0.40);
    var colDirt   = soilMid;

    if (sharpPath > 0.01) {
      let dirtTexNear = textureSampleGrad(tDirtMap, sampRepeat, uvDirtNear, dDirtNearX, dDirtNearY).rgb;
      let dirtTexFar  = textureSampleGrad(tDirtMap, sampRepeat, uvDirtFar,  dDirtFarX,  dDirtFarY).rgb;
      dMid = splat.a;
      colDirt = mix(soilDark, soilMid, smoothstep(0.25, 0.72, dMid));
      colDirt = mix(colDirt, soilLight, smoothstep(0.62, 0.90, dMid) * 0.55);
      dGrain = detSample.g;
      colDirt = colDirt + vec3<f32>((dGrain - 0.5) * 0.10 * nearFade);
      let pebbleFade = 1.0 - smoothstep(8.0, 18.0, dist);
      if (pebbleFade > 0.01) {
        pebbleMask = detSample.b * pebbleFade;
        let pebbleCol = mix(vec3<f32>(0.52, 0.50, 0.46), vec3<f32>(0.66, 0.63, 0.58), detSample.a);
        colDirt = mix(colDirt, pebbleCol, pebbleMask * 0.75);
      }
      dNSample = textureSampleGrad(tDirtNormal, sampRepeat, uvDirtNear, dDirtNearX, dDirtNearY).rgb * 2.0 - vec3<f32>(1.0);
      let dirt1024 = mix(dirtTexNear, dirtTexFar, 0.28 + 0.18 * (1.0 - nearFade));
      colDirt = mix(colDirt, dirt1024, 0.88);
    }

    baseCol = mix(colGrass, colDirt, sharpPath);
    let edgeBand = sharpPath * (1.0 - sharpPath) * 4.0;
    let bankAO = 1.0 - edgeBand * 0.28;
    let lipLift = smoothstep(0.08, 0.28, sharpPath) * (1.0 - smoothstep(0.28, 0.50, sharpPath)) * 0.14;
    let pebPop = (pebbleMask * 0.12 - (1.0 - pebbleMask) * 0.03) * sharpPath * nearFade;
    baseCol = baseCol * bankAO + vec3<f32>(0.09, 0.11, 0.06) * lipLift + vec3<f32>(pebPop);

    let hGrass = gTuft * 0.65 + gFine * 0.35;
    let hDirt  = dMid * 0.45 + dGrain * 0.25 + pebbleMask * 0.60;
    let dN = select(vec3<f32>(0.0, 0.0, 1.0), dNSample, sharpPath > 0.01);
    hC = mix(hGrass, hDirt + dN.x * 0.12 + dN.y * 0.12, sharpPath);

    var nXZ = vec2<f32>(0.0, 0.0);
    if (sharpPath > 0.01) {
      nXZ = nXZ + vec2<f32>(dN.x, dN.y) * ((1.85 + pebbleMask * 0.55) * sharpPath);
    }
    if (sharpPath < 0.99) {
      let gN = mix(gN1Sample, gN2Sample, 0.28);
      nXZ = nXZ + vec2<f32>(gN.x, gN.y) * (1.38 * (1.0 - sharpPath));
    }
    n = normalize(vec3<f32>(nXZ.x * nearFade + edgeBand * 0.22, 1.0, nXZ.y * nearFade - edgeBand * 0.16));
    if (farBlend > 0.001) {
      let megaAlbB = textureSampleLevel(tTerrainBakedAlbedo, sampClamp, megaUv, 0.0);
      baseCol = mix(baseCol, megaAlbB.rgb, farBlend);
    }
  }

  // Distance-tiered directional shadow on terrain:
  // <= 35m: crisp 3x3 PCF (evalDirShadowPCF)
  // 35m..68m: fast 1-tap Cascade 1 shadow compare
  // > 68m: rely on baked 1024x1024 tSceneShadow (0 dynamic shadow taps)
  var dirShadow = 1.0;
  if (dist <= 35.0) {
    dirShadow = evalDirShadowPCF(in.worldPos, n);
  } else if (dist <= 68.0) {
    let shStr = uShadow.shadowParams.z;
    if (shStr > 0.001) {
      let shFade = 1.0 - smoothstep(52.0, 68.0, dist);
      let dP = in.worldPos - u.playerPos.xyz;
      let sProj = dot(dP, u.sunDir.xyz);
      let pSq = max(0.0, dot(dP, dP) - sProj * sProj);
      let c1R = uShadow.extraParams.w;
      if (sProj >= -82.0 && sProj <= 62.0 && (c1R <= 0.0 || pSq <= c1R)) {
        let clip1 = uShadow.lightViewProj1 * vec4<f32>(in.worldPos + n * 0.05, 1.0);
        let ndc1 = clip1.xyz / max(clip1.w, 1e-6);
        let e1 = max(abs(ndc1.x), abs(ndc1.y));
        if (e1 < 0.98 && ndc1.z >= 0.0 && ndc1.z <= 1.0) {
          let uv1 = clamp(vec2<f32>(ndc1.x * 0.5 + 0.5, 0.5 - ndc1.y * 0.5), vec2<f32>(0.001), vec2<f32>(0.999));
          let zR1 = clamp(ndc1.z - uShadow.shadowParams.y, 0.0, 1.0);
          let tap1 = textureSampleCompareLevel(dirShadowMap, dirShadowSamp, uv1, 1, zR1);
          let bFade1 = 1.0 - smoothstep(0.82, 0.98, e1);
          dirShadow = mix(1.0, tap1, bFade1 * shStr * shFade);
        }
      }
    }
  }

  let L = normalize(u.sunDir.xyz);
  let V = normalize(toCam);
  let ndl = max(dot(n, L), 0.0);
  let sunWrap = smoothstep(0.0, 0.96, ndl * 0.52 + 0.48);

  // Baked static scene shadow map (uniform sample in uniform control flow)
  let bakedSample = textureSampleLevel(tSceneShadow, sampClamp, clamp(shUv, vec2<f32>(0.002), vec2<f32>(0.998)), 0.0).rg;
  let shEdge = max(abs(wp.x), abs(wp.y));
  let shValid = 1.0 - smoothstep(155.0, 174.0, shEdge);
  let bakedShRaw = select(vec2<f32>(0.85, 1.0), bakedSample, u.fogColor.w > 0.5);
  let bakedSh = mix(vec2<f32>(1.0, 1.0), bakedShRaw, shValid);
  let sceneLight = mix(0.66, 1.18, bakedSh.r);
  let clumpAO = mix(0.46, 1.0, bakedSh.g);


  let uTimeVal = u.playerPos.w;
  let cloudWave = sin(dot(wp, vec2<f32>(0.036, 0.013)) - uTimeVal * 0.24) * 0.55
                + sin(dot(wp, vec2<f32>(-0.019, 0.042)) - uTimeVal * 0.16) * 0.45;
  let cloudDrift = 1.0 + cloudWave * 0.065;

  let combinedShadow = min(bakedSh.r, dirShadow);
  let litFactor = clamp(combinedShadow * (0.45 + 0.55 * sunWrap), 0.0, 1.0);
  let hueShift = mix(vec3<f32>(0.84, 0.92, 1.03), vec3<f32>(1.04, 1.03, 0.96), litFactor);
  var lightCol = mix(u.shadowTint.rgb * 0.94, u.lightColor.rgb * 1.05, sunWrap * combinedShadow);
  lightCol = mix(lightCol * 0.80 + u.shadowTint.rgb * 0.12, lightCol * 1.12, combinedShadow);
  let cloudLight = sceneLight * cloudDrift;
  var col = baseCol * lightCol * hueShift * cloudDrift * clumpAO;

  let ao = mix(0.86, 1.04, clamp(hC, 0.0, 1.0));
  col = col * mix(1.0, ao, 0.50 * midFade);

  // Micro blade-crevice AO on grassy turf (faded out across sandy-pebble riverbank)
  let turfCreviceAO = mix(0.76, 1.08, smoothstep(0.12, 0.44, turfLuma));
  col = col * mix(1.0, turfCreviceAO, (1.0 - sharpPath)  * nearFade * 0.72);

  // Damp pre-rain specular highlight on pebbles, velvety turf sheen, and subtle wet shoreline sheen
  let H = normalize(L + V);
  let shMask = dirShadow * mix(0.26, 1.0, clumpAO);
  let ndh = max(dot(n, H), 0.0001);
  let pebbleRoundSheen = pow(ndh, 18.0) * sharpPath * nearFade * 0.30 * cloudLight * shMask;
  let turfVelvetSheen  = pow(ndh, 14.0) * (1.0 - sharpPath)  * nearFade * 0.24 * cloudLight * shMask;
  col = col + u.lightColor.rgb * (pebbleRoundSheen + turfVelvetSheen);

  let fresnel = pow(max(1.0 - max(dot(n, V), 0.0), 0.0001), 2.8);
  col = mix(col, u.fogColor.rgb * 1.08, fresnel * 0.30 * (0.45 + 0.55 * cloudLight) * shMask);

  // Height-aware atmospheric depth fog + Aerial Perspective Mie sun in-scattering
  let fd = u.shadowTint.w * in.fogDepth;
  let valleyMist = 0.0;
  let fogFactor = 0.0;
  var depthFogCol = mix(
    u.fogColor.rgb * vec3<f32>(0.90, 0.94, 1.02),
    u.fogColor.rgb * vec3<f32>(1.06, 1.07, 1.08),
    smoothstep(-2.0, 12.0, in.worldPos.y)
  );
  let viewRay = normalize(in.worldPos - u.camPos.xyz);
  let sunMie = pow(max(dot(viewRay, L), 0.0001), 6.0);
  depthFogCol = mix(depthFogCol, vec3<f32>(0.96, 0.92, 0.80), sunMie * 0.38 * smoothstep(18.0, 95.0, in.fogDepth));

  let cloudShadow = evalCloudShadow(wp, uTimeVal);
  col = col * cloudShadow * u.zoneTint.rgb;
  col = mix(col, depthFogCol, fogFactor);

  // Direct sRGB output matching WebGL2 groundMat (avoids ACES double-contrast & orange dirt shift)
  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}