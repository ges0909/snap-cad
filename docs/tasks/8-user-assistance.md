# Konzept: Hilfestellung für den Zeichner (User Assistance)

Status: Schritte 1 bis 6 umgesetzt, alle Werkzeuge nutzen die gemeinsame Liste (siehe Abschnitt 9). Schritt 7 (Einstiegshinweise) ist als Karte „Erste Schritte“ umgesetzt.

## 1. Ziel und Leitsätze

SnapCAD soll 2D-CAD auch für Laien mit flacher Lernkurve ermöglichen. Drei Leitsätze bestimmen jede Entscheidung:

1. **Einfachheit.** Der Zeichner muss sich nichts merken müssen, was die Anwendung ihm im richtigen Moment sagen kann.
2. **Konsistenz.** Dieselbe Taste oder Geste bedeutet in allen Werkzeugen dasselbe. Dieselbe Hilfe erscheint immer an derselben Stelle und im selben Satzbau.
3. **Kein versteckter Einzelweg.** Jede Aktion, die nur über eine Taste oder Geste erreichbar ist, bekommt einen sichtbaren zweiten Weg (Menü, Kontextmenü, Schaltfläche) oder wird zumindest live angezeigt.

Das Handbuch (`docs/guides/`, Graphite) kennt dafür vier Bausteine: **Smart Pointer** (Zeigerform zeigt das Werkzeug), **Pointer Locator** (Koordinaten), **Message Line** (kurze Anweisung für den nächsten Schritt, nennt auch optionale Tasten wie Ctrl für Kopie) und **Status Line** (Messwerte, Eingabefelder). Dieses Konzept baut darauf auf und erweitert es um Zeigerkontext und gedrückte Tasten.

## 2. Ausgangslage

- **Hinweiszeile (`canvas-message`, unten links):** Nennt den nächsten Schritt für Zeichen-, Bemaßungs- und Transformationswerkzeuge. Für das Auswahlwerkzeug gibt es nichts.
- **Statusleiste:** Koordinaten, Einheit, Eingabefelder, Layer, Schalter. Nicht kontextabhängig für Gesten.
- **Zeiger:** Nur die Formen „Auswahl“ und „Verschieben“ (Kreuz). Skalieren und Kopieren sehen gleich aus.
- **Tastenkürzel-Dialog:** Listet Tasten. Mausgesten fehlen.
- **Tooltips:** Nur an den Symbolknöpfen. Kürzel stehen dort nicht durchgängig.
- **Verstreute Modifikatoren:** `Shift` bedeutet heute je nach Stelle „zur Auswahl hinzufügen“, „Auswahl statt Verschieben“ (Verschieben-Werkzeug), „Griffpunkt verschiebt das Objekt“ und „größerer Fangradius für Ausrichtung“. `Ctrl`/`Alt` bedeutet durchgängig „Kopieren“.

## 3. Konzept in vier Ebenen

### 3.1 Meldungszeile (Message Line), die Hauptsache

Eine einzige, feste Stelle zeigt immer **was jetzt passiert** und **welche Varianten es gibt**. Sie ändert sich live mit

- dem aktiven Werkzeug und dem Schritt darin,
- dem Objekt oder Griffpunkt unter dem Zeiger (Kontext),
- den gerade gedrückten Tasten (`Shift`, `Ctrl`, `Alt`).

Satzbau (in allen Sprachen gleich aufgebaut): `Aktion · Taste+Aktion · Taste+Aktion`. Tasten stehen als `<kbd>`-Marken. Höchstens drei Teile, jede Aktion beginnt mit einem Verb.

