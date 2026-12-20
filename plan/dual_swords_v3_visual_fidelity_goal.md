# Goal Plan: Dual Swords v3 Iterative Visual & Combat Fidelity Audit

## 1. Objective
Bring the **Dual Swords v3 (12-move: 8-hit wide horizontal light spine + 4 arts/branches)** build in `toram_v2_webgpu` to peak visual realism, biomechanical polish, HUD/audio parity, and zero-seam gameplay feel through an iterative **audit -> fix -> visual capture -> compare** loop.

## 2. Parallel Verification Tracks (Wave 1)
1. **Biomechanics & Dual-Blade Clearance Audit** (`00f_keyframe_clips.js`, `16_hero_character.js`):
   - Check elbow/shoulder angles, hip-torso separation (`hipRy` vs `chRy`), leg bend/anti-sink posture, blade ground clearance, and R-vs-L inter-blade separation across all 12 moves.
   - Flag any sharp velocity discontinuities or stiff transitional beats.
2. **Combo Cadence, Delay Branches & Balance Audit** (`00f_keyframe_clips.js`, `04_input_camera.js`):
   - Verify monotonic phase ratios, `cancelDashU` / `cancelArtU` fairness, `delayWindow` feel on Stage `3 -> 11` and `5 -> 12`, hitstop/knockback/damage escalation across `1 -> 8`, and reach-vs-knockback retention.
3. **Engine, HUD, VFX & Audio Stage-ID Parity Audit** (`16c`, `18`, `20`, `src/app/index.template.html`):
   - Catch any stale stage references from 6-move v1 / 9-move v2 (e.g., HUD labels, `triggerMoonlightArt`, `isFlurryEarly`, trail color/width triggers, and `18_combat_vfx.js` arc scaling for `3.45..4.65m` wide sweeps).

## 3. Iteration Loop & Acceptance Gate
- Apply all verified P0/P1 defects in a single cohesive batch.
- Rebuild (`node tools/build.mjs`), regenerate docs (`node tools/generate_index.mjs`), and pass `node tools/verify_combat.mjs` (`TOTAL FAILURES: 0`).
- Render **3-view visual comparison contact sheets** (Top-Down Sweep Arcs, Front/Side 3D Strike Silhouettes, and Blade-Tip Velocity Curves) and visually inspect every move with `view_file`.
- Repeat refinement pass until:
  - Zero unnatural velocity spikes (`> 70 m/s` on grounded light moves).
  - Zero stale stage IDs across HUD, VFX, input, and audio.
  - Clear silhouette contrast between every consecutive hit in `1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8`.
  - Final verified HTML staged and opened in Canvas.
