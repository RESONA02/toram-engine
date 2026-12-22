// --- world/skinned_glb.wgsl ---
// Explicit-layout 4-weight GPU skinned GLB hero shader with baked 1024x1024 AO + Edge Cavity map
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

struct GlbMatParams {
  baseColor : vec4<f32>, // linear RGB + alpha
  pbrParams : vec4<f32>, // x = metallic, y = roughness, z = aoStrength, w = rimStrength
};

@group(1) @binding(0) var<storage, read> jointMats : array<mat4x4<f32>>;
@group(1) @binding(1) var<uniform> matParams : GlbMatParams;
@group(1) @binding(2) var aoTex : texture_2d<f32>;

struct VsIn {
  @location(0) pos     : vec3<f32>,
  @location(1) norm    : vec3<f32>,
  @location(2) uv      : vec2<f32>,
  @location(3) joints  : vec4<u32>,
  @location(4) weights : vec4<f32>,
};

struct VsOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) worldNorm     : vec3<f32>,
  @location(2) uv            : vec2<f32>,
};

fn evalSkinMat(j : vec4<u32>, w : vec4<f32>) -> mat4x4<f32> {
  let wSum = w.x + w.y + w.z + w.w;
  if (wSum <= 0.0001) {
    return jointMats[0u];
  }
  let invW = 1.0 / wSum;
  let wn = w * invW;
  let m0 = jointMats[min(j.x, 63u)] * wn.x;
  let m1 = jointMats[min(j.y, 63u)] * wn.y;
  let m2 = jointMats[min(j.z, 63u)] * wn.z;
  let m3 = jointMats[min(j.w, 63u)] * wn.w;
  return mat4x4<f32>(
    m0[0] + m1[0] + m2[0] + m3[0],
    m0[1] + m1[1] + m2[1] + m3[1],
    m0[2] + m1[2] + m2[2] + m3[2],
    m0[3] + m1[3] + m2[3] + m3[3]
  );
}

@vertex
fn vsMain(in : VsIn) -> VsOut {
  let sm = evalSkinMat(in.joints, in.weights);
  let wp4 = sm * vec4<f32>(in.pos, 1.0);
  let n3 = mat3x3<f32>(sm[0].xyz, sm[1].xyz, sm[2].xyz) * in.norm;
  let wn = normalize(select(vec3<f32>(0.0, 1.0, 0.0), n3, dot(n3, n3) > 1e-8));

  var out : VsOut;
  out.clipPos = u.viewProj * wp4;
  out.worldPos = wp4.xyz;
  out.worldNorm = wn;
  out.uv = in.uv;
  return out;
}

fn sampleShadowCascade0(worldPos : vec3<f32>, worldNorm : vec3<f32>) -> f32 {
  if (uShadow.shadowParams.w < 0.5) {
    return 1.0;
  }
  let biasPos = worldPos + worldNorm * 0.025;
  let lp = uShadow.lightViewProj0 * vec4<f32>(biasPos, 1.0);
  let ndc = lp.xyz / max(lp.w, 1e-5);
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let inBounds = uv.x > 0.01 && uv.x < 0.99 && uv.y > 0.01 && uv.y < 0.99 && ndc.z > 0.0 && ndc.z < 1.0;
  let safeUv = clamp(uv, vec2<f32>(0.002), vec2<f32>(0.998));
  let cmpZ = clamp(ndc.z - uShadow.shadowParams.y * 1.4, 0.0, 1.0);
  let s = textureSampleCompare(dirShadowMap, dirShadowSamp, safeUv, 0, cmpZ);
  return select(1.0, mix(1.0, s, uShadow.shadowParams.z), inBounds);
}

