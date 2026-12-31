import { describe, expect, it } from 'vitest';
import de from '../i18n/locales/de.json';
import en from '../i18n/locales/en.json';
import type { TranslationKey } from '../i18n';
import { formatHint } from './gestures';
import { HOME_CORE_GUIDANCE_MATRIX, basicDrawingHelpStep } from './guidance';

const dictionaries = { en, de };

function translator(dictionary: unknown) {
  return (key: TranslationKey): string => {
    let value: unknown = dictionary;
    for (const part of key.split('.'))
      value = (value as Record<string, unknown> | undefined)?.[part];
    if (typeof value !== 'string') throw new Error(`Missing text: ${key}`);
    return value;
  };
}

describe('home-core situational guidance', () => {
  it('maps basic drawing UI states, including the polyline modifier boundary', () => {
    expect(basicDrawingHelpStep({ tool: 'line', pointCount: 0 })).toBe(
      'lineStart',
    );
    expect(basicDrawingHelpStep({ tool: 'line', pointCount: 1 })).toBe(
      'lineNext',
    );
    expect(basicDrawingHelpStep({ tool: 'rectangle', pointCount: 0 })).toBe(
      'rectStart',
    );
    expect(basicDrawingHelpStep({ tool: 'rectangle', pointCount: 1 })).toBe(
      'rectEnd',
    );
    expect(basicDrawingHelpStep({ tool: 'polyline', pointCount: 0 })).toBe(
      'lineStart',
    );
    expect(
      basicDrawingHelpStep({
        tool: 'polyline',
        pointCount: 1,
        copyModifier: true,
      }),
    ).toBe('polylineNext');
    expect(
      basicDrawingHelpStep({
        tool: 'polyline',
        pointCount: 2,
        copyModifier: true,
      }),
    ).toBe('polylineTangent');
    expect(basicDrawingHelpStep({ tool: 'polyline', pointCount: 2 })).toBe(
      'polylineNext',
    );
  });

  it('gives every matrix row one hint, message or documented exception', () => {
    for (const row of HOME_CORE_GUIDANCE_MATRIX) {
      const coverage = [row.hint, row.message, row.exception].filter(
        (value) => value !== undefined,
      );
      expect(coverage, `${row.tools.join(',')}/${row.state}`).toHaveLength(1);
      if (row.hint) expect(row.hint.length).toBeGreaterThan(0);
      if (row.exception) expect(row.exception.length).toBeGreaterThan(0);
    }
  });

  it('keeps matrix state keys unique and covers the first Home-Core slice', () => {
    const keys = HOME_CORE_GUIDANCE_MATRIX.map((row) =>
      [row.tools.join(','), row.state, row.pointer, row.modifier].join('|'),
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const tool of [
      'select',
      'line',
      'polyline',
      'rectangle',
      'stretch',
    ] as const)
      expect(
        HOME_CORE_GUIDANCE_MATRIX.some((row) => row.tools.includes(tool)),
        tool,
      ).toBe(true);
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) => row.message === 'statusMessage.invalidInput',
      ),
    ).toBe(true);
    expect(HOME_CORE_GUIDANCE_MATRIX.some((row) => row.exception)).toBe(true);
  });

  it('resolves matrix hints and messages in every locale', () => {
    for (const [locale, dictionary] of Object.entries(dictionaries)) {
      const translate = translator(dictionary);
      for (const row of HOME_CORE_GUIDANCE_MATRIX) {
        if (row.message) expect(() => translate(row.message!)).not.toThrow();
        if (row.hint) {
          const text = formatHint(row.hint, translate);
          expect(text.length, `${locale}/${row.state}`).toBeLessThanOrEqual(90);
        }
      }
    }
  });
});
