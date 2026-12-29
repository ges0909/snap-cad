<script lang="ts">
  import Dialog from './Dialog.svelte';
  import ToolIcon from './ToolIcon.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import {
    effectiveGroupVisibility,
    layerGroupMatches,
    MAX_LAYER_GROUPS,
  } from '../core/layers/layerGroups';
  import type {
    LayerData,
    LayerGroupData,
  } from '../core/storage/DocumentSchema';

  type LayerGroupsActions = {
    select: (id: string) => void;
    create: () => void;
    remove: () => void;
    rename: () => void;
    setGroup: () => void;
    toggleVisibility: (layerId: string) => void;
    setWorkLayer: (layerId: string) => void;
    draftChange: (value: string) => void;
  };

  let {
    open,
    onclose,
    language,
    groups,
    layers,
    activeLayerId,
    selectedGroupId,
    nameDraft,
    groupActions,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    groups: readonly LayerGroupData[];
    layers: readonly LayerData[];
    activeLayerId: string;
    selectedGroupId: string | null;
    nameDraft: string;
    groupActions: LayerGroupsActions;
  } = $props();

  // Reading the language prop keeps translations reactive to locale changes,
  // same pattern as App.svelte's tr().
  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  let selectedGroup = $derived(
    groups.find((group) => group.id === selectedGroupId) ?? null,
  );
  let atCap = $derived(groups.length >= MAX_LAYER_GROUPS);
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('layerGroups.title')}
  class="layer-groups-dialog"
>
  <div class="layer-groups-columns">
    <div class="layer-groups-list">
      {#each groups as group (group.id)}
        <button
          type="button"
          class="layer-group-row"
          aria-pressed={group.id === selectedGroupId}
          onclick={() => groupActions.select(group.id)}
        >
          <span
            class="layer-group-check"
            title={tr('layerGroups.matches')}
            aria-label={tr('layerGroups.matches')}
          >
            {#if layerGroupMatches(group, layers, activeLayerId)}
              <ToolIcon name="check" />
            {/if}
          </span>
          <span class="layer-group-name">{group.name}</span>
        </button>
      {/each}
      {#if groups.length === 0}
        <p class="layer-groups-empty">{tr('layerGroups.empty')}</p>
      {/if}
    </div>
    <div class="layer-groups-layers">
      {#if selectedGroup}
        <span class="layer-groups-layers-title">{tr('layers.title')}</span>
        {#each layers as layer (layer.id)}
          <div class="layer-group-layer-row">
            <button
              type="button"
              class="layer-toggle layer-visibility"
              aria-pressed={effectiveGroupVisibility(selectedGroup, layer.id)}
              aria-label={`${tr('layers.visible')}: ${layer.name}`}
              title={tr('layers.visible')}
              onclick={() => groupActions.toggleVisibility(layer.id)}
            >
              <ToolIcon
                name={effectiveGroupVisibility(selectedGroup, layer.id)
                  ? 'visible'
                  : 'hidden'}
              />
            </button>
            <span class="layer-group-layer-name">{layer.name}</span>
            <input
              type="radio"
              name="layer-group-work-layer"
              checked={selectedGroup.workLayerId === layer.id}
              aria-label={`${tr('layerGroups.workLayer')}: ${layer.name}`}
              title={tr('layerGroups.workLayer')}
              onchange={() => groupActions.setWorkLayer(layer.id)}
            />
          </div>
        {/each}
      {/if}
    </div>
  </div>
  <div class="dialog-form-grid layer-groups-name-row">
    <span>{tr('layerGroups.name')}</span>
    <input
      type="text"
      value={nameDraft}
      aria-label={tr('layerGroups.name')}
      oninput={(event) => groupActions.draftChange(event.currentTarget.value)}
    />
  </div>
  {#snippet actions()}
    <button
      onclick={groupActions.create}
      disabled={atCap}
      title={atCap ? tr('layerGroups.maxReached') : undefined}
    >
      {tr('menu.new')}
    </button>
    <button onclick={groupActions.rename} disabled={!selectedGroup}>
      {tr('layerGroups.rename')}
    </button>
    <button onclick={groupActions.remove} disabled={!selectedGroup}>
      {tr('layerGroups.delete')}
    </button>
    <button onclick={groupActions.setGroup} disabled={!selectedGroup}>
      {tr('layerGroups.set')}
    </button>
  {/snippet}
</Dialog>
