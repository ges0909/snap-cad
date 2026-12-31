<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { ActiveTool } from '../core/tools/ToolTypes';

  let {
    language,
    activeTool,
    dimensionRadialMode = $bindable(),
    dimensionRadialInside = $bindable(),
    trimRelimit = $bindable(),
    constructionInfinite = $bindable(),
    wallFlip,
    onToggleWallFlip,
  }: {
    language: Locale;
    activeTool: ActiveTool;
    dimensionRadialMode: 'radius' | 'diameter';
    dimensionRadialInside: boolean;
    trimRelimit: boolean;
    constructionInfinite: boolean;
    wallFlip: boolean;
    onToggleWallFlip: () => void;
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
  {#if activeTool === 'dimensionRadial'}
    <div class="hud-modes">
      <button
        class={['hud-mode', dimensionRadialMode === 'radius' && 'active']}
        aria-pressed={dimensionRadialMode === 'radius'}
        onclick={() => (dimensionRadialMode = 'radius')}
      >
        R
      </button>
      <button
        class={['hud-mode', dimensionRadialMode === 'diameter' && 'active']}
        aria-pressed={dimensionRadialMode === 'diameter'}
        onclick={() => (dimensionRadialMode = 'diameter')}
      >
        Ø
      </button>
      <button
        class={['hud-mode', !dimensionRadialInside && 'active']}
        aria-pressed={!dimensionRadialInside}
        onclick={() => (dimensionRadialInside = false)}
      >
        {tr('tools.radialOut')}
      </button>
      <button
        class={['hud-mode', dimensionRadialInside && 'active']}
        aria-pressed={dimensionRadialInside}
        onclick={() => (dimensionRadialInside = true)}
      >
        {tr('tools.radialIn')}
      </button>
    </div>
  {/if}
  {#if activeTool === 'trim'}
    <div class="hud-modes">
      <button
        class={['hud-mode', !trimRelimit && 'active']}
        aria-pressed={!trimRelimit}
        onclick={() => (trimRelimit = false)}
      >
        {tr('tools.trim')}
      </button>
      <button
        class={['hud-mode', trimRelimit && 'active']}
        aria-pressed={trimRelimit}
        onclick={() => (trimRelimit = true)}
      >
        {tr('tools.relimit')}
      </button>
    </div>
  {/if}
  {#if activeTool === 'constructionLine'}
    <div class="hud-modes">
      <button
        class={['hud-mode', constructionInfinite && 'active']}
        aria-pressed={constructionInfinite}
        onclick={() => (constructionInfinite = !constructionInfinite)}
      >
        {tr('tools.constructionInfinite')}
      </button>
    </div>
  {/if}
  {#if activeTool === 'smartWall'}
    <div class="hud-modes">
      <button
        class={['hud-mode', wallFlip && 'active']}
        aria-pressed={wallFlip}
        onclick={onToggleWallFlip}
      >
        {tr('tools.smartWallFlip')}
      </button>
    </div>
  {/if}
</div>
