// --- world/eye_flare.wgsl ---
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

struct EyeFlareVertIn {
  @location(0) localPos         : vec2<f32>,
  @location(1) uv               : vec2<f32>,
  @location(2) worldPosAndScale : vec4<f32>, // xyz = eye flare world pos, w = flare scale
  @location(3) flareColorAlpha  : vec4<f32>, // rgb = tint, a = alpha/intensity (already gated by facing & lodAlpha)
};

struct EyeFlareVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv            : vec2<f32>,
  @location(1) colorAlpha    : vec4<f32>,
  @location(2) fogDepth      : f32,
};

@vertex
fn vsMain(in : EyeFlareVertIn) -> EyeFlareVertOut {
  let center = in.worldPosAndScale.xyz;
  let scale = in.worldPosAndScale.w;

  let right = vec3<f32>(u.viewMat[0][0], u.viewMat[1][0], u.viewMat[2][0]);
  let up = vec3<f32>(u.viewMat[0][1], u.viewMat[1][1], u.viewMat[2][1]);

  // Wide anamorphic billboard matching reference eyeGlow + eyeFlare horizontal laser streak
  let width = scale * 2.65;
  let height = scale * 0.48;

  let toCam = u.camPos.xyz - center;
  let dist = length(toCam);
  let camDir = select(vec3<f32>(0.0, 0.0, 1.0), toCam / max(dist, 0.0001), dist > 0.0001);

  let wp = center + camDir * 0.055 + right * (in.localPos.x * width) + up * (in.localPos.y * height);

  var out : EyeFlareVertOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.uv = in.uv;
  out.colorAlpha = in.flareColorAlpha;
  out.fogDepth = dist;
  return out;
}

@fragment
fn fsMain(in : EyeFlareVertOut) -> @location(0) vec4<f32> {
  let d = (in.uv - vec2<f32>(0.5, 0.5)) * 2.0;
  let dx = d.x;
  let dy = d.y;

  // Aspect-corrected radial coordinates for circular eye core & bloom halo
  let aspect = 2.65 / 0.48;
  let cx = dx * aspect;
  let r2 = cx * cx + dy * dy;

  // Crisp narrow anamorphic horizontal laser streak + softer tinted outer streak
  let thinStreak = exp(-abs(dy) * 20.0) * exp(-abs(dx) * 1.85);
  let wideStreak = exp(-abs(dy) * 7.5) * exp(-abs(dx) * 2.60);

  // Circular eye halo + blazing hot tint-matched eye core driven purely by in.colorAlpha.rgb
  let halo = exp(-r2 * 2.8);
  let core = exp(-r2 * 18.0);

  // Smooth quad-boundary mask so edges never clip visibly
  let edgeMask = (1.0 - smoothstep(0.72, 1.0, abs(dx))) * (1.0 - smoothstep(0.72, 1.0, abs(dy)));

  let a = in.colorAlpha.a;
  let eyeTint = in.colorAlpha.rgb;
  let hotStreakTint = mix(eyeTint, vec3<f32>(1.0, 0.99, 0.98), 0.56);
  let coreTint = mix(eyeTint, vec3<f32>(1.0, 1.0, 1.0), 0.74);
  let streakCol = eyeTint * (wideStreak * 0.78 + thinStreak * 0.65)
                + hotStreakTint * (thinStreak * 0.78);
  let haloCol = eyeTint * (halo * 0.74);
  let coreCol = coreTint * (core * 1.30);

  // 1:1 Reference distance fade (18m..30m)
  let fade = 1.0 - smoothstep(18.0, 30.0, in.fogDepth);
  let outCol = clamp((streakCol + haloCol + coreCol) * (a * edgeMask * fade), vec3<f32>(0.0), vec3<f32>(1.0));
  let outAlpha = clamp(max(outCol.r, max(outCol.g, outCol.b)), 0.0, 1.0);
  return vec4<f32>(outCol, outAlpha);
}