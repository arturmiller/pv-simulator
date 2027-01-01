import { ITEMS, SCAFFOLD } from './catalog';
import { basisQ, groundY, sgn } from './geometry';
import { billOfMaterials } from './plan';
import { scaffoldOf } from './scaffold';
import type { Bag, House, Item, Lift, Q4, Side, Site, State, V3 } from './types';

/** Kleinteile fürs Dach: je Sorte eine Kiste, die man erst oben an den Gürtel leert */
export const CRATED: Item[] = ['hook', 'shim', 'screw', 'tile', 'joiner', 'tbolt', 'cable', 'pa', 'endc', 'midc', 'vent', 'dc'];
/** Alles, was nur mit dem Aufzug nach oben kommt */
export const UP: Item[] = ['module', 'rail', ...CRATED];
export const GROUND: Item[] = ['inverter', 'bracket', 'mc4', 'label', 'battery'];
const FRAMEWORK = SCAFFOLD.filter((i) => i !== 'sign');
export const STOCKED: Item[] = [...UP, ...GROUND, ...FRAMEWORK];

/** Handgriffe, bis der Aufzug läuft. Der letzte ist die Probefahrt. */
export const LIFT_STEPS = ['Aufzugfuß aufstellen', 'Untere Leiterbahn anstecken', 'Obere Leiterbahn anstecken', 'Aufzugkopf am Gerüst festklemmen', 'Schlitten einhängen', 'Probefahrt machen'];
export const LIFT_READY = LIFT_STEPS.length;
/** Hubgeschwindigkeit in m/s, entspricht 25 m/min */
export const LIFT_SPEED = 25 / 60;
/** Anteil einer vollen Fahrt */
export const share = (i: Item): number => (i === 'module' ? 0.25 : 0.125);
/** So viel passt auf die Ladebühne. Kisten finden immer Platz. */
export const TOP_MAX: Bag = { module: 4, rail: 8 };

export const firstSide = (h: House, st: State): Side => h.sides.find((s) => st.plan.sides[s]) ?? h.sides[0];
const newLift = (built: number): Lift => ({ at: 0, dir: 0, load: {}, top: {}, built });
export const emptySite = (): Site => ({ out: { S: {}, N: {} }, extra: { S: {}, N: {} }, lifts: { S: newLift(0), N: newLift(0) }, carry: null, orders: 0 });

/** Lager passend zu dem, was schon verbaut ist oder am Gürtel hängt. Für alte Spielstände und den Übungsmodus. */
export function settle(h: House, st: State): Site {
  const s = emptySite(), one = firstSide(h, st), add = (side: Side, i: Item, n: number) => { s.out[side][i] = (s.out[side][i] ?? 0) + n; };
  for (const p of Object.values(st.parts)) {
    if (STOCKED.includes(p.item)) add(p.side ?? one, p.item, 1);
    if (p.item === 'hook' && p.shims) add(p.side ?? one, 'shim', p.shims);
  }
  for (const [i, n] of Object.entries(st.belt)) add(one, i as Item, n ?? 0);
  if (st.wasReleased) for (const side of h.sides) {
    s.lifts[side].built = LIFT_READY;
    s.lifts[side].gone = st.dismantled || !Object.values(st.parts).some((p) => p.item === 'frame' && p.side === side);
  }
  return s;
}

