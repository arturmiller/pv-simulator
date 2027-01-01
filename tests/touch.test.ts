import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ITEMS } from '../src/sim/catalog';
import { touchText } from '../src/ui/mode';

const LEFT = /Maus|[Kk]lick(?!t)|Umschalt|[↑↓]|\b[Mm]it [A-Z]\b/;
describe('Hinweise für Touch', () => {
  it('übersetzt Maus und Tasten', () => {
    expect(touchText('Klick auf den Stapel. Rechtsklick legt zurück')).toBe('Tipp auf den Stapel. ↩\uFE0E legt zurück');
    expect(touchText('Spindel anvisieren, mit dem Mausrad oder ↑ ↓ drehen')).toBe('Spindel anvisieren, mit ▲ ▼ drehen');
    expect(touchText('Traufkante. Mit E steigst du aufs Gerüst ab.')).toBe('Traufkante. Mit der gelben Taste steigst du aufs Gerüst ab.');
    expect(touchText('Aufmaß fertig. Öffne mit B den Bauplan.')).toBe('Aufmaß fertig. Öffne über ☰ den Bauplan.');
  });
  it('lässt das Einrastgeräusch stehen', () => { expect(touchText('Klick')).toBe('Klick'); expect(touchText('es hat nicht geklickt')).toBe('es hat nicht geklickt'); });
  it('hinterlässt in den Spielregeln keine Maus- oder Tastenhinweise', () => {
    for (const i of Object.values(ITEMS)) expect(touchText(i.hint)).not.toMatch(LEFT);
    for (const f of readdirSync('src/sim')) for (const [, s] of readFileSync(`src/sim/${f}`, 'utf8').matchAll(/'([^'\n]*)'/g)) if (s !== 'Klick') expect(touchText(s)).not.toMatch(LEFT);
  });
});
