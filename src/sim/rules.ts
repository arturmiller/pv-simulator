import { SCAFFOLD } from './catalog';
import { plugsBad, polarity, stringVoltage, usedSides, WIRES } from './electric';
import { hookGap, measurePoints, spindleOk, torqueRange } from './game';
import { groundY, rafters, RAFTER_W, roofOf, sgn, tileKey, toWorld } from './geometry';
import { billOfMaterials, cells, moduleCount, plannedHooks, stringOrder } from './plan';
import { HOLES, hookPos, hooksUnder, parts, planLines, railCovered, railRange, railsOf, scaffolds, screwsOf } from './slots';
import type { House, Issue, Item, Part, Phase, Side, State, Task, V3 } from './types';

type Bucket = { cat: Issue['cat']; pts: number; text: (n: number) => string };
class Collector {
  private m = new Map<string, Issue & { b: Bucket }>();
  add(id: string, b: Bucket, p?: V3): void {
    const e = this.m.get(id);
    if (e) { e.n++; e.text = b.text(e.n); } else this.m.set(id, { cat: b.cat, pts: b.pts, text: b.text(1), n: 1, p, b });
  }
  list(): Issue[] { return [...this.m.values()].map(({ b: _b, ...i }) => i); }
}
const pl = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Kontrollgang am Gerüst einer Dachseite */
export function inspectScaffold(h: House, st: State, side: Side): Issue[] {
  const sc = scaffolds(h, st).find((x) => x.side === side), out = new Collector(), f = roofOf(h);
  if (!sc) return [];
  const s = sgn(side), has = (k: string) => k in st.parts, m = sc.levels;
  const S = (pts: number, text: (n: number) => string): Bucket => ({ cat: 'safety', pts, text });
  const at = (i: number, y: number, d = sc.outer): V3 => [sc.x[i], y, s * d];
  const top = sc.base + m * 2;
  if (sc.x[0] > -f.half + 0.05 || sc.x[sc.bays] < f.half - 0.05) out.add('span', S(12, () => 'Das Gerüst deckt die Traufe nicht auf ganzer Länge ab'), at(sc.x[0] > -f.half + 0.05 ? 0 : sc.bays, top));
  if (f.eaveY - top > 1.5) out.add('low', S(15, () => `Der oberste Belag liegt ${(f.eaveY - top).toFixed(2).replace('.', ',')} m unter der Traufe, erlaubt sind 1,50 m`), at(0, top));
  if (top > f.eaveY + 0.05) out.add('high', S(15, () => 'Der oberste Belag liegt höher als die Traufe'), at(0, top));
  if (sc.inner - h.D / 2 > 0.3 + 1e-6) out.add('gap', S(12, () => `Abstand zur Wand ${Math.round((sc.inner - h.D / 2) * 100)} cm, erlaubt sind 30 cm`), at(0, sc.base + 2, sc.inner));
  sc.x.forEach((x, i) => {
    [sc.inner, sc.outer].forEach((d, o) => {
      const g: V3 = [x, groundY(h, x) + 0.1, s * d];
      if (!has(`pad:${side}:${i}:${o}`)) out.add('pad', S(4, (n) => `${pl(n, 'Unterlage fehlt', 'Unterlagen fehlen')}`), g);
      const sp = st.parts[`spindle:${side}:${i}:${o}`];
      if (!sp) out.add('spindle', S(6, (n) => pl(n, 'Fußspindel fehlt', 'Fußspindeln fehlen')), g);
      else if (!spindleOk(sp)) out.add('level', S(4, (n) => pl(n, 'Fußspindel ist nicht eingestellt', 'Fußspindeln sind nicht eingestellt')), g);
    });
    for (let l = 0; l < m; l++) if (!has(`frame:${side}:${i}:${l}`)) out.add('frame', S(8, (n) => pl(n, 'Rahmen fehlt', 'Rahmen fehlen')), at(i, sc.base + l * 2 + 1));
    if (!has(`post:${side}:${i}:${m}`)) out.add('post', S(6, (n) => pl(n, 'Schutzwandpfosten fehlt', 'Schutzwandpfosten fehlen')), at(i, top + 1));
    for (let l = 1; l <= m; l++) for (const o of l === m ? [1] : [0, 1]) if (!has(`bolt:${side}:${i}:${l}:${o}`)) out.add('bolt', S(3, (n) => pl(n, 'Bolzen fehlt', 'Bolzen fehlen')), at(i, sc.base + l * 2, o ? sc.outer : sc.inner));
  });
  const xm = (b: number) => (sc.x[b] + sc.x[b + 1]) / 2;
  for (let b = 0; b < sc.bays; b++) {
    if (!has(`ledger:${side}:${b}`)) out.add('ledger', S(3, (n) => pl(n, 'Längsriegel fehlt', 'Längsriegel fehlen')), [xm(b), sc.base + 0.2, s * sc.outer]);
    if (h.pitch > 22.5 && f.eaveY - groundY(h, xm(b)) > 2 && !has(`net:${side}:${b}`)) out.add('net', S(10, (n) => pl(n, 'Schutznetz fehlt', 'Schutznetze fehlen')), [xm(b), top + 1, s * sc.outer]);
  }
  for (let l = 1; l <= m; l++) {
    const y = sc.base + l * 2;
    let hatch = 0;
    for (let b = 0; b < sc.bays; b++) {
      const hh = has(`hatch:${side}:${b}:${l}`);
      if (hh) hatch++;
      else for (const j of [0, 1]) if (!has(`deck:${side}:${b}:${l}:${j}`)) out.add('deck', S(6, (n) => pl(n, 'Belagboden fehlt', 'Belagböden fehlen')), [xm(b), y, s * sc.mid]);
      for (const i of [0, 1]) if (!has(`guard:${side}:${b}:${l}:${i}`)) out.add('guard', S(6, (n) => pl(n, 'Geländerholm fehlt', 'Geländerholme fehlen')), [xm(b), y + 0.5 + i * 0.5, s * sc.outer]);
      if (!has(`toe:${side}:${b}:${l}`)) out.add('toe', S(3, (n) => pl(n, 'Bordbrett fehlt', 'Bordbretter fehlen')), [xm(b), y + 0.1, s * sc.outer]);
    }
    for (const e of [0, 1]) {
      for (const i of [0, 1]) if (!has(`guard:${side}:e${e}:${l}:${i}`)) out.add('guard', S(6, (n) => pl(n, 'Geländerholm fehlt', 'Geländerholme fehlen')), at(e ? sc.bays : 0, y + 0.5 + i * 0.5, sc.mid));
      if (!has(`toe:${side}:e${e}:${l}`)) out.add('toe', S(3, (n) => pl(n, 'Bordbrett fehlt', 'Bordbretter fehlen')), at(e ? sc.bays : 0, y + 0.1, sc.mid));
    }
    if (!hatch) out.add('hatch', S(8, () => `Lage ${l} ist nicht über eine Leiter erreichbar`), at(0, y));
    let dg = 0;
    for (let b = 0; b < sc.bays; b++) if (has(`diag:${side}:${b}:${l - 1}`)) dg++;
    if (dg < Math.ceil(sc.bays / 5)) out.add('diag', S(8, (n) => pl(n, 'Diagonale fehlt', 'Diagonalen fehlen')), [xm(0), y - 1, s * sc.outer]);
    // Anker: an beiden Enden und spätestens an jeder zweiten Achse
    for (let i = 0; i <= sc.bays; i++) {
      const ok = has(`holder:${side}:${i}:${l}`), end = i === 0 || i === sc.bays;
      if (!ok && (end || !has(`holder:${side}:${i - 1}:${l}`))) out.add('anchor', S(8, (n) => pl(n, 'Verankerung fehlt', 'Verankerungen fehlen') + ' (nötig an den Enden und an jeder zweiten Achse)'), at(i, y - 0.3, sc.inner));
    }
  }
  return out.list();
}

