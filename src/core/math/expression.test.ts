import { describe, expect, it } from 'vitest';
import { evaluateAngleExpression, evaluateExpression } from './expression';

describe('evaluateExpression', () => {
  it('evaluates arithmetic with precedence, parentheses and colon division', () => {
    expect(evaluateExpression('8*cos(45)', 'mm')).toBeCloseTo(
      5.656854249492381,
      12,
    );
    expect(evaluateExpression('3+.450', 'mm')).toBe(3.45);
    expect(evaluateExpression('sqrt(8.75)', 'mm')).toBeCloseTo(
      2.958039891549808,
      12,
    );
    expect(evaluateExpression('4/(5*2/4)', 'mm')).toBe(1.6);
    expect(evaluateExpression('4:2', 'mm')).toBe(2);
    expect(evaluateExpression('2+3*4', 'mm')).toBe(14);
    expect(evaluateExpression('-(2+3)', 'mm')).toBe(-5);
  });

  it('accepts decimal comma, decimal point and scientific notation', () => {
    expect(evaluateExpression('24,5', 'mm')).toBe(24.5);
    expect(evaluateExpression('24.5', 'mm')).toBe(24.5);
    expect(evaluateExpression('4e-3', 'mm')).toBe(0.004);
    expect(evaluateExpression('1,5+2,5', 'mm')).toBe(4);
  });

  it('supports all functions, with degree-based trig', () => {
    expect(evaluateExpression('cos(45)', 'mm')).toBeCloseTo(
      0.7071067811865476,
      15,
    );
    expect(evaluateExpression('sin(90)', 'mm')).toBeCloseTo(1, 15);
    expect(evaluateExpression('atan(1)', 'mm')).toBeCloseTo(45, 12);
    expect(evaluateExpression('log(100)', 'mm')).toBe(2);
    expect(evaluateExpression('ln(exp(2))', 'mm')).toBeCloseTo(2, 12);
    expect(evaluateExpression('truncate(4.7)', 'mm')).toBe(4);
    expect(evaluateExpression('truncate(-4.7)', 'mm')).toBe(-4);
    expect(evaluateExpression('abs(-3)', 'mm')).toBe(3);
    expect(evaluateExpression('ceiling(4.2)', 'mm')).toBe(5);
    expect(evaluateExpression('floor(4.8)', 'mm')).toBe(4);
    expect(evaluateExpression('neg(3)', 'mm')).toBe(-3);
    expect(evaluateExpression('round(4.5)', 'mm')).toBe(5);
  });

  it('converts unit literals into the document unit', () => {
    expect(evaluateExpression('10mm', 'mm')).toBe(10);
    expect(evaluateExpression('10mm', 'inch')).toBeCloseTo(
      0.3937007874015748,
      15,
    );
    expect(evaluateExpression('5cm+2mm+1in', 'mm')).toBe(77.4);
    expect(evaluateExpression("1'12''+2cm", 'mm')).toBeCloseTo(629.6, 10);
    // 10" = 254mm and 25.4cm = 254mm, so the correct sum is 508mm
    // (35.4 would only be face-value addition without unit conversion).
    expect(evaluateExpression('10" + 25.4 cm', 'mm')).toBe(508);
    expect(evaluateExpression("1'", 'mm')).toBeCloseTo(304.8, 10);
    expect(evaluateExpression('1\' 12"', 'mm')).toBeCloseTo(609.6, 10);
    expect(evaluateExpression('1m', 'mm')).toBe(1000);
    expect(evaluateExpression('1in', 'inch')).toBe(1);
    // Unitless literals pass through unchanged in both document units.
    expect(evaluateExpression('5', 'inch')).toBe(5);
    expect(evaluateExpression('  2 + 3 ', 'mm')).toBe(5);
  });

  it('returns null for empty, invalid or non-finite input', () => {
    expect(evaluateExpression('', 'mm')).toBeNull();
    expect(evaluateExpression('   ', 'mm')).toBeNull();
    expect(evaluateExpression('abc', 'mm')).toBeNull();
    expect(evaluateExpression('1+', 'mm')).toBeNull();
    expect(evaluateExpression('foo(2)', 'mm')).toBeNull();
    expect(evaluateExpression('Sin(45)', 'mm')).toBeNull();
    expect(evaluateExpression('1/0', 'mm')).toBeNull();
    expect(evaluateExpression('sqrt(-1)', 'mm')).toBeNull();
    expect(evaluateExpression('1 2', 'mm')).toBeNull();
    expect(evaluateExpression('(1+2', 'mm')).toBeNull();
  });
});

describe('evaluateAngleExpression', () => {
  it('evaluates numeric degrees and formulas without document units', () => {
    expect(evaluateAngleExpression('30')).toBe(30);
    expect(evaluateAngleExpression('45/3+15')).toBe(30);
    expect(evaluateAngleExpression('atan(1)')).toBeCloseTo(45, 12);
  });

  it('rejects length unit suffixes', () => {
    expect(evaluateAngleExpression('30mm')).toBeNull();
    expect(evaluateAngleExpression('1in')).toBeNull();
    expect(evaluateAngleExpression("45'")).toBeNull();
  });
});

describe('evaluateExpression document units', () => {
  it('interprets unitless input in the document unit', () => {
    expect(evaluateExpression('5', 'cm')).toBe(5);
    expect(evaluateExpression('5', 'm')).toBe(5);
    expect(evaluateExpression('5', 'inch')).toBe(5);
  });

  it('converts unit suffixes into the document unit', () => {
    expect(evaluateExpression('5cm', 'cm')).toBe(5);
    expect(evaluateExpression('5mm', 'cm')).toBeCloseTo(0.5, 12);
    expect(evaluateExpression('1m', 'cm')).toBeCloseTo(100, 12);
    expect(evaluateExpression('500mm', 'm')).toBeCloseTo(0.5, 12);
    expect(evaluateExpression('25.4mm', 'inch')).toBeCloseTo(1, 12);
    expect(evaluateExpression('1in', 'cm')).toBeCloseTo(2.54, 12);
    expect(evaluateExpression('5cm+2mm', 'm')).toBeCloseTo(0.052, 12);
  });
});
