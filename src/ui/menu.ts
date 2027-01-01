import { BOARD_AT } from '../sim/board';
import { PHASE_NAME } from '../sim/catalog';
import { fmtKwp, HOUSES } from '../sim/houses';
import type { House, Phase, State } from '../sim/types';
import { store, type Settings } from '../store';
import { btn, el, key } from './dom';
import { BACK, mode } from './mode';

export interface MenuApi { start(house: string, mode: State['mode'], fresh: boolean, from?: Phase): void; settings: Settings; apply(): void; load(st: State): void }

/** Hausansicht als kleine Zeichnung mit Modulen */
function picture(h: House): string {
  const hh = h.wallH > 4 ? 34 : 20, w = 40 + h.L * 7, x = (200 - w) / 2, roof = 16 + (h.pitch - 30) * 0.9 + h.D * 1.6, y = 88 - hh, cols = Math.ceil(h.target / (h.target > 12 ? 2 : 2) / h.sides.length), mw = Math.min(11, (w - 26) / cols), g = h.obstacles.some((o) => o.kind === 'dormer');
  let m = ''; for (let r = 0; r < 2; r++) for (let c = 0; c < cols; c++) { const mx = 100 - (cols * mw) / 2 + c * mw; if (g && Math.abs(mx + mw / 2 - 100) < 17) continue; m += `<rect x="${mx + 0.6}" y="${y - roof * 0.86 + r * (roof * 0.38)}" width="${mw - 1.2}" height="${roof * 0.35}" fill="#12213d" stroke="#ffb81c" stroke-width=".7"/>`; }
  return `<svg viewBox="0 0 200 92" aria-hidden="true"><rect x="${x + 4}" y="${y}" width="${w - 8}" height="${hh}" fill="${h.wall}"/><path d="M${x - 4} ${y}h${w + 8}l-5 -${roof}h-${w - 2}z" fill="${h.tile}"/>${m}${g ? `<rect x="86" y="${y - roof * 0.7}" width="28" height="${roof * 0.55}" fill="${h.wall}"/><rect x="83" y="${y - roof * 0.78}" width="34" height="4" fill="#6e767d"/><rect x="91" y="${y - roof * 0.55}" width="18" height="${roof * 0.3}" fill="#54697a"/>` : ''}${h.obstacles.some((o) => o.kind === 'chimney') ? `<rect x="${x + w * 0.66}" y="${y - roof - 9}" width="9" height="${roof * 0.55}" fill="#9b4a36"/>` : ''}<path d="M0 88.5h200" stroke="#7c9a52" stroke-width="3"/></svg>`;
}
const ROWS = (): [string, string][] => [
  [`${key('W')} ${key('A')} ${key('S')} ${key('D')}`, `gehen, mit ${key('Umschalt')} schneller`],
  ['Maus', 'umsehen. Klick setzt ein Teil, gedrückt halten schraubt, bohrt oder schleift'],
  ['Rechtsklick', 'Teil ausbauen, Schraube lösen, Material zurücklegen'],
  ['Klick im Lager', 'Teil vom Stapel oder ganze Kiste nehmen. Am Aufzug: beladen, fahren, entladen'],
  [`Mausrad, ${key('←')} ${key('→')}, ${key('1')} … ${key('0')}`, `Inventar: wählen, was du dabeihast. Wasserwaage, Schiene und Schnur stellst du mit dem Rad oder ${key('↑')} ${key('↓')} ein`],
  [key('X'), 'nächstes nötiges Teil in die Hand nehmen'],
  [key('E'), 'Leiter, Dach, Bautafel, Zählerschrank'],
  [key('F'), 'Materialübersicht: was liegt wo'],
  ['Klick mit Dachpfanne', 'auf die offene Stelle einsetzen, sonst ablegen. Mit der Flex dreht sie sich von selbst um'],
  [key('H'), 'Schutzausrüstung an- und ablegen'],
  ['Klick auf die Bautafel', `Bauplan ansehen und zeichnen. Sie steht ${BOARD_AT}`],
  [key('P'), 'Planvorschau ein und aus'],
  [`${key('T')} ${key('Z')} ${key('N')}`, 'Gewerk wechseln, rückgängig, Abnahme'],
  [key('Esc'), 'Pause'],
];
const TOUCH_ROWS = (): [string, string][] => [
  ['Kreis links', 'gehen. Ganz nach außen geschoben läufst du schneller'],
  ['Wischen', 'umsehen'],
  ['Antippen', 'Teil nehmen oder setzen, genau dort, wo du hintippst'],
  ['Große Taste', 'dasselbe für das Ziel in der Bildmitte. Gedrückt halten schraubt, bohrt oder schleift'],
  [BACK, 'Teil ausbauen, Schraube lösen, Material zurücklegen'],
  ['Nächstes Teil', 'nimmt das nächste nötige Teil in die Hand'],
  ['Bild des Teils unten', 'Inventar: wählen, was du dabeihast'],
  ['Gelbe Taste', 'erscheint an Leiter, Dach, Bautafel und Zählerschrank'],
  ['▲ ▼', 'erscheinen bei Wasserwaage, Schiene und Schnur'],
  ['☰', 'Material, Planvorschau, Schutzausrüstung, Gewerk wechseln, rückgängig, Abnahme'],
  ['Aufgabenfeld', 'antippen zeigt alle Aufgaben'],
];
export const keys = (): string => `<div class="keys">${(mode.touch ? TOUCH_ROWS() : ROWS()).map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('')}</div>`;

