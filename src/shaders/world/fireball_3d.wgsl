// --- world/fireball_3d.wgsl ---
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

// ============================================================
// Shared 3D procedural hash / value-noise / cellular helpers
// ============================================================

fn fbHash13(p : vec3<f32>) -> f32 {
  var q = fract(p * 0.1031);
  q = q + vec3<f32>(dot(q, q.yzx + vec3<f32>(33.33)));
  return fract((q.x + q.y) * q.z);
}

fn fbHash33(p : vec3<f32>) -> vec3<f32> {
  var q = fract(p * vec3<f32>(0.1031, 0.1030, 0.0973));
  q = q + vec3<f32>(dot(q, q.yxz + vec3<f32>(33.33)));
  return fract((q.xxy + q.yxx) * q.zyx);
}

fn fbNoise3(p : vec3<f32>) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (vec3<f32>(3.0) - 2.0 * f);

  let n000 = fbHash13(i + vec3<f32>(0.0, 0.0, 0.0));
  let n100 = fbHash13(i + vec3<f32>(1.0, 0.0, 0.0));
  let n010 = fbHash13(i + vec3<f32>(0.0, 1.0, 0.0));
  let n110 = fbHash13(i + vec3<f32>(1.0, 1.0, 0.0));
  let n001 = fbHash13(i + vec3<f32>(0.0, 0.0, 1.0));
  let n101 = fbHash13(i + vec3<f32>(1.0, 0.0, 1.0));
  let n011 = fbHash13(i + vec3<f32>(0.0, 1.0, 1.0));
  let n111 = fbHash13(i + vec3<f32>(1.0, 1.0, 1.0));

  let nx00 = mix(n000, n100, f.x);
  let nx10 = mix(n010, n110, f.x);
  let nx01 = mix(n001, n101, f.x);
  let nx11 = mix(n011, n111, f.x);

  let nxy0 = mix(nx00, nx10, f.y);
  let nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

fn fbVoronoi3(p : vec3<f32>) -> f32 {
  let cell = floor(p);
  let local = fract(p);
  var minDist = 1.5;
  for (var z = -1; z <= 1; z = z + 1) {
    for (var y = -1; y <= 1; y = y + 1) {
      for (var x = -1; x <= 1; x = x + 1) {
        let g = vec3<f32>(f32(x), f32(y), f32(z));
        let rnd = fbHash33(cell + g);
        let d = g + rnd - local;
        minDist = min(minDist, dot(d, d));
      }
    }
  }
  return sqrt(minDist);
}

fn fbBoilField(n : vec3<f32>, t : f32, seed : f32) -> f32 {
  let p1 = n * 2.75 + vec3<f32>(t * 1.45, -t * 1.95, t * 0.85) + vec3<f32>(seed * 3.1, seed * 1.7, -seed * 2.3);
  let p2 = n * 5.20 + vec3<f32>(-t * 2.30, t * 2.75, -t * 1.60) + vec3<f32>(-seed * 1.9, seed * 4.3, seed * 1.1);
  let n1 = fbNoise3(p1);
  let n2 = fbNoise3(p2);
  let ridge = 1.0 - abs(n2 * 2.0 - 1.0);
  return (n1 - 0.48) * 0.68 + (ridge - 0.52) * 0.32;
}

// ============================================================
// 1. 3D Displaced Cel-Shaded Fireball Sphere (Instanced)
//    VB0 stride 32: pos(0), normal(12), uv(24)
//    VB1 stride 48: posAndRad(0), dirAndTier(16), params(32)
// ============================================================

struct SphereVertIn {
  @location(0) pos        : vec3<f32>, // off 0
  @location(1) normal     : vec3<f32>, // off 12
  @location(2) uv         : vec2<f32>, // off 24
  @location(3) posAndRad  : vec4<f32>, // off 0:  xyz = world center, w = radius
  @location(4) dirAndTier : vec4<f32>, // off 16: xyz = backDir normalized, w = tier
  @location(5) params     : vec4<f32>, // off 32: x = superheat, y = compress, z = mode [0=charge, 1=flight/burst], w = alpha
};

struct SphereVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) worldNormal   : vec3<f32>,
  @location(2) localDir      : vec3<f32>,
  @location(3) dirAndTier    : vec4<f32>,
  @location(4) params        : vec4<f32>,
  @location(5) seed          : f32,
  @location(6) boilDisp      : f32,
};

