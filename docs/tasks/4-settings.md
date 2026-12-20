# Task: Implement Settings Menu & Replace Footer Theme Toggle with Settings Icon

## Context & Current State

Snapline CAD currently has a binary Light/Dark toggle in the status bar (Footer). As the application grows (supporting multiple themes, custom theme imports, localization, and drafting preferences), we want a centralized **Settings Dialog** accessible directly from the Footer via a gear icon.

_(Note: Theme token architecture and theme definitions are handled separately; this task focuses on the Settings UI, User Preferences persistence, Footer integration, and the `settings` icon.)_

Before writing code, please inspect:

1. `AGENTS.md` and `docs/guides/` to follow existing UI conventions, Svelte 5 rune patterns, and `Esc` key priority handling.
2. The existing Footer / StatusBar component, `Icon.svelte`, and `src/core/i18n/` (`en.json`, `de.json`).

---

## Requirements

### 1. Add `'settings'` Gear Icon (`Icon.svelte`)

- Keep all icons inline inside the centralized `Icon.svelte` component (do **not** split into separate `.svg` files).
- Add `'settings'` to the `IconName` union and implement a clean gear icon matching the exact SVG attributes of all existing icons:
  - `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="1.8"`, `stroke-linecap="round"`, `stroke-linejoin="round"`.

### 2. Update Footer / StatusBar

- Remove the old binary `sun`/`moon` Light/Dark toggle from the Footer.
- Add a **Settings** icon button using `<Icon name="settings" />` in the Footer (with an accessible localized `aria-label` and tooltip).
- Clicking the gear button opens the `SettingsDialog`.

### 3. Create `SettingsDialog.svelte`

- Build an accessible, theme-aware modal dialog component (`SettingsDialog.svelte`) using Svelte 5 runes (`$state`, `$props`, `$derived`).
- **Keyboard & Interaction:**
  - Close when pressing `Esc` (integrating cleanly with the app's global `Esc` shortcut hierarchy so `Esc` closes the dialog first without canceling active canvas state unexpectedly).
  - Close via a header close button or clicking the modal backdrop.
- **Sections / Categories:** Structure the dialog with clean navigation (tabs or grouped sections) so future CAD settings can be added easily:
  1. **General:**
     - Language switcher (`en` / `de`) connected to the existing i18n store.
  2. **Appearance:**
     - Theme selector dropdown/list (connecting to the active theme state) and a slot/action button for importing a custom theme `.json` file (and removing/resetting custom themes).
  3. **Drafting (Extensible Placeholder / Basic Controls):**
     - Clean section structure ready for user-level drafting defaults (e.g., snap tooltip visibility or default grid visibility).

### 4. User Preferences Persistence

- Create or extend a dedicated `UserPreferences` module (persisted in `localStorage`) for user-specific settings (active theme ID, imported custom themes, selected UI language).
- Keep user-level preferences strictly separate from `.snapline.json` drawing files so project files remain portable and Git-friendly.

### 5. Localization (`i18n`)

- Add all new translation keys (Settings title, section names, labels, tooltips, reset/import actions) to both `src/core/i18n/en.json` and `src/core/i18n/de.json`.

---

## Acceptance Criteria

- [x] `Icon.svelte` includes the new `'settings'` gear icon matching the `24x24` / `1.8` stroke style.
- [x] The binary Light/Dark toggle in the Footer is replaced by the `'settings'` gear button.
- [x] Clicking the gear button opens `SettingsDialog`, which closes cleanly via `Esc`, close button, or backdrop click.
- [x] Language switching and theme selection work inside `SettingsDialog` and persist across page reloads via `localStorage` without modifying `.snapline.json` files.
- [x] All new UI strings are localized in `en.json` and `de.json`.
- [x] `npm run check`, `npm test -- --run`, and `npm run build` pass without errors.
- [x] Follow `.agents/skills/conventional-commit-messages` if creating commits.

---

## Status

Erledigt: Settings-Icon, `SettingsDialog.svelte`, Footer-Integration, `UserPreferences` (localStorage) und i18n en/de. **Bewusste Abweichung:** Die „Drafting“-Sektion mit Grid/Snap-Checkboxen wurde auf Nutzerwunsch entfernt; Raster/Snap werden über die Statusleiste geschaltet.
