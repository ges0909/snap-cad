import { describe, expect, it } from 'vitest';
import {
  applyGrip,
  arcContainsAngle,
  cloneEntities,
  canStretchEntity,
  entityBounds,
  entityGrips,
  entityPoints,
  unionBounds,
  entityReferencePoint,
  marqueeMatches,
  mirrorEntity,
  moveEntityPoints,
  rectangleCorners,
  referenceScaleFactor,
  referenceStretchAxis,
  rotateEntity,
  scaleEntity,
  stretchEntity,
  translateEntity,
} from './geometry';

import { makeIdFactory } from '../testHelpers';

const base = { id: 'e1', layerId: 'layer-0' };

describe('entity geometry', () => {
  it('accepts arc endpoints within rounding tolerance across zero', () => {
    expect(arcContainsAngle(5.8, 0.2, 5.8 - 1e-12)).toBe(true);
    expect(arcContainsAngle(5.8, 0.2, 0.2 + 1e-12)).toBe(true);
    expect(arcContainsAngle(5.8, 0.2, 3)).toBe(false);
    expect(arcContainsAngle(0.2, 5.8, 0.2 + 1e-12, false)).toBe(true);
  });

  it('calculates bounds for line and circle data', () => {
    expect(
      entityBounds({
        ...base,
        type: 'line',
        start: { x: 2, y: 4 },
        end: { x: -1, y: 3 },
      }),
    ).toEqual({ minX: -1, minY: 3, maxX: 2, maxY: 4 });
    expect(
      entityBounds({
        ...base,
        type: 'circle',
        center: { x: 3, y: 2 },
        radius: 5,
      }),
    ).toEqual({ minX: -2, minY: -3, maxX: 8, maxY: 7 });
  });

  it('includes extrema inside an arc sweep', () => {
    expect(
      entityBounds({
        ...base,
        type: 'arc',
        center: { x: 0, y: 0 },
        radius: 2,
        startAngle: 0,
        endAngle: Math.PI,
      }),
    ).toEqual({ minX: -2, minY: 0, maxX: 2, maxY: 2 });
  });

  it('rotates rectangle corners', () => {
    const corners = rectangleCorners({ x: 0, y: 0 }, 2, 1, Math.PI / 2);
    expect(corners[1]!.x).toBeCloseTo(0);
    expect(corners[1]!.y).toBeCloseTo(2);
  });

  it('translates every entity shape without changing dimensions or metadata', () => {
    const delta = { x: 3, y: -2 };
    expect(
      translateEntity(
        {
          ...base,
          groupId: 'group-1',
          type: 'line',
          start: { x: 1, y: 2 },
          end: { x: 4, y: 5 },
        },
        delta,
      ),
    ).toMatchObject({
      start: { x: 4, y: 0 },
      end: { x: 7, y: 3 },
      groupId: 'group-1',
    });
    expect(
      translateEntity(
        { ...base, type: 'circle', center: { x: 1, y: 2 }, radius: 5 },
        delta,
      ),
    ).toMatchObject({ center: { x: 4, y: 0 }, radius: 5 });
    expect(
      translateEntity(
        {
          ...base,
          type: 'arc',
          center: { x: 1, y: 2 },
          radius: 5,
          startAngle: 0,
          endAngle: 1,
        },
        delta,
      ),
    ).toMatchObject({
      center: { x: 4, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: 1,
    });
    expect(
      translateEntity(
        {
          ...base,
          type: 'rectangle',
          origin: { x: 1, y: 2 },
          width: 4,
          height: 6,
          rotation: 0.5,
        },
        delta,
      ),
    ).toMatchObject({
      origin: { x: 4, y: 0 },
      width: 4,
      height: 6,
      rotation: 0.5,
    });
    expect(
      translateEntity(
        {
          ...base,
          type: 'polyline',
          vertices: [
            { x: 1, y: 2 },
            { x: 4, y: 5 },
          ],
          closed: false,
        },
        delta,
      ),
    ).toMatchObject({
      vertices: [
        { x: 4, y: 0 },
        { x: 7, y: 3 },
      ],
      closed: false,
    });
  });

  it('clones entities with fresh ids, remapped group ids, and fallback layer resolution', () => {
    const copies = cloneEntities(
      [
        {
          id: 'a',
          layerId: 'layer-0',
          groupId: 'g1',
          type: 'line',
          start: { x: 0, y: 0 },
          end: { x: 2, y: 0 },
        },
        {
          id: 'b',
          layerId: 'missing',
          groupId: 'g1',
          type: 'circle',
          center: { x: 1, y: 1 },
          radius: 3,
        },
      ],
      { x: 5, y: -1 },
      makeIdFactory('id'),
      (layerId) => (layerId === 'missing' ? 'layer-0' : layerId),
    );
    expect(copies.map((entity) => entity.id)).not.toEqual(['a', 'b']);
    expect(copies[0]!.groupId).toBe(copies[1]!.groupId);
    expect(copies[0]!.groupId).not.toBe('g1');
    expect(copies[0]).toMatchObject({
      layerId: 'layer-0',
      start: { x: 5, y: -1 },
      end: { x: 7, y: -1 },
    });
    expect(copies[1]).toMatchObject({
      layerId: 'layer-0',
      center: { x: 6, y: 0 },
      radius: 3,
    });
  });

  it('strips the cornerConnector marker from line and arc clones', () => {
    const taggedLine = {
      ...base,
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
      cornerConnector: true,
    };
    const taggedArc = {
      ...base,
      id: 'e2',
      type: 'arc' as const,
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: 1,
      cornerConnector: true,
    };
    const copies = cloneEntities(
      [taggedLine, taggedArc],
      { x: 1, y: 1 },
      makeIdFactory('id'),
    );
    expect(copies).toHaveLength(2);
    // The copies are independent user geometry: no connector marker, so
    // re-treating a corner never matches (and deletes) them.
    expect('cornerConnector' in copies[0]!).toBe(false);
    expect('cornerConnector' in copies[1]!).toBe(false);
    // Originals keep their marker.
    expect(taggedLine.cornerConnector).toBe(true);
    expect(taggedArc.cornerConnector).toBe(true);
  });

  it('selects and moves position-based control points', () => {
    const line = {
      ...base,
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    };
    expect(entityPoints(line)).toEqual([
      { index: 0, point: { x: 0, y: 0 } },
      { index: 1, point: { x: 10, y: 0 } },
    ]);
    expect(moveEntityPoints(line, [1], { x: 0, y: 5 })).toMatchObject({
      start: { x: 0, y: 0 },
      end: { x: 10, y: 5 },
    });
    expect(moveEntityPoints(line, [0, 1], { x: 3, y: 3 })).toMatchObject({
      start: { x: 3, y: 3 },
      end: { x: 13, y: 3 },
    });
    expect(moveEntityPoints(line, [5], { x: 1, y: 1 })).toBeNull();
    const polyline = {
      ...base,
      type: 'polyline' as const,
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    };
    expect(entityPoints(polyline)).toHaveLength(3);
    expect(moveEntityPoints(polyline, [1], { x: -5, y: 5 })).toMatchObject({
      vertices: [
        { x: 0, y: 0 },
        { x: 5, y: 5 },
        { x: 10, y: 10 },
      ],
    });
    const circle = {
      ...base,
      type: 'circle' as const,
      center: { x: 1, y: 1 },
      radius: 2,
    };
    expect(entityPoints(circle)).toEqual([{ index: 0, point: { x: 1, y: 1 } }]);
    expect(moveEntityPoints(circle, [0], { x: 2, y: 0 })).toMatchObject({
      center: { x: 3, y: 1 },
      radius: 2,
    });
    expect(moveEntityPoints(circle, [1], { x: 2, y: 0 })).toBeNull();
    const rectangle = {
      ...base,
      type: 'rectangle' as const,
      origin: { x: 0, y: 0 },
      width: 2,
      height: 1,
    };
    expect(entityPoints(rectangle)).toEqual([
      { index: 0, point: { x: 0, y: 0 } },
      { index: 1, point: { x: 2, y: 0 } },
      { index: 2, point: { x: 2, y: 1 } },
      { index: 3, point: { x: 0, y: 1 } },
    ]);
  });

  it('exposes rectangle corner points in grip order, with and without rotation', () => {
    for (const rotation of [undefined, Math.PI / 3]) {
      const rectangle = {
        ...base,
        type: 'rectangle' as const,
        origin: { x: 1, y: 2 },
        width: 4,
        height: 2,
        rotation,
      };
      const points = entityPoints(rectangle);
      expect(points.map((entry) => entry.index)).toEqual([0, 1, 2, 3]);
      expect(points.map((entry) => entry.point)).toEqual(
        entityGrips(rectangle),
      );
    }
  });

  it('moves a single rectangle corner exactly like applyGrip', () => {
    const rectangle = {
      ...base,
      type: 'rectangle' as const,
      origin: { x: 1, y: 2 },
      width: 4,
      height: 2,
      rotation: Math.PI / 2,
    };
    const corner = entityPoints(rectangle)[2]!.point;
    const delta = { x: -4, y: 6 };
    const target = { x: corner.x + delta.x, y: corner.y + delta.y };
    const moved = moveEntityPoints(rectangle, [2], delta);
    expect(moved).toEqual(applyGrip(rectangle, 2, target));
    if (moved?.type !== 'rectangle') throw new Error('expected rectangle');
    // The opposite corner stays fixed and the rotation is preserved.
    const before = entityGrips(rectangle);
    const after = entityGrips(moved);
    expect(after[0]!.x).toBeCloseTo(before[0]!.x);
    expect(after[0]!.y).toBeCloseTo(before[0]!.y);
    expect(moved.rotation).toBeCloseTo(Math.PI / 2);
    expect(moved.id).toBe(rectangle.id);
    expect(moved.layerId).toBe(rectangle.layerId);
  });

  it('translates the whole rectangle when all four corners are selected', () => {
    const rectangle = {
      ...base,
      type: 'rectangle' as const,
      origin: { x: 1, y: 2 },
      width: 4,
      height: 2,
      rotation: 0.3,
    };
    const moved = moveEntityPoints(rectangle, [0, 1, 2, 3], { x: 5, y: -3 });
    expect(moved).toMatchObject({
      origin: { x: 6, y: -1 },
      width: 4,
      height: 2,
      rotation: 0.3,
    });
  });

  it('rejects unsupported rectangle point sets and degenerate results', () => {
    const rectangle = {
      ...base,
      type: 'rectangle' as const,
      origin: { x: 0, y: 0 },
      width: 2,
      height: 1,
    };
    expect(moveEntityPoints(rectangle, [0, 1], { x: 1, y: 1 })).toBeNull();
    expect(moveEntityPoints(rectangle, [0, 1, 2], { x: 1, y: 1 })).toBeNull();
    expect(moveEntityPoints(rectangle, [], { x: 1, y: 1 })).toBeNull();
    expect(moveEntityPoints(rectangle, [4], { x: 1, y: 1 })).toBeNull();
    expect(moveEntityPoints(rectangle, [-1], { x: 1, y: 1 })).toBeNull();
    // Dragging a corner onto the opposite one would collapse the rectangle.
    expect(moveEntityPoints(rectangle, [2], { x: -2, y: -1 })).toBeNull();
  });

  it('determines the reference point for Ctrl+click duplication', () => {
    expect(
      entityReferencePoint({
        ...base,
        type: 'line',
        start: { x: 1, y: 2 },
        end: { x: 3, y: 4 },
      }),
    ).toEqual({ x: 1, y: 2 });
    expect(
      entityReferencePoint({
        ...base,
        type: 'circle',
        center: { x: 5, y: 6 },
        radius: 2,
      }),
    ).toEqual({ x: 5, y: 6 });
    expect(
      entityReferencePoint({
        ...base,
        type: 'arc',
        center: { x: 5, y: 6 },
        radius: 2,
        startAngle: 0,
        endAngle: 1,
      }),
    ).toEqual({ x: 5, y: 6 });
    expect(
      entityReferencePoint({
        ...base,
        type: 'rectangle',
        origin: { x: 7, y: 8 },
        width: 2,
        height: 1,
      }),
    ).toEqual({ x: 7, y: 8 });
    expect(
      entityReferencePoint({
        ...base,
        type: 'polyline',
        vertices: [
          { x: 9, y: 10 },
          { x: 1, y: 1 },
        ],
        closed: false,
      }),
    ).toEqual({ x: 9, y: 10 });
  });

  it('exposes control-point grips per entity type', () => {
    expect(
      entityGrips({
        ...base,
        type: 'line',
        start: { x: 0, y: 0 },
        end: { x: 2, y: 0 },
      }),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    ]);
    expect(
      entityGrips({
        ...base,
        type: 'polyline',
        vertices: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
          { x: 2, y: 2 },
        ],
        closed: false,
      }),
    ).toHaveLength(3);
    expect(
      entityGrips({
        ...base,
        type: 'rectangle',
        origin: { x: 0, y: 0 },
        width: 2,
        height: 1,
      }),
    ).toHaveLength(4);
    expect(
      entityGrips({
        ...base,
        type: 'circle',
        center: { x: 0, y: 0 },
        radius: 2,
      }),
    ).toHaveLength(5);
    expect(
      entityGrips({
        ...base,
        type: 'arc',
        center: { x: 0, y: 0 },
        radius: 2,
        startAngle: 0,
        endAngle: 1,
      }),
    ).toHaveLength(3);
  });

  it('resizes rotated rectangles in their local frame without moving the opposite corner', () => {
    const rectangle = {
      ...base,
      type: 'rectangle' as const,
      origin: { x: 1, y: 2 },
      width: 4,
      height: 2,
      rotation: Math.PI / 2,
    };
    const updated = applyGrip(rectangle, 2, { x: -3, y: 8 });
    if (updated?.type !== 'rectangle') throw new Error('expected rectangle');
    expect(updated.width).toBeCloseTo(6);
    expect(updated.height).toBeCloseTo(4);
    expect(updated.rotation).toBeCloseTo(Math.PI / 2);
    const grips = entityGrips(updated);
    expect(grips[0]!.x).toBeCloseTo(1);
    expect(grips[0]!.y).toBeCloseTo(2);
    expect(grips[2]!.x).toBeCloseTo(-3);
    expect(grips[2]!.y).toBeCloseTo(8);
  });

  it('moves grips and resizes rectangles around the opposite corner', () => {
    const line = {
      ...base,
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 2, y: 0 },
    };
    expect(applyGrip(line, 1, { x: 5, y: 3 })).toMatchObject({
      end: { x: 5, y: 3 },
    });
    expect(applyGrip(line, 5, { x: 5, y: 3 })).toBeNull();
    const rectangle = {
      ...base,
      type: 'rectangle' as const,
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    // Drag corner 2 (top right) to (14, 12): opposite corner 0 stays fixed.
    expect(applyGrip(rectangle, 2, { x: 14, y: 12 })).toMatchObject({
      origin: { x: 0, y: 0 },
      width: 14,
      height: 12,
    });
    // Drag corner 0 (bottom left) past the opposite corner: origin follows the minimum.
    expect(applyGrip(rectangle, 0, { x: -2, y: -3 })).toMatchObject({
      origin: { x: -2, y: -3 },
      width: 12,
      height: 13,
    });
    expect(applyGrip(rectangle, 1, { x: 0, y: 0 })).toBeNull();
    const circle = {
      ...base,
      type: 'circle' as const,
      center: { x: 0, y: 0 },
      radius: 2,
    };
    expect(applyGrip(circle, 0, { x: 1, y: 1 })).toMatchObject({
      center: { x: 1, y: 1 },
      radius: 2,
    });
    expect(applyGrip(circle, 1, { x: 3, y: 4 })).toMatchObject({ radius: 5 });
    const arc = {
      ...base,
      type: 'arc' as const,
      center: { x: 0, y: 0 },
      radius: 2,
      startAngle: 0,
      endAngle: 1,
    };
    expect(applyGrip(arc, 2, { x: 0, y: 2 })).toMatchObject({
      endAngle: Math.PI / 2,
    });
    expect(applyGrip(arc, 1, { x: 0, y: 0 })).toBeNull();
    expect(applyGrip(arc, 2, { x: 2, y: 0 })).toBeNull();
  });
});

