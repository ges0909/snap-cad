<script lang="ts">
  import { t, type Locale, type TranslationKey } from '../core/i18n';
  import type { Point2D, UnitSystem } from '../core/storage/DocumentSchema';
  import type { ActiveTool } from '../core/tools/ToolTypes';
  import type { SnapType } from '../core/assistant/SnapTypes';
  import HelpLine from './HelpLine.svelte';
  import type { HeldModifiers, HelpItem } from '../core/help/gestures';

  type StatusBarActions = {
    fieldInput: (field: string, value: string) => void;
    fieldFocus: (index: number) => void;
    zoomScaleInput: (value: string) => void;
    zoomScaleFocus: (focused: boolean) => void;
    zoomScaleCommit: () => void;
    zoomScaleCancel: () => void;
  };

  let {
    cursorPosition,
    cursorDelta,
    snapType,
    precision,
    units,
    statusMessage,
    helpItems,
    held,
    items,
    activeTool,
    snapEnabled,
    agentConnected,
    agentActive,
    language,
    zoomScaleDraft,
    actions,
  }: {
    cursorPosition: Point2D;
    cursorDelta: Point2D | null;
    snapType: SnapType | null;
    precision: number;
    units: UnitSystem;
    statusMessage: string;
    helpItems: readonly HelpItem[];
    held: HeldModifiers;
    items: readonly { field: string; value: string; invalid: boolean }[];
    activeTool: ActiveTool;
    snapEnabled: boolean;
    agentConnected: boolean;
    agentActive: boolean;
    language: Locale;
    zoomScaleDraft: string;
    actions: StatusBarActions;
  } = $props();

  // The fields already show these values (start point, move offset, width/height).
  let xyInFields = $derived(
    items.some((item) => item.field === 'x' || item.field === 'width'),
  );

  function tr(key: TranslationKey): string {
    void language;
    return t(key);
  }

  let agentLabel = $derived(
    agentActive
      ? tr('agent.statusActive')
      : agentConnected
        ? tr('agent.statusConnected')
        : tr('agent.bannerDisconnected'),
  );
</script>

<footer class="statusbar">
  <span
    class={{
      'agent-dot': true,
      'agent-dot-disconnected': !agentConnected,
      'agent-dot-connected': agentConnected && !agentActive,
      'agent-dot-active': agentActive,
    }}
    role="status"
    aria-label={agentLabel}
    title={agentLabel}
  ></span>
  <div class="status-prompt">
    {#if statusMessage}<span class="status-message">
        {statusMessage}
      </span>{:else}<HelpLine items={helpItems} {held} {language} />{/if}
  </div>
  {#if items.length > 0}
    <div
      class="status-inputs"
      role="group"
      aria-label={tr(`tools.${activeTool}` as 'tools.line')}
    >
      {#each items as item, index (item.field)}
        <label class={['hud-field', index === 0 && 'primary']}>
          <span>{tr(`hud.${item.field}` as 'hud.length')}</span><input
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="—"
            value={item.value}
            oninput={(event) =>
              actions.fieldInput(item.field, event.currentTarget.value)}
            aria-label={tr(`hud.${item.field}` as 'hud.length')}
            aria-invalid={item.invalid}
            onfocus={(event) => {
              actions.fieldFocus(index);
              // Typing replaces the shown value, as after Tab in the manuals.
              event.currentTarget.select();
            }}
          />
        </label>
      {/each}
      <span class="hud-keys">
        <kbd>{tr('help.gesture.tab')}</kbd><kbd>{tr('help.gesture.enter')}</kbd>
      </span>
    </div>
  {/if}
  <div class="status-right">
    {#if snapEnabled && snapType !== 'grid'}<span
        class="snap-label"
        aria-live="off"
      >
        {snapType ? tr(`snap.${snapType}`) : ''}
      </span>{/if}{#if !xyInFields}<span
        class="coordinate"
        title={cursorDelta
          ? `X ${cursorPosition.x.toFixed(precision)}  Y ${cursorPosition.y.toFixed(precision)}`
          : undefined}
      >
        {cursorDelta ? 'ΔX' : 'X'}&nbsp; {(
          cursorDelta ?? cursorPosition
        ).x.toFixed(precision)}
      </span><span class="coordinate">
        {cursorDelta ? 'ΔY' : 'Y'}&nbsp; {(
          cursorDelta ?? cursorPosition
        ).y.toFixed(precision)}
      </span>{/if}<span class="units">
      {tr(`units.${units}`)}
    </span><input
      class="zoom-scale"
      type="text"
      inputmode="decimal"
      autocomplete="off"
      aria-label={tr('status.zoomScale')}
      title={tr('status.zoomScale')}
      value={zoomScaleDraft}
      oninput={(event) => actions.zoomScaleInput(event.currentTarget.value)}
      onfocus={(event) => {
        actions.zoomScaleFocus(true);
        event.currentTarget.select();
      }}
      onblur={() => {
        actions.zoomScaleFocus(false);
        actions.zoomScaleCancel();
      }}
      onkeydown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Enter') actions.zoomScaleCommit();
        else actions.zoomScaleCancel();
        event.currentTarget.blur();
      }}
    />
  </div>
</footer>
