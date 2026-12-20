// Multi-Pass Dual-Filter Kawase HDR Bloom + ACES Filmic Composite + Impact FX
// Pure WebGPU ES module — explicit bind group layouts only, zero per-frame allocations.

const POST_WGSL = /* wgsl */ `
struct FullOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

struct PassParams {
  p0 : vec4<f32>, // bright: (threshold, knee, lightBg, clampMax) | kawase: (invW, invH, offset, gain)
  p1 : vec4<f32>, // reserved / extra
};

struct CompParams {
  p0 : vec4<f32>, // (bloomStrength, chromAmt, flashAmt, impactPulse)
  p1 : vec4<f32>, // (vignetteAmt, exposure, lightBg, saturation)
  p2 : vec4<f32>, // (invW, invH, gammaInv, 0.0)
  p3 : vec4<f32>, // (flashColor.rgb, flashMix)
};

@vertex
fn vsFull(@builtin(vertex_index) vid : u32) -> FullOut {
  var out : FullOut;
  let x = f32((vid & 1u) << 2u) - 1.0;
  let y = f32((vid & 2u) << 1u) - 1.0;
  out.clipPos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

@group(0) @binding(0) var<uniform> uPass : PassParams;
@group(0) @binding(1) var sampLin : sampler;
@group(0) @binding(2) var srcTex : texture_2d<f32>;

fn safeRgb(c : vec3<f32>, maxVal : f32) -> vec3<f32> {
  // Guard against NaN/Inf via clamp after max/min ordering
  let nonNeg = select(vec3<f32>(0.0), max(c, vec3<f32>(0.0)), c == c);
  return min(nonNeg, vec3<f32>(maxVal));
}

// Pass 1: Bright-pass threshold with soft quadratic knee into 1/2-res rgba16float
@fragment
fn fsBright(in : FullOut) -> @location(0) vec4<f32> {
  let d = uPass.p1.xy * 0.5;
  let c0 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x, -d.y)).rgb, uPass.p0.w);
  let c1 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x, -d.y)).rgb, uPass.p0.w);
  let c2 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x,  d.y)).rgb, uPass.p0.w);
  let c3 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x,  d.y)).rgb, uPass.p0.w);
  let c = (c0 + c1 + c2 + c3) * 0.25;

  let luma = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
  // On light paper backgrounds, raise threshold slightly so uniform background does not bloom
  let thresh = uPass.p0.x + uPass.p0.z * 0.42;
  let knee = max(thresh * max(uPass.p0.y, 0.001), 1e-4);
  let soft = clamp(luma - thresh + knee, 0.0, 2.0 * knee);
  let softTerm = (soft * soft) / (4.0 * knee);
  let contrib = max(softTerm, luma - thresh) / max(luma, 1e-5);
  let outRgb = c * clamp(contrib, 0.0, 1.0);
  return vec4<f32>(safeRgb(outRgb, uPass.p0.w), 1.0);
}

// Pass 2-3: Dual-Filter Kawase downsample (5-tap cross/center filter)
@fragment
fn fsKawaseDown(in : FullOut) -> @location(0) vec4<f32> {
  let halfPx = uPass.p0.xy * (0.5 + uPass.p0.z);
  let cCenter = safeRgb(textureSample(srcTex, sampLin, in.uv).rgb, 16.0);
  let c0 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(-halfPx.x, -halfPx.y)).rgb, 16.0);
  let c1 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>( halfPx.x, -halfPx.y)).rgb, 16.0);
  let c2 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(-halfPx.x,  halfPx.y)).rgb, 16.0);
  let c3 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>( halfPx.x,  halfPx.y)).rgb, 16.0);
  let outRgb = (cCenter * 4.0 + c0 + c1 + c2 + c3) * 0.125 * uPass.p0.w;
  return vec4<f32>(safeRgb(outRgb, 16.0), 1.0);
}

// Pass 4-6: Dual-Filter Kawase tent upsample (8-tap weighted ring)
@fragment
fn fsKawaseUp(in : FullOut) -> @location(0) vec4<f32> {
  let hp = uPass.p0.xy * (0.5 + uPass.p0.z);
  let d = hp;
  let c0 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x * 2.0, 0.0)).rgb, 16.0);
  let c1 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x,  d.y)).rgb, 16.0) * 2.0;
  let c2 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(0.0,   d.y * 2.0)).rgb, 16.0);
  let c3 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x,  d.y)).rgb, 16.0) * 2.0;
  let c4 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x * 2.0, 0.0)).rgb, 16.0);
  let c5 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>( d.x, -d.y)).rgb, 16.0) * 2.0;
  let c6 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(0.0,  -d.y * 2.0)).rgb, 16.0);
  let c7 = safeRgb(textureSample(srcTex, sampLin, in.uv + vec2<f32>(-d.x, -d.y)).rgb, 16.0) * 2.0;
  let outRgb = (c0 + c1 + c2 + c3 + c4 + c5 + c6 + c7) * (1.0 / 12.0) * uPass.p0.w;
  return vec4<f32>(safeRgb(outRgb, 16.0), 1.0);
}
`;

