// --- world/atmosphere_vfx.wgsl ---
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

struct AtmoVertIn {
  @location(0) localPos : vec2<f32>, // x in [-0.5..0.5], y in [-0.5..0.5]
  @location(1) uv       : vec2<f32>, // [0..1]
  @location(2) instA    : vec4<f32>, // origin / orbit
  @location(3) instB    : vec4<f32>, // motion / scale
  @location(4) instC    : vec4<f32>, // orientation / anim / tier
  @location(5) instD    : vec4<f32>, // rgb = color, w = vfxKind (0=wind, 1=pollen, 2=mist, 3=firefly, 4=leaf, 5=bird)
};

struct AtmoVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv            : vec2<f32>,
  @location(1) colorAlpha    : vec4<f32>,
  @location(2) vfxKind       : f32,
  @location(3) fogDepth      : f32,
  @location(4) extraParam    : f32,
};

fn wrapCoordAtmo(val : f32, center : f32, halfSpan : f32) -> f32 {
  let span = halfSpan * 2.0;
  let shifted = val - (center - halfSpan);
  return (center - halfSpan) + (shifted - floor(shifted / span) * span);
}

// Smooth 3D Anime Wind Ribbon spine: flowing S-curve + optional calligraphy spiral tip + terrain-hugging height
fn evalWindSpine(
  t : f32,
  len : f32,
  phase : f32,
  elapsed : f32,
  curlStyle : f32,
  cy : f32,
  sy : f32,
  wx : f32,
  wz : f32,
  baseH : f32
) -> vec3<f32> {
  let wavePhase = t * 5.2 - elapsed * 2.55 + phase;
  let syCurve = sin(wavePhase) * 0.34 + sin(wavePhase * 1.85 + 1.15) * 0.11;
  let szCurve = cos(wavePhase * 0.85 + phase * 0.5) * 0.44;
  let gentleLift = (t - 0.5) * 0.24 * sin(elapsed * 0.85 + phase);

  var lx = (t - 0.5) * len;
  var ly = syCurve + gentleLift;
  var lz = szCurve;

  let curlAmt = abs(curlStyle);
  if (curlAmt > 0.05) {
    let uCurl = smoothstep(0.56, 1.0, t);
    let curlDir = select(-1.0, 1.0, curlStyle >= 0.0);
    let theta = uCurl * 4.35; // ~250 deg graceful anime wind swirl
    let rad = (0.34 + 0.15 * curlAmt) * (1.0 - 0.42 * uCurl);
    lx = lx - uCurl * uCurl * 0.92 * curlAmt + sin(theta) * rad * uCurl;
    ly = ly + (1.0 - cos(theta)) * rad * uCurl * curlDir;
    lz = lz + sin(theta * 0.5) * rad * 0.36 * uCurl * curlDir;
  }

  let ox = lx * cy + lz * sy;
  let oz = -lx * sy + lz * cy;
  let px = wx + ox;
  let pz = wz + oz;
  let py = getTerrainHeight(px, pz) + baseH + sin(elapsed * 1.15 + phase) * 0.20 + ly;
  return vec3<f32>(px, py, pz);
}

