# Project Specification: SnapCAD (`snapcad`)

## 1. Vision & Core Principles

**SnapCAD** is a fast, direct 2D CAD drafting tool whose interaction model follows the Graphite product guide (`docs/guides/Graphite_v13SE_UG.md`).

- **Model Space:** Coordinates and dimensions always represent real drawing units at 1:1. Zoom and pan affect only the viewport; model space is unbounded.
- **Target Platform:** Portable **Web / PWA**.
- **Product Guide:** `docs/guides/Graphite_v13SE_UG.md` is the sole external product reference for agents. Use it for interaction, terminology, and drafting workflow. The DraftBoard manuals (`DBP*`) are denylisted for agent file tools (`.vibe/config.toml`) — do not attempt to read them.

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
├── docs/guides/                # Graphite_v13SE_UG.md (agent reference); DBP* denylisted
├── public/                     # PWA icons and static assets
├── tests/e2e/                  # Playwright tests against the production build
├── tools/mcp/                  # Node MCP server for agent commands
└── src/
    ├── main.ts                 # Creates BrowserStorage/AgentBridge and mounts App.svelte
    ├── architecture.test.ts    # Enforces the import rules below
    ├── core/                   # 100% pure TypeScript (ZERO DOM, Canvas, Svelte, or host-specific imports)
    │   ├── commands/           # Pure headless command layer shared by UI and agent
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
    │   ├── theme/              # ThemeDefinition tokens, built-in themes & registry
    │   └── storage/            # DocumentSchema, FileStorageProvider, serialization, dxf, importMerge, recovery (Envelope + RecoveryStorage port), autoSave (AutoSaveController)
    ├── adapters/               # BrowserStorage.ts, IndexedDbRecoveryStorage.ts, AgentBridge.ts, UserPreferences.ts (incl. browserLocale)
    ├── canvas/                 # SceneCanvas, OverlayCanvas, ViewportCamera
    └── ui/                     # App.svelte (state, pointer/keyboard handling), dialogs, bars, ToolIcon.svelte
