# Konzept: Statuszeile als Zeichenassistent

Status: Schritte 1 bis 5 umgesetzt, mit Abweichungen (Abschnitt 7). Offen: Durchsicht der Steuerung.

## 1. Ziel

Die Statuszeile beantwortet während des Zeichnens zwei Fragen, und nur diese:

1. **Was erwartet das Werkzeug jetzt von mir?** (nächster Schritt, Varianten per Taste)
2. **Was kann ich jetzt eintippen?** (Eingabefelder mit Live-Wert)

Alles andere (Layer, Raster, Zoom) ist Beiwerk und tritt zurück.

## 2. Ist-Zustand

Code: `src/ui/StatusBar.svelte`, Stile in `src/ui/App.css` (`.statusbar`), Zustand in `App.svelte` (`statusFields`, `statusInputItems`, `statusMessage`, `statusActions`).

Die Statusleiste hat drei Bereiche:

| Bereich | Inhalt                                                                                               |
| ------- | ---------------------------------------------------------------------------------------------------- |
| links   | `X`/`Y` des Zeigers (absolut), Einheit, flüchtige Meldung `statusMessage` (orange, 22 Aufrufstellen) |
| Mitte   | Eingabefelder (`length`/`angle`, …) plus Hinweis `hud.legend`; nur sichtbar, wenn Felder existieren  |
| rechts  | Layer-Auswahl, Fang, Raster, Ursprung, Zoom −, Zoom %, Zoom +, Einpassen (8 Bedienelemente)          |

Die Anleitung zum nächsten Schritt steht nicht dort, sondern in `HelpLine.svelte` als schwebende Karte unten links über der Zeichenfläche (`.canvas-message`). Dazu kommt `ToolModesHud` für Modi (Bemaßung, Trim). Die Arc-Methoden (Center-Point, 3-Point, Tangent-Point) liegen in der Toolrail-Unterpalette. Der Zeichner schaut also an drei Stellen nach Hilfe: Hinweiskarte, Statusleiste, Modus-HUD.

Schwächen:

- **Geteilte Aufmerksamkeit.** Schritt-Hinweis (Canvas) und Eingabefelder (Leiste) liegen weit auseinander, obwohl sie zusammengehören ("Zweiten Punkt klicken oder Länge tippen").
- **Koordinaten immer absolut.** Beim Zeichnen einer Linie interessiert Δx/Δy relativ zum Startpunkt. `liveStatusValue` kennt das schon für Move/Copy, die Anzeige links nicht.
- **Kein sichtbarer Primärfeld-Fokus.** Ziffern landen im ersten Feld, aber die Leiste zeigt nicht, welches Feld das ist und dass Tippen genügt.
- **Fehler weit vom Verursacher.** `statusMessage` ("ungültige Eingabe") erscheint ganz links, das fehlerhafte Feld liegt in der Mitte.
- **Leerlauf.** Ohne Felder ist die Mitte leer, obwohl hier der nächste Schritt stehen könnte.
- **Fang unsichtbar.** Der Schalter zeigt nur an/aus. Welcher Fang gerade greift, zeigt nur das Overlay am Zeiger.
- **Zu viele Dauerknöpfe.** Raster, Ursprung, Zoom ±, Zoom %, Einpassen belegen Platz und sind kaum zeichnungsrelevant (Mausrad, Menü und Taste decken Zoom ab).
- **Schmale Fenster.** Es gibt nur eine Regel (`max-width: 1100px` blendet das Layer-Label aus). Die Mitte schrumpft zuerst, also genau das Wichtigste.

## 3. Was die Handbücher vorgeben

Quellen: `DBP41-DE_MAN.md` / `DBP41-EN_MAN.md` (Kapitel 2, "Statuszeile" / "Status Line", "Hinweiszeile" / "Message Line", "Positionsanzeige"), `DBP41-*_REF.md` (Eingabefelder), `Graphite_v13SE_UG.md` (Kapitel 3 und 7, "The Status Line").

- **Drei getrennte Rollen.** Hinweiszeile = Anweisung für den nächsten Schritt, Statuszeile = Messwerte und Eingabe, Positionsanzeige = Zeigerkoordinaten. Hinweis- und Statuszeile sind getrennt, aber beide gehören zur Zeichenfläche.
- **Werkzeug bestimmt die Felder.** Anzahl und Art der Felder hängen vom Werkzeug ab. Linie: X/Y Start, ΔX/ΔY Ende, Länge, Winkel. Kreis: X/Y Mittelpunkt, Durchmesser.
- **Ein Feld ist hervorgehoben.** Nach dem letzten Klick wird das typische Feld aktiv (Linie: Länge, Kreis: Durchmesser). Tippen genügt, `Enter` übernimmt, `Tab` springt zum nächsten Feld.
- **Drei Nutzungsarten** (Graphite Kap. 7): Objekt nur per Tastatur erzeugen, gerade erzeugtes Objekt korrigieren, zusätzliches Objekt mit denselben Vorgaben erzeugen.
- **Versatz vom Fangpunkt.** Punkt anklicken (Fang einrasten), dann im X- oder Y-Feld `+3` tippen: Konstruktion mit Abstand zum Punkt.
- **Einmalige Korrektur.** Nach `Enter` ist die Statuszeile für dieses Objekt abgeschlossen, danach gilt "Objekte bearbeiten".
- **Einheiten und Ausdrücke in den Feldern**, höchstens 10 Zeichen, Nachkommastellen nach Einstellung `precision`.
- **Hinweiszeile nennt Varianten** ("Strg = letzten Kreis kopieren").

