// --- engine/hdr_postprocess.wgsl ---
// ================= ENGINE: HDR POST-PROCESS (SOFT KAWASE BLOOM + ANIME FILMIC) =================
// Standalone WGSL module (does not include engine/uniforms.wgsl).

struct PostUniforms {
  params0 : vec4<f32>,   // x = enabled (1.0 = HDR bloom+ACES, 0.0 = passthrough), y = bloomStrength, z = bloomThreshold, w = vignetteStrength
  texelSize : vec4<f32>, // xy = 1.0 / srcSize, z = blurOffset, w = exposure
  params1 : vec4<f32>,   // x = rcasStrength (0.0 = off), y = invRenderW, z = invRenderH, w = 0.0
  impact0 : vec4<f32>,   // x = impactAmount (0..1), y = impactTier (0/2/3), z = chromaticKick, w = impactTimeSec
};

struct PostOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@group(0) @binding(0) var<uniform> uPost : PostUniforms;
@group(0) @binding(1) var sampLin : sampler;
@group(0) @binding(2) var srcTex : texture_2d<f32>;
@group(0) @binding(3) var bloomTex : texture_2d<f32>;

fn evalToneMapPre(hdrIn : vec3<f32>, bloomAdd : vec3<f32>, exposure : f32) -> vec3<f32> {
  let col = max(hdrIn + bloomAdd, vec3<f32>(0.0)) * exposure;

  // Gentle Anime Filmic Tone Mapping: 65% ACES filmic + 35% soft-shoulder Reinhard/linear
  let aces = clamp(
    (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14),
    vec3<f32>(0.0),
    vec3<f32>(1.0)
  );
  let soft = col / (vec3<f32>(1.0) + max(col - vec3<f32>(0.55), vec3<f32>(0.0)) * 0.85);
  let mapped = mix(soft, aces, 0.65);

  // Preserve gentle saturation so anime greens and skin tones stay vibrant
  let luma = dot(mapped, vec3<f32>(0.2126, 0.7152, 0.0722));
  return mix(vec3<f32>(luma), mapped, 1.06);
}

@vertex
fn vsFullScreen(@builtin(vertex_index) vid : u32) -> PostOut {
  var out : PostOut;
  let x = f32((vid & 1u) << 2u) - 1.0;
  let y = f32((vid & 2u) << 1u) - 1.0;
  out.clipPos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

@fragment
fn fsBloomExtract(in : PostOut) -> @location(0) vec4<f32> {
  let d = uPost.texelSize.xy * 0.5;
  let c0 = textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x, -d.y)).rgb;
  let c1 = textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x, -d.y)).rgb;
  let c2 = textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x,  d.y)).rgb;
  let c3 = textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x,  d.y)).rgb;
  let c = clamp((c0 + c1 + c2 + c3) * 0.25, vec3<f32>(0.0), vec3<f32>(12.0));

  let luma = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
  let thresh = uPost.params0.z;
  let weight = smoothstep(thresh - 0.15, thresh + 0.35, luma);
  return vec4<f32>(c * weight, 1.0);
}

@fragment
fn fsKawaseBlur(in : PostOut) -> @location(0) vec4<f32> {
  let d = uPost.texelSize.xy * (uPost.texelSize.z + 0.5);
  let c0 = textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x, -d.y)).rgb;
  let c1 = textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x, -d.y)).rgb;
  let c2 = textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x,  d.y)).rgb;
  let c3 = textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x,  d.y)).rgb;
  let avg = (c0 + c1 + c2 + c3) * 0.25;
  return vec4<f32>(max(avg, vec3<f32>(0.0)), 1.0);
}

