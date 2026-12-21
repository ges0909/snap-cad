<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { SnapFilter, SnapType } from '../core/assistant/SnapTypes';
  import type {
    LayerData,
    Point2D,
    UnitSystem,
  } from '../core/storage/DocumentSchema';
  import type { ActiveTool } from './AppTypes';
  import ToolIcon from './ToolIcon.svelte';

  type StatusBarActions = {
    fieldInput: (field: string, value: string) => void;
    fieldFocus: (index: number) => void;
    activeLayerChange: (id: string) => void;
    toggleGrid: () => void;
    toggleSnap: () => void;
    toggleSnapModes: () => void;
    gridSpacingChange: (value: number) => void;
    percentPointChange: (value: number) => void;
    baseAnglesChange: (value: string) => void;
    additionalAnglesChange: (value: string) => void;
    snapFilterChange: (filter: SnapFilter) => void;
  };

  let {
    cursorPosition,
    precision,
    units,
    statusMessage,
    items,
    activeTool,
    layers,
    activeLayerId,
    gridEnabled,
    snapEnabled,
    snapModesOpen,
    zoomPercent,
    gridSpacing,
    percentPoint,
    baseAngles,
    additionalAngles,
    snapTypes,
    snapFilter,
    language,
    actions,
  }: {
    cursorPosition: Point2D;
    precision: number;
    units: UnitSystem;
    statusMessage: string;
    items: readonly { field: string; value: string }[];
    activeTool: ActiveTool;
    layers: readonly LayerData[];
    activeLayerId: string;
    gridEnabled: boolean;
    snapEnabled: boolean;
    snapModesOpen: boolean;
    zoomPercent: string;
    gridSpacing: number;
    percentPoint: number;
    baseAngles: string;
    additionalAngles: string;
    snapTypes: readonly SnapType[];
    snapFilter: SnapFilter;
    language: Locale;
    actions: StatusBarActions;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<footer class="statusbar">
  <div class="status-left">
    <span class="coordinate">
      X&nbsp; {cursorPosition.x.toFixed(precision)}
    </span><span class="coordinate">
      Y&nbsp; {cursorPosition.y.toFixed(precision)}
    </span><span class="units">
      {units.toUpperCase()}
    </span>{#if statusMessage}<span class="status-message">
        {statusMessage}
      </span>{/if}
  </div>
  {#if items.length > 0}
    <div
      class="status-inputs"
      role="group"
      aria-label={tr(`tools.${activeTool}` as 'tools.line')}
    >
      {#each items as item, index}
        <label class="hud-field">
          <span>{tr(`hud.${item.field}` as 'hud.length')}</span><input
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="—"
            value={item.value}
            oninput={(event) =>
              actions.fieldInput(item.field, event.currentTarget.value)}
            aria-label={tr(`hud.${item.field}` as 'hud.length')}
            onfocus={() => actions.fieldFocus(index)}
          />
        </label>
      {/each}
      <span class="hud-shortcut">{tr('hud.legend')}</span>
    </div>
  {/if}
  <div class="status-right">
    <select
      class="status-layer-select"
      aria-label={tr('layers.title')}
      value={activeLayerId}
      onchange={(event) => actions.activeLayerChange(event.currentTarget.value)}
    >
      {#each layers as layer (layer.id)}<option
          value={layer.id}
          disabled={layer.locked || !layer.visible}
        >
          {layer.name}
        </option>{/each}
    </select><button
      class={gridEnabled ? 'status-toggle on' : 'status-toggle'}
      aria-label={tr('status.grid')}
      title={tr('status.grid')}
      aria-pressed={gridEnabled}
      onclick={actions.toggleGrid}
    >
      {tr('status.grid')}
    </button><button
      class={snapEnabled ? 'status-toggle on' : 'status-toggle'}
      aria-label={tr('status.snap')}
      title={tr('status.snap')}
      aria-pressed={snapEnabled}
      onclick={actions.toggleSnap}
    >
      {tr('status.snap')}
    </button><button
      class={snapModesOpen
        ? 'status-toggle snap-settings-trigger on'
        : 'status-toggle snap-settings-trigger'}
      aria-label={tr('status.snapSettings')}
      title={tr('status.snapSettings')}
      aria-expanded={snapModesOpen}
      onclick={actions.toggleSnapModes}
    >
      <ToolIcon name="snap" /><span>⌄</span>
    </button><span class="zoom-readout">{zoomPercent}</span>
  </div>
  {#if snapModesOpen}
    <div
      class="snap-settings"
      role="group"
      aria-label={tr('status.snapSettings')}
    >
      <strong>{tr('status.snapSettings')}</strong>
      <label class="snap-setting-number">
        {tr('assistant.gridSpacing')}<input
          type="number"
          min="0.001"
          step="1"
          value={gridSpacing}
          onchange={(event) =>
            actions.gridSpacingChange(
              Math.max(0.001, Number(event.currentTarget.value) || 10),
            )}
        />
      </label>
      <label class="snap-setting-number">
        {tr('assistant.percentPoint')}<input
          type="number"
          min="1"
          max="99"
          step="1"
          value={percentPoint}
          onchange={(event) =>
            actions.percentPointChange(
              Math.max(
                1,
                Math.min(99, Number(event.currentTarget.value) || 50),
              ),
            )}
        />
      </label>
      <label class="snap-setting-number">
        {tr('shortcuts.constructionAngles')}<input
          type="text"
          value={baseAngles}
          oninput={(event) =>
            actions.baseAnglesChange(event.currentTarget.value)}
        />
      </label>
      <label class="snap-setting-number">
        {tr('shortcuts.additionalConstructionAngles')}<input
          type="text"
          value={additionalAngles}
          oninput={(event) =>
            actions.additionalAnglesChange(event.currentTarget.value)}
        />
      </label>
      <div class="snap-filter-list">
        {#each snapTypes as snapType}
          <label>
            <input
              type="checkbox"
              checked={snapFilter[snapType]}
              aria-label={tr(`snap.${snapType}` as TranslationKey)}
              onchange={(event) =>
                actions.snapFilterChange({
                  ...snapFilter,
                  [snapType]: event.currentTarget.checked,
                })}
            />{tr(`snap.${snapType}` as TranslationKey)}
          </label>
        {/each}
      </div>
    </div>
  {/if}
</footer>
