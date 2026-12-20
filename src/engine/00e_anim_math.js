  // ================= engine/00e_anim_math.js =================
  // ================= ENGINE: HEADLESS PROCEDURAL ANIMATION MATH CORE =================
  // Pure JS, zero-allocation (when caller supplies `out`), zero DOM / WebGPU dependencies.
  // Runs identically in Node.js (headless verification) and bundled browser IIFE scope.

  const ANIM_TWO_PI = Math.PI * 2.0;
  const ANIM_EXPO_MIN = 0.0009765625; // 2^-10
  const ANIM_EXPO_INV_SPAN = 1.0 / (1.0 - ANIM_EXPO_MIN);

  function _animClamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // 1) Scalar Second-Order Spring Dynamics (pole-matched, dt-spike stable)
  // f = natural frequency (Hz), zeta = damping ratio (<1 bouncy, =1 critical, >1 sluggish), r = initial response
  function createSecondOrderSpring(f, zeta, r, x0) {
    let freq = Math.max(0.05, Number.isFinite(f) ? f : 2.0);
    let damp = Math.max(0.0, Number.isFinite(zeta) ? zeta : 1.0);
    let resp = Number.isFinite(r) ? r : 0.0;

    let k1 = damp / (Math.PI * freq);
    let k2 = 1.0 / ((ANIM_TWO_PI * freq) * (ANIM_TWO_PI * freq));
    let k3 = (resp * damp) / (ANIM_TWO_PI * freq);

    let y = Number.isFinite(x0) ? x0 : 0.0;
    let yd = 0.0;
    let xp = y;

    function configure(nf, nzeta, nr) {
      freq = Math.max(0.05, Number.isFinite(nf) ? nf : freq);
      damp = Math.max(0.0, Number.isFinite(nzeta) ? nzeta : damp);
      resp = Number.isFinite(nr) ? nr : resp;
      k1 = damp / (Math.PI * freq);
      k2 = 1.0 / ((ANIM_TWO_PI * freq) * (ANIM_TWO_PI * freq));
      k3 = (resp * damp) / (ANIM_TWO_PI * freq);
    }

    function reset(nx0) {
      const v = Number.isFinite(nx0) ? nx0 : 0.0;
      y = v;
      xp = v;
      yd = 0.0;
    }

    function impulse(dv) {
      if (Number.isFinite(dv)) yd += dv;
    }

    function step(x, dt) {
      if (!Number.isFinite(dt) || dt <= 1e-6) {
        if (Number.isFinite(x)) xp = x; // Prevent one-frame xd velocity spike on resume when r != 0
        return y;
      }
      const target = Number.isFinite(x) ? x : y;
      const safeDt = dt > 0.25 ? 0.25 : dt;
      const xd = (target - xp) / safeDt;
      xp = target;
      // Stability clamp prevents numerical explosion on frame spikes or tab resumes
      const minK2 = safeDt * safeDt * 0.5 + safeDt * k1 * 0.5;
      const k2Stable = Math.max(k2, minK2, safeDt * k1);
      y += safeDt * yd;
      yd += (safeDt * (target + k3 * xd - y - k1 * yd)) / k2Stable;
      return y;
    }

    return {
      configure,
      reset,
      impulse,
      step,
      getValue: () => y,
      getVelocity: () => yd,
    };
  }

  // 2) Flat 3D Second-Order Spring Dynamics (zero-alloc, writes to caller out3)
  function createSecondOrderSpring3(f, zeta, r, x0, y0, z0) {
    let freq = Math.max(0.05, Number.isFinite(f) ? f : 2.0);
    let damp = Math.max(0.0, Number.isFinite(zeta) ? zeta : 1.0);
    let resp = Number.isFinite(r) ? r : 0.0;

    let k1 = damp / (Math.PI * freq);
    let k2 = 1.0 / ((ANIM_TWO_PI * freq) * (ANIM_TWO_PI * freq));
    let k3 = (resp * damp) / (ANIM_TWO_PI * freq);

    let yx = Number.isFinite(x0) ? x0 : 0.0;
    let yy = Number.isFinite(y0) ? y0 : 0.0;
    let yz = Number.isFinite(z0) ? z0 : 0.0;
    let vdx = 0.0, vdy = 0.0, vdz = 0.0;
    let xpx = yx, xpy = yy, xpz = yz;

    function configure(nf, nzeta, nr) {
      freq = Math.max(0.05, Number.isFinite(nf) ? nf : freq);
      damp = Math.max(0.0, Number.isFinite(nzeta) ? nzeta : damp);
      resp = Number.isFinite(nr) ? nr : resp;
      k1 = damp / (Math.PI * freq);
      k2 = 1.0 / ((ANIM_TWO_PI * freq) * (ANIM_TWO_PI * freq));
      k3 = (resp * damp) / (ANIM_TWO_PI * freq);
    }

    function reset(nx, ny, nz) {
      yx = xpx = Number.isFinite(nx) ? nx : 0.0;
      yy = xpy = Number.isFinite(ny) ? ny : 0.0;
      yz = xpz = Number.isFinite(nz) ? nz : 0.0;
      vdx = 0.0; vdy = 0.0; vdz = 0.0;
    }

    function impulse(dvx, dvy, dvz) {
      if (Number.isFinite(dvx)) vdx += dvx;
      if (Number.isFinite(dvy)) vdy += dvy;
      if (Number.isFinite(dvz)) vdz += dvz;
    }

    function step(tx, ty, tz, dt, out3) {
      if (!Number.isFinite(dt) || dt <= 1e-6) {
        if (Number.isFinite(tx)) xpx = tx;
        if (Number.isFinite(ty)) xpy = ty;
        if (Number.isFinite(tz)) xpz = tz;
        if (out3) { out3[0] = yx; out3[1] = yy; out3[2] = yz; }
        return out3;
      }
      const rx = Number.isFinite(tx) ? tx : yx;
      const ry = Number.isFinite(ty) ? ty : yy;
      const rz = Number.isFinite(tz) ? tz : yz;
      const safeDt = dt > 0.25 ? 0.25 : dt;
      const invDt = 1.0 / safeDt;
      const xdx = (rx - xpx) * invDt;
      const xdy = (ry - xpy) * invDt;
      const xdz = (rz - xpz) * invDt;
      xpx = rx; xpy = ry; xpz = rz;

      const minK2 = safeDt * safeDt * 0.5 + safeDt * k1 * 0.5;
      const k2Stable = Math.max(k2, minK2, safeDt * k1);
      const scale = safeDt / k2Stable;

      yx += safeDt * vdx;
      yy += safeDt * vdy;
      yz += safeDt * vdz;

      vdx += scale * (rx + k3 * xdx - yx - k1 * vdx);
      vdy += scale * (ry + k3 * xdy - yy - k1 * vdy);
      vdz += scale * (rz + k3 * xdz - yz - k1 * vdz);

      if (out3) {
        out3[0] = yx;
        out3[1] = yy;
        out3[2] = yz;
      }
      return out3;
    }

    function getValue(out3) {
      if (out3) { out3[0] = yx; out3[1] = yy; out3[2] = yz; }
      return out3;
    }

    function getVelocity(out3) {
      if (out3) { out3[0] = vdx; out3[1] = vdy; out3[2] = vdz; }
      return out3;
    }

    return { configure, reset, impulse, step, getValue, getVelocity };
  }

  // 3) Single-Channel Kinematic Chain Lag Buffer (fixed-size Float32Array ring buffer with linear interpolation)
  // Smoothly propagates hip (0ms) -> spine (+25ms) -> shoulder (+45ms) -> elbow (+65ms) -> wrist (+85ms) -> bladeTip (+110ms)
  function createKinematicLagBuffer(maxSamples, sampleDt) {
    const cap = Math.max(4, (maxSamples | 0) || 64);
    const stepDt = Math.max(1e-4, Number.isFinite(sampleDt) ? sampleDt : (1.0 / 60.0));
    const buf = new Float32Array(cap);
    let head = 0;
    let filled = 0;

    function reset(initialVal) {
      const v = Number.isFinite(initialVal) ? initialVal : 0.0;
      buf.fill(v);
      head = 0;
      filled = cap;
    }

    function push(val) {
      const v = Number.isFinite(val) ? val : 0.0;
      head = (head + 1) % cap;
      buf[head] = v;
      if (filled < cap) filled++;
    }

    function sampleLag(lagSeconds) {
      if (filled === 0) return 0.0;
      const lag = (Number.isFinite(lagSeconds) && lagSeconds > 0.0) ? lagSeconds : 0.0;
      const maxLagSamples = Math.max(0, filled - 1);
      const exactIdx = _animClamp(lag / stepDt, 0.0, maxLagSamples);
      const i0 = Math.floor(exactIdx);
      const i1 = Math.min(maxLagSamples, i0 + 1);
      const frac = exactIdx - i0;
      const p0 = (head - i0 + cap) % cap;
      const p1 = (head - i1 + cap) % cap;
      return buf[p0] * (1.0 - frac) + buf[p1] * frac;
    }

    return {
      reset,
      push,
      sampleLag,
      getSampleDt: () => stepDt,
      getCapacity: () => cap,
    };
  }

  // 4) Asymmetric 4-Phase Greatsword Swing Curve (C0-continuous across all phase boundaries)
  // Produces heavy anticipation, rapid active strike, peak velocity marker, damped overshoot follow-through & recovery.
  // Note: intentional sharp deceleration transition at sEnd models heavy blade impact stop.
  function _animEaseInExpo(t) {
    if (t <= 0.0) return 0.0;
    if (t >= 1.0) return 1.0;
    return (Math.pow(2.0, 10.0 * (t - 1.0)) - ANIM_EXPO_MIN) * ANIM_EXPO_INV_SPAN;
  }

  function _animEaseOutCubic(t) {
    const inv = 1.0 - t;
    return 1.0 - inv * inv * inv;
  }

  function evalGreatswordSwingCurve(tNorm, windupEnd, strikeEnd, followEnd, out) {
    const p = _animClamp(tNorm, 0.0, 1.0);
    const wEnd = _animClamp(windupEnd !== undefined ? windupEnd : 0.30, 0.02, 0.85);
    const sEnd = _animClamp(strikeEnd !== undefined ? strikeEnd : 0.50, wEnd + 0.02, 0.92);
    const fEnd = _animClamp(followEnd !== undefined ? followEnd : 0.78, sEnd + 0.02, 0.99);

    let anticipation = 0.0;
    let active = 0.0;
    let velocityPeak = 0.0;
    let followThrough = 0.0;
    let recovery = 0.0;
    let signedSwing = 0.0;

    if (p <= wEnd) {
      const u = p / wEnd;
      // Slow pull-back with cubic ease-in-out
      anticipation = u * u * (3.0 - 2.0 * u);
      signedSwing = -0.35 * anticipation;
    } else if (p <= sEnd) {
      const u = (p - wEnd) / (sEnd - wEnd);
      // Fast snap acceleration into heavy cleave (exact 0->1 C0-normalized blend)
      const accel = _animEaseInExpo(u) * 0.45 + _animEaseOutCubic(u) * 0.55;
      anticipation = 1.0 - u;
      active = accel;
      velocityPeak = Math.sin(u * Math.PI);
      signedSwing = -0.35 * (1.0 - u) + 1.0 * accel;
    } else if (p <= fEnd) {
      const u = (p - sEnd) / (fEnd - sEnd);
      // Slight damped overshoot past 1.0 to convey massive blade momentum
      const overshoot = Math.sin(u * Math.PI) * 0.14 * (1.0 - u * 0.55);
      active = 1.0;
      followThrough = _animEaseOutCubic(u);
      signedSwing = 1.0 + overshoot;
    } else {
      const u = (p - fEnd) / (1.0 - fEnd);
      const settle = 1.0 - u * u * (3.0 - 2.0 * u);
      active = settle; // Smoothly ramps 1.0 -> 0.0 across recovery (fixes C0 step drop at fEnd)
      recovery = u;
      followThrough = 1.0 - u;
      signedSwing = settle;
    }

    if (out) {
      out.anticipation = anticipation;
      out.active = active;
      out.velocityPeak = velocityPeak;
      out.followThrough = followThrough;
      out.recovery = recovery;
      out.signedSwing = signedSwing;
      return out;
    }
    return { anticipation, active, velocityPeak, followThrough, recovery, signedSwing };
  }

  // 5) 2-Bone Analytic IK Solver (Law of Cosines, zero-alloc when `out` is provided)
  // Writes mid/elbow joint into out[0..2] and clamped end effector into out[3..5].
  function solveTwoBoneIK(
    rx, ry, rz,
    tx, ty, tz,
    px, py, pz,
    lenA, lenB,
    out
  ) {
    const srx = Number.isFinite(rx) ? rx : 0.0;
    const sry = Number.isFinite(ry) ? ry : 0.0;
    const srz = Number.isFinite(rz) ? rz : 0.0;
    const stx = Number.isFinite(tx) ? tx : srx;
    const sty = Number.isFinite(ty) ? ty : sry;
    const stz = Number.isFinite(tz) ? tz : srz;
    const spx = Number.isFinite(px) ? px : srx;
    const spy = Number.isFinite(py) ? py : sry + 1.0;
    const spz = Number.isFinite(pz) ? pz : srz;

    const a = Math.max(1e-4, Number.isFinite(lenA) ? lenA : 1e-4);
    const b = Math.max(1e-4, Number.isFinite(lenB) ? lenB : 1e-4);

    const dx = stx - srx;
    const dy = sty - sry;
    const dz = stz - srz;
    const rawDist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    let ux = 1.0, uy = 0.0, uz = 0.0;
    if (rawDist > 1e-6) {
      const invD = 1.0 / rawDist;
      ux = dx * invD; uy = dy * invD; uz = dz * invD;
    }

    const minReach = Math.abs(a - b) + 1e-4;
    const maxReach = a + b - 1e-4;
    const d = _animClamp(rawDist, minReach, maxReach);

    // Law of cosines: projection along root->target and perpendicular bend height
    const cosAngle = _animClamp((a * a + d * d - b * b) / (2.0 * a * d), -1.0, 1.0);
    const along = a * cosAngle;
    const perp = Math.sqrt(Math.max(0.0, a * a - along * along));

    // Orthogonalize pole vector against target axis (with safe fallback if collinear)
    const pdx = spx - srx;
    const pdy = spy - sry;
    const pdz = spz - srz;
    const pDot = pdx * ux + pdy * uy + pdz * uz;
    let ox = pdx - pDot * ux;
    let oy = pdy - pDot * uy;
    let oz = pdz - pDot * uz;
    let oLen = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (oLen < 1e-5) {
      // Fallback axis orthogonal to u
      const ax = Math.abs(uy) < 0.9 ? 0.0 : 1.0;
      const ay = Math.abs(uy) < 0.9 ? 1.0 : 0.0;
      const az = 0.0;
      ox = ay * uz - az * uy;
      oy = az * ux - ax * uz;
      oz = ax * uy - ay * ux;
      oLen = Math.sqrt(ox * ox + oy * oy + oz * oz);
    }
    const invO = oLen > 1e-6 ? (1.0 / oLen) : 0.0;
    ox *= invO; oy *= invO; oz *= invO;

    const ex = srx + ux * along + ox * perp;
    const ey = sry + uy * along + oy * perp;
    const ez = srz + uz * along + oz * perp;

    const fx = srx + ux * d;
    const fy = sry + uy * d;
    const fz = srz + uz * d;

    if (out) {
      out[0] = ex; out[1] = ey; out[2] = ez;
      out[3] = fx; out[4] = fy; out[5] = fz;
      return out;
    }
    return new Float32Array([ex, ey, ez, fx, fy, fz]);
  }

  // 6) Shortest-path Quaternion Slerp (zero-alloc, writes [x, y, z, w] into out)
  function quatSlerp(a, b, t, out) {
    const u = _animClamp(t, 0.0, 1.0);
    let ax = a[0], ay = a[1], az = a[2], aw = a[3];
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];

    let dot = ax * bx + ay * by + az * bz + aw * bw;
    if (dot < 0.0) {
      dot = -dot;
      bx = -bx; by = -by; bz = -bz; bw = -bw;
    }

    let rx, ry, rz, rw;
    if (dot > 0.9995) {
      rx = ax + u * (bx - ax);
      ry = ay + u * (by - ay);
      rz = az + u * (bz - az);
      rw = aw + u * (bw - aw);
    } else {
      const theta0 = Math.acos(_animClamp(dot, -1.0, 1.0));
      const sinTheta0 = Math.sin(theta0);
      if (sinTheta0 < 1e-6) {
        rx = ax; ry = ay; rz = az; rw = aw;
      } else {
        const theta = theta0 * u;
        const sinTheta = Math.sin(theta);
        const s0 = Math.cos(theta) - dot * sinTheta / sinTheta0;
        const s1 = sinTheta / sinTheta0;
        rx = s0 * ax + s1 * bx;
        ry = s0 * ay + s1 * by;
        rz = s0 * az + s1 * bz;
        rw = s0 * aw + s1 * bw;
      }
    }

    const lenSq = rx * rx + ry * ry + rz * rz + rw * rw;
    if (out) {
      if (!Number.isFinite(lenSq) || lenSq < 1e-16) {
        out[0] = 0.0; out[1] = 0.0; out[2] = 0.0; out[3] = 1.0;
        return out;
      }
      const invLen = 1.0 / Math.sqrt(lenSq);
      out[0] = rx * invLen;
      out[1] = ry * invLen;
      out[2] = rz * invLen;
      out[3] = rw * invLen;
      return out;
    }
    if (!Number.isFinite(lenSq) || lenSq < 1e-16) return new Float32Array([0.0, 0.0, 0.0, 1.0]);
    const invLen = 1.0 / Math.sqrt(lenSq);
    return new Float32Array([rx * invLen, ry * invLen, rz * invLen, rw * invLen]);
  }

  // 7) Exact Analytical Spring & Inertialization Primitives
  // Grounded in Daniel Holden, "Spring-It-On: The Game Developer's Spring-Roll-Call"
  // (https://theorangeduck.com/page/spring-roll-call)
  const ANIM_LN2 = 0.6931471805599453;

  function animFastNegExp(x) {
    const sx = (Number.isFinite(x) && x > 0.0) ? x : 0.0;
    return 1.0 / (1.0 + sx + 0.48 * sx * sx + 0.235 * sx * sx * sx);
  }

  function animHalflifeToDamping(halflife, eps) {
    const e = (Number.isFinite(eps) && eps > 0.0) ? eps : 1e-5;
    const h = (Number.isFinite(halflife) && halflife > 0.0) ? halflife : 0.0;
    return (4.0 * ANIM_LN2) / (h + e);
  }

  // Exact critically damped spring (simple_spring_damper_exact / decay_spring_damper_exact).
  // Uses Math.exp for exact dt-invariance: N substeps of dt/N match 1 step of dt.
  function createExactDamperSpring(halflife, x0) {
    let hl = (Number.isFinite(halflife) && halflife > 0.0) ? halflife : 0.1;
    let x = Number.isFinite(x0) ? x0 : 0.0;
    let v = 0.0;

    function setHalflife(nhl) {
      if (Number.isFinite(nhl) && nhl > 0.0) hl = nhl;
    }

    function reset(nx0, nv0) {
      x = Number.isFinite(nx0) ? nx0 : 0.0;
      v = Number.isFinite(nv0) ? nv0 : 0.0;
    }

    function impulse(dv) {
      if (Number.isFinite(dv)) v += dv;
    }

    function step(xGoal, dt) {
      if (!Number.isFinite(dt) || dt <= 0.0) return x;
      const g = Number.isFinite(xGoal) ? xGoal : x;
      const y = animHalflifeToDamping(hl) * 0.5;
      const j0 = x - g;
      const j1 = v + j0 * y;
      const eydt = Math.exp(-y * dt);
      x = eydt * (j0 + j1 * dt) + g;
      v = eydt * (v - j1 * y * dt);
      return x;
    }

    function decay(dt) {
      return step(0.0, dt);
    }

    return {
      setHalflife,
      reset,
      impulse,
      step,
      decay,
      getValue: () => x,
      getVelocity: () => v,
    };
  }

  // Exact 3-regime analytical spring damper (under-damped, critically damped, over-damped).
  // Parameterized by intuitive dampingRatio (<1 bouncy, =1 critical, >1 sluggish) and halflife.
  function createExactSpringDamperRatio(dampingRatio, halflife, x0) {
    let ratio = Math.max(1e-4, Number.isFinite(dampingRatio) ? dampingRatio : 1.0);
    let hl = (Number.isFinite(halflife) && halflife > 0.0) ? halflife : 0.12;
    let x = Number.isFinite(x0) ? x0 : 0.0;
    let v = 0.0;
    const eps = 1e-5;

    function configure(nRatio, nHalflife) {
      if (Number.isFinite(nRatio) && nRatio > 0.0) ratio = Math.max(1e-4, nRatio);
      if (Number.isFinite(nHalflife) && nHalflife > 0.0) hl = nHalflife;
    }

    function reset(nx0, nv0) {
      x = Number.isFinite(nx0) ? nx0 : 0.0;
      v = Number.isFinite(nv0) ? nv0 : 0.0;
    }

    function impulse(dv) {
      if (Number.isFinite(dv)) v += dv;
    }

    function step(xGoal, vGoal, dt) {
      if (!Number.isFinite(dt) || dt <= 0.0) return x;
      const g = Number.isFinite(xGoal) ? xGoal : x;
      const q = Number.isFinite(vGoal) ? vGoal : 0.0;
      const d = animHalflifeToDamping(hl, eps);
      const halfRatio = d / (ratio * 2.0);
      const s = halfRatio * halfRatio;
      const c = g + (d * q) / (s + eps);
      const y = d * 0.5;
      const disc = s - (d * d) * 0.25;

      if (Math.abs(disc) < eps) {
        // Critically damped
        const j0 = x - c;
        const j1 = v + j0 * y;
        const eydt = Math.exp(-y * dt);
        x = eydt * (j0 + j1 * dt) + c;
        v = eydt * (v - j1 * y * dt);
      } else if (disc > 0.0) {
        // Under-damped
        const w = Math.sqrt(disc);
        const dx = x - c;
        const j0 = dx;
        const j1 = (v + y * dx) / w;
        const eydt = Math.exp(-y * dt);
        const cosW = Math.cos(w * dt);
        const sinW = Math.sin(w * dt);
        const osc = j0 * cosW + j1 * sinW;
        const dOsc = -j0 * sinW + j1 * cosW;
        x = eydt * osc + c;
        v = eydt * (-y * osc + w * dOsc);
      } else {
        // Over-damped
        const sq = Math.sqrt(Math.max(0.0, d * d - 4.0 * s));
        const y0 = (d + sq) * 0.5;
        const y1 = (d - sq) * 0.5;
        const j1 = (c * y0 - x * y0 - v) / (y1 - y0);
        const j0 = x - j1 - c;
        const ey0dt = Math.exp(-y0 * dt);
        const ey1dt = Math.exp(-y1 * dt);
        x = j0 * ey0dt + j1 * ey1dt + c;
        v = -y0 * j0 * ey0dt - y1 * j1 * ey1dt;
      }
      return x;
    }

    return {
      configure,
      reset,
      impulse,
      step,
      getValue: () => x,
      getVelocity: () => v,
    };
  }

  // Exact Inertialization Blender (zero-alloc offset decay for seamless combo/state transitions)
  function createExactInertializer(halflife) {
    let hl = (Number.isFinite(halflife) && halflife > 0.0) ? halflife : 0.08;
    let offX = 0.0;
    let offV = 0.0;

    function setHalflife(nhl) {
      if (Number.isFinite(nhl) && nhl > 0.0) hl = nhl;
    }

    function reset() {
      offX = 0.0;
      offV = 0.0;
    }

    function transition(srcX, srcV, dstX, dstV) {
      const sx = Number.isFinite(srcX) ? srcX : 0.0;
      const sv = Number.isFinite(srcV) ? srcV : 0.0;
      const dx = Number.isFinite(dstX) ? dstX : 0.0;
      const dv = Number.isFinite(dstV) ? dstV : 0.0;
      offX = (sx + offX) - dx;
      offV = (sv + offV) - dv;
    }

    function update(inX, inV, dt, out) {
      const ix = Number.isFinite(inX) ? inX : 0.0;
      const iv = Number.isFinite(inV) ? inV : 0.0;
      if (Number.isFinite(dt) && dt > 0.0) {
        const y = animHalflifeToDamping(hl) * 0.5;
        const j1 = offV + offX * y;
        const eydt = Math.exp(-y * dt);
        offX = eydt * (offX + j1 * dt);
        offV = eydt * (offV - j1 * y * dt);
      }
      if (out) {
        out.x = ix + offX;
        out.v = iv + offV;
        return out;
      }
      return { x: ix + offX, v: iv + offV };
    }

    return {
      setHalflife,
      reset,
      transition,
      update,
      getOffset: () => offX,
      getOffsetVelocity: () => offV,
    };
  }

  // Heavy weapon frame-data timing ratios (startup ~28-34%, active ~18%, follow-through ~30%, recovery ~18-24%)
  const ANIM_GREATSWORD_TIMING_PRESETS = Object.freeze({
    overhead: Object.freeze({ windupEnd: 0.30, strikeEnd: 0.48, followEnd: 0.78, hitstopMs: 66 }),
    cleave:   Object.freeze({ windupEnd: 0.28, strikeEnd: 0.46, followEnd: 0.76, hitstopMs: 55 }),
    finisher: Object.freeze({ windupEnd: 0.34, strikeEnd: 0.52, followEnd: 0.84, hitstopMs: 85 }),
  });


