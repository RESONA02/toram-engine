  // ================= game/17_monsters_and_lod.js =================
  // ================= GAME STEP 6+7B: 100/1000-UNIT HORDE, 5 SLEEPING SLIMES, EYE FLARES, CONTACT SHADOWS & OCTAHEDRAL/DIABLO LOD =================
  function createMonstersAndLodSystem(engine) {
    const { device, format, globalBGL, shadowPassBGL } = engine.gpu;

    // Local deterministic PRNG (mulberry32, 1:1 with reference _mulberry32)
    function _mulberry32(seed) {
      let a = seed >>> 0;
      return function () {
        a |= 0;
        a = (a + 1831565813) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function dampVal(cur, target, dt, lambda) {
      return cur + (target - cur) * (1.0 - Math.exp(-lambda * dt));
    }

    // Zero-GC hierarchical mat4 scratch buffers (column-major Float32Array(16))
    const _mRoot  = new Float32Array(16);
    const _mTorso = new Float32Array(16);
    const _mHead  = new Float32Array(16);
    const _mJaw   = new Float32Array(16);
    const _mCape  = new Float32Array(16);
    const _mArm   = new Float32Array(16);
    const _mElbow = new Float32Array(16);
    const _mWep   = new Float32Array(16);
    const _mLeg   = new Float32Array(16);
    const _mKnee  = new Float32Array(16);
    const _mPart  = new Float32Array(16);
    const _mOut   = new Float32Array(16);
    const _eyeL   = new Float32Array(3);
    const _eyeR   = new Float32Array(3);

    function setRootMat(out, x, y, z, yaw, sx, sy, sz) {
      const scY = (sy === undefined) ? sx : sy;
      const scZ = (sz === undefined) ? sx : sz;
      const cy = Math.cos(yaw), syaw = Math.sin(yaw);
      out[0] = cy * sx;    out[1] = 0;   out[2] = -syaw * sx; out[3] = 0;
      out[4] = 0;          out[5] = scY; out[6] = 0;          out[7] = 0;
      out[8] = syaw * scZ; out[9] = 0;   out[10] = cy * scZ;  out[11] = 0;
      out[12] = x;         out[13] = y;  out[14] = z;         out[15] = 1;
    }

    // XYZ Euler (matching Three.js default Euler order 'XYZ': R = Rx * Ry * Rz)
    function setLocalPartMat(out, tx, ty, tz, rx, ry, rz, sx, sy, sz) {
      const cx = Math.cos(rx), sxr = Math.sin(rx);
      const cy = Math.cos(ry), syr = Math.sin(ry);
      const cz = Math.cos(rz), szr = Math.sin(rz);
      const m00 = cy * cz,                      m01 = -cy * szr,                      m02 = syr;
      const m10 = sxr * syr * cz + cx * szr,    m11 = -sxr * syr * szr + cx * cz,     m12 = -sxr * cy;
      const m20 = -cx * syr * cz + sxr * szr,   m21 = cx * syr * szr + sxr * cz,      m22 = cx * cy;
      out[0] = m00 * sx; out[1] = m10 * sx; out[2] = m20 * sx; out[3] = 0;
      out[4] = m01 * sy; out[5] = m11 * sy; out[6] = m21 * sy; out[7] = 0;
      out[8] = m02 * sz; out[9] = m12 * sz; out[10] = m22 * sz; out[11] = 0;
      out[12] = tx;      out[13] = ty;      out[14] = tz;      out[15] = 1;
    }

    function mulMat4(out, a, b) {
      for (let c = 0; c < 4; c++) {
        const o = c * 4;
        const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
        out[o]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
        out[o + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
        out[o + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
        out[o + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
      }
      return out;
    }

    function transformPoint(out3, m, lx, ly, lz) {
      out3[0] = m[0] * lx + m[4] * ly + m[8]  * lz + m[12];
      out3[1] = m[1] * lx + m[5] * ly + m[9]  * lz + m[13];
      out3[2] = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
    }

    // ---- 1. PROCEDURAL 2D DIABLO IMPOSTOR SPRITESHEET (768x256, 3 columns x 256x256, direct sRGB rgba8unorm) ----
    function buildDiabloImpostorTexture() {
      const cv = document.createElement("canvas");
      cv.width = 768;
      cv.height = 256;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      ctx.clearRect(0, 0, 768, 256);

      const INK = "#050507";

      function drawOutlinedRect(x, y, w, h, fill, lw) {
        ctx.fillStyle = fill;
        ctx.strokeStyle = INK;
        ctx.lineWidth = lw || 5;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.fill();
        ctx.stroke();
      }

      function drawOutlinedRoundRect(x, y, w, h, r, fill, lw) {
        ctx.fillStyle = fill;
        ctx.strokeStyle = INK;
        ctx.lineWidth = lw || 5;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      function drawGlowingEyes(cx, cy, sep, rad) {
        ctx.save();
        ctx.fillStyle = "#ff2a44";
        ctx.beginPath();
        ctx.arc(cx - sep, cy, rad * 1.5, 0, TAU);
        ctx.arc(cx + sep, cy, rad * 1.5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#ffe4e8";
        ctx.beginPath();
        ctx.arc(cx - sep, cy, rad * 0.68, 0, TAU);
        ctx.arc(cx + sep, cy, rad * 0.68, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      // Col 0 (0..256): SKELETON (#ebe4d4 bone, #3a3844 dark spine, #4a4654 guard, #94a3b8 blade)
      {
        const ox = 0, cx = ox + 128;
        ctx.save();
        ctx.translate(cx + 58, 128);
        ctx.rotate(0.24);
        drawOutlinedRect(-6, -86, 12, 82, "#94a3b8", 4.5);
        ctx.fillStyle = "#dbe7f5";
        ctx.fillRect(-2, -80, 4, 70);
        drawOutlinedRect(-16, -6, 32, 9, "#4a4654", 4);
        drawOutlinedRect(-4, 3, 8, 22, "#3a3844", 4);
        ctx.restore();

        drawOutlinedRect(cx - 24, 158, 15, 86, "#ebe4d4", 5);
        drawOutlinedRect(cx + 9, 158, 15, 86, "#ebe4d4", 5);
        drawOutlinedRoundRect(cx - 26, 144, 52, 20, 6, "#ebe4d4", 5);
        drawOutlinedRect(cx - 7, 86, 14, 60, "#3a3844", 4.5);
        for (let r = 0; r < 3; r++) {
          drawOutlinedRect(cx - 26, 94 + r * 17, 52, 9, "#ebe4d4", 4);
        }
        drawOutlinedRect(cx - 42, 94, 13, 56, "#ebe4d4", 4.5);
        drawOutlinedRect(cx + 29, 94, 13, 52, "#ebe4d4", 4.5);
        drawOutlinedRoundRect(cx - 26, 34, 52, 46, 14, "#ebe4d4", 5.5);
        drawOutlinedRect(cx - 14, 70, 28, 14, "#ebe4d4", 4.5);
        ctx.fillStyle = "#090a10";
        ctx.fillRect(cx - 18, 49, 13, 12);
        ctx.fillRect(cx + 5, 49, 13, 12);
        drawGlowingEyes(cx, 55, 11.5, 4.0);
      }

      // Col 1 (256..512): ZOMBIE (#7d9178 skin, #322c3b rag, #23222b pants)
      {
        const ox = 256, cx = ox + 128;
        drawOutlinedRect(cx - 26, 156, 20, 88, "#23222b", 5.5);
        drawOutlinedRect(cx + 6, 156, 20, 88, "#23222b", 5.5);
        drawOutlinedRoundRect(cx - 34, 86, 68, 76, 10, "#322c3b", 5.5);
        ctx.fillStyle = "#7d9178";
        ctx.fillRect(cx - 10, 116, 24, 22);
        ctx.save();
        ctx.translate(cx - 42, 102);
        ctx.rotate(0.28);
        drawOutlinedRoundRect(-10, 0, 20, 62, 6, "#7d9178", 5);
        ctx.restore();
        ctx.save();
        ctx.translate(cx + 42, 100);
        ctx.rotate(-0.34);
        drawOutlinedRoundRect(-10, 0, 20, 62, 6, "#7d9178", 5);
        ctx.restore();
        drawOutlinedRoundRect(cx - 46, 86, 22, 26, 8, "#322c3b", 5);
        drawOutlinedRoundRect(cx + 24, 86, 22, 26, 8, "#322c3b", 5);
        ctx.save();
        ctx.translate(cx, 58);
        ctx.rotate(-0.08);
        drawOutlinedRoundRect(-25, -24, 50, 50, 14, "#7d9178", 5.5);
        ctx.fillStyle = "rgba(35,34,43,0.30)";
        ctx.fillRect(4, -18, 18, 40);
        ctx.fillStyle = "#090a10";
        ctx.fillRect(-17, -9, 12, 11);
        ctx.fillRect(5, -9, 12, 11);
        drawGlowingEyes(0, -3, 11, 3.8);
        ctx.fillStyle = "#23222b";
        ctx.fillRect(-12, 12, 24, 6);
        ctx.restore();
      }

      // Col 2 (512..768): DEATH KNIGHT (#d8d0c0 bone, #2f3344 armor, #6b1d2f crimson cape, #64748b blade)
      {
        const ox = 512, cx = ox + 128;
        ctx.fillStyle = "#6b1d2f";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 6;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(cx - 48, 86);
        ctx.lineTo(cx + 48, 86);
        ctx.lineTo(cx + 68, 236);
        ctx.lineTo(cx - 68, 236);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.save();
        ctx.translate(cx + 68, 134);
        ctx.rotate(0.16);
        drawOutlinedRect(-10, -104, 20, 102, "#64748b", 5);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(-3, -96, 6, 86);
        drawOutlinedRect(-24, -6, 48, 12, "#2f3344", 4.5);
        drawOutlinedRect(-6, 6, 12, 24, "#6b1d2f", 4.5);
        ctx.restore();

        drawOutlinedRect(cx - 28, 154, 18, 90, "#d8d0c0", 5.5);
        drawOutlinedRect(cx + 10, 154, 18, 90, "#d8d0c0", 5.5);
        drawOutlinedRoundRect(cx - 40, 80, 80, 80, 12, "#2f3344", 6);
        drawOutlinedRect(cx - 12, 92, 24, 72, "#6b1d2f", 4);
        drawOutlinedRoundRect(cx - 62, 76, 30, 32, 8, "#2f3344", 5.5);
        drawOutlinedRoundRect(cx + 32, 76, 30, 32, 8, "#2f3344", 5.5);
        drawOutlinedRect(cx - 54, 108, 16, 52, "#d8d0c0", 5);
        drawOutlinedRect(cx + 38, 106, 16, 52, "#d8d0c0", 5);

        ctx.fillStyle = "#d8d0c0";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(cx - 22, 46);
        ctx.quadraticCurveTo(cx - 54, 34, cx - 44, 10);
        ctx.quadraticCurveTo(cx - 34, 28, cx - 16, 34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx + 22, 46);
        ctx.quadraticCurveTo(cx + 54, 34, cx + 44, 10);
        ctx.quadraticCurveTo(cx + 34, 28, cx + 16, 34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        drawOutlinedRoundRect(cx - 26, 36, 52, 46, 12, "#d8d0c0", 5.5);
        drawOutlinedRoundRect(cx - 29, 26, 58, 22, 10, "#2f3344", 5.5);
        ctx.fillStyle = "#090a10";
        ctx.fillRect(cx - 18, 50, 36, 12);
        drawGlowingEyes(cx, 56, 9.5, 4.2);
      }

      const uploader = (typeof uploadCanvasWithMipmaps === "function")
        ? uploadCanvasWithMipmaps
        : createMipmappedTextureFromCanvas;
      // Direct clamped sRGB (rgba8unorm, no double-gamma sRGB view)
      return uploader(device, cv, "rgba8unorm", "DiabloImpostorAtlas768");
    }

    const impostorTex = buildDiabloImpostorTexture();

    // ---- 2. SHARED 3D CHARACTER BATCHER (capacity for 100 full articulated monsters + 5 sleeping slimes) ----
    const monsterBatcher = createCharBatcher(device, format, globalBGL, 2800, 160, undefined, undefined, undefined, shadowPassBGL, engine.gpu.sampleCount);
    if (shadowPassBGL && typeof monsterBatcher.initShadowPipeline === "function") {
      monsterBatcher.initShadowPipeline(shadowPassBGL);
    }
    if (typeof monsterBatcher.enableCascadeShadowPools === "function") {
      monsterBatcher.enableCascadeShadowPools();
    }

    // ---- 3. 2D DIABLO IMPOSTOR PIPELINE & BUFFERS ----
    const MAX_IMPOSTORS = 1024;
    const impostorQuadVerts = new Float32Array([
      // x, y, u, v (6 verts, 2 triangles)
      -0.5, 0.0, 0.0, 0.0,
       0.5, 0.0, 1.0, 0.0,
       0.5, 1.0, 1.0, 1.0,
      -0.5, 0.0, 0.0, 0.0,
       0.5, 1.0, 1.0, 1.0,
      -0.5, 1.0, 0.0, 1.0,
    ]);
    const impostorQuadVBO = device.createBuffer({
      label: "DiabloImpostorQuadVBO",
      size: impostorQuadVerts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(impostorQuadVBO, 0, impostorQuadVerts);

    const impostorInstData = new Float32Array(MAX_IMPOSTORS * 8);
    const impostorInstVBO = device.createBuffer({
      label: "DiabloImpostorInstVBO",
      size: impostorInstData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    const impostorBGL = device.createBindGroupLayout({
      label: "DiabloImpostorBGL",
      entries: [{
        binding: 0,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: "float" },
      }],
    });
    const impostorBG = device.createBindGroup({
      label: "DiabloImpostorBG",
      layout: impostorBGL,
      entries: [{ binding: 0, resource: impostorTex.createView() }],
    });
    const impostorPipeLayout = device.createPipelineLayout({
      label: "DiabloImpostorPipeLayout",
      bindGroupLayouts: [globalBGL, impostorBGL],
    });
    const impostorMod = device.createShaderModule({
      label: "DiabloImpostorWGSL",
      code: WGSL.diabloImpostor,
    });
    const impostorPipe = device.createRenderPipeline({
      label: "DiabloImpostorPipeline",
      layout: impostorPipeLayout,
      vertex: {
        module: impostorMod,
        entryPoint: "vsMain",
        buffers: [
          {
            arrayStride: 16,
            stepMode: "vertex",
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x2" },
              { shaderLocation: 1, offset: 8, format: "float32x2" },
            ],
          },
          {
            arrayStride: 32,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 2, offset: 0,  format: "float32x4" },
              { shaderLocation: 3, offset: 16, format: "float32x4" },
            ],
          },
        ],
      },
      fragment: {
        module: impostorMod,
        entryPoint: "fsMain",
        targets: [{ format }],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less-equal" },
    });

    // ---- 4. CONTACT SHADOW PIPELINE & BUFFERS ----
    const MAX_SHADOWS = 80;
    const shadowQuadVerts = new Float32Array([
      // localXZ (x, z), uv (u, v)
      -0.5, -0.5, 0.0, 0.0,
       0.5, -0.5, 1.0, 0.0,
       0.5,  0.5, 1.0, 1.0,
      -0.5, -0.5, 0.0, 0.0,
       0.5,  0.5, 1.0, 1.0,
      -0.5,  0.5, 0.0, 1.0,
    ]);
    const shadowQuadVBO = device.createBuffer({
      label: "ContactShadowQuadVBO",
      size: shadowQuadVerts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(shadowQuadVBO, 0, shadowQuadVerts);

    const shadowInstData = new Float32Array(MAX_SHADOWS * 8);
    const shadowInstVBO = device.createBuffer({
      label: "ContactShadowInstVBO",
      size: shadowInstData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    const shadowPipeLayout = device.createPipelineLayout({
      label: "ContactShadowPipeLayout",
      bindGroupLayouts: [globalBGL],
    });
    const shadowMod = device.createShaderModule({
      label: "ContactShadowWGSL",
      code: WGSL.contactShadow,
    });
    const shadowPipe = device.createRenderPipeline({
      label: "ContactShadowPipeline",
      layout: shadowPipeLayout,
      vertex: {
        module: shadowMod,
        entryPoint: "vsMain",
        buffers: [
          {
            arrayStride: 16,
            stepMode: "vertex",
            attributes: [
              { shaderLocation: 0, offset: 0, format: "float32x2" },
              { shaderLocation: 1, offset: 8, format: "float32x2" },
            ],
          },
          {
            arrayStride: 32,
            stepMode: "instance",
            attributes: [
              { shaderLocation: 2, offset: 0,  format: "float32x4" },
              { shaderLocation: 3, offset: 16, format: "float32x4" },
            ],
          },
        ],
      },
      fragment: {
        module: shadowMod,
        entryPoint: "fsMain",
        targets: [{
          format,
          blend: {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
          },
        }],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
    });

    // ---- 4B. ANAMORPHIC PINK-RED LASER EYE FLARE PIPELINE & BUFFERS (WGSL.eyeFlare) ----
    const MAX_FLARES = 256;
    const eyeFlareQuadVerts = new Float32Array([
      // localPos (x, y), uv (u, v)
      -0.5, -0.5, 0.0, 0.0,
       0.5, -0.5, 1.0, 0.0,
       0.5,  0.5, 1.0, 1.0,
      -0.5, -0.5, 0.0, 0.0,
       0.5,  0.5, 1.0, 1.0,
      -0.5,  0.5, 0.0, 1.0,
    ]);
    const eyeFlareQuadVBO = device.createBuffer({
      label: "EyeFlareQuadVBO",
      size: eyeFlareQuadVerts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(eyeFlareQuadVBO, 0, eyeFlareQuadVerts);

    const eyeFlareInstData = new Float32Array(MAX_FLARES * 8);
    const eyeFlareInstVBO = device.createBuffer({
      label: "EyeFlareInstVBO",
      size: eyeFlareInstData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });

    let eyeFlarePipe = null;
    if (WGSL.eyeFlare) {
      const eyeFlarePipeLayout = device.createPipelineLayout({
        label: "EyeFlarePipeLayout",
        bindGroupLayouts: [globalBGL],
      });
      const eyeFlareMod = device.createShaderModule({
        label: "EyeFlareWGSL",
        code: WGSL.eyeFlare,
      });
      eyeFlarePipe = device.createRenderPipeline({
        label: "EyeFlarePipeline",
        layout: eyeFlarePipeLayout,
        vertex: {
          module: eyeFlareMod,
          entryPoint: "vsMain",
          buffers: [
            {
              arrayStride: 16,
              stepMode: "vertex",
              attributes: [
                { shaderLocation: 0, offset: 0, format: "float32x2" },
                { shaderLocation: 1, offset: 8, format: "float32x2" },
              ],
            },
            {
              arrayStride: 32,
              stepMode: "instance",
              attributes: [
                { shaderLocation: 2, offset: 0,  format: "float32x4" },
                { shaderLocation: 3, offset: 16, format: "float32x4" },
              ],
            },
          ],
        },
        fragment: {
          module: eyeFlareMod,
          entryPoint: "fsMain",
          targets: [{
            format,
            blend: {
              color: { srcFactor: "one", dstFactor: "one", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one", operation: "add" },
            },
          }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        multisample: { count: engine.gpu.sampleCount },
        depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
      });
    }

    // ---- 5. 100-UNIT 4-TIER 360-DEGREE SPAWN DOME & INTERLEAVED HORDE (1:1 REFERENCE) ----
    if (typeof window.__HORDE_FORMATION_HOLD === "undefined") {
      window.__HORDE_FORMATION_HOLD = true;
    }
    window.setHordeFormationHold = function (hold) {
      window.__HORDE_FORMATION_HOLD = Boolean(hold);
      return window.__HORDE_FORMATION_HOLD;
    };

    const rng = _mulberry32(20261217);
    const ARCHETYPES = [
      { type: 0, name: "Skeleton",    sc: 1.00, hp: 195, radius: 0.46, speed: 2.40, cadence: 8.2, radMul: 1.00, maxPoise: 40,  poiseRegen: 12 },
      { type: 1, name: "Zombie",      sc: 1.00, hp: 225, radius: 0.46, speed: 1.55, cadence: 4.6, radMul: 1.00, maxPoise: 65,  poiseRegen: 10 },
      { type: 2, name: "DeathKnight", sc: 1.28, hp: 480, radius: 0.68, speed: 1.80, cadence: 5.2, radMul: 1.32, maxPoise: 180, poiseRegen: 22 },
    ];

    // 1:1 Deterministic interleaved type sequence so every 360-degree angle mixes Skeleton (50) / Zombie (35) / Death Knight (15)
    const typePool = new Uint8Array(100);
    const _rem = [50, 35, 15];
    const _pattern = [0, 1, 0, 2, 1, 0, 1];
    let _patIdx = 0;
    for (let i = 0; i < 100; i++) {
      let picked = -1;
      for (let tries = 0; tries < _pattern.length; tries++) {
        const cand = _pattern[(_patIdx + tries) % _pattern.length];
        if (_rem[cand] > 0) {
          picked = cand;
          _patIdx = (_patIdx + tries + 1) % _pattern.length;
          break;
        }
      }
      if (picked < 0) {
        for (let t = 0; t < 3; t++) {
          if (_rem[t] > 0) { picked = t; break; }
        }
      }
      _rem[picked]--;
      typePool[i] = picked;
    }

    // 1:1 4-tier vertical floating 360-degree jigsaw dome (24 + 26 + 26 + 24 = 100 monsters)
    // Layer 0: Ground (+0m), Layer 1: Low Air (+5m), Layer 2: Mid Air (+11m), Layer 3: High Dome (+18m)
    const DOME_RINGS = [
      { r: 10.0, count: 10, phase: 0.00, y:  0.0 },
      { r: 24.0, count: 14, phase: 0.50, y:  0.0 },
      { r: 14.0, count: 12, phase: 0.25, y:  5.0 },
      { r: 30.0, count: 14, phase: 0.75, y:  5.0 },
      { r: 18.0, count: 12, phase: 0.00, y: 11.0 },
      { r: 40.0, count: 14, phase: 0.50, y: 11.0 },
      { r: 24.0, count: 10, phase: 0.25, y: 18.0 },
      { r: 50.0, count: 14, phase: 0.75, y: 18.0 },
    ];

    // Engine-First Hybrid-SoA ArchetypeWorld, AdaptiveScheduler & Front-to-Back EntityDepthBucketizer (100 / 1,000 Horde Mode)
    const MAX_MONSTERS = 1000;
    const OCT_CAPS = [540, 380, 80];
    let activeCount = 0;
    const archetypeWorld = createArchetypeWorld();
    const archChunks = [
      archetypeWorld.defineArchetype("skeleton",    540, { name: "Skeleton",    speed: 2.40, cadence: 8.2, radius: 0.46, invMass: 1.00, maxHp: 195, cullRad: 2.20 }),
      archetypeWorld.defineArchetype("zombie",      380, { name: "Zombie",      speed: 1.55, cadence: 4.6, radius: 0.46, invMass: 0.90, maxHp: 225, cullRad: 2.20 }),
      archetypeWorld.defineArchetype("deathknight",  80, { name: "DeathKnight", speed: 1.80, cadence: 5.2, radius: 0.68, invMass: 0.55, maxHp: 480, cullRad: 2.82 }),
    ];
    const archLocalCursor = [0, 0, 0];
    const adaptiveScheduler = createAdaptiveScheduler(MAX_MONSTERS);
    const entityBucketizer = createEntityDepthBucketizer(MAX_MONSTERS, 8, 120.0);
    const _mDistSq = new Float32Array(MAX_MONSTERS);
    const _mDistP2 = new Float32Array(MAX_MONSTERS);
    const _mVis = new Uint8Array(MAX_MONSTERS);

    const monsters = [];
    let mIdx = 0;
    const initHold = !!window.__HORDE_FORMATION_HOLD;
    for (let ri = 0; ri < DOME_RINGS.length; ri++) {
      const ring = DOME_RINGS[ri];
      const stepAng = TAU / ring.count;
      for (let si = 0; si < ring.count; si++) {
        const arch = ARCHETYPES[typePool[mIdx]];
        const ang = (si + ring.phase) * stepAng;
        const x = Math.cos(ang) * ring.r;
        const z = Math.sin(ang) * ring.r;
        const gy = getTerrainHeight(x, z);
        const spawnAirY = ring.y;
        const airH = initHold ? spawnAirY : 0.0;
        const yaw = Math.atan2(-x, -z);
        const baseTorY = (arch.type === 1 ? 0.58 : 0.60) * arch.sc;
        const _ck = archChunks[arch.type];
        const _li = archLocalCursor[arch.type]++;
        _ck.posX[_li] = x;
        _ck.posZ[_li] = z;
        _ck.homeX[_li] = x;
        _ck.homeZ[_li] = z;
        _ck.patrolX[_li] = x;
        _ck.patrolZ[_li] = z;
        _ck.yaw[_li] = yaw;
        _ck.hp[_li] = arch.hp;
        _ck.tags[_li] = TAG_DEAD;
        _ck.aqsTier[_li] = TIER_HERO_60HZ;
        _ck.visClass[_li] = VIS_HIDDEN;
        _ck.hp[_li] = 0;
        _mVis[mIdx] = VIS_HIDDEN;

        monsters.push({
          id: mIdx,
          _chunk: _ck,
          _li: _li,
          aqsTier: TIER_HERO_60HZ,
          visClass: VIS_HIDDEN,
          type: arch.type,
          layer: COL_ENEMY,
          mask: COL_PLAYER | COL_ENEMY | COL_WALL | COL_SKILL,
          sc: arch.sc,
          hp: 0,
          maxHp: arch.hp,
          radius: arch.radius,
          speed: arch.speed,
          cadence: arch.cadence,
          radMul: arch.radMul,
          dead: true,
          x,
          y: gy + airH,
          z,
          homeX: x,
          homeZ: z,
          tierY: spawnAirY,
          spawnAirY,
          airH,
          airVy: 0.0,
          yaw,
          phase: rng() * TAU,
          animPhase: rng() * TAU,
          walkPhase: rng() * TAU,
          animSpeed: 0.0,
          patrolTargetX: x,
          patrolTargetZ: z,
          patrolWait: 0.6 + rng() * 1.8,
          isAggro: false,
          lookYaw: 0.0,
          targetLookYaw: 0.0,
          lookTimer: 0.8 + rng() * 1.4,
          eyeStreakTimer: 0.0,
          eyeBoost: 0.18,
          is2D: false,
          lodBlend: 0.0,
          hitFlash: 0.0,
          staggerTimer: 0.0,
          knockVx: 0.0,
          knockVz: 0.0,
          hitSquash: 0.0,
          respawnTimer: 1e9,
          atkCooldown: 1.2 + rng() * 1.6,
          atkState: 0,
          atkTimer: 0.0,
          atkHitFired: 0,
          atkTelegraph: 0.0,
          // Damped articulated joint state (zero-alloc)
          torY: baseTorY, torRx: 0, torRy: 0, torRz: 0,
          hdRx: 0, hdRy: 0, hdRz: 0,
          aLRx: 0, aLRy: 0, aLRz: 0.12, eLRx: -0.25,
          aRRx: 0, aRRy: 0, aRRz: -0.12, eRRx: -0.25,
          lLRx: 0, kLRx: 0, lRRx: 0, kRRx: 0,
          jawRx: 0, capeRx: 0.14,
        });
        mIdx++;
      }
    }

    // Pre-populate monsters 100..999 (490 Skeleton + 345 Zombie + 65 DeathKnight) grounded around arena (r = 14..88m)
    // Marked dead/inactive until setHordeMode(1000) is activated.
    {
      const extraCount = MAX_MONSTERS - 100;
      const extraRem = [490, 345, 65];
      const extraPat = [0, 1, 0, 1, 0, 2, 0, 1, 0, 1, 0, 0, 1, 2];
      let ePatIdx = 0;
      const GOLDEN_ANGLE = 2.399963229728653;
      const minR = 14.0;
      const maxR = Math.min(88.0, ARENA_RADIUS - 3.0);
      for (let ei = 0; ei < extraCount; ei++) {
        let picked = -1;
        for (let tries = 0; tries < extraPat.length; tries++) {
          const cand = extraPat[(ePatIdx + tries) % extraPat.length];
          if (extraRem[cand] > 0) {
            picked = cand;
            ePatIdx = (ePatIdx + tries + 1) % extraPat.length;
            break;
          }
        }
        if (picked < 0) {
          for (let t = 0; t < 3; t++) {
            if (extraRem[t] > 0) { picked = t; break; }
          }
        }
        extraRem[picked]--;

        const arch = ARCHETYPES[picked];
        const frac = (ei + 0.5) / extraCount;
        const r = minR + Math.sqrt(frac) * (maxR - minR);
        const ang = ei * GOLDEN_ANGLE + (rng() - 0.5) * 0.14;
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        const gy = getTerrainHeight(x, z);
        const yaw = Math.atan2(-x, -z);
        const baseTorY = (arch.type === 1 ? 0.58 : 0.60) * arch.sc;
        const _ck = archChunks[arch.type];
        const _li = archLocalCursor[arch.type]++;
        _ck.posX[_li] = x;
        _ck.posZ[_li] = z;
        _ck.homeX[_li] = x;
        _ck.homeZ[_li] = z;
        _ck.patrolX[_li] = x;
        _ck.patrolZ[_li] = z;
        _ck.yaw[_li] = yaw;
        _ck.hp[_li] = 0;
        _ck.tags[_li] = TAG_DEAD;
        _ck.aqsTier[_li] = TIER_OFFSCREEN_FAR_12HZ;
        _ck.visClass[_li] = VIS_HIDDEN;
        _mVis[mIdx] = VIS_HIDDEN;

        monsters.push({
          id: mIdx,
          _chunk: _ck,
          _li: _li,
          aqsTier: TIER_OFFSCREEN_FAR_12HZ,
          visClass: VIS_HIDDEN,
          type: arch.type,
          layer: COL_ENEMY,
          mask: COL_PLAYER | COL_ENEMY | COL_WALL | COL_SKILL,
          sc: arch.sc,
          hp: 0,
          maxHp: arch.hp,
          radius: arch.radius,
          speed: arch.speed,
          cadence: arch.cadence,
          radMul: arch.radMul,
          dead: true,
          x,
          y: gy,
          z,
          homeX: x,
          homeZ: z,
          tierY: 0.0,
          spawnAirY: 0.0,
          airH: 0.0,
          airVy: 0.0,
          yaw,
          phase: rng() * TAU,
          animPhase: rng() * TAU,
          walkPhase: rng() * TAU,
          animSpeed: 0.0,
          patrolTargetX: x,
          patrolTargetZ: z,
          patrolWait: 0.6 + rng() * 1.8,
          isAggro: false,
          lookYaw: 0.0,
          targetLookYaw: 0.0,
          lookTimer: 0.8 + rng() * 1.4,
          eyeStreakTimer: 0.0,
          eyeBoost: 0.18,
          is2D: true,
          lodBlend: 1.0,
          hitFlash: 0.0,
          staggerTimer: 0.0,
          knockVx: 0.0,
          knockVz: 0.0,
          hitSquash: 0.0,
          respawnTimer: 1e9,
          atkCooldown: 1.2 + rng() * 1.6,
          atkState: 0,
          atkTimer: 0.0,
          atkHitFired: 0,
          atkTelegraph: 0.0,
          // Damped articulated joint state (zero-alloc)
          torY: baseTorY, torRx: 0, torRy: 0, torRz: 0,
          hdRx: 0, hdRy: 0, hdRz: 0,
          aLRx: 0, aLRy: 0, aLRz: 0.12, eLRx: -0.25,
          aRRx: 0, aRRy: 0, aRRz: -0.12, eRRx: -0.25,
          lLRx: 0, kLRx: 0, lRRx: 0, kRRx: 0,
          jawRx: 0, capeRx: 0.14,
        });
        mIdx++;
      }
    }

    // ---- 6. 5 AMBIENT SLEEPING SLIMES AROUND (34, -64) (1:1 REFERENCE) ----
    const SLIME_DEFS = [];
    const slimes = SLIME_DEFS.map((d) => {
      const gy = getTerrainHeight(d.x, d.z);
      return {
        layer: COL_SLIME,
        mask: COL_PLAYER | COL_SLIME | COL_WALL | COL_SKILL,
        x: d.x,
        z: d.z,
        gy,
        s: d.s,
        outerRgb: hexToRgb3(d.outer),
        coreRgb: hexToRgb3(d.core),
        deepRgb: hexToRgb3(d.deep),
        yaw: d.rotY,
        speed: d.speed,
        phase: d.phase,
        hasBubble: d.bubble,
        breath: 0,
        hopY: 0,
        hopTimer: 0,
        hopCd: 0,
        nextTwitch: 6.0 + d.phase * 2.1,
        twitchTimer: 0,
      };
    });

    // ---- 7. EXACT 1:1 PALETTE CONSTANTS FOR 3D ARTICULATED MONSTERS & SLIMES ----
    const C_SKEL_BONE  = hexToRgb3("#ebe4d4");
    const C_DARK_BONE  = hexToRgb3("#3a3844");
    const C_SKEL_ARMOR = hexToRgb3("#4a4654");
    const C_SKEL_BLADE = hexToRgb3("#94a3b8");
    const C_SOCKET     = hexToRgb3("#090a10");
    const C_EYE_RED    = hexToRgb3("#ffe4e8");
    const C_ZOM_SKIN   = hexToRgb3("#7d9178");
    const C_ZOM_RAG    = hexToRgb3("#322c3b");
    const C_ZOM_PANTS  = hexToRgb3("#23222b");
    const C_DK_BONE    = hexToRgb3("#d8d0c0");
    const C_DK_ARMOR   = hexToRgb3("#2f3344");
    const C_DK_CAPE    = hexToRgb3("#6b1d2f");
    const C_DK_BLADE   = hexToRgb3("#64748b");
    const C_SLIME_EYE  = hexToRgb3("#182230");
    const C_SLIME_BLUSH  = hexToRgb3("#e88a9c");
    const C_SLIME_BUBBLE = hexToRgb3("#e6f5ff");
    const C_SLIME_ZZZ    = hexToRgb3("#ebf4f8");

    const ATK_WINDUP   = [0.48, 0.62, 0.56]; // Skeleton, Zombie, DeathKnight
    const ATK_ACTIVE   = [0.14, 0.18, 0.16];
    const ATK_RECOVERY = [0.62, 0.80, 0.72];
    const ATK_REACH    = [2.05, 1.95, 2.75];
    const ATK_DMG      = [10,   14,   22];
    let _activeHitFlash = 0.0;
    let _activeTelegraph = 0.0;

    function pushBoxUnder(parentMat, tx, ty, tz, rx, ry, rz, sx, sy, sz, rgb, lodAlpha, rim, emissive, inkScale, topGrad) {
      setLocalPartMat(_mPart, tx, ty, tz, rx, ry, rz, sx, sy, sz);
      mulMat4(_mOut, parentMat, _mPart);
      let cr = rgb[0], cg = rgb[1], cb = rgb[2];
      let em = emissive;
      let rm = rim;
      if (_activeHitFlash > 0.01 && emissive < 1.0) {
        const f = _activeHitFlash * 0.72;
        cr = cr + (1.00 - cr) * f;
        cg = cg + (0.42 - cg) * f;
        cb = cb + (0.48 - cb) * f;
        em += _activeHitFlash * 1.15;
      } else if (_activeTelegraph > 0.01 && emissive < 1.0) {
        const tf = _activeTelegraph * 0.34;
        cr = cr + (1.00 - cr) * tf;
        cg = cg + (0.64 - cg) * tf;
        cb = cb + (0.20 - cb) * tf;
        rm = Math.min(1.0, rm + _activeTelegraph * 0.42);
        em += _activeTelegraph * 0.36;
      }
      monsterBatcher.pushBox(_mOut, cr, cg, cb, lodAlpha, rm, em, inkScale, topGrad);
    }

    function pushJoint(outMat, parentMat, tx, ty, tz, rx, ry, rz) {
      setLocalPartMat(_mPart, tx, ty, tz, rx, ry, rz, 1.0, 1.0, 1.0);
      mulMat4(outMat, parentMat, _mPart);
    }

    // ---- 7B. 3D-BAKED HEMI-OCTAHEDRAL IMPOSTOR CLOUDS (SKELETON, ZOMBIE, DEATH KNIGHT) ----
    const C_EYE_GLOW = hexToRgb3("#ff3852");
    const C_DUMMY_WOOD  = hexToRgb3("#8c5e3c");
    const C_DUMMY_DARK  = hexToRgb3("#4f3320");
    const C_DUMMY_STRAW = hexToRgb3("#d8b976");
    const C_DUMMY_STRAP = hexToRgb3("#3d2b22");
    const C_DUMMY_RED   = hexToRgb3("#c93b3b");
    const C_DUMMY_CREAM = hexToRgb3("#efe8d8");
    const _UNIT_BOX_POS = new Float32Array([
      // +Z
      -0.5, -0.5,  0.5,   0.5, -0.5,  0.5,   0.5,  0.5,  0.5,  -0.5,  0.5,  0.5,
      // -Z
       0.5, -0.5, -0.5,  -0.5, -0.5, -0.5,  -0.5,  0.5, -0.5,   0.5,  0.5, -0.5,
      // +X
       0.5, -0.5,  0.5,   0.5, -0.5, -0.5,   0.5,  0.5, -0.5,   0.5,  0.5,  0.5,
      // -X
      -0.5, -0.5, -0.5,  -0.5, -0.5,  0.5,  -0.5,  0.5,  0.5,  -0.5,  0.5, -0.5,
      // +Y
      -0.5,  0.5,  0.5,   0.5,  0.5,  0.5,   0.5,  0.5, -0.5,  -0.5,  0.5, -0.5,
      // -Y
      -0.5, -0.5, -0.5,   0.5, -0.5, -0.5,   0.5, -0.5,  0.5,  -0.5, -0.5,  0.5,
    ]);
    const _UNIT_BOX_NORM = new Float32Array([
       0,  0,  1,   0,  0,  1,   0,  0,  1,   0,  0,  1,
       0,  0, -1,   0,  0, -1,   0,  0, -1,   0,  0, -1,
       1,  0,  0,   1,  0,  0,   1,  0,  0,   1,  0,  0,
      -1,  0,  0,  -1,  0,  0,  -1,  0,  0,  -1,  0,  0,
       0,  1,  0,   0,  1,  0,   0,  1,  0,   0,  1,  0,
       0, -1,  0,   0, -1,  0,   0, -1,  0,   0, -1,  0,
    ]);
    const _UNIT_BOX_UV = new Float32Array([
      0, 1, 1, 1, 1, 0, 0, 0,
      0, 1, 1, 1, 1, 0, 0, 0,
      0, 1, 1, 1, 1, 0, 0, 0,
      0, 1, 1, 1, 1, 0, 0, 0,
      0, 1, 1, 1, 1, 0, 0, 0,
      0, 1, 1, 1, 1, 0, 0, 0,
    ]);
    const _UNIT_BOX_IDX = new Uint16Array([
       0,  1,  2,   0,  2,  3,
       4,  5,  6,   4,  6,  7,
       8,  9, 10,   8, 10, 11,
      12, 13, 14,  12, 14, 15,
      16, 17, 18,  16, 18, 19,
      20, 21, 22,  20, 22, 23,
    ]);

    function buildArchetypeBakeParts(type) {
      const parts = [];
      const sc = ARCHETYPES[type].sc;
      setRootMat(_mRoot, 0, 0, 0, 0, 1.0, 1.0, 1.0);

      function addPart(parentMat, tx, ty, tz, rx, ry, rz, sx, sy, sz, rgb, emRgb, emInt) {
        setLocalPartMat(_mPart, tx, ty, tz, rx, ry, rz, sx, sy, sz);
        const mat = new Float32Array(16);
        mulMat4(mat, parentMat, _mPart);
        parts.push({
          positions: _UNIT_BOX_POS,
          normals: _UNIT_BOX_NORM,
          uvs: _UNIT_BOX_UV,
          indices: _UNIT_BOX_IDX,
          modelMat: mat,
          baseColor: rgb,
          opacity: 1.0,
          emissive: emRgb || [0, 0, 0],
          emissiveIntensity: emInt || 0.0,
        });
      }

      if (type === 0 || type === 2) {
        const isBoss = type === 2;
        const boneCol  = isBoss ? C_DK_BONE  : C_SKEL_BONE;
        const armorCol = isBoss ? C_DK_ARMOR : C_SKEL_ARMOR;
        const bladeCol = isBoss ? C_DK_BLADE : C_SKEL_BLADE;

        const torY  = 0.60 * sc;
        const torRx = isBoss ? 0.06 : 0.08;
        const torRy = isBoss ? 0.0 : -0.18;
        const hdRx  = isBoss ? -0.04 : -0.05;
        const aLRx  = isBoss ? 0.0 : -0.28;
        const aLRz  = isBoss ? 0.22 : 0.26;
        const eLRx  = isBoss ? -0.32 : -0.68;
        const aRRx  = isBoss ? -0.28 : -0.42;
        const aRRz  = isBoss ? -0.24 : -0.18;
        const eRRx  = isBoss ? -0.42 : -0.62;
        const lLRx  = isBoss ? 0.0 : -0.10;
        const kLRx  = isBoss ? 0.06 : 0.14;
        const lRRx  = isBoss ? 0.0 : 0.10;
        const kRRx  = isBoss ? 0.06 : 0.14;
        const jawRx = 0.04;
        const capeRx = 0.14;

        // Left Leg
        pushJoint(_mLeg, _mRoot, 0.14 * sc, 0.58 * sc, 0, lLRx, 0, 0);
        addPart(_mLeg, 0, -0.14 * sc, 0, 0, 0, 0, 0.10 * sc, 0.28 * sc, 0.10 * sc, boneCol);
        pushJoint(_mKnee, _mLeg, 0, -0.28 * sc, 0, kLRx, 0, 0);
        addPart(_mKnee, 0, -0.15 * sc, 0, 0, 0, 0, 0.085 * sc, 0.30 * sc, 0.085 * sc, boneCol);

        // Right Leg
        pushJoint(_mLeg, _mRoot, -0.14 * sc, 0.58 * sc, 0, lRRx, 0, 0);
        addPart(_mLeg, 0, -0.14 * sc, 0, 0, 0, 0, 0.10 * sc, 0.28 * sc, 0.10 * sc, boneCol);
        pushJoint(_mKnee, _mLeg, 0, -0.28 * sc, 0, kRRx, 0, 0);
        addPart(_mKnee, 0, -0.15 * sc, 0, 0, 0, 0, 0.085 * sc, 0.30 * sc, 0.085 * sc, boneCol);

        // Torso
        pushJoint(_mTorso, _mRoot, 0, torY, 0, torRx, torRy, 0);
        addPart(_mTorso, 0, 0.04 * sc, 0, 0, 0, 0, 0.34 * sc, 0.12 * sc, 0.20 * sc, boneCol);
        addPart(_mTorso, 0, 0.28 * sc, 0, 0, 0, 0, 0.11 * sc, 0.44 * sc, 0.11 * sc, C_DARK_BONE);

        if (isBoss) {
          addPart(_mTorso, 0, 0.34 * sc, 0, 0, 0, 0, 0.46 * sc, 0.44 * sc, 0.28 * sc, armorCol);
          pushJoint(_mCape, _mTorso, 0, 0.52 * sc, -0.16 * sc, capeRx, 0, 0);
          addPart(_mCape, 0, -0.37 * sc, 0, 0, 0, 0, 0.46 * sc, 0.74 * sc, 0.045 * sc, C_DK_CAPE);
        } else {
          for (let r = 0; r < 3; r++) {
            addPart(_mTorso, 0, (0.24 + r * 0.11) * sc, 0, 0, 0, 0, 0.36 * sc, 0.065 * sc, 0.22 * sc, boneCol);
          }
        }

        // Head + Jaw + Sockets + Boosted Glowing Red Eyes (#ff3852)
        pushJoint(_mHead, _mTorso, 0, 0.58 * sc, 0.02 * sc, hdRx, 0, 0);
        addPart(_mHead, 0, 0.19 * sc, 0, 0, 0, 0, 0.34 * sc, 0.29 * sc, 0.32 * sc, boneCol);
        pushJoint(_mJaw, _mHead, 0, 0.05 * sc, -0.02 * sc, jawRx, 0, 0);
        addPart(_mJaw, 0, -0.02 * sc, 0.05 * sc, 0, 0, 0, 0.24 * sc, 0.08 * sc, 0.24 * sc, boneCol);

        addPart(_mHead, -0.08 * sc, 0.20 * sc, 0.155 * sc, 0, 0, 0, 0.088 * sc, 0.072 * sc, 0.038 * sc, C_SOCKET);
        addPart(_mHead,  0.08 * sc, 0.20 * sc, 0.155 * sc, 0, 0, 0, 0.088 * sc, 0.072 * sc, 0.038 * sc, C_SOCKET);
        addPart(_mHead, -0.08 * sc, 0.20 * sc, 0.167 * sc, 0, 0, 0, 0.044 * sc, 0.044 * sc, 0.048 * sc, C_EYE_GLOW, C_EYE_GLOW, isBoss ? 1.65 : 1.50);
        addPart(_mHead,  0.08 * sc, 0.20 * sc, 0.167 * sc, 0, 0, 0, 0.044 * sc, 0.044 * sc, 0.048 * sc, C_EYE_GLOW, C_EYE_GLOW, isBoss ? 1.65 : 1.50);

        if (isBoss) {
          addPart(_mHead, 0, 0.32 * sc, 0, 0, 0, 0, 0.40 * sc, 0.16 * sc, 0.38 * sc, armorCol);
          addPart(_mHead, -0.22 * sc, 0.41 * sc, 0.02 * sc, 0, 0,  0.42, 0.08 * sc, 0.26 * sc, 0.08 * sc, boneCol);
          addPart(_mHead,  0.22 * sc, 0.41 * sc, 0.02 * sc, 0, 0, -0.42, 0.08 * sc, 0.26 * sc, 0.08 * sc, boneCol);
        }

        // Left Arm
        pushJoint(_mArm, _mTorso, 0.27 * sc, 0.48 * sc, 0, aLRx, 0, aLRz);
        if (isBoss) {
          addPart(_mArm, 0, 0, 0, 0, 0, 0, 0.20 * sc, 0.16 * sc, 0.22 * sc, armorCol);
        }
        addPart(_mArm, 0, -0.12 * sc, 0, 0, 0, 0, 0.09 * sc, 0.24 * sc, 0.09 * sc, boneCol);
        pushJoint(_mElbow, _mArm, 0, -0.24 * sc, 0, eLRx, 0, 0);
        addPart(_mElbow, 0, -0.12 * sc, 0, 0, 0, 0, 0.078 * sc, 0.24 * sc, 0.078 * sc, boneCol);

        // Right Arm + Weapon
        pushJoint(_mArm, _mTorso, -0.27 * sc, 0.48 * sc, 0, aRRx, 0, aRRz);
        if (isBoss) {
          addPart(_mArm, 0, 0, 0, 0, 0, 0, 0.20 * sc, 0.16 * sc, 0.22 * sc, armorCol);
        }
        addPart(_mArm, 0, -0.12 * sc, 0, 0, 0, 0, 0.09 * sc, 0.24 * sc, 0.09 * sc, boneCol);
        pushJoint(_mElbow, _mArm, 0, -0.24 * sc, 0, eRRx, 0, 0);
        addPart(_mElbow, 0, -0.12 * sc, 0, 0, 0, 0, 0.078 * sc, 0.24 * sc, 0.078 * sc, boneCol);
        pushJoint(_mWep, _mElbow, 0, -0.22 * sc, 0.05 * sc, Math.PI * 0.44, 0, 0);
        addPart(_mWep, 0, 0, 0, 0, 0, 0, (isBoss ? 0.28 : 0.18) * sc, 0.05 * sc, 0.07 * sc, armorCol);
        addPart(_mWep, 0, (isBoss ? 0.50 : 0.35) * sc, 0, 0, 0, 0, (isBoss ? 0.12 : 0.07) * sc, (isBoss ? 0.96 : 0.66) * sc, 0.03 * sc, bladeCol, bladeCol, isBoss ? 0.10 : 0.08);
      } else {
        // Zombie canonical shambling pose
        pushJoint(_mLeg, _mRoot, 0.14, 0.56, 0, 0, 0, 0);
        addPart(_mLeg, 0, -0.14, 0, 0, 0, 0, 0.16, 0.28, 0.16, C_ZOM_PANTS);
        pushJoint(_mKnee, _mLeg, 0, -0.28, 0, 0.10, 0, 0);
        addPart(_mKnee, 0, -0.14, 0, 0, 0, 0, 0.14, 0.28, 0.14, C_ZOM_PANTS);

        pushJoint(_mLeg, _mRoot, -0.14, 0.56, 0, 0, 0, 0);
        addPart(_mLeg, 0, -0.14, 0, 0, 0, 0, 0.16, 0.28, 0.16, C_ZOM_PANTS);
        pushJoint(_mKnee, _mLeg, 0, -0.28, 0, 0.06, 0, 0);
        addPart(_mKnee, 0, -0.14, 0, 0, 0, 0, 0.14, 0.28, 0.14, C_ZOM_PANTS);

        pushJoint(_mTorso, _mRoot, 0, 0.54, 0, 0.24, 0, 0);
        addPart(_mTorso, 0, 0.26, 0, 0, 0, 0, 0.42, 0.52, 0.26, C_ZOM_RAG);
        addPart(_mTorso, 0.05, 0.22, 0.01, 0, 0, 0, 0.18, 0.18, 0.27, C_ZOM_SKIN);

        pushJoint(_mHead, _mTorso, 0, 0.54, 0.06, -0.12, 0, 0.18);
        addPart(_mHead, 0, 0.17, 0, 0, 0, 0, 0.36, 0.34, 0.34, C_ZOM_SKIN);
        addPart(_mHead, -0.08, 0.19, 0.165, 0, 0, 0, 0.088, 0.072, 0.038, C_SOCKET);
        addPart(_mHead,  0.08, 0.19, 0.165, 0, 0, 0, 0.088, 0.072, 0.038, C_SOCKET);
        addPart(_mHead, -0.08, 0.19, 0.177, 0, 0, 0, 0.044, 0.044, 0.048, C_EYE_GLOW, C_EYE_GLOW, 1.50);
        addPart(_mHead,  0.08, 0.19, 0.177, 0, 0, 0, 0.044, 0.044, 0.048, C_EYE_GLOW, C_EYE_GLOW, 1.50);

        pushJoint(_mArm, _mTorso, 0.28, 0.44, 0.02, -1.28, 0, 0.14);
        addPart(_mArm, 0, -0.13, 0, 0, 0, 0, 0.13, 0.26, 0.13, C_ZOM_RAG);
        pushJoint(_mElbow, _mArm, 0, -0.26, 0, -0.34, 0, 0);
        addPart(_mElbow, 0, -0.13, 0, 0, 0, 0, 0.11, 0.26, 0.11, C_ZOM_SKIN);

        pushJoint(_mArm, _mTorso, -0.28, 0.44, 0.02, -1.10, 0, -0.16);
        addPart(_mArm, 0, -0.13, 0, 0, 0, 0, 0.13, 0.26, 0.13, C_ZOM_RAG);
        pushJoint(_mElbow, _mArm, 0, -0.26, 0, -0.44, 0, 0);
        addPart(_mElbow, 0, -0.13, 0, 0, 0, 0, 0.11, 0.26, 0.11, C_ZOM_SKIN);
      }

      return parts;
    }

    const octBaker = createOctahedralBaker(engine.gpu);
    const octBakeOpts = {
      gridSize: IS_MOBILE ? 8 : 12,
      atlasSize: IS_MOBILE ? 512 : 1536,
      cellPadPx: 2,
      edgeSmooth: true,
    };
    const octBaked = [
      octBaker.bake(buildArchetypeBakeParts(0), octBakeOpts),
      octBaker.bake(buildArchetypeBakeParts(1), octBakeOpts),
      octBaker.bake(buildArchetypeBakeParts(2), octBakeOpts),
    ];
    const octClouds = [0, 1, 2].map((t) => createOctahedralCloud(engine.gpu, octBaked[t], [], {
      name: "MonsterOctCloud_" + ARCHETYPES[t].name,
      capacity: OCT_CAPS[t],
      occlusionEnabled: false,
      linePx: 0.72,
      inkStrength: 0.62,
      useGpuCull: true,
    }));
    const octWriteCount = new Int32Array(3);
    const octPrevCount = new Int32Array(3);
    let impostorMode = "octahedral";

    // Emit cel-shaded indestructible wooden & straw Training Dummy with spring-wobble tilt & 5-part sever/revive
    const _dPartMat = new Float32Array(16);
    const _dTorsoPartMat = new Float32Array(16);
    const _dTmpMat = new Float32Array(16);
    const _dOutMat = new Float32Array(16);
    const _dZones = ["HEAD", "TORSO", "ARM_L", "ARM_R", "LEGS"];
    const _dFloorOff = { HEAD: -1.30, TORSO: -0.78, ARM_L: -1.04, ARM_R: -1.04, LEGS: -0.10 };
    const _dMaxHp = { HEAD: 100, TORSO: 200, ARM_L: 80, ARM_R: 80, LEGS: 120 };
    const C_DUMMY_CAP = hexToRgb3("#eab062");

    function _ensureDummyPartState(m) {
      if (!m.partHp) m.partHp = { HEAD: 100, TORSO: 200, ARM_L: 80, ARM_R: 80, LEGS: 120 };
      if (!m.brokenParts) m.brokenParts = {};
      if (!m.partPhys) {
        m.partPhys = {};
        for (let i = 0; i < _dZones.length; i++) {
          m.partPhys[_dZones[i]] = {
            state: "attached", px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
            rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, timer: 0,
            sPx: 0, sPy: 0, sPz: 0, sRx: 0, sRy: 0, sRz: 0,
          };
        }
      }
    }

    function _dMatMul(out, a, b) {
      const a00=a[0],a01=a[1],a02=a[2],a03=a[3],a10=a[4],a11=a[5],a12=a[6],a13=a[7],a20=a[8],a21=a[9],a22=a[10],a23=a[11],a30=a[12],a31=a[13],a32=a[14],a33=a[15];
      for (let c = 0; c < 4; c++) {
        const k = c * 4, b0=b[k], b1=b[k+1], b2=b[k+2], b3=b[k+3];
        out[k]   = a00*b0 + a10*b1 + a20*b2 + a30*b3;
        out[k+1] = a01*b0 + a11*b1 + a21*b2 + a31*b3;
        out[k+2] = a02*b0 + a12*b1 + a22*b2 + a32*b3;
        out[k+3] = a03*b0 + a13*b1 + a23*b2 + a33*b3;
      }
    }

    function _dMatTRS(out, px, py, pz, rx, ry, rz) {
      const cx=Math.cos(rx),sx=Math.sin(rx),cy=Math.cos(ry),sy=Math.sin(ry),cz=Math.cos(rz),sz=Math.sin(rz);
      out[0]=cy*cz; out[1]=sx*sy*cz+cx*sz; out[2]=-cx*sy*cz+sx*sz; out[3]=0;
      out[4]=-cy*sz; out[5]=-sx*sy*sz+cx*cz; out[6]=cx*sy*sz+sx*cz; out[7]=0;
      out[8]=sy; out[9]=-sx*cy; out[10]=cx*cy; out[11]=0;
      out[12]=px; out[13]=py; out[14]=pz; out[15]=1;
    }

    function _makeDummyPartParent(m, zoneId, anchorY, baseParent, outMat) {
      const pp = m.partPhys && m.partPhys[zoneId];
      if (!pp || pp.state === "attached") return baseParent;
      _dMatTRS(_dTmpMat, pp.px, anchorY + pp.py, pp.pz, pp.rx, pp.ry, pp.rz);
      _dMatMul(outMat, baseParent, _dTmpMat);
      _dMatTRS(_dTmpMat, 0, -anchorY, 0, 0, 0, 0);
      _dMatMul(_dOutMat, outMat, _dTmpMat);
      outMat.set(_dOutMat);
      return outMat;
    }

    function _updateDummyPartPhysics(m, dt) {
      _ensureDummyPartState(m);
      if (m.reviveFlash > 0) m.reviveFlash = Math.max(0, m.reviveFlash - dt * 2.8);
      const safeDt = Math.min(0.05, Math.max(0.001, dt));
      for (let i = 0; i < _dZones.length; i++) {
        const id = _dZones[i];
        const pp = m.partPhys[id];
        if (!pp || pp.state === "attached") continue;
        pp.timer += safeDt;
        if (pp.state === "flying") {
          pp.vy -= 9.81 * safeDt;
          pp.px += pp.vx * safeDt;
          pp.py += pp.vy * safeDt;
          pp.pz += pp.vz * safeDt;
          pp.rx += pp.wx * safeDt;
          pp.ry += pp.wy * safeDt;
          pp.rz += pp.wz * safeDt;
          const minY = _dFloorOff[id] ?? -0.8;
          if (pp.py < minY) {
            pp.py = minY;
            pp.vy = Math.abs(pp.vy) > 0.35 ? -pp.vy * 0.35 : 0;
            pp.vx *= 0.78; pp.vz *= 0.78;
            pp.wx *= 0.75; pp.wy *= 0.75; pp.wz *= 0.75;
          }
          if (pp.timer >= 1.80) {
            pp.state = "reassembling";
            pp.timer = 0;
            pp.sPx = pp.px; pp.sPy = pp.py; pp.sPz = pp.pz;
            pp.sRx = pp.rx; pp.sRy = pp.ry; pp.sRz = pp.rz;
          }
        } else if (pp.state === "reassembling") {
          const u = Math.min(1.0, pp.timer / 0.75);
          const ease = 1.0 - Math.pow(1.0 - u, 3.0);
          const arcLift = Math.sin(u * Math.PI) * 0.32;
          pp.px = pp.sPx * (1.0 - ease);
          pp.py = pp.sPy * (1.0 - ease) + arcLift;
          pp.pz = pp.sPz * (1.0 - ease);
          pp.rx = pp.sRx * (1.0 - ease);
          pp.ry = pp.sRy * (1.0 - ease);
          pp.rz = pp.sRz * (1.0 - ease);
          if (u >= 1.0) {
            pp.state = "attached";
            pp.px = pp.py = pp.pz = pp.rx = pp.ry = pp.rz = 0;
            pp.vx = pp.vy = pp.vz = pp.wx = pp.wy = pp.wz = 0;
            m.partHp[id] = _dMaxHp[id] || 100;
            delete m.brokenParts[id];
            m.reviveFlash = 0.65;
          }
        }
      }
    }

    function pushTrainingDummy3D(m, lodAlpha) {
      _ensureDummyPartState(m);
      const sc = m.sc || 1.0;
      _activeHitFlash = Math.min(1.0, (m.hitFlash || 0.0) + (m.reviveFlash || 0.0) * 0.5);
      _activeTelegraph = 0.0;
      const sq = m.hitSquash || 0.0;
      const scXZ = 1.0 + sq * 0.16;
      const scY  = 1.0 - sq * 0.18;
      setRootMat(_mRoot, m.x, m.y, m.z, m.yaw, scXZ, scY, scXZ);

      // Fixed crossed oak base (flies with LEGS when severed!)
      const legsDet = m.partPhys.LEGS.state !== "attached";
      const mLegsP = _makeDummyPartParent(m, "LEGS", 0.36 * sc, _mRoot, _dPartMat);
      pushBoxUnder(mLegsP, 0, 0.055 * sc, 0, 0, 0, 0, 0.88 * sc, 0.11 * sc, 0.18 * sc, C_DUMMY_DARK, lodAlpha, 0.24, 0.0, 0.90, 0.10);
      pushBoxUnder(mLegsP, 0, 0.055 * sc, 0, 0, 0, 0, 0.18 * sc, 0.11 * sc, 0.88 * sc, C_DUMMY_DARK, lodAlpha, 0.24, 0.0, 0.90, 0.10);
      pushBoxUnder(mLegsP, 0, 0.13 * sc,  0, 0, 0, 0, 0.30 * sc, 0.08 * sc, 0.30 * sc, C_DUMMY_WOOD, lodAlpha, 0.24, 0.0, 0.92, 0.12);
      if (legsDet) {
        pushBoxUnder(_mRoot, 0, 0.02 * sc, 0, 0, 0, 0, 0.26 * sc, 0.03 * sc, 0.26 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.45, 0.90, 0.10);
      }

      // Spring-tilting central post & torso
      const hr = (m.hitReactTimer > 0 && m.hitReactDur > 0) ? Math.sin((m.hitReactTimer / m.hitReactDur) * Math.PI) : 0.0;
      const stWob = m.staggerTimer > 0 ? Math.sin(m.staggerTimer * 28.0) * (m.staggerTimer * 0.55) : 0.0;
      const tiltX = -Math.max(0.0, (m.staggerTimer || 0.0) * 0.38) - hr * 0.24 + stWob;
      const tiltZ = stWob * 0.45 + hr * 0.22 * (m.hitReactSide || 1);
      pushJoint(_mTorso, _mRoot, 0, 0.14 * sc, 0, tiltX, 0, tiltZ);

      // Lower post (LEGS)
      const mPostLow = _makeDummyPartParent(m, "LEGS", 0.36 * sc, _mTorso, _dPartMat);
      pushBoxUnder(mPostLow, 0, 0.36 * sc, 0, 0, 0, 0, 0.14 * sc, 0.72 * sc, 0.14 * sc, C_DUMMY_WOOD, lodAlpha, 0.24, 0.0, 0.92, 0.12);
      if (legsDet) {
        pushBoxUnder(mPostLow, 0, 0.72 * sc, 0, 0, 0, 0, 0.18 * sc, 0.03 * sc, 0.18 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.45, 0.90, 0.10);
      }

      // Upper post + severable TORSO (own scratch matrix so children fly independently!)
      const torsoDet = m.partPhys.TORSO.state !== "attached";
      const mTorsoP = _makeDummyPartParent(m, "TORSO", 0.88 * sc, _mTorso, _dTorsoPartMat);
      if (!torsoDet) {
        pushBoxUnder(_mTorso, 0, 1.08 * sc, 0, 0, 0, 0, 0.14 * sc, 0.72 * sc, 0.14 * sc, C_DUMMY_WOOD, lodAlpha, 0.24, 0.0, 0.92, 0.12);
      } else {
        pushBoxUnder(_mTorso, 0, 0.73 * sc, 0, 0, 0, 0, 0.18 * sc, 0.03 * sc, 0.18 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.45, 0.90, 0.10);
        pushBoxUnder(mTorsoP, 0, 0.56 * sc, 0, 0, 0, 0, 0.48 * sc, 0.03 * sc, 0.36 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.35, 0.90, 0.10);
      }

      // Straw barrel torso + straps + bullseye
      pushBoxUnder(mTorsoP, 0, 0.88 * sc, 0, 0, 0, 0, 0.54 * sc, 0.62 * sc, 0.40 * sc, C_DUMMY_STRAW, lodAlpha, 0.22, 0.0, 0.94, 0.12);
      pushBoxUnder(mTorsoP, 0, 0.70 * sc, 0, 0, 0, 0, 0.57 * sc, 0.065 * sc, 0.43 * sc, C_DUMMY_STRAP, lodAlpha, 0.28, 0.0, 0.86, 0.14);
      pushBoxUnder(mTorsoP, 0, 1.05 * sc, 0, 0, 0, 0, 0.57 * sc, 0.065 * sc, 0.43 * sc, C_DUMMY_STRAP, lodAlpha, 0.28, 0.0, 0.86, 0.14);
      pushBoxUnder(mTorsoP, 0, 0.88 * sc, 0.215 * sc, 0, 0, 0, 0.34 * sc, 0.34 * sc, 0.03 * sc, C_DUMMY_CREAM, lodAlpha, 0.20, 0.0, 0.98, 0.08);
      pushBoxUnder(mTorsoP, 0, 0.88 * sc, 0.232 * sc, 0, 0, 0, 0.22 * sc, 0.22 * sc, 0.024 * sc, C_DUMMY_RED,   lodAlpha, 0.22, 0.0, 0.98, 0.10);
      pushBoxUnder(mTorsoP, 0, 0.88 * sc, 0.246 * sc, 0, 0, 0, 0.10 * sc, 0.10 * sc, 0.020 * sc, C_DUMMY_CREAM, lodAlpha, 0.20, 0.0, 0.98, 0.08);

      // Split crossbar arms (center hub + severable ARM_L & ARM_R halves with cut-seam caps!)
      pushBoxUnder(mTorsoP, 0, 1.12 * sc, 0, 0, 0, 0, 0.30 * sc, 0.12 * sc, 0.12 * sc, C_DUMMY_WOOD, lodAlpha, 0.24, 0.0, 0.92, 0.12);
      const armLDet = m.partPhys.ARM_L.state !== "attached";
      const armRDet = m.partPhys.ARM_R.state !== "attached";
      if (armLDet) pushBoxUnder(mTorsoP, -0.17 * sc, 1.12 * sc, 0, 0, 0, 0, 0.03 * sc, 0.14 * sc, 0.14 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.45, 0.90, 0.10);
      if (armRDet) pushBoxUnder(mTorsoP,  0.17 * sc, 1.12 * sc, 0, 0, 0, 0, 0.03 * sc, 0.14 * sc, 0.14 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.45, 0.90, 0.10);
      const mArmL = _makeDummyPartParent(m, "ARM_L", 1.12 * sc, mTorsoP, _dPartMat);
      pushBoxUnder(mArmL, -0.37 * sc, 1.12 * sc, 0, 0, 0, 0, 0.44 * sc, 0.12 * sc, 0.12 * sc, C_DUMMY_WOOD, lodAlpha, 0.24, 0.0, 0.92, 0.12);
      pushBoxUnder(mArmL, -0.56 * sc, 1.12 * sc, 0, 0, 0, 0, 0.10 * sc, 0.16 * sc, 0.16 * sc, C_DUMMY_STRAW, lodAlpha, 0.22, 0.0, 0.94, 0.12);
      if (armLDet) pushBoxUnder(mArmL, -0.16 * sc, 1.12 * sc, 0, 0, 0, 0, 0.03 * sc, 0.13 * sc, 0.13 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.35, 0.90, 0.10);
      const mArmR = _makeDummyPartParent(m, "ARM_R", 1.12 * sc, mTorsoP, _dPartMat);
      pushBoxUnder(mArmR,  0.37 * sc, 1.12 * sc, 0, 0, 0, 0, 0.44 * sc, 0.12 * sc, 0.12 * sc, C_DUMMY_WOOD, lodAlpha, 0.24, 0.0, 0.92, 0.12);
      pushBoxUnder(mArmR,  0.56 * sc, 1.12 * sc, 0, 0, 0, 0, 0.10 * sc, 0.16 * sc, 0.16 * sc, C_DUMMY_STRAW, lodAlpha, 0.22, 0.0, 0.94, 0.12);
      if (armRDet) pushBoxUnder(mArmR,  0.16 * sc, 1.12 * sc, 0, 0, 0, 0, 0.03 * sc, 0.13 * sc, 0.13 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.35, 0.90, 0.10);

      // Rope collar + severable burlap sack head + wood cap
      const headDet = m.partPhys.HEAD.state !== "attached";
      pushBoxUnder(mTorsoP, 0, 1.24 * sc, 0, 0, 0, 0, 0.18 * sc, 0.07 * sc, 0.18 * sc, C_DUMMY_STRAP, lodAlpha, 0.28, 0.0, 0.86, 0.14);
      if (headDet) pushBoxUnder(mTorsoP, 0, 1.28 * sc, 0, 0, 0, 0, 0.20 * sc, 0.03 * sc, 0.20 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.45, 0.90, 0.10);
      const mHeadP = _makeDummyPartParent(m, "HEAD", 1.44 * sc, mTorsoP, _dPartMat);
      pushBoxUnder(mHeadP, 0, 1.44 * sc, 0, 0, 0, 0, 0.34 * sc, 0.34 * sc, 0.34 * sc, C_DUMMY_STRAW, lodAlpha, 0.22, 0.0, 0.95, 0.12);
      pushBoxUnder(mHeadP, 0, 1.63 * sc, 0, 0, 0, 0, 0.22 * sc, 0.09 * sc, 0.22 * sc, C_DUMMY_WOOD,  lodAlpha, 0.24, 0.0, 0.90, 0.12);
      if (headDet) pushBoxUnder(mHeadP, 0, 1.26 * sc, 0, 0, 0, 0, 0.24 * sc, 0.03 * sc, 0.24 * sc, C_DUMMY_CAP, lodAlpha, 0.32, 0.35, 0.90, 0.10);
    }

    // Emit 1:1 articulated 3D monster and populate _eyeL / _eyeR world positions from _mHead
    function pushMonster3D(m, lodAlpha) {
      if (m.isDummy) { pushTrainingDummy3D(m, lodAlpha); return; }
      const sc = m.sc;
      _activeHitFlash = m.hitFlash || 0.0;
      _activeTelegraph = m.atkTelegraph || 0.0;
      const sq = m.hitSquash || 0.0;
      const scXZ = 1.0 + sq * 0.24;
      const scY  = 1.0 - sq * 0.28;
      setRootMat(_mRoot, m.x, m.y, m.z, m.yaw, scXZ, scY, scXZ);

      const gazeShift = clamp(m.lookYaw * 1.4, -1.0, 1.0) * 0.017 * sc;

      if (m.type === 0 || m.type === 2) {
        const isBoss = m.type === 2;
        const boneCol  = isBoss ? C_DK_BONE  : C_SKEL_BONE;
        const armorCol = isBoss ? C_DK_ARMOR : C_SKEL_ARMOR;
        const bladeCol = isBoss ? C_DK_BLADE : C_SKEL_BLADE;

        // Left Leg (+0.14 * sc, 0.58 * sc, 0)
        pushJoint(_mLeg, _mRoot, 0.14 * sc, 0.58 * sc, 0, m.lLRx, 0, 0);
        pushBoxUnder(_mLeg, 0, -0.14 * sc, 0, 0, 0, 0, 0.10 * sc, 0.28 * sc, 0.10 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.92, 0.12);
        pushJoint(_mKnee, _mLeg, 0, -0.28 * sc, 0, m.kLRx, 0, 0);
        pushBoxUnder(_mKnee, 0, -0.15 * sc, 0, 0, 0, 0, 0.085 * sc, 0.30 * sc, 0.085 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.90, 0.12);

        // Right Leg (-0.14 * sc, 0.58 * sc, 0)
        pushJoint(_mLeg, _mRoot, -0.14 * sc, 0.58 * sc, 0, m.lRRx, 0, 0);
        pushBoxUnder(_mLeg, 0, -0.14 * sc, 0, 0, 0, 0, 0.10 * sc, 0.28 * sc, 0.10 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.92, 0.12);
        pushJoint(_mKnee, _mLeg, 0, -0.28 * sc, 0, m.kRRx, 0, 0);
        pushBoxUnder(_mKnee, 0, -0.15 * sc, 0, 0, 0, 0, 0.085 * sc, 0.30 * sc, 0.085 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.90, 0.12);

        // Torso
        pushJoint(_mTorso, _mRoot, 0, m.torY, 0, m.torRx, m.torRy, m.torRz);
        pushBoxUnder(_mTorso, 0, 0.04 * sc, 0, 0, 0, 0, 0.34 * sc, 0.12 * sc, 0.20 * sc, boneCol, lodAlpha, 0.26, 0.0, 0.96, 0.12);
        pushBoxUnder(_mTorso, 0, 0.28 * sc, 0, 0, 0, 0, 0.11 * sc, 0.44 * sc, 0.11 * sc, C_DARK_BONE, lodAlpha, 0.24, 0.0, 0.92, 0.10);

        if (isBoss) {
          // Death Knight chestplate + flowing crimson cape
          pushBoxUnder(_mTorso, 0, 0.34 * sc, 0, 0, 0, 0, 0.46 * sc, 0.44 * sc, 0.28 * sc, armorCol, lodAlpha, 0.46, 0.0, 1.06, 0.18);
          pushJoint(_mCape, _mTorso, 0, 0.52 * sc, -0.16 * sc, m.capeRx, 0, 0);
          pushBoxUnder(_mCape, 0, -0.37 * sc, 0, 0, 0, 0, 0.46 * sc, 0.74 * sc, 0.045 * sc, C_DK_CAPE, lodAlpha, 0.28, 0.0, 1.00, 0.14);
        } else {
          // Skeleton 3 ribcage bars
          for (let r = 0; r < 3; r++) {
            pushBoxUnder(_mTorso, 0, (0.24 + r * 0.11) * sc, 0, 0, 0, 0, 0.36 * sc, 0.065 * sc, 0.22 * sc, boneCol, lodAlpha, 0.28, 0.0, 0.88, 0.14);
          }
        }

        // Head + Jaw + Eyes (+ Helm & Horns for Death Knight)
        pushJoint(_mHead, _mTorso, 0, 0.58 * sc, 0.02 * sc, m.hdRx, m.hdRy, m.hdRz);
        pushBoxUnder(_mHead, 0, 0.19 * sc, 0, 0, 0, 0, 0.34 * sc, 0.29 * sc, 0.32 * sc, boneCol, lodAlpha, 0.30, 0.0, 1.00, 0.16);
        pushJoint(_mJaw, _mHead, 0, 0.05 * sc, -0.02 * sc, m.jawRx, 0, 0);
        pushBoxUnder(_mJaw, 0, -0.02 * sc, 0.05 * sc, 0, 0, 0, 0.24 * sc, 0.08 * sc, 0.24 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.94, 0.10);

        // Eye sockets & glowing pupils (buildRedEyes(head, 0.20, 0.155, 0.08))
        pushBoxUnder(_mHead, -0.08 * sc, 0.20 * sc, 0.155 * sc, 0, 0, 0, 0.088 * sc, 0.072 * sc, 0.038 * sc, C_SOCKET,  lodAlpha, 0.0, 0.0, 0.0, 0.0);
        pushBoxUnder(_mHead,  0.08 * sc, 0.20 * sc, 0.155 * sc, 0, 0, 0, 0.088 * sc, 0.072 * sc, 0.038 * sc, C_SOCKET,  lodAlpha, 0.0, 0.0, 0.0, 0.0);
        pushBoxUnder(_mHead, -0.08 * sc + gazeShift, 0.20 * sc, 0.165 * sc, 0, 0, 0, 0.038 * sc, 0.038 * sc, 0.046 * sc, C_EYE_RED, lodAlpha, 0.0, isBoss ? 2.0 : 1.85, 0.0, 0.0);
        pushBoxUnder(_mHead,  0.08 * sc + gazeShift, 0.20 * sc, 0.165 * sc, 0, 0, 0, 0.038 * sc, 0.038 * sc, 0.046 * sc, C_EYE_RED, lodAlpha, 0.0, isBoss ? 2.0 : 1.85, 0.0, 0.0);

        // Exact world eye flare anchor positions (pupil + 0.032 * sc forward)
        transformPoint(_eyeL, _mHead, -0.08 * sc + gazeShift, 0.20 * sc, 0.197 * sc);
        transformPoint(_eyeR, _mHead,  0.08 * sc + gazeShift, 0.20 * sc, 0.197 * sc);

        if (isBoss) {
          pushBoxUnder(_mHead, 0, 0.32 * sc, 0, 0, 0, 0, 0.40 * sc, 0.16 * sc, 0.38 * sc, armorCol, lodAlpha, 0.48, 0.0, 1.08, 0.20);
          pushBoxUnder(_mHead, -0.22 * sc, 0.41 * sc, 0.02 * sc, 0, 0,  0.42, 0.08 * sc, 0.26 * sc, 0.08 * sc, boneCol, lodAlpha, 0.34, 0.0, 0.96, 0.18);
          pushBoxUnder(_mHead,  0.22 * sc, 0.41 * sc, 0.02 * sc, 0, 0, -0.42, 0.08 * sc, 0.26 * sc, 0.08 * sc, boneCol, lodAlpha, 0.34, 0.0, 0.96, 0.18);
        }

        // Left Arm (+0.27 * sc, 0.48 * sc, 0)
        pushJoint(_mArm, _mTorso, 0.27 * sc, 0.48 * sc, 0, m.aLRx, m.aLRy, m.aLRz);
        if (isBoss) {
          pushBoxUnder(_mArm, 0, 0, 0, 0, 0, 0, 0.20 * sc, 0.16 * sc, 0.22 * sc, armorCol, lodAlpha, 0.48, 0.0, 1.06, 0.18);
        }
        pushBoxUnder(_mArm, 0, -0.12 * sc, 0, 0, 0, 0, 0.09 * sc, 0.24 * sc, 0.09 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.90, 0.12);
        pushJoint(_mElbow, _mArm, 0, -0.24 * sc, 0, m.eLRx, 0, 0);
        pushBoxUnder(_mElbow, 0, -0.12 * sc, 0, 0, 0, 0, 0.078 * sc, 0.24 * sc, 0.078 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.88, 0.10);

        // Right Arm (-0.27 * sc, 0.48 * sc, 0) + Weapon
        pushJoint(_mArm, _mTorso, -0.27 * sc, 0.48 * sc, 0, m.aRRx, m.aRRy, m.aRRz);
        if (isBoss) {
          pushBoxUnder(_mArm, 0, 0, 0, 0, 0, 0, 0.20 * sc, 0.16 * sc, 0.22 * sc, armorCol, lodAlpha, 0.48, 0.0, 1.06, 0.18);
        }
        pushBoxUnder(_mArm, 0, -0.12 * sc, 0, 0, 0, 0, 0.09 * sc, 0.24 * sc, 0.09 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.90, 0.12);
        pushJoint(_mElbow, _mArm, 0, -0.24 * sc, 0, m.eRRx, 0, 0);
        pushBoxUnder(_mElbow, 0, -0.12 * sc, 0, 0, 0, 0, 0.078 * sc, 0.24 * sc, 0.078 * sc, boneCol, lodAlpha, 0.24, 0.0, 0.88, 0.10);
        pushJoint(_mWep, _mElbow, 0, -0.22 * sc, 0.05 * sc, Math.PI * 0.44, 0, 0);
        pushBoxUnder(_mWep, 0, 0, 0, 0, 0, 0, (isBoss ? 0.28 : 0.18) * sc, 0.05 * sc, 0.07 * sc, armorCol, lodAlpha, 0.40, 0.0, 0.90, 0.12);
        pushBoxUnder(_mWep, 0, (isBoss ? 0.50 : 0.35) * sc, 0, 0, 0, 0, (isBoss ? 0.12 : 0.07) * sc, (isBoss ? 0.96 : 0.66) * sc, 0.03 * sc, bladeCol, lodAlpha, isBoss ? 0.70 : 0.60, isBoss ? 0.10 : 0.08, 0.92, 0.24);
      } else {
        // ---- ZOMBIE (1:1 createEnemy lines 19682-19760) ----
        // Left Leg (+0.14, 0.56, 0)
        pushJoint(_mLeg, _mRoot, 0.14, 0.56, 0, m.lLRx, 0, 0);
        pushBoxUnder(_mLeg, 0, -0.14, 0, 0, 0, 0, 0.16, 0.28, 0.16, C_ZOM_PANTS, lodAlpha, 0.18, 0.0, 0.95, 0.10);
        pushJoint(_mKnee, _mLeg, 0, -0.28, 0, m.kLRx, 0, 0);
        pushBoxUnder(_mKnee, 0, -0.14, 0, 0, 0, 0, 0.14, 0.28, 0.14, C_ZOM_PANTS, lodAlpha, 0.18, 0.0, 0.95, 0.10);

        // Right Leg (-0.14, 0.56, 0)
        pushJoint(_mLeg, _mRoot, -0.14, 0.56, 0, m.lRRx, 0, 0);
        pushBoxUnder(_mLeg, 0, -0.14, 0, 0, 0, 0, 0.16, 0.28, 0.16, C_ZOM_PANTS, lodAlpha, 0.18, 0.0, 0.95, 0.10);
        pushJoint(_mKnee, _mLeg, 0, -0.28, 0, m.kRRx, 0, 0);
        pushBoxUnder(_mKnee, 0, -0.14, 0, 0, 0, 0, 0.14, 0.28, 0.14, C_ZOM_PANTS, lodAlpha, 0.18, 0.0, 0.95, 0.10);

        // Torso + Skin Tear
        pushJoint(_mTorso, _mRoot, 0, m.torY, 0, m.torRx, m.torRy, m.torRz);
        pushBoxUnder(_mTorso, 0, 0.26, 0, 0, 0, 0, 0.42, 0.52, 0.26, C_ZOM_RAG, lodAlpha, 0.22, 0.0, 1.00, 0.14);
        pushBoxUnder(_mTorso, 0.05, 0.22, 0.01, 0, 0, 0, 0.18, 0.18, 0.27, C_ZOM_SKIN, lodAlpha, 0.22, 0.0, 0.0, 0.10);

        // Head + Sockets + Glowing Pupils (buildRedEyes(head, 0.19, 0.165, 0.08))
        pushJoint(_mHead, _mTorso, 0, 0.54, 0.06, m.hdRx, m.hdRy, m.hdRz);
        pushBoxUnder(_mHead, 0, 0.17, 0, 0, 0, 0, 0.36, 0.34, 0.34, C_ZOM_SKIN, lodAlpha, 0.24, 0.0, 1.00, 0.16);
        pushBoxUnder(_mHead, -0.08, 0.19, 0.165, 0, 0, 0, 0.088, 0.072, 0.038, C_SOCKET,  lodAlpha, 0.0, 0.0, 0.0, 0.0);
        pushBoxUnder(_mHead,  0.08, 0.19, 0.165, 0, 0, 0, 0.088, 0.072, 0.038, C_SOCKET,  lodAlpha, 0.0, 0.0, 0.0, 0.0);
        pushBoxUnder(_mHead, -0.08 + gazeShift, 0.19, 0.175, 0, 0, 0, 0.038, 0.038, 0.046, C_EYE_RED, lodAlpha, 0.0, 1.85, 0.0, 0.0);
        pushBoxUnder(_mHead,  0.08 + gazeShift, 0.19, 0.175, 0, 0, 0, 0.038, 0.038, 0.046, C_EYE_RED, lodAlpha, 0.0, 1.85, 0.0, 0.0);

        transformPoint(_eyeL, _mHead, -0.08 + gazeShift, 0.19, 0.207);
        transformPoint(_eyeR, _mHead,  0.08 + gazeShift, 0.19, 0.207);

        // Left Arm (+0.28, 0.44, 0.02)
        pushJoint(_mArm, _mTorso, 0.28, 0.44, 0.02, m.aLRx, m.aLRy, m.aLRz);
        pushBoxUnder(_mArm, 0, -0.13, 0, 0, 0, 0, 0.13, 0.26, 0.13, C_ZOM_RAG, lodAlpha, 0.22, 0.0, 0.95, 0.12);
        pushJoint(_mElbow, _mArm, 0, -0.26, 0, m.eLRx, 0, 0);
        pushBoxUnder(_mElbow, 0, -0.13, 0, 0, 0, 0, 0.11, 0.26, 0.11, C_ZOM_SKIN, lodAlpha, 0.22, 0.0, 0.92, 0.12);

        // Right Arm (-0.28, 0.44, 0.02)
        pushJoint(_mArm, _mTorso, -0.28, 0.44, 0.02, m.aRRx, m.aRRy, m.aRRz);
        pushBoxUnder(_mArm, 0, -0.13, 0, 0, 0, 0, 0.13, 0.26, 0.13, C_ZOM_RAG, lodAlpha, 0.22, 0.0, 0.95, 0.12);
        pushJoint(_mElbow, _mArm, 0, -0.26, 0, m.eRRx, 0, 0);
        pushBoxUnder(_mElbow, 0, -0.13, 0, 0, 0, 0, 0.11, 0.26, 0.11, C_ZOM_SKIN, lodAlpha, 0.22, 0.0, 0.92, 0.12);
      }
    }

    // Emit 1:1 anamorphic pink-red laser eye flares with distance fade (18-30m) AND head-facing dot-product fade
    function pushEyeFlarePair(m, lodAlpha, elapsed, camX, camZ, camDist) {
      if (flareCount + 2 > MAX_FLARES) return;
      const eyeDistFade = 1.0 - clamp((camDist - 18.0) / 12.0, 0.0, 1.0);
      if (eyeDistFade <= 0.005) return;

      const headYaw = m.yaw + m.lookYaw;
      const toCamX = camX - m.x;
      const toCamZ = camZ - m.z;
      const toCamL = Math.hypot(toCamX, toCamZ) || 1.0;
      const faceDot = (Math.sin(headYaw) * toCamX + Math.cos(headYaw) * toCamZ) / toCamL;
      // 1:1 Reference line 25373: fades smoothly to 0 below dot 0.30 (strictly 0 for dot < 0.15 so flares never bleed through back/side of head)
      const eyeFacingFade = clamp((faceDot - 0.30) / 0.30, 0.0, 1.0);
      if (eyeFacingFade <= 0.005) return;

      const eyeLodFade = lodAlpha * eyeDistFade * eyeFacingFade;
      const alpha = Math.min(1.0, 0.42 + m.eyeBoost * 0.56) * eyeLodFade;
      if (alpha <= 0.02) return;

      const pulse = 1.0 + Math.sin(elapsed * 12.0 + m.phase) * 0.10;
      const flareScale = (0.34 + m.eyeBoost * 0.32) * pulse * m.sc;

      const oL = flareCount * 8;
      eyeFlareInstData[oL]     = _eyeL[0];
      eyeFlareInstData[oL + 1] = _eyeL[1];
      eyeFlareInstData[oL + 2] = _eyeL[2];
      eyeFlareInstData[oL + 3] = flareScale;
      eyeFlareInstData[oL + 4] = 1.00;
      eyeFlareInstData[oL + 5] = 0.14;
      eyeFlareInstData[oL + 6] = 0.34;
      eyeFlareInstData[oL + 7] = alpha;
      flareCount++;

      const oR = flareCount * 8;
      eyeFlareInstData[oR]     = _eyeR[0];
      eyeFlareInstData[oR + 1] = _eyeR[1];
      eyeFlareInstData[oR + 2] = _eyeR[2];
      eyeFlareInstData[oR + 3] = flareScale;
      eyeFlareInstData[oR + 4] = 1.00;
      eyeFlareInstData[oR + 5] = 0.14;
      eyeFlareInstData[oR + 6] = 0.34;
      eyeFlareInstData[oR + 7] = alpha;
      flareCount++;
    }

    // ---- 8. PER-FRAME UPDATE (AI, ANIMATION, COLLISION, LOD, EYE FLARES, PUSHERS, SHADOWS, SLIMES) ----
    let count3D = 0;
    let count2D = 0;
    let flareCount = 0;
    let shadowCount = 0;
    let pusherCount = 0;
    let lodInitialized = false;

    engine.registerUpdate((ctx) => {
      const dt = ctx.dt;
      const elapsed = ctx.elapsed;
      const playerPos = ctx.inputCam.playerPos;
      const camEye = ctx.getCullEye ? ctx.getCullEye() : ctx.inputCam.camState.eye;
      const camX = camEye[0], camY = camEye[1], camZ = camEye[2];
      const frustumCull = ctx.optimizer.getPreset().frustumCull;
      const planes = ctx.frustumPlanes;
      const holdFormation = !!window.__HORDE_FORMATION_HOLD;

      // 8A-0. Combat Hit State, Knockback Integration & Respawn Loop
      const knockDecay = Math.exp(-9.0 * dt);
      const maxArenaR = ARENA_RADIUS - 2.0;
      let activeAttackersNear = 0;
      for (let i = 0; i < activeCount; i++) {
        const m = monsters[i];
        if (m.dead) {
          m.respawnTimer -= dt;
          if (m.respawnTimer <= 0) {
            m.x = m.homeX;
            m.z = m.homeZ;
            m.airH = holdFormation ? m.spawnAirY : 0.0;
            m.airVy = 0.0;
            m.y = getTerrainHeight(m.x, m.z) + m.airH;
            m.hp = m.maxHp;
            m.dead = false;
            m.hitFlash = 0.6;
            m.staggerTimer = 0.0;
            m.hitSquash = 0.0;
            m.knockVx = 0.0;
            m.knockVz = 0.0;
            m.respawnTimer = 0.0;
          }
          continue;
        }

        if (m.hitFlash > 0) m.hitFlash = Math.max(0.0, m.hitFlash - dt * 5.5);
        if (m.staggerTimer > 0) m.staggerTimer = Math.max(0.0, m.staggerTimer - dt);
        if (m.enemyAtkCd > 0) m.enemyAtkCd = Math.max(0.0, m.enemyAtkCd - dt);
        if (!m.isDummy && m.staggerTimer <= 0 && m.airH <= 0.05 && m.enemyAtkCd <= 0 && p) {
          const pdx = p.x - m.x;
          const pdz = p.z - m.z;
          const hitR = 2.05 * (m.sc || 1.0);
          if (pdx * pdx + pdz * pdz <= hitR * hitR) {
            m.enemyAtkCd = m.type === 2 ? 1.95 : (m.type === 1 ? 1.65 : 1.40);
            const inp = engine.input || window.inputCtrl || null;
            const isInv = !!(inp && typeof inp.isPlayerInvulnerable === "function" && inp.isPlayerInvulnerable());
            if (isInv) {
              if (p.perfectDodgeTimer > 0) {
                p.perfectDodgeTimer = 0.0;
                p.hitstopTimer = Math.max(p.hitstopTimer || 0, 0.055);
                if (typeof p.addCameraPunch === "function") p.addCameraPunch(0.10);
              }
            } else if (!(p.hurtTimer > 0)) {
              p.hurtTimer = 0.24;
              const d = Math.max(0.01, Math.hypot(pdx, pdz));
              p.vx = (p.vx || 0) + (pdx / d) * (m.type === 2 ? 5.2 : 3.4);
              p.vz = (p.vz || 0) + (pdz / d) * (m.type === 2 ? 5.2 : 3.4);
            }
          }
        }
        if (m.hitReactTimer > 0) m.hitReactTimer = Math.max(0.0, m.hitReactTimer - dt);
        if (!m.isDummy && (m.hitReactTimer > 0 || m.staggerTimer > 0 || (m.maxPoise && m.poise <= 0))) {
          if (m.atkState !== 0) {
            m.atkState = 0;
            m.atkTimer = 0.0;
            m.atkHitFired = 0;
            m.atkTelegraph = 0.0;
          }
          if (m.atkCooldown < 0.8) m.atkCooldown = 0.8;
        }
        if (!m.dead && !m.isDummy && (m.atkState === 1 || m.atkState === 2)) {
          const adx = playerPos.x - m.x;
          const adz = playerPos.z - m.z;
          if (adx * adx + adz * adz <= 12.25) activeAttackersNear++;
        }
        if (m.poiseRegenDelay > 0) {
          m.poiseRegenDelay = Math.max(0.0, m.poiseRegenDelay - dt);
        } else if (m.maxPoise && m.poise < m.maxPoise) {
          const regenRate = m.type === 2 ? 22 : (m.type === 1 ? 10 : 12);
          m.poise = Math.min(m.maxPoise, m.poise + regenRate * dt);
        }
        if (m.hitSquash > 0.001) {
          m.hitSquash = dampVal(m.hitSquash, 0.0, dt, 12.0);
        } else {
          m.hitSquash = 0.0;
        }

        if (m.isDummy) {
          m.x = m.homeX;
          m.z = m.homeZ;
          m.knockVx = 0.0;
          m.knockVz = 0.0;
          m.airH = 0.0;
          m.airVy = 0.0;
          m.dead = false;
          m.hp = m.maxHp;
          m.y = getTerrainHeight(m.x, m.z);
          _updateDummyPartPhysics(m, dt);
          continue;
        }
        if (Math.abs(m.knockVx) > 0.005 || Math.abs(m.knockVz) > 0.005) {
          m.x += m.knockVx * dt;
          m.z += m.knockVz * dt;
          m.knockVx *= knockDecay;
          m.knockVz *= knockDecay;
          const mr = Math.hypot(m.x, m.z);
          if (mr > maxArenaR) {
            const s = maxArenaR / mr;
            m.x *= s;
            m.z *= s;
          }
        } else {
          m.knockVx = 0.0;
          m.knockVz = 0.0;
        }

        // Zero-alloc vertical launch & dome-drop gravity integration (runs even while staggered!)
        const baseAirH = holdFormation ? (m.spawnAirY || 0.0) : 0.0;
        if (m.airH > baseAirH + 0.001 || m.airVy > 0.0) {
          m.airVy -= 21.0 * dt;
          m.airH += m.airVy * dt;
          if (m.airH <= baseAirH) {
            m.airH = baseAirH;
            if (m.airVy < -2.2) m.hitSquash = Math.max(m.hitSquash || 0.0, 0.65);
            m.airVy = 0.0;
          }
        } else {
          m.airH = baseAirH;
          m.airVy = 0.0;
        }
      }

      // 8A. Predictive Frustum + Wall Occlusion + Adaptive Time-Sliced Scheduler + ArchetypeWorld AI
      adaptiveScheduler.beginFrame(dt);
      const wallActive = ctx.wallSys && ctx.wallSys.isEnabled && ctx.wallSys.isEnabled() && ctx.wallSys.getWallCount() > 0;
      const aggroR2 = 8.8 * 8.8;
      for (let i = 0; i < activeCount; i++) {
        const m = monsters[i];
        const ck = m._chunk;
        const li = m._li;
        if (m.dead) {
          ck.tags[li] = (ck.tags[li] | TAG_DEAD) & ~(TAG_IN_VIEW | TAG_PREWARM | TAG_BOUND_3D);
          ck.hp[li] = 0;
          ck.respawnTimer[li] = m.respawnTimer;
          _mVis[i] = VIS_HIDDEN;
          continue;
        }

        const dxP = playerPos.x - m.x;
        const dzP = playerPos.z - m.z;
        const dP2 = dxP * dxP + dzP * dzP;
        const dxC = m.x - camX;
        const dyC = (m.y + 1.0 * m.sc) - camY;
        const dzC = m.z - camZ;
        const dC2 = dxC * dxC + dyC * dyC + dzC * dzC;
        _mDistP2[i] = dP2;
        _mDistSq[i] = dC2;

        let vis = frustumCull ? classifyVisibility(m.x, m.y + 1.0 * m.sc, m.z, 2.2 * m.sc) : VIS_VISIBLE;
        let wallBlocked = false;
        if (wallActive && vis === VIS_VISIBLE && dP2 > 256.0) {
          if (ctx.wallSys.isSphereOccluded(camX, camY, camZ, m.x, m.y + 2.1 * m.sc, m.z, m.radius)) {
            vis = VIS_HIDDEN;
            wallBlocked = true;
          }
        }
        _mVis[i] = vis;
        m.visClass = vis;
        ck.visClass[li] = vis;

        let tagMask = (ck.tags[li] & ~(TAG_DEAD | TAG_IN_VIEW | TAG_PREWARM | TAG_OCCLUDED | TAG_MOVING)) | TAG_ACTIVE;
        if (vis === VIS_VISIBLE) tagMask |= TAG_IN_VIEW;
        else if (vis === VIS_PREWARM) tagMask |= TAG_PREWARM;
        if (wallBlocked) tagMask |= TAG_OCCLUDED;

        const sched = adaptiveScheduler.evaluateAgent(i, vis, dP2, dC2);
        m.aqsTier = sched.tier;
        ck.aqsTier[li] = sched.tier;

        if (sched.shouldStep) {
          const sdt = sched.stepDt;
          const yawRate = 1.0 - Math.exp(-8.5 * sdt);
          let moveFactor = 0.0;
          let desiredYaw = m.yaw;
          const isAggro = !m.isDummy && !holdFormation && dP2 < aggroR2;
          m.isAggro = isAggro;

          if (m.isDummy) {
            m.x = m.homeX;
            m.z = m.homeZ;
            desiredYaw = Math.atan2(dxP, dzP);
            moveFactor = 0.0;
          } else if (holdFormation) {
            desiredYaw = Math.atan2(-m.x, -m.z);
            moveFactor = 0.0;
          } else if (m.staggerTimer <= 0) {
            const stopDist = m.radius + 0.55;
            if (m.atkCooldown > 0) m.atkCooldown = Math.max(0.0, m.atkCooldown - sdt);
            if (isAggro || m.atkState > 0) {
              const dP = Math.sqrt(dP2) || 1e-4;
              const mType = (m.type >= 0 && m.type <= 2) ? m.type : 0;
              const reach = ATK_REACH[mType];
              desiredYaw = Math.atan2(dxP, dzP);
              if (m.atkState === 0) {
                m.atkTelegraph = 0.0;
                if (isAggro && m.atkCooldown <= 0 && dP <= reach + 0.15 && activeAttackersNear < 2) {
                  m.atkState = 1;
                  m.atkTimer = ATK_WINDUP[mType];
                  m.atkHitFired = 0;
                  m.atkTelegraph = 0.15;
                  activeAttackersNear++;
                } else if (isAggro && dP > stopDist) {
                  m.x += (dxP / dP) * m.speed * sdt;
                  m.z += (dzP / dP) * m.speed * sdt;
                  moveFactor = 1.0;
                }
              } else if (m.atkState === 1) {
                const wDur = ATK_WINDUP[mType];
                m.atkTimer -= sdt;
                m.atkTelegraph = clamp(1.0 - m.atkTimer / wDur, 0.15, 1.0);
                if (m.atkTimer <= 0) {
                  m.atkState = 2;
                  m.atkTimer = ATK_ACTIVE[mType];
                  m.atkTelegraph = 0.0;
                }
              } else if (m.atkState === 2) {
                m.atkTelegraph = 0.0;
                if (!m.atkHitFired && dP <= reach) {
                  const dotFwd = (dxP / dP) * Math.sin(m.yaw) + (dzP / dP) * Math.cos(m.yaw);
                  if (dotFwd >= 0.35) {
                    if (typeof window.damagePlayer === "function") {
                      window.damagePlayer(ATK_DMG[mType], m.x, m.z);
                    }
                    m.atkHitFired = 1;
                  }
                }
                m.atkTimer -= sdt;
                if (m.atkTimer <= 0) {
                  m.atkState = 3;
                  m.atkTimer = ATK_RECOVERY[mType];
                }
              } else {
                m.atkTelegraph = 0.0;
                m.atkTimer -= sdt;
                if (m.atkTimer <= 0) {
                  m.atkState = 0;
                  m.atkHitFired = 0;
                  m.atkCooldown = 1.15 + rng() * 1.45;
                }
              }
            } else {
              if (m.patrolWait > 0) {
                m.patrolWait -= sdt;
                if (m.patrolWait <= 0) {
                  const pa = rng() * TAU;
                  const pr = 1.4 + rng() * 2.8;
                  m.patrolTargetX = m.homeX + Math.cos(pa) * pr;
                  m.patrolTargetZ = m.homeZ + Math.sin(pa) * pr;
                }
              } else {
                const dxT = m.patrolTargetX - m.x;
                const dzT = m.patrolTargetZ - m.z;
                const dT = Math.hypot(dxT, dzT);
                if (dT > 0.25) {
                  m.x += (dxT / dT) * (m.speed * 0.56) * sdt;
                  m.z += (dzT / dT) * (m.speed * 0.56) * sdt;
                  desiredYaw = Math.atan2(dxT, dzT);
                  moveFactor = 0.68;
                } else {
                  m.patrolWait = 1.8 + rng() * 2.2;
                }
              }
            }
          }

          let yDiff = (desiredYaw - m.yaw + Math.PI) % TAU;
          if (yDiff < 0) yDiff += TAU;
          yDiff -= Math.PI;
          m.yaw += yDiff * yawRate;

          m.animSpeed = dampVal(m.animSpeed, m.staggerTimer > 0 ? 0.0 : moveFactor, sdt, 8.5);
          if (m.animSpeed > 0.04) {
            tagMask |= TAG_MOVING;
            m.walkPhase = (m.walkPhase + sdt * m.cadence * (0.55 + m.animSpeed * 0.55)) % TAU;
            m.animPhase = m.walkPhase;
          } else {
            m.animPhase = (m.animPhase + sdt * 1.4) % TAU;
          }
        }

        ck.posX[li] = m.x;
        ck.posZ[li] = m.z;
        ck.yaw[li] = m.yaw;
        ck.walkPhase[li] = m.walkPhase;
        ck.hp[li] = m.hp;
        ck.tags[li] = tagMask;
      }

      if (!holdFormation) {
        if (typeof ctx.collisionSolver.resolveArchetypeWorldCollisions === "function") {
          ctx.collisionSolver.resolveArchetypeWorldCollisions(archetypeWorld, playerPos, ctx.wallSys);
          for (let i = 0; i < activeCount; i++) {
            const m = monsters[i];
            if (m.dead) continue;
            m.x = m._chunk.posX[m._li];
            m.z = m._chunk.posZ[m._li];
          }
        } else {
          ctx.collisionSolver.solve(monsters, activeCount, playerPos, ctx.wallSys);
        }
      }

      entityBucketizer.begin();
      for (let i = 0; i < activeCount; i++) {
        const m = monsters[i];
        if (m.dead) continue;
        m.y = getTerrainHeight(m.x, m.z) + m.airH;
        const dxC = m.x - camX;
        const dyC = (m.y + 1.0 * m.sc) - camY;
        const dzC = m.z - camZ;
        const dC2 = dxC * dxC + dyC * dyC + dzC * dzC;
        _mDistSq[i] = dC2;
        if (!frustumCull || _mVis[i] === VIS_VISIBLE) {
          entityBucketizer.add(i, dC2);
        }
      }
      entityBucketizer.build();

      // 8B. Update Grass Pushers from horde entities
      pusherCount = ctx.grassPushers.updateFromEntities(monsters, activeCount, playerPos, camEye);

      // 8C. Reset 3D batcher & emit 3D/Octahedral/Diablo LOD instances + Anamorphic Eye Flares
      monsterBatcher.reset();
      count3D = 0;
      count2D = 0;
      flareCount = 0;
      octWriteCount[0] = 0;
      octWriteCount[1] = 0;
      octWriteCount[2] = 0;

      const maxNear3D = IS_MOBILE ? 24 : 48;
      const useOctahedral = impostorMode === "octahedral";
      const maxFlareDistSq = 30.0 * 30.0;
      const sortedIndices = entityBucketizer.getSortedIndices();
      const visibleCount = entityBucketizer.getCount();
      const crowdOcc = ctx.crowdOcclusion;
      for (let si = 0; si < visibleCount; si++) {
        const i = sortedIndices[si];
        const m = monsters[i];
        const ck = m._chunk;
        const li = m._li;
        const distSq = _mDistSq[i];
        const dP2 = _mDistP2[i];

        if (!lodInitialized) {
          m.is2D = distSq > LOD_UNBIND_DIST_SQ;
          m.lodBlend = m.is2D ? 1.0 : 0.0;
        }

        // Front-to-back 1D screen-space horizon crowd occlusion (hard-cull only grounded monsters outside 16m danger zone)
        if (crowdOcc) {
          const allowHardCull = (m.airH < 1.0) && (dP2 > 256.0);
          const occState = crowdOcc.testAndStamp(m.x, m.z, m.radius * 1.15, 1.9 * m.sc, allowHardCull);
          ck.tags[li] &= ~(TAG_CROWD_OCCLUDED | TAG_CROWD_SOFT_LOD);
          if (occState === CROWD_OCCLUDED) {
            ck.tags[li] |= TAG_CROWD_OCCLUDED;
            continue;
          } else if (occState === CROWD_SOFT_LOD) {
            ck.tags[li] |= TAG_CROWD_SOFT_LOD;
          }
        }

        // True 3D squared distance hysteresis (44m/52m desktop, 28m/36m mobile) & temporal IGN dither blend (dt * 6.2)
        m.is2D = evalLodHysteresis(m.is2D, distSq);
        m.lodBlend = stepLodBlend(m.lodBlend, m.is2D, dt);

        let lodAlpha3D = 1.0 - m.lodBlend;
        let lodAlpha2D = m.lodBlend;

        // Cap near 3D articulated monsters so monsterBatcher never overflows in 1,000-horde mode
        if (lodAlpha3D > 0.01 && count3D >= maxNear3D) {
          lodAlpha3D = 0.0;
          lodAlpha2D = 1.0;
          m.is2D = true;
          m.lodBlend = 1.0;
        }

        if (lodAlpha3D > 0.01) {
          ck.tags[li] |= TAG_BOUND_3D;
          // 1:1 Gaze / head lookYaw & eyeStreakTimer (locked during LOD crossfade or > 32m)
          let eyeBoost = m.isAggro ? 0.55 : 0.18;
          const lockHeadForLod = lodAlpha3D < 0.995 || distSq > 32.0 * 32.0;
          if (lockHeadForLod) {
            m.targetLookYaw = 0.0;
            m.lookYaw = lodAlpha3D < 0.995 ? 0.0 : dampVal(m.lookYaw, 0.0, dt, 14.0);
          } else {
            m.lookTimer -= dt;
            if (m.lookTimer <= 0) {
              if (m.isAggro) {
                m.targetLookYaw = (rng() - 0.5) * 0.42;
                m.lookTimer = 0.9 + rng() * 1.1;
                if (rng() < 0.65) m.eyeStreakTimer = 0.20;
              } else {
                const side = m.targetLookYaw > 0.1 ? -1 : m.targetLookYaw < -0.1 ? 1 : rng() < 0.5 ? 1 : -1;
                m.targetLookYaw = side * (0.48 + rng() * 0.34);
                m.lookTimer = 1.0 + rng() * 1.4;
                m.eyeStreakTimer = 0.22;
              }
            }
            m.lookYaw = dampVal(m.lookYaw, m.targetLookYaw, dt, 11.5);
          }
          if (m.eyeStreakTimer > 0) {
            m.eyeStreakTimer = Math.max(0.0, m.eyeStreakTimer - dt);
            const u = 1.0 - m.eyeStreakTimer / 0.26;
            eyeBoost = Math.max(eyeBoost, Math.sin(clamp(u, 0.0, 1.0) * Math.PI) * 1.25);
          }
          m.eyeBoost = eyeBoost;

          // 1:1 Articulated walk / chase / idle / stagger limb targets (lines 25402-25669)
          const spd = m.animSpeed;
          const idleMix = 1.0 - Math.min(1.0, spd * 1.35);
          const w = m.walkPhase;
          const sinW = Math.sin(w);
          const cosW = Math.cos(w);
          const bounce = 0.5 - 0.5 * Math.cos(2.0 * w);
          const isBoss = m.type === 2;
          const tIdle = elapsed * (m.type === 0 ? 3.2 : isBoss ? 1.9 : 2.2) + m.phase;

          let torY = (m.type === 1 ? 0.58 : 0.60) * m.sc;
          let torRx = 0, torRy = 0, torRz = 0;
          let hdRx = 0, hdRy = m.lookYaw, hdRz = 0;
          let aLRx = 0, aLRy = 0, aLRz = 0.12, eLRx = -0.25;
          let aRRx = 0, aRRy = 0, aRRz = -0.12, eRRx = -0.25;
          let lLRx = 0, kLRx = 0, lRRx = 0, kRRx = 0;

          if (m.staggerTimer > 0) {
            const stM = Math.min(1.0, m.staggerTimer / 0.18);
            torY -= 0.05 * stM;
            torRx = -0.32 * stM;
            hdRx = -0.36 * stM;
            aLRx = -0.42 * stM; aLRz =  0.72 * stM; eLRx = -0.65 * stM;
            aRRx = -0.38 * stM; aRRz = -0.72 * stM; eRRx = -0.65 * stM;
            kLRx = 0.35 * stM; kRRx = 0.35 * stM;
          } else if (m.type === 1) {
            // Zombie shambling walk/idle
            const limp = Math.max(0.0, sinW);
            const drag = Math.max(0.0, -sinW);
            torY += (-0.04 + Math.sin(tIdle) * 0.022) * idleMix + (limp * 0.065 - drag * 0.055) * spd;
            torRx = 0.24 + Math.sin(tIdle) * 0.06 * idleMix + (0.10 + bounce * 0.07) * spd;
            torRy = Math.sin(tIdle * 0.7) * 0.09 * idleMix - sinW * 0.18 * spd;
            torRz = Math.sin(tIdle * 0.85) * 0.09 * idleMix + (sinW * 0.19 + 0.06) * spd;
            hdRx = -0.12 + Math.sin(tIdle - 0.6) * 0.09 * idleMix - bounce * 0.08 * spd;
            hdRz = 0.18 + Math.cos(tIdle * 0.8) * 0.12 * idleMix - sinW * 0.16 * spd;
            aLRx = -1.28 + Math.sin(tIdle * 1.15) * 0.16 * idleMix + Math.sin(w + 0.5) * 0.24 * spd;
            aLRz = 0.14 + Math.cos(tIdle * 0.9) * 0.08 * idleMix;
            eLRx = -0.34 - Math.sin(tIdle * 1.3) * 0.14 * idleMix - 0.18 * spd;
            aRRx = -1.10 + Math.cos(tIdle * 0.95) * 0.18 * idleMix - Math.sin(w) * 0.22 * spd;
            aRRz = -0.16 - Math.sin(tIdle * 0.8) * 0.08 * idleMix;
            eRRx = -0.44 - Math.cos(tIdle * 1.1) * 0.16 * idleMix - 0.15 * spd;
            lLRx = (sinW * 0.46 - 0.08) * spd;
            kLRx = (Math.pow(Math.max(0.0001, 0.5 - 0.5 * cosW), 1.5) * 0.62 + 0.12) * spd + 0.10 * idleMix;
            lRRx = (-sinW * 0.26 + 0.14) * spd;
            kRRx = (Math.pow(Math.max(0.0001, 0.5 + 0.5 * cosW), 1.8) * 0.28 + 0.06) * spd + 0.06 * idleMix;
          } else if (isBoss) {
            // Death Knight heavy armored stride & flowing cape
            torY += Math.sin(tIdle) * 0.025 * idleMix + (bounce * 0.055 - 0.03) * spd;
            torRx = 0.06 + Math.sin(tIdle) * 0.03 * idleMix + (0.12 + bounce * 0.04) * spd;
            torRy = Math.sin(tIdle * 0.6) * 0.06 * idleMix - sinW * 0.16 * spd;
            torRz = -sinW * 0.06 * spd;
            hdRx = -0.04 - Math.sin(tIdle - 0.4) * 0.03 * idleMix;
            hdRz = sinW * 0.04 * spd;
            aLRx = Math.sin(tIdle) * 0.06 * idleMix - sinW * 0.36 * spd;
            aLRz = 0.22 + Math.sin(tIdle) * 0.04 * idleMix;
            eLRx = -0.32 - Math.max(0.0, -sinW) * 0.24 * spd;
            aRRx = -0.28 + Math.sin(tIdle - 0.5) * 0.06 * idleMix + sinW * 0.22 * spd;
            aRRz = -0.24;
            eRRx = -0.42 - Math.sin(tIdle) * 0.05 * idleMix;
            lLRx = sinW * 0.44 * spd;
            kLRx = Math.pow(Math.max(0.0001, 0.5 - 0.5 * cosW), 1.6) * 0.58 * spd + 0.06 * idleMix;
            lRRx = -sinW * 0.44 * spd;
            kRRx = Math.pow(Math.max(0.0001, 0.5 + 0.5 * cosW), 1.6) * 0.58 * spd + 0.06 * idleMix;
            const targetCape = 0.14 + Math.sin(tIdle * 1.4) * 0.06 * idleMix + (0.28 + bounce * 0.14) * spd;
            m.capeRx = dampVal(m.capeRx, targetCape, dt, 6.5);
            m.jawRx = dampVal(m.jawRx, 0.04 + Math.max(0.0, Math.sin(tIdle * 2.0)) * 0.08, dt, 12.0);
          } else {
            // Skeleton agile stride & chattering jaw
            torY += Math.sin(tIdle) * 0.022 * idleMix + (bounce * 0.075 - 0.02) * spd;
            torRx = 0.08 + Math.sin(tIdle) * 0.04 * idleMix + (0.14 + bounce * 0.05) * spd;
            torRy = -0.18 * idleMix - sinW * 0.22 * spd;
            torRz = Math.sin(tIdle * 1.1) * 0.03 * idleMix + sinW * 0.05 * spd;
            hdRx = -0.05 + Math.sin(tIdle * 1.8) * 0.05 * idleMix;
            hdRz = Math.sin(tIdle * 1.4) * 0.06 * idleMix;
            aLRx = (-0.28 + Math.sin(tIdle * 1.2) * 0.10) * idleMix - sinW * 0.55 * spd;
            aLRz = 0.20 + 0.06 * idleMix;
            eLRx = -0.68 * idleMix - (0.35 + Math.max(0.0, -sinW) * 0.42) * spd;
            aRRx = (-0.42 + Math.cos(tIdle * 1.1) * 0.08) * idleMix + (-0.24 + sinW * 0.34) * spd;
            aRRz = -0.18;
            eRRx = -0.62 * idleMix - (0.45 + Math.max(0.0, sinW) * 0.28) * spd;
            lLRx = sinW * 0.62 * spd - 0.10 * idleMix;
            kLRx = Math.pow(Math.max(0.0001, 0.5 - 0.5 * cosW), 1.5) * 0.78 * spd + 0.14 * idleMix;
            lRRx = -sinW * 0.62 * spd + 0.10 * idleMix;
            kRRx = Math.pow(Math.max(0.0001, 0.5 + 0.5 * cosW), 1.5) * 0.78 * spd + 0.14 * idleMix;
            const chatter = Math.max(0.0, Math.sin(elapsed * 14.0 + m.phase)) * (m.isAggro ? 0.22 : Math.sin(tIdle * 0.5) > 0.4 ? 0.16 : 0.02);
            m.jawRx = dampVal(m.jawRx, chatter, dt, 22.0);
          }

          if (m.atkState === 1) {
            const tl = m.atkTelegraph || 0.3;
            torRx -= 0.34 * tl;
            aRRx  -= 0.95 * tl;
            aLRx  -= 0.42 * tl;
          } else if (m.atkState === 2) {
            torRx += 0.38;
            aRRx  += 0.92;
            aLRx  += 0.32;
          } else if (m.atkState === 3) {
            torRx += 0.14;
            aRRx  += 0.24;
          }

          m.torY  = dampVal(m.torY,  torY,  dt, 13.0);
          m.torRx = dampVal(m.torRx, torRx, dt, 12.0);
          m.torRy = dampVal(m.torRy, torRy, dt, 12.0);
          m.torRz = dampVal(m.torRz, torRz, dt, 12.0);
          m.hdRx  = dampVal(m.hdRx,  hdRx,  dt, 13.0);
          m.hdRy  = dampVal(m.hdRy,  hdRy,  dt, 13.0);
          m.hdRz  = dampVal(m.hdRz,  hdRz,  dt, 13.0);
          m.aLRx  = dampVal(m.aLRx,  aLRx,  dt, 13.0);
          m.aLRy  = dampVal(m.aLRy,  aLRy,  dt, 13.0);
          m.aLRz  = dampVal(m.aLRz,  aLRz,  dt, 13.0);
          m.eLRx  = dampVal(m.eLRx,  eLRx,  dt, 13.0);
          m.aRRx  = dampVal(m.aRRx,  aRRx,  dt, 13.0);
          m.aRRy  = dampVal(m.aRRy,  aRRy,  dt, 13.0);
          m.aRRz  = dampVal(m.aRRz,  aRRz,  dt, 13.0);
          m.eRRx  = dampVal(m.eRRx,  eRRx,  dt, 13.0);
          m.lLRx  = dampVal(m.lLRx,  lLRx,  dt, 14.0);
          m.kLRx  = dampVal(m.kLRx,  kLRx,  dt, 14.0);
          m.lRRx  = dampVal(m.lRRx,  lRRx,  dt, 14.0);
          m.kRRx  = dampVal(m.kRRx,  kRRx,  dt, 14.0);

          if (typeof monsterBatcher.setShadowMask === "function") {
            const pDx = m.x - playerPos.x;
            const pDz = m.z - playerPos.z;
            const dP2 = pDx * pDx + pDz * pDz;
            const shR0 = (IS_MOBILE ? 10.0 : 13.0) * 1.42 + 2.5 * m.sc;
            const shR1 = (IS_MOBILE ? 28.0 : 42.0) * 1.42 + 2.5 * m.sc;
            monsterBatcher.setShadowMask((dP2 <= shR0 * shR0 ? 1 : 0) | (dP2 <= shR1 * shR1 ? 2 : 0));
          }
          pushMonster3D(m, lodAlpha3D);
          count3D++;
          if (!m.isDummy && lodAlpha3D > 0.02 && distSq < maxFlareDistSq) {
            pushEyeFlarePair(m, lodAlpha3D, elapsed, camX, camZ, Math.sqrt(distSq));
          }
        } else {
          ck.tags[li] &= ~TAG_BOUND_3D;
        }
        if (lodAlpha2D > 0.01) {
          if (useOctahedral) {
            const t = m.type;
            const slot = octWriteCount[t];
            if (slot < OCT_CAPS[t]) {
              octClouds[t].updateInstance(slot, m.x, m.y, m.z, 1.0, m.yaw, lodAlpha2D, m.animPhase);
              octWriteCount[t] = slot + 1;
              count2D++;
            }
          } else if (count2D < MAX_IMPOSTORS) {
            const o = count2D * 8;
            impostorInstData[o]     = m.x;
            impostorInstData[o + 1] = m.y;
            impostorInstData[o + 2] = m.z;
            impostorInstData[o + 3] = 2.05 * m.sc;
            impostorInstData[o + 4] = m.type;
            impostorInstData[o + 5] = lodAlpha2D;
            impostorInstData[o + 6] = m.type === 2 ? 0.96 : 0.88;
            impostorInstData[o + 7] = m.animPhase;
            count2D++;
          }
        }
      }
      if (useOctahedral) {
        for (let t = 0; t < 3; t++) {
          const cur = octWriteCount[t];
          const prev = octPrevCount[t];
          for (let k = cur; k < prev; k++) {
            octClouds[t].updateInstanceScale(k, 0.0);
          }
          octClouds[t].setActiveCount(cur);
          octClouds[t].flushInstances();
          octPrevCount[t] = cur;
        }
      }
      lodInitialized = true;

      // 8D. Update & emit 5 Ambient Sleeping Slimes around (34, -64) (1:1 reference)
      const sCamDx = camX - 34.0;
      const sCamDz = camZ + 62.0;
      const slimesActive = (sCamDx * sCamDx + sCamDz * sCamDz <= 55.0 * 55.0);
      for (let i = 0; i < slimes.length; i++) {
        const sl = slimes[i];
        if (typeof monsterBatcher.setShadowMask === "function") {
          const slDx = sl.x - playerPos.x;
          const slDz = sl.z - playerPos.z;
          const slD2 = slDx * slDx + slDz * slDz;
          const slR0 = (IS_MOBILE ? 10.0 : 13.0) * 1.42 + 2.5 * sl.s;
          const slR1 = (IS_MOBILE ? 28.0 : 42.0) * 1.42 + 2.5 * sl.s;
          monsterBatcher.setShadowMask((slD2 <= slR0 * slR0 ? 1 : 0) | (slD2 <= slR1 * slR1 ? 2 : 0));
        }
        let breath = sl.breath;
        let jiggle = 0.0;
        let twitch = 0.0;
        let extraBreath = 0.0;
        let extraJiggle = 0.0;
        const t = elapsed * sl.speed + sl.phase;

        if (slimesActive) {
          const rawSin = Math.sin(t * 1.45);
          breath = rawSin * 0.72 + Math.sin(t * 2.90 - 0.8) * 0.28;
          jiggle = Math.sin(t * 4.35 + 0.5) * (0.45 + 0.55 * Math.abs(Math.cos(t * 1.45)));
          sl.breath = breath;

          if (elapsed > sl.nextTwitch) {
            sl.twitchTimer += dt;
            if (sl.twitchTimer < 0.75) {
              twitch = Math.sin(sl.twitchTimer * 18.0) * Math.exp(-sl.twitchTimer * 4.2);
            } else {
              sl.twitchTimer = 0.0;
              sl.nextTwitch = elapsed + 8.5 + (sl.phase % 4.0) * 1.4;
            }
          }

          if (sl.hopCd > 0) sl.hopCd = Math.max(0, sl.hopCd - dt);
          const dxP = playerPos.x - sl.x;
          const dzP = playerPos.z - sl.z;
          if (dxP * dxP + dzP * dzP < 2.9 * 2.9 && sl.hopCd <= 0 && sl.hopTimer <= 0) {
            sl.hopTimer = 0.95;
            sl.hopCd = 4.2;
          }
          if (sl.hopTimer > 0) {
            sl.hopTimer = Math.max(0, sl.hopTimer - dt);
            const sp = 1.0 - sl.hopTimer / 0.95;
            const damp = Math.exp(-sp * 3.2);
            extraBreath = Math.sin(sp * 16.0) * damp * 0.95;
            extraJiggle = Math.sin(sp * 22.0 + 0.5) * damp * 1.15;
            sl.hopY = Math.max(0.0, Math.sin(Math.min(1.0, sp * 2.4) * Math.PI)) * 0.42 * sl.s;
          } else {
            sl.hopY = 0.0;
          }
        }

        // 1:1 Volume-preserving inhale/exhale squash & stretch (sY = 1 + breath * 0.145, sXZ = 1 - breath * 0.082)
        const totalBreath = breath + extraBreath;
        const totalJiggle = (jiggle + extraJiggle) * 0.036;
        const sx = (1.12 * (1.0 - totalBreath * 0.082) + totalJiggle) * sl.s;
        const sy = (0.86 * (1.0 + totalBreath * 0.145) + totalJiggle * 0.35) * sl.s;
        const sz = (1.12 * (1.0 - totalBreath * 0.082) - totalJiggle * 0.72) * sl.s;

        const baseY = sl.gy - 0.03 * sl.s + sl.hopY;
        setRootMat(_mRoot, sl.x, baseY, sl.z, sl.yaw + twitch * 0.05, 1.0);

        // 1) Inner glowing core sphere (lags slightly behind outer jelly breath)
        const coreLag = Math.sin(t * 1.45 - 0.55) * 0.065 * sl.s;
        setLocalPartMat(_mPart, twitch * 0.04 * sl.s, 0.40 * sl.s + coreLag, 0.02 * sl.s, 0, 0, 0, 0.48 * sl.s, 0.48 * sl.s, 0.48 * sl.s);
        mulMat4(_mOut, _mRoot, _mPart);
        monsterBatcher.pushSphere(_mOut, sl.coreRgb[0], sl.coreRgb[1], sl.coreRgb[2], 1.0, 0.35, 0.16, 0.0, 0.22);

        // 2) Arched closed sleeping eyes (3 curved arc segments per eye) + tiny relaxed 'w' mouth
        const eyeY = sy * 0.54;
        const eyeZ = sz * 0.48;
        const eyeSep = sx * 0.17;
        const segW = sx * 0.068;
        const segH = sy * 0.036;
        const segD = 0.032 * sl.s;
        for (let side = -1; side <= 1; side += 2) {
          const ex = side * eyeSep;
          setLocalPartMat(_mPart, ex, eyeY - sy * 0.012, eyeZ + 0.012 * sl.s, 0, 0, 0, segW, segH, segD);
          mulMat4(_mOut, _mRoot, _mPart);
          monsterBatcher.pushBox(_mOut, C_SLIME_EYE[0], C_SLIME_EYE[1], C_SLIME_EYE[2], 1.0, 0.0, 0.0, 0.0, 0.0);
          setLocalPartMat(_mPart, ex - segW * 0.78, eyeY + sy * 0.014, eyeZ, 0, 0, -0.52, segW * 0.92, segH * 0.92, segD);
          mulMat4(_mOut, _mRoot, _mPart);
          monsterBatcher.pushBox(_mOut, C_SLIME_EYE[0], C_SLIME_EYE[1], C_SLIME_EYE[2], 1.0, 0.0, 0.0, 0.0, 0.0);
          setLocalPartMat(_mPart, ex + segW * 0.78, eyeY + sy * 0.014, eyeZ, 0, 0,  0.52, segW * 0.92, segH * 0.92, segD);
          mulMat4(_mOut, _mRoot, _mPart);
          monsterBatcher.pushBox(_mOut, C_SLIME_EYE[0], C_SLIME_EYE[1], C_SLIME_EYE[2], 1.0, 0.0, 0.0, 0.0, 0.0);
        }
        // Tiny peaceful relaxed 'w' mouth
        const mouthY = sy * 0.40;
        const mouthZ = sz * 0.495;
        setLocalPartMat(_mPart, -sx * 0.028, mouthY, mouthZ, 0, 0,  0.34, sx * 0.044, sy * 0.024, segD);
        mulMat4(_mOut, _mRoot, _mPart);
        monsterBatcher.pushBox(_mOut, C_SLIME_EYE[0], C_SLIME_EYE[1], C_SLIME_EYE[2], 1.0, 0.0, 0.0, 0.0, 0.0);
        setLocalPartMat(_mPart,  sx * 0.028, mouthY, mouthZ, 0, 0, -0.34, sx * 0.044, sy * 0.024, segD);
        mulMat4(_mOut, _mRoot, _mPart);
        monsterBatcher.pushBox(_mOut, C_SLIME_EYE[0], C_SLIME_EYE[1], C_SLIME_EYE[2], 1.0, 0.0, 0.0, 0.0, 0.0);

        // 3) Translucent jelly outer shell
        setLocalPartMat(_mPart, 0, sy * 0.49, 0, 0, 0, 0, sx, sy, sz);
        mulMat4(_mOut, _mRoot, _mPart);
        monsterBatcher.pushTranslucentSphere(_mOut, sl.outerRgb[0], sl.outerRgb[1], sl.outerRgb[2], 0.66, 0.68, 0.08);

        // 4) Soft rosy cheek blush ovals below each sleeping eye
        const blushY = sy * 0.41;
        const blushZ = sz * 0.47;
        const blushSep = sx * 0.27;
        setLocalPartMat(_mPart, -blushSep, blushY, blushZ, 0, -0.28, 0, sx * 0.14, sy * 0.085, 0.045 * sl.s);
        mulMat4(_mOut, _mRoot, _mPart);
        monsterBatcher.pushTranslucentSphere(_mOut, C_SLIME_BLUSH[0], C_SLIME_BLUSH[1], C_SLIME_BLUSH[2], 0.56, 0.15, 0.12);

        setLocalPartMat(_mPart,  blushSep, blushY, blushZ, 0,  0.28, 0, sx * 0.14, sy * 0.085, 0.045 * sl.s);
        mulMat4(_mOut, _mRoot, _mPart);
        monsterBatcher.pushTranslucentSphere(_mOut, C_SLIME_BLUSH[0], C_SLIME_BLUSH[1], C_SLIME_BLUSH[2], 0.56, 0.15, 0.12);

        // 5) Optional animated translucent sleep bubble (slimes 0 and 4 only, matching reference)
        if (sl.hasBubble) {
          const bSize = Math.max(0.18, 0.55 + breath * 0.52) * sl.s;
          const bDiam = bSize * 0.486;
          const bx = 0.08 * sl.s;
          const by = (0.36 + breath * 0.05) * sl.s;
          const bz = sz * 0.49 + bDiam * 0.50;
          setLocalPartMat(_mPart, bx, by, bz, 0, 0, 0, bDiam, bDiam, bDiam);
          mulMat4(_mOut, _mRoot, _mPart);
          monsterBatcher.pushTranslucentSphere(_mOut, C_SLIME_BUBBLE[0], C_SLIME_BUBBLE[1], C_SLIME_BUBBLE[2], 0.52, 0.80, 0.22);
        }

        // 6) Rising Zzz wisps drifting lazily (< 45m from camera, 1:1 reference)
        const zDistSq = (sl.x - camX) * (sl.x - camX) + (sl.z - camZ) * (sl.z - camZ);
        if (slimesActive && zDistSq < 45.0 * 45.0) {
          for (let zi = 0; zi < 2; zi++) {
            const p = (elapsed * 0.24 + sl.phase * 0.17 + zi * 0.5) % 1.0;
            const zAlpha = Math.sin(p * Math.PI) * 0.78;
            if (zAlpha < 0.015) continue;
            const zx = sl.x + (0.28 + p * 0.85 + Math.sin(p * 6.0 + sl.phase) * 0.10) * sl.s;
            const zy = baseY + (1.08 + p * 1.25) * sl.s;
            const zz = sl.z + (0.15 + p * 0.28) * sl.s;
            const zScale = (0.16 + p * 0.14) * sl.s;
            const zYaw = Math.atan2(camX - zx, camZ - zz);
            setRootMat(_mRoot, zx, zy, zz, zYaw, 1.0);
            const barT = zScale * 0.24;
            const barD = zScale * 0.16;
            setLocalPartMat(_mPart, 0,  zScale * 0.42, 0, 0, 0, 0, zScale, barT, barD);
            mulMat4(_mOut, _mRoot, _mPart);
            monsterBatcher.pushTranslucentBox(_mOut, C_SLIME_ZZZ[0], C_SLIME_ZZZ[1], C_SLIME_ZZZ[2], zAlpha, 0.2, 0.65);
            setLocalPartMat(_mPart, 0, 0, 0, 0, 0, -0.78, zScale * 1.18, barT * 0.92, barD);
            mulMat4(_mOut, _mRoot, _mPart);
            monsterBatcher.pushTranslucentBox(_mOut, C_SLIME_ZZZ[0], C_SLIME_ZZZ[1], C_SLIME_ZZZ[2], zAlpha, 0.2, 0.65);
            setLocalPartMat(_mPart, 0, -zScale * 0.42, 0, 0, 0, 0, zScale, barT, barD);
            mulMat4(_mOut, _mRoot, _mPart);
            monsterBatcher.pushTranslucentBox(_mOut, C_SLIME_ZZZ[0], C_SLIME_ZZZ[1], C_SLIME_ZZZ[2], zAlpha, 0.2, 0.65);
          }
        }
      }

      // 8E. Emit grounded contact shadows for Impostor monsters (seamless handoff from 3D directional shadow) + 5 sleeping slimes
      shadowCount = 0;
      const maxImpShDistSq = 68.0 * 68.0;
      for (let i = 0; i < activeCount && shadowCount < MAX_SHADOWS - 5; i++) {
        const m = monsters[i];
        if (!m || m.lodBlend < 0.25) continue;
        const dx = m.x - camX;
        const dz = m.z - camZ;
        const d2 = dx * dx + dz * dz;
        if (d2 > maxImpShDistSq) continue;
        const gy = getTerrainHeight(m.x, m.z);
        const airH = m.y - gy;
        if (airH > 1.25) continue;
        const gate = (1.0 - clamp((airH - 0.25) / 1.0, 0.0, 1.0)) * m.lodBlend;
        if (gate <= 0.05) continue;
        const tD = clamp((Math.sqrt(d2) - 42.0) / 26.0, 0.0, 1.0);
        const distFade = 1.0 - tD * tD * (3.0 - 2.0 * tD);
        const radS = 1.65 * (m.radMul || 1.0) * (0.68 + 0.32 * gate);
        const so = shadowCount * 8;
        shadowInstData[so]     = m.x;
        shadowInstData[so + 1] = gy + 0.045;
        shadowInstData[so + 2] = m.z;
        shadowInstData[so + 3] = radS;
        shadowInstData[so + 4] = 0.82 * gate * distFade;
        shadowInstData[so + 5] = 1.0;
        shadowInstData[so + 6] = 0.0;
        shadowInstData[so + 7] = 0.0;
        shadowCount++;
      }

      for (let i = 0; i < slimes.length && shadowCount < MAX_SHADOWS; i++) {
        const sl = slimes[i];
        const radS = 2.5 * (1.0 - sl.breath * 0.08) * sl.s;
        const hopGate = 1.0 - clamp(sl.hopY / Math.max(0.001, 0.65 * sl.s), 0.0, 0.65);
        const so = shadowCount * 8;
        shadowInstData[so]     = sl.x;
        shadowInstData[so + 1] = sl.gy + 0.045;
        shadowInstData[so + 2] = sl.z;
        shadowInstData[so + 3] = radS;
        shadowInstData[so + 4] = 0.88 * hopGate;
        shadowInstData[so + 5] = 1.0;
        shadowInstData[so + 6] = 0.0;
        shadowInstData[so + 7] = 0.0;
        shadowCount++;
      }

      // 8F. Upload GPU instance buffers
      monsterBatcher.upload();
      if (impostorMode === "diablo" && count2D > 0) {
        device.queue.writeBuffer(impostorInstVBO, 0, impostorInstData, 0, count2D * 8);
      }
      if (shadowCount > 0) {
        device.queue.writeBuffer(shadowInstVBO, 0, shadowInstData, 0, shadowCount * 8);
      }
      if (flareCount > 0 && eyeFlarePipe) {
        device.queue.writeBuffer(eyeFlareInstVBO, 0, eyeFlareInstData, 0, flareCount * 8);
      }
    });

    // ---- 8G. GPU-DRIVEN COMPUTE CULLING PASS FOR OCTAHEDRAL IMPOSTOR CLOUDS ----
    if (typeof engine.registerComputePass === "function") {
      engine.registerComputePass((enc, ctx) => {
        if (impostorMode !== "octahedral") return;
        const frustumCull = ctx.optimizer.getPreset().frustumCull;
        for (let t = 0; t < 3; t++) {
          octClouds[t].dispatchCull(enc, frustumCull);
        }
      });
    }

    // ---- 9. EARLY-Z RENDER PASS REGISTRATION ----
    if (typeof engine.registerShadowPass === "function" && typeof monsterBatcher.drawShadow === "function") {
      engine.registerShadowPass((shadowPass, ctx) => {
        const scIdx = ctx && ctx.shadowCascade ? ctx.shadowCascade.index : undefined;
        monsterBatcher.drawShadow(shadowPass, scIdx);
      });
    }
    engine.registerRenderPass("monsters:opaque3D", engine.EARLY_Z_LAYERS.NEAR_OPAQUE_3D_MID, (rPass) => {
      monsterBatcher.drawOpaque(rPass);
    });

    engine.registerRenderPass("monsters:impostors2D", engine.EARLY_Z_LAYERS.ALPHA_TEST_IMPOSTORS, (rPass) => {
      if (impostorMode === "octahedral") {
        octClouds[0].draw(rPass);
        octClouds[1].draw(rPass);
        octClouds[2].draw(rPass);
        return;
      }
      if (count2D <= 0) return;
      rPass.setPipeline(impostorPipe);
      rPass.setBindGroup(1, impostorBG);
      rPass.setVertexBuffer(0, impostorQuadVBO);
      rPass.setVertexBuffer(1, impostorInstVBO);
      rPass.draw(6, count2D);
    });

    engine.registerRenderPass("monsters:contactShadows", engine.EARLY_Z_LAYERS.SHADOW_CATCHER, (rPass) => {
      if (shadowCount <= 0) return;
      rPass.setPipeline(shadowPipe);
      rPass.setVertexBuffer(0, shadowQuadVBO);
      rPass.setVertexBuffer(1, shadowInstVBO);
      rPass.draw(6, shadowCount);
    });

    engine.registerRenderPass("slimes:translucent", engine.EARLY_Z_LAYERS.TRANSPARENT_VFX, (rPass) => {
      monsterBatcher.drawTranslucent(rPass);
    });

    engine.registerRenderPass("monsters:eyeFlares", engine.EARLY_Z_LAYERS.TRANSPARENT_VFX, (rPass) => {
      if (!eyeFlarePipe || flareCount <= 0) return;
      rPass.setPipeline(eyeFlarePipe);
      rPass.setVertexBuffer(0, eyeFlareQuadVBO);
      rPass.setVertexBuffer(1, eyeFlareInstVBO);
      rPass.draw(6, flareCount);
    });

    function setFormationHold(v) {
      window.__HORDE_FORMATION_HOLD = !!v;
      return window.__HORDE_FORMATION_HOLD;
    }

    function getFormationHold() {
      return !!window.__HORDE_FORMATION_HOLD;
    }

    function setImpostorMode(mode) {
      const next = (typeof mode === "string" && mode.toLowerCase() === "diablo") ? "diablo" : "octahedral";
      if (next !== impostorMode) {
        impostorMode = next;
        if (impostorMode === "diablo") {
          for (let t = 0; t < 3; t++) {
            for (let k = 0; k < octPrevCount[t]; k++) {
              octClouds[t].updateInstanceScale(k, 0.0);
            }
            octClouds[t].flushInstances();
            octClouds[t].setActiveCount(0);
            octPrevCount[t] = 0;
          }
        }
      }
      return impostorMode;
    }

    function getImpostorMode() {
      return impostorMode;
    }

    function setHordeMode(count) {
      const n = Number(count);
      const target = n <= 0 ? 0 : (n >= 500 ? MAX_MONSTERS : 100);
      if (target === activeCount) return activeCount;
      activeCount = target;
      if (activeCount === 0) {
        for (let i = 0; i < MAX_MONSTERS; i++) {
          const m = monsters[i];
          const ck = m._chunk;
          const li = m._li;
          m.dead = true;
          m.hp = 0;
          m.respawnTimer = 1e9;
          m.isAggro = false;
          _mVis[i] = VIS_HIDDEN;
          m.visClass = VIS_HIDDEN;
          ck.hp[li] = 0;
          ck.visClass[li] = VIS_HIDDEN;
          ck.tags[li] = TAG_DEAD;
        }
        return activeCount;
      }
      if (activeCount === MAX_MONSTERS) {
        for (let i = 0; i < MAX_MONSTERS; i++) {
          const m = monsters[i];
          const ck = m._chunk;
          const li = m._li;
          m.x = m.homeX;
          m.z = m.homeZ;
          m.airH = 0.0;
          m.airVy = 0.0;
          m.y = getTerrainHeight(m.x, m.z);
          m.yaw = m.isDummy ? Math.atan2(playerPos.x - m.x, playerPos.z - m.z) : Math.atan2(-m.x, -m.z);
          m.hp = m.maxHp;
          m.dead = false;
          m.hitFlash = 0.0;
          m.staggerTimer = 0.0;
          m.hitSquash = 0.0;
          m.knockVx = 0.0;
          m.knockVz = 0.0;
          m.respawnTimer = 0.0;
          m.isAggro = false;
          m.is2D = m.isDummy ? false : true;
          m.lodBlend = 1.0;
          ck.posX[li] = m.x;
          ck.posZ[li] = m.z;
          ck.yaw[li] = m.yaw;
          ck.hp[li] = m.hp;
          ck.tags[li] = TAG_ACTIVE;
          ck.visClass[li] = VIS_VISIBLE;
        }
        lodInitialized = false;
      } else {
        for (let i = 0; i < 100; i++) {
          const m = monsters[i];
          const ck = m._chunk;
          const li = m._li;
          m.x = m.homeX;
          m.z = m.homeZ;
          m.airH = 0.0;
          m.airVy = 0.0;
          m.y = getTerrainHeight(m.x, m.z);
          m.yaw = Math.atan2(-m.x, -m.z);
          m.hp = m.maxHp;
          m.dead = false;
          m.hitFlash = 0.0;
          m.staggerTimer = 0.0;
          m.hitSquash = 0.0;
          m.knockVx = 0.0;
          m.knockVz = 0.0;
          m.respawnTimer = 0.0;
          m.isAggro = false;
          ck.posX[li] = m.x;
          ck.posZ[li] = m.z;
          ck.yaw[li] = m.yaw;
          ck.hp[li] = m.hp;
          ck.tags[li] = TAG_ACTIVE;
          ck.visClass[li] = VIS_VISIBLE;
        }
        lodInitialized = false;
        for (let i = 100; i < MAX_MONSTERS; i++) {
          const m = monsters[i];
          const ck = m._chunk;
          const li = m._li;
          m.dead = true;
          m.hp = 0;
          m.respawnTimer = 1e9;
          m.isAggro = false;
          _mVis[i] = VIS_HIDDEN;
          m.visClass = VIS_HIDDEN;
          ck.hp[li] = 0;
          ck.visClass[li] = VIS_HIDDEN;
          ck.tags[li] = TAG_DEAD;
        }
      }
      return activeCount;
    }

    function getHordeMode() {
      return activeCount;
    }

    const TRAINING_DUMMIES = [];
    function initTrainingDummies() {
      TRAINING_DUMMIES.length = 0;
      const sx = (typeof playerPos !== "undefined" && playerPos) ? playerPos.x : 0.0;
      const sz = (typeof playerPos !== "undefined" && playerPos) ? playerPos.z : 0.0;
      const layout = [
        { dx:  0.00, dz: 2.85, label: "Center" },
        { dx: -2.35, dz: 3.15, label: "Left" },
        { dx:  2.35, dz: 3.15, label: "Right" },
      ];
      for (let i = 0; i < layout.length && i < monsters.length; i++) {
        const m = monsters[i];
        const cfg = layout[i];
        m.isDummy = true;
        m.dummyLabel = cfg.label;
        m.type = 0;
        m.sc = 1.05;
        m.radius = 0.62;
        m.homeX = sx + cfg.dx;
        m.homeZ = sz + cfg.dz;
        m.x = m.homeX;
        m.z = m.homeZ;
        m.y = getTerrainHeight(m.x, m.z);
        m.yaw = Math.atan2(sx - m.x, sz - m.z);
        m.maxHp = 999999;
        m.hp = 999999;
        m.dead = false;
        m.isAggro = false;
        m.hitFlash = 0.0;
        m.staggerTimer = 0.0;
        m.hitSquash = 0.0;
        m.knockVx = 0.0;
        m.knockVz = 0.0;
        m.airH = 0.0;
        m.airVy = 0.0;
        m.dummyTotalDmg = 0;
        m.dummyLastDmg = 0;
        m.dummyHitCount = 0;
        if (m._chunk) {
          const ck = m._chunk;
          const li = m._li;
          ck.posX[li] = m.x;
          ck.posZ[li] = m.z;
          ck.yaw[li] = m.yaw;
          ck.hp[li] = m.hp;
          ck.tags[li] = TAG_ACTIVE;
          ck.visClass[li] = VIS_VISIBLE;
        }
        TRAINING_DUMMIES.push(m);
      }
      if (activeCount < layout.length) activeCount = layout.length;
      window.TRAINING_DUMMIES = TRAINING_DUMMIES;
      return TRAINING_DUMMIES;
    }
    initTrainingDummies();

    window.setImpostorMode = setImpostorMode;
    window.getImpostorMode = getImpostorMode;
    window.setHordeMode = setHordeMode;
    window.getHordeMode = getHordeMode;
    window.initTrainingDummies = initTrainingDummies;
window.__TORAM_GET_MONSTERS__ = () => monsters;

    return {
      getCounts: () => ({
        total: activeCount,
        count3D,
        count2D,
        flares: flareCount,
        slimes: slimes.length,
        shadows: shadowCount,
        pushers: pusherCount,
        impostorMode,
        hordeMode: activeCount,
      }),
      setFormationHold,
      getFormationHold,
      setImpostorMode,
      getImpostorMode,
      setHordeMode,
      getHordeMode,
      getMonsters: () => monsters,
      initTrainingDummies,
      getTrainingDummies: () => TRAINING_DUMMIES,
      getArchetypeWorld: () => archetypeWorld,
      getOptStats: () => ({
        scheduler: adaptiveScheduler.getStats(),
        tags: archetypeWorld.getTagSummary(),
        crowd: engine.crowdOcclusion ? engine.crowdOcclusion.getStats() : null,
      }),
    };
  }