SnapCAD deckt davon schon ab: werkzeugabhängige Felder, `Tab`/`Enter`, Formeln und Einheiten, Korrektur nach Auswahl, Hinweiszeile mit Modifikatoren. Es fehlen: ΔX/ΔY und Start-X/Y beim Zeichnen als sichtbare Felder, hervorgehobenes Primärfeld, Versatz-Eingabe nach Punktfang als erkennbarer Weg.

## 4. Konzept

### 4.1 Grundidee: eine Leiste, ein Blick

Hinweis und Eingabe wandern zusammen in die Statusleiste. Die schwebende Hinweiskarte (`HelpLine`) entfällt; ihre Komponente wird in `StatusBar` wiederverwendet. Die Leiste liest sich von links nach rechts als ein Satz:

```
[ Schritt + Varianten ]  [ Felder ]  [ Zeiger / Fang ]  [ Layer · Zoom ]
```

Beispiel Linie, nach dem ersten Klick:

```
Zweiten Punkt klicken · Ctrl+Klick: Kopie     Länge [ 42.50 ]  Winkel [ 30.0 ]   ΔX 36.8  ΔY 21.3   ◎ Endpunkt     Layer 0 ▾   100 %
```

### 4.2 Bereiche

**A. Anleitung (links, wächst).** Inhalt aus `stepHint` / `hintFor` (unverändert, `gestures.ts` bleibt die einzige Quelle). Immer genau ein Satz im Format `Aktion · Taste+Aktion`, höchstens drei Teile. Auch im Leerlauf (Auswahlwerkzeug, Zeiger über leerer Fläche) steht hier der Hinweis. Flüchtige Meldungen (`statusMessage`) ersetzen die Anleitung für ca. 3 s im selben Feld und bekommen eine Signalfarbe aus dem Theme statt `#f0ad4e`.

**B. Eingabefelder (Mitte).** Nur Felder, die jetzt sinnvoll sind. Das Primärfeld ist optisch hervorgehoben (Rahmen in Akzentfarbe) und trägt die Anzeige `↵` am Rand; die Legende `hud.legend` entfällt, weil `Tab` und `Enter` als Tastenmarken (`<kbd>`) neben dem Feld stehen, solange das Feld aktiv ist. Ein Feld mit ungültigem Ausdruck färbt sich rot und zeigt die Meldung als Tooltip und im Bereich A. Reihenfolge je Werkzeug wie bisher (`activeInputFields`).

**C. Zeigerinfo (rechts der Felder).**

- Vor dem ersten Punkt: absolute `X`/`Y`.
- Nach dem ersten Punkt: `ΔX`/`ΔY` zum Anker. Absolute Werte erscheinen im Tooltip.
- Aktiver Fang als Text mit Symbol (`Endpunkt`, `Mitte`, `Schnittpunkt`, `∥`, `⊥`), aus `SnapTypes` und den vorhandenen Overlay-Labels (gleiche `t(...)`-Schlüssel). Das Fangsymbol ist zugleich der Ein/Aus-Schalter.
- Einheit als kleines Suffix hinter den Zahlen statt als eigener Block.

**D. Beiwerk (ganz rechts, schmal).** Aktiver Layer (Farbfeld + Auswahl), Zoom-Anzeige in Prozent (Klick: 100 %), Einpassen. Raster, Ursprung und Zoom ± wandern ins Menü "Ansicht" (dort gibt es für Einpassen schon `menu.fit`) und bleiben per Taste erreichbar. Regel aus `AGENTS.md`: Jede Taste hat einen sichtbaren zweiten Weg, das Menü erfüllt das.

### 4.3 Zustände

| Zustand                        | A Anleitung                             | B Felder                           | C Zeigerinfo |
| ------------------------------ | --------------------------------------- | ---------------------------------- | ------------ |
| Leerlauf, Auswahlwerkzeug      | Zeigerkontext (`hintFor`)               | leer                               | X/Y, Fang    |
| Werkzeug gewählt, kein Punkt   | Schritt 1 (`stepHint`)                  | `x`, `y` (Startpunkt, schon heute) | X/Y, Fang    |
| Operation läuft                | Schritt 2+, Modifikatoren hervorgehoben | Primärfeld aktiv, Tab für Rest     | ΔX/ΔY, Fang  |
| Objekt ausgewählt (ein Objekt) | "Zahl tippen: Größe ändern · ↵"         | Felder des Objekts                 | X/Y          |
| Fehler (Eingabe/Operation)     | Meldung, rot, 3 s                       | betroffenes Feld rot               | unverändert  |
| Dialog offen                   | Anleitung leer                          | leer                               | eingefroren  |

