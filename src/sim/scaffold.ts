import { groundY, roofOf, sgn, toWorld } from './geometry';
import type { House, Plan, ScaffoldPlan, Side, SidePlan, V3 } from './types';

export const FRAME_H = 2;
export const FRAME_W = 0.73;
export const PAD_H = 0.04;
/** Handelsübliche Feldlängen. Die kurzen dienen als Ausgleichsfeld am Ende. */
export const BAY_LENGTHS = [0.73, 1.09, 1.57, 2.07, 2.57, 3.07];
export const MAX_BAYS = 9;
/** Kürzere Felder sind zu schmal für die Leiter im Durchstieg */
export const HATCH_MIN = 2;
const TOL = 0.05;

export interface Scaffold { side: Side; bays: number; lens: number[]; levels: number; x: number[]; inner: number; outer: number; mid: number; base: number }
export function scaffoldOf(h: House, side: Side, sp: SidePlan): Scaffold {
  const s = sp.scaffold, lens = s.lens ?? Array.from({ length: s.bays }, () => s.bayLen), x = [s.start];
  for (const l of lens) x.push(x[x.length - 1] + l);
  const inner = h.D / 2 + s.gap, outer = inner + FRAME_W;
  return { side, bays: s.bays, lens, levels: s.levels, x, inner, outer, mid: (inner + outer) / 2, base: s.base ?? Math.max(...x.map((v) => groundY(h, v))) + PAD_H + 0.18 };
}
/** Feld an der Stelle x, -1 neben dem Gerüst */
export const bayAt = (sc: Scaffold, x: number): number => { for (let b = 0; b < sc.bays; b++) if (x >= sc.x[b] && x < sc.x[b + 1]) return b; return -1; };

/** Achsen, die sich an der Wand verankern lassen. Steht außen neben der Wand mehr als eine Achse, trägt die innere den Anker. */
export function anchorAxes(h: House, sc: Scaffold): number[] {
  const lim = h.L / 2 - 0.1;
  return sc.x.flatMap((x, i) => ((x < -lim && sc.x[i + 1] < -lim) || (x > lim && sc.x[i - 1] > lim) ? [] : [i]));
}
export const anchorCount = (h: House, sc: Scaffold): number => { const n = anchorAxes(h, sc).length; return Math.ceil(n / 2) + (n % 2 === 0 ? 1 : 0); };

/** Mangel, der schon im Bauplan steckt: Kein Teil am Gerüst kann ihn beheben, nur ein anderer Plan. */
export interface Fault { id: string; text: string; p: V3; end?: 0 | 1; add?: number }
/** Gerüstende aus Sicht von jemandem, der vor dem Haus steht */
export const endName = (side: Side, end: 0 | 1): string => ((end === 0) === (side === 'S') ? 'links' : 'rechts');
export function scaffoldFaults(h: House, side: Side, sp: SidePlan): Fault[] {
  const sc = scaffoldOf(h, side, sp), f = roofOf(h), out: Fault[] = [], top = sc.base + sc.levels * FRAME_H, s = sgn(side), de = (n: number) => n.toFixed(2).replace('.', ',');
  for (const end of [0, 1] as const) {
    const miss = end ? f.half - sc.x[sc.bays] : sc.x[0] + f.half;
    if (miss > TOL) out.push({ id: `span${end}`, end, add: BAY_LENGTHS.find((l) => l >= miss - TOL) ?? BAY_LENGTHS[BAY_LENGTHS.length - 1], text: `Das Gerüst ist zu kurz: ${endName(side, end)} fehlen ${Math.ceil(miss * 100 - 1e-6)} cm bis zum Dachende`, p: toWorld(h, side, end ? f.half : -f.half, 0, 0.1) });
  }
  if (f.eaveY - top > 1.5) out.push({ id: 'low', text: `Der oberste Belag liegt ${de(f.eaveY - top)} m unter der Traufe, erlaubt sind 1,50 m`, p: [sc.x[0], top, s * sc.outer] });
  if (top > f.eaveY + 0.05) out.push({ id: 'high', text: `Der oberste Belag liegt ${de(top - f.eaveY)} m über der Traufe`, p: [sc.x[0], top, s * sc.outer] });
  if (sc.inner - h.D / 2 > 0.3 + 1e-6) out.push({ id: 'gap', text: `Abstand zur Wand ${Math.round((sc.inner - h.D / 2) * 100)} cm, erlaubt sind 30 cm`, p: [sc.x[0], sc.base + FRAME_H, s * sc.inner] });
  return out;
}
/** Macht aus einem angebauten Gerüst wieder einen einfachen Plan mit gleich langen Feldern */
export function plainScaffold(s: ScaffoldPlan): void {
  if (s.lens) {
    const len = s.lens.reduce((a, b) => a + b, 0), mid = s.start + len / 2;
    s.bays = Math.min(MAX_BAYS, Math.ceil(len / s.bayLen - 1e-6)); s.start = mid - (s.bays * s.bayLen) / 2;
  }
  delete s.lens; delete s.base;
}
export const planFaults = (h: House, plan: Plan): (Fault & { side: Side })[] => h.sides.flatMap((side) => (plan.sides[side] ? scaffoldFaults(h, side, plan.sides[side]!).map((f) => ({ ...f, side })) : []));
