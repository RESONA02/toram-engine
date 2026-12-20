# Engineering Plan: AAA Combat Upgrade (P1 Swept Hit Precision + P2 Poise, Directional Hit-React, Dodge I-Frames & Enemy Telegraph Loop)

## 1. Objective & Scope

Elevate the **Dual Swords v3 (12-Move 8-Hit Wide Horizontal)** build in `toram_v2_webgpu` from one-way target practice into a responsive, zero-allocation AAA action-RPG combat loop:

- **P1 (Hit-Detection Precision & 1,000-Horde Safety)**: Add mid-frame (`t = 0.5`) swept dual-blade sub-stepping, scale-aware monster torso capsules (`0.90 * m.sc`), and `Uint16Array(1000)` epoch deduplication replacing the 31-bit `1 << mi` bitmask overflow in `moonWaves`.
- **P2a (Poise / Stagger & Directional Hit-React)**: Add contiguous TypedArray poise & hit-react channels across all 1,000 monsters (`25 KB` total), per-archetype poise budgets (Skeleton / Zombie / DeathKnight), guard-break stagger states, and additive directional flinch animation matching the exact slash side.
- **P2b (Dodge I-Frames & Perfect Dodge)**: Add `DASH_IFRAME_DURATION = 0.18s`, `PERFECT_DODGE_WINDOW = 0.10s`, `invulnFlags` bitmask, `isPlayerInvulnerable()`, and Perfect Dodge reward state (`1.35x` next-hit counter boost + dash cooldown reset).
- **P2c (Enemy Melee Telegraph & Attack Dispatch)**: Add lightweight, zero-alloc close-range monster melee windup (`0.42s` telegraph) and strike dispatch so Dodge I-Frames and Perfect Dodge have live, verifiable gameplay feedback.

---

## 2. Verified Codebase Findings (Live Audit)

Inspected directly in `/working_dir/c_fd910af1105c6413/artifacts/inspect_org/toram_v2_webgpu`:

- **Already Implemented (Excluded from Duplicate Work)**:
  - `src/game/18_combat_vfx.js` (lines `545-552`, `640-650`, `1442-1443`): `closestDistSqSegPoint(...)`, `_prevBaseR/TipR`, and `_prevBaseL/TipL` endpoint checks at `t = 0.0` and `t = 1.0` are already present inside `dispatchMoveHit()`.
  - `src/app/index.template.html` (lines `148-186`): Lock-On (`T`), Auto-Attack (`V`), and Dual Swords v3 matte HUD slots (`sk-btn-10` Eclipse, `sk-btn-9` Starburst, `sk-btn-8` Grand Horizon) are already wired.
- **Verified Gaps to Close**:
  - `src/game/18_combat_vfx.js:641`: `capY = m.y + 0.90` ignores monster scale (`DeathKnight` has `sc: 1.28`).
  - `src/game/18_combat_vfx.js:643-650`: Only tests `t = 0` and `t = 1`; high-velocity 360-degree spins (`~45 m/s` tip speed) travel `~0.75 m` in one 60 FPS frame and need a `t = 0.5` mid-segment check.
  - `src/game/18_combat_vfx.js:1272-1278`: `w.hitMask & (1 << mi)` overflows 32-bit signed integers for any monster index `mi >= 31` (horde has 1,000 monsters).
  - `src/engine/01b_archetype_world.js:57-118`: No poise or directional hit-react TypedArrays exist yet.
  - `src/game/17_monsters_and_lod.js:522-526`: `ARCHETYPES` lacks `maxPoise`, `poiseRegen`, `poiseDelay`, and enemy melee telegraph/strike dispatch does not yet exist.
  - `src/engine/04_input_camera.js:17, 90, 226-254`: `DASH_DURATION = 0.24` has no `dashIframeTimer`, `perfectDodgeTimer`, `invulnFlags`, or `isPlayerInvulnerable()` helper.
- **Explicit Boundary**:
  - All edits remain strictly inside `/working_dir/c_fd910af1105c6413/artifacts/inspect_org/toram_v2_webgpu`; do not touch `C:\Users\XRAY\toram_webgpu_v2`.