@vertex
fn vsSphere(in : SphereVertIn) -> SphereVertOut {
  let center = in.posAndRad.xyz;
  let radius = max(0.01, in.posAndRad.w);
  let backLen = length(in.dirAndTier.xyz);
  let backDir = select(vec3<f32>(0.0, 0.0, -1.0), in.dirAndTier.xyz / backLen, backLen > 0.0001);
  let tier = in.dirAndTier.w;

  let superheat = clamp(in.params.x, 0.0, 1.0);
  let compress  = clamp(in.params.y, 0.0, 1.0);
  let mode      = clamp(in.params.z, 0.0, 1.0);

  let nLen = length(in.normal);
  let nBase = select(normalize(in.pos + vec3<f32>(0.0, 1e-5, 0.0)), in.normal / nLen, nLen > 0.0001);

  let seed = fract(abs(
    center.x * 0.713 + center.y * 1.317 + center.z * 0.521 + tier * 2.13
  )) * 10.0;

  let tBase = u.playerPos.w * (0.80 + superheat * 0.85 + mode * 0.35);
  let boil = fbBoilField(nBase, tBase, seed);

  // Build orthogonal tangent frame on unit sphere for crisp normal perturbation
  let refUp = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(nBase.y) > 0.90);
  let tangU = normalize(cross(refUp, nBase));
  let tangV = normalize(cross(nBase, tangU));
  let eps = 0.085;
  let boilU = fbBoilField(normalize(nBase + tangU * eps), tBase, seed);
  let boilV = fbBoilField(normalize(nBase + tangV * eps), tBase, seed);

  // Stepped boiling amplitude: tightens slightly during compression, surges on charge/flight
  let boilAmp = mix(0.18, 0.11, compress * 0.65) + superheat * 0.055;
  let tremor = (
    sin(u.playerPos.w * 64.0 + nBase.x * 9.0 + nBase.y * 11.0 + seed * 3.0) * 0.55 +
    cos(u.playerPos.w * 91.0 - nBase.z * 10.0 + seed * 1.9) * 0.45
  ) * (0.032 * compress + 0.042 * superheat);

  var disp = boil * boilAmp + tremor;

  // Keep fireball purely round in both charge and flight modes (zero teardrop stretch)
  let backDot = dot(nBase, backDir);
  let rearFactor = 0.0;
  let stretchAmt = 0.0;
  let squashAmt  = 1.0;

  let radial = radius * (squashAmt + disp);
  let worldPos = center + nBase * radial;

  // Perturbed outward normal for lively stepped Fresnel cel contours
  let gradU = (boilU - boil) / eps;
  let gradV = (boilV - boil) / eps;
  let perturbedN = normalize(nBase - (tangU * gradU + tangV * gradV) * (boilAmp * 1.45));

  var out : SphereVertOut;
  out.clipPos = u.viewProj * vec4<f32>(worldPos, 1.0);
  out.worldPos = worldPos;
  out.worldNormal = perturbedN;
  out.localDir = nBase;
  out.dirAndTier = vec4<f32>(backDir, tier);
  out.params = in.params;
  out.seed = seed;
  out.boilDisp = boil;
  return out;
}

