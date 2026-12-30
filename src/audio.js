// Procedural Web Audio Synthesizer for Fiat Novo Uno Way (1.0 Fire Evo engine, horn, tire drift & bumps)

export class CarAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.master = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.driftGain = null;
    this.hornGain = null;
    this.hornOsc1 = null;
    this.hornOsc2 = null;
  }

  init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.0;
    this.master.connect(ctx.destination);

    // 1. Engine (1.0 4-cylinder Fire Evo hum + harmonic rumble through warm low-pass filter)
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 260;
    engineFilter.Q.value = 2.2;
    this.engineFilter = engineFilter;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.14;

    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 46;

    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 92;

    this.engineOsc1.connect(engineFilter);
    this.engineOsc2.connect(engineFilter);
    engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);

    this.engineOsc1.start();
    this.engineOsc2.start();

    // 2. Tire Drift Screech (bandpass filtered white noise)
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1450;
    screechFilter.Q.value = 6.5;

    this.driftGain = ctx.createGain();
    this.driftGain.gain.value = 0.0;

    noiseSrc.connect(screechFilter);
    screechFilter.connect(this.driftGain);
    this.driftGain.connect(this.master);
    noiseSrc.start();

    // 3. Playful Classic Fiat Dual-Tone Horn (F4 + A4)
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0.0;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 1800;

    this.hornOsc1 = ctx.createOscillator();
    this.hornOsc1.type = 'sawtooth';
    this.hornOsc1.frequency.value = 392; // G4

    this.hornOsc2 = ctx.createOscillator();
    this.hornOsc2.type = 'sawtooth';
    this.hornOsc2.frequency.value = 494; // B4

    this.hornOsc1.connect(hornFilter);
    this.hornOsc2.connect(hornFilter);
    hornFilter.connect(this.hornGain);
    this.hornGain.connect(this.master);

    this.hornOsc1.start();
    this.hornOsc2.start();
  }

  toggle() {
    this.init();
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    this.enabled = !this.enabled;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.enabled ? 0.45 : 0.0, now, 0.06);
    return this.enabled;
  }

  update(rpm, throttle, driftAmount, hornActive, engineRunning = true, cranking = false) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;

    if (cranking) {
      // Authentic pulsing starter motor cranking sound (chug-chug-chug!)
      const pulse = 0.5 + 0.5 * Math.sin(now * 26.0);
      this.engineOsc1.frequency.setTargetAtTime(52 + pulse * 14, now, 0.02);
      this.engineOsc2.frequency.setTargetAtTime(165 + pulse * 28, now, 0.02);
      this.engineFilter.frequency.setTargetAtTime(420, now, 0.03);
      this.engineGain.gain.setTargetAtTime(0.11 + pulse * 0.07, now, 0.02);
    } else if (!engineRunning) {
      // Dead silent engine when stalled!
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.05);
    } else {
      // 4-cylinder Fire Evo firing frequency ~ RPM / 30
      const baseFreq = Math.max(24, (rpm / 60) * 2.0);
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.04);
      this.engineFilter.frequency.setTargetAtTime(190 + (rpm / 6500) * 780 + throttle * 240, now, 0.05);
      this.engineGain.gain.setTargetAtTime(0.10 + throttle * 0.09 + (rpm / 6500) * 0.06, now, 0.05);
    }

    this.driftGain.gain.setTargetAtTime(Math.min(0.16, driftAmount * 0.16), now, 0.04);
    this.hornGain.gain.setTargetAtTime(hornActive ? 0.20 : 0.0, now, 0.02);
  }

  playGrind() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    // Harsh metallic gear-teeth grind when trying to shift without holding clutch!
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'square';
    osc.frequency.setValueAtTime(145, now);
    osc2.frequency.setValueAtTime(193, now);
    osc.frequency.linearRampToValueAtTime(98, now + 0.18);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    osc.connect(g);
    osc2.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.21);
    osc2.stop(now + 0.21);
  }

  playStall() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    // Double engine cough-chug dying shudder!
    for (let i = 0; i < 2; i++) {
      const t0 = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(68 - i * 18, t0);
      osc.frequency.exponentialRampToValueAtTime(24, t0 + 0.10);
      g.gain.setValueAtTime(0.20, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + 0.12);
    }
  }

  playShift(isUp = true) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    // Crisp mechanical 5-speed shifter gate click + subtle syncro thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isUp ? 320 : 240, now);
    osc.frequency.exponentialRampToValueAtTime(isUp ? 140 : 95, now + 0.055);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playBump(strength = 0.5) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115 + strength * 45, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
    g.gain.setValueAtTime(Math.min(0.32, 0.12 + strength * 0.22), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.17);
  }
}
