// --- engine/cull_indirect_indices.wgsl ---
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

// Generic Engine-First GPU Frustum + Distance Indirect Index Compactor
// Works identically for drawIndirect (4 u32) and drawIndexedIndirect (5 u32) because instanceCount is word [1] in both.
// Uses squared-distance tests (zero sqrt) + workgroup-local compaction (1 global atomicAdd per 64 threads).
struct CullIndirectUniforms {
  params : vec4<f32>, // x = count, y = maxDist (<=0 disabled), z = minNoCullDist, w = marginScale
};

@group(1) @binding(0) var<uniform> cfg : CullIndirectUniforms;
@group(1) @binding(1) var<storage, read> bounds : array<vec4<f32>>; // xyz = world center, w = radius (<=0 inactive)
@group(1) @binding(2) var<storage, read_write> visibleIndices : array<u32>;
@group(1) @binding(3) var<storage, read_write> indirectArgs : array<atomic<u32>>;

var<workgroup> wgCount : atomic<u32>;
var<workgroup> wgBase : u32;

@compute @workgroup_size(64)
fn csMain(
  @builtin(global_invocation_id) gid : vec3<u32>,
  @builtin(local_invocation_index) lid : u32
) {
  if (lid == 0u) {
    atomicStore(&wgCount, 0u);
    wgBase = 0u;
  }
  workgroupBarrier();

  let idx = gid.x;
  let total = u32(cfg.params.x);
  var emit = false;

  if (idx < total) {
    let b = bounds[idx];
    if (b.w > 0.0) {
      let center = b.xyz;
      let toCam = center - u.camPos.xyz;
      let distSq = dot(toCam, toCam);
      let maxDist = cfg.params.y;
      var visible = true;

      if (maxDist > 0.0 && distSq > maxDist * maxDist) {
        visible = false;
      }

      if (visible && u.cullParams.z > 0.5) {
        if (cfg.params.z <= 0.0 || distSq > cfg.params.z * cfg.params.z) {
          let rad = b.w + u.camForward.w * cfg.params.w;
          for (var fp : u32 = 0u; fp < 6u; fp = fp + 1u) {
            let pl = u.frustumPlanes[fp];
            if (dot(pl.xyz, center) + pl.w < -rad) {
              visible = false;
              break;
            }
          }
        }
      }

      emit = visible;
    }
  }

  var localSlot = 0u;
  if (emit) {
    localSlot = atomicAdd(&wgCount, 1u);
  }
  workgroupBarrier();

  if (lid == 0u) {
    let cWg = atomicLoad(&wgCount);
    if (cWg > 0u) {
      wgBase = atomicAdd(&indirectArgs[1], cWg);
    }
  }
  workgroupBarrier();

  if (emit) {
    visibleIndices[wgBase + localSlot] = idx;
  }
}