import { describe, expect, it } from 'vitest';
import type {
  LineEntityData,
  PolylineEntityData,
} from '../storage/DocumentSchema';
import {
  copyEntitiesAlongPath,
  linearDuplicateEntities,
  offsetEntity,
  pointAtDistanceOnPath,
  polarDuplicateEntities,
} from './duplicate';
import { rotate } from '../math/Vector2';
import { makeIdFactory } from '../testHelpers';

const base = { id: 'e1', layerId: 'layer-0' };

const line = (
  start: { x: number; y: number },
  end: { x: number; y: number },
): LineEntityData => ({ ...base, type: 'line', start, end });

const polyline = (
  vertices: { x: number; y: number }[],
  closed: boolean,
): PolylineEntityData => ({ ...base, type: 'polyline', vertices, closed });

describe('pointAtDistanceOnPath', () => {
  it('returns position and tangent angle on a line', () => {
    expect(
      pointAtDistanceOnPath(line({ x: 0, y: 0 }, { x: 10, y: 0 }), 4),
    ).toEqual({ point: { x: 4, y: 0 }, angle: 0 });
    expect(
      pointAtDistanceOnPath(line({ x: 0, y: 0 }, { x: 10, y: 0 }), 0)?.point,
    ).toEqual({ x: 0, y: 0 });
    expect(
      pointAtDistanceOnPath(line({ x: 0, y: 0 }, { x: 10, y: 0 }), 10)?.point,
    ).toEqual({ x: 10, y: 0 });
    const diagonal = pointAtDistanceOnPath(
      line({ x: 0, y: 0 }, { x: 3, y: 4 }),
      2.5,
    );
    expect(diagonal?.point.x).toBeCloseTo(1.5);
    expect(diagonal?.point.y).toBeCloseTo(2);
    expect(diagonal?.angle).toBeCloseTo(Math.atan2(4, 3));
  });

  it('walks an open polyline segment by segment', () => {
    const path = polyline(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      false,
    );
    expect(pointAtDistanceOnPath(path, 5)).toEqual({
      point: { x: 5, y: 0 },
      angle: 0,
    });
    const second = pointAtDistanceOnPath(path, 15);
    expect(second?.point).toEqual({ x: 10, y: 5 });
    expect(second?.angle).toBeCloseTo(Math.PI / 2);
    expect(pointAtDistanceOnPath(path, 20)?.point).toEqual({ x: 10, y: 10 });
  });

  it('includes the closing segment only when the polyline is closed', () => {
    const vertices = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const open = pointAtDistanceOnPath(polyline(vertices, false), 35);
    expect(open).toBeNull();
    const closed = pointAtDistanceOnPath(polyline(vertices, true), 35);
    expect(closed?.point).toEqual({ x: 0, y: 5 });
    expect(closed?.angle).toBeCloseTo(-Math.PI / 2);
    expect(pointAtDistanceOnPath(polyline(vertices, true), 40)?.point).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('returns null for negative distance, too-short or zero-length paths', () => {
    expect(
      pointAtDistanceOnPath(line({ x: 0, y: 0 }, { x: 10, y: 0 }), -1),
    ).toBeNull();
    expect(
      pointAtDistanceOnPath(line({ x: 0, y: 0 }, { x: 10, y: 0 }), 11),
    ).toBeNull();
    expect(
      pointAtDistanceOnPath(line({ x: 2, y: 2 }, { x: 2, y: 2 }), 1),
    ).toBeNull();
    expect(pointAtDistanceOnPath(polyline([], false), 1)).toBeNull();
    expect(
      pointAtDistanceOnPath(polyline([{ x: 1, y: 1 }], true), 1),
    ).toBeNull();
  });
});

describe('offsetEntity', () => {
  it('shifts a line along its left normal', () => {
    expect(
      offsetEntity(line({ x: 0, y: 0 }, { x: 10, y: 0 }), 2),
    ).toMatchObject({ start: { x: 0, y: 2 }, end: { x: 10, y: 2 } });
    expect(
      offsetEntity(line({ x: 0, y: 0 }, { x: 0, y: 10 }), 3),
    ).toMatchObject({ start: { x: -3, y: 0 }, end: { x: -3, y: 10 } });
    expect(offsetEntity(line({ x: 2, y: 2 }, { x: 2, y: 2 }), 1)).toBeNull();
  });

  it('grows circles and arcs by the distance and rejects non-positive radii', () => {
    expect(
      offsetEntity(
        { ...base, type: 'circle', center: { x: 1, y: 2 }, radius: 5 },
        2,
      ),
    ).toMatchObject({ center: { x: 1, y: 2 }, radius: 7 });
    expect(
      offsetEntity(
        {
          ...base,
          type: 'arc',
          center: { x: 0, y: 0 },
          radius: 5,
          startAngle: 0,
          endAngle: 1,
        },
        -2,
      ),
    ).toMatchObject({ radius: 3, startAngle: 0, endAngle: 1 });
    expect(
      offsetEntity(
        { ...base, type: 'circle', center: { x: 0, y: 0 }, radius: 5 },
        -5,
      ),
    ).toBeNull();
    expect(
      offsetEntity(
        { ...base, type: 'circle', center: { x: 0, y: 0 }, radius: 5 },
        -6,
      ),
    ).toBeNull();
  });

  it('expands a rectangle outward and rejects collapsed dimensions', () => {
    const offset = offsetEntity(
      {
        ...base,
        type: 'rectangle',
        origin: { x: 1, y: 1 },
        width: 4,
        height: 6,
        rotation: 0.5,
      },
      1,
    );
    expect(offset).toMatchObject({ width: 6, height: 8, rotation: 0.5 });
    if (offset?.type !== 'rectangle') throw new Error('expected rectangle');
    const expectedOrigin = rotate({ x: -1, y: -1 }, 0.5);
    expect(offset.origin.x).toBeCloseTo(1 + expectedOrigin.x);
    expect(offset.origin.y).toBeCloseTo(1 + expectedOrigin.y);
    expect(
      offsetEntity(
        {
          ...base,
          type: 'rectangle',
          origin: { x: 0, y: 0 },
          width: 4,
          height: 6,
        },
        -3,
      ),
    ).toBeNull();
    expect(
      offsetEntity(
        {
          ...base,
          type: 'rectangle',
          origin: { x: 0, y: 0 },
          width: 4,
          height: 6,
        },
        -2,
      ),
    ).toBeNull();
  });

  it('offsets polyline vertices with a miter join so offset segments meet at the corner', () => {
    const result = offsetEntity(
      polyline(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        false,
      ),
      1,
    );
    expect(result?.type).toBe('polyline');
    if (result?.type !== 'polyline') return;
    expect(result.vertices[0]).toEqual({ x: 0, y: 1 });
    // Miter at the 90° corner: the offset segments y=1 and x=9 meet at (9, 1).
    expect(result.vertices[1]!.x).toBeCloseTo(9, 10);
    expect(result.vertices[1]!.y).toBeCloseTo(1, 10);
    expect(result.vertices[2]).toEqual({ x: 9, y: 10 });
  });

  it('does not distort straight polyline runs when applying the miter correction', () => {
    const result = offsetEntity(
      polyline(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 20, y: 0 },
        ],
        false,
      ),
      2,
    );
    if (result?.type !== 'polyline') throw new Error('expected polyline');
    expect(result.vertices[1]!.x).toBeCloseTo(10, 10);
    expect(result.vertices[1]!.y).toBeCloseTo(2, 10);
  });

  it('skips zero-length segments when averaging and leaves unverifiable vertices unchanged', () => {
    const result = offsetEntity(
      polyline(
        [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        false,
      ),
      1,
    );
    if (result?.type !== 'polyline') throw new Error('expected polyline');
    expect(result.vertices[0]).toEqual({ x: 0, y: 0 });
    expect(result.vertices[1]).toEqual({ x: 0, y: 1 });
    expect(result.vertices[2]).toEqual({ x: 10, y: 1 });
  });

  it('bounds the miter join at sharp corners instead of spiking', () => {
    // The corner at (10, 0) nearly reverses direction (cos of the half
    // angle ≈ 0.005), so an uncapped miter would fling the offset vertex
    // ~200x the offset distance away (to x ≈ -190).
    const result = offsetEntity(
      polyline(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 9, y: 0.01 },
        ],
        false,
      ),
      1,
    );
    if (result?.type !== 'polyline') throw new Error('expected polyline');
    const corner = result.vertices[1]!;
    expect(Math.hypot(corner.x - 10, corner.y)).toBeLessThanOrEqual(10);
    // Falls back to the uncorrected offset distance along the averaged normal.
    expect(corner.x).toBeCloseTo(9, 4);
    expect(corner.y).toBeCloseTo(0.005, 4);
  });
});

