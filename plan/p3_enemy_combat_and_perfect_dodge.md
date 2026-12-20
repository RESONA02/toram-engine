# Engineering Plan: Phase P3 — Enemy Combat Loop, Perfect Dodge & Dual-Trail Polish

## 1. Objective & Scope

Close the remaining gameplay gap between the completed **Dual Swords v3 (12-move, 8-hit wide spine)** build and a fully playable, reactive action-RPG combat loop:

1. **Enemy-to-Player Attack & Damage Loop**: Add lightweight, zero-allocation enemy attack windup -> active -> recovery states in `17_monsters_and_lod.js` so monsters actively threaten the player instead of acting only as hit targets.
2. **Dodge I-Frame & Perfect Dodge Integration**: Connect enemy attack hits directly to `04_input_camera.js`'s existing `isPlayerInvulnerable()`, `dashIframeTimer`, and `perfectDodgeTimer` hooks, turning dodges into rewarding counter windows.
3. **Clean Twin-Trail Polish**: Keep `OUTER_SLASH_ARC_ENABLED = false` in `18_combat_vfx.js` (no outer billboard rings) and refine the physical Catmull-Rom ribbon trails so `Elucidator` (R) and `Dark Repulser` (L) read crisply on their own across all 12 moves.
4. **Matte HUD Player Status & Feedback**: Add minimal hairline player HP bar and subtle dodge/hit feedback consistent with the Anti-AI-Slop HUD aesthetic (zero emojis, zero neon glow).

**Explicitly excluded:**
- Do not modify `C:\Users\XRAY\toram_webgpu_v2` directly; work inside the extracted sandbox repo first.
- Do not re-enable outer `spawnSlashArc` billboards unless explicitly requested.
- Do not allocate heap objects inside per-frame monster or VFX update loops.

---

## 2. Verified Live Codebase Status

Inspected directly in `/working_dir/c_fd910af1105c6413/artifacts/inspect_org/toram_v2_webgpu`:

- **Already wired and passing (`verify_combat.mjs`, `TOTAL FAILURES: 0`)**:
  - `src/engine/00f_keyframe_clips.js`: 12 moves (`1..8` wide light spine, `9` Starburst Stream, `10` Eclipse Dive, `11` Delay A Rising Twin-Fang, `12` Delay B Klum Tri Pop Breaker), exact `0.00e+0` / `3.07e-7` handoffs.
  - `src/engine/04_input_camera.js`: `delayBranchStage`, `dashIframeTimer`, `perfectDodgeTimer`, `isPlayerInvulnerable()` exported.
  - `src/game/16_hero_character.js` & `16c_hero_body_outfit.js`: Independent R/L ground-clamp pitch sync (`swordPitch`, `swordPitchL`, `swordRollL`).
  - `src/game/18_combat_vfx.js`: Dual Catmull-Rom ribbon buffer (`TRAIL_MAX_VERTS * 2`), hoisted `emitCatmullRomRibbon`, `OUTER_SLASH_ARC_ENABLED = false`, swept dual-blade hit detection with 1024-entry epoch dedupe.
  - `src/game/20_audio_system.js`: Master soft limiter (`ratio: 12`), LPF warmth, `createStereoPanner`, flurry early-hit trim (`isFlurryEarly`).
  - `src/game/17_monsters_and_lod.js`: `poise` and directional `hitReact` already wired.
- **Verified missing gaps (target of this plan)**:
  - `src/game/17_monsters_and_lod.js`: `playerHp` (0 refs), `damagePlayer` (0 refs), monster `attackTimer` (0 refs).
  - `src/game/18_combat_vfx.js`: `isPlayerInvulnerable` not yet consumed for dodge-spark / counter feedback.

---

## 3. Detailed Changes per File

### A. `src/game/17_monsters_and_lod.js` — Lightweight Enemy Attack Loop
- Add flat numeric fields on pooled monster records (no per-frame allocations):
  - `atkCooldown` (initial random stagger `1.2..2.8s` so hordes never swing in lockstep).
  - `atkState` (`0 = idle/chase`, `1 = windup telegraph`, `2 = active strike`, `3 = recovery`).
  - `atkTimer` (seconds remaining in current state).
  - `atkHitFired` (`0 | 1` single-hit guard per swing).
- Archetype timing defaults (tuned for readable manual dodging):
  - **Skeleton**: `windup 0.48s`, `active 0.14s`, `recovery 0.62s`, `reach 2.05m`, `dmg 10`.
  - **Zombie**: `windup 0.62s`, `active 0.18s`, `recovery 0.80s`, `reach 1.95m`, `dmg 14`.
  - **DeathKnight**: `windup 0.56s`, `active 0.16s`, `recovery 0.72s`, `reach 2.75m`, `dmg 22`.