export interface Leak { p: V3 }
/** Undichte Stellen für den Regentest */
export function leaks(h: House, st: State): V3[] {
  const f = roofOf(h);
  return Object.entries(st.tiles).filter(([, t]) => t.out || t.lifted || t.leaky).map(([k]) => {
    const [s, c, r] = k.split(':');
    return toWorld(h, s as Side, -f.half + (+c + 0.5) * f.cw, (+r + 0.4) * f.cl, 0.1);
  });
}

/** Greift die Schraube mit genug Randabstand im Sparren? */
export function screwInRafter(h: House, st: State, s: Part): boolean {
  const hk = st.parts[`hook:${s.key.split(':').slice(1, 4).join(':')}`];
  if (!hk) return false;
  const x = hk.p[0] + sgn(s.side!) * HOLES[s.h!][0];
  return rafters(h, s.side!).some((r) => Math.abs(r - x) <= RAFTER_W / 2 - 0.032 + 0.001);
}

export function inspectPv(h: House, st: State): Issue[] {
  const o = new Collector(), Q = (pts: number, text: (n: number) => string, cat: Issue['cat'] = 'quality'): Bucket => ({ cat, pts, text });
  for (const [k, t] of Object.entries(st.tiles)) {
    const [s, c, r] = k.split(':'), p = toWorld(h, s as Side, -roofOf(h).half + (+c + 0.5) * roofOf(h).cw, (+r + 0.4) * roofOf(h).cl, 0.1);
    if (t.out) o.add('open', Q(8, (n) => pl(n, 'Stelle im Dach ist noch offen', 'Stellen im Dach sind noch offen')), p);
    if (t.lifted) o.add('lift', Q(4, (n) => pl(n, 'Pfanne wird vom Haken angehoben', 'Pfannen werden vom Haken angehoben')), p);
    if (t.leaky) o.add('leaky', Q(3, (n) => pl(n, 'Pfanne ist zu weit ausgeschnitten', 'Pfannen sind zu weit ausgeschnitten')), p);
  }
  for (const hk of parts(st, 'hook')) {
    const sc = screwsOf(st, hk).filter((s) => (s.tight ?? 0) >= 1), g = hookGap(hk);
    if (sc.length < 2) o.add('few', Q(5, (n) => pl(n, 'Haken hat', 'Haken haben') + ' weniger als zwei feste Schrauben'), hk.p);
    else if (!(sc.some((s) => s.h! < 2) && sc.some((s) => s.h! >= 2))) o.add('row', Q(3, (n) => pl(n, 'Haken ist', 'Haken sind') + ' nur in einer Lochreihe verschraubt'), hk.p);
    if (sc.some((s) => !screwInRafter(h, st, s))) o.add('raf', Q(5, (n) => pl(n, 'Haken sitzt', 'Haken sitzen') + ' nicht mittig genug auf dem Sparren'), hk.p);
    if (g < 4 || g > 8) o.add('gap', Q(3, (n) => pl(n, 'Haken hat', 'Haken haben') + ' nicht rund 5 mm Luft zum unteren Ziegel'), hk.p);
  }
  for (const l of planLines(h, st)) {
    const rs = railsOf(st, l.id);
    if (!rs.length) continue;
    const u0 = railRange(rs[0])[0], u1 = railRange(rs[rs.length - 1])[1];
    const hs = hooksUnder(st, l.side, l.row, u0, u1).sort((a, b) => a.p[0] - b.p[0]);
    const mid = toWorld(h, l.side, (u0 + u1) / 2, l.v, 0.2);
    rs.slice(0, -1).forEach((r, i) => {
      const e = railRange(r)[1], p = toWorld(h, l.side, e, l.v, 0.2);
      if (!st.parts[`joiner:${l.id}:${i}`]) o.add('join', Q(5, (n) => pl(n, 'Schienenstoß', 'Schienenstöße') + ' ohne Verbinder'), p);
      if (hs.some((x) => Math.abs(x.p[0] - e) < 0.08)) o.add('joinhook', Q(3, (n) => pl(n, 'Schienenstoß liegt', 'Schienenstöße liegen') + ' direkt auf einem Haken'), p);
    });
    if (Math.abs(st.lines[l.id] ?? 0) > 2) o.add('align', Q(4, (n) => pl(n, 'Schiene ist', 'Schienen sind') + ' nicht ausgerichtet'), mid);
    const xs = hs.map((x) => x.p[0]);
    if (xs.length && (Math.max(...xs.slice(1).map((x, i) => x - xs[i]), 0) > 1.75 || xs[0] - u0 > 1.1 || u1 - xs[xs.length - 1] > 1.1)) o.add('span', Q(5, (n) => pl(n, 'Schienenstrang hat', 'Schienenstränge haben') + ' zu große Hakenabstände'), mid);
    if (u1 > l.u1 + 0.15) o.add('long', Q(2, (n) => pl(n, 'Schiene steht', 'Schienen stehen') + ' seitlich zu weit über'), mid);
    for (const hk of hs) {
      const b = st.parts[`tbolt:${hk.key.slice(5)}`], [a, z] = torqueRange('tbolt');
      if (!b || (b.nm ?? 0) < a) o.add('tl', Q(3, (n) => pl(n, 'Schienenverschraubung ist', 'Schienenverschraubungen sind') + ' locker oder fehlt'), hk.p);
      else if (b.nm! > z + 2) o.add('th', Q(2, (n) => pl(n, 'Schienenverschraubung ist', 'Schienenverschraubungen sind') + ' überdreht'), hk.p);
    }
    if (l.k === 0 && !st.parts[`cable:${l.id}`]) o.add('cable', Q(4, (n) => pl(n, 'Modulreihe', 'Modulreihen') + ' ohne befestigtes Stringkabel'), mid);
    if (!st.parts[`pa:${l.id}`]) o.add('pa', Q(5, (n) => pl(n, 'Schienenstrang', 'Schienenstränge') + ' ohne Erdungsklemme', 'safety'), mid);
    const need = [`endc:${l.id}:L`, `endc:${l.id}:R`];
    for (let c = l.c0; c < l.c1; c++) need.push(`midc:${l.id}:${c}`);
    if (parts(st, 'module', l.side).length) for (const k of need) {
      const c = st.parts[k], [a, z] = torqueRange('endc');
      if (!c) o.add('cl', Q(4, (n) => pl(n, 'Modulklemme fehlt', 'Modulklemmen fehlen')), mid);
      else if ((c.nm ?? 0) < a) o.add('cll', Q(3, (n) => pl(n, 'Modulklemme ist', 'Modulklemmen sind') + ' locker'), c.p);
      else if (c.nm! > z + 1.5) o.add('clh', Q(2, (n) => pl(n, 'Modulklemme ist', 'Modulklemmen sind') + ' überdreht'), c.p);
    }
  }
  for (const s of usedSides(h, st)) for (const pol of ['+', '-']) if (st.parts[`dc:${s}`] && !st.parts[`label:${s}:${pol}`]) o.add('label', Q(2, (n) => pl(n, 'Leitungsende', 'Leitungsenden') + ' ohne Beschriftung'));
  return o.list();
}

