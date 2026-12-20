  // ================= engine/06d_gpu_indirect_cull.js =================
  // ================= ENGINE-FIRST GPU INDIRECT INDEX CULLER =================
  // Generic zero-trade-off frustum + distance GPU compactor for static/instanced prop systems.
  // Supports both drawIndirect (indexed: false) and drawIndexedIndirect (indexed: true).
  const _indirectCullCache = new WeakMap();

  function _getIndirectCullShared(gpu) {
    let shared = _indirectCullCache.get(gpu.device);
    if (shared) return shared;

    const bgl = gpu.device.createBindGroupLayout({
      label: "GpuIndirectCullBGL",
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
      ],
    });
    const mod = gpu.device.createShaderModule({
      label: "CullIndirectIndicesWGSL",
      code: WGSL.cullIndirectIndices,
    });
    const pipe = gpu.device.createComputePipeline({
      label: "GpuIndirectCullPipeline",
      layout: gpu.device.createPipelineLayout({ bindGroupLayouts: [gpu.globalBGL, bgl] }),
      compute: { module: mod, entryPoint: "csMain" },
    });
    shared = { bgl, pipe };
    _indirectCullCache.set(gpu.device, shared);
    return shared;
  }

  function createGpuIndirectCuller(engine, opts) {
    const { device, globalBG } = engine.gpu;
    const shared = _getIndirectCullShared(engine.gpu);
    const label = opts.label || "IndirectCull";
    const count = Math.max(0, (opts.count | 0));
    const indexed = !!opts.indexed;
    const safeCount = Math.max(1, count);

    const cfgData = new Float32Array([
      count,
      opts.maxDist || 0.0,
      opts.minNoCullDist || 0.0,
      opts.marginScale !== undefined ? opts.marginScale : 1.0,
    ]);
    const cfgBuf = device.createBuffer({
      label: label + "CullCfgUBO",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(cfgBuf, 0, cfgData);

    const boundsBuf = device.createBuffer({
      label: label + "CullBoundsSSBO",
      size: safeCount * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    if (opts.boundsData && count > 0) {
      device.queue.writeBuffer(boundsBuf, 0, opts.boundsData, 0, count * 4);
    }

    const visibleIndicesBuf = device.createBuffer({
      label: label + "VisibleIdxSSBO",
      size: safeCount * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const resetArgs = indexed
      ? new Uint32Array([opts.indexCount | 0, 0, opts.firstIndex | 0, opts.baseVertex | 0, 0])
      : new Uint32Array([opts.vertexCount | 0, 0, opts.firstVertex | 0, 0]);

    const indirectArgsBuf = device.createBuffer({
      label: label + "IndirectArgsBuf",
      size: resetArgs.byteLength,
      usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(indirectArgsBuf, 0, resetArgs);

    const cullBG = device.createBindGroup({
      label: label + "CullBG",
      layout: shared.bgl,
      entries: [
        { binding: 0, resource: { buffer: cfgBuf } },
        { binding: 1, resource: { buffer: boundsBuf } },
        { binding: 2, resource: { buffer: visibleIndicesBuf } },
        { binding: 3, resource: { buffer: indirectArgsBuf } },
      ],
    });

    const workgroups = Math.ceil(count / 64);
    if (count > 0) {
      engine.registerComputePass((enc) => {
        device.queue.writeBuffer(indirectArgsBuf, 0, resetArgs);
        const cPass = enc.beginComputePass({ label: label + "CullPass" });
        cPass.setPipeline(shared.pipe);
        cPass.setBindGroup(0, globalBG);
        cPass.setBindGroup(1, cullBG);
        cPass.dispatchWorkgroups(workgroups);
        cPass.end();
      });
    }

    function updateBounds(newBoundsData) {
      if (count > 0 && newBoundsData) {
        device.queue.writeBuffer(boundsBuf, 0, newBoundsData, 0, count * 4);
      }
    }

    return { visibleIndicesBuf, indirectArgsBuf, updateBounds, count };
  }


