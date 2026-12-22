<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import { DIMENSION_TOOLS, type ActiveTool } from '../core/tools/ToolTypes';

  let {
    language,
    activeTool,
    isDimensionTool,
    dimensionRadialMode = $bindable(),
    trimRelimit = $bindable(),
    arcCounterClockwise,
    onArcDirectionChange,
    onChooseTool,
  }: {
    language: Locale;
    activeTool: ActiveTool;
    isDimensionTool: boolean;
    dimensionRadialMode: 'radius' | 'diameter';
    trimRelimit: boolean;
    arcCounterClockwise: boolean;
    onArcDirectionChange: (ccw: boolean) => void;
    onChooseTool: (tool: ActiveTool) => void;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<div
  class="context-hud"
  role="group"
  aria-label={tr(`tools.${activeTool}` as 'tools.line')}
>
  {#if isDimensionTool}
    <div class="hud-modes">
      {#each DIMENSION_TOOLS as tool}
        <button
          class={activeTool === tool ? 'hud-mode active' : 'hud-mode'}
          aria-pressed={activeTool === tool}
          onclick={() => onChooseTool(tool)}
        >
          {tr(`tools.${tool}` as TranslationKey)}
        </button>
      {/each}
    </div>
    {#if activeTool === 'dimensionRadial'}
      <div class="hud-modes">
        <button
          class={dimensionRadialMode === 'radius'
            ? 'hud-mode active'
            : 'hud-mode'}
          aria-pressed={dimensionRadialMode === 'radius'}
          onclick={() => (dimensionRadialMode = 'radius')}
        >
          R
        </button>
        <button
          class={dimensionRadialMode === 'diameter'
            ? 'hud-mode active'
            : 'hud-mode'}
          aria-pressed={dimensionRadialMode === 'diameter'}
          onclick={() => (dimensionRadialMode = 'diameter')}
        >
          Ø
        </button>
      </div>
    {/if}
  {:else}
    {#if activeTool === 'trim'}
      <div class="hud-modes">
        <button
          class={!trimRelimit ? 'hud-mode active' : 'hud-mode'}
          aria-pressed={!trimRelimit}
          onclick={() => (trimRelimit = false)}
        >
          {tr('tools.trim')}
        </button>
        <button
          class={trimRelimit ? 'hud-mode active' : 'hud-mode'}
          aria-pressed={trimRelimit}
          onclick={() => (trimRelimit = true)}
        >
          {tr('tools.relimit')}
        </button>
      </div>
    {/if}
    {#if activeTool === 'arc'}
      <div class="hud-modes">
        <button
          class={arcCounterClockwise ? 'hud-mode active' : 'hud-mode'}
          aria-pressed={arcCounterClockwise}
          onclick={() => onArcDirectionChange(true)}
        >
          {tr('hud.ccw')}
        </button>
        <button
          class={!arcCounterClockwise ? 'hud-mode active' : 'hud-mode'}
          aria-pressed={!arcCounterClockwise}
          onclick={() => onArcDirectionChange(false)}
        >
          {tr('hud.cw')}
        </button>
      </div>
    {/if}
  {/if}
</div>
