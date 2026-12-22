<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import {
    DIMENSION_TOOLS,
    type ActiveTool,
    type DimensionTool,
  } from '../core/tools/ToolTypes';
  import { TOOL_SHORTCUTS, type ShortcutTool } from '../core/help/shortcuts';
  import ToolIcon from './ToolIcon.svelte';

  let {
    activeTool,
    canTransformSelection,
    language,
    onSelect,
    disabled = false,
  }: {
    activeTool: ActiveTool;
    canTransformSelection: boolean;
    language: Locale;
    onSelect: (tool: ActiveTool) => void;
    disabled?: boolean;
  } = $props();

  const isDimensionTool = (tool: ActiveTool) =>
    DIMENSION_TOOLS.includes(tool as DimensionTool);
  function label(tool: ActiveTool): string {
    const key = TOOL_SHORTCUTS[tool as ShortcutTool];
    const name = tr(`tools.${tool}` as TranslationKey);
    return key ? `${name} (${key})` : name;
  }

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<aside
  class={`toolrail${disabled ? ' disabled' : ''}`}
  aria-label={tr('canvas.drawingTools')}
>
  <button
    class={activeTool === 'select' ? 'tool active' : 'tool'}
    title={label('select')}
    aria-pressed={activeTool === 'select'}
    {disabled}
    onclick={() => onSelect('select')}
  >
    <ToolIcon name="select" />
  </button>
  <span class="divider"></span>
  <button
    class={activeTool === 'move' ? 'tool active' : 'tool'}
    title={label('move')}
    aria-label={tr('tools.move')}
    aria-pressed={activeTool === 'move'}
    disabled={disabled || !canTransformSelection}
    onclick={() => onSelect('move')}
  >
    <ToolIcon name="move" />
  </button>
  <button
    class={activeTool === 'copy' ? 'tool active' : 'tool'}
    title={label('copy')}
    aria-label={tr('tools.copy')}
    aria-pressed={activeTool === 'copy'}
    disabled={disabled || !canTransformSelection}
    onclick={() => onSelect('copy')}
  >
    <ToolIcon name="copy" />
  </button>
  <button
    class={activeTool === 'rotate' ? 'tool active' : 'tool'}
    title={label('rotate')}
    aria-label={tr('tools.rotate')}
    aria-pressed={activeTool === 'rotate'}
    disabled={disabled || !canTransformSelection}
    onclick={() => onSelect('rotate')}
  >
    <ToolIcon name="rotate" />
  </button>
  <button
    class={activeTool === 'mirror' ? 'tool active' : 'tool'}
    title={label('mirror')}
    aria-label={tr('tools.mirror')}
    aria-pressed={activeTool === 'mirror'}
    disabled={disabled || !canTransformSelection}
    onclick={() => onSelect('mirror')}
  >
    <ToolIcon name="mirror" />
  </button>
  <button
    class={activeTool === 'scale' ? 'tool active' : 'tool'}
    title={label('scale')}
    aria-label={tr('tools.scale')}
    aria-pressed={activeTool === 'scale'}
    disabled={disabled || !canTransformSelection}
    onclick={() => onSelect('scale')}
  >
    <ToolIcon name="scale" />
  </button>
  <span class="divider"></span>
  <button
    class={activeTool === 'line' ? 'tool active' : 'tool'}
    title={label('line')}
    aria-pressed={activeTool === 'line'}
    {disabled}
    onclick={() => onSelect('line')}
  >
    <ToolIcon name="line" />
  </button>
  <button
    class={activeTool === 'polyline' ? 'tool active' : 'tool'}
    title={label('polyline')}
    aria-pressed={activeTool === 'polyline'}
    {disabled}
    onclick={() => onSelect('polyline')}
  >
    <ToolIcon name="polyline" />
  </button>
  <button
    class={activeTool === 'rectangle' ? 'tool active' : 'tool'}
    title={label('rectangle')}
    aria-pressed={activeTool === 'rectangle'}
    {disabled}
    onclick={() => onSelect('rectangle')}
  >
    <ToolIcon name="rectangle" />
  </button>
  <button
    class={activeTool === 'circle' ? 'tool active' : 'tool'}
    title={label('circle')}
    aria-pressed={activeTool === 'circle'}
    {disabled}
    onclick={() => onSelect('circle')}
  >
    <ToolIcon name="circle" />
  </button>
  <button
    class={activeTool === 'arc' ? 'tool active' : 'tool'}
    title={label('arc')}
    aria-pressed={activeTool === 'arc'}
    {disabled}
    onclick={() => onSelect('arc')}
  >
    <ToolIcon name="arc" />
  </button>
  <span class="divider"></span>
  <button
    class={isDimensionTool(activeTool) ? 'tool active' : 'tool'}
    title={label('dimensionAuto')}
    aria-pressed={isDimensionTool(activeTool)}
    {disabled}
    onclick={() =>
      onSelect(isDimensionTool(activeTool) ? activeTool : 'dimensionAuto')}
  >
    <ToolIcon name="dimension" />
  </button>
  <button
    class={activeTool === 'trim' ? 'tool active' : 'tool'}
    title={label('trim')}
    aria-pressed={activeTool === 'trim'}
    {disabled}
    onclick={() => onSelect('trim')}
  >
    <ToolIcon name="trim" />
  </button>
</aside>

<style>
  .toolrail.disabled {
    opacity: 0.5;
    pointer-events: none;
  }
</style>
