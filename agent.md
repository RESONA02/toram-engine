# Agent Memory & Design Guidelines — Toram Engine & 3D Game

This file records the persistent architectural conventions, user preferences, and UI/UX standards for this workspace. Always respect these guidelines when making future changes.

---

## 1. Dual Entry Points & Navigation
- **Toram Engine Studio**: `/engine.html` (default landing view via `/` redirect unless `?game=1` is present).
  - Top bar includes a 1-click **3D Game** switcher (`/?game=1`).
- **Toram 3D Game**: `/index.html` (opened via `/?game=1`).
  - Top-right quick bar includes a 1-click **ENGINE** switcher (`/engine.html`).
- **Stack**: Vanilla JavaScript ES Modules + Three.js r128 CDN + Tailwind CSS 3.4 CDN + Vite multi-page build on port `3000`. Do not convert to TypeScript or remove the multi-page `vite.config.ts` inputs.

---

## 2. Mandatory Global Studio UI Standard — Godot 4 Studio Style
**HARD RULE (Applies to ALL Toram Engine Studio UI — Face Engine, Body/Biometrics, Hair, Outfit, Weapons, Rig/IK, Lighting, Reference Bar, Modals, and every future Studio dock/inspector):**
Every editor panel, inspector drawer, floating HUD, and control dock in **Toram Engine Studio** MUST follow the **Godot 4 Studio Inspector** design language: ultra-compact, space-saving, clearly categorized, zero wasted padding, and fast 1-click operation.

### Core Principles (Non-Negotiable)
- **No Bloated Button Grids**: Never render sprawling multi-row chip/pill button grids for option lists. Always replace them with compact 24px Godot rows.
- **Categorized & Collapsible**: Group every panel's properties into logical `<details class="gd-section">` accordions with a rotating disclosure chevron (`▸`/`▾`) and a header-level Collapse/Expand All (`chevrons-up-down`) toggle. Collapse secondary categories by default to keep the 3D viewport unobstructed.
- **Space-Efficient 2-Column Rows (`.gd-row`)**: Strict `38% / 62%` split (`min-height: 24px`, `4px` gap) — single-line truncated label on the left, compact 24px interactive widget on the right.
- **Viewport Priority**: Docks remain slim (`264px–272px` wide), crisp (`4px` radius, `1px solid #313946`), and never obstruct the center 3D viewport.

### Godot Dark Slate Palette & Surfaces (`styles/engine.css` `.gd-*` classes)
- **Header Bar (`.gd-header`)**: `#1a1e25` (`30px` height) with `22x22` `.gd-icon-btn` action icons (Collapse All, Randomize, Reset Defaults, Copy JSON, Close).
- **Section Header (`.gd-section-header`)**: `#29303b` (`24px` height, `#e2e8f0` 11px semibold).
- **Body Surface (`.gd-inspector` / `.gd-body`)**: `#21262e` with recessed `#161a20` fields, `#333c4a` borders, and Godot Blue `#478cbf` / `#5ea8e0` active & progress-fill accents.
- **Numeric Precision**: All numeric values and hex codes use `JetBrains Mono` with `font-variant-numeric: tabular-nums`.

### Standardized Reusable Godot Control Widgets
1. **Dropdown + Left/Right Cycle (`.gd-enum`)**: `[ ◀ ] [ <select> ▾ ] [ ▶ ]`
   - Mandatory for all enum/preset/style selectors (`Preset`, `Head Shape`, `Expression`, `Eye Style`, `Eyebrows`, `Nose`, `Mouth`, `Blush`, `Accessory`, and any future Hair/Outfit/Light/Pose inspectors).
   - Supports both direct dropdown selection and instant Left (`-1`) / Right (`+1`) wrap-around stepping.
