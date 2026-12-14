// =========================================================
// 0. HEADLESS 3D VECTOR, QUATERNION & MATRIX4 MATH KERNEL
// =========================================================
export const Vec3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ],
  length: (a) => Math.hypot(a[0], a[1], a[2]),
  normalize: (a) => {
    const len = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / len, a[1] / len, a[2] / len];
  },
  distance: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  reflect: (v, n) => {
    const d = 2 * (v[0] * n[0] + v[1] * n[1] + v[2] * n[2]);
    return [v[0] - d * n[0], v[1] - d * n[1], v[2] - d * n[2]];
  },
  toBlenderZUp: (v) => [Number(v[0].toFixed(4)), Number((-v[2]).toFixed(4)), Number(v[1].toFixed(4))],
  fromBlenderZUp: (v) => [v[0], v[2], -v[1]]
};

export const Quat = {
  identity: () => [0, 0, 0, 1],
  fromAxisAngle: (axis, rad) => {
    const n = Vec3.normalize(axis);
    const h = rad * 0.5, s = Math.sin(h);
    return [n[0] * s, n[1] * s, n[2] * s, Math.cos(h)];
  },
  fromEuler: (rx, ry, rz) => {
    const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
    const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
    const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
    return [
      sx * cy * cz + cx * sy * sz,
      cx * sy * cz - sx * cy * sz,
      cx * cy * sz + sx * sy * cz,
      cx * cy * cz - sx * sy * sz
    ];
  },
  multiply: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ],
  slerp: (a, b, t) => {
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const bb = dot < 0 ? [-b[0], -b[1], -b[2], -b[3]] : b;
    dot = Math.abs(dot);
    if (dot > 0.9995) {
      const r = [a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t];
      const len = Math.hypot(r[0], r[1], r[2], r[3]) || 1;
      return [r[0] / len, r[1] / len, r[2] / len, r[3] / len];
    }
    const theta = Math.acos(dot);
    const sinT = Math.sin(theta);
    const w1 = Math.sin((1 - t) * theta) / sinT;
    const w2 = Math.sin(t * theta) / sinT;
    return [a[0] * w1 + bb[0] * w2, a[1] * w1 + bb[1] * w2, a[2] * w1 + bb[2] * w2, a[3] * w1 + bb[3] * w2];
  },
  lookAtDir: (fromVec, toVec) => {
    const dir = Vec3.normalize(Vec3.sub(toVec, fromVec));
    const down = [0, -1, 0];
    const d = Math.max(-1, Math.min(1, Vec3.dot(down, dir)));
    if (d > 0.9999) return [0, 0, 0, 1];
    if (d < -0.9999) return [1, 0, 0, 0];
    const axis = Vec3.cross(down, dir);
    return Quat.fromAxisAngle(axis, Math.acos(d));
  },
  toBlenderWXYZ: (q) => [Number(q[3].toFixed(4)), Number(q[0].toFixed(4)), Number((-q[2]).toFixed(4)), Number(q[1].toFixed(4))]
};

