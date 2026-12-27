import { describe, expect, it } from 'vitest';
import type {
  DimensionEntityData,
  PolylineEntityData,
} from '../storage/DocumentSchema';
import { resolveAnchor } from './dimensions';
import { remapChangedPolylineAnchors } from './integrity';
import { applySmartWall, isSmartWall } from './smartWall';
import { makeIdFactory } from '../testHelpers';

const createId = makeIdFactory('new');

/**
 * Builds a canonical wall: dragged line (x1,y1)-(x2,y2), body offset to the
 * left of the drag direction by `thickness`.
 */
function wall(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness = 2,
  layerId = 'L1',
): PolylineEntityData {
  const dx = x2 - x1,
    dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ox = (-dy / len) * thickness,
    oy = (dx / len) * thickness;
  return {
    id,
    layerId,
    type: 'polyline',
    closed: true,
    wallThickness: thickness,
    vertices: [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
      { x: x2 + ox, y: y2 + oy },
      { x: x1 + ox, y: y1 + oy },
    ],
  };
}

const xs = (entity: PolylineEntityData) => entity.vertices.map((v) => v.x);
const ys = (entity: PolylineEntityData) => entity.vertices.map((v) => v.y);

describe('applySmartWall', () => {
  it('returns null for entities that are no smart wall', () => {
    const plain: PolylineEntityData = {
      id: 'p',
      layerId: 'L1',
      type: 'polyline',
      closed: true,
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 2 },
        { x: 0, y: 2 },
      ],
    };
    expect(isSmartWall(plain)).toBe(false);
    expect(applySmartWall([], plain, createId)).toBeNull();
  });

  it('adds the drawn wall unchanged when no other walls exist', () => {
    const drawn = wall('w1', 0, 0, 10, 0);
    const update = applySmartWall([], drawn, createId)!;
    expect(update.replacements).toHaveLength(0);
    expect(update.removedIds).toHaveLength(0);
    expect(update.additions).toHaveLength(1);
    expect(update.additions[0]!.id).toBe('w1');
    expect(update.additions[0]!.vertices).toEqual(drawn.vertices);
    expect(update.primary?.id).toBe('w1');
  });

  it('merges collinear walls that touch into one wall keeping the existing id', () => {
    const existing = wall('a', 0, 0, 10, 0);
    const drawn = wall('b', 10, 0, 20, 0);
    const update = applySmartWall([existing], drawn, createId)!;
    expect(update.additions).toHaveLength(0);
    expect(update.removedIds).toHaveLength(0);
    expect(update.replacements).toHaveLength(1);
    const merged = update.replacements[0]!;
    expect(merged.id).toBe('a');
    expect(Math.min(...xs(merged))).toBeCloseTo(0);
    expect(Math.max(...xs(merged))).toBeCloseTo(20);
    expect(update.primary?.id).toBe('a');
  });

  it('merges collinear walls that overlap', () => {
    const existing = wall('a', 0, 0, 10, 0);
    const drawn = wall('b', 5, 0, 15, 0);
    const update = applySmartWall([existing], drawn, createId)!;
    expect(update.replacements).toHaveLength(1);
    const merged = update.replacements[0]!;
    expect(merged.id).toBe('a');
    expect(Math.min(...xs(merged))).toBeCloseTo(0);
    expect(Math.max(...xs(merged))).toBeCloseTo(15);
  });

  it('does not merge collinear walls with a gap', () => {
    const existing = wall('a', 0, 0, 10, 0);
    const drawn = wall('b', 12, 0, 20, 0);
    const update = applySmartWall([existing], drawn, createId)!;
    expect(update.replacements).toHaveLength(0);
    expect(update.additions).toHaveLength(1);
    expect(update.additions[0]!.vertices).toEqual(drawn.vertices);
  });

  it('ignores walls on other layers', () => {
    const existing = wall('a', 0, 0, 10, 0, 2, 'L2');
    const drawn = wall('b', 10, 0, 20, 0, 2, 'L1');
    const update = applySmartWall([existing], drawn, createId)!;
    expect(update.replacements).toHaveLength(0);
    expect(update.additions).toHaveLength(1);
    expect(update.additions[0]!.vertices).toEqual(drawn.vertices);
  });

  it('does not merge walls of different thickness', () => {
    const existing = wall('a', 0, 0, 10, 0, 2);
    const drawn = wall('b', 10, 0, 20, 0, 4);
    const update = applySmartWall([existing], drawn, createId)!;
    expect(update.replacements).toHaveLength(0);
    expect(update.additions).toHaveLength(1);
  });

  it('does not merge back-to-back walls on opposite sides of the dragged line, even with loose tolerance', () => {
    const existing = wall('a', 0, 0, 10, 0, 2); // body above y=0
    const flipped = wall('b', 10, 0, 20, 0, 2);
    // Flip: mirror the offset to the other side of the dragged line.
    flipped.vertices = flipped.vertices.map((v, i) =>
      i < 2 ? v : { x: v.x, y: -v.y },
    );
    const update = applySmartWall([existing], flipped, createId, 6)!;
    expect(update.replacements).toHaveLength(0);
    expect(update.additions).toHaveLength(1);
    expect(update.additions[0]!.vertices).toEqual(flipped.vertices);
  });

  it('merges hand-drawn walls within the touch tolerance, but not with exact matching', () => {
    const existing = wall('a', 0, 0, 100, 0, 5); // axis y=2.5, x in [0,100]
    // Hand-drawn continuation: starts 1 unit past the end, 0.5 off the line,
    // angled so the far end drifts 1.5 units off.
    const drawn = wall('b', 101, 0.5, 201, 1.5, 5);
    const strict = applySmartWall([existing], drawn, createId)!;
    expect(strict.replacements).toHaveLength(0);
    expect(strict.additions).toHaveLength(1);
    // A 6-unit touch tolerance merges them onto the existing wall's line.
    const loose = applySmartWall([existing], drawn, createId, 6)!;
    expect(loose.replacements).toHaveLength(1);
    expect(loose.replacements[0]!.id).toBe('a');
    expect(loose.additions).toHaveLength(0);
    expect(Math.max(...xs(loose.replacements[0]!))).toBeGreaterThan(200);
  });

  it('does not fuse trimmed stubs back across an existing wall, even with loose tolerance', () => {
    const existing = wall('a', 0, 0, 20, 0, 2);
    const drawn = wall('b', 10, -5, 10, 15, 2);
    const update = applySmartWall([existing], drawn, createId, 6)!;
    // Same resolution as with exact matching: the existing wall splits once,
    // the drawn wall survives as two stubs plus the split-off piece.
    expect(update.replacements).toHaveLength(1);
    expect(update.additions).toHaveLength(3);
  });

  it('trims a new wall that ends inside an existing wall flush at its edge and splits the existing wall at the axis crossing', () => {
    // Existing horizontal wall: body y in [0,2], centerline y=1.
    const existing = wall('a', 0, 0, 20, 0);
    // New vertical wall starting on the existing centerline (10,1), body x in [8,10].
    const drawn = wall('b', 10, 1, 10, 11);
    const update = applySmartWall([existing], drawn, createId)!;

    // The drawn wall loses its part inside the existing wall (y in [1,2]).
    const drawnPiece = update.additions.find((e) => e.id === 'b')!;
    expect(Math.min(...ys(drawnPiece))).toBeCloseTo(2);
    expect(Math.max(...ys(drawnPiece))).toBeCloseTo(11);

    // The existing wall is split at the axis crossing x=9 (centerline of the drawn wall).
    const kept = update.replacements.find((e) => e.id === 'a')!;
    const splitOff = update.additions.find((e) => e.id !== 'b')!;
    const all = [kept, splitOff];
    expect(Math.min(...all.flatMap(xs))).toBeCloseTo(0);
    expect(Math.max(...all.flatMap(xs))).toBeCloseTo(20);
    // The larger piece keeps the original id.
    expect(Math.max(...xs(kept)) - Math.min(...xs(kept))).toBeGreaterThan(
      Math.max(...xs(splitOff)) - Math.min(...xs(splitOff)),
    );
    // Both pieces together cover the original wall exactly, split at x=9.
    const boundary = all.flatMap(xs).sort((p, q) => p - q);
    expect(boundary[0]).toBeCloseTo(0);
    expect(boundary[boundary.length - 1]).toBeCloseTo(20);
    expect(boundary.some((x) => Math.abs(x - 9) < 1e-9)).toBe(true);
  });

  it('splits a crossing new wall into stubs flush at the existing wall and splits the existing wall at the crossing', () => {
    const existing = wall('a', 0, 0, 20, 0); // body y in [0,2], centerline y=1
    const drawn = wall('b', 10, -5, 10, 15); // body x in [8,10], centerline x=9
    const update = applySmartWall([existing], drawn, createId)!;

    // The drawn wall survives as two stubs flush at the existing wall's edges.
    const drawnStubs = update.additions.filter(
      (e) => Math.min(...xs(e)) >= 8 - 1e-9 && Math.max(...xs(e)) <= 10 + 1e-9,
    );
    expect(drawnStubs).toHaveLength(2);
    const lowStub = drawnStubs.find((e) => Math.min(...ys(e)) < 0)!;
    const highStub = drawnStubs.find((e) => Math.max(...ys(e)) > 2)!;
    expect(Math.max(...ys(lowStub))).toBeCloseTo(0);
    expect(Math.min(...ys(highStub))).toBeCloseTo(2);

    // Existing wall split at x=9 into two pieces covering [0,20].
    const kept = update.replacements.find((e) => e.id === 'a')!;
    const pieces = [
      kept,
      ...update.additions.filter((e) => !drawnStubs.includes(e)),
    ];
    expect(pieces).toHaveLength(2);
    expect(Math.min(...pieces.flatMap(xs))).toBeCloseTo(0);
    expect(Math.max(...pieces.flatMap(xs))).toBeCloseTo(20);
  });

  it('leaves the existing wall whole at an L-corner instead of splitting off a sliver', () => {
    const existing = wall('a', 0, 0, 100, 0, 5); // body y in [0,5], axis y=2.5
    const drawn = wall('b', 100, 0, 100, 100, 5); // chained corner, body x in [95,100]
    const update = applySmartWall([existing], drawn, createId)!;
    // The drawn wall is trimmed flush at the existing wall's edge (y=5)...
    expect(update.additions).toHaveLength(1);
    const stub = update.additions[0]!;
    expect(Math.min(...ys(stub))).toBeCloseTo(5);
    expect(Math.max(...ys(stub))).toBeCloseTo(100);
    // ...and the existing wall is not split at the axis crossing (x=97.5),
    // which would leave a 2.5-wide sliver at the corner.
    expect(update.replacements).toHaveLength(0);
    expect(update.removedIds).toHaveLength(0);
  });

  it('absorbs a new wall that lies entirely inside an existing wall', () => {
    const existing = wall('a', 0, 0, 20, 0, 10); // body y in [0,10]
    const drawn = wall('b', 5, 2, 15, 2, 2); // body y in [2,4], fully inside
    const update = applySmartWall([existing], drawn, createId)!;
    expect(update.additions).toHaveLength(0);
    expect(update.replacements).toHaveLength(0);
    expect(update.removedIds).toHaveLength(0);
    expect(update.primary).toBeNull();
  });

  it('leaves plain polylines untouched', () => {
    const plain: PolylineEntityData = {
      id: 'p',
      layerId: 'L1',
      type: 'polyline',
      closed: true,
      vertices: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 2 },
        { x: 0, y: 2 },
      ],
    };
    const drawn = wall('b', 10, -5, 10, 15);
    const update = applySmartWall([plain], drawn, createId)!;
    expect(update.replacements).toHaveLength(0);
    expect(update.additions).toHaveLength(1);
    expect(update.additions[0]!.vertices).toEqual(drawn.vertices);
  });
});

