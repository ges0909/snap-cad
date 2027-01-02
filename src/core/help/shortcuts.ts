import type { TranslationKey } from '../i18n';

// Keyboard shortcuts shown in the shortcuts dialog, the tool rail tooltips and the
// context menu. App.svelte resolves tool keys and Ctrl/Cmd commands through
// toolForKey and commandForKey; other keys (arrows, Delete, HUD) it handles itself.

/** Tool hotkeys by tool id (the ids of ActiveTool in core/tools/ToolTypes.ts). */
export const TOOL_SHORTCUTS = {
  select: 'V',
  line: 'L',
  polyline: 'P',
  rectangle: 'R',
  circle: 'C',
  text: 'X',
  trim: 'T',
  move: 'M',
  copy: 'O',
  dimensionAuto: 'D',
  rotate: 'Shift+R',
  mirror: 'Shift+M',
  scale: 'Shift+S',
} as const satisfies Record<string, string>;

export type ShortcutTool = keyof typeof TOOL_SHORTCUTS;

/** Tool whose hotkey is `key` (any case) with or without Shift, or null. */
export function toolForKey(key: string, shift: boolean): ShortcutTool | null {
  const wanted = `${shift ? 'Shift+' : ''}${key.toUpperCase()}`;
  const tools = Object.keys(TOOL_SHORTCUTS) as ShortcutTool[];
  return tools.find((tool) => TOOL_SHORTCUTS[tool] === wanted) ?? null;
}

/** Dialog label of a tool hotkey; D cycles through all dimension tools. */
export function toolShortcutLabel(tool: ShortcutTool): TranslationKey {
  return tool === 'dimensionAuto'
    ? 'shortcuts.dimensionCycle'
    : (`tools.${tool}` as TranslationKey);
}

interface Shortcut {
  label: TranslationKey;
  keys: string;
}

export const COMMAND_SHORTCUTS: readonly Shortcut[] = [
  { label: 'menu.new', keys: 'Ctrl+N' },
  { label: 'menu.open', keys: 'Ctrl+O' },
  { label: 'menu.save', keys: 'Ctrl+S' },
  { label: 'menu.undo', keys: 'Ctrl+Z' },
  { label: 'menu.redo', keys: 'Ctrl+Shift+Z / Ctrl+Y' },
  { label: 'shortcuts.selectAll', keys: 'Ctrl+A' },
  { label: 'shortcuts.cut', keys: 'Ctrl+X' },
  { label: 'shortcuts.copy', keys: 'Ctrl+C' },
  { label: 'shortcuts.paste', keys: 'Ctrl+V' },
  { label: 'menu.group', keys: 'Ctrl+G' },
  { label: 'menu.ungroup', keys: 'Ctrl+Shift+G' },
  { label: 'menu.deleteSelection', keys: 'Delete / Backspace' },
  { label: 'menu.editObjects', keys: 'Ctrl+I' },
  { label: 'menu.fill', keys: 'Ctrl+B' },
  { label: 'menu.hatch', keys: 'Ctrl+H' },
  { label: 'shortcuts.nudge', keys: '↑ ↓ ← →' },
  { label: 'shortcuts.nudgeFast', keys: 'Ctrl+↑/↓/←/→' },
  { label: 'layers.title', keys: 'Ctrl+L' },
  { label: 'layers.reorder', keys: 'Alt+↑/↓' },
  { label: 'menu.fit', keys: 'Ctrl+F' },
  { label: 'canvas.zoomIn', keys: 'Ctrl+]' },
  { label: 'canvas.zoomOut', keys: 'Ctrl+[' },
];

export const INPUT_SHORTCUTS: readonly Shortcut[] = [
  { label: 'shortcuts.commitHud', keys: 'Enter' },
  { label: 'shortcuts.nextHudField', keys: 'Tab' },
  { label: 'shortcuts.cancel', keys: 'Esc' },
  { label: 'shortcuts.radialMode', keys: 'Tab' },
  { label: 'shortcuts.snapOverride', keys: 'C E G I M N O P Q T V Z %' },
];

/**
 * Command of a Ctrl/Cmd+letter, digit or bracket shortcut. An exact Shift match
 * wins (Ctrl+Shift+Z = redo); otherwise Shift is ignored (Ctrl+Shift+S still saves).
 */
export function commandForKey(
  key: string,
  shift: boolean,
): TranslationKey | null {
  const letter = key.toUpperCase();
  let fallback: TranslationKey | null = null;
  for (const { label, keys } of COMMAND_SHORTCUTS)
    for (const combo of keys.split(' / ')) {
      const match = /^Ctrl\+(Shift\+)?([A-Z0-9\[\]])$/.exec(combo);
      if (!match || match[2] !== letter) continue;
      if (!!match[1] === shift) return label;
      fallback ??= label;
    }
  return fallback;
}

/** Keys of a command shown in the shortcuts dialog, for tooltips. */
export function commandKeys(label: TranslationKey): string | undefined {
  return COMMAND_SHORTCUTS.find((shortcut) => shortcut.label === label)?.keys;
}

/** Shortest key combo of a command, for compact menu and tooltip labels. */
export function commandKey(label: TranslationKey): string | undefined {
  const keys = commandKeys(label);
  return keys
    ?.split(' / ')
    .reduce((shortest, combo) =>
      combo.length < shortest.length ? combo : shortest,
    );
}
