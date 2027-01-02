# PV-Simulator

3D-Spiel im Browser: Du bekommst ein Haus und eine Leistung und baust die PV-Anlage Handgriff für Handgriff selbst. Aufmaß nehmen, Gerüst und Unterkonstruktion planen, jedes Gerüstteil und jeden Bolzen setzen, Dachpfannen umdrehen und die Nase herausflexen, Haken, Schrauben, Schienen, Module, Elektrik, Abnahme, Gerüst abbauen.

**[Jetzt spielen](https://arturmiller.github.io/pv-simulator/)**

Das Spiel läuft am Computer mit Maus und Tastatur und auf Handy und Tablet mit Touch, am besten im Querformat. Der Browser braucht WebGL 2.

## Häuser

| Haus | Leistung | Besonderheit |
| --- | --- | --- |
| Garage mit Satteldach | 3,5 kWp | eine Dachseite, gerader Boden |
| Einfamilienhaus | 7,0 kWp | zwei Gerüstlagen, Kamin im Modulfeld |
| Haus am Hang mit Gaube | 9,7 kWp | schräger Boden, geteiltes Modulfeld |
| Altbau | 13,2 kWp | ungleiche Sparren, Ost- und Westdach |

Alle Häuser stehen in `src/sim/houses.ts`.

## Starten

Benötigt Node.js 22.12 oder neuer.

```
npm install
npm run dev            # Entwicklungsserver
npm test               # Tests der Spielregeln
npm run build          # Typprüfung und Ausgabe nach dist/
npm run build:single   # alles in einer HTML-Datei, dist-single/
```

## Steuerung

| Taste | Wirkung |
| --- | --- |
| W A S D, Umschalt | gehen, schneller gehen |
| Maus, Linksklick | umsehen, Teil setzen; gedrückt halten schraubt, bohrt oder schleift |
| Rechtsklick | Teil ausbauen oder Schraube lösen |
| Mausrad, ← →, 1 bis 0 | Inventar aufklappen und wählen, was du dabeihast |
| X | nächstes nötiges Teil in die Hand nehmen |
| E | Leiter, Dach, Bautafel, Zählerschrank |
| Linksklick im Lager | Teil vom Stapel oder ganze Kiste nehmen |
| Linksklick am Aufzug | aufstellen, beladen, fahren (gelber Schaltkasten), oben entladen |
| Rechtsklick auf Stapel, Schlitten, Ladebühne | zurücklegen, ausräumen, wieder aufladen |
| F | Materialübersicht: was liegt wo |
| Linksklick auf ein Kabel | in die Hand nehmen, der zweite Klick verbindet es: mit dem Kabel des Nachbarmoduls oder der Buchse am Wechselrichter. Grün heißt, es passt |
| Linksklick mit Dachpfanne | auf die offene Stelle einsetzen, sonst ablegen; mit der Flex dreht sie sich von selbst um |
| H | Schutzausrüstung |
| Linksklick auf die Bautafel | Bauplan ansehen und zeichnen; die Tafel steht rechts vor dem Haus |
| P | Planvorschau |
| T, Z, N | Gewerk wechseln, rückgängig, Abnahme |

### Auf Handy und Tablet

| Bedienung | Wirkung |
| --- | --- |
| Kreis links | gehen, ganz nach außen geschoben schneller |
| Wischen | umsehen |
| Antippen | Teil nehmen oder setzen, genau dort |
| Große Taste | dasselbe für das Ziel in der Bildmitte; gedrückt halten schraubt, bohrt oder schleift |
| ↩ | Teil ausbauen, Schraube lösen, Material zurücklegen |
| Nächstes Teil | nächstes nötiges Teil in die Hand nehmen |
| Bild des Teils unten | Inventar |
| Gelbe Taste | Leiter, Dach, Bautafel, Zählerschrank |
| ▲ ▼ | Wasserwaage, Schiene und Schnur einstellen |
| ☰ | Material, Planvorschau, Schutzausrüstung, Gewerk, rückgängig, Abnahme |

Hinweistexte sind für Maus und Tastatur geschrieben, `src/ui/mode.ts` übersetzt sie für Touch.

## Lager und Aufzug

Alles Material liegt sichtbar im Lager, in der Menge aus dem Bauplan plus etwas Reserve. Gerüstteile trägt man von Hand. Den Aufzug stellt man in sechs Schritten auf, ein grünes Schild zeigt jeweils die nächste Stelle. Dachmaterial kommt nur mit dem Aufzug nach oben: 4 Module, 8 Schienen oder 8 Kisten je Fahrt. Ist etwas aufgebraucht, bringt der Transporter gegen Punktabzug Nachschub.

## Module und Kabel

Module montiert man der Reihe nach: erstes Modul, Endklemmen festziehen, Mittelklemmen setzen, nächstes Modul, dann in beliebiger Reihenfolge Kabel verbinden und Mittelklemmen festziehen, und so weiter. Das passende Werkzeug kommt dabei von selbst in die Hand. Nebeneinander liegende Module steckt man mit der Hand direkt zusammen, die Stecker verschwinden dann geschützt unter dem Modul, sonst braucht man ein Verlängerungskabel. Vom ersten und letzten Modul führt je ein Strangkabel zum Wechselrichter.

## Zählerschrank

Sind Wechselrichter und Strangkabel fertig, ist der Zählerschrank grün umrandet. Ein Klick darauf öffnet ihn. Links steht immer der nächste der acht Schritte mit Begründung, das passende Bedienteil leuchtet grün: Strom abschalten, sichern, Spannung prüfen, Adern anklemmen, messen, Sicherung lösen, Strom einschalten, Wechselrichter einschalten. Die Reihenfolge steht in `src/sim/guide.ts`. Andere Handgriffe bleiben möglich und haben dieselben Folgen wie bisher.

## Veröffentlichen mit GitHub Pages

`.github/workflows/pages.yml` testet und baut bei jedem Push. Veröffentlicht wird nur vom Zweig `main` und nur, wenn das Repository öffentlich ist (im kostenlosen Tarif gibt es Pages nicht für private Repositories).

1. Settings → General → Danger Zone → Change visibility → Public
2. Settings → Pages → Source: **GitHub Actions**
3. Actions → „Prüfen und veröffentlichen“ → Run workflow

## Aufbau

- `src/sim/`: Spielregeln ohne Grafik. `houses.ts` Häuser, `plan.ts` Bauplan und Stückliste, `slots.ts` Einrastpunkte, `game.ts` Handgriffe, `yard.ts` Lagerplatz und Aufzug, `board.ts` Bautafel, `cables.ts` Modulkabel, Kabelwege und Reihenfolge der Montage, `electric.ts` Strings und Anschluss, `rules.ts` Gerüstfreigabe, Abnahme und Sterne
- `src/view/`: Darstellung mit Three.js, Flex-Nahansicht und Geräusche
- `src/ui/`: Touch-Bedienung, Menü, Bauplan, Materialübersicht, Elektrik, Bericht
- `tests/`: Tests der Spielregeln

Alle Modelle, Texturen und Geräusche werden im Code erzeugt, es gibt keine fremden Dateien. Die Bewertungsregeln sind für das Spiel vereinfacht und ersetzen keine Normen, Herstellerangaben oder Fachplanung.
