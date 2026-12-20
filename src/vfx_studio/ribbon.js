// src/vfx_studio/ribbon.js
// 4x Catmull-Rom Blade-Tip Ribbon Trail Renderer for Animated Hero Dummy
// Pure WebGPU ES module — explicit GPUBindGroupLayout only, strictly 16-byte aligned WGSL uniforms.

import { getDummyBladePose, STAGE_ANIM_DURATION } from './stage.js';

const BASE_SAMPLES = 14;
const CATMULL_SUBDIV = 4;
const RIB_COUNT = (BASE_SAMPLES - 1) * CATMULL_SUBDIV + 1; // 53 rib pairs
const VERT_COUNT = RIB_COUNT * 2;                          // 106 vertices (triangle-strip)
const VERT_FLOATS = 5;                                     // position.xyz (3) + uv.xy (2)
const VERT_STRIDE = VERT_FLOATS * 4;                       // 20 bytes
const RIBBON_VB_BYTES = VERT_COUNT * VERT_STRIDE;          // 2120 bytes

// Uniform layout (112 bytes, strictly 16-byte aligned):
//  0..15  viewProj  (mat4x4<f32>, 64B)
// 16..19  colorCore (vec4<f32>: rgb = core color, w = intensity)
// 20..23  colorEdge (vec4<f32>: rgb = outer edge color, w = alpha)
// 24..27  params    (vec4<f32>: x = time, y = rampFade, z = trailWindow, w = 0)
const RIBBON_UNI_FLOATS = 28;
const RIBBON_UNI_BYTES = RIBBON_UNI_FLOATS * 4;

const DEFAULT_TRAIL_WINDOW = 0.22;
const DEFAULT_COLOR = [0.95, 0.58, 0.28];