| Zeigerkontext (Auswahlwerkzeug)  | Meldung                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| Leere Fläche                     | Klicken: auswählen · Ziehen: Rahmen aufziehen · nach links ziehen: berührte Objekte |
| Nicht ausgewähltes Objekt        | Klicken: auswählen · `Shift`+Klicken: zur Auswahl hinzufügen                        |
| Kante eines ausgewählten Objekts | Ziehen: verschieben · `Ctrl`/`Alt`+Ziehen: kopieren                                 |
| Griffpunkt                       | Ziehen: Form ändern · `Shift`+Ziehen: ganzes Objekt verschieben                     |
| Maß                              | Klicken: auswählen · `Entf`: löschen                                                |
| Objekt ausgewählt, Zeiger ruhig  | Zahl tippen: Größe eingeben · `Enter`: übernehmen                                   |

Bei gedrückter Taste zeigt die Zeile nur noch die zu dieser Taste passende Aktion hervorgehoben („Loslassen: Objekt verschieben“).

### 3.2 Zeiger (Smart Pointer)

Die Zeigerform sagt **vor** dem Ziehen, was passieren wird, und wechselt sofort beim Drücken einer Taste, auch ohne Mausbewegung:

- Auswahl (Pfeil), Verschieben (Kreuz), Skalieren/Form ändern (Pfeil in die Ecke), Kopieren (Kreuz mit Plus), Rahmen (Fadenkreuz).
- Pro Aktion genau eine Form, in allen Werkzeugen gleich.

### 3.3 Vorschau statt Erklärung

Wo eine Aktion sichtbar sein kann, wird sie während des Ziehens gezeigt (Geisterbild, Maß, Winkel). Das gibt es teils schon (Verschieben, Griffpunkte). Ziel ist, dass keine Aktion ohne Vorschau abgeschlossen wird.

### 3.4 Nachschlagen und zweiter Weg

- **Dialog „Tastenkürzel“** bekommt zusätzlich die Abschnitte **Mausgesten** und **Tastenmodifikatoren**. Er wird aus derselben Liste erzeugt wie die Meldungszeile (siehe 4).
- **Tooltips** an allen Symbolknöpfen nennen das Kürzel (`Name (Taste)`).
- **Kontextmenü am Objekt** bietet jede Geste, die sonst nur per Taste geht, als Eintrag: „Verschieben…“, „Skalieren…“, „Kopieren…“ (rufen die Werkzeuge mit Basispunkt auf).
- **Optional, später:** kurze, schließbare Einstiegshinweise beim ersten Start (mit „nicht mehr zeigen“).

## 4. Eine gemeinsame Liste statt verstreuter Texte

Neue reine TypeScript-Quelle `src/core/help/` (kein DOM) mit einer Liste aller Gesten:

```text
Geste = { id, werkzeug, kontext, modifikatoren[], aktionstext (i18n-Schlüssel) }
```

- Die Meldungszeile wählt aus dieser Liste nach Kontext und Tasten.
- Der Tastenkürzel-Dialog gibt dieselbe Liste aus.
- Ein Test erzwingt Konsistenz: gleiche Modifikatoren im selben Kontext sind eindeutig, jeder Text existiert in `en`, `de` und `it`, und keine Meldung ist länger als etwa 90 Zeichen.
- Gesten, die in der Liste fehlen, fallen im Review auf.

## 5. Regelwerk für Modifikatoren (Konsistenz)

Zu klären und festzuschreiben. Vorschlag:

| Taste                           | Bedeutung überall                     | Heute abweichend               |
| ------------------------------- | ------------------------------------- | ------------------------------ |
| `Ctrl` / `Alt`                  | Kopieren statt Verschieben            | konsistent                     |
| `Shift` + Klick                 | Zur Auswahl hinzufügen oder entfernen | konsistent                     |
| `Shift` + Ziehen am Griffpunkt  | Verschieben statt Form ändern         | ist neu, eine zweite Bedeutung |
| `Shift` im Verschieben-Werkzeug | Auswahl statt Verschieben             | dritte Bedeutung               |
| `Shift` beim Fangen             | Größerer Radius für Ausrichtung       | vierte Bedeutung               |

