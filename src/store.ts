import type { State } from './sim/types';
import { mode } from './ui/mode';

const K = 'pvsim:';
const get = (k: string): string | null => { try { return localStorage.getItem(K + k); } catch { return null; } };
const set = (k: string, v: string): boolean => { try { localStorage.setItem(K + k, v); return true; } catch { return false; } };

export interface Settings { sound: boolean; sens: number; quality: 'hoch' | 'niedrig' }
export const store = {
  save: (st: State): boolean => set(`save:${st.house}:${st.mode}`, JSON.stringify(st)),
  load(house: string, mode: State['mode']): State | null { const s = get(`save:${house}:${mode}`); if (!s) return null; try { const o = JSON.parse(s) as State; return o.v === 1 ? o : null; } catch { return null; } },
  clear(house: string, mode: State['mode']): void { try { localStorage.removeItem(`${K}save:${house}:${mode}`); } catch { /* kein Speicher */ } },
  best: (house: string): number => Number(get(`best:${house}`) ?? 0),
  setBest(house: string, stars: number): void { if (stars > store.best(house)) set(`best:${house}`, String(stars)); },
  settings(): Settings { const d: Settings = { sound: true, sens: 1, quality: mode.touch ? 'niedrig' : 'hoch' }; try { return { ...d, ...JSON.parse(get('settings') ?? '{}') }; } catch { return d; } },
  setSettings: (s: Settings): boolean => set('settings', JSON.stringify(s)),
};

/** Bietet eine Datei zum Speichern an. Eingebettete Vorschauen blockieren Downloads per Link und stellen dafür eine eigene Funktion bereit. */
interface Host { use(name: 'downloads'): Promise<{ save(f: { filename: string; data: string }): Promise<unknown> } | null> }
export async function saveFile(filename: string, data: string): Promise<string> {
  const host = (globalThis as { claude?: Host }).claude;
  try {
    if (host) { const d = await host.use('downloads'); if (!d) return 'Nicht gespeichert: Hier sind keine Downloads möglich.'; await d.save({ filename, data }); return 'Spielstand gespeichert'; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000); return 'Spielstand gespeichert';
  } catch { return 'Nicht gespeichert: Der Download wurde abgelehnt.'; }
}
