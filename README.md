# ScattoCAD (`scattocad`)

**ScattoCAD** is a fast, intuitive, zero-friction 2D CAD drafting application whose interaction model follows the [Graphite product guide](docs/guides/Graphite_v13SE_UG.md). Built with **TypeScript**, **Svelte 5**, **HTML5 Canvas**, and **Vite PWA**, it combines predictive snapping (**Drafting Assistant**) with context-sensitive precision input, multi-layer organization, and associative dimensioning.

---

## ✨ Key Features

- **Predictive Drafting Assistant:** Guide-based geometric inference and construction assistance.
- **Context-Sensitive Precision Input (HUD):** Draw freely with the mouse or type exact dimensions (`Length`, `Angle`, `Radius`, `Diameter`, `Width`, `Height`) at any time using `Tab` and `Enter`—without clicking into separate toolbars.
- **Multi-Layer Management:** Organize drawings across customizable layers with independent visibility, locking, colors, line weights, and line styles (`solid`, `dashed`, `center`, `hidden`). Reorder layers by dragging (or `Alt+↑/↓`), see object counts per layer, and toggle the layer panel with `Ctrl+L`.
- **Keyboard Shortcuts:** Tool hotkeys, nudging, clipboard, and snap overrides; the full list is under **Help → Keyboard shortcuts** in the app.
- **Selection Editing:** Move or copy selected geometry with snapping and exact X/Y delta input.
- **Associative Dimensioning:** Linear, aligned, radial/diameter, and angular dimensions that stay linked to your geometry and update automatically when entities move.
- **Open & Portable File Formats:**
  - **Native Format (`.scatto`):** Human-readable, Git-friendly JSON format preserving full layer states, custom settings, and dimension associativity.
  - **CAD Interchange (`.dxf`):** Import and export ASCII DXF for lines, circles, arcs, polylines, ellipses, and linear, aligned, radial and angular dimensions. Imported radial and angular dimensions attach to the matching circle, arc or lines.
- **Multi-Language Support (i18n):** Full localization in **English (`en`)** and **German (`de`)**, including all UI controls and live cursor snap tooltips.
- **Portable Web App:** Runs in modern browsers and can be installed as a standalone PWA; storage uses the File System Access API where available and browser-based file pickers/downloads elsewhere.

---

## 🛠 Tech Stack

- **Core Engine:** Pure TypeScript (Strict Mode) + `rbush` (R-Tree spatial indexing)
- **Rendering:** Dual-Layer HTML5 2D Canvas (`SceneCanvas` + `OverlayCanvas`)
- **UI Framework:** Svelte 5 + Vite
- **Web App:** Vite PWA (`vite-plugin-pwa`) with offline asset precaching
- **File Access:** File System Access API with file-input and download fallbacks
- **Type Checking:** `tsc` (TypeScript) + `svelte-check` (Svelte components)
- **Testing:** Vitest (unit/coverage) + Playwright (E2E)

### Resource Usage & Performance Notes

- **The framework is not the bottleneck:** Svelte 5 compiles away and all heavy lifting happens in Canvas 2D and the pure TypeScript core.
- **On-demand rendering:** `SceneCanvas.render()` runs only on state changes; there is no continuous `requestAnimationFrame` loop, so an idle app uses ~0 CPU.
- **Dual-layer split:** Ephemeral feedback (snap markers, rubber-banding, tooltips) lives on the `OverlayCanvas`; the scene canvas is redrawn only when geometry changes.
- **Spatial index:** `rbush` keeps hit-testing at O(log n) instead of scanning all entities.
- **Known scaling limits:** A full scene redraw scales linearly with entity count, so viewport culling is the next lever for very large drawings. `devicePixelRatio` scaling quadruples pixel count (and canvas memory) on HiDPI displays. Canvas 2D eventually reaches its limits at 100k+ entities, where WebGL would be the next step.

---

## 🚀 Getting Started

Install the JavaScript dependencies and start the app locally:

```bash
npm install
npm run dev
```

The type check (`tsc` and `svelte-check`, including the E2E tests), format check, unit tests (including the import rules in `src/architecture.test.ts`), coverage measurement, and production build are:

```bash
npm run check
npm run format:check
npm test -- --run
npm run test:coverage
npm run build
```

Coverage uses the V8 provider and includes TypeScript and Svelte sources while excluding tests, specs, declaration files, and type-only contracts. Open `coverage/index.html` for the HTML report or inspect `coverage/coverage-final.json` for JSON data. The `coverage/` directory is ignored by Git.

For end-to-end tests, install the Chromium browser once and run Playwright:

```bash
npx playwright install chromium
npm run test:e2e
```

