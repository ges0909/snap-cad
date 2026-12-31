<script lang="ts">
  import Dialog from './Dialog.svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { RecoveryEnvelope } from '../core/storage/recovery';

  // Modal offer of a stored recovery copy at startup. Esc, the close button
  // and the backdrop only close the dialog: the recovery data stays untouched
  // until the user explicitly restores or discards it.
  let {
    open,
    language,
    recovery,
    corrupt,
    onRestore,
    onDiscard,
    onClose,
  }: {
    open: boolean;
    language: Locale;
    recovery: RecoveryEnvelope | null;
    corrupt: boolean;
    onRestore: () => void;
    onDiscard: () => void;
    onClose: () => void;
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
  onclose={onClose}
  {language}
  title={tr('recovery.title')}
  class="keyboard-dialog"
  closeOnBackdrop
  error={corrupt ? tr('recovery.corruptWarning') : undefined}
>
  {#if !corrupt && recovery}
    <p>{tr('recovery.found')}</p>
    <p><strong>{name}</strong> — {savedAt}</p>
  {/if}
  <!-- The host closes the dialog when the choice is resolved; a cancelled
       confirmation keeps it open. -->
  {#snippet actions()}
    {#if !corrupt && recovery}
      <button onclick={onRestore}>{tr('recovery.restore')}</button>
    {/if}
    <button onclick={onDiscard}>{tr('recovery.discard')}</button>
  {/snippet}
</Dialog>
