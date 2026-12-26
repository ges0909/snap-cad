# Glossar

Begriffe, wie sie in SnapCAD heißen und was sie bedeuten. Ein Begriff steht für genau eine Sache. Neue Begriffe in der Oberfläche werden zuerst hier festgelegt (siehe `AGENTS.md`).

Die Spalten **Deutsch** und **Englisch** enthalten den Text, den die App zeigt. Steht in **Schlüssel** ein Sprachschlüssel, prüft `src/core/i18n/glossary.test.ts`, dass `de.json` und `en.json` genau diesen Text enthalten (ein angehängtes „…“ oder „...“ zählt nicht mit). Begriffe ohne Schlüssel kommen nur in Erklärungen und in der Dokumentation vor.

## Zeichnen und Objekte

| Deutsch                | Englisch          | Schlüssel                | Bedeutung                                                                                                                                     |
| ---------------------- | ----------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Linie                  | Line              | `tools.line`             | Gerade Strecke zwischen zwei Punkten. Nach jeder Linie beginnt eine neue.                                                                     |
| Polylinie              | Polyline          | `tools.polyline`         | Zusammenhängender Zug aus mehreren geraden Stücken. Endet mit Doppelklick oder `Esc`.                                                         |
| Mittelpunkt-Linie      | Mid-Point Line    | `tools.midPointLine`     | Linie, die vom angeklickten Mittelpunkt in beide Richtungen gleich lang wächst.                                                               |
| Konstruktionslinie     | Construction Line | `tools.constructionLine` | Linie durch zwei Punkte, gestrichelt dargestellt als Konstruktionshilfe.                                                                      |
| Smart Wall             | Smart Wall        | `tools.smartWall`        | Doppelte Linie (Wand) mit Dicke auf der gezogenen Linie. `Shift` flippt. Layer-Wände trimmen/mergen automatisch; Kette ab Endpunkt.           |
| Parallele Linie        | Parallel Line     | `tools.parallelLine`     | Linie parallel zu einer vorhandenen Linie, im Abstand der anklickten Position.                                                                |
| Rechteck               | Rectangle         | `tools.rectangle`        | Achsparalleles Rechteck aus zwei Gegenecken.                                                                                                  |
| Polygon-Werkzeuge      | Polygon tools     | `toolGroups.polygon`     | Werkzeuggruppe für Rechtecke und reguläre Polygone.                                                                                           |
| Kreis                  | Circle            | `tools.circle`           | Kreis aus Mittelpunkt und Radius.                                                                                                             |
| Bogen                  | Arc               | `tools.arc`              | Teil eines Kreises, wahlweise über Mittelpunkt, drei Punkte oder eine Tangente aufgebaut.                                                     |
| Bogen über Mittelpunkt | Center-Point Arc  | `tools.arcCenter`        | Bogen aus Mittelpunkt, Startpunkt und Endpunkt.                                                                                               |
| Bogen über 3 Punkte    | 3-Point Arc       | `tools.arc3Point`        | Bogen, der durch drei angeklickte Punkte verläuft.                                                                                            |
| Tangentialer Bogen     | Tangent-Point Arc | `tools.arcTangent`       | Bogen mit definierter Tangentenrichtung am Startpunkt.                                                                                        |
| Objekt                 | —                 | —                        | Alles Gezeichnete: Linie, Polylinie, Rechteck, Kreis, Bogen. Maße und Schraffuren sind keine Objekte, sie hängen an Objekten.                 |
| Griffpunkt             | Grip point        | `help.context.grip`      | Kleiner Punkt an einem ausgewählten Objekt (Ecke, Endpunkt, Mittelpunkt). Ziehen ändert die Form, `Shift`+Ziehen verschiebt das ganze Objekt. |
| Gruppieren             | Group             | `menu.group`             | Mehrere Objekte zu einer Einheit zusammenfassen, die gemeinsam ausgewählt und bewegt wird.                                                    |

## Auswählen und Ändern

