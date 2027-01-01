import { colAt, hasTile, obstacleAt, rafters, roofOf } from './geometry';
import { direct } from './cables';
import { MODULE_GAP, MODULE_H, MODULE_W } from './houses';
import { anchorCount, scaffoldOf } from './scaffold';
import type { House, Item, Plan, Side, SidePlan } from './types';

export const RAIL_IN_ROW = 0.06;
export const RAIL_OVER = 0.08;
export const STOCK = 3.3;

export interface Cell { r: number; c: number; u0: number; u1: number; v0: number; v1: number }
export interface Line { id: string; side: Side; r: number; k: 0 | 1; row: number; v: number; c0: number; c1: number; u0: number; u1: number }

export const cellOf = (sp: SidePlan, r: number, c: number): Cell => {
  const u0 = sp.u0 + c * (MODULE_W + MODULE_GAP), v0 = sp.v0 + r * (MODULE_H + MODULE_GAP);
  return { r, c, u0, u1: u0 + MODULE_W, v0, v1: v0 + MODULE_H };
};
export function cells(sp: SidePlan): Cell[] {
  const out: Cell[] = [];
  for (let r = 0; r < sp.rows; r++) for (let c = 0; c < sp.cols; c++) if (!sp.off.includes(`${r}.${c}`)) out.push(cellOf(sp, r, c));
  return out;
}
export const moduleCount = (p: Plan): number => Object.values(p.sides).reduce((n, s) => n + cells(s).length, 0);

/** Reihenfolge der Module im String: Schlangenlinie von unten nach oben */
export function stringOrder(sp: SidePlan): Cell[] {
  const all = cells(sp);
  return all.sort((a, b) => a.r - b.r || (a.r % 2 === 0 ? a.c - b.c : b.c - a.c));
}

/** Zusammenhängende Schienenstränge. Eine Lücke im Modulfeld trennt den Strang. */
export function lines(h: House, side: Side, sp: SidePlan): Line[] {
  const f = roofOf(h), out: Line[] = [];
  for (let r = 0; r < sp.rows; r++) {
    let c = 0;
    while (c < sp.cols) {
      if (sp.off.includes(`${r}.${c}`)) { c++; continue; }
      let e = c;
      while (e + 1 < sp.cols && !sp.off.includes(`${r}.${e + 1}`)) e++;
      for (const k of [0, 1] as const) {
        const row = sp.rails[r * 2 + k];
        out.push({ id: `${side}:${r}.${k}.${c}`, side, r, k, row, v: row * f.cl + RAIL_IN_ROW, c0: c, c1: e, u0: cellOf(sp, r, c).u0 - RAIL_OVER, u1: cellOf(sp, r, e).u1 + RAIL_OVER });
      }
      c = e + 1;
    }
  }
  return out;
}

/** Ziegelreihen, auf denen die beiden Schienen einer Modulreihe standardmäßig liegen */
export function defaultRails(h: House, rows: number, v0: number): number[] {
  const f = roofOf(h), out: number[] = [];
  for (let r = 0; r < rows; r++) {
    const b = v0 + r * (MODULE_H + MODULE_GAP);
    out.push(Math.round((b + 0.36 - RAIL_IN_ROW) / f.cl), Math.round((b + MODULE_H - 0.36 - RAIL_IN_ROW) / f.cl));
  }
  return out;
}
export const railFits = (h: House, sp: SidePlan, idx: number, row: number): boolean => {
  const f = roofOf(h), r = Math.floor(idx / 2), b = sp.v0 + r * (MODULE_H + MODULE_GAP), v = row * f.cl + RAIL_IN_ROW;
  return idx % 2 === 0 ? v >= b + 0.12 && v <= b + 0.62 : v <= b + MODULE_H - 0.12 && v >= b + MODULE_H - 0.62;
};

/** Neben Kamin und Gaube fehlen Pfannen, dort lässt sich kein Haken setzen */
export const hookFits = (h: House, l: Line, u: number): boolean => u >= l.u0 + 0.04 && u <= l.u1 - 0.04 && hasTile(h, l.side, colAt(h, u), l.row);
export interface PlannedHook { line: Line; ri: number; u: number; row: number }
export function plannedHooks(h: House, side: Side, sp: SidePlan, real = false): PlannedHook[] {
  const rs = rafters(h, side, real), out: PlannedHook[] = [];
  for (const l of lines(h, side, sp)) rs.forEach((u, ri) => {
    if (!hookFits(h, l, u)) return;
    if (!sp.noHook.includes(`${l.r * 2 + l.k}:${ri}`)) out.push({ line: l, ri, u, row: l.row });
  });
  return out;
}

export const emptySide = (h: House): SidePlan => ({
  rows: 1, cols: 1, u0: -0.57, v0: 0.4, off: [], rails: defaultRails(h, 1, 0.4), noHook: [],
  scaffold: { bays: 1, bayLen: 2.57, start: -1.285, levels: 1, gap: 0.2 },
});
export function emptyPlan(h: House): Plan {
  return { sides: { [h.sides[0]]: emptySide(h) }, done: false };
}

