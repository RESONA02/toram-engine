#!/usr/bin/env node
/**
 * Auto-generates INDEX.json, docs/architecture.md, and docs/combat_moves.md
 * directly from live source files so metadata never drifts.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function readUtf8(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function extractSummary(src, fallback) {
  const lines = src.split("\n").slice(0, 6);
  for (const l of lines) {
    const clean = l.trim();
    if (clean.startsWith("// ===") && !clean.includes(".js ===")) {
      return clean.replace(/^\/\/\s*=+\s*/, "").replace(/\s*=+$/, "").trim();
    }
    if (clean.startsWith("// ") && !clean.startsWith("// ===") && clean.length > 6) {
      return clean.slice(3).trim();
    }
  }
  return fallback;
}

function extractJsSymbols(src) {
  const fns = [];
  const fnRe = /^  function\s+([A-Za-z0-9_]+)\s*\(/gm;
  let m;
  while ((m = fnRe.exec(src)) !== null) {
    if (!fns.includes(m[1])) fns.push(m[1]);
  }
  const winGlobals = [];
  const wRe = /window\.([A-Za-z_][A-Za-z0-9_]*)\s*=/g;
  while ((m = wRe.exec(src)) !== null) {
    if (!winGlobals.includes(m[1])) winGlobals.push(m[1]);
  }
  return {
    topFunctions: fns.slice(0, 24),
    windowGlobals: winGlobals.slice(0, 24),
  };
}

function extractWgslEntries(src) {
  const entries = [];
  const re = /@(vertex|fragment|compute)[\s\S]{0,160}?fn\s+([A-Za-z0-9_]+)\s*\(/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    entries.push(`${m[1]}:${m[2]}`);
  }
  return entries;
}

const ROLE_OVERRIDES = {
  "src/engine/00_math_frustum.js": "Math helpers, frustum culling, and lighting presets",
  "src/engine/00b_tag_registry.js": "16-bit bitmask tag registry",
  "src/engine/00c_predictive_frustum.js": "Predictive frustum culling and pre-warm",
  "src/engine/00d_proc_geo.js": "Procedural geometry builders (boxes, limbs, hair, sword)",
  "src/engine/00e_anim_math.js": "Headless procedural animation math core & springs",
  "src/engine/00f_keyframe_clips.js": "ATTACK_MOVES[1..12], POSE_CHANNELS, C1 Hermite clips",
  "src/engine/01_early_z_and_optimizer.js": "Early-Z layers, optimizer, DRS, and LOD controls",
  "src/engine/01b_archetype_world.js": "Archetype chunk ECS world",
  "src/engine/01c_crowd_occlusion.js": "1D screen-space horizon crowd occlusion",
  "src/engine/01d_adaptive_scheduler.js": "Adaptive time-sliced AI & animation scheduler",
  "src/engine/02_spatial_collision.js": "Terrain heightfield, walkable stones, wall occlusion, collisions",
  "src/engine/03_gpu_device.js": "WebGPU device init, global @group(0), mipmap generator",
  "src/engine/04_input_camera.js": "WASD/mouse/touch input, LMB charge & RMB state machine, camera",
  "src/engine/05_engine_core.js": "Core game loop, hitstop/combat feel, telemetry, recorder",
  "src/engine/06_octahedral_impostor.js": "Hemi-octahedral impostor baker, cloud, hybrid LOD",
  "src/engine/06b_hiz_occlusion.js": "GPU Hi-Z occlusion culling pyramid",
  "src/engine/06c_hdr_postprocess.js": "Hybrid 4x MSAA hero pass, Kawase bloom, SMAA/RCAS",
  "src/engine/06d_gpu_indirect_cull.js": "GPU indirect index culler",
  "src/engine/07_static_batcher_and_prewarm.js": "Static geometry batcher and async pipeline prewarmer",
  "src/engine/char_batcher.js": "Instanced anime character batcher & face decal renderer",
  "src/game/10_ground_textures.js": "Procedural dirt, grass, and pebble ground textures",
  "src/game/10b_foliage_textures.js": "Procedural 6-frame far grass tuft card texture",
  "src/game/10c_scene_shadow_bake.js": "Pre-baked 512x512 scene shadow and grass AO map",
  "src/game/11_world_geometry.js": "16x16 chunked terrain mesh builder",
  "src/game/11b_foliage_and_pebble_geo.js": "Foliage and pebble geometry builders + clearing mask",
  "src/game/12_world_passes.js": "Terrain and monsoon sky render passes",
  "src/game/13_grass_system.js": "2-layer grass, far cards, wild wheat, clover rosettes",
  "src/game/14_path_pebbles.js": "3D border pebbles along clearing and dirt trail",
  "src/game/15_landmarks_step4.js": "Walkable mossy boulders, ancient tree, sun shafts",
  "src/game/16_hero_character.js": "Hero rig, 39-ch PoseInertializer, Leg IK, ground-plant, blade clamp",
  "src/game/16b_hero_hair_face.js": "Hero hair springs, anime face, eyelashes, glasses",
  "src/game/16c_hero_body_outfit.js": "Hero torso, outfit, boots, and greatsword attachment",
  "src/game/16d_weapons.js": "Greatsword & weapon geometry definitions",
  "src/game/16e_anim_tuning_ui.js": "Collapsible Anim Lab tuning drawer & live telemetry",
  "src/game/16f_pose_editor_ui.js": "Live 12-move keyframe pose editor (save/reset/undo/redo)",
  "src/game/17_monsters_and_lod.js": "100/1000-unit horde, slimes, airborne launch physics, impostors",
  "src/game/18_combat_vfx.js": "Hit loop, shockwave/thrust VFX, 4x Catmull-Rom blade trail",
  "src/game/18b_death_gibs_vfx.js": "Death dismemberment, bone shards, crimson spray",
  "src/game/19_atmosphere_vfx.js": "Wind, pollen, mist, fireflies, leaves, sky birds",
  "src/game/20_audio_system.js": "Procedural WebAudio monsoon ambience & warm low-end combat SFX",
  "src/game/99_game_bootstrap.js": "Bootstrap mounting all world, hero, UI, and engine systems",
};

const manifest = JSON.parse(readUtf8("src/manifest.json"));
const shadersManifest = JSON.parse(readUtf8(manifest.shadersManifest));
const audioManifest = JSON.parse(readUtf8(manifest.audioManifest));

const appFiles = [
  { path: manifest.template, role: "HTML shell with @@INLINE_*@@ build placeholders" },
  { path: manifest.style, role: "Global layout & matte Anti-AI-Slop HUD CSS" },
  { path: manifest.bootHud, role: "Inline FPS badge MutationObserver script" },
  { path: manifest.config, role: "Frozen CFG JSON (world, camera, rendering, grass)" },
].map((f) => {
  const buf = fs.readFileSync(path.join(ROOT, f.path));
  return {
    path: f.path,
    bytes: buf.length,
    lines: buf.toString("utf8").split("\n").length,
    sha256: sha256(buf).slice(0, 16),
    role: f.role,
  };
});

const modulesIndex = manifest.modules.map((m) => {
  const buf = fs.readFileSync(path.join(ROOT, m.path));
  const txt = buf.toString("utf8");
  const syms = extractJsSymbols(txt);
  return {
    order: m.order,
    category: m.category,
    path: m.path,
    lines: txt.split("\n").length - (txt.endsWith("\n") ? 1 : 0),
    bytes: buf.length,
    sha256: sha256(buf).slice(0, 16),
    role: ROLE_OVERRIDES[m.path] || extractSummary(txt, m.path),
    topFunctions: syms.topFunctions,
    windowGlobals: syms.windowGlobals,
  };
});

const shadersIndex = shadersManifest.map((s) => {
  const buf = fs.readFileSync(path.join(ROOT, s.path));
  const txt = buf.toString("utf8");
  return {
    key: s.key,
    category: s.category,
    path: s.path,
    lines: txt.split("\n").length,
    bytes: buf.length,
    sha256: sha256(buf).slice(0, 16),
    entryPoints: extractWgslEntries(txt),
  };
});

const audioIndex = audioManifest.map((a) => {
  const buf = fs.readFileSync(path.join(ROOT, a.path));
  return {
    constName: a.constName,
    path: a.path,
    bytes: buf.length,
    sha256: sha256(buf).slice(0, 16),
  };
});

const planFiles = fs.existsSync(path.join(ROOT, "docs/plans"))
  ? fs.readdirSync(path.join(ROOT, "docs/plans")).filter((f) => f.endsWith(".md")).sort().map((f) => {
      const rel = `docs/plans/${f}`;
      const buf = fs.readFileSync(path.join(ROOT, rel));
      return { path: rel, bytes: buf.length, lines: buf.toString("utf8").split("\n").length };
    })
  : [];

const toolFiles = fs.readdirSync(path.join(ROOT, "tools"))
  .filter((f) => fs.statSync(path.join(ROOT, "tools", f)).isFile())
  .sort()
  .map((f) => {
    const rel = `tools/${f}`;
    const buf = fs.readFileSync(path.join(ROOT, rel));
    return { path: rel, bytes: buf.length, lines: buf.toString("utf8").split("\n").length };
  });

const bundleBuf = fs.readFileSync(path.join(ROOT, manifest.output));
const indexObj = {
  project: manifest.name,
  version: manifest.version,
  generatedFrom: "tools/generate_index.mjs",
  bundle: {
    path: manifest.output,
    bytes: bundleBuf.length,
    sha256: sha256(bundleBuf),
  },
  counts: {
    appFiles: appFiles.length,
    engineModules: modulesIndex.filter((m) => m.category === "engine").length,
    gameModules: modulesIndex.filter((m) => m.category === "game").length,
    shaders: shadersIndex.length,
    audioAssets: audioIndex.length,
    plans: planFiles.length,
    tools: toolFiles.length,
  },
  app: appFiles,
  modules: modulesIndex,
  shaders: shadersIndex,
  audio: audioIndex,
  plans: planFiles,
  tools: toolFiles,
};

fs.writeFileSync(path.join(ROOT, "INDEX.json"), JSON.stringify(indexObj, null, 2) + "\n");

// ---- Generate docs/architecture.md ----
const md = [];
md.push("# Architecture & Module Catalog");
md.push("");
md.push("Auto-generated by `node tools/generate_index.mjs`. Do not edit line counts or hashes by hand.");
md.push("");
md.push(`- **Bundle**: \`${manifest.output}\` (${bundleBuf.length.toLocaleString("en-US")} bytes, sha256 \`${indexObj.bundle.sha256.slice(0, 16)}...\`)`);
md.push(`- **JS Modules**: ${indexObj.counts.engineModules} engine + ${indexObj.counts.gameModules} game = ${modulesIndex.length} (exact load order in \`src/manifest.json\`)`);
md.push(`- **WGSL Shaders**: ${shadersIndex.length} (\`compute\`, \`engine\`, \`foliage\`, \`world\`)`);
md.push(`- **Audio Assets**: ${audioIndex.length} MP3 files under \`assets/audio/\``);
md.push("");
md.push("## App Shell & Config");
md.push("");
md.push("| Path | Lines | Bytes | Role |");
md.push("|---|---:|---:|---|");
for (const f of appFiles) {
  md.push(`| \`${f.path}\` | ${f.lines} | ${f.bytes.toLocaleString("en-US")} | ${f.role} |`);
}
md.push("");
for (const cat of ["engine", "game"]) {
  md.push(`## ${cat === "engine" ? "Engine" : "Game"} Modules (\`src/${cat}/\`)`);
  md.push("");
  md.push("| # | File | Lines | Bytes | Role | Notable Globals / Functions |");
  md.push("|---:|---|---:|---:|---|---|");
  for (const m of modulesIndex.filter((x) => x.category === cat)) {
    const notes = [...m.windowGlobals.map((g) => `window.${g}`), ...m.topFunctions].slice(0, 4).join(", ");
    md.push(`| ${m.order} | \`${m.path}\` | ${m.lines} | ${m.bytes.toLocaleString("en-US")} | ${m.role} | ${notes ? `\`${notes}\`` : "-"} |`);
  }
  md.push("");
}
md.push("## WGSL Shaders (`src/shaders/`)");
md.push("");
md.push("| Key | Category | Path | Lines | Bytes | Entry Points |");
md.push("|---|---|---|---:|---:|---|");
for (const s of shadersIndex) {
  md.push(`| \`${s.key}\` | \`${s.category}\` | \`${s.path}\` | ${s.lines} | ${s.bytes.toLocaleString("en-US")} | ${s.entryPoints.map((e) => `\`${e}\``).join(", ") || "-"} |`);
}
md.push("");
md.push("## Embedded Audio Assets (`assets/audio/`)");
md.push("");
md.push("| Constant | File | Bytes | SHA-256 (prefix) |");
md.push("|---|---|---:|---|");
for (const a of audioIndex) {
  md.push(`| \`${a.constName}\` | \`${a.path}\` | ${a.bytes.toLocaleString("en-US")} | \`${a.sha256}\` |`);
}
md.push("");
fs.mkdirSync(path.join(ROOT, "docs"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "docs/architecture.md"), md.join("\n"));

