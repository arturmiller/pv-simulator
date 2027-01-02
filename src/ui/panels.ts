import { BELTS, ITEMS, PHASE_NAME, USES } from '../sim/catalog';
import { electric, polarity, usedSides, WIRE_COLOR, WIRE_NAME, WIRES, type Reading } from '../sim/electric';
import type { Game } from '../sim/game';
import { CABINET_STEPS, cabinetStep } from '../sim/guide';
import { fmtKwp } from '../sim/houses';
import { tasks, type Report } from '../sim/rules';
import type { Item, Phase, Result, Wire } from '../sim/types';
import { delivered, STOCKED } from '../sim/yard';
import { btn, clock, de, el } from './dom';

/** Übersicht: was wo liegt. Nehmen kann man hier nichts, das geht nur auf der Baustelle. */
export function stockPanel(g: Game, gw: Phase, close: () => void): HTMLElement {
  const root = el('div', 'sheet'), top = el('div', 'bar-top');
  top.append(el('div', '', `<h2>Materialübersicht</h2><p class="mute">Nimm Material im Lager mit Linksklick vom Stapel, Rechtsklick legt es zurück. Alles fürs Dach fährt mit dem Aufzug hoch.</p>`), btn('Weiter bauen', close, 'main'));
  root.append(top);
  const now = new Set(BELTS[gw].map((i) => USES[i] ?? i)), need = delivered(g.h, g.st), all = STOCKED.filter((i) => g.h.sides.some((s) => need[s][i]) || g.where(i).belt);
  const table = (title: string, l: Item[]) => {
    if (!l.length) return;
    root.append(el('h3', '', title), el('table', 'stock', `<tr><th>Material</th><th>Lager</th><th>Schlitten</th><th>Ladebühne</th><th>Bei dir</th></tr>${l.map((i) => { const w = g.where(i); return `<tr><td>${ITEMS[i].name}</td>${[w.stock, w.load, w.top, w.belt].map((n) => `<td class="${n ? '' : 'zero'}">${n}</td>`).join('')}</tr>`; }).join('')}`));
  };
  if (!all.length) root.append(el('p', '', 'Das Lager ist noch leer. Der Transporter liefert, sobald dein Bauplan steht.'));
  table(`Für ${PHASE_NAME[gw]}`, all.filter((i) => now.has(i))); table('Übriges Material', all.filter((i) => !now.has(i)));
  return root;
}

