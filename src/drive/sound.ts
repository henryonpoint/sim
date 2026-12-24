import type { CarKind } from '../life/traffic';

/** Everything a car can be heard doing, made up on the spot: no recordings. */
const HORN: Record<CarKind, [number, number]> = { pip: [587, 740], wagon: [440, 554], van: [370, 466], pickup: [349, 440], cab: [494, 622], bus: [233, 294] };
const HUM: Record<CarKind, number> = { pip: 62, wagon: 50, van: 44, pickup: 42, cab: 52, bus: 34 };

export class CarSound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private engine: { low: OscillatorNode; high: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private tires: { gain: GainNode } | null = null;
  private horn: { gain: GainNode; tones: OscillatorNode[] } | null = null;
  private noise!: AudioBuffer;
  private pull = 0;
  on = true;

  /** Browsers only allow sound after a key or a tap, which getting into a car is. */
  start(): void {
    if (this.engine || !this.on) return;
    try {
      const ctx = (this.ctx ??= new AudioContext());
      void ctx.resume().catch(() => {});
      if (!this.out) {
        this.out = ctx.createGain();
        this.out.gain.value = 0.5;
        this.out.connect(ctx.destination);
        this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      const tone = (type: OscillatorType) => { const o = ctx.createOscillator(); o.type = type; o.connect(filter); o.start(); return o; };
      const [low, high] = [tone('sawtooth'), tone('triangle')];
      filter.connect(gain).connect(this.out);
      this.engine = { low, high, filter, gain };
      const hiss = ctx.createBufferSource();
      hiss.buffer = this.noise;
      hiss.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 900;
      band.Q.value = 1.6;
      const slide = ctx.createGain();
      slide.gain.value = 0;
      hiss.connect(band).connect(slide).connect(this.out);
      hiss.start();
      this.tires = { gain: slide };
      this.stops.push(low, high, hiss);
    } catch { this.engine = null; /* no sound on this device */ }
  }
  private readonly stops: AudioScheduledSourceNode[] = [];

  /** `quiet` while the game is paused, on the map or in the background. */
  tick(dt: number, kind: CarKind, speed: number, gas: number, slip: number, quiet: boolean): void {
    if (!this.on) return this.stop();
    if (!this.engine) return this.start();
    const t = this.ctx!.currentTime;
    this.pull += (Math.abs(gas) - this.pull) * (1 - Math.exp(-dt * 6));
    const v = Math.abs(speed);
    // Three gears, each climbing the same notes again.
    const gear = v < 6 ? 0 : v < 12 ? 1 : 2;
    const turns = [v / 6, 0.45 + (v - 6) / 11, 0.5 + (v - 12) / 14][gear]!;
    const f = HUM[kind] * (1 + turns * 1.5 + this.pull * 0.12);
    const { low, high, filter, gain } = this.engine;
    low.frequency.setTargetAtTime(f, t, 0.06);
    high.frequency.setTargetAtTime(f * 2.01, t, 0.06);
    filter.frequency.setTargetAtTime(190 + turns * 260 + this.pull * 260, t, 0.08);
    gain.gain.setTargetAtTime(quiet ? 0 : 0.075 + this.pull * 0.07 + turns * 0.03, t, 0.09);
    this.tires!.gain.gain.setTargetAtTime(quiet || slip < 1.6 ? 0 : Math.min(0.16, (slip - 1.6) * 0.045), t, 0.05);
  }
  stop(): void {
    for (const s of this.stops.splice(0)) { try { s.stop(this.ctx!.currentTime + 0.25); } catch { /* already over */ } }
    this.engine?.gain.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.06);
    this.tires?.gain.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.04);
    this.engine = this.tires = null;
    this.hoot(null);
  }

  private tone(kind: CarKind, loud: number): { gain: GainNode; tones: OscillatorNode[] } {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(loud, ctx.currentTime, 0.012);
    gain.connect(this.out);
    const tones = HORN[kind].map((f) => { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(gain); o.start(); return o; });
    return { gain, tones };
  }
  /** Leans on the horn, or lets go of it. */
  hoot(kind: CarKind | null): void {
    if (kind && this.on && this.engine && !this.horn) this.horn = this.tone(kind, 0.2);
    else if (!kind && this.horn) { const { gain, tones } = this.horn; const t = this.ctx!.currentTime; gain.gain.setTargetAtTime(0, t, 0.03); for (const o of tones) o.stop(t + 0.2); this.horn = null; }
  }
  /** Somebody else honks twice, `far` meters away. */
  honk(kind: CarKind, far: number): void {
    if (!this.on || !this.ctx || this.ctx.state !== 'running' || far > 60) return;
    const { gain, tones } = this.tone(kind, 0);
    const loud = 0.12 / (1 + far / 9);
    const t = this.ctx.currentTime;
    for (const [a, b] of [[0.02, 0.14], [0.24, 0.5]] as const) { gain.gain.setTargetAtTime(loud, t + a, 0.012); gain.gain.setTargetAtTime(0, t + b, 0.03); }
    for (const o of tones) o.stop(t + 0.8);
  }
  thud(hard: number): void {
    if (!this.on || !this.engine) return;
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 180 + hard * 60;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(Math.min(0.7, 0.12 + hard * 0.07), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.5, 0.3);
  }
  /** Quiet while the page is in the background. */
  rest(hidden: boolean): void { if (this.ctx) void (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {}); }
}
