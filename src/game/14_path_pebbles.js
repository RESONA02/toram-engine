  // ================= game/14_path_pebbles.js =================
  // ================= GAME STEP 3: 1:1 3D BORDER PEBBLES ALONG CLEARING & DIRT TRAIL =================
  function createPathPebblesSystem(engine, pebbleMesh) {
    const { device, format, globalBGL } = engine.gpu;
    const MAX_PEBBLES = 160;
    const pRng = createRng(0x73c91a);

    const abX = 34.0, abZ = -64.0;
    const abLen = Math.hypot(abX, abZ);
    const perpX = -abZ / abLen, perpZ = abX / abLen;
    function evalTrail(t) {
      const c = Math.sin(t * Math.PI) * 4.2 + Math.sin(t * Math.PI * 2.0) * 1.8;
      return [t * abX + perpX * c, t * abZ + perpZ * c];
    }

    // Compose column-major TRS matrix with Euler XYZ rotation + linear RGB color (20 floats = 80B/instance)
    const instData = new Float32Array(MAX_PEBBLES * 20);
    let placed = 0;

    function writePebble(px, py, pz, rx, ry, rz, sx, sy, sz, cr, cg, cb) {
      const cx = Math.cos(rx), sxr = Math.sin(rx);
      const cy = Math.cos(ry), syr = Math.sin(ry);
      const cz = Math.cos(rz), szr = Math.sin(rz);
      // Euler XYZ rotation matrix R = Rx * Ry * Rz
      const m00 = cy * cz;
      const m01 = -cy * szr;
      const m02 = syr;
      const m10 = sxr * syr * cz + cx * szr;
      const m11 = -sxr * syr * szr + cx * cz;
      const m12 = -sxr * cy;
      const m20 = -cx * syr * cz + sxr * szr;
      const m21 = cx * syr * szr + sxr * cz;
      const m22 = cx * cy;

      const o = placed * 20;
      // Col 0
      instData[o]     = m00 * sx; instData[o + 1] = m10 * sx; instData[o + 2] = m20 * sx; instData[o + 3] = 0;
      // Col 1
      instData[o + 4] = m01 * sy; instData[o + 5] = m11 * sy; instData[o + 6] = m21 * sy; instData[o + 7] = 0;
      // Col 2
      instData[o + 8] = m02 * sz; instData[o + 9] = m12 * sz; instData[o + 10] = m22 * sz; instData[o + 11] = 0;
      // Col 3
      instData[o + 12] = px; instData[o + 13] = py; instData[o + 14] = pz; instData[o + 15] = 1;
      // Color
      instData[o + 16] = cr; instData[o + 17] = cg; instData[o + 18] = cb; instData[o + 19] = 1;
      placed++;
    }

    // Pass A: Central dirt clearing rim (~9.0 ± 0.8m), skipping trail mouth
    const mouth = evalTrail(0.14);
    for (let i = 0; i < 88 && placed < MAX_PEBBLES; i++) {
      const ang = (i / 88) * TAU + (pRng() - 0.5) * 0.08;
      const rad = 9.0 + (pRng() - 0.5) * 1.6;
      const px = Math.cos(ang) * rad;
      const pz = Math.sin(ang) * rad;
      if (Math.hypot(px - mouth[0], pz - mouth[1]) < 2.2) continue;
      const py = getTerrainHeight(px, pz) - 0.012;
      const s = 0.52 + pRng() * 1.05;
      const rx = (pRng() - 0.5) * 0.22, ry = pRng() * TAU, rz = (pRng() - 0.5) * 0.22;
      const sx = s * (0.85 + pRng() * 0.4), sy = s * (0.60 + pRng() * 0.42), sz = s * (0.85 + pRng() * 0.4);
      const tone = 0.16 + pRng() * 0.14;
      writePebble(px, py, pz, rx, ry, rz, sx, sy, sz, tone * 1.06, tone * 0.99, tone * 0.88);
    }

    // Pass B: Left & right borders of curved dirt trail (t = 0.16..0.88)
    for (let i = 0; i < 72 && placed < MAX_PEBBLES; i++) {
      const t = 0.16 + (i / 72) * 0.72;
      const side = (i % 2 === 0 ? 1 : -1);
      const tc = evalTrail(t);
      const halfW = (1.85 + (2.55 - 1.85) * t) * 0.78 + (pRng() - 0.35) * 0.55;
      const px = tc[0] + perpX * side * halfW;
      const pz = tc[1] + perpZ * side * halfW;
      const py = getTerrainHeight(px, pz) - 0.012;
      const s = 0.48 + pRng() * 0.95;
      const rx = (pRng() - 0.5) * 0.22, ry = pRng() * TAU, rz = (pRng() - 0.5) * 0.22;
      const sy = s * (0.60 + pRng() * 0.4);
      const tone = 0.16 + pRng() * 0.14;
      writePebble(px, py, pz, rx, ry, rz, s, sy, s, tone * 1.07, tone * 0.99, tone * 0.87);
    }

    const pebBuf = device.createBuffer({
      label: "PathPebblesSSBO",
      size: instData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(pebBuf, 0, instData);

    const pebBounds = new Float32Array(Math.max(1, placed) * 4);
    for (let i = 0; i < placed; i++) {
      const o = i * 20;
      pebBounds[i * 4]     = instData[o + 12];
      pebBounds[i * 4 + 1] = instData[o + 13];
      pebBounds[i * 4 + 2] = instData[o + 14];
      pebBounds[i * 4 + 3] = 0.6;
    }
    const pebCuller = createGpuIndirectCuller(engine, {
      label: "PathPebbles",
      count: placed,
      vertexCount: pebbleMesh.vertexCount,
      indexed: false,
      maxDist: 0.0,
      minNoCullDist: 0.0,
      marginScale: 0.4,
      boundsData: pebBounds,
    });
    const pebBGL = device.createBindGroupLayout({
      label: "PathPebblesBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      ],
    });
    const pebBG = device.createBindGroup({
      label: "PathPebblesBG",
      layout: pebBGL,
      entries: [
        { binding: 0, resource: { buffer: pebBuf } },
        { binding: 1, resource: { buffer: pebCuller.visibleIndicesBuf } },
      ],
    });
    const pebMod = device.createShaderModule({ label: "PathPebblesWGSL", code: WGSL.pebbles });
    const pebPipe = device.createRenderPipeline({
      label: "PathPebblesPipeline",
      layout: device.createPipelineLayout({ bindGroupLayouts: [globalBGL, pebBGL] }),
      vertex: {
        module: pebMod,
        entryPoint: "vsMain",
        buffers: [{
          arrayStride: 24,
          attributes: [
            { shaderLocation: 0, offset: 0,  format: "float32x3" },
            { shaderLocation: 1, offset: 12, format: "float32x3" },
          ],
        }],
      },
      fragment: { module: pebMod, entryPoint: "fsMain", targets: [{ format }] },
      primitive: { topology: "triangle-list", cullMode: "back" },
      multisample: { count: engine.gpu.sampleCount },
      depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    });

    engine.registerRenderPass("world:pathPebbles", EARLY_Z_LAYERS.NEAR_OPAQUE_3D_CLOSE + 0.4, (rPass) => {
      rPass.setPipeline(pebPipe);
      rPass.setBindGroup(1, pebBG);
      rPass.setVertexBuffer(0, pebbleMesh.vbo);
      rPass.drawIndirect(pebCuller.indirectArgsBuf, 0);
    });

    return { count: placed };
  }


