// src/vfx_studio/particles.js
// WebGPU Compute Shader Particle System (@compute @workgroup_size(64))
// Deterministic curl-noise simulation + velocity-aligned stretched billboard quads
// Supports additive (glowing sparks/embers/streaks) and alpha (sumi-e ink splatters).
// Explicit bind group layouts ONLY (no auto pipeline layout), zero per-frame allocations.

export const MAX_PARTICLES = 4096;
export const PARTICLE_STRIDE = 48; // 3 x vec4<f32> (posLife, velSize, colAlpha)
export const MAX_EMITTERS = 8;
export const EMITTER_STRIDE = 256; // aligned to minUniformBufferOffsetAlignment (256B)
export const FRAME_UNI_BYTES = 128; // viewProj (64B) + camRight (16B) + camUp (16B) + misc (16B) + pad (16B)

export const EMITTER_MODES = {
  burst: 0,
  arc: 1,
  vortex: 2,
  ink_flecks: 3,
  sparks_trail: 4,
};

export const PARTICLE_MODES = EMITTER_MODES;

function parseHexToLinear(hex) {
  if (typeof hex !== 'string') return [1.0, 1.0, 1.0];
  let s = hex.trim().replace(/^#/, '');
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (s.length !== 6) return [1.0, 1.0, 1.0];
  const n = parseInt(s, 16);
  if (!Number.isFinite(n)) return [1.0, 1.0, 1.0];
  const sr = ((n >> 16) & 255) / 255;
  const sg = ((n >> 8) & 255) / 255;
  const sb = (n & 255) / 255;
  // sRGB -> linear
  return [
    Math.pow(Math.max(0, sr), 2.2),
    Math.pow(Math.max(0, sg), 2.2),
    Math.pow(Math.max(0, sb), 2.2),
  ];
}

function resolveMode(mode) {
  if (typeof mode === 'number' && Number.isFinite(mode)) {
    return Math.max(0, Math.min(4, Math.floor(mode)));
  }
  const m = String(mode || 'burst').toLowerCase();
  if (m === 'arc' || m === 'slash' || m === 'slash_arc') return 1;
  if (m === 'vortex' || m === 'swirl' || m === 'orbit') return 2;
  if (m === 'ink_flecks' || m === 'ink' || m === 'splatter') return 3;
  if (
    m === 'sparks_trail' ||
    m === 'spark_trail' ||
    m === 'sparks' ||
    m === 'spark' ||
    m === 'trails' ||
    m === 'trail' ||
    m === 'ember_trail'
  ) {
    return 4;
  }
  return 0;
}

function resolveBlend(blend) {
  if (typeof blend === 'number') return blend >= 0.5 ? 1 : 0;
  const b = String(blend || 'add').toLowerCase();
  if (b === 'alpha' || b === 'ink' || b === 'normal' || b === 'sumi') return 1;
  return 0;
}

const COMPUTE_WGSL = /* wgsl */ `
struct Particle {
  posLife  : vec4<f32>, // xyz = world pos, w = normalized age (0..1; <0 or >=1 = dead)
  velSize  : vec4<f32>, // xyz = world vel, w = billboard base size
  colAlpha : vec4<f32>, // rgb = linear HDR color, a = opacity
};

struct EmitterUni {
  // offset 0
  p0 : vec4<f32>, // x = startIdx, y = count, z = mode (0:burst,1:arc,2:vortex,3:ink,4:sparks_trail), w = seed
  // offset 16
  p1 : vec4<f32>, // x = playTime, y = delay, z = dur, w = speed
  // offset 32
  p2 : vec4<f32>, // x = curl, y = size, z = stretch, w = radius
  // offset 48
  p3 : vec4<f32>, // x = yOff, y = pitch, z = roll, w = yawOff
  // offset 64
  p4 : vec4<f32>, // rgb = linear color * hdrBoost, w = alpha
  // offset 80
  p5 : vec4<f32>, // x = blend (0:add,1:alpha), y = hdrBoost, z = dt, w = reserved
};

@group(0) @binding(0) var<uniform> uEmit : EmitterUni;
@group(0) @binding(1) var<storage, read_write> particles : array<Particle>;

fn hash11(p : f32) -> f32 {
  var x = fract(p * 0.1031);
  x *= x + 33.33;
  x *= x + x;
  return fract(x);
}

fn hash31(p : vec3<f32>) -> f32 {
  var p3 = fract(p * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

fn hash33(p : vec3<f32>) -> vec3<f32> {
  var p3 = fract(p * vec3<f32>(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

fn safeNorm(v : vec3<f32>, fallback : vec3<f32>) -> vec3<f32> {
  let len = length(v);
  if (len == len && len > 1e-5 && len < 1e6) {
    return v / len;
  }
  return fallback;
}

fn sanitizeF32(x : f32, fallback : f32, lo : f32, hi : f32) -> f32 {
  if (!(x == x) || abs(x) > 1e6) {
    return fallback;
  }
  return clamp(x, lo, hi);
}

fn clampVel(v : vec3<f32>, maxSpeed : f32) -> vec3<f32> {
  let cx = clamp(select(0.0, v.x, v.x == v.x && abs(v.x) < 1e6), -maxSpeed, maxSpeed);
  let cy = clamp(select(0.0, v.y, v.y == v.y && abs(v.y) < 1e6), -maxSpeed, maxSpeed);
  let cz = clamp(select(0.0, v.z, v.z == v.z && abs(v.z) < 1e6), -maxSpeed, maxSpeed);
  let s = vec3<f32>(cx, cy, cz);
  let lenSq = dot(s, s);
  if (lenSq > maxSpeed * maxSpeed) {
    return s * (maxSpeed / max(sqrt(lenSq), 1e-5));
  }
  return s;
}

fn clampPos(p : vec3<f32>, maxBound : f32) -> vec3<f32> {
  let cx = clamp(select(0.0, p.x, p.x == p.x && abs(p.x) < 1e6), -maxBound, maxBound);
  let cy = clamp(select(0.0, p.y, p.y == p.y && abs(p.y) < 1e6), -maxBound, maxBound);
  let cz = clamp(select(0.0, p.z, p.z == p.z && abs(p.z) < 1e6), -maxBound, maxBound);
  return vec3<f32>(cx, cy, cz);
}

// Smooth 3D value noise for analytic curl field
fn vnoise(p : vec3<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);

  let n000 = hash31(i + vec3<f32>(0.0, 0.0, 0.0));
  let n100 = hash31(i + vec3<f32>(1.0, 0.0, 0.0));
  let n010 = hash31(i + vec3<f32>(0.0, 1.0, 0.0));
  let n110 = hash31(i + vec3<f32>(1.0, 1.0, 0.0));
  let n001 = hash31(i + vec3<f32>(0.0, 0.0, 1.0));
  let n101 = hash31(i + vec3<f32>(1.0, 0.0, 1.0));
  let n011 = hash31(i + vec3<f32>(0.0, 1.0, 1.0));
  let n111 = hash31(i + vec3<f32>(1.0, 1.0, 1.0));

  let x00 = mix(n000, n100, u.x);
  let x10 = mix(n010, n110, u.x);
  let x01 = mix(n001, n101, u.x);
  let x11 = mix(n011, n111, u.x);

  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

// Analytic divergence-free 3D curl noise via finite differences of 3 offset potentials
fn curlNoise(p : vec3<f32>) -> vec3<f32> {
  let e = 0.08;
  let px0 = p + vec3<f32>(e, 0.0, 0.0);
  let px1 = p - vec3<f32>(e, 0.0, 0.0);
  let py0 = p + vec3<f32>(0.0, e, 0.0);
  let py1 = p - vec3<f32>(0.0, e, 0.0);
  let pz0 = p + vec3<f32>(0.0, 0.0, e);
  let pz1 = p - vec3<f32>(0.0, 0.0, e);

  let oB = vec3<f32>(17.3, 31.7, 47.1);
  let oC = vec3<f32>(53.9, 11.4, 23.8);

  let dFz_dy = (vnoise(py0 + oC) - vnoise(py1 + oC)) / (2.0 * e);
  let dFy_dz = (vnoise(pz0 + oB) - vnoise(pz1 + oB)) / (2.0 * e);
  let dFx_dz = (vnoise(pz0)      - vnoise(pz1))      / (2.0 * e);
  let dFz_dx = (vnoise(px0 + oC) - vnoise(px1 + oC)) / (2.0 * e);
  let dFy_dx = (vnoise(px0 + oB) - vnoise(px1 + oB)) / (2.0 * e);
  let dFx_dy = (vnoise(py0)      - vnoise(py1))      / (2.0 * e);

  return vec3<f32>(dFz_dy - dFy_dz, dFx_dz - dFz_dx, dFy_dx - dFx_dy);
}

fn rotateEuler(v : vec3<f32>, pitch : f32, roll : f32, yaw : f32) -> vec3<f32> {
  var p = v;
  // pitch (X)
  let cp = cos(pitch);
  let sp = sin(pitch);
  p = vec3<f32>(p.x, p.y * cp - p.z * sp, p.y * sp + p.z * cp);
  // roll (Z)
  let cr = cos(roll);
  let sr = sin(roll);
  p = vec3<f32>(p.x * cr - p.y * sr, p.x * sr + p.y * cr, p.z);
  // yaw (Y)
  let cy = cos(yaw);
  let sy = sin(yaw);
  p = vec3<f32>(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  return p;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let localIdx = gid.x;
  let count = u32(uEmit.p0.y);
  if (localIdx >= count) {
    return;
  }

  let startIdx = u32(uEmit.p0.x);
  let dstIdx = startIdx + localIdx;
  if (dstIdx >= ${MAX_PARTICLES}u) {
    return;
  }

  let mode     = i32(sanitizeF32(uEmit.p0.z, 0.0, 0.0, 4.0) + 0.5);
  let seed     = sanitizeF32(uEmit.p0.w, 1337.0, -100000.0, 100000.0);
  let playTime = sanitizeF32(uEmit.p1.x, 0.0, -1000.0, 1000.0);
  let delay    = sanitizeF32(uEmit.p1.y, 0.0, -100.0, 100.0);
  let dur      = max(sanitizeF32(uEmit.p1.z, 0.75, 0.05, 30.0), 0.05);
  let speed    = sanitizeF32(uEmit.p1.w, 4.0, -48.0, 48.0);
  let curlAmt  = sanitizeF32(uEmit.p2.x, 1.0, 0.0, 16.0);
  let baseSize = sanitizeF32(uEmit.p2.y, 0.14, 0.0, 8.0);
  let radius   = sanitizeF32(uEmit.p2.w, 1.3, 0.01, 20.0);
  let yOff     = sanitizeF32(uEmit.p3.x, 0.0, -20.0, 20.0);
  let pitch    = sanitizeF32(uEmit.p3.y, 0.0, -25.13, 25.13);
  let roll     = sanitizeF32(uEmit.p3.z, 0.0, -25.13, 25.13);
  let yawOff   = sanitizeF32(uEmit.p3.w, 0.0, -25.13, 25.13);
  let baseCol  = vec3<f32>(
    sanitizeF32(uEmit.p4.x, 1.0, 0.0, 64.0),
    sanitizeF32(uEmit.p4.y, 1.0, 0.0, 64.0),
    sanitizeF32(uEmit.p4.z, 1.0, 0.0, 64.0),
  );
  let baseAlp  = sanitizeF32(uEmit.p4.w, 1.0, 0.0, 1.0);
  let isAlpha  = uEmit.p5.x;
  let hdrBoost = sanitizeF32(uEmit.p5.y, 2.2, 0.25, 16.0);

  let MAX_SPEED = 48.0;
  let MAX_POS = 60.0;
  let GROUND_Y = -0.600;

  let fi = f32(localIdx);
  let r0 = hash33(vec3<f32>(fi * 0.731, seed * 0.137, f32(mode) * 1.91));
  let r1 = hash33(vec3<f32>(fi * 1.193, seed * 0.419 + 19.7, 7.3));

  // Deterministic spawn offset within the emitter duration window
  var spawnSpread = 0.38;
  if (mode == 3) {
    spawnSpread = 0.24;
  } else if (mode == 4) {
    spawnSpread = 0.28;
  }
  let spawnFrac = r0.x * spawnSpread;
  let spawnTime = delay + spawnFrac * dur;
  let lifeDur   = max(dur * (0.48 + r0.y * 0.52), 0.08);
  let age       = playTime - spawnTime;

  if (!(age == age) || age < 0.0 || age >= lifeDur) {
    particles[dstIdx].posLife  = vec4<f32>(0.0, -999.0, 0.0, -1.0);
    particles[dstIdx].velSize  = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    particles[dstIdx].colAlpha = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    return;
  }

  let lifeN = clamp(age / lifeDur, 0.0, 1.0);
  let PI = 3.14159265;

  var pos = vec3<f32>(0.0, 0.0, 0.0);
  var vel = vec3<f32>(0.0, 1.0, 0.0);
  var drag = 1.6;
  var gravity = -1.2;
  var curlMul = 2.4;
  var modeRest = 0.42;
  var modeFric = 0.76;
  var settleThresh = 0.16;

  if (mode == 0) {
    // 0: burst — radial impulse + exponential air drag + gravity + ground plane bounce (y = -0.600)
    let theta = r0.z * 2.0 * PI;
    let cosPhi = mix(-0.40, 0.96, r1.x);
    let sinPhi = sqrt(max(0.0, 1.0 - cosPhi * cosPhi));
    let dir = vec3<f32>(cos(theta) * sinPhi, cosPhi, sin(theta) * sinPhi);
    pos = dir * (radius * (0.10 + 0.32 * r1.y));
    vel = dir * (speed * (0.50 + 0.95 * r1.z));
    vel.y += speed * 0.24;
    drag = 1.85;
    gravity = -9.8;
    curlMul = 1.2;
    modeRest = 0.42;
    modeFric = 0.76;
    settleThresh = 0.16;
  } else if (mode == 1) {
    // 1: arc — tangential blade-sweep spray along slash radius + air drag + subtle lift + floor bounce
    let arcSpan = 2.55;
    let angle = mix(-arcSpan * 0.5, arcSpan * 0.5, clamp(r1.x * 0.85 + r0.x * 0.15, 0.0, 1.0));
    let radJit = radius * (0.80 + 0.38 * r1.y);
    let hJit = (r0.z - 0.5) * 0.18 * radius;
    let localPos = vec3<f32>(sin(angle) * radJit, hJit, cos(angle) * radJit);
    let tangent = safeNorm(vec3<f32>(cos(angle), 0.0, -sin(angle)), vec3<f32>(1.0, 0.0, 0.0));
    let radial  = safeNorm(vec3<f32>(sin(angle), 0.0, cos(angle)), vec3<f32>(0.0, 0.0, 1.0));
    let localVel = tangent * (speed * (0.78 + 0.58 * r1.z))
                 + radial  * (speed * (0.16 + 0.38 * r0.z))
                 + vec3<f32>(0.0, (0.14 + 0.30 * r0.y) * speed, 0.0);
    pos = rotateEuler(localPos, pitch, roll, yawOff);
    vel = rotateEuler(localVel, pitch, roll, yawOff);
    drag = 2.15;
    gravity = 0.42;
    curlMul = 1.6;
    modeRest = 0.34;
    modeFric = 0.80;
    settleThresh = 0.15;
  } else if (mode == 2) {
    // 2: vortex — helical orbital swirl + 3D curl noise turbulence + floor containment
    let theta0 = r1.x * 2.0 * PI;
    let rStart = radius * (0.42 + 0.72 * r1.y);
    let yStart = (r0.z - 0.5) * 0.58 * radius;
    let localPos = vec3<f32>(cos(theta0) * rStart, yStart, sin(theta0) * rStart);
    let tang = vec3<f32>(-sin(theta0), 0.0, cos(theta0));
    let inward = vec3<f32>(-cos(theta0), 0.0, -sin(theta0));
    let localVel = tang * (speed * (0.88 + 0.48 * r1.z))
                 + inward * (speed * 0.28)
                 + vec3<f32>(0.0, speed * (0.28 + 0.38 * r0.y), 0.0);
    pos = rotateEuler(localPos, pitch, roll, yawOff);
    vel = rotateEuler(localVel, pitch, roll, yawOff);
    drag = 0.95;
    gravity = 0.48;
    curlMul = 2.6;
    modeRest = 0.28;
    modeFric = 0.86;
    settleThresh = 0.12;
  } else if (mode == 3) {
    // 3: ink_flecks — high-drag sumi-e ink splatters that burst out fast and decelerate sharply in midair
    let angle = mix(-2.05, 2.05, r1.x);
    let radJit = radius * (0.64 + 0.48 * r1.y);
    let localPos = vec3<f32>(sin(angle) * radJit, (r0.z - 0.5) * 0.24, cos(angle) * radJit);
    let outDir = safeNorm(vec3<f32>(sin(angle), (r0.y - 0.38) * 0.42, cos(angle)), vec3<f32>(0.0, 0.0, 1.0));
    let tang = safeNorm(vec3<f32>(cos(angle), 0.0, -sin(angle)), vec3<f32>(1.0, 0.0, 0.0));
    let localVel = outDir * (speed * (1.15 + 1.35 * r1.z))
                 + tang * (speed * (0.20 + 0.42 * r0.z));
    pos = rotateEuler(localPos, pitch, roll, yawOff);
    vel = rotateEuler(localVel, pitch, roll, yawOff);
    drag = 4.8;
    gravity = -1.35;
    curlMul = 0.85;
    modeRest = 0.12;
    modeFric = 0.42;
    settleThresh = 0.20;
  } else {
    // 4: sparks_trail — crisp high-speed velocity-stretched ember/spark streaks with floor-bounce scatter & impact flash
    let theta = r0.z * 2.0 * PI;
    let cosPhi = mix(-0.18, 0.88, r1.x);
    let sinPhi = sqrt(max(0.0, 1.0 - cosPhi * cosPhi));
    let dir = vec3<f32>(cos(theta) * sinPhi, cosPhi, sin(theta) * sinPhi);
    let localPos = dir * (radius * (0.06 + 0.24 * r1.y));
    let launchSpd = max(abs(speed), 1.0) * (1.25 + 1.35 * r1.z);
    var localVel = dir * launchSpd;
    localVel.y += max(abs(speed), 1.0) * (0.32 + 0.28 * r0.y);
    pos = rotateEuler(localPos, pitch, roll, yawOff);
    vel = rotateEuler(localVel, pitch, roll, yawOff);
    drag = 0.88;
    gravity = -14.8;
    curlMul = 0.65;
    modeRest = 0.54;
    modeFric = 0.82;
    settleThresh = 0.22;
  }

  pos.y += yOff;
  vel = clampVel(vel, MAX_SPEED);
  pos = clampPos(pos, MAX_POS);

  // Deterministic multi-step integration (timeline-scrub safe)
  let STEPS = 16;
  let stepDt = clamp(age / f32(STEPS), 0.0, 0.25);
  let noiseScale = select(1.15, 1.45, mode == 2);
  let damp = exp(-drag * stepDt);
  let flashDecay = exp(-9.5 * stepDt);
  var bounceFlash = 0.0;
  var bounceCount = 0;

  for (var s = 0; s < STEPS; s = s + 1) {
    let tNow = spawnTime + f32(s) * stepDt;
    bounceFlash *= flashDecay;
    if (curlAmt > 0.001) {
      let c = curlNoise(pos * noiseScale + vec3<f32>(seed * 0.17, tNow * 0.65, -seed * 0.11));
      vel += c * (curlAmt * curlMul * stepDt);
    }
    if (mode == 2) {
      // Helical orbital acceleration: centripetal pull + sustained tangential swirl
      let rel = vec3<f32>(pos.x, 0.0, pos.z);
      let d = max(length(rel), 0.15);
      let inwardDir = -rel / d;
      let swirlDir = vec3<f32>(-rel.z / d, 0.0, rel.x / d);
      vel += (inwardDir * (speed * 1.25) + swirlDir * (speed * 0.65)) * stepDt;
    }
    vel.y += gravity * stepDt;
    vel *= damp;
    vel = clampVel(vel, MAX_SPEED);
    pos += vel * stepDt;

    if (pos.y < GROUND_Y) {
      let pen = GROUND_Y - pos.y;
      pos.y = GROUND_Y + pen * modeRest;
      if (vel.y < 0.0) {
        let impactSpeed = -vel.y;
        vel.y = impactSpeed * modeRest;
        vel.x *= modeFric;
        vel.z *= modeFric;
        if (mode == 4 && impactSpeed > 0.6) {
          // Brief incandescent impact flash boost + deterministic spark scatter
          let bHash = hash33(vec3<f32>(fi * 1.73 + f32(bounceCount) * 13.7, seed * 0.31, f32(s) * 2.19));
          let scatterAng = bHash.x * 2.0 * PI;
          let scatterMag = min(impactSpeed * (0.28 + 0.34 * bHash.y), 6.5);
          vel.x += cos(scatterAng) * scatterMag;
          vel.z += sin(scatterAng) * scatterMag;
          vel.y += impactSpeed * (0.08 + 0.14 * bHash.z);
          bounceFlash = max(bounceFlash, clamp(impactSpeed * 0.24, 0.35, 1.35));
          bounceCount = bounceCount + 1;
        } else if (mode == 0 && impactSpeed > 0.8) {
          bounceFlash = max(bounceFlash, clamp(impactSpeed * 0.08, 0.0, 0.45));
          bounceCount = bounceCount + 1;
        }
      }
      if (abs(vel.y) < settleThresh && pos.y <= GROUND_Y + 0.025) {
        vel.y = 0.0;
        pos.y = GROUND_Y;
        let slideDamp = select(0.92, 0.72, mode == 3);
        vel.x *= slideDamp;
        vel.z *= slideDamp;
      }
      vel = clampVel(vel, MAX_SPEED);
    }
    pos = clampPos(pos, MAX_POS);
  }

  // Per-particle size variation + smooth C1 ease-out taper over life
  let rem = max(1.0 - lifeN, 0.0);
  let sizeSpreadVar = mix(0.45, 1.55, pow(r0.y, 1.35));
  var modeSizeBias = 1.0;
  if (mode == 3) {
    modeSizeBias = 1.18;
  } else if (mode == 4) {
    modeSizeBias = 0.82;
  }
  let popIn = smoothstep(0.0, 0.06, lifeN);
  let popPulse = 1.0 + 0.14 * smoothstep(0.0, 0.05, lifeN) * (1.0 - smoothstep(0.05, 0.20, lifeN));
  let easeOutTaper = mix(pow(rem, 1.35), 1.0 - pow(lifeN, 2.2), 0.45);
  let sparkTaper = pow(rem, 0.75) * (1.0 + bounceFlash * 0.28);
  let taper = select(mix(0.04, 1.0, easeOutTaper), mix(0.05, 1.0, sparkTaper), mode == 4);
  let sizeEnv = popIn * popPulse * taper;
  let finalSize = clamp(baseSize * sizeSpreadVar * modeSizeBias * sizeEnv, 0.0, 6.0);

  let fadeIn = smoothstep(0.0, 0.05, lifeN);
  let fadeOutPow = select(1.45, 1.25, isAlpha > 0.5);
  let tailFade = pow(max(1.0 - smoothstep(0.18, 1.0, lifeN), 0.0), fadeOutPow);
  let alpha = clamp(baseAlp * fadeIn * tailFade * (1.0 + bounceFlash * 0.35), 0.0, 1.0);

  // Brightness ramp + incandescent bounce flash for additive embers/sparks
  let heat = mix(0.75, 1.28, rem * r1.z);
  var col = select(baseCol * heat, baseCol, isAlpha > 0.5);
  if (isAlpha <= 0.5) {
    if (mode == 4) {
      let sparkHeat = mix(0.85, 1.45, pow(rem, 0.65) * (0.55 + 0.45 * r1.z));
      let hotWhite = vec3<f32>(1.0, 0.96, 0.88) * max(hdrBoost, 1.4);
      col = baseCol * sparkHeat + hotWhite * (bounceFlash * 0.85);
    } else if (bounceFlash > 0.001) {
      col = col * (1.0 + bounceFlash * 0.45);
    }
  }

  particles[dstIdx].posLife  = vec4<f32>(pos, lifeN);
  particles[dstIdx].velSize  = vec4<f32>(vel, finalSize);
  particles[dstIdx].colAlpha = vec4<f32>(col, alpha);
}
`;

const RENDER_WGSL = /* wgsl */ `
struct Particle {
  posLife  : vec4<f32>,
  velSize  : vec4<f32>,
  colAlpha : vec4<f32>,
};

struct FrameUni {
  viewProj : mat4x4<f32>,
  camRight : vec4<f32>,
  camUp    : vec4<f32>,
  misc     : vec4<f32>,
  pad      : vec4<f32>,
};

struct EmitterUni {
  p0 : vec4<f32>, // x = startIdx, y = count, z = mode, w = seed
  p1 : vec4<f32>, // x = playTime, y = delay, z = dur, w = speed
  p2 : vec4<f32>, // x = curl, y = size, z = stretch, w = radius
  p3 : vec4<f32>,
  p4 : vec4<f32>,
  p5 : vec4<f32>, // x = blend (0:add,1:alpha), y = hdrBoost
};

@group(0) @binding(0) var<uniform> uFrame : FrameUni;
@group(0) @binding(1) var<uniform> uEmit  : EmitterUni;
@group(0) @binding(2) var<storage, read> particles : array<Particle>;

@group(1) @binding(0) var spriteTex  : texture_2d<f32>;
@group(1) @binding(1) var spriteSamp : sampler;

struct VSOut {
  @builtin(position) pos   : vec4<f32>,
  @location(0) uv          : vec2<f32>,
  @location(1) color       : vec3<f32>,
  @location(2) alpha       : f32,
  @location(3) lifeN       : f32,
  @location(4) streakAmt   : f32,
};

@vertex
fn vs_main(
  @builtin(vertex_index) vid : u32,
  @builtin(instance_index) iid : u32,
) -> VSOut {
  var out : VSOut;
  let startIdx = u32(uEmit.p0.x);
  let idx = startIdx + iid;

  if (idx >= ${MAX_PARTICLES}u) {
    out.pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
    out.uv = vec2<f32>(0.0);
    out.color = vec3<f32>(0.0);
    out.alpha = 0.0;
    out.lifeN = 1.0;
    out.streakAmt = 0.0;
    return out;
  }

  let p = particles[idx];
  let lifeN = p.posLife.w;
  let size = p.velSize.w;

  if (
    !(lifeN == lifeN) || !(size == size) || !(p.colAlpha.a == p.colAlpha.a) ||
    lifeN < 0.0 || lifeN >= 1.0 || size <= 1e-4 || p.colAlpha.a <= 1e-4
  ) {
    out.pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
    out.uv = vec2<f32>(0.0);
    out.color = vec3<f32>(0.0);
    out.alpha = 0.0;
    out.lifeN = 1.0;
    out.streakAmt = 0.0;
    return out;
  }

  // Quad triangle-list corners (6 vertices)
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0,  1.0),
  );
  let c = corners[vid % 6u];
  out.uv = c * 0.5 + 0.5;

  let camRight = uFrame.camRight.xyz;
  let camUp    = uFrame.camUp.xyz;
  let mode     = i32(uEmit.p0.z + 0.5);
  let baseStretch = max(uEmit.p2.z, 0.0);
  let stretch  = select(baseStretch, max(baseStretch, 1.35), mode == 4);

  var axisX = camRight;
  var axisY = camUp;
  var halfW = size;
  var halfH = size;
  var trailShift = 0.0;
  var streakAmt = 0.0;

  if (stretch > 0.01) {
    let vel = p.velSize.xyz;
    let vx = dot(vel, camRight);
    let vy = dot(vel, camUp);
    let v2 = vec2<f32>(vx, vy);
    let vLen = length(v2);
    if (vLen > 0.05) {
      let dir2 = v2 / vLen;
      let perp2 = vec2<f32>(-dir2.y, dir2.x);
      axisY = camRight * dir2.x + camUp * dir2.y;
      axisX = camRight * perp2.x + camUp * perp2.y;
      if (mode == 4) {
        let stretchFactor = 1.2 + clamp(vLen * stretch * 0.38, 0.0, 14.0);
        halfW = size * 0.34;
        halfH = size * stretchFactor;
        // Anchor leading head near the physical spark tip so floor bounces kiss y = -0.600 cleanly
        trailShift = -halfH * 0.35;
        streakAmt = clamp((stretchFactor - 1.0) * 0.35, 0.25, 1.0);
      } else {
        halfW = size * 0.55;
        halfH = size * (1.0 + clamp(vLen * stretch * 0.22, 0.0, 9.0));
      }
    } else if (mode == 4) {
      halfW = size * 0.42;
      halfH = size * 0.85;
      streakAmt = 0.25;
    }
  }

  let worldPos = p.posLife.xyz + axisX * (c.x * halfW) + axisY * (c.y * halfH + trailShift);
  out.pos       = uFrame.viewProj * vec4<f32>(worldPos, 1.0);
  out.color     = p.colAlpha.rgb;
  out.alpha     = p.colAlpha.a;
  out.lifeN     = lifeN;
  out.streakAmt = streakAmt;
  return out;
}

@fragment
fn fs_main(in : VSOut) -> @location(0) vec4<f32> {
  // Sample in uniform control flow before any discard
  let tex = textureSample(spriteTex, spriteSamp, in.uv);
  if (in.alpha <= 1e-4) {
    discard;
  }

  let luma = max(tex.r, max(tex.g, tex.b));
  let isAlpha = uEmit.p5.x;
  let mode = i32(uEmit.p0.z + 0.5);

  if (mode == 4 && isAlpha <= 0.5) {
    // Crisp velocity-stretched incandescent ember/spark streak: bright hot core + tinted tail
    let dx = abs(in.uv.x - 0.5) * 2.0;
    let headT = in.uv.y;
    let coreX = exp(-dx * dx * 18.0);
    let haloX = exp(-dx * dx * 4.5);
    let nose = smoothstep(1.0, 0.84, headT);
    let tail = pow(clamp(headT / 0.86, 0.0, 1.0), 1.35);
    let streakEnv = nose * tail;
    let hotHead = smoothstep(0.32, 0.90, headT) * nose;
    let coreMask = coreX * hotHead;
    let tailMask = haloX * streakEnv;
    let texMod = mix(1.0, max(luma, 0.35), 0.25);
    let streakA = clamp((tailMask * 0.85 + coreMask * 0.95) * texMod * in.alpha, 0.0, 1.0);
    if (streakA <= 0.008) {
      discard;
    }
    let hotCore = in.color * 0.65 + vec3<f32>(1.05, 0.98, 0.88);
    let finalRgb = (in.color * (tailMask * 1.15) + hotCore * (coreMask * 1.45)) * texMod;
    return vec4<f32>(finalRgb, streakA);
  }

  // Support both alpha-masked sprites and luminance-on-black CC0 sprites
  let mask = max(tex.a * luma, luma * 0.85);
  let a = mask * in.alpha;
  if (a <= 0.008) {
    discard;
  }

  if (isAlpha > 0.5) {
    // Sumi-e ink splatter alpha blend: solid dark ink silhouette
    return vec4<f32>(in.color, clamp(a * 1.15, 0.0, 1.0));
  }
  // Additive HDR glow particle
  return vec4<f32>(in.color * tex.rgb, a);
}
`;

function createFallbackTexture(device, isInk) {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      const d = Math.sqrt(nx * nx + ny * ny);
      let v = 0;
      if (isInk) {
        // Hard-edged irregular ink blot fallback
        const ang = Math.atan2(ny, nx);
        const lobe = 0.72 + 0.18 * Math.sin(ang * 5.0 + 0.4) + 0.10 * Math.cos(ang * 9.0);
        v = d < lobe ? Math.min(1, (lobe - d) * 4.5) : 0;
      } else {
        // Soft radial glow with crisp bright core
        const core = Math.exp(-d * d * 9.0);
        const halo = Math.max(0, 1 - d) * 0.65;
        v = Math.min(1, core + halo * halo);
      }
      const b = Math.round(v * 255);
      const i = (y * size + x) * 4;
      data[i + 0] = isInk ? 255 : b;
      data[i + 1] = isInk ? 255 : b;
      data[i + 2] = isInk ? 255 : b;
      data[i + 3] = b;
    }
  }
  const texture = device.createTexture({
    size: [size, size],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture },
    data,
    { bytesPerRow: size * 4 },
    [size, size],
  );
  return texture;
}

