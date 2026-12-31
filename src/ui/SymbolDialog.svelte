<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import {
    evaluateAngleExpression,
    evaluateExpression,
  } from '../core/math/expression';
  import { MM_PER_UNIT } from '../core/math/units';
  import {
    DEFAULT_SYMBOL_WIDTH_MM,
    SYMBOL_KINDS,
    type SymbolKind,
  } from '../core/entities/symbols';
  import type { UnitSystem } from '../core/storage/DocumentSchema';

  export interface SymbolDialogValues {
    kind: SymbolKind;
    width: number;
    rotationDeg: number;
  }

  let {
    open,
    onclose,
    language,
    units,
    onapply,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    units: UnitSystem;
    onapply: (values: SymbolDialogValues) => void;
  } = $props();

  let kind = $state<SymbolKind>('door');
  let widthDraft = $state('');
  let rotationDraft = $state('0');
  let validationError = $state<TranslationKey>();

  $effect(() => {
    if (!open) return;
    widthDraft = String(DEFAULT_SYMBOL_WIDTH_MM[kind] / MM_PER_UNIT[units]);
    validationError = undefined;
  });

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function apply() {
    const width = evaluateExpression(widthDraft.trim(), units);
    const rotationDeg = evaluateAngleExpression(rotationDraft.trim());
    if (
      width === null ||
      width <= 0 ||
      rotationDeg === null ||
      !Number.isFinite(rotationDeg)
    ) {
      validationError = 'symbolDialog.invalidValues';
      return;
    }
    validationError = undefined;
    onapply({ kind, width, rotationDeg });
  }
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('symbolDialog.title')}
  onenter={apply}
  error={validationError ? tr(validationError) : undefined}
>
  <div class="dialog-form-grid">
    <span>{tr('symbolDialog.kind')}</span>
    <select bind:value={kind} aria-label={tr('symbolDialog.kind')}>
      {#each SYMBOL_KINDS as symbolKind}
        <option value={symbolKind}>
          {tr(`symbolDialog.${symbolKind}` as TranslationKey)}
        </option>
      {/each}
    </select>
    <span>{tr('symbolDialog.width')}</span>
    <!-- svelte-ignore a11y_autofocus -->
    <input
      type="text"
      inputmode="decimal"
      autofocus
      bind:value={widthDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('symbolDialog.width')}
    />
    <span>{tr('symbolDialog.rotation')}</span>
    <input
      type="text"
      inputmode="decimal"
      bind:value={rotationDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('symbolDialog.rotation')}
    />
  </div>
  {#snippet actions()}
    <button onclick={apply}>{tr('menu.apply')}</button>
  {/snippet}
</Dialog>
