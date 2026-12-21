// tools/synth_vfx_audio.mjs
// Deterministic zero-dependency offline DSP synthesizer for warm low-end combat VFX WAVs.
// Strictly preserves AGENTS.md invariant #7: warm 47-240 Hz body, low-pass guarded noise,
// zero unfiltered high-frequency sine/triangle tones, zero high-Q whiteNoise whistles.
//
// Usage:
//   node tools/synth_vfx_audio.mjs          # generate assets/audio/sfx_*.wav
//   node tools/synth_vfx_audio.mjs --check  # verify existing WAVs (0 NaNs, peak, DC, band balance)

import fs from "node:fs";
import path from "node:path";

const SR = 24000;
const OUT_DIR = path.resolve(process.cwd(), "assets/audio");
const CHECK_ONLY = process.argv.includes("--check");

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2.0 - 1.0;
  };
}

function makeBuf(durSec, fn) {
  const len = Math.max(64, Math.floor(SR * durSec));
  const out = new Float32Array(len);
  fn(out, len, SR);

  // DC offset removal
  let sum = 0;
  for (let i = 0; i < len; i++) sum += out[i];
  const mean = sum / len;
  for (let i = 0; i < len; i++) out[i] -= mean;

  // Smooth cosine edge fades (click-free guarantee)
  const fadeIn = Math.min(Math.floor(SR * 0.004), Math.floor(len * 0.1));
  const fadeOut = Math.min(Math.floor(SR * 0.018), Math.floor(len * 0.2));
  for (let i = 0; i < fadeIn; i++) {
    const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeIn);
    out[i] *= g;
  }
  for (let i = 0; i < fadeOut; i++) {
    const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeOut);
    out[len - 1 - i] *= g;
  }

  return out;
}

function normalizePeak(buf, targetDb) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += Number.isFinite(buf[i]) ? buf[i] : 0;
  const mean = sum / Math.max(1, buf.length);
  for (let i = 0; i < buf.length; i++) buf[i] = (Number.isFinite(buf[i]) ? buf[i] : 0) - mean;

  const target = Math.pow(10, targetDb / 20);
  let maxA = 1e-6;
  for (let i = 0; i < buf.length; i++) {
    const v = Math.abs(buf[i]);
    if (v > maxA) maxA = v;
  }
  const scale = target / maxA;
  for (let i = 0; i < buf.length; i++) {
    buf[i] = Math.tanh(buf[i] * scale * 1.15) * 0.94;
  }
  return buf;
}

function softLowpass(buf, alpha) {
  let y1 = 0, y2 = 0;
  for (let i = 0; i < buf.length; i++) {
    y1 += alpha * (buf[i] - y1);
    y2 += alpha * (y1 - y2);
    buf[i] = y2;
  }
  return buf;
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

function decodeWav16(buf) {
  const n = Math.floor((buf.length - 44) / 2);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(44 + i * 2) / 32768;
  return out;
}

function analyzeSamples(samples, sr) {
  let nans = 0, peak = 0, sum = 0, sumSq = 0;
  let lpLow = 0, lpMid = 0;
  let eLow = 0, eMid = 0, eHigh = 0;
  const aLow = (2 * Math.PI * 240) / (sr + 2 * Math.PI * 240);
  const aMid = (2 * Math.PI * 1200) / (sr + 2 * Math.PI * 1200);
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!Number.isFinite(s)) { nans++; continue; }
    const a = Math.abs(s);
    if (a > peak) peak = a;
    sum += s;
    sumSq += s * s;
    lpLow += aLow * (s - lpLow);
    lpMid += aMid * (s - lpMid);
    const mid = lpMid - lpLow;
    const hi = s - lpMid;
    eLow += lpLow * lpLow;
    eMid += mid * mid;
    eHigh += hi * hi;
  }
  const eTot = Math.max(1e-12, eLow + eMid + eHigh);
  const dc = Math.abs(sum / Math.max(1, samples.length));
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  const peakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -100;
  const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -100;
  return {
    nans,
    durSec: Number((samples.length / sr).toFixed(3)),
    peakDb: Number(peakDb.toFixed(2)),
    rmsDb: Number(rmsDb.toFixed(2)),
    dc: Number(dc.toFixed(5)),
    lowPct: Number(((eLow / eTot) * 100).toFixed(1)),
    midPct: Number(((eMid / eTot) * 100).toFixed(1)),
    highPct: Number(((eHigh / eTot) * 100).toFixed(1)),
  };
}

