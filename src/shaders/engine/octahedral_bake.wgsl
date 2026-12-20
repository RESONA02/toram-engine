// --- engine/octahedral_bake.wgsl ---
// =========================================================================
// HEMI-OCTAHEDRAL IMPOSTOR MRT G-BUFFER BAKER & 3x3 EDGE SMOOTH (WGSL)
// 1) vsBake / fsBakeMRT: renders Albedo (RGBA8) + Object-Space Normal & Linear Depth (RGBA8)
//    in a single MRT pass with shared alpha-cutout discard & CPU inverse-transpose normalMat.
// 2) vsQuad / fsEdgeSmooth: 2-pass ping-pong 3x3 Gaussian-like alpha smooth & RGB edge dilation.
// =========================================================================

struct BakeUniforms {
  viewProj     : mat4x4<f32>, // 0..63
  viewMat      : mat4x4<f32>, // 64..127
  modelMat     : mat4x4<f32>, // 128..191
  normalMat    : mat4x4<f32>, // 192..255 (CPU inverse-transpose of modelMat)
  nearFarAlpha : vec4<f32>,   // 256..271 (x = near, y = far, z = alphaTest, w = useTex)
  baseColor    : vec4<f32>,   // 272..287 (rgb = baseColor, a = opacity)
  emissive     : vec4<f32>,   // 288..303 (rgb = emissive, w = emissiveIntensity)
};

@group(0) @binding(0) var<uniform> bake : BakeUniforms;
@group(0) @binding(1) var bakeTex       : texture_2d<f32>;
@group(0) @binding(2) var bakeSamp      : sampler;

struct BakeVertIn {
  @location(0) pos    : vec3<f32>,
  @location(1) normal : vec3<f32>,
  @location(2) uv     : vec2<f32>,
};

struct BakeVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) objNormal     : vec3<f32>,
  @location(1) mvPos         : vec3<f32>,
  @location(2) uv            : vec2<f32>,
};

struct BakeFragOut {
  @location(0) albedo      : vec4<f32>,
  @location(1) normalDepth : vec4<f32>,
};

@vertex
fn vsBake(in : BakeVertIn) -> BakeVertOut {
  let worldPos = bake.modelMat * vec4<f32>(in.pos, 1.0);
  let mv = bake.viewMat * worldPos;
  let nObj = (bake.normalMat * vec4<f32>(in.normal, 0.0)).xyz;

  var out : BakeVertOut;
  out.clipPos = bake.viewProj * worldPos;
  out.objNormal = nObj;
  out.mvPos = mv.xyz;
  out.uv = in.uv;
  return out;
}

@fragment
fn fsBakeMRT(in : BakeVertOut, @builtin(front_facing) isFront : bool) -> BakeFragOut {
  // Sample texture unconditionally in uniform control flow
  let texel = textureSample(bakeTex, bakeSamp, in.uv);

  var col = bake.baseColor.rgb;
  var alpha = bake.baseColor.a;
  if (bake.nearFarAlpha.w > 0.5) {
    col = texel.rgb * bake.baseColor.rgb;
    alpha = alpha * texel.a;
  }

  // Shared alpha-cutout discard BEFORE writing both MRT targets (prevents normal/depth leak)
  let alphaTest = bake.nearFarAlpha.z;
  if (alphaTest > 0.0 && alpha < alphaTest) {
    discard;
  }

  col = clamp(col + bake.emissive.rgb * bake.emissive.w * 1.35, vec3<f32>(0.0), vec3<f32>(1.0));

  let nLen = length(in.objNormal);
  var nObj = select(vec3<f32>(0.0, 1.0, 0.0), in.objNormal / max(nLen, 1e-5), nLen > 1e-5);
  if (!isFront) {
    nObj = -nObj;
  }

  let nearVal = bake.nearFarAlpha.x;
  let farVal = bake.nearFarAlpha.y;
  let denom = max(farVal - nearVal, 1e-5);
  let linearDepth = clamp((-in.mvPos.z - nearVal) / denom, 0.0, 1.0);

  var out : BakeFragOut;
  out.albedo = vec4<f32>(col, clamp(alpha, 0.0, 1.0));
  out.normalDepth = vec4<f32>(nObj * 0.5 + 0.5, linearDepth);
  return out;
}

// =========================================================================
// PING-PONG 3x3 EDGE SMOOTH & RGB COLOR DILATION (octahedral-baker.js L188-223)
// =========================================================================

struct EdgeSmoothUniforms {
  params : vec4<f32>, // x = gridSize, y = texelSize (1/atlasSize), z = padUV, w = kernelStep
};

@group(0) @binding(3) var<uniform> edgeU : EdgeSmoothUniforms;
@group(0) @binding(4) var rawAlbedoTex   : texture_2d<f32>;
@group(0) @binding(5) var edgeSamp       : sampler;

struct QuadVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv            : vec2<f32>,
};