@fragment
fn fsComposite(in : PostOut) -> @location(0) vec4<f32> {
  var hdr = textureSample(srcTex, sampLin, in.uv).rgb;

  if (uPost.params0.x < 0.5) {
    return vec4<f32>(clamp(hdr, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
  }

  let impactAmt = clamp(uPost.impact0.x, 0.0, 1.0);
  let impactTier = uPost.impact0.y;
  let centeredUv = in.uv - vec2<f32>(0.5, 0.5);
  let radialLen = length(centeredUv);
  let dirSafe = centeredUv / max(radialLen, 1e-5);

  // Uniform branch: Monsoon radial chromatic kick on active impact frames (zero cost when idle)
  if (uPost.impact0.x > 0.001) {
    let kick = uPost.impact0.z * impactAmt;
    let chromaOffset = dirSafe * kick * smoothstep(0.05, 0.75, radialLen);
    let hdrR = textureSample(srcTex, sampLin, clamp(in.uv + chromaOffset, vec2<f32>(0.0), vec2<f32>(1.0))).r;
    let hdrB = textureSample(srcTex, sampLin, clamp(in.uv - chromaOffset, vec2<f32>(0.0), vec2<f32>(1.0))).b;
    hdr = vec3<f32>(hdrR, hdr.g, hdrB);
  }

  // Defer bloom fetch past passthrough uniform branch; hoist bloomAdd & exposure out of 5x RCAS tone-map calls
  let bloom = textureSample(bloomTex, sampLin, in.uv).rgb;
  let bloomAdd = bloom * uPost.params0.y;
  let exposure = uPost.texelSize.w;

  var col = evalToneMapPre(hdr, bloomAdd, exposure);

  // Single-pass AMD FSR 1.0 RCAS sharpening in tone-mapped space (uniform branch for textureSample)
  if (uPost.params1.x > 0.001) {
    let step = uPost.params1.yz;
    let nHdr = textureSample(srcTex, sampLin, in.uv + vec2<f32>(0.0, -step.y)).rgb;
    let sHdr = textureSample(srcTex, sampLin, in.uv + vec2<f32>(0.0,  step.y)).rgb;
    let eHdr = textureSample(srcTex, sampLin, in.uv + vec2<f32>( step.x, 0.0)).rgb;
    let wHdr = textureSample(srcTex, sampLin, in.uv + vec2<f32>(-step.x, 0.0)).rgb;

    let nCol = evalToneMapPre(nHdr, bloomAdd, exposure);
    let sCol = evalToneMapPre(sHdr, bloomAdd, exposure);
    let eCol = evalToneMapPre(eHdr, bloomAdd, exposure);
    let wCol = evalToneMapPre(wHdr, bloomAdd, exposure);

    let lw = vec3<f32>(0.2126, 0.7152, 0.0722);
    let cL = dot(col, lw);
    let nL = dot(nCol, lw);
    let sL = dot(sCol, lw);
    let eL = dot(eCol, lw);
    let wL = dot(wCol, lw);

    let mn4 = min(min(nL, sL), min(eL, wL));
    let mx4 = max(max(nL, sL), max(eL, wL));

    let hitMin = max(min(mn4, cL), 0.0) / max(4.0 * mx4, 1e-4);
    let hitMax = max(1.0 - max(mx4, cL), 0.0) / min(4.0 * mn4 - 4.0, -1e-4);
    let lobe = max(-hitMin, hitMax);
    let peak = -0.1875 * clamp(uPost.params1.x, 0.0, 1.0);
    let w = clamp(lobe, peak, 0.0);

    let sharp = (col + (nCol + sCol + eCol + wCol) * w) / (1.0 + 4.0 * w);
    let min4 = min(min(nCol, sCol), min(eCol, wCol));
    let max4 = max(max(nCol, sCol), max(eCol, wCol));
    col = clamp(sharp, min(min4, col), max(max4, col));
  }

  // Monsoon Eclipse Impact FX (Tier 2 contrast punch / Tier 3 Sakuga ink silhouette + radial speed-lines)
  if (impactAmt > 0.001) {
    let lwImp = vec3<f32>(0.2126, 0.7152, 0.0722);
    if (impactTier >= 2.5) {
      // Tier 3: Anime Sakuga flash — high-contrast obsidian ink silhouette + violet/crimson rim punch (no blinding whiteout)
      let lumaSak = dot(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), lwImp);
      let inkBand = smoothstep(0.24, 0.58, lumaSak);
      let rimBand = smoothstep(0.42, 0.62, lumaSak) * (1.0 - smoothstep(0.68, 0.92, lumaSak));
      let paperPeak = smoothstep(0.76, 0.98, lumaSak);
      let obsidianInk = vec3<f32>(0.045, 0.032, 0.075);
      let eclipseRim = mix(vec3<f32>(0.42, 0.16, 0.58), vec3<f32>(0.78, 0.14, 0.24), smoothstep(0.25, 0.85, radialLen));
      let warmPaper = vec3<f32>(0.90, 0.86, 0.92);
      let sakugaCol = mix(obsidianInk, warmPaper, inkBand * 0.78 + paperPeak * 0.22) + eclipseRim * rimBand * 0.72;
      col = mix(col, clamp(sakugaCol, vec3<f32>(0.0), vec3<f32>(1.0)), impactAmt * 0.72);

      // Subtle outer-edge radial speed-lines (strictly zero inside radius 0.42 so center is never obscured)
      let aspectUv = centeredUv * vec2<f32>(1.35, 1.0);
      let edgeDist = length(aspectUv);
      let speedMask = smoothstep(0.42, 0.78, edgeDist);
      let ang = atan2(aspectUv.y, aspectUv.x);
      let rayA = abs(sin(ang * 28.0 + uPost.impact0.w * 42.0));
      let rayB = abs(sin(ang * 49.0 - uPost.impact0.w * 31.0));
      let raySharp = smoothstep(0.92, 0.995, rayA) * 0.65 + smoothstep(0.94, 0.997, rayB) * 0.55;
      let speedLine = clamp(raySharp, 0.0, 1.0) * speedMask * impactAmt * 0.42;
      col = mix(col, vec3<f32>(0.88, 0.82, 0.96), speedLine);
      col = col * (1.0 - smoothstep(0.50, 1.05, edgeDist) * impactAmt * 0.22);
    } else if (impactTier >= 1.5) {
      // Tier 2: Subtle contrast punch + violet highlight rim (no blinding flash)
      let cPunch = clamp((col - vec3<f32>(0.5)) * (1.0 + 0.22 * impactAmt) + vec3<f32>(0.5), vec3<f32>(0.0), vec3<f32>(1.0));
      let t2Luma = dot(cPunch, lwImp);
      let t2Rim = smoothstep(0.62, 0.96, t2Luma) * impactAmt * 0.08;
      col = clamp(mix(col, cPunch, impactAmt * 0.85) + vec3<f32>(0.18, 0.14, 0.28) * t2Rim, vec3<f32>(0.0), vec3<f32>(1.0));
    }
  }

  // Subtle radial edge vignette
  let vig = 1.0 - smoothstep(0.55, 1.35, length((in.uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(1.45, 1.0))) * uPost.params0.w;
  col = col * vig;

  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}