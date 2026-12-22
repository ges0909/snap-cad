<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import Dialog from './Dialog.svelte';

  let {
    open,
    onclose,
    language,
    onconnect,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    onconnect: (url: string, token: string) => void;
  } = $props();

  let url = $state('ws://localhost:8765');
  let token = $state('');

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function connect(close: () => void) {
    if (!url.trim() || !token.trim()) return;
    onconnect(url.trim(), token.trim());
    close();
  }
</script>

<Dialog {open} {onclose} {language} title={tr('agent.connectTitle')}>
  <div class="agent-connect-form">
    <label>
      {tr('agent.connectUrl')}
      <input bind:value={url} type="text" spellcheck="false" />
    </label>
    <label>
      {tr('agent.connectToken')}
      <input bind:value={token} type="password" spellcheck="false" />
    </label>
  </div>
  {#snippet actions(close: () => void)}
    <button onclick={() => connect(close)}>{tr('agent.connect')}</button>
  {/snippet}
</Dialog>

<style>
  .agent-connect-form {
    display: flex;
    flex-direction: column;
    gap: var(--sl-space-8);
    padding: var(--sl-space-8);
  }
  .agent-connect-form label {
    display: flex;
    flex-direction: column;
    gap: var(--sl-space-4);
    font-size: var(--sl-font-sm);
  }
</style>