describe('draw commit dimension anchors', () => {
  it('split keeps the id: surviving corners follow, removed corners freeze', () => {
    // Simulates the finishEntity draw commit: apply the update, then remap
    // anchors of walls that kept their id with changed vertices.
    const entitiesBefore = [wall('a', 0, 0, 100, 0, 10)];
    const dimensions: DimensionEntityData[] = [
      {
        id: 'd',
        type: 'dimension_aligned',
        layerId: 'L1',
        anchor1: {
          entityId: 'a',
          anchorType: 'vertex',
          vertexIndex: 0,
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: 'a',
          anchorType: 'vertex',
          vertexIndex: 1,
          fallbackPoint: { x: 100, y: 0 },
        },
        offsetDistance: 1,
      },
    ];
    const update = applySmartWall(
      entitiesBefore,
      wall('b', 50, -50, 50, 50, 10),
      createId,
    )!;
    const replacements = new Map(
      update.replacements.map((replacement) => [replacement.id, replacement]),
    );
    const nextEntities = entitiesBefore
      .filter((entity) => !update.removedIds.includes(entity.id))
      .map((entity) => replacements.get(entity.id) ?? entity)
      .concat(update.additions);

    // Wall 'a' kept its id on the larger piece (x in [45,100]).
    const piece = nextEntities.find(
      (entity): entity is PolylineEntityData =>
        entity.type === 'polyline' && entity.id === 'a',
    )!;
    const pieceXs = piece.vertices.map((v) => v.x);
    expect(Math.min(...pieceXs)).toBeCloseTo(45);
    expect(Math.max(...pieceXs)).toBeCloseTo(100);

    const dim = remapChangedPolylineAnchors(
      dimensions,
      entitiesBefore,
      nextEntities,
    )[0]!;
    if (dim.type !== 'dimension_aligned') throw new Error('expected aligned');
    // The old start corner (0,0) is gone: the anchor freezes there instead of
    // jumping to the split point.
    expect(dim.anchor1.entityId).toBe('');
    expect(dim.anchor1.fallbackPoint.x).toBeCloseTo(0);
    expect(dim.anchor1.fallbackPoint.y).toBeCloseTo(0);
    // The far corner (100,0) survives and keeps following wall 'a'.
    expect(dim.anchor2).toMatchObject({ entityId: 'a', vertexIndex: 1 });
    const point = resolveAnchor(dim.anchor2, nextEntities);
    expect(point.x).toBeCloseTo(100);
    expect(point.y).toBeCloseTo(0);
  });
});
