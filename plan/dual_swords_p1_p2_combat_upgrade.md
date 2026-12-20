# Engineering Plan: Dual Swords v3 P1/P2 Combat Upgrade (Swept Dual-Blade Hit Detection, Poise/Stagger & Dodge I-Frames)

## 1. Objective & Scope

Upgrade the active **Dual Swords v3 (12-move, 8-hit wide horizontal spine)** build from point-in-cone hit detection to true AAA melee feel with **zero per-frame heap allocations**:

- **P1 — Swept Dual-Blade Hit Detection (`src/game/18_combat_vfx.js`)**: Register hits against monsters directly along the swept 3D blade segments of both **Elucidator (R, `1.08 m`)** and **Dark Repulser (L, `1.06 m`)**, eliminating phantom misses on wide horizontal sweeps and fixing the 31-bit hit-mask overflow past monster index 30.
- **P2a — Poise, Stagger & Directional Hit-React (`src/engine/01b_archetype_world.js`, `src/game/17_monsters_and_lod.js`)**: Add contiguous TypedArray poise pools (`~25 KB` total for 1,000 horde monsters), per-archetype poise thresholds, and additive directional flinch poses synced to the strike direction.
- **P2b — Dodge I-Frames & Perfect-Dodge Window (`src/engine/04_input_camera.js`)**: Add explicit dash invulnerability frames (`DASH_IFRAME_DURATION = 0.18 s` inside `DASH_DURATION = 0.24 s`), a `PERFECT_DODGE_WINDOW = 0.10 s`, and `isPlayerInvulnerable()` ready to hook into enemy-to-player damage dispatch.

**Out of Scope (Explicitly Excluded)**:
- Do not modify `C:\Users\XRAY\toram_webgpu_v2` directly; work strictly inside `/working_dir/c_fd910af1105c6413/artifacts/inspect_org/toram_v2_webgpu`.
- Do not alter the verified 12-move `ATTACK_MOVES` timing or `0.000`-delta handoffs in `src/engine/00f_keyframe_clips.js`.

---

## 2. Verified Codebase Anchors

From prior read-only audits against the active `toram_v2_webgpu` codebase:

- **`src/game/18_combat_vfx.js`**:
  - `swBaseL` / `swTipL` are fetched at lines `689-692`, but `dispatchMoveHit()` (lines `531-684`) currently performs a point-in-cone check (`607-621`) instead of swept blade collision.
  - Existing hit deduplication uses a 31-bit bitmask (`line 1002`), overflowing whenever monster index `> 30`.
- **`src/game/17_monsters_and_lod.js` & `src/engine/01b_archetype_world.js`**:
  - Archetypes defined at `17_monsters_and_lod.js:522-526`: `Skeleton`, `Zombie`, `DeathKnight`.
  - `defineArchetype()` (`01b_archetype_world.js:93-118`) supports adding parallel contiguous TypedArrays with zero runtime GC overhead.
  - Monster JS mirrors sit at `17_monsters_and_lod.js:614-669`, `725-780`, resets at `1272-1279`, `2059-2066`, `2089-2096`, sync at `1432-1437`, and additive pose block at `1577-1584`.
- **`src/engine/04_input_camera.js`**:
  - Player state at lines `90-94`, `clearCombatTransientState()` at `190-203`, `triggerDash()` at `244-253`, `startMove()` dash cancel at `331-333`, timer decrement in `update(dt)` at `809-818`, and public exports at `1174-1194`.
- **Known Gap**: Enemy-to-player damage dispatch does not yet exist in `17_monsters_and_lod.js` or `18_combat_vfx.js`; P2b prepares the full i-frame state machine and query API so enemy attacks can consume it cleanly later.

---

## 3. Implementation Design

### Phase P1 — Swept Dual-Blade Hit Detection (`src/game/18_combat_vfx.js`)

1. **Preallocated Scratch State (Zero GC)**:
   - `_prevBaseR`, `_prevTipR`, `_prevBaseL`, `_prevTipL` (`new Float32Array(3)` each) + `_hasPrevBlade = false` reset whenever `attackMoveSeq` changes.
   - `_hitEpochR = new Uint16Array(1000)`, `_hitEpochL = new Uint16Array(1000)`, and rolling `_curEpoch = 1` (wrapped cleanly at `65535`, zeroing arrays on wrap).
2. **Scalar Closest-Distance Helper**:
   - Inline zero-alloc `closestDistSqSegPoint(ax, ay, az, bx, by, bz, px, py, pz)` returning squared distance from blade segment `A->B` to monster torso center `(m.x, m.y + 0.90 * m.sc, m.z)`.
