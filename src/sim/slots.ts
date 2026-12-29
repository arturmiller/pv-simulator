import { add, armLocal, colAt, colCenter, endQ, fromWorld, gableQ, groundY, hasTile, rafters, rayToSegment, roofOf, roofQ, sgn, sideQ, tileKey, toWorld } from './geometry';
import { cells, lines, stringOrder, STOCK, type Line } from './plan';
import type { House, Item, Part, Side, SidePlan, Slot, State, V3 } from './types';

export const FRAME_H = 2;
export const FRAME_W = 0.73;
export const PAD_H = 0.04;
export const N_RAIL = 0.16;
export const N_MODULE = 0.2;
export const REACH = 3.3;

export const parts = (st: State, item: Item, side?: Side): Part[] =>
  Object.values(st.parts).filter((p) => p.item === item && (!side || p.side === side));

export interface Scaffold { side: Side; bays: number; len: number; levels: number; x: number[]; inner: number; outer: number; mid: number; base: number }
export function scaffoldOf(h: House, side: Side, sp: SidePlan): Scaffold {
  const s = sp.scaffold, x: number[] = [];
  for (let i = 0; i <= s.bays; i++) x.push(s.start + i * s.bayLen);
  const inner = h.D / 2 + s.gap, outer = inner + FRAME_W;
  return { side, bays: s.bays, len: s.bayLen, levels: s.levels, x, inner, outer, mid: (inner + outer) / 2, base: Math.max(...x.map((v) => groundY(h, v))) + PAD_H + 0.18 };
}
export const scaffolds = (h: House, st: State): Scaffold[] => h.sides.flatMap((s) => (st.plan.sides[s] ? [scaffoldOf(h, s, st.plan.sides[s]!)] : []));

const has = (st: State, k: string) => k in st.parts;

