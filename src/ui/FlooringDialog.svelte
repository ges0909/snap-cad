<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import { evaluateExpression } from '../core/math/expression';
  import { MM_PER_UNIT } from '../core/math/units';
  import type { FlooringGridValues } from '../core/tools/flooring';
  import type { UnitSystem } from '../core/storage/DocumentSchema';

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
    onapply: (values: FlooringGridValues) => TranslationKey | null;
  } = $props();

  let tileWidthDraft = $state('');
  let tileHeightDraft = $state('');
  let jointDraft = $state('');
  let staggerDraft = $state('');
  let validationError = $state<TranslationKey>();

  $effect(() => {
    if (!open) return;
    tileWidthDraft = String(300 / MM_PER_UNIT[units]);
    tileHeightDraft = String(300 / MM_PER_UNIT[units]);
    jointDraft = String(2 / MM_PER_UNIT[units]);
    staggerDraft = '0';
    validationError = undefined;
  });

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function apply() {
    const tileWidth = evaluateExpression(tileWidthDraft.trim(), units);
    const tileHeight = evaluateExpression(tileHeightDraft.trim(), units);
    const joint = evaluateExpression(jointDraft.trim(), units);
    const stagger = evaluateExpression(staggerDraft.trim(), units);
    if (
      tileWidth === null ||
      tileHeight === null ||
      joint === null ||
      stagger === null ||
      tileWidth <= 0 ||
      tileHeight <= 0 ||
      joint < 0 ||
      stagger < 0
    ) {
      validationError = 'flooringDialog.invalidValues';
      return;
    }
    validationError =
      onapply({ tileWidth, tileHeight, joint, stagger }) ?? undefined;
  }
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('flooringDialog.title')}
  onenter={apply}
  error={validationError ? tr(validationError) : undefined}
>
  <div class="flooring-notes">
    <p>{tr('flooringDialog.scope')}</p>
    <p>{tr('flooringDialog.oneShot')}</p>
  </div>
  <div class="dialog-form-grid">
    <span>{tr('flooringDialog.tileWidth')}</span>
    <!-- svelte-ignore a11y_autofocus -->
    <input
      type="text"
      inputmode="decimal"
      autofocus
      bind:value={tileWidthDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('flooringDialog.tileWidth')}
    />
    <span>{tr('flooringDialog.tileHeight')}</span>
    <input
      type="text"
      inputmode="decimal"
      bind:value={tileHeightDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('flooringDialog.tileHeight')}
    />
    <span>{tr('flooringDialog.joint')}</span>
    <input
      type="text"
      inputmode="decimal"
      bind:value={jointDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('flooringDialog.joint')}
    />
    <span>{tr('flooringDialog.stagger')}</span>
    <input
      type="text"
      inputmode="decimal"
      bind:value={staggerDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('flooringDialog.stagger')}
    />
  </div>
  {#snippet actions()}
    <button onclick={apply}>{tr('menu.apply')}</button>
  {/snippet}
</Dialog>
