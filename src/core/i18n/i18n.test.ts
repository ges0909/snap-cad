import { describe, expect, it } from 'vitest';
import de from './locales/de.json';
import en from './locales/en.json';
import it_ from './locales/it.json';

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
    expect(keys(de).sort()).toEqual(reference);
    expect(keys(it_).sort()).toEqual(reference);
  });
});
