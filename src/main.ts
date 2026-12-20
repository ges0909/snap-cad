import { mount } from 'svelte';
import App from './ui/App.svelte';
import { BrowserStorage } from './adapters/BrowserStorage';

const storage = new BrowserStorage();
mount(App, { target: document.getElementById('app')!, props: { storage } });