/** Vollbild im Querformat. iPhones bieten das für Webseiten nicht an, dann fehlt der Knopf. */
export function fullscreenButton(after?: () => void): HTMLElement[] {
  const d = document.documentElement; if (!mode.touch || !d.requestFullscreen || document.fullscreenElement) return [];
  return [btn('Vollbild', () => { after?.(); void d.requestFullscreen().then(() => (screen.orientation as unknown as { lock?(o: string): Promise<void> }).lock?.('landscape')).catch(() => {}); })];
}

export function menuScreen(api: MenuApi): HTMLElement {
  const root = el('div', 'menu'), inn = el('div', 'in'); root.append(inn);
  inn.innerHTML = '<h1>PV-Simulator</h1><p class="lead">Du bekommst ein Haus und eine Leistung. Gerüst, Haken, Schienen, Module und Anschluss baust du Teil für Teil selbst.</p>';
  const cards = el('div', 'cards'); inn.append(cards);
  for (const h of HOUSES) {
    const s = store.load(h.id, 'auftrag'), best = store.best(h.id), c = el('div', 'card', `${picture(h)}<h2>${h.name}</h2><div class="kw">${fmtKwp(h.target)}</div><p>${h.text}</p>${best ? `<div class="stars" aria-label="${best} von 3 Sternen">${'★'.repeat(best)}${'☆'.repeat(3 - best)}</div>` : ''}`), b = el('div', 'btns');
    if (s) b.append(btn('Fortsetzen', () => api.start(h.id, 'auftrag', false), 'main'), btn('Neu', () => api.start(h.id, 'auftrag', true))); else b.append(btn('Auftrag annehmen', () => api.start(h.id, 'auftrag', true), 'main'));
    b.append(btn(store.load(h.id, 'frei') ? 'Frei weiterbauen' : 'Frei bauen', () => api.start(h.id, 'frei', !store.load(h.id, 'frei')))); c.append(b); cards.append(c);
  }
  const f = el('div', 'foot'); inn.append(f);
  f.append(el('b', '', 'Einzelnen Schritt üben'));
  const hs = el('select'), ps = el('select'); hs.setAttribute('aria-label', 'Haus'); ps.setAttribute('aria-label', 'Schritt');
  for (const h of HOUSES) { const o = el('option'); o.value = h.id; o.textContent = h.name; hs.append(o); }
  for (const p of ['haken', 'geruest', 'schienen', 'module', 'elektrik', 'abbau'] as Phase[]) { const o = el('option'); o.value = p; o.textContent = PHASE_NAME[p]; ps.append(o); }
  f.append(hs, ps, btn('Üben', () => api.start(hs.value, 'uebung', true, ps.value as Phase), 'main'), el('span', 'mute', 'Alles davor ist schon fertig gebaut.'));
  const g = el('div', 'foot'); inn.append(g);
  const snd = el('label', '', '<input type="checkbox"> Ton'); const ci = snd.querySelector('input')!; ci.checked = api.settings.sound; ci.onchange = () => { api.settings.sound = ci.checked; api.apply(); };
  const q = el('label', '', 'Grafik '), qs = el('select'); for (const k of ['hoch', 'niedrig']) { const o = el('option'); o.value = o.textContent = k; o.selected = k === api.settings.quality; qs.append(o); } qs.onchange = () => { api.settings.quality = qs.value as Settings['quality']; api.apply(); }; q.append(qs);
  const m = el('label', '', mode.touch ? 'Wischgefühl ' : 'Mausgefühl '), ms = el('input'); ms.type = 'range'; ms.min = '0.3'; ms.max = '2.5'; ms.step = '0.1'; ms.value = String(api.settings.sens); ms.oninput = () => { api.settings.sens = +ms.value; api.apply(); }; m.append(ms);
  const file = el('input'); file.type = 'file'; file.accept = '.json'; file.hidden = true;
  file.onchange = async () => { const t = await file.files?.[0]?.text(); try { const st = JSON.parse(t ?? '') as State; if (st.v !== 1 || !HOUSES.some((h) => h.id === st.house) || !st.parts) throw new Error(); api.load(st); } catch { msg.textContent = 'Diese Datei ist kein Spielstand des PV-Simulators.'; } };
  const msg = el('span', 'mute');
  g.append(snd, q, m, ...fullscreenButton(), btn('Spielstand laden', () => file.click()), file, msg);
  const k = el('details', 'foot'); k.innerHTML = '<summary style="cursor:pointer">Steuerung</summary><div></div>'; k.ontoggle = () => { k.lastElementChild!.innerHTML = keys(); }; inn.append(k);
  return root;
}