2. **Godot SpinSlider (`.gd-slider` inside `.gd-spin-wrap`)**: `[ ████░░ 1.00 ] [ ▲/▼ ] [ ↺ ]`
   - Mandatory for all numeric sliders/floats (`Eye Spacing`, `Eye Scale`, `Eye Height`, `Pupil Scale`, `Mouth Scale`, and any future scale/height/offset/intensity sliders).
   - Features: filled Godot-blue progress track (`--pct`), full-width drag slider overlay, tabular monospace readout, stacked **Up (`▲`) / Down (`▼`)** fine-step buttons, double-click reset, and **Revert (`↺`)** arrow button (`.gd-revert-btn`, automatically dimmed when at default).
3. **Directional Nudge Bar (`.gd-nudge-group`)**: `[ ← ] [ → ] [ ↑ ] [ ↓ ] [ ↺ ]`
   - Mandatory whenever a property represents 2D offset/position (e.g., `Eye Nudge` for `eyeSpacing` + `eyeY`, or future UV/bone/reference offsets).
4. **Compact Color Field (`.gd-color-field`)**:
   - Single `24px` bar containing a `28x18` color swatch + uppercase monospace hex readout (`#10B981`).
5. **Explicit Boolean Toggle (`.gd-check-field`)**:
   - Checkbox inside a `24px` recessed field paired with explicit `On` / `Off` text (never convey state by color alone), dimming dependent rows (`.gd-row.is-dimmed`) when disabled.

### Current Face Engine Categories (`#faceStudioDrawer`)
1. **Base & Head** *(open)*: Preset, Head Shape, Expression, Skin Tone
2. **Eyes** *(open)*: Eye Style, Odd-Eye, Left Eye, Right Eye, Eye Spacing, Eye Scale, Eye Height, Eye Nudge, Pupil Scale
3. **Brows, Nose & Mouth** *(open)*: Eyebrows, Nose, Mouth, Mouth Scale
4. **Blush & Accessory** *(collapsed by default)*: Blush, Accessory

### Current Hand Engine Categories (`#handStudioDrawer`)
1. **Pose & Focus** *(open)*: Preset, Focus Side (Right/Left/Both), Mirror L/R, Right Pose, Left Pose
2. **Gloves & Materials** *(open)*: Glove Style, Glove Color, Trim Color, Armor Plate, Wristband
3. **Finger Articulation** *(open)*: Edit Hand, Thumb/Index/Middle/Ring/Pinky Curl, Finger Spread, Wrist Pitch, Wrist Twist
4. **Proportions** *(collapsed by default)*: Hand Scale, Palm Width, Finger Length, Finger Thick

### Current Piano Engine Categories (`#pianoStudioDrawer`)
1. **Performance & Playback** *(open)*: Demo Play toggle, Demo Song, Tempo BPM, Camera View, Piano Audio, Volume
2. **Posture & Height** *(open)*: Posture (Seated / Standing), Auto-Fit, Stand Height, Bench Height, Distance
3. **Keyboard & Live Input** *(open)*: PC Keyboard, Base Octave, Key Glow, Key Scale, compact shortcut hint
4. **Piano Model & Style** *(collapsed by default)*: Finish, Show Stand, Show Bench, Music Rest, 3-Pedals

### Grouped Bottom Dock & Drop-Up Menus (`footer.gd-footer`)
- Never crowd the bottom bar with flat lists of 10+ standalone buttons. Group related controls into compact **Godot Drop-Up Menus** (`.gd-dropup-wrap` + `.gd-dock-btn` + `.gd-dropup-menu`) with crisp Lucide icons and an upward caret (`chevron-up`):
  1. **Mesh** (`cuboid`): Mesh Style, Body Type, Gloves, Mannequin Base, Proportion Cage
  2. **Rig** (`bone`): Pose, Hand Pose, Expression, Show Bones, 2-Bone IK
  3. **Shading** (`contrast`): Line Art, Wireframe, Lighting
  4. **Camera** (`camera`): Projection View, Auto Spin, Ref Overlay
  5. **Face** (`scan-face`): Direct toggle for the Godot FaceEngine Inspector dock
  6. **Hand** (`hand`): Direct toggle for the Godot HandEngine Inspector dock (mutually exclusive with Face & Piano)
  7. **Piano** (`music`): Direct toggle for the 88-Key Digital Stage Piano & Godot PianoEngine Inspector dock (mutually exclusive with Face & Hand)
  8. **Reset** (`focus`): Right-aligned 1-click camera reset