- **Stagger interrupt rule**: If `m.hitReactTimer > 0` or `m.poise <= 0`, cancel `atkState -> 0`, reset `atkHitFired = 0`, and push `atkCooldown >= 0.8s`.
- **Hit dispatch**: During `atkState === 2 && !atkHitFired`, test horizontal distance `<= reach` and forward cone dot `>= 0.35` against player `(p.x, p.z)`. Call `window.damagePlayer(dmg, m.x, m.z)` (if defined).
- **Zero-alloc visual telegraph**: During `atkState === 1`, lean the monster torso back slightly and tint rim glow warm amber so players can read incoming strikes cleanly before dodging.

### B. `src/engine/04_input_camera.js` — `damagePlayer()` & Perfect Dodge Payoff
- Add flat fields on `playerPos`:
  - `hp: 100`, `maxHp: 100`, `hurtTimer: 0.0`, `perfectDodgeFlash: 0.0`.
- Export `window.damagePlayer(amount, srcX, srcZ)`:
  1. If `isPlayerInvulnerable()` is true:
     - If `perfectDodgeTimer > 0`: trigger crisp brief hitstop (`0.045s`), set `perfectDodgeFlash = 0.28`, extend `dashRecentTimer` to `0.40s` so the next `LMB` immediately fires the lunging counter (`Stage 7: Split Skewer Lunge`), and return `"perfect_dodge"`.
     - Otherwise return `"evaded"`.
  2. If vulnerable and `hurtTimer <= 0`:
     - Subtract `amount` from `playerPos.hp` (clamp `>= 0`, soft auto-respawn or heal reset option when testing at 0 HP).
     - Set `hurtTimer = 0.42`, subtle camera shake, and light knockback away from `(srcX, srcZ)`.
     - Return `"hit"`.
- Decrement `hurtTimer` and `perfectDodgeFlash` inside `update(dt)`.

### C. `src/game/18_combat_vfx.js` — Clean Twin-Trail Polish & Dodge Spark
- Keep `OUTER_SLASH_ARC_ENABLED = false` so only the twin physical blade ribbons render.
- Tune Catmull-Rom ribbon taper/alpha slightly (crisp bright edge, cleaner tail decay) to preserve readability against grass and dark monsters without outer billboard arcs.
- On `perfect_dodge` event (polled from `playerPos.perfectDodgeFlash` rising edge, zero GC), spawn a compact radial cluster of cool silver-aqua sparks around the player.

### D. `src/game/20_audio_system.js` — Dodge & Hurt Cues
- Add two minimal, non-fatiguing cues routed through the existing soft limiter:
  - `playPerfectDodge()`: short warm filtered whoosh-chime (`LPF <= 3800 Hz`).
  - `playPlayerHurt()`: low muted thud (`LPF <= 1200 Hz`, no harsh HF transient).

### E. `src/app/index.template.html` — Minimal Matte HP Bar
- Add a slim top-left matte charcoal (`#121214`) container with a `1px` hairline border and restrained muted crimson/copper HP fill (`#B8533A`) plus a subtle `DODGE` status border flash when `perfectDodgeFlash > 0`. Zero emojis, zero neon glow.

### F. `tools/verify_combat.mjs` — P3 Assertions
- Assert `17_monsters_and_lod.js` implements `atkState`, `atkTimer`, and calls `damagePlayer`.
- Assert `04_input_camera.js` exports `window.damagePlayer`, handles `isPlayerInvulnerable()`, and exposes `perfectDodgeFlash`.
- Assert `18_combat_vfx.js` retains `OUTER_SLASH_ARC_ENABLED = false` and handles zero-alloc twin ribbon trails.
- Preserve all existing 49+ assertions (`0.00e+0` handoffs, `layout: 'auto' === 0`, unique DOM IDs, zero emojis).

---

## 4. Invariants & Edge Cases

- **No mob lockstep**: Stagger initial `atkCooldown` across monsters and cap simultaneous active attackers within `3.5m` to at most `2` so the player isn't unfairly dog-piled.
- **No mid-hitstop hurt spam**: `hurtTimer = 0.42s` grants brief post-hit grace; never drain HP during `hitstopTimer > 0`.
- **Single-file bundle integrity**: Every edited module must compile cleanly through `node tools/build.mjs` and pass `node tools/verify_combat.mjs toram_v2_webgpu.html` with `TOTAL FAILURES: 0`.

---

## 5. Execution & Verification Checklist

- [x] Implement Step A (`17_monsters_and_lod.js` enemy attack loop & telegraph).
- [x] Implement Step B (`04_input_camera.js` `window.damagePlayer` + Perfect Dodge counter window).
- [x] Implement Step C (`18_combat_vfx.js` twin-trail polish + perfect-dodge spark burst).
- [x] Implement Step D (`20_audio_system.js` dodge/hurt cues).
- [x] Implement Step E (`index.template.html` matte HP bar).
- [x] Implement Step F (`tools/verify_combat.mjs` P3 assertions).
- [x] Run `node tools/build.mjs && node tools/generate_index.mjs && node tools/verify_combat.mjs toram_v2_webgpu.html`.
- [x] Sync updated HTML to Canvas output and verify live behavior.
