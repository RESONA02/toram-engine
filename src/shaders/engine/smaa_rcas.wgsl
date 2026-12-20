// --- engine/smaa_rcas.wgsl ---
// Zero-LUT analytical SMAA 1x + AMD FSR 1.0 RCAS in perceptual LDR [0, 1] space.
struct SmaaUniforms {
  invSize : vec4<f32>, // xy = 1.0 / (w, h), z = edgeThreshold, w = rcasStrength
  extra   : vec4<f32>, // x = vignetteStrength, y = localContrastAdapt, z = maxSearchSteps, w = 0.0
};

struct SmaaOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@group(0) @binding(0) var<uniform> uSmaa : SmaaUniforms;
@group(0) @binding(1) var sampLin : sampler;
@group(0) @binding(2) var ldrTex : texture_2d<f32>;
@group(0) @binding(3) var edgeTex : texture_2d<f32>;

fn smaaLuma(c : vec3<f32>) -> f32 {
  return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

@vertex
fn vsFullScreen(@builtin(vertex_index) vid : u32) -> SmaaOut {
  var out : SmaaOut;
  let x = f32((vid & 1u) << 2u) - 1.0;
  let y = f32((vid & 2u) << 1u) - 1.0;
  out.clipPos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

@fragment
fn fsSmaaEdge(in : SmaaOut) -> @location(0) vec4<f32> {
  let d = uSmaa.invSize.xy;
  let thr = uSmaa.invSize.z;
  let adapt = uSmaa.extra.y;

  let lC  = smaaLuma(textureSampleLevel(ldrTex, sampLin, in.uv, 0.0).rgb);
  let lL  = smaaLuma(textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>(-d.x, 0.0), 0.0).rgb);
  let lT  = smaaLuma(textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>(0.0, -d.y), 0.0).rgb);
  let lR  = smaaLuma(textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>( d.x, 0.0), 0.0).rgb);
  let lB  = smaaLuma(textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>(0.0,  d.y), 0.0).rgb);
  let lL2 = smaaLuma(textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>(-2.0 * d.x, 0.0), 0.0).rgb);
  let lT2 = smaaLuma(textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>(0.0, -2.0 * d.y), 0.0).rgb);

  let dL = abs(lC - lL);
  let dT = abs(lC - lT);
  let dR = abs(lC - lR);
  let dB = abs(lC - lB);
  let dL2 = abs(lL - lL2);
  let dT2 = abs(lT - lT2);

  let maxDelta = max(max(dL, dT), max(dR, dB));
  let finalDelta = max(maxDelta, max(dL2, dT2));

  let eH = select(0.0, 1.0, (dL >= thr) && (dL * adapt >= finalDelta));
  let eV = select(0.0, 1.0, (dT >= thr) && (dT * adapt >= finalDelta));

  return vec4<f32>(eH, eV, 0.0, 1.0);
}

