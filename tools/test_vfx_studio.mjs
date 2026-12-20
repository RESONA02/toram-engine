#!/usr/bin/env node
/**
 * Zero-dependency automated test suite for Toram VFX Studio.
 * Tests all 12 built-in presets, DAG evaluation, params6/impactFrameAmt/colorGrade,
 * mutator determinism, and CLI subcommands (list, library, gen, validate, diff, export-toram).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  BUILTIN_PRESETS,
  ELEMENTS,
  TEX_SIZE,
  makePresetGraph,
  mutateGraph,
} from "../src/vfx_studio/presets.js";
import {
  evalMaskRGBA,
  getOutputLayers,
  getParticleEmitters,
  getImpactSettings,
  resolveLayerParams,
  CURVE_PRESETS,
  evalCurveTable,
  evaluateGraph,
} from "../src/vfx_studio/node_eval.js";
import { createBladeRibbonRenderer } from "../src/vfx_studio/ribbon.js";
import { PARTICLE_MODES } from "../src/vfx_studio/particles.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLI = path.join(__dirname, "vfx_cli.mjs");
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_studio_test_"));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
  }
}

function runCli(args) {
  const res = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

function writeTmpJson(name, obj) {
  const p = path.join(TMP_DIR, name);
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + "\n", "utf8");
  return p;
}

function assertAllFiniteNumbers(obj, label) {
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "number") {
      assert.ok(Number.isFinite(v), `${label}.${k} is not finite (${v})`);
    } else if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (typeof item === "number") {
          assert.ok(Number.isFinite(item), `${label}.${k}[${i}] is not finite (${item})`);
        }
      });
    }
  }
}

console.log(`Running Toram VFX Studio tests (${BUILTIN_PRESETS.length} presets)...\n`);

try {
  // 1. Preset module & evaluator tests
  const VALID_COLOR_GRADES = ["neutral", "sakuga", "abyssal", "ember", "cel"];

  test("BUILTIN_PRESETS has 15 presets including monsoon_blade, monsoon_horizon & monsoon_eclipse", () => {
    assert.equal(BUILTIN_PRESETS.length, 15);
    assert.ok(BUILTIN_PRESETS.includes("monsoon_blade"), "missing monsoon_blade preset");
    assert.ok(BUILTIN_PRESETS.includes("monsoon_horizon"), "missing monsoon_horizon preset");
    assert.ok(BUILTIN_PRESETS.includes("monsoon_eclipse"), "missing monsoon_eclipse preset");
    assert.ok(BUILTIN_PRESETS.includes("solar_judgment"), "missing solar_judgment preset");
    assert.ok(BUILTIN_PRESETS.includes("eclipse_phantom"), "missing eclipse_phantom preset");
    assert.ok(BUILTIN_PRESETS.includes("dimensional_rift"), "missing dimensional_rift preset");
    assert.ok(BUILTIN_PRESETS.includes("sakuga_impact"), "missing sakuga_impact preset");
    assert.ok(ELEMENTS.length >= 8);
  });

  for (const preset of BUILTIN_PRESETS) {
    test(`preset:${preset} — makePresetGraph, mutateGraph determinism, evalMaskRGBA & resolvers`, () => {
      const g = makePresetGraph(preset);
      assert.ok(Array.isArray(g.nodes) && g.nodes.length > 0, "graph.nodes missing");
      assert.ok(Array.isArray(g.edges) && g.edges.length > 0, "graph.edges missing");

      // Determinism check for mutateGraph
      const m1 = mutateGraph(g, 4242, 0.2);
      const m2 = mutateGraph(g, 4242, 0.2);
      assert.deepEqual(m1, m2, "mutateGraph is not deterministic for same seed");

      // Output layers & resolveLayerParams
      const layers = getOutputLayers(g);
      assert.ok(layers.length > 0, `preset ${preset} has no output layers`);
      for (const layer of layers) {
        const r = resolveLayerParams(g, layer, "node", 0.0);
        assertAllFiniteNumbers(r, `${preset}.${layer.id}`);
        assert.ok(typeof r.shape === "string" && r.shape.length > 0);
        assert.ok(typeof r.hex === "string" && r.hex.startsWith("#"));

        // Validate params6 fields (next-gen vertex displacement, burn line, RGB split, refraction)
        for (const f of ["vtxDisp", "burnWidth", "rgbSplit", "refractAmt"]) {
          assert.equal(typeof r[f], "number", `${preset}.${layer.id}.${f} must be a number`);
          assert.ok(Number.isFinite(r[f]) && r[f] >= 0, `${preset}.${layer.id}.${f} must be finite >= 0 (got ${r[f]})`);
        }

        // Evaluate texture mask for each layer's tex input
        const texEdge = g.edges.find((e) => e.to === layer.id && (e.port || "tex") === "tex");
        if (texEdge) {
          const tex = evalMaskRGBA(g, texEdge.from, 1337, null);
          assert.ok(tex && tex.rgba instanceof Uint8Array, "evalMaskRGBA must return Uint8Array");
          assert.equal(tex.width, TEX_SIZE);
          assert.equal(tex.height, TEX_SIZE);
          assert.equal(tex.rgba.length, tex.width * tex.height * 4);
          // Bounds spot-check + NaN safety (Uint8Array is integer 0..255)
          for (let i = 0; i < tex.rgba.length; i += 257) {
            const b = tex.rgba[i];
            assert.ok(Number.isFinite(b) && b >= 0 && b <= 255);
          }
        }
      }

      // Emitters
      const emitters = getParticleEmitters(g);
      for (const e of emitters) {
        assertAllFiniteNumbers(e, `${preset}.emitter.${e.id}`);
      }

      // Impact settings (including next-gen impactFrameAmt & colorGrade)
      const impact = getImpactSettings(g);
      assertAllFiniteNumbers(impact, `${preset}.impact`);
      assert.equal(typeof impact.impactFrameAmt, "number", `${preset}.impact.impactFrameAmt must be a number`);
      assert.ok(Number.isFinite(impact.impactFrameAmt) && impact.impactFrameAmt >= 0 && impact.impactFrameAmt <= 1.5, `${preset}.impact.impactFrameAmt out of range (${impact.impactFrameAmt})`);
      assert.ok(VALID_COLOR_GRADES.includes(impact.colorGrade), `${preset}.impact.colorGrade invalid ("${impact.colorGrade}")`);

      // CLI validate (0 cycles, 0 missing assets)
      const pFile = writeTmpJson(`${preset}.json`, {
        version: 2,
        preset,
        seed: 1337,
        element: "node",
        darkness: 0,
        graph: g,
      });
      const vRes = runCli(["validate", "--in", pFile]);
      assert.equal(vRes.status, 0, `validate failed for ${preset}: ${vRes.stdout}`);
      const report = JSON.parse(vRes.stdout);
      assert.equal(report.ok, true, `validate ok=false for ${preset}: ${JSON.stringify(report.errors)}`);
      assert.equal(report.stats.cycles, 0, `${preset} has cycles`);
      assert.equal(report.stats.missingAssets, 0, `${preset} has missing assets`);
    });
  }

  test("next-gen presets: dimensional_rift & sakuga_impact params6/impactFrameAmt/colorGrade", () => {
    const dr = makePresetGraph("dimensional_rift");
    const drLayers = getOutputLayers(dr).map((l) => resolveLayerParams(dr, l, "node", 0));
    const drImpact = getImpactSettings(dr);
    assert.ok(drLayers.some((l) => l.refractAmt > 0.01), "dimensional_rift should have refractAmt > 0.01");
    assert.ok(drLayers.some((l) => l.burnWidth > 0.01), "dimensional_rift should have burnWidth > 0.01");
    assert.ok(drLayers.some((l) => l.rgbSplit > 0.001), "dimensional_rift should have rgbSplit > 0.001");
    assert.ok(drLayers.some((l) => l.vtxDisp > 0.01), "dimensional_rift should have vtxDisp > 0.01");
    assert.equal(drImpact.colorGrade, "abyssal");

    const sk = makePresetGraph("sakuga_impact");
    const skLayers = getOutputLayers(sk).map((l) => resolveLayerParams(sk, l, "node", 0));
    const skImpact = getImpactSettings(sk);
    assert.ok(skLayers.some((l) => l.vtxDisp > 0.01), "sakuga_impact should have vtxDisp > 0.01");
    assert.ok(skImpact.impactFrameAmt > 0.5, "sakuga_impact should have strong impactFrameAmt > 0.5");
    assert.equal(skImpact.colorGrade, "sakuga");
  });

  // 2. CLI subcommand tests
  test("cli:list returns 15 builtins and elements", () => {
    const r = runCli(["list"]);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const json = JSON.parse(r.stdout);
    assert.equal(json.builtins.length, 15);
    assert.ok(json.builtins.includes("monsoon_blade"));
    assert.ok(json.builtins.includes("monsoon_horizon"));
    assert.ok(json.builtins.includes("monsoon_eclipse"));
    assert.ok(json.builtins.includes("dimensional_rift"));
    assert.ok(json.builtins.includes("sakuga_impact"));
    assert.ok(Array.isArray(json.elements) && json.elements.length >= 8);
  });

  test("cli rejects invalid --grade and --refract flags cleanly", () => {
    const badGrade = runCli(["render", "--preset", "slash_v6", "--grade", "neon_slop"]);
    assert.equal(badGrade.status, 1);
    const bgJson = JSON.parse(badGrade.stdout);
    assert.equal(bgJson.ok, false);
    assert.equal(bgJson.code, "INVALID_GRADE");

    const badRefract = runCli(["batch-render", "--presets", "slash_v6", "--refract", "maybe"]);
    assert.equal(badRefract.status, 1);
    const brJson = JSON.parse(badRefract.stdout);
    assert.equal(brJson.ok, false);
    assert.equal(brJson.code, "INVALID_REFRACT");

    const badGrid = runCli(["flipbook", "--preset", "slash_v6", "--grid", "4by4"]);
    assert.equal(badGrid.status, 1);
    const gJson = JSON.parse(badGrid.stdout);
    assert.equal(gJson.ok, false);
    assert.equal(gJson.code, "INVALID_GRID");
  });

  test("cli:library --category packed returns packed assets", () => {
    const r = runCli(["library", "--category", "packed"]);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const json = JSON.parse(r.stdout);
    assert.ok(json.total >= 100, `expected >=100 assets, got ${json.total}`);
    assert.ok(json.matched >= 4, `expected >=4 packed assets, got ${json.matched}`);
  });

  const genA = path.join(TMP_DIR, "gen_a.json");
  const genB = path.join(TMP_DIR, "gen_b.json");

  test("cli:gen + cli:validate valid preset", () => {
    const r = runCli(["gen", "--preset", "ink_katana", "--seed", "77", "--erosion", "0.42", "--bloom", "0.85", "--out", genA]);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const genJson = JSON.parse(r.stdout);
    assert.equal(genJson.ok, true);
    assert.equal(genJson.seed, 77);

    const vr = runCli(["validate", "--in", genA]);
    assert.equal(vr.status, 0, vr.stdout);
    const vJson = JSON.parse(vr.stdout);
    assert.equal(vJson.ok, true);
    assert.equal(vJson.stats.cycles, 0);
    assert.equal(vJson.stats.missingAssets, 0);
  });

  test("cli:validate rejects intentionally cyclic JSON with exit 1", () => {
    const g = makePresetGraph("slash_v6");
    // Create a cycle: n1 -> n2 -> n1
    const first = g.nodes[0].id;
    const second = g.nodes[1].id;
    g.edges.push({ from: first, to: second, port: "tex" });
    g.edges.push({ from: second, to: first, port: "tex" });
    const cyclicPath = writeTmpJson("cyclic.json", {
      version: 2,
      preset: "slash_v6",
      seed: 1,
      element: "node",
      darkness: 0,
      graph: g,
    });
    const r = runCli(["validate", "--in", cyclicPath]);
    assert.equal(r.status, 1, `expected exit 1 on cycle, got ${r.status}`);
    const json = JSON.parse(r.stdout);
    assert.equal(json.ok, false);
    assert.ok(json.stats.cycles >= 1, "expected cycles >= 1");
    assert.ok(json.errors.some((e) => e.code === "CYCLE_DETECTED"));
  });

  test("cli:validate rejects missing library asset with exit 1", () => {
    const g = makePresetGraph("slash_v6");
    const libNode = g.nodes.find((n) => n.type === "lib_tex");
    assert.ok(libNode, "slash_v6 should have a lib_tex node");
    libNode.p.assetId = "packed/does_not_exist_999";
    const badPath = writeTmpJson("missing_asset.json", {
      version: 2,
      preset: "slash_v6",
      seed: 1,
      element: "node",
      darkness: 0,
      graph: g,
    });
    const r = runCli(["validate", "--in", badPath]);
    assert.equal(r.status, 1, `expected exit 1 on missing asset, got ${r.status}`);
    const json = JSON.parse(r.stdout);
    assert.equal(json.ok, false);
    assert.ok(json.stats.missingAssets >= 1);
    assert.ok(json.errors.some((e) => e.code === "MISSING_ASSET"));
  });

  test("cli:diff detects identical and mutated graphs", () => {
    const dSame = runCli(["diff", "--a", genA, "--b", genA]);
    assert.equal(dSame.status, 0, dSame.stderr || dSame.stdout);
    const sameJson = JSON.parse(dSame.stdout);
    assert.equal(sameJson.ok, true);
    assert.equal(sameJson.identical, true);

    const mr = runCli(["mutate", "--in", genA, "--seed", "99", "--amount", "0.25", "--out", genB]);
    assert.equal(mr.status, 0, mr.stderr || mr.stdout);

    const dDiff = runCli(["diff", "--a", genA, "--b", genB]);
    assert.equal(dDiff.status, 0, dDiff.stderr || dDiff.stdout);
    const diffJson = JSON.parse(dDiff.stdout);
    assert.equal(diffJson.ok, true);
    assert.equal(diffJson.identical, false);
    assert.ok(diffJson.meta.seed, "expected seed meta delta");
    assert.ok(diffJson.summary.nodesModified >= 1, "expected at least 1 modified node");
  });

  test("cli:export-toram emits SLASH_SPECS, VFX_PARTICLES, and VFX_BLOOM_IMPACT", () => {
    const r = runCli(["export-toram", "--in", genA]);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.ok(r.stdout.includes("const SLASH_SPECS = Object.freeze(["));
    assert.ok(r.stdout.includes("const VFX_PARTICLES = Object.freeze(["));
    assert.ok(r.stdout.includes("const VFX_BLOOM_IMPACT = Object.freeze("));
  });

  test("cli error handling returns clean JSON on bad inputs", () => {
    const badPreset = runCli(["gen", "--preset", "no_such_preset"]);
    assert.equal(badPreset.status, 1);
    const bpJson = JSON.parse(badPreset.stdout);
    assert.equal(bpJson.ok, false);
    assert.equal(bpJson.code, "UNKNOWN_PRESET");

    const missingFile = runCli(["validate", "--in", path.join(TMP_DIR, "nope.json")]);
    assert.equal(missingFile.status, 1);
    const mfJson = JSON.parse(missingFile.stdout);
    assert.equal(mfJson.ok, false);
    assert.equal(mfJson.code, "FILE_NOT_FOUND");
  });

  // ---- Round 4: curve LUT, stage/light/decal metadata, static invariants ----
  const ENVS = ["studio", "daylight", "night"];
  const ANIMS = ["idle", "slash", "spin", "dive"];

  test("CURVE_PRESETS exposes the 6 named lifetime curves", () => {
    for (const n of ["default", "anime_snap", "hitstop_hold", "whip_decay", "bell_pulse", "rift_surge"]) {
      assert.ok(CURVE_PRESETS[n], "missing curve preset " + n);
    }
  });

  test("evalCurveTable: length 64, finite, deterministic, sane boundaries", () => {
    for (const name of Object.keys(CURVE_PRESETS)) {
      const a = evalCurveTable(name);
      const b = evalCurveTable(name);
      assert.ok(a instanceof Float32Array, name + " must return Float32Array");
      assert.equal(a.length, 64, name + " length");
      for (let i = 0; i < a.length; i++) {
        assert.ok(Number.isFinite(a[i]), name + "[" + i + "] not finite");
        assert.equal(a[i], b[i], name + " not deterministic");
      }
      // alphaMul / scaleMul are non-negative; intensity non-negative
      for (let s = 0; s < 16; s++) {
        assert.ok(a[s * 4] >= 0 && a[s * 4 + 1] >= 0 && a[s * 4 + 3] >= 0, name + " negative mul at sample " + s);
      }
    }
    // boundary sanity: alpha envelope starts and ends transparent, peaks near 1 mid-life
    for (const name of Object.keys(CURVE_PRESETS)) {
      const c = evalCurveTable(name);
      assert.ok(c[1] <= 0.05, name + " alpha at life=0 should be ~0");
      assert.ok(c[15 * 4 + 1] <= 0.05, name + " alpha at life=1 should be ~0");
      let peak = 0;
      for (let s = 0; s < 16; s++) peak = Math.max(peak, c[s * 4 + 1]);
      assert.ok(peak >= 0.9 && peak <= 2.5, name + " alpha peak " + peak);
    }
    assert.equal(evalCurveTable("anime_snap", 8).length, 32);
    assert.deepEqual(Array.from(evalCurveTable({ preset: "bell_pulse" })), Array.from(evalCurveTable("bell_pulse")));
  });

  test("evalCurveTable: custom keys override preset", () => {
    const keys = [[0, 0.5, 0.2, 0, 1], [0.33, 1, 1, 0, 1], [0.66, 1, 1, 0, 1], [1, 2, 0, 0.1, 1]];
    const t = evalCurveTable({ preset: "default", keys }, 16);
    assert.equal(t.length, 64);
    assert.ok(Math.abs(t[0] - 0.5) < 1e-3, "first sample scale should match first key");
    assert.ok(Math.abs(t[63 - 3] - 2) < 1e-3, "last sample scale should match last key");
  });

  for (const preset of BUILTIN_PRESETS) {
    test("preset meta:" + preset + " stageEnv/dummyAnim/vfxLight/groundDecal/curve", () => {
      const g = makePresetGraph(preset);
      const ev = evaluateGraph(g, "node", 0);
      assert.ok(ENVS.includes(ev.stageEnv), preset + " stageEnv " + ev.stageEnv);
      assert.ok(ANIMS.includes(ev.dummyAnim), preset + " dummyAnim " + ev.dummyAnim);
      const L = ev.vfxLight;
      assert.ok(L && /^#[0-9a-f]{6}$/i.test(L.color), preset + " vfxLight.color");
      assert.ok(Number.isFinite(L.intensity) && L.intensity >= 0, preset + " vfxLight.intensity");
      assert.ok(Number.isFinite(L.radius) && L.radius > 0, preset + " vfxLight.radius");
      const D = ev.groundDecal;
      assert.ok(D && typeof D.enabled === "boolean", preset + " groundDecal.enabled");
      assert.ok(/^#[0-9a-f]{6}$/i.test(D.color), preset + " groundDecal.color");
      assert.ok(Number.isFinite(D.radius) && D.radius > 0, preset + " groundDecal.radius");
      assert.ok(ev.layers.length > 0);
      for (const l of ev.layers) assert.ok(l.curve !== undefined, preset + "." + l.id + " missing curve");
    });
  }

  test("round 6 monsoon tier presets: monsoon_blade, monsoon_horizon & monsoon_eclipse are daylight", () => {
    for (const id of ["monsoon_blade", "monsoon_horizon", "monsoon_eclipse"]) {
      const ev = evaluateGraph(makePresetGraph(id), "node", 0);
      assert.equal(ev.stageEnv, "daylight", id + " must have stageEnv === daylight");
      assert.ok(ev.layers.length >= 2, id + " must have >= 2 layers");
    }
    const mh = evaluateGraph(makePresetGraph("monsoon_horizon"), "node", 0);
    assert.equal(mh.dummyAnim, "slash");
    assert.equal(mh.groundDecal.enabled, true);
    const me = evaluateGraph(makePresetGraph("monsoon_eclipse"), "node", 0);
    assert.equal(me.groundDecal.enabled, true);
  });

  test("round 4 showcase presets: solar_judgment (daylight/slash) & eclipse_phantom (night/spin)", () => {
    const s = evaluateGraph(makePresetGraph("solar_judgment"), "node", 0);
    assert.equal(s.stageEnv, "daylight");
    assert.equal(s.dummyAnim, "slash");
    assert.equal(s.groundDecal.enabled, true);
    const e = evaluateGraph(makePresetGraph("eclipse_phantom"), "node", 0);
    assert.equal(e.stageEnv, "night");
    assert.equal(e.dummyAnim, "spin");
    assert.equal(e.groundDecal.enabled, true);
    assert.equal(evaluateGraph(makePresetGraph("dimensional_rift"), "node", 0).stageEnv, "night");
  });

  test("static: zero layout:'auto' and zero UI emojis in vfx_studio.html + src/vfx_studio/*.js", () => {
    const dir = path.join(ROOT, "src", "vfx_studio");
    const jsFiles = fs.readdirSync(dir).filter((f) => f.endsWith(".js"));
    assert.ok(jsFiles.includes("ribbon.js"), "expected src/vfx_studio/ribbon.js to exist");
    const files = [path.join(ROOT, "vfx_studio.html"), ...jsFiles.map((f) => path.join(dir, f))];
    const emojiRe = /\p{Extended_Pictographic}/u;
    const autoRe = /layout\s*:\s*['"]auto['"]/;
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      assert.ok(!autoRe.test(src), "layout:'auto' found in " + path.basename(f));
      const m = src.match(emojiRe);
      assert.ok(!m, "emoji found in " + path.basename(f) + ": " + (m && m[0]));
    }
  });

  // ---- Round 5: Blade-tip ribbon renderer, sparks_trail mode, Studio UI wiring ----
  test("round 5: src/vfx_studio/ribbon.js exports createBladeRibbonRenderer", () => {
    assert.equal(typeof createBladeRibbonRenderer, "function", "createBladeRibbonRenderer must be a function");
  });

  test("round 5: src/vfx_studio/particles.js supports sparks_trail mode", () => {
    assert.ok(PARTICLE_MODES && typeof PARTICLE_MODES === "object", "PARTICLE_MODES export missing");
    assert.equal(PARTICLE_MODES.burst, 0);
    assert.equal(PARTICLE_MODES.arc, 1);
    assert.equal(PARTICLE_MODES.vortex, 2);
    assert.equal(PARTICLE_MODES.ink_flecks, 3);
    assert.equal(PARTICLE_MODES.sparks_trail, 4);
  });

  test("round 5: vfx_studio.html wires blade ribbon, #btn-ribbon, setShowRibbon & sparks_trail", () => {
    const html = fs.readFileSync(path.join(ROOT, "vfx_studio.html"), "utf8");
    assert.ok(html.includes('createBladeRibbonRenderer'), "missing createBladeRibbonRenderer import/init");
    assert.ok(html.includes('id="btn-ribbon"'), "missing #btn-ribbon button");
    assert.ok(html.includes("setShowRibbon("), "missing setShowRibbon in __VFX_STUDIO__");
    assert.ok(html.includes('qs.get("ribbon")'), "missing ?ribbon= URL param handling");
    assert.ok(html.includes('<option value="sparks_trail">sparks_trail</option>'), "missing sparks_trail dropdown option");
  });

  test("cli: --env / --anim reject invalid values and are documented", () => {
    const bad = runCli(["render", "--preset", "slash_v6", "--env", "mars", "--out", path.join(TMP_DIR, "x.png")]);
    assert.equal(bad.status, 1);
    assert.equal(JSON.parse(bad.stdout).code, "INVALID_ENV");
    const bad2 = runCli(["render", "--preset", "slash_v6", "--anim", "moonwalk", "--out", path.join(TMP_DIR, "x.png")]);
    assert.equal(bad2.status, 1);
    assert.equal(JSON.parse(bad2.stdout).code, "INVALID_ANIM");
    const src = fs.readFileSync(CLI, "utf8");
    assert.ok(src.includes("--env <studio|daylight|night>") && src.includes("--anim <idle|slash|spin|dive>"));
  });
} finally {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
