import { mount } from 'svelte';
import { registerSW } from 'virtual:pwa-register';
import App from './ui/App.svelte';
import { BrowserStorage } from './adapters/BrowserStorage';

const storage = new BrowserStorage();
registerSW({ immediate: true });
mount(App, { target: document.getElementById('app')!, props: { storage } });