function scaffoldSlots(h: House, st: State, item: Item): Slot[] {
  const out: Slot[] = [];
  for (const sc of scaffolds(h, st)) {
    const { side, x, base, levels: m, bays } = sc, s = sgn(side), q = sideQ(side), eq = endQ(side);
    const z = (d: number) => s * d;
    const put = (key: string, p: V3, a: V3, b: V3, r: number, err?: string | false, extra: Partial<Slot> = {}) => {
      if (!has(st, key)) out.push({ key, item, p, q, a, b, r, side, err: err || undefined, ...extra });
    };
    const point = (key: string, p: V3, r: number, err?: string | false, extra: Partial<Slot> = {}) => put(key, p, p, p, r, err, extra);
    /** Trägt an Achse i auf Höhe l etwas Geländer? */
    const upright = (i: number, l: number) => (l >= m ? has(st, `post:${side}:${i}:${m}`) : has(st, `frame:${side}:${i}:${l}`));
    switch (item) {
      case 'pad': case 'spindle':
        x.forEach((xi, i) => [sc.inner, sc.outer].forEach((d, o) => {
          const g = groundY(h, xi), onPad = has(st, `pad:${side}:${i}:${o}`);
          if (item === 'pad') point(`pad:${side}:${i}:${o}`, [xi, g, z(d)], 0.35, has(st, `spindle:${side}:${i}:${o}`) && 'Hier steht schon eine Spindel.');
          else point(`spindle:${side}:${i}:${o}`, [xi, g + (onPad ? PAD_H : 0), z(d)], 0.35);
        }));
        break;
      case 'frame':
        x.forEach((xi, i) => {
          for (let l = 0; l < m; l++) {
            const y = base + l * FRAME_H;
            const err = l === 0 ? !(has(st, `spindle:${side}:${i}:0`) && has(st, `spindle:${side}:${i}:1`)) && 'Hier fehlen noch Fußspindeln.' : !has(st, `frame:${side}:${i}:${l - 1}`) && 'Darunter fehlt ein Rahmen.';
            put(`frame:${side}:${i}:${l}`, [xi, y, z(sc.mid)], [xi, y + 0.3, z(sc.mid)], [xi, y + 1.8, z(sc.mid)], 0.6, err);
          }
        });
        break;
      case 'post':
        x.forEach((xi, i) => { const y = base + m * FRAME_H; put(`post:${side}:${i}:${m}`, [xi, y, z(sc.outer)], [xi, y, z(sc.outer)], [xi, y + 1.6, z(sc.outer)], 0.4, !has(st, `frame:${side}:${i}:${m - 1}`) && 'Darunter fehlt ein Rahmen.'); });
        break;
      case 'bolt':
        x.forEach((xi, i) => {
          for (let l = 1; l <= m; l++) for (const o of l === m ? [1] : [0, 1])
            if (upright(i, l)) point(`bolt:${side}:${i}:${l}:${o}`, [xi, base + l * FRAME_H + 0.03, z(o ? sc.outer : sc.inner)], 0.25);
        });
        break;
      case 'ledger':
        for (let b = 0; b < bays; b++) { const y = base + 0.2; put(`ledger:${side}:${b}`, [(x[b] + x[b + 1]) / 2, y, z(sc.outer)], [x[b], y, z(sc.outer)], [x[b + 1], y, z(sc.outer)], 0.35, !(has(st, `frame:${side}:${b}:0`) && has(st, `frame:${side}:${b + 1}:0`)) && 'Der Riegel braucht links und rechts einen Rahmen.', { len: sc.len }); }
        break;
      case 'diag':
        for (let b = 0; b < bays; b++) for (let l = 0; l < m; l++) { const y = base + l * FRAME_H; put(`diag:${side}:${b}:${l}`, [(x[b] + x[b + 1]) / 2, y + 1, z(sc.outer + 0.04)], [x[b], y + 0.2, z(sc.outer)], [x[b + 1], y + 1.8, z(sc.outer)], 0.5, !(has(st, `frame:${side}:${b}:${l}`) && has(st, `frame:${side}:${b + 1}:${l}`)) && 'Die Diagonale braucht links und rechts einen Rahmen.', { len: sc.len }); }
        break;
      case 'deck': case 'hatch':
        for (let b = 0; b < bays; b++) for (let l = 1; l <= m; l++) {
          const y = base + l * FRAME_H, xm = (x[b] + x[b + 1]) / 2;
          const err = !(has(st, `frame:${side}:${b}:${l - 1}`) && has(st, `frame:${side}:${b + 1}:${l - 1}`)) && 'Der Belag braucht links und rechts einen Rahmen.';
          if (item === 'deck') {
            if (has(st, `hatch:${side}:${b}:${l}`)) continue;
            for (const j of [0, 1]) { const zz = z(sc.inner + 0.2 + j * 0.33); put(`deck:${side}:${b}:${l}:${j}`, [xm, y, zz], [x[b] + 0.3, y, zz], [x[b + 1] - 0.3, y, zz], 0.3, err, { len: sc.len }); }
          } else if (!has(st, `deck:${side}:${b}:${l}:0`) && !has(st, `deck:${side}:${b}:${l}:1`)) put(`hatch:${side}:${b}:${l}`, [xm, y, z(sc.mid)], [x[b] + 0.3, y, z(sc.mid)], [x[b + 1] - 0.3, y, z(sc.mid)], 0.45, err, { len: sc.len });
        }
        break;
      case 'guard': case 'toe':
        for (let l = 1; l <= m; l++) {
          const y = base + l * FRAME_H;
          for (const hh of item === 'toe' ? [0] : [0, 1]) {
            const yy = item === 'toe' ? y + 0.13 : y + 0.52 + hh * 0.5, suf = item === 'toe' ? '' : `:${hh}`, d = sc.outer + (item === 'toe' ? -0.03 : 0);
            for (let b = 0; b < bays; b++) put(`${item}:${side}:${b}:${l}${suf}`, [(x[b] + x[b + 1]) / 2, yy, z(d)], [x[b] + 0.2, yy, z(d)], [x[b + 1] - 0.2, yy, z(d)], 0.24, !(upright(b, l) && upright(b + 1, l)) && (l >= m ? 'Hier fehlen noch Schutzwandpfosten.' : 'Hier fehlen noch Rahmen.'), { len: sc.len });
            for (const e of [0, 1]) { const xi = x[e ? bays : 0]; put(`${item}:${side}:e${e}:${l}${suf}`, [xi, yy, z(sc.mid)], [xi, yy, z(sc.inner + 0.05)], [xi, yy, z(sc.outer - 0.05)], 0.24, !upright(e ? bays : 0, l) && (l >= m ? 'Hier fehlt noch ein Schutzwandpfosten.' : 'Hier fehlt noch ein Rahmen.'), { len: FRAME_W, q: eq }); }
          }
        }
        break;
      case 'hole': case 'ring': case 'holder':
        x.forEach((xi, i) => {
          if (Math.abs(xi) > h.L / 2 - 0.1) xi = Math.sign(xi) * (h.L / 2 - 0.15);
          for (let l = 1; l <= m; l++) {
            const y = base + l * FRAME_H - 0.3, k = `${side}:${i}:${l}`, w: V3 = [xi, y, z(h.D / 2)];
            const err = !has(st, `frame:${side}:${i}:${l - 1}`) ? 'Hier fehlt noch ein Rahmen.' : item === 'ring' && !has(st, `hole:${k}`) ? 'Erst das Ankerloch bohren.' : item === 'holder' && !has(st, `ring:${k}`) ? 'Erst die Ringschraube setzen.' : undefined;
            put(`${item}:${k}`, item === 'holder' ? [xi, y, z((h.D / 2 + sc.outer) / 2)] : w, w, item === 'holder' ? [xi, y, z(sc.outer)] : w, 0.3, err, { len: sc.outer - h.D / 2 + 0.05 });
          }
        });
        break;
      case 'net':
        for (let b = 0; b < bays; b++) { const y = base + m * FRAME_H + 1; put(`net:${side}:${b}`, [(x[b] + x[b + 1]) / 2, y, z(sc.outer + 0.03)], [x[b] + 0.3, y + 0.4, z(sc.outer)], [x[b + 1] - 0.3, y + 0.4, z(sc.outer)], 0.7, !(has(st, `post:${side}:${b}:${m}`) && has(st, `post:${side}:${b + 1}:${m}`)) && 'Das Netz braucht zwei Schutzwandpfosten.', { len: sc.len }); }
        break;
      case 'sign': {
        const hb = Object.values(st.parts).find((p) => p.item === 'hatch' && p.side === side && p.key.endsWith(':1'));
        const b = hb ? Number(hb.key.split(':')[2]) : 0;
        point(`sign:${side}`, [x[b], base + 1.45, z(sc.outer + 0.05)], 0.6, !hb && 'Es fehlt noch ein Durchstieg mit Leiter.');
        break;
      }
    }
  }
  return out;
}

