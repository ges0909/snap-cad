import { describe, expect, it } from 'vitest';
import { dimensionNumberFormat, formatDimensionNumber } from './format';

const both = { leadingZeros: true, trailingZeros: true };
const noTrailing = { leadingZeros: true, trailingZeros: false };
const noLeading = { leadingZeros: false, trailingZeros: true };
const neither = { leadingZeros: false, trailingZeros: false };

describe('formatDimensionNumber', () => {
  it('keeps the toFixed rendering when both options are on', () => {
    expect(formatDimensionNumber(3, 3, both)).toBe('3.000');
    expect(formatDimensionNumber(0.5, 3, both)).toBe('0.500');
    expect(formatDimensionNumber(-0.5, 2, both)).toBe('-0.50');
  });

  it('strips trailing zeros when the option is off', () => {
    expect(formatDimensionNumber(3, 3, noTrailing)).toBe('3');
    expect(formatDimensionNumber(3.5, 3, noTrailing)).toBe('3.5');
    expect(formatDimensionNumber(3.25, 3, noTrailing)).toBe('3.25');
    expect(formatDimensionNumber(0.5, 3, noTrailing)).toBe('0.5');
    expect(formatDimensionNumber(100, 2, noTrailing)).toBe('100');
  });

  it('drops the leading zero for values below 1 when the option is off', () => {
    expect(formatDimensionNumber(0.5, 2, noLeading)).toBe('.50');
    expect(formatDimensionNumber(-0.5, 2, noLeading)).toBe('-.50');
    expect(formatDimensionNumber(1.5, 2, noLeading)).toBe('1.50');
    expect(formatDimensionNumber(10.5, 2, noLeading)).toBe('10.50');
  });

  it('combines both options', () => {
    expect(formatDimensionNumber(0.5, 3, neither)).toBe('.5');
    expect(formatDimensionNumber(3, 3, neither)).toBe('3');
    expect(formatDimensionNumber(-0.25, 3, neither)).toBe('-.25');
  });

  it('never keeps a stray minus sign on values that round to zero', () => {
    expect(formatDimensionNumber(-0.0001, 2, noTrailing)).toBe('0');
    expect(formatDimensionNumber(-0.0001, 2, neither)).toBe('0');
    expect(formatDimensionNumber(0, 2, neither)).toBe('0');
  });

  it('leaves integer precision untouched', () => {
    expect(formatDimensionNumber(3, 0, neither)).toBe('3');
    expect(formatDimensionNumber(0.4, 0, noLeading)).toBe('0');
  });
});

describe('dimensionNumberFormat', () => {
  it('defaults to true for missing settings in older files', () => {
    expect(dimensionNumberFormat({})).toEqual(both);
    expect(dimensionNumberFormat({ drawingSettings: undefined })).toEqual(both);
  });

  it('reads the document settings', () => {
    expect(
      dimensionNumberFormat({
        drawingSettings: {
          dimensionLeadingZeros: false,
          dimensionTrailingZeros: false,
        } as never,
      }),
    ).toEqual(neither);
  });
});
