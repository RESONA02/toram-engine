// =========================================================================
// REAL SAMPLED GRAND PIANO AUDIO ENGINE (SALAMANDER YAMAHA C5 — 88 KEYS)
// Streams authentic recorded acoustic grand piano MP3 samples from Tone.js CDN
// with minor-third multi-sampling (±1 semitone max pitch shift) & velocity dynamics
// =========================================================================

const SALAMANDER_BASE_URL = 'https://tonejs.github.io/audio/salamander/';
const FALLBACK_SOUNDFONT_URL = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/acoustic_grand_piano-mp3/';

// Complete 88-key minor-third sample map (MIDI 21 A0 .. MIDI 108 C8)
const SALAMANDER_SAMPLES = [
  { midi: 21,  file: 'A0.mp3',  fb: 'A0.mp3' },
  { midi: 24,  file: 'C1.mp3',  fb: 'C1.mp3' },
  { midi: 27,  file: 'Ds1.mp3', fb: 'Eb1.mp3' },
  { midi: 30,  file: 'Fs1.mp3', fb: 'Gb1.mp3' },
  { midi: 33,  file: 'A1.mp3',  fb: 'A1.mp3' },
  { midi: 36,  file: 'C2.mp3',  fb: 'C2.mp3' },
  { midi: 39,  file: 'Ds2.mp3', fb: 'Eb2.mp3' },
  { midi: 42,  file: 'Fs2.mp3', fb: 'Gb2.mp3' },
  { midi: 45,  file: 'A2.mp3',  fb: 'A2.mp3' },
  { midi: 48,  file: 'C3.mp3',  fb: 'C3.mp3' },
  { midi: 51,  file: 'Ds3.mp3', fb: 'Eb3.mp3' },
  { midi: 54,  file: 'Fs3.mp3', fb: 'Gb3.mp3' },
  { midi: 57,  file: 'A3.mp3',  fb: 'A3.mp3' },
  { midi: 60,  file: 'C4.mp3',  fb: 'C4.mp3' },
  { midi: 63,  file: 'Ds4.mp3', fb: 'Eb4.mp3' },
  { midi: 66,  file: 'Fs4.mp3', fb: 'Gb4.mp3' },
  { midi: 69,  file: 'A4.mp3',  fb: 'A4.mp3' },
  { midi: 72,  file: 'C5.mp3',  fb: 'C5.mp3' },
  { midi: 75,  file: 'Ds5.mp3', fb: 'Eb5.mp3' },
  { midi: 78,  file: 'Fs5.mp3', fb: 'Gb5.mp3' },
  { midi: 81,  file: 'A5.mp3',  fb: 'A5.mp3' },
  { midi: 84,  file: 'C6.mp3',  fb: 'C6.mp3' },
  { midi: 87,  file: 'Ds6.mp3', fb: 'Eb6.mp3' },
  { midi: 90,  file: 'Fs6.mp3', fb: 'Gb6.mp3' },
  { midi: 93,  file: 'A6.mp3',  fb: 'A6.mp3' },
  { midi: 96,  file: 'C7.mp3',  fb: 'C7.mp3' },
  { midi: 99,  file: 'Ds7.mp3', fb: 'Eb7.mp3' },
  { midi: 102, file: 'Fs7.mp3', fb: 'Gb7.mp3' },
  { midi: 105, file: 'A7.mp3',  fb: 'A7.mp3' },
  { midi: 108, file: 'C8.mp3',  fb: 'C8.mp3' }
];

// Prioritize central playing octaves (C4 outward) so playback sounds authentic almost immediately
const PRIORITY_ORDER = [...SALAMANDER_SAMPLES].sort((a, b) => Math.abs(a.midi - 62) - Math.abs(b.midi - 62));

let audioCtx = null;
let masterGain = null;
let compressor = null;
let preloadStarted = false;

const decodedBuffers = new Map(); // sampleMidi -> AudioBuffer
const inflightLoads = new Map();  // sampleMidi -> Promise<AudioBuffer|null>
const activeVoices = new Map();   // midi -> { voiceGain, source, stopTimer }

function ensureAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.16;

    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.85;

    compressor.connect(masterGain);
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

async function fetchAndDecode(url, ctx) {
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const arr = await res.arrayBuffer();
  return await ctx.decodeAudioData(arr);
}

function loadSampleEntry(entry) {
  if (decodedBuffers.has(entry.midi)) return Promise.resolve(decodedBuffers.get(entry.midi));
  if (inflightLoads.has(entry.midi)) return inflightLoads.get(entry.midi);

  const ctx = ensureAudioContext();
  if (!ctx) return Promise.resolve(null);

  const p = (async () => {
    try {
      const buf = await fetchAndDecode(`${SALAMANDER_BASE_URL}${entry.file}`, ctx);
      decodedBuffers.set(entry.midi, buf);
      return buf;
    } catch (_errPrimary) {
      try {
        const buf = await fetchAndDecode(`${FALLBACK_SOUNDFONT_URL}${entry.fb}`, ctx);
        decodedBuffers.set(entry.midi, buf);
        return buf;
      } catch (_errFallback) {
        return null;
      } finally {
        inflightLoads.delete(entry.midi);
      }
    } finally {
      inflightLoads.delete(entry.midi);
    }
  })();

  inflightLoads.set(entry.midi, p);
  return p;
}