export const railRange = (p: Part): [number, number] => [p.p[0] - p.len! / 2, p.p[0] + p.len! / 2];
export const planLines = (h: House, st: State): Line[] => h.sides.flatMap((s) => (st.plan.sides[s] ? lines(h, s, st.plan.sides[s]!) : []));
export const railsOf = (st: State, line: string): Part[] => parts(st, 'rail').filter((p) => p.line === line).sort((a, b) => a.p[0] - b.p[0]);
export const hookPos = (p: Part): { side: Side; c: number; r: number } => { const k = p.key.split(':'); return { side: k[1] as Side, c: +k[2], r: +k[3] }; };
export function hooksUnder(st: State, side: Side, row: number, u0: number, u1: number): Part[] {
  return parts(st, 'hook', side).filter((p) => hookPos(p).r === row && p.p[0] > u0 && p.p[0] < u1);
}
export const hookFixed = (st: State, hook: Part): boolean => screwsOf(st, hook).filter((s) => (s.tight ?? 0) >= 1).length > 0;
export const screwsOf = (st: State, hook: Part): Part[] => { const k = hook.key.slice(5); return [0, 1, 2, 3].flatMap((i) => (st.parts[`screw:${k}:${i}`] ? [st.parts[`screw:${k}:${i}`]] : [])); };

/** Schraubenlöcher der Grundplatte: quer und entlang der Schräge */
export const HOLES: [number, number][] = [[-0.02, 0.155], [0.02, 0.155], [-0.02, 0.235], [0.02, 0.235]];
export const railCovered = (h: House, st: State, line: Line, u0: number, u1: number): boolean => {
  void h;
  return railsOf(st, line.id).some((p) => railRange(p)[0] <= u0 + 0.02) && railsOf(st, line.id).reduce((e, p) => Math.max(e, railRange(p)[1]), -99) >= u1 - 0.02;
};

