// --- world/slash_crescent.wgsl ---
// v6 Final Fusion — v4 Hand-Painted Sumi-e Ink Cuts + v5 Alpha-Lock Silky Glass Ribbons
// Features:
//   - Explicit unclipped inArc * inBand guard (zero outer edge leaks)
//   - Master Alpha-Lock silhouette combining silky liquid ribbons & dry-brush wake
//   - Deep dark purple ramp (Obsidian Indigo -> Royal Violet -> Deep Amethyst)
//   - White-hot highlight STRICTLY Alpha-Locked at the center of the slash belly
//   - Layer C (mode 3.0): Crisp obsidian plum-black Sumi-e cuts LOCKED inside silhouette + dark needles

struct FrameUniforms {
  viewProj      : mat4x4<f32>,
  invViewProj   : mat4x4<f32>,
  viewMat       : mat4x4<f32>,
  camPos        : vec4<f32>,
  camForward    : vec4<f32>,
  sunDir        : vec4<f32>,
  lightColor    : vec4<f32>,
  shadowTint    : vec4<f32>,
  fogColor      : vec4<f32>,
  zoneTint      : vec4<f32>,
  playerPos     : vec4<f32>,
  cullParams    : vec4<f32>,
  frustumPlanes : array<vec4<f32>, 6>,
};

struct PusherUniforms {
  pushers : array<vec4<f32>, 16>,
};

struct ShadowUniforms {
  lightViewProj0 : mat4x4<f32>,
  lightViewProj1 : mat4x4<f32>,
  shadowParams   : vec4<f32>,
  extraParams    : vec4<f32>,
};

@group(0) @binding(0) var<uniform> u : FrameUniforms;
@group(0) @binding(1) var sampRepeat : sampler;
@group(0) @binding(2) var sampClamp  : sampler;
@group(0) @binding(3) var<uniform> uPushers : PusherUniforms;
@group(0) @binding(4) var<uniform> uShadow : ShadowUniforms;
@group(0) @binding(5) var dirShadowMap : texture_depth_2d_array;
@group(0) @binding(6) var dirShadowSamp : sampler_comparison;

struct SlashStudioUniforms {
  fxParams     : vec4<f32>, // x: burnWidth, y: rgbSplit, z: erosionBias, w: groundFadeEnabled
  colorTint    : vec4<f32>, // rgb: studio color override, a: overrideMix (0..1)
  burnColor    : vec4<f32>, // rgb: incandescent burn rim tint, a: burnStrength
  groundParams : vec4<f32>, // x: groundRefY, y: groundSoftLo, z: groundSoftHi, w: hdrBoostMul
};

@group(1) @binding(0) var brushTex  : texture_2d<f32>;
@group(1) @binding(1) var brushSamp : sampler;
@group(1) @binding(2) var<uniform> uSlash : SlashStudioUniforms;

struct CrescentVertIn {
  @location(0) localPos  : vec3<f32>,
  @location(1) uv        : vec2<f32>,
  @location(2) posScale  : vec4<f32>,
  @location(3) rotLife   : vec4<f32>,
  @location(4) colorMode : vec4<f32>,
  @location(5) arcParams : vec4<f32>,
};

struct CrescentVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) planePos      : vec2<f32>,
  @location(1) life          : f32,
  @location(2) color         : vec3<f32>,
  @location(3) mode          : f32,
  @location(4) intensity     : f32,
  @location(5) fogDepth      : f32,
  @location(6) spinDir       : f32,
  @location(7) seedRaw       : f32,
  @location(8) widthScale    : f32,
  @location(9) localWorldY   : f32,
  @location(10) worldY       : f32,
};