- Drop-up menus stay open when clicking items inside for fast multi-toggle editing, auto-clamp to viewport bounds, and close on outside click or `Escape`. Toggle rows sync `On`/`Off` automatically via `.is-active` CSS (`.gd-state-txt`).

### Headless API & Module Init Contract
- `FaceEngineAPI` (`src/studio/face-engine.js`), `HandEngineAPI` (`src/studio/hand-engine.js`), and `PianoEngineAPI` (`src/studio/piano-engine.js`) remain the single sources of truth exposed at `window.TORAM_ENGINE.face`, `window.TORAM_ENGINE.hand`, and `window.TORAM_ENGINE.piano`.
- `syncFaceDrawerUI()`, `syncHandDrawerUI()`, and `syncPianoDrawerUI()` keep all dropdowns, preset detection (`Custom` fallback), SpinSlider `--pct` fills, revert arrows, hex readouts, and dependent row dimming synced after any UI, toolbar, or programmatic update.
- **No Circular TDZ**: Shared camera state (`camLerp`) lives in leaf module `src/studio/viewport.js`. Never read circularly imported `const` bindings (like `FACE_PRESETS` / `HAND_PRESETS`) or call `syncFaceDrawerUI()` / `syncHandDrawerUI()` / `syncPianoDrawerUI()` at top level inside `src/studio/controls.js`; defer initial UI sync to `window.addEventListener('load', ...)` in `src/studio/main.js`.

---

## 3. Studio Camera & Controls Conventions
- **Camera Model**: Spherical coordinates (`studioRefs.camTheta`, `studioRefs.camPhi`, `studioRefs.camDist`) around dynamic target `camLerp.curTarget` (defined in `src/studio/viewport.js`; do NOT reference undeclared `camera` or OrbitControls `controls`).
- **Free-Camera Shortcuts** (`src/studio/controls.js` & `src/studio/main.js`, using `e.code` for TH/EN keyboard compatibility):
  - `W / A / S / D`: Move camera horizontally relative to facing direction.
  - `Shift + W`: Fly up (`+Y`).
  - `Shift + S`: Fly down (`-Y`).
  - `Space + Drag` (or Middle-Click Drag): 1:1 screen-space camera pan across both perspective and orthographic views.
  - Ignored while typing inside inputs/textareas or when `Ctrl`/`Meta`/`Alt` is held.
  - Reset button (`#btnResetCam`) resets both orbit and `camLerp.curTarget` cleanly.
- **3D Axis Orientation Gizmo** (`src/studio/axis-gizmo.js`, `#axisGizmoWrap` top-right):
  - Real-time depth-sorted X (red) / Y (green) / Z (blue) positive solid circles + stems and negative outlined rings.
  - Supports click-to-snap camera to any axis (`+X/-X/+Y/-Y/+Z/-Z`, clicking an active pole flips opposite) using shortest-angle spherical lerp, plus direct drag-to-orbit on the gizmo.
  - Automatically shifts left (`is-shifted`) when the right-side Godot Inspector drawer opens.
- **IK Dragging**: `src/studio/skeleton-ik.js` uses `perspCamera` / `orthoCamera` and guards `studioRefs.isDragging` via `studioRefs.activeIKKey`.

---

## 4. Toram 3D Game Preferences
- **Audio**: SFX muted by default (`SFX.muted = true`, UI shows `SFX: OFF` / `Mute`).
- **Camera**: Wide starting view (`fov: 38`, `distance: 5.8`, `pitch: 0.22`) with zero left/right banking roll tilt (`camState.roll = 0`).
- **Combat Controls**: `Alt` (`AltLeft` / `AltRight`) toggles / cancels monster target lock-on (`combatState.lockedEnemy`), hides lock reticle, and cancels active rush.
- **Rendering**: Use `MeshPhongMaterial({ flatShading: true, shininess: 0 })` instead of `MeshLambertMaterial` for flat-shaded props in Three.js r128.
