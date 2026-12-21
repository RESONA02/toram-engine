// tools/analyze_audio_refs.mjs
// Inspects downloaded CC0 reference audio files under assets/audio/ref_cc0/
// Outputs assets/audio/ref_cc0/analysis.json with sizes, format headers, and synthesis target profiles.
// Zero npm dependencies (Node >= 18).

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), "assets/audio/ref_cc0");
const OUT_FILE = path.join(ROOT, "analysis.json");

function walk(dir, list = []) {
  if (!fs.existsSync(dir)) return list;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, list);
    else if (/\.(ogg|wav|mp3)$/i.test(ent.name)) list.push(p);
  }
  return list;
}

function inspectHeader(buf, ext) {
  if (ext === ".ogg" && buf.length >= 28 && buf.subarray(0, 4).toString("ascii") === "OggS") {
    const vorbisIdx = buf.indexOf(Buffer.from("\x01vorbis"));
    if (vorbisIdx !== -1 && vorbisIdx + 16 <= buf.length) {
      const channels = buf.readUInt8(vorbisIdx + 11);
      const sampleRate = buf.readUInt32LE(vorbisIdx + 12);
      return { container: "ogg-vorbis", channels, sampleRate };
    }
    return { container: "ogg", channels: null, sampleRate: null };
  }
  if (ext === ".wav" && buf.length >= 44 && buf.subarray(0, 4).toString("ascii") === "RIFF") {
    const channels = buf.readUInt16LE(22);
    const sampleRate = buf.readUInt32LE(24);
    const bits = buf.readUInt16LE(34);
    const dataBytes = buf.readUInt32LE(40);
    const byteRate = buf.readUInt32LE(28);
    const durationSec = byteRate > 0 ? Number((dataBytes / byteRate).toFixed(3)) : null;
    return { container: "wav", channels, sampleRate, bits, durationSec };
  }
  return { container: ext.slice(1), channels: null, sampleRate: null };
}

const files = walk(ROOT).sort();
const entries = [];
const byCategory = {};

for (const abs of files) {
  const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
  const cat = rel.includes("/") ? rel.split("/")[0] : "root";
  const ext = path.extname(abs).toLowerCase();
  const buf = fs.readFileSync(abs);
  const info = inspectHeader(buf, ext);
  entries.push({ file: rel, category: cat, bytes: buf.length, ...info });
  byCategory[cat] = (byCategory[cat] || 0) + 1;
}

// Target warm low-end synthesis blueprints derived from CC0 impact/whoosh timing standards
// and toram-engine's AGENTS.md invariant #7 (warm 47-240 Hz body, zero harsh whistles).
const synthesisBlueprints = {
  sfx_edge_slice:     { durSec: 0.19, attackMs: 6,  bodyHz: [168, 72],  lpfCut: 0.24, peakDbTarget: -1.6 },
  sfx_slap_thud:      { durSec: 0.16, attackMs: 4,  bodyHz: [132, 52],  lpfCut: 0.12, peakDbTarget: -1.8 },
  sfx_poise_break:    { durSec: 0.42, attackMs: 5,  bodyHz: [150, 42],  lpfCut: 0.20, peakDbTarget: -1.2 },
  sfx_sever_snap:     { durSec: 0.24, attackMs: 3,  bodyHz: [195, 64],  lpfCut: 0.22, peakDbTarget: -1.5 },
  sfx_shockwave_tail: { durSec: 0.62, attackMs: 14, bodyHz: [98,  44],  lpfCut: 0.09, peakDbTarget: -1.4 },
  sfx_dodge_whoosh:   { durSec: 0.28, attackMs: 16, bodyHz: [215, 146], lpfCut: 0.18, peakDbTarget: -2.0 },
};

const report = {
  generatedAt: new Date().toISOString(),
  totalFiles: entries.length,
  totalBytes: entries.reduce((a, b) => a + b.bytes, 0),
  byCategory,
  entries,
  synthesisBlueprints,
};

fs.mkdirSync(ROOT, { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(`[OK] Analyzed ${entries.length} CC0 reference files (${(report.totalBytes / 1024).toFixed(1)} KB) -> assets/audio/ref_cc0/analysis.json`);
console.log(`     Categories: ${Object.entries(byCategory).map(([k, v]) => `${k}=${v}`).join(", ")}`);
