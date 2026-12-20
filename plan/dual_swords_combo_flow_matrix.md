# Combo Flow Matrix: Dual Swords v2 (`fluid_stylish` Multi-Route Architecture)

## 1. Feel Preset & Route Topology

- **Preset**: `fluid_stylish` (SAO / DMC3 Agni & Rudra / NieR: Automata pacing).
- **Total Moves**: `9` stages (`1..9`, zero Stage-9 charge legacy — Stage 9 is repurposed as dedicated Dash-Entry *Jet-Step Cross*).

### Playable Combo Routes (5 Distinct Playstyles from 3 Core Buttons)

1. **Standard Crowd-Clear Spine**: `L1 (Kesa Cross) -> L2 (Sinawali Sweep) -> L3 (Equis X-Cleave) -> L4 (Talob 360 Vortex) -> [Loop to L1]`
2. **Delay Route A — Aerial Juggle Launcher**: `L1 -> L2 -> [pause u=0.66..0.90] -> Stage 7 (Rising Twin-Fang) -> Jump -> Stage 6 (Eclipse Dive)`
3. **Delay Route B — Guard-Breaker Burn**: `L1 -> L2 -> L3 -> [pause u=0.68..0.92] -> Stage 8 (Klum Tri Pop Breaker) -> RMB Cancel -> Stage 5 (Starburst Stream)`
4. **Dash Gap-Closer Hybrid**: `Dash + LMB -> Stage 9 (Jet-Step Cross) -> L2 -> [Branch immediately into Spine, Delay A, or Delay B]`
5. **Panic AoE / Art Cancel**: `Any Light / Delay / Dash (after cancelArtU) -> RMB (Starburst Stream 4-hit) or Q (Eclipse Dive)`

---

## 2. Per-Move Timing, Escalation & Cancel Priority Matrix

| Stage | ID / Name | Role | `dur` | `windup / strike / follow / cancelMove` | `delayWindow` (`-> Stage`) | `cancelDashU / cancelArtU` | `ikMode` & `stepDist` | `hits[]` (`u`, `dmgMin`, `knock`, `launchVy`, `hitstop`, `sfxProfile`) | Handoff Seam |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `ds_kesa_cross` | Light 1 | 0.36 | 0.22 / 0.44 / 0.62 / 0.66 | none | 0.40 / 0.42 | `grounded_step`, 0.42 | `0.34`, 22, 2.8, 0.0, 0.032, `light_1` | `H_1_TO_2` (`0.000`) |
| 2 | `ds_sinawali_sweep` | Light 2 | 0.38 | 0.22 / 0.54 / 0.66 / 0.72 | `0.66..0.90 -> 7` | 0.48 / 0.50 | `grounded_step`, 0.48 | `0.32` (18, 2.0, 0.0, 0.024, `light_1`); `0.48` (24, 2.6, 0.0, 0.036, `light_2`) | `H_2_TO_3` / `H_2_TO_7` (`0.000`) |
| 3 | `ds_equis_cleave` | Light 3 | 0.44 | 0.24 / 0.56 / 0.68 / 0.74 | `0.68..0.92 -> 8` | 0.52 / 0.54 | `grounded_step`, 0.58 | `0.36` (22, 2.4, 0.0, 0.028, `light_2`); `0.52` (30, 3.6, 0.0, 0.046, `spin`) | `H_3_TO_4` / `H_3_TO_8` (`0.000`) |
| 4 | `ds_talob_vortex` | Light 4 | 0.52 | 0.20 / 0.62 / 0.74 / 0.78 | none | 0.60 / 0.60 | `spin_root`, 0.78 | `0.34` (24, 3.0, 0.0, 0.030, `whirlwind_0`); `0.56` (46, 9.6, 1.4, 0.078, `whirlwind_2`) | Inertialize `0.065s` -> `1` |
| 5 | `ds_starburst_stream` | WA 1 (RMB) | 0.84 | 0.14 / 0.76 / 0.86 / 0.88 | none | 0.74 / 0.86 | `spin_root`, 1.38 | `0.20` (20, 2.0, 0, 0.022, `light_1`); `0.36` (22, 2.4, 0, 0.024, `whirlwind_0`); `0.54` (26, 3.2, 0, 0.028, `whirlwind_1`); `0.72` (52, 10.5, 2.4, 0.082, `whirlwind_2`) | Inertialize `0.060s` -> `2` |
| 6 | `ds_eclipse_dive` | Air / WA 2 (Q) | 0.68 | 0.42 / 0.60 / 0.78 / 0.82 | none | 0.64 / 0.78 | `airborne_free`, 1.75 | `0.54` (64, 11.0, 4.4, 0.092, `lions_claw`) | Inertialize `0.075s` -> `1` |
| 7 | `ds_rising_twin_fang` | Delay A | 0.46 | 0.22 / 0.54 / 0.70 / 0.74 | none | 0.48 / 0.52 | `grounded_step`, 0.45 | `0.32` (22, 1.8, 2.6, 0.028, `light_1`); `0.48` (36, 2.2, 4.8, 0.072, `light_2`) | Inertialize `0.060s` -> Jump/Air `6` |
| 8 | `ds_klum_flurry_breaker` | Delay B | 0.62 | 0.20 / 0.64 / 0.78 / 0.82 | none | 0.60 / 0.62 | `grounded_step`, 0.95 | `0.24` (18, 1.4, 0, 0.022, `light_1`); `0.38` (22, 1.6, 0, 0.024, `light_2`); `0.58` (58, 10.8, 0.0, 0.088, `thrust`) | Inertialize `0.065s` -> `5` or `1` |
| 9 | `ds_jet_step_cross` | Dash Entry | 0.42 | 0.18 / 0.48 / 0.64 / 0.68 | none | 0.46 / 0.46 | `grounded_step`, 1.45 | `0.36` (32, 1.8, 0.0, 0.044, `thrust`) | `H_1_TO_2` (`0.000` -> Stage `2`) |

