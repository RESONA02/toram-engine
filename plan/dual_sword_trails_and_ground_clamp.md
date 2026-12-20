# Engineering Plan: Dual-Sword Simultaneous Ribbon Trails & Left-Blade Ground Clamp

## 1. Objective & Scope

Add simultaneous, zero-allocation dual-blade ribbon trails and independent ground-clamp tracking for **Kirito's Dual Swords**:
- **Right Hand (`Elucidator`, `1.08 m`)**: Silver-white ribbon trail (`[0.88, 0.92, 0.97]`) anchored to `swordBaseWorld` / `swordTipWorld`.
- **Left Hand (`Dark Repulser`, `1.06 m`)**: Moonlight teal/cyan ribbon trail (`[0.15, 0.88, 0.86]`) anchored to `swordBaseWorldL` / `swordTipWorldL`, plus symmetric terrain ground-clamp so the left crystal blade never clips beneath slopes or during crouching spins/dives.

Both ribbons will render inside **one single WebGPU `trailVBO` upload and one single `draw(trailVertCount)` call**, preserving zero per-frame heap allocations and zero new pipelines.

### Explicitly Excluded From This Pass
- Audio archetype rewrite (embedding lighter/faster dual-sword MP3 swoosh samples is a separate follow-up).
- Dual-hand swept-capsule hit detection (existing `ATTACK_MOVES[stage].hits[]` windows remain unchanged).
- Legacy fallback box-sword geometry at `src/game/16_hero_character.js:2490-2496` (left untouched; active rendering uses `16c_hero_body_outfit.js`).

---

## 2. Verified Live Codebase Findings

1. **`src/game/16_hero_character.js`**
   - Pre-allocates `mSword` (line 725), `swordBaseWorld` (line 732), and `swordTipWorld` (line 733) exclusively for the right hand (`Elucidator`, `1.08 m`), exported at lines 1239-1241 and 2956-2957.
   - Computes right-hand world points at lines 2282-2290 using local `+Y` offsets `0.14` (root) and `1.08` (tip).
   - Performs same-frame blade-tip ground clamp at lines 2843-2868 using `window.getWalkableSurfaceY(swordTipWorld[0], swordTipWorld[2], 0)` and `minClear = allowGroundBladeKiss ? 0.025 : 0.055`.
   - Has **no** `mSwordL`, `swordBaseWorldL`, `swordTipWorldL`, or left-blade ground clamp yet.
2. **`src/game/16c_hero_body_outfit.js`**
   - Already pre-allocates `mSwordL = new Float32Array(16)` and renders `Dark Repulser` on `rig.mHandL` with transform `(-0.014, -0.048, 0.030, pitch * 0.96, -edgeYaw, 0, 1, 1, 1)`.
   - Must match the exact same transform in `16_hero_character.js` so the left ribbon trail sits flush on the rendered crystal blade.
3. **`src/game/18_combat_vfx.js`**
   - Uses a single ring buffer (`TRAIL_SAMPLES = 28`, `TRAIL_SUBDIV = 4`, `TRAIL_FLOATS_PER_VERT = 9`, `TRAIL_MAX_VERTS = 648` at lines 126-134).
   - Reads only `swBase` / `swTip` (lines 679-680), updates `trailBaseRing` / `trailTipRing` (lines 1056-1095), and writes vertices linearly into `trailVertData` (lines 1096-1156) before calling `device.queue.writeBuffer(trailVBO, 0, trailVertData, 0, trailVertCount * TRAIL_FLOATS_PER_VERT)`.
   - Already stores per-vertex RGBA (`pos(3) + uv(2) + rgba(4)`), so two differently colored ribbons can coexist in the **same** vertex buffer and draw call without changing `sword_trail.wgsl` or the render pipeline.
4. **Build & Verification Paths**
   - Build target: `tools/build.mjs` reads `src/` + `assets/` + `src/manifest.json` and writes `toram_v2_webgpu.html` in the project root (`artifacts/inspect_org/toram_v2_webgpu/`).
   - Static verifier: `tools/verify_combat.mjs toram_v2_webgpu.html` validates script syntax, `layout: 'auto' === 0`, unique DOM IDs, HUD anti-AI-slop, monotonic `ATTACK_MOVES`, and exact `0.000`-delta pose handoffs (`1->2`, `2->3`, `3->4`).

