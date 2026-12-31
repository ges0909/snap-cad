<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import {
    evaluateAngleExpression,
    evaluateExpression,
  } from '../core/math/expression';
  import type { UnitSystem } from '../core/storage/DocumentSchema';

  export interface TextDialogValues {
    text: string;
    height: number;
    rotationDeg: number;
  }

  let {
    open,
    onclose,
    language,
    units,
    defaultHeight,
    initial = null,
    onapply,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    units: UnitSystem;
    defaultHeight: number;
    initial?: TextDialogValues | null;
    onapply: (values: TextDialogValues) => void;
  } = $props();

  let textDraft = $state('');
  let heightDraft = $state('');
  let rotationDraft = $state('0');
  let validationError = $state<TranslationKey>();

  $effect(() => {
    if (!open) return;
    textDraft = initial?.text ?? tr('textDialog.defaultText');
    heightDraft = String(initial?.height ?? defaultHeight);
    rotationDraft = String(initial?.rotationDeg ?? 0);
    validationError = undefined;
  });

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function apply() {
    const text = textDraft.trim();
    const height = evaluateExpression(heightDraft.trim(), units);
    const rotationDeg = evaluateAngleExpression(rotationDraft.trim());
    if (
      !text ||
      height === null ||
      height <= 0 ||
      rotationDeg === null ||
      !Number.isFinite(rotationDeg)
    ) {
      validationError = 'textDialog.invalidValues';
      return;
    }
    validationError = undefined;
    onapply({ text, height, rotationDeg });
  }
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr(initial ? 'textDialog.editTitle' : 'textDialog.newTitle')}
  onenter={apply}
  error={validationError ? tr(validationError) : undefined}
>
  <div class="dialog-form-grid">
    <span>{tr('textDialog.label')}</span>
    <!-- svelte-ignore a11y_autofocus -->
    <input
      type="text"
      autofocus
      bind:value={textDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('textDialog.label')}
    />
    <span>{tr('textDialog.height')}</span>
    <input
      type="text"
      inputmode="decimal"
      bind:value={heightDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('textDialog.height')}
    />
    <span>{tr('textDialog.rotation')}</span>
    <input
      type="text"
      inputmode="decimal"
      bind:value={rotationDraft}
      oninput={() => (validationError = undefined)}
      aria-label={tr('textDialog.rotation')}
    />
  </div>
  {#snippet actions()}
    <button onclick={apply}>{tr('menu.apply')}</button>
  {/snippet}
</Dialog>