export function inspectSafety(st: State): Issue[] {
  const out: Issue[] = [], x = st.stats;
  const a = (n: number, pts: number, text: string) => { if (n) out.push({ cat: 'safety', n, pts, text }); };
  a(x.falls, 25, pl(x.falls, 'Absturz', 'Abstürze'));
  a(x.shocks, 25, pl(x.shocks, 'Stromunfall', 'Stromunfälle'));
  a(x.noPpe, 6, `${x.noPpe} × ohne Schutzausrüstung geflext`);
  a(x.dismantle, 8, `${x.dismantle} × Anker beim Abbau zu früh gelöst`);
  a(st.el.meas.untested ? 1 : 0, 10, 'Spannungsfreiheit vor dem Anklemmen nicht festgestellt');
  if (st.wasReleased && !st.dismantled) a(1, 5, 'Das Gerüst steht noch');
  return out;
}

export interface Report { safety: number; quality: number; material: number; time: number; total: number; stars: number; issues: Issue[]; leaks: V3[]; modules: number; reached: boolean }
export function report(h: House, st: State): Report {
  const issues = [...inspectSafety(st), ...inspectPv(h, st)];
  const n = parts(st, 'module').length;
  if (st.stats.tripped) issues.push({ cat: 'quality', n: st.stats.tripped, pts: 4, text: `${st.stats.tripped} × Schutzabschaltung durch falschen Anschluss` });
  if (plugsBad(st)) issues.push({ cat: 'quality', n: plugsBad(st), pts: 8, text: pl(plugsBad(st), 'Steckverbindung ist', 'Steckverbindungen sind') + ' nicht eingerastet' });
  if (st.stats.broken) issues.push({ cat: 'material', n: st.stats.broken, pts: 5, text: pl(st.stats.broken, 'Dachpfanne zerbrochen', 'Dachpfannen zerbrochen') });
  const bill = new Map<Item, number>(billOfMaterials(h, st.plan));
  let extra = 0;
  for (const i of ['rail', 'module', 'hook', 'joiner'] as Item[]) extra += Math.max(0, parts(st, i).length - (bill.get(i) ?? 0) - (i === 'hook' ? 4 : 0));
  const waste = parts(st, 'rail').reduce((a, p) => a + (3.3 - p.len!), 0), planWaste = planLines(h, st).reduce((a, l) => a + (Math.ceil((l.u1 - l.u0) / 3.3) * 3.3 - (l.u1 - l.u0)), 0);
  if (extra) issues.push({ cat: 'material', n: extra, pts: 3, text: pl(extra, 'Teil', 'Teile') + ' mehr verbaut als geplant' });
  if (waste > planWaste + 0.6) issues.push({ cat: 'material', n: 1, pts: 8, text: `${waste.toFixed(1).replace('.', ',')} m Schienenverschnitt` });
  const pts = (c: Issue['cat']) => Math.max(0, 100 - issues.filter((i) => i.cat === c).reduce((a, i) => a + Math.min(45, i.pts * i.n), 0));
  const min = st.time / 60, time = Math.round(Math.max(20, Math.min(100, 100 - (min / h.parMinutes - 1) * 60)));
  const safety = pts('safety'), quality = pts('quality'), material = pts('material');
  const reached = st.mode === 'frei' ? n > 0 && st.power : n >= h.target && st.power;
  const total = Math.round(safety * 0.35 + quality * 0.4 + material * 0.1 + time * 0.15);
  return { safety, quality, material, time, total, stars: !reached ? 0 : total >= 90 && safety >= 90 ? 3 : total >= 70 ? 2 : 1, issues, leaks: leaks(h, st), modules: n, reached };
}