---

## 3. Detailed Changes Per File

### A. `src/game/16_hero_character.js`
1. **Pre-allocate Left-Blade World Vectors (Zero GC)**:
   - Add `const mSwordL = new Float32Array(16);` alongside `mSword`.
   - Add `const swordBaseWorldL = new Float32Array(3);` and `const swordTipWorldL = new Float32Array(3);` alongside right-blade vectors.
   - Export `mSwordL`, `swordBaseWorldL`, and `swordTipWorldL` on both the internal rig object (near line 1239) and module return object (near line 2956).
2. **Compute Left-Blade World Points (Parity with `16c_hero_body_outfit.js`)**:
   - Immediately after updating `mSword` (lines 2282-2290), compute:
     ```js
     const pitchL = (cp.swordPitch || 0.0) * 0.96;
     const rollL = -(cp.swordRoll || 0.0);
     charMatChild(mSwordL, mHandL, -0.014, -0.048, 0.030, pitchL, rollL, 0.0, 1, 1, 1);
     swordBaseWorldL[0] = mSwordL[12] + mSwordL[4] * 0.14;
     swordBaseWorldL[1] = mSwordL[13] + mSwordL[5] * 0.14;
     swordBaseWorldL[2] = mSwordL[14] + mSwordL[6] * 0.14;
     swordTipWorldL[0]  = mSwordL[12] + mSwordL[4] * 1.06;
     swordTipWorldL[1]  = mSwordL[13] + mSwordL[5] * 1.06;
     swordTipWorldL[2]  = mSwordL[14] + mSwordL[6] * 1.06;
     ```
3. **Independent Left-Blade Ground Clamp**:
   - Inside the existing ground-clamp guard (`_heavyOn && animState.swordVisible && !_isAirborneLeapOrFlip && typeof window.getWalkableSurfaceY === "function"`), clamp `swordTipWorldL` against `getWalkableSurfaceY(swordTipWorldL[0], swordTipWorldL[2], 0) + minClear` using length `1.06` and recompute `mSwordL` / `swordBaseWorldL` / `swordTipWorldL` only on penetration.
   - Expose `_heavyAnimDebug.swordTipYL`, `_heavyAnimDebug.swordClampedL`, and `_heavyAnimDebug.bladeTipClearanceL` for inspection without affecting existing debug keys.

### B. `src/game/18_combat_vfx.js`
1. **Expand Pre-Allocated Trail Buffer (Single Draw Call)**:
   - Change `trailVertData` capacity from `TRAIL_MAX_VERTS * TRAIL_FLOATS_PER_VERT` to `(TRAIL_MAX_VERTS * 2) * TRAIL_FLOATS_PER_VERT` (~46.6 KB total).
   - Ensure `trailVBO` creation uses `trailVertData.byteLength` so GPU buffer size matches CPU array size automatically.
2. **Add Pre-Allocated Left-Blade Trail Ring State**:
   - `trailBaseRingL = new Float32Array(TRAIL_SAMPLES * 3)`
   - `trailTipRingL  = new Float32Array(TRAIL_SAMPLES * 3)`
   - `trailHeadL`, `trailCountL`, `trailFadeL`, `trailPrevMoveSeqL`, `trailLastTipXL/YL/ZL`, `trailHasLastL`.
   - Dual-sword fixed palette constants:
     - `PAL_ELUCIDATOR = Object.freeze([0.88, 0.92, 0.97])` (silver-white)
     - `PAL_REPULSER   = Object.freeze([0.15, 0.88, 0.86])` (moonlight teal/aqua)
3. **Extract Reusable Zero-Alloc Catmull-Rom Emitter**:
   - Move lines 1097-1154 into a clean module-scoped function:
     `emitCatmullRomRibbon(baseRing, tipRing, head, count, fade, color, ptrStart)` returning the updated `ptr`.
   - Keep zero closures and zero temporary object allocations.
