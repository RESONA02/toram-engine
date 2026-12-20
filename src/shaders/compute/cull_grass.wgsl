// --- compute/cull_grass.wgsl ---
// --- engine/uniforms.wgsl ---
struct FrameUniforms {
  viewProj      : mat4x4<f32>,
  invViewProj   : mat4x4<f32>,
  viewMat       : mat4x4<f32>,
  camPos        : vec4<f32>, // xyz = camera world pos, w = skyRotY
  camForward    : vec4<f32>, // xyz = normalized camera forward, w = frustumMargin
  sunDir        : vec4<f32>, // xyz = normalized sun dir, w = 0
  lightColor    : vec4<f32>, // rgb = light color, w = exposure (1.06)
  shadowTint    : vec4<f32>, // rgb = shadow tint, w = fogDensity (0.0038)
  fogColor      : vec4<f32>, // rgb = fog color (#868b8f), w = hasSceneShadow
  zoneTint      : vec4<f32>, // rgb = zone tint, w = elapsed seconds
  playerPos     : vec4<f32>, // xyz = player world pos, w = uTime (elapsed * 1.45)
  cullParams    : vec4<f32>, // x = totalTufts, y = cullDist, z = frustumCullEnabled, w = activePusherCount
  frustumPlanes : array<vec4<f32>, 6>, // Gribb-Hartmann normalized planes (nx, ny, nz, d)
};

struct PusherUniforms {
  pushers : array<vec4<f32>, 16>, // xy = xz world pos, z = radMul, w = airH
};

struct ShadowUniforms {
  lightViewProj0 : mat4x4<f32>, // Cascade 0 (tight ~13m around player)
  lightViewProj1 : mat4x4<f32>, // Cascade 1 (wide ~42m covering Ancient Tree & hills)
  shadowParams   : vec4<f32>,   // x = invMapSize, y = depthBias, z = shadowStrength (0.38), w = csmEnabled (1.0 or 0.0)
  extraParams    : vec4<f32>,   // x = heightFogEnabled (1.0 or 0.0), y = charShadowEnabled (1.0 or 0.0), z = csm0PerpRadiusSq, w = csm1PerpRadiusSq
};

@group(0) @binding(0) var<uniform> u : FrameUniforms;
@group(0) @binding(1) var sampRepeat : sampler;
@group(0) @binding(2) var sampClamp  : sampler;
@group(0) @binding(3) var<uniform> uPushers : PusherUniforms;
@group(0) @binding(4) var<uniform> uShadow : ShadowUniforms;
@group(0) @binding(5) var dirShadowMap : texture_depth_2d_array;
@group(0) @binding(6) var dirShadowSamp : sampler_comparison;
// --- engine/hiz_cull.wgsl ---
// Engine-First GPU Hi-Z Occlusion Culling: Reusable Compute Culler Include
// Tests world-space bounding spheres against the previous frame's conservative max-depth Hi-Z pyramid
// using integer textureLoad on unfilterable r32float mip levels.

struct HiZUniforms {
  prevViewProj : mat4x4<f32>,
  prevCamPos   : vec4<f32>, // xyz = previous frame camera world pos, w = graceDist (e.g. 6.0)
  hizParams    : vec4<f32>, // x = mip0Width (512.0), y = mip0Height (256.0), z = maxMip (9.0), w = enabledValid (1.0 or 0.0)
};

@group(2) @binding(0) var<uniform> uHiZ : HiZUniforms;
@group(2) @binding(1) var hizTex : texture_2d<f32>;

fn isSphereHiZOccluded(centerWorld : vec3<f32>, radius : f32) -> bool {
  if (uHiZ.hizParams.w < 0.5) {
    return false;
  }

  let toCam = uHiZ.prevCamPos.xyz - centerWorld;
  let dist = length(toCam);
  if (dist <= max(uHiZ.prevCamPos.w, radius * 2.0 + 1.5)) {
    return false;
  }

  let closestWorld = centerWorld + (toCam / dist) * radius;
  let closestClip = uHiZ.prevViewProj * vec4<f32>(closestWorld, 1.0);
  if (closestClip.w <= 0.1) {
    return false;
  }

  let sphereMinZ = closestClip.z / closestClip.w;
  if (sphereMinZ <= 0.0 || sphereMinZ >= 1.0) {
    return false;
  }

  var minUV = vec2<f32>(1e9, 1e9);
  var maxUV = vec2<f32>(-1e9, -1e9);

  for (var ci : u32 = 0u; ci < 8u; ci = ci + 1u) {
    let sx = select(-radius, radius, (ci & 1u) != 0u);
    let sy = select(-radius, radius, (ci & 2u) != 0u);
    let sz = select(-radius, radius, (ci & 4u) != 0u);
    let cornerWorld = centerWorld + vec3<f32>(sx, sy, sz);
    let clip = uHiZ.prevViewProj * vec4<f32>(cornerWorld, 1.0);
    if (clip.w <= 0.1) {
      return false;
    }
    let ndc = clip.xy / clip.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    minUV = min(minUV, uv);
    maxUV = max(maxUV, uv);
  }

  if (minUV.x < 0.0 || maxUV.x > 1.0 || minUV.y < 0.0 || maxUV.y > 1.0) {
    return false;
  }

  let rectW = (maxUV.x - minUV.x) * uHiZ.hizParams.x;
  let rectH = (maxUV.y - minUV.y) * uHiZ.hizParams.y;
  let mipF = ceil(log2(max(max(rectW, rectH), 1.0)));
  let mip = clamp(i32(mipF), 0, i32(uHiZ.hizParams.z));

  let mipW = max(1, i32(uHiZ.hizParams.x) >> u32(mip));
  let mipH = max(1, i32(uHiZ.hizParams.y) >> u32(mip));

  let x0 = clamp(i32(floor(minUV.x * f32(mipW))), 0, mipW - 1);
  let x1 = clamp(i32(floor(maxUV.x * f32(mipW))), 0, mipW - 1);
  let y0 = clamp(i32(floor(minUV.y * f32(mipH))), 0, mipH - 1);
  let y1 = clamp(i32(floor(maxUV.y * f32(mipH))), 0, mipH - 1);

  let d00 = textureLoad(hizTex, vec2<i32>(x0, y0), mip).r;
  let d10 = textureLoad(hizTex, vec2<i32>(x1, y0), mip).r;
  let d01 = textureLoad(hizTex, vec2<i32>(x0, y1), mip).r;
  let d11 = textureLoad(hizTex, vec2<i32>(x1, y1), mip).r;
  let occDepth = max(max(d00, d10), max(d01, d11));

  return sphereMinZ > occDepth + 0.002;
}