Die Mehrfachbedeutung von `Shift` ist das Hauptrisiko für Laien. Mögliche Auflösung: `Shift` bleibt für „Auswahl erweitern“, und die Verschiebung am Griffpunkt bekommt einen sichtbaren Weg ohne Taste (zum Beispiel ein eigener Verschiebe-Griff in der Objektmitte oder ein Menüeintrag).

## 6. Umsetzungsschritte

1. **Meldungszeile für das Auswahlwerkzeug**: Zeigerkontext ermitteln (leer, Objekt, Kante, Griffpunkt, Maß), Texte in drei Sprachen, Aktualisierung bei Tastendruck. Klein bis mittel.
2. **Zeigerformen** pro Aktion, Wechsel beim Tastendruck. Klein.
3. **Gemeinsame Liste** `src/core/help/` und Umstellen der Meldungszeile darauf, Test für Konsistenz. Mittel.
4. **Dialog „Tastenkürzel“** um Mausgesten und Modifikatoren erweitern, aus der Liste erzeugt. Klein.
5. **Zweite Wege**: Kontextmenü-Einträge und Tooltips mit Kürzel. Mittel.
6. **Audit**: Alle bestehenden Werkzeuge gegen das Regelwerk (Abschnitt 5) prüfen, Abweichungen auflisten. Klein.
7. **Optional**: Einstiegshinweise.

## 7. Offene Entscheidungen

1. **Ort der Meldungszeile:** Entschieden: linker Teil der Statusleiste (siehe `11-statusbar-konzept.md`). Frühere Frage: Heute unten links in der Zeichenfläche (`canvas-message`). Das Handbuch zeigt sie oben quer über der Zeichenfläche. Vorschlag: Statusleiste links neben den Koordinaten oder darüber, ein einziger fester Ort.
2. **`Shift`-Regel** (Abschnitt 5): beibehalten und sichtbar machen, oder zusätzlichen Verschiebe-Griff einführen.
3. **Tastennamen im Deutschen:** `Strg` statt `Ctrl` in den Texten? Heute steht überall `Ctrl`.
4. **Einstiegshinweise** (Schritt 7): gewünscht oder nicht.

## 8. Abnahme

- Für jeden Zeigerkontext im Auswahlwerkzeug erscheint eine passende Meldung, und sie ändert sich beim Drücken von `Shift`, `Ctrl` und `Alt`.
- Der Zeiger zeigt vor dem Ziehen die richtige Aktion.
- Jede Geste steht in der gemeinsamen Liste und im Dialog „Tastenkürzel“.
- Jede nur per Taste erreichbare Aktion hat einen sichtbaren zweiten Weg.
- `npm run check`, die Tests (einschließlich Konsistenztest) und `npm run build` laufen durch.

## 9. Umsetzung und getroffene Entscheidungen

Die offenen Entscheidungen aus Abschnitt 7 wurden so gelöst:

1. **Ort der Meldungszeile:** Ein fester Ort bleibt die Zeile unten links in der Zeichenfläche (`canvas-message`). `HelpLine.svelte` füllt sie in allen Werkzeugen: im Auswahlwerkzeug nach dem Zeigerkontext, in den anderen nach dem nächsten Schritt des Werkzeugs (`HelpStep`).
2. **`Shift`-Regel:** Beibehalten und sichtbar gemacht. Die Zeile hebt bei gedrückter Taste das passende Stück hervor, der Zeiger wechselt mit. Sichtbare zweite Wege gibt es im Kontextmenü (Verschieben, Kopieren, Drehen, Spiegeln, Skalieren, jeweils mit Kürzel).
3. **Tastennamen:** Wie im Dialog „Tastenkürzel“ bleiben die englischen Tastennamen (`Shift`, `Ctrl/Alt`, `Delete`).
4. **Einstiegshinweise:** Eine nicht-modale Karte „Erste Schritte“ (`IntroCard.svelte`) erscheint beim ersten Start oben links in der Zeichenfläche: zeichnen, genaue Maße, ändern, bemaßen, plus Verweis auf die Meldungszeile und den Dialog „Tastenkürzel“. „Verstanden“ blendet sie dauerhaft aus (`introSeen` in den Einstellungen), „Hilfe > Erste Schritte“ zeigt sie wieder.

