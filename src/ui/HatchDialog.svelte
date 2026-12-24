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

  // Edit mode: pre-fill with the selected hatch's current values.
  $effect(() => {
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
</script>

<Dialog {open} {onclose} {language} title={tr('hatch.title')}>
  <div class="shortcut-grid">
    <span>{tr('hatch.pattern')}</span>
    <select bind:value={hatchPatternId} aria-label={tr('hatch.pattern')}>
      {#each HATCH_PATTERNS as pattern}<option value={pattern.id}>
          {pattern.name}
        </option>{/each}
    </select>
    <span>{tr('hatch.spacing')}</span>
    <input
      type="number"
      min="0.001"
      step="0.5"
      bind:value={hatchSpacing}
      aria-label={tr('hatch.spacing')}
    />
    <span>{tr('hatch.angle')}</span>
    <input
      type="number"
      step="1"
      bind:value={hatchAngleDeg}
      aria-label={tr('hatch.angle')}
    />
  </div>
  {#snippet actions()}
    <button
      onclick={() => onapply(hatchPatternId, hatchSpacing, hatchAngleDeg)}
    >
      {tr('menu.apply')}
    </button>
  {/snippet}
</Dialog>
