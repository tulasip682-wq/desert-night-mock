/**
 * Lightweight procedural Web Audio synthesizer for Desert Night.
 * No external audio assets required.
 */
export class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.unlocked = false;
  }

  unlock() {
    if (this.unlocked) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      if (this.ctx.state === "suspended") {
        this.ctx.resume();
      }
      this.unlocked = true;
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _canPlay() {
    return !this.muted && this.ctx && this.ctx.state === "running";
  }

  _tone(type, freqStart, freqEnd, duration, gainPeak = 0.08, delay = 0) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _noise(duration, filterFreq = 900, gainPeak = 0.06) {
    if (!this._canPlay()) return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = filterFreq;
    filter.Q.value = 0.9;

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
  }

  playPickupWood() {
    this._tone("triangle", 280, 390, 0.09, 0.07);
    this._tone("triangle", 390, 520, 0.1, 0.06, 0.05);
  }

  playPickupWater() {
    this._tone("sine", 520, 880, 0.14, 0.07);
    this._tone("sine", 660, 1020, 0.16, 0.05, 0.06);
  }

  playStokeFire() {
    this._noise(0.28, 520, 0.11);
    this._tone("sine", 160, 320, 0.2, 0.05);
  }

  playTorchSwing() {
    this._noise(0.18, 1200, 0.1);
    this._tone("sawtooth", 190, 85, 0.13, 0.04);
  }

  playDash() {
    this._noise(0.14, 700, 0.08);
  }

  playEnemyHit() {
    this._tone("square", 210, 90, 0.09, 0.05);
  }

  playEnemyDie() {
    this._tone("sawtooth", 180, 60, 0.22, 0.06);
    this._noise(0.15, 650, 0.05);
  }

  playPlayerHurt() {
    this._tone("sawtooth", 160, 65, 0.2, 0.09);
    this._noise(0.16, 400, 0.08);
  }

  playDawn() {
    this._tone("sine", 392, 392, 0.55, 0.06, 0);
    this._tone("sine", 493.88, 493.88, 0.55, 0.06, 0.14);
    this._tone("sine", 587.33, 587.33, 0.75, 0.07, 0.28);
    this._tone("sine", 783.99, 783.99, 1.0, 0.06, 0.44);
  }

  playGameOver() {
    this._tone("triangle", 293.66, 220, 0.45, 0.07, 0);
    this._tone("triangle", 220, 146.83, 0.65, 0.07, 0.25);
  }
}