| Deutsch                         | Englisch                    | Schlüssel                       | Bedeutung                                                                                                                                                                                                                         |
| ------------------------------- | --------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auswählen                       | Select                      | `tools.select`                  | Werkzeug, mit dem man Objekte und Maße anklickt, aufzieht und direkt bearbeitet.                                                                                                                                                  |
| Auswahlrahmen                   | selection box               | `help.action.box`               | Nach rechts aufgezogenes Rechteck: wählt, was ganz darin liegt.                                                                                                                                                                   |
| berührte Objekte                | touched objects             | `help.action.crossing`          | Nach links aufgezogenes Rechteck: wählt auch, was es nur berührt.                                                                                                                                                                 |
| Auswahlmaske                    | Selection Mask              | `shortcuts.selectionMask`       | Filter, der festlegt, welche Objektarten, Layer und Farben sich auswählen lassen.                                                                                                                                                 |
| Verschieben                     | Move                        | `tools.move`                    | Auswahl von einem Basispunkt zu einem Ziel bewegen.                                                                                                                                                                               |
| Kopieren                        | Copy                        | `tools.copy`                    | Wie Verschieben, das Original bleibt stehen. Überall gilt: `Ctrl`/`Alt` macht aus Verschieben ein Kopieren.                                                                                                                       |
| Drehen                          | Rotate                      | `tools.rotate`                  | Auswahl um einen Basispunkt drehen.                                                                                                                                                                                               |
| Spiegeln                        | Mirror                      | `tools.mirror`                  | Auswahl an einer Achse aus zwei Punkten spiegeln.                                                                                                                                                                                 |
| Skalieren                       | Scale                       | `tools.scale`                   | Auswahl um einen Ankerpunkt mit einem Faktor vergrößern oder verkleinern. Linienstärke und Schriftgröße bleiben gleich.                                                                                                           |
| Transformieren und Duplizieren  | Transform and Duplicate     | `toolGroups.transformDuplicate` | Werkzeuggruppe für Transformationen und mehrfache Kopien.                                                                                                                                                                         |
| Parallele                       | Offset                      | `tools.offset`                  | Kopie eines Objekts in festem Abstand daneben, zum Beispiel eine Linie parallel zu einer anderen.                                                                                                                                 |
| Verschiebeschritt (Pfeiltasten) | Nudge distance (arrow keys) | `drawingSettings.nudgeDistance` | Weg, um den die Pfeiltasten die Auswahl bewegen, in Zeichnungseinheiten. `Ctrl` verdoppelt ihn. Gehört zur Zeichnung.                                                                                                             |
| Mit Pfeiltasten verschieben     | Nudge with arrow keys       | `shortcuts.nudge`               | Auswahl mit den Pfeiltasten um den Verschiebeschritt bewegen.                                                                                                                                                                     |
| Trimm-Werkzeuge                 | Trim tools                  | `toolGroups.trim`               | Werkzeuggruppe für Trimmen, Anpassen, Segmentieren und Verlängern.                                                                                                                                                                |
| Trimmen                         | Trim                        | `tools.trim`                    | Das angeklickte Stück eines Objekts zwischen zwei Schnittpunkten entfernen.                                                                                                                                                       |
| Anpassen                        | Relimit                     | `tools.relimit`                 | Gegenstück zu Trimmen: nur das angeklickte Stück behalten.                                                                                                                                                                        |
| Segmentieren                    | Split                       | `tools.split`                   | Eine offene Linie, Polylinie oder einen Bogen an einem gefangenen Punkt in zwei Objekte teilen.                                                                                                                                   |
| Gleichmäßig teilen              | Divide into equal parts     | `menu.divide`                   | Zerlegt die Auswahl im Dialog in N gleich große Teile (Linie, offene Polylinie, Bogen). Kontextmenü der Selektion, kein Werkzeug, kein Hotkey. Abgrenzung zu Segmentieren: teilt an genau einem gefangenen Punkt in zwei Objekte. |
| Verlängern                      | Extend                      | `tools.extend`                  | Ein offenes Ende bis zur nächsten Begrenzung in Verlängerungsrichtung verlängern.                                                                                                                                                 |
| Abrundung und Fase              | Fillet and Chamfer          | `toolGroups.filletChamfer`      | Werkzeuggruppe für gerundete und gerade Eckenverbindungen.                                                                                                                                                                        |
| Fase                            | Chamfer                     | `tools.chamfer`                 | Eckenverbindung zweier Linien: beide werden am Schnittpunkt auf den eingestellten Abstand gekürzt oder verlängert, eine gerade Linie verbindet die neuen Enden.                                                                   |
| Winkelfase                      | Angular Chamfer             | `tools.chamferAngular`          | Gerade Eckenverbindung zweier unabhängiger Linien. Abstand und Winkel beziehen sich auf die zweite ausgewählte Linie.                                                                                                             |
| Abrundung                       | Fillet                      | `tools.fillet`                  | Eckenverbindung zweier Linien: beide werden an den Tangentenpunkten gekürzt oder verlängert, ein tangentialer Kreisbogen mit dem eingestellten Radius verbindet die neuen Enden.                                                  |

