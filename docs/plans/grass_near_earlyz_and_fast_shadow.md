# Grass Near Early-Z Restoration & 1-Tap Fast Shadow Plan

## Objective & Scope
Reduce GPU fragment workload, overdraw, and ALU/texture-fetch pressure in the `Main` pass (`foliage:grassNear`) on `toram_v2_webgpu.html` without adding extra draw calls, compute buffers, or breaking anime cel-shading parity:
1. Restore **100% Hardware Early-Z** on `GrassNearPipeline` by removing `discard` from `WGSL.grassNear` `fsMain` and replacing the `36m..48m` IGN dither cross-fade with smooth vertex height/width tapering in `vsMain`.
2. Replace `evalDirShadowPCF` (3×3 9-tap, up to 18 taps at cascade borders) on `grassNear` with a dedicated **1-tap hardware bilinear PCF** helper (`evalGrassDirShadowFast`) active within `<= 24m`, fading smoothly into the pre-baked `tSceneShadow` map beyond `18m..24m`.

## Verified Codebase Findings
- Target file: `/working_dir/c_d1e29e9af621fa26/artifacts/file_generation/ttl=63d/output/toram_v2_webgpu.html`
- `WGSL.grassNear` (`fsMain` lines 706–709) executes `if (in.lodFade < 0.999) { let dith = ignDither(in.clipPos.xy); if (in.lodFade < dith) { discard; } }`. The presence of `discard` in `fsMain` disables Hardware Early-Z across all `grassNear` fragments (including `<= 36m`), forcing full fragment shading on occluded blades.
- `WGSL.grassNear` (`fsMain` line 713) calls `evalDirShadowPCF(in.worldPos, N)`, executing a 9-tap 3×3 PCF loop on Cascade 0 (and a second 9-tap loop on Cascade 1 near the Cascade 0 boundary).
- `GrassNearPipeline` uses `depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" }` and `cullMode: "none"`.
- `tSceneShadow` (512×512 baked static scene shadow map) is already sampled by `grassNear` for macro tree/terrain shadows.

## Detailed Changes
1. **`WGSL.grassNear` — `vsMain`**:
   - Multiply `lp.y` by `mix(0.02, 1.0, lodFade)` and `lp.x`/`lp.z` by `mix(0.45, 1.0, lodFade)` so blades smoothly sink beneath the terrain/far-grass billboard layer across `36m..48m` with zero popping and zero `1×` stippling artifacts under `SMAA+RCAS`.
2. **`WGSL.grassNear` — `evalGrassDirShadowFast`**:
   - Add a dedicated `evalGrassDirShadowFast(worldPos : vec3<f32>, worldNormal : vec3<f32>) -> f32` helper using explicit `if/else` for Cascade 0 vs. Cascade 1 matrix projection (avoiding `select()` on `mat4x4<f32>`).
   - Early-out to `1.0` when `strength <= 0.001`, `camDistSq > 576.0` (`> 24m`), or outside the shadow bounding cylinder.
   - Sample a single hardware-filtered comparison tap via `textureSampleCompareLevel(dirShadowMap, dirShadowSamp, uvRaw, layerIdx, zRef)` and fade smoothly from `18m` to `24m` (`distFade`) into `tSceneShadow`.
3. **`WGSL.grassNear` — `fsMain`**:
   - Remove the `if (in.lodFade < 0.999) { ... discard; }` block completely.
   - Replace `evalDirShadowPCF(in.worldPos, N)` with `evalGrassDirShadowFast(in.worldPos, N)`.

## Invariants & Edge Cases
- No `discard` remains in `WGSL.grassNear`'s `fsMain` entry point.
- No `mat4x4` passed to WGSL `select()`.
- `textureSampleCompareLevel` requires no implicit derivatives and is legal in non-uniform control flow.
- `evalDirShadowPCF` remains unchanged for terrain, characters, and props.
- Zero changes to `GPUBindGroupLayout` / `GPUPipelineLayout` (`layout: "auto"` remains `0`).

## Verification Checklist
- [x] `WGSL.grassNear` `fsMain` contains `0` `discard` statements and calls `evalGrassDirShadowFast`.
- [x] `evalGrassDirShadowFast` contains `0` `for` loops and `1` `textureSampleCompareLevel` call.
- [x] All `<script>` blocks pass `node --check`.
- [x] `layout: "auto"` count remains `0`.
- [x] Present updated `toram_v2_webgpu.html` in Canvas via `google:show_file`.
