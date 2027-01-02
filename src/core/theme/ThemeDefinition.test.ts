import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_THEMES,
  DEFAULT_THEME_ID,
  getBuiltInTheme,
  resolveTheme,
} from './ThemeDefinition';

describe('built-in themes', () => {
  it('provides built-in themes with complete tokens', () => {
    expect(DEFAULT_THEME_ID).toBe('light');
    expect(BUILT_IN_THEMES.map((theme) => theme.id)).toEqual([
      'light',
      'dark',
      'monokai',
      'nord',
      'atomicLight',
      'atomicDark',
    ]);
    expect(getBuiltInTheme('light')?.name).toBe('Light');
    expect(getBuiltInTheme('dark')?.name).toBe('Dark');
    for (const theme of BUILT_IN_THEMES) {
      expect(Object.keys(theme.tokens).length).toBeGreaterThan(20);
    }
    expect(getBuiltInTheme('atomicLight')?.tokens).toMatchObject({
      canvasBackground: '#f4ede5',
      accent: '#005496',
    });
    expect(getBuiltInTheme('atomicDark')?.tokens).toMatchObject({
      canvasBackground: '#0e1417',
      accent: '#5a9ffa',
    });
  });
});

describe('resolveTheme', () => {
  it('falls back to the dark preset for omitted tokens', () => {
    const dark = getBuiltInTheme('dark')!;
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
