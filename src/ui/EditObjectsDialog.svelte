<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import ColorSelect from './ColorSelect.svelte';
  import type { LayerData, LineStyle } from '../core/storage/DocumentSchema';

  let {
    open,
    onclose,
    language,
    layers,
    editLayerId = $bindable(),
    editColor = $bindable(),
    editLineWidth = $bindable(),
    editLineStyle = $bindable(),
    onapply,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    layers: LayerData[];
    editLayerId: string;
    editColor: string;
    editLineWidth: number;
    editLineStyle: LineStyle;
    onapply: () => void;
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
    <select bind:value={editLayerId} aria-label={tr('layers.title')}>
      {#each layers as layer (layer.id)}<option value={layer.id}>
          {layer.name}
        </option>{/each}
    </select>
    <span>{tr('layers.color')}</span>
    <ColorSelect
      value={editColor}
      label={tr('layers.color')}
      {language}
      onChange={(color) => (editColor = color)}
    />
    <span>{tr('layers.lineWidth')}</span>
    <input
      type="number"
      min="0.1"
      step="0.1"
      bind:value={editLineWidth}
      aria-label={tr('layers.lineWidth')}
    />
    <span>{tr('layers.lineStyle')}</span>
    <select bind:value={editLineStyle} aria-label={tr('layers.lineStyle')}>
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