```

- **Import rules** (`src/architecture.test.ts`): `core` imports only `core` and `rbush` and uses no `window`/`navigator`/`localStorage`; `canvas` imports `core`; `adapters` import `core`; `ui` imports `core`, `canvas` and only `adapters/UserPreferences` (files go through `FileStorageProvider`); only `main.ts` creates concrete adapters.

- **Web-First / PWA:** `BrowserStorage` uses the File System Access API when available and falls back to `<input type="file">` and Blob downloads. It retains file handles in memory so `Ctrl+S`/`Cmd+S` overwrites without a picker; **Save As** always requests a new handle, and the save shortcut calls `preventDefault()`. Keep browser APIs behind adapters; `core/` remains pure TypeScript.
- **File Storage:** All drawing file I/O goes through `FileStorageProvider`; keep browser APIs behind adapters so `core/` remains pure. User preferences and defaults for new drawings persist through `UserPreferences` in `localStorage`, separately from `.snap` drawing files.
- **Themes:** UI tokens are applied as CSS custom properties on `documentElement`; `SceneCanvas` and `OverlayCanvas` receive the same active theme so UI and canvas stay in sync.
- **Embeddable Assets:** Keep Vite `base: './'` so built asset and service-worker URLs remain relative for static hosting.

---

## 4. Engineering Rules

- Keep changes minimal and scoped to the request. Reuse existing helpers and follow repository conventions; avoid new abstractions or dependencies unless justified.
- Keep UI icons centralized in `src/ui/ToolIcon.svelte` as inline SVG on a 24×24 grid with `fill="none"`, `stroke="currentColor"`, `stroke-width="1.8"` and round caps/joins; extend its icon union and matching branch for new icons.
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

- Follow `docs/guides/Graphite_v13SE_UG.md` for predictive snapping, wake points, construction guides, and precision input (the DBP* manuals are denylisted — see Product Guide above).
- Default screen-space capture radius: `12px`; release radius: `14px`. Keep snap filtering and localized point labels working.
- Wake points infer construction guides horizontal/vertical plus parallel/perpendicular to the hovered edge. Origin snap (`0,0`) is available via the `z` keyboard override.
- **Editing Quick Index** (Graphite v13SE, Chapter 10, _Editing Objects_): `10-6` Move Tool (`Shift` = Select, `Ctrl`/`Option` = Copy, Status Line `X`/`Y`); `10-8`–`10-15` Duplicate & Offset; `10-16`–`10-17` Selection-tool drag-move & Nudge; `10-18`–`10-19` Copy with Selection/Geometry/Transformation tools; `10-19`–`10-20` Sizing with Move Tool; `10-21`–`10-23` Cut/Copy/Paste.

### Context Input HUD & Editing Shortcuts

- Numeric typing focuses the primary HUD field (`0-9`, `.`, `,`, `+`, `-`), also before the first click (drawing tools then offer `x`/`y` for the first point); `Tab` cycles fields; `Enter` commits. Input fields accept formulas (`8*cos(45)`, `sqrt(8.75)`, `4/(5*2/4)`) and unit suffixes (`10mm`, `5cm+2mm+1in`, `1'12''+2cm`) converted into the document units. `Esc` closes an open modal dialog before touching canvas/tool state. Otherwise it removes the last segment of a polyline chain, cancels the running operation and keeps the tool active, or returns to `select` when idle. Double-click ends a polyline chain; Delete/Backspace during a polyline chain removes all its segments.
- Parameters: **Line / Polyline** `length` `⇄` `angle`; **Circle** `radius` `⇄` `diameter`; **Arc**: Center-Point `radius` `⇄` `angle` (direction follows the drag; negative angles reverse it), 3-Point (three points), Tangent-Point (start, tangent direction, end); **Rectangle** `width` `⇄` `height`; **Move / Copy** signed `x` `⇄` `y` delta; dimension tools offer `distance` once ready to place. **Selection (single object, `select` tool):** rectangle `width` `⇄` `height`, circle `radius` `⇄` `diameter`, line `length` `⇄` `angle`, arc `radius` `⇄` `angle` (sweep). Digits focus the field, `Enter` applies as one undo step; first corner, center or start point stays fixed.
- `Line` creates a single segment between two points and then resets for the next independent line; `Polyline` chains continuously; `trim` accepts line, polyline, and rectangle targets (trimmed chains become open polylines).
- Ctrl/Alt+click with a drawing tool duplicates the last created entity at the clicked reference point.
- Tool hotkeys while idle: `V` select, `L` line, `P` polyline, `R` rectangle, `C` circle, `T` trim, `M` move, `O` copy, `D` cycles the dimension tools (guided → linear → aligned → radial → angular); the guided tool opens a context menu on object click with plain-language measurement goals (line: length/distance/angle, circle/arc: radius/diameter, rectangle: width/height, polyline: segment length); `Shift+R`/`Shift+M`/`Shift+S` rotate/mirror/scale; `Ctrl+O` opens a drawing; `Ctrl+G`/`Ctrl+Shift+G` group/ungroup and `Ctrl+I` opens Edit Objects.
- Move/Copy & selection gestures: direct drag in `select` (4-way `move` cursor on selected entities), `Ctrl`/`Alt` turns drag/move/commit into Copy, `Shift`-click inside `move` toggles selection, Arrow keys nudge (drawing setting `nudgeDistance`, default `1` unit; `Ctrl` = `2×`), `Ctrl+X/C/V` use the in-app clipboard (paste centered in viewport, preserving layer when present).
- Control-point grips: a single selected entity exposes draggable grips (line endpoints, polyline vertices, rectangle corners, circle/ellipse center/quadrants, arc center/start/end) that edit geometry with drafting-assistant snapping; `Esc` restores the pre-drag geometry. `Shift`+drag on a grip moves the whole entity (with its dimensions) by that grip point, with all snap modes active (`Ctrl`/`Alt` copies; on a selection grip this wins over the `Ctrl`+`Shift`+drag construction-line gesture). Rectangle corner drags are axis-aligned. Marquee selection is bounds-based: left-to-right requires full enclosure; right-to-left accepts intersection or enclosure. Marquee selection additionally collects position-based control points (line endpoints, polyline vertices, rectangle corners, circle/arc/ellipse centers); dragging selected points moves them together (stretch). For rectangles exactly one selected corner resizes around the opposite corner like `applyGrip()` (local axes, rotation preserved, snapping active), all four corners translate the whole rectangle, and two or three corners are rejected atomically with a localized status message — no partial execution, degenerate results are not committed.