let memo: { key: string; bag: Record<Side, Bag> } | null = null;
/** Liefermenge je Dachseite: Bedarf aus dem Bauplan und etwas Reserve */
export function delivered(h: House, st: State): Record<Side, Bag> {
  if (!st.plan.done) return { S: {}, N: {} };
  const key = h.id + JSON.stringify(st.plan);
  if (memo?.key === key) return memo.bag;
  const bag: Record<Side, Bag> = { S: {}, N: {} }, one = firstSide(h, st);
  for (const side of h.sides) {
    const sp = st.plan.sides[side]; if (!sp) continue;
    const b = bag[side], more = (i: Item, n: number) => { if (b[i]) b[i]! += n; };
    for (const [i, n] of billOfMaterials(h, { sides: { [side]: sp }, done: true })) if (side === one || !GROUND.includes(i) || i === 'mc4' || i === 'label') b[i] = n;
    more('hook', 2); more('screw', 6); more('rail', 1); more('joiner', 1); more('tbolt', 3); more('pa', 1); more('endc', 1); more('midc', 2); more('bolt', 2);
    // Verankern darf man an jeder Achse, auch an mehr als den nötigen
    if (b.ring) b.ring = b.holder = Math.max(b.ring, (sp.scaffold.bays + 1) * sp.scaffold.levels);
    if (b.hook) { b.shim = 2 * b.hook; b.tile = 4; }
    if (side === one) b.battery = 1;
  }
  memo = { key, bag };
  return bag;
}
export const inStock = (h: House, st: State, side: Side, i: Item): number =>
  Math.max(0, (delivered(h, st)[side][i] ?? 0) + (st.site.extra[side][i] ?? 0) - (st.site.out[side][i] ?? 0));
export const loadOf = (b: Bag): number => Object.entries(b).reduce((a, [i, n]) => a + (n ? share(i as Item) * (i === 'module' || i === 'rail' ? n : 1) : 0), 0);
export const isEmpty = (b: Bag): boolean => !Object.values(b).some((n) => n);

// --- Aufzug ---
export interface LiftGeo { x: number; foot: V3; head: V3; deck: number; outer: number; s: number; len: number }
export function liftGeo(h: House, st: State, side: Side): LiftGeo | null {
  const sp = st.plan.sides[side]; if (!sp) return null;
  const sc = scaffoldOf(h, side, sp), s = sgn(side), x = sc.x[0] + 0.55, deck = sc.base + sc.levels * 2, gy = groundY(h, x);
  const foot: V3 = [x, gy + 0.3, s * (sc.outer + 1.5)], head: V3 = [x, deck + 0.22, s * (sc.outer + 0.72)];
  return { x, foot, head, deck, outer: sc.outer, s, len: Math.hypot(head[1] - foot[1], head[2] - foot[2]) };
}
export const liftShown = (st: State, side: Side): boolean => st.wasReleased && !!st.plan.sides[side] && !st.site.lifts[side].gone;
/** Die Leiterbahn liegt zwischen Schlitten und Haus */
export const TRACK = 0.6;
export const sledPos = (g: LiftGeo, at: number): V3 => [g.x, g.foot[1] + (g.head[1] - g.foot[1]) * at, g.foot[2] + (g.head[2] - g.foot[2]) * at];
/** Hier liegt der Schlitten bereit, bis er eingehängt wird */
export const sledRest = (h: House, g: LiftGeo): V3 => [g.x + 2.3, groundY(h, g.x + 2.3) + 0.14, g.foot[2] + g.s * 0.2];
/** Mitte der Ladebühne neben dem Aufzugkopf */
export const topPos = (g: LiftGeo): V3 => [g.x + 2.5, g.deck + 0.08, g.s * (g.outer + 0.55)];

// --- Lagerplatz ---
export const yardOrigin = (h: House, side: Side): V3 => { const x = -h.L / 2 - 0.3; return [x, groundY(h, x), sgn(side) * (h.D / 2 + 5.2)]; };
export const ROW2 = 2.6;
/** Flächen des Lagers, durch die man nicht laufen kann: x von, bis und Abstand zur Reihe von, bis */
export const YARD_BLOCKS: [number, number, number, number][] = [[-0.95, 9.2, -0.55, 0.55], [-1.05, 9.9, ROW2 - 0.6, ROW2 + 0.6], [10.9, 15.2, -0.1, 2.5]];