struct TuftInstance {
  posScale   : vec4<f32>, // xyz = world pos, w = scaleY
  rotScaleXZ : vec4<f32>, // x = rotX, y = rotY, z = rotZ, w = scaleX
  extra      : vec4<f32>, // x = scaleZ, y = colorSeed, z = alive (1 or 0), w = unused
};

struct DrawIndexedIndirectArgs {
  indexCount    : u32,
  instanceCount : atomic<u32>,
  firstIndex    : u32,
  baseVertex    : i32,
  firstInstance : u32,
};

struct DrawIndirectArgs {
  vertexCount   : u32,
  instanceCount : atomic<u32>,
  firstVertex   : u32,
  firstInstance : u32,
};

@group(1) @binding(0) var<storage, read> allTufts : array<TuftInstance>;
@group(1) @binding(1) var<storage, read_write> nearIndices : array<u32>;
@group(1) @binding(2) var<storage, read_write> nearIndirect : DrawIndexedIndirectArgs;
@group(1) @binding(3) var<storage, read_write> farIndices : array<u32>;
@group(1) @binding(4) var<storage, read_write> farIndirect : DrawIndirectArgs;
@group(1) @binding(5) var<storage, read_write> uniqueVisibleCount : atomic<u32>;

var<workgroup> wgNearCount   : atomic<u32>;
var<workgroup> wgFarCount    : atomic<u32>;
var<workgroup> wgUniqueCount : atomic<u32>;
var<workgroup> wgNearBase    : u32;
var<workgroup> wgFarBase     : u32;

@compute @workgroup_size(64)
fn csMain(
  @builtin(global_invocation_id) gid : vec3<u32>,
  @builtin(local_invocation_index) lid : u32
) {
  if (lid == 0u) {
    atomicStore(&wgNearCount, 0u);
    atomicStore(&wgFarCount, 0u);
    atomicStore(&wgUniqueCount, 0u);
  }
  workgroupBarrier();

  let idx = gid.x;
  let total = u32(u.cullParams.x);
  var emitNear = false;
  var emitFar = false;

  if (idx < total) {
    let inst = allTufts[idx];
    if (inst.extra.z >= 0.5) {
      let center = inst.posScale.xyz + vec3<f32>(0.0, 0.45 * inst.posScale.w, 0.0);
      let dist = length(center - u.camPos.xyz);
      let maxDist = min(u.cullParams.y, 108.0);
      if (dist <= maxDist) {
        var visible = true;

        // 1:1 6-plane Gribb-Hartmann frustum culling (toggled by optEngine.frustumCull)
        if (u.cullParams.z > 0.5 && dist > 1.6) {
          let radius = 0.95 * max(inst.posScale.w, inst.rotScaleXZ.w) + u.camForward.w;
          for (var p : u32 = 0u; p < 6u; p = p + 1u) {
            let pl = u.frustumPlanes[p];
            if (dot(pl.xyz, center) + pl.w < -radius) {
              visible = false;
              break;
            }
          }
        }

        // Engine-First GPU Hi-Z Occlusion Culling
        if (visible && u.cullParams.z > 0.5 && dist > 6.5) {
          let hizRadius = max(0.85 * max(inst.posScale.w, inst.rotScaleXZ.w), 0.75);
          if (isSphereHiZOccluded(center, hizRadius)) {
            visible = false;
          }
        }

        if (visible) {
          // Dual-layer LOD ring: Near 3D (<= 48.5m) & Far 6-frame billboard (35.5m .. 108m)
          emitNear = (dist <= 48.5);
          emitFar = (dist >= 35.5 && dist <= maxDist);
        }
      }
    }
  }

  var localNearSlot = 0u;
  var localFarSlot = 0u;
  if (emitNear) {
    localNearSlot = atomicAdd(&wgNearCount, 1u);
  }
  if (emitFar) {
    localFarSlot = atomicAdd(&wgFarCount, 1u);
  }
  if (emitNear || emitFar) {
    atomicAdd(&wgUniqueCount, 1u);
  }
  workgroupBarrier();

  if (lid == 0u) {
    let cNear = atomicLoad(&wgNearCount);
    if (cNear > 0u) {
      wgNearBase = atomicAdd(&nearIndirect.instanceCount, cNear);
    }
    let cFar = atomicLoad(&wgFarCount);
    if (cFar > 0u) {
      wgFarBase = atomicAdd(&farIndirect.instanceCount, cFar);
    }
    let cUnique = atomicLoad(&wgUniqueCount);
    if (cUnique > 0u) {
      atomicAdd(&uniqueVisibleCount, cUnique);
    }
  }
  workgroupBarrier();

  if (emitNear) {
    nearIndices[wgNearBase + localNearSlot] = idx;
  }
  if (emitFar) {
    farIndices[wgFarBase + localFarSlot] = idx;
  }
}