@fragment
fn fsMain(in : VsOut) -> @location(0) vec4<f32> {
  let N = normalize(in.worldNorm);
  let viewVec = u.camPos.xyz - in.worldPos;
  let dist = length(viewVec);
  let V = viewVec / max(dist, 1e-4);
  let L = normalize(u.sunDir.xyz);
  let H = normalize(L + V);

  // Mipmapped 1024x1024 AO + Edge Cavity map (neutral light-grey UV padding prevents seam bleed)
  let aoSample = textureSample(aoTex, sampClamp, in.uv).r;
  let aoStrength = matParams.pbrParams.z;
  let ao = mix(1.0, clamp(aoSample, 0.24, 1.0), aoStrength);

  let metallic = clamp(matParams.pbrParams.x, 0.0, 1.0);
  let roughness = clamp(matParams.pbrParams.y, 0.08, 0.98);
  let rimStrength = matParams.pbrParams.w;
  let baseRgb = matParams.baseColor.rgb;

  let ndotl = dot(N, L);
  let ndotv = max(dot(N, V), 0.0);
  let ndoth = max(dot(N, H), 0.0);
  let sh = sampleShadowCascade0(in.worldPos, N);

  // Soft anime cel-ramp harmonized with anime_character.wgsl while preserving crisp planar facets
  let celKey = smoothstep(-0.08, 0.16, ndotl);
  let celSoft = smoothstep(-0.24, 0.58, ndotl);
  let directTerm = mix(celSoft, celKey, mix(0.56, 0.25, metallic));
  let litFactor = directTerm * sh;

  // Outdoor sky / meadow hemisphere fill
  let hemiUp = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  let skyFill = vec3<f32>(0.56, 0.62, 0.72);
  let groundFill = vec3<f32>(0.24, 0.25, 0.23);
  let ambient = mix(groundFill, skyFill, hemiUp) * (0.46 + 0.54 * ao);

  // Crisp metallic specular + Schlick Fresnel environment glint on Mat_Puppet_Copper joints
  let specPow = mix(116.0, 14.0, roughness * roughness);
  let specTight = pow(max(1e-4, ndoth), specPow) * mix(0.11, 0.92, metallic);
  let specBroad = pow(max(1e-4, ndoth), 14.0) * (0.04 + 0.24 * metallic);
  let specMask = sh * (0.35 + 0.65 * ao);
  let specTint = mix(vec3<f32>(1.0, 0.99, 0.97), baseRgb * 1.48, metallic);

  let R = reflect(-V, N);
  let envHemi = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
  let envCol = mix(vec3<f32>(0.22, 0.26, 0.20), vec3<f32>(0.76, 0.84, 0.96), envHemi);
  let f0 = mix(vec3<f32>(0.04), baseRgb * 1.35, metallic);
  let fresnel5 = pow(max(1e-4, 1.0 - ndotv), 5.0);
  let fresnelCol = f0 + (vec3<f32>(1.0) - f0) * fresnel5;
  let metalEnv = envCol * fresnelCol * metallic * (0.36 + 0.64 * ao);

  // Subtle anime silhouette Rim Light (matte, crisp, zero neon glow)
  let sunCol = u.lightColor.rgb * u.lightColor.w;
  let rimBase = pow(max(1e-4, 1.0 - ndotv), 3.0);
  let rimBand = smoothstep(0.42, 0.72, rimBase) * (0.32 + 0.68 * litFactor) * (0.35 + 0.65 * hemiUp) * ao;
  let rimCol = mix(vec3<f32>(0.68, 0.74, 0.96), sunCol, 0.35);
  let rim = rimCol * rimBand * rimStrength;

  let shadowCol = mix(u.shadowTint.rgb, vec3<f32>(1.0), 0.30);
  let diffTint = baseRgb * (1.0 - metallic * 0.62);
  let litDiff = diffTint * (
    ambient +
    sunCol * litFactor * (0.44 + 0.56 * ao) +
    shadowCol * (1.0 - litFactor) * 0.16 * ao
  );

  var col = (litDiff + metalEnv + sunCol * specTint * (specTight + specBroad) * specMask + rim) * u.zoneTint.rgb;

  // Gentle aerial perspective fog matching anime_character.wgsl (14m onset keeps close-up hero crisp)
  let distFogMix = smoothstep(14.0, 42.0, dist);
  let fogF = (1.0 - exp(-dist * u.shadowTint.w * 0.85)) * distFogMix;
  col = mix(col, u.fogColor.rgb, clamp(fogF, 0.0, 0.85));

  return vec4<f32>(col, matParams.baseColor.a);
}
