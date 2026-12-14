// 1. WEB AUDIO SYNTHESIZER (Unlocked on first tap/click)
// =========================================================================
export const SFX = {
  ctx: null,
  recDest: null,
  muted: false,
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
        if (typeof this.ctx.createMediaStreamDestination === 'function') {
          try { this.recDest = this.ctx.createMediaStreamDestination(); } catch (_) {}
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  },
  tone(freqStart, freqEnd, duration, type, gainVal) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);
    gain.gain.setValueAtTime(gainVal || 0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    if (this.recDest) gain.connect(this.recDest);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  },
  slash(combo) {
    const base = 340 + combo * 90;
    this.tone(base, 110, 0.13, 'sawtooth', 0.065);
    this.tone(base * 1.4, 180, 0.09, 'triangle', 0.05);
  },
  hit(heavy) {
    this.tone(heavy ? 165 : 210, heavy ? 42 : 58, heavy ? 0.17 : 0.11, 'square', heavy ? 0.115 : 0.09);
    this.tone(heavy ? 95 : 130, 34, heavy ? 0.19 : 0.10, 'triangle', heavy ? 0.12 : 0.075);
  },
  hurt() {
    this.tone(150, 48, 0.18, 'sawtooth', 0.11);
    this.tone(92, 36, 0.20, 'triangle', 0.10);
  },
  clash(intense) {
    const f = intense ? 1680 : 1240;
    this.tone(f, f * 0.62, intense ? 0.16 : 0.08, 'sawtooth', intense ? 0.075 : 0.045);
    this.tone(f * 1.48, f * 0.92, intense ? 0.14 : 0.07, 'triangle', intense ? 0.065 : 0.04);
  },
  jump() { this.tone(240, 520, 0.14, 'sine', 0.06); },
  dash() { this.tone(520, 140, 0.16, 'triangle', 0.07); },
  cast() {
    this.tone(330, 880, 0.28, 'sine', 0.08);
    setTimeout(() => this.tone(520, 220, 0.25, 'triangle', 0.07), 70);
  },
  crystal() {
    this.tone(660, 990, 0.12, 'sine', 0.07);
    setTimeout(() => this.tone(990, 1320, 0.16, 'sine', 0.06), 65);
  },
  step() { this.tone(110, 62, 0.045, 'triangle', 0.028); },
  lock() { this.tone(720, 1080, 0.08, 'sine', 0.065); },
  chainThrow() {
    this.tone(920, 1480, 0.09, 'sawtooth', 0.045);
    setTimeout(() => this.tone(680, 1120, 0.07, 'triangle', 0.04), 35);
  },
  chainLatch() {
    this.tone(1820, 740, 0.13, 'sawtooth', 0.075);
    this.tone(520, 210, 0.11, 'square', 0.055);
  }
};
