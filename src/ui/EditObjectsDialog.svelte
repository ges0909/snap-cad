<script lang="ts" module>
  import type { LineStyle } from '../core/storage/DocumentSchema';
  import type { GeometryEditDrafts } from '../core/entities/editGeometry';

  export interface EditValues extends GeometryEditDrafts {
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
    geometry = null,
    error,
    onapply,
    values = $bindable(),
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    layers: LayerData[];
    lockable: boolean;
    arrowheads: boolean;
    geometry?: 'line' | 'polyline' | 'circle' | 'arc' | 'ellipse' | null;
    error?: string;
    onapply: () => void;
    values: EditValues;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('menu.editObjects')}
  onenter={onapply}
  {error}
>
  <fieldset class="dialog-fieldset" disabled={lockable && values.locked}>
    <div class="dialog-form-grid">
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
        {#each LINE_STYLES as style (style)}<option value={style}>
            {tr(`layers.styles.${style}` as TranslationKey)}
          </option>{/each}
      </select>
      {#if geometry === 'line' || geometry === 'polyline'}
        <span>{tr('hud.startX')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.startX}
          aria-label={tr('hud.startX')}
        />
        <span>{tr('hud.startY')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.startY}
          aria-label={tr('hud.startY')}
        />
        <span>{tr('hud.endX')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.endX}
          aria-label={tr('hud.endX')}
        />
        <span>{tr('hud.endY')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.endY}
          aria-label={tr('hud.endY')}
        />
      {/if}
      {#if geometry === 'circle' || geometry === 'arc' || geometry === 'ellipse'}
        <span>{tr('hud.centerX')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.centerX}
          aria-label={tr('hud.centerX')}
        />
        <span>{tr('hud.centerY')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.centerY}
          aria-label={tr('hud.centerY')}
        />
      {/if}
      {#if geometry === 'circle' || geometry === 'arc'}
        <span>{tr('hud.radius')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.radius}
          aria-label={tr('hud.radius')}
        />
      {/if}
      {#if geometry === 'arc'}
        <span>{tr('hud.startAngle')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.startAngle}
          aria-label={tr('hud.startAngle')}
        />
        <span>{tr('hud.endAngle')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.endAngle}
          aria-label={tr('hud.endAngle')}
        />
      {/if}
      {#if geometry === 'ellipse'}
        <span>{tr('hud.radiusX')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.radiusX}
          aria-label={tr('hud.radiusX')}
        />
        <span>{tr('hud.radiusY')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.radiusY}
          aria-label={tr('hud.radiusY')}
        />
        <span>{tr('hud.rotation')}</span>
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={values.rotation}
          aria-label={tr('hud.rotation')}
        />
      {/if}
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
    <div class="dialog-form-grid">
      <span>{tr('layers.locked')}</span>
      <input
        type="checkbox"
        bind:checked={values.locked}
        aria-label={tr('layers.locked')}
      />
    </div>
  {/if}
  {#snippet actions()}
    <button type="button" onclick={onapply}>{tr('menu.apply')}</button>
  {/snippet}
</Dialog>
