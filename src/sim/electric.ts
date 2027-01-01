import { jointPart, joints } from './cables';
import type { Game } from './game';
import { stringOrder } from './plan';
import { planLines } from './slots';
import type { House, Result, Side, State, Wire } from './types';

export const VOC = 38.6, ISC = 14.2;
export const WIRES: Wire[] = ['L1', 'L2', 'L3', 'N', 'PE'];
export const WIRE_COLOR: Record<Wire, string> = { L1: '#7a4a2a', L2: '#22242a', L3: '#8d939c', N: '#2b6fd6', PE: '#5fae2e' };
export const WIRE_NAME: Record<Wire, string> = { L1: 'braun', L2: 'schwarz', L3: 'grau', N: 'blau', PE: 'grün-gelb' };
const no = (msg: string): Result => ({ ok: false, msg, sound: 'no' });
const ok = (msg?: string, sound?: string): Result => ({ ok: true, msg, sound });

export const usedSides = (h: House, st: State): Side[] => h.sides.filter((s) => st.plan.sides[s]);

/** Spannung vom Stringanfang bis hinter Verbindung i. Eine offene Verbindung unterbricht den String. */
export function voltageAt(st: State, side: Side, i: number): number {
  for (let k = 0; k <= i; k++) { const p = jointPart(st, side, k); if (!p || p.bad) return 0; }
  return (i + 2) * VOC;
}
export function stringVoltage(st: State, side: Side): number {
  const sp = st.plan.sides[side];
  if (!sp) return 0;
  const o = stringOrder(sp);
  if (o.some((c) => !st.parts[`module:${side}:${c.r}.${c.c}`])) return 0;
  return o.length === 1 ? VOC : voltageAt(st, side, o.length - 2);
}
/** Auf welche Klemmen der String geführt ist: 1 richtig, -1 verpolt, 0 nicht oder über Kreuz angeschlossen */
export function polarity(st: State, side: Side): number {
  const a = st.el.dc[`${side}+`], b = st.el.dc[`${side}-`];
  if (!a || !b || a[2] !== b[2]) return 0;
  return a[3] === '+' && b[3] === '-' ? 1 : a[3] === '-' && b[3] === '+' ? -1 : 0;
}
export const wiresRight = (st: State): boolean => WIRES.every((w) => st.el.wires[w] === w);
export const wiresAll = (st: State): boolean => WIRES.every((w) => st.el.wires[w]);

export interface Reading { label: string; value: string; good: boolean; hint?: string }
export function measureString(h: House, st: State, side: Side, what: 'voc' | 'isc' | 'riso'): Reading {
  const n = st.plan.sides[side] ? stringOrder(st.plan.sides[side]!).length : 0, v = stringVoltage(st, side), pol = polarity(st, side);
  const de = (x: number, d = 1) => x.toFixed(d).replace('.', ',');
  if (what === 'voc') {
    const shown = pol === 0 ? 0 : v * pol;
    return { label: 'Leerlaufspannung', value: `${de(shown)} V`, good: shown > n * VOC * 0.95, hint: pol === 0 ? 'Der String ist nicht richtig angeschlossen.' : pol < 0 ? 'Negatives Vorzeichen: Plus und Minus sind vertauscht.' : v === 0 ? 'Keine Spannung: Im String ist eine Verbindung offen. Such sie auf dem Dach mit dem Multimeter.' : `Erwartet: ${de(n * VOC)} V bei ${n} Modulen` };
  }
  if (what === 'isc') { const good = v > 0 && pol !== 0; return { label: 'Kurzschlussstrom', value: `${de(good ? ISC * 0.93 : 0)} A`, good, hint: good ? 'Passt zur Einstrahlung' : 'Kein Strom: Der String ist offen.' }; }
  const good = v > 0 && pol !== 0;
  return { label: 'Isolationswiderstand', value: good ? '> 20 MΩ' : '---', good, hint: good ? 'Mindestens 1 MΩ gefordert' : 'Erst muss der ganze String verbunden und angeschlossen sein.' };
}
export function measurePe(h: House, st: State): Reading {
  const good = planLines(h, st).every((l) => st.parts[`pa:${l.id}`]);
  return { label: 'Schutzleiter und Potentialausgleich', value: good ? '0,2 Ω' : '> 20 Ω', good, hint: good ? 'Durchgängig' : 'Nicht durchgängig: An einem Schienenstrang fehlt die Erdungsklemme.' };
}

/** Nach jedem Umstecken muss neu gemessen werden */
const forget = (st: State, side: string): void => { for (const k of Object.keys(st.el.meas)) if (k.endsWith(`:${side}`)) delete st.el.meas[k]; };
const shock = (g: Game, msg: string): Result => { g.st.stats.shocks++; g.onChange(); return { ok: false, msg, sound: 'zap' }; };

