# Greatsword Combat Moves (`ATTACK_MOVES`)

Auto-generated from `src/engine/00f_keyframe_clips.js` by `node tools/generate_index.mjs`.

- **Total Moves**: 13
- **Pose Channels (28)**: `hipY`, `hipRx`, `hipRy`, `chRx`, `chRy`, `aRRx`, `aRRy`, `aRRz`, `eRRx`, `swordPitch`, `swordRoll`, `aLRx`, `aLRy`, `aLRz`, `eLRx`, `swordPitchL`, `swordRollL`, `lLRx`, `lLRz`, `lRRx`, `lRRz`, `kLRx`, `kRRx`, `hipX`, `hipZ`, `spin`, `flip`, `leapY`

| Stage | Name | Input | Category | IK Mode | Dur (s) | Windup | Strike | Follow | Cancel | Hits | Chain From | Chain Start T |
|---:|---|---|---|---|---:|---:|---:|---:|---:|---:|---|---:|
| 1 | R-Kesa Solo + L-Guard | `LMB` | `light` | `grounded_step` | 0.66 | 0.24 | 0.46 | 0.62 | 0.66 | 1 | - | 0 |
| 2 | L-Backhand Horizon | `LMB` | `light` | `grounded_step` | 0.72 | 0.22 | 0.52 | 0.66 | 0.7 | 1 | 1 | 0.2 |
| 3 | Opposite Scissor Shear | `LMB` | `light` | `grounded_step` | 0.76 | 0.22 | 0.54 | 0.66 | 0.72 | 2 | 2 | 0.2 |
| 4 | Hammer & Wing | `LMB` | `light` | `grounded_step` | 0.88 | 0.26 | 0.58 | 0.68 | 0.74 | 2 | 3 | 0.2 |
| 5 | Dual-Plane 360 Halo | `LMB` | `light` | `spin_root` | 0.64 | 0.2 | 0.6 | 0.68 | 0.74 | 2 | 4 | 0.2 |
| 6 | Sinawali Alternating 8 | `LMB` | `light` | `grounded_step` | 0.7 | 0.2 | 0.58 | 0.68 | 0.74 | 2 | 5 | 0.2 |
| 7 | Split Skewer Lunge | `LMB` | `light` | `grounded_step` | 0.59 | 0.22 | 0.56 | 0.7 | 0.76 | 1 | 6 | 0.2 |
| 8 | Grand Outward X-Scissors | `LMB` | `light` | `spin_root` | 0.52 | 0.22 | 0.66 | 0.78 | 0.82 | 2 | 7 | 0.2 |
| 9 | Starburst Stream | `RMB` | `art` | `spin_root` | 1.1 | 0.14 | 0.76 | 0.86 | 0.88 | 4 | - | 0 |
| 10 | Eclipse Dive | `Q` | `art` | `airborne_free` | 0.87 | 0.42 | 0.6 | 0.78 | 0.82 | 1 | - | 0 |
| 11 | Rising Twin-Fang | `PAUSE` | `light` | `grounded_step` | 0.59 | 0.22 | 0.54 | 0.7 | 0.74 | 2 | 3 | 0.2 |
| 12 | Klum Tri Pop Breaker | `PAUSE` | `light` | `grounded_step` | 0.94 | 0.2 | 0.64 | 0.78 | 0.82 | 3 | 5 | 0.2 |
| 13 | Inferno Fireball | `X` | `art` | `grounded_step` | 1.56 | 0.58 | 0.72 | 0.86 | 0.9 | 1 | - | 0 |

## Per-Move Hit Windows & Flags

