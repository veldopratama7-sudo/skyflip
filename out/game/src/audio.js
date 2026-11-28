// Every sound is synthesised on the spot with Web Audio: no files, no network.
// The context is only opened after a real gesture, as browsers require.

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.volume = 0.42;
  }

  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    return this.muted;
  }

  ready() {
    if (this.muted) return false;
    const ctx = this.ctx;
    return !!ctx && ctx.state === 'running';
  }

  // A short burst of filtered noise: the body of most percussive sounds.
  noise(duration, frequency, gain, type = 'lowpass', sweep = 0) {
    const ctx = this.ctx;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, ctx.currentTime);
    if (sweep) filter.frequency.exponentialRampToValueAtTime(Math.max(40, sweep), ctx.currentTime + duration);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, ctx.currentTime);
    amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    source.connect(filter).connect(amp).connect(this.master);
    source.start();
    source.stop(ctx.currentTime + duration + 0.02);
  }

  tone(frequency, duration, gain, type = 'sine', delay = 0, glide = 0) {
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, glide), start + duration);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(amp).connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  mine(kind) {
    if (!this.ready()) return;
    const pitch = kind === 3 ? 320 : kind === 4 ? 240 : 420;
    this.noise(0.14, pitch * 1.6, 0.5, 'lowpass', pitch * 0.5);
    this.tone(pitch * 0.6, 0.09, 0.12, 'triangle', 0, pitch * 0.35);
  }

  place() {
    if (!this.ready()) return;
    this.noise(0.06, 1800, 0.34, 'bandpass', 900);
    this.tone(660, 0.05, 0.1, 'square', 0, 520);
  }

  flip() {
    if (!this.ready()) return;
    this.noise(0.42, 260, 0.36, 'bandpass', 2400);
    this.tone(120, 0.4, 0.14, 'sine', 0, 340);
  }

  chime() {
    if (!this.ready()) return;
    const notes = [1046, 1318, 1568, 2093];
    notes.forEach((note, i) => this.tone(note, 0.3, 0.13, 'sine', i * 0.07));
  }

  hurt() {
    if (!this.ready()) return;
    this.tone(240, 0.32, 0.2, 'sawtooth', 0, 70);
    this.noise(0.22, 520, 0.28, 'lowpass', 120);
  }

  jump() {
    if (!this.ready()) return;
    this.tone(300, 0.1, 0.06, 'triangle', 0, 420);
  }

  win() {
    if (!this.ready()) return;
    const melody = [523, 659, 784, 1046, 1318, 1568];
    melody.forEach((note, i) => {
      this.tone(note, 0.36, 0.14, 'sine', i * 0.11);
      this.tone(note / 2, 0.4, 0.06, 'triangle', i * 0.11);
    });
  }
}