### 4.4 Schmale Fenster

Feste Priorität statt Schrumpfen der Mitte. Von unten nach oben fällt weg: Layer-Label, Einheit, Zoom-Anzeige, Fangtext (Symbol bleibt), Δ-Anzeige, Modifikator-Varianten in A. Anleitung (Kern) und Felder weichen nie. Umsetzung mit Container-Query auf der Leiste statt einer festen Pixel-Media-Query.

### 4.5 Was wir bewusst nicht tun

- Keine festen Felder-Reihen wie bei Graphite (X, Y, ΔX, ΔY, Z, Länge, Winkel gleichzeitig). Die Leiste zeigt nur, was der Schritt braucht. Die übrigen Werte stehen als Anzeige (C) oder per Tab in der Reihe.
- Keine zweite Hilfeebene (Tooltip-Ketten, Assistent-Dialoge). Der Satz in A reicht.
- Kein Umbau der Befehlslogik. Nur Darstellung und Bündelung.

## 5. Umsetzung in Schritten

1. **Hinweis in die Leiste.** `HelpLine` in `StatusBar` einbetten, `.canvas-message` im Canvas entfernen. Die Tests in `gestures.test.ts` bleiben unverändert (Quelle bleibt `gestures.ts`).
2. **Primärfeld und Tastenmarken.** Aktives Feld hervorheben, Legende durch `<kbd>` ersetzen, Fehlerfarbe am Feld statt globaler Meldung.
3. **Δ-Anzeige und Fangtext.** Zeigerinfo C; `liveStatusValue` liefert die Δ-Werte schon, die Anzeige nutzt sie mit.
4. **Beiwerk reduzieren.** Raster, Ursprung, Zoom ± ins Menü "Ansicht"; Layer, Zoom %, Einpassen bleiben.
5. **Responsiv.** Container-Query mit der Prioritätsliste aus 4.4.
6. **Doku.** `AGENTS.md` (Abschnitt "User Assistance": Meldungszeile sitzt künftig in der Statusleiste), `docs/tasks/8-user-assistance.md`, `docs/GLOSSARY.md` (Begriffe "Hinweiszeile", "Statuszeile", Eingabefeld), `de.json`/`en.json` (neue Schlüssel immer in beiden).

Je Schritt gilt: `npm run check`, `npm test -- --run`, E2E-Test für die Leiste (Feld tippen, `Tab`, `Enter`, Fehlerfall).

## 6. Entscheidungen

1. Die Hinweiszeile sitzt in der Statusleiste.
2. Raster und Ursprung verlassen die Leiste und stehen im Menü "Ansicht".
3. ΔX/ΔY sind nur Anzeige. Eingabe bleibt `Länge`/`Winkel`.
4. Versatz nach Punktfang (`+3` im X-Feld) entfällt vorerst.

## 7. Umsetzungsstand und Abweichungen

Leitsatz geworden: **Die Statusleiste zeigt nur Zustand, bedient wird in der Kopfzeile.**

Umgesetzt:

- Meldungszeile links in der Statusleiste (`HelpLine` eingebettet), Meldungen (`statusMessage`) ersetzen sie kurz.
- Primärfeld über die Akzentfarbe der Beschriftung (folgt dem Fokus), `Tab`/`Enter` als Tastenmarken, ungültige Eingabe rot (`aria-invalid`).
- `ΔX`/`ΔY` statt `X`/`Y` während einer Operation (absolute Werte im Tooltip), Fangtext nur für Objektfänge.
- Kopfzeile rechts in Gruppen mit Trennern: Raster, Ursprung, Fang | Zoom −, Anzeige (100 %, `Ctrl+0`), Zoom +, Zoom Alles | Layer-Auswahl, Layer-Panel.
- Statusleiste ohne Layer, Zoom und Schalter. Kein Menü "Ansicht".
- Layer-Panel und Kopfzeilenmenüs schließen bei Klick außerhalb.
- Kopfzeile in schmalen Fenstern gestaffelt gekürzt (≤ 900, 760, 640 px). Statusleiste bleibt in niedrigen Fenstern sichtbar, die Werkzeugleiste scrollt.

Abweichungen vom Entwurf in Abschnitt 4:

- Raster und Ursprung stehen nicht in einem Menü, sondern als Symbolknöpfe in der Kopfzeile. Auch der Fang-Schalter ist dort, nur der Fangtext bleibt unten.
- Die Layer-Anzeige in der Statusleiste entfällt, die Auswahl in der Kopfzeile zeigt den aktiven Layer.
- Die Zoom-Anzeige bleibt ein Knopf (Klick = 100 %), jetzt in der Kopfzeile.
- Die Beschreibung der Zeigerinfo (Abschnitt 4.2 C) gilt unverändert, Abschnitt 4.2 D (Layer, Zoom, Einpassen unten rechts) gilt nicht mehr.

Noch nicht gebaut: Versatz nach Punktfang, ΔX/ΔY als Eingabefelder, eigene Prioritätsliste per Container-Query.
