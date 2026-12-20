// --- world/sword_trail.wgsl ---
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

struct SwordTrailVertIn {
  @location(0) pos        : vec3<f32>,
  @location(1) uv         : vec2<f32>, // x = trail age (0=tail..1=head), y = blade span (0=base..1=tip)
  @location(2) colorAlpha : vec4<f32>, // rgb = tint, a = opacity
};

struct SwordTrailVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv            : vec2<f32>,
  @location(1) colorAlpha    : vec4<f32>,
  @location(2) fogDepth      : f32,
};

@vertex
fn vsMain(in : SwordTrailVertIn) -> SwordTrailVertOut {
  var out : SwordTrailVertOut;
  out.clipPos = u.viewProj * vec4<f32>(in.pos, 1.0);
  out.uv = in.uv;
  out.colorAlpha = in.colorAlpha;
  out.fogDepth = length(u.camPos.xyz - in.pos);
  return out;
}

@fragment
fn fsMain(in : SwordTrailVertOut) -> @location(0) vec4<f32> {
  let uT = clamp(in.uv.x, 0.0, 1.0);
  let vB = clamp(in.uv.y, 0.0, 1.0);
  let distFade = 1.0 - smoothstep(42.0, 82.0, in.fogDepth);

  // Razor-sharp narrow anime crescent taper (hugs outer cutting edge -> needle tail)
  let ageMask = smoothstep(0.012, 0.16, uT);
  let tailCurve = pow(max(1e-5, uT), 0.72);
  let innerCut = mix(0.92, 0.42, tailCurve);
  let innerEdge = smoothstep(innerCut - 0.007, innerCut + 0.006, vB);
  let outerEdge = 1.0 - smoothstep(0.980, 0.996, vB);

  // Subtle crisp anime wind-slit lines (keeps cutting edge unbroken and sharp)
  let streakPosA = fract(vB * 5.2 - uT * 1.40);
  let streakPosB = fract(vB * 10.6 + uT * 0.98);
  let streakPosC = fract(vB * 16.0 - uT * 1.90);
  let tailFade   = 1.0 - smoothstep(0.42, 0.82, uT);
  let slitA = 1.0 - smoothstep(0.022, 0.052, abs(streakPosA - 0.50)) * tailFade * 0.34;
  let slitB = 1.0 - smoothstep(0.014, 0.036, abs(streakPosB - 0.28)) * (1.0 - smoothstep(0.28, 0.72, uT)) * 0.22;
  let slitC = 1.0 - smoothstep(0.010, 0.024, abs(streakPosC - 0.72)) * (1.0 - smoothstep(0.20, 0.56, uT)) * 0.14;
  let bodyShape = innerEdge * outerEdge * ageMask * slitA * slitB * slitC;

  let alpha = clamp(smoothstep(0.28, 0.36, bodyShape) * in.colorAlpha.a * distFade * 0.72, 0.0, 0.74);
  if (alpha < 0.04) { discard; }

  // Color-driven HDR Anime Banding (preserves weapon & tier hue with Sumi-e ink rim)
  let baseCol  = clamp(in.colorAlpha.rgb, vec3<f32>(0.0), vec3<f32>(1.0));
  let inkCol   = mix(vec3<f32>(0.05, 0.03, 0.09), baseCol * 0.14, 0.30);
  let deepCol  = baseCol * 0.48;
  let vividCol = baseCol * 1.48;
  let highCol  = mix(vividCol, vec3<f32>(1.85, 1.82, 2.08), 0.46);

  let midBand  = smoothstep(innerCut + 0.022, innerCut + 0.045, vB);
  let highBand = smoothstep(0.66, 0.76, vB) * smoothstep(0.08, 0.36, uT);
  let rimInk   = 1.0 - smoothstep(0.012, 0.028, vB - innerCut);

  // Razor white-hot HDR spine directly along outer cutting edge + tight spear-tip flash
  let whiteCore = smoothstep(0.84, 0.88, vB) * (1.0 - smoothstep(0.972, 0.992, vB)) * smoothstep(0.10, 0.44, uT);
  let tipFlash  = smoothstep(0.72, 0.86, vB) * smoothstep(0.78, 0.97, uT);
  let edgeGlint = smoothstep(0.93, 0.975, vB) * smoothstep(0.44, 0.84, uT) * 0.55;
  let hdrWhite  = mix(vec3<f32>(2.45, 2.35, 2.75), baseCol * 2.6 + vec3<f32>(0.65), 0.32);

  var col = mix(deepCol, vividCol, midBand);
  col = mix(col, highCol, highBand * 0.78);
  col = mix(col, inkCol, clamp(rimInk * 0.62, 0.0, 0.62));
  col = mix(col, hdrWhite, clamp(max(whiteCore, tipFlash * 0.96 + edgeGlint), 0.0, 1.0));

  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(6.0)), alpha);
}
