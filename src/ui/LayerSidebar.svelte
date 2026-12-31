<script lang="ts">
  import { tick } from 'svelte';
  import { CONSTRUCTION_LAYER_ID } from '../core/assistant/PermanentConstruction';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import { GEOMETRY_LAYER_ID } from '../core/layers/LayerManager';
  import {
    LINE_STYLES,
    type LayerData,
    type LineStyle,
  } from '../core/storage/DocumentSchema';
  import ColorSelect from './ColorSelect.svelte';
  import ToolIcon from './ToolIcon.svelte';

  type LayerSidebarActions = {
    add: () => void;
    openGroups: () => void;
    beginRename: (event: MouseEvent, layer: LayerData) => void;
    finishRename: (layer: LayerData, commit: boolean) => void;
    draftChange: (value: string) => void;
    setActive: (id: string) => void;
    toggleOpen: () => void;
    resizeSidebar: (width: number) => void;
    move: (id: string, offset: number) => void;
    update: (id: string, changes: Partial<LayerData>) => void;
    delete: (id: string) => void;
    moveSelection: (layerId: string) => void;
  };

  let {
    open,
    layers,
    objectCounts,
    activeLayerId,
    editingLayerId,
    layerNameDraft,
    selectedEntityCount,
    selectedDimensionCount,
    selectedHatchCount,
    selectedTextCount,
    selectionLayerLabel,
    language,
    actions,
  }: {
    open: boolean;
    layers: readonly LayerData[];
    objectCounts: Readonly<Record<string, number>>;
    activeLayerId: string;
    editingLayerId: string | null;
    layerNameDraft: string;
    selectedEntityCount: number;
    selectedDimensionCount: number;
    selectedHatchCount: number;
    selectedTextCount: number;
    selectionLayerLabel: string;
    language: Locale;
    actions: LayerSidebarActions;
  } = $props();

  let layerNameInput = $state<HTMLInputElement>();
  let panelEl = $state<HTMLElement>();
  let dragId = $state<string | null>(null);
  let dropIndex = $state<number | null>(null);
  let dragFrom = $derived(layers.findIndex((layer) => layer.id === dragId));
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

  /** Moves a layer and restores keyboard focus, which keyed DOM moves would drop. */
  function moveLayer(id: string, offset: number, focusSelector: string) {
    actions.move(id, offset);
    void tick().then(() => {
      const row = [
        ...(panelEl?.querySelectorAll<HTMLElement>('.layer-row') ?? []),
      ].find((element) => element.dataset.layerId === id);
      const target = row?.querySelector<HTMLElement>(focusSelector);
      // Edge moves disable the reorder button; fall back to the name.
      (target && !(target as HTMLButtonElement).disabled
        ? target
        : row?.querySelector<HTMLElement>('.layer-name')
      )?.focus();
    });
  }
  function endDrag() {
    dragId = null;
    dropIndex = null;
  }
  function dropOn(index: number) {
    if (dragId !== null && dragFrom >= 0 && index !== dragFrom)
      actions.move(dragId, index - dragFrom);
    endDrag();
  }

  let handleDrag = $state<{
    x: number;
    width: number;
    moved: boolean;
  } | null>(null);
  function onHandlePointerDown(event: PointerEvent) {
    if (!open || !panelEl) return;
    const rect = panelEl.getBoundingClientRect();
    handleDrag = { x: event.clientX, width: rect.width, moved: false };
    if (event.currentTarget instanceof HTMLButtonElement)
      event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onHandlePointerMove(event: PointerEvent) {
    if (!handleDrag) return;
    const delta = handleDrag.x - event.clientX;
    if (Math.abs(delta) > 3) handleDrag.moved = true;
    if (!handleDrag.moved) return;
    const width = Math.min(480, Math.max(240, handleDrag.width + delta));
    actions.resizeSidebar(width);
  }
  function onHandlePointerUp() {
    if (!handleDrag) {
      if (!open) actions.toggleOpen();
      return;
    }
    const moved = handleDrag.moved;
    handleDrag = null;
    if (!moved) actions.toggleOpen();
  }
  function onHandleKeydown(event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    actions.toggleOpen();
  }
</script>

<button
  type="button"
  class="layer-sidebar-handle"
  aria-label={tr('layers.toggleSidebar')}
  aria-expanded={open}
  title={tr('layers.toggleSidebar')}
  onpointerdown={onHandlePointerDown}
  onpointermove={onHandlePointerMove}
  onpointerup={onHandlePointerUp}
  onpointercancel={() => (handleDrag = null)}
  onkeydown={onHandleKeydown}
></button>
{#if open}
  <aside
    bind:this={panelEl}
    id="layer-sidebar"
    class="layer-panel layer-sidebar"
    aria-label={tr('layers.title')}
  >
    <div class="layer-panel-heading">
      <span>{tr('layers.title')}</span>
      <div class="layer-heading-actions">
        <button
          class="layer-groups-button"
          aria-label={tr('layerGroups.title')}
          title={tr('layerGroups.title')}
          onclick={actions.openGroups}
        >
          <ToolIcon name="layerGroups" />
        </button>
        <button
          aria-label={tr('layers.add')}
          title={tr('layers.add')}
          onclick={actions.add}
        >
          +
        </button>
      </div>
    </div>
    <div
      class="layer-list"
      role="list"
      ondragleave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          dropIndex = null;
      }}
    >
      {#each layers as layer, index (layer.id)}
        <div
          class={{
            'layer-row': true,
            'active-layer': layer.id === activeLayerId,
            'layer-hidden': !layer.visible,
            'layer-construction': layer.id === CONSTRUCTION_LAYER_ID,
            dragging: layer.id === dragId,
            'drop-before': dropIndex === index && dragFrom > index,
            'drop-after': dropIndex === index && dragFrom < index,
          }}
          role="listitem"
          data-layer-id={layer.id}
          draggable={editingLayerId !== layer.id}
          ondragstart={(event) => {
            dragId = layer.id;
            if (event.dataTransfer) {
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', layer.id);
            }
          }}
          ondragover={(event) => {
            if (dragId === null) return;
            event.preventDefault();
            dropIndex = index;
          }}
          ondrop={(event) => {
            event.preventDefault();
            dropOn(index);
          }}
          ondragend={endDrag}
        >
          <span class="layer-grip" aria-hidden="true">
            <ToolIcon name="grip" />
          </span>
          <div class="layer-select">
            <ColorSelect
              variant="dot"
              value={layer.color}
              label={`${tr('layers.color')}: ${layer.name}`}
              {language}
              onOpen={() => actions.setActive(layer.id)}
              onChange={(color) => actions.update(layer.id, { color })}
            />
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
                onclick={() => actions.setActive(layer.id)}
                ondblclick={(event) => actions.beginRename(event, layer)}
                onkeydown={(event) => {
                  if (
                    !event.altKey ||
                    (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')
                  )
                    return;
                  // Keep App's window keydown (selection nudge) from also firing.
                  event.preventDefault();
                  event.stopPropagation();
                  moveLayer(
                    layer.id,
                    event.key === 'ArrowUp' ? -1 : 1,
                    '.layer-name',
                  );
                }}
              >
                {layer.name}
              </button>
              <span class="layer-count" title={tr('layers.objects')}>
                {objectCounts[layer.id] ?? 0}
              </span>
            {/if}
          </div>
          <button
            class="layer-move layer-move-up layer-hover-action"
            aria-label={`${tr('layers.moveUp')}: ${layer.name}`}
            title={tr('layers.moveUp')}
            disabled={index === 0}
            onclick={() => moveLayer(layer.id, -1, '.layer-move-up')}
          >
            <ToolIcon name="chevronUp" />
          </button>
          <button
            class="layer-move layer-move-down layer-hover-action"
            aria-label={`${tr('layers.moveDown')}: ${layer.name}`}
            title={tr('layers.moveDown')}
            disabled={index === layers.length - 1}
            onclick={() => moveLayer(layer.id, 1, '.layer-move-down')}
          >
            <ToolIcon name="chevronDown" />
          </button>
          <button
            class="layer-toggle layer-visibility"
            aria-pressed={layer.visible}
            aria-label={`${tr('layers.visible')}: ${layer.name}`}
            title={tr('layers.visible')}
            onclick={() =>
              actions.update(layer.id, { visible: !layer.visible })}
          >
            <ToolIcon name={layer.visible ? 'visible' : 'hidden'} />
          </button>
          <button
            class="layer-toggle layer-lock"
            aria-pressed={layer.locked}
            aria-label={`${tr('layers.locked')}: ${layer.name}`}
            title={tr('layers.locked')}
            onclick={() => actions.update(layer.id, { locked: !layer.locked })}
          >
            <ToolIcon name={layer.locked ? 'locked' : 'unlocked'} />
          </button>
          <button
            class="layer-remove layer-hover-action"
            aria-label={`${tr('layers.delete')}: ${layer.name}`}
            title={tr('layers.delete')}
            disabled={layers.length <= 1 || layer.id === GEOMETRY_LAYER_ID}
            onclick={() => actions.delete(layer.id)}
          >
            <ToolIcon name="deleteLayer" />
          </button>
        </div>
      {/each}
    </div>
    <div class="layer-footer">
      <div class="layer-properties">
        <label class="layer-color">
          {tr('layers.color')}<ColorSelect
            value={activeLayer.color}
            label={`${tr('layers.color')}: ${activeLayer.name}`}
            {language}
            onChange={(color) => actions.update(activeLayer.id, { color })}
          />
        </label>
        <label>
          {tr('layers.lineWidth')}<input
            type="number"
            min="0.1"
            step="0.1"
            value={activeLayer.lineWidth}
            onchange={(event) =>
              actions.update(activeLayer.id, {
                lineWidth: Math.max(
                  0.1,
                  Number(event.currentTarget.value) || 0.1,
                ),
              })}
          />
        </label>
        <label>
          {tr('layers.lineStyle')}<select
            aria-label={`${tr('layers.lineStyle')}: ${activeLayer.name}`}
            value={activeLayer.lineStyle}
            onchange={(event) =>
              actions.update(activeLayer.id, {
                lineStyle: event.currentTarget.value as LineStyle,
              })}
          >
            {#each LINE_STYLES as style (style)}<option value={style}>
                {tr(`layers.styles.${style}` as TranslationKey)}
              </option>{/each}
          </select>
        </label>
      </div>
      {#if selectedEntityCount > 0 || selectedDimensionCount > 0 || selectedHatchCount > 0 || selectedTextCount > 0}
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
    </div>
  </aside>
{/if}
