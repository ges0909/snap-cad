# Snapline CAD (`snapline`)

**Snapline CAD** is a fast, intuitive, zero-friction 2D CAD drafting application whose interaction model follows the Graphite v13SE user guide in [`docs/reference/Graphite_v13SE_UG.pdf`](docs/reference/Graphite_v13SE_UG.pdf). Built with **TypeScript**, **Svelte 5**, **HTML5 Canvas**, and **Tauri v2**, it combines predictive snapping (**Drafting Assistant**) with context-sensitive precision input, multi-layer organization, and associative dimensioning.

---

## ✨ Key Features

* **Predictive Drafting Assistant:** Graphite-guided geometric inference and construction assistance, implemented according to the referenced user guide.
* **Context-Sensitive Precision Input (HUD):** Draw freely with the mouse or type exact dimensions (`Length`, `Angle`, `Radius`, `Diameter`, `Width`, `Height`) at any time using `Tab` and `Enter`—without clicking into separate toolbars.
* **Multi-Layer Management:** Organize drawings across customizable layers with independent visibility, locking, colors, line weights, and line styles (`solid`, `dashed`, `center`, `hidden`).
* **Selection Editing:** Move or copy selected geometry with snapping and exact distance / angle input.
* **Associative Dimensioning:** Linear, aligned, radial/diameter, and angular dimensions that stay linked to your geometry and update automatically when entities move or resize.
* **Open & Portable File Formats:**
  * **Native Format (`.snapline.json`):** Human-readable, Git-friendly JSON format preserving full layer states, custom settings, and dimension associativity.
  * **CAD Interchange (`.dxf`):** Import and export ASCII DXF files for compatibility with AutoCAD, FreeCAD, QCAD, and CNC/laser workflows.
* **Multi-Language Support (i18n):** Full localization in **English (`en`)** and **German (`de`)**, including all UI controls and live cursor snap tooltips.
* **VS Code Extension Ready:** Modular storage and UI architecture designed to run both as a standalone native desktop app (Tauri) and as a VS Code Custom Editor extension.

---

## 🛠 Tech Stack

* **Core Engine:** Pure TypeScript (Strict Mode) + `rbush` (R-Tree spatial indexing)
* **Rendering:** Dual-Layer HTML5 2D Canvas (`SceneCanvas` + `OverlayCanvas`)
* **UI Framework:** Svelte 5 + Vite
* **Desktop Runtime:** Tauri v2 (`@tauri-apps/plugin-fs`, `@tauri-apps/plugin-dialog`)
* **Testing:** Vitest

---

## 🚀 Getting Started

Install the JavaScript dependencies and start the Svelte app in a browser:

```bash
npm install
npm run dev
```

The TypeScript check, unit tests, and production build are:

```bash
npm run check
npm test -- --run
npm run build
```

To run the native desktop shell, install the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system, then run:

```bash
npm run tauri dev
```

The Rust backend is in `src-tauri/`; file dialogs and text file access use the Tauri dialog and filesystem plugins.

## Keyboard Shortcuts

* `Esc`: cancel the current drawing operation and switch to the Select tool. If a context menu is open, the first press closes the menu.
* `Ctrl+S`: save the current drawing.
* `Ctrl+G` / `Ctrl+Shift+G`: group / ungroup selected objects.
* `Delete` / `Backspace`: delete selected objects.
* `Ctrl+Z` / `Ctrl+Y`: undo / redo.

---

## 📂 Project Architecture

```text
snapline/
├── src-tauri/                  # Tauri v2 Rust backend & native OS capabilities
├── docs/reference/             # Graphite v13SE user guide and product reference
├── src/
│   ├── core/                   # 100% pure TypeScript (no DOM, Svelte, or Tauri dependencies)
│   │   ├── math/               # Vector2, tolerances, geometric intersections & projections
│   │   ├── entities/           # Line, Circle, Arc, Rectangle, Polyline, Dimension
│   │   ├── layers/             # Layer state, styles, visibility & lock management
│   │   ├── spatial/            # R-Tree spatial index wrapper for fast hit-testing
│   │   ├── assistant/          # Drafting Assistant state machine & snap priority solver
│   │   ├── tools/              # Interactive drawing & editing tool state machines
│   │   ├── i18n/               # Strictly typed translation system & locales (en.json, de.json)
│   │   └── storage/            # FileStorageProvider interface, DocumentSchema, JSON & DXF serializers
│   ├── adapters/               # Platform adapters (e.g., TauriStorage.ts, BrowserStorage.ts)
│   ├── canvas/                 # Dual-Layer HTML5 Canvas renderer & viewport camera
│   └── ui/                     # Svelte 5 UI components (Toolbar, LayerPanel, ContextInputHUD)
├── AGENTS.md                   # Master technical specification & implementation roadmap
└── README.md
```
