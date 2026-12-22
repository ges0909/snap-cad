<script lang="ts" module>
  import type { LineStyle } from '../core/storage/DocumentSchema';

  export interface EditValues {
    layerId: string;
    color: string;
    lineWidth: number;
    lineStyle: LineStyle;
  }
</script>

<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import ColorSelect from './ColorSelect.svelte';
  import type { LayerData } from '../core/storage/DocumentSchema';

  let {
    open,
    onclose,
    language,
    layers,
    onapply,
    values = $bindable(),
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    layers: LayerData[];
    onapply: () => void;
    values: EditValues;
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
</script>

<dialog
  bind:this={dialog}
  class="keyboard-dialog"
  aria-labelledby="edit-objects-title"
  {onclose}
>
  <div class="keyboard-dialog-heading">
    <h2 id="edit-objects-title">{tr('menu.editObjects')}</h2>
    <button
      class="keyboard-dialog-close"
      aria-label={tr('shortcuts.close')}
      title={tr('shortcuts.close')}
      onclick={() => dialog?.close()}
    >
      ×
    </button>
  </div>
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
      {#each ['solid', 'dashed', 'center', 'hidden'] as style}<option
          value={style}
        >
          {tr(`layers.styles.${style}` as TranslationKey)}
        </option>{/each}
    </select>
  </div>
  <div class="edit-objects-actions">
    <button onclick={onapply}>{tr('menu.apply')}</button>
    <button onclick={() => dialog?.close()}>
      {tr('shortcuts.close')}
    </button>
  </div>
</dialog>
