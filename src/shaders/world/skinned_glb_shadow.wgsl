// --- world/skinned_glb_shadow.wgsl ---
// Depth-only directional shadow caster for GPU-skinned GLB hero (no dirShadowMap bound)
struct DirShadowPassUniforms {
  lightViewProj : mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> uDirShadow : DirShadowPassUniforms;
@group(1) @binding(0) var<storage, read> jointMats : array<mat4x4<f32>>;

struct VsIn {
  @location(0) pos     : vec3<f32>,
  @location(1) joints  : vec4<u32>,
  @location(2) weights : vec4<f32>,
};

fn evalSkinMatShadow(j : vec4<u32>, w : vec4<f32>) -> mat4x4<f32> {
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
fn vsShadow(in : VsIn) -> @builtin(position) vec4<f32> {
  let sm = evalSkinMatShadow(in.joints, in.weights);
  let wp = sm * vec4<f32>(in.pos, 1.0);
  return uDirShadow.lightViewProj * wp;
}
