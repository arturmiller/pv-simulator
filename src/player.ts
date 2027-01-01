import { boardBlocks } from './sim/board';
import { fromWorld, groundY, roofOf, sgn, toWorld } from './sim/geometry';
import { bayAt } from './sim/scaffold';
import { scaffoldOf, scaffolds, type Scaffold } from './sim/slots';
import type { House, Side, State, V3 } from './sim/types';
import { YARD_BLOCKS, yardOrigin } from './sim/yard';

interface Deck { x0: number; x1: number; z0: number; z1: number; y: number; side: Side; b: number; l: number }
export interface Climb { ladder?: boolean; label: string; to: V3; roof?: boolean; block?: string }
const R = 0.24;

/** Bewegung auf Boden, Gerüst und Dach, ohne Physik-Engine */
export class Player {
  pos: V3; yaw = 0; pitch = -0.05;
  roof = false;
  private decks: Deck[] = [];
  private sc: Scaffold[] = [];
  private walk = 0;
  private warned = 0;
  onStep: () => void = () => {};
  onWarn: (m: string) => void = () => {};
  onFall: () => void = () => {};
  constructor(private h: House, start: V3) { this.pos = [...start]; }

  refresh(st: State): void {
    this.sc = scaffolds(this.h, st);
    this.decks = [];
    for (const p of Object.values(st.parts)) {
      if (p.item !== 'deck' && p.item !== 'hatch') continue;
      const k = p.key.split(':'), hw = p.item === 'hatch' ? 0.34 : 0.17;
      this.decks.push({ x0: p.p[0] - p.len! / 2, x1: p.p[0] + p.len! / 2, z0: p.p[2] - hw, z1: p.p[2] + hw, y: p.p[1] + 0.045, side: p.side!, b: +k[2], l: +k[3] });
    }
  }
  private deckAt(x: number, z: number, y: number, m = 0.03): Deck | undefined {
    return this.decks.filter((d) => x > d.x0 - m && x < d.x1 + m && z > d.z0 - m && z < d.z1 + m && d.y <= y + 0.45).sort((a, b) => b.y - a.y)[0];
  }
  private roofY(x: number, z: number): { y: number; side: Side; v: number } | null {
    const f = roofOf(this.h), side: Side = z >= 0 ? 'S' : 'N';
    if (Math.abs(x) > f.half) return null;
    const v = (f.eaveZ - Math.abs(z)) / f.cos;
    if (v < 0) return null;
    return { y: f.eaveY + v * f.sin + 0.11 * f.cos, side, v };
  }
  private floor(x: number, z: number, y: number): number {
    let best = groundY(this.h, x);
    const d = this.deckAt(x, z, y);
    if (d) best = Math.max(best, d.y);
    if (this.roof) { const r = this.roofY(x, z); if (r) best = Math.max(best, r.y); }
    return best;
  }
  private blocked(x: number, z: number, y: number): boolean {
    const h = this.h, f = roofOf(h);
    if (!this.roof && Math.abs(x) < h.L / 2 + R && Math.abs(z) < h.D / 2 + (y > 1 ? 0.05 : R) - 0.02 && y < f.eaveY) return true;
    if (this.roof) for (const o of h.obstacles) {
      const w = fromWorld(h, o.side, [x, this.roofY(x, z)?.y ?? 0, z]);
      if ((z >= 0 ? 'S' : 'N') === o.side && x > o.u0 - R && x < o.u1 + R && w.v > o.v0 - R && w.v < o.v1 + R) return true;
    }
    if (!this.roof && y < 1.2) for (const side of h.sides) { const o = yardOrigin(h, side), dx = x - o[0], dz = sgn(side) * (z - o[2]); if (YARD_BLOCKS.some(([a, b, c, d], i) => (i < 2 || side === 'S') && dx > a - R && dx < b + R && dz > c - R && dz < d + R)) return true; }
    if (!this.roof && y < 1.2 && boardBlocks(h, x, z, R)) return true;
    return Math.abs(x) > 34 || Math.abs(z) > 30;
  }

  move(st: State, dx: number, dz: number, dt: number, pace: number): void {
    const len = Math.hypot(dx, dz);
    const target = () => this.floor(this.pos[0], this.pos[2], this.pos[1]);
    if (len > 0) {
      const sp = (this.roof ? 1.9 : 3.1) * pace * dt, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      const wx = ((dx * c + dz * s) / len) * sp, wz = ((-dx * s + dz * c) / len) * sp;
      for (const [ax, az] of [[wx, 0], [0, wz]]) this.tryStep(st, this.pos[0] + ax, this.pos[2] + az);
      this.walk += sp;
      if (this.walk > (this.roof ? 0.6 : 0.85)) { this.walk = 0; this.onStep(); }
    }
    const y = target();
    this.pos[1] += (y - this.pos[1]) * Math.min(1, dt * 14);
  }
  private warn(m: string): void { const n = performance.now(); if (n - this.warned > 1800) { this.warned = n; this.onWarn(m); } }

