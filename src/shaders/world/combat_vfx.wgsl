// --- world/combat_vfx.wgsl ---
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

struct CombatVfxVertIn {
  @location(0) localPos     : vec2<f32>,
  @location(1) uv           : vec2<f32>,
  @location(2) posAndScale  : vec4<f32>, // xyz = world pos, w = scale
  @location(3) dirAndType   : vec4<f32>, // xyz = yaw/roll/pitch (slash) or dir2D/stretch (billboard), w = vfxKind (0=slash, 1=spark, 2=dust)
  @location(4) colorAndLife : vec4<f32>, // rgb = main color, a = progress (slash) or alpha (spark/dust)
};

struct CombatVfxVertOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv            : vec2<f32>,
  @location(1) colorLife     : vec4<f32>,
  @location(2) vfxKind       : f32,
  @location(3) fogDepth      : f32,
  @location(4) slashSeed     : f32,
};

fn vfxHash12(p : vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.x, p.y, p.x) * 0.1031);
  p3 = p3 + vec3<f32>(dot(p3, p3.yzx + vec3<f32>(33.33)));
  return fract((p3.x + p3.y) * p3.z);
}

fn vfxVnoise(p : vec2<f32>) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (vec2<f32>(3.0) - 2.0 * f);
  let a = vfxHash12(i);
  let b = vfxHash12(i + vec2<f32>(1.0, 0.0));
  let c = vfxHash12(i + vec2<f32>(0.0, 1.0));
  let d = vfxHash12(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

@vertex
fn vsMain(in : CombatVfxVertIn) -> CombatVfxVertOut {
  let center = in.posAndScale.xyz;
  let scale = in.posAndScale.w;
  let kind = in.dirAndType.w;

  var wp : vec3<f32>;
  var seedOut = 0.0;

  if (kind < 0.5 || (kind > 4.5 && kind < 7.5)) {
    // 1:1 Stylized Anime Crescent Slash Arc oriented in world space by (yaw, roll, pitch)
    let yaw = in.dirAndType.x;
    let roll = in.dirAndType.y;
    let pitch = in.dirAndType.z;
    seedOut = fract(abs(yaw * 3.17 + roll * 7.13)) * 10.0;

    let lx = in.localPos.x * scale;
    let lz = in.localPos.y * scale;

    // 1) Pitch around X
    let cp = cos(pitch);
    let sp = sin(pitch);
    let x1 = lx;
    let y1 = -lz * sp;
    let z1 = lz * cp;

    // 2) Roll/tilt around Z
    let cr = cos(roll);
    let sr = sin(roll);
    let x2 = x1 * cr - y1 * sr;
    let y2 = x1 * sr + y1 * cr;
    let z2 = z1;

    // 3) Yaw around Y (+Z forward at yaw = 0)
    let cy = cos(yaw);
    let sy = sin(yaw);
    let wx = x2 * cy + z2 * sy;
    let wy = y2;
    let wz = -x2 * sy + z2 * cy;

    wp = center + vec3<f32>(wx, wy, wz);
  } else {
    // Camera-facing billboard extracted from u.viewMat (Hit Sparks, Dust, Teardrop Flame & Curved Anime Ribbons)
    let right = vec3<f32>(u.viewMat[0][0], u.viewMat[1][0], u.viewMat[2][0]);
    let up = vec3<f32>(u.viewMat[0][1], u.viewMat[1][1], u.viewMat[2][1]);
    seedOut = fract(abs(
      center.x * 13.37 + center.y * 29.71 + center.z * 7.53 +
      in.dirAndType.x * 5.19 + in.dirAndType.y * 11.43
    )) * 10.0;

    let useProj3D = (kind > 10.5 && kind < 11.5) || (kind > 9.5 && kind < 10.5 && in.colorAndLife.b > 0.5);
    var dir2 = vec2<f32>(1.0, 0.0);
    var stretch = 1.0;

    if (useProj3D) {
      let raw3 = in.dirAndType.xyz;
      let len3 = length(raw3);
      let unit3 = select(vec3<f32>(0.0, 1.0, 0.0), raw3 / len3, len3 > 0.0001);
      let px = dot(unit3, right);
      let py = dot(unit3, up);
      let pLen = length(vec2<f32>(px, py));
      dir2 = select(vec2<f32>(0.0, 1.0), vec2<f32>(px, py) / pLen, pLen > 0.001);
      stretch = mix(1.30, clamp(len3, 1.25, 5.0), clamp(pLen, 0.0, 1.0));
    } else {
      let d2 = in.dirAndType.xy;
      let dLen = length(d2);
      dir2 = select(vec2<f32>(1.0, 0.0), d2 / dLen, dLen > 0.0001);
      stretch = select(1.0, max(1.0, in.dirAndType.z), kind < 1.5 || (kind > 7.5 && kind < 10.5));
    }

    let lx = in.localPos.x * scale * stretch;
    let ly = in.localPos.y * scale;
    let rx = lx * dir2.x - ly * dir2.y;
    let ry = lx * dir2.y + ly * dir2.x;

    wp = center + right * rx + up * ry;
  }

  let toCam = u.camPos.xyz - wp;

  var out : CombatVfxVertOut;
  out.clipPos = u.viewProj * vec4<f32>(wp, 1.0);
  out.uv = in.uv;
  out.colorLife = in.colorAndLife;
  out.vfxKind = kind;
  out.fogDepth = length(toCam);
  out.slashSeed = seedOut;
  return out;
}

@fragment
fn fsMain(in : CombatVfxVertOut) -> @location(0) vec4<f32> {
  let p = (in.uv - vec2<f32>(0.5)) * 2.0;
  let distFade = 1.0 - smoothstep(42.0, 82.0, in.fogDepth);

  if (in.vfxKind < 0.5) {
    // 0: 1:1 Reference ANIME_SLASH_FRAG (whip-in/out crescent, hollow cutout, inner ribbon, crown flare, dissolve)
    let r = length(p);
    if (r < 0.64 || r > 1.0) { discard; }

    // Polar unwrap across wide detached outer crescent arc (arcSpan = PI * 1.24 centered on +Y forward)
    let ang = atan2(p.x, p.y); // -PI..PI, 0 = forward
    let halfArc = 3.14159265 * 0.62;
    let uRaw = (ang + halfArc) / (halfArc * 2.0);
    if (uRaw < 0.0 || uRaw > 1.0) { discard; }

    let vRaw = clamp((r - 0.64) / 0.36, 0.0, 1.0);
    let prog = clamp(in.colorLife.a, 0.0, 1.0);
    let uSeed = in.slashSeed;

    let head = smoothstep(0.0, 0.30, prog) * 1.04;
    let tail = smoothstep(0.14, 0.94, prog) * 0.96;
    let span = max(0.08, head - tail);
    let lu = (uRaw - tail) / span;
    if (lu < 0.0 || lu > 1.0) { discard; }

    let nFlow = vfxVnoise(vec2<f32>(lu * 7.5 - prog * 5.0 + uSeed, vRaw * 4.5));
    let nFine = vfxVnoise(vec2<f32>(lu * 19.0 - prog * 8.0 + uSeed * 2.1, vRaw * 9.0));
    let tipSpike = smoothstep(0.80, 1.0, lu) * (0.12 * sin(vRaw * 22.0 + uSeed * 6.0) + 0.08 * nFine);
    let v = clamp(vRaw + tipSpike * (1.0 - prog * 0.65), 0.0, 1.0);

    // 1. Primary outer razor-crescent blade arc (narrow & sharp)
    let outerWidth = smoothstep(0.0, 0.38, lu) * (1.0 - smoothstep(0.84, 1.0, lu));
    let outerEdgeMin = mix(0.92, 0.62, outerWidth) - nFlow * 0.035;
    let outerEdgeMax = 0.982 + 0.014 * sin(lu * 12.0 + uSeed);
    let outerBand = smoothstep(outerEdgeMin - 0.008, outerEdgeMin + 0.007, v)
                  * (1.0 - smoothstep(outerEdgeMax - 0.009, outerEdgeMax + 0.005, v));

    // 2. Slim hair-thin secondary inner crescent line
    let innerWidth = smoothstep(0.12, 0.50, lu) * (1.0 - smoothstep(0.60, 0.88, lu));
    let cutoutCenter = 0.54 + 0.03 * sin(lu * 9.0 + uSeed);
    let cutout = (1.0 - smoothstep(0.008, 0.024, abs(v - cutoutCenter))) * smoothstep(0.22, 0.62, lu) * (1.0 - prog * 0.25);
    let innerEdgeMin = 0.34 + (1.0 - innerWidth) * 0.22;
    let innerRibbon = smoothstep(innerEdgeMin - 0.008, innerEdgeMin + 0.008, v)
                    * (1.0 - smoothstep(innerEdgeMin + 0.055, innerEdgeMin + 0.085, v))
                    * smoothstep(0.08, 0.32, lu) * (1.0 - smoothstep(0.66, 0.90, lu))
                    * (0.62 + 0.38 * nFine);

    // 3. Focused tight crown flare at leading spear tip
    let crown = smoothstep(0.84, 0.96, lu) * (1.0 - smoothstep(0.955, 1.0, lu))
              * smoothstep(0.56, 0.78, v) * (1.0 - smoothstep(0.84, 1.0, v))
              * (0.55 + 0.55 * abs(sin(v * 26.0 + uSeed * 4.0)));

    // 4. Crisp speed-streaks & sharp tail-end dissolve
    let streakLines = smoothstep(0.52, 0.78, vfxVnoise(vec2<f32>(lu * 28.0 - prog * 4.5 + uSeed, v * 16.0)));
    let dissolveAmt = smoothstep(0.48, 0.95, prog);
    let dissolveMask = mix(1.0, smoothstep(dissolveAmt * 0.88, dissolveAmt * 0.88 + 0.12, nFine * 0.65 + streakLines * 0.55), dissolveAmt);

    let shape = clamp((outerBand * (1.0 - cutout * 0.85) + innerRibbon * 0.42 + crown * 0.88) * dissolveMask, 0.0, 1.0);

    // 5. Crisp white-hot razor core tightly confined to leading edge
    let coreFade = 1.0 - smoothstep(0.28, 0.76, prog);
    let coreMask = smoothstep(0.76, 0.88, v) * (1.0 - smoothstep(0.93, 0.99, v))
                 * smoothstep(0.32, 0.80, lu) * (1.0 - smoothstep(0.90, 1.0, lu))
                 * (1.0 - cutout * 0.55) * coreFade;
    let whiteCore = smoothstep(0.26, 0.44, coreMask + crown * 0.52 * coreFade);

    // 6. Minimal tight rim halo (no foggy wash)
    let halo = smoothstep(0.64, 0.88, v) * (1.0 - smoothstep(0.88, 1.0, v))
             * smoothstep(0.05, 0.34, lu) * (1.0 - smoothstep(0.78, 1.0, lu))
             * 0.06 * (1.0 - dissolveAmt * 0.92);

    let alpha = clamp((shape * 0.94 + halo) * 0.90 * (1.0 - smoothstep(0.72, 1.0, prog)) * distFade, 0.0, 0.94);
    if (alpha < 0.015) { discard; }

    // Harmonic cool-indigo edge shading (replaces muddy magenta tint on silver/cyan Dual Swords)
    let colEdge = in.colorLife.rgb * vec3<f32>(0.42, 0.58, 0.88);
    let colMid  = clamp(in.colorLife.rgb * 1.08, vec3<f32>(0.0), vec3<f32>(1.0));
    var col = mix(colEdge, colMid, clamp(shape * 0.84 + streakLines * 0.30, 0.0, 1.0));
    col = mix(col, vec3<f32>(1.0, 0.99, 1.0), clamp(whiteCore * 0.92, 0.0, 1.0));
    col = col * (0.95 + 0.07 * sin(prog * 3.14159));
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), alpha);
  }

  let life = clamp(in.colorLife.a, 0.0, 1.0);

  if (in.vfxKind < 1.5) {
    // 1: Sharpened 4-Point Anime Hit Spark Star + Subtle Dark-Indigo Cel-Ink Contrast Rim
    let r = length(p);
    let hNeedle = exp(-abs(p.y) * 21.0) * exp(-abs(p.x) * 2.55);
    let vNeedle = exp(-abs(p.x) * 21.0) * exp(-abs(p.y) * 2.55);
    let d1 = abs(p.x - p.y) * 0.7071;
    let d2 = abs(p.x + p.y) * 0.7071;
    let diagGlint = (exp(-d1 * 23.0) + exp(-d2 * 23.0)) * exp(-r * 5.0) * 0.48;
    let core = exp(-dot(p, p) * 34.0);
    let flare = hNeedle * 1.28 + vNeedle * 1.08 + diagGlint + core * 1.38;

    // Subtle dilated envelope for dark-indigo cel-ink micro-contrast rim on bright daylight grass
    let hRim = exp(-abs(p.y) * 12.0) * exp(-abs(p.x) * 2.1);
    let vRim = exp(-abs(p.x) * 12.0) * exp(-abs(p.y) * 2.1);
    let dRim = (exp(-d1 * 14.0) + exp(-d2 * 14.0)) * exp(-r * 4.2) * 0.36;
    let cRim = exp(-dot(p, p) * 16.0);
    let rimEnv = hRim * 1.1 + vRim * 0.95 + dRim + cRim * 1.0;

    let inkMask = smoothstep(0.18, 0.34, rimEnv);
    let brightMask = smoothstep(0.32, 0.56, flare);
    let inkCol = vec3<f32>(0.071, 0.047, 0.110); // #120c1c cel-ink indigo
    let sparkCol = mix(in.colorLife.rgb, vec3<f32>(1.0, 0.98, 0.94), clamp(core * 1.35 + hNeedle * 0.25, 0.0, 1.0));
    let col = mix(inkCol, sparkCol, brightMask);
    let alpha = clamp(max(flare, inkMask * 0.62) * life * distFade, 0.0, 1.0);
    if (alpha < 0.01) { discard; }
    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), alpha);
  }

  if (in.vfxKind < 2.5) {
    // 2: Soft Circular Ground Dust Puff (direct clamped sRGB)
    let d = length(p);
    let puff = smoothstep(1.0, 0.15, d);
    let alpha = clamp(puff * puff * life * distFade, 0.0, 1.0);
    if (alpha < 0.01) { discard; }
    return vec4<f32>(clamp(in.colorLife.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), alpha);
  }

  if (in.vfxKind < 3.5) {
    // 3: DS3 Moonlight Charge Swirl (HDR teal/cyan vortex pulled toward blade)
    let r = length(p);
    if (r > 1.0) { discard; }
    let ang = atan2(p.y, p.x);
    let swirl = 0.5 + 0.5 * sin(ang * 3.0 + r * 9.0 - life * 12.0);
    let ring = smoothstep(1.0, 0.18, r) * (0.45 + 0.55 * swirl);
    let core = exp(-r * r * 6.5);
    let alpha = clamp((ring * 0.72 + core * 0.90) * life * distFade, 0.0, 1.0);
    if (alpha < 0.015) { discard; }
    let col = mix(in.colorLife.rgb, vec3<f32>(0.88, 1.0, 1.0), clamp(core * 1.1, 0.0, 1.0));
    return vec4<f32>(col * 1.9, alpha);
  }

  if (in.vfxKind < 4.5) {
    // 4: DS3 Moonlight Release Starburst Flash (razor cross-flare + shock ring + white-emerald core)
    let r = length(p);
    if (r > 1.0) { discard; }
    let hBeam = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 1.65);
    let vBeam = exp(-abs(p.x) * 14.0) * exp(-abs(p.y) * 1.65);
    let ringD = r - (1.0 - life) * 0.88;
    let ring = exp(-(ringD * ringD) * 42.0);
    let core = exp(-r * r * 12.0);
    let flare = hBeam * 1.45 + vBeam * 1.15 + ring * 1.05 + core * 1.95;
    let alpha = clamp(flare * life * distFade, 0.0, 1.0);
    if (alpha < 0.015) { discard; }
    let col = mix(in.colorLife.rgb, vec3<f32>(0.94, 0.88, 1.00), clamp(core * 1.4 + hBeam * 0.55, 0.0, 1.0));
    return vec4<f32>(col * 3.2, alpha);
  }

  if (in.vfxKind < 5.5) {
    // 5: DS3 Moonlight Traveling Horizontal Crescent Wave (world-space XZ quad, wide layered HDR cyan bloom)
    let bow = p.y - (1.0 - p.x * p.x) * 0.46;
    let edgeD = bow - 0.16;
    let edge = exp(-(edgeD * edgeD) * 20.0) * smoothstep(1.0, 0.05, abs(p.x));
    let wakeNoise = vfxVnoise(vec2<f32>(p.x * 5.2, p.y * 6.5 - life * 9.0));
    let wake = smoothstep(-0.78, 0.24, bow) * (1.0 - smoothstep(0.18, 0.44, bow)) * smoothstep(1.0, 0.10, abs(p.x)) * (0.52 + 0.48 * wakeNoise);
    let shape = clamp(edge * 1.55 + wake * 0.90, 0.0, 1.0);
    let alpha = clamp(shape * life * distFade, 0.0, 1.0);
    if (alpha < 0.015) { discard; }
    let col = mix(in.colorLife.rgb, vec3<f32>(0.94, 0.88, 1.00), clamp(edge * 1.25, 0.0, 1.0));
    return vec4<f32>(col * 2.45, alpha);
  }

  if (in.vfxKind < 6.5) {
    // 6: Monsoon Eclipse World-Space Ground Shockwave Ring
    // Obsidian Ink Outer Crack Ring + Crimson-Amber/Violet Super-Heated Inner Fracture Rim + Sumi-e Brush Rays
    let r = length(p);
    if (r > 1.0) { discard; }
    let prog = 1.0 - life;
    let dirN = p / max(r, 0.001);
    let ang = atan2(p.y, p.x);

    let crackNoise = 0.55 * vfxVnoise(dirN * 3.8 + vec2<f32>(in.slashSeed, r * 4.8 - prog * 3.0))
                   + 0.45 * vfxVnoise(p * 7.2 - dirN * prog * 2.6 + vec2<f32>(in.slashSeed * 1.7));
    let brushAngular = vfxVnoise(vec2<f32>(ang * 5.2 + in.slashSeed * 2.3, r * 3.6 - prog * 1.8));
    let brushFine = vfxVnoise(vec2<f32>(ang * 13.5 - in.slashSeed * 1.4, r * 8.2));

    let rad1 = 0.16 + prog * 0.76;
    let wobble = (brushAngular - 0.5) * 0.055;
    let d1 = (r + wobble - rad1) * 12.5;
    let ring1 = exp(-(d1 * d1)) * (0.76 + 0.34 * crackNoise);

    // Outer Obsidian Ink ring framing the shockwave crest for daylight grass/dirt pop
    let dInk = (r + wobble * 1.15 - (rad1 + 0.045)) * 10.5;
    let ringInkOuter = exp(-(dInk * dInk)) * (0.72 + 0.40 * brushFine);

    // Super-heated inner fracture lip just inside primary ring
    let dHot = (r + wobble * 0.85 - (rad1 - 0.032)) * 18.0;
    let ringHotInner = exp(-(dHot * dHot)) * (0.85 + 0.25 * crackNoise);

    // Secondary echo ring
    let rad2 = 0.06 + prog * 0.54;
    let d2 = (r - rad2) * 15.5;
    let ring2 = exp(-(d2 * d2)) * 0.62 * life;

    // Crisp procedural Sumi-e brush crack rays radiating outward
    let rayBand = smoothstep(0.54, 0.76, brushAngular * 0.68 + brushFine * 0.48);
    let rayTaper = smoothstep(1.0, 0.20, r) * smoothstep(0.06, 0.24, r) * smoothstep(rad1 + 0.16, rad1 - 0.08, r);
    let inkRays = rayBand * rayTaper * (0.68 + 0.32 * smoothstep(0.35, 0.85, crackNoise));
    let emberRays = smoothstep(0.68, 0.90, brushAngular * 0.60 + crackNoise * 0.55) * rayTaper;

    let inkMask = clamp(ringInkOuter * 1.12 + inkRays * 0.92, 0.0, 1.0);
    let energyMask = clamp(ring1 * 1.25 + ringHotInner * 1.15 + ring2 * 1.05 + emberRays * 0.78, 0.0, 1.0);
    let outerFade = smoothstep(1.0, 0.78, r);
    let shape = clamp(max(inkMask * 0.88, energyMask), 0.0, 1.0) * outerFade;
    let alpha = clamp(shape * pow(max(1e-5, life), 0.72) * distFade, 0.0, 0.96);
    if (alpha < 0.015) { discard; }

    let obsidianInk = vec3<f32>(0.071, 0.047, 0.110); // #120c1c cel-ink
    let crimsonEmber = vec3<f32>(0.863, 0.149, 0.149); // #dc2626
    let amberEmber = vec3<f32>(0.961, 0.620, 0.043);   // #f59e0b
    let emberGrad = mix(crimsonEmber, amberEmber, clamp(ringHotInner * 1.25 + emberRays * 0.5, 0.0, 1.0));
    let violetCrest = mix(in.colorLife.rgb, vec3<f32>(0.92, 0.86, 1.00), clamp(ring1 * 0.75, 0.0, 1.0));

    let hotCol = mix(violetCrest, emberGrad, clamp(ringHotInner * 0.72 + emberRays * 0.55, 0.0, 1.0));
    let col = mix(obsidianInk, hotCol, smoothstep(0.18, 0.62, energyMask)) * mix(1.0, 1.85, clamp(energyMask, 0.0, 1.0));
    return vec4<f32>(col, alpha);
  }

  if (in.vfxKind < 7.5) {
    // 7: Monsoon Eclipse World-Space Forward Piercing Thrust Cone (cel-banded wind rings + Sumi-e ink edge taper)
    let prog7 = 1.0 - life;
    let fwdMask = smoothstep(-0.92, -0.28, p.y) * (1.0 - smoothstep(0.64, 1.0, p.y));
    let coneW = max(0.055, (0.98 - p.y) * 0.36);
    let coneNoise = vfxVnoise(vec2<f32>(p.y * 9.5 - prog7 * 6.0, sign(p.x) * 3.1 + in.slashSeed));
    let lanceRatio = max(1e-5, abs(p.x) / coneW);
    let lance = exp(-pow(lanceRatio, 1.75) * 3.8) * fwdMask;

    // Sumi-e ink edge taper along the outer cone border
    let edgeDist = abs(lanceRatio - 0.88 + (coneNoise - 0.5) * 0.14);
    let inkEdge = (1.0 - smoothstep(0.04, 0.22, edgeDist)) * fwdMask * smoothstep(-0.85, -0.10, p.y);

    // Crisp cel-banded pressure wind rings sweeping forward
    let needle = exp(-abs(p.x) * 20.0) * smoothstep(-0.85, 0.15, p.y) * (1.0 - smoothstep(0.76, 1.0, p.y));
    let shockD = p.y - (-0.36 + prog7 * 1.06);
    let ringS = (1.0 - smoothstep(0.045, 0.095, abs(shockD))) * exp(-abs(p.x) * 3.1) * smoothstep(1.0, 0.18, abs(p.x));
    let shockD2 = p.y - (-0.62 + prog7 * 0.88);
    let ringS2 = (1.0 - smoothstep(0.032, 0.072, abs(shockD2))) * exp(-abs(p.x) * 4.0) * smoothstep(0.95, 0.20, abs(p.x)) * 0.72;

    let energy7 = clamp(lance * 0.92 + needle * 1.20 + ringS * 0.96 + ringS2 * 0.80, 0.0, 1.0);
    let shape7 = clamp(max(energy7, inkEdge * 0.82), 0.0, 1.0);
    let alpha7 = clamp(shape7 * pow(max(1e-5, life), 0.76) * distFade, 0.0, 0.94);
    if (alpha7 < 0.015) { discard; }

    let ink7 = vec3<f32>(0.071, 0.047, 0.110); // #120c1c cel-ink
    let windBand = mix(in.colorLife.rgb, vec3<f32>(0.961, 0.620, 0.043), clamp(ringS * 0.42 + ringS2 * 0.28, 0.0, 1.0));
    let core7 = mix(windBand, vec3<f32>(1.0, 0.99, 0.96), clamp(needle * 0.88 + ringS * 0.36, 0.0, 1.0));
    let col7 = mix(ink7, core7, smoothstep(0.14, 0.46, energy7)) * mix(1.0, 1.70, clamp(energy7, 0.0, 1.0));
    return vec4<f32>(col7, alpha7);
  }

  if (in.vfxKind < 8.5) {
    // 8: Additive Curved-Taper Anime Hit-Cut Core + Silk Speed-Streaks + 4-Point Center Star + Micro-Glints
    let life8 = clamp(in.colorLife.a, 0.0, 1.0);
    let py8 = p.y - 0.045 * sin(p.x * 3.14159265);
    let taper8 = pow(max(1e-5, 1.0 - abs(p.x)), 0.78);
    let bladeH8 = (0.045 + 0.145 * pow(max(1e-5, life8), 0.65)) * taper8;
    let innerMask = 1.0 - smoothstep(bladeH8 * 0.55, bladeH8 * 1.05, abs(py8));
    let spine = (1.0 - smoothstep(bladeH8 * 0.12, bladeH8 * 0.42, abs(py8))) * taper8;
    let speedGrain = 0.72 + 0.38 * vfxVnoise(vec2<f32>(p.x * 18.0 - life8 * 5.0, py8 * 32.0));
    let starH = exp(-abs(py8) * 28.0) * exp(-abs(p.x) * 3.2);
    let starV = exp(-abs(p.x) * 24.0) * exp(-abs(py8) * 4.5);
    let starCenter = (starH * 0.95 + starV * 0.78 + exp(-dot(vec2<f32>(p.x, py8), vec2<f32>(p.x, py8)) * 34.0)) * life8;
    let glintN = smoothstep(0.76, 0.94, vfxVnoise(vec2<f32>(p.x * 26.0 + in.slashSeed, py8 * 16.0)))
               * (1.0 - smoothstep(bladeH8 * 0.8, bladeH8 * 2.2, abs(py8))) * taper8 * life8;
    let shape8 = clamp(innerMask * speedGrain * 0.88 + spine * 0.92 + starCenter * 0.85 + glintN * 0.75, 0.0, 1.0);
    let alpha8 = clamp(shape8 * life8 * distFade, 0.0, 1.0);
    if (alpha8 < 0.01) { discard; }
    let pearl8 = mix(in.colorLife.rgb, vec3<f32>(0.90, 0.93, 1.0), 0.55);
    let col8 = mix(pearl8, vec3<f32>(1.0, 1.0, 1.0), clamp(spine * 0.85 + starCenter * 0.7 + glintN * 0.6, 0.0, 1.0)) * 1.95;
    return vec4<f32>(min(col8, vec3<f32>(5.2)), alpha8);
  }

  if (in.vfxKind < 9.5) {
    // 9: Alpha-Blended Crisp Anime Lineart + Ink Speed-Scratches + Subtle Cel Inner Shadow
    let life9 = clamp(in.colorLife.a, 0.0, 1.0);
    let py9 = p.y - 0.045 * sin(p.x * 3.14159265);
    let taper9 = pow(max(1e-5, 1.0 - abs(p.x)), 0.75);
    let bladeH9 = (0.055 + 0.165 * pow(max(1e-5, life9), 0.62)) * taper9;
    let endFade9 = smoothstep(1.0, 0.04, abs(p.x));
    let outerEnv = 1.0 - smoothstep(bladeH9 + 0.005, bladeH9 + 0.022, abs(py9));
    let innerCut = 1.0 - smoothstep(max(0.003, bladeH9 - 0.016), max(0.007, bladeH9 - 0.003), abs(py9));
    let lineart = clamp(outerEnv - innerCut * 0.86, 0.0, 1.0) * endFade9;

    // Flanking dry-brush ink speed-scratches & dark flecks
    let flankDist = abs(abs(py9) - bladeH9 * 1.65);
    let scratchNoise = vfxVnoise(vec2<f32>(p.x * 16.0 + in.slashSeed * 2.1, py9 * 22.0));
    let scratches = (1.0 - smoothstep(0.004, 0.018, flankDist)) * smoothstep(0.50, 0.80, scratchNoise) * endFade9 * 0.55;
    let inkFlecks = smoothstep(0.78, 0.92, vfxVnoise(vec2<f32>(p.x * 24.0 - in.slashSeed, py9 * 18.0)))
                  * (1.0 - smoothstep(bladeH9 * 1.1, bladeH9 * 2.6, abs(py9))) * endFade9 * 0.62;

    let innerShadow = innerCut * endFade9 * 0.22;
    let inkAmt = clamp(lineart * 0.96 + scratches + inkFlecks, 0.0, 0.96);
    let alpha9 = clamp(max(inkAmt, innerShadow) * life9 * distFade, 0.0, 0.96);
    if (alpha9 < 0.015) { discard; }
    let col9 = mix(vec3<f32>(0.10, 0.12, 0.18), vec3<f32>(0.025, 0.028, 0.038), smoothstep(0.10, 0.45, inkAmt));
    return vec4<f32>(col9, alpha9);
  }

  if (in.vfxKind < 10.5) {
    // 10: Hollow-Center Crisp 2D Shifting Circular Flame-Crown Ring (Alpha-Blended, ZERO Fuzzy Glow)
    // Frames the 3D displaced fireball sphere cleanly without covering the middle.
    // colorLife = (superheat, compress, mode [0=charge crown, 1=flight rear-biased crown], alpha)
    let superheat = clamp(in.colorLife.r, 0.0, 1.0);
    let compress  = clamp(in.colorLife.g, 0.0, 1.0);
    let mode      = clamp(in.colorLife.b, 0.0, 1.0);
    let alphaIn   = clamp(in.colorLife.a, 0.0, 1.0);
    let seed      = in.slashSeed;

    let speedMul = 1.0 + compress * 0.35 + superheat * 0.45;
    let t10 = u.playerPos.w * (0.90 * speedMul);
    // Gentle snapped sakuga cadence so flame tongues lick heavily instead of sawblade spinning
    let snapT = floor(u.playerPos.w * (7.0 + superheat * 4.0)) / (7.0 + superheat * 4.0);

    // Always centered circular crown (zero teardrop offset in flight mode)
    let q = p;
    let r = length(q);
    if (r > 0.99) { discard; }
    let ang = atan2(q.y, q.x);

    // High-frequency vibration / contraction with compress & superheat
    let tremor = (sin(u.playerPos.w * 72.0 + ang * 4.0 + seed) * 0.55
                + cos(u.playerPos.w * 97.0 - seed * 2.3) * 0.45)
                * (0.020 * compress + 0.032 * superheat);

    // Inner hollow cutout strictly preserves clear view of the 3D displaced sphere
    let nInner = vfxVnoise(vec2<f32>(ang * 3.8 + snapT * 2.1 + seed, r * 3.2 - t10 * 1.2));
    let innerCut = mix(0.57, 0.52, compress) + (nInner - 0.5) * 0.045 + tremor * 0.45;
    if (r < innerCut) { discard; }

    // Slowly licking 2D cel flame crests around the perimeter
    let spinAng = ang - snapT * mix(0.65, 0.32, mode) + seed;
    let nSwirl = vfxVnoise(vec2<f32>(spinAng * 3.2, r * 5.0 - t10 * 1.15 + seed));
    let nJagged = vfxVnoise(vec2<f32>(ang * 7.5 + t10 * 0.85 + seed * 1.7, r * 8.0 - t10 * 1.25));

    let crestWave = abs(sin(spinAng * 6.0 + nSwirl * 2.4));
    let spikeWave = pow(max(0.0, sin(spinAng * 9.0 - nJagged * 2.2) * 0.5 + 0.5), 1.6);
    let crestAmp = mix(0.24, 0.16, compress) * (0.42 + 0.58 * crestWave) + spikeWave * 0.11;
    let rearBias = 0.0;

    let outerRad = mix(0.68, 0.62, compress) + crestAmp + rearBias + tremor;
    let sdfOuter = r - outerRad - (nJagged - 0.5) * 0.065;

    // Sharp negative-space cel cutouts carved between outer flame crests
    let cutNoise = vfxVnoise(vec2<f32>(ang * 6.8 - t10 * 1.05 + seed * 2.1, r * 7.5));
    let cutZone = smoothstep(innerCut + 0.08, outerRad, r);
    let sdfCut = select(sdfOuter, max(sdfOuter, 0.050 - (cutNoise - 0.60) * 0.22), cutZone > 0.25 && cutNoise > 0.60);

    // Hard-edged ring mask (zero soft radial glow)
    let outerMask = 1.0 - smoothstep(-0.018, 0.018, sdfCut);
    let innerMask = smoothstep(innerCut, innerCut + 0.018, r);
    let mask = outerMask * innerMask;
    if (mask < 0.04) { discard; }

    let outerDepth = clamp(-sdfCut, 0.0, 0.45);
    let ringFrac = clamp((r - innerCut) / max(outerRad - innerCut, 0.05), 0.0, 1.0);

    // Crisp cel ramp: #1e0604 ink rim -> crimson -> vermilion-orange -> sun-gold (+ warm gold/cream inner lip flicker)
    let cInk      = vec3<f32>(0.118, 0.024, 0.016); // #1e0604
    let cCrimson  = vec3<f32>(0.839, 0.129, 0.102); // #d6211a
    let cOrange   = vec3<f32>(1.000, 0.361, 0.102); // #ff5c1a
    let cGold     = vec3<f32>(1.000, 0.800, 0.220); // #ffcc38
    let cLipGold  = vec3<f32>(1.000, 0.886, 0.416); // #ffe26a warm bright gold
    let cLipCream = vec3<f32>(1.000, 0.957, 0.769); // #fff4c4 warm cream

    let bandVal = (1.0 - ringFrac) + (nSwirl - 0.5) * 0.16;
    var col10 = cInk;
    col10 = mix(col10, cCrimson, smoothstep(0.022, 0.046, outerDepth));
    col10 = mix(col10, cOrange,  smoothstep(0.32, 0.38, bandVal));
    col10 = mix(col10, cGold,    smoothstep(0.68, 0.75, bandVal));

    // Subtle crisp warm gold/cream inner lip flicker at high superheat
    if (superheat > 0.15) {
      let shAmt = smoothstep(0.15, 0.65, superheat);
      let lipNoise = vfxVnoise(vec2<f32>(ang * 8.0 + u.playerPos.w * 12.0, seed * 3.1));
      let lipW = mix(0.045, 0.10, shAmt) * (0.65 + 0.55 * lipNoise);
      let lipBand = 1.0 - smoothstep(innerCut + lipW * 0.55, innerCut + lipW, r);
      let lipCore = 1.0 - smoothstep(innerCut + lipW * 0.18, innerCut + lipW * 0.48, r);
      col10 = mix(col10, cLipGold,  lipBand * shAmt * 0.92);
      col10 = mix(col10, cLipCream, lipCore * shAmt * 0.95);
    }

    let alpha10 = clamp(mask * alphaIn * distFade * 0.94, 0.0, 0.94);
    if (alpha10 < 0.03) { discard; }
    return vec4<f32>(clamp(col10, vec3<f32>(0.0), vec3<f32>(1.18)), alpha10);
  }

  if (in.vfxKind < 11.5) {
    // 11: Crisp Curved Anime Energy Ribbon (Alpha-Blended, Inward Charge Suction & Comet Wake)
    let t11 = u.playerPos.w * 3.6;
    let seed11 = in.slashSeed;
    let curveAmp = 0.17 + 0.09 * sin(seed11 * 1.7);
    let curveY = curveAmp * sin(p.x * 3.14159265 + seed11 * 2.3) * (1.0 - p.x * p.x);
    let dy11 = abs(p.y - curveY);

    // Asymmetric razor taper: sharp leading tip (+p.x pulled into palm), whipping tail (-p.x)
    let bodyTaper = pow(max(0.0, 1.0 - abs(p.x)), 0.68);
    let headTaper = smoothstep(1.0, 0.52, p.x);
    let tailTaper = smoothstep(-1.0, -0.35, p.x);
    let halfH = (0.042 + 0.135 * bodyTaper) * headTaper * tailTaper;

    let ribOuter = 1.0 - smoothstep(halfH - 0.012, halfH + 0.016, dy11);
    if (ribOuter < 0.02) { discard; }

    // Fast scrolling speed-cut notch along the ribbon body
    let cut11 = vfxVnoise(vec2<f32>(p.x * 8.0 - t11 * 2.8 + seed11 * 3.1, p.y * 10.0));
    let innerBand = 1.0 - smoothstep(halfH * 0.42, halfH * 0.72, dy11);
    let spine11 = (1.0 - smoothstep(halfH * 0.08, halfH * 0.30, dy11)) * smoothstep(0.28, 0.55, cut11);

    let rimCol11 = vec3<f32>(0.141, 0.024, 0.016); // #240604 crisp cel-ink edge
    var col11 = mix(rimCol11, in.colorLife.rgb, smoothstep(0.10, 0.48, innerBand));
    col11 = mix(col11, vec3<f32>(0.96, 0.99, 1.0), spine11 * 0.85);

    let alpha11 = clamp(ribOuter * life * distFade * 0.94, 0.0, 0.94);
    if (alpha11 < 0.02) { discard; }
    return vec4<f32>(clamp(col11, vec3<f32>(0.0), vec3<f32>(1.25)), alpha11);
  }

  // 12: Crisp Anime Cel Impact Smoke Cloud Puff (Alpha-Blended, ZERO Soft Fog)
  let seed12 = in.slashSeed;
  let t12 = u.playerPos.w * 0.85;
  let sA = seed12 * 1.37;
  let sB = seed12 * 2.91;

  // 4 overlapping animated lobes forming a chunky billowing 2D anime smoke silhouette
  let rotAng = seed12 * 0.628318;
  let ca = cos(rotAng);
  let sa = sin(rotAng);
  let pr = vec2<f32>(p.x * ca - p.y * sa, p.x * sa + p.y * ca);

  let drift1 = vec2<f32>(sin(t12 * 1.4 + sA), cos(t12 * 1.1 + sB)) * 0.045;
  let drift2 = vec2<f32>(cos(t12 * 1.7 + sB), sin(t12 * 1.3 + sA)) * 0.055;

  let c0 = vec2<f32>(-0.18,  0.14) + drift1;
  let c1 = vec2<f32>( 0.22,  0.08) - drift1 * 0.8;
  let c2 = vec2<f32>(-0.04, -0.20) + drift2;
  let c3 = vec2<f32>( 0.10,  0.26) - drift2 * 0.65;

  let r0 = 0.40 + 0.05 * sin(sA + t12 * 1.2);
  let r1 = 0.36 + 0.05 * cos(sB - t12 * 1.5);
  let r2 = 0.34 + 0.04 * sin(sB + t12 * 0.9);
  let r3 = 0.28 + 0.04 * cos(sA + t12 * 1.8);

  let d0 = length(pr - c0) - r0;
  let d1 = length(pr - c1) - r1;
  let d2 = length(pr - c2) - r2;
  let d3 = length(pr - c3) - r3;

  // Mild edge warp so puffs look hand-drawn instead of geometric circles
  let warpN = vfxVnoise(pr * 3.8 + vec2<f32>(seed12, t12 * 0.4)) - 0.5;
  var sdf12 = min(min(d0, d1), min(d2, d3)) + warpN * 0.075;

  // Crisp negative-space cel hole erosion near end of life (life < 0.45)
  let erodeAmt = smoothstep(0.45, 0.04, life);
  if (erodeAmt > 0.01) {
    let holeN = vfxVnoise(pr * 4.6 + vec2<f32>(seed12 * 2.3, -seed12 * 1.1));
    let holeD = (holeN - (0.30 + erodeAmt * 0.56)) * 0.32;
    sdf12 = max(sdf12, -holeD);
  }

  // Hard-edged cel outer silhouette (zero soft radial fog)
  let mask12 = 1.0 - smoothstep(-0.022, 0.022, sdf12);
  if (mask12 < 0.04) { discard; }

  // Stepped cel shading palette
  let cInk12    = vec3<f32>(0.078, 0.063, 0.086); // #141016 cel-ink outline
  let cShadow12 = vec3<f32>(0.141, 0.122, 0.153); // #241f27 dark charcoal shadow
  let cMid12    = vec3<f32>(0.282, 0.243, 0.275); // #483e46 mid ash
  let cHigh12   = vec3<f32>(0.416, 0.369, 0.392); // #6a5e64 lit upper-lobe highlight
  let cEmber12  = vec3<f32>(0.878, 0.353, 0.133); // #e05a22 warm ember under-light

  let depth12 = clamp(-sdf12, 0.0, 0.45);
  let lobeLit = clamp(p.y * 0.92 - p.x * 0.28 + 0.48 + warpN * 0.28, 0.0, 1.0);

  // Outer ink rim -> charcoal shadow -> mid ash -> upper highlight
  var col12 = cInk12;
  col12 = mix(col12, cShadow12, smoothstep(0.032, 0.056, depth12));
  col12 = mix(col12, cMid12,    smoothstep(0.38, 0.45, lobeLit) * smoothstep(0.042, 0.064, depth12));
  col12 = mix(col12, cHigh12,   smoothstep(0.68, 0.75, lobeLit) * smoothstep(0.052, 0.078, depth12));

  // Warm ember under-light on bottom/inner lobe, fading out as life decays
  let emberLife = smoothstep(0.18, 0.78, life);
  let underMask = smoothstep(-0.08, -0.44, p.y) * smoothstep(0.038, 0.085, depth12) * (0.65 + 0.35 * (1.0 - abs(p.x)));
  let emberStep = smoothstep(0.28, 0.42, underMask);
  col12 = mix(col12, cEmber12, emberStep * emberLife * 0.85);

  let alpha12 = clamp(mask12 * smoothstep(0.0, 0.14, life) * distFade * 0.94, 0.0, 0.94);
  if (alpha12 < 0.03) { discard; }
  return vec4<f32>(clamp(col12, vec3<f32>(0.0), vec3<f32>(1.05)), alpha12);
}