const SPECS = [
  {
    name: "sfx_edge_slice.wav",
    build() {
      const rng = createRng(104729);
      const buf = makeBuf(0.19, (out, len, sr) => {
        let ph = 0, lp1 = 0, lp2 = 0;
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          // Crisp low-mid blade bite (168 -> 72 Hz) + short filtered air tear
          const f = 168 * Math.pow(72 / 168, Math.min(1, t / 0.085));
          ph += (2 * Math.PI * f) / sr;
          const body = Math.sin(ph) * Math.exp(-t * 28) * 0.62;
          const w = rng();
          lp1 += 0.24 * (w - lp1);
          lp2 += 0.30 * (lp1 - lp2);
          const airEnv = Math.min(1, t / 0.008) * Math.exp(-Math.max(0, t - 0.008) * 34);
          const air = lp2 * airEnv * 0.85;
          // Warm transient snap (110 Hz double pulse, zero high whine)
          const bite = Math.sin(ph * 1.48) * Math.exp(-t * 58) * 0.28;
          out[i] = body + air + bite;
        }
      });
      softLowpass(buf, 0.38);
      return normalizePeak(buf, -1.4);
    },
  },
  {
    name: "sfx_slap_thud.wav",
    build() {
      const rng = createRng(224737);
      const buf = makeBuf(0.16, (out, len, sr) => {
        let ph = 0, lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const f = 132 * Math.pow(52 / 132, Math.min(1, t / 0.075));
          ph += (2 * Math.PI * f) / sr;
          const thud = Math.sin(ph) * Math.exp(-t * 32) * 0.82;
          lp += 0.11 * (rng() - lp);
          const wood = lp * Math.exp(-t * 46) * 0.65;
          out[i] = thud + wood;
        }
      });
      softLowpass(buf, 0.22);
      return normalizePeak(buf, -1.6);
    },
  },
  {
    name: "sfx_poise_break.wav",
    build() {
      const rng = createRng(350377);
      const buf = makeBuf(0.42, (out, len, sr) => {
        let ph = 0, phSub = 0, lp1 = 0, lp2 = 0;
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const f = 152 * Math.pow(44 / 152, Math.min(1, t / 0.26));
          ph += (2 * Math.PI * f) / sr;
          phSub += (2 * Math.PI * (f * 0.5)) / sr;
          const sub = (Math.sin(ph) * 0.65 + Math.sin(phSub) * 0.45) * Math.exp(-t * 9.5);
          // Staggered double low-mid shatter bursts at 0.00s and 0.055s
          lp1 += 0.22 * (rng() - lp1);
          lp2 += 0.26 * (lp1 - lp2);
          const b1 = Math.exp(-t * 34);
          const b2 = t > 0.052 ? Math.exp(-(t - 0.052) * 28) * 0.72 : 0;
          const crack = lp2 * (b1 + b2) * 0.95;
          out[i] = sub + crack;
        }
      });
      softLowpass(buf, 0.30);
      return normalizePeak(buf, -1.0);
    },
  },
  {
    name: "sfx_sever_snap.wav",
    build() {
      const rng = createRng(479909);
      const buf = makeBuf(0.24, (out, len, sr) => {
        let ph = 0, lp1 = 0, lp2 = 0;
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const f = 195 * Math.pow(64 / 195, Math.min(1, t / 0.14));
          ph += (2 * Math.PI * f) / sr;
          const body = Math.sin(ph) * Math.exp(-t * 20) * 0.70;
          lp1 += 0.20 * (rng() - lp1);
          lp2 += 0.28 * (lp1 - lp2);
          const snapEnv = Math.exp(-t * 62) * 1.1 + (t > 0.03 ? Math.exp(-(t - 0.03) * 22) * 0.38 : 0);
          out[i] = body + lp2 * snapEnv * 0.90;
        }
      });
      softLowpass(buf, 0.34);
      return normalizePeak(buf, -1.3);
    },
  },
  {
    name: "sfx_shockwave_tail.wav",
    build() {
      const rng = createRng(611953);
      const buf = makeBuf(0.62, (out, len, sr) => {
        let ph = 0, ph2 = 0, lp1 = 0, lp2 = 0;
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const f = 98 * Math.pow(44 / 98, Math.min(1, t / 0.45));
          ph += (2 * Math.PI * f) / sr;
          ph2 += (2 * Math.PI * (f * 0.62)) / sr;
          const atk = Math.min(1, t / 0.022);
          const env = atk * Math.exp(-Math.max(0, t - 0.022) * 5.2);
          const boom = (Math.sin(ph) * 0.68 + Math.sin(ph2) * 0.36) * env;
          lp1 += 0.075 * (rng() - lp1);
          lp2 += 0.11 * (lp1 - lp2);
          const rumble = lp2 * env * 1.15;
          out[i] = boom + rumble;
        }
      });
      softLowpass(buf, 0.20);
      return normalizePeak(buf, -1.2);
    },
  },
  {
    name: "sfx_dodge_whoosh.wav",
    build() {
      const rng = createRng(746773);
      const buf = makeBuf(0.28, (out, len, sr) => {
        let ph = 0, lp1 = 0, lp2 = 0;
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const f = 215 * Math.pow(146 / 215, Math.min(1, t / 0.20));
          ph += (2 * Math.PI * f) / sr;
          const alpha = 0.10 + 0.16 * Math.sin(Math.min(1, t / 0.22) * Math.PI);
          lp1 += alpha * (rng() - lp1);
          lp2 += 0.22 * (lp1 - lp2);
          const env = Math.min(1, t / 0.024) * Math.exp(-Math.max(0, t - 0.024) * 14.5);
          const tone = Math.sin(ph) * 0.28 * env;
          const whoosh = lp2 * 1.10 * env;
          out[i] = tone + whoosh;
        }
      });
      softLowpass(buf, 0.32);
      return normalizePeak(buf, -1.8);
    },
  },
];

