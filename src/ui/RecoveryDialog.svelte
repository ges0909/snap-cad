<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { RecoveryEnvelope } from '../core/storage/recovery';

  // Modal offer of a stored recovery copy at startup. Esc, the close button
  // and a backdrop click only close the dialog: the recovery data stays
  // untouched until the user explicitly restores or discards it.
  let {
    open,
    language,
    recovery,
    corrupt,
    onRestore,
    onDiscard,
    onclose,
  }: {
    open: boolean;
    language: Locale;
    recovery: RecoveryEnvelope | null;
    corrupt: boolean;
    onRestore: () => void;
    onDiscard: () => void;
    onclose: () => void;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  const name = $derived(recovery?.currentName ?? tr('files.untitledScatto'));
  const savedAt = $derived(
    recovery ? new Date(recovery.savedAt).toLocaleString(language) : '',
  );
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('recovery.title')}
  error={corrupt ? tr('recovery.corruptWarning') : undefined}
  errorTone="danger"
>
  {#if !corrupt && recovery}
    <p>{tr('recovery.found')}</p>
    <p><strong>{name}</strong> — {savedAt}</p>
  {/if}
  <!-- The host closes the dialog when the choice is resolved; a cancelled
       confirmation keeps it open. -->
  {#snippet actions()}
    {#if !corrupt && recovery}
      <button type="button" onclick={onRestore}>
        {tr('recovery.restore')}
      </button>
    {/if}
    <button type="button" onclick={onDiscard}>{tr('recovery.discard')}</button>
  {/snippet}
</Dialog>
