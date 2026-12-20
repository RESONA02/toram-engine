# Headless Engine Upgrade: Animation Graph + Physics-Keyframe Hybrid Combat Rig

## 1. Objective & Scope
Upgrade the **headless engine layer** (`src/engine/`) with a reusable, zero-DOM, zero-WebGPU module `src/engine/00g_anim_graph_physics.js` providing:
1. **Headless Animation Graph (`createHeadlessAnimGraph`)**: state machine (`IDLE`, `LOCOMOTION`, `DASH`, `AIRBORNE`, `ATTACK`), 1D locomotion blend tree, masked upper-body layer blending, 41-channel C1 critically-damped inertializer, `ATTACK_MOVES` phase/hit-notify evaluation, and deterministic headless sequence simulator (`simulateSequence`).
2. **Active PD-Torque + Kinetic-Chain Physics Rig (`createCombatPhysicsRig`)**: 24-channel coupled second-order PD-torque solver with parent angular-acceleration whip coupling (`Hips -> Chest -> Shoulders -> Elbows -> Wrists -> Dual Blades R & L`), phase-adaptive stiffness (`windup / strike / follow / loco`), centrifugal lean, vestibular head stabilization, dual-blade impact impulse recoil, keyframe fidelity clamps, and fixed sub-stepping (`<= 1/120 s`) invariant across `1.0x / 0.5x / 0.25x / 0.1x` slow motion.
3. **Live Runtime Integration**: wire `createCombatPhysicsRig` and 41-channel inertialization into `src/game/16_hero_character.js`, add a matte `PHYS: ON [P]` toggle in `#slowmo-bar` (`src/app/index.template.html`), and add full headless graph + physics verification to `tools/verify_combat.mjs`.

## 2. Verified Codebase Findings
- `src/manifest.json`: Controls ordered JS module assembly (`src/engine/00e_anim_math.js` order 5, `src/engine/00f_keyframe_clips.js` order 6). Adding `src/engine/00g_anim_graph_physics.js` at order 7 keeps engine-vs-game separation strict.
- `src/engine/00e_anim_math.js`: Pure headless math core (`createSecondOrderSpring`, `createExactInertializer`, `animHalflifeToDamping`, `solveTwoBoneIK`).
- `src/game/16_hero_character.js`:
  - `_inertKeys` currently has 39 channels (missing `swordPitchL`, `swordRollL`).
  - `_directKF` passes `tp` straight through `stepPoseInertializer(tp, dt, cp)` with no continuous kinetic-chain torque/inertia solver.
  - Hitstop recoil currently impulses only right-hand `swordPitch` (`bladeRecoilSpring`) and `hipY` (`kneeCompressSpring`).
- `src/app/index.template.html`: `#slowmo-bar` at top-right handles `1.0x / 0.5x / 0.25x / 0.1x` (`[T]`).

## 3. Detailed Changes per File

### 3.1 `src/engine/00g_anim_graph_physics.js` (New Headless Engine Module)
- Pure JS, zero-alloc hot loops (`Float32Array` state buffers), zero DOM/WebGPU dependencies.
- Exports globally on `globalThis` / `window` (and usable inside the IIFE):
  - `ANIM_GRAPH_CHANNELS` (41 frozen channel names)
  - `createCombatPhysicsRig(options)`
  - `createHeadlessAnimGraph(options)`
- `createCombatPhysicsRig` features:
  - 24 coupled upper-body + dual-blade channels with per-joint `kp`, `kd`, `inertia`, `parentIdx`, `couple`, `maxOffset`.
  - Fixed substep semi-implicit Euler (`MAX_SUBSTEP = 1/120`, up to 4 substeps) so slow-motion `0.1x` and real-time `1.0x` match closely with zero instability.
  - Phase-adaptive stiffness (`0=loco: 1.15`, `1=windup: 0.82`, `2=strike: 1.28`, `3=follow: 0.68`).
  - Centrifugal torso/hip lean (`chRz`, `hipRz`) + weight drop (`hipY`) from `spinVel` and `hipRy` velocity.
  - Vestibular head counter-stabilization (`hdRy`) from chest yaw acceleration.
  - `applyImpactImpulse(heavyScale, dualHand, dirSign)` for dual-blade hitstop recoil.
  - `getTelemetry(out)` returning `bladeLagR`, `bladeLagL`, `torsoLag`, `centrifugalLean`, `activeOffsetMag`.