## Hilfe beim Zeichnen

| Deutsch                | Englisch                     | Schlüssel                    | Bedeutung                                                                                                                                                    |
| ---------------------- | ---------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fang                   | Snap                         | `status.snap`                | Der Zeiger rastet an markanten Punkten ein (Endpunkt, Mitte, Schnittpunkt …). Schalter in der Kopfzeile. Die Statusleiste zeigt, welcher Fang gerade greift. |
| Fangtypen              | Snap types                   | `drawingSettings.snapFilter` | Welche Arten von Punkten der Fang berücksichtigt.                                                                                                            |
| Ausrichtung            | align                        | `snap.align`                 | Fang auf einer gedachten Linie durch einen Punkt, den man kurz überfahren hat.                                                                               |
| Lot                    | perpendicular                | `snap.perpendicular`         | Fang am Fußpunkt der Senkrechten auf ein Objekt.                                                                                                             |
| Prozentpunkt           | percent point                | `snap.percent`               | Fang an einem Punkt bei einem einstellbaren Anteil der Länge (Standard 50 %).                                                                                |
| Raster                 | Grid                         | `status.grid`                | Punktmuster in festem Abstand; der Zeiger kann darauf einrasten, solange es sichtbar ist.                                                                    |
| Rasterabstand          | Grid spacing                 | `assistant.gridSpacing`      | Abstand der Rasterpunkte in Zeichnungseinheiten.                                                                                                             |
| Ursprung               | Origin                       | `status.origin`              | Punkt (0, 0) der Zeichnung, markiert durch das rote und grüne Achsenkreuz.                                                                                   |
| Hilfslinie             | —                            | —                            | Gestrichelte Linie, die beim Zeichnen kurz erscheint und das Ausrichten an anderen Punkten erlaubt. Sie gehört nicht zur Zeichnung.                          |
| Permanente Hilfslinien | Permanent construction lines | `shortcuts.construction`     | Dauerhafte Linien (`Ctrl+K`) auf einem eigenen, gesperrten Layer, an denen man fangen kann.                                                                  |
| Meldungszeile          | —                            | —                            | Linker Teil der Statusleiste. Sagt, was gerade möglich ist und was Zusatztasten bewirken.                                                                    |
| Statusleiste           | —                            | —                            | Leiste am unteren Rand. Zeigt nur Zustand: Meldungszeile, Eingabefelder, Fangtext, Zeigerposition (oder Abstand zum Startpunkt).                             |
| Kopfzeile              | —                            | —                            | Leiste am oberen Rand mit Menüs und den Bedienelementen für Ansicht (Raster, Ursprung, Fang), Zoom und Layer.                                                |

## Bemaßung

