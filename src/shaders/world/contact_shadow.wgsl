// --- world/contact_shadow.wgsl ---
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

struct ShadowVertIn {
  @location(0) localXZ      : vec2<f32>,
  @location(1) uv           : vec2<f32>,
  @location(2) posAndRadius : vec4<f32>, // xyz = world pos (groundY + 0.045), w = world diameter scale radS
  @location(3) shadowParams : vec4<f32>, // x = alpha multiplier, y = stretchZ (default 1.0), z..w = unused
};

struct ShadowVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv            : vec2<f32>,
  @location(1) alphaMul      : f32,
};

@vertex
fn vsMain(in : ShadowVertIn) -> ShadowVertOut {
  let radS = in.posAndRadius.w;
  let stretchZ = select(in.shadowParams.y, 1.0, in.shadowParams.y <= 0.001);
  let wp = vec3<f32>(
    in.posAndRadius.x + in.localXZ.x * radS,
    in.posAndRadius.y,
    in.posAndRadius.z + in.localXZ.y * radS * stretchZ
  );

  var out : ShadowVertOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.uv = in.uv;
  out.alphaMul = in.shadowParams.x;
  return out;
}

@fragment
fn fsMain(in : ShadowVertOut) -> @location(0) vec4<f32> {
  let r = length((in.uv - vec2<f32>(0.5, 0.5)) * 2.0);
  if (r > 1.0) { discard; }

  // 1:1 Reference _msGrad radial stops: 0.48 at center -> 0.22 at r=0.55 -> 0.0 at r=1.0
  let innerAlpha = mix(0.48, 0.22, smoothstep(0.06, 0.55, r));
  let outerAlpha = mix(0.22, 0.0, smoothstep(0.55, 1.0, r));
  let gradAlpha = select(outerAlpha, innerAlpha, r < 0.55);

  let col = vec3<f32>(18.0 / 255.0, 28.0 / 255.0, 14.0 / 255.0);
  return vec4<f32>(col, clamp(gradAlpha * 0.95 * in.alphaMul, 0.0, 0.78));
}