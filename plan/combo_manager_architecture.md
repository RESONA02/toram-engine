# Engineering Plan: `combo-manager` Skill & Toram WebGPU v2 Combo Graph Architecture

## 1. Objective & Scope

Design and ship a dedicated `combo-manager` skill positioned as the middle layer of a 3-skill AAA combat authoring pipeline tailored directly to `toram_v2_webgpu`:

1. `martial-arts-choreography-research` - Real-world martial arts lineage, guards, cut planes, and biomechanics (`Choreography Spec Card`).
2. `combo-manager` - Combo state graph, rhythm/cadence escalation, Delay/Directional/Contextual branching, cancel priority windows, and guard-to-guard seam auditing (`Combo Flow Matrix`).
3. `seamless-webgpu-combat-animation` - Nano Banana 2K CAD blueprints, C1 Hermite keyframes, `0.000`-delta handoffs, `PoseInertializer`, Leg IK grounding, VFX, WebAudio, and static/CDP verification.

**Scope of this deliverable:**
- Persist this English architectural plan in `plan/combo_manager_architecture.md`.
- Author, validate, and register the multi-file `combo-manager` skill (`SKILL.md`, `references/combo_graph_patterns.md`, `references/toram_engine_schema.md`).
- Document the backwards-compatible Phase 2 engine extensions for `src/engine/00f_keyframe_clips.js`, `src/engine/04_input_camera.js`, and `tools/verify_combat.mjs` (deferred until user approves code edits).

---

## 2. Verified Codebase Findings (`toram_v2_webgpu`)

Inspected directly in `/working_dir/c_fd910af1105c6413/artifacts/inspect_org/toram_v2_webgpu`:

- **`src/engine/00f_keyframe_clips.js` (lines 1-145)**:
  - `STORAGE_KEY = "toram_v2_pose_clips_dual_swords_v1"`, 26 `POSE_CHANNELS` including `hipX`, `hipZ`, `spin`, `flip`, `leapY`.
  - `ATTACK_MOVES` (`Object.freeze`) defines stages `1..6` with `dur`, `windupEnd`, `strikeEnd`, `followEnd`, `cancelMoveU`, `chainStartT`, `chainFrom[]`, `nextLightStage`, `stepStart`, `stepEnd`, `stepDist`, `ikMode`, `pivotIsR`, `stepFootStart`, `stepFootEnd`, `allowGroundBladeKiss`, `trailStartU/EndU`, `trailColor`, `trailWidthScale`, `camFovOffset`, `camDistOffset`, `camShake`, `heavyImpact`, and `hits[]`.
  - Exact shared handoff frames (`H_1_TO_2`, `H_2_TO_3`, `H_3_TO_4`, `H_4_IN`) already guarantee `0.000`-delta continuity across Light `1 -> 2 -> 3 -> 4`.
- **`src/engine/04_input_camera.js` (lines 31-1084)**:
  - Tracks `dashRecentTimer`, `queuedMoveStage` (`0` = none, `-1` = contextual light, `1..N` = explicit stage), and `attackBufferTimer`.
  - Contextual light routing checks `dashTimer > 0 || dashRecentTimer > 0` (Dash Attack), `!grounded && y > 0.35` (Air Plunge), and `curM.nextLightStage` (sequential chain).
  - Dash cancel (`triggerDash`, line 231) is currently a single global rule blocking only during `windupEnd <= tNorm <= strikeEnd` (no per-move `cancelDashU` or `cancelArtU` override).
  - No Delay-Combo branch fields (`delayBranchStage`, `delayWindowStartU`, `delayWindowEndU`) exist yet; every buffered or late LMB press during recovery routes solely to `nextLightStage`.
  - Early windup manual steering is active for `atkPhaseT < 0.22` (line 953).
- **Explicitly Excluded from Phase 1**:
  - Do not modify `00f_keyframe_clips.js`, `04_input_camera.js`, or `C:\Users\XRAY\toram_webgpu_v2` in this step; only author the plan and the `combo-manager` skill.

---

## 3. Skill Design (`combo-manager`)

### Files
1. `SKILL.md` - Core 5-step workflow:
   - Step 1: Select Combat Feel Preset (`grounded_tactical` vs. `fluid_stylish`).
   - Step 2: Architect the Combo Graph (Primary Chain, Delay Branch, Contextual Dash/Air Entries, Weapon Art / Finisher Links, Loop-Back Guard).
   - Step 3: Tune Rhythm, Cadence & Escalation Curves (`dur`, `hitstop`, `knock`, `camFovOffset`, `camShake`, `stepDist`, plane alternation).
   - Step 4: Define the Cancel Priority Matrix (`cancelMoveU`, `cancelDashU`, `cancelArtU`, `bufferTTL`, early steer cutoff).
   - Step 5: Run Seam & Economy Audit, then emit the **Combo Flow Matrix** ready for `seamless-webgpu-combat-animation`.
2. `references/combo_graph_patterns.md` - Concrete AAA rhythm formulas, branching topologies (4-hit linear + delay branch, stance-loop, risk-reward economy), and preset tuning tables (`grounded_tactical` vs. `fluid_stylish`).
3. `references/toram_engine_schema.md` - Exact 1:1 mapping from `Combo Flow Matrix` columns into `toram_v2_webgpu` `ATTACK_MOVES`, `POSE_CHANNELS` handoff constants, and optional Phase 2 `04_input_camera.js` delay/cancel extensions.

---

## 4. Planned Phase 2 Engine Extensions (Optional Follow-Up)

When the user decides to enable branching Delay Combos and per-move cancel windows inside `toram_v2_webgpu`:

- **`src/engine/00f_keyframe_clips.js`**:
  - Add optional, backwards-compatible fields on `ATTACK_MOVES[stage]`:
    - `delayBranchStage: 0` (stage ID triggered if LMB is pressed fresh inside `[delayWindowStartU, delayWindowEndU]`).
    - `delayWindowStartU` / `delayWindowEndU` (strictly `followEnd <= delayWindowStartU < delayWindowEndU <= 1.0`).
    - `cancelDashU` (defaults to `strikeEnd` when omitted) and `cancelArtU` (defaults to `followEnd` when omitted).
- **`src/engine/04_input_camera.js`**:
  - Zero-allocation check inside `resolveContextualLightStage()`: if `attackTimer > 0 && curM.delayBranchStage && tNorm >= curM.delayWindowStartU && tNorm <= curM.delayWindowEndU && queuedMoveStage === 0`, return `curM.delayBranchStage`.
  - Respect `curM.cancelDashU` in `triggerDash()` and `curM.cancelArtU` in `canStartMoveNow(stage, true)`.
- **`tools/verify_combat.mjs`**:
  - Assert `followEnd <= delayWindowStartU < delayWindowEndU <= 1.0` whenever `delayBranchStage > 0`.
  - Assert every `nextLightStage` and `delayBranchStage` references a valid key in `ATTACK_MOVES` and either declares a `0.000`-delta handoff or an explicit inertializer transition.

---

## 5. Verification Checklist

- [ ] `plan/combo_manager_architecture.md` persisted in English inside `plan/`.
- [ ] `combo-manager` skill passes validation: kebab-case `name <= 64` chars, `description < 1024` chars, `SKILL.md < 500` lines, `0` em-dashes or en-dashes, blank line before every list.
- [ ] `skills:save_skill` returns `status: "created"` and temporary workspace drafting folder is cleaned up.
- [ ] Every schema field in `references/toram_engine_schema.md` matches the verified live properties in `src/engine/00f_keyframe_clips.js` and `src/engine/04_input_camera.js`.
