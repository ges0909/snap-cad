# SnapCAD (`snapcad`)

**SnapCAD** is a fast, intuitive, zero-friction 2D CAD drafting application whose interaction model follows the product guides in [`docs/guides/`](docs/guides/), available in English and German. Built with **TypeScript**, **Svelte 5**, **HTML5 Canvas**, and **Vite PWA**, it combines predictive snapping (**Drafting Assistant**) with context-sensitive precision input, multi-layer organization, and associative dimensioning.

---

## ✨ Key Features

- **Predictive Drafting Assistant:** Guide-based geometric inference and construction assistance.
- **Context-Sensitive Precision Input (HUD):** Draw freely with the mouse or type exact dimensions (`Length`, `Angle`, `Radius`, `Diameter`, `Width`, `Height`) at any time using `Tab` and `Enter`—without clicking into separate toolbars.
- **Multi-Layer Management:** Organize drawings across customizable layers with independent visibility, locking, colors, line weights, and line styles (`solid`, `dashed`, `center`, `hidden`). Reorder layers by dragging (or `Alt+↑/↓`), see object counts per layer, and toggle the layer panel with `Ctrl+L`.
- **Keyboard Shortcuts:** Tool hotkeys, nudging, clipboard, and snap overrides; the full list is under **Help → Keyboard shortcuts** in the app.
- **Selection Editing:** Move or copy selected geometry with snapping and exact X/Y delta input.
- **Associative Dimensioning:** Linear, aligned, radial/diameter, and angular dimensions that stay linked to your geometry and update automatically when entities move.
- **Open & Portable File Formats:**
  - **Native Format (`.snap`):** Human-readable, Git-friendly JSON format preserving full layer states, custom settings, and dimension associativity.
  - **SVG Export (`.svg`):** Export the visible drawing at real size for sharing, printing or placing in documents.
  - **CAD Interchange (`.dxf`):** Import and export ASCII DXF for lines, circles, arcs, polylines, and linear, aligned, radial and angular dimensions. Imported radial and angular dimensions attach to the matching circle, arc or lines.
- **Multi-Language Support (i18n):** Full localization in **English (`en`)** and **German (`de`)**, including all UI controls and live cursor snap tooltips.
- **Portable Web App:** Runs in modern browsers and can be installed as a standalone PWA; storage uses the File System Access API where available and browser-based file pickers/downloads elsewhere.
- **VS Code Extension Ready:** Modular storage and UI architecture prepared for a future VS Code Custom Editor extension.

---

## 🛠 Tech Stack

- **Core Engine:** Pure TypeScript (Strict Mode) + `rbush` (R-Tree spatial indexing)
- **Rendering:** Dual-Layer HTML5 2D Canvas (`SceneCanvas` + `OverlayCanvas`)
- **UI Framework:** Svelte 5 + Vite
- **Web App:** Vite PWA (`vite-plugin-pwa`) with offline asset precaching
- **File Access:** File System Access API with file-input and download fallbacks
- **Type Checking:** `tsc` (TypeScript) + `svelte-check` (Svelte components)
- **Testing:** Vitest (unit/coverage) + Playwright (E2E)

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
snapcad/
├── docs/guides/                # Product guides and reference manuals (English/German)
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
│   ├── adapters/               # BrowserStorage.ts, UserPreferences.ts; future VsCodeStorage.ts adapter
│   ├── canvas/                 # Dual-Layer HTML5 Canvas renderer & viewport camera
│   └── ui/                     # Svelte 5 UI: App, tool rail, layer sidebar, dialogs & HUDs
├── playwright.config.ts        # Playwright E2E configuration
├── tests/e2e/                  # Browser-based E2E tests
├── AGENTS.md                   # Master technical specification & implementation roadmap
└── README.md
```

## 🤖 Roadmap: AI Agent & VS Code Integration

SnapCAD's pure TypeScript core (`src/core/`) and Git-friendly `.snap` format are ideally suited for collaborative drafting with coding agents (such as GitHub Copilot, Cline, or Claude Code inside VS Code). Planned capabilities to enable seamless human-agent workflows include:

- **MCP Server & Headless Core API:** A lightweight Model Context Protocol (MCP) server built directly on top of `src/core/` (via a `McpStorage` adapter) to expose high-level drafting tools (`create_line`, `add_dimension`, `move_selection`, `query_scene`) without requiring LLMs to manually construct raw coordinates or UUIDs.
- **VS Code Custom Editor (`VsCodeStorage.ts`):** A `CustomTextEditorProvider` for `.snap` files that watches `onDidChangeTextDocument` events, rendering agent edits live on the canvas while keeping full interactive UI editing available.
- **Schema Validation & Auto-Repair:** Headless validation (`snapcad validate`) to verify `.snap` integrity, resolve layer references, and automatically repair broken entity or dimension links generated by agents.
- **Semantic Entity Tagging & Scene Summaries:** Optional human-readable `name` / `tag` metadata on entities alongside a token-efficient scene summary generator (bounding boxes, layers, named anchor points) so agents can reference geometry reliably without loading full raw JSON files.
- **Headless Visual Feedback:** On-demand PNG/SVG export of the current viewport so multimodal agents can visually inspect their own drawings for overlaps, proportions, and readability.
- **Dedicated Agent Skill:** A `.agents/skills/snapcad-drafting/` guide instructing coding agents on layer conventions, associative dimensioning rules, and coordinate best practices.