describe('linearDuplicateEntities', () => {
  const createId = makeIdFactory('copy');

  it('creates one copy at x+10 for countX=2, countY=1, stepX=10', () => {
    const copies = linearDuplicateEntities(
      [line({ x: 0, y: 0 }, { x: 2, y: 0 })],
      2,
      1,
      10,
      5,
      createId,
    );
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({
      start: { x: 10, y: 0 },
      end: { x: 12, y: 0 },
    });
    expect(copies[0]!.id).not.toBe('e1');
  });

  it('creates a full grid except the original cell', () => {
    const copies = linearDuplicateEntities(
      [line({ x: 0, y: 0 }, { x: 2, y: 0 })],
      2,
      2,
      10,
      100,
      createId,
    );
    expect(copies).toHaveLength(3);
    expect(copies[0]).toMatchObject({ start: { x: 0, y: 100 } });
    expect(copies[1]).toMatchObject({ start: { x: 10, y: 0 } });
    expect(copies[2]).toMatchObject({ start: { x: 10, y: 100 } });
  });

  it('remaps group ids across the copies', () => {
    const grouped = [
      { ...line({ x: 0, y: 0 }, { x: 2, y: 0 }), groupId: 'g1' },
      {
        ...base,
        id: 'e2',
        groupId: 'g1',
        type: 'circle' as const,
        center: { x: 5, y: 5 },
        radius: 1,
      },
    ];
    const copies = linearDuplicateEntities(grouped, 2, 1, 10, 0, createId);
    expect(copies).toHaveLength(2);
    expect(copies[0]!.groupId).toBe(copies[1]!.groupId);
    expect(copies[0]!.groupId).not.toBe('g1');
  });

  it('returns an empty array for non-positive counts', () => {
    expect(
      linearDuplicateEntities(
        [line({ x: 0, y: 0 }, { x: 1, y: 1 })],
        0,
        1,
        10,
        10,
        createId,
      ),
    ).toEqual([]);
    expect(
      linearDuplicateEntities(
        [line({ x: 0, y: 0 }, { x: 1, y: 1 })],
        1,
        -1,
        10,
        10,
        createId,
      ),
    ).toEqual([]);
  });

  it('returns an empty array for non-integer or non-finite counts and steps', () => {
    const entities = [line({ x: 0, y: 0 }, { x: 1, y: 1 })];
    const invalid: Array<[number, number, number, number]> = [
      [2.5, 1, 10, 10],
      [1, 2.5, 10, 10],
      [Number.NaN, 1, 10, 10],
      [Number.POSITIVE_INFINITY, 1, 10, 10],
      [2, Number.NEGATIVE_INFINITY, 10, 10],
      [2, 1, Number.NaN, 10],
      [2, 1, 10, Number.POSITIVE_INFINITY],
    ];
    for (const [countX, countY, stepX, stepY] of invalid) {
      expect(
        linearDuplicateEntities(
          entities,
          countX,
          countY,
          stepX,
          stepY,
          createId,
        ),
      ).toEqual([]);
    }
  });
});

