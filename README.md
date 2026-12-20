# Toram Monsoon v2 — WebGPU

Modular source repository for a single-file WebGPU 3D anime action RPG with a 12-move seamless greatsword combat system, procedural terrain and foliage, hybrid 4x MSAA hero rendering, hemi-octahedral impostors, and procedural WebAudio.

The built bundle [`toram_v2_webgpu.html`](toram_v2_webgpu.html) is kept at the project root so it can be served or opened directly, while all source code, WGSL shaders, and audio assets are cleanly separated under `src/` and `assets/`.

## Quick Start

Requires **Node.js >= 18** (zero npm dependencies).

```bash
# Serve locally and open http://127.0.0.1:8765/toram_v2_webgpu.html
npm run serve

# Rebuild toram_v2_webgpu.html from src/ and assets/
npm run build

# Verify toram_v2_webgpu.html is in sync with src/ (syntax + SHA-256)
npm run check

# Run static, WGSL, HUD, and C1 pose-handoff checks
npm run verify:combat

# Regenerate INDEX.json, docs/architecture.md, docs/combat_moves.md
npm run docs
```

Equivalent direct commands without `npm`: `node tools/serve.mjs`, `node tools/build.mjs`, `node tools/build.mjs --check`, `node tools/verify_combat.mjs`, `node tools/generate_index.mjs`.

## Directory Structure

```text
.
├── AGENTS.md                 # AI-agent entry point, routing table, invariants
├── INDEX.json                # Machine-readable catalog of all files, symbols & entry points
├── README.md                 # Project overview & quickstart
├── package.json              # Zero-dependency Node scripts
├── toram_v2_webgpu.html      # Built standalone WebGPU bundle
├── assets/
│   └── audio/                # 8 extracted MP3 assets + manifest.json
├── docs/
│   ├── architecture.md       # Auto-generated module, shader & asset catalog
│   ├── combat_moves.md       # Auto-generated 12-move greatsword table
│   └── plans/                # Original design & optimization notes
├── src/
│   ├── manifest.json         # Deterministic build order manifest
│   ├── app/                  # HTML template, styles.css, boot_hud.js
│   ├── config/               # game_config.json (world, camera, sky, grass)
│   ├── engine/               # 20 core engine JS modules
│   ├── game/                 # 21 game systems, hero, UI, VFX, audio, bootstrap
│   └── shaders/              # 30 WGSL shaders (compute, engine, foliage, world) + manifest.json
└── tools/
    ├── build.mjs             # Deterministic bundle builder + syntax & SHA-256 checker
    ├── serve.mjs             # Local HTTP static server (127.0.0.1:8765)
    ├── verify_combat.mjs     # Automated combat, WGSL, HUD & handoff verifier
    └── generate_index.mjs    # Regenerates INDEX.json & auto-generated docs
```

## Controls

| Action | Input |
|---|---|
| Move | `W` `A` `S` `D` |
| Camera orbit / zoom | Mouse drag / scroll |
| Light Combo (4-hit chain: `1 -> 2 -> 3 -> 5`) | `LMB` / `J` / Touch Attack |
| Charged Colossal Cleave (`9`) | Hold `LMB` / `J` / Touch Attack (`>= 0.24s`) |
| Running Slash (`6`) | Attack while running (`speed > 4.0`) |
| Dash Piercing Thrust (`7`) | Attack during or right after Dash |
| Jump Plunge Slam (`8`) | Attack while airborne |
| Moonlight Greatsword Art (`4`) | `RMB` / `K` / `4` |
| Rising Sky-Breaker (`10`) | `Q` / `1` |
| Tempest Whirlwind (`11`) | `E` / `2` |
| Lion's Claw (`12`) | `X` / `3` |
| Dash / Jump | `Shift` / `Space` |
| GodCam / Profiler | `G` / `P` |

## For AI Agents

Read [`AGENTS.md`](AGENTS.md) and [`INDEX.json`](INDEX.json) first instead of reading the generated `toram_v2_webgpu.html` bundle. All edits belong in `src/` or `assets/`, followed by `node tools/build.mjs` and `node tools/verify_combat.mjs`.
