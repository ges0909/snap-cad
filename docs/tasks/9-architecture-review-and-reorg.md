# Task: Architektur-Review und sichere Neuorganisation

Analysiere diese gewachsene, per Vibe-Coding entstandene Anwendung, erstelle einen risiko-sortierten Architektur-Review und plane bzw. begleite die schrittweise Neuorganisation nach Best Practices, ohne bestehende Funktionalität zu verlieren.

## Zusammenspiel mit `ponytail` und `caveman`

- **Phase 1 bis 3 (Bestandsaufnahme, Review, Zielstruktur):** Pausiere `ponytail` (`/ponytail off`) und `caveman` (`normal mode`), damit Trade-offs, Modul-Grenzen und Umbau-Reihenfolgen vollständig begründet werden und bestehende Vibe-Coding-Strukturen nicht künstlich zementiert werden.
- **Phase 4 (Test-Absicherung):** Schreibe klare Characterization Tests an den äußeren Systemgrenzen, bevor Dateien verschoben werden.
- **Phase 5 (Schrittweiser Umbau):** Schalte `/ponytail` (`lite` oder `full`) wieder ein, sobald die Zielstruktur freigegeben ist. So werden bestehende Helfer wiederverwendet, statt beim Refactoring neue Wrapper zu erfinden.

## Verbindliche Leitplanken

1. **Keine Code-Änderungen vor Freigabe:** In den Phasen 1 bis 3 wird ausschließlich gelesen, analysiert und geplant.
2. **Verhalten einfrieren:** Öffentliche Schnittstellen, API-/CLI-Verträge, Rückgabeformate, Validierungen, Seiteneffekte und Fehlerbehandlung bleiben unverändert.
3. **Struktur vor Logik:** Datei-Umzüge, Umbenennungen und Modul-Trennungen erfolgen immer in eigenen, kleinen Commits – strikt getrennt von Bugfixes oder Feature-Änderungen.
4. **Flache, domänenorientierte Zielstruktur:** Trenne echte Verantwortlichkeiten (Transport/UI, Fachlogik, Datenzugriff/externe Dienste). Lege keine spekulativen Interfaces, Abstraktionsschichten oder Fabriken „für später“ an.
5. **Nachweis nach jedem Schritt:** Nach jedem einzelnen verschobenen oder getrennten Modul müssen Build, Typprüfung, Linter und Tests grün sein, bevor der nächste Schritt beginnt.
6. **Ehrliche Abdeckung:** Liste am Ende jeder Analyse explizit auf, welche Verzeichnisse, Laufzeitpfade oder Konfigurationen nicht geprüft wurden.

## Ablauf

### Phase 1: Ist-Zustand kartieren (Read-only)

Erfasse die tatsächliche Architektur direkt aus dem Repository:

- **Einstiegspunkte:** Server-Start, CLI-Kommandos, Worker, Cronjobs, Build-Skripte.
- **Modul- und Ordnerkarte:** Welche Bereiche existieren und welche Aufgaben vermischen sie aktuell?
- **Daten- und Kontrollflüsse:** 2 bis 4 zentrale Abläufe vom Eingang (Request, Event, UI-Aktion) bis zur Persistenz oder externen API (als kompaktes Mermaid-Sequenz- oder Flussdiagramm).
- **Zustand und Integrationen:** Datenbanken, Caches, Dateisystem, globale Variablen, Hintergrund-Queues, Drittanbieter-APIs und Umgebungsvariablen.
- **Vorhandene Absicherung:** Bestehende Tests, Typprüfungen, Linter, CI-Konfiguration und Startbefehle.

### Phase 2: Risiko-sortierter Architektur-Review

Bewerte den Ist-Zustand anhand konkreter Dateipfade und Symbole (keine allgemeinen Lehrbuch-Tipps ohne Fundstelle):

