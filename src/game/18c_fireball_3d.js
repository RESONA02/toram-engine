  // ================= game/18c_fireball_3d.js =================
  // True 3D displaced anime-cel fireball sphere core + organic magnetic charge & comet trail ribbons.
  // Zero per-frame GC allocations, explicit PipelineLayout (no auto layouts), pure LF.
  (function () {
    "use strict";

    function createFireball3DRenderer(device, format, globalBGL, sampleCount) {
      const _wgsl = (typeof WGSL !== "undefined" && WGSL) || (typeof window !== "undefined" && window.WGSL) || null;
      if (!_wgsl || !_wgsl.fireball3d) return null;

      const msaaCount = sampleCount || 1;
      const MAX_SPHERES = 16;
      const SPHERE_INST_FLOATS = 12; // 48 bytes: posAndRad(4) + dirAndTier(4) + params(4)

      const SEG_LON = 24;
      const SEG_LAT = 16;

      const MAX_RIBBONS = 24;
      const SEGMENTS_PER_RIBBON = 10;
      const VERTS_PER_RIBBON = SEGMENTS_PER_RIBBON * 6; // triangle-list (2 tris per segment)
      const RIBBON_VERT_FLOATS = 14; // 56 bytes: worldPos(3) + ribbonAxis(3) + uvWidth(4) + colorAlpha(4)

      const NUM_CHARGE_TENDRILS = 16;
      const STREAM_STEPS = 24;
      const STREAM_PTS = STREAM_STEPS + 1;

      // ---------- Build indexed UV-sphere (24 x 16), VB0 stride 32 ----------
      const sphereVertCount = (SEG_LON + 1) * (SEG_LAT + 1);
      const sphereVerts = new Float32Array(sphereVertCount * 8);
      let sv = 0;
      for (let i = 0; i <= SEG_LAT; i++) {
        const v = i / SEG_LAT;
        const phi = v * Math.PI;
        const sinPhi = Math.sin(phi);
        const cosPhi = Math.cos(phi);
        for (let j = 0; j <= SEG_LON; j++) {
          const u = j / SEG_LON;
          const theta = u * Math.PI * 2.0;
          const nx = sinPhi * Math.cos(theta);
          const ny = cosPhi;
          const nz = sinPhi * Math.sin(theta);
          // pos
          sphereVerts[sv++] = nx;
          sphereVerts[sv++] = ny;
          sphereVerts[sv++] = nz;
          // normal
          sphereVerts[sv++] = nx;
          sphereVerts[sv++] = ny;
          sphereVerts[sv++] = nz;
          // uv
          sphereVerts[sv++] = u;
          sphereVerts[sv++] = v;
        }
      }

      const sphereIndexCount = SEG_LON * SEG_LAT * 6;
      const sphereIndices = new Uint16Array(sphereIndexCount);
      let si = 0;
      const strideRow = SEG_LON + 1;
      for (let i = 0; i < SEG_LAT; i++) {
        for (let j = 0; j < SEG_LON; j++) {
          const p00 = i * strideRow + j;
          const p01 = p00 + 1;
          const p10 = p00 + strideRow;
          const p11 = p10 + 1;
          // Outward CCW winding
          sphereIndices[si++] = p00;
          sphereIndices[si++] = p01;
          sphereIndices[si++] = p10;
          sphereIndices[si++] = p01;
          sphereIndices[si++] = p11;
          sphereIndices[si++] = p10;
        }
      }

      const sphereVBO = device.createBuffer({
        label: "Fireball3DSphereVBO",
        size: sphereVerts.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(sphereVBO, 0, sphereVerts);

      const sphereIBO = device.createBuffer({
        label: "Fireball3DSphereIBO",
        size: sphereIndices.byteLength,
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(sphereIBO, 0, sphereIndices);

      const sphereInstData = new Float32Array(MAX_SPHERES * SPHERE_INST_FLOATS);
      const sphereInstVBO = device.createBuffer({
        label: "Fireball3DSphereInstVBO",
        size: sphereInstData.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });

      // ---------- Ribbon dynamic vertex buffer (stride 56) ----------
      const ribbonVertData = new Float32Array(MAX_RIBBONS * VERTS_PER_RIBBON * RIBBON_VERT_FLOATS);
      const ribbonVBO = device.createBuffer({
        label: "Fireball3DRibbonVBO",
        size: ribbonVertData.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });

      // ---------- Explicit PipelineLayout & Pipelines ----------
      const pipeLayout = device.createPipelineLayout({
        label: "Fireball3DPipeLayout",
        bindGroupLayouts: [globalBGL],
      });

      const mod = device.createShaderModule({
        label: "Fireball3DWGSL",
        code: _wgsl.fireball3d,
      });

      const alphaBlend = {
        color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
        alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
      };

      const sphereCorePipe = device.createRenderPipeline({
        label: "Fireball3DSphereCorePipe",
        layout: pipeLayout,
        vertex: {
          module: mod,
          entryPoint: "vsSphere",
          buffers: [
            {
              arrayStride: 32,
              stepMode: "vertex",
              attributes: [
                { shaderLocation: 0, offset: 0, format: "float32x3" },
                { shaderLocation: 1, offset: 12, format: "float32x3" },
                { shaderLocation: 2, offset: 24, format: "float32x2" },
              ],
            },
            {
              arrayStride: 48,
              stepMode: "instance",
              attributes: [
                { shaderLocation: 3, offset: 0, format: "float32x4" },
                { shaderLocation: 4, offset: 16, format: "float32x4" },
                { shaderLocation: 5, offset: 32, format: "float32x4" },
              ],
            },
          ],
        },
        fragment: {
          module: mod,
          entryPoint: "fsSphere",
          targets: [{ format, blend: alphaBlend }],
        },
        primitive: {
          topology: "triangle-list",
          cullMode: "back",
          frontFace: "ccw",
        },
        depthStencil: {
          format: "depth24plus",
          depthWriteEnabled: true,
          depthCompare: "less",
        },
        multisample: { count: msaaCount },
      });

      const ribbon3DPipe = device.createRenderPipeline({
        label: "Fireball3DRibbonPipe",
        layout: pipeLayout,
        vertex: {
          module: mod,
          entryPoint: "vsRibbon",
          buffers: [
            {
              arrayStride: 56,
              stepMode: "vertex",
              attributes: [
                { shaderLocation: 0, offset: 0, format: "float32x3" },
                { shaderLocation: 1, offset: 12, format: "float32x3" },
                { shaderLocation: 2, offset: 24, format: "float32x4" },
                { shaderLocation: 3, offset: 40, format: "float32x4" },
              ],
            },
          ],
        },
        fragment: {
          module: mod,
          entryPoint: "fsRibbon",
          targets: [{ format, blend: alphaBlend }],
        },
        primitive: {
          topology: "triangle-list",
          cullMode: "none",
        },
        depthStencil: {
          format: "depth24plus",
          depthWriteEnabled: false,
          depthCompare: "less",
        },
        multisample: { count: msaaCount },
      });

      // ---------- Preallocated tendril seeds (zero GC, organic non-uniform) ----------
      const tPhase = new Float32Array(NUM_CHARGE_TENDRILS);
      const tSpeed = new Float32Array(NUM_CHARGE_TENDRILS);
      const tRadius = new Float32Array(NUM_CHARGE_TENDRILS);
      const tHeight = new Float32Array(NUM_CHARGE_TENDRILS);
      const tAngle = new Float32Array(NUM_CHARGE_TENDRILS);
      const tSide = new Float32Array(NUM_CHARGE_TENDRILS);
      const tOverHead = new Float32Array(NUM_CHARGE_TENDRILS);
      const tWobbleFreq = new Float32Array(NUM_CHARGE_TENDRILS);
      const tWobbleAmp = new Float32Array(NUM_CHARGE_TENDRILS);
      const tArcLen = new Float32Array(NUM_CHARGE_TENDRILS);
      const tWidth = new Float32Array(NUM_CHARGE_TENDRILS);
      const tStartFrac = new Float32Array(NUM_CHARGE_TENDRILS);
      const tArriveFrac = new Float32Array(NUM_CHARGE_TENDRILS);

      function hash01(n) {
        const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
        return s - Math.floor(s);
      }

      const GOLDEN = 2.399963229728653;
      for (let i = 0; i < NUM_CHARGE_TENDRILS; i++) {
        const r1 = hash01(i * 3.17 + 1.1);
        const r2 = hash01(i * 5.23 + 2.3);
        const r3 = hash01(i * 7.41 + 3.7);
        const r4 = hash01(i * 11.13 + 4.9);
        const r5 = hash01(i * 13.37 + 6.1);
        const r6 = hash01(i * 17.71 + 7.3);
        const r7 = hash01(i * 19.19 + 8.5);
        tPhase[i] = r1;
        tSpeed[i] = 0.72 + r2 * (1.38 - 0.72);
        tRadius[i] = 0.90 + r3 * (1.95 - 0.90);
        tHeight[i] = 0.20 + r4 * (1.72 - 0.20);
        // Golden-angle jittered azimuths so spawn ring never looks like a spinning top
        tAngle[i] = i * GOLDEN + (r5 - 0.5) * 0.85;
        tSide[i] = (i & 1) === 0 ? 1.0 : -1.0;
        tOverHead[i] = r6 > 0.72 ? 1.0 : 0.0;
        tWobbleFreq[i] = 1.8 + r5 * 2.4;
        tWobbleAmp[i] = 0.04 + r7 * 0.08;
        tArcLen[i] = 0.30 + r6 * 0.22;
        tWidth[i] = 0.032 + r4 * 0.034;
        // One-shot staggered gather windows inside [0.00 .. 0.88] so ALL 16 fully absorb before launch
        const sf = (i < 8) ? (r1 * 0.28) : (0.22 + r1 * 0.24);
        const span = 0.32 + r2 * 0.14;
        tStartFrac[i] = sf;
        tArriveFrac[i] = Math.min(0.84, Math.max(sf + 0.30, sf + span));
      }

      // ---------- Preallocated scratch arrays (zero per-frame allocations) ----------
      const streamX = new Float32Array(STREAM_PTS);
      const streamY = new Float32Array(STREAM_PTS);
      const streamZ = new Float32Array(STREAM_PTS);

      const sampleX = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleY = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleZ = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleAx = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleAy = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleAz = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleU = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleW = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleR = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleG = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleB = new Float32Array(SEGMENTS_PER_RIBBON + 1);
      const sampleA = new Float32Array(SEGMENTS_PER_RIBBON + 1);

      let sphereCount = 0;
      let ribbonCount = 0;

      function clamp(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
      }

      function writeRibbonVertex(vIdx, wx, wy, wz, ax, ay, az, u, v, halfW, seed, r, g, b, a) {
        const o = vIdx * RIBBON_VERT_FLOATS;
        ribbonVertData[o] = wx;
        ribbonVertData[o + 1] = wy;
        ribbonVertData[o + 2] = wz;
        ribbonVertData[o + 3] = ax;
        ribbonVertData[o + 4] = ay;
        ribbonVertData[o + 5] = az;
        ribbonVertData[o + 6] = u;
        ribbonVertData[o + 7] = v;
        ribbonVertData[o + 8] = halfW;
        ribbonVertData[o + 9] = seed;
        ribbonVertData[o + 10] = r;
        ribbonVertData[o + 11] = g;
        ribbonVertData[o + 12] = b;
        ribbonVertData[o + 13] = a;
      }

      function flushRibbonStrip(seed) {
        if (ribbonCount >= MAX_RIBBONS) return;
        const baseVert = ribbonCount * VERTS_PER_RIBBON;
        let vIdx = baseVert;
        for (let s = 0; s < SEGMENTS_PER_RIBBON; s++) {
          const i0 = s;
          const i1 = s + 1;

          const x0 = sampleX[i0], y0 = sampleY[i0], z0 = sampleZ[i0];
          const ax0 = sampleAx[i0], ay0 = sampleAy[i0], az0 = sampleAz[i0];
          const u0 = sampleU[i0], w0 = sampleW[i0];
          const r0 = sampleR[i0], g0 = sampleG[i0], b0 = sampleB[i0], a0 = sampleA[i0];

          const x1 = sampleX[i1], y1 = sampleY[i1], z1 = sampleZ[i1];
          const ax1 = sampleAx[i1], ay1 = sampleAy[i1], az1 = sampleAz[i1];
          const u1 = sampleU[i1], w1 = sampleW[i1];
          const r1 = sampleR[i1], g1 = sampleG[i1], b1 = sampleB[i1], a1 = sampleA[i1];

          // Two triangles per quad: (0L, 0R, 1L) and (0R, 1R, 1L)
          // Note: v = -1 / +1 gives signed edge coordinate for width expansion in vsRibbon
          writeRibbonVertex(vIdx++, x0, y0, z0, ax0, ay0, az0, u0, -1.0, w0, seed, r0, g0, b0, a0);
          writeRibbonVertex(vIdx++, x0, y0, z0, ax0, ay0, az0, u0,  1.0, w0, seed, r0, g0, b0, a0);
          writeRibbonVertex(vIdx++, x1, y1, z1, ax1, ay1, az1, u1, -1.0, w1, seed, r1, g1, b1, a1);

          writeRibbonVertex(vIdx++, x0, y0, z0, ax0, ay0, az0, u0,  1.0, w0, seed, r0, g0, b0, a0);
          writeRibbonVertex(vIdx++, x1, y1, z1, ax1, ay1, az1, u1,  1.0, w1, seed, r1, g1, b1, a1);
          writeRibbonVertex(vIdx++, x1, y1, z1, ax1, ay1, az1, u1, -1.0, w1, seed, r1, g1, b1, a1);
        }
        ribbonCount++;
      }

      function computeSampleAxes() {
        for (let s = 0; s <= SEGMENTS_PER_RIBBON; s++) {
          const iPrev = s > 0 ? s - 1 : 0;
          const iNext = s < SEGMENTS_PER_RIBBON ? s + 1 : SEGMENTS_PER_RIBBON;
          let tx = sampleX[iNext] - sampleX[iPrev];
          let ty = sampleY[iNext] - sampleY[iPrev];
          let tz = sampleZ[iNext] - sampleZ[iPrev];
          const tLen = Math.hypot(tx, ty, tz);
          if (tLen > 1e-5) {
            tx /= tLen;
            ty /= tLen;
            tz /= tLen;
          } else {
            tx = 0.0;
            ty = 1.0;
            tz = 0.0;
          }
          // fireball_3d.wgsl vsRibbon crosses viewDir with ribbonAxis, so ribbonAxis is the curve tangent
          sampleAx[s] = tx;
          sampleAy[s] = ty;
          sampleAz[s] = tz;
        }
      }

      function reset() {
        sphereCount = 0;
        ribbonCount = 0;
      }

      function pushSphere(x, y, z, radius, backX, backY, backZ, superheat, compress, mode, alpha) {
        if (sphereCount >= MAX_SPHERES) return;
        const o = sphereCount * SPHERE_INST_FLOATS;
        sphereInstData[o] = x;
        sphereInstData[o + 1] = y;
        sphereInstData[o + 2] = z;
        sphereInstData[o + 3] = radius;
        sphereInstData[o + 4] = backX;
        sphereInstData[o + 5] = backY;
        sphereInstData[o + 6] = backZ;
        sphereInstData[o + 7] = 0.0;
        sphereInstData[o + 8] = superheat;
        sphereInstData[o + 9] = compress;
        sphereInstData[o + 10] = mode;
        sphereInstData[o + 11] = alpha;
        sphereCount++;
      }

      function emitMagneticChargeRibbons(orbX, orbY, orbZ, heroX, heroY, heroZ, chargeFrac, comp, pinch) {
        const chargeFracC = clamp(chargeFrac, 0.0, 1.0);
        if (chargeFracC >= 0.88) return;
        const compC = clamp(comp, 0.0, 1.0);
        const pinchC = clamp(pinch, 0.0, 1.0);

        const capMinY = heroY + 0.20;
        const capMaxY = heroY + 1.52;
        const floorY = heroY + 0.10;
        const R_wall = 0.42;
        const R_steer = 0.66;
        const steerSpanInv = 1.0 / (R_steer - R_wall);

        for (let i = 0; i < NUM_CHARGE_TENDRILS; i++) {
          if (ribbonCount >= MAX_RIBBONS) break;

          const startFrac = tStartFrac[i];
          const arriveFrac = tArriveFrac[i];
          if (chargeFracC < startFrac || chargeFracC > arriveFrac + 0.04) continue;

          const spd = tSpeed[i];
          const phase = tPhase[i];
          const localProg = clamp((chargeFracC - startFrac) / Math.max(0.001, arriveFrac - startFrac), 0.0, 1.0);
          const baseRad = tRadius[i] * (1.0 - compC * 0.16);
          const baseH = tHeight[i];
          const ang = tAngle[i] + Math.sin(chargeFracC * 1.45 * spd + phase * 6.2831853) * 0.22;
          const side = tSide[i];
          const overHead = tOverHead[i];
          const wFreq = tWobbleFreq[i];
          const wAmp = tWobbleAmp[i];

          // Irregular spawn point P0
          let px = heroX + Math.cos(ang) * baseRad;
          let py = heroY + baseH;
          let pz = heroZ + Math.sin(ang) * baseRad;

          // Ensure P0 starts outside hero capsule and floor
          if (py < floorY) py = floorY;
          {
            const cy0 = clamp(py, capMinY, capMaxY);
            const rx0 = px - heroX;
            const ry0 = py - cy0;
            const rz0 = pz - heroZ;
            const d0 = Math.hypot(rx0, ry0, rz0);
            if (d0 < R_steer) {
              const inv = d0 > 1e-4 ? (1.0 / d0) : 0.0;
              const nx = d0 > 1e-4 ? rx0 * inv : Math.cos(ang);
              const ny = d0 > 1e-4 ? ry0 * inv : 0.0;
              const nz = d0 > 1e-4 ? rz0 * inv : Math.sin(ang);
              px = heroX + nx * R_steer;
              py = cy0 + ny * R_steer;
              pz = heroZ + nz * R_steer;
            }
          }

          streamX[0] = px;
          streamY[0] = py;
          streamZ[0] = pz;

          // Integrate 24-step 3D streamline from P0 -> orb with capsule wall-avoidance
          let curX = px;
          let curY = py;
          let curZ = pz;
          const initDist = Math.hypot(orbX - px, orbY - py, orbZ - pz);
          const baseStep = Math.max(0.055, (initDist * 1.18) / STREAM_STEPS);

          for (let s = 1; s <= STREAM_STEPS; s++) {
            const t = s / STREAM_STEPS;
            const dx = orbX - curX;
            const dy = orbY - curY;
            const dz = orbZ - curZ;
            const dOrb = Math.hypot(dx, dy, dz);

            if (dOrb < 0.03) {
              curX = orbX;
              curY = orbY;
              curZ = orbZ;
              streamX[s] = curX;
              streamY[s] = curY;
              streamZ[s] = curZ;
              continue;
            }

            const invOrb = 1.0 / dOrb;
            let vx = dx * invOrb;
            let vy = dy * invOrb;
            let vz = dz * invOrb;

            // Smooth magnetic pull accelerating toward the orb
            const pull = 0.55 + 1.45 * t * t;
            const wob = Math.sin(t * wFreq * 3.14159265 + chargeFracC * 2.4 * spd + phase * 11.0) * wAmp * (1.0 - t * 0.85);
            // Gentle tangential bend (non-uniform per tendril, damped near orb)
            const tangX = -vz;
            const tangZ = vx;
            const bend = side * (0.28 + 0.16 * (1.0 - t)) * (1.0 - t * 0.82);

            vx = vx * pull + tangX * (bend + wob);
            vy = vy * pull + Math.cos(t * wFreq * 2.5 + chargeFracC * 2.0 * spd + phase * 7.0) * wAmp * 0.65 * (1.0 - t * 0.85);
            vz = vz * pull + tangZ * (bend + wob);

            const vLen = Math.hypot(vx, vy, vz);
            if (vLen > 1e-5) {
              vx /= vLen;
              vy /= vLen;
              vz /= vLen;
            }

            const stepLen = Math.min(dOrb, baseStep * (0.85 + 0.55 * t));
            let nx = curX + vx * stepLen;
            let ny = curY + vy * stepLen;
            let nz = curZ + vz * stepLen;

            // Hero Body Capsule Wall-Avoidance (impenetrable torso/waist/head capsule)
            const cy = clamp(ny, capMinY, capMaxY);
            const rx = nx - heroX;
            const ry = ny - cy;
            const rz = nz - heroZ;
            const dCap = Math.hypot(rx, ry, rz);

            if (dCap < R_steer) {
              const steer = clamp((R_steer - dCap) * steerSpanInv, 0.0, 1.0);
              let outX, outY, outZ;
              if (dCap > 1e-4) {
                const invC = 1.0 / dCap;
                outX = rx * invC;
                outY = ry * invC;
                outZ = rz * invC;
              } else {
                outX = Math.cos(ang);
                outY = 0.0;
                outZ = Math.sin(ang);
              }

              // Consistent horizontal tangent detour around torso
              let tDetX = -outZ * side;
              let tDetZ = outX * side;
              const tDetLen = Math.hypot(tDetX, tDetZ);
              if (tDetLen > 1e-4) {
                tDetX /= tDetLen;
                tDetZ /= tDetLen;
              }

              const pushAmt = steer * stepLen * 1.35;
              if (overHead > 0.5 && ny > heroY + 1.18) {
                // High tendrils arc smoothly over shoulder/head
                nx += outX * pushAmt * 0.75 + tDetX * pushAmt * 0.35;
                ny += pushAmt * 0.92;
                nz += outZ * pushAmt * 0.75 + tDetZ * pushAmt * 0.35;
              } else {
                nx += outX * pushAmt * 0.65 + tDetX * pushAmt * 0.95;
                ny += outY * pushAmt * 0.25;
                nz += outZ * pushAmt * 0.65 + tDetZ * pushAmt * 0.95;
              }

              // Hard clamp against R_wall so ribbons NEVER clip torso
              const cy2 = clamp(ny, capMinY, capMaxY);
              const rx2 = nx - heroX;
              const ry2 = ny - cy2;
              const rz2 = nz - heroZ;
              const d2 = Math.hypot(rx2, ry2, rz2);
              if (d2 < R_wall) {
                if (d2 > 1e-4) {
                  const s2 = R_wall / d2;
                  nx = heroX + rx2 * s2;
                  ny = cy2 + ry2 * s2;
                  nz = heroZ + rz2 * s2;
                } else {
                  nx = heroX + outX * R_wall;
                  ny = cy2;
                  nz = heroZ + outZ * R_wall;
                }
              }
            }

            if (ny < floorY) ny = floorY;

            // Snap final step cleanly into orb so tendrils converge on core
            if (s === STREAM_STEPS) {
              nx = orbX;
              ny = orbY;
              nz = orbZ;
            }

            curX = nx;
            curY = ny;
            curZ = nz;
            streamX[s] = curX;
            streamY[s] = curY;
            streamZ[s] = curZ;
          }

          // One-shot sliding window [headU - arcLen .. headU] completing absorption by arriveFrac <= 0.84
          const arcLen = tArcLen[i] * (0.85 + 0.30 * compC);
          const headU = localProg * (1.0 + arcLen);
          const tailU = headU - arcLen;

          const startU = clamp(tailU, 0.0, 1.0);
          const endU = clamp(headU, 0.0, 1.0);
          if (endU - startU < 0.04) continue;

          // Color ramp: orange/gold early, shifting leading tips toward blazing cream-gold [1.0, 0.94, 0.68] as comp -> 1.0
          const tipHotMix = clamp((compC - 0.18) / 0.82, 0.0, 1.0);
          const visAlpha = (1.0 - pinchC * 0.55) * (0.72 + 0.28 * Math.sin(localProg * Math.PI));

          for (let s = 0; s <= SEGMENTS_PER_RIBBON; s++) {
            const frac = s / SEGMENTS_PER_RIBBON;
            const u = startU + (endU - startU) * frac;
            const fIdx = u * STREAM_STEPS;
            const i0 = Math.min(STREAM_STEPS - 1, Math.floor(fIdx));
            const i1 = i0 + 1;
            const lt = fIdx - i0;

            sampleX[s] = streamX[i0] + (streamX[i1] - streamX[i0]) * lt;
            sampleY[s] = streamY[i0] + (streamY[i1] - streamY[i0]) * lt;
            sampleZ[s] = streamZ[i0] + (streamZ[i1] - streamZ[i0]) * lt;
            sampleU[s] = frac;

            // vsRibbon applies crisp head/tail taper in shader; pass base half-width scaled by charge state
            const taper = Math.sin(frac * Math.PI);
            sampleW[s] = tWidth[i] * 1.18 * (1.0 + compC * 0.24 - pinchC * 0.30);

            // Tail: orange -> mid: blazing gold [1.0, 0.86, 0.36] -> tip: warm incandescent cream [1.0, 0.94, 0.68] as comp -> 1.0
            const rWarm = 1.0;
            const gWarm = 0.42 + frac * 0.44;
            const bWarm = 0.06 + frac * 0.30;

            const hotLead = tipHotMix * Math.pow(frac, 1.35);
            sampleR[s] = rWarm + (1.00 - rWarm) * hotLead;
            sampleG[s] = gWarm + (0.94 - gWarm) * hotLead;
            sampleB[s] = bWarm + (0.68 - bWarm) * hotLead;

            // Soft tail/tip alpha envelope
            sampleA[s] = visAlpha * Math.pow(taper, 0.55) * (0.45 + 0.55 * frac);
          }

          computeSampleAxes();
          flushRibbonStrip(i * 0.371 + phase);
        }
      }

      function emitCometTrailRibbons(x, y, z, backX, backY, backZ, elapsed, scale) {
        const bLen = Math.hypot(backX, backY, backZ);
        const bx = bLen > 1e-4 ? backX / bLen : 0.0;
        const by = bLen > 1e-4 ? backY / bLen : 0.0;
        const bz = bLen > 1e-4 ? backZ / bLen : -1.0;

        // Build orthonormal basis (side, up) perpendicular to trail direction
        const refX = Math.abs(by) > 0.9 ? 1.0 : 0.0;
        const refY = Math.abs(by) > 0.9 ? 0.0 : 1.0;
        let sx = by * 0.0 - bz * refY;
        let sy = bz * refX - bx * 0.0;
        let sz = bx * refY - by * refX;
        const sLen = Math.hypot(sx, sy, sz);
        if (sLen > 1e-4) {
          sx /= sLen;
          sy /= sLen;
          sz /= sLen;
        }
        const ux = sy * bz - sz * by;
        const uy = sz * bx - sx * bz;
        const uz = sx * by - sy * bx;

        const sc = Math.max(0.25, scale || 1.0);
        const TRAIL_COUNT = 6;

        for (let i = 0; i < TRAIL_COUNT; i++) {
          if (ribbonCount >= MAX_RIBBONS) break;
          const phase = i * 1.04719755 + 0.25;
          const baseAng = phase + Math.sin(elapsed * 3.1 + i * 1.7) * 0.18;
          const ca = Math.cos(baseAng);
          const sa = Math.sin(baseAng);
          const radialOffset = (0.14 + (i % 3) * 0.09) * sc;
          const length = (1.65 + (i % 3) * 0.62) * sc;
          const widthBase = (0.062 + (i % 2) * 0.026) * sc;

          for (let s = 0; s <= SEGMENTS_PER_RIBBON; s++) {
            // u = 0 at tail, u = 1 at fireball head
            const frac = s / SEGMENTS_PER_RIBBON;
            const dBack = (1.0 - frac) * length;
            const waveAmp = (1.0 - frac) * (0.14 + (i % 2) * 0.06) * sc;
            const wave1 = Math.sin(dBack * 2.4 - elapsed * 13.0 + phase * 2.1) * waveAmp;
            const wave2 = Math.cos(dBack * 1.9 - elapsed * 10.5 + phase * 1.4) * waveAmp * 0.72;

            const radScale = radialOffset * (1.0 - frac * 0.35 + (1.0 - frac) * 0.22);
            const ox = (sx * ca + ux * sa) * radScale + sx * wave1 + ux * wave2;
            const oy = (sy * ca + uy * sa) * radScale + sy * wave1 + uy * wave2;
            const oz = (sz * ca + uz * sa) * radScale + sz * wave1 + uz * wave2;

            sampleX[s] = x + bx * dBack + ox;
            sampleY[s] = y + by * dBack + oy;
            sampleZ[s] = z + bz * dBack + oz;
            sampleU[s] = frac;

            const taper = Math.sin(Math.pow(frac, 0.85) * Math.PI);
            sampleW[s] = widthBase * 1.25;

            // Deep amber/orange tail -> blazing gold mid -> warm incandescent cream leading edge
            sampleR[s] = 1.0;
            sampleG[s] = 0.40 + 0.54 * frac;
            sampleB[s] = 0.06 + 0.62 * frac * frac;
            sampleA[s] = (0.15 + 0.82 * frac) * Math.pow(taper, 0.35);
          }

          computeSampleAxes();
          flushRibbonStrip(0.91 + i * 0.193);
        }
      }

      function draw(pass, globalBG) {
        if (sphereCount > 0) {
          device.queue.writeBuffer(
            sphereInstVBO,
            0,
            sphereInstData,
            0,
            sphereCount * SPHERE_INST_FLOATS
          );
          pass.setPipeline(sphereCorePipe);
          pass.setBindGroup(0, globalBG);
          pass.setVertexBuffer(0, sphereVBO);
          pass.setVertexBuffer(1, sphereInstVBO);
          pass.setIndexBuffer(sphereIBO, "uint16");
          pass.drawIndexed(sphereIndexCount, sphereCount, 0, 0, 0);
        }

        if (ribbonCount > 0) {
          const vertCount = ribbonCount * VERTS_PER_RIBBON;
          device.queue.writeBuffer(
            ribbonVBO,
            0,
            ribbonVertData,
            0,
            vertCount * RIBBON_VERT_FLOATS
          );
          pass.setPipeline(ribbon3DPipe);
          pass.setBindGroup(0, globalBG);
          pass.setVertexBuffer(0, ribbonVBO);
          pass.draw(vertCount, 1, 0, 0);
        }
      }

      function destroy() {
        sphereVBO.destroy();
        sphereIBO.destroy();
        sphereInstVBO.destroy();
        ribbonVBO.destroy();
      }

      return {
        reset,
        pushSphere,
        emitMagneticChargeRibbons,
        emitCometTrailRibbons,
        draw,
        destroy,
      };
    }

    window.createFireball3DRenderer = createFireball3DRenderer;
  })();
