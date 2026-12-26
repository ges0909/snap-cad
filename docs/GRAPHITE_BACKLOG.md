# Graphite 2D Backlog Reconciliation

Baseline: `e3151ff` (`feat: add angular chamfer tool`).

This document reconciles the SnapCAD backlog with `guides/Graphite_v13SE_UG.md`. Chapter and heading names refer to that guide. It separates product gaps from engineering work and does not commit SnapCAD to clone every Graphite feature. This is the authoritative coverage inventory; the priorities remain proposals.

## Conventions

- **Status:** `Implemented` means the basic operation exists, not every Graphite option. `Partial` means a useful subset exists. `Missing` means no dedicated implementation was found. `Not planned` marks an explicit scope exclusion or decision, not an accidental gap.
- **2D scope:** `Core 2D` fits the current drafting model. `Extended 2D` needs a larger subsystem or a product decision. `Scope decision` means the classification itself is undecided. `Out of scope` is outside the current single-model, 2D PWA vision. `Engineering` is not a Graphite product operation.
- **Proposed priority:** `Done` needs no product work. `P1` contains the next candidate slices. `P2` is important later work. `P3` is large, optional or undecided. `Decision` needs a scope decision first. `Out` is excluded under the current vision. Priorities are proposals, not approved commitments.
- **Headings:** Composite cells join related guide headings with `+` or `/`. `Arrange →` and `Views Menu →` describe menu paths rather than literal headings.

## Environment and Drafting Assistant

| Graphite section                | Operation                                                                             | SnapCAD status                                                                                              | 2D scope | Proposed priority |
| ------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------- | ----------------- |
| Ch. 2/4, The Drafting Assistant | Predictive snapping, wake points, dynamic construction guides and construction angles | Implemented basic: SnapEngine, construction guides, tangent gestures and permanent construction lines exist | Core 2D  | Done              |
| Ch. 5, Pen Characteristics      | Color, weight and pattern on layers and as per-entity overrides                       | Implemented                                                                                                 | Core 2D  | Done              |
| Ch. 5, Pen Styles               | Named, redefinable pen styles                                                         | Partial: layer styles and entity overrides exist; Graphite's named pen-style system is missing              | Core 2D  | P2                |
| Ch. 5, Setting Units            | mm, cm, m and inch with real-world size preservation                                  | Implemented                                                                                                 | Core 2D  | Done              |
| Ch. 5, The Grid                 | Grid display, spacing, subdivisions, color and grid snapping                          | Implemented basic: visibility, spacing, theme colors and SnapEngine grid candidates exist                   | Core 2D  | Done              |

## Interaction and view control

| Graphite section                                     | Operation                                                                       | SnapCAD status                                                         | 2D scope    | Proposed priority |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------- | ----------------- |
| Ch. 3, Tool Palette + Tool Subpalettes               | Tool selection, grouped variants and displayed last-used icon                   | Implemented                                                            | Core 2D     | Done              |
| Ch. 3, Selecting a Tool from a Subpalette            | Press-drag-release selection                                                    | Partial: click arrow, then click entry; keyboard support exists        | Core 2D     | P3                |
| Ch. 3, Tear Off Palettes                             | Detach, reposition and save subpalettes                                         | Missing                                                                | Extended 2D | P3                |
| Ch. 3, Smart Pointer and Hot Spot                    | Tool-shaped pointer with next-point indicator                                   | Missing                                                                | Core 2D     | P3                |
| Ch. 3, Pointer Locator, Message Line and Status Line | Position feedback, step help and numeric HUD                                    | Implemented                                                            | Core 2D     | Done              |
| Ch. 7, Drawing Techniques                            | Click and drag construction with rubber-band previews                           | Partial: common workflows exist, not every Graphite variant is covered | Core 2D     | P2                |
| Ch. 13, Zooming, Panning and Miscellaneous Tools     | Zoom, pan, Zoom All, Zoom Previous, magnifying glass, stroke zoom and measuring | Partial: zoom/pan/Zoom All exist; other variants are missing           | Core 2D     | P3                |
| Ch. 13, Layers and Layer Groups                      | Layer create/rename/delete/visibility/lock/current layer and layer groups       | Partial: basic layers exist; layer groups are missing                  | Core 2D     | P3                |

## Drawing tools