export function eDist(h: House, st: State): { inv: V3; cab: V3; bat: V3 } {
  void st;
  const x = h.L / 2 + 0.01, g = groundY(h, h.L / 2 + 0.5);
  return { inv: [x, g + 1.55, 0.55], cab: [x, g + 1.45, -0.75], bat: [x + 0.2, g + 0.55, 1.55] };
}

function pvSlots(h: House, st: State, item: Item, cut: number): Slot[] {
  const out: Slot[] = [], f = roofOf(h);
  const put = (s: Slot) => { if (!has(st, s.key)) out.push(s); };
  const rp = (side: Side, u: number, v: number, n: number): V3 => toWorld(h, side, u, v, n);
  if (item === 'shim' || item === 'screw' || item === 'tbolt') {
    for (const hk of parts(st, 'hook')) {
      const { side, c, r } = hookPos(hk), k = `${side}:${c}:${r}`, v0 = r * f.cl;
      if (item === 'tbolt') {
        const rail = parts(st, 'rail', side).find((p) => p.h === r && railRange(p)[0] <= hk.p[0] && railRange(p)[1] >= hk.p[0]);
        if (!rail) continue;
        const p = rp(side, hk.p[0] + sgn(side) * (hk.off ?? 0), v0 + 0.085, N_RAIL - 0.005);
        put({ key: `tbolt:${k}`, item, p, q: hk.q, a: p, b: p, r: 0.16, side, line: rail.line });
      } else {
        if (!st.tiles[k]?.out) continue;
        if (item === 'shim') { const p = rp(side, hk.p[0], v0 + 0.19, 0); out.push({ key: hk.key, item, p, q: hk.q, a: p, b: p, r: 0.15, side }); continue; }
        HOLES.forEach(([x, v], i) => { const p = rp(side, hk.p[0] + sgn(side) * x, v0 + v, 0.012); put({ key: `screw:${k}:${i}`, item, p, q: hk.q, a: p, b: p, r: 0.045, side, h: i }); });
      }
    }
    return out;
  }
  for (const side of h.sides) {
    const sp = st.plan.sides[side];
    if (!sp) continue;
    const q = roofQ(h, side), ls = lines(h, side, sp);
    if (item === 'rail') for (const l of ls) {
      const prev = railsOf(st, l.id), start = prev.length ? railRange(prev[prev.length - 1])[1] : l.u0;
      if (start >= l.u1 - 0.03) continue;
      const len = Math.min(cut, STOCK), mid = start + len / 2;
      const err = hooksUnder(st, side, l.row, start, start + len).filter((x) => hookFixed(st, x)).length < 1 ? 'Hier gibt es noch keinen festgeschraubten Haken, auf dem die Schiene liegen kann.' : undefined;
      put({ key: `rail:${l.id}:${prev.length}`, item, p: rp(side, mid, l.v, N_RAIL), q, a: rp(side, start + 0.1, l.v, N_RAIL), b: rp(side, Math.min(start + len, l.u1) - 0.1, l.v, N_RAIL), r: 0.45, len, side, line: l.id, h: l.row, err });
    }
    if (item === 'joiner') for (const l of ls) railsOf(st, l.id).slice(0, -1).forEach((p, i) => {
      const w = rp(side, railRange(p)[1], l.v, N_RAIL);
      put({ key: `joiner:${l.id}:${i}`, item, p: w, q, a: w, b: w, r: 0.25, side, line: l.id });
    });
    if (item === 'cable' || item === 'pa') for (const l of ls) {
      if (item === 'cable' && l.k !== 0) continue;
      const err = !railCovered(h, st, l, l.u0, l.u1) ? 'Der Schienenstrang ist noch nicht vollständig.' : undefined;
      const a = rp(side, l.u0 + 0.05, l.v, N_RAIL);
      if (item === 'pa') put({ key: `pa:${l.id}`, item, p: a, q, a, b: a, r: 0.3, side, line: l.id, err });
      else put({ key: `cable:${l.id}`, item, p: rp(side, (l.u0 + l.u1) / 2, l.v + 0.035, N_RAIL), q, a, b: rp(side, l.u1 - 0.05, l.v, N_RAIL), r: 0.3, len: l.u1 - l.u0, side, line: l.id, err });
    }
    if (item === 'module') for (const c of cells(sp)) {
      const ok = ls.filter((l) => l.r === c.r && l.c0 <= c.c && l.c1 >= c.c).every((l) => railCovered(h, st, l, c.u0, c.u1));
      const um = (c.u0 + c.u1) / 2;
      put({ key: `module:${side}:${c.r}.${c.c}`, item, p: rp(side, um, (c.v0 + c.v1) / 2, N_MODULE), q, a: rp(side, um, c.v0 + 0.3, N_MODULE), b: rp(side, um, c.v1 - 0.3, N_MODULE), r: 0.6, side, err: ok ? undefined : 'Hier fehlen noch Schienen.' });
    }
    if (item === 'plug') {
      const o = stringOrder(sp);
      for (let i = 0; i + 1 < o.length; i++) {
        const a = o[i], b = o[i + 1];
        const both = has(st, `module:${side}:${a.r}.${a.c}`) && has(st, `module:${side}:${b.r}.${b.c}`);
        const u = a.r === b.r ? (a.u0 + a.u1 + b.u0 + b.u1) / 4 : (a.u0 + a.u1) / 2, v = a.r === b.r ? a.v0 + 0.9 : a.v1 + 0.01;
        const p = rp(side, u, v, N_MODULE + 0.03);
        put({ key: `plug:${side}:${i}`, item, p, q, a: p, b: p, r: 0.3, side, h: i, err: both ? undefined : 'Hier fehlt noch ein Modul.' });
      }
    }
    if (item === 'endc' || item === 'midc') for (const l of ls) {
      const mod = (c: number) => has(st, `module:${side}:${l.r}.${c}`);
      const at = (key: string, u: number, ok: boolean) => { const p = rp(side, u, l.v, N_MODULE + 0.02); put({ key, item, p, q, a: p, b: p, r: 0.18, side, line: l.id, err: ok ? undefined : 'Hier fehlt noch ein Modul.' }); };
      if (item === 'endc') {
        const covered = (u: number) => railsOf(st, l.id).some((r) => railRange(r)[0] <= u + 0.01 && railRange(r)[1] >= u - 0.01);
        if (covered(l.u0 + 0.07)) at(`endc:${l.id}:L`, l.u0 + 0.07, mod(l.c0));
        if (covered(l.u1 - 0.07)) at(`endc:${l.id}:R`, l.u1 - 0.07, mod(l.c1));
      } else for (let c = l.c0; c < l.c1; c++) at(`midc:${l.id}:${c}`, sp.u0 + (c + 1) * 1.154 - 0.01, mod(c) && mod(c + 1));
    }
    if (item === 'dc') { const v = st.parts[`vent:${side}`]; if (v) put({ key: `dc:${side}`, item, p: v.p, q: v.q, a: v.a, b: v.b, r: 0.3, side }); }
    if (item === 'mc4' || item === 'label') ['+', '-'].forEach((pol, i) => {
      const e = eDist(h, st).inv, p: V3 = [e[0] + 0.06, e[1] - 0.5 - (item === 'label' ? 0.12 : 0), e[2] + 0.2 - i * 0.1 - (side === 'N' ? 0.22 : 0)];
      put({ key: `${item}:${side}:${pol}`, item, p, q: gableQ(), a: p, b: p, r: 0.09, side, err: has(st, `dc:${side}`) ? undefined : 'Hier kommt noch keine DC-Leitung an.' });
    });
  }
  const e = eDist(h, st), at = (key: string, p: V3, r: number, err?: string | false) => put({ key, item, p, q: gableQ(), a: p, b: p, r, err: err || undefined });
  if (item === 'bracket') at('bracket', e.inv, 0.5);
  if (item === 'inverter') at('inverter', add(e.inv, [0.02, 0, 0]), 0.5, !has(st, 'bracket') && 'Erst den Wandhalter festbohren.');
  if (item === 'battery') at('battery', e.bat, 0.7);
  return out;
}

