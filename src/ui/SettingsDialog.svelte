<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type {
    ResolvedTheme,
    ThemeDefinition,
  } from '../core/theme/ThemeDefinition';
  import type { FontSizeSetting } from '../adapters/UserPreferences';

  let {
    open,
    themes,
    activeThemeId,
    customThemes,
    language,
    fontSize,
    themeLabel,
    onClose,
    onThemeChange,
    onLanguageChange,
    onImportTheme,
    onRemoveTheme,
    onFontSizeChange,
  }: {
    open: boolean;
    themes: readonly ResolvedTheme[];
    activeThemeId: string;
    customThemes: readonly ThemeDefinition[];
    language: Locale;
    fontSize: FontSizeSetting;
    themeLabel: (theme: ResolvedTheme) => string;
    onClose: () => void;
    onThemeChange: (id: string) => void;
    onLanguageChange: (language: Locale) => void;
    onImportTheme: (file: File) => void;
    onRemoveTheme: (id: string) => void;
    onFontSizeChange: (value: FontSizeSetting) => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let themeFileInput: HTMLInputElement;
  let hasCustomThemes = $derived(customThemes.length > 0);

  // Reading the language prop keeps translations reactive to locale changes,
  // same pattern as App.svelte's tr().
  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  function onBackdropClick(event: MouseEvent) {
    if (event.target !== dialog || !dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) dialog.close();
  }
</script>

<dialog
  bind:this={dialog}
  class="settings-dialog"
  aria-labelledby="settings-title"
  onclose={onClose}
  onclick={onBackdropClick}
>
  <div class="settings-dialog-heading">
    <h2 id="settings-title">{tr('settings.title')}</h2>
    <button
      class="settings-dialog-close"
      aria-label={tr('shortcuts.close')}
      title={tr('shortcuts.close')}
      onclick={() => dialog?.close()}
    >
      ×
    </button>
  </div>

  <section class="settings-section">
    <h3>{tr('settings.general')}</h3>
    <label class="settings-row">
      {tr('settings.language')}
      <select
        value={language}
        aria-label={tr('settings.language')}
        onchange={(event) =>
          onLanguageChange(event.currentTarget.value as Locale)}
      >
        <option value="en">EN</option>
        <option value="de">DE</option>
      </select>
    </label>
    <label class="settings-row">
      {tr('settings.fontSize')}
      <select
        value={fontSize}
        aria-label={tr('settings.fontSize')}
        onchange={(event) =>
          onFontSizeChange(event.currentTarget.value as FontSizeSetting)}
      >
        <option value="compact">{tr('settings.fontSizeCompact')}</option>
        <option value="standard">{tr('settings.fontSizeStandard')}</option>
        <option value="large">{tr('settings.fontSizeLarge')}</option>
      </select>
    </label>
  </section>

  <section class="settings-section">
    <h3>{tr('settings.appearance')}</h3>
    <label class="settings-row">
      {tr('settings.theme')}
      <select
        value={activeThemeId}
        aria-label={tr('theme.selector')}
        onchange={(event) => onThemeChange(event.currentTarget.value)}
      >
        {#each themes as theme (theme.id)}<option value={theme.id}>
            {themeLabel(theme)}
          </option>{/each}
      </select>
    </label>
    <div class="settings-row settings-actions">
      <button onclick={() => themeFileInput.click()}>
        {tr('settings.importTheme')}
      </button>
      <input
        bind:this={themeFileInput}
        type="file"
        accept="application/json,.json"
        style="display:none"
        onchange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) onImportTheme(file);
        }}
      />
    </div>
    {#if hasCustomThemes}
      <div class="settings-row settings-custom-themes">
        <span>{tr('settings.customThemes')}</span>
        {#each customThemes as theme (theme.id)}
          <span class="settings-custom-theme">
            {theme.name}<button
              aria-label={`${tr('settings.removeTheme')}: ${theme.name}`}
              title={tr('settings.removeTheme')}
              onclick={() => onRemoveTheme(theme.id)}
            >
              ×
            </button>
          </span>
        {/each}
      </div>
    {/if}
  </section>
</dialog>

<style>
  .settings-dialog {
    width: min(560px, calc(100% - 32px));
  }
  .settings-dialog::backdrop {
    background: #05070a99;
  }
  .settings-dialog-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
  }
  .settings-dialog-heading h2 {
    margin: 0;
  }
  .settings-dialog-close {
    width: 32px;
    height: 32px;
    font-size: 20px;
  }
  .settings-section {
    display: grid;
    gap: 10px;
    margin-bottom: 16px;
  }
  .settings-section h3 {
    margin: 0;
    color: var(--sl-text-primary);
  }
  .settings-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--sl-font-sm);
    color: var(--sl-text-primary);
  }
  .settings-row select {
    min-width: 140px;
  }
  .settings-actions {
    justify-content: flex-start;
  }
  .settings-actions button {
    padding: 6px 12px;
  }
  .settings-custom-themes {
    flex-wrap: wrap;
    justify-content: flex-start;
  }
  .settings-custom-theme {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border: 1px solid var(--sl-border-strong);
    border-radius: 6px;
    background: var(--sl-surface);
  }
  .settings-custom-theme button {
    font-size: var(--sl-font-lg);
  }
</style>