fn rotY(p : vec3<f32>, a : f32) -> vec3<f32> {
  let c = cos(a); let s = sin(a);
  return vec3<f32>(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}
fn rotX(p : vec3<f32>, a : f32) -> vec3<f32> {
  let c = cos(a); let s = sin(a);
  return vec3<f32>(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}
fn rotZ(p : vec3<f32>, a : f32) -> vec3<f32> {
  let c = cos(a); let s = sin(a);
  return vec3<f32>(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}

fn hash21(p : vec2<f32>) -> f32 {
  let qx = fract(p.x * 127.1 + p.y * 311.7);
  let qy = fract(p.x * 269.5 + p.y * 183.3);
  let d = qx * (qy + 19.19);
  return fract(qx * d + qy * 43.13);
}
fn vnoise(p : vec2<f32>) -> f32 {
  let i = floor(p); let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), s.x),
    mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), s.x),
    s.y
  );
}
fn fbm2(p : vec2<f32>) -> f32 {
  return vnoise(p) * 0.68 + vnoise(p * vec2<f32>(2.13, 2.07) + vec2<f32>(5.7, -3.1)) * 0.32;
}
fn silkyRibbon(u : f32, v : f32, centerV : f32, halfW : f32, u0 : f32, u1 : f32, sharpness : f32) -> f32 {
  let du = smoothstep(u0, u0 + 0.14, u) * (1.0 - smoothstep(u1 - 0.14, u1, u));
  let t = clamp((u - u0) / max(u1 - u0, 0.05), 0.0, 1.0);
  let w = max(0.004, halfW * pow(max(1e-5, sin(t * 3.14159265)), 0.68));
  let d = abs(v - centerV) / w;
  return (1.0 - smoothstep(1.0 - sharpness, 1.0 + sharpness * 0.25, d)) * du;
}

@vertex
fn vsMain(in : CrescentVertIn) -> CrescentVertOut {
  var out : CrescentVertOut;
  let life = clamp(in.rotLife.w, 0.0, 1.0);
  let spinDir = select(-1.0, 1.0, in.arcParams.x >= 0.0);
  let expand = 1.0 + 0.12 * (1.0 - pow(max(1e-5, 1.0 - life), 3.0));
  let radScale = in.posScale.w * expand;
  let whipEase = 1.0 - pow(max(1e-5, 1.0 - life), 3.2);
  let planeTwist = spinDir * (-0.28 + whipEase * 0.44);

  var p = in.localPos;
  p = rotY(p, planeTwist) * radScale;
  p = rotX(p, in.rotLife.z);
  p = rotZ(p, in.rotLife.y);
  p = rotY(p, in.rotLife.x);

  let worldPos = in.posScale.xyz + p;
  out.clipPos = u.viewProj * vec4<f32>(worldPos, 1.0);
  out.planePos = vec2<f32>(in.localPos.x, in.localPos.z);
  out.life = life;
  out.color = in.colorMode.rgb;
  out.mode = in.colorMode.w;
  out.intensity = in.arcParams.w;
  out.fogDepth = length(u.camPos.xyz - worldPos);
  out.spinDir = spinDir;
  out.seedRaw = in.arcParams.y;
  out.widthScale = clamp(in.arcParams.z, 0.45, 1.85);
  out.localWorldY = p.y;
  out.worldY = worldPos.y;
  return out;
}

