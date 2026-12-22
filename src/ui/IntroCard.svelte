<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';

  let {
    language,
    onClose,
  }: {
    language: Locale;
    onClose: () => void;
  } = $props();

  const STEPS: readonly TranslationKey[] = [
    'intro.draw',
    'intro.exact',
    'intro.edit',
    'intro.dimension',
  ];

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }
</script>

<!-- Non-modal: the drawing stays usable while the card is open. -->
<div class="intro-card" role="dialog" aria-labelledby="intro-title">
  <h2 id="intro-title">{tr('intro.title')}</h2>
  <ol>
    {#each STEPS as step}
      <li>{tr(step)}</li>
    {/each}
  </ol>
  <p>{tr('intro.more')}</p>
  <button onclick={onClose}>{tr('intro.close')}</button>
</div>
