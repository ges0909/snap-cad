<script lang="ts">
  import { tick } from 'svelte';
  import type { Locale } from '../core/i18n';
  import FlagIcon from './FlagIcon.svelte';
  import { nextMenuIndex } from './menuNavigation';

  let {
    value,
    options,
    label,
    onChange,
  }: {
    value: Locale;
    options: readonly { code: Locale; name: string }[];
    label: string;
    onChange: (code: Locale) => void;
  } = $props();

  let open = $state(false);
  let activeIndex = $state(0);
  let root = $state<HTMLDivElement>();
  let trigger = $state<HTMLButtonElement>();
  let list = $state<HTMLUListElement>();
  let current = $derived(
    options.find((option) => option.code === value) ?? options[0]!,
  );

  async function show() {
    activeIndex = Math.max(
      0,
      options.findIndex((option) => option.code === value),
    );
    open = true;
    await tick();
    list?.focus();
  }
  function close(refocus = true) {
    open = false;
    if (refocus) trigger?.focus();
  }
  function choose(code: Locale) {
    onChange(code);
    close();
  }
  function onListKeydown(event: KeyboardEvent) {
    if (event.key === 'Tab') return close(false);
    const next = nextMenuIndex(event.key, activeIndex, options.length);
    if (next !== null) activeIndex = next;
    else if (event.key === 'Enter' || event.key === ' ')
      choose(options[activeIndex]!.code);
    else if (event.key === 'Escape') close();
    else return;
    // Keep the dialog and App's window keydown from also handling these keys.
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<div
  class="language-menu"
  bind:this={root}
  onfocusout={(event) => {
    if (open && !root?.contains(event.relatedTarget as Node | null))
      open = false;
  }}
>
  <button
    bind:this={trigger}
    class="language-trigger"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label={`${label}: ${current.name}`}
    onclick={() => (open ? close() : show())}
    onkeydown={(event) => {
      if (event.key === 'ArrowDown' && !open) {
        event.preventDefault();
        void show();
      }
    }}
  >
    <FlagIcon code={current.code} /><span>{current.name}</span><span
      class="menu-chevron"
      aria-hidden="true"
    >
      ⌄
    </span>
  </button>
  {#if open}
    <ul
      bind:this={list}
      class="language-list"
      role="listbox"
      tabindex="-1"
      aria-label={label}
      aria-activedescendant={`language-option-${options[activeIndex]!.code}`}
      onkeydown={onListKeydown}
    >
      {#each options as option, index (option.code)}
        <!-- Keys are handled on the listbox (aria-activedescendant); the option is only a pointer target. -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id={`language-option-${option.code}`}
          class={{ 'language-option': true, active: index === activeIndex }}
          role="option"
          tabindex="-1"
          aria-selected={option.code === value}
          onmouseenter={() => (activeIndex = index)}
          onclick={() => choose(option.code)}
        >
          <FlagIcon code={option.code} /><span>{option.name}</span>
        </li>
      {/each}
    </ul>
  {/if}
</div>
