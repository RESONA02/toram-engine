# 3D 88-Key Digital Piano & Finger-Performance Benchmark Studio

Build a full 88-key 3D digital stage piano with an adjustable-height stand and matching piano bench directly inside Toram Engine Studio, paired with real-time 2-bone arm IK, independent 5-finger key-press articulation, sitting/standing posture switching, real piano audio synthesis, and a dedicated Godot 4 PianoEngine Inspector dock.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All four core design choices have been confirmed from our alignment session. Please review the plan below and approve to begin implementation.

- **Piano Model & Key Count (Confirmed)**: Modern 88-key digital stage piano (`A0`–`C8`: 52 white keys + 36 black keys) mounted on an adjustable-height heavy-duty stand, plus an optional adjustable piano bench and 3-pedal floor unit.
- **Animation & Sound Modes (Confirmed)**: Built-in auto-play demo songs (showing synchronized two-hand fingering), interactive computer-keyboard live play (real-time hand/finger tracking as you type), plus real-time Web Audio piano sound synthesis.
- **Character Posture (Confirmed)**: Switchable between **Seated** (hips, thighs, knees, and feet aligned to the adjustable piano bench and floor pedals) and **Standing** (upright performance stance matched to elevated stand height), both driving smooth 2-bone arm IK onto the active keys.
- **Studio UI Placement (Confirmed)**: Add a dedicated **Piano** button (`music` / piano icon) directly next to **Hand** in the bottom dock, opening a mutually exclusive Godot 4 **PianoEngine Inspector** drawer on the right with smart camera presets (Full Piano, Overhead Keys, Right/Left Hand Close-Up).

---

## 1. Overview & Core Concept

- **What It Does**: Transforms Toram Engine Studio into a precision biomechanical benchmark for the 5-finger hand rig and 16-bone skeleton. Enabling Piano Mode places a full-scale 88-key digital stage piano in front of the character, automatically adapts the character's posture (Seated or Standing) to the piano stand's height, and drives each arm, wrist, and individual finger (`Thumb` through `Pinky`) to physically depress matching 3D piano keys while playing synthesized acoustic-style piano tones.
- **Target Audience / Persona**: 3D character creators, riggers, and game developers using Toram Engine Studio who want to stress-test finger articulation, hand proportions, reach envelopes, and expressive performance animations.
- **Key Value**: Proves in real time how far the 5-finger stylized blocky hand rig can go—validating thumb-to-pinky span, independent finger strike timing, wrist pronation, two-hand independence, and dynamic height/posture adaptation without breaking the underlying R15/16-bone hierarchy.

---

## 2. User Experience & Visual Design

### Key User Flows
1. **1-Click Piano Stage Activation**: User clicks the **Piano** button next to **Hand** in the Studio bottom dock. The **PianoEngine Inspector** slides open on the right (closing Face/Hand drawers cleanly while preserving the full-body restore camera), the 3D 88-key digital piano + adjustable stand + bench appear in front of the character, and the camera glides smoothly to an angled Pianist View showing both hands and the entire keybed.
2. **Height & Posture Ergonomics**: Dragging the **Stand Height** SpinSlider smoothly raises or lowers the piano desk and telescopic stand legs in real time (e.g., `0.58 m`–`1.08 m`); toggling **Posture** between `Seated` and `Standing` smoothly transitions the character's hips, knees, bench visibility/height, and elbow angles—with an optional **Auto-Fit Height** toggle that automatically sets ideal ergonomic piano/bench height for the current character height (`Female 142 cm` vs `Male 165 cm`).
3. **Auto-Play Finger Showcase**: User selects a built-in demo piece (e.g., *Scale & Arpeggio Finger Test*, *Twinkle Variations*, *Für Elise Motif*, *Canon Chord Flow*, *Anime Heroic Theme*), hits **Play**, and adjusts **Tempo (BPM)** or **Hand Camera View** (`Pianist`, `Overhead`, `Right Close`, `Left Close`) to inspect every finger curl, wrist slide, key dip, and subtle body/head sway.
4. **Live Interactive Playing**: User switches to **Free Play** (or plays anytime via computer keyboard / clicking directly on 3D keys with the mouse). Each pressed key lights up with a subtle Godot-blue accent indicator, dips physically around its rear hinge, triggers a polyphonic piano note, and pulls the character's nearest hand + exact assigned finger down to strike that key.