/** Punkte, die das Planen verhindern. Schlechte, aber baubare Pläne sind erlaubt. */
export function planErrors(h: House, plan: Plan, free = false): string[] {
  const f = roofOf(h), out: string[] = [];
  const n = moduleCount(plan);
  if (!free && n < h.target) out.push(`Es fehlen ${h.target - n} Module bis zur Zielleistung.`);
  for (const side of h.sides) {
    const sp = plan.sides[side];
    if (!sp) continue;
    const cs = cells(sp);
    if (!cs.length) { out.push(`${h.sideNames[side]}: Kein Modul geplant.`); continue; }
    if (cs.some((c) => c.u0 < -f.half + 0.15 || c.u1 > f.half - 0.15 || c.v0 < 0.15 || c.v1 > f.slope - 0.15)) out.push(`${h.sideNames[side]}: Module ragen über die Dachfläche (15 cm Rand nötig).`);
    if (cs.some((c) => obstacleAt(h, side, c.u0, c.u1, c.v0, c.v1, 0.05))) out.push(`${h.sideNames[side]}: Ein Modul liegt auf Kamin oder Gaube.`);
    if (sp.rails.some((row, i) => !railFits(h, sp, i, row))) out.push(`${h.sideNames[side]}: Eine Schiene liegt außerhalb des Klemmbereichs der Module.`);
    if (lines(h, side, sp).some((l) => plannedHooks(h, side, sp).filter((x) => x.line.id === l.id).length < 2)) out.push(`${h.sideNames[side]}: Jeder Schienenstrang braucht mindestens zwei Haken.`);
  }
  if (!Object.keys(plan.sides).length) out.push('Noch keine Dachseite geplant.');
  return out;
}

/** Materialliste aus dem Plan */
export function billOfMaterials(h: House, plan: Plan): [Item, number][] {
  const m = new Map<Item, number>();
  const a = (i: Item, n: number) => m.set(i, (m.get(i) ?? 0) + n);
  for (const side of h.sides) {
    const sp = plan.sides[side];
    if (!sp) continue;
    const { bays: b, levels: l } = sp.scaffold;
    a('pad', 2 * (b + 1)); a('spindle', 2 * (b + 1)); a('frame', (b + 1) * l); a('post', b + 1);
    a('bolt', (b + 1) * (2 * (l - 1) + 1)); a('ledger', b); a('diag', l * Math.ceil(b / 5));
    a('deck', (b - 1) * 2 * l); a('hatch', l); a('guard', (b + 2) * 2 * l); a('toe', (b + 2) * l);
    const anchors = anchorCount(h, scaffoldOf(h, side, sp)) * l;
    a('ring', anchors); a('holder', anchors); a('net', b);
    const hk = plannedHooks(h, side, sp).length, ls = lines(h, side, sp);
    a('hook', hk); a('screw', hk * 2);
    for (const x of ls) { const n = Math.ceil((x.u1 - x.u0) / STOCK); a('rail', n); a('joiner', n - 1); a('endc', 2); a('midc', x.c1 - x.c0); a('pa', 1); }
    a('tbolt', hk); a('module', cells(sp).length); a('vent', 1); a('dc', 2); a('label', 2);
    const o = stringOrder(sp); a('cable', o.slice(1).filter((c, i) => !direct(o[i], c)).length);
  }
  a('bracket', 1); a('inverter', 1);
  return [...m].filter(([, n]) => n > 0);
}

/** Ein guter Plan, für den Übungsmodus und die Tests */
export function goodPlan(h: House): Plan {
  const f = roofOf(h), plan: Plan = { sides: {}, done: true };
  h.sides.forEach((side, i) => {
    let need = Math.ceil(h.target / h.sides.length);
    if (i === h.sides.length - 1) need = h.target - need * (h.sides.length - 1);
    const pw = MODULE_W + MODULE_GAP, ph = MODULE_H + MODULE_GAP;
    const maxC = Math.floor((2 * f.half - 0.32) / pw), maxR = Math.floor((f.slope - 0.4) / ph);
    let best: SidePlan | null = null;
    for (let cols = 1; cols <= maxC; cols++) for (let rows = 1; rows <= maxR; rows++) {
      const sp: SidePlan = { rows, cols, u0: -(cols * pw - MODULE_GAP) / 2, v0: 0.25, off: [], rails: defaultRails(h, rows, 0.25), noHook: [], scaffold: { bays: 1, bayLen: 2.57, start: 0, levels: 1, gap: 0.2 } };
      for (const c of cells(sp)) if (obstacleAt(h, side, c.u0, c.u1, c.v0, c.v1, 0.06)) sp.off.push(`${c.r}.${c.c}`);
      let n = rows * cols - sp.off.length;
      if (n < need) continue;
      for (let c = cols - 1; c >= 0 && n > need; c--) { const k = `${rows - 1}.${c}`; if (!sp.off.includes(k)) { sp.off.push(k); n--; } }
      if (n !== need) continue;
      const short = lines(h, side, sp).some((l) => plannedHooks(h, side, sp).filter((x) => x.line.id === l.id).length < 2);
      if (short) continue;
      const score = (s: SidePlan) => lines(h, side, s).length * 10 + s.rows;
      if (!best || score(sp) < score(best)) best = sp;
    }
    if (!best) throw new Error(`Kein Plan für ${h.id} ${side}`);
    const len = 2.57, bays = Math.ceil((2 * f.half) / len);
    best.scaffold = { bays, bayLen: len, start: -(bays * len) / 2, levels: h.wallH > 4 ? 2 : 1, gap: 0.2 };
    plan.sides[side] = best;
  });
  return plan;
}
