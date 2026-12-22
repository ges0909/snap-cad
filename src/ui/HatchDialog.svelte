<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import { HATCH_PATTERNS } from '../core/entities/hatch';

  let {
    open,
    onclose,
    language,
    onapply,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    onapply: (patternId: string, spacing: number, angleDeg: number) => void;
  } = $props();

  // Kept while the dialog stays mounted, so the last choice is offered again.
  let hatchPatternId = $state('lines-45');
  let hatchSpacing = $state(2);
  let hatchAngleDeg = $state(45);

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
  aria-labelledby="hatch-dialog-title"
  {onclose}
>
  <div class="keyboard-dialog-heading">
    <h2 id="hatch-dialog-title">{tr('hatch.title')}</h2>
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
  <div class="edit-objects-actions">
    <button
      onclick={() => onapply(hatchPatternId, hatchSpacing, hatchAngleDeg)}
    >
      {tr('menu.apply')}
    </button>
    <button onclick={() => dialog?.close()}>
      {tr('shortcuts.close')}
    </button>
  </div>
</dialog>