describe('entity transformations', () => {
  const expectVecClose = (
    actual: { x: number; y: number } | undefined,
    x: number,
    y: number,
  ) => {
    expect(actual).toBeDefined();
    expect(actual!.x).toBeCloseTo(x);
    expect(actual!.y).toBeCloseTo(y);
  };

  it('rotateEntity rotates all five entity types counterclockwise around the center', () => {
    const center = { x: 1, y: 1 };
    const radians = Math.PI / 2;

    const line = rotateEntity(
      { ...base, type: 'line', start: { x: 2, y: 1 }, end: { x: 1, y: 2 } },
      center,
      radians,
    );
    if (line.type !== 'line') throw new Error('expected line');
    expectVecClose(line.start, 1, 2);
    expectVecClose(line.end, 0, 1);

    const circle = rotateEntity(
      { ...base, type: 'circle', center: { x: 3, y: 1 }, radius: 2 },
      center,
      radians,
    );
    if (circle.type !== 'circle') throw new Error('expected circle');
    expectVecClose(circle.center, 1, 3);
    expect(circle.radius).toBe(2);

    const arc = rotateEntity(
      {
        ...base,
        type: 'arc',
        center: { x: 1, y: 3 },
        radius: 2,
        startAngle: 0,
        endAngle: 1,
        counterClockwise: true,
      },
      center,
      radians,
    );
    if (arc.type !== 'arc') throw new Error('expected arc');
    expectVecClose(arc.center, -1, 1);
    expect(arc.startAngle).toBeCloseTo(Math.PI / 2);
    expect(arc.endAngle).toBeCloseTo(1 + Math.PI / 2);
    expect(arc.counterClockwise).toBe(true);

    const rectangle = rotateEntity(
      {
        ...base,
        type: 'rectangle',
        origin: { x: 2, y: 1 },
        width: 2,
        height: 1,
        rotation: 0.3,
      },
      center,
      radians,
    );
    if (rectangle.type !== 'rectangle') throw new Error('expected rectangle');
    expectVecClose(rectangle.origin, 1, 2);
    expect(rectangle.rotation).toBeCloseTo(0.3 + Math.PI / 2);
    expect(rectangle.width).toBe(2);
    expect(rectangle.height).toBe(1);

    const polyline = rotateEntity(
      {
        ...base,
        type: 'polyline',
        vertices: [
          { x: 2, y: 1 },
          { x: 1, y: 2 },
        ],
        closed: false,
      },
      center,
      radians,
    );
    if (polyline.type !== 'polyline') throw new Error('expected polyline');
    expect(polyline.vertices).toHaveLength(2);
    expectVecClose(polyline.vertices[0], 1, 2);
    expectVecClose(polyline.vertices[1], 0, 1);
  });

  it('mirrorEntity mirrors all five entity types across the axis', () => {
    // Axis through (0,0) and (1,1): phi = PI/4, reflection across y=x swaps coordinates.
    const axisStart = { x: 0, y: 0 };
    const axisEnd = { x: 1, y: 1 };

    const line = mirrorEntity(
      { ...base, type: 'line', start: { x: 1, y: 2 }, end: { x: 3, y: 4 } },
      axisStart,
      axisEnd,
    );
    if (line.type !== 'line') throw new Error('expected line');
    expectVecClose(line.start, 2, 1);
    expectVecClose(line.end, 4, 3);

    const circle = mirrorEntity(
      { ...base, type: 'circle', center: { x: 2, y: 3 }, radius: 5 },
      axisStart,
      axisEnd,
    );
    if (circle.type !== 'circle') throw new Error('expected circle');
    expectVecClose(circle.center, 3, 2);
    expect(circle.radius).toBe(5);

    const arc = mirrorEntity(
      {
        ...base,
        type: 'arc',
        center: { x: 2, y: 3 },
        radius: 2,
        startAngle: 0.5,
        endAngle: 1.5,
        counterClockwise: true,
      },
      axisStart,
      axisEnd,
    );
    if (arc.type !== 'arc') throw new Error('expected arc');
    expectVecClose(arc.center, 3, 2);
    expect(arc.startAngle).toBeCloseTo(Math.PI / 2 - 0.5);
    expect(arc.endAngle).toBeCloseTo(Math.PI / 2 - 1.5);
    expect(arc.counterClockwise).toBe(false);

    const rectangle = {
      ...base,
      type: 'rectangle' as const,
      origin: { x: 1, y: 1 },
      width: 2,
      height: 1,
      rotation: 0.4,
    };
    const mirrored = mirrorEntity(rectangle, axisStart, axisEnd);
    if (mirrored.type !== 'rectangle') throw new Error('expected rectangle');
    expect(mirrored.width).toBe(2);
    expect(mirrored.height).toBe(1);
    expect(mirrored.rotation).toBeCloseTo(Math.PI / 2 - 0.4);
    // The mirrored rectangle's corners must equal the reflection of the original corners.
    const reflect = (p: { x: number; y: number }) => ({ x: p.y, y: p.x }); // reflection across y=x
    const reflected = rectangleCorners(
      rectangle.origin,
      rectangle.width,
      rectangle.height,
      rectangle.rotation,
    ).map(reflect);
    const actual = rectangleCorners(
      mirrored.origin,
      mirrored.width,
      mirrored.height,
      mirrored.rotation ?? 0,
    );
    const byCoord = (
      a: { x: number; y: number },
      b: { x: number; y: number },
    ) => a.x - b.x || a.y - b.y;
    const sortedActual = [...actual].sort(byCoord);
    const sortedExpected = [...reflected].sort(byCoord);
    expect(sortedActual).toHaveLength(4);
    sortedActual.forEach((corner, index) => {
      expect(corner.x).toBeCloseTo(sortedExpected[index]!.x);
      expect(corner.y).toBeCloseTo(sortedExpected[index]!.y);
    });

    const polyline = mirrorEntity(
      {
        ...base,
        type: 'polyline',
        vertices: [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
        closed: false,
      },
      axisStart,
      axisEnd,
    );
    if (polyline.type !== 'polyline') throw new Error('expected polyline');
    expect(polyline.vertices).toHaveLength(2);
    expectVecClose(polyline.vertices[0], 2, 1);
    expectVecClose(polyline.vertices[1], 4, 3);
  });

  it('scaleEntity scales all five entity types relative to the anchor', () => {
    const anchor = { x: 1, y: 1 };

    const line = scaleEntity(
      { ...base, type: 'line', start: { x: 2, y: 1 }, end: { x: 1, y: 3 } },
      anchor,
      2,
    );
    if (line?.type !== 'line') throw new Error('expected line');
    expectVecClose(line.start, 3, 1);
    expectVecClose(line.end, 1, 5);

    const circle = scaleEntity(
      { ...base, type: 'circle', center: { x: 3, y: 1 }, radius: 2 },
      anchor,
      2,
    );
    if (circle?.type !== 'circle') throw new Error('expected circle');
    expectVecClose(circle.center, 5, 1);
    expect(circle.radius).toBe(4);

    const arc = scaleEntity(
      {
        ...base,
        type: 'arc',
        center: { x: 1, y: 3 },
        radius: 2,
        startAngle: 0,
        endAngle: 1,
      },
      anchor,
      2,
    );
    if (arc?.type !== 'arc') throw new Error('expected arc');
    expectVecClose(arc.center, 1, 5);
    expect(arc.radius).toBe(4);
    expect(arc.startAngle).toBe(0);
    expect(arc.endAngle).toBe(1);

    const rectangle = scaleEntity(
      {
        ...base,
        type: 'rectangle',
        origin: { x: 2, y: 1 },
        width: 2,
        height: 1,
        rotation: 0.5,
      },
      anchor,
      2,
    );
    if (rectangle?.type !== 'rectangle') throw new Error('expected rectangle');
    expectVecClose(rectangle.origin, 3, 1);
    expect(rectangle.width).toBe(4);
    expect(rectangle.height).toBe(2);
    expect(rectangle.rotation).toBe(0.5);

    const polyline = scaleEntity(
      {
        ...base,
        type: 'polyline',
        vertices: [
          { x: 2, y: 1 },
          { x: 1, y: 3 },
        ],
        closed: false,
      },
      anchor,
      2,
    );
    if (polyline?.type !== 'polyline') throw new Error('expected polyline');
    expect(polyline.vertices).toHaveLength(2);
    expectVecClose(polyline.vertices[0], 3, 1);
    expectVecClose(polyline.vertices[1], 1, 5);
  });

  it('scaleEntity rejects non-positive and non-finite factors', () => {
    const line = {
      ...base,
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
    };
    expect(scaleEntity(line, { x: 0, y: 0 }, 0)).toBeNull();
    expect(scaleEntity(line, { x: 0, y: 0 }, -2)).toBeNull();
    expect(scaleEntity(line, { x: 0, y: 0 }, NaN)).toBeNull();
    expect(scaleEntity(line, { x: 0, y: 0 }, Infinity)).toBeNull();
  });

  it('stretchEntity stretches a line along the axis and keeps the perpendicular component', () => {
    const line = stretchEntity(
      { ...base, type: 'line', start: { x: 1, y: 1 }, end: { x: 3, y: 2 } },
      { x: 0, y: 0 },
      0,
      2,
    );
    if (line?.type !== 'line') throw new Error('expected line');
    expectVecClose(line.start, 2, 1);
    expectVecClose(line.end, 6, 2);
  });

  it('stretchEntity keeps the anchor fixed and stretches along a rotated axis', () => {
    const anchor = { x: 1, y: 1 };
    const fixed = stretchEntity(
      { ...base, type: 'line', start: anchor, end: { x: 1, y: 5 } },
      anchor,
      Math.PI / 2,
      3,
    );
    if (fixed?.type !== 'line') throw new Error('expected line');
    expectVecClose(fixed.start, 1, 1);
    expectVecClose(fixed.end, 1, 13);

    const diagonal = stretchEntity(
      { ...base, type: 'line', start: { x: 0, y: 0 }, end: { x: 1, y: 0 } },
      { x: 0, y: 0 },
      Math.PI / 4,
      2,
    );
    if (diagonal?.type !== 'line') throw new Error('expected line');
    expectVecClose(diagonal.end, 1.5, 0.5);
  });

  it('stretchEntity stretches polyline vertices and keeps metadata', () => {
    const polyline = stretchEntity(
      {
        ...base,
        groupId: 'group-1',
        type: 'polyline',
        vertices: [
          { x: 1, y: 1 },
          { x: 3, y: 2 },
        ],
        closed: true,
      },
      { x: 0, y: 0 },
      0,
      2,
    );
    if (polyline?.type !== 'polyline') throw new Error('expected polyline');
    expect(polyline.closed).toBe(true);
    expect(polyline.groupId).toBe('group-1');
    expectVecClose(polyline.vertices[0], 2, 1);
    expectVecClose(polyline.vertices[1], 6, 2);
  });

  it('stretchEntity rejects unsupported types, smart walls and invalid factors', () => {
    const anchor = { x: 0, y: 0 };
    expect(
      canStretchEntity({ ...base, type: 'circle', center: anchor, radius: 1 }),
    ).toBe(false);
    expect(
      canStretchEntity({
        ...base,
        type: 'arc',
        center: anchor,
        radius: 1,
        startAngle: 0,
        endAngle: 1,
      }),
    ).toBe(false);
    expect(
      canStretchEntity({
        ...base,
        type: 'rectangle',
        origin: anchor,
        width: 1,
        height: 1,
        rotation: 0,
      }),
    ).toBe(false);
    expect(
      canStretchEntity({
        ...base,
        type: 'ellipse',
        center: anchor,
        radiusX: 2,
        radiusY: 1,
        rotation: 0,
      }),
    ).toBe(false);
    expect(
      canStretchEntity({
        ...base,
        type: 'polyline',
        vertices: [anchor, { x: 1, y: 0 }],
        closed: false,
        wallThickness: 0.5,
      }),
    ).toBe(false);
    expect(
      canStretchEntity({
        ...base,
        type: 'polyline',
        vertices: [anchor, { x: 1, y: 0 }],
        closed: false,
        wallSources: [
          {
            id: 'e1',
            axisStart: anchor,
            axisEnd: { x: 1, y: 0 },
            offset: { x: 0, y: 0.5 },
          },
        ],
      }),
    ).toBe(false);
    expect(
      canStretchEntity({
        ...base,
        type: 'polyline',
        vertices: [anchor, { x: 1, y: 0 }],
        closed: false,
      }),
    ).toBe(true);

    const line = {
      ...base,
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
    };
    expect(stretchEntity(line, anchor, 0, 0)).toBeNull();
    expect(stretchEntity(line, anchor, 0, -2)).toBeNull();
    expect(stretchEntity(line, anchor, 0, NaN)).toBeNull();
    expect(
      stretchEntity(
        { ...base, type: 'circle', center: anchor, radius: 1 },
        anchor,
        0,
        2,
      ),
    ).toBeNull();
  });
});

describe('marqueeMatches', () => {
  const area = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
  it('enclosed selection requires full containment', () => {
    expect(
      marqueeMatches({ minX: 2, minY: 2, maxX: 5, maxY: 5 }, area, false),
    ).toBe(true);
    expect(
      marqueeMatches({ minX: -2, minY: 2, maxX: 5, maxY: 5 }, area, false),
    ).toBe(false);
  });
  it('crossing selection also matches intersecting bounds', () => {
    expect(
      marqueeMatches({ minX: -2, minY: 2, maxX: 5, maxY: 5 }, area, true),
    ).toBe(true);
    expect(
      marqueeMatches({ minX: 20, minY: 20, maxX: 30, maxY: 30 }, area, true),
    ).toBe(false);
  });
});

describe('unionBounds', () => {
  it('grows a box and ignores missing boxes', () => {
    const a = { minX: 0, minY: 0, maxX: 2, maxY: 1 };
    const b = { minX: -1, minY: 0.5, maxX: 1, maxY: 3 };
    expect(unionBounds(a, b)).toEqual({ minX: -1, minY: 0, maxX: 2, maxY: 3 });
    expect(unionBounds(null, a)).toEqual(a);
    expect(unionBounds(null, a)).not.toBe(a);
    expect(unionBounds(a, null)).toBe(a);
    expect(unionBounds(null, null)).toBeNull();
  });
});

describe('ellipse entities', () => {
  const ellipse = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rotation = 0,
  ) => ({
    id: 'e1',
    layerId: 'layer',
    type: 'ellipse' as const,
    center: { x: cx, y: cy },
    radiusX: rx,
    radiusY: ry,
    rotation,
  });

  it('computes axis-aligned ellipse bounds', () => {
    expect(entityBounds(ellipse(0, 0, 10, 5))).toEqual({
      minX: -10,
      minY: -5,
      maxX: 10,
      maxY: 5,
    });
  });

  it('computes rotated ellipse bounds', () => {
    // 90° rotation swaps the axes
    const bounds = entityBounds(ellipse(0, 0, 10, 5, Math.PI / 2));
    expect(bounds.minX).toBeCloseTo(-5);
    expect(bounds.maxX).toBeCloseTo(5);
    expect(bounds.minY).toBeCloseTo(-10);
    expect(bounds.maxY).toBeCloseTo(10);
  });

  it('translates ellipse by moving its center', () => {
    const result = translateEntity(ellipse(0, 0, 10, 5), { x: 3, y: 4 });
    expect(result.type).toBe('ellipse');
    if (result.type === 'ellipse') {
      expect(result.center).toEqual({ x: 3, y: 4 });
      expect(result.radiusX).toBe(10);
      expect(result.radiusY).toBe(5);
    }
  });

  it('scales ellipse radii', () => {
    const result = scaleEntity(ellipse(0, 0, 10, 5), { x: 0, y: 0 }, 2);
    expect(result).not.toBeNull();
    if (result?.type === 'ellipse') {
      expect(result.radiusX).toBe(20);
      expect(result.radiusY).toBe(10);
    }
  });

  it('rotates ellipse center and rotation angle', () => {
    const result = rotateEntity(
      ellipse(10, 0, 5, 3),
      { x: 0, y: 0 },
      Math.PI / 2,
    );
    expect(result.type).toBe('ellipse');
    if (result.type === 'ellipse') {
      expect(result.center.x).toBeCloseTo(0);
      expect(result.center.y).toBeCloseTo(10);
      expect(result.rotation).toBeCloseTo(Math.PI / 2);
    }
  });

  it('exposes center and quadrant grips', () => {
    const grips = entityGrips(ellipse(0, 0, 10, 5));
    expect(grips.length).toBe(5); // center + 4 quadrant points
    expect(grips[0]!.x).toBeCloseTo(0);
    expect(grips[0]!.y).toBeCloseTo(0); // center
    expect(grips[1]!.x).toBeCloseTo(10);
    expect(grips[1]!.y).toBeCloseTo(0); // +x quadrant
    expect(grips[2]!.x).toBeCloseTo(0);
    expect(grips[2]!.y).toBeCloseTo(5); // +y quadrant
  });
});

