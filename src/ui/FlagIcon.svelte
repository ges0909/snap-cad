<script lang="ts">
  import type { Locale } from '../core/i18n';

  let { code }: { code: Locale } = $props();
</script>

<svg viewBox="0 0 24 16" width="24" height="16" aria-hidden="true">
  {#if code === 'de'}
    <rect width="24" height="5.34" fill="#000" />
    <rect y="5.33" width="24" height="5.34" fill="#dd0000" />
    <rect y="10.66" width="24" height="5.34" fill="#ffce00" />
  {:else if code === 'it'}
    <rect width="8" height="16" fill="#009246" />
    <rect x="8" width="8" height="16" fill="#fff" />
    <rect x="16" width="8" height="16" fill="#ce2b37" />
  {:else if code === 'en'}
    <rect width="24" height="16" fill="#fff" />
    {#each [0, 1, 2, 3, 4, 5, 6] as stripe}
      <rect y={stripe * 2.4616} width="24" height="1.2308" fill="#b22234" />
    {/each}
    <rect width="10.4" height="8.62" fill="#3c3b6e" />
    {#each [0, 1, 2] as row}
      {#each [0, 1, 2, 3] as column}
        <circle
          cx={1.6 + column * 2.4}
          cy={1.6 + row * 2.6}
          r="0.6"
          fill="#fff"
        />
      {/each}
    {/each}
  {:else}
    <rect width="24" height="16" fill="#9aa0a6" />
  {/if}
  <rect
    x="0.5"
    y="0.5"
    width="23"
    height="15"
    fill="none"
    stroke="currentColor"
    stroke-opacity="0.35"
  />
</svg>