const cnt = (st: State, i: Item) => parts(st, i).length;
export function tasks(h: House, st: State, ph: Phase): Task[] {
  const T = (label: string, have: number, need: number): Task => ({ label, have: Math.min(have, need), need });
  const us = usedSides(h, st), ls = planLines(h, st);
  switch (ph) {
    case 'mass': return measurePoints(h).map((m) => T(st.measured.includes(m.key) ? `${m.label}: ${m.value}` : m.label, st.measured.includes(m.key) ? 1 : 0, 1));
    case 'plan': return [T('Bauplan zeichnen (B)', st.plan.done ? 1 : 0, 1)];
    case 'geruest': {
      const b = new Map(billOfMaterials(h, st.plan)), scs = scaffolds(h, st), n = (i: Item) => b.get(i) ?? 0;
      const decks = scs.reduce((a, s) => a + s.bays * s.levels, 0);
      const covered = scs.reduce((a, s) => { for (let l = 1; l <= s.levels; l++) for (let k = 0; k < s.bays; k++) if (st.parts[`hatch:${s.side}:${k}:${l}`] || (st.parts[`deck:${s.side}:${k}:${l}:0`] && st.parts[`deck:${s.side}:${k}:${l}:1`])) a++; return a; }, 0);
      return [
        T('Unterlagen', cnt(st, 'pad'), n('pad')), T('Fußspindeln', cnt(st, 'spindle'), n('spindle')), T('Spindeln eingestellt', parts(st, 'spindle').filter(spindleOk).length, n('spindle')),
        T('Vertikalrahmen', cnt(st, 'frame'), n('frame')), T('Längsriegel', cnt(st, 'ledger'), n('ledger')), T('Diagonalen', cnt(st, 'diag'), n('diag')),
        T('Felder mit Belag', covered, decks), T('Durchstiege', cnt(st, 'hatch'), n('hatch')), T('Schutzwandpfosten', cnt(st, 'post'), n('post')), T('Bolzen', cnt(st, 'bolt'), n('bolt')),
        T('Geländerholme', cnt(st, 'guard'), n('guard')), T('Bordbretter', cnt(st, 'toe'), n('toe')), T('Verankerungen', cnt(st, 'holder'), n('holder')), T('Schutznetze', cnt(st, 'net'), n('net')),
        T('Freigabe', cnt(st, 'sign'), us.length),
      ];
    }
    case 'haken': {
      const need = us.reduce((a, s) => a + plannedHooks(h, s, st.plan.sides[s]!, true).length, 0), hs = parts(st, 'hook');
      return [T('Dachhaken gesetzt', hs.length, need), T('Haken verschraubt', hs.filter((x) => screwsOf(st, x).filter((s) => (s.tight ?? 0) >= 1).length >= 2).length, need),
        T('Pfannen angepasst und zurück', hs.filter((x) => { const p = hookPos(x); return !st.tiles[tileKey(p.side, p.c, p.r)]?.out; }).length, need)];
    }
    case 'schienen': { const usedHooks = us.reduce((a, s) => a + plannedHooks(h, s, st.plan.sides[s]!, true).length, 0); return [
      T('Schienenstränge vollständig', ls.filter((l) => railCovered(h, st, l, l.u0, l.u1)).length, ls.length),
      T('Verbinder', cnt(st, 'joiner'), ls.reduce((a, l) => a + Math.max(railsOf(st, l.id).length - 1, 0), 0)),
      T('Stränge ausgerichtet', ls.filter((l) => l.id in st.lines && Math.abs(st.lines[l.id]) <= 2).length, ls.length),
      T('An Haken festgezogen', parts(st, 'tbolt').filter((b) => (b.nm ?? 0) >= 25).length, Math.max(1, usedHooks)),
      T('Stringkabel verlegt', cnt(st, 'cable'), ls.filter((l) => l.k === 0).length), T('Erdungsklemmen', cnt(st, 'pa'), ls.length)]; }
    case 'module': {
      const need = moduleCount(st.plan), plugs = us.reduce((a, s) => a + Math.max(0, stringOrder(st.plan.sides[s]!).length - 1), 0);
      const cl = ls.reduce((a, l) => a + 2 + l.c1 - l.c0, 0), all = [...parts(st, 'endc'), ...parts(st, 'midc')];
      return [T('Module gelegt', cnt(st, 'module'), need), T('Stecker verbunden', cnt(st, 'plug'), plugs), T('Klemmen gesetzt', all.length, cl), T('Klemmen festgezogen', all.filter((c) => (c.nm ?? 0) >= 12).length, cl)];
    }
    case 'elektrik': {
      const n = us.length, m = st.el.meas;
      return [T('Durchgangspfanne', cnt(st, 'vent'), n), T('DC-Leitung', cnt(st, 'dc'), n), T('Wandhalter', cnt(st, 'bracket'), 1), T('Wechselrichter', cnt(st, 'inverter'), 1),
        T('Stecker gecrimpt', cnt(st, 'mc4'), 2 * n), T('Leitungen beschriftet', cnt(st, 'label'), 2 * n), T('Adern im Zählerschrank', WIRES.filter((w) => st.el.wires[w]).length, 5),
        T('DC angeschlossen', us.filter((s) => polarity(st, s) !== 0).length, n),
        T('Messungen', us.reduce((a, s) => a + ['voc', 'isc', 'riso'].filter((k) => m[`${k}:${s}`]).length, 0) + (m.pe ? 1 : 0), 3 * n + 1), T('Anlage am Netz', st.power ? 1 : 0, 1)];
    }
    case 'abbau': { const left = Object.values(st.parts).filter((p) => SCAFFOLD.includes(p.item) && p.item !== 'sign').length; return [T(left ? `Gerüstteile abbauen, noch ${left}` : 'Gerüst abgebaut', st.dismantled ? 1 : 0, 1)]; }
    default: return [T('Abnahme anfordern (Menü oder N)', st.finished ? 1 : 0, 1)];
  }
}
const full = (h: House, st: State, p: Phase) => tasks(h, st, p).every((t) => t.have >= t.need);
export function phaseOf(h: House, st: State): Phase {
  if (st.mode !== 'frei' && !full(h, st, 'mass')) return 'mass';
  if (!st.plan.done) return 'plan';
  if (!st.wasReleased) return 'geruest';
  for (const p of ['haken', 'schienen', 'module', 'elektrik'] as Phase[]) if (!full(h, st, p)) return p;
  return st.dismantled ? 'abnahme' : 'abbau';
}
export const totalVoltage = (h: House, st: State): number => usedSides(h, st).reduce((a, s) => a + stringVoltage(st, s), 0);
export const cellCount = (st: State, s: Side): number => (st.plan.sides[s] ? cells(st.plan.sides[s]!).length : 0);