export interface Pose { item: Item; p: V3; q: Q4; len?: number; crate?: boolean }
export interface Box { min: V3; max: V3 }
const ID: Q4 = [0, 0, 0, 1];
const FLAT = basisQ([0, 0, 1], [1, 0, 0], [0, 1, 0]);
const LYING = basisQ([0, -1, 0], [1, 0, 0], [0, 0, 1]);
const TOE = basisQ([1, 0, 0], [0, 0, 1], [0, -1, 0]);
const BASE = 0.16;

/** Ort und Raster jedes Stapels: Mitte dx und dz, Abstände, Stück je Lage quer und längs */
interface Grid { dx: number; dz: number; nx: number; nz: number; sx: number; sz: number; sy: number; size: V3; q?: Q4; off?: V3 }
const L = 2.57, box = (dx: number, dz: number, nx: number, nz: number, sx: number, sz: number, sy: number, size: V3, q?: Q4, off?: V3): Grid => ({ dx, dz, nx, nz, sx, sz, sy, size, q, off });
const PILES: Partial<Record<Item, Grid>> = {
  module: box(0, 0, 1, 1, 0, 0, 0.037, [1.762, 0.037, 1.134], FLAT, [0, 0.018, 0]),
  rail: box(5, 0, 1, 8, 0, 0.06, 0.045, [3.3, 0.045, 0.05], ID, [0, 0.02, 0]),
  inverter: box(7.15, 0, 1, 1, 0, 0, 0.6, [0.5, 0.58, 0.3], ID, [0, 0.29, -0.1]),
  bracket: box(7.7, 0, 1, 1, 0, 0, 0.1, [0.46, 0.42, 0.12], ID, [0, 0.21, 0]),
  battery: box(8.85, 0, 1, 1, 0, 0, 1, [0.64, 1.06, 0.3], ID, [0, 0.53, 0]),
  frame: box(0, ROW2 + 0.15, 1, 1, 0, 0, 0.066, [2, 0.066, 0.8], LYING, [-1, 0.033, 0]),
  post: box(0, ROW2 - 0.45, 1, 4, 0, 0.065, 0.06, [2, 0.06, 0.06], LYING, [-1, 0.03, 0]),
  deck: box(2.65, ROW2 - 0.2, 1, 2, 0, 0.33, 0.062, [L, 0.062, 0.32], ID, [0, 0, 0]),
  hatch: box(2.65, ROW2 + 0.4, 1, 1, 0, 0, 0.13, [L, 0.13, 0.64], ID, [0, 0, 0]),
  ledger: box(5.7, ROW2 - 0.47, 1, 4, 0, 0.07, 0.065, [L, 0.065, 0.07], ID, [0, 0.03, 0]),
  guard: box(5.7, ROW2 - 0.15, 1, 5, 0, 0.055, 0.055, [L, 0.055, 0.055], ID, [0, 0.025, 0]),
  toe: box(5.7, ROW2 + 0.17, 1, 2, 0, 0.16, 0.028, [L, 0.028, 0.15], TOE, [0, 0.014, 0]),
  diag: box(5.7, ROW2 + 0.48, 1, 3, 0, 0.075, 0.065, [3, 0.065, 0.07], basisQ([L / 3.081, -1.7 / 3.081, 0], [1.7 / 3.081, L / 3.081, 0], [0, 0, 1]), [0, 0.03, 0]),
  pad: box(7.75, ROW2 - 0.3, 2, 1, 0.37, 0, 0.042, [0.34, 0.042, 0.24], ID, [0, 0, 0]),
  spindle: box(7.75, ROW2 + 0.2, 4, 3, 0.18, 0.18, 0.3, [0.17, 0.3, 0.17], ID, [0, 0, 0]),
  bolt: box(8.55, ROW2 - 0.3, 6, 6, 0.06, 0.05, 0.05, [0.06, 0.05, 0.05], ID, [0, 0.03, 0]),
  ring: box(8.55, ROW2 + 0.2, 5, 3, 0.075, 0.12, 0.07, [0.07, 0.07, 0.12], ID, [0, 0.035, -0.05]),
  holder: box(9.05, ROW2, 4, 1, 0.09, 0, 0.09, [0.09, 0.09, 0.95], ID, [-0.03, 0.04, 0]),
  net: box(9.55, ROW2, 2, 1, 0.2, 0, 0.2, [0.2, 0.2, 1.1], ID, [0, 0.1, 0]),
};
const CRATE: V3 = [0.44, 0.3, 0.36];
const crateSpot = (i: Item): V3 => { const k = CRATED.indexOf(i); return [1.4 + (k % 4) * 0.5, BASE + Math.floor(k / 4) * 0.32, 0]; };
/** Kleine Kartons, die unten bleiben */
const CARTON: Partial<Record<Item, V3>> = { mc4: [8.25, BASE, 0.12], label: [8.25, BASE + 0.32, 0.12] };

