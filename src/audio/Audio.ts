import type { WeaponId } from '../weapons/Weapon';

/** Web Audio ile tamamen sentezlenmiş (özgün) sesler. Harici ses dosyası yok. */
export interface V3 { x: number; y: number; z: number }

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private reverbSend!: GainNode;
  private noiseBuf!: AudioBuffer;
  volume = 0.7;
  private ambient: { stop: () => void } | null = null;
  private gen: { setLevel: (v: number) => void; stop: () => void; panner: PannerNode } | null = null;
  private announcementBusyUntil = 0;
  private ambTimer = 4;
  private heart = 0;

  /** Kullanıcı hareketinden sonra çağrılmalı. */
  init(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    // gürültü tamponu (hızlı LCG PRNG, 1 sn — ilk tıklamada takılma yapmaz)
    let seed = 0x517cc1b7;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 2147483648) - 1;
    };
    this.noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.0), ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rnd();
    // hafif yankı (0.85 sn dürtü yanıtı, Math.pow yerine hızlı kübik sönüm)
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 0.85);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    const invLen = 1 / len;
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const dec = 1 - i * invLen;
        ch[i] = rnd() * dec * dec * dec;
      }
    }
    conv.buffer = ir;
    this.reverbSend = ctx.createGain(); this.reverbSend.gain.value = 0.35;
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    this.reverbSend.connect(conv); conv.connect(wet); wet.connect(this.master);
  }

  setVolume(v: number): void { this.volume = v; if (this.master) this.master.gain.value = v; }
  suspend(): void { void this.ctx?.suspend(); }
  resume(): void { void this.ctx?.resume(); }

  setListener(p: V3, fwd: V3): void {
    const l = this.ctx?.listener; if (!l) return;
    const t = this.ctx!.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.02); l.positionY.setTargetAtTime(p.y, t, 0.02); l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(fwd.x, t, 0.02); l.forwardY.setTargetAtTime(fwd.y, t, 0.02); l.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    }
  }

  private dest(pos?: V3, ref = 3, rolloff = 1.4): AudioNode {
    if (!pos) return this.sfx;
    const p = this.ctx!.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = rolloff; p.maxDistance = 80;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    p.connect(this.sfx);
    return p;
  }

  private noise(t0: number, dur: number, type: BiquadFilterType, f: number, q: number, gain: number, dest: AudioNode, attack = 0.002, fEnd?: number): void {
    const c = this.ctx!;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t0); fl.Q.value = q;
    if (fEnd) fl.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(fl); fl.connect(g); g.connect(dest);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.05);
  }

  private tone(t0: number, type: OscillatorType, f0: number, f1: number, dur: number, gain: number, dest: AudioNode, attack = 0.003): void {
    const c = this.ctx!;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
  }

  private ready(): boolean { return !!this.ctx && this.ctx.state !== 'closed'; }

  // ---------- Silah ----------
  shot(): void {
    if (!this.ready()) return;
    const c = this.ctx!, t = c.currentTime, d = this.sfx;
    this.noise(t, 0.09, 'highpass', 1400, 0.7, 1.0, d, 0.001);
    this.noise(t, 0.22, 'bandpass', 2400, 0.8, 0.7, d, 0.001, 600);
    this.noise(t, 0.35, 'lowpass', 900, 0.5, 0.9, d, 0.001, 150);
    this.tone(t, 'sine', 190, 38, 0.22, 1.0, d, 0.001);
    this.tone(t, 'triangle', 90, 30, 0.3, 0.5, d, 0.001);
    const send = c.createGain(); send.gain.value = 0.9; send.connect(this.reverbSend);
    this.noise(t, 0.4, 'lowpass', 1800, 0.4, 0.6, send, 0.001, 300);
  }
  shotWeapon(id: WeaponId): void {
    if (!this.ready()) return;
    if (id === 'pistol') { this.shot(); return; }
    const c = this.ctx!, t = c.currentTime, d = this.sfx;
    const send = c.createGain();
    send.connect(this.reverbSend);

    if (id === 'shotgun') {
      this.noise(t, 0.28, 'lowpass', 720, 0.5, 1.0, d, 0.001, 90);
      this.noise(t, 0.16, 'highpass', 1200, 0.6, 0.9, d, 0.001, 450);
      this.tone(t, 'sine', 150, 26, 0.34, 1.0, d, 0.001);
      this.tone(t, 'sawtooth', 85, 22, 0.28, 0.45, d, 0.001);
      send.gain.value = 1.0;
      this.noise(t, 0.65, 'lowpass', 1400, 0.4, 0.75, send, 0.002, 220);
    } else if (id === 'smg') {
      this.noise(t, 0.06, 'highpass', 1900, 0.7, 0.85, d, 0.001);
      this.noise(t, 0.11, 'bandpass', 2600, 0.9, 0.55, d, 0.001, 900);
      this.tone(t, 'sine', 240, 62, 0.1, 0.75, d, 0.001);
      send.gain.value = 0.55;
      this.noise(t, 0.22, 'lowpass', 2000, 0.5, 0.4, send, 0.001, 500);
    } else {
      // Taktik tüfek: keskin süpersonik çatlama + tok alt gövde
      this.noise(t, 0.12, 'highpass', 1700, 0.7, 0.95, d, 0.001);
      this.noise(t, 0.24, 'bandpass', 1900, 0.7, 0.8, d, 0.001, 420);
      this.tone(t, 'sine', 210, 34, 0.2, 0.95, d, 0.001);
      this.tone(t, 'triangle', 120, 32, 0.25, 0.5, d, 0.001);
      send.gain.value = 0.9;
      this.noise(t, 0.48, 'lowpass', 1900, 0.4, 0.65, send, 0.001, 280);
    }
  }
  pump(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.noise(t, 0.09, 'bandpass', 950, 2.2, 0.55, this.sfx, 0.005, 500);
    this.tone(t, 'square', 320, 180, 0.05, 0.09, this.sfx);
    this.noise(t + 0.15, 0.1, 'bandpass', 1400, 2.0, 0.6, this.sfx, 0.005, 700);
    this.tone(t + 0.15, 'square', 460, 240, 0.05, 0.1, this.sfx);
  }
  shellIn(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.noise(t, 0.05, 'bandpass', 1600, 2.5, 0.5, this.sfx);
    this.tone(t + 0.01, 'triangle', 820, 460, 0.045, 0.14, this.sfx);
  }
  weaponSwitch(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.noise(t, 0.07, 'bandpass', 1100, 1.4, 0.3, this.sfx, 0.01, 600);
    this.tone(t + 0.04, 'triangle', 380, 240, 0.05, 0.08, this.sfx);
  }
  screamPrep(pos: V3): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, d = this.dest(pos, 5, 0.85);
    this.noise(t, 1.25, 'bandpass', 420, 3.0, 0.45, d, 0.35, 1900);
    this.tone(t, 'sawtooth', 160, 640, 1.25, 0.25, d, 0.4);
  }
  screamBlast(pos: V3): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, d = this.dest(pos, 8, 0.55);
    this.tone(t, 'sawtooth', 980, 460, 0.85, 0.42, d, 0.02);
    this.tone(t, 'square', 740, 380, 0.85, 0.18, d, 0.02);
    this.noise(t, 0.9, 'bandpass', 2200, 1.8, 0.55, d, 0.02, 850);
  }
  screamInterrupt(): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 'sine', 640, 220, 0.18, 0.14, this.sfx);
  }
  dry(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.noise(t, 0.03, 'highpass', 3500, 1, 0.35, this.sfx); this.tone(t, 'square', 1800, 900, 0.025, 0.08, this.sfx); }
  magOut(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.noise(t, 0.05, 'bandpass', 1800, 2, 0.5, this.sfx); this.tone(t + 0.02, 'square', 500, 250, 0.04, 0.08, this.sfx); this.noise(t + 0.35, 0.05, 'lowpass', 600, 1, 0.3, this.sfx); }
  magIn(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.noise(t, 0.04, 'bandpass', 900, 2, 0.45, this.sfx); this.noise(t + 0.06, 0.05, 'highpass', 2500, 1, 0.55, this.sfx); this.tone(t + 0.06, 'square', 1400, 800, 0.03, 0.1, this.sfx); }
  slide(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.noise(t, 0.08, 'bandpass', 1500, 1.5, 0.35, this.sfx, 0.01, 500); this.noise(t + 0.1, 0.05, 'highpass', 2200, 1, 0.6, this.sfx); this.tone(t + 0.1, 'square', 900, 400, 0.04, 0.1, this.sfx); }
  casing(pos: V3): void { if (!this.ready()) return; const t = this.ctx!.currentTime; const d = this.dest(pos, 2, 2); for (let i = 0; i < 2; i++) this.tone(t + i * 0.07, 'sine', 4200 + Math.random() * 900, 3000, 0.09, 0.08 / (i + 1), d); }

  // ---------- Hareket ----------
  footstep(run: boolean, crouch: boolean): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, g = crouch ? 0.12 : run ? 0.42 : 0.26, d = this.sfx;
    this.noise(t, 0.08, 'lowpass', 600 + Math.random() * 300, 0.7, g, d, 0.002, 200);
    this.noise(t, 0.03, 'highpass', 2600, 0.7, g * 0.25, d);
    this.tone(t, 'sine', 95, 50, 0.1, g * 0.8, d);
  }
  land(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.noise(t, 0.14, 'lowpass', 500, 0.7, 0.6, this.sfx, 0.002, 120); this.tone(t, 'sine', 80, 40, 0.15, 0.6, this.sfx); }
  jump(): void { if (!this.ready()) return; this.noise(this.ctx!.currentTime, 0.1, 'lowpass', 500, 0.6, 0.15, this.sfx); }
  enemyStep(pos: V3): void { if (!this.ready()) return; const t = this.ctx!.currentTime, d = this.dest(pos, 2.5); this.noise(t, 0.12, 'lowpass', 380, 0.8, 0.5, d, 0.003, 120); this.tone(t, 'sine', 70, 40, 0.12, 0.35, d); }

  // ---------- Nesneler ----------
  door(pos: V3, opening = true): void {
    if (!this.ready()) return;
    const c = this.ctx!, t = c.currentTime, d = this.dest(pos, 4);
    this.noise(t, 0.9, 'bandpass', opening ? 300 : 700, 3, 0.35, d, 0.1, opening ? 900 : 250);
    this.tone(t, 'sawtooth', opening ? 90 : 150, opening ? 150 : 80, 0.9, 0.12, d, 0.08);
    this.noise(t + 0.85, 0.15, 'lowpass', 400, 1, 0.8, d, 0.002, 90);
    this.tone(t + 0.85, 'sine', 120, 45, 0.2, 0.8, d);
  }
  denied(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.tone(t, 'square', 220, 220, 0.12, 0.12, this.sfx); this.tone(t + 0.16, 'square', 180, 180, 0.2, 0.12, this.sfx); }
  beep(hi = true): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.tone(t, 'sine', hi ? 1320 : 880, hi ? 1320 : 880, 0.09, 0.14, this.sfx); this.tone(t + 0.11, 'sine', hi ? 1760 : 1100, hi ? 1760 : 1100, 0.12, 0.14, this.sfx); }
  pickup(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.noise(t, 0.06, 'bandpass', 1200, 2, 0.4, this.sfx); this.tone(t + 0.04, 'triangle', 600, 900, 0.1, 0.12, this.sfx); }
  powerSurge(pos: V3): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, d = this.dest(pos, 6, 0.5);
    this.noise(t, 0.4, 'bandpass', 4000, 1, 0.6, d, 0.01, 800);
    this.tone(t, 'sawtooth', 60, 220, 1.4, 0.3, d, 0.2);
    this.tone(t + 1.2, 'square', 880, 880, 0.3, 0.06, this.sfx);
  }
  lampOn(pos: V3): void { if (!this.ready()) return; const t = this.ctx!.currentTime, d = this.dest(pos, 5); this.noise(t, 0.05, 'highpass', 2000, 1, 0.4, d); this.tone(t, 'square', 100, 90, 0.12, 0.15, d); this.noise(t + 0.08, 0.12, 'highpass', 5000, 1, 0.12, d); }

  /** Kısa, özgün tahliye anonsu (dikkat zili + radyo paraziti + anons ritmi). Tekrar çalınabilir. */
  evacuationAnnouncement(pos: V3): void {
    if (!this.ready()) return;
    const c = this.ctx!, t = c.currentTime;
    if (t < this.announcementBusyUntil) return;
    this.announcementBusyUntil = t + 3.6;
    const d = this.dest(pos, 5.5, 0.85);
    // 3 tonlu PA dikkat zili
    this.tone(t + 0.02, 'sine', 880, 880, 0.24, 0.32, d, 0.01);
    this.tone(t + 0.28, 'sine', 660, 660, 0.24, 0.30, d, 0.01);
    this.tone(t + 0.54, 'sine', 990, 990, 0.38, 0.34, d, 0.01);
    // Telsiz/radyo bant geçişli parazit yatağı
    this.noise(t + 0.92, 2.7, 'bandpass', 1450, 2.2, 0.12, d, 0.05, 1180);
    // Konuşma kadansını andıran modüle edilmiş kısa PA vurguları
    const pulses: [number, number, number][] = [
      [1.00, 0.24, 210], [1.28, 0.18, 250], [1.50, 0.28, 195],
      [1.86, 0.22, 235], [2.14, 0.26, 200], [2.46, 0.20, 240],
      [2.72, 0.34, 185], [3.14, 0.26, 220],
    ];
    for (const [off, dur, f] of pulses) {
      this.tone(t + off, 'sawtooth', f, f * 0.92, dur, 0.08, d, 0.02);
      this.noise(t + off, dur, 'bandpass', 1100 + f, 3.0, 0.16, d, 0.02);
    }
    // Kapanış tık sesi
    this.noise(t + 3.55, 0.06, 'highpass', 1800, 1.0, 0.22, d);
  }

  /** Jeneratör: sürekli uğultu, konumsal. */
  generatorStart(pos: V3): void {
    if (!this.ready() || this.gen) return;
    const c = this.ctx!, t = c.currentTime;
    const panner = this.dest(pos, 5, 0.9) as PannerNode;
    const g = c.createGain(); g.gain.value = 0.0001; g.connect(panner);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.connect(g);
    const o1 = c.createOscillator(), o2 = c.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.setValueAtTime(20, t); o2.frequency.setValueAtTime(10, t);
    o1.frequency.exponentialRampToValueAtTime(48, t + 3.2); o2.frequency.exponentialRampToValueAtTime(24.5, t + 3.2);
    const am = c.createGain(); am.gain.value = 0.7;
    const lfo = c.createOscillator(); lfo.frequency.value = 12; const lg = c.createGain(); lg.gain.value = 0.3; lfo.connect(lg); lg.connect(am.gain);
    o1.connect(am); o2.connect(am); am.connect(lp);
    const ns = c.createBufferSource(); ns.buffer = this.noiseBuf; ns.loop = true;
    const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 160; nf.Q.value = 0.8; const ng = c.createGain(); ng.gain.value = 0.35;
    ns.connect(nf); nf.connect(ng); ng.connect(g);
    o1.start(t); o2.start(t); lfo.start(t); ns.start(t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 3.0);
    // marş sesi/tekleme
    for (let i = 0; i < 5; i++) this.tone(t + i * 0.28, 'sawtooth', 45, 28, 0.2, 0.3, panner);
    this.gen = {
      panner,
      setLevel: (v) => { g.gain.setTargetAtTime(v, c.currentTime, 0.2); },
      stop: () => { g.gain.setTargetAtTime(0.0001, c.currentTime, 0.3); setTimeout(() => { try { o1.stop(); o2.stop(); lfo.stop(); ns.stop(); } catch { /* */ } }, 1500); },
    };
  }
  generatorStop(): void { this.gen?.stop(); this.gen = null; }

  // ---------- Enfekte ----------
  groan(pos: V3, intensity = 1): void {
    if (!this.ready()) return;
    const c = this.ctx!, t = c.currentTime, d = this.dest(pos, 3, 1.1);
    const dur = 1.0 + Math.random() * 0.8;
    const f0 = 85 + Math.random() * 40;
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * 0.62, t + dur);
    const vib = c.createOscillator(); vib.frequency.value = 5 + Math.random() * 3; const vg = c.createGain(); vg.gain.value = 6; vib.connect(vg); vg.connect(o.frequency);
    const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.setValueAtTime(520, t); f1.frequency.linearRampToValueAtTime(380, t + dur); f1.Q.value = 4;
    const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.setValueAtTime(1150, t); f2.frequency.linearRampToValueAtTime(800, t + dur); f2.Q.value = 5;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9 * intensity, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f1); o.connect(f2); f1.connect(g); f2.connect(g); g.connect(d);
    o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
    this.noise(t, dur, 'bandpass', 900, 1.5, 0.12 * intensity, d, 0.15);
  }
  enemyWindup(pos: V3): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, d = this.dest(pos, 3);
    this.noise(t, 0.6, 'bandpass', 700, 2, 0.35, d, 0.2, 1400);
    this.tone(t, 'sawtooth', 120, 210, 0.6, 0.35, d, 0.15);
  }
  enemySwing(pos: V3): void { if (!this.ready()) return; const t = this.ctx!.currentTime, d = this.dest(pos, 3); this.noise(t, 0.25, 'bandpass', 1200, 1, 0.4, d, 0.03, 350); }
  fleshHit(pos: V3, head = false): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, d = this.dest(pos, 3);
    this.noise(t, 0.12, 'lowpass', head ? 1400 : 700, 0.8, 0.9, d, 0.001, 200);
    this.tone(t, 'sine', head ? 160 : 110, 45, 0.14, 0.6, d, 0.001);
    if (head) this.noise(t, 0.2, 'bandpass', 3000, 1, 0.3, d, 0.001, 800);
  }
  death(pos: V3): void {
    if (!this.ready()) return; const c = this.ctx!, t = c.currentTime, d = this.dest(pos, 3);
    this.tone(t, 'sawtooth', 130, 40, 1.1, 0.4, d, 0.03);
    this.noise(t + 0.9, 0.2, 'lowpass', 300, 1, 0.7, d, 0.005, 80);
  }
  impact(pos: V3): void {
    if (!this.ready()) return; const t = this.ctx!.currentTime, d = this.dest(pos, 3);
    this.noise(t, 0.07, 'highpass', 2500, 1, 0.5, d); this.noise(t, 0.1, 'bandpass', 1200, 1, 0.4, d, 0.001, 400);
    this.tone(t + 0.02, 'sine', 3000 + Math.random() * 800, 2200, 0.06, 0.05, d);
  }
  hurt(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.noise(t, 0.25, 'lowpass', 500, 1, 0.8, this.sfx, 0.002, 120); this.tone(t, 'sawtooth', 220, 110, 0.3, 0.22, this.sfx); }
  hitMarker(): void { if (!this.ready()) return; const t = this.ctx!.currentTime; this.tone(t, 'sine', 1500, 1100, 0.05, 0.08, this.sfx); }
  alarm(pos: V3): void {
    if (!this.ready()) return; const t = this.ctx!.currentTime, d = this.dest(pos, 6, 0.6);
    for (let i = 0; i < 3; i++) this.tone(t + i * 0.55, 'sawtooth', 620, 880, 0.45, 0.14, d, 0.03);
  }
  evacEngine(): void {
    if (!this.ready()) return;
    const c = this.ctx!, t = c.currentTime;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.26, t + 1.0);
    g.gain.setValueAtTime(0.26, t + 5.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 9.2);
    g.connect(this.sfx);
    const o1 = c.createOscillator(); o1.type = 'sawtooth';
    o1.frequency.setValueAtTime(38, t);
    o1.frequency.linearRampToValueAtTime(58, t + 2.8);
    o1.frequency.exponentialRampToValueAtTime(102, t + 6.4);
    o1.frequency.linearRampToValueAtTime(76, t + 9.0);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 185; lp.Q.value = 1.2;
    o1.connect(lp); lp.connect(g);
    const ns = c.createBufferSource(); ns.buffer = this.noiseBuf; ns.loop = true;
    const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 320; nf.Q.value = 0.7;
    const ng = c.createGain(); ng.gain.value = 0.22;
    ns.connect(nf); nf.connect(ng); ng.connect(g);
    o1.start(t); ns.start(t);
    o1.stop(t + 9.4); ns.stop(t + 9.4);
    // Kepenk açılış mekanik uğultusu
    this.tone(t + 0.4, 'triangle', 95, 130, 2.4, 0.08, this.sfx, 0.15);
  }

  // ---------- Ortam ----------
  startAmbient(): void {
    if (!this.ready() || this.ambient) return;
    const c = this.ctx!, t = c.currentTime;
    const g = c.createGain(); g.gain.value = 0.0001; g.connect(this.sfx); g.gain.exponentialRampToValueAtTime(0.5, t + 3);
    const o1 = c.createOscillator(); o1.type = 'sine'; o1.frequency.value = 50;
    const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = 100.6;
    const og = c.createGain(); og.gain.value = 0.16; o1.connect(og); o2.connect(og); og.connect(g);
    const ns = c.createBufferSource(); ns.buffer = this.noiseBuf; ns.loop = true;
    const nf = c.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 220; nf.Q.value = 0.5;
    const ng = c.createGain(); ng.gain.value = 0.2;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07; const lg = c.createGain(); lg.gain.value = 90; lfo.connect(lg); lg.connect(nf.frequency);
    ns.connect(nf); nf.connect(ng); ng.connect(g);
    o1.start(); o2.start(); ns.start(); lfo.start();
    this.ambient = { stop: () => { g.gain.setTargetAtTime(0.0001, c.currentTime, 0.4); setTimeout(() => { try { o1.stop(); o2.stop(); ns.stop(); lfo.stop(); } catch { /* */ } }, 2000); } };
  }
  stopAmbient(): void { this.ambient?.stop(); this.ambient = null; this.generatorStop(); }

  /** Seyrek ortam olayları (damla, metal gıcırtısı, uzak tok ses). */
  tick(dt: number, playerPos: V3, healthFrac: number): void {
    if (!this.ready() || !this.ambient) return;
    this.ambTimer -= dt;
    if (this.ambTimer <= 0) {
      this.ambTimer = 4 + Math.random() * 8;
      const r = Math.random(), t = this.ctx!.currentTime;
      const p = { x: playerPos.x + (Math.random() - 0.5) * 16, y: 1.5, z: playerPos.z + (Math.random() - 0.5) * 16 };
      const d = this.dest(p, 3);
      if (r < 0.4) { this.tone(t, 'sine', 2400, 1500, 0.05, 0.12, d); this.tone(t + 0.35, 'sine', 2200, 1400, 0.05, 0.07, d); }
      else if (r < 0.75) { this.noise(t, 1.2, 'bandpass', 500, 8, 0.12, d, 0.4, 900); this.tone(t, 'sawtooth', 160, 130, 1.1, 0.03, d, 0.4); }
      else { this.noise(t, 0.4, 'lowpass', 200, 1, 0.5, d, 0.01, 60); this.tone(t, 'sine', 70, 35, 0.4, 0.4, d); }
    }
    if (healthFrac < 0.35) {
      this.heart -= dt;
      if (this.heart <= 0) { this.heart = 0.75 + healthFrac; const t = this.ctx!.currentTime; this.tone(t, 'sine', 60, 40, 0.14, 0.5, this.sfx, 0.005); this.tone(t + 0.2, 'sine', 55, 38, 0.14, 0.35, this.sfx, 0.005); }
    }
  }
}
