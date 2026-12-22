<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type {
    LayerData,
    Point2D,
    UnitSystem,
  } from '../core/storage/DocumentSchema';
  import type { ActiveTool } from '../core/tools/ToolTypes';
  import { commandKeys } from '../core/help/shortcuts';
  import ToolIcon from './ToolIcon.svelte';

  type StatusBarActions = {
    fieldInput: (field: string, value: string) => void;
    fieldFocus: (index: number) => void;
    activeLayerChange: (id: string) => void;
    toggleGrid: () => void;
    toggleSnap: () => void;
    toggleOrigin: () => void;
    zoomOut: () => void;
    zoomIn: () => void;
    zoomReset: () => void;
    fit: () => void;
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
    showOrigin,
    zoomPercent,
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
    showOrigin: boolean;
    zoomPercent: string;
    language: Locale;
    actions: StatusBarActions;
  } = $props();

  let activeLayerColor = $derived(
    layers.find((layer) => layer.id === activeLayerId)?.color ?? 'transparent',
  );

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
      {tr(`units.${units}`)}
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
    <div class="status-layer">
      <span class="status-layer-label" aria-hidden="true">
        {tr('layers.title')}
      </span><span
        class="status-layer-swatch"
        style={`background:${activeLayerColor}`}
        aria-hidden="true"
      ></span><select
        class="status-layer-select"
        aria-label={tr('layers.select')}
        title={tr('layers.select')}
        value={activeLayerId}
        onchange={(event) =>
          actions.activeLayerChange(event.currentTarget.value)}
      >
        {#each layers as layer (layer.id)}<option
            value={layer.id}
            disabled={layer.locked || !layer.visible}
          >
            {layer.name}
          </option>{/each}
      </select>
    </div>
    <span class="control-divider"></span><button
      class={snapEnabled ? 'status-toggle on' : 'status-toggle'}
      aria-label={tr('status.snap')}
      title={tr('status.snap')}
      aria-pressed={snapEnabled}
      onclick={actions.toggleSnap}
    >
      <ToolIcon name="snap" />
    </button><button
      class={gridEnabled ? 'status-toggle on' : 'status-toggle'}
      aria-label={tr('status.grid')}
      title={tr('status.grid')}
      aria-pressed={gridEnabled}
      onclick={actions.toggleGrid}
    >
      <ToolIcon name="grid" />
    </button><button
      class={showOrigin ? 'status-toggle on' : 'status-toggle'}
      aria-label={tr('status.origin')}
      title={tr('status.origin')}
      aria-pressed={showOrigin}
      onclick={actions.toggleOrigin}
    >
      <ToolIcon name="origin" />
    </button><span class="control-divider"></span><button
      class="status-toggle"
      aria-label={tr('canvas.zoomOut')}
      title={tr('canvas.zoomOut')}
      onclick={actions.zoomOut}
    >
      <ToolIcon name="zoomOut" />
    </button><button
      class="status-toggle zoom-readout"
      aria-label={tr('canvas.zoomReset')}
      title={tr('canvas.zoomReset')}
      onclick={actions.zoomReset}
    >
      {zoomPercent}
    </button><button
      class="status-toggle"
      aria-label={tr('canvas.zoomIn')}
      title={tr('canvas.zoomIn')}
      onclick={actions.zoomIn}
    >
      <ToolIcon name="zoomIn" />
    </button><button
      class="status-toggle"
      aria-label={tr('menu.fit')}
      title={`${tr('menu.fit')} (${commandKeys('menu.fit')})`}
      onclick={actions.fit}
    >
      <ToolIcon name="fit" />
    </button>
  </div>
</footer>