// ---- Generate docs/combat_moves.md from live 00f_keyframe_clips.js ----
const kfSrc = readUtf8("src/engine/00f_keyframe_clips.js");
const win = {};
new Function("window", "localStorage", kfSrc)(win, { getItem: () => null, setItem: () => {} });
const stages = Object.keys(win.ATTACK_MOVES || {}).map(Number).sort((a, b) => a - b);

const cm = [];
cm.push("# Greatsword Combat Moves (`ATTACK_MOVES`)");
cm.push("");
cm.push("Auto-generated from `src/engine/00f_keyframe_clips.js` by `node tools/generate_index.mjs`.");
cm.push("");
cm.push(`- **Total Moves**: ${stages.length}`);
cm.push(`- **Pose Channels (${win.POSE_CHANNELS.length})**: \`${win.POSE_CHANNELS.join("`, `")}\``);
cm.push("");
cm.push("| Stage | Name | Input | Category | IK Mode | Dur (s) | Windup | Strike | Follow | Cancel | Hits | Chain From | Chain Start T |");
cm.push("|---:|---|---|---|---|---:|---:|---:|---:|---:|---:|---|---:|");
for (const s of stages) {
  const mv = win.ATTACK_MOVES[s];
  const chainFrom = Array.isArray(mv.chainFrom) && mv.chainFrom.length ? mv.chainFrom.join(", ") : "-";
  const chainStartT = mv.chainStartT !== undefined && mv.chainStartT !== null ? mv.chainStartT : "-";
  cm.push(
    `| ${s} | ${mv.name} | \`${mv.keyHint || "-"}\` | \`${mv.category || "-"}\` | \`${mv.ikMode || "-"}\` | ${mv.dur} | ${mv.windupEnd} | ${mv.strikeEnd} | ${mv.followEnd} | ${mv.cancelMoveU} | ${mv.hits.length} | ${chainFrom} | ${chainStartT} |`
  );
}
cm.push("");
cm.push("## Per-Move Hit Windows & Flags");
cm.push("");
for (const s of stages) {
  const mv = win.ATTACK_MOVES[s];
  const hitSummary = mv.hits
    .map((h, i) => {
      const dmg = h.dmgMin !== undefined ? `${h.dmgMin}-${h.dmgMin + (h.dmgSpan || 0)}` : "-";
      return `hit#${i + 1}(u=${h.u}, dmg=${dmg}, range=${h.range}, knock=${h.knock}, launchVy=${h.launchVy}, hitstop=${h.hitstop}s, vfx=${h.vfxKind}, sfx=${h.sfxProfile})`;
    })
    .join("; ");
  cm.push(`- **#${s} ${mv.name}** (\`${mv.id}\`): ${hitSummary}`);
}
cm.push("");
fs.writeFileSync(path.join(ROOT, "docs/combat_moves.md"), cm.join("\n"));

console.log(`[OK] Generated INDEX.json, docs/architecture.md, docs/combat_moves.md (${modulesIndex.length} modules, ${shadersIndex.length} shaders, ${audioIndex.length} audio, ${stages.length} moves)`);