const shift = (o: V3, s: number, [x, y, z]: V3): V3 => [o[0] + x, o[1] + y, o[2] + s * z];
const around = (c: V3, w: V3): Box => ({ min: [c[0] - w[0] / 2, c[1], c[2] - w[2] / 2], max: [c[0] + w[0] / 2, c[1] + w[1], c[2] + w[2] / 2] });

/** Teile eines Stapels im Lager und die Fläche, auf die man dafür zielt */
export function pile(h: House, side: Side, i: Item, n: number, len = L): { poses: Pose[]; box: Box } {
  const o0 = yardOrigin(h, side), s = sgn(side), at = (dx: number): V3 => [o0[0], groundY(h, o0[0] + dx), o0[2]];
  const c = CRATED.includes(i) ? crateSpot(i) : CARTON[i];
  if (c) { const p = shift(at(c[0]), s, c); return { poses: n ? [{ item: i, p, q: ID, crate: true }] : [], box: around(p, n ? CRATE : [CRATE[0], 0.12, CRATE[2]]) }; }
  const g = PILES[i]!, o = at(g.dx), per = g.nx * g.nz, poses: Pose[] = [], off = g.off ?? [0, 0, 0];
  for (let k = 0; k < n; k++) {
    const a = k % g.nx, b = Math.floor(k / g.nx) % g.nz, y = Math.floor(k / per);
    poses.push({ item: i, q: g.q ?? ID, len: i === 'rail' ? 3.3 : i === 'holder' ? 0.9 : len, p: shift(o, s, [g.dx + off[0] + (a - (g.nx - 1) / 2) * g.sx, BASE + off[1] + y * g.sy, g.dz + off[2] + (b - (g.nz - 1) / 2) * g.sz]) });
  }
  const w: V3 = [g.size[0] + (g.nx - 1) * g.sx, Math.max(0.12, g.size[1] + (Math.ceil(n / per) - 1) * g.sy + 0.04), g.size[2] + (g.nz - 1) * g.sz];
  return { poses, box: around(shift(o, s, [g.dx, BASE - 0.02, g.dz]), w) };
}