describe('copyEntitiesAlongPath', () => {
  const createId = makeIdFactory('path-copy');
  const path = line({ x: 0, y: 0 }, { x: 100, y: 0 });

  it('preserves selection layout and creates fresh ids for every path position', () => {
    const selected = [
      { ...line({ x: 10, y: 10 }, { x: 12, y: 10 }), groupId: 'g1' },
      {
        ...base,
        id: 'e2',
        groupId: 'g1',
        type: 'circle' as const,
        center: { x: 15, y: 12 },
        radius: 1,
      },
    ];
    const copies = copyEntitiesAlongPath(
      selected,
      path,
      3,
      10,
      false,
      createId,
    );
    expect(copies).toHaveLength(4);
    expect(copies?.[0]).toMatchObject({
      start: { x: 10, y: 0 },
      end: { x: 12, y: 0 },
    });
    expect(copies?.[1]).toMatchObject({ center: { x: 15, y: 2 } });
    expect(copies?.[2]).toMatchObject({
      start: { x: 20, y: 0 },
      end: { x: 22, y: 0 },
    });
    expect(copies?.[3]).toMatchObject({ center: { x: 25, y: 2 } });
    expect(new Set(copies?.map((entity) => entity.id)).size).toBe(4);
    expect(copies?.[0]?.groupId).toBe(copies?.[1]?.groupId);
    expect(copies?.[2]?.groupId).toBe(copies?.[3]?.groupId);
    expect(copies?.[0]?.groupId).not.toBe(copies?.[2]?.groupId);
  });

  it('rotates the whole selection around each path position', () => {
    const verticalPath = line({ x: 0, y: 0 }, { x: 0, y: 100 });
    const copies = copyEntitiesAlongPath(
      [line({ x: 10, y: 10 }, { x: 12, y: 10 })],
      verticalPath,
      2,
      10,
      true,
      createId,
    );
    expect(copies).toHaveLength(1);
    if (copies?.[0]?.type !== 'line') throw new Error('expected line');
    expect(copies[0].start.x).toBeCloseTo(0);
    expect(copies[0].start.y).toBeCloseTo(10);
    expect(copies[0].end.x).toBeCloseTo(0);
    expect(copies[0].end.y).toBeCloseTo(12);
  });

  it('returns null atomically when the path is too short or input is invalid', () => {
    expect(
      copyEntitiesAlongPath(
        [line({ x: 0, y: 0 }, { x: 1, y: 1 })],
        path,
        3,
        60,
        false,
        createId,
      ),
    ).toBeNull();
    expect(
      copyEntitiesAlongPath(
        [line({ x: 0, y: 0 }, { x: 1, y: 1 })],
        path,
        2,
        0,
        false,
        createId,
      ),
    ).toBeNull();
    expect(
      copyEntitiesAlongPath(
        [line({ x: 0, y: 0 }, { x: 1, y: 1 })],
        path,
        1,
        10,
        false,
        createId,
      ),
    ).toEqual([]);
  });
});