### User Assistance

- Pointer gestures live in one list (`src/core/help/gestures.ts`): context under the pointer, modifiers, gesture, text key. The message line (`HelpLine.svelte`, left in the status bar: pointer context in the select tool, next step in every other tool via `HelpStep`), the "Mouse and modifier keys" section of the shortcuts dialog and the pointer shapes (`move`, `copy`, `resize`) all derive from it. `gestures.test.ts` keeps combinations unique, limits hints to three items, checks texts in every locale and keeps hints under 90 characters. Hint parts use `keys: action` joined by `·`; modifier and key names stay English (`Shift`, `Ctrl/Alt`, `Delete`). Add a gesture there before adding it to the UI. Keyboard shortcuts for the dialog, tool rail tooltips and context menu live in `src/core/help/shortcuts.ts`; tool hotkeys in `App.svelte` are resolved from it (`toolForKey`) and command keys from `commandForKey`.
- **Header vs. status bar:** The status bar only shows state: message line, input fields (primary field accented, `Tab`/`Enter` as key caps), snap text (object snaps only, not `grid`), pointer position (`ΔX`/`ΔY` from the start point while an operation runs) and unit. Controls live in the header: grid, origin and snap toggles; zoom out/in, zoom readout (click or `Ctrl+0` = 100 %) and Zoom All; layer picker plus layer panel toggle. Clicking outside closes the layer panel and the header menus. Add new controls to the header, not the status bar. Transient `statusMessage` text replaces the message line for 4 seconds.
- Modifier rules: `Ctrl`/`Alt` means copy (exception: `Ctrl` alone toggles trim/relimit); `Shift`+click adds to the selection; `Shift`+drag on a grip moves the whole object. Every key-only action needs a visible second way (menu, context menu or button).

### Chamfer (2-Entity)

- `src/core/tools/chamfer.ts`: `chamferLinePair` (two lines), `planChamfer` (lines, rectangle sides, polyline segments), `rectangleEdgeIndexAt`, `polylineSegmentIndexAt`, `defaultChamferDistance` (Graphite default 0.25 inch in document units). Pure functions; the UI resolves picks, distance and messages.
- First click picks a line, a rectangle side or a polyline segment (nearest edge/segment to the RAW cursor position within hit tolerance — a snapped pick lands exactly on a shared corner and would always resolve to the same side), second click chamfers. The picks choose the corner side; a pick exactly on the intersection (endpoint snap) takes the side of the line body. Both sides are trimmed or extended to the chamfer points; a straight chamfer line is added on the active layer. One undo step for the whole operation.
- Lines are modified in place (ids, layer, style kept). A picked rectangle side dissolves the whole rectangle Graphite-style ("a rectangle is 4 lines") into four edge lines with fresh ids; layer, group and style overrides are copied, the picked edges carry the chamfered geometry. Result: 5 lines. Corner/vertex dimension anchors remap to edge-line endpoints via `remapDimensionsForSplit` (extended in `integrity.ts`); anchors whose point no longer exists (chamfered corner, rectangle center) freeze at their old position.
- Two adjacent segments of the SAME polyline chamfer their shared vertex inside the chain: the vertex is replaced by the two chamfer points (open and closed chains, incl. the closed wrap corner). Mixed polyline combinations (polyline+line, different polylines, non-adjacent segments) are rejected as 'unsupported'; distances reaching past a neighbouring vertex are rejected as 'tooLarge'. Dimension anchors remap geometrically via `remapDimensionsForPolylineChamfer` (vertex/segment indices shift, removed points freeze).
- Smart walls and objects bounding a hatch are rejected with localized messages (hatch boundaries must be single closed entities; smart walls keep their wall semantics).
- Hover feedback: the side under the cursor is highlighted on the overlay with a strong solid stroke (first pick in selection color, hover in preview color) plus a marker dot at the first pick point, and the first pick stays marked until the second click, `Esc` or a tool change (`chamferHighlightPreview` in `App.svelte`, rendered through the `preview` parameter and the `pickFeedback` parameter of `OverlayCanvas.drawAssistant`).
- Parallel/coincident sides and invalid distances are reported localized without touching document or revision.
- Chamfering two plain lines at a corner that already carries a treatment replaces it: a previous chamfer line or fillet arc bridging the two corner-side endpoints (`cornerEnds` of the outcome) is removed in the same undo step via `cornerConnector` (`src/core/tools/cornerConnector.ts`, shared with fillet); connectors on locked layers are left untouched. Rectangle/polyline chamfers do not replace connectors.

