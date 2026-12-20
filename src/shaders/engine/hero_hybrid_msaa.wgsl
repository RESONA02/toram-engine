// --- engine/hero_hybrid_msaa.wgsl ---
// Hybrid 4x MSAA Hero + 1x World: seeds 4x hero depth from 1x world depth,
// then composites hardware-resolved premultiplied 4x hero over 1x HDR buffer.
struct HybridOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@group(0) @binding(0) var worldDepthTex : texture_depth_2d;
@group(0) @binding(1) var heroResolveTex : texture_2d<f32>;

@vertex
fn vsFullScreen(@builtin(vertex_index) vid : u32) -> HybridOut {
  var out : HybridOut;
  let x = f32((vid & 1u) << 2u) - 1.0;
  let y = f32((vid & 2u) << 1u) - 1.0;
  out.clipPos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

@fragment
fn fsSeedDepth(in : HybridOut) -> @builtin(frag_depth) f32 {
  let dims = vec2<i32>(textureDimensions(worldDepthTex, 0));
  let coord = clamp(vec2<i32>(in.clipPos.xy), vec2<i32>(0, 0), dims - vec2<i32>(1, 1));
  return textureLoad(worldDepthTex, coord, 0);
}

@fragment
fn fsCompositeHero(in : HybridOut) -> @location(0) vec4<f32> {
  let dims = vec2<i32>(textureDimensions(heroResolveTex, 0));
  let coord = clamp(vec2<i32>(in.clipPos.xy), vec2<i32>(0, 0), dims - vec2<i32>(1, 1));
  return textureLoad(heroResolveTex, coord, 0);
}