describe('polarDuplicateEntities', () => {
  const createId = makeIdFactory('copy');
  const center = { x: 0, y: 0 };

  it('rotates position and orientation when rotateObjects is true', () => {
    const copies = polarDuplicateEntities(
      [line({ x: 10, y: 0 }, { x: 12, y: 0 })],
      center,
      3,
      Math.PI,
      true,
      createId,
    );
    expect(copies).toHaveLength(2);
    expect(copies[0]!.type).toBe('line');
    if (copies[0]!.type !== 'line' || copies[1]!.type !== 'line')
      throw new Error('expected lines');
    expect(copies[0]!.start.x).toBeCloseTo(0);
    expect(copies[0]!.start.y).toBeCloseTo(10);
    expect(copies[0]!.end.x).toBeCloseTo(0);
    expect(copies[0]!.end.y).toBeCloseTo(12);
    expect(copies[1]!.start.x).toBeCloseTo(-10);
    expect(copies[1]!.start.y).toBeCloseTo(0);
    expect(copies[1]!.end.x).toBeCloseTo(-12);
    expect(copies[1]!.end.y).toBeCloseTo(0);
    expect(copies[0]!.id).not.toBe('e1');
  });

  it('keeps orientation when rotateObjects is false', () => {
    const copies = polarDuplicateEntities(
      [line({ x: 10, y: 0 }, { x: 12, y: 0 })],
      center,
      3,
      Math.PI,
      false,
      createId,
    );
    expect(copies).toHaveLength(2);
    if (copies[0]!.type !== 'line' || copies[1]!.type !== 'line')
      throw new Error('expected lines');
    // reference point (start) lands on the rotated position, the line stays horizontal
    expect(copies[0]!.start.x).toBeCloseTo(0);
    expect(copies[0]!.start.y).toBeCloseTo(10);
    expect(copies[0]!.end.x).toBeCloseTo(2);
    expect(copies[0]!.end.y).toBeCloseTo(10);
    expect(copies[1]!.start.x).toBeCloseTo(-10);
    expect(copies[1]!.start.y).toBeCloseTo(0);
    expect(copies[1]!.end.x).toBeCloseTo(-8);
    expect(copies[1]!.end.y).toBeCloseTo(0);
  });

  it('remaps group ids independently for each polar copy', () => {
    const grouped = [
      { ...line({ x: 10, y: 0 }, { x: 12, y: 0 }), groupId: 'g1' },
      {
        ...base,
        id: 'e2',
        groupId: 'g1',
        type: 'circle' as const,
        center: { x: 10, y: 2 },
        radius: 1,
      },
    ];
    const copies = polarDuplicateEntities(
      grouped,
      center,
      3,
      Math.PI,
      true,
      createId,
    );
    expect(copies).toHaveLength(4);
    expect(copies[0]!.groupId).toBe(copies[1]!.groupId);
    expect(copies[2]!.groupId).toBe(copies[3]!.groupId);
    expect(copies[0]!.groupId).not.toBe(copies[2]!.groupId);
    expect(copies.every((entity) => entity.groupId !== 'g1')).toBe(true);
  });

  it('spreads multiple entities per step and returns empty for count <= 1', () => {
    const entities = [
      line({ x: 10, y: 0 }, { x: 12, y: 0 }),
      {
        ...base,
        id: 'e2',
        type: 'circle' as const,
        center: { x: 10, y: 0 },
        radius: 2,
      },
    ];
    const copies = polarDuplicateEntities(
      entities,
      center,
      2,
      Math.PI,
      true,
      createId,
    );
    expect(copies).toHaveLength(2);
    expect(
      polarDuplicateEntities(entities, center, 1, Math.PI, true, createId),
    ).toEqual([]);
    expect(
      polarDuplicateEntities(entities, center, 0, Math.PI, true, createId),
    ).toEqual([]);
  });
});

