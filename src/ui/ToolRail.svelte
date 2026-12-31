<script lang="ts">
  import { tick } from 'svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import {
    DIMENSION_TOOLS,
    isBaselineDimensionTool,
    isChainDimensionTool,
    type ActiveTool,
  } from '../core/tools/ToolTypes';
  import type {
    ArcMode,
    CircleMode,
    EllipseMode,
  } from '../core/tools/DrawingToolMachine';
  import { TOOL_SHORTCUTS, type ShortcutTool } from '../core/help/shortcuts';
  import ToolIcon from './ToolIcon.svelte';

  type OperationKind = 'linear' | 'polar' | 'offset' | 'path';
  type RailIcon =
    | 'select'
    | 'eyeDropper'
    | 'tracer'
    | 'measure'
    | 'text'
    | 'symbol'
    | 'zoomIn'
    | 'line'
    | 'polyline'
    | 'midPointLine'
    | 'constructionLine'
    | 'smartWall'
    | 'parallelLine'
    | 'rectangle'
    | 'circle'
    | 'circleOpposite'
    | 'circle3Point'
    | 'circleTangent'
    | 'ellipse'
    | 'ellipseCenter2Point'
    | 'ellipseOppositeCorner'
    | 'ellipseCenter3Point'
    | 'ellipseCorner3Point'
    | 'polygonInscribed'
    | 'polygonCircumscribed'
    | 'parallelogram'
    | 'arc'
    | 'arc3Point'
    | 'arcTangent'
    | 'dimension'
    | 'dimensionHorizontalBaseline'
    | 'dimensionVerticalBaseline'
    | 'dimensionHorizontalChain'
    | 'dimensionVerticalChain'
    | 'dimensionObliqueBaseline'
    | 'dimensionObliqueChain'
    | 'dimensionPerpendicularBaseline'
    | 'dimensionPerpendicularChain'
    | 'dimensionHorizontalOrdinate'
    | 'dimensionVerticalOrdinate'
    | 'dimensionPerpendicularOrdinate'
    | 'trim'
    | 'cornerTrim'
    | 'split'
    | 'extend'
    | 'fillet'
    | 'chamfer'
    | 'chamferAngular'
    | 'move'
    | 'copy'
    | 'rotate'
    | 'mirror'
    | 'scale'
    | 'stretch'
    | 'duplicateLinear'
    | 'duplicatePolar'
    | 'offset'
    | 'copyPath';
  type RailEntry = {
    id: string;
    icon: RailIcon;
    label: TranslationKey;
    section?: TranslationKey;
    tool?: ActiveTool;
    operation?: OperationKind;
    arcMode?: ArcMode;
    circleMode?: CircleMode;
    ellipseMode?: EllipseMode;
    allowsLocked?: boolean;
  };
  type RailGroup = {
    id: string;
    label: TranslationKey;
    entries: readonly RailEntry[];
    mainEntry?: RailEntry;
    requiresSelection?: boolean;
  };

  const toolEntry = (tool: ActiveTool, icon: RailIcon): RailEntry => ({
    id: tool,
    tool,
    icon,
    label: `tools.${tool}` as TranslationKey,
  });
  const operationEntry = (
    operation: OperationKind,
    icon: RailIcon,
    label: TranslationKey,
  ): RailEntry => ({
    id: operation,
    operation,
    icon,
    label,
    allowsLocked: true,
  });
  const arcModeEntry = (
    mode: ArcMode,
    icon: RailIcon,
    label: TranslationKey,
  ): RailEntry => ({
    id: `arc-${mode}`,
    arcMode: mode,
    icon,
    label,
  });
  const circleModeEntry = (
    mode: CircleMode,
    icon: RailIcon,
    label: TranslationKey,
  ): RailEntry => ({
    id: `circle-${mode}`,
    circleMode: mode,
    icon,
    label,
  });
  const ellipseModeEntry = (
    mode: EllipseMode,
    icon: RailIcon,
    label: TranslationKey,
  ): RailEntry => ({
    id: `ellipse-${mode}`,
    ellipseMode: mode,
    icon,
    label,
  });

  // Keep the Graphite order; unavailable Graphite tools are not rendered as
  // non-functional buttons.
  const GROUPS: readonly RailGroup[] = [
    {
      id: 'select',
      label: 'tools.select',
      entries: [
        toolEntry('select', 'select'),
        toolEntry('selectLine', 'line'),
        toolEntry('selectPolygon', 'polyline'),
        toolEntry('tracer', 'tracer'),
        toolEntry('eyeDropper', 'eyeDropper'),
      ],
    },
    {
      id: 'line',
      label: 'tools.line',
      entries: [
        toolEntry('line', 'line'),
        toolEntry('midPointLine', 'midPointLine'),
        toolEntry('polyline', 'polyline'),
        toolEntry('constructionLine', 'constructionLine'),
        toolEntry('parallelLine', 'parallelLine'),
        toolEntry('smartWall', 'smartWall'),
      ],
    },
    {
      id: 'arc',
      label: 'tools.arc',
      mainEntry: toolEntry('arc', 'arc'),
      entries: [
        arcModeEntry('center', 'arc', 'tools.arcCenter'),
        arcModeEntry('threePoint', 'arc3Point', 'tools.arc3Point'),
        arcModeEntry('tangent', 'arcTangent', 'tools.arcTangent'),
      ],
    },
    {
      id: 'circle',
      label: 'tools.circle',
      mainEntry: toolEntry('circle', 'circle'),
      entries: [
        circleModeEntry('center', 'circle', 'tools.circleCenter'),
        circleModeEntry('opposite', 'circleOpposite', 'tools.circleOpposite'),
        circleModeEntry('threePoint', 'circle3Point', 'tools.circle3Point'),
        circleModeEntry('tangent', 'circleTangent', 'tools.circleTangent'),
      ],
    },
    {
      id: 'ellipse',
      label: 'tools.ellipse',
      mainEntry: toolEntry('ellipse', 'ellipse'),
      entries: [
        ellipseModeEntry(
          'center2Point',
          'ellipseCenter2Point',
          'tools.ellipseCenter2Point',
        ),
        ellipseModeEntry(
          'oppositeCorner',
          'ellipseOppositeCorner',
          'tools.ellipseOppositeCorner',
        ),
        ellipseModeEntry(
          'center3Point',
          'ellipseCenter3Point',
          'tools.ellipseCenter3Point',
        ),
        ellipseModeEntry(
          'corner3Point',
          'ellipseCorner3Point',
          'tools.ellipseCorner3Point',
        ),
      ],
    },
    {
      id: 'polygon',
      label: 'toolGroups.polygon',
      entries: [
        toolEntry('rectangle', 'rectangle'),
        toolEntry('parallelogram', 'parallelogram'),
        toolEntry('polygonInscribed', 'polygonInscribed'),
        toolEntry('polygonCircumscribed', 'polygonCircumscribed'),
      ],
    },
    {
      id: 'text',
      label: 'tools.text',
      entries: [toolEntry('text', 'text')],
    },
    {
      id: 'symbol',
      label: 'tools.symbol',
      entries: [toolEntry('symbol', 'symbol')],
    },
    {
      id: 'dimension',
      label: 'toolGroups.dimensions',
      entries: DIMENSION_TOOLS.map((tool) =>
        toolEntry(
          tool,
          isBaselineDimensionTool(tool) || isChainDimensionTool(tool)
            ? tool
            : 'dimension',
        ),
      ),
    },
    // Graphite order: Fillet and Chamfer tools sit before the Trim tools.
    {
      id: 'filletChamfer',
      label: 'toolGroups.filletChamfer',
      entries: [
        toolEntry('fillet', 'fillet'),
        toolEntry('chamfer', 'chamfer'),
        toolEntry('chamferAngular', 'chamferAngular'),
      ],
    },
    {
      id: 'trim',
      label: 'toolGroups.trim',
      entries: [
        toolEntry('trim', 'trim'),
        toolEntry('cornerTrim', 'cornerTrim'),
        toolEntry('split', 'split'),
        toolEntry('extend', 'extend'),
      ],
    },
    {
      id: 'transform',
      label: 'toolGroups.transformDuplicate',
      requiresSelection: true,
      entries: [
        {
          ...toolEntry('move', 'move'),
          section: 'toolGroups.transformation',
        },
        toolEntry('rotate', 'rotate'),
        toolEntry('scale', 'scale'),
        toolEntry('stretch', 'stretch'),
        toolEntry('mirror', 'mirror'),
        {
          ...toolEntry('copy', 'copy'),
          label: 'tools.copySnapCad',
          allowsLocked: true,
        },
        {
          ...operationEntry(
            'linear',
            'duplicateLinear',
            'tools.duplicateLinear',
          ),
          section: 'toolGroups.duplication',
        },
        operationEntry('polar', 'duplicatePolar', 'tools.duplicatePolar'),
        operationEntry('path', 'copyPath', 'tools.copyPath'),
        operationEntry('offset', 'offset', 'tools.offset'),
      ],
    },
    // Graphite 13-4, Measuring Tool: inquiry only, never creates entities.
    {
      id: 'measure',
      label: 'tools.measure',
      entries: [toolEntry('measure', 'measure')],
    },
    // Graphite 13-2, Zoom tools / magnifying glass: click zooms by a factor,
    // dragging a box fits that area; Ctrl/Alt reverses the direction.
    {
      id: 'zoom',
      label: 'tools.zoom',
      entries: [toolEntry('zoom', 'zoomIn')],
    },
  ];

  let {
    activeTool,
    canTransformSelection,
    canCopySelection,
    canMoveSelection,
    canCopyMoveSelection,
    language,
    arcMode,
    circleMode,
    ellipseMode,
    onSelect,
    onSelectAll,
    onOperation,
    onArcModeChange,
    onCircleModeChange,
    onEllipseModeChange,
    disabled = false,
  }: {
    activeTool: ActiveTool;
    canTransformSelection: boolean;
    canCopySelection: boolean;
    canMoveSelection: boolean;
    canCopyMoveSelection: boolean;
    language: Locale;
    arcMode: ArcMode;
    circleMode: CircleMode;
    ellipseMode: EllipseMode;
    onSelect: (tool: ActiveTool) => void;
    onSelectAll: () => void;
    onOperation: (kind: OperationKind) => void;
    onArcModeChange: (mode: ArcMode) => void;
    onCircleModeChange: (mode: CircleMode) => void;
    onEllipseModeChange: (mode: EllipseMode) => void;
    disabled?: boolean;
  } = $props();

  let railEl = $state<HTMLElement>();
  let subpaletteEl = $state<HTMLDivElement>();
  let openGroupId = $state<string | null>(null);
  let lastSelected = $state<Record<string, string>>({});
  let subpalettePosition = $state({ left: 0, top: 0 });

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function shortcut(entry: RailEntry): string | undefined {
    return entry.tool ? TOOL_SHORTCUTS[entry.tool as ShortcutTool] : undefined;
  }

  function entryLabel(entry: RailEntry): string {
    const name = tr(entry.label);
    const key = shortcut(entry);
    return key ? `${name} (${key})` : name;
  }

  function groupButtonLabel(group: RailGroup): string {
    const entry = entryLabel(currentEntry(group));
    return group.id === 'transform' ? `${tr(group.label)}: ${entry}` : entry;
  }

  function currentEntry(group: RailGroup): RailEntry {
    const arcModeEntry = group.entries.find(
      (entry) => entry.arcMode === arcMode,
    );
    if (arcModeEntry) return arcModeEntry;
    const circleModeEntry = group.entries.find(
      (entry) => entry.circleMode === circleMode,
    );
    if (circleModeEntry) return circleModeEntry;
    const ellipseModeEntry = group.entries.find(
      (entry) => entry.ellipseMode === ellipseMode,
    );
    if (ellipseModeEntry) return ellipseModeEntry;
    if (group.mainEntry) return group.mainEntry;
    return (
      group.entries.find((entry) => entry.tool === activeTool) ??
      group.entries.find((entry) => entry.id === lastSelected[group.id]) ??
      group.entries[0]!
    );
  }

  function isGroupActive(group: RailGroup): boolean {
    return (
      group.mainEntry?.tool === activeTool ||
      currentEntry(group).tool === activeTool
    );
  }

  // One rule: an entry is highlighted only while it is the running state.
  // Operations are one-shot commands and never highlighted; the group button
  // icon keeps showing the last used entry via currentEntry.
  function isEntryActive(group: RailGroup, entry: RailEntry): boolean {
    if (entry.operation) return false;
    if (!isGroupActive(group)) return false;
    if (entry.arcMode) return entry.arcMode === arcMode;
    if (entry.circleMode) return entry.circleMode === circleMode;
    if (entry.ellipseMode) return entry.ellipseMode === ellipseMode;
    return entry.tool === activeTool;
  }

  function groupDisabled(group: RailGroup): boolean {
    return (
      disabled ||
      (group.requiresSelection === true &&
        !canTransformSelection &&
        !canCopySelection &&
        !canMoveSelection &&
        !canCopyMoveSelection)
    );
  }

  function entryDisabled(group: RailGroup, entry: RailEntry): boolean {
    if (groupDisabled(group)) return true;
    if (group.requiresSelection !== true) return false;
    if (entry.tool === 'move') return !canMoveSelection;
    if (entry.tool === 'copy') return !canCopyMoveSelection;
    return entry.allowsLocked ? !canCopySelection : !canTransformSelection;
  }

  function focusGroup(groupId: string): void {
    railEl
      ?.querySelector<HTMLButtonElement>(
        `[data-group="${groupId}"] .group-tool`,
      )
      ?.focus();
  }

  function selectEntry(group: RailGroup, entry: RailEntry): void {
    if (entryDisabled(group, entry)) return;
    openGroupId = null;
    if (entry.tool) lastSelected[group.id] = entry.id;
    if (entry.arcMode) {
      onArcModeChange(entry.arcMode);
      onSelect('arc');
    } else if (entry.circleMode) {
      onCircleModeChange(entry.circleMode);
      onSelect('circle');
    } else if (entry.ellipseMode) {
      onEllipseModeChange(entry.ellipseMode);
      onSelect('ellipse');
    } else if (entry.tool) onSelect(entry.tool);
    else if (entry.operation) onOperation(entry.operation);
    if (entry.tool || entry.arcMode || entry.circleMode || entry.ellipseMode)
      focusGroup(group.id);
  }

  async function showSubpalette(
    group: RailGroup,
    trigger: HTMLElement,
  ): Promise<void> {
    if (
      groupDisabled(group) ||
      group.entries.length < 2 ||
      group.entries.every((entry) => entryDisabled(group, entry))
    )
      return;
    const rect = trigger.getBoundingClientRect();
    const estimatedMenuHeight = group.entries.length * 36 + 42;
    subpalettePosition = {
      left: Math.max(4, Math.min(rect.right + 6, window.innerWidth - 240)),
      top: Math.max(
        4,
        Math.min(rect.top, window.innerHeight - estimatedMenuHeight - 4),
      ),
    };
    openGroupId = group.id;
    await tick();
    const menuWidth = subpaletteEl?.offsetWidth ?? 240;
    const menuHeight = subpaletteEl?.offsetHeight ?? estimatedMenuHeight;
    subpalettePosition = {
      left: Math.max(
        4,
        Math.min(rect.right + 6, window.innerWidth - menuWidth - 4),
      ),
      top: Math.max(4, Math.min(rect.top, window.innerHeight - menuHeight - 4)),
    };
    subpaletteEl
      ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
      ?.focus();
  }

  function toggleGroup(group: RailGroup, event: MouseEvent): void {
    if (groupDisabled(group)) return;
    if (group.entries.length === 1) {
      selectEntry(group, group.entries[0]!);
      return;
    }
    // Graphite guide, "Tool Subpalettes": clicking the displayed tool selects
    // it directly; the corner arrow opens the subpalette.
    if ((event.target as HTMLElement).closest('.subpalette-arrow')) {
      if (openGroupId === group.id) {
        openGroupId = null;
        return;
      }
      void showSubpalette(group, event.currentTarget as HTMLElement);
      return;
    }
    // Already the running state: re-clicking must not reset the operation
    // (selectEntry -> chooseTool clears chains, dimension points, drags).
    const entry = currentEntry(group);
    if (entryDisabled(group, entry)) {
      void showSubpalette(group, event.currentTarget as HTMLElement);
      return;
    }
    if (isEntryActive(group, entry)) return;
    selectEntry(group, entry);
  }

  function doubleClickGroup(group: RailGroup, event: MouseEvent): void {
    if (group.id !== 'select' || currentEntry(group).tool !== 'select') return;
    event.preventDefault();
    onSelectAll();
  }

  function onMainKeydown(event: KeyboardEvent, group: RailGroup): void {
    if (event.key !== 'ArrowDown' || group.entries.length < 2) return;
    event.preventDefault();
    event.stopPropagation();
    void showSubpalette(group, event.currentTarget as HTMLElement);
  }

  function onSubpaletteKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    event.stopPropagation();
    const items = [
      ...(subpaletteEl?.querySelectorAll<HTMLButtonElement>(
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

  function onRailKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !openGroupId) return;
    event.preventDefault();
    event.stopPropagation();
    const groupId = openGroupId;
    openGroupId = null;
    focusGroup(groupId);
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (!openGroupId) return;
    const target = event.target;
    if (target && railEl?.contains(target as Node)) return;
    openGroupId = null;
  }

  $effect(() => {
    openGroupId = null;
    const group = GROUPS.find((candidate) =>
      candidate.entries.some((entry) => entry.tool === activeTool),
    );
    if (group && lastSelected[group.id] !== activeTool) {
      lastSelected[group.id] = activeTool;
    }
  });
</script>

<svelte:window onpointerdown={onWindowPointerDown} />

<div
  bind:this={railEl}
  class={`toolrail${disabled ? ' disabled' : ''}`}
  role="toolbar"
  tabindex="0"
  aria-label={tr('canvas.drawingTools')}
  aria-orientation="vertical"
  onkeydown={onRailKeydown}
>
  {#each GROUPS as group (group.id)}
    <div class="tool-group" data-group={group.id}>
      <button
        class={`tool group-tool${isGroupActive(group) ? ' active' : ''}`}
        title={groupButtonLabel(group)}
        aria-label={groupButtonLabel(group)}
        aria-pressed={isGroupActive(group)}
        aria-haspopup={group.entries.length > 1 ? 'menu' : undefined}
        aria-expanded={group.entries.length > 1
          ? openGroupId === group.id
          : undefined}
        data-tool={group.mainEntry?.id ?? currentEntry(group).id}
        disabled={groupDisabled(group)}
        onclick={(event) => toggleGroup(group, event)}
        ondblclick={(event) => doubleClickGroup(group, event)}
        onkeydown={(event) => onMainKeydown(event, group)}
      >
        <ToolIcon name={currentEntry(group).icon} />
        {#if group.entries.length > 1}
          <span class="subpalette-arrow" aria-hidden="true">
            <ToolIcon name="triangleDown" />
          </span>
        {/if}
      </button>
      {#if openGroupId === group.id}
        <div
          bind:this={subpaletteEl}
          class="subpalette"
          role="menu"
          tabindex="-1"
          aria-label={tr(group.label)}
          style={`left:${subpalettePosition.left}px;top:${subpalettePosition.top}px`}
          onkeydown={onSubpaletteKeydown}
        >
          <div class="subpalette-title" aria-hidden="true">
            {tr(group.label)}
          </div>
          {#each group.entries as entry (entry.id)}
            {#if entry.section}
              <div
                class="subpalette-section"
                role="separator"
                aria-label={tr(entry.section)}
              >
                {tr(entry.section)}
              </div>
            {/if}
            <button
              class={isEntryActive(group, entry)
                ? 'subpalette-item active'
                : 'subpalette-item'}
              role="menuitem"
              title={entryLabel(entry)}
              data-tool={entry.id}
              disabled={entryDisabled(group, entry)}
              onclick={() => selectEntry(group, entry)}
            >
              <ToolIcon name={entry.icon} /><span>{tr(entry.label)}</span>
              {#if shortcut(entry)}<kbd>{shortcut(entry)}</kbd>{/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .tool-group {
    position: relative;
    display: grid;
    place-items: center;
  }

  .group-tool {
    position: relative;
  }

  .group-tool.active {
    background: var(--sl-surface-active);
    color: var(--sl-accent);
  }

  .group-tool.active :global(svg) {
    color: var(--sl-accent);
  }

  .subpalette-arrow {
    position: absolute;
    right: 0;
    bottom: 0;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
  }

  .subpalette-arrow :global(svg) {
    width: var(--sl-triangle-size);
    height: var(--sl-triangle-size);
    /* Shared down-triangle, rotated to point right at the subpalette. */
    transform: rotate(-90deg);
  }

  .subpalette {
    position: fixed;
    z-index: 20;
    display: grid;
    min-width: 220px;
    max-width: calc(100vw - 8px);
    max-height: calc(100vh - 8px);
    overflow-y: auto;
    padding: var(--sl-space-5);
    border: 1px solid var(--sl-border-strong);
    border-radius: 10px;
    background: var(--sl-bg-elevated);
    color: var(--sl-text-primary);
    box-shadow: 0 16px 50px var(--sl-shadow);
    font-size: var(--sl-menu-font-size);
  }

  .subpalette-title {
    margin-bottom: var(--sl-space-4);
    padding: var(--sl-space-4) var(--sl-space-5) var(--sl-space-5);
    border-bottom: 1px solid var(--sl-border);
    color: var(--sl-text-muted);
    font-size: var(--sl-menu-font-size);
    font-weight: 600;
  }

  .subpalette-item {
    display: flex;
    align-items: center;
    gap: var(--sl-space-9);
    min-height: var(--sl-menu-item-height);
    padding: var(--sl-space-5) var(--sl-space-9);
    border-color: transparent;
    border-radius: 4px;
    background: transparent;
    text-align: left;
    font-size: var(--sl-menu-font-size);
  }

  .subpalette-item :global(svg) {
    width: 18px;
    height: 18px;
    flex: none;
  }

  .subpalette-item kbd {
    margin-left: auto;
  }

  .subpalette-item.active {
    background: var(--sl-surface-active);
  }

  .subpalette-section {
    margin: var(--sl-space-4) var(--sl-space-5) var(--sl-space-2);
    color: var(--sl-text-muted);
    font-size: var(--sl-menu-font-size);
    font-weight: 600;
  }

  .toolrail.disabled {
    opacity: 0.5;
    pointer-events: none;
  }
</style>