### Visual Identity & Theme
- **Aesthetic Direction**: Harmonized stylized anime low-poly / chamfered blocky 3D prop aesthetic matching the Toram R16 character—clean matte satin charcoal chassis, crisp beveled edges, subtle cel-friendly shading and optional inverted-hull outlines so the piano feels native to the character world rather than out-of-place photorealism.
- **3D Piano & Stage Palette**:
  - *Chassis & Stand*: Matte obsidian slate (`#1e232b`) with brushed metallic gunmetal telescopic legs (`#4b5563`) and subtle crimson felt keybed rail (`#7f1d1d`).
  - *Keybed*: Warm ivory white keys (`#f5f3ee`) and deep satin ebony black keys (`#181a1f`), glowing softly with electric cyan-blue (`#5ea8e0`) edge/surface tint only while actively depressed (optional toggleable key highlight for finger debugging).
  - *Finish Themes*: Switchable finishes (`Studio Black`, `Pearl White`, `Walnut Wood`, `Cyber Navy`).
- **Godot 4 Inspector UI (`PianoEngine`)**:
  - Follows the exact Studio Godot 4 dark slate constitution (`268px` width, `#21262e` surface, `#1a1e25` header, `#29303b` collapsible `<details class="gd-section">` headers, `24px` 2-column `.gd-row` layout, `.gd-enum` `[◀][select][▶]`, `.gd-spin-wrap` SpinSliders with `--pct` fill + `▲/▼` + `↺`, and `JetBrains Mono` tabular numerals).
  - **4 Collapsible Sections**:
    1. **Performance & Playback** *(open)*: `Piano Mode` (`On`/`Off`), `Play / Pause`, `Demo Song`, `Tempo (BPM)`, `Audio` (`On`/`Off` + Volume), `Camera Angle` (`Pianist` / `Overhead` / `Right Hand` / `Left Hand` / `Front`)
    2. **Posture & Height** *(open)*: `Posture` (`Seated` / `Standing`), `Auto-Fit Height` (`On`/`Off`), `Stand Height`, `Bench Height`, `Piano Distance`
    3. **Keyboard & Live Input** *(open)*: `Keyboard Input` (`On`/`Off` — pauses WASD free-cam while playing piano keys so typing plays notes cleanly!), `Base Octave` (`C3`–`C5`), `Key Highlight` (`On`/`Off`), `Key Scale`
    4. **Piano Model & Style** *(collapsed by default)*: `Finish` (`Studio Black` / `Pearl White` / `Walnut Wood` / `Cyber Navy`), `Show Stand` (`On`/`Off`), `Show Bench` (`On`/`Off`), `Music Rest` (`On`/`Off`), `Pedals` (`On`/`Off`)