describe('polarDuplicateEntities validation', () => {
  const center = { x: 0, y: 0 };
  const createId = () => 'copy-x';

  it.each([Number.POSITIVE_INFINITY, Number.NaN, 2.5])(
    'returns no copies for invalid count %s',
    (count) => {
      const copies = polarDuplicateEntities(
        [line({ x: 10, y: 0 }, { x: 12, y: 0 })],
        center,
        count,
        Math.PI,
        true,
        createId,
      );
      expect(copies).toHaveLength(0);
    },
  );

  it('returns no copies for non-finite total angle', () => {
    const copies = polarDuplicateEntities(
      [line({ x: 10, y: 0 }, { x: 12, y: 0 })],
      center,
      3,
      Number.POSITIVE_INFINITY,
      true,
      createId,
    );
    expect(copies).toHaveLength(0);
  });
});

describe('arrowhead copies', () => {
  const arrowLine = (): LineEntityData => ({
    ...line({ x: 0, y: 0 }, { x: 10, y: 0 }),
    arrowStart: true,
    arrowEnd: true,
    arrowWidth: 3,
  });

  it('keeps arrowheads on offset copies', () => {
    const copy = offsetEntity(arrowLine(), 5);
    expect(copy).toMatchObject({
      type: 'line',
      arrowStart: true,
      arrowEnd: true,
      arrowWidth: 3,
    });
  });

  it('keeps arrowheads on linear and polar duplicates', () => {
    const createId = makeIdFactory('copy');
    const linear = linearDuplicateEntities(
      [arrowLine()],
      2,
      1,
      10,
      0,
      createId,
    );
    expect(linear).toHaveLength(1);
    expect(linear[0]).toMatchObject({
      arrowStart: true,
      arrowEnd: true,
      arrowWidth: 3,
    });
    const polar = polarDuplicateEntities(
      [arrowLine()],
      { x: 0, y: 0 },
      2,
      Math.PI,
      true,
      createId,
    );
    expect(polar).toHaveLength(1);
    expect(polar[0]).toMatchObject({
      arrowStart: true,
      arrowEnd: true,
      arrowWidth: 3,
    });
  });
});