| Deutsch            | Englisch         | Schlüssel                | Bedeutung                                                                                                             |
| ------------------ | ---------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Maß                | Dimension        | `help.context.dimension` | Ein gezeichnetes Maß in der Zeichnung (Linien, Endmarken, Zahl).                                                      |
| Geführte Bemaßung  | Guided Dimension | `tools.dimensionAuto`    | Objekt anklicken und aus einem Menü wählen, was gemessen wird. Taste `D` wechselt zu den anderen Bemaßungswerkzeugen. |
| Bemaßungswerkzeuge | Dimension tools  | `toolGroups.dimensions`  | Werkzeuggruppe für die Bemaßungswerkzeuge.                                                                            |
| assoziativ         | associative      | `hud.associative`        | Ein Maß hängt an Punkten von Objekten und passt sich an, wenn diese sich ändern.                                      |
| Anker              | —                | —                        | Der Punkt eines Objekts, an dem ein Maß hängt (zum Beispiel Ecke 2 eines Rechtecks).                                  |

## Layer und Darstellung

| Deutsch      | Englisch    | Schlüssel            | Bedeutung                                                                                                                   |
| ------------ | ----------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Layer        | Layers      | `layers.title`       | Folien, auf denen Objekte liegen. Jeder Layer hat Farbe, Linienstärke und Linientyp und lässt sich ausblenden oder sperren. |
| Geometrie    | Geometry    | `layers.drawingName` | Name des ersten Layers einer neuen Zeichnung, für die gezeichneten Objekte. Der zweite heißt „Bemaßung“.                    |
| Gesperrt     | Locked      | `layers.locked`      | Layer ist sichtbar und fangbar, aber nicht auswählbar oder änderbar.                                                        |
| Linienstärke | Line Weight | `layers.lineWidth`   | Dicke der Linien in Zeichnungseinheiten.                                                                                    |
| Linientyp    | Line Style  | `layers.lineStyle`   | Durchgezogen, gestrichelt, Strichpunkt oder verdeckt.                                                                       |
| Schraffieren | Hatch       | `menu.hatch`         | Geschlossene Fläche mit einem Linienmuster füllen.                                                                          |
| Füllen       | Fill        | `menu.fill`          | Geschlossene Fläche vollflächig füllen.                                                                                     |
| Zoom Alles   | Zoom All    | `menu.fit`           | Ansicht so zoomen, dass die ganze Zeichnung sichtbar ist.                                                                   |

## Einstellungen

| Deutsch           | Englisch      | Schlüssel                   | Bedeutung                                                                                                                                                                                                                                                            |
| ----------------- | ------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zeichnung         | Drawing       | `menu.drawingSettings`      | Einstellungen, die mit der Datei gespeichert werden (Einheiten, Raster, Fang, Verschiebeschritt).                                                                                                                                                                    |
| Optionen          | Options       | `menu.applicationSettings`  | Einstellungen der App für alle Zeichnungen (Sprache, Schrift, Design).                                                                                                                                                                                               |
| Einheiten         | Units         | `drawingSettings.units`     | mm, cm, m oder Zoll. Alle Zahlen und Eingaben gelten in dieser Einheit.                                                                                                                                                                                              |
| Präzision         | Precision     | `drawingSettings.precision` | Anzahl der Nachkommastellen in Anzeige und Maßen.                                                                                                                                                                                                                    |
| AutoSave          | AutoSave      | `settings.autoSave`         | Optionaler Schalter in den Optionen: schreibt im eingestellten Intervall (1–60 Minuten, Standard 15, standardmäßig aus) eine Sicherungskopie in den browser-eigenen Speicher (IndexedDB). Ersetzt nicht das manuelle Speichern und überschreibt nie die .snap-Datei. |
| Sicherungskopie   | Recovery copy | —                           | Von AutoSave geschriebener Stand der Zeichnung im IndexedDB. Beim Start bietet ein Dialog das Wiederherstellen oder Verwerfen an.                                                                                                                                    |
| Wiederherstellung | Recovery      | `recovery.title`            | Dialog beim Start, der eine vorhandene Sicherungskopie mit Name und Zeitstempel zum Wiederherstellen oder Verwerfen anbietet. Esc und Klick außerhalb verwerfen nichts.                                                                                              |