| Graphite section                            | Operation                                               | SnapCAD status                                                                   | 2D scope       | Proposed priority |
| ------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------- | ----------------- |
| Ch. 7, Single Line Tool                     | Independent line between two points                     | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Mid-Point Line Tool                  | Line growing symmetrically from its midpoint            | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Connected Lines Tool                 | Continuous polyline chain                               | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Construction Lines Tool              | Temporary and permanent construction lines              | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Parallel Lines Tool                  | Parallel line at a specified distance                   | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Smart Wall Tool                      | Double-line walls with same-layer trim/merge            | Partial: resolution runs only on commit; later move/grip/delete does not re-trim | Core 2D        | P1                |
| Ch. 7, Wall Symbols + Ch. 17, Smart Symbols | Parametric symbols cutting and re-closing wall openings | Missing                                                                          | Core 2D        | P2                |
| Ch. 17, Symbols                             | Insert, browse, import and edit symbol documents        | Missing: no symbol document or library model                                     | Extended 2D    | P3                |
| Ch. 7, Creating a Point                     | Zero-length line used as a point object                 | Missing: no point entity and zero-length lines are rejected                      | Scope decision | Decision          |
| Ch. 7, Arc Tools                            | Center-point, 3-point and tangent-point arcs            | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Circle Tools                         | Center, opposite-point, 3-point and tangent circles     | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Ellipse Tools                        | Four ellipse construction methods in the UI             | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Polygon Tools                        | Rectangle, inscribed polygon and circumscribed polygon  | Implemented                                                                      | Core 2D        | Done              |
| Ch. 7, Spline Tools                         | Through-point/vector splines and control-point editing  | Missing: no spline entity or tool                                                | Extended 2D    | P3                |

## Selection and control points

| Graphite section                         | Operation                                                      | SnapCAD status                                                                                                                                | 2D scope       | Proposed priority |
| ---------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------- |
| Ch. 9, Selection Tool                    | Click, Shift/Ctrl-click, marquee, deselect and group expansion | Implemented                                                                                                                                   | Core 2D        | Done              |
| Ch. 9, Select by Line Tool               | Dedicated line-crossing selection                              | Partial: crossing marquee exists, but no dedicated tool                                                                                       | Core 2D        | P2                |
| Ch. 9, Tracer Tool                       | Trace a connected boundary through intersections               | Missing                                                                                                                                       | Core 2D        | P2                |
| Ch. 9, Select by Polygon Tool            | Arbitrary polygon selection                                    | Missing: only rectangular marquee exists                                                                                                      | Core 2D        | P2                |
| Ch. 9, Eye Dropper Tool                  | Copy properties between entities                               | Missing                                                                                                                                       | Core 2D        | P2                |
| Ch. 9, Select All and Selection Mask     | Select all and filter by type/layer/color                      | Implemented                                                                                                                                   | Core 2D        | Done              |
| Ch. 9, Show Points and Selectable Points | Toggle visible points and fence-select hidden points           | Partial: grips and marquee point collection exist; global point display modes are missing                                                     | Core 2D        | P2                |
| Ch. 10, Move Tool                        | Visible move grip as an alternative to Shift+drag              | Not planned (undecided)                                                                                                                       | Scope decision | Decision          |
| Ch. 9/10, Selecting Points and Sizing    | Rectangle corner point-stretch                                 | Implemented: marquee selects rectangle corners; dragging one corner resizes like the grip, all four translate; two/three corners are rejected | Core 2D        | Done              |
| Ch. 10, Sizing Objects with Tools        | Exact point sizing with Selection and Move tools               | Partial: rectangle corner point-stretch and HUD editing exist; numeric Move-tool point sizing and further point variants are missing          | Core 2D        | P2                |

## Editing, transformation and arrange