fn evalSmaaBlend(uv : vec2<f32>, d : vec2<f32>, maxSteps : i32) -> vec3<f32> {
  let e = textureSampleLevel(edgeTex, sampLin, uv, 0.0).rg;
  let c0 = textureSampleLevel(ldrTex, sampLin, uv, 0.0).rgb;

  let eRight = textureSampleLevel(edgeTex, sampLin, uv + vec2<f32>(d.x, 0.0), 0.0).g;
  let eBottom = textureSampleLevel(edgeTex, sampLin, uv + vec2<f32>(0.0, d.y), 0.0).r;

  var blend = c0;
  var weight = 0.0;

  // Vertical edge (detected on left border -> blend horizontally along X)
  if (e.x > 0.5) {
    var lenPos = 0.0;
    var lenNeg = 0.0;
    var foundPos = false;
    var foundNeg = false;
    for (var s : i32 = 1; s <= 10; s = s + 1) {
      if (s > maxSteps) { break; }
      let fs = f32(s);
      if (!foundPos) {
        let ep = textureSampleLevel(edgeTex, sampLin, uv + vec2<f32>(0.0, fs * d.y), 0.0).r;
        if (ep > 0.5) { lenPos = fs; } else { foundPos = true; }
      }
      if (!foundNeg) {
        let en = textureSampleLevel(edgeTex, sampLin, uv + vec2<f32>(0.0, -fs * d.y), 0.0).r;
        if (en > 0.5) { lenNeg = fs; } else { foundNeg = true; }
      }
      if (foundPos && foundNeg) { break; }
    }
    let total = max(lenPos + lenNeg + 1.0, 1.0);
    // Preserve crisp cel-shade corners when perpendicular edges meet
    let cornerGuard = select(1.0, 0.25, (e.y > 0.5) || (eBottom > 0.5));
    let wH = clamp((0.5 - min(lenPos, lenNeg) / total) * cornerGuard, 0.0, 0.45);
    let side = textureSampleLevel(ldrTex, sampLin, uv + vec2<f32>(-d.x * 0.5, 0.0), 0.0).rgb;
    if (wH > weight) {
      blend = mix(c0, side, wH);
      weight = wH;
    }
  }

  // Horizontal edge (detected on top border -> blend vertically along Y)
  if (e.y > 0.5) {
    var lenPos = 0.0;
    var lenNeg = 0.0;
    var foundPos = false;
    var foundNeg = false;
    for (var s : i32 = 1; s <= 10; s = s + 1) {
      if (s > maxSteps) { break; }
      let fs = f32(s);
      if (!foundPos) {
        let ep = textureSampleLevel(edgeTex, sampLin, uv + vec2<f32>(fs * d.x, 0.0), 0.0).g;
        if (ep > 0.5) { lenPos = fs; } else { foundPos = true; }
      }
      if (!foundNeg) {
        let en = textureSampleLevel(edgeTex, sampLin, uv + vec2<f32>(-fs * d.x, 0.0), 0.0).g;
        if (en > 0.5) { lenNeg = fs; } else { foundNeg = true; }
      }
      if (foundPos && foundNeg) { break; }
    }
    let total = max(lenPos + lenNeg + 1.0, 1.0);
    let cornerGuard = select(1.0, 0.25, (e.x > 0.5) || (eRight > 0.5));
    let wV = clamp((0.5 - min(lenPos, lenNeg) / total) * cornerGuard, 0.0, 0.45);
    let side = textureSampleLevel(ldrTex, sampLin, uv + vec2<f32>(0.0, -d.y * 0.5), 0.0).rgb;
    if (wV > weight) {
      blend = mix(c0, side, wV);
      weight = wV;
    }
  }

  return blend;
}

@fragment
fn fsSmaaBlendRcas(in : SmaaOut) -> @location(0) vec4<f32> {
  let d = uSmaa.invSize.xy;
  let maxSteps = i32(clamp(uSmaa.extra.z, 2.0, 10.0));
  var col = evalSmaaBlend(in.uv, d, maxSteps);

  // AMD FSR 1.0 RCAS sharpening with anti-ringing neighborhood clamp
  let sharpAmt = clamp(uSmaa.invSize.w, 0.0, 1.0);
  if (sharpAmt > 0.001) {
    let nCol = textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>(0.0, -d.y), 0.0).rgb;
    let sCol = textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>(0.0,  d.y), 0.0).rgb;
    let eCol = textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>( d.x, 0.0), 0.0).rgb;
    let wCol = textureSampleLevel(ldrTex, sampLin, in.uv + vec2<f32>(-d.x, 0.0), 0.0).rgb;

    let cL = smaaLuma(col);
    let nL = smaaLuma(nCol);
    let sL = smaaLuma(sCol);
    let eL = smaaLuma(eCol);
    let wL = smaaLuma(wCol);

    let mn4 = min(min(nL, sL), min(eL, wL));
    let mx4 = max(max(nL, sL), max(eL, wL));

    let hitMin = max(min(mn4, cL), 0.0) / max(4.0 * mx4, 1e-4);
    let hitMax = max(1.0 - max(mx4, cL), 0.0) / min(4.0 * mn4 - 4.0, -1e-4);
    let lobe = max(-hitMin, hitMax);
    let peak = -0.1875 * sharpAmt;
    let rcasW = clamp(lobe, peak, 0.0);

    let sharp = (col + (nCol + sCol + eCol + wCol) * rcasW) / (1.0 + 4.0 * rcasW);
    let min4 = min(min(nCol, sCol), min(eCol, wCol));
    let max4 = max(max(nCol, sCol), max(eCol, wCol));
    col = clamp(sharp, min(min4, col), max(max4, col));
  }

  // Subtle radial edge vignette (moved after SMAA edge detection)
  let vig = 1.0 - smoothstep(0.55, 1.35, length((in.uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.45, 1.0))) * uSmaa.extra.x;
  col = col * vig;

  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