---

## 3. Detailed Changes Per File

### Batch 1 — P1: Swept Dual-Blade Sub-Stepping & 1,000-Horde Epoch Dedupe

- **`src/game/18_combat_vfx.js`**:
  - Preallocate module-scope `_moonWaveEpoch = new Uint16Array(1024)` and `let _moonWaveCurEpoch = 1;` (zero per-frame heap allocation; wrap & `.fill(0)` on `65535`).
  - Replace `w.hitMask & (1 << mi)` at lines `1272-1278` with per-wave epoch check (`_moonWaveEpoch[mi] === w.epoch`).
  - In `dispatchMoveHit()` (lines `640-650`):
    - Use scale-aware `capY = m.y + 0.90 * (m.sc || 1.0)`.
    - Add scalar `t = 0.5` midpoint segment check between `(_prevBaseR, _prevTipR)` and `(swBaseR, swTipR)` (and same for Left blade) with zero temporary arrays/objects.
    - Compute hit-side sign (`hitSide = (fwdX * (m.z - p.z) - fwdZ * (m.x - p.x)) >= 0 ? 1 : -1`) and pass into P2a poise/hit-react fields.

### Batch 2 — P2a: Poise / Stagger & Directional Hit-React (`25 KB` SoA)

- **`src/engine/01b_archetype_world.js`**:
  - Inside `defineArchetype()` (`lines 87-118`), allocate 7 flat contiguous TypedArrays per archetype:
    - `poise: new Float32Array(capacity)`
    - `poiseRegenDelay: new Float32Array(capacity)`
    - `hitReactTimer: new Float32Array(capacity)`
    - `hitReactDur: new Float32Array(capacity)`
    - `hitReactDirX: new Float32Array(capacity)`
    - `hitReactDirZ: new Float32Array(capacity)`
    - `hitReactSide: new Int8Array(capacity)`
- **`src/game/17_monsters_and_lod.js`**:
  - Extend `ARCHETYPES` (`lines 522-526`):
    - `Skeleton`: `maxPoise: 40, poiseRegen: 12, poiseDelay: 2.2`
    - `Zombie`: `maxPoise: 65, poiseRegen: 10, poiseDelay: 2.6`
    - `DeathKnight`: `maxPoise: 180, poiseRegen: 22, poiseDelay: 3.2`
  - Mirror fields on monster objects at spawn/init (`639-658`, `750-769`) and reset on respawn (`1320-1330`, `2125-2165`, `2225-2235`).
  - In monster update loop: decrement `poiseRegenDelay` & `hitReactTimer`; regenerate `poise` toward `maxPoise` when `poiseRegenDelay <= 0`.
  - In monster pose rendering: apply additive directional flinch (`hr = Math.sin((m.hitReactTimer / m.hitReactDur) * Math.PI)`) pitching torso back along `(hitReactDirX, hitReactDirZ)` and twisting shoulder by `hitReactSide * 0.34 * hr`.
- **`src/game/18_combat_vfx.js`**:
  - On hit in `dispatchMoveHit()`: deduct `poiseDmg` (`isHeavy ? 44 : 18`, `1.25x` on thrusts/breakers), set `m.poiseRegenDelay = arch.poiseDelay`, trigger directional flinch (`m.hitReactTimer = m.hitReactDur = isHeavy ? 0.34 : 0.22`).
  - When `m.poise <= 0`: trigger **Guard-Break Stagger** (`m.staggerTimer = isBoss ? 1.15 : 0.95`, reset `m.poise = arch.maxPoise`, emit copper stagger burst particles, extra `0.03s` hitstop).

### Batch 3 — P2b & P2c: Dodge I-Frames, Perfect Dodge & Enemy Telegraph Loop