@fragment
fn fsMain(in : CrescentVertOut) -> @location(0) vec4<f32> {
  let life = clamp(in.life, 0.0, 1.0);
  let isPrimary = in.seedRaw < 99.0;
  let seed = select(in.seedRaw - 100.0, in.seedRaw, isPrimary);
  let distFade = 1.0 - smoothstep(46.0, 90.0, in.fogDepth);
  let layerId  = floor(in.mode + 0.001);
  let tierFrac = clamp((in.mode - layerId) / 0.8, 0.0, 1.0); // 0.0=Tier1 Blade-True, 0.5=Tier2 Combo Crest, 1.0=Tier3 Eclipse Art
  let studioOverride = uSlash.colorTint.a > 0.5;
  let burnGate  = select(smoothstep(0.15, 0.95, tierFrac), 1.0, studioOverride);
  let splitGate = select(smoothstep(0.20, 0.95, tierFrac), 1.0, studioOverride);
  let tierHdr      = select(mix(0.76, 1.20, tierFrac), 1.0, studioOverride);
  let tierCoreGain = select(mix(0.66, 1.04, tierFrac), 1.0, studioOverride);
  let tierOpacity  = select(mix(0.60, 0.80, tierFrac), 0.78, studioOverride);
  let isUnderWash = (layerId > 1.5 && layerId < 2.5);
  let isTopInk    = (layerId > 2.5);

  let px = in.planePos.x * in.spinDir;
  let py = in.planePos.y;
  let orbX = px + 0.11 + 0.04 * sin(py * 2.0 + seed);
  let orbY = py * 0.89 - 0.03 * cos(px * 1.9 - seed);
  let theta = atan2(orbY, orbX);

  let a0 = -2.57611; // -0.82*pi
  let a1 =  2.07345; //  0.66*pi
  let peakU = 0.44;

  let uRaw = (theta - a0) / max(a1 - a0, 0.1);
  let u = clamp(uRaw, 0.0, 1.0);
  let inArc = smoothstep(-0.02, 0.05, uRaw) * (1.0 - smoothstep(0.95, 1.02, uRaw));

  let rRaw = length(vec2<f32>(orbX, orbY));
  let rOuter = 0.88 + 0.06 * sin((u - 0.16) * 3.51858);
  let rInner = mix(0.14, 0.46, clamp(1.0 / in.widthScale - 0.45, -0.35, 0.95))
             + 0.16 * pow(max(1e-5, abs(u - peakU)), 1.25);
  // Explicit unclipped inBand mask — prevents outer edge bleed/leak!
  let vRaw = (rRaw - rInner) / max(rOuter - rInner, 0.26);
  let v = clamp(vRaw, 0.0, 1.0);
  let inBand = smoothstep(-0.03, 0.03, vRaw) * (1.0 - smoothstep(0.96, 1.01, vRaw));

  // Tail-to-head spring/echo unspool: head draws WITH the sword tip, then tail sweeps past it
  let tailStart = mix(0.18, 0.24, tierFrac);
  let tailT = clamp((life - tailStart) / max(1.0 - tailStart, 0.1), 0.0, 1.0);
  let wipeHead = smoothstep(0.0, 0.22, life);
  let wipeTail = 1.0 - pow(max(1e-5, 1.0 - tailT), 1.95);
  let lifeFade = (1.0 - smoothstep(0.72, 0.96, life)) * smoothstep(0.0, 0.02, life);

  // Hand-painted Sumi-e brush samples (v4 texture)
  let scrollU = u * 0.90 - pow(max(1e-5, life), 0.72) * 0.22 + seed * 0.17;
  let bMain = textureSampleLevel(brushTex, brushSamp, vec2<f32>(scrollU, 1.0 - v), 0.0).r;
  let bWake = textureSampleLevel(brushTex, brushSamp, vec2<f32>(scrollU * 1.28 + 0.37, 1.0 - clamp(v * 1.06 - 0.03, 0.0, 1.0)), 0.0).r;
  let bInk  = textureSampleLevel(brushTex, brushSamp, vec2<f32>(scrollU * 1.08 + 0.61, 1.0 - clamp(v * 1.12 + 0.02, 0.0, 1.0)), 0.0).r;

  let jag = (bWake - 0.5) * 0.16;
  let hwBase = 0.06 + 1.02 * wipeHead;
  let headWin = 1.0 - smoothstep(hwBase - 0.07 + jag, hwBase + 0.05 + jag, u);
  let tailPos = -0.14 + wipeTail * 1.28;
  let tailWin = smoothstep(tailPos - 0.16 + jag, tailPos + 0.06 + jag, u);
  let tipNeedle = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.88, 1.0, u));

  // Silky liquid warp for single unified anime blade crescent (zero double-rail seam)
  let wFlow = (fbm2(vec2<f32>(u * 2.6 + seed - life * 1.1, v * 2.8 + seed * 0.7)) - 0.5) * 0.048;
  let rOuterMain = silkyRibbon(u, v + wFlow * 0.28, 0.84 + 0.02 * sin(u * 3.14159), 0.165, 0.04, 0.98, 0.22);
  let rInnerWash = silkyRibbon(u, v + wFlow * 0.45, 0.58 + 0.03 * sin(u * 3.14159 + seed), 0.260, 0.08, 0.88, 0.44);
  let rFinLip    = silkyRibbon(u, v + wFlow * 0.20, 0.880, 0.022, 0.18, 0.84, 0.20) * rOuterMain;
  let foldGap    = 1.0;

  // Fusion Master Alpha-Lock Silhouette (rFinLip stays 100% locked inside rOuterMain!)
  let lowSide = u < peakU;
  let skewT = clamp(select((1.0 - u) / max(1.0 - peakU, 0.05), u / max(peakU, 0.05), lowSide), 0.0, 1.0);
  let belly = pow(max(1e-5, skewT), select(1.32, 0.74, lowSide));
  let innerCut = clamp(0.94 - 0.90 * belly, 0.0, 0.94);
  let v4Env = smoothstep(innerCut - 0.05, innerCut + 0.14, v) * (1.0 - smoothstep(0.94, 0.99, vRaw)) * tipNeedle;
  let erodeSignal = bMain * 0.74 + bWake * 0.34 + v * 0.40;
  let erodeThresh = clamp(0.14 + wipeTail * 0.28 + uSlash.fxParams.z * 0.45, 0.02, 0.96);
  let v4Erode = smoothstep(erodeThresh - 0.10, erodeThresh + 0.10, erodeSignal);

  let silkRaw = clamp(rOuterMain * 1.05 + rInnerWash * 0.38, 0.0, 1.0);
  let brushWash = v4Env * (bMain * 0.78 + bWake * 0.32) * v4Erode;
  // Soft ground intersection fade: smooth world-height ramp + local vertical guard prevents flat depth cuts (e.g. Eclipse Dive)
  let localGroundFade = smoothstep(-1.12, -0.58, in.localWorldY);
  let relGroundY = in.worldY - uSlash.groundParams.x;
  let worldGroundSoft = smoothstep(uSlash.groundParams.y, uSlash.groundParams.z, relGroundY);
  let worldGroundNarrow = smoothstep(-0.08, 0.06, relGroundY);
  let worldGroundFade = select(worldGroundNarrow, worldGroundSoft, uSlash.fxParams.w > 0.5);
  let groundFade = min(localGroundFade, worldGroundFade);
  let masterAlpha = clamp(max(silkRaw * 0.96, brushWash * 0.78) * inArc * inBand * headWin * tailWin * lifeFade * groundFade, 0.0, 1.0);

  // Super-heated dissolve burn line along the active eroding edge of the slash arc
  let burnW = clamp(uSlash.fxParams.x * burnGate, 0.0, 0.28);
  let burnStr = clamp(uSlash.burnColor.a, 0.0, 2.5);
  var burnLine = 0.0;
  if (burnW > 0.002 && burnStr > 0.001) {
    let bEdgeErode = clamp(
      smoothstep(erodeThresh - burnW, erodeThresh, erodeSignal)
      * (1.0 - smoothstep(erodeThresh, erodeThresh + burnW, erodeSignal)) * 4.0,
      0.0,
      1.0
    );
    let bEdgeTail = clamp(
      smoothstep(0.06, 0.26, tailWin) * (1.0 - smoothstep(0.30, 0.68, tailWin)) * 1.35,
      0.0,
      1.0
    );
    let bSilRim = smoothstep(0.05, 0.28, masterAlpha) * (1.0 - smoothstep(0.50, 0.90, masterAlpha));
    let bLifeGate = smoothstep(0.04, 0.20, life) * (1.0 - smoothstep(0.90, 1.0, life));
    burnLine = clamp((bEdgeErode * 0.72 + bEdgeTail * 0.42 + bSilRim * 0.38) * v4Env * inArc * inBand * headWin * groundFade * bLifeGate * burnStr, 0.0, 1.0);
  }

  let dApex = (u - peakU) / 0.17;
  let apexU = exp(-dApex * dApex);
  let lockCore = rOuterMain * masterAlpha;
  let dWu = (u - peakU) / 0.12;
  let dWv = (v + wFlow * 0.25 - 0.82) / 0.048;
  let whiteCenter = exp(-(dWu * dWu + dWv * dWv));

  // Crisp Silver-White / Sumi-e Ink ramp (clean pearl-white body + neutral charcoal-slate depth)
  let bt = mix(in.color, uSlash.colorTint.rgb, clamp(uSlash.colorTint.a, 0.0, 1.0));
  let hdrMul = clamp(uSlash.groundParams.w, 0.2, 4.0);
  let c0 = bt * vec3<f32>(0.075, 0.080, 0.095); // cool charcoal-slate under-shadow
  let c1 = bt * vec3<f32>(0.42,  0.45,  0.52);  // misty silver-grey
  let c2 = bt * vec3<f32>(1.18,  1.22,  1.30);  // clean luminous pearl-white
  let c3 = vec3<f32>(2.35, 2.40, 2.52);         // crisp pure-white Alpha-Lock core
  let monsoonBurnTint = mix(vec3<f32>(1.08, 1.12, 1.18), vec3<f32>(1.28, 1.32, 1.40), smoothstep(0.45, 0.95, tierFrac));
  let effBurnTint = select(monsoonBurnTint, uSlash.burnColor.rgb, studioOverride);
  let burnCol = mix(c2, c3, 0.62) * effBurnTint;

  // Layer A (mode 2.0): Smoky indigo-plum under-wash
  if (isUnderWash) {
    let washA = clamp(masterAlpha * (0.34 + 0.54 * (1.0 - v * 0.25)) * distFade * 0.62 * tierOpacity, 0.0, 0.52);
    if (washA < 0.015) { discard; }
    return vec4<f32>(c0, washA);
  }

  // Layer C (mode 3.0): Crisp obsidian plum-black Sumi-e cuts ALPHA-LOCKED inside silhouette + dark needles
  if (isTopInk) {
    let inkBand = smoothstep(0.24, 0.56, v) * (1.0 - smoothstep(0.84, 0.96, v + apexU * 0.16));
    let inkRaw = smoothstep(0.47, 0.62, bInk * 0.94 + (1.0 - v) * 0.16);
    let inkHook = smoothstep(0.10, 0.52, 1.0 - u) * smoothstep(0.58, 0.86, v) * smoothstep(0.34, 0.54, bInk);
    var inkTopA = clamp((inkRaw * inkBand * 0.82 + inkHook * 0.58) * masterAlpha * (1.0 - whiteCenter * 0.85) * 0.72, 0.0, 0.92);

    if (isPrimary) {
      let ng = vec2<f32>(u * 28.0 + seed * 3.1, (rRaw - rOuter) * 26.0);
      let nc = floor(ng);
      let nf = ng - nc - vec2<f32>(0.5, 0.5);
      let nr = hash21(nc + vec2<f32>(seed * 5.3, 2.7));
      let nb = smoothstep(0.01, 0.04, rRaw - rOuter) * (1.0 - smoothstep(0.11, 0.20, rRaw - rOuter)) * inArc;
      let nGate = step(0.86, nr) * nb * smoothstep(0.02, 0.12, life) * (1.0 - smoothstep(0.45, 0.96, life));
      let nStretch = length(vec2<f32>(nf.x * 0.85, nf.y * 2.6));
      inkTopA = max(inkTopA, (1.0 - smoothstep(0.05, 0.22, nStretch)) * nGate * groundFade * 0.84);
    }

    // Razor-thin anime perimeter lineart and hairline outer cutting edge
    let rimLineart = smoothstep(0.05, 0.13, masterAlpha) * (1.0 - smoothstep(0.16, 0.26, masterAlpha));
    let outerBladeEdge = smoothstep(0.915, 0.945, v) * (1.0 - smoothstep(0.965, 0.992, vRaw)) * smoothstep(0.08, 0.24, masterAlpha) * inArc;
    let lineartA = clamp((rimLineart * 0.78 + outerBladeEdge * 0.74) * distFade, 0.0, 0.78);

    inkTopA = max(clamp(inkTopA * distFade * 0.72 * tierOpacity, 0.0, 0.64), lineartA);
    if (inkTopA < 0.02) { discard; }
    return vec4<f32>(vec3<f32>(0.022, 0.024, 0.030), inkTopA);
  }

  // Layer B (mode 0.0): Fused Sumi-e + Silky Alpha-Lock dark purple energy + centered white core
  let valMix = clamp(silkRaw * 0.68 + brushWash * 0.44 + v * 0.24, 0.0, 1.0);
  let tDeep  = smoothstep(0.08, 0.45, valMix);
  let tVivid = smoothstep(0.38, 0.80, valMix + apexU * 0.18);
  var grad = mix(c0, c1, tDeep);
  grad = mix(grad, c2, tVivid);

  let dWs = (u - peakU) / 0.16;
  let whiteSheen = exp(-dWs * dWs) * rFinLip * 0.28;
  let tWhite = clamp((whiteCenter * 0.96 + whiteSheen) * lockCore, 0.0, 1.0);
  let fusedBody = clamp(silkRaw * 0.82 + brushWash * 0.58, 0.0, 1.0) * masterAlpha;

  // Subtle per-slash RGB chromatic split along the leading blade arc for anime impact punch
  let rgbSplit = clamp(uSlash.fxParams.y * splitGate, 0.0, 0.06);
  var splitFringe = vec3<f32>(0.0);
  if (rgbSplit > 0.0005) {
    let bR = textureSampleLevel(brushTex, brushSamp, vec2<f32>(scrollU + rgbSplit * 1.8, 1.0 - clamp(v + rgbSplit * 0.35, 0.0, 1.0)), 0.0).r;
    let bB = textureSampleLevel(brushTex, brushSamp, vec2<f32>(scrollU - rgbSplit * 1.8, 1.0 - clamp(v - rgbSplit * 0.35, 0.0, 1.0)), 0.0).r;
    let leadMask = smoothstep(0.45, 0.88, v) * smoothstep(0.18, 0.65, headWin) * (0.45 + 0.55 * apexU);
    let arcEdge = smoothstep(0.0, 0.08, rOuterMain - 0.14) * (1.0 - rOuterMain) * 0.32;
    let rEdge = max(0.0, bR - bMain) + arcEdge;
    let bEdge = max(0.0, bB - bMain) + arcEdge;
    let gEdge = abs(bR - bB) * 0.16;
    splitFringe = vec3<f32>(rEdge * 1.15, gEdge * 0.55, bEdge * 1.35) * leadMask * masterAlpha * (1.0 - life * 0.45);
  }

  let bodyCol = (grad * fusedBody * 1.02 + c2 * (rFinLip * lockCore * apexU * 0.24) + burnCol * burnLine * 0.90) * hdrMul * tierHdr * tierOpacity;
  let hiCol = c3 * tWhite * 1.10 * hdrMul;
  var finalCol = (bodyCol + hiCol + splitFringe * 0.48 * tierOpacity) * in.intensity * distFade;
  var finalAlpha = clamp((fusedBody * tierOpacity + tWhite + burnLine * 0.32 * tierOpacity) * distFade, 0.0, 1.0);

  // Fine lavender/white rim slivers (primary shell only)
  if (isPrimary) {
    let emG = vec2<f32>(u * 26.0 + seed * 4.1, (rRaw - rOuter) * 28.0);
    let ec = floor(emG);
    let ef = emG - ec - vec2<f32>(0.5, 0.5);
    let er = hash21(ec + vec2<f32>(seed * 3.7, 1.9));
    let eb = smoothstep(-0.01, 0.04, rRaw - rOuter) * (1.0 - smoothstep(0.18, 0.30, rRaw - rOuter)) * inArc;
    let eg = step(0.86, er) * eb * (0.35 + 0.65 * apexU);
    let eo = vec2<f32>((hash21(ec + 2.3) - 0.5) * 0.55, (hash21(ec + 7.1) - 0.5) * 0.55);
    let ed = length(ef - eo);
    let edot = (1.0 - smoothstep(0.04, 0.22, ed)) * eg * smoothstep(0.02, 0.14, life) * (1.0 - smoothstep(0.45, 0.95, life)) * distFade * groundFade;
    finalCol += mix(c2, c3, step(0.93, er)) * edot * 1.25 * in.intensity;
  }

  if (finalAlpha < 0.01 && dot(finalCol, vec3<f32>(1.0)) < 0.012) { discard; }
  return vec4<f32>(min(finalCol, vec3<f32>(6.8)), finalAlpha);
}