### Angular Chamfer (2 Lines)

- `src/core/tools/angularChamfer.ts`: `angularChamferLinePair` handles two independent lines; `DEFAULT_ANGULAR_CHAMFER_ANGLE` is 45 degrees and the distance default reuses `defaultChamferDistance` (0.25 inch in document units). Pure function; the UI resolves picks, values and messages.
- First click picks the first line, second click the second. Picks choose the corner sides like the 2-entity chamfer; a pick exactly on the intersection takes the line-body side. `distance` runs from the corner to the chamfer point on the SECOND line, and `angle` is the angle between the chamfer and that second line, so pick order is significant. Angles are entered in degrees.
- Both lines are trimmed or extended to the computed points, including intersections outside the finite segments. The straight chamfer line joins the active layer; existing ids, layers and style overrides stay intact. One undo step restores the whole prior state.
- HUD fields are `distance` and `angle`. Distance accepts the standard formulas and unit suffixes; angle accepts numeric degree values and formulas, not length suffixes. Invalid values, impossible corner angles, parallel lines and degenerate geometry are reported localized without changing document or revision.
- Existing corner connectors are replaced through `cornerConnector` like the 2-entity chamfer. Dimensions stay attached through the preserved line ids and orphaned targets are pruned; smart-wall and hatch-boundary guards match chamfer. The tool is locked while `agent_running`; tool changes, `Esc`, Undo/Redo and unit changes reset transient state.
- Only two independent lines are supported. Rectangle sides, polyline segments, curves, mixed targets, Shift=Corner and Ctrl/Option=No trim are not implemented.

### Fillet (2-Entity)