- **`src/engine/04_input_camera.js`**:
  - Add constants near line `17`: `DASH_IFRAME_DURATION = 0.18`, `PERFECT_DODGE_WINDOW = 0.10`, `INVULN_DASH = 1`, `INVULN_PLUNGE = 2`, `INVULN_GOD = 4`.
  - Add flat numeric fields on `playerPos`: `dashIframeTimer: 0.0`, `perfectDodgeTimer: 0.0`, `perfectDodgeBuffTimer: 0.0`, `invulnFlags: 0`.
  - Set `dashIframeTimer = DASH_IFRAME_DURATION`, `perfectDodgeTimer = PERFECT_DODGE_WINDOW`, and `invulnFlags |= INVULN_DASH` inside `triggerDash()`.
  - Clear `dashIframeTimer` / `INVULN_DASH` if canceled into an attack in `startMove()`; do **not** clear inside `clearCombatTransientState()`.
  - Decrement timers in `update(dt)` and clear flag bits when expired.
  - Expose `isPlayerInvulnerable()`, `isPerfectDodgeActive()`, and `triggerPerfectDodgeReward()` (grants `0.055s` crisp hitstop, resets `dashCooldown = 0`, sets `perfectDodgeBuffTimer = 2.8s` for `1.35x` counter damage).
- **`src/game/17_monsters_and_lod.js`**:
  - Add zero-alloc melee telegraph state on close active monsters (`atkWindup: 0`, `atkCooldown: 0`, `atkStrikeFired: false`):
    - When alive, un-staggered (`staggerTimer <= 0`), and within `dist < 1.95 * m.sc` while `atkCooldown <= 0`: start `atkWindup = 0.44` (visible lunge-coil + brief warm red-amber `hitFlash` telegraph pulse).
    - At `atkWindup <= 0.06` (`!atkStrikeFired`): test distance `< 2.15 * m.sc`.
      - If `isPerfectDodgeActive()` -> invoke `triggerPerfectDodgeReward()` + spawn cyan counter-spark ring.
      - Else if `isPlayerInvulnerable()` -> clean miss (no hurt).
      - Else -> set `p.hurtTimer = 0.28`, subtle camera shake (`0.14`), and light knockback.
    - Reset `atkCooldown = isBoss ? 1.85 : 2.35` (jittered deterministically by monster index).

---

## 4. Invariants, Edge Cases & Fallbacks

1. **Zero per-frame GC**: No `new`, `.push()`, or object literals inside `dispatchMoveHit()`, monster update, or `04_input_camera.js` update loops.
2. **Dummy Protection**: Training dummies (`m.isDummy`) still show directional flinch & poise-break sparks for visual testing, without dying or initiating melee attacks against the player.
3. **Player Survivability**: Enemy melee hits trigger brief `hurtTimer` feedback and knockback rather than hard game-over locks, preserving uninterrupted combo sandbox testing.
4. **Backwards Compatibility**: All new `playerPos` and monster fields default safely to `0` if read before initialization.

---

## 5. Verification Checklist

- [ ] `node tools/build.mjs` succeeds cleanly with `0` syntax errors and valid SHA-256.
- [ ] `node tools/generate_index.mjs` updates `INDEX.json`, `docs/architecture.md`, and `docs/combat_moves.md`.
- [ ] Add static assertions to `tools/verify_combat.mjs`:
  - `18_combat_vfx.js` uses `_moonWaveEpoch` (`Uint16Array`) with zero `1 << mi` bitmask overflow.
  - `18_combat_vfx.js` includes `t = 0.5` swept midpoint check and `m.sc`-scaled `capY`.
  - `01b_archetype_world.js` defines `poise` and `hitReactTimer` TypedArrays.
  - `04_input_camera.js` exposes `DASH_IFRAME_DURATION`, `PERFECT_DODGE_WINDOW`, and `isPlayerInvulnerable`.
  - Zero `new Float32Array` / `new Array` / `.push(` inside hot update loops.
- [ ] `node tools/verify_combat.mjs toram_v2_webgpu.html` exits with `TOTAL FAILURES: 0`.
- [ ] Stage updated HTML build to `/working_dir/c_fd910af1105c6413/artifacts/file_generation/ttl=63d/output/toram_v2_webgpu_dual_swords_v3_aaa.html` and open in Canvas.
