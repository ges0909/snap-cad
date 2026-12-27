<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';

  let {
    open,
    onclose,
    language,
    count = $bindable(),
    error,
    onapply,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    count: number;
    error: boolean;
    onapply: () => void;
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
  title={tr('divide.title')}
  onenter={onapply}
  error={error ? tr('divide.invalidCount') : undefined}
  footerCloseLabel={tr('shortcuts.cancel')}
>
  <div class="dialog-form-grid">
    <span>{tr('divide.count')}</span>
    <!-- svelte-ignore a11y_autofocus -->
    <input
      type="number"
      min="2"
      step="1"
      autofocus
      bind:value={count}
      aria-label={tr('divide.count')}
    />
  </div>
  {#snippet actions()}
    <button onclick={onapply}>{tr('divide.ok')}</button>
  {/snippet}
</Dialog>
