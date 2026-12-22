# Glossar

Begriffe, wie sie in SnapCAD heißen und was sie bedeuten. Ein Begriff steht für genau eine Sache. Neue Begriffe in der Oberfläche werden zuerst hier festgelegt (siehe `AGENTS.md`).

Die Spalten **Deutsch** und **Englisch** enthalten den Text, den die App zeigt. Steht in **Schlüssel** ein Sprachschlüssel, prüft `src/core/i18n/glossary.test.ts`, dass `de.json` und `en.json` genau diesen Text enthalten (ein angehängtes „…“ oder „...“ zählt nicht mit). Begriffe ohne Schlüssel kommen nur in Erklärungen und in der Dokumentation vor.

## Zeichnen und Objekte

| Deutsch    | Englisch   | Schlüssel           | Bedeutung                                                                                                                                     |
| ---------- | ---------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Linie      | Line       | `tools.line`        | Gerade Strecke zwischen zwei Punkten. Nach jeder Linie beginnt eine neue.                                                                     |
| Polylinie  | Polyline   | `tools.polyline`    | Zusammenhängender Zug aus mehreren geraden Stücken. Endet mit Doppelklick oder `Esc`.                                                         |
| Rechteck   | Rectangle  | `tools.rectangle`   | Achsparalleles Rechteck aus zwei Gegenecken.                                                                                                  |
| Kreis      | Circle     | `tools.circle`      | Kreis aus Mittelpunkt und Radius.                                                                                                             |
| Bogen      | Arc        | `tools.arc`         | Teil eines Kreises aus Mittelpunkt, Start- und Endpunkt, im oder gegen den Uhrzeigersinn.                                                     |
| Objekt     | —          | —                   | Alles Gezeichnete: Linie, Polylinie, Rechteck, Kreis, Bogen. Maße und Schraffuren sind keine Objekte, sie hängen an Objekten.                 |
| Griffpunkt | Grip point | `help.context.grip` | Kleiner Punkt an einem ausgewählten Objekt (Ecke, Endpunkt, Mittelpunkt). Ziehen ändert die Form, `Shift`+Ziehen verschiebt das ganze Objekt. |
| Gruppieren | Group      | `menu.group`        | Mehrere Objekte zu einer Einheit zusammenfassen, die gemeinsam ausgewählt und bewegt wird.                                                    |

## Auswählen und Ändern

| Deutsch                         | Englisch                    | Schlüssel                       | Bedeutung                                                                                                               |
| ------------------------------- | --------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Auswählen                       | Select                      | `tools.select`                  | Werkzeug, mit dem man Objekte und Maße anklickt, aufzieht und direkt bearbeitet.                                        |
| Auswahlrahmen                   | selection box               | `help.action.box`               | Nach rechts aufgezogenes Rechteck: wählt, was ganz darin liegt.                                                         |
| berührte Objekte                | touched objects             | `help.action.crossing`          | Nach links aufgezogenes Rechteck: wählt auch, was es nur berührt.                                                       |
| Auswahlmaske                    | Selection Mask              | `shortcuts.selectionMask`       | Filter, der festlegt, welche Objektarten, Ebenen und Farben sich auswählen lassen.                                      |
| Verschieben                     | Move                        | `tools.move`                    | Auswahl von einem Basispunkt zu einem Ziel bewegen.                                                                     |
| Kopieren                        | Copy                        | `tools.copy`                    | Wie Verschieben, das Original bleibt stehen. Überall gilt: `Ctrl`/`Alt` macht aus Verschieben ein Kopieren.             |
| Drehen                          | Rotate                      | `tools.rotate`                  | Auswahl um einen Basispunkt drehen.                                                                                     |
| Spiegeln                        | Mirror                      | `tools.mirror`                  | Auswahl an einer Achse aus zwei Punkten spiegeln.                                                                       |
| Skalieren                       | Scale                       | `tools.scale`                   | Auswahl um einen Ankerpunkt mit einem Faktor vergrößern oder verkleinern. Linienstärke und Schriftgröße bleiben gleich. |
| Verschiebeschritt (Pfeiltasten) | Nudge distance (arrow keys) | `drawingSettings.nudgeDistance` | Weg, um den die Pfeiltasten die Auswahl bewegen, in Zeichnungseinheiten. `Ctrl` verdoppelt ihn. Gehört zur Zeichnung.   |
| Trimmen                         | Trim                        | `tools.trim`                    | Das angeklickte Stück eines Objekts zwischen zwei Schnittpunkten entfernen.                                             |
| Anpassen                        | Relimit                     | `tools.relimit`                 | Gegenstück zu Trimmen: nur das angeklickte Stück behalten. Siehe offene Entscheidung 1.                                 |

