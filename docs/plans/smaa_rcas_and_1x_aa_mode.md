# SMAA 1x + RCAS and 1x Anti-Aliasing Mode Plan

## Objective and Scope
Add a WebGPU-safe, zero-external-LUT **SMAA 1x + AMD FSR 1.0 RCAS** anti-aliasing mode alongside **4x MSAA** and **No AA (`off`)** in `toram_v2_webgpu.html`, allowing the main render pass and depth buffer to drop cleanly to `sampleCount = 1` when `aaMode !== "msaa4"`.

- **Modes**: `"msaa4"` (default, hardware 4x MSAA), `"smaa_rcas"` (1x main pass + perceptual-LDR analytical SMAA 1x + FSR 1.0 RCAS), `"off"` (1x main pass, no post-process AA).
- **Selection mechanism**: Startup mode via `?aa=msaa4|smaa_rcas|off` URL query parameter or `localStorage["toram_aa_mode"]`, switched via HUD button `#btn-aa-mode` with clean page reload (zero duplicate 1x/4x pipelines).
- **Workspace note**: Executed against the Cloud VM Canvas preview copy `toram_v2_webgpu.html` while desktop `DESKTOP-3BVRC6V` is disconnected; source modules under `toram_v2_src/` can be synced later.

## Verified Codebase Findings
1. **`sampleCount` & Main Render Pass**:
   - Hardcoded `const sampleCount = 4;` at line `7236`.
   - All **38 render pipelines** and **`SkyRenderBundle`** (`device.createRenderBundleEncoder`, line `14843`) already derive `sampleCount` dynamically from `gpu.sampleCount` / `msaaCount`.
   - `alphaToCoverageEnabled` appears on only 2 pipelines (`OctahedralImpostorWGSL` line `9966`, `GrassFarPipeline` line `15303`) and both already guard with `gpu.sampleCount > 1`.
   - `resize()` (lines `7249-7310`) and `colorAttach` (lines `8856-8870`) already handle `sampleCount <= 1` cleanly (omitting `msaaColorTex` and `resolveTarget`, using `storeOp: "store"`).
   - Zero `layout: "auto"` pipelines exist across the file.
2. **Only Hard Blocker for `sampleCount === 1`**:
   - `WGSL.hizPyramid` binds `@group(0) @binding(1) var msaaDepth : texture_depth_multisampled_2d;` with a hardcoded 4-sample loop in `csResolveMsaaDepth`.
   - `createHiZOcclusionSystem` (`resolveBGL`, line `11074`) hardcodes `multisampled: true`. Binding a `sampleCount: 1` depth texture here causes a WebGPU validation error.
3. **Existing Post-Processing & RCAS**:
   - `createHdrPostProcessSystem` (`WGSL.hdrPostProcess`) already implements single-pass **AMD FSR 1.0 RCAS** with anti-ringing neighborhood clamp inside `fsComposite` (defaulting to `0.34` when `renderScale < 0.98`, else `0.0`).
   - Existing `fwidth()` usage is already present in `grassNear`, `grassFar`, `wildWheat`, and `octahedralImpostor`.

## Planned Changes
1. **Startup AA Mode & `sampleCount`**:
   - Resolve `aaMode` (`"msaa4"` | `"smaa_rcas"` | `"off"`) from `URLSearchParams` (`?aa=`) then `localStorage` (`"toram_aa_mode"`), defaulting to `"msaa4"`.
   - Set `const sampleCount = (aaMode === "msaa4") ? 4 : 1;`.
   - Expose `aaMode` on `gpu` (`gpu.aaMode`) plus `window.__AA_MODE__`, `window.getAAMode()`, and `window.setAAMode(mode)`.
2. **Single-Sample Hi-Z Resolve (`WGSL.hizPyramid1x`)**:
   - Add `WGSL.hizPyramid1x` replacing `texture_depth_multisampled_2d` with `texture_depth_2d` and `csResolveDepth1x` using `textureLoad(singleDepth, cXX, 0)`.
   - In `createHiZOcclusionSystem(gpu)`, select `multisampled: gpu.sampleCount > 1`, the matching WGSL module, and entry point (`csResolveMsaaDepth` vs `csResolveDepth1x`) with explicit `GPUBindGroupLayout` and `GPUPipelineLayout`.
3. **SMAA 1x + RCAS Post-Processing (`WGSL.smaaRcas`)**:
   - When `gpu.aaMode === "smaa_rcas"` and `enabled === true`:
     - Pass 4 (`tonemapPipe`): render tone-mapped HDR + Bloom (no vignette yet, RCAS off) into `tonemapTex` (`rgba8unorm`, full resolution, 1x).
     - Pass 5 (`smaaEdgePipe`): luma-based horizontal/vertical edge detection with local contrast adaptation on perceptual LDR `[0, 1]` into `smaaEdgeTex` (`rg8unorm`, full resolution).
     - Pass 6 (`smaaBlendRcasPipe`): analytical edge-directed SMAA 1x run-length search (up to ±10 px along horizontal/vertical edge axis with crossing guard to preserve crisp cel-shade intersections) + bilinear subpixel blend + single-pass FSR 1.0 RCAS (`0.24` native / `0.36` when `renderScale < 0.98`) + subtle radial vignette into `swapchainView`.
   - When `aaMode !== "smaa_rcas"`, keep the original 4-pass HDR path untouched (zero extra texture/pass cost).
4. **HUD Control & Telemetry**:
   - Add `#btn-aa-mode` pill button in Render controls cycling `msaa4 -> smaa_rcas -> off -> msaa4`.
   - Update `drs-val` telemetry `aaTag` to show `4× MSAA`, `SMAA+RCAS`, or `No AA`.

## Invariants, Edge Cases, and Fallbacks
- All new pipelines use explicit `GPUBindGroupLayout` and `GPUPipelineLayout` (no `layout: "auto"`).
- All uniform structs use `vec4<f32>` alignment (16-byte multiples) and dedicated buffers per pass.
- No reserved WGSL identifiers (`meta`, `self`, `ref`, `type`, `override`), no `@builtin(position)` redeclaration in fragment inputs, and guarded `pow(max(0.0001, x), y)` if used.
- SMAA edge detection runs on perceptual tone-mapped LDR (`[0, 1]`), never raw HDR, to keep dark ink outlines and bright sky edges uniformly detected.
- Timestamp write index handling on the final pass preserves profiler compatibility when `timestampWrites` is passed.

## Verification Checklist
- [x] Audit `sampleCount`, all 38 `multisample:` blocks, Hi-Z resolve, and HDR post-process chain.
- [x] Apply edits to `toram_v2_webgpu.html` (`2,439,591` bytes).
- [x] Verify JavaScript syntax with `node --check` on all extracted `<script>` blocks (`Script 0: PASS`, `Script 1: PASS`).
- [x] Audit WGSL hygiene (`layout: "auto"`: `0`, `hizPyramid1x: PASS`, `smaaRcas: PASS`).
- [x] Present updated `toram_v2_webgpu.html` in Canvas via `google:show_file`.
