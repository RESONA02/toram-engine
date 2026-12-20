// --- world/death_gibs.wgsl ---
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

struct GibVertIn {
  @location(0) localPos  : vec3<f32>,
  @location(1) localNorm : vec3<f32>,
  @location(2) posScale  : vec4<f32>, // xyz = world pos, w = uniform scale
  @location(3) rotAndSh  : vec4<f32>, // xyz = euler (rx, ry, rz), w = shapeFlag (0=chunk/bone, 1=fluid blood drop)
  @location(4) sizeXYZ   : vec4<f32>, // xyz = box extents, w = outline thickness mul
  @location(5) colorAlpha: vec4<f32>, // rgb = albedo, a = opacity
};

struct GibVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) worldNorm     : vec3<f32>,
  @location(2) colorAlpha    : vec4<f32>,
  @location(3) fogDepth      : f32,
  @location(4) shapeFlag     : f32,
};

fn gibRotate(v : vec3<f32>, r : vec3<f32>) -> vec3<f32> {
  let cx = cos(r.x);
  let sx = sin(r.x);
  let x1 = v.x;
  let y1 = v.y * cx - v.z * sx;
  let z1 = v.y * sx + v.z * cx;

  let cy = cos(r.y);
  let sy = sin(r.y);
  let x2 = x1 * cy + z1 * sy;
  let y2 = y1;
  let z2 = -x1 * sy + z1 * cy;

  let cz = cos(r.z);
  let sz = sin(r.z);
  return vec3<f32>(x2 * cz - y2 * sz, x2 * sz + y2 * cz, z2);
}

@vertex
fn vsGib(in : GibVertIn) -> GibVertOut {
  // Fluid blood droplets get softly rounded spheroid vertices for organic water-like silhouette
  var pLocal = in.localPos;
  var nLocal = in.localNorm;
  if (in.rotAndSh.w > 0.5) {
    let dirN = normalize(in.localPos);
    pLocal = mix(in.localPos, dirN * 0.58, 0.85);
    nLocal = dirN;
  }

  let scaled = pLocal * in.sizeXYZ.xyz * in.posScale.w;
  let wp = in.posScale.xyz + gibRotate(scaled, in.rotAndSh.xyz);
  let wn = normalize(gibRotate(nLocal, in.rotAndSh.xyz));

  var out : GibVertOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  out.worldNorm = wn;
  out.colorAlpha = in.colorAlpha;
  out.fogDepth = length(u.camPos.xyz - wp);
  out.shapeFlag = in.rotAndSh.w;
  return out;
}

@fragment
fn fsGib(in : GibVertOut) -> @location(0) vec4<f32> {
  let n = normalize(in.worldNorm);
  let sunDir = normalize(u.sunDir.xyz);
  let viewDir = normalize(u.camPos.xyz - in.worldPos);
  let obsidianInk = vec3<f32>(0.071, 0.047, 0.110); // #120c1c Monsoon Eclipse cel-ink
  let crimsonEmber = vec3<f32>(0.863, 0.149, 0.149); // #dc2626
  let amberEmber = vec3<f32>(0.961, 0.620, 0.043);   // #f59e0b
  var col : vec3<f32>;
  var outAlpha = in.colorAlpha.a;

  if (in.shapeFlag > 0.5) {
    // Monsoon Eclipse glossy wet fluid droplet: obsidian-indigo shadow core + crimson-amber ember Fresnel rim
    let ndl = clamp(dot(n, sunDir), 0.0, 1.0);
    let halfVec = normalize(sunDir + viewDir);
    let spec = pow(max(1e-5, dot(n, halfVec)), 42.0);
    let fres = pow(max(1e-5, 1.0 - max(dot(n, viewDir), 0.0)), 2.4);

    let deepCol = mix(obsidianInk, in.colorAlpha.rgb * 0.50, 0.62);
    let brightCol = in.colorAlpha.rgb * 1.15;
    let fluidBody = mix(deepCol, brightCol, ndl * 0.78 + 0.22);
    let rimGlow = mix(crimsonEmber, amberEmber, clamp(fres * 1.1, 0.0, 1.0)) * fres * 0.48;
    let wetSpec = u.lightColor.rgb * spec * 1.15;
    col = fluidBody + rimGlow + wetSpec;
  } else {
    // 3-band Monsoon Eclipse cel-shading (obsidian-indigo shadow + crimson-amber ember rim & fade dissolve)
    let ndl = dot(n, sunDir) * 0.5 + 0.5;
    var shade = 0.62;
    if (ndl > 0.68) {
      shade = 1.05;
    } else if (ndl > 0.42) {
      shade = 0.84;
    }
    let shadowCol = mix(u.shadowTint.rgb, vec3<f32>(0.11, 0.075, 0.18), 0.48);
    let fres = pow(max(1e-5, 1.0 - max(dot(n, viewDir), 0.0)), 3.0);
    let emberRim = mix(crimsonEmber, amberEmber, fres) * fres * 0.34;
    col = in.colorAlpha.rgb * mix(shadowCol, u.lightColor.rgb, shade) + emberRim;

    // Crimson-amber ember dissolve edge as chunks fade out
    if (in.colorAlpha.a < 0.94) {
      let cell = floor(in.worldPos * 14.0);
      let dissolveN = fract(sin(dot(cell, vec3<f32>(12.9898, 78.233, 37.719))) * 43758.5453);
      let thresh = 1.0 - in.colorAlpha.a;
      if (dissolveN < thresh - 0.10) {
        discard;
      }
      let edgeBand = 1.0 - smoothstep(thresh - 0.02, thresh + 0.14, dissolveN);
      let edgeCol = mix(crimsonEmber, amberEmber, smoothstep(0.0, 1.0, edgeBand));
      col = mix(col, edgeCol * 1.65, edgeBand * 0.88);
      outAlpha = clamp(max(in.colorAlpha.a, edgeBand * 0.90), 0.0, 1.0);
    }
  }

  // Aerial perspective fog
  let fogDensity = u.shadowTint.w;
  let fd = in.fogDepth * fogDensity;
  let fogF = clamp(1.0 - exp(-(fd * fd)), 0.0, 0.92);
  col = mix(col, u.fogColor.rgb, fogF);

  return vec4<f32>(col, outAlpha);
}

