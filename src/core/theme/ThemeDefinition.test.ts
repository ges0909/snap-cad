import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_THEMES,
  DEFAULT_THEME_ID,
  getBuiltInTheme,
  resolveTheme,
} from './ThemeDefinition';

describe('built-in themes', () => {
  it('provides light, dark and monokai with complete tokens', () => {
    expect(BUILT_IN_THEMES.map((theme) => theme.id)).toEqual([
      'light',
      'dark',
      'monokai',
      'dracula',
      'nord',
      'oneDark',
      'githubLight',
      'solarizedLight',
      'oneLight',
    ]);
    for (const theme of BUILT_IN_THEMES) {
      expect(Object.keys(theme.tokens).length).toBeGreaterThan(20);
    }
  });
});

describe('resolveTheme', () => {
  it('falls back to the dark preset for omitted tokens', () => {
    const dark = getBuiltInTheme(DEFAULT_THEME_ID)!;
    const resolved = resolveTheme({
      id: 'custom',
      name: 'Custom',
      tokens: { accent: '#ff0000' },
    });
    expect(resolved.tokens.accent).toBe('#ff0000');
    expect(resolved.tokens.bgPrimary).toBe(dark.tokens.bgPrimary);
  });

  it('ignores unknown token keys', () => {
    const resolved = resolveTheme({
      id: 'c',
      name: 'C',
      tokens: { unknown: 'x' } as never,
    });
    expect('unknown' in resolved.tokens).toBe(false);
  });

  it('rejects missing id and non-string token values', () => {
    expect(() => resolveTheme({ id: '', name: 'X' })).toThrow();
    expect(() =>
      resolveTheme({ id: 'x', name: 'X', tokens: { accent: 42 } as never }),
    ).toThrow();
  });
});
