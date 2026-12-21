<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { LayerData } from '../core/storage/DocumentSchema';

  let {
    open,
    onclose,
    language,
    layers,
    colors,
    maskTypes = $bindable(),
    maskLayers = $bindable(),
    maskColors = $bindable(),
    onapply,
    onclear,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    layers: LayerData[];
    colors: string[];
    maskTypes: Record<string, boolean>;
    maskLayers: Record<string, boolean>;
    maskColors: Record<string, boolean>;
    onapply: () => void;
    onclear: () => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();

  // Reading the language prop keeps translations reactive to locale changes,
  // same pattern as App.svelte's tr().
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
  aria-labelledby="selection-mask-title"
  {onclose}
>
  <div class="keyboard-dialog-heading">
    <h2 id="selection-mask-title">{tr('shortcuts.selectionMask')}</h2>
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
    <span>{tr('shortcuts.maskTypes')}</span>
    <div style="display:flex;flex-wrap:wrap;gap:8px;">
      {#each ['line', 'polyline', 'rectangle', 'circle', 'arc'] as type}
        <label style="display:flex;align-items:center;gap:4px;">
          <input
            type="checkbox"
            checked={maskTypes[type] !== false}
            aria-label={tr(`tools.${type}` as TranslationKey)}
            onchange={(event) =>
              (maskTypes = {
                ...maskTypes,
                [type]: event.currentTarget.checked,
              })}
          />
          {tr(`tools.${type}` as TranslationKey)}
        </label>
      {/each}
    </div>
    <span>{tr('shortcuts.maskLayers')}</span>
    <div style="display:flex;flex-wrap:wrap;gap:8px;">
      {#each layers as layer (layer.id)}
        <label style="display:flex;align-items:center;gap:4px;">
          <input
            type="checkbox"
            checked={maskLayers[layer.id] !== false}
            aria-label={layer.name}
            onchange={(event) =>
              (maskLayers = {
                ...maskLayers,
                [layer.id]: event.currentTarget.checked,
              })}
          />
          {layer.name}
        </label>
      {/each}
    </div>
    <span>{tr('shortcuts.maskColors')}</span>
    <div style="display:flex;flex-wrap:wrap;gap:8px;">
      {#each colors as color (color)}
        <label style="display:flex;align-items:center;gap:4px;">
          <input
            type="checkbox"
            checked={maskColors[color] !== false}
            aria-label={color}
            onchange={(event) =>
              (maskColors = {
                ...maskColors,
                [color]: event.currentTarget.checked,
              })}
          />
          <span
            style={`display:inline-block;width:12px;height:12px;border-radius:2px;background:${color};border:1px solid #555;`}
          ></span>
          {color}
        </label>
      {/each}
    </div>
  </div>
  <div class="edit-objects-actions">
    <button onclick={onapply}>{tr('menu.apply')}</button>
    <button onclick={onclear}>{tr('shortcuts.clearMask')}</button>
    <button onclick={() => dialog?.close()}>
      {tr('shortcuts.close')}
    </button>
  </div>
</dialog>