| Graphite section                                      | Operation                                              | SnapCAD status                                                                                                                                                          | 2D scope       | Proposed priority |
| ----------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------- |
| Ch. 10, 2-Entity Fillet Tool                          | Tangent fillet between two entities                    | Partial: lines/rectangle sides/polyline segments exist; curves, mixed polyline combinations, Shift=Corner and Ctrl=No trim are missing                                  | Core 2D        | P2                |
| Ch. 10, 3-Entity Fillet Tool                          | Fillet tangent to three entities                       | Missing                                                                                                                                                                 | Extended 2D    | P3                |
| Ch. 10, 2-Entity Chamfer Tool                         | Equal-distance chamfer                                 | Partial: lines/rectangle sides/polyline segments exist; curves, mixed polyline combinations, Shift=Corner and Ctrl=No trim are missing                                  | Core 2D        | P2                |
| Ch. 10, Angular Chamfer                               | Distance/angle chamfer                                 | Partial: two independent lines exist; other targets and modifiers are missing                                                                                           | Core 2D        | P2                |
| Ch. 10, Trim Tools — Simple Trim Tool + Relimit Tool  | Trim removed interval or retained interval             | Implemented                                                                                                                                                             | Core 2D        | Done              |
| Ch. 10, Segment Tool                                  | Split at intersections                                 | Implemented                                                                                                                                                             | Core 2D        | Done              |
| Ch. 10, Corner Trim Tool                              | Extend/shorten two objects into a corner               | Partial: `cornerTrimAtPoint()` handles two lines as a trim fallback; full picks and modifiers are missing                                                               | Core 2D        | P2                |
| Ch. 10, Extending Lines to a Theoretical Intersection | Extend one line to another line                        | Partial: extend and corner fallback exist; the exact Ctrl-click workflow is missing                                                                                     | Core 2D        | P2                |
| Ch. 10, Move, Rotate, Expand/Shrink and Mirror        | Basic transformation tools                             | Implemented                                                                                                                                                             | Core 2D        | Done              |
| Ch. 10, Stretch Tool                                  | Resize along one axis at a specified angle             | Missing                                                                                                                                                                 | Core 2D        | P2                |
| Ch. 10, Transformation Tools overview                 | Vector-defined transformation                          | Missing; the guide names it in the overview without a dedicated workflow                                                                                                | Scope decision | Decision          |
| Ch. 10, Duplication Tools                             | Linear/Polar Duplicate, Copy by Path and Offset basics | Implemented                                                                                                                                                             | Core 2D        | Done              |
| Ch. 10, Duplication Tools options                     | Rotation, path, miter and joint options                | Partial: advanced Graphite options are not covered                                                                                                                      | Extended 2D    | P3                |
| Ch. 10, Moving Objects and Copying Objects            | Direct drag, nudge and copy modifiers                  | Implemented                                                                                                                                                             | Core 2D        | Done              |
| Ch. 10, Cut, Copy and Paste                           | Basic in-app clipboard                                 | Partial: geometry only; dimensions and hatches are not copied                                                                                                           | Core 2D        | P2                |
| Ch. 10, Cut, Copy and Paste                           | Cross-document in-app clipboard                        | Partial: geometry works across documents; dimensions and hatches are not copied                                                                                         | Core 2D        | P2                |
| Ch. 10, Cut, Copy and Paste                           | Cross-application/system clipboard                     | Missing: no OS clipboard integration                                                                                                                                    | Core 2D        | P2                |
| Ch. 10, Edit Objects                                  | Basic layer/style/geometry editing                     | Implemented                                                                                                                                                             | Core 2D        | Done              |
| Ch. 10, Editing Commands                              | Delete, Undo/Redo and erasing geometry                 | Implemented                                                                                                                                                             | Core 2D        | Done              |
| Ch. 10, Arrange → Divide                              | Divide selected geometry into N equal parts            | Partial: lines, open polylines and arcs via the selection context menu and a count dialog; closed polylines, smart walls, rectangles, circles and ellipses are rejected | Core 2D        | P2                |
| Ch. 10, Arrange → Group/Ungroup                       | Group and ungroup entities                             | Implemented                                                                                                                                                             | Core 2D        | Done              |
| Ch. 10, Arrange → Lock/Unlock                         | Per-entity edit/move lock                              | Missing: only per-layer locking exists                                                                                                                                  | Core 2D        | P2                |
| Ch. 13, Views Menu — Bring To Front / Send To Back    | Front/back and single-step draw ordering               | Partial: only front/back exists                                                                                                                                         | Core 2D        | P3                |
| Ch. 10, Redraw Screen                                 | Manual screen refresh                                  | Not planned: canvas rendering is automatic                                                                                                                              | Out of scope   | Out               |

## Text, hatches and arrowheads