const SC: Item[] = ['pad', 'spindle', 'frame', 'post', 'bolt', 'ledger', 'diag', 'deck', 'hatch', 'guard', 'toe', 'hole', 'ring', 'holder', 'net', 'sign'];
/** Alle freien Einrastpunkte für ein Teil */
export const slots = (h: House, st: State, item: Item, cut = STOCK): Slot[] => (SC.includes(item) ? scaffoldSlots(h, st, item) : pvSlots(h, st, item, cut));

export interface RoofHit { side: Side; u: number; v: number; t: number; p: V3; c: number; r: number }
/** Schnittpunkt des Blicks mit der Dachfläche (n = Höhe über den Sparren) */
export function roofHit(h: House, o: V3, d: V3, reach: number, n = 0.06): RoofHit | null {
  const f = roofOf(h);
  let best: RoofHit | null = null;
  for (const side of ['S', 'N'] as Side[]) {
    const nv: V3 = [0, f.cos, sgn(side) * f.sin], p0 = toWorld(h, side, 0, 0, n);
    const den = nv[1] * d[1] + nv[2] * d[2];
    if (den > -1e-4) continue;
    const t = (nv[1] * (p0[1] - o[1]) + nv[2] * (p0[2] - o[2])) / den;
    if (t < 0 || t > reach) continue;
    const p: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], w = fromWorld(h, side, p);
    if (Math.abs(w.u) > f.half || w.v < 0 || w.v > f.slope) continue;
    if (!best || t < best.t) best = { side, u: w.u, v: w.v, t, p, c: colAt(h, w.u), r: Math.min(f.rows - 1, Math.floor(w.v / f.cl)) };
  }
  return best;
}

