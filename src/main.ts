import { mount } from 'svelte';
import { registerSW } from 'virtual:pwa-register';
import App from './ui/App.svelte';
import { BrowserStorage } from './adapters/BrowserStorage';
import { AgentBridge } from './adapters/AgentBridge';

const storage = new BrowserStorage();
const agentBridge = new AgentBridge();

// Check URL for agent pairing params: ?agent=ws://localhost:PORT&token=...
const params = new URLSearchParams(window.location.search);
const agentUrl = params.get('agent');
const agentToken = params.get('token');
if (agentUrl && agentToken) {
  // Connect and remove params from address bar
  void agentBridge.connect(agentUrl, agentToken).then(() => {
    params.delete('agent');
    params.delete('token');
    const newUrl =
      window.location.pathname +
      (params.toString() ? `?${params.toString()}` : '') +
      window.location.hash;
    window.history.replaceState({}, '', newUrl);
  });
}

registerSW({ immediate: true });
mount(App, {
  target: document.getElementById('app')!,
  props: { storage, agentBridge },
});
