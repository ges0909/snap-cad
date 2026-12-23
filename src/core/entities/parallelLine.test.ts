import { describe, expect, it } from 'vitest';
import { createParallelLine } from './parallelLine';

describe('createParallelLine', () => {
  it('creates a parallel line offset in the positive normal direction', () => {
    // Source: horizontal line from (0,0) to (10,0).
    // Normal is (0,1) (pointing up).
    // Click at (5, 3) → offset distance = 3.
    const result = createParallelLine(
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      { x: 5, y: 3 },
      'layer-0',
      'pl-1',
    );
    expect(result).toEqual({
      id: 'pl-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 0, y: 3 },
      end: { x: 10, y: 3 },
    });
  });

  it('creates a parallel line offset in the negative normal direction', () => {
    // Source: horizontal line from (0,0) to (10,0).
    // Normal is (0,1). Click at (5, -3) → offset distance = -3.
    const result = createParallelLine(
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      { x: 5, y: -3 },
      'layer-0',
      'pl-1',
    );
    expect(result).toEqual({
      id: 'pl-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 0, y: -3 },
      end: { x: 10, y: -3 },
    });
  });

  it('creates a parallel line for a vertical source line', () => {
    // Source: vertical line from (0,0) to (0,10).
    // Normal is (-1,0) (pointing left).
    // Click at (-4, 5) → offset distance = 4.
    const result = createParallelLine(
      { start: { x: 0, y: 0 }, end: { x: 0, y: 10 } },
      { x: -4, y: 5 },
      'layer-0',
      'pl-1',
    );
    expect(result).toEqual({
      id: 'pl-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: -4, y: 0 },
      end: { x: -4, y: 10 },
    });
  });

  it('creates a parallel line for a diagonal source line', () => {
    // Source: diagonal from (0,0) to (10,10).
    // Direction is (1,1)/√2, normal is (-1,1)/√2.
    // Click at (5, 15) → project onto normal.
    // offset = (5-0)*(-1/√2) + (15-0)*(1/√2) = (-5+15)/√2 = 10/√2 ≈ 7.071
    const result = createParallelLine(
      { start: { x: 0, y: 0 }, end: { x: 10, y: 10 } },
      { x: 5, y: 15 },
      'layer-0',
      'pl-1',
    );
    expect(result).not.toBeNull();
    expect(result?.type).toBe('line');
    // The parallel line should have the same direction as the source.
    const dx = result!.end.x - result!.start.x;
    const dy = result!.end.y - result!.start.y;
    expect(dx).toBeCloseTo(10);
    expect(dy).toBeCloseTo(10);
  });

  it('returns null for a degenerate source line (zero length)', () => {
    const result = createParallelLine(
      { start: { x: 5, y: 5 }, end: { x: 5, y: 5 } },
      { x: 10, y: 10 },
      'layer-0',
      'pl-1',
    );
    expect(result).toBeNull();
  });

  it('returns null when click is on the source line (zero offset)', () => {
    const result = createParallelLine(
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      { x: 5, y: 0 },
      'layer-0',
      'pl-1',
    );
    expect(result).toBeNull();
  });

  it('returns null when click is very close to the source line', () => {
    const result = createParallelLine(
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      { x: 5, y: 1e-9 },
      'layer-0',
      'pl-1',
    );
    expect(result).toBeNull();
  });
});