Umgesetzt:

- `src/core/help/gestures.ts`: die gemeinsame Liste (Kontext, Modifikatoren, Geste, Text) mit `hintFor`, `highlightStates`, `formatHint`. Test `gestures.test.ts`: eindeutige Kombinationen, höchstens drei Teile, Texte in `en`, `de`, `it`, jede Meldung höchstens 90 Zeichen.
- `src/ui/HelpLine.svelte`: Meldungszeile mit Tastenkappen, Hervorhebung des passenden Teils bei gedrückten Tasten.
- Zeigerformen im Auswahlwerkzeug: Auswahl (Pfeil), Verschieben (`move`), Kopieren (`copy`), Form ändern (`nwse-resize`). Der Wechsel erfolgt beim Tastendruck.
- Dialog „Tastenkürzel“: neuer Abschnitt „Maus und Zusatztasten“, erzeugt aus der gemeinsamen Liste.
- Tooltips der Werkzeugleiste nennen das Kürzel.

### Audit der Modifikatoren

| Taste            | Kontext                         | Bedeutung                                                   |
| ---------------- | ------------------------------- | ----------------------------------------------------------- |
| `Ctrl` / `Alt`   | Ziehen, Verschieben, Übernehmen | Kopieren statt Verschieben (konsistent in allen Werkzeugen) |
| `Shift` + Klick  | Auswahlwerkzeug                 | Zur Auswahl hinzufügen oder entfernen                       |
| `Shift` + Ziehen | Griffpunkt                      | Ganzes Objekt verschieben statt Form ändern                 |
| `Shift`          | Verschieben-Werkzeug            | Auswahl statt Verschieben (Handbuch)                        |
| `Shift`          | Fangen                          | Größerer Radius für Ausrichtung                             |

Die mehrfache Bedeutung von `Shift` bleibt ein bekanntes Risiko. Die Meldungszeile und der Zeiger zeigen sie im Moment der Anwendung an.

Befund des Audits: `Ctrl` bedeutet fast überall „Kopieren“ (zusammen mit `Alt`), im Trimmen-Werkzeug aber nur `Ctrl` „Modus umschalten“ (Trimmen ↔ Begrenzen). Das ist eine Ausnahme von der Regel. Sie ist in der Liste als eigener Modifikator `ctrl` erfasst und wird in der Zeile als `Ctrl` (nicht `Ctrl/Alt`) angezeigt. Das Fangen mit `Shift` (größerer Radius für Ausrichtung) steht nicht in der Zeile, weil es keine Aktion des Werkzeugs ist.

Alle Werkzeugschritte stehen jetzt in der gemeinsamen Liste (`HelpStep`): Linie, Polylinie, Rechteck, Kreis, Bogen, Trimmen und Begrenzen, Verschieben, Kopieren, Drehen, Spiegeln, Skalieren und alle Bemaßungswerkzeuge. Die alten Einzeltexte (`hints.*`) sind entfernt.

### Befund aus den E2E-Tests

Die Playwright-Tests (`tests/e2e/`) haben einen Konflikt gefunden: `Ctrl`+`Shift`+Ziehen ist die Geste für eine Konstruktionslinie und hat Vorrang. Am Griffpunkt kopiert deshalb nur `Alt`+`Shift`+Ziehen, nicht `Ctrl`+`Shift`+Ziehen. Gelöst: Auf einem Griffpunkt der Auswahl hat Kopieren Vorrang, `Ctrl`+`Shift`+Ziehen kopiert dort wie `Alt`+`Shift`. Überall sonst bleibt `Ctrl`+`Shift`+Ziehen die Konstruktionsgeste.
