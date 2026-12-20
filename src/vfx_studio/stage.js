// 3D Studio Reference Stage — Procedural Anti-Aliased Floor Grid + 1.7m Hero Mannequin & Katana
// Pure WebGPU ES module — explicit bind group layouts only, zero per-frame allocations.

const FLOOR_Y = -0.60;
const STAGE_UNI_BYTES = 96; // viewProj (64) + camPos (16) + flags (16)
const DUMMY_STRIDE = 28;    // pos.xyz (12) + normal.xyz (12) + matId (4)

const STAGE_WGSL = /* wgsl */ `
struct StageUni {
  viewProj : mat4x4<f32>,
  camPos   : vec4<f32>, // xyz = camera world pos, w = unused
  flags    : vec4<f32>, // x = lightBg (0..1), y = floorY (-0.60), z = gridRadius, w = showDummy (0..1)
};

@group(0) @binding(0) var<uniform> uStage : StageUni;

// -----------------------------------------------------------------------------
// Procedural Anti-Aliased Studio Floor Grid (y = -0.60)
// -----------------------------------------------------------------------------
struct GridOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos : vec3<f32>,
};

@vertex
fn vsGrid(@builtin(vertex_index) vid : u32) -> GridOut {
  // Two triangles covering [-gridExtent, +gridExtent] on XZ plane at floorY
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
  let line = min(grid.x, grid.y);
  return 1.0 - clamp((line - thicknessPx * 0.5) / 1.15, 0.0, 1.0);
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

  // Radial fade & subtle grazing-angle attenuation to keep horizon calm
  let radialFade = 1.0 - smoothstep(maxR * 0.28, maxR * 0.96, dist);
  let toCam = uStage.camPos.xyz - in.worldPos;
  let viewDist = max(length(toCam), 1e-4);
  let elev = abs(toCam.y) / viewDist;
  let angleFade = smoothstep(0.02, 0.22, elev);

  let minorMask = gridLine(xz, 0.5, 0.65);
  let majorMask = gridLine(xz, 1.0, 0.95);
  let xAxisMask = axisLine(xz.y, 1.35); // X axis (z = 0)
  let zAxisMask = axisLine(xz.x, 1.35); // Z axis (x = 0)

  // Matte neutral palette (linear space, strictly below bloom threshold)
  let minorCol = mix(vec3<f32>(0.18, 0.18, 0.20), vec3<f32>(0.42, 0.40, 0.37), lightBg);
  let majorCol = mix(vec3<f32>(0.29, 0.29, 0.32), vec3<f32>(0.25, 0.24, 0.22), lightBg);
  // Subtle muted matte axis hairlines (warm copper-rust X, slate blue Z — zero neon)
  let xAxisCol = mix(vec3<f32>(0.54, 0.29, 0.22), vec3<f32>(0.56, 0.24, 0.18), lightBg);
  let zAxisCol = mix(vec3<f32>(0.24, 0.38, 0.52), vec3<f32>(0.20, 0.32, 0.46), lightBg);

  let baseAlpha = minorMask * 0.14 + majorMask * 0.26;
  var col = mix(minorCol, majorCol, majorMask);
  var alpha = baseAlpha;

  // Blend axis hairlines over grid
  let xA = xAxisMask * 0.52;
  if (xA > 0.001) {
    col = mix(col, xAxisCol, xAxisMask * 0.92);
    alpha = max(alpha, xA);
  }
  let zA = zAxisMask * 0.52;
  if (zA > 0.001) {
    col = mix(col, zAxisCol, zAxisMask * 0.92);
    alpha = max(alpha, zA);
  }

  // Soft circular studio reference shadow beneath the hero silhouette
  if (showDummy > 0.5) {
    let shDist = length((xz - vec2<f32>(0.0, 0.02)) * vec2<f32>(1.05, 0.95));
    let shadowMask = (1.0 - smoothstep(0.14, 0.62, shDist)) * mix(0.42, 0.18, lightBg);
    let shadowCol = mix(vec3<f32>(0.01, 0.01, 0.012), vec3<f32>(0.08, 0.075, 0.07), lightBg);
    if (shadowMask > 0.001) {
      let invOut = 1.0 - alpha;
      let combA = shadowMask + alpha * (1.0 - shadowMask);
      col = (shadowCol * shadowMask + col * alpha * (1.0 - shadowMask)) / max(combA, 1e-4);
      alpha = max(combA, alpha * (1.0 - invOut * 0.0));
    }
  }

  let finalAlpha = clamp(alpha * radialFade * angleFade, 0.0, 0.88);
  if (finalAlpha < 0.002) {
    discard;
  }
  return vec4<f32>(col, finalAlpha);
}

// -----------------------------------------------------------------------------
// Stylized 1.7m Low-Poly Hero Mannequin + Katana Sword
// -----------------------------------------------------------------------------
struct DummyIn {
  @location(0) pos    : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) matId  : f32,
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
  out.clipPos = uStage.viewProj * vec4<f32>(in.pos, 1.0);
  out.worldPos = in.pos;
  out.worldNrm = in.normal;
  out.matId = in.matId;
  return out;
}

@fragment
fn fsDummy(in : DummyOut) -> @location(0) vec4<f32> {
  let N = normalize(in.worldNrm);
  let V = normalize(uStage.camPos.xyz - in.worldPos);
  let lightBg = clamp(uStage.flags.x, 0.0, 1.0);

  // Neutral matte 3-point studio lighting (zero neon)
  let Lkey  = normalize(vec3<f32>(0.55, 0.78, 0.58));
  let Lfill = normalize(vec3<f32>(-0.72, 0.25, -0.35));
  let ndlKey  = max(dot(N, Lkey), 0.0);
  let ndlFill = max(dot(N, Lfill), 0.0);
  let hemi = 0.5 + 0.5 * N.y;

  // Material IDs: 0 = body, 1 = joint/hilt, 2 = steel blade, 3 = matte copper tsuba
  let m = in.matId;
  var baseCol = mix(vec3<f32>(0.095, 0.098, 0.112), vec3<f32>(0.185, 0.182, 0.175), lightBg);
  var specAmt = 0.08;
  var specPow = 18.0;

  if (m > 0.5 && m < 1.5) {
    // Dark joints / boots / katana tsuka wrap
    baseCol = mix(vec3<f32>(0.048, 0.050, 0.058), vec3<f32>(0.095, 0.092, 0.090), lightBg);
    specAmt = 0.04;
    specPow = 14.0;
  } else if (m >= 1.5 && m < 2.5) {
    // Satin katana blade
    baseCol = mix(vec3<f32>(0.36, 0.38, 0.42), vec3<f32>(0.28, 0.29, 0.31), lightBg);
    specAmt = 0.38;
    specPow = 48.0;
  } else if (m >= 2.5) {
    // Muted matte copper tsuba guard
    baseCol = mix(vec3<f32>(0.42, 0.24, 0.13), vec3<f32>(0.38, 0.21, 0.11), lightBg);
    specAmt = 0.22;
    specPow = 28.0;
  }

  // Blinn-Phong subtle satin specular
  let H = normalize(Lkey + V);
  let spec = pow(max(dot(N, H), 0.0), specPow) * specAmt;

  // Subtle silhouette rim so hero reads clearly against dark studio & VFX
  let fresnel = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 3.2);
  let rimCol = mix(vec3<f32>(0.26, 0.29, 0.34), vec3<f32>(0.45, 0.43, 0.39), lightBg);
  let rimAmt = fresnel * mix(0.45, 0.18, lightBg);

  // Subtle height AO near feet
  let footAO = smoothstep(uStage.flags.y - 0.05, uStage.flags.y + 0.52, in.worldPos.y);
  let ao = mix(0.55, 1.0, footAO);

  let lighting = (0.30 + 0.22 * hemi) + ndlKey * 0.78 + ndlFill * 0.28;
  var col = baseCol * lighting * ao + vec3<f32>(spec * 0.85) + rimCol * rimAmt;

  // Clamp strictly under bloom threshold (0.9) so reference dummy never blooms
  col = clamp(col, vec3<f32>(0.0), vec3<f32>(0.78));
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

function buildHeroMannequinData() {
  const verts = [];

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
      p0[0], p0[1], p0[2], nn[0], nn[1], nn[2], matId,
      p1[0], p1[1], p1[2], nn[0], nn[1], nn[2], matId,
      p2[0], p2[1], p2[2], nn[0], nn[1], nn[2], matId
    );
  }

  function pushQuad(a, b, c, d, matId, center) {
    pushTri(a, b, c, matId, center);
    pushTri(a, c, d, matId, center);
  }

  // Tapered prism connecting pA (width wxA, depth wzA) to pB (width wxB, depth wzB)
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

    pushQuad(a0, a1, a2, a3, matId, center); // bottom cap
    pushQuad(b0, b1, b2, b3, matId, center); // top cap
    pushQuad(a0, a1, b1, b0, matId, center);
    pushQuad(a1, a2, b2, b1, matId, center);
    pushQuad(a2, a3, b3, b2, matId, center);
    pushQuad(a3, a0, b0, b3, matId, center);
  }

  // Axis-aligned box centered at (cx, cy, cz)
  function addBox(cx, cy, cz, hx, hy, hz, matId) {
    addLimbSegment(
      [cx, cy - hy, cz],
      [cx, cy + hy, cz],
      hx, hz, hx, hz,
      matId,
      [0, 0, 1]
    );
  }

  // Low-poly 8-sided beveled head/joint block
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

  // --- Feet resting cleanly on FLOOR_Y = -0.60 ---
  const footY0 = FLOOR_Y;
  const ankleY = FLOOR_Y + 0.085;
  // Right foot (-X, slightly back)
  addLimbSegment([-0.145, footY0, -0.055], [-0.145, ankleY, -0.075], 0.052, 0.115, 0.044, 0.068, 1.0);
  // Left foot (+X, slightly forward)
  addLimbSegment([ 0.145, footY0,  0.095], [ 0.145, ankleY,  0.065], 0.052, 0.115, 0.044, 0.068, 1.0);

  // --- Legs (total hip around +0.26, knee around -0.14) ---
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

  // --- Pelvis & Torso (athletic V-taper) ---
  addLimbSegment([0, 0.19, 0.00], [0, 0.36, 0.00], 0.150, 0.095, 0.125, 0.088, 1.0); // pelvis/belt
  addLimbSegment([0, 0.36, 0.00], [0, 0.56, 0.01], 0.125, 0.086, 0.175, 0.106, 0.0); // lower torso
  addLimbSegment([0, 0.56, 0.01], [0, 0.76, 0.00], 0.175, 0.106, 0.215, 0.112, 0.0); // chest/shoulders

  // --- Neck & Head (top of head at y = +1.10 -> 1.70m exact height!) ---
  addLimbSegment([0, 0.75, 0.00], [0, 0.86, 0.01], 0.054, 0.054, 0.048, 0.048, 1.0);
  // Head center at 0.98, ry = 0.12 -> top at +1.10
  addOctaBlock([0, 0.98, 0.025], 0.098, 0.120, 0.112, 0.0);
  // Subtle visor/brow bar to read facing direction (+Z) immediately
  addBox(0, 0.995, 0.118, 0.072, 0.018, 0.018, 1.0);

  // --- Left Arm (poised guard) ---
  const lShoulder = [ 0.235, 0.71,  0.00];
  const lElbow    = [ 0.305, 0.45,  0.07];
  const lHand     = [ 0.235, 0.31,  0.24];
  addOctaBlock(lShoulder, 0.068, 0.062, 0.066, 1.0);
  addLimbSegment(lShoulder, lElbow, 0.055, 0.056, 0.046, 0.048, 0.0);
  addOctaBlock(lElbow, 0.044, 0.042, 0.044, 1.0);
  addLimbSegment(lElbow, lHand, 0.046, 0.046, 0.036, 0.036, 0.0);
  addOctaBlock(lHand, 0.040, 0.038, 0.044, 1.0);

  // --- Right Arm (sword arm) ---
  const rShoulder = [-0.235, 0.71,  0.00];
  const rElbow    = [-0.315, 0.47,  0.10];
  const rHand     = [-0.210, 0.36,  0.30];
  addOctaBlock(rShoulder, 0.068, 0.062, 0.066, 1.0);
  addLimbSegment(rShoulder, rElbow, 0.055, 0.056, 0.046, 0.048, 0.0);
  addOctaBlock(rElbow, 0.044, 0.042, 0.044, 1.0);
  addLimbSegment(rElbow, rHand, 0.046, 0.046, 0.036, 0.036, 0.0);
  addOctaBlock(rHand, 0.040, 0.038, 0.044, 1.0);

  // --- Stylized Katana Sword held in Right Hand ---
  // Oriented forward-right and angled slightly upward for clean action silhouette
  const gripDir = vecNorm([0.46, 0.34, 0.82]);
  const bladeUp = vecNorm(vecCross(vecCross(gripDir, [0, 1, 0]), gripDir)); // perpendicular curve axis
  const hiltStart = vecAdd(rHand, vecScale(gripDir, -0.18));
  const hiltEnd   = vecAdd(rHand, vecScale(gripDir,  0.08));
  const tsubaEnd  = vecAdd(rHand, vecScale(gripDir,  0.102));

  // Tsuka (wrapped hilt)
  addLimbSegment(hiltStart, hiltEnd, 0.015, 0.022, 0.016, 0.024, 1.0, bladeUp);
  // Tsuba (matte copper guard disc/box)
  addLimbSegment(hiltEnd, tsubaEnd, 0.046, 0.054, 0.046, 0.054, 3.0, bladeUp);

  // Curved steel blade (5 segments + tapered kissaki tip, ~0.82m long)
  const bladeSegs = 6;
  const bladeLen = 0.82;
  const pts = [];
  for (let i = 0; i <= bladeSegs; i++) {
    const t = i / bladeSegs;
    const dist = t * bladeLen;
    // Gentle sori curve backward along bladeUp
    const curve = t * t * 0.038;
    pts.push(vecAdd(tsubaEnd, vecAdd(vecScale(gripDir, dist), vecScale(bladeUp, curve))));
  }
  for (let i = 0; i < bladeSegs; i++) {
    const t0 = i / bladeSegs;
    const t1 = (i + 1) / bladeSegs;
    const isTip = i === bladeSegs - 1;
    const thick0 = 0.0065 * (1.0 - t0 * 0.35);
    const width0 = 0.024 * (1.0 - t0 * 0.22);
    const thick1 = isTip ? 0.0015 : 0.0065 * (1.0 - t1 * 0.35);
    const width1 = isTip ? 0.003 : 0.024 * (1.0 - t1 * 0.22);
    addLimbSegment(pts[i], pts[i + 1], thick0, width0, thick1, width1, 2.0, bladeUp);
  }

  return new Float32Array(verts);
}

// -----------------------------------------------------------------------------
// Renderer Factory
// -----------------------------------------------------------------------------
export function createStageRenderer(device, hdrFormat, depthFormat) {
  const colorFmt = hdrFormat || 'rgba16float';
  const depthFmt = depthFormat || 'depth24plus';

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
          { shaderLocation: 2, offset: 24, format: 'float32' },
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
    depthStencil: {
      format: depthFmt,
      depthWriteEnabled: true,
      depthCompare: 'less',
    },
  });

  // Upload hero mannequin vertex buffer once
  const dummyVerts = buildHeroMannequinData();
  const dummyVertCount = dummyVerts.length / 7;
  const dummyVB = device.createBuffer({
    label: 'stage_dummy_vb',
    size: dummyVerts.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(dummyVB, 0, dummyVerts);

  // Pre-allocated uniform buffer + CPU scratch Float32Array (zero per-frame allocs)
  const uStage = device.createBuffer({
    label: 'stage_uniform',
    size: STAGE_UNI_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const dStage = new Float32Array(24);

  const stageBG = device.createBindGroup({
    label: 'stage_bg',
    layout: stageBGL,
    entries: [
      { binding: 0, resource: { buffer: uStage } },
    ],
  });

  function draw(passEncoder, viewProj, camPos, opts) {
    const showGrid = opts && opts.showGrid !== undefined ? Boolean(opts.showGrid) : true;
    const showDummy = opts && opts.showDummy !== undefined ? Boolean(opts.showDummy) : true;
    if (!showGrid && !showDummy) return;
    if (!passEncoder || !viewProj) return;

    const lightBg = opts && opts.lightBg ? 1.0 : 0.0;

    // Copy 4x4 viewProj matrix (16 floats)
    for (let i = 0; i < 16; i++) {
      dStage[i] = Number.isFinite(viewProj[i]) ? viewProj[i] : 0;
    }

    // camPos (accepts array, Float32Array, or {x,y,z})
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

    // flags: lightBg, floorY, gridRadius, showDummy
    dStage[20] = lightBg;
    dStage[21] = FLOOR_Y;
    dStage[22] = 14.0;
    dStage[23] = showDummy ? 1.0 : 0.0;

    device.queue.writeBuffer(uStage, 0, dStage);

    passEncoder.setBindGroup(0, stageBG);

    // Draw opaque depth-written mannequin first, then transparent anti-aliased floor grid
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

  return { draw, destroy };
}