3. **Sub-Stepped Dual-Blade Sweep**:
   - During active hit window (`windupEnd <= atkU <= strikeEnd`), broad-phase reject any monster where `dx * dx + dz * dz > maxSweepR2`.
   - Sub-step `t = 0.0, 0.5, 1.0` between previous-frame and current-frame endpoints for **both** R (`Elucidator`) and L (`Dark Repulser`).
   - Test against `(capsuleR + bladePad)^2` where `bladePad = 0.28 m` preserves generous game-feel on wide horizontal arcs (Stages `1..8`).
   - Record monster index in `_hitEpochR[i]` or `_hitEpochL[i]` so each blade hits each target once per swing phase while allowing authentic **twin-blade hits** on dual-blade cross attacks.
   - Retain the existing cone check strictly as a fallback when `swBase`/`swTip` are missing.

### Phase P2a — Poise, Stagger & Directional Hit-React (`01b_archetype_world.js`, `17_monsters_and_lod.js`)

1. **Archetype Poise Profiles**:
   - `Skeleton`: `maxPoise: 40`, `poiseRegen: 12 /s`, `poiseDelay: 2.2 s`.
   - `Zombie`: `maxPoise: 65`, `poiseRegen: 10 /s`, `poiseDelay: 2.6 s`.
   - `DeathKnight`: `maxPoise: 180`, `poiseRegen: 22 /s`, `poiseDelay: 3.2 s`.
2. **TypedArray Pools (`25 KB` for 1,000 horde)**:
   - `Float32Array`: `poise`, `poiseRegenDelay`, `hitReactTimer`, `hitReactDur`, `hitReactDirX`, `hitReactDirZ`.
   - `Int8Array`: `hitReactSide` (`-1` left cut, `+1` right cut, `0` frontal/thrust).
3. **Poise Break & Additive Flinch**:
   - Light hits deal `poiseDmg = 14..24`; heavy finishers (`8`, `9[3]`, `10`, `12[2]`) deal `48..75` so **Delay B (`Klum Tri Pop Breaker`)** reliably breaks `Skeleton`/`Zombie` poise.
   - On hit, set `hitReactDur = isHeavy ? 0.28 : 0.16`, `hitReactTimer = hitReactDur`, and blend additive torso/head flinch via `hr = Math.sin((hitReactTimer / hitReactDur) * Math.PI)`.
   - After `poiseRegenDelay` expires, regenerate `poise` smoothly back to `maxPoise`.

### Phase P2b — Dodge I-Frames (`src/engine/04_input_camera.js`)

1. **Constants**:
   - `DASH_IFRAME_DURATION = 0.18` (first 180 ms of `0.24 s` dash).
   - `PERFECT_DODGE_WINDOW = 0.10` (first 100 ms for future slow-mo/counter bonus).
   - Bitmask: `INVULN_DASH = 1`, `INVULN_PLUNGE_ARMOR = 2`, `INVULN_DEBUG_GOD = 4`.
2. **Lifecycle**:
   - Set `dashIframeTimer = DASH_IFRAME_DURATION`, `perfectDodgeTimer = PERFECT_DODGE_WINDOW`, and `invulnFlags |= INVULN_DASH` inside `triggerDash()`.
   - Clear `INVULN_DASH` on dash-attack cancel in `startMove()` (do **not** clear inside `clearCombatTransientState()`).
   - Decrement timers cleanly inside `update(dt)` and expose `isPlayerInvulnerable()` / `isPerfectDodgeActive()` on the returned API.

---

## 4. Invariants & Edge Cases

- **Zero per-frame GC allocations** in `18_combat_vfx.js`, `17_monsters_and_lod.js`, and `04_input_camera.js`.
- **Epoch Wrap Safety**: Reset `_hitEpochR.fill(0)` / `_hitEpochL.fill(0)` when `_curEpoch` hits `65535`.
- **No Unintended Self-Hits on Multi-Hit**: Advance `_curEpoch` whenever a new `hitIndex` inside `moveDef.hits[]` fires, or on `attackMoveSeq` change.
- **Backward Compatibility**: All existing cone-hit timings, VFX spawns, and `ATTACK_MOVES` values remain untouched if blade endpoints are unavailable.

---

## 5. Verification Checklist

- [ ] `node tools/build.mjs` succeeds with `0` syntax errors across all JS modules and WGSL shaders.
- [ ] `node tools/verify_combat.mjs toram_v2_webgpu.html` reports `TOTAL FAILURES: 0` plus new assertions confirming:
  - `_hitEpochR` / `_hitEpochL` (`Uint16Array`) exist in `18_combat_vfx.js`.
  - No `new Float32Array` / `.push(` / `Object.assign` inside hot swept-hit loop.
  - `poise` / `hitReactTimer` TypedArrays declared in `01b_archetype_world.js`.
  - `DASH_IFRAME_DURATION`, `PERFECT_DODGE_WINDOW`, and `isPlayerInvulnerable` exposed in `04_input_camera.js`.
- [ ] Re-copy verified bundle to `artifacts/file_generation/ttl=63d/output/` and open in Canvas.