interface Placed { item: Item; n: number; poses: Pose[]; box: Box }
/** Ladung auf dem Schlitten, bezogen auf dessen Mitte: Module unten, darüber Schienen, dann Kisten */
export function sledLoad(load: Bag): Placed[] {
  const out: Placed[] = []; let y = 0.05;
  const flat = (i: 'module' | 'rail', n: number, w: V3, pose: (k: number) => Pose, high: number) => { out.push({ item: i, n, poses: Array.from({ length: n }, (_, k) => pose(k)), box: around([0, y, 0], w) }); y += high; };
  const m = load.module ?? 0, r = load.rail ?? 0;
  if (m) flat('module', m, [1.762, m * 0.037 + 0.02, 1], (k) => ({ item: 'module', q: FLAT, p: [0, y + 0.018 + k * 0.037, 0] }), m * 0.037 + 0.02);
  if (r) flat('rail', r, [3.3, 0.06, 0.55], (k) => ({ item: 'rail', q: ID, len: 3.3, p: [0, y + 0.02, (k - (r - 1) / 2) * 0.06] }), 0.06);
  CRATED.filter((i) => load[i]).forEach((i, k) => { const p: V3 = [-0.69 + (k % 4) * 0.46, y + Math.floor(k / 4) * 0.31, 0]; out.push({ item: i, n: load[i]!, poses: [{ item: i, q: ID, p, crate: true }], box: around(p, CRATE) }); });
  return out;
}
/** Was auf der Ladebühne steht: Schienen vorn, Kisten in der Mitte, Module hinten angelehnt */
export function topLoad(g: LiftGeo, top: Bag): Placed[] {
  const c = topPos(g), s = g.s, out: Placed[] = [], m = top.module ?? 0, r = top.rail ?? 0;
  if (r) out.push({ item: 'rail', n: r, poses: Array.from({ length: r }, (_, k) => ({ item: 'rail', q: ID, len: 3.3, p: [c[0], c[1] + 0.03 + Math.floor(k / 4) * 0.045, c[2] + s * (-0.42 + (k % 4) * 0.05)] as V3 })), box: around([c[0], c[1], c[2] - s * 0.35], [3.3, 0.14, 0.24]) });
  CRATED.filter((i) => top[i]).forEach((i) => { const k = CRATED.indexOf(i), p: V3 = [c[0] - 0.69 + (k % 4) * 0.46, c[1] + Math.floor(k / 4) * 0.31, c[2]]; out.push({ item: i, n: top[i]!, poses: [{ item: i, q: ID, p, crate: true }], box: around(p, CRATE) }); });
  const up = basisQ([0, s, 0], [1, 0, 0], [0, 0, -s]);
  if (m) out.push({ item: 'module', n: m, poses: Array.from({ length: m }, (_, k) => ({ item: 'module', q: up, p: [c[0], c[1] + 0.58, c[2] + s * (0.42 - k * 0.04)] as V3 })), box: around([c[0], c[1], c[2] + s * 0.36], [1.762, 1.15, 0.2]) });
  return out;
}

// --- Zielen ---
export type SpotKind = 'stock' | 'sled' | 'top' | 'switch' | 'build';
export interface Spot { key: string; kind: SpotKind; side: Side; item?: Item; n: number; box: Box; up: boolean }
const moved = (b: Box, p: V3): Box => ({ min: [b.min[0] + p[0], b.min[1] + p[1], b.min[2] + p[2]], max: [b.max[0] + p[0], b.max[1] + p[1], b.max[2] + p[2]] });
const SLED_BOX: Box = around([0, -0.1, 0], [1.9, 0.2, 0.9]);
export const switchPos = (h: House, g: LiftGeo, up: boolean): V3 => (up ? [g.x + 1.25, g.deck + 1.05, g.s * (g.outer + 0.1)] : [g.x - 1.25, groundY(h, g.x - 1.25) + 1.0, g.foot[2]]);