## Hilfe beim Zeichnen

| Deutsch       | Englisch      | Schlüssel                    | Bedeutung                                                                                                                                                        |
| ------------- | ------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fang          | Snap          | `status.snap`                | Der Zeiger rastet an markanten Punkten ein (Endpunkt, Mitte, Schnittpunkt …). Schalter in der Statusleiste.                                                      |
| Fangtypen     | Snap types    | `drawingSettings.snapFilter` | Welche Arten von Punkten der Fang berücksichtigt.                                                                                                                |
| Ausrichtung   | align         | `snap.align`                 | Fang auf einer gedachten Linie durch einen Punkt, den man kurz überfahren hat.                                                                                   |
| Lot           | perpendicular | `snap.perpendicular`         | Fang am Fußpunkt der Senkrechten auf ein Objekt.                                                                                                                 |
| Prozentpunkt  | percent point | `snap.percent`               | Fang an einem Punkt bei einem einstellbaren Anteil der Länge (Standard 50 %).                                                                                    |
| Raster        | Grid          | `status.grid`                | Punktmuster in festem Abstand; der Zeiger kann darauf einrasten, solange es sichtbar ist.                                                                        |
| Rasterabstand | Grid spacing  | `assistant.gridSpacing`      | Abstand der Rasterpunkte in Zeichnungseinheiten.                                                                                                                 |
| Ursprung      | Origin        | `status.origin`              | Punkt (0, 0) der Zeichnung, markiert durch das rote und grüne Achsenkreuz.                                                                                       |
| Hilfslinie    | —             | —                            | Gestrichelte Linie, die beim Zeichnen kurz erscheint und das Ausrichten an anderen Punkten erlaubt. Sie gehört nicht zur Zeichnung. Siehe offene Entscheidung 2. |
| Hilfslinien   | Construction  | `shortcuts.construction`     | Dauerhafte Linien (`Ctrl+K`) auf einer eigenen, gesperrten Ebene, an denen man fangen kann. Siehe offene Entscheidung 2.                                         |
| Meldungszeile | —             | —                            | Zeile unten links in der Zeichenfläche. Sagt, was gerade möglich ist und was Zusatztasten bewirken.                                                              |

## Bemaßung

| Deutsch           | Englisch         | Schlüssel                | Bedeutung                                                                                                             |
| ----------------- | ---------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Maß               | Dimension        | `help.context.dimension` | Ein gezeichnetes Maß in der Zeichnung (Linien, Endmarken, Zahl).                                                      |
| Geführte Bemaßung | Guided Dimension | `tools.dimensionAuto`    | Objekt anklicken und aus einem Menü wählen, was gemessen wird. Taste `D` wechselt zu den anderen Bemaßungswerkzeugen. |
| assoziativ        | associative      | `hud.associative`        | Ein Maß hängt an Punkten von Objekten und passt sich an, wenn diese sich ändern.                                      |
| Anker             | —                | —                        | Der Punkt eines Objekts, an dem ein Maß hängt (zum Beispiel Ecke 2 eines Rechtecks).                                  |

## Ebenen und Darstellung

| Deutsch      | Englisch    | Schlüssel          | Bedeutung                                                                                                            |
| ------------ | ----------- | ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Ebenen       | Layers      | `layers.title`     | Folien, auf denen Objekte liegen. Jede hat Farbe, Linienstärke und Linientyp und lässt sich ausblenden oder sperren. |
| Gesperrt     | Locked      | `layers.locked`    | Ebene ist sichtbar und fangbar, aber nicht auswählbar oder änderbar.                                                 |
| Linienstärke | Line Weight | `layers.lineWidth` | Dicke der Linien in Zeichnungseinheiten.                                                                             |
| Linientyp    | Line Style  | `layers.lineStyle` | Durchgezogen, gestrichelt, Strichpunkt oder verdeckt.                                                                |
| Schraffieren | Hatch       | `menu.hatch`       | Geschlossene Fläche mit einem Linienmuster füllen.                                                                   |
| Füllen       | Fill        | `menu.fill`        | Geschlossene Fläche vollflächig füllen.                                                                              |
| Einpassen    | Fit         | `menu.fit`         | Ansicht so zoomen, dass die ganze Zeichnung sichtbar ist.                                                            |

