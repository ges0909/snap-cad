import { describe, expect, it } from 'vitest';
import de from './locales/de.json';
import en from './locales/en.json';
import glossary from '../../../docs/GLOSSARY.md?raw';

// Keeps docs/GLOSSARY.md and the UI texts in step: every glossary row with a
// key must show exactly the German and English text the app uses.

function text(dictionary: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (value, part) => (value as Record<string, unknown> | undefined)?.[part],
      dictionary,
    );
}
const withoutEllipsis = (value: string) => value.replace(/(\.\.\.|…)$/, '');

const rows = glossary
  .split('\n')
  .filter((line) => line.startsWith('| ') && !line.startsWith('| Deutsch'))
  .map((line) => line.split('|').map((cell) => cell.trim()))
  .map(([, german, english, key]) => ({ german, english, key }))
  .filter((row) => /^`[\w.]+`$/.test(row.key ?? ''))
  .map((row) => ({ ...row, key: row.key!.slice(1, -1) }));

describe('glossary', () => {
  it('has terms with keys', () => {
    expect(rows.length).toBeGreaterThan(20);
  });

  it.each(rows)('$key matches the UI texts', ({ key, german, english }) => {
    expect(withoutEllipsis(String(text(de, key))), 'de').toBe(german);
    expect(withoutEllipsis(String(text(en, key))), 'en').toBe(english);
  });

  it('lists each term only once', () => {
    const terms = rows.map((row) => row.german);
    expect(new Set(terms).size).toBe(terms.length);
  });
});
