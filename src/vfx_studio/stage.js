// 3D Studio Reference Stage — Floor Grid + Animated 1.7m Hero Mannequin & Katana
// Round 4: dynamic VFX point light, 3 environments, timeline-driven animation, ground impact decal.
// Pure WebGPU ES module — explicit bind group layouts only, zero per-frame allocations in draw().

const FLOOR_Y = -0.60;        // feet plane
const GRID_Y = FLOOR_Y;       // floor + decal plane flush with feet (decal is shaded in the same floor pass, no z-fight)
const DUMMY_STRIDE = 32;      // pos.xyz (12) + normal.xyz (12) + matId (4) + partId (4)
const ANIM_DURATION = 1.2;

// Uniform float layout (432 bytes, all vec4 / mat4 aligned)
//  0..15  viewProj | 16..19 camPos | 20..23 flags | 24..27 env | 28..31 vfxPos(xyz,radius)
// 32..35  vfxCol(rgb,intensity) | 36..39 decalCol(rgb,intensity) | 40..43 decalPar(radius,progress,posX,posZ)
// 44..107 parts[4] (mat4 each)
const STAGE_UNI_FLOATS = 108;
const STAGE_UNI_BYTES = STAGE_UNI_FLOATS * 4;

const STAGE_WGSL = /* wgsl */ `
struct StageUni {
  viewProj : mat4x4<f32>,
  camPos   : vec4<f32>, // xyz = camera world pos
  flags    : vec4<f32>, // x = lightBg, y = floorY, z = gridRadius, w = showDummy
  env      : vec4<f32>, // x = envMode (0 studio, 1 daylight, 2 night)
  vfxPos   : vec4<f32>, // xyz = light pos, w = radius
  vfxCol   : vec4<f32>, // rgb = color, w = intensity
  decalCol : vec4<f32>, // rgb = color, w = intensity
  decalPar : vec4<f32>, // x = radius, y = progress, zw = center xz
  parts    : array<mat4x4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> uStage : StageUni;

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------
fn hash21(p : vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  q = q + dot(q, q + 45.32);
  return fract(q.x * q.y);
}

fn vnoise(p : vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn overLayer(dst : vec4<f32>, c : vec3<f32>, a : f32) -> vec4<f32> {
  return vec4<f32>(c * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a));
}

fn vfxAtten(d : f32, radius : f32) -> f32 {
  let x = clamp(1.0 - (d * d) / (radius * radius), 0.0, 1.0);
  return x * x;
}

fn envIndex() -> i32 {
  return i32(clamp(uStage.env.x + 0.5, 0.0, 2.0));
}

// Soft light pool on the ground beneath the VFX light (ground bounce)
fn vfxPool(xzPos : vec2<f32>, radius : f32) -> f32 {
  let dxz = xzPos - uStage.vfxPos.xz;
  let h = max(uStage.vfxPos.y - uStage.flags.y, 0.0);
  let r2 = radius * radius;
  let core = exp(-dot(dxz, dxz) / (r2 * 0.16));
  let cut = 1.0 - smoothstep(radius * 0.8, radius * 1.6, length(dxz));
  return core * cut / (1.0 + (h * h) / (r2 * 0.25));
}

// -----------------------------------------------------------------------------
// Floor: lighting, decal
// -----------------------------------------------------------------------------
fn floorVfx(wp : vec3<f32>, V : vec3<f32>) -> vec3<f32> {
  let inten = uStage.vfxCol.w;
  if (inten <= 0.0005) { return vec3<f32>(0.0); }
  let radius = max(uStage.vfxPos.w, 0.25);
  let toL = uStage.vfxPos.xyz - wp;
  let d = max(length(toL), 1e-3);
  let L = toL / d;
  let att = vfxAtten(d, radius);
  let diff = max(L.y, 0.0) * att;
  let H = normalize(L + V);
  let spec = pow(max(H.y, 0.0), 48.0) * att * 0.6;
  let pool = vfxPool(wp.xz, radius);
  let amount = diff * 0.55 + spec + pool * 0.45;
  return uStage.vfxCol.rgb * inten * amount;
}

struct DecalOut {
  dark : f32,
  glow : vec3<f32>,
};

fn decalLayers(xz : vec2<f32>) -> DecalOut {
  var o : DecalOut;
  o.dark = 0.0;
  o.glow = vec3<f32>(0.0);
  let inten = uStage.decalCol.w;
  let R = uStage.decalPar.x;
  let p = clamp(uStage.decalPar.y, 0.0, 1.0);
  if (inten <= 0.001 || R <= 0.01) { return o; }
  let q = xz - uStage.decalPar.zw;
  let r = length(q);
  if (r > R * 1.5) { return o; }
  let qn = q / R;
  let rn = r / R;
  let grow = 1.0 - pow(1.0 - min(p * 4.0, 1.0), 2.0);
  let fade = 1.0 - smoothstep(0.6, 1.0, p);
  let n = vnoise(qn * 5.0);

  // Scorch soot disc with ragged edge
  let edge = (0.55 + 0.25 * n) * grow;
  let soot = 1.0 - smoothstep(edge * 0.45, edge + 0.001, rn);

  // Ground cracks: contour lines of warped noise, limited to the growing radius
  let v = vnoise(qn * 6.5 + vec2<f32>(n * 0.8, n * 0.8));
  let crack = 1.0 - smoothstep(0.0, 0.05, abs(v - 0.5));
  let cm = 1.0 - smoothstep(0.75 * grow, 0.95 * grow + 0.01, rn);

  // Expanding shockwave ring
  let ringR = 0.18 + 0.82 * grow;
  let ringW = 0.02 + 0.05 * (1.0 - p);
  let rd = (rn - ringR) / ringW;
  let ringV = exp(-rd * rd) * pow(1.0 - p, 1.5);

  let heat = pow(1.0 - p, 2.0);
  let core = (1.0 - smoothstep(0.0, 0.35, rn)) * pow(1.0 - p, 3.0) * 0.5;
  o.dark = clamp(soot * 0.72 * fade + crack * cm * 0.55 * fade, 0.0, 0.85);
  o.glow = uStage.decalCol.rgb * inten * (crack * cm * heat * 0.9 + ringV * 0.8 + core);
  return o;
}

// -----------------------------------------------------------------------------
// Floor / Ground (y = floorY)
// -----------------------------------------------------------------------------
struct GridOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos : vec3<f32>,
};

@vertex
fn vsGrid(@builtin(vertex_index) vid : u32) -> GridOut {
  let ext = max(uStage.flags.z, 4.0) * 1.15;
  var pos2 = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0,  1.0)
  );
  let xz = pos2[vid] * ext;
  let wp = vec3<f32>(xz.x, uStage.flags.y, xz.y);
  var out : GridOut;
  out.clipPos = uStage.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  return out;
}

fn gridLine(coord : vec2<f32>, spacing : f32, thicknessPx : f32) -> f32 {
  let sc = coord / spacing;
  let deriv = max(fwidth(sc), vec2<f32>(1e-5, 1e-5));
  let grid = abs(fract(sc - 0.5) - 0.5) / deriv;
  let ln = min(grid.x, grid.y);
  return 1.0 - clamp((ln - thicknessPx * 0.5) / 1.15, 0.0, 1.0);
}

fn axisLine(coord : f32, thicknessPx : f32) -> f32 {
  let deriv = max(fwidth(coord), 1e-5);
  let d = abs(coord) / deriv;
  return 1.0 - clamp((d - thicknessPx * 0.5) / 1.15, 0.0, 1.0);
}

@fragment
fn fsGrid(in : GridOut) -> @location(0) vec4<f32> {
  let xz = in.worldPos.xz;
  let dist = length(xz);
  let maxR = max(uStage.flags.z, 4.0);
  let lightBg = clamp(uStage.flags.x, 0.0, 1.0);
  let showDummy = clamp(uStage.flags.w, 0.0, 1.0);
  let em = envIndex();

  let radialFade = 1.0 - smoothstep(maxR * 0.28, maxR * 0.96, dist);
  let toCam = uStage.camPos.xyz - in.worldPos;
  let viewDist = max(length(toCam), 1e-4);
  let V = toCam / viewDist;
  let elev = abs(toCam.y) / viewDist;
  let angleFade = smoothstep(0.02, 0.22, elev);

  let minorMask = gridLine(xz, 0.5, 0.65);
  let majorMask = gridLine(xz, 1.0, 0.95);
  let xAxisMask = axisLine(xz.y, 1.35);
  let zAxisMask = axisLine(xz.x, 1.35);

  var minorCol = mix(vec3<f32>(0.18, 0.18, 0.20), vec3<f32>(0.42, 0.40, 0.37), lightBg);
  var majorCol = mix(vec3<f32>(0.29, 0.29, 0.32), vec3<f32>(0.25, 0.24, 0.22), lightBg);
  var gridGain = 1.0;
  var shadowStr = mix(0.42, 0.18, lightBg);
  var shadowCol = mix(vec3<f32>(0.01, 0.01, 0.012), vec3<f32>(0.08, 0.075, 0.07), lightBg);
  if (em == 1) {
    minorCol = vec3<f32>(0.36, 0.35, 0.30);
    majorCol = vec3<f32>(0.22, 0.22, 0.19);
    gridGain = 0.65;
    shadowStr = 0.40;
    shadowCol = vec3<f32>(0.04, 0.05, 0.04);
  } else if (em == 2) {
    minorCol = vec3<f32>(0.10, 0.13, 0.20);
    majorCol = vec3<f32>(0.17, 0.22, 0.32);
    gridGain = 0.8;
    shadowStr = 0.5;
    shadowCol = vec3<f32>(0.005, 0.008, 0.016);
  }
  let xAxisCol = mix(vec3<f32>(0.54, 0.29, 0.22), vec3<f32>(0.56, 0.24, 0.18), lightBg);
  let zAxisCol = mix(vec3<f32>(0.24, 0.38, 0.52), vec3<f32>(0.20, 0.32, 0.46), lightBg);

  // Layer 0: environment ground (daylight / night only)
  var acc = vec4<f32>(0.0);
  var groundLit = vec3<f32>(1.0);
  var groundA = 0.0;
  if (em > 0) {
    let n1 = vnoise(xz * 0.9);
    let n2 = vnoise(xz * 6.0);
    let stoneM = 1.0 - smoothstep(3.3, 3.9, dist + (n1 - 0.5) * 0.9);
    let tile = hash21(floor(xz * 1.0));
    var stone = vec3<f32>(0.40, 0.38, 0.34) * (0.86 + 0.14 * tile);
    var grass = vec3<f32>(0.16, 0.26, 0.09) * (0.75 + 0.5 * n2);
    var lightC = vec3<f32>(1.0);
    if (em == 1) {
      let sunDir = normalize(vec3<f32>(0.45, 0.80, 0.40));
      lightC = vec3<f32>(1.0, 0.92, 0.78) * sunDir.y * 0.95 + vec3<f32>(0.34, 0.42, 0.52) * 0.55;
    } else {
      stone = vec3<f32>(0.11, 0.12, 0.15) * (0.86 + 0.14 * tile);
      grass = vec3<f32>(0.04, 0.07, 0.06) * (0.75 + 0.5 * n2);
      let moonPool = 1.0 - smoothstep(0.0, 6.0, dist);
      lightC = vec3<f32>(0.20, 0.28, 0.46) * (0.45 + 0.9 * moonPool) + vec3<f32>(0.04, 0.06, 0.10);
    }
    let alb = mix(grass, stone, stoneM);
    var gcol = min(alb * lightC, vec3<f32>(0.80));
    groundLit = clamp(alb * 2.2, vec3<f32>(0.0), vec3<f32>(1.0));
    groundA = (1.0 - smoothstep(maxR * 0.35, maxR * 0.98, dist)) * 0.96;
    acc = vec4<f32>(gcol * groundA, groundA);
  }

  // Layer 1: grid lines
  let baseAlpha = (minorMask * 0.14 + majorMask * 0.26) * gridGain * radialFade;
  var gcolr = mix(minorCol, majorCol, majorMask);
  var galpha = baseAlpha;
  let xA = xAxisMask * 0.52 * radialFade;
  if (xA > 0.001) {
    gcolr = mix(gcolr, xAxisCol, xAxisMask * 0.92);
    galpha = max(galpha, xA);
  }
  let zA = zAxisMask * 0.52 * radialFade;
  if (zA > 0.001) {
    gcolr = mix(gcolr, zAxisCol, zAxisMask * 0.92);
    galpha = max(galpha, zA);
  }
  acc = overLayer(acc, gcolr, galpha);

  // Layer 2: soft hero shadow
  if (showDummy > 0.5) {
    let shDist = length((xz - vec2<f32>(0.0, 0.02)) * vec2<f32>(1.05, 0.95));
    let shadowMask = (1.0 - smoothstep(0.14, 0.62, shDist)) * shadowStr;
    if (shadowMask > 0.001) {
      acc = overLayer(acc, shadowCol, shadowMask);
    }
  }

  // Layer 3: ground impact decal (scorch + cracks + shockwave)
  let dec = decalLayers(xz);
  if (dec.dark > 0.001) {
    acc = overLayer(acc, vec3<f32>(0.012, 0.010, 0.010), dec.dark);
  }
  let glowA = clamp(max(dec.glow.r, max(dec.glow.g, dec.glow.b)), 0.0, 0.9);
  if (glowA > 0.001) {
    acc = vec4<f32>(acc.rgb + dec.glow, acc.a + glowA * (1.0 - acc.a));
  }

  // Layer 4: dynamic VFX point light (diffuse + spec + bounce pool)
  let lit = floorVfx(in.worldPos, V) * mix(vec3<f32>(1.0), groundLit, groundA);
  let litA = clamp(max(lit.r, max(lit.g, lit.b)) * 1.1, 0.0, 0.9);
  if (litA > 0.001) {
    acc = vec4<f32>(acc.rgb + lit, acc.a + litA * (1.0 - acc.a));
  }

  let a2 = acc.a * angleFade;
  if (a2 < 0.002) {
    discard;
  }
  var col = acc.rgb * angleFade / max(a2, 1e-4);
  col = min(col, vec3<f32>(0.88));
  return vec4<f32>(col, min(a2, 0.97));
}

// -----------------------------------------------------------------------------
// Animated 1.7m Low-Poly Hero Mannequin + Katana Sword
// -----------------------------------------------------------------------------
struct DummyIn {
  @location(0) pos    : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) ids    : vec2<f32>, // x = matId, y = partId
};

struct DummyOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos : vec3<f32>,
  @location(1) worldNrm : vec3<f32>,
  @location(2) matId    : f32,
};

@vertex
fn vsDummy(in : DummyIn) -> DummyOut {
  var out : DummyOut;
  let part = u32(clamp(in.ids.y + 0.5, 0.0, 3.0));
  let M = uStage.parts[part];
  let wp = (M * vec4<f32>(in.pos, 1.0)).xyz;
  out.clipPos = uStage.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  out.worldNrm = (M * vec4<f32>(in.normal, 0.0)).xyz;
  out.matId = in.ids.x;
  return out;
}

struct VfxLit {
  diff : vec3<f32>,
  spec : vec3<f32>,
};

fn dummyVfx(wp : vec3<f32>, N : vec3<f32>, V : vec3<f32>, specPow : f32, specAmt : f32) -> VfxLit {
  var o : VfxLit;
  o.diff = vec3<f32>(0.0);
  o.spec = vec3<f32>(0.0);
  let inten = uStage.vfxCol.w;
  if (inten <= 0.0005) { return o; }
  let radius = max(uStage.vfxPos.w, 0.25);
  let toL = uStage.vfxPos.xyz - wp;
  let d = max(length(toL), 1e-3);
  let L = toL / d;
  let att = vfxAtten(d, radius);
  let ndl = max(dot(N, L), 0.0);
  let H = normalize(L + V);
  let sp = pow(max(dot(N, H), 0.0), specPow * 1.5) * specAmt * 3.0;
  let pool = vfxPool(wp.xz, radius);
  let bounce = pool * (0.25 + 0.6 * max(-N.y, 0.0));
  let c = uStage.vfxCol.rgb * inten;
  o.diff = c * (ndl * att * 1.1 + bounce * 0.5);
  o.spec = c * (sp * att);
  return o;
}

@fragment
fn fsDummy(in : DummyOut) -> @location(0) vec4<f32> {
  let N = normalize(in.worldNrm);
  let V = normalize(uStage.camPos.xyz - in.worldPos);
  let lightBg = clamp(uStage.flags.x, 0.0, 1.0);
  let em = envIndex();
  let hemi = 0.5 + 0.5 * N.y;

  // Environment lighting rig
  var keyDir = normalize(vec3<f32>(0.55, 0.78, 0.58));
  var fillDir = normalize(vec3<f32>(-0.72, 0.25, -0.35));
  var ambient = vec3<f32>(0.30 + 0.22 * hemi);
  var keyCol = vec3<f32>(0.78);
  var fillCol = vec3<f32>(0.28);
  var rimCol = mix(vec3<f32>(0.26, 0.29, 0.34), vec3<f32>(0.45, 0.43, 0.39), lightBg);
  var rimAmtBase = mix(0.45, 0.18, lightBg);
  if (em == 1) {
    keyDir = normalize(vec3<f32>(0.45, 0.80, 0.40));
    fillDir = normalize(vec3<f32>(-0.45, 0.20, -0.40));
    ambient = mix(vec3<f32>(0.20, 0.22, 0.14), vec3<f32>(0.40, 0.50, 0.64), hemi);
    keyCol = vec3<f32>(1.0, 0.88, 0.68) * 0.95;
    fillCol = vec3<f32>(0.14, 0.19, 0.27);
    rimCol = vec3<f32>(0.55, 0.62, 0.72);
    rimAmtBase = 0.16;
  } else if (em == 2) {
    keyDir = normalize(vec3<f32>(-0.40, 0.55, -0.60));
    fillDir = normalize(vec3<f32>(0.5, 0.2, 0.6));
    ambient = mix(vec3<f32>(0.030, 0.035, 0.055), vec3<f32>(0.075, 0.095, 0.16), hemi);
    keyCol = vec3<f32>(0.22, 0.30, 0.50);
    fillCol = vec3<f32>(0.02, 0.03, 0.05);
    rimCol = vec3<f32>(0.32, 0.46, 0.80);
    rimAmtBase = 0.9;
  }

  let ndlKey  = max(dot(N, keyDir), 0.0);
  let ndlFill = max(dot(N, fillDir), 0.0);

  // Material IDs: 0 = body, 1 = joint/hilt, 2 = steel blade, 3 = matte copper tsuba
  let m = in.matId;
  var baseCol = mix(vec3<f32>(0.095, 0.098, 0.112), vec3<f32>(0.185, 0.182, 0.175), lightBg);
  var specAmt = 0.08;
  var specPow = 18.0;
  if (m > 0.5 && m < 1.5) {
    baseCol = mix(vec3<f32>(0.048, 0.050, 0.058), vec3<f32>(0.095, 0.092, 0.090), lightBg);
    specAmt = 0.04;
    specPow = 14.0;
  } else if (m >= 1.5 && m < 2.5) {
    baseCol = mix(vec3<f32>(0.36, 0.38, 0.42), vec3<f32>(0.28, 0.29, 0.31), lightBg);
    specAmt = 0.38;
    specPow = 48.0;
  } else if (m >= 2.5) {
    baseCol = mix(vec3<f32>(0.42, 0.24, 0.13), vec3<f32>(0.38, 0.21, 0.11), lightBg);
    specAmt = 0.22;
    specPow = 28.0;
  }
  if (em == 1) { baseCol = baseCol * 1.15; }

  let H = normalize(keyDir + V);
  let spec = pow(max(dot(N, H), 0.0), specPow) * specAmt;

  let ndv = max(dot(N, V), 0.0);
  let fresnel = pow(max(0.0, 1.0 - ndv), 3.2);
  var rimAmt = fresnel * rimAmtBase;
  if (em == 2) {
    // Crisp moonlit rim: hard edge on silhouettes facing the moon
    let edgeM = smoothstep(0.55, 0.70, 1.0 - ndv);
    rimAmt = rimAmt + edgeM * max(dot(N, keyDir) + 0.35, 0.0) * 0.55;
  }

  let footAO = smoothstep(uStage.flags.y - 0.05, uStage.flags.y + 0.52, in.worldPos.y);
  let ao = mix(0.55, 1.0, footAO);

  let lighting = ambient + keyCol * ndlKey + fillCol * ndlFill;
  let vl = dummyVfx(in.worldPos, N, V, specPow, specAmt);
  var col = baseCol * (lighting * ao + vl.diff * 2.2) + vec3<f32>(spec * 0.85) * keyCol + vl.spec + rimCol * rimAmt;

  // Keep reference dummy under bloom threshold (0.9)
  col = clamp(col, vec3<f32>(0.0), vec3<f32>(0.85));
  return vec4<f32>(col, 1.0);
}
`;

