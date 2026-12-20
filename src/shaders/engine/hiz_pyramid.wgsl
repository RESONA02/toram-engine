// --- engine/hiz_pyramid.wgsl ---
// Engine-First GPU Hi-Z Occlusion Culling: Depth Pyramid Builder (Standalone)
// Generates a conservative max-depth mip chain (Standard Depth: 0 = near, 1 = far)
// using unfilterable r32float storage/sampled textures via integer textureLoad/textureStore.

struct HiZBuildUniforms {
  srcSize : vec4<u32>, // x = srcW, y = srcH, z = sampleCount (4), w = 0
  dstSize : vec4<u32>, // x = dstW, y = dstH, z = 0, w = 0
};

@group(0) @binding(0) var<uniform> hizCfg : HiZBuildUniforms;
@group(0) @binding(1) var msaaDepth : texture_depth_multisampled_2d;
@group(0) @binding(2) var dstMip : texture_storage_2d<r32float, write>;
@group(0) @binding(3) var srcMip : texture_2d<f32>;

@compute @workgroup_size(8, 8, 1)
fn csResolveMsaaDepth(@builtin(global_invocation_id) gid : vec3<u32>) {
  if (gid.x >= hizCfg.dstSize.x || gid.y >= hizCfg.dstSize.y) {
    return;
  }

  let srcW = hizCfg.srcSize.x;
  let srcH = hizCfg.srcSize.y;
  let dstW = max(hizCfg.dstSize.x, 1u);
  let dstH = max(hizCfg.dstSize.y, 1u);
  let maxSrcX = i32(max(srcW, 1u) - 1u);
  let maxSrcY = i32(max(srcH, 1u) - 1u);

  let x0 = clamp(i32((gid.x * srcW) / dstW), 0, maxSrcX);
  let x1 = clamp(i32(max(((gid.x + 1u) * srcW + dstW - 1u) / dstW, 1u) - 1u), x0, maxSrcX);
  let y0 = clamp(i32((gid.y * srcH) / dstH), 0, maxSrcY);
  let y1 = clamp(i32(max(((gid.y + 1u) * srcH + dstH - 1u) / dstH, 1u) - 1u), y0, maxSrcY);

  let c00 = vec2<i32>(x0, y0);
  let c10 = vec2<i32>(x1, y0);
  let c01 = vec2<i32>(x0, y1);
  let c11 = vec2<i32>(x1, y1);

  var maxD : f32 = 0.0;
  for (var s : i32 = 0; s < 4; s = s + 1) {
    let d00 = textureLoad(msaaDepth, c00, s);
    let d10 = textureLoad(msaaDepth, c10, s);
    let d01 = textureLoad(msaaDepth, c01, s);
    let d11 = textureLoad(msaaDepth, c11, s);
    maxD = max(maxD, max(max(d00, d10), max(d01, d11)));
  }

  textureStore(dstMip, vec2<i32>(gid.xy), vec4<f32>(maxD, 0.0, 0.0, 1.0));
}

@compute @workgroup_size(8, 8, 1)
fn csDownsampleMip(@builtin(global_invocation_id) gid : vec3<u32>) {
  if (gid.x >= hizCfg.dstSize.x || gid.y >= hizCfg.dstSize.y) {
    return;
  }

  let maxSrc = vec2<i32>(
    i32(max(hizCfg.srcSize.x, 1u) - 1u),
    i32(max(hizCfg.srcSize.y, 1u) - 1u)
  );
  let base = vec2<i32>(i32(gid.x * 2u), i32(gid.y * 2u));

  let c00 = min(base + vec2<i32>(0, 0), maxSrc);
  let c10 = min(base + vec2<i32>(1, 0), maxSrc);
  let c01 = min(base + vec2<i32>(0, 1), maxSrc);
  let c11 = min(base + vec2<i32>(1, 1), maxSrc);

  let d00 = textureLoad(srcMip, c00, 0).r;
  let d10 = textureLoad(srcMip, c10, 0).r;
  let d01 = textureLoad(srcMip, c01, 0).r;
  let d11 = textureLoad(srcMip, c11, 0).r;
  let maxD = max(max(d00, d01), max(d10, d11));

  textureStore(dstMip, vec2<i32>(gid.xy), vec4<f32>(maxD, 0.0, 0.0, 1.0));
}