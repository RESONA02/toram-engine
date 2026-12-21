#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const verifyBaseline = args.includes("--verify-baseline");
const outIdx = args.indexOf("--out");
const outOverride = outIdx >= 0 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : null;

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function readUtf8(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function stripOneTrailingNewline(str) {
  return str.endsWith("\n") ? str.slice(0, -1) : str;
}

function assemble() {
  const manifest = JSON.parse(readUtf8("src/manifest.json"));
  const template = readUtf8(manifest.template);

  // 1) Style & inline boot HUD script
  const styleBlock = stripOneTrailingNewline(readUtf8(manifest.style));
  const bootHudBlock = stripOneTrailingNewline(readUtf8(manifest.bootHud));

  // 2) Frozen CFG JSON
  const cfgRaw = stripOneTrailingNewline(readUtf8(manifest.config));
  JSON.parse(cfgRaw); // validate JSON syntax strictly
  const cfgBlock = `  const CFG = Object.freeze(${cfgRaw});`;

  // 2b) Frozen HERO_MODEL_BASE JSON
  const heroModelRaw = stripOneTrailingNewline(readUtf8(manifest.heroModelConfig));
  JSON.parse(heroModelRaw); // validate JSON syntax strictly
  const heroModelBlock = `  const HERO_MODEL_BASE = Object.freeze(${heroModelRaw});`;

  // 3) WGSL shader registry
  const shadersManifest = JSON.parse(readUtf8(manifest.shadersManifest));
  const wgslObj = {};
  for (const s of shadersManifest) {
    wgslObj[s.key] = readUtf8(s.path);
  }
  const wgslBlock = `  const WGSL = Object.freeze(${JSON.stringify(wgslObj)});`;

  // 4) Embedded MP3 audio constants
  const audioManifest = JSON.parse(readUtf8(manifest.audioManifest));
  const audioLines = [];
  for (const a of audioManifest) {
    const bin = fs.readFileSync(path.join(ROOT, a.path));
    audioLines.push(`  const ${a.constName} = "${bin.toString("base64")}";`);
  }
  const audioBlock = audioLines.join("\n");

  // 5) Ordered JS engine + game modules
  const jsParts = manifest.modules.map((m) => stripOneTrailingNewline(readUtf8(m.path)));
  const jsBlock = jsParts.join("\n");

  // Deterministic placeholder replacement (use replacer fn to avoid `$&` interpolation)
  const replacements = [
    ["@@INLINE_STYLE@@", styleBlock],
    ["@@INLINE_BOOT_HUD@@", bootHudBlock],
    ["@@INLINE_CFG@@", cfgBlock],
    ["@@INLINE_HERO_MODEL@@", heroModelBlock],
    ["@@INLINE_WGSL@@", wgslBlock],
    ["@@INLINE_AUDIO@@", audioBlock],
    ["@@INLINE_JS_MODULES@@", jsBlock],
  ];

  let html = template;
  for (const [token, value] of replacements) {
    const idx = html.indexOf(token);
    if (idx < 0) throw new Error(`Missing template token: ${token}`);
    html = html.slice(0, idx) + value + html.slice(idx + token.length);
  }

  return { html, manifest, shadersManifest, audioManifest };
}

function validateInlineScripts(html) {
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  let count = 0;
  while ((m = re.exec(html)) !== null) {
    count++;
    new vm.Script(m[1], { filename: `toram_v2_webgpu.inline_${count}.js` });
  }
  if (count === 0) throw new Error("No <script> tags found in assembled HTML");
  return count;
}

const { html, manifest, shadersManifest, audioManifest } = assemble();
const scriptCount = validateInlineScripts(html);
const outBuf = Buffer.from(html, "utf8");
const builtHash = sha256(outBuf);
const outPath = outOverride || path.join(ROOT, manifest.output);

if (verifyBaseline && builtHash !== manifest.expectedBaselineSha256) {
  console.error(`[FAIL] Baseline SHA-256 mismatch!`);
  console.error(`  expected: ${manifest.expectedBaselineSha256} (${manifest.expectedBaselineBytes} bytes)`);
  console.error(`  actual:   ${builtHash} (${outBuf.length} bytes)`);
  process.exit(1);
}

if (checkOnly) {
  if (!fs.existsSync(outPath)) {
    console.error(`[FAIL] Missing output bundle: ${outPath}`);
    process.exit(1);
  }
  const diskHash = sha256(fs.readFileSync(outPath));
  if (diskHash !== builtHash) {
    console.error(`[FAIL] ${path.basename(outPath)} is out of sync with src/. Run: node tools/build.mjs`);
    console.error(`  disk:  ${diskHash}`);
    console.error(`  built: ${builtHash}`);
    process.exit(1);
  }
  console.log(`[PASS] ${path.basename(outPath)} matches src/ (${outBuf.length} bytes, ${scriptCount} scripts syntax OK, sha256=${builtHash.slice(0, 16)}...)`);
  if (verifyBaseline) console.log(`[PASS] Exact match with baseline SHA-256 (${manifest.expectedBaselineSha256.slice(0, 16)}...)`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, outBuf);
console.log(
  `[OK] Built ${path.relative(ROOT, outPath)} (${outBuf.length} bytes, ` +
    `${manifest.modules.length} JS modules, ${shadersManifest.length} WGSL shaders, ` +
    `${audioManifest.length} audio assets, ${scriptCount} scripts syntax OK, sha256=${builtHash.slice(0, 16)}...)`
);
if (verifyBaseline) console.log(`[PASS] Exact match with baseline SHA-256 (${manifest.expectedBaselineSha256.slice(0, 16)}...)`);
