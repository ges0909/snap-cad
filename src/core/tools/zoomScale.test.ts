import { describe, expect, it } from 'vitest';
import { parseZoomPercentage } from './zoomScale';

describe('parseZoomPercentage', () => {
  it('parses English decimal and thousands separators', () => {
    expect(parseZoomPercentage('100%', 'en')).toBe(100);
    expect(parseZoomPercentage('1,000', 'en')).toBe(1000);
    expect(parseZoomPercentage('1,234.5', 'en')).toBe(1234.5);
    expect(parseZoomPercentage('1,5', 'en')).toBe(1.5);
    expect(parseZoomPercentage('.5', 'en')).toBe(0.5);
  });

  it('parses German decimal and thousands separators', () => {
    expect(parseZoomPercentage('100 %', 'de')).toBe(100);
    expect(parseZoomPercentage('1.000', 'de')).toBe(1000);
    expect(parseZoomPercentage('1.234,5', 'de')).toBe(1234.5);
    expect(parseZoomPercentage('1,5', 'de')).toBe(1.5);
    expect(parseZoomPercentage(',5', 'de')).toBe(0.5);
  });

  it('rejects empty, non-positive and ambiguous input', () => {
    for (const value of [
      '',
      '%',
      '0',
      '-1',
      'abc',
      '1.2.3',
      '1,2,3',
      '1.234,5',
      '1e3',
    ])
      expect(parseZoomPercentage(value, 'en')).toBeNull();
    expect(parseZoomPercentage('1,234.5', 'de')).toBeNull();
  });
});
