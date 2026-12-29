import type { Item, Phase } from './types';

export interface ItemInfo {
  name: string; short: string;
  /** Werkzeuge werden nicht verbraucht */
  tool?: boolean;
  /** Traglast: man kann höchstens CARRY Punkte auf einmal tragen */
  bulk: number;
  /** So viele kommen je Klick vom Lagerplatz mit */
  pack: number; max: number;
  hint: string;
}
export const CARRY = 8;

const t = (name: string, short: string, hint: string): ItemInfo => ({ name, short, tool: true, bulk: 0, pack: 0, max: 0, hint });
const p = (name: string, short: string, bulk: number, pack: number, max: number, hint: string): ItemInfo => ({ name, short, bulk, pack, max, hint });

export const ITEMS: Record<Item, ItemInfo> = {
  hand: t('Hände', 'Hand', 'Linksklick: Dachpfanne nehmen, ablegen oder einsetzen'),
  tape: t('Laser-Maßband', 'Maßband', 'Messpunkte am Haus anvisieren und klicken'),
  pad: p('Lastverteilende Unterlage', 'Unterlage', 0.5, 4, 16, 'Unter jede Fußspindel gehört eine Unterlage'),
  spindle: p('Fußspindel', 'Spindel', 0.5, 4, 16, 'Auf die Unterlage stellen, danach mit der Wasserwaage einstellen'),
  level: t('Wasserwaage', 'Waage', 'Spindel anvisieren, mit dem Mausrad oder ↑ ↓ drehen'),
  frame: p('Vertikalrahmen 2,00 m', 'Rahmen', 2, 2, 4, 'Auf zwei Spindeln oder auf den Rahmen darunter stecken'),
  post: p('Schutzwandpfosten', 'Pfosten', 1, 2, 8, 'Kommt oben auf den äußeren Holm, trägt Geländer und Netz'),
  bolt: p('Bolzen', 'Bolzen', 0, 10, 60, 'Sichert jeden Steckstoß gegen Herausziehen'),
  ledger: p('Längsriegel', 'Riegel', 1, 2, 8, 'Verbindet die Rahmen am Fuß, einer je Feld'),
  diag: p('Diagonale', 'Diagonale', 1, 2, 8, 'Mindestens eine je Lage und angefangene fünf Felder'),
  deck: p('Belagboden', 'Belag', 1, 2, 8, 'Zwei Böden nebeneinander je Feld'),
  hatch: p('Durchstieg mit Leiter', 'Durchstieg', 2, 1, 4, 'Ersetzt in einem Feld je Lage die beiden Böden'),
  guard: p('Geländerholm', 'Holm', 0.5, 4, 16, 'Je Feld ein Zwischenholm und ein Geländerholm, auch an den Stirnseiten'),
  toe: p('Bordbrett', 'Bordbrett', 0.5, 4, 16, 'Unten am Belag, außen und an den Stirnseiten'),
  hammer: t('Bohrhammer', 'Bohrhammer', 'Ankerpunkt an der Wand anvisieren und gedrückt halten'),
  hole: p('Ankerloch', 'Loch', 0, 0, 0, ''),
  ring: p('Ringschraube', 'Ringschr.', 0, 6, 30, 'In das gebohrte Ankerloch drehen'),
  holder: p('Gerüsthalter', 'Halter', 0.5, 4, 16, 'Verbindet Ringschraube und Rahmen'),
  net: p('Schutznetz', 'Netz', 1, 2, 8, 'Zwischen zwei Schutzwandpfosten spannen'),
  sign: t('Prüfen und freigeben', 'Freigabe', 'Am Durchstieg unten klicken: Kontrollgang und Freigabeschild'),
  chalk: t('Kreide', 'Kreide', 'Dachpfannen markieren, zum Beispiel über den Sparren'),
  hook: p('Dachhaken', 'Haken', 0, 6, 30, 'In die offene Stelle auf den Sparren setzen'),
  shim: p('Holzplättchen 3 mm', 'Plättchen', 0, 10, 60, 'Unterfüttern, bis der Bügel rund 5 mm Luft hat'),
  driver: t('Akkuschrauber', 'Schrauber', 'Loch in der Grundplatte anvisieren, gedrückt halten bis zum Anschlag'),
  screw: p('Tellerkopfschraube 8 mm', 'Schrauben', 0, 20, 120, 'Wird mit dem Akkuschrauber gesetzt'),
  flex: t('Winkelschleifer', 'Flex', 'Klick auf eine abgelegte Pfanne: aufnehmen, umdrehen und die Nase ausschleifen'),
  tile: p('Ersatzpfanne', 'Ersatzpf.', 0.5, 1, 4, 'Linksklick: Ersatzpfanne in die Hand nehmen'),
  rail: p('Montageschiene 3,30 m', 'Schiene', 2, 2, 4, 'Mausrad oder ↑ ↓: ablängen. Klick: auf die Haken legen'),
  joiner: p('Schienenverbinder', 'Verbinder', 0, 4, 20, 'An jeden Schienenstoß'),
  wrench: t('Drehmomentschlüssel', 'Drehmo', 'Gedrückt halten und im grünen Bereich loslassen'),
  tbolt: p('Hammerkopfschraube mit Mutter', 'Schrauben', 0, 10, 60, 'Wird mit dem Drehmomentschlüssel gesetzt'),
  cord: t('Richtschnur', 'Schnur', 'Schiene anvisieren, mit dem Mausrad oder ↑ ↓ auf 0 mm bringen'),
  cable: p('Stringkabel mit Clips', 'Kabel', 0, 2, 12, 'An der unteren Schiene jeder Modulreihe entlangführen'),
  pa: p('Erdungsklemme', 'Erdung', 0, 4, 24, 'Eine je Schienenstrang für den Potentialausgleich'),
  module: p('Solarmodul 440 W', 'Modul', 8, 1, 1, 'Auf die Schienen legen, geplanter Platz leuchtet'),
  plug: t('Stecker verbinden', 'Stecker', 'Zwischen zwei Modulen gedrückt halten, bis es klickt'),
  endc: p('Endklemme', 'Endkl.', 0, 8, 60, 'An jedes Ende einer Modulreihe'),
  midc: p('Mittelklemme', 'Mittelkl.', 0, 8, 60, 'Zwischen zwei Module'),
  meter: t('Multimeter', 'Multimeter', 'Steckverbindung anvisieren und Spannung ablesen'),
  vent: p('Durchgangspfanne', 'Durchgang', 0.5, 1, 2, 'Statt einer herausgenommenen Pfanne einsetzen'),
  dc: p('DC-Leitung', 'DC-Leitung', 0, 1, 2, 'An der Durchgangspfanne einführen, läuft bis zum Wechselrichter'),
  bracket: p('Wandhalter', 'Wandhalter', 1, 1, 1, 'An der Giebelwand anhalten und festbohren'),
  inverter: p('Wechselrichter', 'Wechselr.', 8, 1, 1, 'In den Wandhalter einhängen'),
  battery: p('Batteriespeicher (optional)', 'Speicher', 8, 1, 1, 'Neben den Wechselrichter stellen'),
  crimp: t('Crimpzange', 'Crimpzange', 'Leitungsende am Wechselrichter anvisieren und gedrückt halten'),
  mc4: p('MC4-Stecker', 'MC4-Stecker', 0, 4, 8, 'Wird mit der Crimpzange gesetzt'),
  label: p('Kabelbeschriftung', 'Schild', 0, 4, 8, 'An jedes Leitungsende'),
};

