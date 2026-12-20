# Task: Audit & Implement Hatching and Solid Fills (DraftBoard-Inspired)

## Context & Goal

The product guides in `docs/guides/` describe crosshatching and solid filling as part of the DraftBoard interaction model:

- `DBP41-EN_MAN.md`: chapter **Text, Fills and Crosshatches**, sections **Crosshatching and Solid Fills** (p. 96), **Crosshatching** (p. 189), **Advanced Crosshatching** (p. 208), appendix **Crosshatch Patterns**
- `DBP41-DE_MAN.md`: corresponding German sections **Text und Schraffuren**, **Schraffuren und Füllungen** (p. 105)
- `Graphite_v13SE_UG.md`: additional reference material

Snapline CAD currently has **no hatch or fill entities** in `DocumentSchema`. This task defines and implements the feature so enclosed areas can be pattern-hatched or solid-filled, following the guides.

## Reference Behavior from the Guides

- **Commands (Pen menu):** `Fill` (solid fill in current pen color, `Ctrl+B`), `Solid Fill`, `Crosshatch` (pattern dialog), `Hatch` (current pattern, `Ctrl+H`)
- **Boundaries:** closed loops selected with Selection or Tracer; outer lines define the area, inner loops (holes/cutouts) are excluded; no extra objects
- **Associativity:** hatch/fill updates automatically when the dimensions of the enclosed area change
- **Crosshatch dialog:** pattern list with **DIN/ISO** subdirectories, **Spacing** (with units), **Angle**, preview; default pattern via Preferences
- **Custom patterns:** `.pat` files can extend the hatch library (later phase)

---

## Phase 1: Codebase Audit (Read-Only Analysis First)

1. Inspect `src/core/storage/DocumentSchema.ts` for entity model extension points (new hatch/fill entity type, separate collection, or extension of existing unions)
2. Inspect `src/canvas/SceneCanvas.ts` rendering for clipping/pattern fill options
3. Inspect `src/core/storage/serialization.ts` and `dxf.ts` for persistence and interchange impact
4. Cross-check `docs/guides/` sections above and `src/core/i18n/` for required keys

**Output of Phase 1:** concise status summary (Missing / Partial / Implemented) before Phase 2.

---

## Phase 2: Target State Specification & Implementation

### 1. Data Model & Persistence

- New hatch/fill entity shape covering: boundaries (outer loop + inner loops as entity references or geometry), `kind: 'pattern' | 'solid'`, pattern id, spacing, angle, color (BY_LAYER capable), `layerId`
- Full round-trip in `.snapline.json` with validation; schema version handling for existing files
- DXF interchange: evaluate R2000 `HATCH` support; explicit import/export only if straightforward

### 2. Boundary Selection

- Select closed loops as hatch/fill boundaries; inner loops are treated as holes and excluded
- Clear feedback which loops are active boundaries; no extraneous objects
- Optional Tracer-style boundary picking as follow-up

### 3. Commands & UI

- **Fill** (solid, current color) and **Hatch** (current pattern) commands with shortcuts `Ctrl+B` / `Ctrl+H`
- **Crosshatch dialog:** DIN/ISO pattern list, spacing with unit handling, angle, live preview
- Toolbar/context menu entries and icons in the centralized icon component (24×24, stroke-width 1.8, currentColor)

### 4. Rendering

- `SceneCanvas` renders pattern hatching clipped to the boundary loops and solid fills with layer/entity color rules (BY_LAYER)
- Hidden/locked layer behavior consistent with other entities

### 5. Undo/Redo, Associativity & Localization

- Every operation records a single atomic Undo/Redo step
- Hatch/fill geometry updates when referenced boundary entities change
- All new tool names, dialog labels, patterns and tooltips in `en.json` and `de.json` (synchronized)

---

## Acceptance Criteria

- [ ] Phase 1 audit report lists what exists vs. what is missing
- [ ] Enclosed areas can be solid-filled and pattern-hatched with DIN/ISO patterns, spacing and angle
- [ ] Inner loops are excluded from hatch/fill areas
- [ ] Hatch/fill persists in `.snapline.json` and survives undo/redo
- [ ] Hatch/fill updates when boundary geometry changes (associativity)
- [ ] `npm run check`, `npm test -- --run`, and `npm run build` pass with unit tests for the new core logic
- [ ] Follow `.agents/skills/conventional-commit-messages` if creating commits

---

## Status

**Stage 1 (Core) erledigt:** `HatchEntityData` + optionales `hatches`-Array in `DocumentSchema`, Validierung und Roundtrip in `serialization.ts`, Core-Geometrie in `src/core/entities/hatch.ts` (Boundary-Loops für geschlossene Polylines/Rechtecke/Kreise, Hatch-Segmente mit Even-Odd-Regel inkl. Löcher, Starter-Muster `HATCH_PATTERNS`). 143 Tests grün.

**Stage 2 erledigt:** Rendering in `SceneCanvas` (Solid Fill mit Even-Odd, Pattern-Segmente, Layer-Farben/Sichtbarkeit), Commands **Fill (`Ctrl+B`)** und **Hatch (`Ctrl+H`)** plus Crosshatch-Dialog (Muster/Abstand/Winkel), Kontextmenü-Einträge mit Icons, i18n en/de. Fehlende Boundary-Entities werden beim Rendering übersprungen.

**Weiter offen:** Linien/Bögen als Boundaries, vollständige DIN/ISO-Musterbibliothek, Tracer, DXF-`HATCH`.
