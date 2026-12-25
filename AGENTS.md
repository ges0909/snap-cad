# Project Specification: SnapCAD (`snapcad`)

## 1. Vision & Core Principles

**SnapCAD** is a fast, direct 2D CAD drafting tool whose interaction model follows the product guides in `docs/guides/`, available in English and German.

- **Model Space:** Coordinates and dimensions always represent real drawing units at 1:1. Zoom and pan affect only the viewport; model space is unbounded.
- **Target Platform:** Portable **Web / PWA**.
- **Product Guides:** The guides in `docs/guides/` describe the same product in different languages and editions. Consult them together for interaction, terminology, and drafting workflow; do not treat one title or language as the sole authority. The DraftBoard manuals (`DBP*`) are denylisted for agent file tools (`.vibe/config.toml`) — do not attempt to read them; the Graphite guide (`Graphite_v13SE_UG.md`) remains available.

---

## 2. Commands

- `npm run check` — `tsc --noEmit` for `src/**/*.ts`, `tsc -p tests` for the E2E tests and config files (Node types only there), then `svelte-check` for the `.svelte` files.
- `npm run format:check` — Prettier check without writing.
- Import rules (`core` pure, `canvas`/`adapters` on `core`, no host globals in `core`) are enforced by `src/architecture.test.ts`.
- `npm test -- --run` — run `vitest` unit tests once.
- `npm run test:e2e` — Playwright browser tests in `tests/e2e/` (builds the app and serves it with `vite preview` on port 4173; first run needs `npx playwright install chromium`). If Chromium fails to launch with missing shared libraries (`libnspr4`/`nss`), see the end-to-end notes in `README.md` („Getting Started") for the Homebrew `LD_LIBRARY_PATH` workaround before assuming the tests are broken.
- `npm run build` — Vite production build into `dist/`.
- `npm run dev` — local web dev server.

---

## 3. Architecture & Decoupling

- **Stack:** TypeScript (Strict Mode), Svelte 5 + Vite, `vite-plugin-pwa`, dual-layer HTML5 2D Canvas, `rbush`, `vitest`.
  - `SceneCanvas`: persistent geometry, layers, and dimensions.
  - `OverlayCanvas`: ephemeral Drafting Assistant guides, snap markers, localized tooltips, selection rectangles, and rubber-banding previews.
  - Svelte UI (`App.svelte`): header bar (menus, view toggles, zoom, active layer), tool rail, layer panel, context menus, status bar (state only), and floating **Context Input HUD**.

```text
snapcad/
├── docs/guides/                # Product guides and reference manuals (English/German)
├── public/                     # PWA icons and static assets
├── tests/e2e/                  # Playwright tests against the production build
└── src/
    ├── main.ts                 # Creates BrowserStorage and mounts App.svelte
    ├── architecture.test.ts    # Enforces the import rules below
    ├── core/                   # 100% pure TypeScript (ZERO DOM, Canvas, Svelte, or host-specific imports)
    │   ├── math/               # Vector2, intersections, projections, formulas and units
    │   ├── entities/           # Geometry, duplicate/offset, hatch, selection, integrity, z-order, parameters, dimensionAuto
    │   │   └── dimensions/     # resolve, hit, anchors, build (public API in index.ts)
    │   ├── layers/             # LayerManager
    │   ├── spatial/            # rbush R-Tree wrapper
    │   ├── assistant/          # SnapEngine, ConstructionLines, PermanentConstruction, tangentGesture, SnapTypes
    │   ├── tools/              # ToolTypes (tool ids), DrawingToolMachine, trim
    │   ├── history/            # DocumentHistory (undo/redo stacks)
    │   ├── help/               # gestures (help line), shortcuts (dialog, toolForKey, commandForKey)
    │   ├── i18n/               # Typed t() helper + locales/{en,de}.json
    │   ├── theme/              # ThemeDefinition tokens, built-in light/dark/monokai themes & registry
    │   └── storage/            # DocumentSchema, FileStorageProvider, serialization, dxf, importMerge
    ├── adapters/               # BrowserStorage.ts, UserPreferences.ts (incl. browserLocale)
    ├── canvas/                 # SceneCanvas, OverlayCanvas, ViewportCamera
    └── ui/                     # App.svelte (state, pointer/keyboard handling), dialogs, bars, ToolIcon.svelte
```

- **Import rules** (`src/architecture.test.ts`): `core` imports only `core` and `rbush` and uses no `window`/`navigator`/`localStorage`; `canvas` imports `core`; `adapters` import `core`; `ui` imports `core`, `canvas` and only `adapters/UserPreferences` (files go through `FileStorageProvider`); only `main.ts` creates concrete adapters.

- **Web-First / PWA:** `BrowserStorage` uses the File System Access API when available and falls back to `<input type="file">` and Blob downloads. Keep browser APIs behind adapters; `core/` remains pure TypeScript.
- **File Storage:** All file I/O goes through `FileStorageProvider`; keep browser APIs behind adapters so `core/` remains pure.
- **Embeddable Assets:** Keep Vite `base: './'` so built asset and service-worker URLs remain relative for static hosting.

---

## 4. Engineering Rules

- Keep changes minimal and scoped to the request. Reuse existing helpers and follow repository conventions; avoid new abstractions or dependencies unless justified.
- At the start of every task, ensure the `caveman` and `ponytail` skills are loaded via the skill tool (unless their full instructions are already in context) and followed for the rest of the session, without cutting correctness, accessibility, data safety, or required checks.
- For commit-message writing, follow `.agents/skills/conventional-commit-messages/SKILL.md`.
- Terminology lives in `docs/GLOSSARY.md`: one term per concept, defined there before it appears in the UI. `glossary.test.ts` checks that glossary rows with a key match `de.json` and `en.json`.
- Keep all `src/core/i18n/locales/*.json` keys in sync with `en.json` (a test enforces it for every file there). Add a language only with a reviewed translation: dictionary file, `LOCALES` entry and native name in `SettingsDialog.svelte`. All visible UI and `OverlayCanvas` snap labels must go through `t(...)`—never hardcode strings.
- On Undo/Redo (`restoreDrawing`), keep transient tool/transform/HUD/guide state reset in sync with the restored document.
- Add focused tests for changed non-trivial core logic and run `npm run check`, `npm test -- --run`, and `npm run build` as appropriate.
- Vibe file-tool denylists (`.vibe/config.toml`) exclude build artifacts and `docs/guides/DBP*`; do not retry denied reads. Shell access is separately restricted via `[tools.bash]` (denylist plus approval prompts for sensitive paths).

---

## 5. Core Functional Contracts

### Drafting Assistant

- Follow the product guides in `docs/guides/` for predictive snapping, wake points, construction guides, and precision input (the DBP* manuals are denylisted — see Product Guides above).
- Default screen-space capture radius: `12px`; release radius: `14px`. Keep snap filtering and localized point labels working.
- Wake points infer construction guides horizontal/vertical plus parallel/perpendicular to the hovered edge. Origin snap (`0,0`) is available via the `z` keyboard override.
- **Editing Quick Index** (Graphite v13SE, Chapter 10, _Editing Objects_): `10-6` Move Tool (`Shift` = Select, `Ctrl`/`Option` = Copy, Status Line `X`/`Y`); `10-8`–`10-15` Duplicate & Offset; `10-16`–`10-17` Selection-tool drag-move & Nudge; `10-18`–`10-19` Copy with Selection/Geometry/Transformation tools; `10-19`–`10-20` Sizing with Move Tool; `10-21`–`10-23` Cut/Copy/Paste.

### Context Input HUD & Editing Shortcuts

- Numeric typing focuses the primary HUD field (`0-9`, `.`, `,`, `+`, `-`), also before the first click (drawing tools then offer `x`/`y` for the first point); `Tab` cycles fields; `Enter` commits. Input fields accept formulas (`8*cos(45)`, `sqrt(8.75)`, `4/(5*2/4)`) and unit suffixes (`10mm`, `5cm+2mm+1in`, `1'12''+2cm`) converted into the document units. `Esc` removes the last segment of a polyline chain, otherwise cancels the running operation and keeps the tool active; when idle it returns to `select`. Double-click ends a polyline chain; Delete/Backspace during a polyline chain removes all its segments.
- Parameters: **Line / Polyline** `length` `⇄` `angle`; **Circle** `radius` `⇄` `diameter`; **Arc**: Center-Point `radius` `⇄` `angle` (direction follows the drag; negative angles reverse it), 3-Point (three points), Tangent-Point (start, tangent direction, end); **Rectangle** `width` `⇄` `height`; **Move / Copy** signed `x` `⇄` `y` delta; dimension tools offer `distance` once ready to place. **Selection (single object, `select` tool):** rectangle `width` `⇄` `height`, circle `radius` `⇄` `diameter`, line `length` `⇄` `angle`, arc `radius` `⇄` `angle` (sweep). Digits focus the field, `Enter` applies as one undo step; first corner, center or start point stays fixed.
- `Line` creates a single segment between two points and then resets for the next independent line; `Polyline` chains continuously; `trim` accepts line, polyline, and rectangle targets (trimmed chains become open polylines).
- Ctrl/Alt+click with a drawing tool duplicates the last created entity at the clicked reference point.
- Tool hotkeys while idle: `V` select, `L` line, `P` polyline, `R` rectangle, `C` circle, `T` trim, `M` move, `O` copy, `D` cycles the dimension tools (guided → linear → aligned → radial → angular); the guided tool opens a context menu on object click with plain-language measurement goals (line: length/distance/angle, circle/arc: radius/diameter, rectangle: width/height, polyline: segment length); `Shift+R`/`Shift+M`/`Shift+S` rotate/mirror/scale; `Ctrl+O` opens a drawing.
- Move/Copy & selection gestures: direct drag in `select` (4-way `move` cursor on selected entities), `Ctrl`/`Alt` turns drag/move/commit into Copy, `Shift`-click inside `move` toggles selection, Arrow keys nudge (drawing setting `nudgeDistance`, default `1` unit; `Ctrl` = `2×`), `Ctrl+X/C/V` use the in-app clipboard (paste centered in viewport, preserving layer when present).
- Control-point grips: a single selected entity exposes draggable grips (line endpoints, polyline vertices, rectangle corners, circle center/quadrants, arc center/start/end) that edit geometry with drafting-assistant snapping; `Esc` restores the pre-drag geometry. `Shift`+drag on a grip moves the whole entity (with its dimensions) by that grip point, with all snap modes active (`Ctrl`/`Alt` copies; on a selection grip this wins over the `Ctrl`+`Shift`+drag construction-line gesture). Rectangle corner drags are axis-aligned. Marquee selection additionally collects position-based control points (line endpoints, polyline vertices, circle/arc centers); dragging selected points moves them together (stretch).

### User Assistance

- Pointer gestures live in one list (`src/core/help/gestures.ts`): context under the pointer, modifiers, gesture, text key. The message line (`HelpLine.svelte`, left in the status bar: pointer context in the select tool, next step in every other tool via `HelpStep`), the "Mouse and modifier keys" section of the shortcuts dialog and the pointer shapes (`move`, `copy`, `resize`) all derive from it. `gestures.test.ts` keeps combinations unique, texts in every locale and hints under 90 characters. Add a gesture there before adding it to the UI. Keyboard shortcuts for the dialog, tool rail tooltips and context menu live in `src/core/help/shortcuts.ts`; tool hotkeys in `App.svelte` are resolved from it (`toolForKey`); command keys (`Ctrl+…`) are still handled by hand and must match it.
- **Header vs. status bar:** The status bar only shows state: message line, input fields (primary field accented, `Tab`/`Enter` as key caps), snap text (object snaps only, not `grid`), pointer position (`ΔX`/`ΔY` from the start point while an operation runs) and unit. Controls live in the header: grid, origin and snap toggles; zoom out/in, zoom readout (click or `Ctrl+0` = 100 %) and Zoom All; layer picker plus layer panel toggle. Clicking outside closes the layer panel and the header menus. Add new controls to the header, not the status bar. Concept: `docs/tasks/11-statusbar-konzept.md`.
- Modifier rules: `Ctrl`/`Alt` means copy (exception: `Ctrl` alone toggles trim/relimit); `Shift`+click adds to the selection; `Shift`+drag on a grip moves the whole object. Every key-only action needs a visible second way (menu, context menu or button). Concept and audit: `docs/tasks/8-user-assistance.md`.

### Smart Wall

- `smartWall` draws a double line: a closed 4-vertex polyline marked with `wallThickness` (optional field on `PolylineEntityData`, validated in `serialization.ts`, scaled in `unitConversion.ts`); thickness 0 yields a plain line. One side lies on the dragged line; `Shift` (while a segment is active) or the ToolModesHud flip button switches the side.
- On commit (`finishEntity` in `App.svelte` → `applySmartWall` in `src/core/entities/smartWall.ts`), same-layer marked walls resolve: the drawn wall trims flush at existing walls (it yields), collinear touching/overlapping walls merge into one entity (the existing id survives), and existing walls split at mid-wall axis crossings. Splits that would leave a piece shorter than the wall thickness are skipped (corner sliver artifact).
- Merge checks accept a touch tolerance in world units (UI passes `6 / camera.scale`); perpendicular deviations are capped at half the wall thickness so flipped back-to-back walls never merge, and piece-to-piece merges stay exact so trimmed stubs never fuse back across an existing wall. On the first merge the existing wall keeps its line.
- Drawing chains from the previous end point; double-click or `Esc` ends the chain. Resolution runs only on commit — later moves, grip edits and deletes do not re-trim (open, see `docs/tasks/12-smartwall-retrim.md`). Wall symbols cutting openings are not implemented.

### Layers, Dimensions & Storage

- **Schema Authority:** See `src/core/storage/DocumentSchema.ts` for exact layer, entity (`line`, `circle`, `arc`, `rectangle`, `polyline`), and associative dimension (`linear`, `aligned`, `radial`, `angular`) shapes.
- **Layers:** `visible: false` hides rendering and snapping; `locked: true` keeps visible and snappable but blocks selection, transforms, and deletion. Selecting entities or dimensions activates their layer when the whole selection belongs to one layer; mixed-layer selections leave the active layer unchanged.
- **Dimensions:** DIN/ISO-style extension lines with gap and overshoot, `45°` ticks, centered measurement text respecting `precision` and canvas theme. New dimensions are placed on the dimensions layer when present, otherwise on the active layer. Dimensions can be selected by clicking (a click on the label wins over geometry under it), Shift/Ctrl-click, marquee or Select All (visible, unlocked layers only) and deleted via Delete key or context menu. Dimension rendering inherits layer color, line width and line style (dashed/center) unless overridden per dimension (`undefined` = BY_LAYER).
- **Units:** Drawing units are `mm`, `cm`, `m` or `inch` (`DocumentSchema.UnitSystem`). Direct HUD input uses the document unit; unit suffixes convert via millimeters. Changing units scales entities, line widths, dimension offsets and tolerances, hatch spacing and grid spacing so real-world sizes stay constant, and resets transient tool/HUD state like `restoreDrawing`. DXF `$INSUNITS`: mm=4, cm=5, m=6, inch=1.
- **Hatches:** Fill/Hatch are commands on the current selection (Graphite Pen-menu model), reachable via the context menu on the selected object or `Ctrl+B`/`Ctrl+H` — not in the toolrail, which holds tools only. Select closed boundaries first, then invoke; there is no pick-after-command tool state. Hatches are selectable by clicking their area with the select tool (entity hits and dimension labels win over the hatch area; holes are excluded via the even-odd rule), Shift/Ctrl-click toggles, and Delete removes them. Right-clicking a hatch area opens a hatch menu (Hatch… edit, Fill convert, Delete). `Hatch…` on a single selected hatch (no entities or dimensions selected) opens the dialog pre-filled to edit pattern/spacing/angle; applying it with an unchanged pattern keeps a solid fill solid, picking a different pattern converts it to a crosshatch. `Fill` on a selected hatch converts it to a solid fill. Select All collects selectable hatches like dimensions, and the layer sidebar moves them to another layer like entities. Agent commands (`remove`, `setLayer`) accept `hatchIds`; deleting boundary entities prunes orphaned hatches on both the UI and the agent path.
- **Native Format (`.snap`):** Lossless pretty-printed JSON (`format: "snapcad"`, `version: 1`). `Ctrl+S` / `Cmd+S` saves; `Open` is menu-only.
- **Interchange (`.dxf`):** Explicit Import/Export only, ASCII **R2000 (`AC1015`)** covering `LINE`, `CIRCLE`, `ARC`, `LWPOLYLINE`, layers, and linear/aligned/radial/angular dimensions (group 1: empty = measured value, `<>` ↔ `#`; radial/angular re-attach to matching circles/arcs/lines on import, otherwise warn and skip).

---

## 6. Current Status & Open Gaps

- **Implemented:** Core math/entities/layers/spatial index, `SnapEngine` + construction guides, dual-layer canvas + themes, `select`/`line`/`polyline`/`rectangle`/`circle`/`arc`/`trim` (incl. Relimit mode)/all 4 dimension tools (`dimensionLinear` auto H/V, `dimensionAligned`, `dimensionRadial` R/Ø, `dimensionAngular` with live preview) plus `dimensionAuto`, a guided dimension tool whose context menu offers measurement goals per object type instead of requiring the drafter to pick a dimension type, `move`/`copy`/`rotate`/`mirror`/`scale` + direct drag + `Ctrl`/`Alt` copy + `Shift` select + `X`/`Y` HUD + nudge + in-app `Ctrl+X/C/V`, Linear/Polar Duplicate, Copy by Path, Offset, dimension geometry (`entities/dimensions/`), dimension text override with tolerances, selection mask (type/layer/color), permanent construction lines, `smartWall` (thickness double line, `Shift` flip, chaining, same-layer auto-trim/merge on commit), JSON + DXF storage (`BrowserStorage`), `en`/`de` i18n, undo/redo, grouping, and offline PWA asset caching.
- **Open / Backlog:**
  - Rectangle point-stretch.
  - Cross-app/system clipboard.
  - Fillet, Chamfer, Split/Divide; Extend only via Corner Trim.
  - Hatch: lines/arcs as boundaries, full DIN/ISO pattern library, Tracer, DXF `HATCH`.
  - Visible move grip as an alternative to `Shift`+drag (undecided).
  - Auto-save / crash recovery for unsaved drawings (only a `beforeunload` warning today).
  - E2E runs in Chromium only; `App.svelte` has almost no unit coverage (see `docs/tasks/9-architecture-review-and-reorg.md`).
  - Smart Wall: re-trim on later edits (move/grip/delete) and wall symbols cutting openings (see `docs/tasks/12-smartwall-retrim.md`).
