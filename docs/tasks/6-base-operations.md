# Task: Audit & Implement Full DraftBoard-Inspired Object Operations

## Context & Goal

**SnapCAD** is inspired by the interaction model and drafting workflow of **DraftBoard CAD** (predictive Drafting Assistant, control-point editing, seamless mouse + numeric precision input).

We want to ensure all core object operations from DraftBoard are available, consistent, and cleanly integrated across `src/core/`, `src/canvas/`, and `src/ui/`:

1. **Selection & Control Points:** Click/marquee selection, control-point (grip) dragging, and selection filtering.
2. **Geometric Transformations:** Move, Copy (single + linear/polar array), Rotate, Scale, and Mirror.
3. **Edge & Topology Operations:** Trim, Extend (Anpassen), Corner Trim, Split/Divide (Trennen), Fillet (Abrunden), and Chamfer (Fasen).
4. **Structure, Z-Order & Properties:** Group/Ungroup, Bring to Front / Send to Back, Duplicate, Delete, and Entity Property Editing.

---

## Phase 1: Codebase Audit (Read-Only Analysis First)

Before writing code, inspect the codebase and report which operations already exist vs. which are missing or partial:

1. Check `AGENTS.md` and `docs/guides/` for existing specifications, keyboard shortcuts, and UI conventions.
2. Inspect `src/core/tools/`, `src/core/entities/`, `src/core/math/`, and `src/ui/` (Toolbar, ContextInputHUD, context menus, `Icon.svelte`).
3. Categorize each operation below as **Implemented**, **Partial**, or **Missing** before starting Phase 2.

---

## Phase 2: Target State Specification & Implementation

### 1. Selection & Direct Control-Point Manipulation

- **Control Points (Grips):** Selecting entities displays their geometric control points (endpoints/midpoints for lines, center/quadrants for circles, vertices for polylines/rectangles). Dragging a control point reshapes the entity live with Drafting Assistant snapping and HUD precision input.
- **Marquee Selection:** Window selection (left-to-right = enclosed only) and Crossing selection (right-to-left = intersecting + enclosed).

### 2. Geometric Transformation Tools (`src/core/tools/` + `ContextInputHUD`)

Every transformation tool must work interactively with **Drafting Assistant snapping** AND accept exact numeric values via **ContextInputHUD** (`Tab` / `Enter`):

- **Move & Copy:** Already core—verify support for exact X/Y delta or distance + angle input.
- **Rotate (`rotate`):** Pick center of rotation -> pick reference angle or enter exact rotation angle (`deg`) in HUD; support optional "Copy while rotating" toggle/modifier.
- **Mirror (`mirror`):** Define mirror axis via two snapped points -> mirror selected entities; support optional "Keep original (Copy)" vs. "Replace original".
- **Scale (`scale`):** Pick base point -> scale uniformly via reference drag or exact scale factor in HUD (optionally supporting independent X/Y scale factors).
- **Array / Multi-Copy (`array` - optional/stretch if straightforward):** Linear (rows/columns + spacing) and polar (center + count + angle) duplication.

### 3. Edge & Topology Tools (`src/core/math/` + `src/core/tools/`)

- **Trim (`trim`):** Click an entity segment to trim it back to the nearest intersecting boundary entities.
- **Extend (`extend`):** Click an open entity end (line/arc) to extend it to the nearest boundary entity in its path.
- **Corner Trim (`cornerTrim`):** Click two intersecting or non-parallel lines to trim or extend both cleanly to their mutual intersection point.
- **Split / Divide (`split`):** Split an entity into two separate entities at a snapped point or intersection.
- **Fillet (`fillet`) & Chamfer (`chamfer`):** Connect two lines/segments with a tangent arc of given `Radius` (HUD input) or a bevel of given `Distance 1 / Distance 2`, automatically trimming the original corners.

### 4. Structure, Z-Order & Object Properties

- **Group / Ungroup (`Ctrl+G` / `Ctrl+Shift+G`):** Ensure grouped entities transform, select, and copy as a cohesive unit while allowing ungroup back to individual entities.
- **Z-Order (`bringToFront`, `sendToBack`):** Reorder entity draw order in the document scene (accessible via context menu / toolbar) and persist order in `.snap`.
- **Properties Editing:** Allow inspecting and editing numeric properties of selected entities (e.g., line length/angle, circle radius/diameter, layer assignment, line style/weight) with associative dimension updates.

### 5. UI, Icons (`Icon.svelte`), Undo/Redo & Localization

- **Icons:** Add any missing tool icons (`rotate`, `mirror`, `scale`, `extend`, `fillet`, `chamfer`, `split`, `bringToFront`, `sendToBack`) inline inside the centralized `Icon.svelte` using the exact `24x24` / `stroke-width="1.8"` / `currentColor` style.
- **Toolbar & Context Menu:** Organize modification tools cleanly in the Toolbar (grouped logically so the UI stays compact) and expose relevant actions in the right-click canvas context menu when entities are selected.
- **Undo/Redo & Associativity:** Every operation must record a single atomic Undo/Redo step and automatically update any linked associative `Dimension` entities.
- **Localization:** Add all new tool names, HUD labels, tooltips, and prompts to `src/core/i18n/en.json` and `src/core/i18n/de.json`.

---

## Acceptance Criteria

- [x] Phase 1 audit report clearly maps existing vs. missing DraftBoard operations.
- [x] All geometric transformations (Move, Copy, Rotate, Mirror, Scale) work with both Drafting Assistant snapping and numeric HUD input.
- [ ] Edge/topology tools (Trim, Extend, Corner Trim, Split, Fillet, Chamfer) handle geometric intersections accurately in `src/core/math/` with unit tests.
- [ ] Z-Order (Bring to Front / Send to Back), Grouping, Control-Point dragging, and Property editing work reliably and persist in `.snap`.
- [ ] All operations integrate cleanly with Undo/Redo and update associative dimensions.
- [ ] `npm run check`, `npm test -- --run`, and `npm run build` pass without errors.
- [ ] Follow `.agents/skills/conventional-commit-messages` if creating commits.

---

## Status

Audit durchgeführt. **Erledigt:** Move/Copy, Rotate/Mirror/Scale mit HUD, Trim + Corner Trim, Linear/Polar Duplicate, Offset, Copy by Path, Group/Ungroup, **Z-Order (Nach vorn/Nach hinten mit Icons)** und **Crossing-Marquee**.

**Erledigt seitdem:** numerische Bearbeitung der Auswahl (Länge/Winkel, Radius, Breite/Höhe) über die Eingabefelder der Statusleiste (`core/entities/parameters.ts`); Layer/Farbe/Stärke/Stil weiter über Ctrl+I.

**Offen:** Split/Divide, Fillet, Chamfer (komplexe Geometrie) und zugehörige Icons. Extend gibt es nur über Corner Trim (zwei Linien bis zum Schnittpunkt), nicht als eigenes Werkzeug.