/** Zählerschrank: links der nächste Handgriff mit Begründung, rechts die Geräte. Was dran ist, leuchtet grün. */
export function electricPanel(g: Game, say: (r: Result) => void, close: () => void): HTMLElement {
  const root = el('div', 'sheet cabinet'); let wire: Wire | null = null, read: Reading | null = null, last: Result | null = null, shown = '';
  const act = (r: Result) => { say(r); last = r; draw(); };
  const draw = () => {
    const st = g.st, e = st.el, us = usedSides(g.h, st), y = root.scrollTop, now = cabinetStep(g.h, st, wire); root.innerHTML = '';
    const mark = <T extends HTMLElement>(id: string, b: T): T => { if (id === now.hot) { b.classList.add('next'); b.setAttribute('aria-describedby', 'now'); } return b; };
    const guide = el('div', 'guide'), list = el('ol', 'steps');
    CABINET_STEPS.forEach((t, i) => { const k = i + 1, done = k < now.n, li = el('li', done ? 'done' : k === now.n ? 'on' : '', `<i>${done ? '✓' : k}</i><span>${t}</span>`); if (k === now.n) li.setAttribute('aria-current', 'step'); list.append(li); });
    const card = el('div', `now${now.n === 9 ? ' good' : now.n === 0 ? ' wait' : ''}`, `<small>${now.n === 0 ? 'Noch nicht dran' : now.n === 9 ? 'Geschafft' : `Schritt ${now.n} von ${CABINET_STEPS.length}`}</small><h3>${now.title}</h3><p>${now.what}</p><p class="mute">${now.why}</p>`); card.id = 'now';
    if (last?.msg) { const m = el('p', `said ${last.ok ? 'good' : 'bad'}`, last.msg); m.setAttribute('role', 'status'); card.append(m); }
    const head = el('div', 'bar-top'); head.append(el('h2', '', 'Zählerschrank'), mark('close', btn('Schließen', close, now.hot === 'close' ? 'main' : '')));
    guide.append(head, list, card); root.append(guide);
    const grid = el('div', 'elec');
    const a = el('div', 'box', '<h3>Zählerschrank</h3>');
    const row = (label: string, b: HTMLElement) => { const r = el('div', 'sw', `<span>${label}</span>`); r.append(b); return r; };
    a.append(row(`<span class="led ${e.mainOn ? 'r' : 'g'}"></span>Hauptschalter ${e.mainOn ? 'ein' : 'aus'}`, mark('main', btn(e.mainOn ? 'Ausschalten' : 'Einschalten', () => act(electric.main(g))))),
      row(`<span class="led ${e.locked ? 'g' : ''}"></span>${e.locked ? 'Gesichert' : 'Nicht gesichert'}`, mark('lock', btn(e.locked ? 'Sicherung lösen' : 'Sichern', () => act(electric.lock(g))))),
      row(`<span class="led ${e.tested ? 'g' : ''}"></span>${e.tested ? 'Spannung geprüft: 0 V' : 'Spannung nicht geprüft'}`, mark('test', btn('Prüfen', () => act(electric.test(g))))));
    a.append(el('p', 'cap', 'Adern vom Wechselrichter'));
    const w = el('div', 'term wires'); for (const k of WIRES) { const used = e.wires[k], b = mark(`wire:${k}`, btn(WIRE_NAME[k], () => { wire = wire === k ? null : k; last = null; draw(); }, wire === k ? 'sel' : '')); b.style.boxShadow = `inset 0 -8px ${WIRE_COLOR[k]}`; b.setAttribute('aria-label', `Ader ${WIRE_NAME[k]}${used ? `, auf Klemme ${used}` : ''}`); if (used) b.append(el('small', '', `auf ${used}`)); w.append(b); } a.append(w);
    a.append(el('p', 'cap', 'Klemmen im Zählerschrank'));
    const tt = el('div', 'term'); for (const k of WIRES) { const on = WIRES.find((x) => e.wires[x] === k), b = mark(`term:${k}`, btn(k, () => { if (!wire) { act({ ok: false, msg: 'Wähle erst eine Ader.', sound: 'no' }); return; } const r = electric.wire(g, wire, k); wire = null; act(r); })); b.setAttribute('aria-label', `Klemme ${k}${on ? `, belegt mit ${WIRE_NAME[on]}` : ', frei'}`); if (on) { b.style.background = WIRE_COLOR[on]; b.style.color = on === 'L3' || on === 'PE' ? '#10161b' : '#fff'; } tt.append(b); } a.append(tt); grid.append(a);
    const m = el('div', 'box', '<h3>Messgerät</h3>'); m.append(el('div', 'read', read ? `${read.value}<small>${read.label}. ${read.hint ?? ''}</small>` : '---<small>Noch nichts gemessen</small>'));
    for (const s of us) { m.append(el('p', 'cap', `${g.h.sideNames[s]}${polarity(st, s) ? '' : ' (nicht angeschlossen)'}`)); const b = el('div', 'tabs'); for (const [k, t] of [['voc', 'Leerlaufspannung'], ['isc', 'Kurzschlussstrom'], ['riso', 'Isolation']] as const) b.append(mark(`meas:${k}:${s}`, btn(`${e.meas[`${k}:${s}`] ? '✓ ' : ''}${t}`, () => { read = electric.measure(g, s, k); last = { ok: read.good, msg: `${read.value}. ${read.hint ?? ''}` }; draw(); }))); m.append(b); }
    m.append(el('p', 'cap', 'Erdung'), mark('meas:pe', btn(`${e.meas.pe ? '✓ ' : ''}Schutzleiter`, () => { read = electric.pe(g); last = { ok: read.good, msg: `${read.value}. ${read.hint ?? ''}` }; draw(); }))); grid.append(m);
    const d = el('div', 'box', `<h3>Wechselrichter</h3><p class="mute">${st.parts.inverter ? 'Die Kabel vom Dach steckst du draußen unten am Wechselrichter ein.' : 'Der Wechselrichter hängt noch nicht an der Wand.'}</p>`);
    for (const s of us) for (const p of ['+', '-']) { const on = e.dc[`${s}${p}`]; d.append(el('div', 'sw', `<span><span class="led ${on ? 'g' : ''}"></span>${us.length > 1 ? `${g.h.sideNames[s]} ` : ''}${p === '+' ? 'Plus' : 'Minus'}</span><span>${on ? `steckt in ${on.replace('-', '−')}` : 'nicht angeschlossen'}</span>`)); }
    d.append(row(`<span class="led ${e.dcOn ? 'g' : ''}"></span>DC-Trennschalter ${e.dcOn ? 'ein' : 'aus'}`, mark('dc', btn(e.dcOn ? 'Ausschalten' : 'Einschalten', () => act(electric.dcSwitch(g))))), row(`<span class="led ${st.power ? 'g' : e.dcOn ? 'r' : ''}"></span>${st.power ? `Einspeisung ${de(parts440(g) * 0.93, 2)} kW` : 'Keine Einspeisung'}`, el('span'))); grid.append(d);
    root.append(grid); root.scrollTop = y;
    // Auf kleinen Bildschirmen zum nächsten Bedienteil rollen, aber nur wenn sich der Schritt geändert hat
    if (now.hot !== shown) { shown = now.hot; requestAnimationFrame(() => grid.querySelector('.next')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); }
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
