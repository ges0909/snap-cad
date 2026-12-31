<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import ColorSelect from './ColorSelect.svelte';
  import { SNAP_RADIUS_PX, type SnapType } from '../core/assistant/SnapTypes';
  import {
    LINE_STYLES,
    type DrawingSettings,
    type LineStyle,
    type UnitSystem,
  } from '../core/storage/DocumentSchema';

  let {
    open,
    language,
    units,
    precision,
    settings,
    themeGridColor,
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
    themeGridColor: string;
    snapTypes: readonly SnapType[];
    onClose: () => void;
    onUnitsChange: (value: UnitSystem) => void;
    onPrecisionChange: (value: number) => void;
    onSettingsChange: (changes: Partial<DrawingSettings>) => void;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<Dialog
  {open}
  onclose={onClose}
  {language}
  title={tr('drawingSettings.title')}
  class="settings-dialog drawing-settings-dialog"
  closeOnBackdrop
>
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
    <label class="settings-row">
      {tr('drawingSettings.leadingZeros')}
      <input
        type="checkbox"
        checked={settings.dimensionLeadingZeros ?? true}
        aria-label={tr('drawingSettings.leadingZeros')}
        onchange={(event) =>
          onSettingsChange({
            dimensionLeadingZeros: event.currentTarget.checked,
          })}
      />
    </label>
    <label class="settings-row">
      {tr('drawingSettings.trailingZeros')}
      <input
        type="checkbox"
        checked={settings.dimensionTrailingZeros ?? true}
        aria-label={tr('drawingSettings.trailingZeros')}
        onchange={(event) =>
          onSettingsChange({
            dimensionTrailingZeros: event.currentTarget.checked,
          })}
      />
    </label>
    <label class="settings-row">
      {tr('drawingSettings.fractionFormat')}
      <select
        value={settings.dimensionFractionDenominator?.toString() ?? ''}
        aria-label={tr('drawingSettings.fractionFormat')}
        onchange={(event) =>
          onSettingsChange({
            dimensionFractionDenominator:
              event.currentTarget.value === ''
                ? undefined
                : Number(event.currentTarget.value),
          })}
      >
        <option value="">{tr('drawingSettings.decimalFormat')}</option>
        <option value="2">1/2</option>
        <option value="4">1/4</option>
        <option value="8">1/8</option>
        <option value="16">1/16</option>
        <option value="32">1/32</option>
        <option value="64">1/64</option>
      </select>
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
      {tr('assistant.gridSubdivisions')}
      <input
        type="number"
        min="1"
        step="1"
        value={settings.gridSubdivisions ?? 1}
        aria-label={tr('assistant.gridSubdivisions')}
        onchange={(event) => {
          const value = event.currentTarget.valueAsNumber;
          onSettingsChange({
            gridSubdivisions: Number.isFinite(value)
              ? Math.max(1, Math.round(value))
              : 1,
          });
        }}
      />
    </label>
    <div class="settings-row">
      <span>{tr('assistant.gridColor')}</span>
      <ColorSelect
        value={settings.gridColor ?? themeGridColor}
        label={tr('assistant.gridColor')}
        {language}
        onChange={(color) => onSettingsChange({ gridColor: color })}
      />
      {#if settings.gridColor !== undefined}
        <button
          type="button"
          class="grid-color-reset"
          onclick={() => onSettingsChange({ gridColor: undefined })}
        >
          {tr('assistant.gridColorTheme')}
        </button>
      {/if}
    </div>
    <label class="settings-row">
      {tr('drawingSettings.hitRadius')}
      <input
        type="number"
        min="0"
        max="100"
        step="1"
        value={settings.hitRadiusPx ?? SNAP_RADIUS_PX}
        aria-label={tr('drawingSettings.hitRadius')}
        aria-describedby="hit-radius-help"
        onchange={(event) => {
          const value = event.currentTarget.valueAsNumber;
          onSettingsChange({
            hitRadiusPx: Number.isFinite(value)
              ? Math.max(0, Math.min(100, Math.round(value)))
              : SNAP_RADIUS_PX,
          });
        }}
      />
      <small id="hit-radius-help" class="settings-help">
        {tr('drawingSettings.hitRadiusHelp')}
      </small>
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
        {#each snapTypes as snapType (snapType)}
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
        {#each LINE_STYLES as style (style)}<option value={style}>
            {tr(`layers.styles.${style}` as TranslationKey)}
          </option>{/each}
      </select>
    </label>
  </section>
</Dialog>
