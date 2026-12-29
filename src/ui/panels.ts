import { BELTS, CARRY, ITEMS, PHASE_NAME, USES } from '../sim/catalog';
import { electric, polarity, usedSides, WIRE_COLOR, WIRE_NAME, WIRES, type Reading } from '../sim/electric';
import type { Game } from '../sim/game';
import { fmtKwp } from '../sim/houses';
import { tasks, type Report } from '../sim/rules';
import type { Item, Phase, Result, Wire } from '../sim/types';
import { btn, clock, de, el } from './dom';

export function depotPanel(g: Game, gw: Phase, lift: boolean, say: (r: Result) => void, close: () => void): HTMLElement {
  const root = el('div', 'sheet');
  const draw = () => {
    root.innerHTML = '';
    const top = el('div', 'bar-top');
    top.append(el('div', '', `<h2>${lift ? 'Materialaufzug' : 'Lagerplatz'}</h2><p class="mute">Material für ${PHASE_NAME[gw]}. Ein Klick nimmt ein Bündel mit.</p>`));
    const r = el('div', 'tabs'); r.append(btn('Alles zurücklegen', () => { g.st.belt = {}; g.onChange(); draw(); }), btn('Weiter bauen', close, 'main')); top.append(r); root.append(top);
    const ld = g.load(); root.append(el('p', '', `Traglast ${de(ld, 1)} von ${CARRY}`), el('div', 'load', `<i style="width:${(ld / CARRY) * 100}%"></i>`), el('p'));
    const grid = el('div', 'depot'), items: Item[] = [];
    for (const i of BELTS[gw]) { const k = USES[i] ?? i; if (!ITEMS[k].tool && !items.includes(k)) items.push(k); }
    if (!items.length) grid.append(el('p', 'mute', gw === 'abbau' ? 'Beim Abbau wandern alle Teile von selbst zurück auf den Stapel.' : 'Für diesen Schritt brauchst du kein Material.'));
    for (const i of items) {
      const inf = ITEMS[i], c = g.st.belt[i] ?? 0, d = el('div', 'dep', `<b>${inf.name}</b><span class="n">${c}</span><small>${inf.bulk ? `Gewicht ${de(inf.bulk, 1)}` : 'passt an den Gürtel'}</small>`), b = el('div', 'b');
      b.append(btn(`+ ${inf.pack}`, () => { say(g.take(i)); draw(); }), btn('voll', () => { let res = g.take(i); say(res); while (res.ok) res = g.take(i); draw(); }), btn('zurück', () => { g.putBack(i); draw(); }, '', !c)); d.append(b); grid.append(d);
    }
    root.append(grid);
  };
  draw(); return root;
}

export function electricPanel(g: Game, say: (r: Result) => void, close: () => void): HTMLElement {
  const root = el('div', 'sheet'); let wire: Wire | null = null, end: string | null = null, read: Reading | null = null;
  const act = (r: Result) => { say(r); draw(); };
  const draw = () => {
    const st = g.st, e = st.el, us = usedSides(g.h, st); root.innerHTML = '';
    const top = el('div', 'bar-top'); top.append(el('div', '', `<h2>Zählerschrank und Wechselrichter</h2><p class="mute">Erst freischalten, sichern und prüfen, dann anklemmen. Danach messen, AC einschalten und zuletzt DC.</p>`), btn('Schließen', close, 'main')); root.append(top);
    const grid = el('div', 'elec');
    const a = el('div', 'box', '<h3>Zählerschrank (AC)</h3>');
    const row = (label: string, b: HTMLElement) => { const r = el('div', 'sw', `<span>${label}</span>`); r.append(b); return r; };
    a.append(row(`<span class="led ${e.mainOn ? 'r' : 'g'}"></span>Hauptschalter ${e.mainOn ? 'ein' : 'aus'}`, btn(e.mainOn ? 'Ausschalten' : 'Einschalten', () => act(electric.main(g)))),
      row(`<span class="led ${e.locked ? 'g' : ''}"></span>${e.locked ? 'Gesichert' : 'Nicht gesichert'}`, btn(e.locked ? 'Sicherung lösen' : 'Gegen Einschalten sichern', () => act(electric.lock(g)))),
      row(`<span class="led ${e.tested ? 'g' : ''}"></span>Spannungsfreiheit ${e.tested ? 'festgestellt' : 'nicht geprüft'}`, btn('Prüfen', () => act(electric.test(g)))));
    a.append(el('p', 'mute', 'Ader des Wechselrichters wählen, dann Klemme anklicken.'));
    const w = el('div', 'term'); for (const k of WIRES) { const used = e.wires[k], b = btn(k, () => { wire = wire === k ? null : k; draw(); }, wire === k ? 'sel' : ''); b.style.borderColor = WIRE_COLOR[k]; b.style.boxShadow = `inset 0 -6px ${WIRE_COLOR[k]}`; b.title = WIRE_NAME[k]; b.setAttribute('aria-label', `Ader ${WIRE_NAME[k]}${used ? `, auf Klemme ${used}` : ''}`); b.textContent = WIRE_NAME[k]; b.style.fontSize = '13px'; w.append(b); } a.append(w);
    const tt = el('div', 'term'); for (const k of WIRES) { const on = WIRES.find((x) => e.wires[x] === k), b = btn(on ? `${k} ●` : k, () => { if (!wire) { say({ ok: false, msg: 'Wähle erst eine Ader.', sound: 'no' }); return; } const r = electric.wire(g, wire, k); wire = null; act(r); }); if (on) b.style.background = WIRE_COLOR[on]; tt.append(b); } a.append(tt); grid.append(a);
    const d = el('div', 'box', `<h3>Wechselrichter (DC)</h3><p class="mute">${st.parts.inverter ? 'Leitungsende wählen, dann Buchse anklicken.' : 'Der Wechselrichter hängt noch nicht an der Wand.'}</p>`);
    const ends = el('div', 'dc'); for (const s of us) for (const p of ['+', '-']) { const k = `${s}${p}`, lab = !!st.parts[`label:${s}:${p}`]; ends.append(btn(`${lab ? `${g.h.sideNames[s]} ${p === '+' ? 'Plus' : 'Minus'}` : 'Leitung ohne Schild'}${e.dc[k] ? ` in ${e.dc[k]}` : ''}`, () => { end = end === k ? null : k; draw(); }, end === k ? 'sel main' : '')); } d.append(ends);
    const so = el('div', 'dc'); for (const k of us.length > 1 ? ['DC1+', 'DC1-', 'DC2+', 'DC2-'] : ['DC1+', 'DC1-']) { const on = Object.keys(e.dc).find((x) => e.dc[x] === k); so.append(btn(`Buchse ${k.replace('-', '−')}${on ? ' ●' : ''}`, () => { if (!end) { say({ ok: false, msg: 'Wähle erst ein Leitungsende.', sound: 'no' }); return; } const r = electric.dc(g, end, k); end = null; act(r); })); } d.append(so);
    d.append(row(`<span class="led ${e.dcOn ? 'g' : ''}"></span>DC-Trennschalter ${e.dcOn ? 'ein' : 'aus'}`, btn(e.dcOn ? 'Ausschalten' : 'Einschalten', () => act(electric.dcSwitch(g)))), row(`<span class="led ${st.power ? 'g' : e.dcOn ? 'r' : ''}"></span>${st.power ? `Einspeisung ${de(parts440(g) * 0.93, 2)} kW` : 'Keine Einspeisung'}`, el('span'))); grid.append(d);
    const m = el('div', 'box', '<h3>Messgerät</h3>'); m.append(el('div', 'read', read ? `${read.value}<small>${read.label}. ${read.hint ?? ''}</small>` : '---<small>Messung wählen</small>'));
    for (const s of us) { m.append(el('p', 'mute', `<br>${g.h.sideNames[s]}${polarity(st, s) ? '' : ' (nicht angeschlossen)'}`)); const b = el('div', 'tabs'); for (const [k, t] of [['voc', 'Leerlaufspannung'], ['isc', 'Kurzschlussstrom'], ['riso', 'Isolation']] as const) b.append(btn(`${e.meas[`${k}:${s}`] ? '✓ ' : ''}${t}`, () => { read = electric.measure(g, s, k); draw(); })); m.append(b); }
    m.append(btn(`${e.meas.pe ? '✓ ' : ''}Schutzleiter`, () => { read = electric.pe(g); draw(); })); grid.append(m);
    root.append(grid);
  };
  draw(); return root;
}
const parts440 = (g: Game): number => Object.values(g.st.parts).filter((p) => p.item === 'module').length * 0.44;

