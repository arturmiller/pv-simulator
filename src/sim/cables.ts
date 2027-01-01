import { fromWorld, roofOf, roofQ, toWorld } from './geometry';
import { cells, lines, stringOrder, type Cell, type Line } from './plan';
import { cableEnd, eDist, N_MODULE, parts, portPos } from './slots';
import type { House, Item, Part, Side, Slot, State, V3 } from './types';

export type Pol = '+' | '-';
/** Anschlusskabel eines Moduls. Das Pluskabel zeigt im Strang zum nächsten Modul, das Minuskabel zum vorigen. */
export interface Lead {
  key: string; side: Side; i: number; pol: Pol;
  /** Lage des Steckers auf dem Modul und Richtung zur Modulkante */
  u: number; v: number; du: number; dv: number; eu: number; ev: number;
  p: V3;
}
/** Stecker liegt so weit innerhalb der Modulkante */
const IN = 0.1;
export const MID = 0.9;

/** Liegt b direkt neben oder über a? Dann reichen die Kabel der Module. */
export const direct = (a: Cell, b: Cell): boolean => (a.r === b.r ? Math.abs(a.c - b.c) === 1 : Math.abs(a.r - b.r) === 1 && a.c === b.c);
const fwd = (c: Cell): number => (c.r % 2 === 0 ? 1 : -1);
const laid = (st: State, side: Side, c: Cell): boolean => `module:${side}:${c.r}.${c.c}` in st.parts;

/** Die Verbindung zwischen Modul i und i + 1 des Strangs: zusammengesteckt oder mit Verlängerung */
export const jointPart = (st: State, side: Side, i: number): Part | undefined => st.parts[`plug:${side}:${i}`] ?? st.parts[`cable:${side}:${i}`];
export const joints = (st: State, side?: Side): Part[] => [...parts(st, 'plug', side), ...parts(st, 'cable', side)];

export function leadAt(h: House, side: Side, o: Cell[], i: number, pol: Pol): Lead {
  const c = o[i], n = pol === '+' ? o[i + 1] : o[i - 1];
  let du = 0, dv = 0;
  if (n && direct(c, n)) { du = Math.sign(n.c - c.c); dv = Math.sign(n.r - c.r); } else du = pol === '+' ? fwd(c) : -fwd(c);
  const um = (c.u0 + c.u1) / 2, eu = du ? (du > 0 ? c.u1 : c.u0) : um, ev = dv ? (dv > 0 ? c.v1 : c.v0) : c.v0 + MID;
  const u = eu - du * IN, v = ev - dv * IN;
  return { key: `lead:${side}:${i}:${pol}`, side, i, pol, u, v, du, dv, eu, ev, p: toWorld(h, side, u, v, N_MODULE + 0.03) };
}
/** Kabel der verlegten Module, die noch nirgends stecken */
export function openLeads(h: House, st: State): Lead[] {
  const out: Lead[] = [];
  for (const side of h.sides) {
    const sp = st.plan.sides[side]; if (!sp) continue;
    const o = stringOrder(sp);
    o.forEach((c, i) => {
      if (!laid(st, side, c)) return;
      if (!(i === 0 ? st.parts[`dc:${side}:-`] : jointPart(st, side, i - 1))) out.push(leadAt(h, side, o, i, '-'));
      if (!(i === o.length - 1 ? st.parts[`dc:${side}:+`] : jointPart(st, side, i))) out.push(leadAt(h, side, o, i, '+'));
    });
  }
  return out;
}