  private tryStep(st: State, x: number, z: number): void {
    const [ox, y, oz] = this.pos;
    if (this.blocked(x, z, y)) return;
    if (this.roof) {
      const r = this.roofY(x, z), f = roofOf(this.h);
      if (Math.abs(x) > f.half - 0.12) { this.warn('Vorsicht, Ortgang! Hier geht es seitlich hinunter.'); return; }
      if (r && r.v >= 0.02) { this.pos[0] = x; this.pos[2] = z; return; }
      const side: Side = oz >= 0 ? 'S' : 'N', sc = this.sc.find((q) => q.side === side);
      const b = sc ? bayAt(sc, x) : -1;
      if (sc && b >= 0 && b < sc.bays && (st.parts[`net:${side}:${b}`] || st.parts[`guard:${side}:${b}:${sc.levels}:1`])) { this.warn('Traufkante. Mit E steigst du aufs Gerüst ab.'); return; }
      this.onFall(); return;
    }
    const ny = this.floor(x, z, y);
    if (y - ny < 0.7) { this.pos[0] = x; this.pos[2] = z; return; }
    // Kante eines Belags: Hält hier etwas?
    const d = this.deckAt(ox, oz, y, 0.15);
    const sc = d && this.sc.find((q) => q.side === d.side);
    if (d && sc) {
      const az = Math.abs(z), has = (b: string | number) => st.parts[`guard:${d.side}:${b}:${d.l}:0`] || st.parts[`guard:${d.side}:${b}:${d.l}:1`];
      const b = bayAt(sc, Math.max(sc.x[0], Math.min(sc.x[sc.bays] - 0.01, ox)));
      if (az > sc.outer - 0.12 && (has(b) || st.parts[`net:${d.side}:${b}`])) return;
      if (x < sc.x[0] + 0.05 && has('e0')) return;
      if (x > sc.x[sc.bays] - 0.05 && has('e1')) return;
      if (az < sc.inner + 0.12 && sc.inner - this.h.D / 2 <= 0.301) return;
    }
    this.onFall();
  }

  /** Leitern und Übergang zum Dach */
  climbs(st: State): Climb | null {
    const [x, y, z] = this.pos, f = roofOf(this.h);
    if (this.roof) {
      const r = this.roofY(x, z), side: Side = z >= 0 ? 'S' : 'N', sc = this.sc.find((q) => q.side === side);
      if (!r || r.v > 1.0 || !sc) return null;
      const top = sc.base + sc.levels * 2 + 0.045, cx = Math.max(sc.x[0] + 0.35, Math.min(sc.x[sc.bays] - 0.35, x)), cz = sgn(side) * sc.mid;
      return this.deckAt(cx, cz, top) ? { label: 'Aufs Gerüst absteigen', to: [cx, top, cz], roof: false } : null;
    }
    const opts: (Climb & { up: boolean })[] = [];
    for (const p of Object.values(st.parts)) {
      if (p.item !== 'hatch') continue;
      const dy = p.p[1] + 0.045, lx = p.q[1] ? -1 : 1, bx = p.p[0], tx = p.p[0] + lx * (p.len! / 2 - 0.45);
      const near = Math.abs(z - p.p[2]) < 1.3;
      if (near && Math.abs(x - bx) < 1.5 && Math.abs(y - (dy - 2)) < 0.95) opts.push({ ladder: true, label: 'Leiter hochsteigen', to: [p.p[0] - lx * 0.35, dy, p.p[2]], up: true });
      if (near && Math.abs(y - dy) < 0.3 && Math.abs(x - tx) < 1.2) { const l = +p.key.split(':')[3], sc = scaffoldOf(this.h, p.side!, st.plan.sides[p.side!]!); const zz = l === 1 ? p.p[2] + sgn(p.side!) * 1.1 : p.p[2]; opts.push({ ladder: true, label: 'Leiter hinuntersteigen', to: [bx, l === 1 ? groundY(this.h, bx) : sc.base + (l - 1) * 2 + 0.045, zz], up: false }); }
    }
    const d = this.deckAt(x, z, y), sc = d && this.sc.find((q) => q.side === d.side);
    if (d && sc && d.l === sc.levels && f.eaveY - d.y < 2.2) opts.push({ label: 'Aufs Dach steigen', to: this.roofPoint(d.side, Math.max(-f.half + 0.3, Math.min(f.half - 0.3, x)), 0.35), roof: true, up: true, block: st.released ? undefined : 'Das Gerüst ist noch nicht freigegeben. Erst prüfen, dann aufs Dach.' });
    const down = this.pitch < -0.55, m = opts.filter((o) => o.up !== down);
    return m.find((o) => o.roof === undefined) && !m.find((o) => o.roof) ? m[0] : (m.find((o) => o.roof) ?? opts[0] ?? null);
  }
  /** Platz vor den Füßen, an dem etwas liegen bleiben kann */
  dropSpot(): V3 {
    // Dorthin, wohin man schaut, höchstens 1,8 m weit und nur, solange der Boden eben und frei ist
    const [x, y, z] = this.pos, far = this.pitch < -0.1 ? Math.min(1.8, 1.62 / Math.tan(-this.pitch)) : 1.8;
    let spot: V3 = [x, y, z];
    for (let k = 1; k <= 6; k++) {
      const d = far * k / 6, a = x - Math.sin(this.yaw) * d, b = z - Math.cos(this.yaw) * d, g = this.floor(a, b, y);
      if (this.blocked(a, b, y) || Math.abs(g - y) > 0.25) break;
      spot = [a, g, b];
    }
    return spot;
  }
  roofPoint(side: Side, u: number, v: number): V3 { const p = toWorld(this.h, side, u, v, 0.11); return p; }
  go(c: Climb): void { this.pos = [...c.to]; this.roof = !!c.roof; }
  eye(): V3 { return [this.pos[0], this.pos[1] + 1.62, this.pos[2]]; }
}
