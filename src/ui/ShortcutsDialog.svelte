<script lang="ts">
  import Dialog from './Dialog.svelte';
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
</script>

<Dialog
  {open}
  {onclose}
  {language}
  title={tr('shortcuts.title')}
  class="keyboard-dialog shortcuts-dialog"
>
  <!-- Whole sections flow into up to three columns; none is split across two. -->
  <div class="shortcut-columns">
    <section class="shortcut-section">
      <h3>{tr('shortcuts.sectionTools')}</h3>
      <div class="shortcut-grid">
        {#each tools as tool (tool)}
          <span>{tr(toolShortcutLabel(tool))}</span><kbd>
            {TOOL_SHORTCUTS[tool]}
          </kbd>
        {/each}
      </div>
    </section>
    <section class="shortcut-section">
      <h3>{tr('shortcuts.sectionInput')}</h3>
      <div class="shortcut-grid">
        {#each INPUT_SHORTCUTS as shortcut (shortcut.keys)}
          <span>{tr(shortcut.label)}</span><kbd>{shortcut.keys}</kbd>
        {/each}
      </div>
    </section>
    <section class="shortcut-section">
      <h3>{tr('shortcuts.sectionCommands')}</h3>
      <div class="shortcut-grid">
        {#each COMMAND_SHORTCUTS as shortcut (shortcut.keys)}
          <span>{tr(shortcut.label)}</span><kbd>{shortcut.keys}</kbd>
        {/each}
      </div>
    </section>
    <section class="shortcut-section">
      <h3>{tr('help.title')}</h3>
      <div class="shortcut-grid">
        {#each HELP_CONTEXTS as context (context)}
          {#each allHelpItems(context).filter((item) => !item.contextual) as item (item.action)}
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
        {#each toolReferenceItems() as entry (entry.tool)}
          <span>{tr(entry.tool)}: {tr(entry.item.action)}</span><kbd>
            {combo(entry.item)}
          </kbd>
        {/each}
      </div>
    </section>
  </div>
</Dialog>