const order = (st: State, side: Side): Cell[] => stringOrder(st.plan.sides[side]!);
const partner = (l: Lead): string => `lead:${l.side}:${l.pol === '+' ? l.i + 1 : l.i - 1}:${l.pol === '+' ? '-' : '+'}`;
/** Gehört dieses Kabel an den Wechselrichter? */
export const isEnd = (st: State, l: Lead): boolean => (l.pol === '+' ? l.i === order(st, l.side).length - 1 : l.i === 0);
/** Warum sich dieses Kabel mit dem gewählten Werkzeug gerade nicht anschließen lässt */
export function leadErr(st: State, l: Lead, tool: Item): string | undefined {
  const o = order(st, l.side), n = o[l.pol === '+' ? l.i + 1 : l.i - 1];
  if (!n) return tool !== 'dc' ? 'Dieses Kabel ist das Ende des Strangs. Es kommt mit dem Strangkabel an den Wechselrichter.' : !st.parts[`vent:${l.side}`] ? 'Erst die Durchgangspfanne einsetzen, dort führt das Strangkabel ins Haus.' : undefined;
  if (tool === 'dc') return 'Das Strangkabel gehört an das erste und das letzte Modul des Strangs.';
  if (!laid(st, l.side, n)) return 'Das nächste Modul fehlt noch.';
  const d = direct(o[l.i], n);
  return d && tool === 'cable' ? 'Diese Module liegen nebeneinander. Ihre Kabel steckt man direkt zusammen.' : !d && tool === 'plug' ? 'Das nächste Modul liegt nicht direkt daneben. Dafür brauchst du ein Verlängerungskabel.' : undefined;
}
/** Zwei Modulkabel zusammenstecken: der fertige Einrastpunkt oder der Grund, warum es nicht geht */
export function join(h: House, st: State, a: Lead, b: Lead, tool: Item): Slot | string {
  const err = leadErr(st, a, tool); if (err) return err;
  if (b.key !== partner(a)) return a.side === b.side && a.i === b.i ? 'Beide Kabel gehören zum selben Modul.' : a.pol === b.pol ? 'Zwei gleiche Pole passen nicht zusammen. Plus gehört an Minus.' : 'Diese Kabel gehören nicht zusammen. Nimm das Nachbarmodul.';
  return jointSlots(h, st, a.side, tool as 'plug' | 'cable').find((s) => s.h === Math.min(a.i, b.i)) ?? 'Hier steckt schon ein Kabel.';
}
export function jointSlots(h: House, st: State, side: Side, item: 'plug' | 'cable'): Slot[] {
  const o = order(st, side), out: Slot[] = [], q = roofQ(h, side);
  for (let i = 0; i + 1 < o.length; i++) {
    const near = direct(o[i], o[i + 1]);
    if (near !== (item === 'plug') || jointPart(st, side, i)) continue;
    const a = leadAt(h, side, o, i, '+'), p = near ? toWorld(h, side, a.eu + a.du * 0.01, a.ev + a.dv * 0.01, N_MODULE + 0.01) : a.p;
    out.push({ key: `${item}:${side}:${i}`, item, p, q, a: p, b: p, r: near ? 0.3 : 0.2, side, h: i, err: laid(st, side, o[i]) && laid(st, side, o[i + 1]) ? undefined : 'Hier fehlt noch ein Modul.' });
  }
  return out;
}
export function dcSlots(h: House, st: State, side: Side): Slot[] {
  const o = order(st, side), q = roofQ(h, side);
  return (['-', '+'] as Pol[]).filter((pol) => !st.parts[`dc:${side}:${pol}`]).map((pol) => {
    const i = pol === '+' ? o.length - 1 : 0, l = leadAt(h, side, o, i, pol);
    return { key: `dc:${side}:${pol}`, item: 'dc', p: l.p, q, a: l.p, b: l.p, r: 0.2, side, err: !laid(st, side, o[i]) ? 'Hier fehlt noch ein Modul.' : leadErr(st, l, 'dc') };
  });
}