## Einstellungen

| Deutsch   | Englisch  | Schlüssel                   | Bedeutung                                                                                         |
| --------- | --------- | --------------------------- | ------------------------------------------------------------------------------------------------- |
| Zeichnung | Drawing   | `menu.drawingSettings`      | Einstellungen, die mit der Datei gespeichert werden (Einheiten, Raster, Fang, Verschiebeschritt). |
| Optionen  | Options   | `menu.applicationSettings`  | Einstellungen der App für alle Zeichnungen (Sprache, Schrift, Design).                            |
| Einheiten | Units     | `drawingSettings.units`     | mm, cm, m oder Zoll. Alle Zahlen und Eingaben gelten in dieser Einheit.                           |
| Präzision | Precision | `drawingSettings.precision` | Anzahl der Nachkommastellen in Anzeige und Maßen.                                                 |

## Offene Entscheidungen

Diese Stellen verstoßen gegen „ein Begriff pro Sache“ oder weichen von den Handbüchern in `docs/guides/` ab. Bis zur Entscheidung bleibt der heutige Text. Fundstellen: DraftBoard deutsch (`DBP41-DE_MAN.md`), englisch (`DBP41-EN_MAN.md`), Graphite (`Graphite_v13SE_UG.md`).

1. **„Anpassen“ und „Einpassen“** liegen sehr nah beieinander, bedeuten aber Trimm-Modus und Ansicht.
   - Handbuch: „Funktion Anpassen“ ist dort genau der Trimm-Modus, umgeschaltet mit `Strg` (DE ~6028, EN „Relimit“ ~5276). Die Ansicht heißt „Zoom Alles“, Kürzel `Strg+F` (DE ~10992, EN „Zoom All“ ~9816).
   - Vorschlag: „Anpassen“ bleibt. „Einpassen“ wird zu „Zoom Alles“ (englisch „Zoom All“), wie im Handbuch und mit demselben Kürzel.
2. **„Hilfslinie“ für zwei Dinge:** die kurz erscheinenden Linien beim Zeichnen und die dauerhaften Linien (`Ctrl+K`).
   - Handbuch: beide heißen Hilfslinien, unterschieden als „Hilfslinien des Zeichenassistenten“ und „Permanente Hilfslinien“ (DE Inhaltsverzeichnis ~73–74, EN „Drawing Assistant Construction Lines“ / „Permanent Construction Lines“).
   - Vorschlag: die dauerhaften heißen „Permanente Hilfslinien“ (englisch „Permanent construction lines“), die kurzen bleiben „Hilfslinien“. Damit ist der frühere Vorschlag „Konstruktionslinien“ verworfen.
3. **„Objekt verschieben“ für zwei Aktionen:** Pfeiltasten (`shortcuts.nudge`) und `Shift`+Ziehen am Griffpunkt (`help.action.moveWhole`).
   - Handbuch: DraftBoard kennt das Verschieben mit Pfeiltasten nicht. Graphite nennt es „Nudge“ (~8177), ohne deutsche Fassung.
   - Vorschlag: Pfeiltasten heißen „Mit Pfeiltasten verschieben“.
4. **„Zeichnung“ für zwei Dinge:** den Menüpunkt für die Zeichnungseinstellungen und den Namen der ersten Ebene (`layers.drawingName`).
   - Handbuch: keine Vorgabe für den Namen der ersten Ebene.
   - Vorschlag: die erste Ebene heißt „Geometrie“.
5. **„Versetzt“** (`tools.offset`) ist kein Verb wie die anderen Werkzeugnamen.
   - Handbuch: „Äquidistante“ im Menü Bearbeiten, „erzeugt äquidistante Kopien“ (DE ~7160), englisch „Offset“.
   - Vorschlag: „Äquidistante“ wie im Handbuch, oder für Laien verständlicher „Parallele“. Das ist eine Abwägung zwischen Handbuch-Treue und Einfachheit.
6. **„Ebene“ statt „Layer“:** Die App nutzt seit Kurzem „Ebene“.
   - Handbuch: DraftBoard deutsch sagt durchgehend „Layer“ (über 240 Stellen, „Layeranzeige“, „sogenannte Layer“). „Ebene“ steht dort nur für geometrische Ebenen wie die X-Y-Ebene (~13989).
   - Vorschlag: entscheiden, ob die App dem Handbuch folgt („Layer“) oder bei „Ebene“ bleibt, weil das für Laien geläufiger ist. Beides ist vertretbar, nur nicht gemischt.