export const Mat4 = {
  fromTRS: (pos, q, scale = [1, 1, 1]) => {
    const [x, y, z, w] = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const [sx, sy, sz] = scale;
    return [
      (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
      (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
      (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
      pos[0], pos[1], pos[2], 1
    ];
  },
  transformPoint: (m, v) => [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]
  ]
};

export const Biometrics = {
  BASE_HEIGHT_CM: 158,
  MAX_ANIME_HEIGHT_CM: 165,
  BASE_BMI: 19.2,
  solveBodyFromWeight: (heightCm, weightKg, headUnitsTall = 5.7) => {
    const hCm = Math.max(120, Math.min(165, Number(heightCm) || 158));
    const wKg = Math.max(28, Math.min(110, Number(weightKg) || 48));
    const heads = Math.max(4.2, Math.min(6.5, Number(headUnitsTall) || 5.7));
    const hM = hCm / 100;
    const bmi = wKg / (hM * hM);
    const rawWidth = Math.sqrt(bmi / 19.2);
    const bodyWidth = Math.max(0.78, Math.min(1.36, rawWidth));
    return {
      heightCm: Number(hCm.toFixed(1)),
      weightKg: Number(wKg.toFixed(1)),
      headUnitsTall: Number(heads.toFixed(2)),
      bmi: Number(bmi.toFixed(2)),
      heightScale: Number((hCm / 158).toFixed(3)),
      bodyWidth: Number(bodyWidth.toFixed(3))
    };
  },
  computeSkeletonPlan: (heightCm, bodyWidth, headUnitsTall = 5.7, bodyType = 'Female') => {
    const H = (Math.max(120, Math.min(165, heightCm)) / 100); // meters
    const bw = bodyWidth;
    const isMale = bodyType === 'Male';
    const heads = Math.max(4.2, Math.min(6.5, headUnitsTall));
    const headH = H / heads;
    const headR = headH * 0.50;

    const ankleY = H * (isMale ? 0.048 : 0.044);
    const pelvisY = H * (isMale ? 0.495 : 0.422);
    const kneeY = ankleY + (pelvisY - ankleY) * 0.50;
    const chinY = H - headH;
    const torsoSpan = chinY - pelvisY;
    const waistY = pelvisY + torsoSpan * (isMale ? 0.20 : 0.145);
    const chestY = pelvisY + torsoSpan * (isMale ? 0.66 : 0.66);
    const shoulderY = pelvisY + torsoSpan * (isMale ? 0.865 : 0.855);
    const neckY = shoulderY + headH * 0.06;
    const headCenterY = chinY + headR;

    // Grounded in semi-realistic anime Male (6.0H) vs Female (5.7H) turnaround proportions
    const shoulderHalfW = headR * (isMale ? 1.70 : 1.14) * bw;
    const waistHalfW = headR * (isMale ? 0.98 : 0.72) * bw;
    const hipHalfW = headR * (isMale ? 1.12 : 1.06) * bw;
    const armTotal = (shoulderY - pelvisY) + H * (isMale ? 0.045 : 0.078);
    const upperArmLen = armTotal * 0.51;
    const forearmLen = armTotal * 0.49;
    const thighLen = pelvisY - kneeY;
    const shinLen = kneeY - ankleY;

    const cm = (m) => Number((m * 100).toFixed(2));
    const hu = (m) => Number((m / headH).toFixed(2));

    return {
      bodyType: isMale ? 'Male' : 'Female',
      totalHeightM: Number(H.toFixed(4)),
      headUnitsTall: heads,
      headHeightM: Number(headH.toFixed(4)),
      headRadius: Number(headR.toFixed(4)),
      landmarksY: {
        ankleY: Number(ankleY.toFixed(4)),
        kneeY: Number(kneeY.toFixed(4)),
        pelvisY: Number(pelvisY.toFixed(4)),
        waistY: Number(waistY.toFixed(4)),
        chestY: Number(chestY.toFixed(4)),
        shoulderY: Number(shoulderY.toFixed(4)),
        neckY: Number(neckY.toFixed(4)),
        chinY: Number(chinY.toFixed(4)),
        headCenterY: Number(headCenterY.toFixed(4))
      },
      widths: {
        shoulderHalfW: Number(shoulderHalfW.toFixed(4)),
        waistHalfW: Number(waistHalfW.toFixed(4)),
        hipHalfW: Number(hipHalfW.toFixed(4))
      },
      limbLengths: {
        upperArmLen: Number(upperArmLen.toFixed(4)),
        forearmLen: Number(forearmLen.toFixed(4)),
        thighLen: Number(thighLen.toFixed(4)),
        shinLen: Number(shinLen.toFixed(4))
      },
      scaleMetrics: {
        totalHeightCm: cm(H),
        headHeightCm: cm(headH),
        headWidthCm: cm(headR * 2 * 0.96),
        neckHeightCm: cm(chinY - shoulderY),
        torsoHeightCm: cm(shoulderY - pelvisY),
        shoulderWidthCm: cm(shoulderHalfW * 2),
        waistWidthCm: cm(waistHalfW * 2),
        hipWidthCm: cm(hipHalfW * 2),
        armLengthCm: cm(armTotal),
        upperArmCm: cm(upperArmLen),
        forearmCm: cm(forearmLen),
        legLengthCm: cm(pelvisY),
        thighCm: cm(thighLen),
        shinCm: cm(shinLen),
        ankleHeightCm: cm(ankleY),
        shoulderToHeadRatio: Number(((shoulderHalfW * 2) / (headR * 2 * 0.96)).toFixed(3)),
        waistToHipRatio: Number((waistHalfW / hipHalfW).toFixed(3)),
        legToHeightPct: Number(((pelvisY / H) * 100).toFixed(1)),
        landmarksHeadUnits: {
          crown: heads,
          chin: hu(chinY),
          shoulder: hu(shoulderY),
          chest: hu(chestY),
          waist: hu(waistY),
          pelvis: hu(pelvisY),
          knee: hu(kneeY),
          ankle: hu(ankleY)
        }
      }
    };
  },
  solveWeightFromScale: (heightScale, bodyWidth) => {
    const hCm = 158 * heightScale;
    const hM = hCm / 100;
    const wKg = 19.2 * (hM * hM) * (bodyWidth * bodyWidth);
    return {
      heightCm: Number(hCm.toFixed(1)),
      weightKg: Number(wKg.toFixed(1)),
      bmi: Number((19.2 * bodyWidth * bodyWidth).toFixed(2))
    };
  }
};