- `src/core/tools/fillet.ts`: `filletLinePair` (two independent lines), `planFillet` (lines, rectangle sides, polyline segments) and `defaultFilletRadius` (Graphite default 0.25 inch in document units). Pure functions; the UI resolves picks, radius and messages.
- First click picks a line, a rectangle side or a polyline segment, second click fillets. The picks choose the corner side like the chamfer (a pick exactly on the intersection takes the side of the line body); intersections outside the finite segments work by extending.
- Tangent points sit `d = r / tan(θ/2)` from the corner on the picked rays; the center lies on the angle bisector at `r / sin(θ/2)`. The smallest arc of the chosen corner (sweep `π - θ`) is created as an `arc` entity on the active layer; both lines are trimmed or extended to the tangent points in place (ids, layers, styles kept, dimension anchors follow the moved endpoints). One undo step for the whole operation.
- A picked rectangle side dissolves the whole rectangle Graphite-style into four edge lines with fresh ids (layer, group and style copied); the picked edges carry the filleted geometry. Result: 4 lines + arc. Corner/vertex dimension anchors remap via `remapDimensionsForSplit`; objects bounding a hatch are rejected.
- Two adjacent segments of the SAME polyline round their shared vertex inside the chain (open and closed chains, incl. the closed wrap corner): the vertex is replaced by the two tangent points and the tangent arc becomes a separate entity on the active layer (arcs cannot join a polyline chain). Mixed combinations (polyline+line, different polylines, non-adjacent segments) are rejected as 'unsupported'; radii reaching past a neighbouring vertex as 'tooLarge'. Dimension anchors remap geometrically via `remapDimensionsForPolylineChamfer` (shared with chamfer). Smart walls and objects bounding a hatch are rejected with localized messages.
- Parallel/coincident or degenerate lines and invalid radii are reported localized without touching document or revision. Curves are not accepted as inputs; 3-entity fillet, Shift=Corner and Ctrl=No trim are not implemented.
- Filleting a corner that already carries a treatment replaces it: a chamfer line or older fillet arc bridging the two corner-side endpoints (`cornerEnds` of the outcome) is removed in the same undo step via `cornerConnector` (`src/core/tools/cornerConnector.ts`, shared with chamfer); connectors on locked layers are left untouched, and orphaned hatches/dimensions are pruned. This connector replacement applies to two plain lines; rectangle/polyline picks dissolve or edit in place instead.
- Picks near an already treated corner prefer the edges under the previous treatment (shared with chamfer): `preferredTarget` in `App.svelte` iterates the `SceneCanvas.hitAll` candidates instead of only the topmost hit, skips hits the tool cannot resolve (e.g. an arc for chamfer), lets a topmost corner bridge (`isCornerBridge` in `cornerConnector.ts`: a line/arc whose both endpoints touch other entities' endpoints) yield to the edges under it, and lets an already picked side yield to the other side under the cursor.
- HUD field `radius` (formulas and unit suffixes like every HUD field); the first pick stays marked until the second click, `Esc` or a tool change (`filletHighlightPreview` in `App.svelte`, rendered through the `preview` and `pickFeedback` parameters of `OverlayCanvas.drawAssistant`, same strong highlight plus marker dot as the chamfer). Locked while `agent_running`; transient fillet state resets on tool change, Undo/Redo and unit change.

### Smart Wall

- `smartWall` draws a double line: a closed 4-vertex polyline marked with `wallThickness` (optional field on `PolylineEntityData`, validated in `serialization.ts`, scaled in `unitConversion.ts`); thickness 0 yields a plain line. One side lies on the dragged line; `Shift` (while a segment is active) or the ToolModesHud flip button switches the side.
- On commit (`finishEntity` in `App.svelte` → `applySmartWall` in `src/core/entities/smartWall.ts`), same-layer marked walls resolve: the drawn wall trims flush at existing walls (it yields), collinear touching/overlapping walls merge into one entity (the existing id survives), and existing walls split at mid-wall axis crossings. Splits that would leave a piece shorter than the wall thickness are skipped (corner sliver artifact).
- Merge checks accept a touch tolerance in world units (UI passes `6 / camera.scale`); perpendicular deviations are capped at half the wall thickness so flipped back-to-back walls never merge, and piece-to-piece merges stay exact so trimmed stubs never fuse back across an existing wall. On the first merge the existing wall keeps its line.
- Drawing chains from the previous end point; double-click or `Esc` ends the chain. Wall symbols cutting openings are not implemented.
- **Source provenance:** every wall fragment carries optional `wallSources` (`WallSource` in `DocumentSchema.ts`: `id`, `axisStart`, `axisEnd`, `offset`; offset length = wall thickness, validated in `serialization.ts`, scaled in `unitConversion.ts`). The source `id` is the id of the entity the wall was originally drawn as: fragments of one drawn wall (trim stubs, split pieces) share it, a merged wall carries one entry per absorbed source. Visible fragments are always reproducible from their canonical sources.
- **Later-edit resolution:** `applySmartWallEdit` in `src/core/commands/smartWallEdit.ts` is the single pure core path for UI (move tool, select-drag, nudge, delete, grip/point-drag commits) and agent (`entity.move`, `entity.delete`) — both resolve identically. It re-resolves every affected layer with the same trim/merge/split rules as the commit: unedited walls keep priority, edited walls yield like the previously drawn wall. Input order is deterministic and geometry-based, never array or random-id order.
- **Regrowth rule:** a source whose carriers are ALL edited together regrows to its full geometry (a crossing wall moved away becomes whole again, and its trimmed neighbors re-merge where they touch). Sources whose carriers are only partially moved or deleted break apart: their fragments become independent walls with their current geometry (no guessed regrowth). Deleting all carriers of a source removes it; remaining neighbors re-resolve from their current geometry.
- **Grip/point edits on walls** run at pointer-up through the `replace` edit kind: they need exactly one unambiguous source (sole carrier, no shared fragments, not merged) and a canonical result — otherwise the edit is rejected with a localized status message and the pre-drag document is restored. Non-canonical walls remain cutters only (never merge/split candidates), as before.
- **Undo/preview:** resolution runs at pointer-up/commit, never per pointer-move; one user operation including all affected neighbors is exactly one undo step; `Esc` restores the pre-drag document; pointer-cancel commits through the same resolution path so no stale sources remain. Agent sessions keep their existing undo contract.
- **Legacy files:** missing provenance initializes lazily from the current canonical geometry (source id = entity id). Historically trimmed-away geometry cannot be reconstructed — legacy fragments move as their current selves, though touching neighbors still re-merge geometrically.
- **Other transforms:** translate/rotate/mirror transform sources along (no re-resolution for rotate/mirror); scale drops provenance (vertices scale without the thickness); clones, duplicates, offset and trim/split/extend results get fresh provenance from their current geometry, so no stale source data can arise. DXF round-trip loses the smart-wall marker and provenance entirely (exported as plain `LWPOLYLINE`). The agent path resolves with the exact touch tolerance (no camera); the UI passes `6 / camera.scale`.

### Agent Integration

- Agent commands apply directly to the running document; there is no proposal/accept/reject mode. `src/core/commands/` contains pure headless command functions shared by UI and agent, `main.ts` creates `AgentBridge`, and `tools/mcp/` exposes the commands through MCP. Repeated request IDs return cached results only while they remain in the 100-entry cache; thrown errors and evicted IDs can execute again.
- While `agent_running`, document edits (including New/Open, DXF Import, layer changes and HUD/dialog commits) and Undo/Redo are locked; selection, zoom, pan, save and export remain available. An explicit `agent.beginSession` records the whole session as one undo step; without an explicit session, each modifying command is a separate step. A 30-second silence timeout ends the session.
- The MCP bridge binds only to `127.0.0.1`, uses a token per server run and validates localhost Origin headers when present; requests without an Origin header rely on the token alone. Pairing uses `?agent=…&token=…`; `main.ts` removes the credentials from the address bar after connecting.

### AutoSave & Recovery (Browser)

- Graphite 15-4 adapted to the browser: Graphite writes a `.SAV` file next to the drawing, which a browser cannot do without user interaction. The recovery copy therefore lives in native **IndexedDB** (database `snapcad`, store `recovery`) behind the pure `RecoveryStorage` port (`src/core/storage/recovery.ts`); the concrete `IndexedDbRecoveryStorage` adapter is created only in `main.ts`. No new dependency; recovery data does **not** live in `snapcad.preferences` (localStorage quota, synchronous writes). The original `.snap` file is never written by AutoSave and no file picker appears.
- Defaults Graphite-compatible: **off**, interval **15 minutes**, allowed range **1–60** (`UserPreferences.autoSaveEnabled` / `autoSaveIntervalMinutes`, helpers `autoSaveSettings` / `clampAutoSaveInterval` in `src/adapters/UserPreferences.ts`). Settings UI in `SettingsDialog.svelte`; a change restarts/stops the timer immediately, disabling stops future writes but keeps existing recovery data.
- `AutoSaveController` (`src/core/storage/autoSave.ts`) writes only when `isDirty` and the serialized state changed since the last recovery write; writes never overlap (a tick during an in-flight write is skipped, so an older write can never overwrite a newer one). AutoSave never touches `isDirty`, `savedContent`, history or `documentRevision`. Storage errors (quota, missing IndexedDB) show a localized status message; editing continues and the document stays dirty. The timer is removed on settings change and unmount.
- Versioned envelope: `format: "snapcad-recovery"`, `version: 1`, `savedAt` (epoch ms), `content` (`serializeDocument` output), optional `currentName` (display name / save suggestion only — never a valid file handle; handles live in memory only). `parseRecoveryEnvelope` validates format, version, timestamp and the embedded document via `parseDocument`.
- Startup checks for recovery data **regardless of the AutoSave setting** and offers a modal dialog (`RecoveryDialog.svelte`) with document name and timestamp: **Restore** / **Discard**. Esc, the close button and the backdrop only close the dialog and keep the data. A clean or new tab never deletes an existing recovery copy by starting. Damaged or unsupported data shows a localized warning in the same dialog, is never silently overwritten (AutoSave blocks while it exists) or deleted; discard requires explicit confirmation.
- Restore loads the content via `parseDocument`, marks the document unsaved (`isDirty = true`, `savedContent = ''`), sets `currentPath = undefined` (no automatic overwrite possible), clears the history, and does **not** delete the recovery copy. Restore never replaces an already edited document without confirmation.
- Recovery data is deleted only: after a confirmed manual save (`SaveResult.confirmed`) when no newer unsaved edits exist (a Blob download with `confirmed = false` keeps recovery and dirty state), after New/Open once the user confirmed discarding (Cancel keeps it; when the document is clean but recovery data exists, New/Open asks separately), and after explicit discard in the recovery dialog.
- **Multi-tab coordination is out of scope:** tabs do not sync recovery data; within one tab the last write wins, and one tab's startup never deletes another tab's recovery copy.
- The existing `beforeunload` warning stays independent and unchanged.

### Layers, Dimensions & Storage

- **Schema Authority:** See `src/core/storage/DocumentSchema.ts` for exact layer, entity (`line`, `circle`, `arc`, `rectangle`, `polyline`, `ellipse`), and associative dimension (`linear`, `aligned`, `radial`, `angular`) shapes.
- **Layers:** New drawings start with `layer-0` (geometry, active and non-deletable) and `layer-dimensions`. `visible: false` hides rendering and snapping; `locked: true` keeps visible and snappable but blocks selection, transforms, and deletion. Deleting another layer reassigns its entities, dimensions and hatches to the geometry layer or first remaining layer; construction helpers are pruned with their layer. Selecting entities or dimensions activates their layer when the whole selection belongs to one layer; mixed-layer selections leave the active layer unchanged.
- **Dimensions:** DIN/ISO-style extension lines with gap and overshoot, `45°` ticks, centered measurement text respecting `precision` and canvas theme. New dimensions are placed on the dimensions layer when present, otherwise on the active layer. Dimensions can be selected by clicking (a click on the label wins over geometry under it), Shift/Ctrl-click, marquee or Select All (visible, unlocked layers only) and deleted via Delete key or context menu. Dimension rendering inherits layer color, line width and line style (dashed/center) unless overridden per dimension (`undefined` = BY_LAYER).
- **Units:** Drawing units are `mm`, `cm`, `m` or `inch` (`DocumentSchema.UnitSystem`). Direct HUD input uses the document unit; unit suffixes convert via millimeters. Changing units scales entities, line widths, dimension offsets and tolerances, hatch spacing and grid spacing so real-world sizes stay constant, and resets transient tool/HUD state like `restoreDrawing`. DXF `$INSUNITS`: mm=4, cm=5, m=6, inch=1.
- **Hatches:** Fill/Hatch are commands on the current selection (Graphite Pen-menu model), reachable via the context menu on the selected object or `Ctrl+B`/`Ctrl+H` — not in the toolrail, which holds tools only. Select closed boundaries first, then invoke; there is no pick-after-command tool state. Hatches are selectable by clicking their area with the select tool (entity hits and dimension labels win over the hatch area; holes are excluded via the even-odd rule), Shift/Ctrl-click toggles, and Delete removes them. Right-clicking a hatch area opens a hatch menu (Hatch… edit, Fill convert, Delete). `Hatch…` on a single selected hatch (no entities or dimensions selected) opens the dialog pre-filled to edit pattern/spacing/angle; applying it with an unchanged pattern keeps a solid fill solid, picking a different pattern converts it to a crosshatch. `Fill` on a selected hatch converts it to a solid fill. Select All collects selectable hatches like dimensions, and the layer sidebar moves them to another layer like entities. Agent commands (`remove`, `setLayer`) accept `hatchIds`; deleting boundary entities prunes orphaned hatches on both the UI and the agent path.
- **Hatch rendering:** Hatch color and line width use entity overrides when present, otherwise the layer values (BY_LAYER). Hidden layers and hidden line styles are not rendered.
- **Native Format (`.snap`):** Lossless pretty-printed JSON (`format: "snapcad"`, `version: 1`). `Ctrl+S` / `Cmd+S` saves; `Open` is available from the File menu and `Ctrl+O`/`Cmd+O`, not from the toolrail.
- **Interchange (`.dxf`):** Explicit Import/Export only, ASCII **R2004 (`AC1018`)** covering `LINE`, `CIRCLE`, `ARC`, `LWPOLYLINE`, `ELLIPSE`, layers, and linear/aligned/radial/angular dimensions (group 1: empty = measured value, `<>` ↔ `#`; radial/angular re-attach to matching circles/arcs/lines on import, otherwise warn and skip). Truecolor is written as group 420; legacy group 42 is accepted on import. The layer round-trip currently preserves name, truecolor and linetype only; visibility, lock and line width are not preserved.

---

## 6. Current Status & Open Gaps

- **Implemented:** Core math/entities/layers/spatial index, `SnapEngine` + construction guides, dual-layer canvas + themes, `select`/`line`/`polyline`/`midPointLine`/`constructionLine`/`parallelLine`/`rectangle`/`parallelogram`/`circle`/`arc`/`ellipse`/`polygonInscribed`/`polygonCircumscribed`/`trim` (incl. Relimit mode)/`split`/`extend`/`fillet` (2-entity, Graphite 10-2: lines, rectangle corners, polyline vertices)/`chamfer` (2-entity, Graphite 10-2: lines, rectangle corners, polyline vertices)/`chamferAngular` (Graphite 10-3: two independent lines, distance and angle on the second pick)/all 4 dimension tools (`dimensionLinear` auto H/V, `dimensionAligned`, `dimensionRadial` R/Ø, `dimensionAngular` with live preview) plus `dimensionAuto`, a guided dimension tool whose context menu offers measurement goals per object type instead of requiring the drafter to pick a dimension type, `move`/`copy`/`rotate`/`mirror`/`scale` + direct drag + `Ctrl`/`Alt` copy + `Shift` select + `X`/`Y` HUD + nudge + in-app `Ctrl+X/C/V`, Linear/Polar Duplicate, Copy by Path, Offset, dimension geometry (`entities/dimensions/`), dimension text override with tolerances, selection mask (type/layer/color), marquee control-point selection with rectangle corner point-stretch (one corner resizes, all four translate, two/three rejected), permanent construction lines, `smartWall` (thickness double line, `Shift` flip, chaining, same-layer auto-trim/merge/split on commit and re-resolution after move/grip/delete via source provenance — see "Smart Wall" above), `divide` (Arrange "Divide into equal parts" in the selection context menu with a count dialog: line, open polyline and arc into N equal parts, one undo step), AutoSave/crash recovery (opt-in IndexedDB recovery copy, 1–60 min interval, default 15/off, startup restore/discard dialog — see "AutoSave & Recovery" above), JSON + DXF storage (`BrowserStorage`), `en`/`de` i18n, undo/redo, grouping, and offline PWA asset caching.
- **Graphite reconciliation:** [docs/GRAPHITE_BACKLOG.md](docs/GRAPHITE_BACKLOG.md) is the authoritative, referenced 2D inventory with scope decisions and proposed priorities. The bullets below are only the existing working subset, not a complete Graphite gap list.
- **Open / Backlog:**
  - Cross-app/system clipboard.
  - Divide: only line, open polyline and arc are supported; rectangle, circle, ellipse, closed polylines and smart walls are rejected.
  - Hatch: lines/arcs as boundaries, full DIN/ISO pattern library, Tracer, DXF `HATCH`.
  - Visible move grip as an alternative to `Shift`+drag (undecided).
  - E2E runs in Chromium only; `App.svelte` has almost no unit coverage.
  - Smart Wall: wall symbols cutting openings. Known limits of the later-edit resolution: deleting the crossed (trimming) wall leaves the crossing wall's trim gap (pieces re-merge only when they touch); rotating/mirroring walls does not re-trim overlaps until the next move/delete resolution.
  - Chamfer: curves as inputs, mixed polyline combinations (polyline+line etc.), Shift=Corner, Ctrl=No trim, tool-shaped smart pointer with hot spot (Graphite feedback).
  - Fillet: curves as inputs, mixed combinations (polyline+line, different polylines), 3-entity fillet, Shift=Corner, Ctrl=No trim.
