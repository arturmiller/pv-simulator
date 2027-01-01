/** Bedienart. Startet nach dem Hauptzeigegerät und folgt dann dem, was tatsächlich benutzt wird. */
export const mode = { touch: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches };

/** Zeichen auf der Taste zum Ausbauen und Zurücklegen, das angehängte Zeichen verhindert die Emoji-Darstellung */
export const BACK = '↩\uFE0E';

const WORDS: [RegExp, string][] = [
  // Tastenbuchstaben im Fließtext
  [/\bmit B\b/g, 'über ☰'], [/\bMit [NZ]\b/g, 'Über ☰'], [/\bN startet\b/g, '☰ startet'], [/\b([Mm])it E\b/g, '$1it der gelben Taste'],
  [/ \((?:E|1)\)/g, ''], [/\(H legt sie an\)/g, '(☰ legt sie an)'],
  // Mausrad und Pfeiltasten
  [/, mit Umschalt schneller/g, ', gedrückt halten geht schneller'], [/mit dem Mausrad oder /g, 'mit '], [/Mausrad oder /g, ''], [/ oder Mausrad/g, ''], [/↑/g, '▲'], [/↓/g, '▼'],
  // Maustasten
  [/linke Maustaste/g, 'große Taste'], [/Rechtsklick/g, BACK], [/mit Linksklick/g, 'durch Antippen'], [/Linksklick/g, 'Tippen'],
  [/\banklicken\b/g, 'antippen'], [/\bklicken\b/g, 'tippen'], [/\bklick\b/g, 'tipp'], [/\bKlick(?= (?:auf|im|unter|darauf)\b)/g, 'Tipp'], [/\bKlick\b/g, 'Tippen'],
];
/** Übersetzt Hinweise für Maus und Tastatur in die Touch-Bedienung. „Klick“ allein ist das Geräusch beim Einrasten. */
export const touchText = (s: string): string => (s === 'Klick' ? s : WORDS.reduce((t, [a, b]) => t.replace(a, b), s));
export const hint = (s: string): string => (mode.touch ? touchText(s) : s);