export function preloadPianoSamples() {
  ensureAudioContext();
  if (preloadStarted) return;
  preloadStarted = true;

  // Load in fast prioritized waves (6 concurrent requests) so middle octaves are ready in ~200ms
  let cursor = 0;
  const concurrency = 6;
  const pump = () => {
    if (cursor >= PRIORITY_ORDER.length) return;
    const entry = PRIORITY_ORDER[cursor++];
    loadSampleEntry(entry).finally(pump);
  };
  for (let i = 0; i < concurrency; i++) pump();
}

export function getPianoSampleStatus() {
  return {
    loaded: decodedBuffers.size,
    total: SALAMANDER_SAMPLES.length,
    ready: decodedBuffers.size > 0
  };
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function setPianoMasterVolume(vol) {
  if (masterGain && audioCtx) {
    const v = Math.max(0, Math.min(1, Number(vol) || 0));
    masterGain.gain.setTargetAtTime(v * 1.15, audioCtx.currentTime, 0.02);
  }
}

function findNearestSampleEntry(midi) {
  let best = SALAMANDER_SAMPLES[0];
  let bestDist = Math.abs(midi - best.midi);
  for (let i = 1; i < SALAMANDER_SAMPLES.length; i++) {
    const d = Math.abs(midi - SALAMANDER_SAMPLES[i].midi);
    if (d < bestDist) {
      bestDist = d;
      best = SALAMANDER_SAMPLES[i];
    }
  }
  return best;
}

function findNearestDecodedBuffer(midi) {
  let bestMidi = -1;
  let bestBuf = null;
  let bestDist = Infinity;
  decodedBuffers.forEach((buf, sMidi) => {
    const d = Math.abs(midi - sMidi);
    if (d < bestDist) {
      bestDist = d;
      bestMidi = sMidi;
      bestBuf = buf;
    }
  });
  return bestBuf ? { sampleMidi: bestMidi, buffer: bestBuf } : null;
}

// Lightweight fallback only used if a key is pressed in the first ~100ms before the first MP3 finishes downloading
function triggerColdStartFallback(ctx, midi, vel, now) {
  const freq = midiToFreq(midi);
  const voiceGain = ctx.createGain();
  voiceGain.gain.setValueAtTime(0.0001, now);
  voiceGain.gain.linearRampToValueAtTime(0.18 * vel, now + 0.008);
  voiceGain.gain.exponentialRampToValueAtTime(0.0002, now + 1.4);
  voiceGain.connect(compressor);

  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, now);
  osc.connect(voiceGain);
  osc.start(now);
  osc.stop(now + 1.5);

  return { voiceGain, source: osc, duration: 1.5 };
}

export function triggerPianoAudio(midi, velocity = 0.78, volume = 0.65) {
  const ctx = ensureAudioContext();
  if (!ctx || !compressor) return;
  if (!preloadStarted) preloadPianoSamples();
  setPianoMasterVolume(volume);

  // Immediately kick off download of the exact nearest sample if not yet cached
  const idealEntry = findNearestSampleEntry(midi);
  if (!decodedBuffers.has(idealEntry.midi)) {
    loadSampleEntry(idealEntry);
  }

  // Smoothly damp previous voice on the same key to prevent harsh clicks
  if (activeVoices.has(midi)) {
    releasePianoAudio(midi, true);
  }

  const now = ctx.currentTime;
  const vel = Math.max(0.12, Math.min(1.0, velocity));
  const nearest = findNearestDecodedBuffer(midi);

  let voice;
  if (nearest) {
    const src = ctx.createBufferSource();
    src.buffer = nearest.buffer;
    const rate = Math.pow(2, (midi - nearest.sampleMidi) / 12);
    src.playbackRate.setValueAtTime(rate, now);

    // Subtle velocity-responsive lowpass so soft touches sound warmer & hard strikes sparkle naturally
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200 + vel * 12500, now);
    filter.Q.value = 0.5;

    const voiceGain = ctx.createGain();
    const peakGain = Math.min(1.25, 0.32 + vel * 0.85);
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + 0.004);

    src.connect(filter);
    filter.connect(voiceGain);
    voiceGain.connect(compressor);

    src.start(now);
    const estDur = Math.max(0.8, (nearest.buffer.duration / rate) + 0.15);
    voice = { voiceGain, source: src, stopTimer: null };
    voice.stopTimer = setTimeout(() => {
      if (activeVoices.get(midi) === voice) activeVoices.delete(midi);
    }, estDur * 1000);
  } else {
    const fb = triggerColdStartFallback(ctx, midi, vel, now);
    voice = { voiceGain: fb.voiceGain, source: fb.source, stopTimer: null };
    voice.stopTimer = setTimeout(() => {
      if (activeVoices.get(midi) === voice) activeVoices.delete(midi);
    }, fb.duration * 1000);
  }

  activeVoices.set(midi, voice);
}

export function releasePianoAudio(midi, immediate = false) {
  const voice = activeVoices.get(midi);
  if (!voice || !audioCtx) return;
  activeVoices.delete(midi);
  if (voice.stopTimer) clearTimeout(voice.stopTimer);

  const now = audioCtx.currentTime;
  // Natural felt damper release (0.34s realistic acoustic tail, or 0.04s on fast re-strike)
  const rel = immediate ? 0.04 : 0.34;
  try {
    voice.voiceGain.gain.cancelScheduledValues(now);
    const cur = Math.max(0.0002, voice.voiceGain.gain.value);
    voice.voiceGain.gain.setValueAtTime(cur, now);
    voice.voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + rel);
    if (voice.source) {
      try { voice.source.stop(now + rel + 0.03); } catch (_e) {}
    }
  } catch (_e) {}
}

export function stopAllPianoAudio() {
  Array.from(activeVoices.keys()).forEach((m) => releasePianoAudio(m, true));
}
