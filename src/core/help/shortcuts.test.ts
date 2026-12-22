import { describe, expect, it } from 'vitest';
import en from '../i18n/locales/en.json';
import { HELP_STEPS, STEP_TOOL } from './gestures';
import {
  COMMAND_SHORTCUTS,
  INPUT_SHORTCUTS,
  TOOL_SHORTCUTS,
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
    expect(toolForKey('x', false)).toBeNull();
    expect(toolForKey('l', true)).toBeNull();
  });

  it('give tooltips the keys of a command', () => {
    expect(commandKeys('menu.fit')).toBe('Ctrl+F');
    expect(commandKeys('menu.apply')).toBeUndefined();
  });

  it('do not assign one command key combination twice', () => {
    const keys = COMMAND_SHORTCUTS.map((shortcut) => shortcut.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('only use labels that exist', () => {
    for (const shortcut of [...COMMAND_SHORTCUTS, ...INPUT_SHORTCUTS])
      expect(has(shortcut.label), shortcut.label).toBe(true);
    for (const step of HELP_STEPS)
      expect(has(STEP_TOOL[step]), step).toBe(true);
  });
});