## Agent

| Deutsch                                     | Englisch                               | Schlüssel                  | Bedeutung                                                                     |
| ------------------------------------------- | -------------------------------------- | -------------------------- | ----------------------------------------------------------------------------- |
| Agent                                       | Agent                                  | `menu.agent`               | Coding-Agent oder LLM-Chat, der Zeichnungen live erzeugt.                     |
| Agent getrennt                              | Agent disconnected                     | `agent.bannerDisconnected` | Statusbar-Tooltip, wenn die Verbindung zum Agenten unterbrochen ist.          |
| Agent verbunden                             | Agent connected                        | `agent.statusConnected`    | Statusbar-Tooltip: Agent verbunden, keine Session aktiv.                      |
| Agent aktiv                                 | Agent active                           | `agent.statusActive`       | Statusbar-Tooltip: Agenten-Session aktiv (Dokument gesperrt).                 |
| Trennen                                     | Disconnect                             | `agent.disconnect`         | Beendet die Agenten-Verbindung und löscht das gespeicherte Pairing.           |
| Agent verbinden                             | Connect Agent                          | `menu.connectAgent`        | Header-Button: öffnet den Dialog zur manuellen Verbindung zum Agenten-Bridge. |
| Agent-Verbindung                            | Agent Connection                       | `agent.connectTitle`       | Titel des Verbindungsdialogs.                                                 |
| WebSocket-URL                               | WebSocket URL                          | `agent.connectUrl`         | Feld für die Bridge-WebSocket-Adresse im Verbindungsdialog.                   |
| Token                                       | Token                                  | `agent.connectToken`       | Authentifizierungstoken für die Bridge-Verbindung.                            |
| Pairing abgelehnt. Token prüfen.            | Pairing rejected. Check the token.     | `agent.connectAuthFailed`  | Der Bridge-Server hat das Pairing abgelehnt.                                  |
| Verbindung zur Agent-Bridge fehlgeschlagen. | Connection to the agent bridge failed. | `agent.connectFailed`      | Die Bridge-Verbindung konnte nicht hergestellt werden.                        |
| Verbinden                                   | Connect                                | `agent.connect`            | Button im Verbindungsdialog.                                                  |

## Entscheidungen

Diese Begriffe wurden gegen die Handbücher in `docs/guides/` abgeglichen (DraftBoard deutsch `DBP41-DE_MAN.md`, englisch `DBP41-EN_MAN.md`, Graphite `Graphite_v13SE_UG.md`).

1. **Anpassen** bleibt der Trimm-Modus, wie die „Funktion Anpassen“ im Handbuch (DE ~6028). Die Ansicht heißt **Zoom Alles** (`Ctrl+F`), wie im Handbuch (DE ~10992, EN „Zoom All“).
2. **Hilfslinien** sind die kurz erscheinenden Linien beim Zeichnen, **Permanente Hilfslinien** die dauerhaften (`Ctrl+K`), wie im Handbuch (DE Inhaltsverzeichnis ~73–74).
3. **Mit Pfeiltasten verschieben** statt „Objekt verschieben“, das schon für `Shift`+Ziehen am Griffpunkt steht. DraftBoard kennt die Funktion nicht, Graphite nennt sie „Nudge“.
4. **Geometrie** ist der Name der ersten Layer, damit „Zeichnung“ nur die Zeichnungseinstellungen meint.
5. **Parallele** für Offset. Das Handbuch sagt „Äquidistante“ (DE ~7160); „Parallele“ ist für Laien verständlicher.
6. **Layer** statt „Ebene“, wie im Handbuch durchgehend (über 240 Stellen) und in CAD üblich. „Ebene“ meint dort nur geometrische Ebenen.
