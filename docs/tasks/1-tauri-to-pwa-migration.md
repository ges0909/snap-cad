# Task: Migrate Snapline CAD from Tauri v2 to a Portable Web & PWA Architecture

We are migrating **Snapline CAD** away from Tauri v2 toward a pure, portable **Web & Progressive Web App (PWA)** architecture that also remains cleanly prepared for a future **VS Code Custom Editor Extension**.

Please execute the following refactoring steps systematically and verify everything with `npm run check`, `npm test -- --run`, and `npm run build`.

---

## 1. Remove Tauri Dependencies & Shell

- Delete the entire `src-tauri/` directory.
- Delete `src/adapters/TauriStorage.ts` (and any Tauri-specific tests or mocks if present).
- In `package.json`:
  - Remove all `@tauri-apps/*` packages (`@tauri-apps/api`, `@tauri-apps/cli`, `@tauri-apps/plugin-fs`, `@tauri-apps/plugin-dialog`, etc.).
  - Remove the `"tauri"` script from `"scripts"`.
- Search the entire codebase (`src/`, `index.html`, `vite.config.ts`) for any remaining `@tauri-apps` imports, `window.__TAURI__` checks, or Tauri runtime detection, and remove them. Ensure `BrowserStorage` is used unconditionally as the default storage provider.

## 2. Upgrade `BrowserStorage.ts` for Cross-Browser Portability

Update `src/adapters/BrowserStorage.ts` (implementing `FileStorageProvider`) to support both modern desktop browsers and fallback browsers seamlessly:

- **Chromium Browsers (`'showOpenFilePicker' in window` / `'showSaveFilePicker' in window`):**
  - Implement native file opening and saving via the **File System Access API** for `.snapline.json` and `.dxf` files.
  - Retain the active `FileSystemFileHandle` in memory for the current document so subsequent saves (`Ctrl+S` / `Cmd+S`) overwrite the file directly without re-opening a file picker dialog. Provide a "Save As" flow that always prompts for a new handle.
- **Firefox / Safari / Mobile Fallback:**
  - Automatically fall back to `<input type="file" accept=".snapline.json,.json,.dxf">` for opening files and programmatic `<a download="...">` Blob downloads for saving when the File System Access API is unavailable.
- Ensure keyboard shortcuts (`Ctrl+S` / `Cmd+S`) call `event.preventDefault()` so the browser's native "Save Page As" dialog never interferes.

## 3. Configure Progressive Web App (PWA) & VS Code Readiness

- Install `vite-plugin-pwa` as a devDependency.
- Update `vite.config.ts`:
  - Set `base: './'` so all built assets use relative paths (critical for future embedding in a VS Code Extension Webview as well as flexible static hosting).
  - Configure `VitePWA` with `registerType: 'autoUpdate'`, offline precaching for all static assets (`js`, `css`, `html`, `svg`, `png`, `woff2`), and a clean Web App Manifest (`name: "Snapline CAD"`, `short_name: "Snapline"`, `display: "standalone"`, `start_url: "./"`, `scope: "./"`).
- Add minimal placeholder app icons in `public/` (e.g., `pwa-192x192.png`, `pwa-512x512.png`, `favicon.svg`) and link them properly in `index.html` and the manifest so PWA installability passes browser audits.
- Audit `src/ui/` and `src/core/` to ensure settings/preferences (like locale `en`/`de`) are encapsulated cleanly (e.g., safe storage wrapper with in-memory fallback) rather than scattered raw `localStorage` calls, keeping Webview compatibility intact.

## 4. Update Documentation (`README.md` and `AGENTS.md`)

- **`README.md`:**
  - Update the overview and **Tech Stack** section: replace Tauri v2 with **Web / PWA (vite-plugin-pwa)** and **File System Access API (with cross-browser fallback)**.
  - Update **Getting Started**: remove all Tauri prerequisites and `npm run tauri dev` instructions; explain how to run locally (`npm run dev`), build (`npm run build`), and install as a standalone desktop PWA via Chrome/Edge/Safari.
  - Update **Project Architecture**: remove `src-tauri/` and `TauriStorage.ts` from the directory tree, and reflect the `BrowserStorage.ts` + future `VsCodeStorage.ts` adapter design.
- **`AGENTS.md`:**
  - Remove all architectural rules, build commands, dependencies, and roadmap items referencing Rust, `src-tauri/`, or Tauri plugins.
  - Document the **Web-First / PWA Architecture**, the progressive enhancement strategy in `BrowserStorage.ts` (File System Access API + fallback), relative asset path constraints (`base: './'`), and the adapter boundary for the upcoming **VS Code Custom Editor Extension** (`VsCodeStorage.ts`).

## 5. Verification

- Run `npm install` to update `package-lock.json`.
- Run `npm run check` (ensure zero TypeScript or Svelte errors).
- Run `npm test -- --run` (update or add unit tests for `BrowserStorage.ts` covering both File System Access API mocks and fallback paths).
- Run `npm run build` and verify that the production bundle and service worker/manifest generate cleanly without errors.

---

## Status

Erledigt (Commit `f58b2c3`: Tauri durch PWA ersetzt). `BrowserStorage.test.ts` deckt File-System-Access-API und Fallback ab; Build inkl. Service Worker grün. Keine offenen Punkte.
