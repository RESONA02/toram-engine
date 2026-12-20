# Choreography Spec Card: Dual Swords (Elucidator & Dark Repulser — Fluid Stylish Multi-Route)

## 1. Weapon & Ergonomics

- **Archetype ID**: `dual_swords_fluid_v2`
- **Lineage Inspiration**: Japanese *Hyoho Niten Ichi-ryu* (guards & vertical/horizontal cuts) + Filipino *Kali / Doble Baston* (*Sinawali*, *San Miguel*, *Equis* X-cuts, *Banda y Banda*) + Thai *Krabi-Krabong* (*Daab Song Mue*: *Khum Ram*, *To Dam*, *Klum Tri Pop*, *Talob Singkhon*, *Soi Dao*) + Italian Bolognese *Due Spade* (di Grassi / Marozzo fore-aft & high-low clearance wards).
- **Primary Weapon (Right Hand)**: `Elucidator`, Total Length `1.08 m`, Blade `0.86 m`, Grip `0.22 m`, Matte Obsidian steel with silver edge bevel.
- **Secondary Weapon (Left Hand)**: `Dark Repulser`, Total Length `1.06 m`, Blade `0.84 m`, Grip `0.22 m`, Crystal Aqua-Teal steel with silver spine.
- **Grip Style**: Living-hand hammer/saber grip (ring & pinky firm, thumb & index guiding edge alignment; wrist angle `18-21 deg` to avoid ulnar shear).
- **Visual Trail Palette**:
  - Right (`Elucidator`): `PAL_ELUCIDATOR` (`[0.84, 0.90, 0.98]` cool silver-obsidian rim + `[0.16, 0.92, 0.90]` teal energy core on heavy finishers).
  - Left (`Dark Repulser`): `PAL_REPULSER` (`[0.18, 0.94, 0.92]` crystal aqua-cyan).

## 2. Canonical Guard Roster (Handoff & Delay Anchors)

All guards enforce at least `0.20-0.25 m` blade separation via **Fore-Aft Depth (`Y`)**, **High-Low Vertical Tiering (`Z`)**, or **180-deg Temporal Chasing** so twin ~1.07 m blades never clash or clip the floor:

- **Guard N (`STANCE_DUAL` — *Khum Ram* / High-Low Diagonal)**: Left foot forward (`lLRx=-0.38`), torso coiled `-10 deg`. Right (`Elucidator`) angled low-forward covering centerline; Left (`Dark Repulser`) chambered back-high near left shoulder.
- **Guard B (`H_1_TO_2` — *Open Chamber* / Low-Right Exit)**: Right foot braced forward after *San Miguel* / *Kesa-giri* descending cut; Right blade finished low-left (`swordPitch=1.84`), Left blade cocked high-left ready for horizontal *Banda y Banda* sweep.
- **Guard C (`H_2_TO_3` / `H_2_TO_7` — *Double Low Ward* / *Broad Split*)**: Left foot forward, knees softly loaded (`kLRx=0.64, kRRx=0.78`), both blades tiered low-forward with fore-aft offset. Feeds **immediately** into Stage 3 downward *Equis* X-cleave OR holds a half-beat (*invito* pause) to explode upward into **Delay Branch A (Stage 7: *Rising Twin-Fang*)**.
- **Guard D (`H_3_TO_4` / `H_3_TO_8` — *To Dam* Crossed Reset)**: Deep weighted stance (*koshimi*), blades crossed low-front near forte/flat after downward X-cut. Feeds **immediately** into Stage 4 tucked-elbow 360 *Talob Singkhon* spin OR holds a pause beat to unleash **Delay Branch B (Stage 8: *Klum Tri Pop Breaker*)**.

## 3. Move-by-Move Choreography Table (9 Moves)

