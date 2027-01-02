<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import { HATCH_PATTERNS } from '../core/entities/hatch';

  let {
    open,
    onclose,
    language,
    onapply,
    initial = null,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    onapply: (patternId: string, spacing: number, angleDeg: number) => void;
    initial?: { patternId: string; spacing: number; angleDeg: number } | null;
  } = $props();

  // Kept while the dialog stays mounted, so the last choice is offered again.
  let hatchPatternId = $state('lines-45');
  let hatchSpacing = $state(2);
  let hatchAngleDeg = $state(45);
  let validationError = $state<TranslationKey>();

  // Edit mode: pre-fill with the selected hatch's current values.
  $effect(() => {
    if (open) validationError = undefined;
    if (open && initial) {
      hatchPatternId = initial.patternId;
      hatchSpacing = initial.spacing;
      hatchAngleDeg = initial.angleDeg;
    }
  });

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function apply() {
    if (
      !Number.isFinite(hatchSpacing) ||
      hatchSpacing <= 0 ||
      !Number.isFinite(hatchAngleDeg)
    ) {
      validationError = 'hatch.invalidValues';
      return;
    }
    validationError = undefined;
    onapply(hatchPatternId, hatchSpacing, hatchAngleDeg);
  }
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('hatch.title')}
  onenter={apply}
  error={validationError ? tr(validationError) : undefined}
>
  <div class="dialog-form-grid">
    <span>{tr('hatch.pattern')}</span>
    <select bind:value={hatchPatternId} aria-label={tr('hatch.pattern')}>
      {#each HATCH_PATTERNS as pattern (pattern.id)}<option value={pattern.id}>
          {pattern.name}
        </option>{/each}
    </select>
    <span>{tr('hatch.spacing')}</span>
    <input
      type="number"
      min="0.001"
      step="0.5"
      bind:value={hatchSpacing}
      oninput={() => (validationError = undefined)}
      aria-label={tr('hatch.spacing')}
    />
    <span>{tr('hatch.angle')}</span>
    <input
      type="number"
      step="1"
      bind:value={hatchAngleDeg}
      oninput={() => (validationError = undefined)}
      aria-label={tr('hatch.angle')}
    />
  </div>
  {#snippet actions()}
    <button type="button" onclick={apply}>{tr('menu.apply')}</button>
  {/snippet}
</Dialog>
