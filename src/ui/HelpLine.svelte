<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import {
    highlightStates,
    isKeyGesture,
    modifierKeys,
    type HeldModifiers,
    type HelpItem,
  } from '../core/help/gestures';

  let {
    items,
    held,
    language,
  }: {
    items: readonly HelpItem[];
    held: HeldModifiers;
    language: Locale;
  } = $props();

  let states = $derived(highlightStates(items, held));

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<div class="canvas-message help-line">
  {#each items as item, index (index)}
    {#if index > 0}<span class="help-separator" aria-hidden="true">·</span>{/if}
    <span class={['help-item', states[index]]}>
      {#each modifierKeys(item) as key}<kbd>
          {key}
        </kbd>+{/each}{#if isKeyGesture(item.gesture)}<kbd>
          {tr(`help.gesture.${item.gesture}` as TranslationKey)}
        </kbd>{:else}<span class="help-gesture">
          {tr(`help.gesture.${item.gesture}` as TranslationKey)}
        </span>{/if}: {tr(item.action)}
    </span>
  {/each}
</div>
