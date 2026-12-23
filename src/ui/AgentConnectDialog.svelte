<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import Dialog from './Dialog.svelte';

  let {
    open,
    onclose,
    language,
    connected,
    onconnect,
    ondisconnect,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    connected: boolean;
    onconnect: (url: string, token: string) => void;
    ondisconnect: () => void;
  } = $props();

  let url = $state('ws://localhost:8765');

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function connect() {
    if (!url.trim()) return;
    onconnect(url.trim(), '');
    onclose();
  }
</script>

<Dialog {open} {onclose} {language} title={tr('agent.connectTitle')}>
  <div class="agent-connect-form">
    <label>
      {tr('agent.connectUrl')}
      <input bind:value={url} type="text" spellcheck="false" />
    </label>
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
        <button onclick={connect}>{tr('agent.connect')}</button>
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
    font-size: var(--sl-font-sm);
  }
  .agent-connect-buttons {
    display: flex;
    gap: var(--sl-space-8);
  }
</style>
