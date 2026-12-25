# Konzept: Smart Wall — Re-Trim bei nachträglichen Änderungen

Status: Offen. Die Wand-Auflösung läuft heute nur beim Commit einer neuen Wand
(`finishEntity` → `applySmartWall`, `src/core/entities/smartWall.ts`).

## 1. Ziel

Graphite zeichnet nach dem Löschen eines Wandsegments die restlichen Wände neu
(„After deleting a merged segment, the remaining walls redraw"). SnapCAD soll
vergleichbares Verhalten bekommen: Wenn Wände verschoben, an Griffpunkten verändert
oder gelöscht werden, sollen Same-Layer-Wände neu getrimmt/gemerged werden.

## 2. Ist-Zustand

- Auflösung nur bei Entstehung (`applySmartWall`, drei Phasen: drawn wall
  trimmt an Bestand, kollineares Merge, Split der Bestandswände an
  Achs-Kreuzungen).
- Die Trims sind destruktiv: Die neue Wand verliert Teile, Bestandswände
  werden in Stücke zerlegt. Es gibt kein „Original" mehr, aus dem neu
  aufgelöst werden könnte.
- Verschmolzene Wände sind eine Entity; Löschen entfernt den ganzen Zug.

## 3. Optionen

| Option                           | Beschreibung                                                                                              | Aufwand | Risiko                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------- |
| A. Re-Resolve bei jeder Mutation | Bei Move/Grip/Delete alle Same-Layer-Wände des Layers neu auflösen                                        | hoch    | Destruktive Trims sind nicht umkehrbar; „neu auflösen" braucht Originalgeometrie    |
| B. Render-Zeit-Clipping          | Wände behalten volle Geometrie; interne Kanten werden beim Rendern gegen andere Same-Layer-Wände geclippt | mittel  | Trefferprüfung/Selektion bleibt auf voller Geometrie; Doppellinien-Look ändert sich |
| C. Nicht-destruktives Modell     | Wand speichert Originalachse + Liste der Schnitte; Auflösung leitet Stücke ab                             | hoch    | Schema-Änderung, Serialisierung, DXF, Griffe, Dimensionen                           |

## 4. Empfehlung

Zuerst Option B als Machbarkeits-Spike: Sie liefert den sichtbaren
Graphite-Effekt (keine internen Nahtlinien an Stößen) ohne Schema-Eingriff
und macht Option A/C später einfacher, weil die Entity-Geometrie intakt
bleibt. Vorher entscheiden: Sollen getrimmte Kanten auch für Fang und
Selektion unsichtbar sein (dann muss die Trefferprüfung mitclipsen)?

## 5. Offene Fragen

- Soll ein Merge rückgängig machen, wenn die Wände auseinander gezogen werden?
- Wie verhalten sich Bemaßungen und Schraffuren, die an Wandstücken hängen?
- Wall-Symbole (Tür-/Fenster-Öffnungen) bauen auf derselben Mechanik auf —
  gemeinsam planen oder getrennt?