export function finishPanel(g: Game, start: () => void, close: () => void): HTMLElement {
  const root = el('div', 'sheet rep'), open: Phase[] = (['geruest', 'haken', 'schienen', 'module', 'elektrik', 'abbau'] as Phase[]).filter((p) => (p === 'geruest' ? !g.st.wasReleased : tasks(g.h, g.st, p).some((t) => t.have < t.need)));
  const ready = g.st.power;
  root.append(el('h2', '', 'Abnahme'), el('p', '', ready ? 'Bei der Abnahme wird alles geprüft, auch das, was unter den Modulen liegt. Ein Regentest zeigt undichte Stellen.' : 'Für die Abnahme muss die Anlage am Netz sein.'));
  if (open.length) root.append(el('p', 'mute', `Noch offen: ${open.map((p) => PHASE_NAME[p]).join(', ')}. ${ready ? 'Du kannst trotzdem abnehmen lassen, das kostet Punkte.' : ''}`));
  const b = el('div', 'tabs'); b.append(btn('Weiter bauen', close), btn('Abnahme starten', start, 'main', !ready)); root.append(b);
  return root;
}
export function reportPanel(g: Game, r: Report, menu: () => void, stay: () => void): HTMLElement {
  const root = el('div', 'sheet rep');
  root.append(el('h1', '', r.reached ? 'Anlage abgenommen' : 'Abnahme nicht bestanden'), el('p', '', `<span class="stars" style="font-size:34px">${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}</span><br>${r.modules} Module, ${fmtKwp(r.modules)}. Bauzeit ${clock(g.st.time)}, geplant waren ${g.h.parMinutes} Minuten.`));
  const s = el('div', 'score'); for (const [k, v] of [['Sicherheit', r.safety], ['Qualität', r.quality], ['Material', r.material], ['Bauzeit', r.time]] as const) s.append(el('div', '', `${k}<b>${v}</b>`)); root.append(s);
  root.append(el('p', '', r.leaks.length ? `Regentest: ${r.leaks.length} undichte Stellen, auf dem Dach blau markiert.` : 'Regentest: Das Dach ist dicht.'));
  if (r.issues.length) { root.append(el('h3', '', 'Mängel')); const l = el('ul', 'iss'); for (const i of r.issues) l.append(el('li', '', `<span>${i.text}</span><span class="mute">${{ safety: 'Sicherheit', quality: 'Qualität', material: 'Material' }[i.cat]}</span>`)); root.append(l); } else root.append(el('p', '', 'Keine Mängel. Saubere Arbeit.'));
  const b = el('div', 'tabs'); b.append(btn('Nachbessern', stay), btn('Zur Hausauswahl', menu, 'main')); root.append(b);
  return root;
}