@vertex
fn vsMain(in : AtmoVertIn) -> AtmoVertOut {
  let elapsed = u.zoneTint.w;
  let uTime = u.playerPos.w;
  let kind = in.instD.w;

  let camRight = vec3<f32>(u.viewMat[0][0], u.viewMat[1][0], u.viewMat[2][0]);
  let camUp    = vec3<f32>(u.viewMat[0][1], u.viewMat[1][1], u.viewMat[2][1]);

  var wp = vec3<f32>(0.0, 0.0, 0.0);
  var cullPos = vec3<f32>(0.0, 0.0, 0.0);
  var outColor = in.instD.rgb;
  var alphaVal = 1.0;
  var extra = 0.0;

  if (kind < 0.5) {
    // ---- 0: 26 ANIME WIND TRAILS (28-seg S-curve + spiral curl + camera-facing ribbon + terrain-hugging) ----
    let curlStyle = in.instA.w;
    let speed     = in.instB.x;
    let phase     = in.instB.y;
    let scX       = in.instB.z;
    let scY       = in.instB.w;
    let rotY      = in.instC.x;
    let gustCycle = in.instC.y;
    let baseA     = in.instC.z;
    let halfS     = in.instC.w; // 28.0

    let cy = cos(rotY);
    let sy = sin(rotY);
    let wx = wrapCoordAtmo(in.instA.x + speed * elapsed, u.playerPos.x, halfS);
    let wz = wrapCoordAtmo(in.instA.z + speed * 0.36 * elapsed, u.playerPos.z, halfS);

    let t = in.uv.x;
    let len = 8.4 * scX;
    let pCenter = evalWindSpine(t, len, phase, elapsed, curlStyle, cy, sy, wx, wz, in.instA.y);
    let dt = 0.02;
    let pPrev = evalWindSpine(max(0.0, t - dt), len, phase, elapsed, curlStyle, cy, sy, wx, wz, in.instA.y);
    let pNext = evalWindSpine(min(1.0, t + dt), len, phase, elapsed, curlStyle, cy, sy, wx, wz, in.instA.y);
    let tangent = normalize(pNext - pPrev + vec3<f32>(0.0001, 0.0, 0.0));

    cullPos = pCenter;
    let viewDir = normalize(u.camPos.xyz - pCenter + vec3<f32>(0.0, 0.0001, 0.0));
    let rawSide = cross(tangent, viewDir);
    let side = select(camUp, normalize(rawSide), dot(rawSide, rawSide) > 0.0001);

    // Wide, plush wispy air-current ribbon profile (misty & airy, never a hard thin wire)
    let taper = pow(max(0.0001, sin(t * 3.14159265)), 0.62);
    let halfWidth = (0.30 + 0.16 * scY) * taper;

    wp = pCenter + side * (in.localPos.y * 2.0 * halfWidth);

    // Travelling gust lifecycle (0..1) passed via extraParam to fragment shader
    let gustT = fract(elapsed * (0.21 + gustCycle * 0.14) + phase * 0.15915494);
    alphaVal = baseA;
    extra = gustT;
  } else if (kind < 1.5) {
    // ---- 1: 1:1 190 FLOATING POLLEN / DRIFTING LEAF MOTES ----
    let halfS = in.instA.w; // 24.0
    let speed = in.instB.x;
    let phase = in.instB.y;
    let sz    = in.instB.z; // 0.06 world units
    let baseA = in.instB.w; // 0.34

    let wx = wrapCoordAtmo(in.instA.x + speed * elapsed, u.playerPos.x, halfS);
    let wz = wrapCoordAtmo(in.instA.z + speed * 0.36 * elapsed, u.playerPos.z, halfS);
    let wy = getTerrainHeight(wx, wz) + in.instA.y + sin(elapsed * 1.8 + phase) * 0.25;

    // Preserve minimum visibility at distance matching gl_PointSize clamp(1.0, 24.0)
    let centerPos = vec3<f32>(wx, wy, wz);
    cullPos = centerPos;
    let dCam = length(u.camPos.xyz - centerPos);
    let worldSz = clamp(sz, dCam * 0.0012, dCam * 0.025);
    wp = centerPos + camRight * (in.localPos.x * worldSz) + camUp * (in.localPos.y * worldSz);
    alphaVal = baseA;
    extra = phase;
  } else if (kind < 2.5) {
    // ---- 2: 1:1 12 GROUND MIST PLANES (PlaneGeometry(18.0, 4.2)) ----
    let halfS = in.instA.w; // 36.0
    let speed = in.instB.x;
    let phase = in.instB.y;
    let wid   = in.instB.z; // 18.0 * scX
    let hgt   = in.instB.w; // 4.2 * scY
    let rotY  = in.instC.x;
    let baseA = in.instC.y; // 0.13

    let lx = in.localPos.x * wid;
    let ly = in.localPos.y * hgt;
    let cy = cos(rotY);
    let sy = sin(rotY);

    let wx = wrapCoordAtmo(in.instA.x + speed * elapsed, u.playerPos.x, halfS);
    let wz = wrapCoordAtmo(in.instA.z + speed * 0.36 * elapsed, u.playerPos.z, halfS);
    let wy = getTerrainHeight(wx, wz) + in.instA.y + sin(elapsed * 0.7 + phase) * 0.16;

    cullPos = vec3<f32>(wx, wy, wz);
    wp = vec3<f32>(wx + lx * cy, wy + ly, wz - lx * sy);
    alphaVal = baseA;
    extra = phase;
  } else if (kind < 3.5) {
    // ---- 3: 1:1 44 WARM GLOWING FIREFLIES AROUND ANCIENT TREE (Additive) ----
    let ph  = in.instB.x;
    let rad = in.instB.y;
    let spd = in.instB.z;
    let aSize = in.instA.w; // 1.15..2.50
    let t = uTime * spd;

    var center = in.instA.xyz;
    center.x = center.x + sin(t + ph) * rad + cos(t * 0.43 + ph * 1.7) * (rad * 0.45);
    center.z = center.z + cos(t * 0.87 + ph * 1.3) * rad + sin(t * 0.39 + ph) * (rad * 0.45);
    center.y = center.y + sin(t * 1.35 + ph * 2.1) * 0.42;

    cullPos = center;
    let distCam = length(u.camPos.xyz - center);
    let distFade = 1.0 - smoothstep(46.0, 82.0, distCam);
    let blink = pow(max(0.5 + 0.5 * sin(uTime * (0.95 + spd * 0.8) + ph * 3.1), 0.0001), 2.0);
    // Match reference gl_PointSize = clamp(aSize * (165.0 / max(4.5, -mv.z)) * (0.78 + 0.32 * blink), 2.5, 22.0)
    let mvCenter = u.viewMat * vec4<f32>(center, 1.0);
    let viewZ = max(4.5, -mvCenter.z);
    let pxSz = clamp(aSize * (165.0 / viewZ) * (0.78 + 0.32 * blink), 2.5, 22.0);
    let curSz = (pxSz / 1080.0) * (2.0 * max(0.5, -mvCenter.z) * 0.3443) * step(0.005, distFade);

    wp = center + camRight * (in.localPos.x * curSz) + camUp * (in.localPos.y * curSz);
    alphaVal = (0.30 + 0.70 * blink) * distFade;
    extra = blink;
  } else if (kind < 4.5) {
    // ---- 4: 1:1 65 FALLING LEAVES AROUND ANCIENT TREE (34, -64) ----
    let fallSpan   = in.instA.w;
    let fallSpeed  = in.instB.x;
    let driftSpeed = in.instB.y;
    let phase      = in.instB.z;
    let sz         = in.instB.w; // 0.42
    let idxFloat   = in.instC.x;
    let initFrac   = in.instC.y;

    let cycleDur = fallSpan / max(fallSpeed, 0.25);
    let totalCycles = floor(initFrac + elapsed / cycleDur);
    let fracAge = fract(initFrac + elapsed / cycleDur);
    let age = fracAge * cycleDur;

    // Deterministic per-cycle respawn jitter matching reference sin(elapsed + i) * 1.6
    let jitterX = sin(totalCycles * 2.3 + idxFloat) * 1.6;
    let jitterZ = cos(totalCycles * 1.7 + idxFloat) * 1.6;
    let wx = in.instA.x + jitterX + driftSpeed * age + sin(elapsed * 2.1 + phase) * 0.55;
    let wz = in.instA.z + jitterZ + driftSpeed * 0.36 * age + cos(elapsed * 1.8 + phase) * 0.35;
    let gy = getTerrainHeight(wx, wz);
    let wy = max(gy + 0.08, in.instA.y - fallSpeed * age);

    // Reference distance cull: camera within 95m of tree (34, -64)
    let treeDx = u.camPos.x - 34.0;
    let treeDz = u.camPos.z + 64.0;
    let distVis = step(treeDx * treeDx + treeDz * treeDz, 95.0 * 95.0);
    let lifeFade = smoothstep(0.0, 0.04, fracAge) * (1.0 - smoothstep(0.92, 1.0, fracAge));

    let curSz = sz * distVis;
    wp = vec3<f32>(wx, wy, wz) + camRight * (in.localPos.x * curSz) + camUp * (in.localPos.y * curSz);
    alphaVal = 0.86 * lifeFade * distVis;
    extra = phase;
  } else {
    // ---- 5: 1:1 2-TIER SKY BIRDS (6 near hero + 20 distant gliding flock) ----
    let cx = in.instA.x;
    let cz = in.instA.y;
    let rx = in.instA.z;
    let rz = in.instA.w;
    let baseY = in.instB.x;
    let yAmp  = in.instB.y;
    let spdDir = in.instB.z;
    let phase = in.instB.w;
    let sc = in.instC.x;
    let flapFreq = in.instC.y;
    let glideOff = in.instC.z;
    let isNearTier = in.instC.w;

    let dirSign = select(-1.0, 1.0, spdDir >= 0.0);
    let ang = elapsed * spdDir + phase;
    let dAng = 0.04 * dirSign;

    let bPos = vec3<f32>(
      cx + cos(ang) * rx,
      baseY + sin(elapsed * 0.45 + phase) * yAmp,
      cz + sin(ang) * rz
    );
    let bNext = vec3<f32>(
      cx + cos(ang + dAng) * rx,
      baseY + sin((elapsed + 0.08) * 0.45 + phase) * yAmp,
      cz + sin(ang + dAng) * rz
    );

    let fwd = normalize(bNext - bPos);
    let sideR = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), fwd));
    let upVec = cross(fwd, sideR);

    // Exact reference flapping vs soaring glide envelope (6.5s cycle, 2.4s flap window)
    let tCycle = elapsed + glideOff;
    let cycle = tCycle - floor(tCycle / 6.5) * 6.5;
    let isFlapping = step(cycle, 2.4);
    let env = isFlapping * sin((cycle / 2.4) * PI);
    let flap = sin(elapsed * flapFreq + phase * 3.0) * (0.10 + 0.56 * env);
    let outerLag = sin(elapsed * flapFreq + phase * 3.0 - 0.65) * (0.08 + 0.48 * env);

    // 58m LOD threshold for the 6 hero birds (matches LOD_DIST_SQ = 58*58)
    cullPos = bPos;
    let camDelta = bPos - u.camPos.xyz;
    let distSq = dot(camDelta, camDelta);
    let useNearLod = step(0.5, isNearTier) * step(distSq, 58.0 * 58.0);

    let span = in.localPos.x * 2.0; // -1..+1
    let absSpan = abs(span);

    if (useNearLod > 0.5) {
      // Near articulated 3D bird: fuselage + inner/outer bending wings + banking
      let chord = in.localPos.y * mix(0.38, 0.12, absSpan);
      let fuselage = (1.0 - smoothstep(0.0, 0.18, absSpan)) * 0.34;
      let sweepBack = -absSpan * 0.30 + fuselage;

      let innerLift = min(absSpan, 0.50) * flap * 0.90;
      let outerLift = max(0.0, absSpan - 0.50) * outerLag * 1.15;
      let bank = dirSign * 0.24;

      let localX = span * 1.48 * sc;
      let localY = (0.02 + innerLift + outerLift + span * bank * 0.45) * sc;
      let localZ = (chord + sweepBack) * sc;

      wp = bPos + sideR * localX + upVec * localY + fwd * localZ;
      outColor = mix(vec3<f32>(0.224, 0.259, 0.294), vec3<f32>(0.141, 0.169, 0.200), smoothstep(0.45, 0.95, absSpan));
      alphaVal = 1.0;
    } else {
      // Far V-silhouette bird: exact reference farWingVerts (+/-0.95, 0.12, -0.18) & flap Y-scale
      let farSc = select(sc, sc * 1.15, isNearTier > 0.5);
      let chord = in.localPos.y * mix(0.28, 0.04, absSpan);
      let sweepBack = -absSpan * 0.18;
      let yScale = max(0.25, 1.0 + flap * 1.45);

      let localX = span * 0.95 * farSc;
      let localY = (absSpan * 0.12) * yScale * farSc;
      let localZ = (chord + sweepBack) * farSc;

      wp = bPos + sideR * localX + upVec * localY + fwd * localZ;
      outColor = vec3<f32>(0.169, 0.200, 0.235); // #2b333c
      alphaVal = 0.78;
    }
    extra = absSpan;
  }

  var out : AtmoVertOut;
  // GPU 6-plane Frustum Culling on instance center (cullPos) so birds/pollen/wind never stretch or leak outside cone
  if (u.cullParams.z > 0.5) {
    let testPos = select(cullPos, wp, kind > 3.5 && kind < 4.5);
    var vfxRad = 0.35;
    if (kind < 0.5) { vfxRad = 1.6; }
    else if (kind > 1.5 && kind < 2.5) { vfxRad = 4.0; }
    else if (kind > 4.5) { vfxRad = 0.95; }
    for (var fp : u32 = 0u; fp < 6u; fp = fp + 1u) {
      let pl = u.frustumPlanes[fp];
      if (dot(pl.xyz, testPos) + pl.w < -vfxRad) {
        out.clipPos = vec4<f32>(2.0, 2.0, 2.0, 1.0);
        out.uv = vec2<f32>(0.0);
        out.colorAlpha = vec4<f32>(0.0);
        out.vfxKind = kind;
        out.fogDepth = 0.0;
        out.extraParam = 0.0;
        return out;
      }
    }
  }
  let mv = u.viewMat * vec4<f32>(wp, 1.0);
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.uv = in.uv;
  out.colorAlpha = vec4<f32>(outColor, alphaVal);
  out.vfxKind = kind;
  out.fogDepth = max(0.0, -mv.z);
  out.extraParam = extra;
  return out;
}