const RIBBON_WGSL = /* wgsl */ `
struct RibbonUni {
  viewProj  : mat4x4<f32>,
  colorCore : vec4<f32>, // rgb = core tint, w = intensity
  colorEdge : vec4<f32>, // rgb = outer blade edge tint, w = alpha
  params    : vec4<f32>, // x = time, y = rampFade, z = trailWindow, w = unused
};

@group(0) @binding(0) var<uniform> uRibbon : RibbonUni;

struct RibbonIn {
  @location(0) position : vec3<f32>,
  @location(1) uv       : vec2<f32>, // u = age 0(head)..1(tail), v = 0(base)..1(tip)
};

struct RibbonOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv       : vec2<f32>,
  @location(1) worldPos : vec3<f32>,
};

fn hash21(p : vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(127.1, 311.7));
  q = q + dot(q, q + 34.53);
  return fract(q.x * q.y);
}

fn vnoise(p : vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn streakEnergy(u : f32, v : f32, t : f32) -> f32 {
  // Elongated speedline streaks flowing from head (u=0) toward tail (u=1)
  let flowA = vec2<f32>(u * 4.5 - t * 6.5, v * 11.0);
  let flowB = vec2<f32>(u * 9.5 - t * 11.0 + 3.7, v * 22.0 + 1.9);
  let nA = vnoise(flowA);
  let nB = vnoise(flowB);
  let lines = 0.55 * nA + 0.45 * nB;
  let sharp = smoothstep(0.24, 0.86, lines);
  return 0.52 + 0.68 * sharp;
}

@vertex
fn vsRibbon(inp : RibbonIn) -> RibbonOut {
  var out : RibbonOut;
  out.clipPos = uRibbon.viewProj * vec4<f32>(inp.position, 1.0);
  out.uv = inp.uv;
  out.worldPos = inp.position;
  return out;
}

@fragment
fn fsRibbon(inp : RibbonOut) -> @location(0) vec4<f32> {
  let u = clamp(inp.uv.x, 0.0, 1.0);
  let v = clamp(inp.uv.y, 0.0, 1.0);
  let t = uRibbon.params.x;
  let rampFade = clamp(uRibbon.params.y, 0.0, 1.0);
  let intensity = max(uRibbon.colorCore.w, 0.0);
  let alpha = clamp(uRibbon.colorEdge.w, 0.0, 2.0);

  // Smooth head & tail age envelope
  let headFade = smoothstep(0.0, 0.06, u);
  let tailCurve = clamp(1.0 - u, 0.0, 1.0);
  let tailFade = tailCurve * tailCurve * (1.0 - smoothstep(0.68, 1.0, u) * 0.35);

  // Blade-width profile: soft base feather + sharp outer blade edge
  let baseFeather = smoothstep(0.0, 0.16, v);
  let tipClamp = 1.0 - smoothstep(0.97, 1.0, v);
  let edgeMask = smoothstep(0.55, 1.0, v);
  let razorTip = smoothstep(0.84, 0.985, v) * tipClamp;

  // Procedural streak energy along u with progressive tail breakup
  let streak = streakEnergy(u, v, t);
  let tailErode = smoothstep(u * 0.65 - 0.12, u * 0.65 + 0.28, streak * 0.72 + edgeMask * 0.42);

  // Subtle dark-to-bright core gradient from hilt (v=0) to blade edge (v=1)
  let coreGrad = mix(0.22, 1.0, pow(v, 1.35));
  let bodyCol = mix(uRibbon.colorCore.rgb * 0.38, uRibbon.colorCore.rgb, coreGrad);
  let edgeCol = mix(bodyCol, uRibbon.colorEdge.rgb, edgeMask);
  let hotCore = mix(uRibbon.colorEdge.rgb, vec3<f32>(1.0, 0.98, 0.95), 0.65);

  // Soft floor safety fade near y = -0.60
  let gFade = smoothstep(-0.66, -0.56, inp.worldPos.y);

  let envelope = headFade * tailFade * baseFeather * tipClamp * gFade * rampFade;
  let density = clamp((0.36 + 0.64 * edgeMask) * streak * tailErode + razorTip * 0.65, 0.0, 1.5);
  let finalAlpha = clamp(envelope * density * alpha, 0.0, 1.0);

  if (finalAlpha < 0.003) {
    discard;
  }

  let hdrCol = (edgeCol * (0.65 + 0.75 * streak) + hotCore * (razorTip * 1.35 + edgeMask * 0.32)) * intensity;
  return vec4<f32>(max(hdrCol, vec3<f32>(0.0)) * finalAlpha, finalAlpha);
}
`;

