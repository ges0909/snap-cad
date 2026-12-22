<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t, type Locale } from '../core/i18n';

  // Modal frame shared by all dialogs: opens and closes with `open`, has a
  // title row with a close button, and closes via Esc or the close buttons.
  let {
    open,
    onclose,
    language,
    title,
    class: className = 'keyboard-dialog',
    closeOnBackdrop = false,
    children,
    actions,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    title: string;
    class?: string;
    closeOnBackdrop?: boolean;
    children: Snippet;
    /** Footer buttons; the argument closes the dialog. */
    actions?: Snippet<[() => void]>;
  } = $props();

  const titleId = $props.id();
  let dialog = $state<HTMLDialogElement>();
  const close = () => dialog?.close();
  const closeLabel = $derived((void language, t('shortcuts.close')));

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  function onBackdropClick(event: MouseEvent) {
    if (!closeOnBackdrop || event.target !== dialog || !dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) dialog.close();
  }
</script>

<dialog
  bind:this={dialog}
  class={className}
  aria-labelledby={titleId}
  {onclose}
  onclick={onBackdropClick}
>
  <div class="keyboard-dialog-heading">
    <h2 id={titleId}>{title}</h2>
    <button
      class="keyboard-dialog-close"
      aria-label={closeLabel}
      title={closeLabel}
      onclick={close}
    >
      ×
    </button>
  </div>
  {@render children()}
  {#if actions}
    <div class="edit-objects-actions">
      {@render actions(close)}
      <button onclick={close}>{closeLabel}</button>
    </div>
  {/if}
</dialog>
