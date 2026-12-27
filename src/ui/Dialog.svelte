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
    footerCloseLabel,
    error,
    errorTone = 'warning',
    onenter,
    children,
    actions,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
    title: string;
    class?: string;
    closeOnBackdrop?: boolean;
    footerCloseLabel?: string;
    error?: string;
    errorTone?: 'warning' | 'danger';
    onenter?: () => void;
    children: Snippet;
    /** Footer buttons; the argument closes the dialog. */
    actions?: Snippet<[() => void]>;
  } = $props();

  const titleId = $props.id();
  let dialog = $state<HTMLDialogElement>();
  const close = () => dialog?.close();
  const closeLabel = $derived((void language, t('shortcuts.close')));
  const footerLabel = $derived(footerCloseLabel ?? closeLabel);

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

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !onenter || event.defaultPrevented) return;
    if (event.isComposing) return;
    const target = event.target;
    if (
      target instanceof HTMLButtonElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLInputElement &&
        ['button', 'submit', 'reset', 'checkbox', 'radio'].includes(
          target.type,
        ))
    )
      return;
    event.preventDefault();
    onenter();
  }
</script>

<dialog
  bind:this={dialog}
  class={className}
  aria-labelledby={titleId}
  {onclose}
  onclick={onBackdropClick}
  onkeydown={onKeydown}
>
  <div class="dialog-heading">
    <h2 id={titleId}>{title}</h2>
    <button
      type="button"
      class="dialog-close"
      aria-label={closeLabel}
      title={closeLabel}
      onclick={close}
    >
      ×
    </button>
  </div>
  <div class="dialog-body">
    {@render children()}
  </div>
  {#if error}
    <p
      class={`dialog-error${errorTone === 'danger' ? ' dialog-error-danger' : ''}`}
      role="alert"
    >
      {error}
    </p>
  {/if}
  {#if actions}
    <div class="dialog-actions">
      {@render actions(close)}
      <button type="button" onclick={close}>{footerLabel}</button>
    </div>
  {/if}
</dialog>
