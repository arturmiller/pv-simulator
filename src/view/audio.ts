/** Alle Geräusche werden erzeugt, es gibt keine Klangdateien */
export class Sfx {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private loops = new Map<string, { g: GainNode; stop: () => void }>();
  private noiseBuf!: AudioBuffer;
  on = true;
  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext(); this.out = this.ctx.createGain(); this.out.gain.value = this.on ? 0.5 : 0; this.out.connect(this.ctx.destination);
      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { this.ctx = null; }
  }
  toggle(on: boolean): void { this.on = on; if (this.ctx) this.out.gain.value = on ? 0.5 : 0; }
  private tone(f: number, t: number, type: OscillatorType = 'sine', v = 0.3, at = 0, f2 = f): void {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), s = c.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(f, s); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), s + t);
    g.gain.setValueAtTime(v, s); g.gain.exponentialRampToValueAtTime(0.001, s + t); o.connect(g).connect(this.out); o.start(s); o.stop(s + t);
  }
  private burst(t: number, f: number, v = 0.4, q = 1, at = 0): void {
    const c = this.ctx!, n = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), s = c.currentTime + at;
    n.buffer = this.noiseBuf; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.setValueAtTime(v, s); g.gain.exponentialRampToValueAtTime(0.001, s + t);
    n.connect(b).connect(g).connect(this.out); n.start(s, Math.random() * 0.5, t); n.stop(s + t);
  }
  play(name?: string): void {
    if (!this.ctx || !name) return;
    switch (name) {
      case 'clank': this.tone(1450, 0.22, 'triangle', 0.16); this.tone(2310, 0.16, 'sine', 0.1); this.burst(0.05, 3200, 0.3); break;
      case 'thud': this.tone(120, 0.18, 'sine', 0.5, 0, 60); this.burst(0.1, 500, 0.4); break;
      case 'tile': this.burst(0.09, 1300, 0.5, 2); this.tone(620, 0.08, 'triangle', 0.15); break;
      case 'crack': for (let i = 0; i < 6; i++) this.burst(0.07, 900 + i * 420, 0.6, 1.5, i * 0.035); break;
      case 'tick': this.burst(0.03, 2600, 0.3, 3); break;
      case 'click': this.burst(0.025, 3600, 0.6, 3); this.burst(0.03, 1900, 0.5, 3, 0.05); break;
      case 'ratchet': for (let i = 0; i < 5; i++) this.burst(0.02, 2800, 0.4, 4, i * 0.045); break;
      case 'torque': this.tone(1900, 0.06, 'square', 0.16); this.burst(0.04, 3300, 0.7, 2); break;
      case 'pick': this.burst(0.07, 800, 0.35); break;
      case 'cloth': this.burst(0.25, 1100, 0.22, 0.5); break;
      case 'saw': this.burst(0.5, 2900, 0.4, 5); break;
      case 'beep': this.tone(1250, 0.1, 'sine', 0.25); this.tone(1650, 0.14, 'sine', 0.25, 0.1); break;
      case 'switch': this.burst(0.04, 1500, 0.8, 2); this.tone(180, 0.07, 'square', 0.12); break;
      case 'zap': for (let i = 0; i < 9; i++) this.burst(0.05, 2200 + Math.random() * 3000, 0.7, 1, i * 0.045); this.tone(90, 0.5, 'sawtooth', 0.35); break;
      case 'fall': this.tone(500, 0.7, 'sine', 0.3, 0, 70); this.burst(0.25, 220, 0.9, 0.7, 0.65); break;
      case 'fanfare': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, 'triangle', 0.25, i * 0.12)); break;
      case 'no': this.tone(210, 0.12, 'square', 0.09); break;
      case 'step': this.burst(0.05, 380, 0.09, 1); break;
      default: break;
    }
  }
  loop(name: 'drill' | 'hammer' | 'flex' | 'grind' | 'rain' | 'ratchet' | 'lift', on: boolean): void {
    const have = this.loops.get(name);
    if (!this.ctx || !on) { if (have) { have.g.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.05); setTimeout(have.stop, 250); this.loops.delete(name); } return; }
    if (have) return;
    const c = this.ctx, g = c.createGain(), nodes: AudioScheduledSourceNode[] = []; g.gain.value = 0; g.connect(this.out);
    const osc = (f: number, type: OscillatorType, v: number) => { const o = c.createOscillator(), k = c.createGain(); o.type = type; o.frequency.value = f; k.gain.value = v; o.connect(k).connect(g); o.start(); nodes.push(o); };
    const noise = (f: number, q: number, v: number) => { const n = c.createBufferSource(), b = c.createBiquadFilter(), k = c.createGain(); n.buffer = this.noiseBuf; n.loop = true; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; k.gain.value = v; n.connect(b).connect(k).connect(g); n.start(); nodes.push(n); };
    if (name === 'drill') { osc(170, 'sawtooth', 0.16); osc(342, 'square', 0.05); noise(1900, 1, 0.12); }
    if (name === 'hammer') { osc(38, 'square', 0.5); osc(150, 'sawtooth', 0.14); noise(900, 0.7, 0.5); }
    if (name === 'flex') { osc(410, 'sawtooth', 0.07); osc(823, 'sawtooth', 0.04); noise(4200, 1, 0.1); }
    if (name === 'grind') { noise(5200, 0.8, 0.8); noise(2400, 2, 0.4); osc(290, 'sawtooth', 0.09); }
    if (name === 'lift') { osc(62, 'sawtooth', 0.12); osc(124, 'triangle', 0.12); noise(700, 1.5, 0.08); }
    if (name === 'rain') noise(2600, 0.3, 0.5);
    if (name === 'ratchet') { osc(13, 'square', 0.25); noise(2700, 4, 0.12); }
    g.gain.setTargetAtTime(1, c.currentTime, 0.03);
    this.loops.set(name, { g, stop: () => { nodes.forEach((n) => { try { n.stop(); } catch { /* schon beendet */ } }); g.disconnect(); } });
  }
  quiet(): void { for (const k of [...this.loops.keys()]) this.loop(k as 'drill', false); }
}