@fragment
fn fsSphere(in : SphereVertOut) -> @location(0) vec4<f32> {
  let superheat = clamp(in.params.x, 0.0, 1.0);
  let compress  = clamp(in.params.y, 0.0, 1.0);
  let mode      = clamp(in.params.z, 0.0, 1.0);
  let alphaIn   = clamp(in.params.w, 0.0, 1.0);

  let toCam = u.camPos.xyz - in.worldPos;
  let fogDepth = length(toCam);
  let distFade = 1.0 - smoothstep(46.0, 98.0, fogDepth);
  if (distFade < 0.01 || alphaIn < 0.01) { discard; }

  let V = toCam / max(fogDepth, 0.0001);
  let N = normalize(in.worldNormal);
  let ndv = clamp(dot(N, V), 0.0, 1.0);

  let backDir = in.dirAndTier.xyz;
  let backDot = clamp(dot(in.localDir, backDir), -1.0, 1.0);
  let t = u.playerPos.w * (0.95 + superheat * 0.85 + mode * 0.35);

  // Crisp 3D cellular plasma bands carved over surface
  let cellCoord = in.localDir * (3.1 + compress * 0.8) + vec3<f32>(t * 0.9, -t * 1.3, t * 0.7) + vec3<f32>(in.seed * 1.3);
  let cellDist = fbVoronoi3(cellCoord);
  let cellBand = smoothstep(0.32, 0.42, cellDist) - smoothstep(0.68, 0.78, cellDist);
  let swirlNoise = fbNoise3(in.localDir * 4.4 - backDir * (t * 1.6 * mode) + vec3<f32>(0.0, -t * 1.1, t * 0.6) + vec3<f32>(in.seed));

  // Hard-edged cel heat metric driven by Fresnel facing ratio + cellular flame tongues
  let rearCool = mode * smoothstep(0.15, 0.95, backDot) * 0.16;
  let heatRaw = ndv + in.boilDisp * 0.28 + (swirlNoise - 0.5) * 0.18 + cellBand * 0.11 - rearCool;

  // Palette: restrained crisp cel ramp (zero white blowout haze)
  let cInk      = vec3<f32>(0.118, 0.024, 0.016); // #1e0604 cel-ink rim
  let cCrimson  = vec3<f32>(0.839, 0.129, 0.102); // #d6211a crimson
  let cOrange   = vec3<f32>(1.000, 0.361, 0.102); // #ff5c1a vermilion-orange
  let cGold     = vec3<f32>(1.000, 0.800, 0.220); // #ffcc38 sun-gold
  let cHotAmber = vec3<f32>(1.000, 0.533, 0.125); // #ff8820 hot amber transition
  let cBlazeGold = vec3<f32>(1.000, 0.847, 0.290); // #ffd84a blazing gold
  let cWhiteGold = vec3<f32>(1.000, 0.961, 0.784); // #fff5c8 warm incandescent white-gold

  // Hard-stepped Fresnel cel bands
  var col = cInk;
  col = mix(col, cCrimson, smoothstep(0.18, 0.23, ndv + (swirlNoise - 0.5) * 0.06));
  col = mix(col, cOrange,  smoothstep(0.36, 0.42, heatRaw));
  col = mix(col, cGold,    smoothstep(0.62, 0.68, heatRaw));

  // Crisp cellular dark-crimson plasma cracks along the vermilion/gold transition
  let crackMask = smoothstep(0.76, 0.84, cellDist) * smoothstep(0.24, 0.32, ndv) * (1.0 - smoothstep(0.72, 0.84, ndv));
  col = mix(col, cCrimson * 0.78, crackMask * 0.65);

  // Superheated incandescent white-gold plasma core deep inside center when superheat > 0.05
  if (superheat > 0.05) {
    let shFade = smoothstep(0.05, 0.38, superheat);
    let pulse = 0.90 + 0.10 * sin(u.playerPos.w * 68.0 + in.seed * 2.5);
    let coreCell = fbVoronoi3(in.localDir * 5.2 + vec3<f32>(-t * 0.72, t * 0.85, t * 0.52) + vec3<f32>(in.seed * 2.1));
    let coreMetric = ndv + (0.52 - coreCell) * 0.14 + (swirlNoise - 0.5) * 0.08;

    let coreThresh = mix(0.84, 0.58, superheat) * mix(1.0, 1.04, compress * 0.3) / pulse;
    let rimAmber = smoothstep(coreThresh - 0.065, coreThresh - 0.025, coreMetric);
    let maskGold = smoothstep(coreThresh - 0.015, coreThresh + 0.020, coreMetric);
    let maskWhiteGold = smoothstep(coreThresh + 0.10, coreThresh + 0.145, coreMetric);

    col = mix(col, cHotAmber,  rimAmber      * shFade);
    col = mix(col, cBlazeGold, maskGold      * shFade);
    col = mix(col, cWhiteGold, maskWhiteGold * smoothstep(0.25, 0.72, superheat));
  }

  // Slight outer grazing crispness
  let rimInkHard = 1.0 - smoothstep(0.11, 0.16, ndv);
  col = mix(col, cInk, rimInkHard * 0.96);

  let alpha = clamp(alphaIn * distFade * 0.98, 0.0, 0.98);
  if (alpha < 0.02) { discard; }
  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.18)), alpha);
}

// ============================================================
// 2. Camera-Facing 3D Sakuga Energy Ribbon Strip
//    VB0 dynamic strip stride 56:
//      worldPos(0), ribbonAxis(12), uvWidth(24), colorAlpha(40)
// ============================================================

struct RibbonVertIn {
  @location(0) worldPos   : vec3<f32>, // off 0
  @location(1) ribbonAxis : vec3<f32>, // off 12
  @location(2) uvWidth    : vec4<f32>, // off 24: x = u [0..1], y = side [-1 or +1], z = halfWidth, w = seed
  @location(3) colorAlpha : vec4<f32>, // off 40: rgb = tint, a = alpha
};

