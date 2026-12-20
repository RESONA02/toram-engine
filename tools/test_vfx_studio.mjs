#!/usr/bin/env node
/**
 * Zero-dependency automated test suite for Toram VFX Studio.
 * Tests all 8 built-in presets, DAG evaluation, mutator determinism,
 * and CLI subcommands (list, library, gen, validate, diff, export-toram).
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
} from "../src/vfx_studio/node_eval.js";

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
  test("BUILTIN_PRESETS has 8 presets", () => {
    assert.equal(BUILTIN_PRESETS.length, 8);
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

      // Impact settings
      const impact = getImpactSettings(g);
      assertAllFiniteNumbers(impact, `${preset}.impact`);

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

  // 2. CLI subcommand tests
  test("cli:list returns 8 builtins and elements", () => {
    const r = runCli(["list"]);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const json = JSON.parse(r.stdout);
    assert.equal(json.builtins.length, 8);
    assert.ok(Array.isArray(json.elements) && json.elements.length >= 8);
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
} finally {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
