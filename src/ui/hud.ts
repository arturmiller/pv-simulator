import { BELTS, CARRY, ITEMS, PHASE_NAME, USES } from '../sim/catalog';
import type { Game } from '../sim/game';
import { fmtKwp } from '../sim/houses';
import { phaseOf, tasks } from '../sim/rules';
import { parts } from '../sim/slots';
import type { Item, Phase } from '../sim/types';
import { clock, el, key } from './dom';

export class Hud {
  readonly root = el('div', 'hud');
  private cross = el('div', 'cross'); private aim = el('div', 'aim'); private tasksEl = el('div', 'tasks'); private info = el('div', 'info');
  private belt = el('div', 'belt'); private toastEl = el('div', 'toast'); private gauge = el('div', 'gauge'); private fadeEl = el('div', 'fade'); private gog = el('div', 'goggles');
  private last = { aim: '', gauge: '', belt: '', tasks: '', info: '' };
  constructor() { this.toastEl.setAttribute('role', 'status'); this.root.append(this.gog, this.cross, this.aim, this.tasksEl, this.info, this.belt, this.toastEl, this.gauge, this.fadeEl); this.gauge.hidden = true; }
  private set(k: keyof Hud['last'], e: HTMLElement, html: string): void { if (this.last[k] !== html) { this.last[k] = html; e.innerHTML = html; } }
  toast(msg: string, kind: '' | 'bad' | 'good' = ''): void {
    if (!msg) return;
    if (this.toastEl.lastElementChild?.textContent === msg) this.toastEl.lastElementChild.remove();
    const d = el('div', kind); d.textContent = msg; this.toastEl.append(d);
    while (this.toastEl.children.length > 3) this.toastEl.firstElementChild!.remove();
    setTimeout(() => d.remove(), Math.max(2600, msg.length * 75));
  }
  fade(text: string): void { this.fadeEl.textContent = text; this.fadeEl.classList.add('on'); setTimeout(() => this.fadeEl.classList.remove('on'), 1500); }
  aimAt(state: '' | 'hit' | 'err', html: string): void { this.cross.className = `cross ${state}`; this.set('aim', this.aim, html); }
  showGauge(html: string | null): void { this.gauge.hidden = html === null; this.belt.classList.toggle('busy', html !== null); if (html !== null) this.set('gauge', this.gauge, html); }
  crossVisible(v: boolean): void { this.cross.style.display = v ? '' : 'none'; }
  update(g: Game, gw: Phase, tool: Item, coach: string): void {
    const st = g.st, ph = phaseOf(g.h, st), list = tasks(g.h, st, gw);
    this.set('tasks', this.tasksEl, `<h2>${PHASE_NAME[gw]}</h2><p>${coach}</p><ul>${list.map((t) => `<li class="${t.have >= t.need ? 'done' : ''}"><span>${t.label}</span>${t.need === 1 ? `<b>${t.have ? 'erledigt' : 'offen'}</b>` : `<b>${t.have} / ${t.need}</b>`}</li>`).join('')}</ul>${ph !== gw ? `<p style="margin:8px 0 0">An der Reihe: ${PHASE_NAME[ph]} (${key('T')} wechselt)</p>` : ''}`);
    const n = parts(st, 'module').length;
    this.set('info', this.info, `<b>${fmtKwp(n)}</b>${st.mode === 'frei' ? '' : ` von ${fmtKwp(g.h.target)}`}<br>Bauzeit ${clock(st.time)}<br>Traglast ${String(g.load()).replace('.', ',')} / ${CARRY}<br><span class="ppe ${st.ppe ? 'on' : ''}">Schutzausrüstung ${st.ppe ? 'an' : 'aus'} ${key('H')}</span>`);
    const items = BELTS[gw], inf = ITEMS[tool];
    // Verbrauchsmaterial eines Werkzeugs steht als eigenes Feld ohne Ziffer daneben. Bei den Modulen zieht der Schlüssel nur Klemmen fest.
    const uses = (i: Item): Item | undefined => (gw === 'module' ? undefined : USES[i]);
    const num = (i: Item) => { const c = g.count(i); return `<u class="${c ? '' : 'zero'}">${c}</u>`; };
    const mat = ITEMS[tool].tool ? uses(tool) : tool, none = mat && !ITEMS[mat].tool && g.count(mat) < 1;
    this.set('belt', this.belt, `<p class="hint"><b>${inf.name}</b><br>${none ? `<span class="none">${ITEMS[mat].name}: nichts dabei. Nachschub gibt es am Lagerplatz${st.wasReleased ? ' oder Materialaufzug' : ''} ${key('F')}</span>` : inf.hint}</p><div class="row">${items.map((i, k) => {
      const m = uses(i);
      return `<div class="slot ${i === tool ? 'sel' : ''}">${k < 10 ? `<i>${(k + 1) % 10}</i>` : ''}${ITEMS[i].tool ? '' : num(i)}${ITEMS[i].short}</div>${m ? `<div class="slot use ${i === tool ? 'on' : ''}">${num(m)}${ITEMS[m].short}</div>` : ''}`;
    }).join('')}</div>`);
    this.gog.classList.toggle('on', st.ppe);
  }
}
