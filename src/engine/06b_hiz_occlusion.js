  // ================= engine/06b_hiz_occlusion.js =================
  // ================= ENGINE: GPU HI-Z OCCLUSION CULLING PYRAMID =================
  function createHiZOcclusionSystem(gpu) {
    const device = gpu.device;
    const HIZ_W = 512;
    const HIZ_H = 256;
    const MIP_COUNT = 10; // 512x256 -> 256x128 -> ... -> 1x1

    const hizTex = device.createTexture({
      label: "HiZDepthPyramidR32F",
      size: [HIZ_W, HIZ_H, 1],
      mipLevelCount: MIP_COUNT,
      format: "r32float",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });

    const mipViews = new Array(MIP_COUNT);
    const mipDimsW = new Uint32Array(MIP_COUNT);
    const mipDimsH = new Uint32Array(MIP_COUNT);
    for (let m = 0; m < MIP_COUNT; m++) {
      mipDimsW[m] = Math.max(1, HIZ_W >> m);
      mipDimsH[m] = Math.max(1, HIZ_H >> m);
      mipViews[m] = hizTex.createView({
        label: "HiZMipView_" + m,
        dimension: "2d",
        baseMipLevel: m,
        mipLevelCount: 1,
      });
    }

    const fullView = hizTex.createView({
      label: "HiZFullPyramidView",
      dimension: "2d",
      baseMipLevel: 0,
      mipLevelCount: MIP_COUNT,
    });

    // Consumer HiZUniforms (96 bytes):
    //   [0..15]  prevViewProj : mat4x4<f32>
    //   [16..19] prevCamPos   : vec4<f32> (xyz + graceDist)
    //   [20..23] hizParams    : vec4<f32> (hizW, hizH, maxMip, enabledValid)
    const hizUniformBuf = device.createBuffer({
      label: "HiZUniforms96B",
      size: 96,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const hizUniformData = new Float32Array(24);
    hizUniformData[0] = 1.0;
    hizUniformData[5] = 1.0;
    hizUniformData[10] = 1.0;
    hizUniformData[15] = 1.0;
    hizUniformData[19] = 6.0;
    hizUniformData[20] = HIZ_W;
    hizUniformData[21] = HIZ_H;
    hizUniformData[22] = MIP_COUNT - 1;
    hizUniformData[23] = 0.0;
    device.queue.writeBuffer(hizUniformBuf, 0, hizUniformData);

    // 10 static HiZBuildUniforms buffers (32 bytes each: srcSize vec4<u32>, dstSize vec4<u32>)
    const buildCfgBufs = new Array(MIP_COUNT);
    const cfg0Data = new Uint32Array(8);
    const initCfgData = new Uint32Array(8);
    for (let m = 0; m < MIP_COUNT; m++) {
      buildCfgBufs[m] = device.createBuffer({
        label: "HiZBuildCfg32B_Mip" + m,
        size: 32,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      if (m > 0) {
        initCfgData[0] = mipDimsW[m - 1];
        initCfgData[1] = mipDimsH[m - 1];
        initCfgData[2] = 1;
        initCfgData[3] = 0;
        initCfgData[4] = mipDimsW[m];
        initCfgData[5] = mipDimsH[m];
        initCfgData[6] = 0;
        initCfgData[7] = 0;
        device.queue.writeBuffer(buildCfgBufs[m], 0, initCfgData);
      }
    }

    // Consumer @group(2) layout & bind group for Hi-Z culling compute shaders
    const readBGL = device.createBindGroupLayout({
      label: "HiZReadBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: "unfilterable-float", viewDimension: "2d" },
        },
      ],
    });
    const readBG = device.createBindGroup({
      label: "HiZReadBG",
      layout: readBGL,
      entries: [
        { binding: 0, resource: { buffer: hizUniformBuf } },
        { binding: 1, resource: fullView },
      ],
    });

    // Pyramid builder explicit bind group layouts (MSAA 4x vs single-sample 1x depth)
    const isMsaaDepth = gpu.sampleCount > 1;
    const resolveBGL = device.createBindGroupLayout({
      label: isMsaaDepth ? "HiZResolveMsaaBGL" : "HiZResolve1xBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: "depth", viewDimension: "2d", multisampled: isMsaaDepth },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: "write-only", format: "r32float", viewDimension: "2d" },
        },
      ],
    });

    const downsampleBGL = device.createBindGroupLayout({
      label: "HiZDownsampleMipBGL",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: "write-only", format: "r32float", viewDimension: "2d" },
        },
        {
          binding: 3,
          visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: "unfilterable-float", viewDimension: "2d" },
        },
      ],
    });

    const shaderMod = device.createShaderModule({
      label: isMsaaDepth ? "HiZPyramidShader" : "HiZPyramid1xShader",
      code: isMsaaDepth ? WGSL.hizPyramid : WGSL.hizPyramid1x,
    });

    const resolvePipelineLayout = device.createPipelineLayout({
      label: isMsaaDepth ? "HiZResolveMsaaPL" : "HiZResolve1xPL",
      bindGroupLayouts: [resolveBGL],
    });
    const resolvePipeline = device.createComputePipeline({
      label: isMsaaDepth ? "HiZResolveMsaaPipeline" : "HiZResolve1xPipeline",
      layout: resolvePipelineLayout,
      compute: {
        module: shaderMod,
        entryPoint: isMsaaDepth ? "csResolveMsaaDepth" : "csResolveDepth1x",
      },
    });

    const downsamplePipelineLayout = device.createPipelineLayout({
      label: "HiZDownsampleMipPL",
      bindGroupLayouts: [downsampleBGL],
    });
    const downsamplePipeline = device.createComputePipeline({
      label: "HiZDownsampleMipPipeline",
      layout: downsamplePipelineLayout,
      compute: {
        module: shaderMod,
        entryPoint: "csDownsampleMip",
      },
    });

    // Pre-create static downsample bind groups for mips 1..9
    const downsampleBGs = new Array(MIP_COUNT);
    downsampleBGs[0] = null;
    for (let m = 1; m < MIP_COUNT; m++) {
      downsampleBGs[m] = device.createBindGroup({
        label: "HiZDownsampleBG_Mip" + m,
        layout: downsampleBGL,
        entries: [
          { binding: 0, resource: { buffer: buildCfgBufs[m] } },
          { binding: 2, resource: mipViews[m] },
          { binding: 3, resource: mipViews[m - 1] },
        ],
      });
    }

    let enabled = true;
    let valid = false;
    let builtThisFrame = false;
    let lastDepthGen = -1;
    let msaaResolveBG = null;

    function invalidate() {
      valid = false;
      builtThisFrame = false;
      hizUniformData[23] = 0.0;
      device.queue.writeBuffer(hizUniformBuf, 0, hizUniformData);
    }

    function setEnabled(v) {
      enabled = !!v;
      if (!enabled) {
        valid = false;
        builtThisFrame = false;
        hizUniformData[23] = 0.0;
        device.queue.writeBuffer(hizUniformBuf, 0, hizUniformData);
      }
    }

    function isEnabled() {
      return enabled;
    }

    function prepareFrame(canvasW, canvasH) {
      builtThisFrame = false;
      const gen = gpu.getDepthGeneration();
      if (gen !== lastDepthGen || !msaaResolveBG) {
        const depthTex = gpu.getDepthTexture();
        if (depthTex) {
          msaaResolveBG = device.createBindGroup({
            label: "HiZResolveMsaaBG_Gen" + gen,
            layout: resolveBGL,
            entries: [
              { binding: 0, resource: { buffer: buildCfgBufs[0] } },
              { binding: 1, resource: depthTex.createView({ label: "HiZMsaaDepthView" }) },
              { binding: 2, resource: mipViews[0] },
            ],
          });
          cfg0Data[0] = Math.max(1, (canvasW || depthTex.width) | 0);
          cfg0Data[1] = Math.max(1, (canvasH || depthTex.height) | 0);
          cfg0Data[2] = gpu.sampleCount;
          cfg0Data[3] = 0;
          cfg0Data[4] = HIZ_W;
          cfg0Data[5] = HIZ_H;
          cfg0Data[6] = 0;
          cfg0Data[7] = 0;
          device.queue.writeBuffer(buildCfgBufs[0], 0, cfg0Data);
          lastDepthGen = gen;
          invalidate();
        }
      }
    }

    function buildPyramid(encoder) {
      if (!enabled) return;
      if (!msaaResolveBG || gpu.getDepthGeneration() !== lastDepthGen) {
        const depthTex = gpu.getDepthTexture();
        if (!depthTex) return;
        prepareFrame(depthTex.width, depthTex.height);
        if (!msaaResolveBG) return;
      }

      const pass0 = encoder.beginComputePass({ label: "HiZResolveMsaa" });
      pass0.setPipeline(resolvePipeline);
      pass0.setBindGroup(0, msaaResolveBG);
      pass0.dispatchWorkgroups(Math.ceil(HIZ_W / 8), Math.ceil(HIZ_H / 8), 1);
      pass0.end();

      for (let m = 1; m < MIP_COUNT; m++) {
        const dstW = mipDimsW[m];
        const dstH = mipDimsH[m];
        const passM = encoder.beginComputePass({ label: "HiZMip" + m });
        passM.setPipeline(downsamplePipeline);
        passM.setBindGroup(0, downsampleBGs[m]);
        passM.dispatchWorkgroups(Math.ceil(dstW / 8), Math.ceil(dstH / 8), 1);
        passM.end();
      }
      builtThisFrame = true;
    }

    // Must be called AFTER gpu.device.queue.submit([encoder.finish()]) so Frame N's
    // compute cullers still see Frame N-1's prevViewProj, while Frame N+1 sees Frame N's.
    function commitFrame(viewProjMat16, camPosVec3) {
      if (enabled && builtThisFrame) {
        valid = true;
      }
      if (viewProjMat16) {
        hizUniformData.set(viewProjMat16, 0);
      }
      if (camPosVec3) {
        hizUniformData[16] = camPosVec3[0];
        hizUniformData[17] = camPosVec3[1];
        hizUniformData[18] = camPosVec3[2];
      }
      hizUniformData[19] = 6.0;
      hizUniformData[20] = HIZ_W;
      hizUniformData[21] = HIZ_H;
      hizUniformData[22] = MIP_COUNT - 1;
      hizUniformData[23] = (enabled && valid) ? 1.0 : 0.0;
      device.queue.writeBuffer(hizUniformBuf, 0, hizUniformData);
    }

    return {
      HIZ_W,
      HIZ_H,
      MIP_COUNT,
      hizTex,
      fullView,
      mipViews,
      hizUniformBuf,
      readBGL,
      readBG,
      prepareFrame,
      buildPyramid,
      commitFrame,
      invalidate,
      setEnabled,
      isEnabled,
      isValid: () => valid,
    };
  }


