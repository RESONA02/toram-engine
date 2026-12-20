# AGENTS.md — AI Agent Guide for `toram_v2_webgpu`

Start here before editing any code. Do **not** read the 2.6 MB generated bundle `toram_v2_webgpu.html` directly — edit the categorized files under `src/` or `assets/`, then rebuild.

## 1. Quick Orientation

- **What this is**: WebGPU 3D anime action RPG featuring a 12-move seamless greatsword combat system, procedural terrain/foliage, hemi-octahedral impostors, hybrid 4x MSAA hero pass, and procedural WebAudio.
- **Source of truth**: `src/` + `assets/` + `src/manifest.json`.
- **Single-file build output**: `toram_v2_webgpu.html` (generated deterministically by `tools/build.mjs` so double-click / static hosting works without CORS or npm packages).
- **Machine-readable index**: Read `INDEX.json` first to locate exact file paths, line counts, window globals, functions, and WGSL entry points in one shot.
- **Module catalog**: `docs/architecture.md`.
- **Combat move table**: `docs/combat_moves.md`.
- **Original design notes**: `docs/plans/`.

## 2. Standard Edit -> Build -> Verify Loop

```bash
# 1. Edit files under src/ (or assets/audio/)
# 2. Rebuild standalone HTML bundle and validate script syntax
node tools/build.mjs

# 3. Regenerate INDEX.json, docs/architecture.md, docs/combat_moves.md (when structure/moves change)
node tools/generate_index.mjs

# 4. Run static, WGSL, HUD, and C1 pose-handoff verification
node tools/verify_combat.mjs toram_v2_webgpu.html

# 5. Optional: verify bundle matches src/ without overwriting
node tools/build.mjs --check

# 6. Optional: serve locally for live WebGPU testing
node tools/serve.mjs
# -> http://127.0.0.1:8765/toram_v2_webgpu.html
```

Zero npm dependencies are required (Node.js >= 18 only).

## 3. Task-to-File Routing Table

| Task | Edit File(s) |
|---|---|
| Layout, HUD CSS, Anti-AI-Slop styles | `src/app/styles.css`, `src/app/index.template.html` |
| Inline FPS mini badge observer | `src/app/boot_hud.js` |
| World/camera/sky/grass constants (`CFG`) | `src/config/game_config.json` |
| Attack timings, hitboxes, `ATTACK_MOVES[1..12]`, C1 Hermite keyframes | `src/engine/00f_keyframe_clips.js` |
| Shared animation math / springs | `src/engine/00e_anim_math.js` |
| Terrain heightfield, walkable stones, wall/collider logic | `src/engine/02_spatial_collision.js` |
| WebGPU device, global `@group(0)`, mipmaps | `src/engine/03_gpu_device.js` |
| WASD/mouse/touch controls, LMB charge, RMB Moonlight state machine, camera | `src/engine/04_input_camera.js` |
| Core loop, hitstop, telemetry, power governor | `src/engine/05_engine_core.js` |
| Hero rig, 39-ch PoseInertializer, Leg IK, grounded anti-sink, blade clamp | `src/game/16_hero_character.js` |
| Hero hair springs, face, glasses | `src/game/16b_hero_hair_face.js` |
| Hero body, outfit, boots | `src/game/16c_hero_body_outfit.js` |
| Greatsword & weapon geometry | `src/game/16d_weapons.js` |
| Anim Lab UI / Pose Editor UI | `src/game/16e_anim_tuning_ui.js`, `src/game/16f_pose_editor_ui.js` |
| Monsters, horde, airborne launch physics, impostors | `src/game/17_monsters_and_lod.js` |
| Hit detection, shockwave/thrust VFX, 4x Catmull-Rom blade trail | `src/game/18_combat_vfx.js`, `src/shaders/world/combat_vfx.wgsl` |
| Death gibs, bone shards, crimson spray | `src/game/18b_death_gibs_vfx.js`, `src/shaders/world/death_gibs.wgsl` |
| Atmosphere (wind, pollen, mist, birds) | `src/game/19_atmosphere_vfx.js`, `src/shaders/world/atmosphere_vfx.wgsl` |
| Combat SFX & monsoon ambience (keep warm 47-240 Hz) | `src/game/20_audio_system.js`, `assets/audio/*.mp3` |
| World/foliage/post-process shaders | `src/shaders/{compute,engine,foliage,world}/*.wgsl` |
| System mount order & bootstrap | `src/game/99_game_bootstrap.js` |

## 4. Non-Negotiable Engineering Invariants

1. **Shared IIFE load order**: All 41 files under `src/engine/` and `src/game/` are concatenated verbatim inside a single strict-mode IIFE in the exact order listed in `src/manifest.json`. Do not add ES `import`/`export` statements inside `src/engine/` or `src/game/`.
2. **Zero `layout: 'auto'`**: Always use explicit WebGPU bind group layouts.
3. **Zero per-frame GC allocations** in hot render/animation loops (reuse typed arrays and scratch vectors).
4. **100% manual WASD direction** in `src/engine/04_input_camera.js` — zero monster auto-magnetism.
5. **Exact pose-matched combo handoffs** (`0.000` delta): `1->2`, `2->3`, `3->5 (mod 2*pi)`, and Moonlight `4R <-> 4L`. Always re-run `node tools/verify_combat.mjs` after editing clips.
6. **Anti-sink grounding on all grounded states**: Keep `shouldGroundPlant` active for idle, walk, run, dash, and combat whenever `p.grounded && (p.y || 0) <= 1e-4` (excluding airborne/leap/flip and Pose Editor override).
7. **Warm low-end WebAudio**: Embedded MP3 greatsword samples peak around `47-234 Hz`. Do not add unfiltered high-frequency `sine`/`triangle` tones or high-Q `whiteNoise` whistles in `src/game/20_audio_system.js`.
8. **UI / HUD Anti-AI-Slop standard**: Matte charcoal surfaces (`#121214`, `#16161a`), hairline `1px` borders, clean stroke SVG icons (`20x20`), no emojis in HUD/navigation, no neon glow / heavy `box-shadow` / `text-shadow`, restrained palette (Matte Copper `#b8733a`, Moonlight Teal `#26b8b2` reserved for Stage 4).
9. **Pure LF line endings**: Keep source files LF (`\n`) so `tools/build.mjs --check` stays deterministic across OSes.

## 5. Adding or Reordering a Module / Shader / Audio File

- **JS module**: Add file under `src/engine/` or `src/game/`, add entry in `src/manifest.json` (`modules`), rebuild, regenerate index.
- **WGSL shader**: Add `.wgsl` file under `src/shaders/<category>/`, register `{ key, category, path }` in `src/shaders/manifest.json`, rebuild.
- **Audio MP3**: Place `.mp3` in `assets/audio/`, register `{ constName, path }` in `assets/audio/manifest.json`, rebuild (it is automatically base64-inlined into `toram_v2_webgpu.html`).