// --- Kabelwege ---
type UV = [number, number];
/** Rechtwinkliger Weg auf dem Dach, der Kamin und Gaube ausweicht */
export function route(h: House, side: Side, a: UV, b: UV): UV[] {
  const ob = h.obstacles.filter((o) => o.side === side), f = roofOf(h), m = 0.08;
  const free = (p: UV, q: UV) => !ob.some((o) => Math.max(p[0], q[0]) > o.u0 - m && Math.min(p[0], q[0]) < o.u1 + m && Math.max(p[1], q[1]) > o.v0 - m && Math.min(p[1], q[1]) < o.v1 + m);
  const way = (v: number): UV[] => [a, [a[0], v], [b[0], v], b];
  const vs = [a[1], b[1], ...ob.flatMap((o) => [o.v0 - 0.15, o.v1 + 0.15])].filter((v) => v > 0.05 && v < f.slope - 0.05);
  const len = (w: UV[]) => w.slice(1).reduce((s, p, i) => s + Math.abs(p[0] - w[i][0]) + Math.abs(p[1] - w[i][1]), 0);
  const ok = vs.map(way).filter((w) => w.slice(1).every((p, i) => free(w[i], p))).sort((x, y) => len(x) - len(y))[0] ?? way(a[1]);
  return ok.filter((p, i) => !i || Math.hypot(p[0] - ok[i - 1][0], p[1] - ok[i - 1][1]) > 0.01);
}
/** Höhe, in der Kabel unter den Modulen und über den Pfannen liegen */
const N_LOW = 0.128;
const exit = (l: Lead): UV => [l.eu + l.du * 0.05, l.ev + l.dv * 0.05];
/** Vom Modulkabel über die Kante aufs Dach und weiter zum Ziel */
export function extensionPath(h: House, a: Lead, b: Lead): V3[] {
  const w = (p: UV, n: number) => toWorld(h, a.side, p[0], p[1], n);
  return [w(exit(a), N_MODULE), ...route(h, a.side, exit(a), exit(b)).map((p) => w(p, N_LOW)), w(exit(b), N_MODULE)];
}
export function endLead(h: House, st: State, side: Side, pol: Pol): Lead { const o = order(st, side); return leadAt(h, side, o, pol === '+' ? o.length - 1 : 0, pol); }
/** Strangkabel auf dem Dach: vom Modul bis in die Durchgangspfanne */
export function dcRoofPath(h: House, st: State, side: Side, pol: Pol): V3[] {
  const l = endLead(h, st, side, pol), vent = st.parts[`vent:${side}`]; if (!vent) return [];
  const t = fromWorld(h, side, vent.p), x = t.u + (pol === '+' ? 0.02 : -0.02), w = (p: UV, n: number) => toWorld(h, side, p[0], p[1], n);
  return [w(exit(l), N_MODULE), ...route(h, side, exit(l), [x, t.v + 0.06]).map((p) => w(p, N_LOW)), w([x, t.v + 0.11], 0.2), w([x, t.v + 0.172], 0.205)];
}
/** Wo die Strangkabel aus der Wand kommen, oberhalb des Wechselrichters */
export function wallExit(h: House, st: State, side: Side): { top: V3; out: V3 } {
  const e = eDist(h, st).inv, f = roofOf(h), z = side === 'S' ? 0.72 : 0.32, x = e[0] + 0.02;
  return { top: [x, f.ridgeY - Math.abs(z) * f.tan - 0.4, z], out: [x, e[1] + 0.32, z] };
}
/** Strangkabel an der Wand: hinter dem Wechselrichter herunter und zum losen Ende oder in die Buchse */
export function dcWallPath(h: House, st: State, side: Side, pol: Pol): V3[] {
  const e = eDist(h, st).inv, { out } = wallExit(h, st, side), port = st.el.dc[`${side}${pol}`], t = port ? portPos(h, st, port) : cableEnd(h, st, side, pol), w = e[0] + 0.012, low = t[1] - (port ? 0.16 : 0.3);
  return [[w, out[1], out[2]], [w, e[1], t[2] + 0.03], [w, low + 0.03, t[2] + 0.03], [(w + t[0]) / 2, low, t[2] + 0.015], [t[0], low + 0.03, t[2]], t];
}