let failed = 0;
let totalBytes = 0;
fs.mkdirSync(OUT_DIR, { recursive: true });

for (const spec of SPECS) {
  const filePath = path.join(OUT_DIR, spec.name);
  let samples;
  let wavBuf;
  if (CHECK_ONLY) {
    if (!fs.existsSync(filePath)) {
      console.error(`[FAIL] Missing ${spec.name}`);
      failed++;
      continue;
    }
    wavBuf = fs.readFileSync(filePath);
    samples = decodeWav16(wavBuf);
  } else {
    samples = spec.build();
    wavBuf = encodeWav16(samples, SR);
    fs.writeFileSync(filePath, wavBuf);
  }
  totalBytes += wavBuf.length;
  const qa = analyzeSamples(samples, SR);
  const ok = qa.nans === 0 && qa.peakDb <= -0.5 && qa.dc < 0.005 && qa.highPct < 15.0;
  if (!ok) failed++;
  console.log(
    `${ok ? "[PASS]" : "[FAIL]"} ${spec.name.padEnd(24)} ${(wavBuf.length / 1024).toFixed(1).padStart(5)}KB  dur=${qa.durSec}s  peak=${qa.peakDb}dB  rms=${qa.rmsDb}dB  dc=${qa.dc}  bands(L/M/H)=${qa.lowPct}/${qa.midPct}/${qa.highPct}%  NaN=${qa.nans}`
  );
}

console.log(`TOTAL: ${SPECS.length} files, ${(totalBytes / 1024).toFixed(1)} KB, failures=${failed}`);
process.exit(failed > 0 ? 1 : 0);
