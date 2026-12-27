import { mount } from 'svelte';
import { registerSW } from 'virtual:pwa-register';
import App from './ui/App.svelte';
import { BrowserStorage } from './adapters/BrowserStorage';
import { IndexedDbRecoveryStorage } from './adapters/IndexedDbRecoveryStorage';
import { BrowserSystemClipboard } from './adapters/BrowserSystemClipboard';
import {
  AGENT_STORAGE_KEY,
  AgentBridge,
  INVALID_BRIDGE_URL_CODE,
} from './adapters/AgentBridge';

const storage = new BrowserStorage();
const recoveryStorage = new IndexedDbRecoveryStorage();
const systemClipboard = new BrowserSystemClipboard();
const agentBridge = new AgentBridge();

// Check URL for agent pairing params: ?agent=ws://localhost:PORT&token=...
const params = new URLSearchParams(window.location.search);
const agentUrl = params.get('agent');
const agentToken = params.get('token');
if (agentUrl) {
  // Connect and remove the credentials from the address bar whatever the
  // outcome: a failed attempt must not leave the token in the URL.
  void agentBridge
    .connect(agentUrl, agentToken ?? '')
    .catch(() => undefined)
    .finally(() => {
      params.delete('agent');
      params.delete('token');
      const newUrl =
        window.location.pathname +
        (params.toString() ? `?${params.toString()}` : '') +
        window.location.hash;
      window.history.replaceState({}, '', newUrl);
    });
} else {
  // No pairing params: reconnect with stored credentials if present
  const stored = localStorage.getItem(AGENT_STORAGE_KEY);
  if (stored) {
    try {
      const { url, token } = JSON.parse(stored);
      if (url)
        void agentBridge.connect(url, token ?? '').catch((error: unknown) => {
          // A stored URL the localhost allowlist rejects can never connect;
          // drop it so every reload does not fail silently. Network/auth
          // failures keep the entry for a later retry.
          if (
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === INVALID_BRIDGE_URL_CODE
          ) {
            localStorage.removeItem(AGENT_STORAGE_KEY);
          }
        });
    } catch {
      localStorage.removeItem(AGENT_STORAGE_KEY);
    }
  }
}

registerSW({ immediate: true });
mount(App, {
  target: document.getElementById('app')!,
  props: {
    storage,
    agentBridge,
    recovery: recoveryStorage,
    systemClipboard,
  },
});