- `createHeadlessAnimGraph` features:
  - States: `IDLE`, `LOCOMOTION`, `DASH`, `AIRBORNE`, `ATTACK`.
  - 1D locomotion blend (`speedNorm`), upper-body masked blend, 41-channel C1 inertialization + scalar `spin`/`flipPitch`/`leapY` inertialization.
  - Clip evaluation via injected `evalClip` + `ATTACK_MOVES`, phase tracking, hit-window bitmask notification, and integrated `createCombatPhysicsRig` stage.
  - `simulateSequence(steps, opts)` for headless Node.js validation of full combo chains, delay branches, cancels, and slow-motion playback.

### 3.2 `src/manifest.json`
- Register `src/engine/00g_anim_graph_physics.js` at order 7 (`category: "engine"`).

### 3.3 `src/game/16_hero_character.js`
- Expand `_inertKeys` to 41 channels by appending `"swordPitchL"`, `"swordRollL"` with safe fallback initialization.
- Instantiate `combatPhysRig = (typeof createCombatPhysicsRig === "function") ? createCombatPhysicsRig() : null;`.
- Step `combatPhysRig.step(cp, dt, phaseCode, spinVel, attacking)` immediately after `stepPoseInertializer` when `window.__USE_COMBAT_PHYSICS__ !== false` (default `true`).
- Fire `combatPhysRig.applyImpactImpulse(...)` on hitstop entry for both blades (`dualHand = !!(mv && mv.hits && mv.hits.length >= 2)`).
- Reset `combatPhysRig.reset(cp)` on `_peActive` and hard resets.
- Expose `window.setCombatPhysics(on)` and physics telemetry on `window._heavyAnimDebug`.

### 3.4 `src/app/index.template.html`
- Add `#phys-toggle-btn` (`PHYS: ON`, hotkey `[P]`) inside `#slowmo-bar` with matte charcoal styling and `#26B8B2` active accent.

### 3.5 `tools/verify_combat.mjs`
- Load and run `src/engine/00e_anim_math.js`, `src/engine/00f_keyframe_clips.js`, and `src/engine/00g_anim_graph_physics.js` headlessly in a Node.js VM sandbox.
- Assert:
  1. Headless Animation Graph transitions cleanly across `IDLE -> ATTACK 1 -> 2 -> 3 -> 11 (Delay A) -> DASH -> IDLE`, emitting expected hit notifies and `0` NaNs.
  2. `createCombatPhysicsRig` produces measurable whip lag during fast strikes (`> 0.03 rad`), bounded offsets within `maxOffset`, smooth post-swing settle (`< 0.05 rad`), and consistent integration between `1.0x` (`dt=1/60`) and `0.25x` (`dt=1/240`).
  3. `applyImpactImpulse` perturbs both `swordPitch` (R) and `swordPitchL` (L) velocities.
  4. Built `toram_v2_webgpu.html` contains `createHeadlessAnimGraph`, `createCombatPhysicsRig`, `setCombatPhysics`, and `phys-toggle-btn`.

## 4. Verification Checklist
1. `node tools/build.mjs && node tools/generate_index.mjs` exit `0`.
2. `node tools/verify_combat.mjs toram_v2_webgpu.html` exits `0` with `TOTAL FAILURES: 0`.
3. Copy verified `toram_v2_webgpu.html` to `/working_dir/c_fd910af1105c6413/artifacts/file_generation/ttl=63d/output/toram_v2_webgpu_dual_swords_v3_8hit.html` and present in Canvas.
