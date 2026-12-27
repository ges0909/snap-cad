<script lang="ts" module>
  import type { LineStyle } from '../core/storage/DocumentSchema';

  export interface EditValues {
    layerId: string;
    color: string;
    lineWidth: number;
    lineStyle: LineStyle;
    locked: boolean;
    arrowStart: boolean;
    arrowEnd: boolean;
    arrowWidth: number;
  }
</script>

<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import ColorSelect from './ColorSelect.svelte';
  import { LINE_STYLES, type LayerData } from '../core/storage/DocumentSchema';

  let {
    open,
    onclose,
    language,
    layers,
    lockable,
    arrowheads,
    onapply,
    values = $bindable(),
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    layers: LayerData[];
    lockable: boolean;
    arrowheads: boolean;
    onapply: () => void;
    values: EditValues;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<Dialog {open} {onclose} {language} title={tr('menu.editObjects')}>
  <fieldset class="edit-object-fields" disabled={lockable && values.locked}>
    <div class="shortcut-grid">
      <span>{tr('layers.title')}</span>
      <select bind:value={values.layerId} aria-label={tr('layers.title')}>
        {#each layers as layer (layer.id)}<option value={layer.id}>
            {layer.name}
          </option>{/each}
      </select>
      <span>{tr('layers.color')}</span>
      <ColorSelect
        value={values.color}
        label={tr('layers.color')}
        {language}
        onChange={(color) => (values.color = color)}
      />
      <span>{tr('layers.lineWidth')}</span>
      <input
        type="number"
        min="0.1"
        step="0.1"
        bind:value={values.lineWidth}
        aria-label={tr('layers.lineWidth')}
      />
      <span>{tr('layers.lineStyle')}</span>
      <select bind:value={values.lineStyle} aria-label={tr('layers.lineStyle')}>
        {#each LINE_STYLES as style}<option value={style}>
            {tr(`layers.styles.${style}` as TranslationKey)}
          </option>{/each}
      </select>
      {#if arrowheads}
        <span>{tr('arrowheads.start')}</span>
        <input
          type="checkbox"
          bind:checked={values.arrowStart}
          aria-label={tr('arrowheads.start')}
        />
        <span>{tr('arrowheads.end')}</span>
        <input
          type="checkbox"
          bind:checked={values.arrowEnd}
          aria-label={tr('arrowheads.end')}
        />
        <span>{tr('arrowheads.width')}</span>
        <input
          type="number"
          min="0.1"
          step="0.1"
          bind:value={values.arrowWidth}
          aria-label={tr('arrowheads.width')}
        />
      {/if}
    </div>
  </fieldset>
  {#if lockable}
    <div class="shortcut-grid">
      <span>{tr('layers.locked')}</span>
      <input
        type="checkbox"
        bind:checked={values.locked}
        aria-label={tr('layers.locked')}
      />
    </div>
  {/if}
  {#snippet actions()}
    <button onclick={onapply}>{tr('menu.apply')}</button>
  {/snippet}
</Dialog>

<style>
  .edit-object-fields {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
</style>
