<script lang="ts">
  import { LOCALES, t, type Locale, type TranslationKey } from '../core/i18n';
  import ColorSelect from './ColorSelect.svelte';
  import type { ResolvedTheme } from '../core/theme/ThemeDefinition';
  import type { FontSizeSetting } from '../adapters/UserPreferences';
  import type {
    LayerStyleData,
    LineStyle,
  } from '../core/storage/DocumentSchema';

  let {
    open,
    themes,
    activeThemeId,
    language,
    fontSize,
    defaultLayerStyle,
    onClose,
    onThemeChange,
    onLanguageChange,
    onFontSizeChange,
    onDefaultLayerStyleChange,
  }: {
    open: boolean;
    themes: readonly ResolvedTheme[];
    activeThemeId: string;
    language: Locale;
    fontSize: FontSizeSetting;
    defaultLayerStyle: LayerStyleData;
    onClose: () => void;
    onThemeChange: (id: string) => void;
    onLanguageChange: (language: Locale) => void;
    onFontSizeChange: (value: FontSizeSetting) => void;
    onDefaultLayerStyleChange: (value: LayerStyleData) => void;
  } = $props();

  // Language names stay in their own language so they are readable from any locale.
  // The record type makes a new locale fail to compile until it has a name.
  const LANGUAGE_NAMES: Record<Locale, string> = {
    en: 'English',
    de: 'Deutsch',
  };
  const LANGUAGES = LOCALES.map((code) => ({
    code,
    name: LANGUAGE_NAMES[code],
  }));

  let dialog = $state<HTMLDialogElement>();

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
  <div class="keyboard-dialog-heading">
    <h2 id="settings-title">{tr('settings.applicationTitle')}</h2>
    <button
      class="keyboard-dialog-close"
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
        {#each LANGUAGES as option (option.code)}
          <option value={option.code}>{option.name}</option>
        {/each}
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
    <h3>{tr('settings.newLayer')}</h3>
    <label class="settings-row">
      {tr('layers.color')}
      <ColorSelect
        value={defaultLayerStyle.color}
        label={tr('layers.color')}
        {language}
        onChange={(color) =>
          onDefaultLayerStyleChange({ ...defaultLayerStyle, color })}
      />
    </label>
    <label class="settings-row">
      {tr('layers.lineWidth')}
      <input
        type="number"
        min="0.1"
        step="0.1"
        value={defaultLayerStyle.lineWidth}
        aria-label={tr('layers.lineWidth')}
        onchange={(event) =>
          onDefaultLayerStyleChange({
            ...defaultLayerStyle,
            lineWidth: Math.max(0.1, Number(event.currentTarget.value) || 0.1),
          })}
      />
    </label>
    <label class="settings-row">
      {tr('layers.lineStyle')}
      <select
        value={defaultLayerStyle.lineStyle}
        aria-label={tr('layers.lineStyle')}
        onchange={(event) =>
          onDefaultLayerStyleChange({
            ...defaultLayerStyle,
            lineStyle: event.currentTarget.value as LineStyle,
          })}
      >
        {#each ['solid', 'dashed', 'center', 'hidden'] as style}<option
            value={style}
          >
            {tr(`layers.styles.${style}` as TranslationKey)}
          </option>{/each}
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
            {tr(`theme.${theme.id}` as TranslationKey)}
          </option>{/each}
      </select>
    </label>
  </section>
</dialog>
