import { describe, expect, it } from 'vitest';
import {
  CONSTRUCTION_LAYER_ID,
  constructionLineEntity,
  parseConstructionAngles,
  strokeConstructionAngle,
} from './PermanentConstruction';

describe('constructionLineEntity', () => {
  it('creates a line centered at the point spanning ±extent along the angle', () => {
    const entity = constructionLineEntity(
      { x: 10, y: 20 },
      0,
      5,
      CONSTRUCTION_LAYER_ID,
      'line-1',
    );
    expect(entity).toEqual({
      id: 'line-1',
      layerId: 'construction-layer',
      type: 'line',
      start: { x: 5, y: 20 },
      end: { x: 15, y: 20 },
      lineStyle: 'center',
    });
  });

  it('handles vertical and diagonal angles', () => {
    const vertical = constructionLineEntity(
      { x: 0, y: 0 },
      Math.PI / 2,
      3,
      'layer',
      'v',
    );
    expect(vertical.start.x).toBeCloseTo(0);
    expect(vertical.start.y).toBeCloseTo(-3);
    expect(vertical.end.x).toBeCloseTo(0);
    expect(vertical.end.y).toBeCloseTo(3);

    const diagonal = constructionLineEntity(
      { x: 0, y: 0 },
      Math.PI / 4,
      1,
      'layer',
      'd',
    );
    const expected = Math.SQRT1_2;
    expect(diagonal.start.x).toBeCloseTo(-expected);
    expect(diagonal.start.y).toBeCloseTo(-expected);
    expect(diagonal.end.x).toBeCloseTo(expected);
    expect(diagonal.end.y).toBeCloseTo(expected);
  });
});

describe('strokeConstructionAngle', () => {
  it('returns horizontal for dominant x drag', () => {
    expect(strokeConstructionAngle({ x: 0, y: 0 }, { x: 10, y: 3 })).toBe(0);
  });

  it('returns vertical for dominant y drag', () => {
    expect(strokeConstructionAngle({ x: 0, y: 0 }, { x: 2, y: 10 })).toBe(
      Math.PI / 2,
    );
  });

  it('returns null for insufficient or degenerate drag', () => {
    expect(strokeConstructionAngle({ x: 0, y: 0 }, { x: 1, y: 1 })).toBeNull();
    expect(strokeConstructionAngle({ x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull();
    expect(
      strokeConstructionAngle({ x: 0, y: 0 }, { x: 2, y: 0 }, 5),
    ).toBeNull();
  });

  it('respects zoom scaling', () => {
    expect(
      strokeConstructionAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, 3, 0.5),
    ).toBeNull();
    expect(strokeConstructionAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, 3, 4)).toBe(
      0,
    );
  });
});

describe('parseConstructionAngles', () => {
  it('parses semicolon-separated degree values into radians', () => {
    expect(parseConstructionAngles('0;45;90')).toEqual([
      0,
      Math.PI / 4,
      Math.PI / 2,
    ]);
  });

  it('handles whitespace and negative values', () => {
    expect(parseConstructionAngles(' 30 ; -45 ')).toEqual([
      Math.PI / 6,
      -Math.PI / 4,
    ]);
  });

  it('returns null for empty or invalid input', () => {
    expect(parseConstructionAngles('')).toBeNull();
    expect(parseConstructionAngles('   ')).toBeNull();
    expect(parseConstructionAngles('abc')).toBeNull();
    expect(parseConstructionAngles('0;abc;90')).toBeNull();
    expect(parseConstructionAngles('0;;90')).toBeNull();
    expect(parseConstructionAngles('0;')).toBeNull();
    expect(parseConstructionAngles('0;Infinity')).toBeNull();
  });
});
