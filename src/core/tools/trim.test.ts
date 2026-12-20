import { describe, expect, it } from 'vitest';
import { trimLineAtPoint } from './trim';

describe('trimLineAtPoint', () => {
  it('removes the segment between two cutting intersections', () => {
    const target = { id: 'target', layerId: 'layer-0', type: 'line' as const, start: { x: 0, y: 0 }, end: { x: 10, y: 0 } };
    const cutters = [
      { id: 'left', layerId: 'layer-0', type: 'line' as const, start: { x: 3, y: -2 }, end: { x: 3, y: 2 } },
      { id: 'right', layerId: 'layer-0', type: 'line' as const, start: { x: 7, y: -2 }, end: { x: 7, y: 2 } },
    ];
    expect(trimLineAtPoint(target, [target, ...cutters], { x: 5, y: 0 }, 0.1, () => 'new')).toEqual([
      { ...target, start: { x: 0, y: 0 }, end: { x: 3, y: 0 } },
      { ...target, id: 'new', start: { x: 7, y: 0 }, end: { x: 10, y: 0 } },
    ]);
  });

  it('does not trim when the target has no cutter intersections', () => {
    const target = { id: 'target', layerId: 'layer-0', type: 'line' as const, start: { x: 0, y: 0 }, end: { x: 10, y: 0 } };
    expect(trimLineAtPoint(target, [target], { x: 5, y: 0 }, 0.1, () => 'new')).toBeNull();
  });
});
