import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_THEMES,
  DEFAULT_THEME_ID,
  getBuiltInTheme,
  parseThemeJson,
  resolveTheme,
  resolveThemeById,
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

describe('parseThemeJson', () => {
  it('parses a valid custom theme', () => {
    const theme = parseThemeJson(
      '{"id":"solar","name":"Solar","tokens":{"bgPrimary":"#fff"}}',
    );
    expect(theme.id).toBe('solar');
    expect(theme.tokens.bgPrimary).toBe('#fff');
    expect(theme.tokens.accent).toBe(
      getBuiltInTheme(DEFAULT_THEME_ID)!.tokens.accent,
    );
  });

  it('throws on invalid JSON and invalid shapes', () => {
    expect(() => parseThemeJson('{')).toThrow();
    expect(() => parseThemeJson('[1,2]')).toThrow();
    expect(() => parseThemeJson('{"name":"No id"}')).toThrow();
  });
});

describe('resolveThemeById', () => {
  it('resolves built-ins and custom themes, falls back to dark for unknown ids', () => {
    expect(resolveThemeById('monokai').id).toBe('monokai');
    expect(
      resolveThemeById('solar', [{ id: 'solar', name: 'Solar' }]).name,
    ).toBe('Solar');
    expect(resolveThemeById('missing').id).toBe(DEFAULT_THEME_ID);
  });
});
