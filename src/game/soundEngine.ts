export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineOsc3: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private nitrousGain: GainNode | null = null;
  private nitrousFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private crowdGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private volume = 0.65;
  private muted = false;
  private initialized = false;
  private wasThrottle = false;
  private lastCrackleMs = 0;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Triple-oscillator flat-six / V10 engine synth
    const eFilter = ctx.createBiquadFilter();
    eFilter.type = 'lowpass';
    eFilter.frequency.value = 460;
    eFilter.Q.value = 2.8;

    const eGain = ctx.createGain();
    eGain.gain.value = 0;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 65;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 130;

    const osc3 = ctx.createOscillator();
    osc3.type = 'sawtooth';
    osc3.frequency.value = 195;

    osc1.connect(eFilter);
    osc2.connect(eFilter);
    osc3.connect(eFilter);
    eFilter.connect(eGain);
    eGain.connect(master);
    osc1.start();
    osc2.start();
    osc3.start();

    this.engineOsc1 = osc1;
    this.engineOsc2 = osc2;
    this.engineOsc3 = osc3;
    this.engineFilter = eFilter;
    this.engineGain = eGain;

    // Subtle high-pitched turbo spool whine
    const tOsc = ctx.createOscillator();
    tOsc.type = 'sine';
    tOsc.frequency.value = 1400;
    const tGain = ctx.createGain();
    tGain.gain.value = 0;
    tOsc.connect(tGain);
    tGain.connect(master);
    tOsc.start();
    this.turboOsc = tOsc;
    this.turboGain = tGain;

    // Shared 2s white noise buffer
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) output[i] = Math.random() * 2 - 1;

    // Tire screech loop
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = noiseBuffer;
    screechSrc.loop = true;
    const screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.value = 1320;
    screechFilter.Q.value = 6.2;
    const screechGain = ctx.createGain();
    screechGain.gain.value = 0;
    screechSrc.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(master);
    screechSrc.start();
    this.screechFilter = screechFilter;
    this.screechGain = screechGain;

    // Nitrous jet roar
    const nosSrc = ctx.createBufferSource();
    nosSrc.buffer = noiseBuffer;
    nosSrc.loop = true;
    const nosFilter = ctx.createBiquadFilter();
    nosFilter.type = 'bandpass';
    nosFilter.frequency.value = 560;
    nosFilter.Q.value = 2.0;
    const nosGain = ctx.createGain();
    nosGain.gain.value = 0;
    nosSrc.connect(nosFilter);
    nosFilter.connect(nosGain);
    nosGain.connect(master);
    nosSrc.start();
    this.nitrousFilter = nosFilter;
    this.nitrousGain = nosGain;

    // High-speed aerodynamic wind rush
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 1.2;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    // Cheering crowd ambience near grandstands
    const crowdSrc = ctx.createBufferSource();
    crowdSrc.buffer = noiseBuffer;
    crowdSrc.loop = true;
    const crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = 'bandpass';
    crowdFilter.frequency.value = 880;
    crowdFilter.Q.value = 1.4;
    const crowdGain = ctx.createGain();
    crowdGain.gain.value = 0;
    crowdSrc.connect(crowdFilter);
    crowdFilter.connect(crowdGain);
    crowdGain.connect(master);
    crowdSrc.start();
    this.crowdGain = crowdGain;

    // Rain ambience
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'lowpass';
    rainFilter.frequency.value = 1150;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(master);
    rainSrc.start();
    this.rainGain = rainGain;

    this.initialized = true;
  }

  public setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    }
  }

  public updateTelemetry(params: {
    active: boolean;
    speedKmh: number;
    maxSpeedKmh: number;
    throttle: boolean;
    drifting: boolean;
    driftIntensity: number;
    nitrous: boolean;
    raining: boolean;
    crowdExcitement?: number;
  }): void {
    if (!this.initialized || !this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) return;
    const t = this.ctx.currentTime;

    if (!params.active) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.12);
      this.turboGain?.gain.setTargetAtTime(0, t, 0.12);
      this.screechGain?.gain.setTargetAtTime(0, t, 0.1);
      this.nitrousGain?.gain.setTargetAtTime(0, t, 0.1);
      this.windGain?.gain.setTargetAtTime(0, t, 0.12);
      this.crowdGain?.gain.setTargetAtTime((params.crowdExcitement ?? 0) * 0.025, t, 0.3);
      this.rainGain?.gain.setTargetAtTime(params.raining ? 0.05 : 0, t, 0.35);
      return;
    }

    const ratio = Math.max(0, Math.min(1.25, params.speedKmh / Math.max(120, params.maxSpeedKmh)));
    const gear = Math.min(5, Math.floor(ratio * 5.2));
    const gearLocal = ratio * 5.2 - gear;
    const rpmNorm = 0.22 + gearLocal * 0.72 + (params.nitrous ? 0.18 : 0);
    const baseFreq = 56 + rpmNorm * 150 + gear * 12;

    this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.99, t, 0.04);
    this.engineOsc3?.frequency.setTargetAtTime(baseFreq * 2.98, t, 0.04);
    this.engineFilter.frequency.setTargetAtTime(300 + rpmNorm * 1150 + (params.throttle ? 300 : 0), t, 0.05);
    this.engineGain.gain.setTargetAtTime(params.throttle ? 0.125 : 0.065, t, 0.06);

    // Exhaust lift-off pop/crackle
    if (this.wasThrottle && !params.throttle && params.speedKmh > 80 && performance.now() - this.lastCrackleMs > 320) {
      this.lastCrackleMs = performance.now();
      this.playExhaustPop();
    }
    this.wasThrottle = params.throttle;

    // Turbo spool whine under throttle / boost
    this.turboOsc?.frequency.setTargetAtTime(1200 + rpmNorm * 1950 + (params.nitrous ? 520 : 0), t, 0.08);
    this.turboGain?.gain.setTargetAtTime(params.throttle ? 0.012 + rpmNorm * 0.018 : 0, t, 0.08);

    // Speed-scaled wind rush
    this.windFilter?.frequency.setTargetAtTime(360 + ratio * 920, t, 0.12);
    this.windGain?.gain.setTargetAtTime(Math.max(0, ratio - 0.25) * 0.065, t, 0.12);

    // Crowd roar when roaring past grandstands
    this.crowdGain?.gain.setTargetAtTime((params.crowdExcitement ?? 0) * 0.075, t, 0.22);

    const screechTarget = params.drifting ? Math.min(0.16, 0.04 + params.driftIntensity * 0.11) : 0;
    this.screechGain?.gain.setTargetAtTime(screechTarget, t, 0.05);
    this.screechFilter?.frequency.setTargetAtTime(params.raining ? 920 : 1380 + params.driftIntensity * 280, t, 0.06);

    this.nitrousGain?.gain.setTargetAtTime(params.nitrous ? 0.2 : 0, t, 0.06);
    this.nitrousFilter?.frequency.setTargetAtTime(params.nitrous ? 720 + ratio * 600 : 400, t, 0.08);

    this.rainGain?.gain.setTargetAtTime(params.raining ? 0.095 : 0, t, 0.4);
  }

  public playExhaustPop(): void {
    this.playTone(95 + Math.random() * 45, 0.065, 'sawtooth', 0.09);
  }

  public playTone(freq: number, duration: number, type: OscillatorType = 'sine', gain = 0.16): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration);
  }

  public playCountdown(value: number): void {
    this.unlock();
    if (value > 0) this.playTone(440, 0.22, 'triangle', 0.2);
    else {
      this.playTone(880, 0.42, 'sawtooth', 0.18);
      this.playTone(1320, 0.42, 'triangle', 0.12);
    }
  }

  public playCrash(intensity = 0.7): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.24);
    g.gain.setValueAtTime(Math.min(0.28, 0.1 + intensity * 0.18), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.27);
  }

  public playDriftBank(): void {
    this.playTone(587, 0.12, 'triangle', 0.1);
    setTimeout(() => this.playTone(880, 0.16, 'triangle', 0.1), 65);
  }

  public playLapChime(): void {
    this.playTone(523.25, 0.14, 'triangle', 0.14);
    setTimeout(() => this.playTone(659.25, 0.14, 'triangle', 0.14), 90);
    setTimeout(() => this.playTone(783.99, 0.24, 'triangle', 0.16), 180);
  }

  public playFinishFanfare(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => setTimeout(() => this.playTone(n, 0.35, 'triangle', 0.16), i * 110));
  }

  public playShift(upshift: boolean): void {
    this.unlock();
    if (upshift) {
      this.playTone(170, 0.08, 'sawtooth', 0.14);
      setTimeout(() => this.playTone(95, 0.07, 'triangle', 0.11), 35);
    } else {
      this.playExhaustPop();
      this.playTone(230, 0.1, 'sawtooth', 0.13);
    }
  }

  public playPurchase(): void {
    this.unlock();
    this.playTone(660, 0.08, 'sine', 0.12);
    setTimeout(() => this.playTone(990, 0.14, 'triangle', 0.13), 65);
  }

  public playCameraShutter(): void {
    this.unlock();
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.06);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    // Secondary crisp mechanical click
    this.playTone(2100, 0.028, 'square', 0.06);
    setTimeout(() => this.playTone(1350, 0.032, 'triangle', 0.05), 48);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
