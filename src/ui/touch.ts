import { btn, el } from './dom';
import { BACK } from './mode';

export interface TouchApi {
  look(dx: number, dy: number): void; tap(x: number, y: number): void; primary(down: boolean): void;
  secondary(): void; use(): void; next(): void; adjust(d: number, fast: boolean): void; menu(): void;
}
export interface TouchState { primary: string; ready: boolean; use: string | null; adjust: boolean; flex: boolean }
const STICK = 46;

/** Bedienung mit zwei Daumen: links gehen, rechts umsehen, große Taste für den Handgriff */
export class TouchControls {
  /** Wischfläche unter den Anzeigen */
  readonly pad = el('div', 'pad');
  readonly root = el('div', 'touch');
  /** Auslenkung des Laufsticks, -1 bis 1 */
  x = 0; y = 0;
  private stick = el('div', 'stick'); private knob = el('i');
  private main = el('button', 'act'); private back = el('button', 'small', BACK); private useB = el('button', 'use');
  private next = el('button', 'small next', 'Nächstes<br>Teil'); private adj = el('div', 'adj'); private menuB = btn('☰', () => this.api.menu(), 'burger');
  private timer = 0; private last = ''; private stickId: number | null = null;
  constructor(private api: TouchApi) {
    this.stick.append(this.knob); this.back.setAttribute('aria-label', 'Ausbauen, lösen, zurücklegen'); this.menuB.setAttribute('aria-label', 'Menü');
    const right = el('div', 'right'); right.append(this.useB, this.adj, this.next, this.back, this.main);
    this.root.append(this.stick, right, this.menuB);
    for (const e of [this.pad, this.root]) e.addEventListener('contextmenu', (v) => v.preventDefault());
    this.padEvents(); this.stickEvents();
    this.press(this.main, () => api.primary(true), () => api.primary(false));
    this.press(this.back, () => api.secondary()); this.press(this.useB, () => api.use()); this.press(this.next, () => api.next());
    for (const [t, d, name] of [['▲', 1, 'höher, länger'], ['▼', -1, 'tiefer, kürzer']] as const) {
      const b = el('button', 'small', t); b.setAttribute('aria-label', name); this.adj.append(b);
      this.press(b, () => { let n = 0; const go = () => { api.adjust(d, n > 22); this.timer = window.setTimeout(go, n++ ? 70 : 380); }; clearTimeout(this.timer); go(); }, () => clearTimeout(this.timer));
    }
  }
  private press(b: HTMLElement, down: () => void, up?: () => void): void {
    let id: number | null = null;
    b.addEventListener('pointerdown', (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; b.setPointerCapture(id); b.classList.add('on'); down(); });
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(k, (e) => { if (e.pointerId !== id) return; id = null; b.classList.remove('on'); up?.(); });
  }
  private padEvents(): void {
    let id: number | null = null, x = 0, y = 0, sx = 0, sy = 0, t = 0, moved = false;
    this.pad.addEventListener('pointerdown', (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; this.pad.setPointerCapture(id); x = sx = e.clientX; y = sy = e.clientY; t = performance.now(); moved = false; });
    this.pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      // Ein zitternder Finger soll beim Antippen nicht die Blickrichtung verreißen
      if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) < 8) return;
      if (moved) this.api.look(e.clientX - x, e.clientY - y);
      moved = true; x = e.clientX; y = e.clientY;
    });
    this.pad.addEventListener('pointerup', (e) => { if (e.pointerId !== id) return; id = null; if (!moved && performance.now() - t < 350) this.api.tap(e.clientX, e.clientY); });
    this.pad.addEventListener('pointercancel', (e) => { if (e.pointerId === id) id = null; });
  }
  private stickEvents(): void {
    const set = (e: PointerEvent) => {
      const r = this.stick.getBoundingClientRect(), a = (e.clientX - r.left - r.width / 2) / STICK, b = (e.clientY - r.top - r.height / 2) / STICK, n = Math.max(1, Math.hypot(a, b));
      this.x = a / n; this.y = b / n; this.knob.style.transform = `translate(${this.x * STICK}px,${this.y * STICK}px)`;
    };
    this.stick.addEventListener('pointerdown', (e) => { if (this.stickId !== null) return; e.preventDefault(); this.stickId = e.pointerId; this.stick.setPointerCapture(e.pointerId); set(e); });
    this.stick.addEventListener('pointermove', (e) => { if (e.pointerId === this.stickId) set(e); });
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.stick.addEventListener(k, (e) => { if (e.pointerId === this.stickId) this.release(); });
  }
  /** Alles loslassen, etwa wenn sich ein Fenster öffnet */
  release(): void { this.stickId = null; this.x = this.y = 0; this.knob.style.transform = ''; clearTimeout(this.timer); }
  /** Gehtempo nach Auslenkung: feinfühlig in der Mitte, am Anschlag im Laufschritt */
  get pace(): number { const n = Math.hypot(this.x, this.y); return n < 0.15 ? 0 : n > 0.97 ? 1.7 : 0.25 + 0.85 * n; }
  update(s: TouchState): void {
    const k = JSON.stringify(s); if (k === this.last) return; this.last = k;
    this.main.textContent = s.primary; this.main.classList.toggle('dim', !s.ready);
    this.useB.hidden = !s.use; this.useB.textContent = s.use ?? ''; this.adj.hidden = !s.adjust;
    for (const e of [this.next, this.back, this.stick]) e.hidden = s.flex;
  }
}