| Graphite section                               | Operation                                               | SnapCAD status                                                                   | 2D scope    | Proposed priority |
| ---------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------- | ----------------- |
| Ch. 11, Text Tool                              | Text entity and basic text placement/editing            | Missing: no text entity or tool; dimension text is separate                      | Extended 2D | P2                |
| Ch. 11, Text Menu + Importing Text             | Text formatting, alignment, spacing and import          | Missing; depends on a text entity model                                          | Extended 2D | P3                |
| Ch. 11, Crosshatching and Solid Fills          | Basic pattern hatch and solid fill on closed boundaries | Implemented                                                                      | Core 2D     | Done              |
| Ch. 11, Specifying the Fill or Crosshatch Area | Lines, arcs and multi-entity/open-chain boundaries      | Missing: only closed polyline, rectangle and circle boundaries are accepted      | Core 2D     | P2                |
| Ch. 11, Crosshatching and Solid Fills          | Update hatches when supported boundary geometry changes | Implemented: loops resolve current entities by id; deleted boundaries are pruned | Core 2D     | Done              |
| Ch. 11, Crosshatch Patterns                    | Full ISO/DIN pattern library                            | Partial: four starter patterns exist                                             | Core 2D     | P2                |
| Ch. 11, Editing an Existing Crosshatch Pattern | Edit pattern, spacing and angle                         | Implemented                                                                      | Core 2D     | Done              |
| Ch. 11, Solid Fill Command                     | Fill color and curve-linearization tolerance            | Partial: color overrides exist; Graphite tolerance workflow is not covered       | Extended 2D | P3                |
| Ch. 11, Arrowheads                             | Start/end arrowheads on lines and arcs, types and width | Missing                                                                          | Core 2D     | P2                |

## Dimensions

| Graphite section                                  | Operation                                                         | SnapCAD status                                                                                  | 2D scope       | Proposed priority |
| ------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------- | ----------------- |
| Ch. 12, Associative Dimensions                    | Dimensions attached to geometry anchors                           | Implemented                                                                                     | Core 2D        | Done              |
| Ch. 12, Automatic Dimensioning Tool               | Automatic measurement of lines, circles, arcs and ellipses        | Partial: SnapCAD `dimensionAuto` uses a guided context-menu workflow instead                    | Core 2D        | P2                |
| Ch. 12, Horizontal and Vertical Dimension Tools   | Horizontal/vertical linear dimensions                             | Implemented                                                                                     | Core 2D        | Done              |
| Ch. 12, Oblique and Perpendicular Dimension Tools | Aligned/oblique/perpendicular variants                            | Partial: aligned dimensions exist; exact Graphite variants are not covered                      | Core 2D        | P2                |
| Ch. 12, Base Line, Chain and Ordinate Tools       | Base-line, chain and ordinate variants across orientations        | Missing                                                                                         | Core 2D        | P2                |
| Ch. 12, Radial & Diametral Arrow Dimension Tools  | R/Ø dimensions with arrow-in/arrow-out variants                   | Partial: basic R/Ø and leader placement exist; all four Graphite arrow variants are not covered | Core 2D        | P2                |
| Ch. 12, Angular Dimension Tool                    | Angle between two lines                                           | Implemented                                                                                     | Core 2D        | Done              |
| Ch. 12, Arc Length Dimension Tool                 | Arc-length dimension                                              | Missing                                                                                         | Core 2D        | P2                |
| Ch. 12, Circle Center Line Dimension Tool         | Circle center mark/lines                                          | Missing                                                                                         | Core 2D        | P3                |
| Ch. 12, Balloon Dimension Tool                    | Numbered/text balloons attached to geometry                       | Missing; likely depends on a text/label model                                                   | Extended 2D    | P3                |
| Ch. 12, Dimension Status Line Fields              | Text override and upper/lower tolerances                          | Implemented                                                                                     | Core 2D        | Done              |
| Ch. 12, Dual Dimensioning                         | Simultaneous display in two unit systems                          | Missing                                                                                         | Extended 2D    | P3                |
| Ch. 12, Dimension Appearance and Standards        | Arrow styles, witness-line sides, saved standards and text styles | Partial: DIN/ISO-style basic rendering and layer styles exist                                   | Core 2D        | P3                |
| Ch. 12/20, GD&T                                   | Geometric dimensioning and tolerancing symbols                    | Not planned                                                                                     | Scope decision | Decision          |
| Ch. 12/16, Parametric Dimensions                  | Variables/expressions driving geometry                            | Not planned: associative dimensions are not the same feature                                    | Scope decision | Decision          |

## Documents and interchange

