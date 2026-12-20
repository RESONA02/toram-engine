  // ================= engine/06_octahedral_impostor.js =================
  // ================= ENGINE: HEMI-OCTAHEDRAL IMPOSTOR, HYBRID LOD & OPTENGINE =================

  // 1:1 Hemi-Octahedron Projection Math (Y-up, octahedral-baker.js L28-64)
  function hemiOctahedronToDir(u, v, out) {
    const dst = out || new Float32Array(3);
    const ox = u * 2.0 - 1.0;
    const oy = v * 2.0 - 1.0;
    const x = (ox + oy) * 0.5;
    const z = (ox - oy) * 0.5;
    const y = Math.max(0.0, 1.0 - Math.abs(x) - Math.abs(z));
    const lenSq = x * x + y * y + z * z;
    if (lenSq < 1e-12) {
      dst[0] = 0.0; dst[1] = 1.0; dst[2] = 0.0;
      return dst;
    }
    const invLen = 1.0 / Math.sqrt(lenSq);
    dst[0] = x * invLen;
    dst[1] = y * invLen;
    dst[2] = z * invLen;
    return dst;
  }

  function dirToHemiOctahedron(dir, out) {
    const dst = out || new Float32Array(2);
    const isArr = Array.isArray(dir) || ArrayBuffer.isView(dir);
    const dx = isArr ? (dir[0] || 0.0) : (dir.x || 0.0);
    const rawY = isArr ? (dir[1] || 0.0) : (dir.y || 0.0);
    const dz = isArr ? (dir[2] || 0.0) : (dir.z || 0.0);
    const dy = Math.max(0.0, rawY);
    const sum = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
    if (sum < 1e-8) {
      dst[0] = 0.5; dst[1] = 0.5;
      return dst;
    }
    const nx = dx / sum;
    const nz = dz / sum;
    dst[0] = (nx + nz) * 0.5 + 0.5;
    dst[1] = (nx - nz) * 0.5 + 0.5;
    return dst;
  }

  // Internal helper: compute 4x4 inverse-transpose normal matrix from column-major mat4
  function _octComputeNormalMat4(out16, modelMat16) {
    const m = modelMat16;
    const inv = new Float32Array(16);
    mat4Invert(inv, m);
    // Transpose upper 3x3 of inverse into out16 (column-major)
    out16[0] = inv[0];  out16[1] = inv[4];  out16[2] = inv[8];   out16[3] = 0.0;
    out16[4] = inv[1];  out16[5] = inv[5];  out16[6] = inv[9];   out16[7] = 0.0;
    out16[8] = inv[2];  out16[9] = inv[6];  out16[10] = inv[10]; out16[11] = 0.0;
    out16[12] = 0.0;    out16[13] = 0.0;    out16[14] = 0.0;     out16[15] = 1.0;
    return out16;
  }

  // Internal helper: WebGPU [0, 1] orthographic matrix fallback if mat4Ortho is not yet loaded
  function _octOrthoMatrix(out, left, right, bottom, top, near, far) {
    if (typeof mat4Ortho === "function") {
      return mat4Ortho(out, left, right, bottom, top, near, far);
    }
    const lr = 1.0 / (left - right);
    const bt = 1.0 / (bottom - top);
    const nf = 1.0 / (near - far);
    out.fill(0);
    out[0] = -2.0 * lr;
    out[5] = -2.0 * bt;
    out[10] = nf;
    out[12] = (left + right) * lr;
    out[13] = (top + bottom) * bt;
    out[14] = near * nf;
    out[15] = 1.0;
    return out;
  }

  // Internal helper: normalize color input (hex string, integer hex, [r,g,b], or {r,g,b})
  function _octToRgb3(val, fallback) {
    if (val === undefined || val === null) return fallback;
    if (typeof val === "string") return hexToRgb3(val);
    if (typeof val === "number") {
      return [((val >> 16) & 255) / 255, ((val >> 8) & 255) / 255, (val & 255) / 255];
    }
    if (Array.isArray(val) || ArrayBuffer.isView(val)) {
      return [Number(val[0]) || 0, Number(val[1]) || 0, Number(val[2]) || 0];
    }
    if (typeof val === "object" && typeof val.r === "number") {
      return [val.r, val.g, val.b];
    }
    return fallback;
  }

  // ================= 1. TIGHT 8-SIDED CONVEX BILLBOARD GEOMETRY =================
  function createOctahedralBillboardGeometryData(sides) {
    const n = Math.max(3, Math.floor(Number(sides) || 8));
    const circumradius = 1.0 / Math.cos(Math.PI / n);
    const angleOffset = Math.PI / n;

    const corners = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const theta = (i * TAU) / n + angleOffset;
      corners[i * 2]     = Math.cos(theta) * circumradius;
      corners[i * 2 + 1] = Math.sin(theta) * circumradius;
    }

    const triCount = n - 2;
    const indexCount = triCount * 3;
    const paddedIndexCount = (indexCount + 1) & ~1;
    const indices = new Uint16Array(paddedIndexCount);
    for (let i = 0; i < triCount; i++) {
      const t = i * 3;
      indices[t]     = 0;
      indices[t + 1] = i + 1;
      indices[t + 2] = i + 2;
    }

    return {
      sides: n,
      vertexCount: n,
      corners,
      indices,
      indexCount,
      circumradius,
    };
  }

  // ================= 2. WEBGPU MRT HEMI-OCTAHEDRAL G-BUFFER BAKER =================
  function createOctahedralBaker(gpu) {
    const device = gpu.device;
    const BAKE_UBO_STRIDE = 512; // 304B BakeUniforms aligned up to 256B minUniformBufferOffsetAlignment

    // Explicit @group(0) layout for MRT bake pass (bindings 0, 1, 2)
    const bakeBGL = device.createBindGroupLayout({
      label: "OctahedralBakeBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform", hasDynamicOffset: true, minBindingSize: 304 },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: "filtering" },
        },
      ],
    });
    const bakePipelineLayout = device.createPipelineLayout({
      label: "OctahedralBakePipelineLayout",
      bindGroupLayouts: [bakeBGL],
    });

    // Explicit @group(0) layout for 3x3 ping-pong edge smooth pass (bindings 3, 4, 5)
    const edgeSmoothBGL = device.createBindGroupLayout({
      label: "OctahedralEdgeSmoothBGL",
      entries: [
        {
          binding: 3,
          visibility: GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform", minBindingSize: 16 },
        },
        {
          binding: 4,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float" },
        },
        {
          binding: 5,
          visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: "filtering" },
        },
      ],
    });
    const edgeSmoothPipelineLayout = device.createPipelineLayout({
      label: "OctahedralEdgeSmoothPipelineLayout",
      bindGroupLayouts: [edgeSmoothBGL],
    });

    // 1x1 white fallback texture for untextured parts
    const whiteTex = device.createTexture({
      label: "OctBakeWhite1x1",
      size: [1, 1, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture: whiteTex },
      new Uint8Array([255, 255, 255, 255]),
      { bytesPerRow: 4, rowsPerImage: 1 },
      [1, 1, 1]
    );
    const whiteView = whiteTex.createView();

    const bakeSamp = device.createSampler({
      label: "OctBakeLinearClamp",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
    });

    let bakePipeline = null;
    let edgeSmoothPipeline = null;

    function ensurePipelines() {
      if (bakePipeline && edgeSmoothPipeline) return;
      const wgslCode = (typeof WGSL !== "undefined" && WGSL.octahedralBake) ? WGSL.octahedralBake : "";
      if (!wgslCode) {
        throw new Error("[createOctahedralBaker] WGSL.octahedralBake shader is not registered.");
      }
      const mod = device.createShaderModule({ label: "OctahedralBakeWGSL", code: wgslCode });

      bakePipeline = device.createRenderPipeline({
        label: "OctahedralBakeMRTPipeline",
        layout: bakePipelineLayout,
        vertex: {
          module: mod,
          entryPoint: "vsBake",
          buffers: [
            {
              arrayStride: 32, // pos(12) + normal(12) + uv(8)
              attributes: [
                { shaderLocation: 0, offset: 0,  format: "float32x3" },
                { shaderLocation: 1, offset: 12, format: "float32x3" },
                { shaderLocation: 2, offset: 24, format: "float32x2" },
              ],
            },
          ],
        },
        fragment: {
          module: mod,
          entryPoint: "fsBakeMRT",
          targets: [
            { format: "rgba8unorm" },
            { format: "rgba8unorm" },
          ],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: {
          format: "depth24plus",
          depthWriteEnabled: true,
          depthCompare: "less",
        },
      });

      edgeSmoothPipeline = device.createRenderPipeline({
        label: "OctahedralEdgeSmoothPipeline",
        layout: edgeSmoothPipelineLayout,
        vertex: { module: mod, entryPoint: "vsQuad" },
        fragment: {
          module: mod,
          entryPoint: "fsEdgeSmooth",
          targets: [{ format: "rgba8unorm" }],
        },
        primitive: { topology: "triangle-list", cullMode: "none" },
      });
    }

    function _computePartsBounds(parts) {
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      let anyVert = false;

      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (!part || part.isOutline || !part.positions) continue;
        const pos = part.positions;
        const m = part.modelMat;
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i], ly = pos[i + 1], lz = pos[i + 2];
          let wx = lx, wy = ly, wz = lz;
          if (m) {
            wx = m[0] * lx + m[4] * ly + m[8]  * lz + m[12];
            wy = m[1] * lx + m[5] * ly + m[9]  * lz + m[13];
            wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
          }
          if (wx < minX) minX = wx;
          if (wy < minY) minY = wy;
          if (wz < minZ) minZ = wz;
          if (wx > maxX) maxX = wx;
          if (wy > maxY) maxY = wy;
          if (wz > maxZ) maxZ = wz;
          anyVert = true;
        }
      }

      if (!anyVert) {
        return {
          center: [0, 0, 0],
          size: [1, 1, 1],
          radius: 0.5,
        };
      }

      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const sx = maxX - minX;
      const sy = maxY - minY;
      const sz = maxZ - minZ;

      let maxR2 = 0.0;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (!part || part.isOutline || !part.positions) continue;
        const pos = part.positions;
        const m = part.modelMat;
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i], ly = pos[i + 1], lz = pos[i + 2];
          let wx = lx, wy = ly, wz = lz;
          if (m) {
            wx = m[0] * lx + m[4] * ly + m[8]  * lz + m[12];
            wy = m[1] * lx + m[5] * ly + m[9]  * lz + m[13];
            wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
          }
          const dx = wx - cx, dy = wy - cy, dz = wz - cz;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > maxR2) maxR2 = d2;
        }
      }

      let radius = maxR2 > 0 ? Math.sqrt(maxR2) : Math.hypot(sx, sy, sz) * 0.5;
      if (!(radius > 0) || !Number.isFinite(radius)) radius = 0.5;
      radius = Math.max(radius, 0.001);

      return {
        center: [cx, cy, cz],
        size: [sx, sy, sz],
        radius,
      };
    }

    function _uploadPartBuffers(part, tempBufs) {
      if (part.vertexBuffer && part.indexBuffer && part.indexCount > 0) {
        return {
          vbuf: part.vertexBuffer,
          ibuf: part.indexBuffer,
          indexCount: part.indexCount,
          indexFormat: part.indexFormat || "uint16",
        };
      }
      const pos = part.positions;
      const norm = part.normals;
      const uv = part.uvs;
      const vCount = Math.floor(pos.length / 3);
      const interleaved = new Float32Array(vCount * 8);
      for (let i = 0; i < vCount; i++) {
        const i3 = i * 3, i2 = i * 2, o = i * 8;
        interleaved[o]     = pos[i3];
        interleaved[o + 1] = pos[i3 + 1];
        interleaved[o + 2] = pos[i3 + 2];
        interleaved[o + 3] = norm ? norm[i3]     : 0.0;
        interleaved[o + 4] = norm ? norm[i3 + 1] : 1.0;
        interleaved[o + 5] = norm ? norm[i3 + 2] : 0.0;
        interleaved[o + 6] = uv   ? uv[i2]       : 0.0;
        interleaved[o + 7] = uv   ? uv[i2 + 1]   : 0.0;
      }

      const vbuf = device.createBuffer({
        label: "OctBakePartVB",
        size: Math.max(32, interleaved.byteLength),
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(vbuf, 0, interleaved);
      tempBufs.push(vbuf);

      let rawIndices = part.indices;
      if (!rawIndices) {
        rawIndices = vCount > 65535 ? new Uint32Array(vCount) : new Uint16Array(vCount);
        for (let i = 0; i < vCount; i++) rawIndices[i] = i;
      }
      const indexCount = rawIndices.length;
      const isU32 = rawIndices instanceof Uint32Array || vCount > 65535;
      let ibData;
      if (isU32) {
        ibData = rawIndices instanceof Uint32Array ? rawIndices : Uint32Array.from(rawIndices);
      } else {
        const paddedLen = (indexCount + 1) & ~1;
        ibData = new Uint16Array(paddedLen);
        ibData.set(rawIndices);
      }
      const ibuf = device.createBuffer({
        label: "OctBakePartIB",
        size: Math.max(4, ibData.byteLength),
        usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(ibuf, 0, ibData);
      tempBufs.push(ibuf);

      return {
        vbuf,
        ibuf,
        indexCount,
        indexFormat: isU32 ? "uint32" : "uint16",
      };
    }

    function bake(parts, opts) {
      ensurePipelines();
      const options = opts || {};
      const gridSize = Math.max(1, Math.floor(options.gridSize || 8));
      const atlasSize = Math.max(16, Math.floor(options.atlasSize || 512));
      const cellPadPx = typeof options.cellPadPx === "number" ? Math.max(0, Math.floor(options.cellPadPx)) : 2;
      const edgeSmooth = options.edgeSmooth !== undefined ? Boolean(options.edgeSmooth) : true;

      const partList = (Array.isArray(parts) ? parts : []).filter((p) => p && !p.isOutline);
      const bounds = options.bounds || _computePartsBounds(partList);
      const center = bounds.center;
      const size = bounds.size;
      const radius = bounds.radius;

      const camDist = radius * 2.5;
      const near = Math.max(0.0001, camDist - radius * 1.15);
      const far = camDist + radius * 1.15;

      const albedoTex = device.createTexture({
        label: "OctAtlasAlbedo",
        size: [atlasSize, atlasSize, 1],
        format: "rgba8unorm",
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      });
      const normalDepthTex = device.createTexture({
        label: "OctAtlasNormalDepth",
        size: [atlasSize, atlasSize, 1],
        format: "rgba8unorm",
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      });
      const depthTex = device.createTexture({
        label: "OctBakeDepth",
        size: [atlasSize, atlasSize, 1],
        format: "depth24plus",
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });

      const albedoView = albedoTex.createView();
      const normalDepthView = normalDepthTex.createView();
      const depthView = depthTex.createView();

      const tempBufs = [];
      const tempTexs = [depthTex];

      // Prepare per-part GPU geometry & inverse-transpose normal matrices
      const identMat = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      const gpuParts = [];
      for (let p = 0; p < partList.length; p++) {
        const part = partList[p];
        const geo = _uploadPartBuffers(part, tempBufs);
        const modelMat = part.modelMat ? Float32Array.from(part.modelMat) : identMat;
        const normalMat = _octComputeNormalMat4(new Float32Array(16), modelMat);
        const baseRgb = _octToRgb3(part.baseColor !== undefined ? part.baseColor : part.color, [1, 1, 1]);
        const opacity = typeof part.opacity === "number" ? part.opacity : 1.0;
        const emRgb = _octToRgb3(part.emissive, [0, 0, 0]);
        const emInt = typeof part.emissiveIntensity === "number" ? part.emissiveIntensity : 0.0;
        const alphaTest = typeof part.alphaTest === "number" ? part.alphaTest : 0.0;
        const texView = part.textureView || (part.texture ? part.texture.createView() : null);
        gpuParts.push({
          vbuf: geo.vbuf,
          ibuf: geo.ibuf,
          indexCount: geo.indexCount,
          indexFormat: geo.indexFormat,
          modelMat,
          normalMat,
          baseRgb,
          opacity,
          emRgb,
          emInt,
          alphaTest,
          useTex: texView ? 1.0 : 0.0,
          texView: texView || whiteView,
        });
      }

      // Precompute all gridSize * gridSize (e.g., 64 for 8x8, 144 for 12x12) cell viewports and directions
      const cells = [];
      for (let iy = 0; iy < gridSize; iy++) {
        const v = gridSize > 1 ? iy / (gridSize - 1) : 0.5;
        const y0 = Math.floor((iy * atlasSize) / gridSize);
        const y1 = Math.floor(((iy + 1) * atlasSize) / gridSize);
        const cellH = y1 - y0;
        const padY = Math.min(cellPadPx, Math.floor((cellH - 1) * 0.5));
        const vpY = y0 + padY;
        const vpH = Math.max(1, cellH - padY * 2);

        for (let ix = 0; ix < gridSize; ix++) {
          const u = gridSize > 1 ? ix / (gridSize - 1) : 0.5;
          const x0 = Math.floor((ix * atlasSize) / gridSize);
          const x1 = Math.floor(((ix + 1) * atlasSize) / gridSize);
          const cellW = x1 - x0;
          const padX = Math.min(cellPadPx, Math.floor((cellW - 1) * 0.5));
          const vpX = x0 + padX;
          const vpW = Math.max(1, cellW - padX * 2);
          const dir = hemiOctahedronToDir(u, v, new Float32Array(3));
          cells.push({ dir, vpX, vpY, vpW, vpH });
        }
      }

      // Pack dynamic UBO for all gridSize * gridSize cells * parts in a single upload (grows dynamically for 12x12 = 144+ cells)
      const minCellSlots = Math.max(64, gridSize * gridSize);
      const totalSlots = Math.max(minCellSlots, cells.length * Math.max(1, gpuParts.length));
      const uboBytes = totalSlots * BAKE_UBO_STRIDE;
      const uboData = new Float32Array(uboBytes / 4);
      const ubo = device.createBuffer({
        label: "OctBakeDynamicUBO",
        size: uboBytes,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      tempBufs.push(ubo);

      const orthoProj = _octOrthoMatrix(new Float32Array(16), -radius, radius, -radius, radius, near, far);
      const viewMat = new Float32Array(16);
      const viewProj = new Float32Array(16);
      const eye = [0, 0, 0];
      const upY = [0, 1, 0];
      const upZ = [0, 0, 1];

      const strideFloats = BAKE_UBO_STRIDE / 4;
      let slot = 0;
      for (let c = 0; c < cells.length; c++) {
        const dir = cells[c].dir;
        eye[0] = center[0] + dir[0] * camDist;
        eye[1] = center[1] + dir[1] * camDist;
        eye[2] = center[2] + dir[2] * camDist;
        mat4LookAt(viewMat, eye, center, Math.abs(dir[1]) > 0.999 ? upZ : upY);
        mat4Mul(viewProj, orthoProj, viewMat);

        for (let p = 0; p < gpuParts.length; p++) {
          const gp = gpuParts[p];
          const base = slot * strideFloats;
          uboData.set(viewProj, base);
          uboData.set(viewMat, base + 16);
          uboData.set(gp.modelMat, base + 32);
          uboData.set(gp.normalMat, base + 48);
          uboData[base + 64] = near;
          uboData[base + 65] = far;
          uboData[base + 66] = gp.alphaTest;
          uboData[base + 67] = gp.useTex;
          uboData[base + 68] = gp.baseRgb[0];
          uboData[base + 69] = gp.baseRgb[1];
          uboData[base + 70] = gp.baseRgb[2];
          uboData[base + 71] = gp.opacity;
          uboData[base + 72] = gp.emRgb[0];
          uboData[base + 73] = gp.emRgb[1];
          uboData[base + 74] = gp.emRgb[2];
          uboData[base + 75] = gp.emInt;
          slot++;
        }
      }
      device.queue.writeBuffer(ubo, 0, uboData);

      // Build one bind group per unique texture view
      const bgByTexView = new Map();
      for (let p = 0; p < gpuParts.length; p++) {
        const tv = gpuParts[p].texView;
        if (!bgByTexView.has(tv)) {
          bgByTexView.set(tv, device.createBindGroup({
            label: "OctBakeBG",
            layout: bakeBGL,
            entries: [
              { binding: 0, resource: { buffer: ubo, offset: 0, size: 304 } },
              { binding: 1, resource: tv },
              { binding: 2, resource: bakeSamp },
            ],
          }));
        }
      }

      const enc = device.createCommandEncoder({ label: "OctahedralBakeEncoder" });

      // PASS 1: Single MRT render pass for all gridSize * gridSize cells (disjoint scissor/viewport per cell)
      const mrtPass = enc.beginRenderPass({
        label: "OctBakeMRTPass",
        colorAttachments: [
          {
            view: albedoView,
            clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 0.0 },
            loadOp: "clear",
            storeOp: "store",
          },
          {
            view: normalDepthView,
            clearValue: { r: 0.5, g: 1.0, b: 0.5, a: 0.5 },
            loadOp: "clear",
            storeOp: "store",
          },
        ],
        depthStencilAttachment: {
          view: depthView,
          depthClearValue: 1.0,
          depthLoadOp: "clear",
          depthStoreOp: "discard",
        },
      });
      mrtPass.setPipeline(bakePipeline);
      let drawSlot = 0;
      for (let c = 0; c < cells.length; c++) {
        const cell = cells[c];
        mrtPass.setViewport(cell.vpX, cell.vpY, cell.vpW, cell.vpH, 0.0, 1.0);
        mrtPass.setScissorRect(cell.vpX, cell.vpY, cell.vpW, cell.vpH);
        for (let p = 0; p < gpuParts.length; p++) {
          const gp = gpuParts[p];
          mrtPass.setBindGroup(0, bgByTexView.get(gp.texView), [drawSlot * BAKE_UBO_STRIDE]);
          mrtPass.setVertexBuffer(0, gp.vbuf);
          mrtPass.setIndexBuffer(gp.ibuf, gp.indexFormat);
          mrtPass.drawIndexed(gp.indexCount, 1, 0, 0, 0);
          drawSlot++;
        }
      }
      mrtPass.end();

      // PASS 2 (Optional): 2-pass ping-pong 3x3 edge smooth & RGB dilation
      if (edgeSmooth) {
        const minCellPx = Math.floor(atlasSize / gridSize);
        const effectivePadPx = Math.max(0, Math.min(cellPadPx, Math.floor((minCellPx - 1) * 0.5)));
        const padUV = effectivePadPx / atlasSize;
        const texelSize = 1.0 / atlasSize;

        const pingTex = device.createTexture({
          label: "OctEdgeSmoothPing",
          size: [atlasSize, atlasSize, 1],
          format: "rgba8unorm",
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        tempTexs.push(pingTex);
        const pingView = pingTex.createView();

        const uStep1 = device.createBuffer({
          label: "OctEdgeU1",
          size: 16,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const uStep2 = device.createBuffer({
          label: "OctEdgeU2",
          size: 16,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        tempBufs.push(uStep1, uStep2);

        device.queue.writeBuffer(uStep1, 0, new Float32Array([gridSize, texelSize, padUV, 1.0]));
        device.queue.writeBuffer(uStep2, 0, new Float32Array([gridSize, texelSize, padUV, 1.5]));

        const bg1 = device.createBindGroup({
          label: "OctEdgeBG1",
          layout: edgeSmoothBGL,
          entries: [
            { binding: 3, resource: { buffer: uStep1 } },
            { binding: 4, resource: albedoView },
            { binding: 5, resource: bakeSamp },
          ],
        });
        const bg2 = device.createBindGroup({
          label: "OctEdgeBG2",
          layout: edgeSmoothBGL,
          entries: [
            { binding: 3, resource: { buffer: uStep2 } },
            { binding: 4, resource: pingView },
            { binding: 5, resource: bakeSamp },
          ],
        });

        // Pass 2A: albedoTex -> pingTex (step 1.0)
        const p1 = enc.beginRenderPass({
          label: "OctEdgeSmoothPass1",
          colorAttachments: [{
            view: pingView,
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            loadOp: "clear",
            storeOp: "store",
          }],
        });
        p1.setPipeline(edgeSmoothPipeline);
        p1.setBindGroup(0, bg1);
        p1.draw(3, 1, 0, 0);
        p1.end();

        // Pass 2B: pingTex -> albedoTex (step 1.5)
        const p2 = enc.beginRenderPass({
          label: "OctEdgeSmoothPass2",
          colorAttachments: [{
            view: albedoView,
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            loadOp: "clear",
            storeOp: "store",
          }],
        });
        p2.setPipeline(edgeSmoothPipeline);
        p2.setBindGroup(0, bg2);
        p2.draw(3, 1, 0, 0);
        p2.end();
      }

      device.queue.submit([enc.finish()]);

      for (let i = 0; i < tempBufs.length; i++) tempBufs[i].destroy();
      for (let i = 0; i < tempTexs.length; i++) tempTexs[i].destroy();

      return {
        albedoTex,
        normalDepthTex,
        albedoView,
        normalDepthView,
        gridSize,
        atlasSize,
        cellPadPx,
        center: center.slice(),
        size: size.slice(),
        radius,
        dispose() {
          albedoTex.destroy();
          normalDepthTex.destroy();
        },
      };
    }

    function dispose() {
      whiteTex.destroy();
    }

    return {
      bake,
      bakeBGL,
      bakePipelineLayout,
      edgeSmoothBGL,
      edgeSmoothPipelineLayout,
      dispose,
    };
  }

  // ================= 3. INSTANCED HEMI-OCTAHEDRAL IMPOSTOR CLOUD =================
  function createOctahedralCloud(gpu, baked, instances, opts) {
    const device = gpu.device;
    const options = opts || {};
    const list = Array.isArray(instances) ? instances : [];
    const capacity = Math.max(1, Math.max(list.length, Math.floor(Number(options.capacity) || 0)));
    let activeCount = list.length;

    const octCloudBGL = device.createBindGroupLayout({
      label: "OctahedralCloudBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: "uniform", minBindingSize: 80 },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { sampleType: "float" },
        },
        {
          binding: 3,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: "read-only-storage" },
        },
      ],
    });
    const octCloudPipelineLayout = device.createPipelineLayout({
      label: "OctahedralCloudPipelineLayout",
      bindGroupLayouts: [gpu.globalBGL, octCloudBGL],
    });

    const wgslCode = (typeof WGSL !== "undefined" && WGSL.octahedralImpostor) ? WGSL.octahedralImpostor : "";
    if (!wgslCode) {
      throw new Error("[createOctahedralCloud] WGSL.octahedralImpostor shader is not registered.");
    }
    const mod = device.createShaderModule({ label: "OctahedralImpostorWGSL", code: wgslCode });

    const pipeline = device.createRenderPipeline({
      label: options.name || "OctahedralCloudPipeline",
      layout: octCloudPipelineLayout,
      vertex: {
        module: mod,
        entryPoint: "vsMain",
        buffers: [
          {
            arrayStride: 8, // cornerXY: vec2<f32>
            attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }],
          },
        ],
      },
      fragment: {
        module: mod,
        entryPoint: "fsMain",
        targets: [{ format: gpu.format }],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: true,
        depthCompare: "less",
      },
      multisample: { count: gpu.sampleCount, alphaToCoverageEnabled: gpu.sampleCount > 1 },
    });

    // 8-sided convex billboard polygon buffers
    const geo = createOctahedralBillboardGeometryData(8);
    const vbuf = device.createBuffer({
      label: "OctCloudBillboardVB",
      size: geo.corners.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vbuf, 0, geo.corners);

    const ibuf = device.createBuffer({
      label: "OctCloudBillboardIB",
      size: geo.indices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(ibuf, 0, geo.indices);

    // 80-byte OctParamsUniforms (5 * vec4<f32>)
    const center = baked.center || [0, 0, 0];
    const inkRgb = _octToRgb3(options.inkColor !== undefined ? options.inkColor : 0x0d101c, [0.051, 0.063, 0.110]);
    const paramData = new Float32Array(20);
    // centerRadius
    paramData[0] = Array.isArray(center) ? (center[0] || 0) : (center.x || 0);
    paramData[1] = Array.isArray(center) ? (center[1] || 0) : (center.y || 0);
    paramData[2] = Array.isArray(center) ? (center[2] || 0) : (center.z || 0);
    paramData[3] = typeof baked.radius === "number" && baked.radius > 0 ? baked.radius : 1.0;
    // atlasParams
    paramData[4] = Math.max(2, Number(baked.gridSize) || 8);
    paramData[5] = Math.max(16, Number(baked.atlasSize) || 512);
    paramData[6] = typeof baked.cellPadPx === "number" ? Math.max(0, baked.cellPadPx) : 2;
    paramData[7] = options.blendMode !== undefined ? (Number(options.blendMode) ? 1.0 : 0.0) : (IS_MOBILE ? 0.0 : 1.0);
    // shadeParams
    paramData[8]  = typeof options.parallaxScale === "number" ? options.parallaxScale : 0.85;
    paramData[9]  = typeof options.farFastDist === "number" ? options.farFastDist : (IS_MOBILE ? 55.0 : 95.0);
    paramData[10] = typeof options.rimStrength === "number" ? options.rimStrength : 0.22;
    paramData[11] = typeof options.shadowDepth === "number" ? options.shadowDepth : 0.64;
    // inkParams
    paramData[12] = inkRgb[0];
    paramData[13] = inkRgb[1];
    paramData[14] = inkRgb[2];
    paramData[15] = typeof options.inkStrength === "number" ? options.inkStrength : 1.0;
    // lineParams
    paramData[16] = typeof options.linePx === "number" ? options.linePx : 1.05;
    paramData[17] = typeof options.opacity === "number" ? options.opacity : 1.0;
    paramData[18] = options.occlusionEnabled ? 1.0 : 0.0;
    paramData[19] = 0.0;

    const paramBuf = device.createBuffer({
      label: "OctCloudParams80B",
      size: 80,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(paramBuf, 0, paramData);

    // Instance SSBO: 32 bytes (8 floats) per instance: [x, y, z, scale, yaw, flags, 0, 0]
    const instData = new Float32Array(capacity * 8);
    for (let i = 0; i < list.length; i++) {
      const inst = list[i] || {};
      const pos = inst.position;
      const o = i * 8;
      instData[o]     = pos ? (Number(pos.x) || 0) : (Number(inst.x) || 0);
      instData[o + 1] = pos ? (Number(pos.y) || 0) : (Number(inst.y) || 0);
      instData[o + 2] = pos ? (Number(pos.z) || 0) : (Number(inst.z) || 0);
      instData[o + 3] = typeof inst.scale === "number" && inst.scale >= 0 ? inst.scale : 1.0;
      instData[o + 4] = typeof inst.yaw === "number" ? inst.yaw : 0.0;
      instData[o + 5] = typeof inst.flags === "number" ? inst.flags : 0.0;
      instData[o + 6] = 0.0;
      instData[o + 7] = 0.0;
    }

    const useGpuCull = Boolean(options.useGpuCull);

    const srcInstBuf = device.createBuffer({
      label: "OctCloudSrcInstancesSSBO",
      size: capacity * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(srcInstBuf, 0, instData);

    let visInstBuf = null;
    let indirectArgsBuf = null;
    let cullUniformBuf = null;
    let octCullBGL = null;
    let octCullPipelineLayout = null;
    let octCullPipe = null;
    let cullBG = null;
    let gpuCulledThisFrame = false;

    const _indirectReset = new Uint32Array([geo.indexCount, 0, 0, 0, 0]);
    const _cullU32 = new Float32Array(8);

    if (useGpuCull) {
      visInstBuf = device.createBuffer({
        label: "OctCloudVisInstancesSSBO",
        size: capacity * 32,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      if (list.length > 0) {
        device.queue.writeBuffer(visInstBuf, 0, instData);
      }

      indirectArgsBuf = device.createBuffer({
        label: "OctCloudIndirectArgs20B",
        size: 20,
        usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(indirectArgsBuf, 0, _indirectReset);

      cullUniformBuf = device.createBuffer({
        label: "OctCloudCullUniforms32B",
        size: 32,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });

      octCullBGL = device.createBindGroupLayout({
        label: "OctahedralCullBGL",
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.COMPUTE,
            buffer: { type: "uniform", minBindingSize: 32 },
          },
          {
            binding: 1,
            visibility: GPUShaderStage.COMPUTE,
            buffer: { type: "read-only-storage" },
          },
          {
            binding: 2,
            visibility: GPUShaderStage.COMPUTE,
            buffer: { type: "storage" },
          },
          {
            binding: 3,
            visibility: GPUShaderStage.COMPUTE,
            buffer: { type: "storage", minBindingSize: 20 },
          },
        ],
      });
      const hizReadBGL = gpu.hizReadBGL || options.hizReadBGL || (typeof window !== "undefined" && window.ToramEngine && window.ToramEngine.gpu && window.ToramEngine.gpu.hizReadBGL);
      octCullPipelineLayout = device.createPipelineLayout({
        label: "OctahedralCullPipelineLayout",
        bindGroupLayouts: [gpu.globalBGL, octCullBGL, hizReadBGL],
      });

      const cullWgslCode = (typeof WGSL !== "undefined" && WGSL.octahedralCull)
        ? WGSL.octahedralCull
        : ((typeof SHADERS !== "undefined" && SHADERS.octahedralCull) ? SHADERS.octahedralCull : "");
      if (cullWgslCode) {
        const cullMod = device.createShaderModule({ label: "OctahedralCullWGSL", code: cullWgslCode });
        octCullPipe = device.createComputePipeline({
          label: "OctahedralCullPipeline",
          layout: octCullPipelineLayout,
          compute: {
            module: cullMod,
            entryPoint: "csCull",
          },
        });
        cullBG = device.createBindGroup({
          label: "OctahedralCullBG",
          layout: octCullBGL,
          entries: [
            { binding: 0, resource: { buffer: cullUniformBuf } },
            { binding: 1, resource: { buffer: srcInstBuf } },
            { binding: 2, resource: { buffer: visInstBuf } },
            { binding: 3, resource: { buffer: indirectArgsBuf } },
          ],
        });
      }
    }

    const renderInstBuf = (useGpuCull && octCullPipe) ? visInstBuf : srcInstBuf;
    const cloudBG = device.createBindGroup({
      label: "OctCloudBG",
      layout: octCloudBGL,
      entries: [
        { binding: 0, resource: { buffer: paramBuf } },
        { binding: 1, resource: baked.albedoView || baked.albedoTex.createView() },
        { binding: 2, resource: baked.normalDepthView || baked.normalDepthTex.createView() },
        { binding: 3, resource: { buffer: renderInstBuf } },
      ],
    });

    let dirtyMin = capacity;
    let dirtyMax = 0;

    function flushParams() {
      device.queue.writeBuffer(paramBuf, 0, paramData);
    }

    function flushInstances() {
      if (dirtyMin < dirtyMax) {
        device.queue.writeBuffer(
          srcInstBuf,
          dirtyMin * 32,
          instData,
          dirtyMin * 8,
          (dirtyMax - dirtyMin) * 8
        );
        dirtyMin = capacity;
        dirtyMax = 0;
      }
    }

    function updateInstanceScale(idx, scale) {
      if (idx < 0 || idx >= capacity) return;
      instData[idx * 8 + 3] = scale;
      if (idx < dirtyMin) dirtyMin = idx;
      if (idx + 1 > dirtyMax) dirtyMax = idx + 1;
    }

    function updateInstance(idx, x, y, z, scale, yaw, flags, animPhase) {
      if (idx < 0 || idx >= capacity) return;
      const o = idx * 8;
      instData[o]     = x;
      instData[o + 1] = y;
      instData[o + 2] = z;
      instData[o + 3] = scale;
      instData[o + 4] = yaw;
      instData[o + 5] = flags || 0.0;
      instData[o + 6] = 0.0;
      instData[o + 7] = animPhase || 0.0;
      if (idx < dirtyMin) dirtyMin = idx;
      if (idx + 1 > dirtyMax) dirtyMax = idx + 1;
    }

    function setActiveCount(n) {
      activeCount = clamp(Math.floor(Number(n) || 0), 0, capacity);
    }

    function setBlendMode(m) {
      paramData[7] = Number(m) ? 1.0 : 0.0;
      flushParams();
    }
    function setParallax(p) {
      if (typeof p === "number") { paramData[8] = p; flushParams(); }
    }
    function setFarFastDist(d) {
      if (typeof d === "number") { paramData[9] = d; flushParams(); }
    }
    function setInkStrength(s) {
      if (typeof s === "number") { paramData[15] = s; flushParams(); }
    }
    function setLinePx(px) {
      if (typeof px === "number") { paramData[16] = px; flushParams(); }
    }
    function setOpacity(o) {
      if (typeof o === "number") { paramData[17] = o; flushParams(); }
    }
    function setOcclusionEnabled(en) {
      paramData[18] = en ? 1.0 : 0.0;
      flushParams();
    }

    function dispatchCull(enc, frustumCullEnabled = true, maxDistSq = 0) {
      flushInstances();
      const hizReadBG = gpu.hizReadBG || options.hizReadBG || (typeof window !== "undefined" && window.ToramEngine && window.ToramEngine.gpu && window.ToramEngine.gpu.hizReadBG);
      if (!useGpuCull || !octCullPipe || !cullBG || !hizReadBG) {
        gpuCulledThisFrame = false;
        return;
      }
      if (activeCount <= 0) {
        device.queue.writeBuffer(indirectArgsBuf, 0, _indirectReset);
        gpuCulledThisFrame = true;
        return;
      }
      _cullU32[0] = activeCount;
      _cullU32[1] = paramData[3];
      _cullU32[2] = geo.indexCount;
      _cullU32[3] = frustumCullEnabled ? 1.0 : 0.0;
      _cullU32[4] = paramData[0];
      _cullU32[5] = paramData[1];
      _cullU32[6] = paramData[2];
      _cullU32[7] = maxDistSq;
      device.queue.writeBuffer(cullUniformBuf, 0, _cullU32);
      device.queue.writeBuffer(indirectArgsBuf, 0, _indirectReset);

      const cPass = enc.beginComputePass({ label: "OctCloudCull" });
      cPass.setPipeline(octCullPipe);
      cPass.setBindGroup(0, gpu.globalBG);
      cPass.setBindGroup(1, cullBG);
      cPass.setBindGroup(2, hizReadBG);
      cPass.dispatchWorkgroups(Math.ceil(activeCount / 64));
      cPass.end();
      gpuCulledThisFrame = true;
    }

    function draw(rPass) {
      flushInstances();
      if (activeCount <= 0) {
        gpuCulledThisFrame = false;
        return;
      }
      rPass.setPipeline(pipeline);
      rPass.setBindGroup(1, cloudBG);
      rPass.setVertexBuffer(0, vbuf);
      rPass.setIndexBuffer(ibuf, "uint16");
      if (gpuCulledThisFrame && indirectArgsBuf) {
        rPass.drawIndexedIndirect(indirectArgsBuf, 0);
        gpuCulledThisFrame = false;
      } else {
        rPass.drawIndexed(geo.indexCount, activeCount, 0, 0, 0);
      }
    }

    function dispose() {
      vbuf.destroy();
      ibuf.destroy();
      paramBuf.destroy();
      srcInstBuf.destroy();
      if (visInstBuf) visInstBuf.destroy();
      if (indirectArgsBuf) indirectArgsBuf.destroy();
      if (cullUniformBuf) cullUniformBuf.destroy();
    }

    return {
      capacity,
      get count() { return activeCount; },
      octCloudBGL,
      octCloudPipelineLayout,
      octCullBGL,
      octCullPipelineLayout,
      flushInstances,
      updateInstanceScale,
      updateInstance,
      setActiveCount,
      setBlendMode,
      setParallax,
      setFarFastDist,
      setInkStrength,
      setLinePx,
      setOpacity,
      setOcclusionEnabled,
      dispatchCull,
      draw,
      dispose,
    };
  }

  // ================= 4. HYBRID 3D <-> OCTAHEDRAL IMPOSTOR LOD (CSR 2D GRID) =================
  function createOctahedralHybridLOD(engine, opts) {
    const options = opts || {};
    const baked = options.baked;
    if (!baked) {
      throw new Error("[createOctahedralHybridLOD] `baked` octahedral atlas is required.");
    }

    const list = Array.isArray(options.instances) ? options.instances : [];
    const count = list.length;

    // PC 2x DPR tuned defaults vs Mobile defaults
    const defaultFixedSwapDist = IS_MOBILE ? 34.0 : 54.0;
    const defaultMaxNear3D = IS_MOBILE ? 24 : 48;
    const defaultFarFastDist = IS_MOBILE ? 55.0 : 95.0;

    const maxNear3D = options.maxNear3D !== undefined ? Math.floor(options.maxNear3D) : defaultMaxNear3D;
    const poolSize = Math.min(Math.max(0, maxNear3D), count);
    const safeSwapCellPx = Math.max(16, Number(options.swapCellPx) || 128);
    const safeHysteresis = clamp(options.hysteresis !== undefined ? Number(options.hysteresis) : 0.08, 0.0, 0.45);
    const bakedRadius = typeof baked.radius === "number" && baked.radius > 0 ? baked.radius : 1.0;

    let centerY = 0.0;
    if (baked.center) {
      centerY = Array.isArray(baked.center) ? (Number(baked.center[1]) || 0.0) : (Number(baked.center.y) || 0.0);
    }

    const cloudOpts = Object.assign({
      farFastDist: options.farFastDist !== undefined ? options.farFastDist : defaultFarFastDist,
      blendMode: IS_MOBILE ? 0 : 1,
    }, options.materialOptions || {});
    const cloud = createOctahedralCloud(engine.gpu, baked, list, cloudOpts);

    // Preallocated flat instance arrays (ZERO per-frame heap allocations)
    const instX = new Float32Array(count);
    const instY = new Float32Array(count);
    const instZ = new Float32Array(count);
    const instYaw = new Float32Array(count);
    const instScale = new Float32Array(count);
    const instInvScale = new Float32Array(count);

    let maxInstScale = 1.0;
    for (let i = 0; i < count; i++) {
      const inst = list[i] || {};
      const pos = inst.position;
      instX[i] = pos ? (Number(pos.x) || 0) : (Number(inst.x) || 0);
      instY[i] = pos ? (Number(pos.y) || 0) : (Number(inst.y) || 0);
      instZ[i] = pos ? (Number(pos.z) || 0) : (Number(inst.z) || 0);
      instYaw[i] = typeof inst.yaw === "number" ? inst.yaw : 0.0;
      const s = typeof inst.scale === "number" && inst.scale > 0 ? inst.scale : 1.0;
      instScale[i] = s;
      instInvScale[i] = 1.0 / s;
      if (s > maxInstScale) maxInstScale = s;
    }

    // Flat CSR 2D spatial grid (cellSize = 12.0, built ONCE at init; O(k) query)
    const cellSize = 12.0;
    const invCellSize = 1.0 / cellSize;
    let gridMinX = 0.0;
    let gridMinZ = 0.0;
    let gridCols = 1;
    let gridRows = 1;
    let gridOffsets = new Int32Array(2);
    const gridItems = new Int32Array(count);

    if (count > 0) {
      let minX = instX[0], maxX = instX[0];
      let minZ = instZ[0], maxZ = instZ[0];
      for (let i = 1; i < count; i++) {
        const x = instX[i], z = instZ[i];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      gridMinX = minX;
      gridMinZ = minZ;
      gridCols = Math.max(1, Math.floor((maxX - minX) * invCellSize) + 1);
      gridRows = Math.max(1, Math.floor((maxZ - minZ) * invCellSize) + 1);
      const totalCells = gridCols * gridRows;

      gridOffsets = new Int32Array(totalCells + 1);
      for (let i = 0; i < count; i++) {
        let cx = Math.floor((instX[i] - gridMinX) * invCellSize);
        let cz = Math.floor((instZ[i] - gridMinZ) * invCellSize);
        if (cx < 0) cx = 0; else if (cx >= gridCols) cx = gridCols - 1;
        if (cz < 0) cz = 0; else if (cz >= gridRows) cz = gridRows - 1;
        gridOffsets[cz * gridCols + cx + 1]++;
      }
      for (let c = 1; c <= totalCells; c++) {
        gridOffsets[c] += gridOffsets[c - 1];
      }

      const writeCursor = new Int32Array(totalCells);
      for (let c = 0; c < totalCells; c++) writeCursor[c] = gridOffsets[c];
      for (let i = 0; i < count; i++) {
        let cx = Math.floor((instX[i] - gridMinX) * invCellSize);
        let cz = Math.floor((instZ[i] - gridMinZ) * invCellSize);
        if (cx < 0) cx = 0; else if (cx >= gridCols) cx = gridCols - 1;
        if (cz < 0) cz = 0; else if (cz >= gridRows) cz = gridRows - 1;
        const cell = cz * gridCols + cx;
        gridItems[writeCursor[cell]++] = i;
      }
    }

    // Per-instance LOD state (0 = 3D, 1 = Impostor) & preallocated scratch buffers
    const lodState = new Uint8Array(count);
    lodState.fill(1);
    const activeNearList = new Int32Array(count);
    let activeNearCount = 0;
    const appliedIs3D = new Uint8Array(count);

    const candIdx = new Int32Array(count);
    const candDist = new Float32Array(count);
    const chosenFlags = new Uint8Array(count);
    const prevChosenIdx = new Int32Array(poolSize);
    prevChosenIdx.fill(-1);
    let prevActiveCount = 0;

    let swapMultiplier = 1.25;
    let activeFixedSwapDist = options.fixedSwapDist !== undefined ? Number(options.fixedSwapDist) : defaultFixedSwapDist;
    const onNear3DChanged = typeof options.onNear3DChanged === "function" ? options.onNear3DChanged : null;

    const instView = {
      x: instX,
      y: instY,
      z: instZ,
      yaw: instYaw,
      scale: instScale,
      count,
    };

    const stats = {
      near3D: 0,
      farImpostor: count,
      swapDist: activeFixedSwapDist > 0 ? activeFixedSwapDist : 24.0,
    };

    function update(viewportHeight) {
      const camEye = engine.getCullEye ? engine.getCullEye() : (engine.inputCam && engine.inputCam.camState ? engine.inputCam.camState.eye : null);
      if (!camEye) return stats;

      const fovDeg = (typeof CFG !== "undefined" && CFG.camera && CFG.camera.fovDeg) ? CFG.camera.fovDeg : 45;
      const tanHalfFov = Math.max(0.001, Math.tan(((fovDeg * Math.PI) / 180) * 0.5));
      const vpH = Math.max(1, Number(viewportHeight) || window.innerHeight || 720);

      let baseSwapDist;
      let swapTo3DDist;
      let swapToImpostorDist;
      const useFixedWorldDist = activeFixedSwapDist > 0;
      if (useFixedWorldDist) {
        baseSwapDist = activeFixedSwapDist;
        swapTo3DDist = baseSwapDist;
        swapToImpostorDist = baseSwapDist * (1.0 + safeHysteresis);
      } else {
        baseSwapDist = clamp(
          ((bakedRadius * 2.0 * vpH) / (2.0 * tanHalfFov * safeSwapCellPx)) * swapMultiplier,
          10.0,
          80.0
        );
        swapToImpostorDist = baseSwapDist * (1.0 + safeHysteresis);
        swapTo3DDist = baseSwapDist * (1.0 - safeHysteresis);
      }

      const camX = camEye[0];
      const camY = camEye[1];
      const camZ = camEye[2];
      const planes = engine.frustumPlanes;

      // Step A: Demote existing near instances beyond swapToImpostorDist & compact activeNearList
      let writeNear = 0;
      for (let a = 0; a < activeNearCount; a++) {
        const i = activeNearList[a];
        const s = instScale[i];
        const cy = instY[i] + centerY * s;
        const dx = instX[i] - camX;
        const dy = cy - camY;
        const dz = instZ[i] - camZ;
        const rawDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const dist = useFixedWorldDist ? rawDist : rawDist * instInvScale[i];
        if (dist > swapToImpostorDist) {
          lodState[i] = 1;
        } else {
          activeNearList[writeNear++] = i;
        }
      }
      activeNearCount = writeNear;

      // Step B: O(k) CSR 2D spatial grid query around camera to promote to lodState = 0
      if (count > 0) {
        const scaleMargin = useFixedWorldDist ? 1.0 : maxInstScale;
        const searchRadius = swapToImpostorDist * scaleMargin + bakedRadius * 2.0 * scaleMargin;
        let minCx = Math.floor((camX - searchRadius - gridMinX) * invCellSize);
        let maxCx = Math.floor((camX + searchRadius - gridMinX) * invCellSize);
        let minCz = Math.floor((camZ - searchRadius - gridMinZ) * invCellSize);
        let maxCz = Math.floor((camZ + searchRadius - gridMinZ) * invCellSize);

        if (maxCx >= 0 && minCx < gridCols && maxCz >= 0 && minCz < gridRows) {
          if (minCx < 0) minCx = 0;
          if (maxCx >= gridCols) maxCx = gridCols - 1;
          if (minCz < 0) minCz = 0;
          if (maxCz >= gridRows) maxCz = gridRows - 1;

          for (let cz = minCz; cz <= maxCz; cz++) {
            const rowBase = cz * gridCols;
            for (let cx = minCx; cx <= maxCx; cx++) {
              const cell = rowBase + cx;
              const start = gridOffsets[cell];
              const end = gridOffsets[cell + 1];
              for (let g = start; g < end; g++) {
                const i = gridItems[g];
                if (lodState[i] === 0) continue;
                const s = instScale[i];
                const cy = instY[i] + centerY * s;
                const dx = instX[i] - camX;
                const dy = cy - camY;
                const dz = instZ[i] - camZ;
                const rawDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                const dist = useFixedWorldDist ? rawDist : rawDist * instInvScale[i];
                if (dist < swapTo3DDist) {
                  lodState[i] = 0;
                  activeNearList[activeNearCount++] = i;
                }
              }
            }
          }
        }
      }

      // Step C: Frustum cull activeNearList via engine.frustumPlanes and select up to poolSize closest
      let candCount = 0;
      for (let a = 0; a < activeNearCount; a++) {
        const i = activeNearList[a];
        const s = instScale[i];
        const cy = instY[i] + centerY * s;
        if (!planes || isSphereInFrustum(planes, instX[i], cy, instZ[i], bakedRadius * s * 1.25)) {
          const dx = instX[i] - camX;
          const dy = cy - camY;
          const dz = instZ[i] - camZ;
          candIdx[candCount] = i;
          candDist[candCount] = dx * dx + dy * dy + dz * dz;
          candCount++;
        }
      }

      const active3DCount = candCount < poolSize ? candCount : poolSize;
      if (candCount > poolSize) {
        for (let k = 0; k < poolSize; k++) {
          let best = k;
          let bestDist = candDist[k];
          for (let j = k + 1; j < candCount; j++) {
            if (candDist[j] < bestDist) {
              bestDist = candDist[j];
              best = j;
            }
          }
          if (best !== k) {
            const tmpIdx = candIdx[k];
            candIdx[k] = candIdx[best];
            candIdx[best] = tmpIdx;
            const tmpD = candDist[k];
            candDist[k] = candDist[best];
            candDist[best] = tmpD;
          }
        }
      }

      // Detect if active 3D set changed
      let chosenChanged = active3DCount !== prevActiveCount;
      if (!chosenChanged) {
        for (let p = 0; p < active3DCount; p++) {
          if (candIdx[p] !== prevChosenIdx[p]) {
            chosenChanged = true;
            break;
          }
        }
      }

      // Step D: Sync impostor cloud scales (zero-alloc partial SSBO writes) & notify 3D pool
      if (chosenChanged) {
        for (let p = 0; p < active3DCount; p++) chosenFlags[candIdx[p]] = 1;
        for (let p = 0; p < prevActiveCount; p++) {
          const prevIdx = prevChosenIdx[p];
          if (chosenFlags[prevIdx] === 0 && appliedIs3D[prevIdx] === 1) {
            appliedIs3D[prevIdx] = 0;
            cloud.updateInstanceScale(prevIdx, instScale[prevIdx]);
          }
        }
        for (let p = 0; p < active3DCount; p++) {
          const idx = candIdx[p];
          if (appliedIs3D[idx] === 0) {
            appliedIs3D[idx] = 1;
            cloud.updateInstanceScale(idx, 0.0);
          }
          chosenFlags[idx] = 0;
        }
        for (let p = 0; p < active3DCount; p++) prevChosenIdx[p] = candIdx[p];
        prevActiveCount = active3DCount;

        if (onNear3DChanged) {
          onNear3DChanged(prevChosenIdx, active3DCount, instView);
        }
      }

      stats.near3D = active3DCount;
      stats.farImpostor = count - active3DCount;
      stats.swapDist = baseSwapDist;
      return stats;
    }

    function setSwapMultiplier(m) {
      const val = Number(m);
      if (Number.isFinite(val)) swapMultiplier = clamp(val, 0.2, 4.0);
    }
    function setFixedSwapDist(dist) {
      const val = Number(dist);
      activeFixedSwapDist = Number.isFinite(val) && val > 0 ? val : 0;
    }

    return {
      cloud,
      active3DIndices: prevChosenIdx,
      getActive3DCount: () => prevActiveCount,
      update,
      drawImpostors: (rPass) => cloud.draw(rPass),
      setSwapMultiplier,
      setFixedSwapDist,
      setBlendMode: (m) => cloud.setBlendMode(m),
      setParallax: (p) => cloud.setParallax(p),
      setFarFastDist: (d) => cloud.setFarFastDist(d),
      setInkStrength: (s) => cloud.setInkStrength(s),
      setLinePx: (px) => cloud.setLinePx(px),
      getStats: () => stats,
      dispose: () => cloud.dispose(),
    };
  }

  // ================= 5. UNIFIED OPTENGINE FACADE =================
  function createOptEngine(engine) {
    let _baker = null;
    const _archetypes = new Map();       // canonicalKey -> entry
    const _canonicalById = new Map();    // archetypeId -> latest canonicalKey (fixes ref bug #1)
    const _staticSystems = new Map();    // id -> record
    const _staticList = [];              // indexed array for zero-alloc beginFrame iteration
    const _octaClouds = [];              // dynamic/standalone clouds for deterministic disposal

    function getBaker() {
      if (!_baker) _baker = createOctahedralBaker(engine.gpu);
      return _baker;
    }

    function _makeCanonicalKey(archetypeId, opts) {
      const o = opts || {};
      const frameCount = Math.max(1, Math.floor(o.animFrames || 1));
      const defaultAtlas = frameCount > 1 ? 512 : 1024;
      const gridSize = o.gridSize || 8;
      const atlasSize = o.atlasSize || defaultAtlas;
      return {
        cacheKey: archetypeId + ":" + frameCount + ":" + gridSize + ":" + atlasSize,
        frameCount,
        gridSize,
        atlasSize,
      };
    }

    function ensureArchetype(archetypeId, partsOrFactory, opts) {
      const o = opts || {};
      const info = _makeCanonicalKey(archetypeId, o);
      let entry = _archetypes.get(info.cacheKey);
      if (entry) {
        _canonicalById.set(archetypeId, info.cacheKey);
        return entry;
      }

      const baker = getBaker();
      const bakeOpts = {
        gridSize: info.gridSize,
        atlasSize: info.atlasSize,
        cellPadPx: o.cellPadPx !== undefined ? o.cellPadPx : 2,
        edgeSmooth: o.edgeSmooth !== undefined ? o.edgeSmooth : true,
        bounds: o.bounds,
      };

      const bakedFrames = [];
      for (let f = 0; f < info.frameCount; f++) {
        const parts = typeof partsOrFactory === "function"
          ? partsOrFactory(f, info.frameCount)
          : partsOrFactory;
        bakedFrames.push(baker.bake(parts, bakeOpts));
      }

      entry = {
        id: archetypeId,
        cacheKey: info.cacheKey,
        baked: bakedFrames[0],
        bakedFrames,
        dynamicClouds: null,
      };
      _archetypes.set(info.cacheKey, entry);
      _canonicalById.set(archetypeId, info.cacheKey);
      return entry;
    }

    function registerStatic(id, partsOrFactory, instances, opts) {
      const o = opts || {};
      const entry = ensureArchetype(id, partsOrFactory, o.bake || {});
      const defaultSwap = IS_MOBILE ? 34.0 : 54.0;
      const swapDist = o.swapDist !== undefined ? o.swapDist : defaultSwap;

      const lod = createOctahedralHybridLOD(engine, {
        baked: entry.baked,
        instances,
        materialOptions: o.materialOptions || {},
        maxNear3D: o.maxNear3D,
        swapCellPx: o.swapCellPx,
        fixedSwapDist: swapDist,
        hysteresis: o.hysteresis !== undefined ? o.hysteresis : 0.08,
        farFastDist: o.farFastDist,
        onNear3DChanged: o.onNear3DChanged,
      });

      const record = {
        id,
        cacheKey: entry.cacheKey,
        lod,
        defaultSwapDist: swapDist,
        enabled: true,
        lastStats: lod.getStats(),
        setHybridEnabled(en) {
          record.enabled = Boolean(en);
          lod.setFixedSwapDist(record.enabled ? record.defaultSwapDist : 0.01);
          return record.enabled;
        },
        setSwapDist(dist) {
          record.defaultSwapDist = dist;
          if (record.enabled) lod.setFixedSwapDist(dist);
        },
        getStats() {
          const s = lod.getStats();
          return {
            enabled: record.enabled,
            near3D: s.near3D,
            farImpostor: s.farImpostor,
            swapDist: record.enabled ? record.defaultSwapDist : 0,
            total: instances.length,
          };
        },
      };

      const prev = _staticSystems.get(id);
      if (prev) {
        prev.lod.dispose();
        const prevIdx = _staticList.indexOf(prev);
        if (prevIdx >= 0) _staticList.splice(prevIdx, 1);
      }
      _staticSystems.set(id, record);
      _staticList.push(record);
      return record;
    }

    function createManagedOctahedralCloud(archetypeId, partsOrFactory, instances, opts) {
      const o = opts || {};
      const entry = ensureArchetype(archetypeId, partsOrFactory, o.bake || o);
      const cloud = createOctahedralCloud(engine.gpu, entry.baked, instances, o);
      _octaClouds.push(cloud);
      return cloud;
    }

    function attachDynamic(archetypeId, entity, opts) {
      if (!entity) return null;
      if (entity._optDynamicSlot) return entity._optDynamicSlot;

      const o = opts || {};
      const entry = ensureArchetype(archetypeId, o.parts || entity.parts || [], o);

      if (!entry.dynamicClouds) {
        const cap = Math.max(1, Math.floor(Number(o.maxDynamicInstances) || 256));
        const clouds = new Array(entry.bakedFrames.length);
        for (let f = 0; f < entry.bakedFrames.length; f++) {
          clouds[f] = createOctahedralCloud(engine.gpu, entry.bakedFrames[f], [], Object.assign({
            capacity: cap,
            blendMode: IS_MOBILE ? 0 : 1,
            farFastDist: IS_MOBILE ? 55.0 : 95.0,
          }, o.materialOptions || {}));
          _octaClouds.push(clouds[f]);
        }
        entry.dynamicClouds = clouds;
        entry.nextDynamicSlot = 0;
      }

      const slotIdx = entry.nextDynamicSlot++;
      const slot = {
        archetypeId,
        cacheKey: entry.cacheKey,
        slotIdx,
        activeFrame: 0,
        visible: false,
      };
      entity._optDynamicSlot = slot;
      return slot;
    }

    // Fixes reference bug #1: resolves archetype using stored canonical cacheKey consistently
    function evaluateDynamic(archetypeId, entity, opts) {
      if (!entity) return null;
      const o = opts || {};
      const slot = entity._optDynamicSlot || attachDynamic(archetypeId, entity, o);
      if (!slot) return null;

      const resolvedKey = slot.cacheKey || _canonicalById.get(archetypeId);
      const entry = resolvedKey ? _archetypes.get(resolvedKey) : null;
      if (!entry || !entry.dynamicClouds) return null;

      const clouds = entry.dynamicClouds;
      const frameCount = clouds.length;
      const x = entity.x !== undefined ? entity.x : (entity.pos ? entity.pos[0] : 0.0);
      const y = entity.y !== undefined ? entity.y : (entity.pos ? entity.pos[1] : 0.0);
      const z = entity.z !== undefined ? entity.z : (entity.pos ? entity.pos[2] : 0.0);
      const yaw = entity.yaw || 0.0;
      const baseScale = entity.scale !== undefined ? entity.scale : 1.0;

      const camEye = engine.getCullEye ? engine.getCullEye() : (engine.inputCam && engine.inputCam.camState ? engine.inputCam.camState.eye : null);
      const planes = engine.frustumPlanes;
      const radius = o.radius !== undefined ? o.radius : ((entity.radius || 0.7) * 1.6);
      const inFrustum = !planes || isSphereInFrustum(planes, x, y + (o.yOffset || 0.95), z, radius);

      let distSq = 0.0;
      if (camEye) {
        const dx = x - camEye[0];
        const dy = y - camEye[1];
        const dz = z - camEye[2];
        distSq = dx * dx + dy * dy + dz * dz;
      }

      const preset = engine.optimizer ? engine.optimizer.getPreset() : null;
      const impDist = (typeof window.__IMPOSTOR_DIST__ === "number") ? window.__IMPOSTOR_DIST__ : (o.impostorDist !== undefined ? o.impostorDist : (preset ? preset.impostorDist : (IS_MOBILE ? 34.0 : 54.0)));
      const useImpostor = inFrustum && (distSq >= impDist * impDist);

      if (!useImpostor) {
        if (slot.visible) {
          clouds[slot.activeFrame].updateInstanceScale(slot.slotIdx, 0.0);
          slot.visible = false;
        }
        return { visible: inFrustum, useImpostor: false, distSq };
      }

      const elapsed = o.elapsed || 0.0;
      const phase = entity.phase || 0.0;
      const isMoving = o.isMoving !== undefined
        ? Boolean(o.isMoving)
        : (((entity.vx || 0) * (entity.vx || 0) + (entity.vz || 0) * (entity.vz || 0)) > 0.01);

      let targetFrame = 0;
      if (frameCount > 1 && isMoving) {
        const animFps = o.animFps !== undefined ? o.animFps : 6.8;
        const idx = Math.floor(elapsed * animFps + phase) % frameCount;
        targetFrame = idx < 0 ? idx + frameCount : idx;
      }

      if (slot.visible && slot.activeFrame !== targetFrame) {
        clouds[slot.activeFrame].updateInstanceScale(slot.slotIdx, 0.0);
      }

      let finalY = y;
      if (isMoving) {
        const amp = o.walkBobAmp !== undefined ? o.walkBobAmp : 0.055;
        const freq = o.walkBobFreq !== undefined ? o.walkBobFreq : 7.2;
        finalY = y + Math.abs(Math.sin(elapsed * freq + phase)) * amp;
      }

      const targetCloud = clouds[targetFrame];
      if (slot.slotIdx >= targetCloud.count) {
        targetCloud.setActiveCount(slot.slotIdx + 1);
      }
      targetCloud.updateInstance(slot.slotIdx, x, finalY, z, baseScale, yaw, phase);
      slot.activeFrame = targetFrame;
      slot.visible = true;

      return { visible: true, useImpostor: true, distSq, frame: targetFrame };
    }

    function hideDynamic(entity) {
      if (!entity || !entity._optDynamicSlot) return;
      const slot = entity._optDynamicSlot;
      if (!slot.visible) return;
      const entry = _archetypes.get(slot.cacheKey);
      if (entry && entry.dynamicClouds && entry.dynamicClouds[slot.activeFrame]) {
        entry.dynamicClouds[slot.activeFrame].updateInstanceScale(slot.slotIdx, 0.0);
      }
      slot.visible = false;
    }

    function beginFrame(viewportHeight) {
      const vpH = viewportHeight || window.innerHeight || 720;
      for (let i = 0; i < _staticList.length; i++) {
        const sys = _staticList[i];
        sys.lastStats = sys.lod.update(vpH);
      }
    }

    function drawStaticImpostors(rPass) {
      for (let i = 0; i < _staticList.length; i++) {
        _staticList[i].lod.drawImpostors(rPass);
      }
    }

    function dispose() {
      for (let i = 0; i < _staticList.length; i++) {
        _staticList[i].lod.dispose();
      }
      _staticList.length = 0;
      _staticSystems.clear();

      for (let i = 0; i < _octaClouds.length; i++) {
        _octaClouds[i].dispose();
      }
      _octaClouds.length = 0;

      _archetypes.forEach((entry) => {
        if (entry.bakedFrames) {
          for (let i = 0; i < entry.bakedFrames.length; i++) {
            entry.bakedFrames[i].dispose();
          }
        }
      });
      _archetypes.clear();
      _canonicalById.clear();

      if (_baker) {
        _baker.dispose();
        _baker = null;
      }
    }

    return {
      ensureArchetype,
      registerStatic,
      createOctahedralCloud: createManagedOctahedralCloud,
      attachDynamic,
      evaluateDynamic,
      hideDynamic,
      getStatic: (id) => _staticSystems.get(id) || null,
      getArchetypeCount: () => _archetypes.size,
      beginFrame,
      drawStaticImpostors,
      dispose,
    };
  }