On Linux with a distribution package manager, use `npx playwright install --with-deps chromium` to install the required system libraries as well. See the [Playwright installation guide](https://playwright.dev/docs/intro#installing-browsers) for other systems.

Playwright builds the app and serves it with `vite preview` on port 4173 automatically. Tests live in `tests/e2e/`; failure traces are written to `test-results/`.

If your Linux uses Homebrew and Chromium cannot find `nspr`/`nss`, install them and prefix the test command with the Homebrew library path:

```bash
brew install nspr nss
LD_LIBRARY_PATH="$(brew --prefix)/lib${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}" npm run test:e2e
```

After `npm run build`, serve `dist/` from any static web host. To preview it locally, run

```bash
npm run preview
```

and open `http://localhost:4173/`. To reach the preview from another device, run `npm run preview -- --host`; this exposes the server to your network.

The service worker precaches the app assets for offline use. Chrome and Edge offer installation from the address bar; Safari supports adding the app to the Dock on macOS or to the Home Screen on iOS. Use a secure context (HTTPS, or localhost for local development) for PWA installation and the File System Access API.

---

## 📂 Project Architecture

```text
scattocad/
├── docs/guides/                # Graphite_v13SE_UG.md (product reference); DBP* denylisted
├── public/                     # PWA icons and static assets
├── src/
│   ├── core/                   # 100% pure TypeScript (no DOM, Svelte, or host-specific dependencies)
│   │   ├── math/               # Vector2, tolerances, intersections & projections, formula expressions
│   │   ├── entities/           # Line, Circle, Arc, Rectangle, Polyline, Dimension, hatches, selection & duplication helpers
│   │   ├── layers/             # Layer state, styles, visibility & lock management
│   │   ├── spatial/            # R-Tree spatial index wrapper for fast hit-testing
│   │   ├── assistant/          # Snap engine, construction & permanent construction lines
│   │   ├── tools/              # Drawing tool state machine & trim
│   │   ├── i18n/               # Strictly typed translation system & locales (en.json, de.json)
│   │   ├── theme/              # Theme tokens & built-in light/dark/monokai themes
│   │   └── storage/            # FileStorageProvider interface, DocumentSchema, JSON & DXF serializers
│   ├── adapters/               # BrowserStorage.ts, UserPreferences.ts
│   ├── canvas/                 # Dual-Layer HTML5 Canvas renderer & viewport camera
│   └── ui/                     # Svelte 5 UI: App, tool rail, layer sidebar, dialogs & HUDs
├── playwright.config.ts        # Playwright E2E configuration
├── tests/e2e/                  # Browser-based E2E tests
├── AGENTS.md                   # Master technical specification & implementation roadmap
└── README.md
```

## 🤖 AI Agent Integration

ScattoCAD's pure TypeScript core (`src/core/`) and Git-friendly `.scatto` format
enable collaborative drafting with coding agents. The agent creates and edits
drawings **live** in the running PWA, including associative dimensions.
Agent commands apply directly: each command outside an explicit session is
its own undo step, while an explicit session forms one collective undo step.

- **MCP Server (implemented):** `tools/mcp/` exposes the headless command
  layer (`src/core/commands/`) as MCP tools and relays them to the running
  PWA over a localhost WebSocket. See `tools/mcp/README.md` for setup and
  the Vibe (`.vibe/config.toml`) configuration.
- **Session Lock & Direct Mode (implemented):** While an agent session
  runs, document edits (including New/Open, DXF Import, layer changes and
  HUD/dialog commits) and Undo/Redo stay locked. Selection, zoom, pan, save
  and export remain available. Agent commands apply directly to the drawing;
  the session is recorded once, so the whole session is a single undo step.
- **Provenance & Batch Selection (implemented):** Agent-created entities
  carry optional `provenance` / `batchId` fields; the File menu offers
  "Select last agent batch".
- **Headless Visual Feedback (implemented):** `render_png` MCP tool for PNG
  screenshots of the canvas.
- **Schema Validation & Auto-Repair (partially implemented):** The
  `validate_document` command reports open contours, duplicates and
  dangling references; automatic repair is planned.
- **Dedicated Agent Skill (planned):** A `.agents/skills/scattocad-drafting/`
  guide instructing coding agents on layer conventions, associative
  dimensioning rules, and coordinate best practices.

### Quickstart

1. Build the MCP server: `cd tools/mcp && npm install && npm run build`
2. Start the PWA: `npm run dev` (or `npm run build && npm run preview`)
3. Restart Vibe to load the `scattocad` MCP configuration from
   `.vibe/config.toml`
4. Fetch a fresh pairing URL — the token rotates on every server start:
   `curl -s http://127.0.0.1:8766/`
5. Open the URL in the PWA. For preview, replace port `5173` with `4173`
   first. For manual pairing, click "Agent" in the header and enter
   `ws://127.0.0.1:8765` and the token
6. Ask the agent to draw, e.g. "Draw a rectangle at the origin, 60 × 40 mm" —
   changes apply directly

If `curl` in step 4 returns nothing, the MCP server has not started yet:
Vibe launches it on the first agent tool call. Trigger a first call
(e.g. "What is in the drawing?") and retry the `curl`.