| Move | Game Name | Real Technique Inspiration | Role | `dur` (s) | `windup / strike / follow / cancelMove` | Cut Plane & Dual-Blade Discipline | Footwork (`ikMode`, `stepDist`, `spin`/`leapY`) | Hits (`u`, `sfxProfile`, `vfxKind`) | Handoff (`Start -> End -> Next`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Kesa Cross | *San Miguel* / *Kesa-giri* | Light 1 Opener | 0.36 | 0.22 / 0.44 / 0.62 / 0.66 | R descending diagonal `TR->BL`; L chambers high-left (*Khum Ram*) | `grounded_step`, `0.42 m` | `u=0.34` (`light_1`, `slash`) | Neutral -> Guard B -> `2` |
| 2 | Sinawali Sweep | *Banda y Banda* / *Sinawali* | Light 2 Tempo | 0.38 | 0.22 / 0.54 / 0.66 / 0.72 | L horizontal `L->R` sweep (`u=0.32`), R counter-diagonal (`u=0.48`) | `grounded_step`, `0.48 m` | `u=0.32` (`light_1`), `u=0.48` (`light_2`) | Guard B -> Guard C -> `3` (or Pause -> `7`) |
| 3 | Equis X-Cleave | *Equis* / *Chudan* Double Cut | Light 3 Pivot | 0.44 | 0.24 / 0.56 / 0.68 / 0.74 | Both blades cross overhead (inverted T) into downward **`X`** cleave | `grounded_step`, `0.58 m` | `u=0.36` (`light_2`), `u=0.52` (`spin`) | Guard C -> Guard D -> `4` (or Pause -> `8`) |
| 4 | Talob 360 Vortex | *Talob Singkhon* (Krabi-Krabong) | Light 4 Finisher | 0.52 | 0.20 / 0.62 / 0.74 / 0.78 | Tucked-elbow 360 waist-plane twin horizontal orbit (low `I` mid-spin) | `spin_root`, `0.78 m`, `spin=-2*pi` | `u=0.34` (`whirlwind_0`), `u=0.56` (`whirlwind_2`) | Guard D -> Neutral -> `1` |
| 5 | Starburst Stream | *Yon Fong Samut* + SAO Flurry | Weapon Art 1 (RMB) | 0.84 | 0.14 / 0.76 / 0.86 / 0.88 | 4-hit alternating helical diagonal + horizontal + rising cross finale | `spin_root`, `1.38 m`, `spin=-2*pi` | `0.20` (`light_1`), `0.36` (`whirlwind_0`), `0.54` (`whirlwind_1`), `0.72` (`whirlwind_2`) | Any (`cancelArtU`) -> Guard B -> `2` |
| 6 | Eclipse Dive | *Fun Lang* + Corkscrew Plunge | Air Plunge / WA2 (Q) | 0.68 | 0.42 / 0.60 / 0.78 / 0.82 | Airborne corkscrew leap -> vertical overhead twin slam + ground ring | `airborne_free`, `1.75 m`, `leapY=1.85` | `u=0.54` (`lions_claw`, `lions_claw`) | Air / Neutral -> Neutral -> `1` |
| 7 | Rising Twin-Fang | *Soi Dao* + *Gyaku-kesa* | Delay Branch A (`L-L-[p]-L`) | 0.46 | 0.22 / 0.54 / 0.70 / 0.74 | From Double Low Guard C -> twin rising **`V`** vertical/diagonal launcher | `grounded_step`, `0.45 m`, `leapY=0.22` | `u=0.32` (`light_1`), `u=0.48` (`light_2`) | Guard C -> High-Open -> Jump/Air `6` or `1` |
| 8 | Klum Tri Pop Breaker | *Klum Tri Pop* + *Sign of Cross* | Delay Branch B (`L-L-L-[p]-L`) | 0.62 | 0.20 / 0.64 / 0.78 / 0.82 | From *To Dam* Guard D -> rapid figure-8 twin weave -> heavy horizontal cross-breaker | `grounded_step`, `0.95 m` | `0.24` (`light_1`), `0.38` (`light_2`), `0.58` (`thrust`) | Guard D -> Neutral -> `5` (WA cancel) or `1` |
| 9 | Jet-Step Cross | Fencing Lunge + *Nuki-tsuke* | Dash-Entry (`Dash+L`) | 0.42 | 0.18 / 0.48 / 0.64 / 0.68 | Explosive trailing-foot lunge -> depth-axis twin thrust flaring into angled X-cut | `grounded_step`, `1.45 m` | `u=0.36` (`thrust`, `thrust`) | Dash -> Guard B -> `2` (feeds Delay A/B) |

## 4. Biomechanical & Clearance Invariants

- **Kinetic Chain**: Rear-foot ankle plantarflexion (`90 deg` pivot base) -> pelvis rotation -> thorax whip (with ~28-30 deg hip-shoulder separation) -> alternating shoulder/elbow extension -> terminal wrist snap.
- **No Simultaneous Torque-Splitting on Light Hits**: Stages 1-2 alternate dominant arm and chambered counterbalance arm; simultaneous twin strikes are reserved for braced X-cleaves (Stage 3), V-launchers (Stage 7), and heavy payoffs (Stage 8, Stage 6).
- **Low-Arc Ground Clearance**: For `1.08 m / 1.06 m` blades in a crouched stance (`h ~ 0.65-0.80 m`), keep low sweeps oblique (`<= 38-45 deg` below horizontal) and enforce independent right (`1.08 m`) and left (`1.06 m`) terrain clamps synced to `animState.swordPitch` and `animState.swordPitchL`.
- **360 Spin Moment of Inertia (`tau = I * alpha`)**: During Stage 4 and Stage 5 `spin_root` rotations, fold elbows inward during peak angular velocity (`u=0.28..0.46`) and extend outward on the exit cut while braking via lead-heel plant.

## 5. Verified Research Sources

- Hyoho Niten Ichi-ryu *Nito Seiho* & Five Attitudes (*Book of Water*, 1645): `http://www.kampaibudokai.org/Nito.htm`, `https://www.26reads.com/library/23369-the-book-of-five-rings/3`
- Filipino Kali / Arnis *Sinawali*, *San Miguel*, *Equis*, *Banda y Banda*, *Crossada*: `https://en.wikipedia.org/wiki/Arnis`, `https://en.wikipedia.org/wiki/Filipino_martial_arts`, `https://www.fcskaliphilippines.com/glossary.html`
- Thai Krabi-Krabong *Daab Song Mue* (*Khum Ram*, *To Dam*, *Klum Tri Pop*, *Yon Fong Samut*, *Talob Singkhon*, *Soi Dao*): `https://everestforge.com/everest-forge-blog/thai-daab-sword-krabi-krabong`, `https://www.dek-d.com/board/knowledge/1425590/`, `https://writer.dek-d.com/topgo123/writer/viewlongc.php?id=360416&chapter=21`
- Fencing Lunge & Proximal-to-Distal Kinetic Chain Biomechanics: Chen et al. 2017 (`https://pmc.ncbi.nlm.nih.gov/articles/PMC5302478/`), Mulloy et al. 2018 (`https://pmc.ncbi.nlm.nih.gov/articles/PMC7857475/`), Hip-Shoulder Separation (`https://pmc.ncbi.nlm.nih.gov/articles/PMC9227529/`)
- Bolognese *Due Spade* Clearance & Recovery Wards (di Grassi / Marozzo): `https://afencersramblings.blogspot.com/2013/07/case-of-rapiers-bluffers-guide.html`, `https://theartofarms.substack.com/p/the-theory-of-attack-and-defense`
- Stylish Dual-Sword Combo Design (DMC3 Agni & Rudra, Nioh Dual Swords, NieR: Automata, Sakurai Hitstop): `https://steamcommunity.com/sharedfiles/filedetails/?id=1439253546`, `https://nioh.wiki.fextralife.com/Dual_Sword_Skills`, `https://sourcegaming.info/2015/11/11/thoughts-on-hitstop-sakurais-famitsu-column-vol-490-1/`
