import { usedSides, WIRE_NAME, wiresRight, WIRES } from './electric';
import { tasks } from './rules';
import type { House, State, Wire } from './types';

/** Die Arbeit am Zählerschrank in der Reihenfolge, in der sie dran ist */
export const CABINET_STEPS = ['Strom abschalten', 'Gegen Einschalten sichern', 'Spannung prüfen', 'Adern anklemmen', 'Anlage messen', 'Sicherung lösen', 'Strom einschalten', 'Wechselrichter einschalten'];
/** `n`: Nummer des Schritts ab 1, 0 wenn vorher noch etwas fehlt, 9 wenn alles fertig ist. `hot`: das Bedienteil, das jetzt dran ist. */
export interface CabinetStep { n: number; title: string; what: string; why: string; hot: string }

const MEAS = {
  voc: ['Leerlaufspannung', 'Sie zeigt, ob alle Module richtig zusammengesteckt sind.'],
  isc: ['Kurzschlussstrom', 'Er zeigt, ob die Module genug Strom liefern.'],
  riso: ['Isolation', 'Sie zeigt, ob kein Kabel beschädigt ist.'],
} as const;
const cap = (s: string): string => s[0].toUpperCase() + s.slice(1);

/** Der nächste Handgriff am Zählerschrank. `held` ist die Ader, die gerade gewählt ist. */
export function cabinetStep(h: House, st: State, held: Wire | null = null): CabinetStep {
  const e = st.el, S = (n: number, what: string, why: string, hot: string): CabinetStep => ({ n, title: CABINET_STEPS[n - 1], what, why, hot });
  if (st.power) return { n: 9, title: 'Fertig, die Anlage ist am Netz', what: 'Hier ist nichts mehr zu tun.', why: 'Der Wechselrichter speist Strom ins Hausnetz ein.', hot: 'close' };
  const first = tasks(h, st, 'elektrik').slice(0, 6).find((t) => t.have < t.need);
  if (first) return { n: 0, title: 'Erst fehlt noch etwas draußen', what: `${first.label}: ${first.have} von ${first.need} erledigt.`, why: 'Der Hinweis oben links im Spiel sagt dir, was zu tun ist. Komm danach wieder hierher.', hot: 'close' };
  const off = (why: string) => S(1, 'Schalte den Hauptschalter aus.', why, 'main');
  if (!wiresRight(st)) {
    if (e.mainOn) return off('Solange er an ist, stehen die Klemmen unter Strom.');
    if (!e.locked) return S(2, 'Sichere den Hauptschalter.', 'So kann ihn niemand versehentlich wieder einschalten, während du arbeitest.', 'lock');
    if (!e.tested) return S(3, 'Prüfe, ob wirklich kein Strom mehr da ist.', 'Erst wenn das Prüfgerät 0 V zeigt, darfst du die Klemmen anfassen.', 'test');
    const why = 'Das Kabel vom Wechselrichter hat fünf farbige Adern. Jede gehört auf ihre eigene Klemme.';
    if (held) return S(4, `Klick auf die Klemme ${held}. Dort gehört ${WIRE_NAME[held]} hin.`, why, `term:${held}`);
    const w = WIRES.find((k) => e.wires[k] !== k)!, now = e.wires[w];
    return S(4, now ? `${cap(WIRE_NAME[w])} sitzt falsch auf ${now}. Klick auf die Ader ${WIRE_NAME[w]}, sie gehört auf ${w}.` : `Klick auf die Ader ${WIRE_NAME[w]}. Sie gehört auf ${w}.`, why, `wire:${w}`);
  }
  const us = usedSides(h, st);
  for (const s of us) for (const k of ['voc', 'isc', 'riso'] as const) if (!e.meas[`${k}:${s}`]) return S(5, `Miss: ${MEAS[k][0]}${us.length > 1 ? `, ${h.sideNames[s]}` : ''}.`, MEAS[k][1], `meas:${k}:${s}`);
  if (!e.meas.pe) return S(5, 'Miss: Schutzleiter.', 'Er zeigt, ob alle Schienen auf dem Dach geerdet sind.', 'meas:pe');
  if (e.acOn) return e.dcOn ? S(8, 'Schalte den DC-Trennschalter einmal aus und wieder ein.', 'Er war schon an, bevor der Hauptschalter an war. Der Wechselrichter muss neu starten.', 'dc') : S(8, 'Schalte den DC-Trennschalter ein.', 'Damit kommt der Strom vom Dach zum Wechselrichter und die Anlage läuft.', 'dc');
  if (e.mainOn) return off('Er war schon an, bevor alle Adern fest waren. Einmal aus und wieder ein.');
  if (e.locked) return S(6, 'Löse die Sicherung am Hauptschalter.', 'Alles ist angeklemmt und gemessen. Jetzt darf wieder Strom fließen.', 'lock');
  return S(7, 'Schalte den Hauptschalter wieder ein.', 'Der Wechselrichter braucht zuerst das Stromnetz, dann erst den Strom vom Dach.', 'main');
}