4. **Emit Both Ribbons in One Buffer Upload**:
   - Right ribbon (`swBase` / `swTip`) uses `PAL_ELUCIDATOR` (or `moveDef.trailColor` on Move 6 heavy Eclipse Dive slam).
   - Left ribbon (`swBaseL` / `swTipL`) uses `PAL_REPULSER` when `swBaseL && swTipL` are present.
   - Apply the same discontinuity guard (`trailFade < 0.95 || dJumpSq > 2.25`) independently to each ring so non-chained teleports never stretch triangles across the arena.
   - Perform **one** `device.queue.writeBuffer(trailVBO, 0, trailVertData, 0, trailVertCount * TRAIL_FLOATS_PER_VERT)` and **one** `rPass.draw(trailVertCount)`.

### C. `src/game/16c_hero_body_outfit.js`
- Verify `renderFlaredGreatsword` reads exact `swordPitch * 0.96` and `-edgeYaw` matching `16_hero_character.js`. (Optionally consume pre-computed `mSwordL` directly if passed, or keep identical local math so single-weapon fallback remains safe.)

### D. `tools/verify_combat.mjs` (Static Assertions Extension)
- Add explicit checks confirming:
  - `swordBaseWorldL` and `swordTipWorldL` are exported and updated with length `1.06`.
  - `trailVertData` capacity accommodates both ribbons (`TRAIL_MAX_VERTS * 2`).
  - Zero new `layout: 'auto'` pipelines or `writeBuffer` allocations inside the trail loop.

---

## 4. Invariants, Edge Cases & Fallback Behavior

- **Single-Weapon Compatibility**: If `swBaseL` / `swTipL` are absent (e.g., if a single sword/greatsword is mounted later), the left ring simply stays idle (`trailCountL = 0`) and only the right ribbon renders — zero runtime errors.
- **Discontinuity Reset**: Switching from Move `6` (Eclipse Dive) to Move `1` (Cross Slash) or interrupting with Dash checks `dJumpSq > 2.25` independently per hand to prevent stretched cross-screen ribbon quads.
- **Triangle Degeneracy / NaN Safety**: Guard `writeBuffer` with `if (trailVertCount > 0)` and clamp `trailFade` to `[0.0, 1.0]`.
- **Same-Transform Parity**: If `16c_hero_body_outfit.js` changes `Dark Repulser` pitch/roll offsets in the future, update `16_hero_character.js` in the same commit (better yet, store `LEFT_SWORD_PITCH_SCALE = 0.96` once on `window.ToramWeapons` or `mSwordL`).
- **Zero Per-Frame GC**: Zero new arrays, objects, or closures created inside `update()` or `render()`.

---

## 5. Verification Checklist

1. **Rebuild & Sync**:
   - Run `node tools/build.mjs` and confirm `toram_v2_webgpu.html` writes cleanly to the project root with 2 valid inline scripts.
   - Run `node tools/generate_index.mjs` to refresh `INDEX.json`, `docs/architecture.md`, and `docs/combat_moves.md`.
2. **Static & Handoff Verification**:
   - Run `node tools/verify_combat.mjs toram_v2_webgpu.html` and assert `TOTAL FAILURES: 0`.
   - Confirm exact handoffs remain intact: `1 -> 2` (`0.00e+0`), `2 -> 3` (`0.00e+0`), `3 -> 4` (`3.07e-7`).
3. **Artifact Presence Assertions**:
   - Grep final built `toram_v2_webgpu.html` to verify `swordBaseWorldL`, `swordTipWorldL`, `PAL_ELUCIDATOR`, `PAL_REPULSER`, and `emitCatmullRomRibbon` are present in the single-file bundle.
4. **Canvas / Runtime Review**:
   - Stage updated bundle to `artifacts/file_generation/ttl=63d/output/toram_v2_webgpu_dual_swords.html` and open in Canvas via `google:show_file`.
   - Visually verify on Move 1 (Cross Slash), Move 2 (Twin Rising Fang), Move 3 (Double Helix Spin), and Move 5 (Starburst Stream) that both silver and cyan ribbons trace their respective blades accurately with zero ground clipping.
