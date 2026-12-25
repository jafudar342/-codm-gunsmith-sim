/**
 * Zero-file procedural Web Audio API sound synthesizer for CODM Gunsmith Live Range.
 * Unlocks cleanly on first user interaction.
 */

export class RangeAudioEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this._buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  isMuted() {
    return this.muted;
  }

  _buildNoiseBuffer() {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const len = Math.floor(sampleRate * 0.45);
    const buf = this.ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  _playNoiseBurst({ duration = 0.08, freq = 1400, q = 1.2, filterType = 'bandpass', gain = 0.25, delay = 0 }) {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.01);
  }

  _playTone({ type = 'triangle', startFreq = 200, endFreq = 60, duration = 0.07, gain = 0.22, delay = 0 }) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  playShot({ archetype = 'AR', silenced = false } = {}) {
    this.unlock();
    if (this.muted || !this.ctx) return;

    if (silenced) {
      // Muffled tactical suppressed "thwip"
      this._playNoiseBurst({ duration: 0.055, freq: 2100, q: 1.8, filterType: 'bandpass', gain: 0.16 });
      this._playTone({ type: 'sine', startFreq: 175, endFreq: 68, duration: 0.048, gain: 0.14 });
      return;
    }

    switch (archetype) {
      case 'SNIPER':
        this._playNoiseBurst({ duration: 0.24, freq: 780, q: 0.7, filterType: 'lowpass', gain: 0.42 });
        this._playTone({ type: 'sawtooth', startFreq: 120, endFreq: 28, duration: 0.22, gain: 0.34 });
        break;
      case 'SHOTGUN':
        this._playNoiseBurst({ duration: 0.19, freq: 1100, q: 0.6, filterType: 'lowpass', gain: 0.4 });
        this._playTone({ type: 'triangle', startFreq: 145, endFreq: 34, duration: 0.15, gain: 0.32 });
        break;
      case 'SMG':
      case 'PISTOL':
        this._playNoiseBurst({ duration: 0.055, freq: 1850, q: 1.1, filterType: 'bandpass', gain: 0.22 });
        this._playTone({ type: 'triangle', startFreq: 240, endFreq: 85, duration: 0.048, gain: 0.18 });
        break;
      case 'LMG':
      case 'MARKSMAN':
        this._playNoiseBurst({ duration: 0.115, freq: 1050, q: 0.9, filterType: 'bandpass', gain: 0.3 });
        this._playTone({ type: 'sawtooth', startFreq: 165, endFreq: 48, duration: 0.095, gain: 0.24 });
        break;
      default: // AR
        this._playNoiseBurst({ duration: 0.088, freq: 1350, q: 1.0, filterType: 'bandpass', gain: 0.26 });
        this._playTone({ type: 'triangle', startFreq: 195, endFreq: 58, duration: 0.075, gain: 0.22 });
        break;
    }
  }

  playHitmarker(kind = 'body') {
    this.unlock();
    if (this.muted || !this.ctx) return;

    if (kind === 'head') {
      // Metallic CODM headshot dink
      this._playTone({ type: 'sine', startFreq: 2150, endFreq: 1650, duration: 0.075, gain: 0.22 });
      this._playTone({ type: 'triangle', startFreq: 3200, endFreq: 2400, duration: 0.05, gain: 0.14 });
    } else if (kind === 'armor') {
      // Ceramic/Kinetic armor hit
      this._playNoiseBurst({ duration: 0.035, freq: 2900, q: 2.2, filterType: 'bandpass', gain: 0.18 });
      this._playTone({ type: 'sine', startFreq: 980, endFreq: 720, duration: 0.045, gain: 0.12 });
    } else {
      // Crisp body hitmarker tick
      this._playNoiseBurst({ duration: 0.022, freq: 3400, q: 2.0, filterType: 'highpass', gain: 0.15 });
      this._playTone({ type: 'sine', startFreq: 1550, endFreq: 1100, duration: 0.024, gain: 0.1 });
    }
  }

  playArmorBreak() {
    this.unlock();
    if (this.muted || !this.ctx) return;
    this._playNoiseBurst({ duration: 0.14, freq: 3200, q: 1.0, filterType: 'highpass', gain: 0.24 });
    this._playTone({ type: 'triangle', startFreq: 1600, endFreq: 420, duration: 0.13, gain: 0.16 });
  }

  playKill() {
    this.unlock();
    if (this.muted || !this.ctx) return;
    this._playTone({ type: 'sine', startFreq: 880, endFreq: 880, duration: 0.07, gain: 0.14, delay: 0 });
    this._playTone({ type: 'sine', startFreq: 1320, endFreq: 1320, duration: 0.11, gain: 0.15, delay: 0.055 });
  }

  playReloadStart() {
    this.unlock();
    if (this.muted || !this.ctx) return;
    this._playNoiseBurst({ duration: 0.04, freq: 900, q: 2.0, filterType: 'bandpass', gain: 0.12 });
    this._playTone({ type: 'square', startFreq: 320, endFreq: 180, duration: 0.04, gain: 0.08 });
  }

  playReloadFinish() {
    this.unlock();
    if (this.muted || !this.ctx) return;
    this._playTone({ type: 'square', startFreq: 520, endFreq: 780, duration: 0.045, gain: 0.09, delay: 0 });
    this._playNoiseBurst({ duration: 0.035, freq: 2400, q: 1.8, filterType: 'bandpass', gain: 0.14, delay: 0.04 });
  }
}
