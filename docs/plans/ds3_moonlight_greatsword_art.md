# DS3 Moonlight Greatsword Art — Engineering Plan

## Objective & Scope
Add a dedicated, iconic **Dark Souls 3 Moonlight Greatsword** special attack (`Stage 4`) to `toram_v2_webgpu.html`, featuring both the 4-phase animation choreography and synced zero-allocation HDR teal/cyan Moonlight VFX. Triggerable via keyboard **`K`** or the **`Moon (K)`** button in **Anim Lab**, leaving the normal `1 -> 2 -> 3` combo untouched.

## Verified Codebase Findings
- **Keyframe clips (`engine/00f_keyframe_clips.js`)**: `DEFAULT_GREATSWORD_CLIPS` holds numeric stages `1, 2, 3` (12 keyframes each over `POSE_CHANNELS`). `cloneClips` and `loadSavedClips` hardcoded `[1, 2, 3]`, and `STORAGE_KEY` was `toram_v2_pose_clips_v11`.
- **Attack timing & triggers**: `HEAVY_ATK_DUR = [0, 1.05, 1.10, 1.55]`, `HEAVY_SWING_CFG` stages `1..3`, `triggerAttack()` cycles `1 -> 2 -> 3`.
- **Hero rig**: `charMatTRS` uses `Rx * Ry * Rz`; `mSword` has blade along `+Y` (`0.14` to `1.56`) with `swordPitch` (`rx`) and `swordRoll` (`ry`), no `swordYaw`. Leg IK guard checked `p.attackStage <= 3`. Bug found at `tp.fRRx` using `tp.lLRx/kLRx` instead of `tp.lRRx/kRRx` under `__USE_RAW_CLIP_LEGS__`.
- **Combat VFX (`game/18_combat_vfx.js`, `WGSL.combatVfx`)**: Uses `MAX_ADDITIVE = 256` pooled instances (`CombatVfxAddInstVBO`), `additivePipe`, and `swordTrailPipe` inside `combat:vfx` pass. Existing `WGSL.combatVfx` clamps output to `[0, 1]`, preventing teal/cyan (`luma ~0.753`) from blooming brightly against `BLOOM_THRESHOLD = 0.88` unless HDR gain `> 1.0` is emitted for Moonlight kinds.

## Changes Applied
1. **Plan Document**: Saved at `plan/ds3_moonlight_greatsword_art.md`.
2. **Stage 4 Animation Clip & Timing**:
   - Bumped `STORAGE_KEY` to `toram_v2_pose_clips_v12`.
   - Extended `cloneClips` and `loadSavedClips` loops to `[1, 2, 3, 4]`.
   - Added 12-keyframe Stage `4` clip: Shoulder Carry (`0.00–0.18`) -> Low Horizontal Charge Coil (`0.18–0.52`) -> Forward Release (`0.52–0.70`) -> Upright Two-Handed Chest Guard (`0.70–1.00`).
   - Added `HEAVY_ATK_DUR[4] = 1.65`, `ATK_DUR[4] = 1.65`, `ATK_LUNGE[4] = 0.52`, `ATK_RANGE[4] = 3.8`, `HEAVY_SWING_CFG[4] = { windupEnd: 0.52, strikeEnd: 0.68, followEnd: 0.88, stepStart: 0.46, stepEnd: 0.64, stepDist: 0.52 }`.
   - Added `triggerMoonlightArt()` on `inputCam` (plus global keyboard shortcut `K` and `#al-moonlight` button in Anim Lab).
   - Widened leg IK guard `p.attackStage <= 4` and fixed `tp.fRRx` typo (`lRRx + kRRx`).
   - Fixed JS string literal split between `#al-swing` and `#al-moonlight` in `createAnimTuningUI`.
3. **Zero-Allocation Moonlight VFX (`WGSL.combatVfx` + `game/18_combat_vfx.js`)**:
   - Preallocated `PAL_MOON_TEAL`, `PAL_MOON_CYAN`, `PAL_MOON_CORE`, `moonChargeTimer`, and fixed `MAX_MOON_WAVES = 4` wave pool.
   - Added `WGSL.combatVfx` branches `kind == 3` (charge swirl, HDR gain `1.9`), `kind == 4` (release flash burst, HDR gain `2.6`), and `kind == 5` (traveling horizontal crescent wave, HDR gain `2.15`) without clamping them to `1.0`.
   - Emitted charge swirl during Stage `4` windup (`atkU < 0.52`), fired release flash burst + horizontal crescent wave once at `atkU >= 0.52`, stepped wave projectiles with `hitMask` spark checks, and tinted the sword trail ribbon teal during Stage `4`.

## Invariants & Verification Checklist
- [x] Research hero rig and combat VFX pipelines in parallel.
- [x] Write patch keeping zero per-frame allocations and zero new GPU pipelines/buffers.
- [x] Verify JS syntax (`node --check`: both script blocks `rc=0`) and `layout: 'auto'` count remains `0`.
- [x] Run Headless Chromium WebGPU E2E test triggering `triggerMoonlightArt()` / `#al-moonlight` (`SEVERE=0, WARN=0, TOTAL=0`, `fbVisible: False`, `20 PASSES`, `4x MSAA · 1280x577 · Trans`).
- [x] Present updated `toram_v2_webgpu.html` in Canvas.

## Pass 2: DS3 Fidelity Upgrade & Right-Click Trigger
- [x] **Right-Click Trigger**: `pointerdown` / `onPointerEnd` now track `e.button === 2` tap-vs-drag (`dragDist <= 6.0 && dtMs < 350`) to call `triggerMoonlightArt()`, while right-drag continues to orbit the camera (`contextmenu` suppressed). Updated `#al-moonlight` label to `Moon (RMB/K)`.
- [x] **Stage 4 Pose Polish (`STORAGE_KEY` bumped `v12 -> v13`)**: Deeper kneeling-crouch horizontal charge (`hipY: -0.220`, `chRy: 0.920`, `swordPitch: 1.555`, `swordRoll: 1.570`), snappier forward thrust-sweep release, crisp upright vertical two-handed chest guard (`swordPitch: 0.110`, `swordRoll: 0.000`), and clean key ordering in `t: 1.000`.
- [x] **DS3-Accurate Moonlight VFX (`WGSL.combatVfx` + `18_combat_vfx.js`)**:
  - Continuous 3-point emerald-cyan blade-shaft glow extending past the sword tip during charge (`atkU < 0.52`) plus pulsing tip starburst flare before release.
  - Explosive 3-layer emerald-white starburst flash on release (`kind == 4`, HDR gain `3.2`).
  - Wider, thicker layered double-crescent wave (`MAX_MOON_WAVES = 6`, main `scale: 4.6` emerald-cyan + leading `scale: 3.6` white-cyan core, HDR gain `2.45`).
  - `moonWaves` collision now deals real damage (`64–82`), `hitFlash`, `staggerTimer: 0.52`, strong backward knockback (`13.5 * kMult`), combo increment, and death gibs. Added index `4` to `KATA_DMG_MIN` / `KATA_MIN_DOT` / `KATA_KNOCK` / `FALLBACK_RANGE`.
- [x] **Verification**: `node --check` passed (`Script #0 rc=0`, `Script #1 rc=0`, `layout: 'auto' count = 0`). Headless Chromium WebGPU E2E passed (`SEVERE=0`, `fb: False`, `btnText: 'Moon (RMB/K)'`, `direct trigger: True`, `hasVfxErr: False`; 9 expected `AudioContext` gesture warnings only under synthetic pointer events).