function catmullRom(p0, p1, p2, p3, s) {
  const s2 = s * s;
  const s3 = s2 * s;
  return 0.5 * (
    (2.0 * p1) +
    (-p0 + p2) * s +
    (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * s2 +
    (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * s3
  );
}

function fin(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * Creates a 4x Catmull-Rom blade-tip ribbon trail renderer for the animated hero dummy.
 *
 * @param {GPUDevice} device
 * @param {GPUTextureFormat} [hdrFormat='rgba16float']
 * @param {GPUTextureFormat} [depthFormat='depth24plus']
 * @returns {{ draw(rp: GPURenderPassEncoder, viewProj: Float32Array|number[], opts?: object): void, destroy(): void }}
 */
export function createBladeRibbonRenderer(device, hdrFormat = 'rgba16float', depthFormat = 'depth24plus') {
  const colorFmt = hdrFormat || 'rgba16float';
  const depthFmt = depthFormat || 'depth24plus';

  const ribbonBGL = device.createBindGroupLayout({
    label: 'blade_ribbon_bgl',
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'uniform' },
      },
    ],
  });

  const ribbonLayout = device.createPipelineLayout({
    label: 'blade_ribbon_pl',
    bindGroupLayouts: [ribbonBGL],
  });

  const shaderMod = device.createShaderModule({
    label: 'blade_ribbon_wgsl',
    code: RIBBON_WGSL,
  });

  const pipeline = device.createRenderPipeline({
    label: 'blade_ribbon_pipe',
    layout: ribbonLayout,
    vertex: {
      module: shaderMod,
      entryPoint: 'vsRibbon',
      buffers: [
        {
          arrayStride: VERT_STRIDE,
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x2' },
          ],
        },
      ],
    },
    fragment: {
      module: shaderMod,
      entryPoint: 'fsRibbon',
      targets: [
        {
          format: colorFmt,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
          },
        },
      ],
    },
    primitive: {
      topology: 'triangle-strip',
      cullMode: 'none',
    },
    depthStencil: {
      format: depthFmt,
      depthWriteEnabled: false,
      depthCompare: 'less-equal',
    },
  });

  const vertexBuffer = device.createBuffer({
    label: 'blade_ribbon_vb',
    size: RIBBON_VB_BYTES,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
  });

  const uniformBuffer = device.createBuffer({
    label: 'blade_ribbon_uni',
    size: RIBBON_UNI_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const bindGroup = device.createBindGroup({
    label: 'blade_ribbon_bg',
    layout: ribbonBGL,
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } },
    ],
  });

  // Preallocated scratch buffers to avoid per-frame GC churn
  const basePts = new Float32Array(BASE_SAMPLES * 3);
  const tipPts = new Float32Array(BASE_SAMPLES * 3);
  const verts = new Float32Array(VERT_COUNT * VERT_FLOATS);
  const uniData = new Float32Array(RIBBON_UNI_FLOATS);

  /**
   * Draws the Catmull-Rom blade ribbon trail for the current animation timestamp.
   * Fast no-op when animMode === 'idle' or t <= 0.01.
   *
   * @param {GPURenderPassEncoder} rp
   * @param {Float32Array|number[]} viewProj
   * @param {{
   *   t?: number,
   *   animMode?: 'idle'|'slash'|'spin'|'dive',
   *   color?: [number, number, number],
   *   colorCore?: [number, number, number],
   *   colorEdge?: [number, number, number],
   *   intensity?: number,
   *   alpha?: number,
   *   trailWindow?: number,
   * }} [opts]
   */
  function draw(rp, viewProj, opts) {
    if (!rp || !viewProj || !opts) return;

    const animMode = opts.animMode || 'idle';
    const rawT = fin(opts.t !== undefined ? opts.t : opts.time, 0);
    if (animMode === 'idle' || rawT <= 0.01) return;

    const intensity = Math.max(fin(opts.intensity, 2.2), 0);
    const alpha = Math.max(Math.min(fin(opts.alpha, 0.9), 2.0), 0);
    if (intensity <= 0.001 || alpha <= 0.001) return;

    const trailWindow = Math.max(fin(opts.trailWindow, DEFAULT_TRAIL_WINDOW), 0.01);
    const tHead = Math.min(Math.max(rawT, 0), STAGE_ANIM_DURATION);
    const tTail = Math.max(0, tHead - trailWindow);
    const span = tHead - tTail;
    if (span <= 1e-4) return;

    // 1. Sample 14 base blade poses across [max(0, t - trailWindow), t]
    let tipArcLen = 0;
    for (let i = 0; i < BASE_SAMPLES; i++) {
      const frac = i / (BASE_SAMPLES - 1);
      const sampleT = Math.max(0, tHead - frac * span);
      const pose = getDummyBladePose(sampleT, animMode);
      const k = i * 3;
      basePts[k] = pose.base[0];
      basePts[k + 1] = pose.base[1];
      basePts[k + 2] = pose.base[2];
      tipPts[k] = pose.tip[0];
      tipPts[k + 1] = pose.tip[1];
      tipPts[k + 2] = pose.tip[2];
      if (i > 0) {
        const dx = tipPts[k] - tipPts[k - 3];
        const dy = tipPts[k + 1] - tipPts[k - 2];
        const dz = tipPts[k + 2] - tipPts[k - 1];
        tipArcLen += Math.hypot(dx, dy, dz);
      }
    }

    // Skip degenerate zero-motion ribbon
    if (tipArcLen < 0.004) return;

    // 2. 4x Catmull-Rom subdivision into 53 smooth rib pairs (106 triangle-strip verts)
    let vOff = 0;
    const invRibMax = 1.0 / (RIB_COUNT - 1);
    let ribIdx = 0;

    for (let seg = 0; seg < BASE_SAMPLES - 1; seg++) {
      const i0 = Math.max(0, seg - 1) * 3;
      const i1 = seg * 3;
      const i2 = (seg + 1) * 3;
      const i3 = Math.min(BASE_SAMPLES - 1, seg + 2) * 3;
      const subEnd = seg === BASE_SAMPLES - 2 ? CATMULL_SUBDIV : CATMULL_SUBDIV - 1;

      for (let sub = 0; sub <= subEnd; sub++) {
        const s = sub / CATMULL_SUBDIV;
        const u = ribIdx * invRibMax;

        // Base vertex (v = 0)
        verts[vOff++] = catmullRom(basePts[i0], basePts[i1], basePts[i2], basePts[i3], s);
        verts[vOff++] = catmullRom(basePts[i0 + 1], basePts[i1 + 1], basePts[i2 + 1], basePts[i3 + 1], s);
        verts[vOff++] = catmullRom(basePts[i0 + 2], basePts[i1 + 2], basePts[i2 + 2], basePts[i3 + 2], s);
        verts[vOff++] = u;
        verts[vOff++] = 0.0;

        // Tip vertex (v = 1)
        verts[vOff++] = catmullRom(tipPts[i0], tipPts[i1], tipPts[i2], tipPts[i3], s);
        verts[vOff++] = catmullRom(tipPts[i0 + 1], tipPts[i1 + 1], tipPts[i2 + 1], tipPts[i3 + 1], s);
        verts[vOff++] = catmullRom(tipPts[i0 + 2], tipPts[i1 + 2], tipPts[i2 + 2], tipPts[i3 + 2], s);
        verts[vOff++] = u;
        verts[vOff++] = 1.0;

        ribIdx++;
      }
    }

    // 3. Pack uniforms (112 bytes, 16-byte aligned)
    for (let i = 0; i < 16; i++) {
      uniData[i] = fin(viewProj[i], 0);
    }

    const baseColor = opts.color && opts.color.length >= 3 ? opts.color : DEFAULT_COLOR;
    const r = fin(baseColor[0], DEFAULT_COLOR[0]);
    const g = fin(baseColor[1], DEFAULT_COLOR[1]);
    const b = fin(baseColor[2], DEFAULT_COLOR[2]);

    const cCore = opts.colorCore && opts.colorCore.length >= 3
      ? opts.colorCore
      : [r * 0.62, g * 0.62, b * 0.62];
    const cEdge = opts.colorEdge && opts.colorEdge.length >= 3
      ? opts.colorEdge
      : [Math.min(1.6, r * 1.18 + 0.20), Math.min(1.6, g * 1.18 + 0.20), Math.min(1.6, b * 1.18 + 0.20)];

    // Smooth entry ramp when t is just past 0.01s
    const rampFade = Math.min(1.0, Math.max(0.0, (rawT - 0.01) / 0.05));

    uniData[16] = fin(cCore[0], 0.5);
    uniData[17] = fin(cCore[1], 0.35);
    uniData[18] = fin(cCore[2], 0.2);
    uniData[19] = intensity;

    uniData[20] = fin(cEdge[0], 1.0);
    uniData[21] = fin(cEdge[1], 0.8);
    uniData[22] = fin(cEdge[2], 0.55);
    uniData[23] = alpha;

    uniData[24] = tHead;
    uniData[25] = rampFade;
    uniData[26] = trailWindow;
    uniData[27] = 0.0;

    device.queue.writeBuffer(vertexBuffer, 0, verts);
    device.queue.writeBuffer(uniformBuffer, 0, uniData);

    rp.setPipeline(pipeline);
    rp.setBindGroup(0, bindGroup);
    rp.setVertexBuffer(0, vertexBuffer);
    rp.draw(VERT_COUNT, 1, 0, 0);
  }

  function destroy() {
    vertexBuffer.destroy();
    uniformBuffer.destroy();
  }

  return { draw, destroy };
}
