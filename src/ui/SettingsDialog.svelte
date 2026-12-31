<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { LOCALES, t, type Locale, type TranslationKey } from '../core/i18n';
  import ColorSelect from './ColorSelect.svelte';
  import type { ResolvedTheme } from '../core/theme/ThemeDefinition';
  import type { FontSizeSetting } from '../adapters/UserPreferences';
  import {
    LINE_STYLES,
    type LayerStyleData,
    type LineStyle,
  } from '../core/storage/DocumentSchema';

  let {
    open,
    themes,
    activeThemeId,
    language,
    fontSize,
    defaultLayerStyle,
    mouseScrollInvert,
    autoSaveEnabled,
    autoSaveIntervalMinutes,
    onClose,
    onThemeChange,
    onLanguageChange,
    onFontSizeChange,
    onDefaultLayerStyleChange,
    onMouseScrollInvertChange,
    onAutoSaveEnabledChange,
    onAutoSaveIntervalChange,
  }: {
    open: boolean;
    themes: readonly ResolvedTheme[];
    activeThemeId: string;
    language: Locale;
    fontSize: FontSizeSetting;
    defaultLayerStyle: LayerStyleData;
    mouseScrollInvert: boolean;
    autoSaveEnabled: boolean;
    autoSaveIntervalMinutes: number;
    onClose: () => void;
    onThemeChange: (id: string) => void;
    onLanguageChange: (language: Locale) => void;
    onFontSizeChange: (value: FontSizeSetting) => void;
    onDefaultLayerStyleChange: (value: LayerStyleData) => void;
    onMouseScrollInvertChange: (value: boolean) => void;
    onAutoSaveEnabledChange: (value: boolean) => void;
    onAutoSaveIntervalChange: (value: number) => void;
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
  const LIGHT_THEME_IDS = new Set(['atomicLight', 'light']);

  // Reading the language prop keeps translations reactive to locale changes,
  // same pattern as App.svelte's tr().
  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function compareThemes(
    a: ResolvedTheme,
    b: ResolvedTheme,
    firstId: string,
  ): number {
    const aPriority = a.id === firstId ? 0 : 1;
    const bPriority = b.id === firstId ? 0 : 1;
    return (
      aPriority - bPriority ||
      tr(`theme.${a.id}` as TranslationKey).localeCompare(
        tr(`theme.${b.id}` as TranslationKey),
        language,
      )
    );
  }

  let lightThemes = $derived.by(() =>
    themes
      .filter((theme) => LIGHT_THEME_IDS.has(theme.id))
      .sort((a, b) => compareThemes(a, b, 'light')),
  );
  let darkThemes = $derived.by(() =>
    themes
      .filter((theme) => !LIGHT_THEME_IDS.has(theme.id))
      .sort((a, b) => compareThemes(a, b, 'dark')),
  );
</script>

<Dialog
  {open}
  onclose={onClose}
  {language}
  title={tr('settings.applicationTitle')}
  class="settings-dialog"
  closeOnBackdrop
>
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
    <label class="settings-row">
      {tr('settings.mouseScrollInvert')}
      <input
        type="checkbox"
        checked={mouseScrollInvert}
        aria-label={tr('settings.mouseScrollInvert')}
        onchange={(event) =>
          onMouseScrollInvertChange(event.currentTarget.checked)}
      />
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
        {#each LINE_STYLES as style (style)}<option value={style}>
            {tr(`layers.styles.${style}` as TranslationKey)}
          </option>{/each}
      </select>
    </label>
  </section>

  <section class="settings-section">
    <h3>{tr('settings.autoSave')}</h3>
    <label class="settings-row">
      {tr('settings.autoSaveEnabled')}
      <input
        type="checkbox"
        checked={autoSaveEnabled}
        aria-label={tr('settings.autoSaveEnabled')}
        onchange={(event) =>
          onAutoSaveEnabledChange(event.currentTarget.checked)}
      />
    </label>
    <label class="settings-row">
      {tr('settings.autoSaveInterval')}
      <input
        type="number"
        min="1"
        max="60"
        step="1"
        value={autoSaveIntervalMinutes}
        disabled={!autoSaveEnabled}
        aria-label={tr('settings.autoSaveInterval')}
        onchange={(event) =>
          onAutoSaveIntervalChange(Number(event.currentTarget.value))}
      />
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
        <optgroup label={tr('theme.lightGroup')}>
          {#each lightThemes as theme (theme.id)}<option value={theme.id}>
              {tr(`theme.${theme.id}` as TranslationKey)}
            </option>{/each}
        </optgroup>
        <optgroup label={tr('theme.darkGroup')}>
          {#each darkThemes as theme (theme.id)}<option value={theme.id}>
              {tr(`theme.${theme.id}` as TranslationKey)}
            </option>{/each}
        </optgroup>
      </select>
    </label>
  </section>
</Dialog>