export const electric = {
  main(g: Game): Result {
    const e = g.st.el;
    if (e.locked) return no('Der Schalter ist gegen Wiedereinschalten gesichert.');
    e.mainOn = !e.mainOn; e.tested = false; e.acOn = false;
    if (e.mainOn && wiresAll(g.st)) {
      if (!wiresRight(g.st)) { e.mainOn = false; g.st.stats.tripped++; g.onChange(); return { ok: false, msg: 'Der Schutzschalter löst sofort aus. Prüfe die Adern.', sound: 'zap' }; }
      e.acOn = true;
    }
    if (!e.mainOn) g.st.power = false;
    g.onChange();
    return ok(e.mainOn ? 'Hauptschalter ein' : 'Hauptschalter aus', 'switch');
  },
  lock(g: Game): Result {
    const e = g.st.el;
    if (e.mainOn) return no('Erst ausschalten, dann sichern.');
    e.locked = !e.locked; g.onChange();
    return ok(e.locked ? 'Gegen Wiedereinschalten gesichert' : 'Sicherung entfernt', 'switch');
  },
  test(g: Game): Result {
    const e = g.st.el;
    if (e.mainOn) return no('Der Spannungsprüfer zeigt 230 V an. Die Klemmen stehen unter Spannung!');
    e.tested = true; g.onChange();
    return ok('Spannungsfreiheit festgestellt: 0 V', 'beep');
  },
  wire(g: Game, w: Wire, to: Wire): Result {
    const st = g.st, e = st.el;
    if (!st.parts.inverter) return no('Der Wechselrichter hängt noch nicht.');
    if (e.mainOn) return shock(g, 'Stromschlag! Du hast unter Spannung gearbeitet.');
    if (!e.tested) st.el.meas.untested = '1';
    for (const k of WIRES) if (e.wires[k] === to) delete e.wires[k];
    e.wires[w] = to; g.onChange();
    return ok(`Ader ${w} auf Klemme ${to}`, 'tick');
  },
  /** Warum dieses Strangkabel nicht in diese Buchse passt */
  dcBlock(g: Game, end: string, to: string): string | undefined {
    const e = g.st.el, side = end[0], pol = end[1], other = e.dc[`${side}${pol === '+' ? '-' : '+'}`];
    if (!g.st.parts.inverter) return 'Der Wechselrichter hängt noch nicht.';
    if (!g.st.parts[`dc:${side}:${pol}`]) return 'Dieses Strangkabel steckt noch an keinem Modul.';
    if (Object.keys(e.dc).some((k) => e.dc[k] === to)) return 'In dieser Buchse steckt schon ein Kabel.';
    if (to[3] !== pol) return `Das ist das ${pol === '+' ? 'Pluskabel, es gehört in eine Plusbuchse' : 'Minuskabel, es gehört in eine Minusbuchse'}.`;
    if (other && other[2] !== to[2]) return `Das andere Kabel dieses Strangs steckt in DC${other[2]}. Beide gehören auf dasselbe Paar.`;
    return Object.entries(e.dc).some(([k, v]) => k[0] !== side && v[2] === to[2]) ? 'Dieses Buchsenpaar gehört schon zum anderen Strang.' : undefined;
  },
  dc(g: Game, end: string, to: string): Result {
    const e = g.st.el, why = electric.dcBlock(g, end, to);
    if (why) return no(why);
    if (e.dcOn) return shock(g, 'Lichtbogen! Der DC-Trennschalter war noch eingeschaltet.');
    g.snap(); e.dc[end] = to; forget(g.st, end[0]); g.onChange();
    return ok(`${end[1] === '+' ? 'Plus' : 'Minus'} steckt in ${to.replace('-', '−')}`, 'click');
  },
  undc(g: Game, end: string): Result {
    const e = g.st.el;
    if (!e.dc[end]) return no('Hier steckt kein Kabel.');
    if (e.dcOn) return shock(g, 'Lichtbogen! Der DC-Trennschalter war noch eingeschaltet.');
    if (g.st.parts[`label:${end[0]}:${end[1]}`]) return no('Nimm erst das Schild ab.');
    g.snap(); delete e.dc[end]; forget(g.st, end[0]); g.onChange();
    return ok('Strangkabel abgezogen', 'click');
  },
  measure(g: Game, side: Side, what: 'voc' | 'isc' | 'riso'): Reading {
    const r = measureString(g.h, g.st, side, what);
    if (r.good) g.st.el.meas[`${what}:${side}`] = r.value; else delete g.st.el.meas[`${what}:${side}`];
    g.onChange();
    return r;
  },
  pe(g: Game): Reading {
    const r = measurePe(g.h, g.st);
    if (r.good) g.st.el.meas.pe = r.value; else delete g.st.el.meas.pe;
    g.onChange();
    return r;
  },
  dcSwitch(g: Game): Result {
    const { st, h } = g, e = st.el;
    if (!st.parts.inverter) return no('Der Wechselrichter hängt noch nicht.');
    e.dcOn = !e.dcOn;
    if (!e.dcOn) { st.power = false; g.onChange(); return ok('DC-Trennschalter aus', 'switch'); }
    const us = usedSides(h, st);
    if (us.some((s) => polarity(st, s) < 0)) { e.dcOn = false; st.stats.tripped++; g.onChange(); return { ok: false, msg: 'Verpolt! Der Wechselrichter meldet einen Fehler und schaltet ab.', sound: 'zap' }; }
    if (e.acOn && us.every((s) => polarity(st, s) > 0 && stringVoltage(st, s) > 0)) {
      st.power = true; g.onChange();
      return ok('Der Wechselrichter läuft. Die Anlage ist am Netz!', 'fanfare');
    }
    g.onChange();
    return no(!e.acOn ? 'DC ist ein, aber der Wechselrichter sieht kein Netz. Schalte erst die AC-Seite ein.' : 'DC ist ein, aber mindestens ein String liefert keine Spannung.');
  },
};
export const plugsBad = (st: State): number => joints(st).filter((p) => p.bad).length;