const COMPOSITE_WGSL = /* wgsl */ `
struct FullOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

struct CompParams {
  p0 : vec4<f32>, // (bloomStrength, chromAmt, flashAmt, impactPulse)
  p1 : vec4<f32>, // (vignetteAmt, exposure, lightBg, saturation)
  p2 : vec4<f32>, // (invW, invH, gammaInv, 0.0)
  p3 : vec4<f32>, // (flashColor.rgb, flashMix)
};

@vertex
fn vsFull(@builtin(vertex_index) vid : u32) -> FullOut {
  var out : FullOut;
  let x = f32((vid & 1u) << 2u) - 1.0;
  let y = f32((vid & 2u) << 1u) - 1.0;
  out.clipPos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

@group(0) @binding(0) var<uniform> uComp : CompParams;
@group(0) @binding(1) var sampLin : sampler;
@group(0) @binding(2) var hdrTex : texture_2d<f32>;
@group(0) @binding(3) var bloomTex : texture_2d<f32>;

fn safeRgb(c : vec3<f32>, maxVal : f32) -> vec3<f32> {
  let nonNeg = select(vec3<f32>(0.0), max(c, vec3<f32>(0.0)), c == c);
  return min(nonNeg, vec3<f32>(maxVal));
}

fn acesFilmic(x : vec3<f32>) -> vec3<f32> {
  let c = max(x, vec3<f32>(0.0));
  let num = c * (2.51 * c + 0.03);
  let den = c * (2.43 * c + 0.59) + 0.14;
  return clamp(num / max(den, vec3<f32>(1e-5)), vec3<f32>(0.0), vec3<f32>(1.0));
}

// Pass 7: HDR + Bloom + Chromatic Aberration + Impact Flash + Vignette + ACES + sRGB
@fragment
fn fsComposite(in : FullOut) -> @location(0) vec4<f32> {
  let centered = in.uv - vec2<f32>(0.5, 0.5);
  let dist2 = dot(centered, centered);
  let impactPulse = clamp(uComp.p0.w, 0.0, 1.0);
  let chromStrength = max(uComp.p0.y, 0.0) * (0.28 + 0.72 * impactPulse);
  let chromOff = centered * (dist2 * chromStrength * 0.045);

  let uvR = clamp(in.uv + chromOff, vec2<f32>(0.001), vec2<f32>(0.999));
  let uvG = in.uv;
  let uvB = clamp(in.uv - chromOff, vec2<f32>(0.001), vec2<f32>(0.999));

  let hdrR = safeRgb(textureSample(hdrTex, sampLin, uvR).rgb, 32.0).r;
  let hdrG = safeRgb(textureSample(hdrTex, sampLin, uvG).rgb, 32.0).g;
  let hdrB = safeRgb(textureSample(hdrTex, sampLin, uvB).rgb, 32.0).b;
  let hdr = vec3<f32>(hdrR, hdrG, hdrB);

  let bloom = safeRgb(textureSample(bloomTex, sampLin, in.uv).rgb, 24.0);
  let bloomStrength = max(uComp.p0.x, 0.0);
  var col = max(hdr + bloom * bloomStrength, vec3<f32>(0.0)) * max(uComp.p1.y, 0.1);

  // Subtle stylized anime impact flash (tight pulse around impactTime)
  let flashMix = clamp(uComp.p3.w, 0.0, 0.85);
  if (flashMix > 0.0005) {
    let flashCol = uComp.p3.rgb;
    col = mix(col, max(col, flashCol), flashMix * 0.65) + flashCol * (flashMix * 0.35);
  }

  // Subtle radial edge vignette (softer on light paper canvas)
  let vigLen = length(centered * vec2<f32>(1.42, 1.0));
  let vigScale = mix(uComp.p1.x, uComp.p1.x * 0.32, clamp(uComp.p1.z, 0.0, 1.0));
  let vig = 1.0 - smoothstep(0.52, 1.28, vigLen) * vigScale;
  col = col * max(vig, 0.0);

  // ACES filmic tone mapping
  var mapped = acesFilmic(col);

  // Gentle saturation retention
  let luma = dot(mapped, vec3<f32>(0.2126, 0.7152, 0.0722));
  mapped = clamp(mix(vec3<f32>(luma), mapped, uComp.p1.w), vec3<f32>(0.0), vec3<f32>(1.0));

  // Linear -> sRGB gamma (1 / 2.2), NaN-safe
  let gammaInv = uComp.p2.z;
  let srgb = pow(max(mapped, vec3<f32>(0.0)), vec3<f32>(gammaInv));
  return vec4<f32>(clamp(srgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
`;

