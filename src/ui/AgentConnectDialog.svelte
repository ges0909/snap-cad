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
  // Set when the URL was rejected locally as non-ws(s) or non-localhost: the
  // bridge refuses it before opening a socket, so the reason is shown here
  // directly instead of surfacing as the generic connection failure.
  let urlRejected = $state(false);

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  const errorMessage = $derived(
    urlRejected
      ? tr('agent.localhostOnly')
      : error === 'auth'
        ? tr('agent.connectAuthFailed')
        : error
          ? tr('agent.connectFailed')
          : undefined,
  );

  /** Mirrors the pre-socket URL check in AgentBridge.connect. */
  function isValidBridgeUrl(raw: string): boolean {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return false;
    }
    return (
      (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === '[::1]')
    );
  }

  async function connect() {
    const target = url.trim();
    if (!target || !token.trim()) return;
    if (!isValidBridgeUrl(target)) {
      urlRejected = true;
      return;
    }
    urlRejected = false;
    connecting = true;
    try {
      await onconnect(target, token.trim());
      onclose();
    } catch {
      // The bridge supplies the localized error through the error prop.
    } finally {
      connecting = false;
    }
  }
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('agent.connectTitle')}
  class="modal-dialog agent-connect-dialog"
  onenter={connected ? undefined : connect}
  error={errorMessage}
  errorTone="danger"
>
  <div class="dialog-form-grid">
    <span>{tr('agent.connectUrl')}</span>
    <input
      bind:value={url}
      oninput={() => (urlRejected = false)}
      type="text"
      spellcheck="false"
      aria-label={tr('agent.connectUrl')}
    />
    <span>{tr('agent.connectToken')}</span>
    <input
      bind:value={token}
      type="password"
      autocomplete="off"
      spellcheck="false"
      aria-label={tr('agent.connectToken')}
    />
  </div>
  {#snippet actions()}
    {#if connected}
      <button
        type="button"
        onclick={() => {
          ondisconnect();
          onclose();
        }}
      >
        {tr('agent.disconnect')}
      </button>
    {:else}
      <button
        type="button"
        onclick={connect}
        disabled={connecting || !url.trim() || !token.trim()}
      >
        {tr('agent.connect')}
      </button>
    {/if}
  {/snippet}
</Dialog>
