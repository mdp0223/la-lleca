// Procedural Web Audio API sound engine — zero external assets required

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._sirenTimer = 0;
  }

  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playShot() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Punchy low-mid thump
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.09);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);

    // Crisp noise crack
    this._noiseBurst(ctx, now, 0.06, 1800, 0.22);
  }

  playExplosion(big = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = big ? 0.42 : 0.26;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(big ? 130 : 170, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + dur);
    gain.gain.setValueAtTime(big ? 0.34 : 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    this._noiseBurst(ctx, now, dur * 0.9, big ? 650 : 950, big ? 0.32 : 0.22);
  }

  playWrong() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.linearRampToValueAtTime(115, now + 0.22);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playStealthOk() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.065);
      gain.gain.setValueAtTime(0.14, now + i * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.065 + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.065);
      osc.stop(now + i * 0.065 + 0.19);
    });
  }

  playSpotted() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.12;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i % 2 === 0 ? 880 : 620, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.11);
    }
  }

  playCalibrateBeep(done = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(done ? 880 : 540, now);
    if (done) osc.frequency.setValueAtTime(1174, now + 0.09);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (done ? 0.24 : 0.12));
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (done ? 0.25 : 0.13));
  }

  playRoundUp() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((f, i) => {
      const t = now + i * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  playTomatoGrab() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.065);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playTomatoWhoosh(intensity01 = 0.5) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.1, Math.min(1, intensity01));
    const dur = 0.13 + p * 0.1;
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const env = Math.sin((i / length) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.2, now);
    filter.frequency.setValueAtTime(280 + p * 320, now);
    filter.frequency.exponentialRampToValueAtTime(900 + p * 1100, now + dur * 0.45);
    filter.frequency.exponentialRampToValueAtTime(260, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.06 + p * 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  playTomatoSplat(intensity01 = 0.6, onCar = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.15, Math.min(1, intensity01));
    const dur = 0.16 + p * 0.11;

    // Wet squishy pitch-drop pop
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(onCar ? 290 + p * 140 : 210 + p * 90, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + dur * 0.75);
    gain.gain.setValueAtTime(0.18 + p * 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.85);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);

    // Metallic thud when splatting a car roof/door
    if (onCar) {
      const thud = ctx.createOscillator();
      const tGain = ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(145, now);
      thud.frequency.exponentialRampToValueAtTime(48, now + 0.11);
      tGain.gain.setValueAtTime(0.14 + p * 0.12, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      thud.connect(tGain).connect(ctx.destination);
      thud.start(now);
      thud.stop(now + 0.13);
    }

    // Wet splattering noise burst
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const flutter = 0.55 + 0.45 * Math.sin(t * 48);
      data[i] = (Math.random() * 2 - 1) * (1 - t) * flutter;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.4, now);
    filter.frequency.setValueAtTime(1450 + p * 800, now);
    filter.frequency.exponentialRampToValueAtTime(380, now + dur);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.16 + p * 0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(nGain).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  playEggCrack(intensity01 = 0.6, onCar = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.15, Math.min(1, intensity01));

    // Crisp shell snap (bandpass noise sweep 2600 -> 900 Hz)
    const dur = 0.095;
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 1.4);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, now);
    filter.frequency.setValueAtTime(2600, now);
    filter.frequency.exponentialRampToValueAtTime(900, now + dur);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.2 + p * 0.16, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(nGain).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);

    // Soft yolk plop
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(onCar ? 360 : 280, now + 0.01);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.11);
    gain.gain.setValueAtTime(0.12 + p * 0.1, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + 0.01);
    osc.stop(now + 0.13);

    if (onCar) this._carImpactThud(ctx, now, p, 165);
  }

  playWaterSplash(intensity01 = 0.6, onCar = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.15, Math.min(1, intensity01));
    const dur = 0.24 + p * 0.1;

    // Wide aquatic splash burst (1800 -> 420 Hz)
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const shimmer = 0.65 + 0.35 * Math.sin(t * 54);
      data[i] = (Math.random() * 2 - 1) * (1 - t) * shimmer;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.0, now);
    filter.frequency.setValueAtTime(1800 + p * 400, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + dur);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.2 + p * 0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(nGain).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);

    // Bubble pop sweep
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(590, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.19);
    gain.gain.setValueAtTime(0.14 + p * 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);

    if (onCar) this._carImpactThud(ctx, now, p, 130);
  }

  playWatermelonSmash(intensity01 = 0.7, onCar = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.2, Math.min(1, intensity01));

    // Heavy bassy thump
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(onCar ? 155 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    gain.gain.setValueAtTime(0.28 + p * 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);

    // Juicy heavy rind crunch
    const dur = 0.22 + p * 0.08;
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      data[i] = (Math.random() * 2 - 1) * (1 - t);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600 + p * 700, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + dur);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.24 + p * 0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(nGain).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);

    if (onCar) this._carImpactThud(ctx, now, Math.min(1, p + 0.2), 115);
  }

  playProjectileImpact(type, intensity01 = 0.6, onCar = false) {
    if (type === 'egg') this.playEggCrack(intensity01, onCar);
    else if (type === 'balloon') this.playWaterSplash(intensity01, onCar);
    else if (type === 'watermelon') this.playWatermelonSmash(intensity01, onCar);
    else this.playTomatoSplat(intensity01, onCar);
  }

  _carImpactThud(ctx, now, p, startHz = 145) {
    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(startHz, now);
    thud.frequency.exponentialRampToValueAtTime(46, now + 0.11);
    tGain.gain.setValueAtTime(0.14 + p * 0.12, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    thud.connect(tGain).connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.13);
  }

  playCarHorn() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [392, 493.88]; // Classic dual-tone car horn
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.075, now + 0.02);
      gain.gain.setValueAtTime(0.075, now + 0.15);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    }
  }

  playBatSwing(intensity01 = 0.6) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.15, Math.min(1, intensity01));
    const dur = 0.15 + p * 0.08;
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((i / length) * Math.PI);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.8, now);
    filter.frequency.setValueAtTime(180 + p * 200, now);
    filter.frequency.exponentialRampToValueAtTime(680 + p * 650, now + dur * 0.5);
    filter.frequency.exponentialRampToValueAtTime(190, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.09 + p * 0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  playBatCrack(intensity01 = 0.7, sweetSpot = true) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.2, Math.min(1, intensity01));

    // Crisp wooden bat resonance + woody crack transient
    const freqs = sweetSpot ? [980, 1850, 2900] : [520, 1120];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f * (0.94 + p * 0.14), now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.42, now + 0.09);
      gain.gain.setValueAtTime((0.18 + p * 0.16) / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    });

    // Sharp snap noise burst
    this._noiseBurst(ctx, now, 0.055, sweetSpot ? 3200 : 1500, 0.24 + p * 0.18);
  }

  playPigeonCoo() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Soft rolling urban pigeon "prrr-coo"
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.linearRampToValueAtTime(420, now + 0.11);
    osc.frequency.linearRampToValueAtTime(310, now + 0.28);

    lfo.frequency.setValueAtTime(28, now);
    lfoGain.gain.setValueAtTime(16, now);
    lfo.connect(lfoGain).connect(osc.frequency);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.32);
    lfo.stop(now + 0.32);
  }

  playPigeonHit(severity = 'stunned') {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Cartoon startled / dizzy / KO squawk
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = severity === 'ko' ? 'triangle' : 'sine';

    if (severity === 'scared') {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(860, now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.18);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);
    } else if (severity === 'stunned') {
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.28);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.32);
    } else {
      // Comic K.O. slide whistle + dizzy bell!
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.34);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.38);

      const chime = ctx.createOscillator();
      const cGain = ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(1320, now + 0.05);
      cGain.gain.setValueAtTime(0.09, now + 0.05);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      chime.connect(cGain).connect(ctx.destination);
      chime.start(now + 0.05);
      chime.stop(now + 0.3);
    }
  }

  playPigeonCarBonk(isKO = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isKO ? 240 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.14);
    gain.gain.setValueAtTime(isKO ? 0.28 : 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
    this._noiseBurst(ctx, now, 0.08, 1200, 0.14);
  }

  tickSiren(dt, proximity01) {
    if (proximity01 <= 0.02) {
      this._sirenTimer = 0;
      return;
    }
    this._sirenTimer -= dt;
    if (this._sirenTimer > 0) return;
    this._sirenTimer = 0.55;

    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.linearRampToValueAtTime(920, now + 0.26);
    osc.frequency.linearRampToValueAtTime(640, now + 0.52);

    const vol = 0.03 + 0.11 * Math.min(1, proximity01);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.05);
    gain.gain.linearRampToValueAtTime(0.001, now + 0.52);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.54);
  }

  playTireScreech(duration = 0.52) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = Math.max(0.2, Math.min(1.1, duration));

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(5.2, now);
    filter.frequency.setValueAtTime(1320, now);
    filter.frequency.linearRampToValueAtTime(1520, now + dur * 0.45);
    filter.frequency.linearRampToValueAtTime(1140, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    gain.gain.setValueAtTime(0.095, now + dur * 0.65);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    filter.connect(gain).connect(ctx.destination);

    const freqs = [1180, 1465];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.linearRampToValueAtTime(f * (idx === 0 ? 1.12 : 0.94), now + dur * 0.5);
      osc.frequency.linearRampToValueAtTime(f * 0.86, now + dur);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    });
  }

  playCarCrash(intensity01 = 0.85) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.25, Math.min(1, intensity01));

    // Heavy low-end chassis thump
    const bass = ctx.createOscillator();
    const bGain = ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(135, now);
    bass.frequency.exponentialRampToValueAtTime(32, now + 0.34);
    bGain.gain.setValueAtTime(0.32 + p * 0.18, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    bass.connect(bGain).connect(ctx.destination);
    bass.start(now);
    bass.stop(now + 0.38);

    // Metallic crunch clank
    const metal = ctx.createOscillator();
    const mFilter = ctx.createBiquadFilter();
    const mGain = ctx.createGain();
    metal.type = 'square';
    metal.frequency.setValueAtTime(620, now);
    metal.frequency.exponentialRampToValueAtTime(210, now + 0.24);
    mFilter.type = 'bandpass';
    mFilter.Q.setValueAtTime(1.6, now);
    mFilter.frequency.setValueAtTime(980, now);
    mGain.gain.setValueAtTime(0.16 + p * 0.14, now);
    mGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    metal.connect(mFilter).connect(mGain).connect(ctx.destination);
    metal.start(now);
    metal.stop(now + 0.27);

    // Debris & glass scatter burst
    this._noiseBurst(ctx, now, 0.32 + p * 0.14, 3400, 0.28 + p * 0.16);
  }

  playPedestrianShout() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(185, now + 0.24);

    filter.type = 'bandpass';
    filter.Q.setValueAtTime(3.2, now);
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.linearRampToValueAtTime(820, now + 0.09);
    filter.frequency.linearRampToValueAtTime(420, now + 0.24);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playPedestrianPunchWindup() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(230, now + 0.13);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);

    this._noiseBurst(ctx, now, 0.11, 1400, 0.09);
  }

  playPlayerPunched() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bass = ctx.createOscillator();
    const bGain = ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(155, now);
    bass.frequency.exponentialRampToValueAtTime(40, now + 0.22);
    bGain.gain.setValueAtTime(0.34, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    bass.connect(bGain).connect(ctx.destination);
    bass.start(now);
    bass.stop(now + 0.24);

    const mid = ctx.createOscillator();
    const mGain = ctx.createGain();
    mid.type = 'triangle';
    mid.frequency.setValueAtTime(340, now);
    mid.frequency.exponentialRampToValueAtTime(95, now + 0.14);
    mGain.gain.setValueAtTime(0.18, now);
    mGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    mid.connect(mGain).connect(ctx.destination);
    mid.start(now);
    mid.stop(now + 0.16);

    this._noiseBurst(ctx, now, 0.09, 2200, 0.28);
  }

  playPedestrianKO() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(115, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.28);
    tGain.gain.setValueAtTime(0.3, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.29);
    thud.connect(tGain).connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.3);

    [880, 660, 740, 494].forEach((freq, idx) => {
      const t0 = now + 0.06 + idx * 0.085;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.14, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
      osc.connect(g).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.12);
    });
  }

  _noiseBurst(ctx, startTime, duration, cutoffHz, volume) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration);
  }
}

export const sound = new SoundEngine();
