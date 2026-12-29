import { Matrix4, Quaternion, Vector3 } from 'three';
import type { House, Obstacle, Q4, Side, V3 } from './types';

export const TILE_W = 0.3;
export const TILE_L = 0.34;
export const RAFTER_W = 0.12;

/** Reproduzierbarer Zufall aus einem Text, 0..1 */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export interface Roof {
  cos: number; sin: number; tan: number;
  eaveZ: number; eaveY: number; ridgeY: number;
  /** Länge vom Ortgang bis zur Mitte und Länge der Schräge */
  half: number; slope: number;
  cols: number; rows: number; cw: number; cl: number;
}
const cache = new Map<string, Roof>();
export function roofOf(h: House): Roof {
  let r = cache.get(h.id);
  if (r) return r;
  const p = (h.pitch * Math.PI) / 180;
  const cos = Math.cos(p), sin = Math.sin(p), tan = Math.tan(p);
  const eaveZ = h.D / 2 + h.ovE;
  const half = h.L / 2 + h.ovG;
  const slope = eaveZ / cos;
  const cols = Math.round((2 * half) / TILE_W), rows = Math.round(slope / TILE_L);
  r = { cos, sin, tan, eaveZ, eaveY: h.wallH - h.ovE * tan, ridgeY: h.wallH + (h.D / 2) * tan, half, slope, cols, rows, cw: (2 * half) / cols, cl: slope / rows };
  cache.set(h.id, r);
  return r;
}

export const sgn = (s: Side): number => (s === 'S' ? 1 : -1);

/** Dachkoordinaten: u entlang der Traufe, v die Schräge hinauf, n senkrecht zum Dach */
export function toWorld(h: House, side: Side, u: number, v: number, n = 0): V3 {
  const r = roofOf(h);
  return [u, r.eaveY + v * r.sin + n * r.cos, sgn(side) * (r.eaveZ - v * r.cos + n * r.sin)];
}
export function fromWorld(h: House, side: Side, p: V3): { u: number; v: number; n: number } {
  const r = roofOf(h);
  const dz = r.eaveZ - sgn(side) * p[2], dy = p[1] - r.eaveY;
  return { u: p[0], v: dz * r.cos + dy * r.sin, n: -dz * r.sin + dy * r.cos };
}
const m4 = new Matrix4(), q0 = new Quaternion();
export function basisQ(x: V3, y: V3, z: V3): Q4 {
  m4.makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z));
  q0.setFromRotationMatrix(m4);
  return [q0.x, q0.y, q0.z, q0.w];
}
/** Lokale Achsen auf dem Dach: x quer (auf der Nordseite gespiegelt), y Richtung First, z vom Dach weg */
export function roofQ(h: House, side: Side): Q4 {
  const r = roofOf(h), s = sgn(side);
  return basisQ([s, 0, 0], [0, r.sin, -s * r.cos], [0, r.cos, s * r.sin]);
}
export const sideQ = (side: Side): Q4 => basisQ([sgn(side), 0, 0], [0, 1, 0], [0, 0, sgn(side)]);
export const endQ = (side: Side): Q4 => basisQ([0, 0, sgn(side)], [0, 1, 0], [-sgn(side), 0, 0]);
export const gableQ = (): Q4 => basisQ([0, 0, -1], [0, 1, 0], [1, 0, 0]);

export const groundY = (h: House, x: number): number => h.slopeX === 0 ? 0 : -h.slopeX * (x + h.L / 2 + 2);

/** Sparrenmitten; `real` liefert die Lage am Haus, sonst die gleichmäßige Annahme aus dem Aufmaß */
export function rafters(h: House, side: Side, real = true): number[] {
  const n = Math.round((h.L - RAFTER_W) / h.rafterGap);
  const g = (h.L - RAFTER_W) / n;
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const j = real && i > 0 && i < n ? (hash(`${h.id}${side}r${i}`) * 2 - 1) * h.rafterJitter : 0;
    out.push(-h.L / 2 + RAFTER_W / 2 + i * g + j);
  }
  return out;
}

export const tileKey = (side: Side, c: number, r: number): string => `${side}:${c}:${r}`;
export const colCenter = (h: House, c: number): number => { const r = roofOf(h); return -r.half + (c + 0.5) * r.cw; };
export const colAt = (h: House, u: number): number => { const r = roofOf(h); return Math.max(0, Math.min(r.cols - 1, Math.floor((u + r.half) / r.cw))); };

export function obstacleAt(h: House, side: Side, u0: number, u1: number, v0: number, v1: number, m = 0): Obstacle | undefined {
  return h.obstacles.find((o) => o.side === side && u1 > o.u0 - m && u0 < o.u1 + m && v1 > o.v0 - m && v0 < o.v1 + m);
}
/** Gibt es an dieser Stelle eine Dachpfanne (nicht unter Kamin oder Gaube)? */
export function hasTile(h: House, side: Side, c: number, r: number): boolean {
  const f = roofOf(h);
  if (c < 0 || r < 0 || c >= f.cols || r >= f.rows) return false;
  const u = colCenter(h, c), v = (r + 0.5) * f.cl;
  return !h.obstacles.some((o) => o.side === side && u > o.u0 && u < o.u1 && v > o.v0 && v < o.v1);
}
/** Lage des Hakenbügels in der Pfanne (lokal, quer). Der Bügel muss im Pfannental liegen, nicht unter dem Wulst. */
export function armLocal(h: House, side: Side, u: number, c: number): number {
  const x = sgn(side) * (u - colCenter(h, c));
  return Math.max(-0.11, Math.min(0.045, x));
}

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Abstand zwischen Blickstrahl und Greifstrecke */
export function rayToSegment(o: V3, d: V3, a: V3, b: V3): { t: number; dist: number } {
  const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w: V3 = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const dot = (x: V3, y: V3) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const uu = dot(u, u), ud = dot(u, d), wu = dot(w, u), wd = dot(w, d);
  let s = 0;
  if (uu > 1e-9) {
    const den = uu - ud * ud;
    s = den > 1e-9 ? (wu - ud * wd) / den : 0;
    s = Math.max(0, Math.min(1, s));
  }
  const p: V3 = [a[0] + u[0] * s, a[1] + u[1] * s, a[2] + u[2] * s];
  const t = Math.max(0, dot([p[0] - o[0], p[1] - o[1], p[2] - o[2]], d));
  return { t, dist: dist(p, [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]) };
}
