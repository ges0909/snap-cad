<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import { commandKeys } from '../core/help/shortcuts';
  import type { LayerData, UnitSystem } from '../core/storage/DocumentSchema';
  import type { RecentFileEntry } from '../core/storage/FileStorageProvider';
  import ToolIcon from './ToolIcon.svelte';

  type HeaderActions = {
    toggleFileMenu: () => void;
    toggleEditMenu: () => void;
    toggleArrangeMenu: () => void;
    zoom: (command: 'all' | 'in' | 'out' | 'previous') => void;
    cut: () => void;
    copy: () => void;
    paste: () => void;
    operation: (kind: 'linear' | 'polar' | 'offset') => void;
    openApplicationSettings: () => void;
    openDrawingSettings: () => void;
    toggleHelp: () => void;
    openRecovery: () => void;
    newDrawing: () => void;
    openDrawing: () => void;
    openRecent: (id: string) => void;
    saveDrawing: (saveAs: boolean) => void;
    importDxf: () => void;
    exportDxf: () => void;
    openKeyboardShortcuts: () => void;
    undo: () => void;
    redo: () => void;
    openAgentConnect: () => void;
    toggleLayers: () => void;
    toggleSnap: () => void;
    toggleLayerMenu: () => void;
    selectLayer: (id: string) => void;
    toggleGrid: () => void;
    toggleOrigin: () => void;
    toggleShowPoints: () => void;
  };

  let {
    language,
    fileMenuOpen,
    editMenuOpen,
    arrangeMenuOpen,
    helpMenuOpen,
    gridEnabled,
    gridTooFine,
    gridSpacing,
    units,
    showOrigin,
    snapEnabled,
    showPoints,
    layerMenuOpen,
    canZoomPrevious,
    layers,
    activeLayerId,
    layersOpen,
    currentName,
    hasFileCopy,
    recentFiles,
    isDirty,
    canUndo,
    canRedo,
    canCut,
    canCopy,
    canDuplicate,
    canPaste,
    recoveryPending,
    actions,
  }: {
    language: Locale;
    fileMenuOpen: boolean;
    editMenuOpen: boolean;
    arrangeMenuOpen: boolean;
    helpMenuOpen: boolean;
    gridEnabled: boolean;
    gridTooFine: boolean;
    gridSpacing: number;
    units: UnitSystem;
    showOrigin: boolean;
    snapEnabled: boolean;
    showPoints: boolean;
    layerMenuOpen: boolean;
    canZoomPrevious: boolean;
    layers: readonly LayerData[];
    activeLayerId: string;
    layersOpen: boolean;
    currentName: string | undefined;
    hasFileCopy: boolean;
    recentFiles: readonly RecentFileEntry[];
    isDirty: boolean;
    canUndo: boolean;
    canRedo: boolean;
    canCut: boolean;
    canCopy: boolean;
    canDuplicate: boolean;
    canPaste: boolean;
    recoveryPending: boolean;
    actions: HeaderActions;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  let fileMenuEl = $state<HTMLDivElement>();
  let editMenuEl = $state<HTMLDivElement>();
  let arrangeMenuEl = $state<HTMLDivElement>();
  let helpMenuEl = $state<HTMLDivElement>();
  let layerMenuEl = $state<HTMLDivElement>();
  // "Grid: 10 mm"; the spacing is one dot to the next.
  let gridTitle = $derived(
    `${tr('status.grid')}: ${Number(gridSpacing.toPrecision(6))} ${tr(`units.${units}`)}`,
  );
  let activeLayer = $derived(
    layers.find((layer) => layer.id === activeLayerId),
  );
  let saveState = $derived(
    isDirty
      ? tr('status.unsavedChanges')
      : hasFileCopy
        ? tr('status.saved')
        : tr('status.notSaved'),
  );

  // Move focus to the first item when a menu opens.
  $effect(() => {
    if (fileMenuOpen)
      fileMenuEl
        ?.querySelector<HTMLButtonElement>('button[role="menuitem"]')
        ?.focus();
  });
  $effect(() => {
    if (editMenuOpen)
      editMenuEl
        ?.querySelector<HTMLButtonElement>(
          'button[role="menuitem"]:not(:disabled)',
        )
        ?.focus();
  });
  $effect(() => {
    if (arrangeMenuOpen)
      arrangeMenuEl
        ?.querySelector<HTMLButtonElement>(
          'button[role="menuitem"]:not(:disabled)',
        )
        ?.focus();
  });
  $effect(() => {
    if (layerMenuOpen)
      (
        layerMenuEl?.querySelector<HTMLButtonElement>(
          'button[aria-checked="true"]',
        ) ?? layerMenuEl?.querySelector<HTMLButtonElement>('button')
      )?.focus();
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
        'button[role^="menuitem"]:not(:disabled)',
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
      aria-haspopup="menu"
      onclick={actions.toggleFileMenu}
    >
      <ToolIcon name="fileMenu" /><span>{tr('menu.file')}</span><span
        class="menu-chevron"
        aria-hidden="true"
      >
        <ToolIcon name="triangleDown" />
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
        <span class="file-menu-divider"></span>
        <button role="menuitem" onclick={actions.openAgentConnect}>
          <ToolIcon name="connect" /><span>{tr('menu.connectAgent')}</span>
        </button>
        {#if recentFiles.length > 0}
          <span class="file-menu-divider"></span>
          <div class="file-menu-label">{tr('menu.recentFiles')}</div>
          {#each recentFiles as file (file.id)}
            <button
              role="menuitem"
              title={file.name}
              onclick={() => actions.openRecent(file.id)}
            >
              <ToolIcon name="openFile" /><span class="recent-file-name">
                {file.name}
              </span>
            </button>
          {/each}
        {/if}
      </div>{/if}
  </div>
  <div class="edit-menu-wrap">
    <button
      class={{ 'menu-trigger': true, open: editMenuOpen }}
      aria-label={tr('menu.edit')}
      title={tr('menu.edit')}
      aria-expanded={editMenuOpen}
      aria-haspopup="menu"
      onclick={actions.toggleEditMenu}
    >
      <ToolIcon name="editMenu" /><span>{tr('menu.edit')}</span><span
        class="menu-chevron"
        aria-hidden="true"
      >
        <ToolIcon name="triangleDown" />
      </span>
    </button>
    {#if editMenuOpen}<div
        bind:this={editMenuEl}
        class="edit-menu"
        role="menu"
        tabindex="-1"
        onkeydown={onMenuKeydown}
      >
        <button role="menuitem" disabled={!canCut} onclick={actions.cut}>
          <ToolIcon name="cut" /><span>{tr('shortcuts.cut')}</span><kbd>
            Ctrl+X
          </kbd>
        </button>
        <button role="menuitem" disabled={!canCopy} onclick={actions.copy}>
          <ToolIcon name="copy" /><span>{tr('shortcuts.copy')}</span><kbd>
            Ctrl+C
          </kbd>
        </button>
        <button role="menuitem" disabled={!canPaste} onclick={actions.paste}>
          <ToolIcon name="paste" /><span>{tr('shortcuts.paste')}</span><kbd>
            Ctrl+V
          </kbd>
        </button>
        <button
          role="menuitem"
          disabled={!canDuplicate}
          onclick={() => actions.operation('linear')}
        >
          <ToolIcon name="duplicateLinear" /><span>
            {tr('tools.duplicateLinear')}
          </span>
        </button>
        <button
          role="menuitem"
          disabled={!canDuplicate}
          onclick={() => actions.operation('polar')}
        >
          <ToolIcon name="duplicatePolar" /><span>
            {tr('tools.duplicatePolar')}
          </span>
        </button>
        <button
          role="menuitem"
          disabled={!canDuplicate}
          onclick={() => actions.operation('offset')}
        >
          <ToolIcon name="offset" /><span>{tr('tools.offset')}</span>
        </button>
      </div>{/if}
  </div>
  <div class="arrange-menu-wrap">
    <button
      class={{ 'menu-trigger': true, open: arrangeMenuOpen }}
      aria-label={tr('menu.arrange')}
      title={tr('menu.arrange')}
      aria-expanded={arrangeMenuOpen}
      aria-haspopup="menu"
      onclick={actions.toggleArrangeMenu}
    >
      <ToolIcon name="fit" /><span>{tr('menu.arrange')}</span><span
        class="menu-chevron"
        aria-hidden="true"
      >
        <ToolIcon name="triangleDown" />
      </span>
    </button>
    {#if arrangeMenuOpen}<div
        bind:this={arrangeMenuEl}
        class="arrange-menu"
        role="menu"
        tabindex="-1"
        onkeydown={onMenuKeydown}
      >
        <button role="menuitem" onclick={() => actions.zoom('all')}>
          <ToolIcon name="fit" /><span>{tr('menu.fit')}</span><kbd>
            {commandKeys('menu.fit')}
          </kbd>
        </button>
        <button role="menuitem" onclick={() => actions.zoom('in')}>
          <ToolIcon name="zoomIn" /><span>{tr('canvas.zoomIn')}</span><kbd>
            {commandKeys('canvas.zoomIn')}
          </kbd>
        </button>
        <button role="menuitem" onclick={() => actions.zoom('out')}>
          <ToolIcon name="zoomOut" /><span>{tr('canvas.zoomOut')}</span><kbd>
            {commandKeys('canvas.zoomOut')}
          </kbd>
        </button>
        <button
          role="menuitem"
          disabled={!canZoomPrevious}
          onclick={() => actions.zoom('previous')}
        >
          <ToolIcon name="zoomPrevious" /><span>
            {tr('canvas.zoomPrevious')}
          </span>
        </button>
      </div>{/if}
  </div>
  <div class="help-menu-wrap">
    <button
      class={{ 'menu-trigger': true, open: helpMenuOpen }}
      aria-label={tr('menu.help')}
      title={tr('menu.help')}
      aria-expanded={helpMenuOpen}
      aria-haspopup="menu"
      onclick={actions.toggleHelp}
    >
      <ToolIcon name="help" /><span>{tr('menu.help')}</span><span
        class="menu-chevron"
        aria-hidden="true"
      >
        <ToolIcon name="triangleDown" />
      </span>
    </button>
    {#if helpMenuOpen}<div
        bind:this={helpMenuEl}
        class="help-menu"
        role="menu"
        tabindex="-1"
        onkeydown={onMenuKeydown}
      >
        <button role="menuitem" onclick={actions.openKeyboardShortcuts}>
          <ToolIcon name="keyboard" /><span>
            {tr('menu.keyboardShortcuts')}
          </span>
        </button>
      </div>{/if}
  </div>
  <div class="drawing-name" title={saveState}>
    <span class="drawing-name-text">{currentName ?? tr('app.untitled')}</span>
    <span class={{ 'saved-dot': true, unsaved: isDirty }} aria-hidden="true"
    ></span>
    <span class={{ 'save-state': true, unsaved: isDirty }}>{saveState}</span>
  </div>
  {#if recoveryPending}
    <button
      class="menu-trigger recovery-reopen"
      style="color: var(--sl-danger, #e5484d)"
      aria-label={tr('recovery.reopenOffer')}
      title={tr('recovery.reopenOffer')}
      onclick={actions.openRecovery}
    >
      <ToolIcon name="visible" />
    </button>
  {/if}
  <div class="view-toggles">
    <button
      class={{
        'menu-trigger': true,
        'grid-too-fine': gridEnabled && gridTooFine,
      }}
      aria-label={tr('status.grid')}
      title={gridEnabled && gridTooFine
        ? `${gridTitle}: ${tr('status.gridTooFine')}`
        : gridTitle}
      aria-pressed={gridEnabled}
      onclick={actions.toggleGrid}
    >
      <ToolIcon name="grid" />
    </button>
    <button
      class="menu-trigger"
      aria-label={tr('status.origin')}
      title={tr('status.origin')}
      aria-pressed={showOrigin}
      onclick={actions.toggleOrigin}
    >
      <ToolIcon name="origin" />
    </button>
    <button
      class="menu-trigger"
      aria-label={tr('status.snap')}
      title={tr('status.snap')}
      aria-pressed={snapEnabled}
      onclick={actions.toggleSnap}
    >
      <ToolIcon name="snap" />
    </button>
    <button
      class="menu-trigger"
      aria-label={tr('status.showPoints')}
      title={tr('status.showPoints')}
      aria-pressed={showPoints}
      onclick={actions.toggleShowPoints}
    >
      <ToolIcon name="grip" />
    </button>
    <span class="control-divider"></span>
    <div class="layer-menu-wrap">
      <button
        class={{
          'menu-trigger': true,
          'layer-picker': true,
          open: layerMenuOpen,
        }}
        aria-label={`${tr('layers.select')}: ${activeLayer?.name ?? ''}`}
        title={`${tr('layers.select')}: ${activeLayer?.name ?? ''}`}
        aria-haspopup="menu"
        aria-expanded={layerMenuOpen}
        onclick={actions.toggleLayerMenu}
      >
        <span
          class="layer-swatch"
          style={`background:${activeLayer?.color ?? 'transparent'}`}
          aria-hidden="true"
        ></span><span class="layer-picker-name">{activeLayer?.name}</span><span
          class="menu-chevron"
          aria-hidden="true"
        >
          <ToolIcon name="triangleDown" />
        </span>
      </button>
      {#if layerMenuOpen}<div
          bind:this={layerMenuEl}
          class="layer-menu"
          role="menu"
          tabindex="-1"
          onkeydown={onMenuKeydown}
        >
          {#each layers as layer (layer.id)}
            <button
              role="menuitemradio"
              aria-checked={layer.id === activeLayerId}
              disabled={layer.locked || !layer.visible}
              onclick={() => actions.selectLayer(layer.id)}
            >
              <span
                class="layer-swatch"
                style={`background:${layer.color}`}
                aria-hidden="true"
              ></span><span>{layer.name}</span>
            </button>
          {/each}
        </div>{/if}
    </div>
    <button
      class={{ 'menu-trigger': true, 'layers-toggle': true, open: layersOpen }}
      aria-label={tr('layers.title')}
      title={`${tr('layers.title')} (Ctrl+L)`}
      aria-expanded={layersOpen}
      aria-controls={layersOpen ? 'layer-sidebar' : undefined}
      onclick={actions.toggleLayers}
    >
      <ToolIcon name="layers" />
    </button>
  </div>
</header>