// --- Reihenfolge der Modulmontage ---
export const clampTight = (p?: Part): boolean => (p?.nm ?? 0) >= 12;
interface Row { side: Side; r: number; c0: number; c1: number; ls: Line[] }
/** Zusammenhängende Modulreihen in Strangreihenfolge */
export function rows(h: House, st: State): Row[] {
  const out: Row[] = [];
  for (const side of h.sides) {
    const sp = st.plan.sides[side]; if (!sp) continue;
    const ls = lines(h, side, sp);
    for (const c of stringOrder(sp)) {
      if (out.some((x) => x.side === side && x.r === c.r && x.c0 <= c.c && x.c1 >= c.c)) continue;
      const l = ls.filter((x) => x.r === c.r && x.c0 <= c.c && x.c1 >= c.c);
      out.push({ side, r: c.r, c0: l[0].c0, c1: l[0].c1, ls: l });
    }
  }
  return out;
}
export interface Step { item: 'module' | 'plug' | 'cable' | 'endc' | 'midc' | 'wrench'; text: string; side: Side; keys: string[] }
/** Was an einer angefangenen Reihe als Nächstes zu tun ist. Ohne Ergebnis ist das nächste Modul dran oder die Reihe fertig. */
function rowStep(h: House, st: State, x: Row, ext = true): Step | null {
  const sp = st.plan.sides[x.side]!, o = stringOrder(sp), on = (c: number) => c >= x.c0 && c <= x.c1 && `module:${x.side}:${x.r}.${c}` in st.parts;
  const S = (item: Step['item'], text: string, keys: string[]): Step => ({ item, text, side: x.side, keys });
  const cs = Array.from({ length: x.c1 - x.c0 + 1 }, (_, i) => x.c0 + i).filter(on); if (!cs.length) return null;
  const at = cells(sp).filter((c) => c.r === x.r && cs.includes(c.c)).map((c) => o.findIndex((y) => y.r === c.r && y.c === c.c));
  const clamp = (item: 'endc' | 'midc', keys: string[], set: string, fix: string): Step | null => {
    const miss = keys.filter((k) => !st.parts[k]); if (miss.length) return S(item, set, miss);
    const loose = keys.filter((k) => !clampTight(st.parts[k])); return loose.length ? S('wrench', fix, loose) : null;
  };
  // Erst die Kabel, solange man noch herankommt
  for (const i of [...new Set(at.flatMap((i) => [i - 1, i]))].sort((a, b) => a - b)) {
    if (i < 0 || i + 1 >= o.length || !laid(st, x.side, o[i]) || !laid(st, x.side, o[i + 1]) || jointPart(st, x.side, i)) continue;
    const near = direct(o[i], o[i + 1]); if (!near && !ext) continue;
    return S(near ? 'plug' : 'cable', near ? 'Verbinde die Kabel der beiden Module: Klick auf das eine Kabel, dann auf das andere.' : 'Diese Module liegen nicht nebeneinander. Verbinde ihre Kabel mit einem Verlängerungskabel: erst das eine anklicken, dann das andere.', [`${near ? 'plug' : 'cable'}:${x.side}:${i}`]);
  }
  for (const c of cs) if (on(c + 1)) { const s = clamp('midc', x.ls.map((l) => `midc:${l.id}:${c}`), 'Setz die Mittelklemmen zwischen die Module.', 'Zieh die Mittelklemmen zwischen den beiden Modulen fest.'); if (s) return s; }
  for (const [c, e] of [[x.c0, 'L'], [x.c1, 'R']] as const) if (on(c)) { const s = clamp('endc', x.ls.map((l) => `endc:${l.id}:${e}`), 'Setz die Endklemmen an den äußeren Rand des Moduls, eine je Schiene.', 'Zieh die Endklemmen fest.'); if (s) return s; }
  for (const c of cs) for (const b of [c - 1, c]) if (b >= x.c0 && b < x.c1 && !(on(b) && on(b + 1))) {
    const miss = x.ls.map((l) => `midc:${l.id}:${b}`).filter((k) => !st.parts[k]);
    if (miss.length) return S('midc', 'Setz die Mittelklemmen an die freie Kante, noch nicht festziehen. Dort kommt das nächste Modul hin.', miss);
  }
  return null;
}
/** Nächster Handgriff beim Montieren: Modul für Modul, Reihe für Reihe */
export function moduleStep(h: House, st: State): Step | null {
  const all = rows(h, st);
  for (const x of all) {
    const s = rowStep(h, st, x); if (s) return s;
    const open: string[] = [], n = x.c1 - x.c0 + 1; let first = true;
    for (let c = x.c0; c <= x.c1; c++) { const k = `module:${x.side}:${x.r}.${c}`; if (k in st.parts) first = false; else open.push(k); }
    if (!open.length) continue;
    const ok = open.filter((k) => !moduleErr(h, st, x.side, x.r, +k.split('.')[1], all)), start = x.r % 2 === 0 ? ok[0] : ok[ok.length - 1];
    return { item: 'module', side: x.side, keys: first ? [start] : ok, text: first ? (n > 1 ? 'Leg das erste Modul am Rand der Reihe auf die Schienen.' : 'Leg das Modul auf die Schienen.') : 'Leg das nächste Modul daneben, bis an die Mittelklemmen heran.' };
  }
  return null;
}
/** Warum hier noch kein Modul liegen darf */
export function moduleErr(h: House, st: State, side: Side, r: number, c: number, all = rows(h, st)): string | undefined {
  const x = all.find((y) => y.side === side && y.r === r && y.c0 <= c && y.c1 >= c); if (!x) return undefined;
  const on = (k: number) => k >= x.c0 && k <= x.c1 && `module:${side}:${r}.${k}` in st.parts;
  let any = false; for (let k = x.c0; k <= x.c1; k++) any ||= on(k);
  if (!any) return c === x.c0 || c === x.c1 ? undefined : 'Fang am Rand der Reihe an.';
  if (!on(c - 1) && !on(c + 1)) return 'Leg die Module der Reihe nach, immer direkt neben das letzte.';
  // Das Verlängerungskabel darf warten, es liegt außen am Modul
  const s = rowStep(h, st, x, false);
  return s ? `Erst fertig machen: ${s.text}` : undefined;
}
/** Eine Mittelklemme hält erst, wenn beide Module liegen. Und die Kabel kommen vorher. */
export function torqueErr(st: State, p: Part): string | undefined {
  if (p.item !== 'midc') return undefined;
  const k = p.key.split(':'), side = k[1] as Side, r = +k[2].split('.')[0], c = +k[3], sp = st.plan.sides[side]; if (!sp) return undefined;
  const o = stringOrder(sp), i = o.findIndex((x) => x.r === r && x.c === c), j = o.findIndex((x) => x.r === r && x.c === c + 1);
  if (i < 0 || j < 0 || !laid(st, side, o[i]) || !laid(st, side, o[j])) return 'Noch nicht festziehen: Hier kommt erst das nächste Modul hin.';
  return jointPart(st, side, Math.min(i, j)) ? undefined : 'Erst die Kabel der beiden Module verbinden, dann festziehen.';
}
