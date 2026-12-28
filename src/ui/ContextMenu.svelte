<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { GeometryEntityData } from '../core/storage/DocumentSchema';
  import type { ActiveTool } from '../core/tools/ToolTypes';
  import type { DimensionOption } from '../core/entities/dimensionAuto';
  import { TOOL_SHORTCUTS } from '../core/help/shortcuts';
  import ToolIcon from './ToolIcon.svelte';

  type ContextMenuActions = {
    chooseTool: (tool: ActiveTool) => void;
    construction: () => void;
    deleteConstructions: () => void;
    selectionMask: () => void;
    group: () => void;
    ungroup: () => void;
    lock: () => void;
    unlock: () => void;
    delete: () => void;
    toFront: () => void;
    toBack: () => void;
    forward: () => void;
    backward: () => void;
    fill: () => void;
    hatch: () => void;
    operation: (kind: 'linear' | 'polar' | 'offset' | 'path') => void;
    divide: () => void;
    dimensionOption: (option: DimensionOption) => void;
  };

  let {
    menu,
    dimensionEntity = null,
    language,
    activeTool,
    selectedEntityCount,
    selectedDimensionCount = 0,
    selectedHatchCount = 0,
    canTransform,
    canCopy,
    canLock,
    canUnlock,
    hasConstructions,
    canUngroup,
    hasClosedBoundaries,
    actions,
  }: {
    menu: {
      x: number;
      y: number;
      target: 'canvas' | 'entity' | 'dimension' | 'dimensionSelected' | 'hatch';
      dimensionEntityId?: string;
      dimensionPoint?: { x: number; y: number };
    };
    dimensionEntity?: GeometryEntityData | null;
    language: Locale;
    activeTool: ActiveTool;
    selectedEntityCount: number;
    selectedDimensionCount?: number;
    selectedHatchCount?: number;
    canTransform: boolean;
    canCopy: boolean;
    canLock: boolean;
    canUnlock: boolean;
    hasConstructions: boolean;
    canUngroup: boolean;
    hasClosedBoundaries: boolean;
    actions: ContextMenuActions;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  let menuEl = $state<HTMLDivElement>();

  // The selection section also serves dimension/hatch-only selections, so
  // mixed selections can be locked atomically from the canvas menu.
  let hasSelection = $derived(
    selectedEntityCount > 0 ||
      selectedDimensionCount > 0 ||
      selectedHatchCount > 0 ||
      menu.target === 'entity',
  );

  // Move focus into the menu when it opens (component is recreated per open).
  $effect(() => {
    menuEl
      ?.querySelector<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      )
      ?.focus();
  });

  function onMenuKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    // Keep App's window keydown (selection nudge) from also firing.
    event.preventDefault();
    event.stopPropagation();
    const items = [
      ...(menuEl?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      ) ?? []),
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

<div
  bind:this={menuEl}
  class="canvas-context-menu"
  role="menu"
  tabindex="-1"
  style={`left:${menu.x}px;top:${menu.y}px`}
  onpointerdown={(event) => event.stopPropagation()}
  onkeydown={onMenuKeydown}
