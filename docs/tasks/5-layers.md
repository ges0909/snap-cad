# Task: Audit & Complete Layer Definition and Layer Selection (with Default Geometry & Dimension Layers)

## Context & Goal

According to `README.md` and the repository layout, Snapline CAD plans for multi-layer organization (`src/core/layers/` and `src/ui/LayerPanel`). Before implementing changes, we need to audit what parts of layer definition, state management, persistence, rendering, and UI selection are already implemented—and then complete any missing pieces to reach a clean, full-featured target state.

Every newly created drawing must initialize with **two default layers**:

1. A primary **Drawing / Geometry layer** (active by default for geometry tools).
2. A dedicated **Dimensions layer** (used automatically when creating dimensions, unless configured otherwise).

---

## Phase 1: Codebase Audit (Read-Only Analysis First)

Inspect the codebase and report findings before writing code:

1. **Core Layer Model (`src/core/layers/` & `src/core/entities/`):**
   - Check how default layers are currently initialized when creating a new document.
   - Verify which layer properties are supported (`id`, `name`, `visible`, `locked`, `color`, `lineWeight`, `lineStyle`: `solid` | `dashed` | `center` | `hidden`).
   - Check how entities (`Line`, `Circle`, `Arc`, `Rectangle`, `Polyline`, `Dimension`) reference a `layerId` and whether `Dimension` entities already route to a specific layer or just use the active layer.
2. **Canvas & Snapping Integration (`src/canvas/`, `src/core/assistant/`, `src/core/tools/`):**
   - Check if `SceneCanvas` applies layer visibility, color, line weight, and line dash patterns when rendering entities.
   - Check if locked or hidden layers are properly excluded from hit-testing, selection, editing, and snapping.
3. **Storage & Interchange (`src/core/storage/`):**
   - Check if `.snapline.json` (`DocumentSchema`) and `.dxf` import/export serialize and restore layers and entity `layerId` assignments.
4. **UI & Layer Selection (`src/ui/`):**
   - Check if `LayerPanel` exists and is mounted in the main app layout.
   - Verify which interactive controls exist: selecting the active layer, creating/renaming/deleting layers, toggling visibility/lock, changing layer color/weight/style, and moving selected entities to another layer.
5. **Specs & Localization:**
   - Cross-check `AGENTS.md`, `docs/guides/`, and `src/core/i18n/` (`en.json`, `de.json`) for layer specifications and translation keys.

**Output of Phase 1:** Provide a concise status summary (Implemented / Partial / Missing) before proceeding to Phase 2.

---

## Phase 2: Target State Specification & Implementation

Complete or refine the implementation so the following target state is fully met:

### 1. Default Two-Layer Initialization & Layer Definition (`src/core/layers/`)

- **Two Default Layers on New Drawing:**
  1. **Drawing Layer** (e.g., internal role `geometry` / default name localized or standard `"0"` / `"Drawing"` / `"Zeichnung"`—check `AGENTS.md` and `docs/guides/` for naming conventions): Set as the initial **active layer**, non-deletable, solid stroke.
  2. **Dimensions Layer** (e.g., internal role `dimensions` / default name localized `"Dimensions"` / `"Bemaßung"`): Distinct default styling (e.g., thinner `lineWeight` and/or accent/secondary color for visual clarity), visible and unlocked by default.
- **Dimension Tool Routing:**
  - When creating new `Dimension` entities (linear, aligned, radial/diameter, angular), assign them automatically to the dedicated **Dimensions layer** (if present/configured), while standard geometry tools (`Line`, `Circle`, `Arc`, `Rectangle`, `Polyline`) inherit the currently **active layer**.
  - Users can still manually move dimensions to any other layer afterward.
- **Layer Properties & Management:**
  - Each layer defines: `id`, `name`, `visible` (boolean), `locked` (boolean), `color` (hex/CSS color), `lineWeight` (numeric width), and `lineStyle` (`solid` | `dashed` | `center` | `hidden`).
  - Support adding, renaming, reordering, and deleting custom layers (preventing deletion of the base drawing layer and safely reassigning orphaned entities if the dimensions or custom layers are deleted).

### 2. Layer Selection & Management UI (`src/ui/LayerPanel.svelte`)

- **Active Layer Selection:** Users can select the active drawing layer with a single click in `LayerPanel` (and optionally via a compact active-layer indicator/selector in the Toolbar or StatusBar).
- **Layer Controls:** Each layer row allows toggling `visible` (eye icon) and `locked` (lock icon), editing `name`, `color`, `lineWeight`, and `lineStyle`.
- **Selection-to-Layer Workflow:** When one or more entities are selected on the canvas:
  - Display their current layer (or `"Mixed"` if across multiple layers).
  - Allow reassigning the selected entities to another layer directly from `LayerPanel` (or properties/context menu).

### 3. Canvas, Snapping & Undo/Redo Integration

- Entities on hidden layers are neither rendered nor snappable/selectable.
- Entities on locked layers are rendered normally, can optionally be snapped to (per product guides in `docs/guides/`), and cannot be selected, moved, trimmed, or deleted.
- Layer creation, deletion, property changes, and entity layer reassignments integrate cleanly with the Undo/Redo history stack (`Ctrl+Z` / `Ctrl+Y`).

### 4. Persistence & Localization

- Full round-trip persistence in `.snapline.json` and `.dxf` (mapping layer names, colors, line types, and visibility/lock states).
- Localize default layer names (`Drawing` / `Zeichnung`, `Dimensions` / `Bemaßung`) and all layer UI labels/tooltips in `src/core/i18n/en.json` and `src/core/i18n/de.json`.

---

## Acceptance Criteria

- [x] Phase 1 audit report clearly lists what already exists vs. what is missing.
- [x] Creating a new drawing automatically initializes both the **Drawing** layer (active) and the **Dimensions** layer.
- [x] Geometry tools draw on the active layer, while new dimensions are automatically placed on the **Dimensions** layer.
- [x] Users can create, configure, and select the active layer in `LayerPanel`, and reassign selected entities between layers.
- [x] Undo/Redo cleanly reverses layer changes and entity layer reassignments.
- [x] `npm run check`, `npm test -- --run`, and `npm run build` pass with unit tests covering default two-layer creation, dimension layer routing, selection reassignment, and storage serialization.
- [x] Follow `.agents/skills/conventional-commit-messages` if creating commits.

---

## Status

Erledigt: Zwei Default-Layer (Drawing/Dimensions) mit lokalisierten Namen, Dimensions-Routing, Layer-Verwaltung inkl. Neuzuweisung der Auswahl, Statusbar-Layer-Select, Undo/Redo und Tests.

Layer-**Reihenfolge** ist implementiert (Hoch/Runter-Buttons im Layer-Panel, Undo-fähig). DXF-Roundtrip speichert Layer-Name, Farbe (Truecolor, Gruppe 42) und Linientyp (solid/dashed/center/hidden). Sichtbarkeit, Sperrung und Linienstärke sind im DXF-Format nicht abbildbar.
