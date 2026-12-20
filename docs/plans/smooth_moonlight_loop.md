# Smooth Alternating Moonlight Greatsword Loop — Engineering Plan

## Objective & Scope
Make the alternating RIGHT ↔ LEFT Stage 4 Moonlight Greatsword Art loop feel like a single continuous animation with zero input drops, zero handoff pose pops, and properly synced slash audio.

## Verified Codebase Findings (Audited by 2 Parallel Subagents)
- **Interpolation (`evalKeyframeClip`, lines 4510–4588)**: Already uses a **C¹ Cubic Hermite Spline** with monotone-clamped central finite differences (no linear lerp change needed).
- **Pose discontinuity (`DEFAULT_GREATSWORD_CLIPS[4]`, lines 4454 & 4458)**:
  - `t=0.605` (end of Cast N) vs `t=0.410` mirrored (`_mlS=-1`, start of Cast N+1) had major pops: `aRRx -43.54°`, `eRRx +33.23°`, `aRRz +28.65°`, `lLRx -53.86°`, `lRRx +56.15°`, `flat` normal gap `12.64°`, `blade` yaw gap `4.96°`.
  - Setting `t=0.410 = mirror(t=0.605)` reduces all 21 animated pose channels to **`0.000` delta** while keeping `blade.y = -0.0010`, `flat.y = -0.9994`, and the full **`211.89°`** horizontal arc.
- **Missing RMB Input Buffer (`triggerMoonlightArt` 7755–7787, `update(dt)` 7961–8006)**:
  - Early RMB clicks before `curU = 0.61` were silently dropped (`return false`).
  - Mismatch between `0.61` gate and `0.605` handoff keyframe.
  - `AUDIO_CLEAVE_U` (line 33212) lacked index `4`, causing `playSwordSlash(4)` to fire prematurely at `atkU = 0.410` on chain instead of `0.575`.

## Changes Applied
1. **Pose Match `0.000` Delta (`STORAGE_KEY` bumped `v21 → v22`)**: Set `DEFAULT_GREATSWORD_CLIPS[4]` `t=0.410` to exact mirror of `t=0.605`.
2. **Unified Constant & Input Buffer (`MOONLIGHT_CHAIN_U = 0.605`, `moonlightQueued`)**:
   - Early RMB / `K` presses during active Stage 4 charge/slash set `moonlightQueued = true`.
   - `update(dt)` consumes `moonlightQueued` right after `attackBufferTimer` (guarded by `!inHitstop && !playerPos.dashing`) before `isAttacking` is read for that frame.
   - `isChain` checks active Stage 4 (`playerPos.attackStage === 4 && playerPos.attackTimer > 0`) for seamless `t=0.410` skip without cutting idle openers.
3. **Audio Sync**: Added index `4` (`0.575`) to `AUDIO_CLEAVE_U`.

## Verification Checklist
- [x] `node --check` passes (`rc=0`) on all `<script>` blocks
- [x] `layout: 'auto'` count remains `0`
- [x] All 21 channel deltas between `t=0.605` and mirrored `t=0.410` verified `=== 0.000`
- [x] Headless Chromium WebGPU E2E passes (`SEVERE=0`, `fb: False`, `key: toram_v2_pose_clips_v22`)
- [x] Present updated `toram_v2_webgpu.html` in Canvas