@vertex
fn vsQuad(@builtin(vertex_index) vid : u32) -> QuadVertOut {
  var pos = vec2<f32>(-1.0, -1.0);
  if (vid == 1u) {
    pos = vec2<f32>(3.0, -1.0);
  } else if (vid == 2u) {
    pos = vec2<f32>(-1.0, 3.0);
  }

  var out : QuadVertOut;
  out.clipPos = vec4<f32>(pos, 0.0, 1.0);
  // WebGPU texture origin (0, 0) is top-left (NDC y = +1)
  out.uv = vec2<f32>(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
  return out;
}

@fragment
fn fsEdgeSmooth(in : QuadVertOut) -> @location(0) vec4<f32> {
  let gridSize = edgeU.params.x;
  let texelSize = edgeU.params.y;
  let padUV = edgeU.params.z;
  let kernelStep = edgeU.params.w;

  let cellIdx = clamp(floor(in.uv * gridSize), vec2<f32>(0.0), vec2<f32>(gridSize - 1.0));
  let halfTexel = texelSize * 0.5;
  let cellMin = cellIdx / gridSize + vec2<f32>(padUV);
  let cellMax = (cellIdx + vec2<f32>(1.0)) / gridSize - vec2<f32>(padUV);
  let clampMin = cellMin + vec2<f32>(halfTexel);
  let clampMax = max(cellMax - vec2<f32>(halfTexel), clampMin);

  let stepUV = texelSize * kernelStep;
  let uvC  = clamp(in.uv, clampMin, clampMax);
  let uvL  = clamp(in.uv + vec2<f32>(-stepUV, 0.0), clampMin, clampMax);
  let uvR  = clamp(in.uv + vec2<f32>( stepUV, 0.0), clampMin, clampMax);
  let uvD  = clamp(in.uv + vec2<f32>(0.0, -stepUV), clampMin, clampMax);
  let uvU  = clamp(in.uv + vec2<f32>(0.0,  stepUV), clampMin, clampMax);
  let uvDL = clamp(in.uv + vec2<f32>(-stepUV, -stepUV), clampMin, clampMax);
  let uvDR = clamp(in.uv + vec2<f32>( stepUV, -stepUV), clampMin, clampMax);
  let uvUL = clamp(in.uv + vec2<f32>(-stepUV,  stepUV), clampMin, clampMax);
  let uvUR = clamp(in.uv + vec2<f32>( stepUV,  stepUV), clampMin, clampMax);

  let sC  = textureSampleLevel(rawAlbedoTex, edgeSamp, uvC, 0.0);
  let sL  = textureSampleLevel(rawAlbedoTex, edgeSamp, uvL, 0.0);
  let sR  = textureSampleLevel(rawAlbedoTex, edgeSamp, uvR, 0.0);
  let sD  = textureSampleLevel(rawAlbedoTex, edgeSamp, uvD, 0.0);
  let sU  = textureSampleLevel(rawAlbedoTex, edgeSamp, uvU, 0.0);
  let sDL = textureSampleLevel(rawAlbedoTex, edgeSamp, uvDL, 0.0);
  let sDR = textureSampleLevel(rawAlbedoTex, edgeSamp, uvDR, 0.0);
  let sUL = textureSampleLevel(rawAlbedoTex, edgeSamp, uvUL, 0.0);
  let sUR = textureSampleLevel(rawAlbedoTex, edgeSamp, uvUR, 0.0);

  // 3x3 Gaussian-like kernel (center=4, cardinals=2, diagonals=1, sum=16)
  let alphaSum =
    sC.a * 4.0 +
    (sL.a + sR.a + sD.a + sU.a) * 2.0 +
    (sDL.a + sDR.a + sUL.a + sUR.a) * 1.0;

  let smoothAlpha = alphaSum / 16.0;

  let wC  = sC.a * 4.0;
  let wL  = sL.a * 2.0;
  let wR  = sR.a * 2.0;
  let wD  = sD.a * 2.0;
  let wU  = sU.a * 2.0;
  let wDL = sDL.a * 1.0;
  let wDR = sDR.a * 1.0;
  let wUL = sUL.a * 1.0;
  let wUR = sUR.a * 1.0;

  let rgbSum =
    sC.rgb  * wC  +
    sL.rgb  * wL  +
    sR.rgb  * wR  +
    sD.rgb  * wD  +
    sU.rgb  * wU  +
    sDL.rgb * wDL +
    sDR.rgb * wDR +
    sUL.rgb * wUL +
    sUR.rgb * wUR;

  let rgbWeightSum = wC + wL + wR + wD + wU + wDL + wDR + wUL + wUR;

  var finalRGB = sC.rgb;
  if (sC.a <= 0.5 && rgbWeightSum > 0.001) {
    finalRGB = rgbSum / rgbWeightSum;
  }

  return vec4<f32>(finalRGB, smoothAlpha);
}