- **Grenzen und Kopplung:** Vermischung von UI/HTTP-Handlern mit Fachlogik und Datenbankabfragen, zyklische Importe, versteckte Seiteneffekte.
- **Kohäsion und Größe:** Übergroße Dateien oder Funktionen mit mehreren unabhängigen Änderungsgründen, duplizierte Geschäftsregeln.
- **Zustand und Fehlerpfade:** Unkontrollierter globaler Zustand, verschluckte Fehler, fehlende Timeouts oder inkonsistente Transaktionsgrenzen.
- **Testbarkeit und Konfiguration:** Hart kodierte Abhängigkeiten, schwer isolierbare Zeit-/Netzwerk-/Dateizugriffe, verstreutes Lesen von Umgebungsvariablen.

Ordne maximal 20 Befunde in genau drei Stufen ein:

| Stufe          | Kriterium                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `Must fix`     | Akutes Ausfall-, Datenverlust-, Sicherheits- oder schweres Regressionsrisiko; blockiert sicheres Weiterentwickeln |
| `Should fix`   | Spürbare Bremse im Alltag (starke Kopplung, vermischte Schichten, fehlende Testgrenzen)                           |
| `Nice to have` | Lokale Unsauberkeit, Benennung oder fehlende Doku ohne nennenswertes Risiko                                       |

Gib für jeden Befund an: **Stufe**, **Fundstelle** (`pfad/zur/datei:zeile`), **Problem**, **Auswirkung** und **kleinster sicherer Schritt**.

### Phase 3: Zielstruktur und Umbau-Fahrplan (Stopp zur Freigabe)

Erstelle vor dem ersten Eingriff einen kompakten Plan:

1. **Ziel-Verzeichnisbaum** (gruppiert nach Fachbereichen/Features mit klaren Import-Regeln, z. B. Transport -> Fachlogik -> Infrastruktur).
2. **Behalten vs. Umbauen:** Liste ausdrücklich auf, welche funktionierenden Teile bewusst unverändert bleiben.
3. **Geordnete Commit-Serie:** Kleine, einzeln rückrollbare Schritte (jeweils Ziel, betroffene Dateien, erwartetes Risiko, Prüfkommando).

Lege nach ausdrücklicher Freigabe durch den Nutzer auf Wunsch für jeden Schritt eine eigene Folge-Task-Datei im selben Task-Ordner an, die auf die Leitplanken dieser Datei verweist. Warte hier auf die Freigabe.

### Phase 4: Bestehendes Verhalten absichern

Prüfe für jeden Bereich, der umgebaut werden soll, ob das aktuelle Verhalten durch automatisierte Tests abgedeckt ist. Wo Lücken bestehen:

- Schreibe **Characterization Tests** gegen die bestehenden äußeren Schnittstellen (Eingabe -> beobachtbare Ausgabe, Statuscodes, gespeicherter Zustand, Fehlerfälle).
- Teste beobachtbares Verhalten statt interner Implementierungsdetails, damit die Tests beim späteren Verschieben unverändert grün bleiben.
- Führe die gesamte Test-Suite aus und halte den grünen Ausgangszustand fest.

### Phase 5: Schrittweise Neuorganisation

Arbeite den freigegebenen Fahrplan exakt einen Schritt nach dem anderen ab:

1. Verschiebe Dateien oder trenne genau eine Verantwortung (z. B. Datenzugriff aus einem Handler herausziehen), ohne fachliche Regeln zu verändern.
2. Aktualisiere Importe und Referenzen vollständig; entferne keine scheinbar ungenutzten Exporte ohne Suche im gesamten Repository.
3. Führe Build, Typprüfung, Linter und Tests aus.
4. Bei Fehlschlag: Ursache sofort beheben oder den einzelnen Schritt sauber zurücksetzen – niemals den nächsten Schritt auf rotem Stand starten.
5. Berichte nach jedem Schritt kurz: geänderte Dateien, ausgeführte Prüfkommandos mit Ergebnis und nächster geplanter Schritt.