export function spots(h: House, st: State): Spot[] {
  const out: Spot[] = [];
  for (const side of h.sides) {
    const want = delivered(h, st)[side];
    for (const i of STOCKED) if (want[i]) { const n = inStock(h, st, side, i); out.push({ key: `stock:${side}:${i}`, kind: 'stock', side, item: i, n, box: pile(h, side, i, n).box, up: false }); }
    const g = liftGeo(h, st, side), l = st.site.lifts[side]; if (!g || !liftShown(st, side)) continue;
    if (l.built < LIFT_READY - 1) {
      const up = l.built === 3, [x, y, z] = up ? g.head : g.foot, k = l.built, lo = l.built === 2 ? 1.1 : 0;
      out.push({ key: `build:${side}`, kind: 'build', side, n: k, up, box: up ? around([x, g.deck, z - g.s * 0.35], [0.9, 1.1, 0.5]) : around([x, y - 0.25 + lo, z - g.s * (TRACK + lo * 0.2)], [k === 4 ? 1.8 : 0.8, k === 1 || k === 2 ? 1.2 : 0.5, 0.8]) });
      // Am Boden nimmt man den Schlitten auch dort, wo er bereitliegt
      if (k === 4) out.push({ key: `build:${side}:rest`, kind: 'build', side, n: k, up, box: moved(SLED_BOX, sledRest(h, g)) });
      continue;
    }
    for (const up of [false, true]) out.push({ key: `switch:${side}:${up}`, kind: 'switch', side, n: 0, up, box: around(switchPos(h, g, up), [0.3, 0.38, 0.24]) });
    if (l.built < LIFT_READY) continue;
    if (!l.dir) {
      const p = sledPos(g, l.at), up = l.at > 0.5;
      out.push({ key: `sled:${side}`, kind: 'sled', side, n: 0, up, box: moved(SLED_BOX, p) });
      for (const x of sledLoad(l.load)) out.push({ key: `sled:${side}:${x.item}`, kind: 'sled', side, item: x.item, n: x.n, up, box: moved(x.box, p) });
    }
    const c = topPos(g);
    out.push({ key: `top:${side}`, kind: 'top', side, n: 0, up: true, box: around([c[0], c[1] - 0.1, c[2]], [1.9, 0.12, 0.95]) });
    for (const x of topLoad(g, l.top)) out.push({ key: `top:${side}:${x.item}`, kind: 'top', side, item: x.item, n: x.n, up: true, box: x.box });
  }
  return out;
}
/** Teile des Aufzugs, mit denen man nichts tun kann. Beim Zielen sagen sie, was sie sind. */
export interface LiftPart { side: Side; text: string; box: Box }
export function liftParts(h: House, st: State): LiftPart[] {
  const out: LiftPart[] = [];
  for (const side of h.sides) {
    const g = liftGeo(h, st, side), l = st.site.lifts[side]; if (!g || !liftShown(st, side)) continue;
    const [x, y, z] = g.foot, gy = y - 0.3, fz = z - g.s * TRACK;
    out.push({ side, text: 'Motor mit Seilwinde, zieht den Schlitten hoch', box: around(l.built ? [x - 0.66, gy, fz + g.s * 0.1] : [x - 1.9, gy, z], [0.5, 0.4, 0.4]) });
    if (l.built > 1) out.push({ side, text: 'Leiterbahn, daran fährt der Schlitten hoch', box: { min: [x - 0.32, gy, Math.min(fz, g.head[2] - g.s * TRACK) - 0.05], max: [x + 0.32, l.built > 2 ? g.head[1] : (gy + g.head[1]) / 2, Math.max(fz, g.head[2] - g.s * TRACK) + 0.05] } });
    if (l.built < LIFT_READY - 1) out.push({ side, text: 'Schlitten, darauf legst du später die Waren', box: moved(SLED_BOX, sledRest(h, g)) });
  }
  return out;
}
/** Entfernung entlang des Blickstrahls bis zum Quader, sonst null */
export function rayBox(o: V3, d: V3, b: Box): number | null {
  let lo = 0, hi = Infinity;
  for (const k of [0, 1, 2]) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < b.min[k] || o[k] > b.max[k]) return null; continue; }
    const p = (b.min[k] - o[k]) / d[k], q = (b.max[k] - o[k]) / d[k];
    lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q));
  }
  return hi >= lo ? lo : null;
}
export function pickSpot<T extends { box: Box }>(l: T[], o: V3, d: V3, reach: number): T | null {
  let best: T | null = null, bt = reach;
  for (const s of l) { const t = rayBox(o, d, s.box); if (t !== null && t < bt) { bt = t; best = s; } }
  return best;
}
export const nameOf = (i: Item): string => ITEMS[i].name;
