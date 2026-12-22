<script lang="ts">
  import { tick } from 'svelte';
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import { nextGridIndex } from './menuNavigation';

  // Standard CAD colours; the first entry is the layer default that follows the theme.
  const PALETTE = [
    '#e2e8f0',
    '#ff0000',
    '#ffff00',
    '#00ff00',
    '#00ffff',
    '#0000ff',
    '#ff00ff',
    '#ffffff',
    '#808080',
    '#000000',
  ] as const;
  const COLUMNS = 5;
  const PANEL_HEIGHT = 110;
  const PANEL_WIDTH = 150;

  let {
    value,
    label,
    language,
    variant = 'field',
    onChange,
    onOpen,
  }: {
    value: string;
    label: string;
    language: Locale;
    variant?: 'field' | 'dot';
    onChange: (color: string) => void;
    onOpen?: () => void;
  } = $props();

  let open = $state(false);
  let activeIndex = $state(0);
  let panelStyle = $state('');
  let root = $state<HTMLDivElement>();
  let trigger = $state<HTMLButtonElement>();
  let list = $state<HTMLUListElement>();
  let native = $state<HTMLInputElement>();
  const uid = $props.id();
  // Index PALETTE.length is the "custom colour" entry.
  const customIndex = PALETTE.length;

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  async function show() {
    const bounds = trigger!.getBoundingClientRect();
    const left = Math.max(
      4,
      Math.min(bounds.left, window.innerWidth - PANEL_WIDTH - 4),
    );
    const below = bounds.bottom + PANEL_HEIGHT + 8 <= window.innerHeight;
    panelStyle = below
      ? `left:${left}px;top:${bounds.bottom + 4}px`
      : `left:${left}px;bottom:${window.innerHeight - bounds.top + 4}px`;
    const current = PALETTE.findIndex((color) => color === value.toLowerCase());
    activeIndex = Math.max(0, current);
    open = true;
    onOpen?.();
    await tick();
    list?.focus();
  }
  function close(refocus = true) {
    open = false;
    if (refocus) trigger?.focus();
  }
  function choose(index: number) {
    if (index === customIndex) {
      // The native input stays mounted so its change event survives the popup closing.
      close(false);
      if (native?.showPicker) native.showPicker();
      else native?.click();
      return;
    }
    onChange(PALETTE[index]!);
    close();
  }
  function onListKeydown(event: KeyboardEvent) {
    if (event.key === 'Tab') return close(false);
    const next = nextGridIndex(
      event.key,
      activeIndex,
      PALETTE.length + 1,
      COLUMNS,
    );
    if (next !== null) activeIndex = next;
    else if (event.key === 'Enter' || event.key === ' ') choose(activeIndex);
    else if (event.key === 'Escape') close();
    else return;
    // Keep the dialog and App's window keydown from also handling these keys.
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<div
  class="color-select"
  bind:this={root}
  onfocusout={(event) => {
    if (open && !root?.contains(event.relatedTarget as Node | null))
      open = false;
  }}
>
  <button
    bind:this={trigger}
    class={['color-trigger', variant]}
    style={`background:${value}`}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label={`${label}: ${value}`}
    title={label}
    onclick={() => (open ? close() : show())}
    onkeydown={(event) => {
      if (event.key === 'ArrowDown' && !open) {
        event.preventDefault();
        void show();
      }
    }}
  ></button>
  <input
    bind:this={native}
    class="color-native"
    type="color"
    tabindex="-1"
    aria-hidden="true"
    {value}
    onchange={(event) => onChange(event.currentTarget.value)}
  />
  {#if open}
    <ul
      bind:this={list}
      class="color-list"
      style={panelStyle}
      role="listbox"
      tabindex="-1"
      aria-label={label}
      aria-activedescendant={`${uid}-${activeIndex}`}
      onkeydown={onListKeydown}
    >
      {#each PALETTE as color, index (color)}
        <!-- Keys are handled on the listbox (aria-activedescendant); options are only pointer targets. -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id={`${uid}-${index}`}
          class={{ 'color-option': true, active: index === activeIndex }}
          style={`background:${color}`}
          role="option"
          tabindex="-1"
          aria-selected={color === value.toLowerCase()}
          aria-label={color}
          title={color}
          onmouseenter={() => (activeIndex = index)}
          onclick={() => choose(index)}
        ></li>
      {/each}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id={`${uid}-${customIndex}`}
        class={{ 'color-custom': true, active: activeIndex === customIndex }}
        role="option"
        tabindex="-1"
        aria-selected="false"
        onmouseenter={() => (activeIndex = customIndex)}
        onclick={() => choose(customIndex)}
      >
        {tr('colors.custom')}
      </li>
    </ul>
  {/if}
</div>
