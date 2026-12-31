<script lang="ts" module>
  export interface OperationValues {
    countX: number;
    countY: number;
    stepX: number;
    stepY: number;
    count: number;
    centerX: number;
    centerY: number;
    totalAngle: number;
    rotateObjects: boolean;
    distance: number;
  }
</script>

<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';

  let {
    open,
    onclose,
    language,
    operationKind,
    titleKey,
    operationError,
    operationLimitExceeded,
    onapply,
    values = $bindable(),
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    operationKind: 'linear' | 'polar' | 'offset';
    titleKey: TranslationKey;
    operationError: boolean;
    operationLimitExceeded: boolean;
    onapply: () => void;
    values: OperationValues;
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
  title={tr(titleKey)}
  onenter={onapply}
  error={operationError
    ? tr('operations.invalid')
    : operationLimitExceeded
      ? tr('statusMessage.duplicateLimitExceeded')
      : undefined}
>
  <div class="dialog-form-grid">
    {#if operationKind === 'linear'}
      <span>{tr('operations.countX')}</span><input
        type="number"
        min="1"
        step="1"
        bind:value={values.countX}
        aria-label={tr('operations.countX')}
      />
      <span>{tr('operations.countY')}</span><input
        type="number"
        min="1"
        step="1"
        bind:value={values.countY}
        aria-label={tr('operations.countY')}
      />
      <span>{tr('operations.stepX')}</span><input
        type="number"
        step="any"
        bind:value={values.stepX}
        aria-label={tr('operations.stepX')}
      />
      <span>{tr('operations.stepY')}</span><input
        type="number"
        step="any"
        bind:value={values.stepY}
        aria-label={tr('operations.stepY')}
      />
    {:else if operationKind === 'polar'}
      <span>{tr('operations.count')}</span><input
        type="number"
        min="2"
        step="1"
        bind:value={values.count}
        aria-label={tr('operations.count')}
      />
      <span>{tr('operations.centerX')}</span><input
        type="number"
        step="any"
        bind:value={values.centerX}
        aria-label={tr('operations.centerX')}
      />
      <span>{tr('operations.centerY')}</span><input
        type="number"
        step="any"
        bind:value={values.centerY}
        aria-label={tr('operations.centerY')}
      />
      <span>{tr('operations.totalAngle')}</span><input
        type="number"
        step="any"
        bind:value={values.totalAngle}
        aria-label={tr('operations.totalAngle')}
      />
      <span>{tr('operations.rotateObjects')}</span><input
        type="checkbox"
        bind:checked={values.rotateObjects}
        aria-label={tr('operations.rotateObjects')}
      />
    {:else}
      <span>{tr('operations.distance')}</span><input
        type="number"
        step="any"
        bind:value={values.distance}
        aria-label={tr('operations.distance')}
      />
    {/if}
  </div>
  {#snippet actions()}
    <button onclick={onapply}>{tr('menu.apply')}</button>
  {/snippet}
</Dialog>
