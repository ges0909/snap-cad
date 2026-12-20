import { mount } from 'svelte';
import App from './ui/App.svelte';
import { TauriStorage } from './adapters/TauriStorage';
import { BrowserStorage } from './adapters/BrowserStorage';
import { isTauri } from '@tauri-apps/api/core';

const storage = isTauri() ? new TauriStorage() : new BrowserStorage();
mount(App, { target: document.getElementById('app')!, props: { storage } });
