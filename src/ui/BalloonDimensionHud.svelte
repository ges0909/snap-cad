<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';

  let {
    language,
    textDraft = $bindable(),
    widthDraft = $bindable(),
    onapply,
  }: {
    language: Locale;
    textDraft: string;
    widthDraft: string;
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
      bind:value={textDraft}
      aria-label={tr('hud.text')}
      onkeydown={onEnterKeydown}
    />
  </label>
  <label class="hud-field">
    <span>{tr('hud.width')}</span><input
      type="text"
      inputmode="decimal"
      autocomplete="off"
      bind:value={widthDraft}
      aria-label={tr('hud.width')}
      onkeydown={onEnterKeydown}
    />
  </label>
  <button class="hud-mode" onclick={onapply}>
    {tr('menu.apply')}
  </button>
</div>