struct RibbonVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uvSeed        : vec3<f32>, // x = u [0..1], y = side [-1..+1], z = seed
  @location(1) colorAlpha    : vec4<f32>,
  @location(2) fogDepth      : f32,
};

@vertex
fn vsRibbon(in : RibbonVertIn) -> RibbonVertOut {
  let uCoord    = clamp(in.uvWidth.x, 0.0, 1.0);
  let side      = in.uvWidth.y;
  let halfWidth = max(0.0, in.uvWidth.z);
  let seed      = in.uvWidth.w;

  let toCam = u.camPos.xyz - in.worldPos;
  let camDist = length(toCam);
  let viewDir = select(vec3<f32>(0.0, 0.0, 1.0), toCam / camDist, camDist > 0.0001);

  let axisLen = length(in.ribbonAxis);
  let axisDir = select(vec3<f32>(0.0, 1.0, 0.0), in.ribbonAxis / axisLen, axisLen > 0.0001);

  // Safe perpendicular expansion against view vector
  let perpRaw = cross(viewDir, axisDir);
  let perpLen = length(perpRaw);
  let camRight = vec3<f32>(u.viewMat[0][0], u.viewMat[1][0], u.viewMat[2][0]);
  let fallbackRaw = cross(axisDir, camRight);
  let fallbackLen = length(fallbackRaw);
  let fallbackDir = select(camRight, fallbackRaw / fallbackLen, fallbackLen > 0.001);
  let perpDir = select(fallbackDir, perpRaw / perpLen, perpLen > 0.001);

  // Sharp tapered leading head (u -> 1) and whipping tail (u -> 0)
  let headTaper = smoothstep(1.0, 0.62, uCoord);
  let tailTaper = pow(max(0.0, smoothstep(0.0, 0.55, uCoord)), 0.78);
  let width = halfWidth * headTaper * tailTaper;

  let expandedPos = in.worldPos + perpDir * (side * width);

  var out : RibbonVertOut;
  out.clipPos = u.viewProj * vec4<f32>(expandedPos, 1.0);
  out.uvSeed = vec3<f32>(uCoord, side, seed);
  out.colorAlpha = in.colorAlpha;
  out.fogDepth = length(u.camPos.xyz - expandedPos);
  return out;
}

@fragment
fn fsRibbon(in : RibbonVertOut) -> @location(0) vec4<f32> {
  let uCoord = clamp(in.uvSeed.x, 0.0, 1.0);
  let absV   = abs(in.uvSeed.y);
  let seed   = in.uvSeed.z;
  let distFade = 1.0 - smoothstep(46.0, 98.0, in.fogDepth);
  if (distFade < 0.01) { discard; }

  // Crisp end-to-end mask so tip and tail stay needle-sharp
  let endMask = smoothstep(0.0, 0.06, uCoord) * smoothstep(1.0, 0.90, uCoord);
  let outerMask = (1.0 - smoothstep(0.86, 0.99, absV)) * endMask;
  if (outerMask < 0.04) { discard; }

  // Crisp scrolling cel notch along spine for energetic sakuga motion
  let scroll = uCoord * 9.0 - u.playerPos.w * 4.2 + seed * 3.7;
  let notch = 0.5 + 0.5 * sin(scroll * 3.14159);
  let notchBreak = step(0.18, fract(uCoord * 4.5 - u.playerPos.w * 1.9 + seed * 1.3));

  let cInk = vec3<f32>(0.141, 0.024, 0.016); // #240604 crisp cel-ink border
  let bodyCol = clamp(in.colorAlpha.rgb, vec3<f32>(0.0), vec3<f32>(1.15));
  let spineCol = mix(bodyCol, vec3<f32>(0.96, 0.99, 1.0), 0.72);

  // Hard-stepped layers: ink border -> vivid body -> bright inner spine
  let bodyBand  = 1.0 - smoothstep(0.58, 0.68, absV);
  let spineBand = (1.0 - smoothstep(0.18, 0.28, absV))
                * smoothstep(0.18, 0.42, uCoord)
                * smoothstep(0.98, 0.72, uCoord)
                * mix(0.65, 1.0, notch * notchBreak);

  var col = mix(cInk, bodyCol, bodyBand);
  col = mix(col, spineCol, spineBand * 0.90);

  let alpha = clamp(outerMask * in.colorAlpha.a * distFade * 0.95, 0.0, 0.95);
  if (alpha < 0.02) { discard; }
  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.22)), alpha);
}
