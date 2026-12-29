<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';

  let {
    language,
    dimensionTextDraft = $bindable(),
    dimTolUpperDraft = $bindable(),
    dimTolLowerDraft = $bindable(),
    dimWidthDraft = $bindable(),
    showTolerances = true,
    showWidth = false,
    onapply,
  }: {
    language: Locale;
    dimensionTextDraft: string;
    dimTolUpperDraft: string;
    dimTolLowerDraft: string;
    dimWidthDraft: string;
    showTolerances?: boolean;
    showWidth?: boolean;
    onapply: () => void;
  } = $props();

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function onEnterKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      onapply();
    }
  }
</script>

<div class="context-hud" role="group" aria-label={tr('canvas.dimension')}>
  <label class="hud-field">
    <span>{tr('hud.text')}</span><input
      type="text"
      autocomplete="off"
      bind:value={dimensionTextDraft}
      aria-label={tr('hud.text')}
      onkeydown={onEnterKeydown}
    />
  </label>
  {#if showTolerances}
    <label class="hud-field">
      <span>{tr('hud.toleranceUpper')}</span><input
        type="text"
        inputmode="decimal"
        autocomplete="off"
        bind:value={dimTolUpperDraft}
        aria-label={tr('hud.toleranceUpper')}
        onkeydown={onEnterKeydown}
      />
    </label>
    <label class="hud-field">
      <span>{tr('hud.toleranceLower')}</span><input
        type="text"
        inputmode="decimal"
        autocomplete="off"
        bind:value={dimTolLowerDraft}
        aria-label={tr('hud.toleranceLower')}
        onkeydown={onEnterKeydown}
      />
    </label>
  {/if}
  {#if showWidth}
    <label class="hud-field">
      <span>{tr('hud.width')}</span><input
        type="text"
        inputmode="decimal"
        autocomplete="off"
        bind:value={dimWidthDraft}
        aria-label={tr('hud.width')}
        onkeydown={onEnterKeydown}
      />
    </label>
  {/if}
  <button class="hud-mode" onclick={onapply}>
    {tr('menu.apply')}
  </button>
  {#if showTolerances}
    <span class="hud-shortcut"># = {tr('hud.associative')}</span>
  {/if}
</div>
