<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import {
    HELP_CONTEXTS,
    allHelpItems,
    modifierKeys,
    type HelpItem,
  } from '../core/help/gestures';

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
  <div class="shortcut-grid shortcut-grid-2col">
    <span>{tr('menu.save')}</span><kbd>Ctrl+S</kbd>
    <span>{tr('menu.undo')}</span><kbd>Ctrl+Z</kbd>
    <span>{tr('menu.redo')}</span><kbd>Ctrl+Shift+Z / Ctrl+Y</kbd>
    <span>{tr('shortcuts.selectAll')}</span><kbd>Ctrl+A</kbd>
    <span>{tr('shortcuts.cut')}</span><kbd>Ctrl+X</kbd>
    <span>{tr('shortcuts.copy')}</span><kbd>Ctrl+C</kbd>
    <span>{tr('shortcuts.paste')}</span><kbd>Ctrl+V</kbd>
    <span>{tr('menu.group')}</span><kbd>Ctrl+G</kbd>
    <span>{tr('menu.ungroup')}</span><kbd>Ctrl+Shift+G</kbd>
    <span>{tr('menu.deleteSelection')}</span><kbd>Delete / Backspace</kbd>
    <span>{tr('shortcuts.nudge')}</span><kbd>↑ ↓ ← →</kbd>
    <span>{tr('shortcuts.nudgeFast')}</span><kbd>Ctrl+↑/↓/←/→</kbd>
    <span>{tr('shortcuts.copyModifier')}</span><kbd>Ctrl / Alt</kbd>
    <span>{tr('shortcuts.addSelectModifier')}</span><kbd>
      Shift / Ctrl / Cmd
    </kbd>
    <span>{tr('shortcuts.snapOverride')}</span><kbd>
      C E G I M N O P Q T V Z %
    </kbd>
    <span>{tr('shortcuts.radialMode')}</span><kbd>Tab</kbd>
    <span>{tr('shortcuts.commitHud')}</span><kbd>Enter</kbd>
    <span>{tr('shortcuts.cancel')}</span><kbd>Esc</kbd>
    <span>{tr('shortcuts.nextHudField')}</span><kbd>Tab</kbd>
    <span>{tr('layers.reorder')}</span><kbd>Alt+↑/↓</kbd>
    <span>{tr('menu.open')}</span><kbd>Ctrl+O</kbd>
    <span>{tr('menu.new')}</span><kbd>Ctrl+N</kbd>
    <span>{tr('menu.editObjects')}</span><kbd>Ctrl+I</kbd>
    <span>{tr('layers.title')}</span><kbd>Ctrl+L</kbd>
    <span>{tr('menu.fit')}</span><kbd>Ctrl+F</kbd>
    <span>{tr('shortcuts.construction')}</span><kbd>Ctrl+K</kbd>
    <span>{tr('shortcuts.construction')}</span><kbd>Ctrl+Shift+drag</kbd>
    <span>{tr('tools.select')}</span><kbd>V</kbd>
    <span>{tr('tools.line')}</span><kbd>L</kbd>
    <span>{tr('tools.polyline')}</span><kbd>P</kbd>
    <span>{tr('tools.rectangle')}</span><kbd>R</kbd>
    <span>{tr('tools.circle')}</span><kbd>C</kbd>
    <span>{tr('tools.arc')}</span><kbd>A</kbd>
    <span>{tr('tools.trim')}</span><kbd>T</kbd>
    <span>{tr('tools.move')}</span><kbd>M</kbd>
    <span>{tr('tools.copy')}</span><kbd>O</kbd>
    <span>{tr('shortcuts.dimensionCycle')}</span><kbd>D</kbd>
    <span>{tr('tools.rotate')}</span><kbd>Shift+R</kbd>
    <span>{tr('tools.mirror')}</span><kbd>Shift+M</kbd>
    <span>{tr('tools.scale')}</span><kbd>Shift+S</kbd>
  </div>
  <h3 class="shortcut-heading">{tr('help.title')}</h3>
  <div class="shortcut-grid shortcut-grid-2col">
    {#each HELP_CONTEXTS as context}
      {#each allHelpItems(context) as item}
        <span>
          {tr(`help.context.${context}` as TranslationKey)}: {tr(item.action)}
        </span><kbd>{combo(item)}</kbd>
      {/each}
    {/each}
  </div>
</dialog>
