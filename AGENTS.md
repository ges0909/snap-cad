# Project Specification: Snapline CAD (`snapline`)

## 1. Vision & Core Principles

**Snapline CAD** is a fast, direct 2D CAD drafting tool whose interaction model follows the product guides in `docs/guides/`, available in English and German.

- **Model Space:** Coordinates and dimensions always represent real drawing units at 1:1. Zoom and pan affect only the viewport; model space is unbounded.
- **Target Platforms:** Primary: portable **Web / PWA**. Secondary (future): **VS Code Extension** (Custom Webview Editor) sharing core, canvas, and UI code.
- **Product Guides:** The guides in `docs/guides/` describe the same product in different languages and editions. Consult them together for interaction, terminology, and drafting workflow; do not treat one title or language as the sole authority.

---

## 2. Commands

- `npm run check` — `tsc --noEmit` (covers `src/**/*.ts` only; `.svelte` files are currently **not** type-checked).
- `npm test -- --run` — run `vitest` unit tests once.
- `npm run build` — Vite production build into `dist/`.
- `npm run dev` — local web dev server.

---

## 3. Architecture & Decoupling

- **Stack:** TypeScript (Strict Mode), Svelte 5 + Vite, `vite-plugin-pwa`, dual-layer HTML5 2D Canvas, `rbush`, `vitest`.
  - `SceneCanvas`: persistent geometry, layers, and dimensions.
  - `OverlayCanvas`: ephemeral Drafting Assistant guides, snap markers, localized tooltips, selection rectangles, and rubber-banding previews.
  - Svelte UI (`App.svelte`): toolbar, layer panel, context menus, status bar, and floating **Context Input HUD**.

```text
snapline/
├── docs/guides/                # Product guides and reference manuals (English/German)
├── public/                     # PWA icons and static assets
└── src/
    ├── core/                   # 100% pure TypeScript (ZERO DOM, Canvas, Svelte, or host-specific imports)
    │   ├── math/               # Vector2, intersections, projections
    │   ├── entities/           # Entities, geometry bounds/translate/clone, DimensionGeometry
    │   ├── layers/             # LayerManager
    │   ├── spatial/            # rbush R-Tree wrapper
    │   ├── assistant/          # SnapEngine, ConstructionLines, SnapTypes
    │   ├── tools/              # DrawingToolMachine, trim
    │   ├── i18n/               # Typed t() helper + locales/{en,de}.json
    │   └── storage/            # DocumentSchema, FileStorageProvider, serialization, dxf
    ├── adapters/               # BrowserStorage.ts; future VsCodeStorage.ts
    ├── canvas/                 # SceneCanvas, OverlayCanvas, ViewportCamera
    └── ui/                     # App.svelte, ToolIcon.svelte
```

- **Web-First / PWA:** `BrowserStorage` uses the File System Access API when available and falls back to `<input type="file">` and Blob downloads. Keep browser APIs behind adapters; `core/` remains pure TypeScript.
- **VS Code Readiness:** All file I/O goes through `FileStorageProvider`. A future `VsCodeStorage.ts` adapter will connect the shared UI to the VS Code Custom Editor API without adding host-specific APIs to `core/`.
- **Embeddable Assets:** Keep Vite `base: './'` so built asset and service-worker URLs remain relative for static hosting and future VS Code webviews.

---

## 4. Engineering Rules

- Keep changes minimal and scoped to the request. Reuse existing helpers and follow repository conventions; avoid new abstractions or dependencies unless justified.
- Follow `/ponytail` when available (without cutting correctness, accessibility, data safety, or required checks).
- For commit-message writing, follow `.agents/skills/conventional-commit-messages/SKILL.md`.
- Keep `src/core/i18n/locales/en.json` and `de.json` keys in sync. All visible UI and `OverlayCanvas` snap labels must go through `t(...)`—never hardcode strings.
- On Undo/Redo (`restoreDrawing`), keep transient tool/transform/HUD/guide state reset in sync with the restored document.
- Add focused tests for changed non-trivial core logic and run `npm run check`, `npm test -- --run`, and `npm run build` as appropriate.

