<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t, type Locale } from '../core/i18n';
  import ToolIcon from './ToolIcon.svelte';

  // Modal frame shared by all dialogs: opens and closes with `open`, has a
  // title row with a close button, and closes via Esc, the close button or a
  // click outside the dialog box (the backdrop).
  let {
    open,
    onclose,
    language,
    title,
    class: className = 'modal-dialog',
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
  const footerLabel = $derived((void language, t('shortcuts.cancel')));

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  // A press on the backdrop targets the dialog element itself; a press inside
  // the dialog box (including its padding) stays inside the bounding rect.
  // Listen on pointerdown, not click: a drag that starts inside and ends
  // outside must not close the dialog and discard the entry.
  function onBackdropPointerDown(event: PointerEvent) {
    if (event.target !== dialog || !dialog) return;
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
  onpointerdown={onBackdropPointerDown}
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
      <ToolIcon name="close" />
    </button>
  </div>
  <div class="dialog-body">
    {@render children()}
  </div>
  {#if error}
    <p
      class={['dialog-error', errorTone === 'danger' && 'dialog-error-danger']}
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