- **#1 R-Kesa Solo + L-Guard** (`ds_kesa_solo_guard`): hit#1(u=0.35, dmg=22-29, range=1.95, knock=2.6, launchVy=0, hitstop=0.032s, vfx=slash, sfx=light_1)
- **#2 L-Backhand Horizon** (`ds_left_backhand_horizon`): hit#1(u=0.38, dmg=24-31, range=2, knock=2.4, launchVy=0, hitstop=0.03s, vfx=slash, sfx=light_2)
- **#3 Opposite Scissor Shear** (`ds_opposite_scissor_shear`): hit#1(u=0.34, dmg=22-28, range=2.05, knock=2, launchVy=0, hitstop=0.024s, vfx=slash, sfx=light_1); hit#2(u=0.48, dmg=28-36, range=2.1, knock=2.6, launchVy=0, hitstop=0.036s, vfx=slash, sfx=light_2)
- **#4 Hammer & Wing** (`ds_hammer_and_wing`): hit#1(u=0.4, dmg=28-36, range=2.05, knock=2.4, launchVy=0, hitstop=0.032s, vfx=slash, sfx=light_2); hit#2(u=0.52, dmg=32-41, range=2.1, knock=3, launchVy=0, hitstop=0.044s, vfx=spin, sfx=spin)
- **#5 Dual-Plane 360 Halo** (`ds_dual_plane_halo`): hit#1(u=0.34, dmg=24-31, range=2.15, knock=2.6, launchVy=0, hitstop=0.026s, vfx=whirlwind, sfx=whirlwind_0); hit#2(u=0.54, dmg=34-43, range=2.2, knock=3.2, launchVy=0, hitstop=0.044s, vfx=spin, sfx=spin)
- **#6 Sinawali Alternating 8** (`ds_sinawali_alt_8`): hit#1(u=0.34, dmg=24-31, range=2.05, knock=2.2, launchVy=0, hitstop=0.026s, vfx=slash, sfx=light_1); hit#2(u=0.52, dmg=32-41, range=2.1, knock=2.8, launchVy=0, hitstop=0.038s, vfx=slash, sfx=light_2)
- **#7 Split Skewer Lunge** (`ds_split_skewer_lunge`): hit#1(u=0.4, dmg=34-43, range=2.25, knock=3, launchVy=0, hitstop=0.042s, vfx=thrust, sfx=thrust)
- **#8 Grand Outward X-Scissors** (`ds_grand_outward_scissors`): hit#1(u=0.38, dmg=28-36, range=2.25, knock=3.2, launchVy=0, hitstop=0.032s, vfx=whirlwind, sfx=whirlwind_1); hit#2(u=0.6, dmg=62-78, range=2.4, knock=10.8, launchVy=2.2, hitstop=0.088s, vfx=whirlwind_fin, sfx=whirlwind_2)
- **#9 Starburst Stream** (`ds_starburst_stream`): hit#1(u=0.2, dmg=22-28, range=2.15, knock=2, launchVy=0, hitstop=0.022s, vfx=slash, sfx=light_1); hit#2(u=0.36, dmg=24-31, range=2.2, knock=2.4, launchVy=0, hitstop=0.024s, vfx=whirlwind, sfx=whirlwind_0); hit#3(u=0.54, dmg=28-36, range=2.25, knock=3.2, launchVy=0, hitstop=0.028s, vfx=whirlwind, sfx=whirlwind_1); hit#4(u=0.72, dmg=56-71, range=2.4, knock=10.6, launchVy=2.4, hitstop=0.084s, vfx=whirlwind_fin, sfx=whirlwind_2)
- **#10 Eclipse Dive** (`ds_eclipse_dive`): hit#1(u=0.54, dmg=68-86, range=2.45, knock=11.2, launchVy=4.4, hitstop=0.092s, vfx=lions_claw, sfx=lions_claw)
- **#11 Rising Twin-Fang** (`ds_rising_twin_fang`): hit#1(u=0.32, dmg=24-30, range=2, knock=1.8, launchVy=2.6, hitstop=0.028s, vfx=slash, sfx=light_1); hit#2(u=0.48, dmg=38-48, range=2.05, knock=2.2, launchVy=4.8, hitstop=0.072s, vfx=slash, sfx=light_2)
- **#12 Klum Tri Pop Breaker** (`ds_klum_flurry_breaker`): hit#1(u=0.28, dmg=20-25, range=2.05, knock=1.4, launchVy=0, hitstop=0.022s, vfx=slash, sfx=light_1); hit#2(u=0.42, dmg=24-30, range=2.15, knock=1.6, launchVy=0, hitstop=0.024s, vfx=slash, sfx=light_2); hit#3(u=0.6, dmg=62-78, range=2.35, knock=10.8, launchVy=0, hitstop=0.088s, vfx=thrust, sfx=thrust)
- **#13 Inferno Fireball** (`art_inferno_fireball`): hit#1(u=0.62, dmg=68-86, range=2.6, knock=8.5, launchVy=3.2, hitstop=0.045s, vfx=fireball, sfx=lions_claw)