## Ausgabeformat für den Review-Bericht

1. **Kurzfassung** (3 bis 5 Sätze zum Gesamtzustand und größten Hebel)
2. **Ist-Architektur** (Einstiegspunkte, Modul-Übersicht, Mermaid-Diagramm der Hauptflüsse)
3. **Priorisierte Befunde** (`Must fix`, `Should fix`, `Nice to have` – insgesamt höchstens 20)
4. **Vorgeschlagene Zielstruktur und Commit-Fahrplan**
5. **Nicht geprüfte Bereiche und offene Annahmen**

## Status

Review (Phase 1–3) liegt lokal in `.agents/tasks/9-architecture-review-report.md`. Umsetzung des freigegebenen Fahrplans:

| Schritt | Ergebnis                                                                                                                                                                                                                                                        |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0       | Erledigt: Typprüfung der E2E-Tests (`tests/tsconfig.json`), `format:check`, Importregeln in `src/architecture.test.ts`                                                                                                                                          |
| 1       | Erledigt: E2E-Characterization in `tests/e2e/characterization.spec.ts` (bei jedem späteren Schritt ergänzt)                                                                                                                                                     |
| 2       | In Schritt 5 und 6 aufgegangen (Unit-Test je verschobener Funktion)                                                                                                                                                                                             |
| 3       | Erledigt: `core/tools/ToolTypes.ts`                                                                                                                                                                                                                             |
| 4       | Erledigt: `browserLocale()` in `adapters/UserPreferences.ts`, `core/i18n` ohne `navigator`                                                                                                                                                                      |
| 5       | Erledigt: `core/entities/integrity.ts`                                                                                                                                                                                                                          |
| 6       | Erledigt: `closedBoundaryIds`, `pointsInArea`, `unionBounds`; dabei Fehler gefunden und behoben: `Ctrl+C`/`Ctrl+X` kopierten nichts (`structuredClone` auf `$state`-Proxy)                                                                                      |
| 7       | Erledigt: `core/history/DocumentHistory.ts`                                                                                                                                                                                                                     |
| 8       | Erledigt: gemeinsamer Pfad `applyDocument` für Undo/Redo, Neu, Öffnen                                                                                                                                                                                           |
| 9       | Verkleinert: gemeinsame Fehlerbehandlung `runFileAction` statt `ui/fileActions.ts` (Kontextobjekt hätte nur durchgereicht)                                                                                                                                      |
| 10      | Ausgelassen: `applyOperation` ruft `core/entities/duplicate.ts` bereits nur auf                                                                                                                                                                                 |
| 11      | Verkleinert: Schraffur-Werte in `HatchDialog`, Operations-/Bearbeiten-Werte als je ein Objekt; Auswahlfilter bleibt in `App.svelte`                                                                                                                             |
| 12–17   | Ersetzt: Strg-Befehle aus `COMMAND_SHORTCUTS` (`commandForKey`), benannte Schritte in `pointerUp`, `pointerDown`, `pointerMove`; Tangenten-Regel als `core/assistant/tangentGesture.ts`. Keine eigenen Dateien für die Handler (bräuchten großes Kontextobjekt) |
| 18      | Erledigt: `core/entities/dimensions/` (resolve, hit, anchors, build)                                                                                                                                                                                            |
| 19      | Bereits erfüllt: `SceneCanvas.render()` hat rund 65 Zeilen und ruft je Durchgang eine private Methode auf; die 330 Zeilen im Review waren eine Fehlmessung                                                                                                      |
| 20      | Erledigt: Verzeichnisbaum und Importregeln in `AGENTS.md`, keine Inline-`import('…')`-Typen mehr in `App.svelte`                                                                                                                                                |

Offen als eigene Aufgaben (Verhaltensänderungen, außerhalb des Umbaus): genauere Meldungen bei Dateifehlern, Hinweis bei nicht gespeicherten Einstellungen, automatische Sicherung bei Absturz.
