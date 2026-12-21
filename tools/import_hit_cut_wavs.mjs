// tools/import_hit_cut_wavs.mjs
// Converts uploaded ElevenLabs 48 kHz stereo 16-bit PCM WAVs into compact 24 kHz mono WAVs
// with RIFF chunk scanning, gentle anti-harshness lowpass, silence trim, DC removal,
// cosine fades, and soft-tanh normalization.
// Zero npm dependencies (Node >= 18).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const TARGET_SR = 24000;
const OUT_DIR = path.resolve(process.cwd(), "assets/audio");

const JOBS = [
  {
    src: "C:/Users/XRAY/.gemini/antigravity/brain/240f96bb-f09b-46c1-8c28-38050a046109/.user_uploaded/uploaded_media_0_1797832260650.wav",
    dst: path.join(OUT_DIR, "hit_cut_1.wav"),
    constName: "EMBEDDED_HIT_CUT_1_B64",
  },
  {
    src: "C:/Users/XRAY/.gemini/antigravity/brain/240f96bb-f09b-46c1-8c28-38050a046109/.user_uploaded/uploaded_media_1_1797832260650.wav",
    dst: path.join(OUT_DIR, "hit_cut_2.wav"),
    constName: "EMBEDDED_HIT_CUT_2_B64",
  },
];

function parseWav(buf) {
  if (buf.subarray(0, 4).toString("ascii") !== "RIFF" || buf.subarray(8, 12).toString("ascii") !== "WAVE") {
    throw new Error("Invalid RIFF/WAVE header");
  }
  let fmt = null;
  let dataOff = -1;
  let dataLen = 0;
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.subarray(off, off + 4).toString("ascii");
    const sz = buf.readUInt32LE(off + 4);
    if (id === "fmt ") {
      fmt = {
        audioFormat: buf.readUInt16LE(off + 8),
        channels: buf.readUInt16LE(off + 10),
        sampleRate: buf.readUInt32LE(off + 12),
        bitsPerSample: buf.readUInt16LE(off + 22),
      };
    } else if (id === "data") {
      dataOff = off + 8;
      dataLen = Math.min(sz, buf.length - dataOff);
    }
    off += 8 + sz + (sz & 1);
  }
  if (!fmt || dataOff < 0) throw new Error("Missing fmt or data chunk");
  if (fmt.audioFormat !== 1 || fmt.bitsPerSample !== 16) {
    throw new Error(`Unsupported PCM format=${fmt.audioFormat} bits=${fmt.bitsPerSample}`);
  }
  const bytesPerSample = 2;
  const frameCount = Math.floor(dataLen / (fmt.channels * bytesPerSample));
  const mono = new Float32Array(frameCount);
  let p = dataOff;
  for (let i = 0; i < frameCount; i++) {
    let acc = 0;
    for (let c = 0; c < fmt.channels; c++) {
      acc += buf.readInt16LE(p) / 32768;
      p += 2;
    }
    mono[i] = acc / fmt.channels;
  }
  return { mono, sr: fmt.sampleRate };
}

function downsampleTo24k(mono, sr) {
  let out;
  if (sr === 48000) {
    const n = Math.floor(mono.length / 2);
    out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      out[i] = 0.5 * (mono[i * 2] + mono[i * 2 + 1]);
    }
  } else if (sr === TARGET_SR) {
    out = Float32Array.from(mono);
  } else {
    const n = Math.floor((mono.length * TARGET_SR) / sr);
    out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const idx = (i * sr) / TARGET_SR;
      const i0 = Math.floor(idx);
      const i1 = Math.min(mono.length - 1, i0 + 1);
      const frac = idx - i0;
      out[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
    }
  }
  // Gentle 1-pole anti-harshness lowpass (alpha=0.72 at 24 kHz keeps crisp bite)
  let y = 0;
  for (let i = 0; i < out.length; i++) {
    y += 0.72 * (out[i] - y);
    out[i] = y;
  }
  return out;
}

function trimSilence(samples, sr) {
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) < 0.012) start++;
  let end = samples.length - 1;
  while (end > start && Math.abs(samples[end]) < 0.006) end--;
  const pre = Math.floor(sr * 0.002);
  const post = Math.floor(sr * 0.016);
  const s0 = Math.max(0, start - pre);
  const s1 = Math.min(samples.length, end + 1 + post);
  if (s1 <= s0) return samples;
  return samples.slice(s0, s1);
}

function cleanAndNormalize(samples, sr, targetDb) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += Number.isFinite(samples[i]) ? samples[i] : 0;
  const mean = sum / Math.max(1, samples.length);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = Number.isFinite(samples[i]) ? samples[i] : 0;
    out[i] = v - mean;
  }
  // Cosine fade-in (2ms) and fade-out (12ms)
  const fadeIn = Math.min(Math.floor(sr * 0.002), Math.floor(out.length * 0.1));
  const fadeOut = Math.min(Math.floor(sr * 0.012), Math.floor(out.length * 0.25));
  for (let i = 0; i < fadeIn; i++) {
    const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeIn);
    out[i] *= g;
  }
  for (let i = 0; i < fadeOut; i++) {
    const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeOut);
    out[out.length - 1 - i] *= g;
  }
  const target = Math.pow(10, targetDb / 20);
  let maxA = 1e-6;
  for (let i = 0; i < out.length; i++) {
    const a = Math.abs(out[i]);
    if (a > maxA) maxA = a;
  }
  const scale = target / maxA;
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.tanh(out[i] * scale * 1.1) * 0.94;
  }
  return out;
}

function encodeWav16(samples, sr) {
  const n = samples.length;
  const ab = new ArrayBuffer(44 + n * 2);
  const v = new DataView(ab);
  const ws = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  ws(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  ws(8, "WAVE");
  ws(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ws(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    let s = samples[i];
    if (!Number.isFinite(s)) s = 0;
    if (s > 0.98) s = 0.98;
    else if (s < -0.98) s = -0.98;
    v.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return Buffer.from(ab);
}

function qaMetrics(samples, sr) {
  let nans = 0, peak = 0, sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!Number.isFinite(s)) { nans++; continue; }
    const a = Math.abs(s);
    if (a > peak) peak = a;
    sum += s;
  }
  const dc = Math.abs(sum / Math.max(1, samples.length));
  const peakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -100;
  return {
    durSec: Number((samples.length / sr).toFixed(3)),
    peakDb: Number(peakDb.toFixed(2)),
    dc: Number(dc.toFixed(5)),
    nans,
  };
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const job of JOBS) {
  const raw = fs.readFileSync(job.src);
  const { mono, sr } = parseWav(raw);
  const ds = downsampleTo24k(mono, sr);
  const trimmed = trimSilence(ds, TARGET_SR);
  const finalSamples = cleanAndNormalize(trimmed, TARGET_SR, -1.4);
  const wavBuf = encodeWav16(finalSamples, TARGET_SR);
  fs.writeFileSync(job.dst, wavBuf);
  const sha = crypto.createHash("sha256").update(wavBuf).digest("hex");
  const qa = qaMetrics(finalSamples, TARGET_SR);
  console.log(
    `[OK] ${path.basename(job.dst).padEnd(14)} ${(wavBuf.length / 1024).toFixed(1)}KB  bytes=${wavBuf.length}  dur=${qa.durSec}s  peak=${qa.peakDb}dB  dc=${qa.dc}  NaN=${qa.nans}  sha256=${sha}`
  );
}