@vertex
fn vsGibOutline(in : GibVertIn) -> GibVertOut {
  // Delicate thin anime lineart (zero outline on liquid blood droplets so fluid stays silky & wet)
  let isFluid = in.rotAndSh.w > 0.5;
  let outlinePad = select(0.0085 * in.sizeXYZ.w * in.posScale.w, 0.0, isFluid);
  let expanded = in.localPos * in.sizeXYZ.xyz * in.posScale.w + in.localNorm * outlinePad;
  let wp = in.posScale.xyz + gibRotate(expanded, in.rotAndSh.xyz);

  var out : GibVertOut;
  out.clipPos = select(u.viewProj * vec4<f32>(wp, 1.0), vec4<f32>(2.0, 2.0, 2.0, 1.0), isFluid);
  out.worldPos = wp;
  out.worldNorm = vec3<f32>(0.0, 1.0, 0.0);
  out.colorAlpha = vec4<f32>(0.071, 0.047, 0.110, in.colorAlpha.a * 0.92);
  out.fogDepth = length(u.camPos.xyz - wp);
  out.shapeFlag = in.rotAndSh.w;
  return out;
}

@fragment
fn fsGibOutline(in : GibVertOut) -> @location(0) vec4<f32> {
  let fogDensity = u.shadowTint.w;
  let fd = in.fogDepth * fogDensity;
  let fogF = clamp(1.0 - exp(-(fd * fd)), 0.0, 0.92);
  let col = mix(in.colorAlpha.rgb, u.fogColor.rgb, fogF);
  return vec4<f32>(col, in.colorAlpha.a);
}

// ---- Ground Blood / Bone Splatter Decals ----
struct DecalVertIn {
  @location(0) localXZ   : vec2<f32>,
  @location(1) posScale  : vec4<f32>, // xyz = world pos, w = radius
  @location(2) yawSeed   : vec4<f32>, // x = yaw, y = seed, z = stretchZ, w = 0
  @location(3) colorAlpha: vec4<f32>, // rgb = tint, a = opacity
};

struct DecalVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) localUV       : vec2<f32>,
  @location(1) seed          : f32,
  @location(2) colorAlpha    : vec4<f32>,
  @location(3) fogDepth      : f32,
};

@vertex
fn vsDecal(in : DecalVertIn) -> DecalVertOut {
  let r = in.posScale.w;
  let lx = in.localXZ.x * r;
  let lz = in.localXZ.y * r * in.yawSeed.z;
  let cy = cos(in.yawSeed.x);
  let sy = sin(in.yawSeed.x);
  let wx = lx * cy + lz * sy;
  let wz = -lx * sy + lz * cy;
  let wp = in.posScale.xyz + vec3<f32>(wx, 0.0, wz);

  var out : DecalVertOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.localUV = in.localXZ * 2.0; // [-1..1]
  out.seed = in.yawSeed.y;
  out.colorAlpha = in.colorAlpha;
  out.fogDepth = length(u.camPos.xyz - wp);
  return out;
}

@fragment
fn fsDecal(in : DecalVertOut) -> @location(0) vec4<f32> {
  let d = length(in.localUV);
  let ang = atan2(in.localUV.y, in.localUV.x);
  // Stylized organic anime splatter silhouette with delicate outer droplets
  let lobes = 0.72
    + 0.16 * sin(ang * 3.0 + in.seed * 6.28)
    + 0.10 * sin(ang * 5.0 - in.seed * 11.4)
    + 0.07 * cos(ang * 7.0 + in.seed * 3.7);
  let mask = smoothstep(lobes + 0.08, lobes - 0.06, d);
  if (mask <= 0.01) {
    discard;
  }

  let fogDensity = u.shadowTint.w;
  let fd = in.fogDepth * fogDensity;
  let fogF = clamp(1.0 - exp(-(fd * fd)), 0.0, 0.92);
  let obsidianInk = vec3<f32>(0.071, 0.047, 0.110); // #120c1c
  let emberEdge = mix(vec3<f32>(0.863, 0.149, 0.149), vec3<f32>(0.961, 0.620, 0.043), 0.35);
  let rimBand = smoothstep(lobes - 0.16, lobes - 0.02, d) * in.colorAlpha.a;
  let darkCore = mix(mix(obsidianInk, in.colorAlpha.rgb * 0.62, 0.58), in.colorAlpha.rgb, smoothstep(0.0, 0.62, d));
  let rimmed = mix(darkCore, emberEdge, rimBand * 0.28);
  let col = mix(rimmed, u.fogColor.rgb, fogF);

  return vec4<f32>(col, in.colorAlpha.a * mask);
}