@fragment
fn fsMain(in : AtmoVertOut) -> @location(0) vec4<f32> {
  let kind = in.vfxKind;
  let fd = min(u.shadowTint.w * in.fogDepth, 8.0);
  let fogFactor = 0.0;

  if (kind < 0.5) {
    // 0: Soft Misty Wind Stream — vaporous feathered air wisps with flowing fbm noise & gentle near-fade
    let uCoord = in.uv.x;
    let vDist = abs(in.uv.y - 0.5) * 2.0;
    let gustT = in.extraParam;
    let elapsed = u.zoneTint.w;

    // Smooth travelling mist-gust envelope
    let headPos = gustT * 1.72;
    let drawIn  = smoothstep(headPos - 0.96, headPos - 0.28, uCoord);
    let drawOut = 1.0 - smoothstep(headPos - 0.16, headPos + 0.12, uCoord);
    let gustWindow = drawIn * drawOut * sin(clamp(gustT, 0.0, 1.0) * 3.14159265);

    // Vaporous fbm mist filaments scrolling softly along the wind stream
    let mistUv = vec2<f32>(uCoord * 3.6 - elapsed * 0.65 + gustT * 4.0, in.uv.y * 2.2 + gustT * 2.7);
    let mistTex = fbm(mistUv);
    let fineWisp = vnoise(vec2<f32>(uCoord * 7.5 - elapsed * 1.1, in.uv.y * 3.8));
    let vaporMask = smoothstep(0.22, 0.82, mistTex * 0.72 + fineWisp * 0.28);

    // Ultra-soft feathered Gaussian falloff (zero hard line edge)
    let core = exp(-vDist * vDist * 2.6);
    let edgeSoft = 1.0 - smoothstep(0.42, 1.0, vDist);
    let endSoft = smoothstep(0.0, 0.24, uCoord) * (1.0 - smoothstep(0.72, 1.0, uCoord));
    let nearFade = smoothstep(3.2, 8.2, in.fogDepth);

    let a = core * edgeSoft * endSoft * gustWindow * (0.42 + 0.58 * vaporMask) * nearFade * in.colorAlpha.a;
    if (a < 0.005) { discard; }

    // Ethereal misty silver-white blending organically into morning fog
    let mistCol = mix(u.fogColor.rgb * 1.12, vec3<f32>(0.91, 0.95, 0.98), core * 0.38);
    let col = mix(mistCol, u.fogColor.rgb, fogFactor * 0.75);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), clamp(a, 0.0, 0.42));
  }

  if (kind < 1.5) {
    // 1: Soft circular floating pollen mote (#b4beb0, exp2 fog — no square pixel edges)
    let d = in.uv - vec2<f32>(0.5, 0.5);
    let r2 = dot(d, d);
    if (r2 > 0.25) { discard; }
    let circleA = smoothstep(0.25, 0.04, r2) * in.colorAlpha.a;
    let col = mix(in.colorAlpha.rgb, u.fogColor.rgb, fogFactor);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), circleA);
  }

  if (kind < 2.5) {
    // 2: 1:1 Ground Mist Wisp (exact 3-stop elliptical Canvas radial gradient * 0.13)
    // Reference gradient: (128,64) r=6..120 on 256x128 canvas with scale(1.0, 0.55) clip arc(128,116,120)
    let px = (in.uv.x - 0.5) * 256.0;
    let py = (in.uv.y - 0.5) * 128.0;
    // Check elliptical clip arc(128, 116*0.55=63.8, rx=120, ry=66)
    let ex = px / 120.0;
    let ey = py / 66.0;
    if (ex * ex + ey * ey > 1.0) { discard; }
    let rg = clamp((length(vec2<f32>(px, py)) - 6.0) / 114.0, 0.0, 1.0);
    var texCol : vec3<f32>;
    var texA : f32;
    if (rg < 0.45) {
      let t = rg / 0.45;
      texCol = mix(vec3<f32>(0.847, 0.878, 0.910), vec3<f32>(0.792, 0.831, 0.871), t);
      texA = mix(0.55, 0.22, t);
    } else {
      let t = (rg - 0.45) / 0.55;
      texCol = mix(vec3<f32>(0.792, 0.831, 0.871), vec3<f32>(0.753, 0.792, 0.831), t);
      texA = mix(0.22, 0.0, t);
    }
    let a = texA * in.colorAlpha.a;
    if (a < 0.004) { discard; }
    let col = mix(texCol, u.fogColor.rgb, fogFactor);
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), a);
  }

  if (kind < 3.5) {
    // 3: 1:1 Warm Glowing Firefly (additive pass, exact premultiplied c * a)
    let d = in.uv - vec2<f32>(0.5);
    let r2 = dot(d, d);
    if (r2 > 0.25) { discard; }
    let halo = exp(-r2 * 16.0) * 0.62 + exp(-r2 * 64.0) * 0.95;
    let a = clamp(halo * in.colorAlpha.a, 0.0, 1.0);
    if (a < 0.01) { discard; }
    let col = mix(in.colorAlpha.rgb, vec3<f32>(1.0, 0.99, 0.92), exp(-r2 * 70.0) * 0.65);
    return vec4<f32>(clamp(col * a, vec3<f32>(0.0), vec3<f32>(1.0)), a);
  }

  if (kind < 4.5) {
    // 4: 1:1 Falling Leaf (tilted oval ellipse(16,16,12,6,rot=0.4) on 32x32, opacity 0.86, fogged)
    let p = (in.uv - vec2<f32>(0.5)) * 32.0;
    let cRot = cos(-0.4);
    let sRot = sin(-0.4);
    let rx = (p.x * cRot - p.y * sRot) / 12.0;
    let ry = (p.x * sRot + p.y * cRot) / 6.0;
    let r2 = rx * rx + ry * ry;
    if (r2 > 1.0) { discard; }
    let edge = smoothstep(1.0, 0.82, r2);
    let col = mix(in.colorAlpha.rgb, u.fogColor.rgb, fogFactor);
    let a = edge * in.colorAlpha.a;
    if (a < 0.02) { discard; }
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), a);
  }

  // 5: 1:1 2-Tier Sky Bird Silhouette (fog: false in reference)
  return vec4<f32>(clamp(in.colorAlpha.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), in.colorAlpha.a);
}