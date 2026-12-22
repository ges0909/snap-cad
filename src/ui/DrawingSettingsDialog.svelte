<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import ColorSelect from './ColorSelect.svelte';
  import type { SnapType } from '../core/assistant/SnapTypes';
  import type {
    DrawingSettings,
    LineStyle,
    UnitSystem,
  } from '../core/storage/DocumentSchema';

  let {
    open,
    language,
    units,
    precision,
    settings,
    snapTypes,
    onClose,
    onUnitsChange,
    onPrecisionChange,
    onSettingsChange,
  }: {
    open: boolean;
    language: Locale;
    units: UnitSystem;
    precision: number;
    settings: DrawingSettings;
    snapTypes: readonly SnapType[];
    onClose: () => void;
    onUnitsChange: (value: UnitSystem) => void;
    onPrecisionChange: (value: number) => void;
    onSettingsChange: (changes: Partial<DrawingSettings>) => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();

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
  class="settings-dialog drawing-settings-dialog"
  aria-labelledby="drawing-settings-title"
  onclose={onClose}
  onclick={onBackdropClick}
>
  <div class="keyboard-dialog-heading">
    <h2 id="drawing-settings-title">{tr('drawingSettings.title')}</h2>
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
      {tr('drawingSettings.units')}
      <select
        value={units}
        aria-label={tr('drawingSettings.units')}
        onchange={(event) =>
          onUnitsChange(event.currentTarget.value as UnitSystem)}
      >
        <option value="mm">{tr('units.mm')}</option>
        <option value="cm">{tr('units.cm')}</option>
        <option value="m">{tr('units.m')}</option>
        <option value="inch">{tr('units.inch')}</option>
      </select>
    </label>
    <label class="settings-row">
      {tr('drawingSettings.precision')}
      <input
        type="number"
        min="0"
        max="12"
        step="1"
        value={precision}
        aria-label={tr('drawingSettings.precision')}
        onchange={(event) =>
          onPrecisionChange(Number(event.currentTarget.value))}
      />
    </label>
  </section>

  <section class="settings-section">
    <h3>{tr('drawingSettings.gridAndSnap')}</h3>
    <label class="settings-row">
      {tr('assistant.gridSpacing')}
      <input
        type="number"
        min="0.001"
        step="any"
        value={settings.gridSpacing}
        aria-label={tr('assistant.gridSpacing')}
        onchange={(event) =>
          onSettingsChange({
            gridSpacing: Math.max(
              0.001,
              Number(event.currentTarget.value) || 10,
            ),
          })}
      />
    </label>
    <label class="settings-row">
      {tr('drawingSettings.nudgeDistance')}
      <input
        type="number"
        min="0.001"
        step="any"
        value={settings.nudgeDistance ?? 1}
        aria-label={tr('drawingSettings.nudgeDistance')}
        onchange={(event) => {
          const value = Number(event.currentTarget.value);
          onSettingsChange({
            nudgeDistance: Number.isFinite(value) && value > 0 ? value : 1,
          });
        }}
      />
    </label>
    <label class="settings-row">
      {tr('assistant.percentPoint')}
      <input
        type="number"
        min="1"
        max="99"
        step="1"
        value={settings.percentPoint}
        aria-label={tr('assistant.percentPoint')}
        onchange={(event) =>
          onSettingsChange({
            percentPoint: Math.max(
              1,
              Math.min(99, Number(event.currentTarget.value) || 50),
            ),
          })}
      />
    </label>
    <label class="settings-row">
      {tr('shortcuts.constructionAngles')}
      <input
        type="text"
        value={settings.baseAngles}
        aria-label={tr('shortcuts.constructionAngles')}
        onchange={(event) =>
          onSettingsChange({ baseAngles: event.currentTarget.value })}
      />
    </label>
    <label class="settings-row">
      {tr('shortcuts.additionalConstructionAngles')}
      <input
        type="text"
        value={settings.additionalAngles}
        aria-label={tr('shortcuts.additionalConstructionAngles')}
        onchange={(event) =>
          onSettingsChange({
            additionalAngles: event.currentTarget.value,
          })}
      />
    </label>
    <div class="drawing-settings-snap-filter">
      <span>{tr('drawingSettings.snapFilter')}</span>
      <div class="drawing-settings-snap-options">
        {#each snapTypes as snapType}
          <label>
            <input
              type="checkbox"
              checked={settings.snapFilter[snapType] !== false}
              aria-label={tr(`snap.${snapType}` as TranslationKey)}
              onchange={(event) =>
                onSettingsChange({
                  snapFilter: {
                    ...settings.snapFilter,
                    [snapType]: event.currentTarget.checked,
                  },
                })}
            />
            {tr(`snap.${snapType}` as TranslationKey)}
          </label>
        {/each}
      </div>
    </div>
  </section>

  <section class="settings-section">
    <h3>{tr('drawingSettings.defaultLayer')}</h3>
    <label class="settings-row">
      {tr('layers.color')}
      <ColorSelect
        value={settings.defaultLayerStyle.color}
        label={tr('layers.color')}
        {language}
        onChange={(color) =>
          onSettingsChange({
            defaultLayerStyle: { ...settings.defaultLayerStyle, color },
          })}
      />
    </label>
    <label class="settings-row">
      {tr('layers.lineWidth')}
      <input
        type="number"
        min="0.1"
        step="0.1"
        value={settings.defaultLayerStyle.lineWidth}
        aria-label={tr('layers.lineWidth')}
        onchange={(event) =>
          onSettingsChange({
            defaultLayerStyle: {
              ...settings.defaultLayerStyle,
              lineWidth: Math.max(
                0.1,
                Number(event.currentTarget.value) || 0.1,
              ),
            },
          })}
      />
    </label>
    <label class="settings-row">
      {tr('layers.lineStyle')}
      <select
        value={settings.defaultLayerStyle.lineStyle}
        aria-label={tr('layers.lineStyle')}
        onchange={(event) =>
          onSettingsChange({
            defaultLayerStyle: {
              ...settings.defaultLayerStyle,
              lineStyle: event.currentTarget.value as LineStyle,
            },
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
</dialog>
