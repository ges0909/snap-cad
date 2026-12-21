<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import { GEOMETRY_LAYER_ID } from '../core/layers/LayerManager';
  import type { LayerData, LineStyle } from '../core/storage/DocumentSchema';
  import ToolIcon from './ToolIcon.svelte';

  type LayerSidebarActions = {
    toggleOpen: () => void;
    add: () => void;
    beginRename: (event: MouseEvent, layer: LayerData) => void;
    finishRename: (layer: LayerData, commit: boolean) => void;
    draftChange: (value: string) => void;
    setActive: (id: string) => void;
    move: (id: string, offset: -1 | 1) => void;
    update: (id: string, changes: Partial<LayerData>) => void;
    delete: (id: string) => void;
    moveSelection: (layerId: string) => void;
  };

  let {
    open,
    layers,
    activeLayerId,
    editingLayerId,
    layerNameDraft,
    selectedEntityCount,
    selectedDimensionCount,
    selectionLayerLabel,
    language,
    actions,
  }: {
    open: boolean;
    layers: readonly LayerData[];
    activeLayerId: string;
    editingLayerId: string | null;
    layerNameDraft: string;
    selectedEntityCount: number;
    selectedDimensionCount: number;
    selectionLayerLabel: string;
    language: Locale;
    actions: LayerSidebarActions;
  } = $props();

  let layerNameInput = $state<HTMLInputElement>();
  let activeLayer = $derived(
    layers.find((layer) => layer.id === activeLayerId) ?? layers[0]!,
  );

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  $effect(() => {
    if (editingLayerId && layerNameInput) {
      layerNameInput.focus();
      layerNameInput.select();
    }
  });
</script>

<button
  class="layer-sidebar-handle"
  aria-label={tr('layers.title')}
  title={tr('layers.title')}
  aria-expanded={open}
  aria-controls="layer-sidebar"
  onclick={actions.toggleOpen}
>
  <ToolIcon name="layers" />
</button>
{#if open}
  <aside
    id="layer-sidebar"
    class="layer-panel layer-sidebar"
    aria-label={tr('layers.title')}
  >
    <div class="layer-panel-heading">
      <span>{tr('layers.title')}</span>
      <button
        aria-label={tr('layers.add')}
        title={tr('layers.add')}
        onclick={actions.add}
      >
        +
      </button>
    </div>
    {#each layers as layer, index (layer.id)}
      <div
        class={{
          'layer-row': true,
          'active-layer': layer.id === activeLayerId,
        }}
      >
        <div
          class="layer-select"
          onclick={() => {
            if (editingLayerId !== layer.id) actions.setActive(layer.id);
          }}
        >
          <span class="layer-swatch" style={`background:${layer.color}`}></span>
          {#if editingLayerId === layer.id}
            <input
              class="layer-name-input"
              bind:this={layerNameInput}
              value={layerNameDraft}
              aria-label={`${tr('layers.rename')}: ${layer.name}`}
              oninput={(event) =>
                actions.draftChange(event.currentTarget.value)}
              onkeydown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.stopPropagation();
                  actions.finishRename(layer, true);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  actions.finishRename(layer, false);
                }
              }}
              onblur={() => actions.finishRename(layer, true)}
            />
          {:else}
            <button
              class="layer-name"
              aria-pressed={layer.id === activeLayerId}
              title={tr('layers.renameHint')}
              ondblclick={(event) => actions.beginRename(event, layer)}
            >
              {layer.name}
            </button>
          {/if}
        </div>
        <button
          class="layer-move"
          aria-label={`${tr('layers.moveUp')}: ${layer.name}`}
          title={tr('layers.moveUp')}
          disabled={index === 0}
          onclick={() => actions.move(layer.id, -1)}
        >
          <ToolIcon name="chevronUp" />
        </button>
        <button
          class="layer-move"
          aria-label={`${tr('layers.moveDown')}: ${layer.name}`}
          title={tr('layers.moveDown')}
          disabled={index === layers.length - 1}
          onclick={() => actions.move(layer.id, 1)}
        >
          <ToolIcon name="chevronDown" />
        </button>
        <button
          class="layer-toggle"
          aria-pressed={layer.visible}
          aria-label={`${tr('layers.visible')}: ${layer.name}`}
          title={tr('layers.visible')}
          onclick={() => actions.update(layer.id, { visible: !layer.visible })}
        >
          <ToolIcon name="visible" />
        </button>
        <button
          class="layer-toggle"
          aria-pressed={layer.locked}
          aria-label={`${tr('layers.locked')}: ${layer.name}`}
          title={tr('layers.locked')}
          onclick={() => actions.update(layer.id, { locked: !layer.locked })}
        >
          <ToolIcon name="locked" />
        </button>
        <button
          class="layer-remove"
          aria-label={`${tr('layers.delete')}: ${layer.name}`}
          title={tr('layers.delete')}
          disabled={layers.length <= 1 || layer.id === GEOMETRY_LAYER_ID}
          onclick={() => actions.delete(layer.id)}
        >
          <ToolIcon name="deleteLayer" />
        </button>
        {#if layer.id === activeLayer.id}
          <div class="layer-properties">
            <label class="layer-color">
              {tr('layers.color')}<input
                aria-label={`${tr('layers.color')}: ${layer.name}`}
                title={tr('layers.color')}
                type="color"
                value={layer.color}
                onchange={(event) =>
                  actions.update(layer.id, {
                    color: event.currentTarget.value,
                  })}
              />
            </label>
            <label>
              {tr('layers.lineWidth')}<input
                type="number"
                min="0.1"
                step="0.1"
                value={layer.lineWidth}
                onchange={(event) =>
                  actions.update(layer.id, {
                    lineWidth: Math.max(
                      0.1,
                      Number(event.currentTarget.value) || 0.1,
                    ),
                  })}
              />
            </label>
            <label>
              {tr('layers.lineStyle')}<select
                aria-label={`${tr('layers.lineStyle')}: ${layer.name}`}
                value={layer.lineStyle}
                onchange={(event) =>
                  actions.update(layer.id, {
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
          </div>
        {/if}
      </div>
    {/each}
    {#if selectedEntityCount > 0 || selectedDimensionCount > 0}
      <div class="layer-move-selection">
        <span>{selectionLayerLabel}</span>
        <select
          aria-label={tr('layers.moveTo')}
          value=""
          onchange={(event) => {
            actions.moveSelection(event.currentTarget.value);
            event.currentTarget.value = '';
          }}
        >
          <option value="">{tr('layers.moveTo')}</option>
          {#each layers as layer (layer.id)}<option value={layer.id}>
              {layer.name}
            </option>{/each}
        </select>
      </div>
    {/if}
  </aside>
{/if}
