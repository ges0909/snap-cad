import { describe, expect, it } from 'vitest';
import type { TranslationKey } from '../i18n';
import de from '../i18n/locales/de.json';
import en from '../i18n/locales/en.json';
import it_ from '../i18n/locales/it.json';
import {
  HELP_CONTEXTS,
  allHelpItems,
  formatHint,
  highlightStates,
  hintFor,
} from './gestures';

const LOCALES = { en, de, it: it_ } as const;
const MAX_HINT_LENGTH = 90;

function translator(dictionary: unknown) {
  return (key: TranslationKey): string => {
    let value: unknown = dictionary;
    for (const part of key.split('.'))
      value = (value as Record<string, unknown> | undefined)?.[part];
    if (typeof value !== 'string') throw new Error(`Missing text: ${key}`);
    return value;
  };
}

describe('help gestures', () => {
  it('never use the same modifier and gesture twice in one context', () => {
    for (const context of HELP_CONTEXTS) {
      const seen = allHelpItems(context).map(
        (item) => `${[...item.modifiers].sort().join('+')}|${item.gesture}`,
      );
      expect(new Set(seen).size, context).toBe(seen.length);
    }
  });

  it('offer at most three items and a typed-size item only when editable', () => {
    for (const context of HELP_CONTEXTS) {
      expect(hintFor(context, { editable: true }).length).toBeLessThanOrEqual(
        3,
      );
      expect(
        hintFor(context, { editable: false }).some(
          (item) => item.needsEditable,
        ),
      ).toBe(false);
    }
  });

  it('have texts in every language and stay short', () => {
    for (const [locale, dictionary] of Object.entries(LOCALES)) {
      const translate = translator(dictionary);
      for (const context of HELP_CONTEXTS) {
        translate(`help.context.${context}` as TranslationKey);
        for (const editable of [false, true]) {
          const text = formatHint(hintFor(context, { editable }), translate);
          expect(text.length, `${locale}/${context}`).toBeLessThanOrEqual(
            MAX_HINT_LENGTH,
          );
        }
      }
    }
  });

  it('highlights the item that matches the held modifiers', () => {
    const items = hintFor('grip', { editable: false });
    expect(highlightStates(items, { shift: false, copy: false })).toEqual([
      'normal',
      'normal',
    ]);
    expect(highlightStates(items, { shift: true, copy: false })).toEqual([
      'dim',
      'active',
    ]);
    // Nothing matches Ctrl here, so nothing is dimmed.
    expect(highlightStates(items, { shift: false, copy: true })).toEqual([
      'normal',
      'normal',
    ]);
  });
});