### Interactive Feedback & Motion
- **Physical Key Articulation**: Every one of the 88 keys pivots smoothly around its rear hinge (`0°` to `~4.8°` dip) with fast attack and springy release.
- **Pre-Strike Finger Anticipation & Strike**: Approaching notes gently lift/hover the target finger above the key before curving downward to press the key surface, while unpressed fingers maintain an arched pianist curve (`~0.35–0.45` natural bend) so hands look genuinely musical rather than stiff.
- **Expressive Musicality**: Subtle torso lean follows hand travel across low/high registers, head/neck `LookAt` tracks the active melody hand, and right foot gently presses the sustain pedal on chord changes in Seated mode.
- **Zero-Conflict Keyboard Handling**: When `Keyboard Input` is enabled in Piano Mode, computer keyboard keys (`A W S E D F T G Y H U J K O L P ;` plus lower-row bass keys `Z X C V B N M`) map cleanly to a 2-octave playable range without accidentally flying the Studio camera via `W/A/S/D`; disabling Piano Mode or `Keyboard Input` restores WASD free-cam immediately.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Full 88-Key Physical Layout with Ergonomic Width Calibration**
  - *Chosen Approach*: Construct all 88 individual hinged key meshes (`MIDI 21 A0` through `MIDI 108 C8`: 52 white, 36 black) with accurate octave geometry (`7 full octaves + A0/A#0/B0 + C8`) and a gentle adjustable `Key Scale` slider (default tuned to match the stylized 1.42m–1.65m character's arm span so both hands look proportional over Middle C while still allowing full 88-key width).
  - *Why*: Pure real-world 122 cm width can slightly dwarf a 4.85-head anime character; providing real 88-key count with an ergonomic default scale (~0.88×) and adjustable `Key Scale` gives both visual accuracy and great reach across multiple octaves.
  - *Alternatives Considered*: 61-key shortened keyboard (rejected per confirmed 88-key requirement) or static non-moving textured key plane (rejected because individual hinged keys are essential to verify finger accuracy).

- **Decision 2: Palm-Down Quaternion Pronation + 5-Finger Reach & Strike Solver**
  - *Chosen Approach*: Reuse the existing analytical 2-Bone IK solver for `lArm -> lElbow -> lHand` and `rArm -> rElbow -> rHand` to place each wrist directly behind its active key cluster, compute exact world-to-local palm-down wrist orientation (so thumbs naturally face inward toward Middle C and positive finger curl presses straight down onto keys), and map notes within each hand's 5-key span to specific fingers (`Thumb=1`, `Index=2`, `Middle=3`, `Ring=4`, `Pinky=5`) with smooth exponential damping.
  - *Why*: Demonstrates true 5-finger independence (chords press multiple fingers simultaneously; scales walk finger-by-finger 1-2-3-4-5; black keys slide the wrist slightly deeper `+Z` onto the upper key tier) at a rock-solid 60fps with zero per-frame allocations.
  - *Alternatives Considered*: Pre-baked static animation keyframes (rejected because they cannot adapt dynamically to stand height changes, character height/body type changes, or live keyboard input).

- **Decision 3: Zero-Dependency Web Audio Harmonic Piano Synthesizer**
  - *Chosen Approach*: Synthesize realistic warm electric/acoustic piano tone entirely in-browser via Web Audio API (fundamental + 2nd/3rd/4th harmonic oscillators + gentle hammer-attack transient noise burst + dynamic lowpass filter envelope + velocity-sensitive ADSR + optional sustain release), unlocked cleanly on first user interaction.
  - *Why*: Instant zero-latency polyphony across all 88 notes (`27.5 Hz`–`4186 Hz`), zero external audio file downloads or broken CDN links, and tiny footprint.
  - *Alternatives Considered*: Loading 88 MP3/WAV samples (adds heavy network/bundle weight and latency).

- **Decision 4: Mutually Exclusive Studio Inspectors & Full-Body Restore**
  - *Chosen Approach*: Treat **Face**, **Hand**, and **Piano** as three clean mutually exclusive right-side Godot Inspectors sharing `savedBodyCam` and `#axisGizmoWrap.is-shifted`. Closing Piano Mode hides the piano prop (or keeps it optional if user toggles) and cleanly restores the character's normal pose and full-body camera.
  - *Why*: Keeps the 3D viewport unobstructed and prevents conflicting camera/rig overrides between Face, Hand, and Piano modes.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram
```
┌─────────────────────────────────────────────────────────────────────────┐
│                       Toram Engine Studio Viewport                      │
│  ┌──────────────────────┐              ┌─────────────────────────────┐  │
│  │  16-Bone Character   │◄──2-Bone IK──┤   Piano Performance Solver  │  │
│  │  + 5-Finger Hand Rig │  & 5-Finger  │  - Seated / Standing Pose   │  │
│  │  (Rig_Hand_L / R)    │  Curl Strike │  - Hand Anchor & Wrist Roll │  │
│  └──────────────────────┘              │  - 5-Finger Key Assignment  │  │
│                                        │  - Head Glance & Foot Pedal │  │
│  ┌──────────────────────┐              └──────────────▲──────────────┘  │
│  │  3D 88-Key Digital   │◄──Hinge Dip & Glow──────────┤                 │
│  │  Piano + Telescopic  │                             │ Active MIDI     │
│  │  Stand + Bench +     │                             │ Note Map        │
│  │  3-Pedal Unit        │              ┌──────────────┴──────────────┐  │
│  └──────────────────────┘              │  Sequencer & Live Input Bus │  │
│                                        │  - Built-in Demo Songs      │  │
│                                        │  - PC Keyboard Mapping      │  │
│                                        │  - 3D Raycast Key Clicking  │  │
│                                        └──────────────┬──────────────┘  │
│                                                       ▼                 │
│                                        ┌─────────────────────────────┐  │
│                                        │ Web Audio Polyphonic Piano  │  │
│                                        │ Synth (88-Note MIDI Engine) │  │
│                                        └─────────────────────────────┘  │
└───────────────────────────────────────▲─────────────────────────────────┘
                                        │ Live State + Zero-GC Updates
┌───────────────────────────────────────┴─────────────────────────────────┐
│             Godot 4 PianoEngine Inspector & Bottom Dock                 │
│  [Mesh] [Rig] [Shading] [Camera] | [Face] [Hand] [Piano]       [Reset]  │
│                                                                         │
│  Inspector Drawer:                                                      │
│   ▸ Performance & Playback (Play/Pause, Song, BPM, Audio, Cam Angle)    │
│   ▸ Posture & Height       (Seated/Standing, Auto-Fit, Stand/Bench H)   │
│   ▸ Keyboard & Live Input  (PC Key Input, Base Octave, Highlight)       │
│   ▸ Piano Model & Style    (Finish, Stand, Bench, Music Rest, Pedals)   │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State
- **Piano Studio State (`pianoEngine` in Studio state)**:
  - *Mode & Camera*: `enabled` (boolean), `cameraView` (`Pianist` | `Overhead` | `Right` | `Left` | `Front`).
  - *Ergonomics & Posture*: `posture` (`Seated` | `Standing`), `autoFitHeight` (boolean), `standHeight` (`0.54`–`1.12` m), `benchHeight` (`0.36`–`0.62` m), `pianoDistance` (`0.32`–`0.68` m), `keyScale` (`0.70`–`1.15`).
  - *Visual Styling*: `finish` (`StudioBlack` | `PearlWhite` | `WalnutWood` | `CyberNavy`), `showStand`, `showBench`, `showMusicRest`, `showPedals`, `keyHighlight`.
  - *Playback & Input*: `playing` (boolean), `songId`, `bpm` (`50`–`180`), `audioEnabled` (boolean), `volume` (`0.0`–`1.0`), `keyboardInput` (boolean), `baseOctave` (`3`–`5`).
- **Runtime Note & Key State (Zero-GC Fixed Arrays)**:
  - `keyStates[88]`: per-key depression angle (`curDip`, `targetDip`), active velocity, source (`demo` | `user`), and assigned hand (`L` | `R`).
  - `handTargets[L/R]`: smoothed world wrist anchor `(x, y, z)`, black-key Z depth offset, and 5 target finger strike values `[thumb, index, middle, ring, pinky]` blended smoothly into the existing 5-finger hand driver.
- **Headless API & JSON Persistence**:
  - Exposed on `window.TORAM_ENGINE.piano` (`getSpec`, `setSpec`, `play`, `pause`, `triggerNote`, `releaseNote`, `focusCamera`, `listOptions`) and persisted in Character JSON export/import.

### Interactive Component & State Mapping
- **Bottom Dock `Piano` Button**: Toggles `pianoEngine.enabled` + right-side `#pianoStudioDrawer`, mutually excluding Face/Hand drawers while shifting the 3D Axis Gizmo left, and smoothly framing the Pianist camera.
- **Stand Height / Bench Height / Posture Controls**: Instantly reposition the 3D telescopic stand, keybed Y-elevation, bench seat cushion, and character hip/leg/arm IK targets every frame without needing a full character mesh rebuild.
- **Demo Song & Play/Pause Controls**: Drives a clean delta-time MIDI event scheduler (`noteOn` / `noteOff` with explicit `L`/`R` hand & finger `1..5` hints) feeding both the 3D keybed animation, the 2-hand 5-finger IK solver, and the Web Audio synthesizer.
- **Computer Keyboard & 3D Click Interaction**:
  - `keydown` / `keyup` (when `pianoEngine.enabled && pianoEngine.keyboardInput` and not typing in form inputs) routes musical keys to `triggerNote(midi)` / `releaseNote(midi)` and suppresses `WASD` camera flying so notes play cleanly.
  - Raycasting pointer clicks onto the 88 key meshes lets users directly click/drag across 3D white and black keys in the viewport to watch the character's fingers chase and press those exact keys.

### Key Sequence: Single Note Strike Lifecycle
1. Event arrives from Demo Sequencer, PC Keyboard, or 3D Key Click (`midi: 60–84`, `hand: L/R`, `finger: 1–5`).
2. Key mesh `midi - 21` sets `targetDip = 1.0`, applies subtle highlight tint, and triggers the Web Audio piano voice for `440 * 2^((midi - 69) / 12) Hz`.
3. Hand solver computes the exact world position of that key's strike zone (front half for white keys, raised rear tier for black keys), shifts the corresponding wrist anchor smoothly so the chosen finger aligns directly over the key, and applies a downward strike curl on that finger while arching non-playing fingers slightly clear of neighboring keys.
4. On `noteOff`, the key springs back to `0°`, the finger lifts smoothly back into arched hover posture, and the audio voice enters its natural damper release envelope.
