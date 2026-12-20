// --- engine/dir_shadow_caster.wgsl ---
// Standalone Depth-Only Directional Shadow Caster Shader
// Intentionally does NOT include engine/uniforms.wgsl so dirShadowMap is never
// bound as a readable texture while being written as the depth attachment.

struct ShadowCascadeUniforms {
  lightViewProj : mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> uShadow : ShadowCascadeUniforms;

// Instanced character/prop caster matching char_batcher.js (Hero, sword, Near-3D monsters)
struct CharShadowIn {
  @location(0) pos  : vec3<f32>,
  @location(3) col0 : vec4<f32>,
  @location(4) col1 : vec4<f32>,
  @location(5) col2 : vec4<f32>,
  @location(6) col3 : vec4<f32>,
};

@vertex
fn vsCharShadow(in : CharShadowIn) -> @builtin(position) vec4<f32> {
  let model = mat4x4<f32>(in.col0, in.col1, in.col2, in.col3);
  let worldPos = model * vec4<f32>(in.pos, 1.0);
  return uShadow.lightViewProj * worldPos;
}

// Static world-space mesh caster matching Ancient Tree bark (stride 40B) & canopy (stride 36B)
struct StaticShadowIn {
  @location(0) worldPos : vec3<f32>,
};

@vertex
fn vsStaticShadow(in : StaticShadowIn) -> @builtin(position) vec4<f32> {
  return uShadow.lightViewProj * vec4<f32>(in.worldPos, 1.0);
}