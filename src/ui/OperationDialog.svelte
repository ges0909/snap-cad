<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { GeometryEntityData } from '../core/storage/DocumentSchema';

  let {
    open,
    onclose,
    language,
    operationKind,
    titleKey,
    operationError,
    entities,
    entityLabel,
    onapply,
    opCountX = $bindable(),
    opCountY = $bindable(),
    opStepX = $bindable(),
    opStepY = $bindable(),
    opCount = $bindable(),
    opCenterX = $bindable(),
    opCenterY = $bindable(),
    opTotalAngle = $bindable(),
    opRotateObjects = $bindable(),
    opDistance = $bindable(),
    opPathId = $bindable(),
    opPathCount = $bindable(),
    opPathStep = $bindable(),
    opRotateToPath = $bindable(),
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    operationKind: 'linear' | 'polar' | 'offset' | 'path';
    titleKey: TranslationKey;
    operationError: boolean;
    entities: GeometryEntityData[];
    entityLabel: (type: GeometryEntityData['type']) => string;
    onapply: () => void;
    opCountX: number;
    opCountY: number;
    opStepX: number;
    opStepY: number;
    opCount: number;
    opCenterX: number;
    opCenterY: number;
    opTotalAngle: number;
    opRotateObjects: boolean;
    opDistance: number;
    opPathId: string;
    opPathCount: number;
    opPathStep: number;
    opRotateToPath: boolean;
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
  aria-labelledby="operation-dialog-title"
  {onclose}
>
  <div class="keyboard-dialog-heading">
    <h2 id="operation-dialog-title">{tr(titleKey)}</h2>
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
    {#if operationKind === 'linear'}
      <span>{tr('operations.countX')}</span><input
        type="number"
        min="1"
        step="1"
        bind:value={opCountX}
        aria-label={tr('operations.countX')}
      />
      <span>{tr('operations.countY')}</span><input
        type="number"
        min="1"
        step="1"
        bind:value={opCountY}
        aria-label={tr('operations.countY')}
      />
      <span>{tr('operations.stepX')}</span><input
        type="number"
        step="any"
        bind:value={opStepX}
        aria-label={tr('operations.stepX')}
      />
      <span>{tr('operations.stepY')}</span><input
        type="number"
        step="any"
        bind:value={opStepY}
        aria-label={tr('operations.stepY')}
      />
    {:else if operationKind === 'polar'}
      <span>{tr('operations.count')}</span><input
        type="number"
        min="2"
        step="1"
        bind:value={opCount}
        aria-label={tr('operations.count')}
      />
      <span>{tr('operations.centerX')}</span><input
        type="number"
        step="any"
        bind:value={opCenterX}
        aria-label={tr('operations.centerX')}
      />
      <span>{tr('operations.centerY')}</span><input
        type="number"
        step="any"
        bind:value={opCenterY}
        aria-label={tr('operations.centerY')}
      />
      <span>{tr('operations.totalAngle')}</span><input
        type="number"
        step="any"
        bind:value={opTotalAngle}
        aria-label={tr('operations.totalAngle')}
      />
      <span>{tr('operations.rotateObjects')}</span><input
        type="checkbox"
        bind:checked={opRotateObjects}
        aria-label={tr('operations.rotateObjects')}
      />
    {:else if operationKind === 'offset'}
      <span>{tr('operations.distance')}</span><input
        type="number"
        step="any"
        bind:value={opDistance}
        aria-label={tr('operations.distance')}
      />
    {:else}
      <span>{tr('operations.path')}</span>
      <select bind:value={opPathId} aria-label={tr('operations.path')}>
        {#each entities.filter((entity) => entity.type === 'line' || entity.type === 'polyline') as path (path.id)}
          <option value={path.id}>
            {entityLabel(path.type)} · {path.id}
          </option>
        {/each}
      </select>
      <span>{tr('operations.count')}</span><input
        type="number"
        min="2"
        step="1"
        bind:value={opPathCount}
        aria-label={tr('operations.count')}
      />
      <span>{tr('operations.step')}</span><input
        type="number"
        step="any"
        bind:value={opPathStep}
        aria-label={tr('operations.step')}
      />
      <span>{tr('operations.rotateToPath')}</span><input
        type="checkbox"
        bind:checked={opRotateToPath}
        aria-label={tr('operations.rotateToPath')}
      />
    {/if}
  </div>
  {#if operationError}<p class="operation-error">
      {tr('operations.invalid')}
    </p>{/if}
  <div class="edit-objects-actions">
    <button onclick={onapply}>{tr('menu.apply')}</button>
    <button onclick={() => dialog?.close()}>
      {tr('shortcuts.close')}
    </button>
  </div>
</dialog>