// -----------------------------------------------------------------------------
// Low-poly geometry builder (flat normals, guaranteed outward winding)
// -----------------------------------------------------------------------------
function vecSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vecAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vecScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function vecDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vecCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function vecNorm(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

function makeBasisFromAxis(dir, upHint = [0, 0, 1]) {
  const y = vecNorm(dir);
  let ref = upHint;
  if (Math.abs(vecDot(y, ref)) > 0.94) ref = [1, 0, 0];
  const x = vecNorm(vecCross(ref, y));
  const z = vecNorm(vecCross(y, x));
  return { x, y, z };
}

// Rig constants shared by geometry builder and pose math
const TORSO_PIVOT = [0, 0.20, 0];
const R_SHOULDER = [-0.235, 0.71, 0.00];
const R_ELBOW = [-0.315, 0.47, 0.10];
const R_HAND = [-0.210, 0.36, 0.30];
const GRIP_DIR = vecNorm([0.46, 0.34, 0.82]);
const BLADE_UP = vecNorm(vecCross(vecCross(GRIP_DIR, [0, 1, 0]), GRIP_DIR));
const TSUBA_END = vecAdd(R_HAND, vecScale(GRIP_DIR, 0.102));
const BLADE_LEN = 0.82;

// Part ids: 0 = legs (root only), 1 = torso/head/left arm, 2 = right arm, 3 = katana
function buildHeroMannequinData() {
  const verts = [];
  let curPart = 0;

  function pushTri(a, b, c, matId, center) {
    let p0 = a, p1 = b, p2 = c;
    let n = vecCross(vecSub(p1, p0), vecSub(p2, p0));
    const triMid = [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3, (p0[2] + p1[2] + p2[2]) / 3];
    const outDir = vecSub(triMid, center);
    if (vecDot(n, outDir) < 0) {
      const tmp = p1; p1 = p2; p2 = tmp;
      n = vecScale(n, -1);
    }
    const nn = vecNorm(n);
    verts.push(
      p0[0], p0[1], p0[2], nn[0], nn[1], nn[2], matId, curPart,
      p1[0], p1[1], p1[2], nn[0], nn[1], nn[2], matId, curPart,
      p2[0], p2[1], p2[2], nn[0], nn[1], nn[2], matId, curPart
    );
  }

  function pushQuad(a, b, c, d, matId, center) {
    pushTri(a, b, c, matId, center);
    pushTri(a, c, d, matId, center);
  }

  function addLimbSegment(pA, pB, wxA, wzA, wxB, wzB, matId, upHint = [0, 0, 1]) {
    const dir = vecSub(pB, pA);
    const { x, z } = makeBasisFromAxis(dir, upHint);
    const corner = (p, sx, sz) => vecAdd(p, vecAdd(vecScale(x, sx), vecScale(z, sz)));
    const a0 = corner(pA, -wxA, -wzA);
    const a1 = corner(pA,  wxA, -wzA);
    const a2 = corner(pA,  wxA,  wzA);
    const a3 = corner(pA, -wxA,  wzA);
    const b0 = corner(pB, -wxB, -wzB);
    const b1 = corner(pB,  wxB, -wzB);
    const b2 = corner(pB,  wxB,  wzB);
    const b3 = corner(pB, -wxB,  wzB);
    const center = vecScale(vecAdd(pA, pB), 0.5);

    pushQuad(a0, a1, a2, a3, matId, center);
    pushQuad(b0, b1, b2, b3, matId, center);
    pushQuad(a0, a1, b1, b0, matId, center);
    pushQuad(a1, a2, b2, b1, matId, center);
    pushQuad(a2, a3, b3, b2, matId, center);
    pushQuad(a3, a0, b0, b3, matId, center);
  }

  function addBox(cx, cy, cz, hx, hy, hz, matId) {
    addLimbSegment([cx, cy - hy, cz], [cx, cy + hy, cz], hx, hz, hx, hz, matId, [0, 0, 1]);
  }

  function addOctaBlock(center, rx, ry, rz, matId) {
    const [cx, cy, cz] = center;
    const top = [cx, cy + ry, cz];
    const bot = [cx, cy - ry, cz];
    const ringUp = [];
    const ringDn = [];
    const sides = 8;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ringUp.push([cx + ca * rx * 0.88, cy + ry * 0.42, cz + sa * rz * 0.90]);
      ringDn.push([cx + ca * rx * 0.82, cy - ry * 0.36, cz + sa * rz * 0.86]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      pushTri(top, ringUp[i], ringUp[j], matId, center);
      pushQuad(ringUp[i], ringDn[i], ringDn[j], ringUp[j], matId, center);
      pushTri(bot, ringDn[j], ringDn[i], matId, center);
    }
  }

  // --- Legs (part 0: follow root only) ---
  curPart = 0;
  const footY0 = FLOOR_Y;
  const ankleY = FLOOR_Y + 0.085;
  addLimbSegment([-0.145, footY0, -0.055], [-0.145, ankleY, -0.075], 0.052, 0.115, 0.044, 0.068, 1.0);
  addLimbSegment([ 0.145, footY0,  0.095], [ 0.145, ankleY,  0.065], 0.052, 0.115, 0.044, 0.068, 1.0);

  const rAnkle = [-0.145, ankleY, -0.075];
  const rKnee  = [-0.135, -0.14,  -0.015];
  const rHip   = [-0.105,  0.25,  -0.010];
  addLimbSegment(rAnkle, rKnee, 0.045, 0.050, 0.060, 0.065, 0.0);
  addOctaBlock(rKnee, 0.056, 0.052, 0.058, 1.0);
  addLimbSegment(rKnee, rHip, 0.060, 0.064, 0.082, 0.086, 0.0);

  const lAnkle = [ 0.145, ankleY,  0.065];
  const lKnee  = [ 0.145, -0.13,   0.105];
  const lHip   = [ 0.105,  0.25,   0.015];
  addLimbSegment(lAnkle, lKnee, 0.045, 0.050, 0.060, 0.065, 0.0);
  addOctaBlock(lKnee, 0.056, 0.052, 0.058, 1.0);
  addLimbSegment(lKnee, lHip, 0.060, 0.064, 0.082, 0.086, 0.0);

  // --- Pelvis & Torso, neck, head, left arm (part 1: twists with torso) ---
  curPart = 1;
  addLimbSegment([0, 0.19, 0.00], [0, 0.36, 0.00], 0.150, 0.095, 0.125, 0.088, 1.0);
  addLimbSegment([0, 0.36, 0.00], [0, 0.56, 0.01], 0.125, 0.086, 0.175, 0.106, 0.0);
  addLimbSegment([0, 0.56, 0.01], [0, 0.76, 0.00], 0.175, 0.106, 0.215, 0.112, 0.0);

  addLimbSegment([0, 0.75, 0.00], [0, 0.86, 0.01], 0.054, 0.054, 0.048, 0.048, 1.0);
  addOctaBlock([0, 0.98, 0.025], 0.098, 0.120, 0.112, 0.0);
  addBox(0, 0.995, 0.118, 0.072, 0.018, 0.018, 1.0);

  const lShoulder = [ 0.235, 0.71,  0.00];
  const lElbow    = [ 0.305, 0.45,  0.07];
  const lHand     = [ 0.235, 0.31,  0.24];
  addOctaBlock(lShoulder, 0.068, 0.062, 0.066, 1.0);
  addLimbSegment(lShoulder, lElbow, 0.055, 0.056, 0.046, 0.048, 0.0);
  addOctaBlock(lElbow, 0.044, 0.042, 0.044, 1.0);
  addLimbSegment(lElbow, lHand, 0.046, 0.046, 0.036, 0.036, 0.0);
  addOctaBlock(lHand, 0.040, 0.038, 0.044, 1.0);

  // --- Right arm (part 2: swings about shoulder) ---
  curPart = 2;
  addOctaBlock(R_SHOULDER, 0.068, 0.062, 0.066, 1.0);
  addLimbSegment(R_SHOULDER, R_ELBOW, 0.055, 0.056, 0.046, 0.048, 0.0);
  addOctaBlock(R_ELBOW, 0.044, 0.042, 0.044, 1.0);
  addLimbSegment(R_ELBOW, R_HAND, 0.046, 0.046, 0.036, 0.036, 0.0);
  addOctaBlock(R_HAND, 0.040, 0.038, 0.044, 1.0);

  // --- Katana (part 3: arm + wrist pitch) ---
  curPart = 3;
  const hiltStart = vecAdd(R_HAND, vecScale(GRIP_DIR, -0.18));
  const hiltEnd   = vecAdd(R_HAND, vecScale(GRIP_DIR,  0.08));
  addLimbSegment(hiltStart, hiltEnd, 0.015, 0.022, 0.016, 0.024, 1.0, BLADE_UP);
  addLimbSegment(hiltEnd, TSUBA_END, 0.046, 0.054, 0.046, 0.054, 3.0, BLADE_UP);

  const bladeSegs = 6;
  const pts = [];
  for (let i = 0; i <= bladeSegs; i++) {
    const t = i / bladeSegs;
    const curve = t * t * 0.038;
    pts.push(vecAdd(TSUBA_END, vecAdd(vecScale(GRIP_DIR, t * BLADE_LEN), vecScale(BLADE_UP, curve))));
  }
  for (let i = 0; i < bladeSegs; i++) {
    const t0 = i / bladeSegs;
    const t1 = (i + 1) / bladeSegs;
    const isTip = i === bladeSegs - 1;
    const thick0 = 0.0065 * (1.0 - t0 * 0.35);
    const width0 = 0.024 * (1.0 - t0 * 0.22);
    const thick1 = isTip ? 0.0015 : 0.0065 * (1.0 - t1 * 0.35);
    const width1 = isTip ? 0.003 : 0.024 * (1.0 - t1 * 0.22);
    addLimbSegment(pts[i], pts[i + 1], thick0, width0, thick1, width1, 2.0, BLADE_UP);
  }

  return new Float32Array(verts);
}

// -----------------------------------------------------------------------------
// Animation: keyframed pose (windup -> fast slash -> follow-through -> recover)
// Pose vector: [rootY, rootZ, rootYaw, torsoYaw, torsoPitch, armPitch, armYaw, swordPitch]
// Key = [time, ease, ...pose]; ease of the destination key: 0 smooth, 1 ease-in (accelerate), 2 ease-out
// Facing is +Z; negative armPitch raises the sword arm, positive torsoPitch leans forward.
// -----------------------------------------------------------------------------
const POSE_N = 8;
const Z8 = [0, 0, 0, 0, 0, 0, 0, 0];
const ANIM_KEYS = {
  slash: [
    [0.00, 0, ...Z8],
    [0.40, 0, 0, -0.05, 0.15, -0.55, -0.08, -1.90, -0.25, -0.50], // windup
    [0.52, 1, 0, 0.12, -0.10, 0.65, 0.25, 0.55, 0.20, 0.60],      // fast slash
    [0.85, 2, 0, 0.10, -0.12, 0.80, 0.20, 0.70, 0.30, 0.70],      // follow-through
    [1.20, 0, ...Z8],
  ],
  spin: [
    [0.00, 0, ...Z8],
    [0.30, 0, 0, -0.04, 0.50, -0.50, 0.00, -0.60, -0.50, -0.10],
    [0.95, 1, 0, 0.00, -6.00, 0.80, 0.10, -0.60, 0.60, 0.10],
    [1.20, 2, 0, 0.00, -6.2832, 0.00, 0.00, 0.00, 0.00, 0.00],
  ],
  dive: [
    [0.00, 0, ...Z8],
    [0.30, 0, 0.00, -0.05, 0.00, 0.00, -0.15, -2.30, -0.10, -0.30],
    [0.62, 2, 0.95, 0.05, 0.00, 0.00, -0.30, -2.70, -0.10, -0.40],
    [0.82, 1, 0.00, 0.30, 0.00, 0.20, 0.70, 0.20, 0.20, 0.50],
    [0.98, 2, 0.00, 0.30, 0.00, 0.20, 0.65, 0.25, 0.20, 0.50],
    [1.20, 0, ...Z8],
  ],
};

function applyEase(u, kind) {
  if (kind === 1) return u * u;
  if (kind === 2) return 1 - (1 - u) * (1 - u);
  return u * u * (3 - 2 * u);
}

function evalPose(out, t, animMode) {
  for (let i = 0; i < POSE_N; i++) out[i] = 0;
  const tt = Number.isFinite(t) ? Math.min(Math.max(t, 0), ANIM_DURATION) : 0;
  const keys = ANIM_KEYS[animMode];
  if (!keys) {
    // idle: gentle breathing
    out[4] = 0.012 * Math.sin(tt * 5.2);
    out[5] = 0.02 * Math.sin(tt * 5.2 + 0.5);
    return out;
  }
  let i = 0;
  while (i < keys.length - 2 && tt > keys[i + 1][0]) i++;
  const k0 = keys[i];
  const k1 = keys[i + 1];
  const span = Math.max(k1[0] - k0[0], 1e-5);
  const u = applyEase(Math.min(Math.max((tt - k0[0]) / span, 0), 1), k1[1]);
  for (let j = 0; j < POSE_N; j++) {
    out[j] = k0[2 + j] + (k1[2 + j] - k0[2 + j]) * u;
  }
  return out;
}

// Column-major 4x4 helpers writing into preallocated arrays
function mSetRotPivot(o, yaw, pitch, px, py, pz) {
  // R = Ry(yaw) * Rx(pitch), rotating about pivot p
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const c = Math.cos(pitch), s = Math.sin(pitch);
  const r00 = cy,  r01 = sy * s,  r02 = sy * c;
  const r10 = 0,   r11 = c,       r12 = -s;
  const r20 = -sy, r21 = cy * s,  r22 = cy * c;
  o[0] = r00; o[1] = r10; o[2] = r20; o[3] = 0;
  o[4] = r01; o[5] = r11; o[6] = r21; o[7] = 0;
  o[8] = r02; o[9] = r12; o[10] = r22; o[11] = 0;
  o[12] = px - (r00 * px + r01 * py + r02 * pz);
  o[13] = py - (r10 * px + r11 * py + r12 * pz);
  o[14] = pz - (r20 * px + r21 * py + r22 * pz);
  o[15] = 1;
}

const _tmpM = new Float32Array(16);
function mMul(o, a, b) {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      _tmpM[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  for (let i = 0; i < 16; i++) o[i] = _tmpM[i];
}

const _pose = new Float32Array(POSE_N);
const _mRoot = new Float32Array(16);
const _mTorso = new Float32Array(16);
const _mArm = new Float32Array(16);
const _mSword = new Float32Array(16);

// Writes 4 part matrices (64 floats) into dst at offset
function computePartMatrices(dst, off, t, animMode) {
  const p = evalPose(_pose, t, animMode);
  mSetRotPivot(_mRoot, p[2], 0, 0, 0, 0);
  _mRoot[13] += p[0];
  _mRoot[14] += p[1];
  for (let i = 0; i < 16; i++) dst[off + i] = _mRoot[i];

  mSetRotPivot(_mTorso, p[3], p[4], TORSO_PIVOT[0], TORSO_PIVOT[1], TORSO_PIVOT[2]);
  mMul(_mTorso, _mRoot, _mTorso);
  for (let i = 0; i < 16; i++) dst[off + 16 + i] = _mTorso[i];

  mSetRotPivot(_mArm, p[6], p[5], R_SHOULDER[0], R_SHOULDER[1], R_SHOULDER[2]);
  mMul(_mArm, _mTorso, _mArm);
  for (let i = 0; i < 16; i++) dst[off + 32 + i] = _mArm[i];

  mSetRotPivot(_mSword, 0, p[7], R_HAND[0], R_HAND[1], R_HAND[2]);
  mMul(_mSword, _mArm, _mSword);
  for (let i = 0; i < 16; i++) dst[off + 48 + i] = _mSword[i];
}

function xformPoint(m, v) {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
  ];
}

/**
 * World-space katana pose at timeline t (seconds, 0..1.2) for animMode
 * ('idle' | 'slash' | 'spin' | 'dive'). Allocates; use for CPU-side VFX arc alignment.
 * Returns { base, mid, tip, hand, dir, pose:number[8] } (all world-space [x,y,z]).
 */
export function getDummyBladePose(t, animMode) {
  const mats = new Float32Array(64);
  computePartMatrices(mats, 0, t, animMode);
  const m3 = mats.subarray(48, 64);
  const tipLocal = vecAdd(vecAdd(TSUBA_END, vecScale(GRIP_DIR, BLADE_LEN)), vecScale(BLADE_UP, 0.038));
  const base = xformPoint(m3, TSUBA_END);
  const tip = xformPoint(m3, tipLocal);
  const mid = [(base[0] + tip[0]) * 0.5, (base[1] + tip[1]) * 0.5, (base[2] + tip[2]) * 0.5];
  const hand = xformPoint(m3, R_HAND);
  return { base, mid, tip, hand, dir: vecNorm(vecSub(tip, base)), pose: Array.from(_pose) };
}

export const STAGE_ANIM_DURATION = ANIM_DURATION;
export const STAGE_ENV_MODES = { studio: 0, daylight: 1, night: 2 };

function parseEnvMode(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.min(Math.max(Math.round(v), 0), 2);
  if (typeof v === 'string') {
    const k = v.toLowerCase();
    if (k === 'daylight' || k === 'day') return 1;
    if (k === 'night') return 2;
  }
  return 0;
}

// -----------------------------------------------------------------------------
// Renderer Factory
// -----------------------------------------------------------------------------
export function createStageRenderer(device, hdrFormat, depthFormat, sampleCount = 1) {
  const colorFmt = hdrFormat || 'rgba16float';
  const depthFmt = depthFormat || 'depth24plus';
  const msaaCount = Math.max(1, sampleCount | 0);

  const stageBGL = device.createBindGroupLayout({
    label: 'stage_bgl',
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'uniform' },
      },
    ],
  });

  const stageLayout = device.createPipelineLayout({
    label: 'stage_pl',
    bindGroupLayouts: [stageBGL],
  });

  const shaderMod = device.createShaderModule({
    label: 'stage_wgsl',
    code: STAGE_WGSL,
  });

  const gridPipeline = device.createRenderPipeline({
    label: 'stage_grid_pipe',
    layout: stageLayout,
    vertex: {
      module: shaderMod,
      entryPoint: 'vsGrid',
    },
    fragment: {
      module: shaderMod,
      entryPoint: 'fsGrid',
      targets: [{
        format: colorFmt,
        blend: {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        },
      }],
    },
    primitive: {
      topology: 'triangle-list',
      cullMode: 'none',
    },
    multisample: { count: msaaCount },
    depthStencil: {
      format: depthFmt,
      depthWriteEnabled: false,
      depthCompare: 'less',
    },
  });

  const dummyPipeline = device.createRenderPipeline({
    label: 'stage_dummy_pipe',
    layout: stageLayout,
    vertex: {
      module: shaderMod,
      entryPoint: 'vsDummy',
      buffers: [{
        arrayStride: DUMMY_STRIDE,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x2' },
        ],
      }],
    },
    fragment: {
      module: shaderMod,
      entryPoint: 'fsDummy',
      targets: [{ format: colorFmt }],
    },
    primitive: {
      topology: 'triangle-list',
      cullMode: 'back',
    },
    multisample: { count: msaaCount },
    depthStencil: {
      format: depthFmt,
      depthWriteEnabled: true,
      depthCompare: 'less',
    },
  });

  const dummyVerts = buildHeroMannequinData();
  const dummyVertCount = dummyVerts.length / 8;
  const dummyVB = device.createBuffer({
    label: 'stage_dummy_vb',
    size: dummyVerts.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(dummyVB, 0, dummyVerts);

  const uStage = device.createBuffer({
    label: 'stage_uniform',
    size: STAGE_UNI_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const dStage = new Float32Array(STAGE_UNI_FLOATS);

  const stageBG = device.createBindGroup({
    label: 'stage_bg',
    layout: stageBGL,
    entries: [
      { binding: 0, resource: { buffer: uStage } },
    ],
  });

  const fin = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

  /**
   * draw(passEncoder, viewProj, camPos, opts)
   * opts: {
   *   showGrid, showDummy, lightBg,
   *   envMode: 0|1|2 | 'studio'|'daylight'|'night',
   *   animMode: 'idle'|'slash'|'spin'|'dive',  t (or time): seconds 0..1.2,
   *   vfxLight: { pos:[x,y,z], color:[r,g,b], intensity, radius },
   *   decal: { color:[r,g,b], intensity, radius, progress 0..1, pos?:[x,z] },
   * }
   */
  function draw(passEncoder, viewProj, camPos, opts) {
    const showGrid = opts && opts.showGrid !== undefined ? Boolean(opts.showGrid) : true;
    const showDummy = opts && opts.showDummy !== undefined ? Boolean(opts.showDummy) : true;
    if (!showGrid && !showDummy) return;
    if (!passEncoder || !viewProj) return;

    const lightBg = opts && opts.lightBg ? 1.0 : 0.0;

    for (let i = 0; i < 16; i++) {
      dStage[i] = Number.isFinite(viewProj[i]) ? viewProj[i] : 0;
    }

    if (camPos) {
      if (typeof camPos.x === 'number') {
        dStage[16] = camPos.x;
        dStage[17] = camPos.y;
        dStage[18] = camPos.z;
      } else {
        dStage[16] = Number.isFinite(camPos[0]) ? camPos[0] : 0;
        dStage[17] = Number.isFinite(camPos[1]) ? camPos[1] : 1.5;
        dStage[18] = Number.isFinite(camPos[2]) ? camPos[2] : 4.5;
      }
    } else {
      dStage[16] = 0; dStage[17] = 1.5; dStage[18] = 4.5;
    }
    dStage[19] = 0;

    dStage[20] = lightBg;
    dStage[21] = GRID_Y;
    dStage[22] = 14.0;
    dStage[23] = showDummy ? 1.0 : 0.0;

    // env
    dStage[24] = opts ? parseEnvMode(opts.envMode) : 0;
    dStage[25] = 0; dStage[26] = 0; dStage[27] = 0;

    // VFX point light
    const vl = opts && opts.vfxLight;
    if (vl && vl.pos) {
      const c = vl.color || [1, 1, 1];
      dStage[28] = fin(vl.pos[0], 0); dStage[29] = fin(vl.pos[1], 0); dStage[30] = fin(vl.pos[2], 0);
      dStage[31] = Math.max(fin(vl.radius, 3.0), 0.25);
      dStage[32] = fin(c[0], 1); dStage[33] = fin(c[1], 1); dStage[34] = fin(c[2], 1);
      dStage[35] = Math.max(fin(vl.intensity, 0), 0);
    } else {
      dStage[28] = 0; dStage[29] = 0; dStage[30] = 0; dStage[31] = 1;
      dStage[32] = 0; dStage[33] = 0; dStage[34] = 0; dStage[35] = 0;
    }

    // Ground impact decal
    const dc = opts && opts.decal;
    if (dc) {
      const c = dc.color || [1, 0.5, 0.2];
      dStage[36] = fin(c[0], 1); dStage[37] = fin(c[1], 0.5); dStage[38] = fin(c[2], 0.2);
      dStage[39] = Math.max(fin(dc.intensity, 0), 0);
      dStage[40] = Math.max(fin(dc.radius, 1.5), 0.05);
      dStage[41] = Math.min(Math.max(fin(dc.progress, 0), 0), 1);
      dStage[42] = dc.pos ? fin(dc.pos[0], 0) : 0;
      dStage[43] = dc.pos ? fin(dc.pos[1], 0) : 0;
    } else {
      dStage[36] = 0; dStage[37] = 0; dStage[38] = 0; dStage[39] = 0;
      dStage[40] = 1; dStage[41] = 0; dStage[42] = 0; dStage[43] = 0;
    }

    // Hero animation
    const tAnim = opts ? fin(opts.t !== undefined ? opts.t : opts.time, 0) : 0;
    computePartMatrices(dStage, 44, tAnim, opts ? opts.animMode : 'idle');

    device.queue.writeBuffer(uStage, 0, dStage);

    passEncoder.setBindGroup(0, stageBG);

    if (showDummy) {
      passEncoder.setPipeline(dummyPipeline);
      passEncoder.setVertexBuffer(0, dummyVB);
      passEncoder.draw(dummyVertCount, 1, 0, 0);
    }

    if (showGrid) {
      passEncoder.setPipeline(gridPipeline);
      passEncoder.draw(6, 1, 0, 0);
    }
  }

  function destroy() {
    dummyVB.destroy();
    uStage.destroy();
  }

  return { draw, destroy, getDummyBladePose };
}
