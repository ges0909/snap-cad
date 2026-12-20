import { describe, expect, it } from 'vitest';
import { cloneEntities, entityBounds, rectangleCorners, translateEntity } from './geometry';
import { Arc, Circle, Line, Rectangle } from './Entities';

const base = { id: 'e1', layerId: 'layer-0' };

describe('entity geometry', () => {
  it('calculates bounds for line and circle data', () => {
    expect(entityBounds({ ...base, type: 'line', start: { x: 2, y: 4 }, end: { x: -1, y: 3 } })).toEqual({ minX: -1, minY: 3, maxX: 2, maxY: 4 });
    expect(entityBounds({ ...base, type: 'circle', center: { x: 3, y: 2 }, radius: 5 })).toEqual({ minX: -2, minY: -3, maxX: 8, maxY: 7 });
  });

  it('includes extrema inside an arc sweep', () => {
    expect(entityBounds({ ...base, type: 'arc', center: { x: 0, y: 0 }, radius: 2, startAngle: 0, endAngle: Math.PI })).toEqual({ minX: -2, minY: 0, maxX: 2, maxY: 2 });
  });

  it('rotates rectangle corners and exposes its edges', () => {
    const corners = rectangleCorners({ x: 0, y: 0 }, 2, 1, Math.PI / 2);
    expect(corners[1]!.x).toBeCloseTo(0);
    expect(corners[1]!.y).toBeCloseTo(2);
    const rectangle = new Rectangle({ ...base, type: 'rectangle', origin: { x: 0, y: 0 }, width: 2, height: 1 });
    expect(rectangle.edges).toHaveLength(4);
  });

  it('provides useful geometry through entity wrappers', () => {
    expect(new Line({ ...base, type: 'line', start: { x: 0, y: 0 }, end: { x: 2, y: 2 } }).midpoint).toEqual({ x: 1, y: 1 });
    expect(new Circle({ ...base, type: 'circle', center: { x: 1, y: 2 }, radius: 3 }).pointAt(0)).toEqual({ x: 4, y: 2 });
    expect(new Arc({ ...base, type: 'arc', center: { x: 0, y: 0 }, radius: 2, startAngle: 0, endAngle: Math.PI }).start).toEqual({ x: 2, y: 0 });
  });

  it('translates every entity shape without changing dimensions or metadata', () => {
    const delta = { x: 3, y: -2 };
    expect(translateEntity({ ...base, groupId: 'group-1', type: 'line', start: { x: 1, y: 2 }, end: { x: 4, y: 5 } }, delta))
      .toMatchObject({ start: { x: 4, y: 0 }, end: { x: 7, y: 3 }, groupId: 'group-1' });
    expect(translateEntity({ ...base, type: 'circle', center: { x: 1, y: 2 }, radius: 5 }, delta))
      .toMatchObject({ center: { x: 4, y: 0 }, radius: 5 });
    expect(translateEntity({ ...base, type: 'arc', center: { x: 1, y: 2 }, radius: 5, startAngle: 0, endAngle: 1 }, delta))
      .toMatchObject({ center: { x: 4, y: 0 }, radius: 5, startAngle: 0, endAngle: 1 });
    expect(translateEntity({ ...base, type: 'rectangle', origin: { x: 1, y: 2 }, width: 4, height: 6, rotation: 0.5 }, delta))
      .toMatchObject({ origin: { x: 4, y: 0 }, width: 4, height: 6, rotation: 0.5 });
    expect(translateEntity({ ...base, type: 'polyline', vertices: [{ x: 1, y: 2 }, { x: 4, y: 5 }], closed: false }, delta))
      .toMatchObject({ vertices: [{ x: 4, y: 0 }, { x: 7, y: 3 }], closed: false });
  });

  it('clones entities with fresh ids, remapped group ids, and fallback layer resolution', () => {
    let next = 0;
    const copies = cloneEntities([
      { id: 'a', layerId: 'layer-0', groupId: 'g1', type: 'line', start: { x: 0, y: 0 }, end: { x: 2, y: 0 } },
      { id: 'b', layerId: 'missing', groupId: 'g1', type: 'circle', center: { x: 1, y: 1 }, radius: 3 },
    ], { x: 5, y: -1 }, () => `id-${++next}`, layerId => layerId === 'missing' ? 'layer-0' : layerId);
    expect(copies.map(entity => entity.id)).not.toEqual(['a', 'b']);
    expect(copies[0]!.groupId).toBe(copies[1]!.groupId);
    expect(copies[0]!.groupId).not.toBe('g1');
    expect(copies[0]).toMatchObject({ layerId: 'layer-0', start: { x: 5, y: -1 }, end: { x: 7, y: -1 } });
    expect(copies[1]).toMatchObject({ layerId: 'layer-0', center: { x: 6, y: 0 }, radius: 3 });
  });
});