/** Hakenposition im geöffneten Feld. Nahe der Sparrenmitte rastet der Haken ein, sonst bleibt er, wo man ihn hinhält. */
export function hookSlot(h: House, st: State, hit: RoofHit): Slot | null {
  const k = tileKey(hit.side, hit.c, hit.r);
  if (!hasTile(h, hit.side, hit.c, hit.r) || has(st, `hook:${k}`)) return null;
  const f = roofOf(h);
  let u = hit.u;
  const near = rafters(h, hit.side).reduce((a, b) => (Math.abs(b - hit.u) < Math.abs(a - hit.u) ? b : a));
  if (Math.abs(near - u) < 0.045 && colAt(h, near) === hit.c) u = near;
  const p = toWorld(h, hit.side, u, hit.r * f.cl, 0), a = toWorld(h, hit.side, u, hit.r * f.cl + 0.17, 0.02);
  const err = !st.tiles[k]?.out ? 'Erst die Dachpfanne an dieser Stelle herausnehmen.' : hit.r === 0 ? 'In der Traufreihe hat der Bügel keinen Halt.' : undefined;
  return { key: `hook:${k}`, item: 'hook', p, q: roofQ(h, hit.side), a, b: a, r: 0.16, side: hit.side, err };
}
export const hookOffset = (h: House, side: Side, u: number, c: number): number => armLocal(h, side, u, c) - sgn(side) * (u - colCenter(h, c));

export function ventSlot(h: House, st: State, hit: RoofHit): Slot | null {
  if (has(st, `vent:${hit.side}`) || !st.plan.sides[hit.side]) return null;
  const k = tileKey(hit.side, hit.c, hit.r), f = roofOf(h);
  if (!st.tiles[k]?.out) return null;
  const p = toWorld(h, hit.side, colCenter(h, hit.c), hit.r * f.cl, 0), a = toWorld(h, hit.side, colCenter(h, hit.c), (hit.r + 0.5) * f.cl, 0.1);
  return { key: `vent:${hit.side}`, item: 'vent', p, q: roofQ(h, hit.side), a, b: a, r: 0.25, side: hit.side, line: k, err: has(st, `hook:${k}`) ? 'Hier sitzt ein Haken.' : undefined };
}

export function pick<T extends Slot>(list: T[], o: V3, d: V3, reach = REACH, grow = 1): T | null {
  let best: T | null = null, bs = Infinity;
  for (const s of list) {
    const { t, dist } = rayToSegment(o, d, s.a, s.b), r = s.r * grow;
    if (t > reach || t < 0.05 || dist > r) continue;
    const score = dist / r + t * 0.12 + (s.err ? 0.6 : 0);
    if (score < bs) { bs = score; best = s; }
  }
  return best;
}