| Graphite section                             | Operation                                                    | SnapCAD status                                                                        | 2D scope       | Proposed priority |
| -------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------- | -------------- | ----------------- |
| Ch. 15, New, Open, Save and Save As          | Native `.snap` document workflow                             | Implemented                                                                           | Core 2D        | Done              |
| Ch. 15, AutoSave Command                     | Periodic backup and crash recovery                           | Missing: only a `beforeunload` warning exists                                         | Core 2D        | P1                |
| Ch. 15, Importing/Exporting DXF              | Basic geometry, layers and dimension exchange                | Partial: R2004 subset exists                                                          | Core 2D        | P2                |
| Ch. 15, Import Command                       | Text, spline, raster, DWG and other import formats           | Partial: DXF only                                                                     | Extended 2D    | Decision          |
| Ch. 15, How Exporting Affects Some Objects   | DXF `HATCH`, `TEXT` and `SPLINE`                             | Missing; text/splines also lack a native model and hatches are skipped with a warning | Extended 2D    | P2                |
| Ch. 15, How Exporting Affects Some Objects   | DXF layer visibility, lock and line width                    | Missing: round-trip preserves name, truecolor and linetype only                       | Core 2D        | P2                |
| Ch. 15, Export Command                       | DWG, PDF, EPS, raster and IGES export                        | Not planned                                                                           | Scope decision | Decision          |
| Ch. 15, Printing/Plotting                    | Print Command, Print to PDF, Drawing Size and Tiled Printing | Not planned                                                                           | Scope decision | Decision          |
| Ch. 13/14, Sheets, Models and Detail Views   | Multiple sheets/models, detail views and view layouts        | Not planned: SnapCAD has one unbounded model space                                    | Out of scope   | Out               |
| Ch. 8 and Ch. 13/14, 3D and Views            | 3D drawing, work planes, orbit and projected views           | Not planned                                                                           | Out of scope   | Out               |
| Ch. 18/19, 2D Analysis and Bill of Materials | Measurement analysis and BOM                                 | Not planned                                                                           | Scope decision | Decision          |

## Engineering items outside the Graphite product comparison

| Graphite section | Operation                  | SnapCAD status                                                                                           | 2D scope    | Proposed priority |
| ---------------- | -------------------------- | -------------------------------------------------------------------------------------------------------- | ----------- | ----------------- |
| —                | Browser test coverage      | Partial: E2E currently runs in Chromium only                                                             | Engineering | P2                |
| —                | `App.svelte` unit coverage | Partial: most coverage is through E2E                                                                    | Engineering | P2                |
| —                | Agent/UI command parity    | Missing: UI supports ellipse creation, but the agent create-command layer has no `addEllipse`            | Engineering | P2                |
| —                | Trim/Relimit documentation | Partial: code toggles with Ctrl **or Alt** (`App.svelte:1738`, `:4989`); `AGENTS.md` says Ctrl alone     | Engineering | P3                |
| —                | Corner Trim documentation  | Partial: `cornerTrimAtPoint()` exists (`src/core/tools/trim.ts:312`) but is not described in `AGENTS.md` | Engineering | P3                |
| —                | Draw-order documentation   | Partial: front/back-only limitation is not stated in `AGENTS.md`                                         | Engineering | P3                |

## P1 candidate slices

These are candidates, not an approved sequence:

1. **AutoSave/crash recovery:** protects against data loss.
2. **Smart Wall later-edit resolution:** fixes geometry correctness after move/grip/delete.

## Verification notes

- Status was checked against `DocumentSchema.ts`, `ToolTypes.ts`, `ToolRail.svelte`, `App.svelte`, `src/core/entities`, `src/core/commands` and `src/core/storage`, not only against `AGENTS.md`.
- All existing `AGENTS.md` backlog items are represented above. Newly tracked gaps include text, splines, selection variants, tear-off palettes, general Stretch, entity locks, dimension variants, arrowheads and DXF layer properties.
- Hatch status distinguishes supported associative updates (`hatchLoops()` in `src/core/entities/hatch.ts`) from missing boundary types and the four-pattern starter library.
- Rectangle point-stretch is implemented: `entityPoints()` returns the four rectangle corners in `src/core/entities/geometry.ts`, and `moveEntityPoints()` resizes a single corner via `applyGrip()`, translates all four and rejects two/three corners.
- Priorities are analytical proposals. Scope decisions and implementation order still require product approval.