export const BELTS: Record<Phase, Item[]> = {
  mass: ['tape'],
  plan: ['tape'],
  geruest: ['pad', 'spindle', 'level', 'frame', 'ledger', 'diag', 'deck', 'hatch', 'post', 'bolt', 'guard', 'toe', 'hammer', 'ring', 'holder', 'net', 'sign'],
  haken: ['hand', 'chalk', 'hook', 'shim', 'driver', 'flex', 'tile'],
  schienen: ['rail', 'joiner', 'cord', 'wrench', 'cable', 'pa', 'hand'],
  module: ['module', 'plug', 'endc', 'midc', 'wrench', 'meter'],
  elektrik: ['hand', 'vent', 'dc', 'bracket', 'inverter', 'battery', 'crimp', 'label', 'meter'],
  abbau: ['hand'],
  abnahme: ['hand', 'meter'],
};
/** Verbrauchsmaterial, das ein Werkzeug vom Gürtel nimmt */
export const USES: Partial<Record<Item, Item>> = { driver: 'screw', wrench: 'tbolt', crimp: 'mc4' };

export const PHASES: Phase[] = ['mass', 'plan', 'geruest', 'haken', 'schienen', 'module', 'elektrik', 'abbau', 'abnahme'];
export const PHASE_NAME: Record<Phase, string> = {
  mass: 'Aufmaß', plan: 'Bauplan', geruest: 'Gerüst', haken: 'Dachhaken', schienen: 'Schienen', module: 'Module',
  elektrik: 'Elektrik', abbau: 'Gerüstabbau', abnahme: 'Abnahme',
};
export const SCAFFOLD: Item[] = ['pad', 'spindle', 'frame', 'post', 'bolt', 'ledger', 'diag', 'deck', 'hatch', 'guard', 'toe', 'ring', 'holder', 'net', 'sign'];