describe('referenceScaleFactor', () => {
  it('returns the distance ratio of the two reference points', () => {
    expect(
      referenceScaleFactor({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 25 }),
    ).toBeCloseTo(2.5);
    expect(
      referenceScaleFactor(
        { x: 5, y: 5 },
        { x: 5, y: 5 + 4 },
        { x: 5 + 2, y: 5 },
      ),
    ).toBeCloseTo(0.5);
  });

  it('returns null when the beginning reference coincides with the anchor', () => {
    expect(
      referenceScaleFactor({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }),
    ).toBeNull();
  });

  it('returns 0 when the ending reference coincides with the anchor', () => {
    expect(
      referenceScaleFactor({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }),
    ).toBe(0);
  });
});

describe('referenceStretchAxis', () => {
  it('takes the angle from the beginning reference and the factor from the end projection', () => {
    const axis = referenceStretchAxis(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 25, y: 7 },
    );
    expect(axis).not.toBeNull();
    expect(axis!.angle).toBeCloseTo(0);
    expect(axis!.factor).toBeCloseTo(2.5);
  });

  it('supports angled axes', () => {
    const axis = referenceStretchAxis(
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 30, y: 30 },
    );
    expect(axis!.angle).toBeCloseTo(Math.PI / 4);
    expect(axis!.factor).toBeCloseTo(3);
  });

  it('returns null when the beginning reference coincides with the anchor', () => {
    expect(
      referenceStretchAxis({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }),
    ).toBeNull();
  });

  it('returns a non-positive factor when the end projects behind the anchor', () => {
    const axis = referenceStretchAxis(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: -5, y: 0 },
    );
    expect(axis!.factor).toBeCloseTo(-0.5);
  });
});