---

## 3. 4-Point Design Audit (Pass Verification)

1. **No Adjacent Duplicate Silhouette Planes**:
   - Spine: `TR->BL Diagonal (1)` -> `Horizontal L->R (2)` -> `Downward X (3)` -> `360 Waist Spin (4)`.
   - Delay A exits Horizontal `2` into **Upward `V` Vertical Launcher (`7`)**.
   - Delay B exits Downward X `3` into **Alternating Figure-8 + Horizontal Cross-Breaker (`8`)**.
   - Dash Entry (`9`) enters on **Depth-Axis Lunge** -> hands off directly to Horizontal `2`.
2. **Reach vs. Knockback Retention**:
   - Stages `1`, `2`, `3`, `9`, and early hits of `5`/`8` keep `knock <= 3.6` (and `1.4-2.2` on multi-hits/launchers) while the next move advances `stepDist = 0.45-1.45 m` with `range >= 2.85 m`, guaranteeing targets stay glued in sword reach until finishers (`4`, `5[3]`, `6`, `8[2]`).
3. **Phase & Delay Window Monotonicity**:
   - Every move satisfies `0 < windupEnd < strikeEnd < followEnd <= cancelMoveU <= 1.0`.
   - Delay A (`0.66..0.90`) starts at `Stage 2 followEnd (0.66)` and fires **only** when `queuedMoveStage === 0` (true pause, never accidental mash).
   - Delay B (`0.68..0.92`) starts at `Stage 3 followEnd (0.68)` and fires **only** when `queuedMoveStage === 0`.
4. **Zero-Allocation Engine Contract**:
   - All `delayBranchStage`, `delayWindowStartU`, `delayWindowEndU`, `cancelDashU`, and `cancelArtU` values are flat frozen floats on `ATTACK_MOVES[stage]` — zero heap allocations inside `04_input_camera.js`.

---

## 4. Handoff to `seamless-webgpu-combat-animation`

1. **Step 0**: Generate 2K Nano Banana 9-Move Combo Choreography Blueprint from Section 2.
2. **Phase P0 + Engine Wiring (next implementation batch)**:
   - Update `src/engine/00f_keyframe_clips.js` with Stages `1..9`, `STORAGE_KEY = "toram_v2_pose_clips_dual_swords_v2"`, and exact `0.000`-delta handoffs (`H_1_TO_2`, `H_2_TO_3`, `H_3_TO_4`, `H_2_TO_7`, `H_3_TO_8`, `H_9_TO_2`).
   - Update `src/engine/04_input_camera.js` to wire `delayBranchStage`, `cancelDashU`, `cancelArtU`, and route `Dash + LMB -> Stage 9` (removing dead Stage-9 charge code).
   - Fold in all P0 audit fixes simultaneously (`16_hero_character.js` / `16c_hero_body_outfit.js` dual ground-clamp parity, `18_combat_vfx.js` hoisted `emitCatmullRomRibbon` + clean `ATTACK_MOVES` checks, `20_audio_system.js` Move-6 fix + Starburst/Flurry sub-bass trim + LPF + soft limiter, and expanded `tools/verify_combat.mjs` assertions).
