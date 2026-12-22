<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import {
    HELP_CONTEXTS,
    allHelpItems,
    modifierKeys,
    toolReferenceItems,
    type HelpItem,
  } from '../core/help/gestures';
  import {
    COMMAND_SHORTCUTS,
    INPUT_SHORTCUTS,
    TOOL_SHORTCUTS,
    toolShortcutLabel,
    type ShortcutTool,
  } from '../core/help/shortcuts';

  let {
    open,
    onclose,
    language,
  }: {
    open: boolean;
    onclose: () => void;
    language: Locale;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  const tools = Object.keys(TOOL_SHORTCUTS) as ShortcutTool[];

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  function combo(item: HelpItem): string {
    return [
      ...modifierKeys(item),
      tr(`help.gesture.${item.gesture}` as TranslationKey),
    ].join('+');
  }

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  class="keyboard-dialog shortcuts-dialog"
  aria-labelledby="keyboard-shortcuts-title"
  {onclose}
>
  <div class="keyboard-dialog-heading">
    <h2 id="keyboard-shortcuts-title">{tr('shortcuts.title')}</h2>
    <button
      class="keyboard-dialog-close"
      aria-label={tr('shortcuts.close')}
      title={tr('shortcuts.close')}
      onclick={() => dialog?.close()}
    >
      ×
    </button>
  </div>
  <!-- Whole sections flow into up to three columns; none is split across two. -->
  <div class="shortcut-columns">
    <section class="shortcut-section">
      <h3>{tr('shortcuts.sectionTools')}</h3>
      <div class="shortcut-grid">
        {#each tools as tool}
          <span>{tr(toolShortcutLabel(tool))}</span><kbd>
            {TOOL_SHORTCUTS[tool]}
          </kbd>
        {/each}
      </div>
    </section>
    <section class="shortcut-section">
      <h3>{tr('shortcuts.sectionInput')}</h3>
      <div class="shortcut-grid">
        {#each INPUT_SHORTCUTS as shortcut}
          <span>{tr(shortcut.label)}</span><kbd>{shortcut.keys}</kbd>
        {/each}
      </div>
    </section>
    <section class="shortcut-section">
      <h3>{tr('shortcuts.sectionCommands')}</h3>
      <div class="shortcut-grid">
        {#each COMMAND_SHORTCUTS as shortcut}
          <span>{tr(shortcut.label)}</span><kbd>{shortcut.keys}</kbd>
        {/each}
      </div>
    </section>
    <section class="shortcut-section">
      <h3>{tr('help.title')}</h3>
      <div class="shortcut-grid">
        {#each HELP_CONTEXTS as context}
          {#each allHelpItems(context) as item}
            <span>
              {tr(`help.context.${context}` as TranslationKey)}: {tr(
                item.action,
              )}
            </span><kbd>{combo(item)}</kbd>
          {/each}
        {/each}
      </div>
    </section>
    <section class="shortcut-section">
      <h3>{tr('shortcuts.sectionToolGestures')}</h3>
      <div class="shortcut-grid">
        {#each toolReferenceItems() as entry}
          <span>{tr(entry.tool)}: {tr(entry.item.action)}</span><kbd>
            {combo(entry.item)}
          </kbd>
        {/each}
      </div>
    </section>
  </div>
</dialog>
