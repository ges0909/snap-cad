import { describe, expect, it } from 'vitest';
import en from './locales/en.json';

// Every dictionary in locales/, so a new language is checked without editing tests.
const dictionaries = import.meta.glob<{ default: unknown }>(
  './locales/*.json',
  {
    eager: true,
  },
);

function keys(value: unknown, prefix = ''): string[] {
  return Object.entries(value as Record<string, unknown>).flatMap(([key, v]) =>
    v && typeof v === 'object'
      ? keys(v, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

describe('locales', () => {
  it('define exactly the keys of the English dictionary', () => {
    const reference = keys(en).sort();
    expect(Object.keys(dictionaries).length).toBeGreaterThan(1);
    for (const [path, module] of Object.entries(dictionaries))
      expect(keys(module.default).sort(), path).toEqual(reference);
  });
});
