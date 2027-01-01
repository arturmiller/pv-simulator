import { hint, mode } from './mode';

/** Hinweise im HTML erscheinen passend zur Bedienart, siehe `mode.ts` */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = hint(html); return e;
}
export function btn(text: string, on: () => void, cls = '', disabled = false): HTMLButtonElement {
  const b = el('button', cls); b.textContent = text; b.disabled = disabled; b.type = 'button'; b.onclick = on; return b;
}
/** Taste im Hinweistext. Am Handy liegen die meisten Tasten im Menü. */
const TOUCH_KEY: Record<string, string> = { X: 'Nächstes Teil', E: 'Gelbe Taste', B: '☰', F: '☰', H: '☰', N: '☰', T: '☰' };
export const key = (k: string): string => `<span class="key">${(mode.touch && TOUCH_KEY[k]) || k}</span>`;
export const de = (n: number, d = 2): string => n.toFixed(d).replace('.', ',');
export const clock = (s: number): string => { const m = Math.floor(s / 60); return `${Math.floor(m / 60) ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
