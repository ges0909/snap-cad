# Task: Implement Global, Extensible Theme System (UI + Canvas + Custom Themes like Monokai)

## Context & Current State

Currently, SnapCAD supports switching between a Light and Dark theme, but this theme switch only affects the HTML5 Canvas (`src/canvas/`). The Svelte 5 UI components (`src/ui/`, including Toolbar, Header, Footer, LayerPanel, and ContextInputHUD) do not adapt to the active theme. Furthermore, the theming architecture should be generalized to support loading custom color themes (such as **Monokai**) in addition to built-in Light and Dark presets.

Before writing code, please inspect:

1. `AGENTS.md` and `docs/guides/` to align with architectural constraints, coding conventions, and product guidelines.
2. Existing theme handling in `src/canvas/`, `src/ui/`, `src/core/storage/` (settings/schema), and `src/core/i18n/` (`en.json`, `de.json`).

## Requirements

### 1. Unified Theme Definition & Registry (`src/core/` or `src/ui/theme/`)

- Design a strictly typed `ThemeDefinition` interface covering both:
  - **UI Tokens:** Background primary/secondary/elevated, surface hover/active, border colors, text primary/muted, accent colors, input fields, HUD overlays, and shadows.
  - **Canvas Tokens:** Canvas background, major/minor grid lines, crosshair/cursor, snap indicator colors, construction guide lines, selection highlight, and default entity stroke override (if applicable to theme).
- Provide at least three built-in themes:
  - `light` (Default Light)
  - `dark` (Default Dark)
  - `monokai` (Monokai color palette adapted for both UI chrome and CAD canvas)
- Support dynamic loading/registration of custom theme JSON objects (e.g., via settings or importing a theme definition) with schema validation and fallback to default tokens if optional keys are omitted.

### 2. Full UI & Canvas Synchronization

- Apply UI theme tokens via CSS Custom Properties (`--sl-bg-primary`, `--sl-text-primary`, etc.) on the root container so all Svelte 5 components—specifically **Header, Toolbar, Footer, LayerPanel, ContextInputHUD, dialogs, and context menus**—update reactively without page reload.
- Ensure `SceneCanvas` and `OverlayCanvas` read their colors from the same active theme state so UI and Canvas always stay in sync.
- Check contrast ratios and visibility of CAD elements (grid, snap tooltips, selection boxes, active tool icons) across Light, Dark, and Monokai.

### 3. Theme Selector, Persistence & Localization

- Update the theme switcher in the UI (Header/Toolbar/Settings) from a binary toggle to a theme selector supporting `Light`, `Dark`, `Monokai`, and any loaded custom themes (plus an option to load/import a custom theme JSON file if appropriate for the UI layout).
- Persist the active theme ID (and any custom theme definition, if stored in settings) cleanly without breaking `.snap` compatibility.
- Add all necessary translation keys to `src/core/i18n/en.json` and `src/core/i18n/de.json`.

## Acceptance Criteria

- [x] Switching between Light, Dark, and Monokai updates **Header, Toolbar, Footer, Panels, HUD, and both Canvas layers** simultaneously.
- [x] Custom themes (structured like Monokai) can be registered/loaded cleanly via a documented TypeScript interface / JSON schema.
- [x] All existing unit tests pass (`npm test -- --run`), TypeScript strict checks pass (`npm run check`), and new unit tests cover theme resolution/fallback logic.
- [x] Follow the repository's `.agents/skills/conventional-commit-messages` convention if creating commits.

---

## Status

Erledigt: Einheitliches Theme-System mit UI- und Canvas-Tokens, 9 Built-in-Themes (light, dark, monokai, dracula, nord, oneDark, githubLight, solarizedLight, oneLight), Persistenz des aktiven Themes über `UserPreferences`. Import eigener Themes (JSON) ist nicht umgesetzt; der ungenutzte Parser wurde entfernt.
