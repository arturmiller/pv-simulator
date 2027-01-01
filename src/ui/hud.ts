import { CARRY, ITEMS, PHASE_NAME, USES } from '../sim/catalog';
import type { Game } from '../sim/game';
import { fmtKwp } from '../sim/houses';
import { phaseOf, tasks } from '../sim/rules';
import { parts } from '../sim/slots';
import type { Item, Phase } from '../sim/types';
import { Icons } from '../view/icons';
import { clock, de, el, key } from './dom';
import { hint, mode } from './mode';

export class Hud {
  readonly root = el('div', 'hud');
  private cross = el('div', 'cross'); private aim = el('div', 'aim'); private tasksEl = el('div', 'tasks'); private info = el('div', 'info');
  private held = el('div', 'held'); private bag = el('div', 'bag'); private toastEl = el('div', 'toast'); private gauge = el('div', 'gauge'); private fadeEl = el('div', 'fade'); private gog = el('div', 'goggles');
  private last = { aim: '', gauge: '', held: '', bag: '', tasks: '', info: '' };
  private icons = new Icons(); private bagUntil = 0; private hintUntil = 0; private shown = '';
  /** Am Handy: Teil im Inventar angetippt */
  onPick: (i: Item) => void = () => {};
  constructor() {
    this.tasksEl.addEventListener('click', () => this.tasksEl.classList.toggle('full'));
    this.held.addEventListener('click', () => this.openBag(9000));
    this.bag.addEventListener('click', (e) => { const s = (e.target as HTMLElement).closest<HTMLElement>('[data-item]'); if (s) this.onPick(s.dataset.item as Item); this.closeBag(); });
    this.toastEl.setAttribute('role', 'status'); this.root.append(this.gog, this.cross, this.aim, this.tasksEl, this.info, this.held, this.bag, this.toastEl, this.gauge, this.fadeEl); this.gauge.hidden = true; }
  private set(k: keyof Hud['last'], e: HTMLElement, html: string): void { if (this.last[k] !== html) { this.last[k] = html; e.innerHTML = hint(html); } }
  toast(msg: string, kind: '' | 'bad' | 'good' = ''): void {
    if (!msg) return; msg = hint(msg);
    if (this.toastEl.lastElementChild?.textContent === msg) this.toastEl.lastElementChild.remove();
    const d = el('div', kind); d.textContent = msg; this.toastEl.append(d);
    while (this.toastEl.children.length > 3) this.toastEl.firstElementChild!.remove();
    setTimeout(() => d.remove(), Math.max(2600, msg.length * 75));
  }
  fade(text: string): void { this.fadeEl.textContent = text; this.fadeEl.classList.add('on'); setTimeout(() => this.fadeEl.classList.remove('on'), 1500); }
  aimAt(state: '' | 'hit' | 'err', html: string): void { this.cross.className = `cross ${state}`; this.set('aim', this.aim, html); }
  showGauge(html: string | null): void { this.gauge.hidden = html === null; if (html !== null) this.set('gauge', this.gauge, html); }
  /** Klappt das Inventar kurz auf */
  openBag(ms = 2600): void { this.bagUntil = performance.now() + ms; }
  get bagOpen(): boolean { return performance.now() < this.bagUntil; }
  /** Nach einem Wechsel der Bedienart alle Hinweise neu schreiben */
  rewrite(): void { for (const k in this.last) this.last[k as keyof Hud['last']] = ''; }
  closeBag(): void { this.bagUntil = 0; }
  crossVisible(v: boolean): void { this.cross.style.display = v ? '' : 'none'; }
  update(g: Game, gw: Phase, tool: Item, coach: string): void {
    const st = g.st, ph = phaseOf(g.h, st), list = tasks(g.h, st, gw);
    this.set('tasks', this.tasksEl, `<h2>${PHASE_NAME[gw]}</h2><p>${coach}</p><ul>${list.map((t) => `<li class="${t.have >= t.need ? 'done' : ''}"><span>${t.label}</span>${t.need === 1 ? `<b>${t.have ? 'erledigt' : 'offen'}</b>` : `<b>${t.have} / ${t.need}</b>`}</li>`).join('')}</ul>${ph !== gw ? `<p style="margin:8px 0 0">An der Reihe: ${PHASE_NAME[ph]} (${key('T')} wechselt)</p>` : ''}`);
    const n = parts(st, 'module').length;
    this.set('info', this.info, `<b>${fmtKwp(n)}</b>${st.mode === 'frei' ? '' : ` von ${fmtKwp(g.h.target)}`}<br>Bauzeit ${clock(st.time)}<br><span class="ppe ${st.ppe ? 'on' : ''}">Schutzausrüstung ${st.ppe ? 'an' : 'aus'} ${key('H')}</span>`);
    this.inventory(g, gw, tool);
    this.gog.classList.toggle('on', st.ppe);
  }
  /** Unten rechts steht nur, was man in der Hand hat. Die Leiste mit allem Mitgeführten erscheint beim Wechseln. */
  private inventory(g: Game, gw: Phase, tool: Item): void {
    const st = g.st, now = performance.now(), crate = st.site.carry, open = now < this.bagUntil, pic = (i: Item) => { const u = this.icons.get(i, g.h.tile); return u ? `<img src="${u}" alt="">` : ''; };
    // Ein Werkzeug zeigt sein Verbrauchsmaterial wie Munition. Bei den Modulen zieht der Schlüssel nur Klemmen fest.
    const ammo = (i: Item): Item | undefined => (ITEMS[i].tool ? (gw === 'module' ? undefined : USES[i]) : i);
    const num = (i: Item) => { const m = ammo(i), c = m ? g.count(m) : 0; return m ? `<u class="${c ? '' : 'zero'}">${c}</u>` : ''; };
    const m = ammo(tool), none = !!m && g.count(m) < 1, tile = !!st.hand && tool !== 'flex';
    const name = crate ? `Kiste ${ITEMS[crate.item].name}` : tile ? 'Dachpfanne' : ITEMS[tool].name;
    if (this.shown !== name) { this.shown = name; this.hintUntil = now + 7000; }
    const hint = crate ? 'Beide Hände voll. Bring sie zum Aufzug.' : none ? `<span class="none">${m === tool ? 'Nichts dabei.' : `Keine ${ITEMS[m].name} dabei.`} ${g.whereText(m)}</span>` : now < this.hintUntil ? (tile ? 'Auf die offene Stelle einsetzen, sonst ablegen' : ITEMS[tool].hint) : '';
    const load = g.load(), weight = load ? `<div class="load" title="Traglast"><span>Traglast ${de(load, load % 1 ? 1 : 0)} / ${CARRY}</span><i><b style="width:${Math.min(100, (load / CARRY) * 100)}%"></b></i></div>` : '';
    this.held.classList.toggle('away', open);
    this.set('held', this.held, `<div class="pic ${none && !crate && !tile ? 'empty' : ''}">${pic(crate ? crate.item : tile ? 'tile' : tool)}${crate ? `<u>${crate.n}</u>` : tile ? '' : num(tool)}</div><b>${name}</b>${m && m !== tool && !none && !crate && !tile ? `<small>${ITEMS[m].name}</small>` : ''}${hint ? `<p>${hint}</p>` : ''}${weight}`);
    this.bag.classList.toggle('open', open);
    if (!open) return;
    const kit = g.kit(gw), spare = g.spare(gw);
    this.set('bag', this.bag, `<p class="hint"><b>${ITEMS[tool].name}</b><br>${none ? `<span class="none">${m === tool ? 'Nichts dabei.' : `Keine ${ITEMS[m].name} dabei.`} ${g.whereText(m)}</span>` : ITEMS[tool].hint}</p><div class="row">${kit.map((i, k) => `<div data-item="${i}" class="slot ${i === tool ? 'sel' : ''}${k && !ITEMS[i].tool && ITEMS[kit[k - 1]].tool ? ' first' : ''}">${k < 10 && !mode.touch ? `<i>${(k + 1) % 10}</i>` : ''}${num(i)}${pic(i)}<span>${ITEMS[i].short}</span></div>`).join('')}</div>${spare.length ? `<p class="spare">Auch dabei: ${spare.map((i) => `${st.belt[i]} × ${ITEMS[i].name}`).join(', ')}</p>` : ''}${weight}`);
  }
}
