import { describe, expect, it } from 'vitest';
import en from '../i18n/locales/en.json';
import { HELP_STEPS, STEP_TOOL } from './gestures';
import {
  COMMAND_SHORTCUTS,
  INPUT_SHORTCUTS,
  TOOL_SHORTCUTS,
  commandForKey,
  commandKey,
  commandKeys,
  toolForKey,
} from './shortcuts';

function has(key: string): boolean {
  let value: unknown = en;
  for (const part of key.split('.'))
    value = (value as Record<string, unknown> | undefined)?.[part];
  return typeof value === 'string';
}

describe('shortcuts', () => {
  it('give every tool its own hotkey', () => {
    const keys = Object.values(TOOL_SHORTCUTS);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('resolve pressed keys to the tool the dialog shows', () => {
    expect(toolForKey('r', false)).toBe('rectangle');
    expect(toolForKey('R', true)).toBe('rotate');
    expect(toolForKey('d', false)).toBe('dimensionAuto');
    expect(toolForKey('a', false)).toBeNull();
    expect(toolForKey('x', false)).toBe('text');
    expect(toolForKey('x', true)).toBeNull();
    expect(toolForKey('l', true)).toBeNull();
  });

  it('resolve Ctrl+letter keys to the command the dialog shows', () => {
    // Every Ctrl+letter combination App.svelte handles, with the expected command.
    const expected: Record<string, string> = {
      N: 'menu.new',
      O: 'menu.open',
      S: 'menu.save',
      Z: 'menu.undo',
      'Shift+Z': 'menu.redo',
      Y: 'menu.redo',
      A: 'shortcuts.selectAll',
      X: 'shortcuts.cut',
      C: 'shortcuts.copy',
      V: 'shortcuts.paste',
      G: 'menu.group',
      'Shift+G': 'menu.ungroup',
      I: 'menu.editObjects',
      B: 'menu.fill',
      H: 'menu.hatch',
      L: 'layers.title',
      F: 'menu.fit',
      ']': 'canvas.zoomIn',
      '[': 'canvas.zoomOut',
    };
    for (const [combo, command] of Object.entries(expected)) {
      const shift = combo.startsWith('Shift+');
      expect(commandForKey(combo.slice(-1).toLowerCase(), shift)).toBe(command);
    }
    // Shift is ignored where no Shift variant exists.
    expect(commandForKey('s', true)).toBe('menu.save');
    expect(commandForKey('y', true)).toBe('menu.redo');
    expect(commandForKey('q', false)).toBeNull();
    expect(commandForKey('k', false)).toBeNull();
    expect(commandForKey('ArrowUp', false)).toBeNull();
  });

  it('give tooltips the keys of a command', () => {
    expect(commandKeys('menu.fit')).toBe('Ctrl+F');
    expect(commandKeys('canvas.zoomIn')).toBe('Ctrl+]');
    expect(commandKeys('canvas.zoomOut')).toBe('Ctrl+[');
    expect(commandKeys('menu.apply')).toBeUndefined();
  });

  it('do not assign one command key combination twice', () => {
    const keys = COMMAND_SHORTCUTS.map((shortcut) => shortcut.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('keep input shortcut labels unique for the dialog each key', () => {
    // The shortcuts dialog keys its input-shortcut each block by label;
    // a duplicate label crashes the whole app at runtime (each_key_duplicate).
    const labels = INPUT_SHORTCUTS.map((shortcut) => shortcut.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('only use labels that exist', () => {
    for (const shortcut of [...COMMAND_SHORTCUTS, ...INPUT_SHORTCUTS])
      expect(has(shortcut.label), shortcut.label).toBe(true);
    for (const step of HELP_STEPS)
      expect(has(STEP_TOOL[step]), step).toBe(true);
  });

  it('show the shortest combo in compact menu labels', () => {
    expect(commandKey('menu.redo')).toBe('Ctrl+Y');
    expect(commandKey('menu.save')).toBe('Ctrl+S');
    expect(commandKey('menu.deleteSelection')).toBe('Delete');
    expect(commandKey('menu.fit')).toBe(commandKeys('menu.fit'));
  });
});