---

## 5. Core Functional Contracts

### Drafting Assistant
- Follow the product guides in `docs/guides/` for predictive snapping, wake points, construction guides, and precision input.
- Default screen-space capture radius: `12px`; release radius: `14px`. Keep snap filtering and localized point labels working.
- **Editing Quick Index** (Graphite v13SE, Chapter 10, *Editing Objects*): `10-6` Move Tool (`Shift` = Select, `Ctrl`/`Option` = Copy, Status Line `X`/`Y`); `10-8`–`10-15` Duplicate & Offset; `10-16`–`10-17` Selection-tool drag-move & Nudge; `10-18`–`10-19` Copy with Selection/Geometry/Transformation tools; `10-19`–`10-20` Sizing with Move Tool; `10-21`–`10-23` Cut/Copy/Paste.

### Context Input HUD & Editing Shortcuts
- Numeric typing focuses the primary HUD field (`0-9`, `.`, `,`, `+`, `-`); `Tab` cycles fields; `Enter` commits; `Esc` cancels and returns to `select`.
- Parameters: **Line / Polyline** `length` `⇄` `angle`; **Circle** `radius` `⇄` `diameter`; **Arc** `radius` `⇄` `angle`; **Rectangle** `width` `⇄` `height`; **Move / Copy** signed `x` `⇄` `y` delta.
- Move/Copy & selection gestures: direct drag in `select` (4-way `move` cursor on selected entities), `Ctrl`/`Alt` turns drag/move/commit into Copy, `Shift`-click inside `move` toggles selection, Arrow keys nudge (`1` unit; `Ctrl` = `2×`), `Ctrl+X/C/V` use the in-app clipboard (paste centered in viewport, preserving layer when present).

### Layers, Dimensions & Storage
- **Schema Authority:** See `src/core/storage/DocumentSchema.ts` for exact layer, entity (`line`, `circle`, `arc`, `rectangle`, `polyline`), and associative dimension (`linear`, `aligned`, `radial`, `angular`) shapes.
- **Layers:** `visible: false` hides rendering and snapping; `locked: true` keeps visible and snappable but blocks selection, transforms, and deletion.
- **Dimensions:** DIN/ISO-style extension lines with gap and overshoot, `45°` ticks, centered measurement text respecting `precision` and canvas theme.
- **Native Format (`.snapline.json`):** Lossless pretty-printed JSON (`format: "snapline-cad"`, `version: 1`). `Ctrl+S` / `Cmd+S` saves; `Open` is menu-only.
- **Interchange (`.dxf`):** Explicit Import/Export only, ASCII **R2000 (`AC1015`)** covering `LINE`, `CIRCLE`, `ARC`, `LWPOLYLINE`, layers, and linear/aligned dimensions.

---

## 6. Current Status & Open Gaps

- **Implemented:** Core math/entities/layers/spatial index, `SnapEngine` + construction guides, dual-layer canvas + themes, `select`/`line`/`polyline`/`rectangle`/`circle`/`arc`/`trim`/all 4 dimension tools (`dimensionLinear` auto H/V, `dimensionAligned`, `dimensionRadial` R/Ø, `dimensionAngular` with live preview), `move`/`copy` + direct drag + `Ctrl`/`Alt` copy + `Shift` select + `X`/`Y` HUD + nudge + in-app `Ctrl+X/C/V`, `DimensionGeometry`, JSON + DXF storage (`BrowserStorage`), `en`/`de` i18n, undo/redo, grouping, and offline PWA asset caching.
- **Open / Backlog:**
  - Dimension selection/deletion/text-override editing; DXF export for radial/angular dimensions.
  - Geometry-tool `Ctrl`/`Option` copy, Linear/Polar Duplicate, Copy by Path, Offset, Selectable Points / Stretch.
  - Configurable nudge distance, `Ctrl+O` shortcut, cross-app/system clipboard, optional SVG export.
  - Add `.svelte` type-checking (e.g. `svelte-check`) to `npm run check`.
