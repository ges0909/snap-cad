<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { AgentConnectionError } from '../core/commands/AgentPort';
  import Dialog from './Dialog.svelte';

  let {
    open,
    onclose,
    language,
    connected,
    error,
    onconnect,
    ondisconnect,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    connected: boolean;
    error?: AgentConnectionError;
    onconnect: (url: string, token: string) => Promise<void>;
    ondisconnect: () => void;
  } = $props();

  let url = $state('ws://localhost:8765');
  let token = $state('');
  let connecting = $state(false);

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  async function connect() {
    if (!url.trim() || !token.trim()) return;
    connecting = true;
    try {
      await onconnect(url.trim(), token.trim());
      onclose();
    } catch {
      // The bridge supplies the localized error through the error prop.
    } finally {
      connecting = false;
    }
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
      <input
        bind:value={token}
        type="password"
        autocomplete="off"
        spellcheck="false"
      />
    </label>
    {#if error}
      <p class="agent-connect-error" role="alert">
        {error === 'auth'
          ? tr('agent.connectAuthFailed')
          : tr('agent.connectFailed')}
      </p>
    {/if}
    <div class="agent-connect-buttons">
      {#if connected}
        <button
          onclick={() => {
            ondisconnect();
            onclose();
          }}
        >
          {tr('agent.disconnect')}
        </button>
      {:else}
        <button
          onclick={connect}
          disabled={connecting || !url.trim() || !token.trim()}
        >
          {tr('agent.connect')}
        </button>
      {/if}
    </div>
  </div>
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
    font-size: var(--sl-dialog-font-size);
  }
  .agent-connect-error {
    margin: 0;
    color: var(--sl-danger, #e5484d);
    font-size: var(--sl-dialog-font-size);
  }
  .agent-connect-buttons {
    display: flex;
    gap: var(--sl-space-8);
  }
</style>
