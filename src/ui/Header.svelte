<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import ToolIcon from './ToolIcon.svelte';

  type HeaderActions = {
    toggleFileMenu: () => void;
    openApplicationSettings: () => void;
    openDrawingSettings: () => void;
    toggleHelp: () => void;
    newDrawing: () => void;
    openDrawing: () => void;
    saveDrawing: (saveAs: boolean) => void;
    importDxf: () => void;
    exportDxf: () => void;
    exportSvg: () => void;
    openKeyboardShortcuts: () => void;
    openIntro: () => void;
    undo: () => void;
    redo: () => void;
    toggleLayers: () => void;
  };

  let {
    language,
    fileMenuOpen,
    helpMenuOpen,
    layersOpen,
    currentName,
    isDirty,
    canUndo,
    canRedo,
    actions,
  }: {
    language: Locale;
    fileMenuOpen: boolean;
    helpMenuOpen: boolean;
    layersOpen: boolean;
    currentName: string | undefined;
    isDirty: boolean;
    canUndo: boolean;
    canRedo: boolean;
    actions: HeaderActions;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  let fileMenuEl = $state<HTMLDivElement>();
  let helpMenuEl = $state<HTMLDivElement>();

  // Move focus to the first item when a menu opens.
  $effect(() => {
    if (fileMenuOpen)
      fileMenuEl
        ?.querySelector<HTMLButtonElement>('button[role="menuitem"]')
        ?.focus();
  });
  $effect(() => {
    if (helpMenuOpen)
      helpMenuEl
        ?.querySelector<HTMLButtonElement>('button[role="menuitem"]')
        ?.focus();
  });

  function onMenuKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    // Keep App's window keydown (selection nudge) from also firing.
    event.preventDefault();
    event.stopPropagation();
    const items = [
      ...(
        event.currentTarget as HTMLElement
      ).querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      ),
    ];
    if (!items.length) return;
    const current = items.indexOf(
      globalThis.document.activeElement as HTMLButtonElement,
    );
    const next =
      event.key === 'ArrowDown'
        ? (current + 1) % items.length
        : (current - 1 + items.length) % items.length;
    items[next]?.focus();
  }
</script>

<header class="topbar">
  <div class="brand">
    <!-- Geometry mirrors public/favicon.svg; square uses currentColor for theme visibility. -->
    <svg class="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M7 32H19.5M44.5 32H57M32 7V19.5M32 44.5V57"
        stroke="#38BDF8"
        stroke-width="3.5"
        stroke-dasharray="5 3"
      />
      <rect
        x="21"
        y="21"
        width="22"
        height="22"
        rx="3.5"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
      />
      <circle cx="32" cy="32" r="5" fill="#38BDF8" />
    </svg><strong>SnapCAD</strong>
  </div>
  <div class="file-menu-wrap">
    <button
      class={{ 'menu-trigger': true, open: fileMenuOpen }}
      aria-label={tr('menu.file')}
      title={tr('menu.file')}
      aria-expanded={fileMenuOpen}
      onclick={actions.toggleFileMenu}
    >
      <ToolIcon name="fileMenu" /><span>{tr('menu.file')}</span><span
        class="menu-chevron"
        aria-hidden="true"
      >
        ⌄
      </span>
    </button>
    {#if fileMenuOpen}<div
        bind:this={fileMenuEl}
        class="file-menu"
        role="menu"
        tabindex="-1"
        onkeydown={onMenuKeydown}
      >
        <button role="menuitem" onclick={actions.newDrawing}>
          <ToolIcon name="newFile" /><span>{tr('menu.new')}</span>
        </button>
        <button role="menuitem" onclick={actions.openDrawing}>
          <ToolIcon name="openFile" /><span>{tr('menu.open')}</span>
        </button>
        <span class="file-menu-divider"></span>
        <button role="menuitem" disabled={!canUndo} onclick={actions.undo}>
          <ToolIcon name="undo" /><span>{tr('menu.undo')}</span><kbd>
            Ctrl+Z
          </kbd>
        </button>
        <button role="menuitem" disabled={!canRedo} onclick={actions.redo}>
          <ToolIcon name="redo" /><span>{tr('menu.redo')}</span><kbd>
            Ctrl+Y
          </kbd>
        </button>
        <span class="file-menu-divider"></span>
        <button role="menuitem" onclick={actions.openApplicationSettings}>
          <ToolIcon name="settings" /><span>
            {tr('menu.applicationSettings')}
          </span>
        </button>
        <button role="menuitem" onclick={actions.openDrawingSettings}>
          <ToolIcon name="drawingSettings" /><span>
            {tr('menu.drawingSettings')}
          </span>
        </button>
        <span class="file-menu-divider"></span>
        <button role="menuitem" onclick={() => actions.saveDrawing(false)}>
          <ToolIcon name="saveFile" /><span>{tr('menu.save')}</span><kbd>
            Ctrl+S
          </kbd>
        </button>
        <button role="menuitem" onclick={() => actions.saveDrawing(true)}>
          <ToolIcon name="saveAs" /><span>{tr('menu.saveAs')}</span>
        </button>
        <span class="file-menu-divider"></span>
        <button role="menuitem" onclick={actions.importDxf}>
          <ToolIcon name="importFile" /><span>{tr('menu.importDxf')}</span>
        </button>
        <button role="menuitem" onclick={actions.exportDxf}>
          <ToolIcon name="exportFile" /><span>{tr('menu.exportDxf')}</span>
        </button>
        <!-- DXF is exchange (both ways), SVG is output only. -->
        <span class="file-menu-divider"></span>
        <button role="menuitem" onclick={actions.exportSvg}>
          <ToolIcon name="exportFile" /><span>{tr('menu.exportSvg')}</span>
        </button>
      </div>{/if}
  </div>
  <div class="help-menu-wrap">
    <button
      class={{ 'menu-trigger': true, open: helpMenuOpen }}
      aria-label={tr('menu.help')}
      title={tr('menu.help')}
      aria-expanded={helpMenuOpen}
      onclick={actions.toggleHelp}
    >
      <ToolIcon name="help" /><span>{tr('menu.help')}</span><span
        class="menu-chevron"
        aria-hidden="true"
      >
        ⌄
      </span>
    </button>
    {#if helpMenuOpen}<div
        bind:this={helpMenuEl}
        class="help-menu"
        role="menu"
        tabindex="-1"
        onkeydown={onMenuKeydown}
      >
        <button role="menuitem" onclick={actions.openIntro}>
          <ToolIcon name="help" /><span>{tr('menu.intro')}</span>
        </button>
        <button role="menuitem" onclick={actions.openKeyboardShortcuts}>
          <ToolIcon name="keyboard" /><span>
            {tr('menu.keyboardShortcuts')}
          </span>
        </button>
      </div>{/if}
  </div>
  <div class="drawing-name">
    <span class="drawing-name-text">{currentName ?? tr('app.untitled')}</span>
    <span class={{ 'saved-dot': true, unsaved: isDirty }}></span>
  </div>
  <button
    class={{ 'menu-trigger': true, 'layers-toggle': true, open: layersOpen }}
    aria-label={tr('layers.title')}
    title={`${tr('layers.title')} (Ctrl+L)`}
    aria-expanded={layersOpen}
    aria-controls={layersOpen ? 'layer-sidebar' : undefined}
    onclick={actions.toggleLayers}
  >
    <ToolIcon name="layers" /><span>{tr('layers.title')}</span>
  </button>
</header>