export function createParticleSystem(
  device,
  hdrFormat = 'rgba16float',
  depthFormat = 'depth24plus',
) {
  // ---- GPU Buffers (pre-allocated once, ZERO per-frame allocations) ----
  const particleBuf = device.createBuffer({
    label: 'particles_storage_buf',
    size: MAX_PARTICLES * PARTICLE_STRIDE,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });

  const emitterUniBuf = device.createBuffer({
    label: 'particles_emitter_uni_buf',
    size: MAX_EMITTERS * EMITTER_STRIDE,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const frameUniBuf = device.createBuffer({
    label: 'particles_frame_uni_buf',
    size: FRAME_UNI_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const emitterStaging = new Float32Array((MAX_EMITTERS * EMITTER_STRIDE) / 4);
  const frameStaging = new Float32Array(FRAME_UNI_BYTES / 4);

  // ---- Explicit Bind Group Layouts (no auto pipeline layout) ----
  const computeBGL = device.createBindGroupLayout({
    label: 'particles_compute_bgl',
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 96 },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' },
      },
    ],
  });

  const renderFrameBGL = device.createBindGroupLayout({
    label: 'particles_render_frame_bgl',
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'uniform', minBindingSize: FRAME_UNI_BYTES },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 96 },
      },
      {
        binding: 2,
        visibility: GPUShaderStage.VERTEX,
        buffer: { type: 'read-only-storage' },
      },
    ],
  });

  const spriteBGL = device.createBindGroupLayout({
    label: 'particles_sprite_bgl',
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'float' },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.FRAGMENT,
        sampler: { type: 'filtering' },
      },
    ],
  });

  // ---- Pipelines ----
  const computeModule = device.createShaderModule({
    label: 'particles_compute_wgsl',
    code: COMPUTE_WGSL,
  });

  const computePipeline = device.createComputePipeline({
    label: 'particles_compute_pipeline',
    layout: device.createPipelineLayout({ bindGroupLayouts: [computeBGL] }),
    compute: { module: computeModule, entryPoint: 'main' },
  });

  const renderModule = device.createShaderModule({
    label: 'particles_render_wgsl',
    code: RENDER_WGSL,
  });

  const renderPipelineLayout = device.createPipelineLayout({
    bindGroupLayouts: [renderFrameBGL, spriteBGL],
  });

  const makeRenderPipeline = (label, isAlpha) =>
    device.createRenderPipeline({
      label,
      layout: renderPipelineLayout,
      vertex: { module: renderModule, entryPoint: 'vs_main' },
      fragment: {
        module: renderModule,
        entryPoint: 'fs_main',
        targets: [
          {
            format: hdrFormat,
            blend: isAlpha
              ? {
                  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                }
              : {
                  color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
                  alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
                },
          },
        ],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: {
        format: depthFormat,
        depthWriteEnabled: false,
        depthCompare: 'less-equal',
      },
    });

  const pipeAdd = makeRenderPipeline('particles_pipe_add', false);
  const pipeAlpha = makeRenderPipeline('particles_pipe_alpha', true);

  // ---- Static Bind Groups ----
  const computeBG = device.createBindGroup({
    layout: computeBGL,
    entries: [
      { binding: 0, resource: { buffer: emitterUniBuf, offset: 0, size: 96 } },
      { binding: 1, resource: { buffer: particleBuf } },
    ],
  });

  const renderFrameBG = device.createBindGroup({
    layout: renderFrameBGL,
    entries: [
      { binding: 0, resource: { buffer: frameUniBuf } },
      { binding: 1, resource: { buffer: emitterUniBuf, offset: 0, size: 96 } },
      { binding: 2, resource: { buffer: particleBuf } },
    ],
  });

  const spriteSampler = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
  });

  // ---- Default Procedural Fallback Sprite Textures ----
  const defaultGlowTex = createFallbackTexture(device, false);
  const defaultGlowBG = device.createBindGroup({
    layout: spriteBGL,
    entries: [
      { binding: 0, resource: defaultGlowTex.createView() },
      { binding: 1, resource: spriteSampler },
    ],
  });

  const defaultInkTex = createFallbackTexture(device, true);
  const defaultInkBG = device.createBindGroup({
    layout: spriteBGL,
    entries: [
      { binding: 0, resource: defaultInkTex.createView() },
      { binding: 1, resource: spriteSampler },
    ],
  });

  const spriteCache = new Map(); // id -> { texture, bindGroup }

  // Cached per-frame emitter slot metadata (pre-allocated array)
  const slotMeta = new Array(MAX_EMITTERS);
  for (let i = 0; i < MAX_EMITTERS; i++) {
    slotMeta[i] = { startIdx: 0, count: 0, blend: 0, mode: 0, spriteId: '' };
  }
  let lastSlotCount = 0;
  let lastActiveParticles = 0;
  let warnedOrdering = false;

  function setSpriteBitmap(id, imageBitmap) {
    if (!id || !imageBitmap) return;
    const w = imageBitmap.width || 64;
    const h = imageBitmap.height || 64;
    const tex = device.createTexture({
      label: `particle_sprite_${id}`,
      size: [w, h],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture(
      { source: imageBitmap },
      { texture: tex },
      [w, h],
    );
    const bg = device.createBindGroup({
      layout: spriteBGL,
      entries: [
        { binding: 0, resource: tex.createView() },
        { binding: 1, resource: spriteSampler },
      ],
    });
    const prev = spriteCache.get(id);
    if (prev) prev.texture.destroy();
    spriteCache.set(id, { texture: tex, bindGroup: bg });
  }

  function resolveSpriteBG(spriteId, isInk) {
    if (spriteId) {
      let entry = spriteCache.get(spriteId);
      if (entry) return entry.bindGroup;
      // Graceful key normalization (e.g. 'particles/spark_01.png' <-> 'spark_01')
      const base = String(spriteId).replace(/^particles\//, '').replace(/\.png$/i, '');
      entry = spriteCache.get(base) || spriteCache.get(`${base}.png`) || spriteCache.get(`particles/${base}.png`);
      if (entry) return entry.bindGroup;
    }
    return isInk ? defaultInkBG : defaultGlowBG;
  }

  function packEmitters(dt, playTime, seed, emitters) {
    const list = Array.isArray(emitters) ? emitters : [];
    const n = Math.min(list.length, MAX_EMITTERS);
    let cursor = 0;
    let slotCount = 0;
    const strideF = EMITTER_STRIDE / 4;

    for (let i = 0; i < n; i++) {
      const e = list[i];
      if (!e) continue;
      const requested = Math.max(0, Math.floor(Number(e.count ?? 128)));
      const avail = MAX_PARTICLES - cursor;
      const count = Math.min(requested, avail);
      if (count <= 0) continue;

      const mode = resolveMode(e.mode);
      const blend = resolveBlend(e.blend);
      const isAlpha = blend === 1;
      const hdrBoost = Number(e.hdrBoost ?? (isAlpha ? 1.0 : (mode === 4 ? 2.6 : 2.2)));
      const defaultHex = isAlpha ? '#0b0b0e' : (mode === 4 ? '#ffb85c' : '#bfe8ff');
      const [cr, cg, cb] = parseHexToLinear(e.hex || defaultHex);
      const colScale = isAlpha ? 1.0 : hdrBoost;

      const base = slotCount * strideF;
      // p0: startIdx, count, mode, seed
      emitterStaging[base + 0] = cursor;
      emitterStaging[base + 1] = count;
      emitterStaging[base + 2] = mode;
      emitterStaging[base + 3] = Number(seed ?? 1337) + i * 73.13;
      // p1: playTime, delay, dur, speed
      emitterStaging[base + 4] = Number(playTime ?? 0);
      emitterStaging[base + 5] = Number(e.delay ?? 0);
      emitterStaging[base + 6] = Number(e.dur ?? 0.75);
      emitterStaging[base + 7] = Number(e.speed ?? 4.0);
      // p2: curl, size, stretch, radius
      emitterStaging[base + 8] = Number(e.curl ?? 1.2);
      emitterStaging[base + 9] = Number(e.size ?? 0.14);
      emitterStaging[base + 10] = Number(e.stretch ?? (mode === 4 ? 1.6 : 0.0));
      emitterStaging[base + 11] = Number(e.radius ?? 1.3);
      // p3: yOff, pitch, roll, yawOff
      emitterStaging[base + 12] = Number(e.yOff ?? 0);
      emitterStaging[base + 13] = Number(e.pitch ?? 0);
      emitterStaging[base + 14] = Number(e.roll ?? 0);
      emitterStaging[base + 15] = Number(e.yawOff ?? 0);
      // p4: rgb * colScale, alpha
      emitterStaging[base + 16] = cr * colScale;
      emitterStaging[base + 17] = cg * colScale;
      emitterStaging[base + 18] = cb * colScale;
      emitterStaging[base + 19] = Number(e.alpha ?? 1.0);
      // p5: blend, hdrBoost, dt, reserved
      emitterStaging[base + 20] = blend;
      emitterStaging[base + 21] = hdrBoost;
      emitterStaging[base + 22] = Number(dt ?? 0.016);
      emitterStaging[base + 23] = 0;

      const m = slotMeta[slotCount];
      m.startIdx = cursor;
      m.count = count;
      m.blend = blend;
      m.mode = mode;
      m.spriteId = e.spriteId || '';

      cursor += count;
      slotCount++;
    }

    lastSlotCount = slotCount;
    lastActiveParticles = cursor;
    return slotCount;
  }

  /**
   * Run GPU compute shader pass BEFORE beginRenderPass().
   * Returns total active particle capacity dispatched this frame.
   */
  function prepare(encoder, dt, playTime, seed, emitters) {
    const slotCount = packEmitters(dt, playTime, seed, emitters);
    if (slotCount === 0 || !encoder) return 0;

    device.queue.writeBuffer(
      emitterUniBuf,
      0,
      emitterStaging.buffer,
      0,
      slotCount * EMITTER_STRIDE,
    );

    const cpass = encoder.beginComputePass({ label: 'particles_compute_pass' });
    cpass.setPipeline(computePipeline);
    for (let i = 0; i < slotCount; i++) {
      const m = slotMeta[i];
      const workgroups = Math.ceil(m.count / 64);
      if (workgroups > 0) {
        cpass.setBindGroup(0, computeBG, [i * EMITTER_STRIDE]);
        cpass.dispatchWorkgroups(workgroups);
      }
    }
    cpass.end();
    return lastActiveParticles;
  }

  /**
   * Draw all prepared particle emitters INSIDE an active render pass.
   */
  function draw(passEncoder, viewProj, camRight, camUp, emitters) {
    if (!passEncoder || lastSlotCount === 0) return;
    if (Array.isArray(emitters) && emitters.length === 0) return;

    // Upload frame camera uniform (zero allocations)
    for (let i = 0; i < 16; i++) frameStaging[i] = viewProj[i];
    frameStaging[16] = camRight[0];
    frameStaging[17] = camRight[1];
    frameStaging[18] = camRight[2];
    frameStaging[19] = 0;
    frameStaging[20] = camUp[0];
    frameStaging[21] = camUp[1];
    frameStaging[22] = camUp[2];
    frameStaging[23] = 0;
    frameStaging[24] = lastActiveParticles;
    frameStaging[25] = 0;
    frameStaging[26] = 0;
    frameStaging[27] = 0;
    device.queue.writeBuffer(frameUniBuf, 0, frameStaging.buffer, 0, FRAME_UNI_BYTES);

    // Draw alpha-blended ink splatters first, then additive HDR sparks/embers on top
    for (let pass = 0; pass < 2; pass++) {
      const wantAlpha = pass === 0 ? 1 : 0;
      let boundPipe = false;
      for (let i = 0; i < lastSlotCount; i++) {
        const m = slotMeta[i];
        if (m.blend !== wantAlpha || m.count <= 0) continue;
        if (!boundPipe) {
          passEncoder.setPipeline(wantAlpha ? pipeAlpha : pipeAdd);
          boundPipe = true;
        }
        passEncoder.setBindGroup(0, renderFrameBG, [i * EMITTER_STRIDE]);
        passEncoder.setBindGroup(1, resolveSpriteBG(m.spriteId, wantAlpha === 1 || m.mode === 3));
        passEncoder.draw(6, m.count, 0, 0);
      }
    }
  }

  /**
   * Convenience wrapper respecting WebGPU pass ordering:
   * - If called with (encoder, null, ...) before beginRenderPass, runs prepare().
   * - If called with (null, passEncoder, ...) inside render pass, runs draw().
   * - If both encoder and passEncoder are passed, warns once (cannot run compute inside render pass) and draws only.
   */
  function updateAndDraw(encoder, passEncoder, viewProj, camRight, camUp, dt, playTime, seed, emitters) {
    if (encoder && passEncoder) {
      if (!warnedOrdering) {
        console.warn(
          '[particles.js] WebGPU forbids compute passes inside an active render pass. Call prepare(encoder, dt, playTime, seed, emitters) BEFORE beginRenderPass() and draw(passEncoder, viewProj, camRight, camUp, emitters) inside it.'
        );
        warnedOrdering = true;
      }
      draw(passEncoder, viewProj, camRight, camUp, emitters);
      return;
    }
    if (encoder) {
      prepare(encoder, dt, playTime, seed, emitters);
    }
    if (passEncoder) {
      draw(passEncoder, viewProj, camRight, camUp, emitters);
    }
  }

  function getActiveCount() {
    return lastActiveParticles;
  }

  function dispose() {
    particleBuf.destroy();
    emitterUniBuf.destroy();
    frameUniBuf.destroy();
    defaultGlowTex.destroy();
    defaultInkTex.destroy();
    for (const entry of spriteCache.values()) {
      entry.texture.destroy();
    }
    spriteCache.clear();
  }

  return {
    setSpriteBitmap,
    prepare,
    draw,
    updateAndDraw,
    getActiveCount,
    dispose,
    destroy: dispose,
  };
}
