import { describe, expect, it } from 'vitest';
import type { SnapType } from '../../assistant/SnapTypes';
import type { GeometryEntityData } from '../../storage/DocumentSchema';
import { makeDimensionAnchor, resolveAnchor } from '.';
import { applyGrip, moveEntityPoints, translateEntity } from '../geometry';

// Characterization tests for associativity: an anchor made from a snapped point
// resolves to that point, and follows the object when it moves.

const base = { layerId: 'layer' };
const entities: GeometryEntityData[] = [
  {
    ...base,
    id: 'line',
    type: 'line',
    start: { x: 0, y: 0 },
    end: { x: 4, y: 0 },
  },
  {
    ...base,
    id: 'arc',
    type: 'arc',
    center: { x: 10, y: 0 },
    radius: 2,
    startAngle: 0,
    endAngle: Math.PI / 2,
  },
  {
    ...base,
    id: 'cw',
    type: 'arc',
    center: { x: 20, y: 0 },
    radius: 2,
    startAngle: Math.PI / 2,
    endAngle: 0,
    counterClockwise: false,
  },
  { ...base, id: 'circle', type: 'circle', center: { x: 30, y: 0 }, radius: 3 },
  {
    ...base,
    id: 'rect',
    type: 'rectangle',
    origin: { x: 40, y: 0 },
    width: 6,
    height: 2,
  },
  {
    ...base,
    id: 'poly',
    type: 'polyline',
    vertices: [
      { x: 50, y: 0 },
      { x: 54, y: 0 },
      { x: 54, y: 4 },
    ],
    closed: true,
  },
];

const r2 = Math.SQRT2;
const cases: Array<[string, SnapType, string, { x: number; y: number }]> = [
  ['line start', 'endpoint', 'line', { x: 0, y: 0 }],
  ['line end', 'endpoint', 'line', { x: 4, y: 0 }],
  ['line midpoint', 'midpoint', 'line', { x: 2, y: 0 }],
  ['arc start', 'endpoint', 'arc', { x: 12, y: 0 }],
  ['arc end', 'endpoint', 'arc', { x: 10, y: 2 }],
  ['arc midpoint', 'midpoint', 'arc', { x: 10 + r2, y: r2 }],
  ['clockwise arc midpoint', 'midpoint', 'cw', { x: 20 + r2, y: r2 }],
  ['circle centre', 'center', 'circle', { x: 30, y: 0 }],
  ['rectangle corner', 'endpoint', 'rect', { x: 46, y: 2 }],
  ['rectangle vertex', 'vertex', 'rect', { x: 40, y: 2 }],
  ['rectangle edge midpoint', 'midpoint', 'rect', { x: 46, y: 1 }],
  ['rectangle centre', 'center', 'rect', { x: 43, y: 1 }],
  ['polyline vertex', 'vertex', 'poly', { x: 54, y: 4 }],
  ['polyline closing segment midpoint', 'midpoint', 'poly', { x: 52, y: 2 }],
  ['line body', 'on', 'line', { x: 3, y: 0 }],
  ['rectangle edge', 'on', 'rect', { x: 43, y: 0 }],
  ['rectangle side edge', 'on', 'rect', { x: 46, y: 1 }],
  ['polyline segment', 'on', 'poly', { x: 52, y: 0 }],
  ['polyline closing segment', 'on', 'poly', { x: 52, y: 2 }],
];

const delta = { x: 7, y: -3 };
const moved = entities.map((entity) => translateEntity(entity, delta));