>
  {#if menu.target === 'dimension' && dimensionEntity}
    {#if dimensionEntity.type === 'circle' || dimensionEntity.type === 'arc'}
      <button role="menuitem" onclick={() => actions.dimensionOption('radius')}>
        <ToolIcon name="dimension" /><span>{tr('dimensionMenu.radius')}</span>
      </button>
      <button
        role="menuitem"
        onclick={() => actions.dimensionOption('diameter')}
      >
        <ToolIcon name="dimension" /><span>{tr('dimensionMenu.diameter')}</span>
      </button>
    {:else if dimensionEntity.type === 'line'}
      <button role="menuitem" onclick={() => actions.dimensionOption('length')}>
        <ToolIcon name="dimension" /><span>{tr('dimensionMenu.length')}</span>
      </button>
      <button
        role="menuitem"
        onclick={() => actions.dimensionOption('distance')}
      >
        <ToolIcon name="dimension" /><span>{tr('dimensionMenu.distance')}</span>
      </button>
      <button role="menuitem" onclick={() => actions.dimensionOption('angle')}>
        <ToolIcon name="dimension" /><span>{tr('dimensionMenu.angle')}</span>
      </button>
    {:else if dimensionEntity.type === 'rectangle'}
      <button role="menuitem" onclick={() => actions.dimensionOption('width')}>
        <ToolIcon name="dimension" /><span>{tr('dimensionMenu.width')}</span>
      </button>
      <button role="menuitem" onclick={() => actions.dimensionOption('height')}>
        <ToolIcon name="dimension" /><span>{tr('dimensionMenu.height')}</span>
      </button>
    {:else if dimensionEntity.type === 'polyline'}
      <button
        role="menuitem"
        onclick={() => actions.dimensionOption('segmentLength')}
      >
        <ToolIcon name="dimension" /><span>
          {tr('dimensionMenu.segmentLength')}
        </span>
      </button>
    {/if}
  {:else if menu.target === 'dimensionSelected'}
    <button role="menuitem" disabled={!canLock} onclick={actions.lock}>
      <ToolIcon name="locked" /><span>{tr('menu.lock')}</span>
    </button>
    <button role="menuitem" disabled={!canUnlock} onclick={actions.unlock}>
      <ToolIcon name="unlocked" /><span>{tr('menu.unlock')}</span>
    </button>
    <button role="menuitem" onclick={actions.delete}>
      <ToolIcon name="delete" /><span>{tr('dimensionMenu.delete')}</span>
    </button>
  {:else if menu.target === 'hatch'}
    <button role="menuitem" onclick={actions.hatch}>
      <ToolIcon name="hatch" /><span>{tr('menu.hatch')}</span><kbd>Ctrl+H</kbd>
    </button>
    <button role="menuitem" onclick={actions.fill}>
      <ToolIcon name="fill" /><span>{tr('menu.fill')}</span><kbd>Ctrl+B</kbd>
    </button>
    <button role="menuitem" disabled={!canLock} onclick={actions.lock}>
      <ToolIcon name="locked" /><span>{tr('menu.lock')}</span>
    </button>
    <button role="menuitem" disabled={!canUnlock} onclick={actions.unlock}>
      <ToolIcon name="unlocked" /><span>{tr('menu.unlock')}</span>
    </button>
    <button role="menuitem" onclick={actions.delete}>
      <ToolIcon name="delete" /><span>{tr('menu.deleteSelection')}</span>
    </button>
  {:else}
    {#if activeTool !== 'select'}
      <button role="menuitem" onclick={() => actions.chooseTool('select')}>
        <ToolIcon name="select" /><span>{tr('tools.select')}</span>
      </button>
      <span class="context-menu-divider"></span>
    {/if}
    <button role="menuitem" onclick={actions.construction}>
      <span>{tr('shortcuts.construction')}</span><kbd>Ctrl+K</kbd>
    </button>
    <button
      role="menuitem"
      disabled={!hasConstructions}
      onclick={actions.deleteConstructions}
    >
      <span>{tr('shortcuts.deleteConstructions')}</span>
    </button>
    <button role="menuitem" onclick={actions.selectionMask}>
      <span>{tr('shortcuts.selectionMask')}</span>
    </button>
    {#if hasSelection}
      <span class="context-menu-divider"></span>
    {/if}
    {#if hasSelection}
      <button
        role="menuitem"
        disabled={!canTransform}
        onclick={() => actions.chooseTool('move')}
      >
        <ToolIcon name="move" /><span>{tr('tools.move')}</span><kbd>
          {TOOL_SHORTCUTS.move}
        </kbd>
      </button>
      <button
        role="menuitem"
        disabled={!canCopy}
        onclick={() => actions.chooseTool('copy')}
      >
        <ToolIcon name="copy" /><span>{tr('tools.copy')}</span><kbd>
          {TOOL_SHORTCUTS.copy}
        </kbd>
      </button>
      <button
        role="menuitem"
        disabled={!canTransform}
        onclick={() => actions.chooseTool('rotate')}
      >
        <ToolIcon name="rotate" /><span>{tr('tools.rotate')}</span><kbd>
          {TOOL_SHORTCUTS.rotate}
        </kbd>
      </button>
      <button
        role="menuitem"
        disabled={!canTransform}
        onclick={() => actions.chooseTool('mirror')}
      >
        <ToolIcon name="mirror" /><span>{tr('tools.mirror')}</span><kbd>
          {TOOL_SHORTCUTS.mirror}
        </kbd>
      </button>
      <button
        role="menuitem"
        disabled={!canTransform}
        onclick={() => actions.chooseTool('scale')}
      >
        <ToolIcon name="scale" /><span>{tr('tools.scale')}</span><kbd>
          {TOOL_SHORTCUTS.scale}
        </kbd>
      </button>
      <span class="context-menu-divider"></span>
      <button
        role="menuitem"
        disabled={selectedEntityCount < 2}
        onclick={actions.group}
      >
        <ToolIcon name="group" /><span>{tr('menu.group')}</span>
      </button>
      <button role="menuitem" disabled={!canUngroup} onclick={actions.ungroup}>
        <ToolIcon name="group" /><span>{tr('menu.ungroup')}</span>
      </button>
      <button role="menuitem" disabled={!canLock} onclick={actions.lock}>
        <ToolIcon name="locked" /><span>{tr('menu.lock')}</span>
      </button>
      <button role="menuitem" disabled={!canUnlock} onclick={actions.unlock}>
        <ToolIcon name="unlocked" /><span>{tr('menu.unlock')}</span>
      </button>
      <button role="menuitem" disabled={!canTransform} onclick={actions.divide}>
        <ToolIcon name="divide" /><span>{tr('menu.divide')}</span>
      </button>
      <button role="menuitem" onclick={actions.delete}>
        <ToolIcon name="delete" /><span>{tr('menu.deleteSelection')}</span>
      </button>
      <button
        role="menuitem"
        disabled={selectedEntityCount + selectedDimensionCount === 0}
        onclick={actions.toFront}
      >
        <ToolIcon name="bringToFront" /><span>{tr('menu.bringToFront')}</span>
      </button>
      <button
        role="menuitem"
        disabled={selectedEntityCount + selectedDimensionCount === 0}
        onclick={actions.forward}
      >
        <ToolIcon name="bringToFront" /><span>{tr('menu.bringForward')}</span>
      </button>
      <button
        role="menuitem"
        disabled={selectedEntityCount + selectedDimensionCount === 0}
        onclick={actions.backward}
      >
        <ToolIcon name="sendToBack" /><span>{tr('menu.sendBackward')}</span>
      </button>
      <button
        role="menuitem"
        disabled={selectedEntityCount + selectedDimensionCount === 0}
        onclick={actions.toBack}
      >
        <ToolIcon name="sendToBack" /><span>{tr('menu.sendToBack')}</span>
      </button>
      <button
        role="menuitem"
        disabled={!hasClosedBoundaries}
        onclick={actions.fill}
      >
        <ToolIcon name="fill" /><span>{tr('menu.fill')}</span><kbd>Ctrl+B</kbd>
      </button>
      <button
        role="menuitem"
        disabled={!hasClosedBoundaries}
        onclick={actions.hatch}
      >
        <ToolIcon name="hatch" /><span>{tr('menu.hatch')}</span><kbd>
          Ctrl+H
        </kbd>
      </button>
      <span class="context-menu-divider"></span>
      <button
        role="menuitem"
        disabled={!canCopy}
        onclick={() => actions.operation('linear')}
      >
        <ToolIcon name="duplicateLinear" /><span>
          {tr('tools.duplicateLinear')}
        </span>
      </button>
      <button
        role="menuitem"
        disabled={!canCopy}
        onclick={() => actions.operation('polar')}
      >
        <ToolIcon name="duplicatePolar" /><span>
          {tr('tools.duplicatePolar')}
        </span>
      </button>
      <button
        role="menuitem"
        disabled={!canCopy}
        onclick={() => actions.operation('offset')}
      >
        <ToolIcon name="offset" /><span>{tr('tools.offset')}</span>
      </button>
      <button
        role="menuitem"
        disabled={!canCopy}
        onclick={() => actions.operation('path')}
      >
        <ToolIcon name="copyPath" /><span>{tr('tools.copyPath')}</span>
      </button>
    {/if}
  {/if}
</div>
