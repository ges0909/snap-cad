<script lang="ts">
  import Dialog from './Dialog.svelte';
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

  // Reading the language prop keeps translations reactive to locale changes,
  // same pattern as App.svelte's tr().
  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('shortcuts.selectionMask')}
  onenter={onapply}
  footerCloseLabel={tr('shortcuts.cancel')}
>
  <div class="dialog-form-grid">
    <span>{tr('shortcuts.maskTypes')}</span>
    <div class="dialog-check-group">
      {#each ['line', 'polyline', 'rectangle', 'circle', 'arc', 'hatch'] as type}
        <label class="dialog-check">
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
    <div class="dialog-check-group">
      {#each layers as layer (layer.id)}
        <label class="dialog-check">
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
    <div class="dialog-check-group">
      {#each colors as color (color)}
        <label class="dialog-check">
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
          <span class="dialog-color-swatch" style={`background:${color}`}
          ></span>
          {color}
        </label>
      {/each}
    </div>
  </div>
  {#snippet actions()}
    <button onclick={onapply}>{tr('menu.apply')}</button>
    <button onclick={onclear}>{tr('shortcuts.clearMask')}</button>
  {/snippet}
</Dialog>