describe('dimension anchors', () => {
  it.each(cases)(
    '%s resolves to the snapped point and follows a move',
    (_, type, id, point) => {
      const anchor = makeDimensionAnchor(
        point,
        { type, point, entityIds: [id], screenDistance: 0 },
        entities,
      );
      expect(anchor.entityId).toBe(id);
      const here = resolveAnchor(anchor, entities);
      expect(here.x).toBeCloseTo(point.x, 9);
      expect(here.y).toBeCloseTo(point.y, 9);
      const there = resolveAnchor(anchor, moved);
      expect(there.x).toBeCloseTo(point.x + delta.x, 9);
      expect(there.y).toBeCloseTo(point.y + delta.y, 9);
    },
  );

  it.each([
    [0, { x: 33, y: 0 }],
    [1, { x: 30, y: 3 }],
    [2, { x: 27, y: 0 }],
    [3, { x: 30, y: -3 }],
  ])('circle quadrant %i follows a move', (index, point) => {
    const anchor = makeDimensionAnchor(
      point,
      { type: 'quadrant', point, entityIds: ['circle'], screenDistance: 0 },
      entities,
    );
    expect(anchor.quadrantIndex).toBe(index);
    const there = resolveAnchor(anchor, moved);
    expect(there.x).toBeCloseTo(point.x + delta.x, 9);
    expect(there.y).toBeCloseTo(point.y + delta.y, 9);
  });

  it('reads quadrant anchors from older files by their stored point', () => {
    const legacy = {
      entityId: 'circle',
      anchorType: 'quadrant' as const,
      fallbackPoint: { x: 30, y: 3 },
    };
    expect(resolveAnchor(legacy, entities)).toEqual({ x: 30, y: 3 });
  });

  it('keeps the plain point when nothing was snapped', () => {
    const anchor = makeDimensionAnchor({ x: 1, y: 2 }, null, entities);
    expect(anchor.entityId).toBe('');
    expect(resolveAnchor(anchor, moved)).toEqual({ x: 1, y: 2 });
  });

  it("stores 'on' snap anchors on polyline and rectangle segments", () => {
    const point = { x: 52, y: 0 };
    const anchor = makeDimensionAnchor(
      point,
      { type: 'on', point, entityIds: ['poly'], screenDistance: 0 },
      entities,
    );
    expect(anchor).toMatchObject({
      entityId: 'poly',
      anchorType: 'line_parameter',
      segmentIndex: 0,
      lineParameter: 0.5,
    });
    // Stays associative when the polyline moves.
    const there = resolveAnchor(anchor, moved);
    expect(there.x).toBeCloseTo(point.x + delta.x, 9);
    expect(there.y).toBeCloseTo(point.y + delta.y, 9);
    // Rectangle edge likewise (right edge, segment 1).
    const rectPoint = { x: 46, y: 1 };
    const rectAnchor = makeDimensionAnchor(
      rectPoint,
      { type: 'on', point: rectPoint, entityIds: ['rect'], screenDistance: 0 },
      entities,
    );
    expect(rectAnchor).toMatchObject({
      entityId: 'rect',
      anchorType: 'line_parameter',
      segmentIndex: 1,
      lineParameter: 0.5,
    });
    const rectThere = resolveAnchor(rectAnchor, moved);
    expect(rectThere.x).toBeCloseTo(rectPoint.x + delta.x, 9);
    expect(rectThere.y).toBeCloseTo(rectPoint.y + delta.y, 9);
  });

  it('falls back to the stored point when the object is gone or does not fit', () => {
    const fallbackPoint = { x: 9, y: 9 };
    expect(
      resolveAnchor(
        { entityId: 'deleted', anchorType: 'center', fallbackPoint },
        entities,
      ),
    ).toEqual(fallbackPoint);
    // A circle has no start point.
    expect(
      resolveAnchor(
        { entityId: 'circle', anchorType: 'endpoint_start', fallbackPoint },
        entities,
      ),
    ).toEqual(fallbackPoint);
  });

  it('rectangle corner anchors follow a point-drag exactly like a grip edit', () => {
    const rect = entities.find((entity) => entity.id === 'rect')!;
    if (rect.type !== 'rectangle') throw new Error('expected rectangle');
    const point = { x: 46, y: 2 }; // corner index 2 of the 6x2 rectangle
    const anchor = makeDimensionAnchor(
      point,
      { type: 'endpoint', point, entityIds: ['rect'], screenDistance: 0 },
      entities,
    );
    expect(anchor.anchorType).toBe('corner');
    expect(anchor.cornerIndex).toBe(2);
    const delta = { x: 3, y: 4 };
    const target = { x: point.x + delta.x, y: point.y + delta.y };
    const viaPoints = moveEntityPoints(rect, [2], delta);
    expect(viaPoints).toEqual(applyGrip(rect, 2, target));
    if (!viaPoints) throw new Error('expected update');
    // Same entity id, so the anchor resolves to the dragged corner.
    const resolved = resolveAnchor(anchor, [viaPoints]);
    expect(resolved.x).toBeCloseTo(target.x, 9);
    expect(resolved.y).toBeCloseTo(target.y, 9);
  });
});