const HDR_FORMAT = 'rgba16float';
const PASS_UNI_BYTES = 32; // 2 * vec4<f32>
const COMP_UNI_BYTES = 64; // 4 * vec4<f32>

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function evalImpactPulse(playTime, impactTime, halfWidth) {
  const dt = Math.abs(playTime - impactTime);
  if (!(dt < halfWidth)) return 0;
  const x = dt / Math.max(halfWidth, 1e-4);
  const s = 1 - x;
  return s * s;
}

export function createPostProcess(device, presentationFormat) {
  const outFormat = presentationFormat || 'bgra8unorm';

  const sampLin = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
  });

  // Explicit bind group layouts (zero layout auto-derivation)
  const singleTexBGL = device.createBindGroupLayout({
    label: 'post_single_tex_bgl',
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    ],
  });

  const compositeBGL = device.createBindGroupLayout({
    label: 'post_composite_bgl',
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    ],
  });

  const singleTexLayout = device.createPipelineLayout({
    label: 'post_single_tex_pl',
    bindGroupLayouts: [singleTexBGL],
  });

  const compositeLayout = device.createPipelineLayout({
    label: 'post_composite_pl',
    bindGroupLayouts: [compositeBGL],
  });

  const postMod = device.createShaderModule({ label: 'post_kawase_wgsl', code: POST_WGSL });
  const compMod = device.createShaderModule({ label: 'post_composite_wgsl', code: COMPOSITE_WGSL });

  const pipeBright = device.createRenderPipeline({
    label: 'post_bright',
    layout: singleTexLayout,
    vertex: { module: postMod, entryPoint: 'vsFull' },
    fragment: {
      module: postMod,
      entryPoint: 'fsBright',
      targets: [{ format: HDR_FORMAT }],
    },
    primitive: { topology: 'triangle-list' },
  });

  const pipeDown = device.createRenderPipeline({
    label: 'post_kawase_down',
    layout: singleTexLayout,
    vertex: { module: postMod, entryPoint: 'vsFull' },
    fragment: {
      module: postMod,
      entryPoint: 'fsKawaseDown',
      targets: [{ format: HDR_FORMAT }],
    },
    primitive: { topology: 'triangle-list' },
  });

  const pipeUpReplace = device.createRenderPipeline({
    label: 'post_kawase_up_replace',
    layout: singleTexLayout,
    vertex: { module: postMod, entryPoint: 'vsFull' },
    fragment: {
      module: postMod,
      entryPoint: 'fsKawaseUp',
      targets: [{ format: HDR_FORMAT }],
    },
    primitive: { topology: 'triangle-list' },
  });

  const pipeUpAdd = device.createRenderPipeline({
    label: 'post_kawase_up_add',
    layout: singleTexLayout,
    vertex: { module: postMod, entryPoint: 'vsFull' },
    fragment: {
      module: postMod,
      entryPoint: 'fsKawaseUp',
      targets: [{
        format: HDR_FORMAT,
        blend: {
          color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
        },
      }],
    },
    primitive: { topology: 'triangle-list' },
  });

  const pipeComposite = device.createRenderPipeline({
    label: 'post_composite',
    layout: compositeLayout,
    vertex: { module: compMod, entryPoint: 'vsFull' },
    fragment: {
      module: compMod,
      entryPoint: 'fsComposite',
      targets: [{ format: outFormat }],
    },
    primitive: { topology: 'triangle-list' },
  });

  // Pre-allocated reusable uniform buffers (one per pass to avoid writeBuffer clobbering)
  const makeUniBuf = (label, bytes) => device.createBuffer({
    label,
    size: bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const uBright = makeUniBuf('post_u_bright', PASS_UNI_BYTES);
  const uDown0 = makeUniBuf('post_u_down0', PASS_UNI_BYTES);
  const uDown1 = makeUniBuf('post_u_down1', PASS_UNI_BYTES);
  const uUp0 = makeUniBuf('post_u_up0', PASS_UNI_BYTES);
  const uUp1 = makeUniBuf('post_u_up1', PASS_UNI_BYTES);
  const uUp2 = makeUniBuf('post_u_up2', PASS_UNI_BYTES);
  const uComp = makeUniBuf('post_u_comp', COMP_UNI_BYTES);

  // Pre-allocated CPU scratch Float32Arrays (zero per-frame heap allocations)
  const dBright = new Float32Array(8);
  const dDown0 = new Float32Array(8);
  const dDown1 = new Float32Array(8);
  const dUp0 = new Float32Array(8);
  const dUp1 = new Float32Array(8);
  const dUp2 = new Float32Array(8);
  const dComp = new Float32Array(16);
  const shakeOut = [0, 0, 0];

  // Mip chain state (reallocated ONLY inside resize when dimensions change)
  let curW = 0;
  let curH = 0;
  let w1 = 0, h1 = 0;
  let w2 = 0, h2 = 0;
  let w3 = 0, h3 = 0;
  let mipGen = 0;

  let mip0 = null, mip0View = null;       // 1/2 res (bright + accumulated upsample)
  let mip1 = null, mip1View = null;       // 1/4 res (down + accumulated upsample)
  let mip2 = null, mip2View = null;       // 1/8 res (deepest Kawase level)
  let bloomFinal = null, bloomFinalView = null; // 1/2 res smoothed tent output

  // Pre-created bind groups for internal mip-to-mip passes
  let bgDown0 = null; // reads mip0 -> writes mip1
  let bgDown1 = null; // reads mip1 -> writes mip2
  let bgUp0 = null;   // reads mip2 -> add-writes mip1
  let bgUp1 = null;   // reads mip1 -> add-writes mip0
  let bgUp2 = null;   // reads mip0 -> writes bloomFinal

  // Cache bind groups per external hdrView (supports single or ping-pong hdrViews without leaking)
  const hdrBgCache = new WeakMap();

  function destroyMips() {
    if (mip0) { mip0.destroy(); mip0 = null; mip0View = null; }
    if (mip1) { mip1.destroy(); mip1 = null; mip1View = null; }
    if (mip2) { mip2.destroy(); mip2 = null; mip2View = null; }
    if (bloomFinal) { bloomFinal.destroy(); bloomFinal = null; bloomFinalView = null; }
    bgDown0 = null;
    bgDown1 = null;
    bgUp0 = null;
    bgUp1 = null;
    bgUp2 = null;
  }

  function createMipTarget(label, w, h) {
    const tex = device.createTexture({
      label,
      size: [w, h],
      format: HDR_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    return { tex, view: tex.createView() };
  }

  function makeSingleBG(label, uBuf, view) {
    return device.createBindGroup({
      label,
      layout: singleTexBGL,
      entries: [
        { binding: 0, resource: { buffer: uBuf } },
        { binding: 1, resource: sampLin },
        { binding: 2, resource: view },
      ],
    });
  }

  function makeCompBG(hdrView, bloomView) {
    return device.createBindGroup({
      label: 'post_bg_comp',
      layout: compositeBGL,
      entries: [
        { binding: 0, resource: { buffer: uComp } },
        { binding: 1, resource: sampLin },
        { binding: 2, resource: hdrView },
        { binding: 3, resource: bloomView },
      ],
    });
  }

  function resize(w, h) {
    const nw = Math.max(2, Math.floor(Number.isFinite(w) ? w : 2));
    const nh = Math.max(2, Math.floor(Number.isFinite(h) ? h : 2));
    if (nw === curW && nh === curH && mip0 !== null) return;

    destroyMips();

    curW = nw;
    curH = nh;
    w1 = Math.max(1, Math.floor(curW * 0.5));
    h1 = Math.max(1, Math.floor(curH * 0.5));
    w2 = Math.max(1, Math.floor(curW * 0.25));
    h2 = Math.max(1, Math.floor(curH * 0.25));
    w3 = Math.max(1, Math.floor(curW * 0.125));
    h3 = Math.max(1, Math.floor(curH * 0.125));

    const m0 = createMipTarget('post_mip0_half', w1, h1);
    const m1 = createMipTarget('post_mip1_quarter', w2, h2);
    const m2 = createMipTarget('post_mip2_eighth', w3, h3);
    const mf = createMipTarget('post_bloom_final_half', w1, h1);

    mip0 = m0.tex; mip0View = m0.view;
    mip1 = m1.tex; mip1View = m1.view;
    mip2 = m2.tex; mip2View = m2.view;
    bloomFinal = mf.tex; bloomFinalView = mf.view;

    bgDown0 = makeSingleBG('post_bg_down0', uDown0, mip0View);
    bgDown1 = makeSingleBG('post_bg_down1', uDown1, mip1View);
    bgUp0 = makeSingleBG('post_bg_up0', uUp0, mip2View);
    bgUp1 = makeSingleBG('post_bg_up1', uUp1, mip1View);
    bgUp2 = makeSingleBG('post_bg_up2', uUp2, mip0View);

    mipGen++;
  }

  function getHdrBindGroups(hdrView) {
    let entry = hdrBgCache.get(hdrView);
    if (!entry || entry.mipGen !== mipGen) {
      entry = {
        mipGen,
        bgBright: makeSingleBG('post_bg_bright', uBright, hdrView),
        bgComp: makeCompBG(hdrView, bloomFinalView),
      };
      hdrBgCache.set(hdrView, entry);
    }
    return entry;
  }

  // Reusable render pass descriptors (avoid creating objects inside render())
  const passClearDesc = {
    colorAttachments: [{
      view: null,
      loadOp: 'clear',
      storeOp: 'store',
      clearValue: { r: 0, g: 0, b: 0, a: 1 },
    }],
  };

  const passLoadDesc = {
    colorAttachments: [{
      view: null,
      loadOp: 'load',
      storeOp: 'store',
    }],
  };

  function runSinglePass(encoder, pipeline, bindGroup, targetView, useLoad) {
    const desc = useLoad ? passLoadDesc : passClearDesc;
    desc.colorAttachments[0].view = targetView;
    const pass = encoder.beginRenderPass(desc);
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3, 1, 0, 0);
    pass.end();
  }

  function render(encoder, hdrView, outView, params) {
    if (!mip0) {
      resize(1280, 720);
    }

    const p = params || {};
    const bloomMul = Number.isFinite(p.bloomMul) ? Math.max(0.0, p.bloomMul) : 1.0;
    const bloomStrength = (Number.isFinite(p.bloomStrength) ? p.bloomStrength : 0.65) * bloomMul;
    const bloomThreshold = Number.isFinite(p.bloomThreshold) ? p.bloomThreshold : 0.9;
    const bloomKnee = Number.isFinite(p.bloomKnee) ? p.bloomKnee : 0.5;
    const exposure = Number.isFinite(p.exposure) ? Math.max(0.1, p.exposure) : 1.0;
    const impactTime = Number.isFinite(p.impactTime) ? p.impactTime : 0.16;
    const flashAmt = Number.isFinite(p.flashAmt) ? p.flashAmt : 0.0;
    const chromAmt = Number.isFinite(p.chromAmt) ? p.chromAmt : 0.0;
    const playTime = Number.isFinite(p.playTime) ? p.playTime : 0.0;
    const lightBg = p.lightBg ? 1.0 : 0.0;

    // Chromatic impact envelope (~0.18s) and crisp 1-frame stylized anime flash (~0.028s)
    const impactPulse = evalImpactPulse(playTime, impactTime, 0.18);
    const flashPulse = evalImpactPulse(playTime, impactTime, 0.028);
    const flashMix = clamp01(flashAmt * flashPulse);

    // Update uniform buffers before encoding render passes
    dBright[0] = bloomThreshold;
    dBright[1] = bloomKnee;
    dBright[2] = lightBg;
    dBright[3] = 16.0;
    dBright[4] = 1.0 / curW;
    dBright[5] = 1.0 / curH;
    dBright[6] = 0.0;
    dBright[7] = 0.0;
    device.queue.writeBuffer(uBright, 0, dBright);

    dDown0[0] = 1.0 / w1; dDown0[1] = 1.0 / h1; dDown0[2] = 0.5; dDown0[3] = 1.0;
    device.queue.writeBuffer(uDown0, 0, dDown0);

    dDown1[0] = 1.0 / w2; dDown1[1] = 1.0 / h2; dDown1[2] = 1.0; dDown1[3] = 1.0;
    device.queue.writeBuffer(uDown1, 0, dDown1);

    // Additive tent upsamples (weighted slightly below 1.0 to keep broad halos lush without blowout)
    dUp0[0] = 1.0 / w3; dUp0[1] = 1.0 / h3; dUp0[2] = 1.0; dUp0[3] = 0.85;
    device.queue.writeBuffer(uUp0, 0, dUp0);

    dUp1[0] = 1.0 / w2; dUp1[1] = 1.0 / h2; dUp1[2] = 0.75; dUp1[3] = 0.70;
    device.queue.writeBuffer(uUp1, 0, dUp1);

    dUp2[0] = 1.0 / w1; dUp2[1] = 1.0 / h1; dUp2[2] = 0.35; dUp2[3] = 0.60;
    device.queue.writeBuffer(uUp2, 0, dUp2);

    dComp[0] = bloomStrength;
    dComp[1] = chromAmt;
    dComp[2] = flashAmt;
    dComp[3] = impactPulse;
    dComp[4] = 0.24; // subtle matte vignette
    dComp[5] = exposure;
    dComp[6] = lightBg;
    dComp[7] = 1.05; // slight saturation preserve
    dComp[8] = 1.0 / curW;
    dComp[9] = 1.0 / curH;
    dComp[10] = 1.0 / 2.2;
    dComp[11] = 0.0;
    dComp[12] = 1.0;
    dComp[13] = 0.98;
    dComp[14] = 0.94;
    dComp[15] = flashMix;
    device.queue.writeBuffer(uComp, 0, dComp);

    const { bgBright, bgComp } = getHdrBindGroups(hdrView);

    // Pass 1: Bright-pass threshold -> 1/2 res (mip0)
    runSinglePass(encoder, pipeBright, bgBright, mip0View, false);

    // Pass 2-3: Dual Kawase downsample chain (1/2 -> 1/4 -> 1/8)
    runSinglePass(encoder, pipeDown, bgDown0, mip1View, false);
    runSinglePass(encoder, pipeDown, bgDown1, mip2View, false);

    // Pass 4-6: Dual Kawase tent upsample chain (1/8 -> 1/4 -> 1/2 additive, then 1/2 soften)
    runSinglePass(encoder, pipeUpAdd, bgUp0, mip1View, true);
    runSinglePass(encoder, pipeUpAdd, bgUp1, mip0View, true);
    runSinglePass(encoder, pipeUpReplace, bgUp2, bloomFinalView, false);

    // Pass 7: Final Composite (HDR + bloom + CA + vignette + flash + ACES + gamma)
    runSinglePass(encoder, pipeComposite, bgComp, outView, false);
  }

  function getCameraShakeOffset(playTime, params) {
    const p = params || {};
    const t = Number.isFinite(playTime) ? playTime : (Number.isFinite(p.playTime) ? p.playTime : 0);
    const impactTime = Number.isFinite(p.impactTime) ? p.impactTime : 0.16;
    const shakeAmp = Number.isFinite(p.shakeAmp) ? p.shakeAmp : 0;

    const dt = t - impactTime;
    if (shakeAmp <= 0 || dt < 0 || dt > 0.45) {
      shakeOut[0] = 0;
      shakeOut[1] = 0;
      shakeOut[2] = 0;
      return shakeOut;
    }

    const attack = dt < 0.015 ? dt / 0.015 : 1.0;
    const env = attack * Math.exp(-dt * 11.5) * shakeAmp;
    shakeOut[0] = (Math.sin(t * 97.3) + 0.5 * Math.sin(t * 173.1)) * env * 0.12;
    shakeOut[1] = (Math.cos(t * 113.7) + 0.5 * Math.sin(t * 191.9)) * env * 0.09;
    shakeOut[2] = Math.sin(t * 83.5) * env * 0.04;
    return shakeOut;
  }

  function destroy() {
    destroyMips();
    uBright.destroy();
    uDown0.destroy();
    uDown1.destroy();
    uUp0.destroy();
    uUp1.destroy();
    uUp2.destroy();
    uComp.destroy();
  }

  return { resize, render, getCameraShakeOffset, destroy };
}
