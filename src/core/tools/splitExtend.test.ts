import { describe, expect, it } from 'vitest';
import type {
  ArcEntityData,
  EllipseEntityData,
  GeometryEntityData,
  PolylineEntityData,
} from '../storage/DocumentSchema';
import { makeIdFactory, makeLineFactory } from '../testHelpers';
import {
  entityIntersectionPoints,
  extendEntityAtPoint,
  extendLineToLine,
  splitEntityAtPoint,
  splitEntityAtPoints,
} from './trim';

const ids = () => makeIdFactory('split');
const line = makeLineFactory('layer');

describe('splitEntityAtPoint', () => {
  it('splits a line at an interior point with fresh ids', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(splitEntityAtPoint(target, { x: 4, y: 0 }, 0.1, ids())).toEqual([
      { ...target, id: 'split-1', end: { x: 4, y: 0 } },
      { ...target, id: 'split-2', start: { x: 4, y: 0 } },
    ]);
  });

  it('rejects endpoints, off-line picks and closed polylines', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(splitEntityAtPoint(target, { x: 0, y: 0 }, 0.1, ids())).toBeNull();
    expect(splitEntityAtPoint(target, { x: 5, y: 1 }, 0.1, ids())).toBeNull();
    const closed: PolylineEntityData = {
      id: 'closed',
      layerId: 'layer',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: true,
    };
    expect(splitEntityAtPoint(closed, { x: 5, y: 0 }, 0.1, ids())).toBeNull();
  });

  it('splits an open polyline at a segment and at a vertex', () => {
    const target: PolylineEntityData = {
      id: 'poly',
      layerId: 'layer',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    };
    const segment = splitEntityAtPoint(target, { x: 4, y: 0 }, 0.1, ids());
    expect(segment).toHaveLength(2);
    expect(segment![0]).toMatchObject({
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
      ],
    });
    expect(segment![1]).toMatchObject({
      type: 'polyline',
      vertices: [
        { x: 4, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
    });

    const vertex = splitEntityAtPoint(target, { x: 10, y: 0 }, 0.1, ids());
    expect(vertex).toHaveLength(2);
    expect(vertex![0]).toMatchObject({
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
    });
    expect(vertex![1]).toMatchObject({
      vertices: [
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
    });
  });

  it('splits an arc without changing its direction', () => {
    const target: ArcEntityData = {
      id: 'arc',
      layerId: 'layer',
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    const point = {
      x: 5 / Math.sqrt(2),
      y: 5 / Math.sqrt(2),
    };
    const result = splitEntityAtPoint(target, point, 0.1, ids());
    expect(result).toHaveLength(2);
    expect(result![0]).toMatchObject({
      id: 'split-1',
      startAngle: 0,
      endAngle: Math.PI / 4,
      counterClockwise: true,
    });
    expect(result![1]).toMatchObject({
      id: 'split-2',
      startAngle: Math.PI / 4,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    });
  });
});

describe('extendLineToLine', () => {
  it('extends to a theoretical intersection outside the finite boundary', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    const boundary = line('boundary', { x: 8, y: 2 }, { x: 8, y: 3 });
    const before = {
      ...boundary,
      start: { ...boundary.start },
      end: { ...boundary.end },
    };
    expect(extendLineToLine(target, boundary, { x: 4, y: 0 })).toEqual({
      ...target,
      end: { x: 8, y: 0 },
    });
    expect(boundary).toEqual(before);
  });

  it('uses the target end nearest to the first pick', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    const boundary = line('boundary', { x: -2, y: -1 }, { x: -2, y: 1 });
    expect(extendLineToLine(target, boundary, { x: 1, y: 0 })).toEqual({
      ...target,
      start: { x: -2, y: 0 },
    });
  });

  it('rejects shortening, no-ops, parallel lines and degenerate input', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    expect(
      extendLineToLine(
        target,
        line('inside', { x: 3, y: -1 }, { x: 3, y: 1 }),
        { x: 5, y: 0 },
      ),
    ).toBeNull();
    expect(
      extendLineToLine(
        target,
        line('same-end', { x: 5, y: -1 }, { x: 5, y: 1 }),
        { x: 5, y: 0 },
      ),
    ).toBeNull();
    expect(
      extendLineToLine(
        target,
        line('parallel', { x: 0, y: 1 }, { x: 8, y: 1 }),
        { x: 5, y: 0 },
      ),
    ).toBeNull();
    expect(extendLineToLine(target, target, { x: 5, y: 0 })).toBeNull();
    expect(
      extendLineToLine(
        line('degenerate', { x: 0, y: 0 }, { x: 0, y: 0 }),
        line('boundary', { x: 8, y: -1 }, { x: 8, y: 1 }),
        { x: 0, y: 0 },
      ),
    ).toBeNull();
  });
});

describe('extendEntityAtPoint', () => {
  it('extends a line end to the nearest forward boundary', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    const near = line('near', { x: 8, y: -2 }, { x: 8, y: 2 });
    const far = line('far', { x: 10, y: -2 }, { x: 10, y: 2 });
    const behind = line('behind', { x: -2, y: -2 }, { x: -2, y: 2 });
    expect(
      extendEntityAtPoint(
        target,
        [target, near, far, behind],
        { x: 5, y: 0 },
        0.1,
      ),
    ).toEqual({ ...target, end: { x: 8, y: 0 } });
  });

  it('extends a line start to a circle and rejects a missing boundary', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    const circle: GeometryEntityData = {
      id: 'circle',
      layerId: 'layer',
      type: 'circle',
      center: { x: -3, y: 0 },
      radius: 1,
    };
    expect(
      extendEntityAtPoint(target, [target, circle], { x: 0, y: 0 }, 0.1),
    ).toEqual({ ...target, start: { x: -2, y: 0 } });
    expect(
      extendEntityAtPoint(target, [target], { x: 5, y: 0 }, 0.1),
    ).toBeNull();
  });

  it('extends an open polyline endpoint', () => {
    const target: PolylineEntityData = {
      id: 'poly',
      layerId: 'layer',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 5 },
      ],
      closed: false,
    };
    const boundary = line('boundary', { x: 0, y: 8 }, { x: 10, y: 8 });
    expect(
      extendEntityAtPoint(target, [target, boundary], { x: 5, y: 5 }, 0.1),
    ).toMatchObject({
      vertices: [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 8 },
      ],
    });
  });

  it('extends an arc endpoint along its sweep', () => {
    const target: ArcEntityData = {
      id: 'arc',
      layerId: 'layer',
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    const boundary = line('boundary', { x: -5, y: -10 }, { x: -5, y: 10 });
    const result = extendEntityAtPoint(
      target,
      [target, boundary],
      { x: 0, y: 5 },
      0.1,
    );
    expect(result).toMatchObject({ type: 'arc', endAngle: Math.PI });
  });

  it('stops at the nearest ellipse instead of a farther boundary', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    const ellipse: EllipseEntityData = {
      id: 'ellipse',
      type: 'ellipse',
      layerId: 'layer',
      center: { x: 8, y: 0 },
      radiusX: 2,
      radiusY: 1,
    };
    const far = line('far', { x: 12, y: -2 }, { x: 12, y: 2 });
    expect(
      extendEntityAtPoint(target, [target, ellipse, far], { x: 5, y: 0 }, 0.1),
    ).toEqual({ ...target, end: { x: 6, y: 0 } });
  });

  it('intersects rotated ellipses in their local coordinate frame', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    const ellipse: EllipseEntityData = {
      id: 'ellipse',
      type: 'ellipse',
      layerId: 'layer',
      center: { x: 8, y: 0 },
      radiusX: 3,
      radiusY: 1,
      rotation: Math.PI / 2,
    };
    const result = extendEntityAtPoint(
      target,
      [target, ellipse],
      { x: 5, y: 0 },
      0.1,
    );
    expect(result).toMatchObject({ type: 'line' });
    if (!result || result.type !== 'line') throw new Error('expected a line');
    expect(result.end.x).toBeCloseTo(7, 6);
    expect(result.end.y).toBeCloseTo(0, 6);
  });

  it('extends an arc to a tangent ellipse boundary', () => {
    const target: ArcEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    const ellipse: EllipseEntityData = {
      id: 'ellipse',
      type: 'ellipse',
      layerId: 'layer',
      center: { x: -8, y: 0 },
      radiusX: 3,
      radiusY: 5,
    };
    const result = extendEntityAtPoint(
      target,
      [target, ellipse],
      { x: 0, y: 5 },
      0.1,
    );
    expect(result).toMatchObject({ type: 'arc' });
    if (!result || result.type !== 'arc') throw new Error('expected an arc');
    expect(result.endAngle).toBeCloseTo(Math.PI, 6);
  });
});

describe('split and extend regressions', () => {
  it('uses the next boundary when another entity touches the picked line end', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    const touching = line('touching', { x: 5, y: 0 }, { x: 5, y: 2 });
    const boundary = line('boundary', { x: 8, y: -2 }, { x: 8, y: 2 });
    expect(
      extendEntityAtPoint(
        target,
        [target, touching, boundary],
        { x: 5, y: 0 },
        0.1,
      ),
    ).toEqual({ ...target, end: { x: 8, y: 0 } });
  });

  it('does not extend an arc through its existing body', () => {
    const target: ArcEntityData = {
      id: 'arc',
      layerId: 'layer',
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    // This chord crosses the circle at roughly 13 and 77 degrees, inside the arc.
    const chord = line('chord', { x: -10, y: 16 }, { x: 16, y: -10 });
    expect(
      extendEntityAtPoint(target, [target, chord], { x: 0, y: 5 }, 0.1),
    ).toBeNull();
    expect(
      extendEntityAtPoint(target, [target, chord], { x: 5, y: 0 }, 0.1),
    ).toBeNull();
  });

  it('splits a clockwise arc at an interior point', () => {
    const target: ArcEntityData = {
      id: 'arc',
      layerId: 'layer',
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: -Math.PI / 2,
      counterClockwise: false,
    };
    const result = splitEntityAtPoint(
      target,
      { x: 5 / Math.sqrt(2), y: -5 / Math.sqrt(2) },
      0.1,
      ids(),
    );
    expect(result).toHaveLength(2);
    expect(result![0]).toMatchObject({
      startAngle: 0,
      endAngle: -Math.PI / 4,
      counterClockwise: false,
    });
    expect(result![1]).toMatchObject({
      startAngle: -Math.PI / 4,
      endAngle: -Math.PI / 2,
      counterClockwise: false,
    });
  });

  it('extends a clockwise arc from its start in the opposite direction', () => {
    const target: ArcEntityData = {
      id: 'arc',
      layerId: 'layer',
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: -Math.PI / 2,
      counterClockwise: false,
    };
    const boundary = line('boundary', { x: -10, y: 5 }, { x: 10, y: 5 });
    expect(
      extendEntityAtPoint(target, [target, boundary], { x: 5, y: 0 }, 0.1),
    ).toMatchObject({ type: 'arc', startAngle: Math.PI / 2 });
  });

  it('stops at a collinear boundary ahead', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 5, y: 0 });
    const collinear = line('collinear', { x: 8, y: 0 }, { x: 12, y: 0 });
    expect(
      extendEntityAtPoint(target, [target, collinear], { x: 5, y: 0 }, 0.1),
    ).toEqual({ ...target, end: { x: 8, y: 0 } });
  });

  it('finds crossing pairs that hide inside one sampling step', () => {
    // The circle crosses the flat ellipse four times. Two crossings sit 1.6°
    // apart inside one 5.625° sampling step, where same-sign samples hid the
    // second one. The arc ends at 312°, so the missed crossing at 313.028°
    // is the nearest one ahead.
    const target: ArcEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer',
      center: { x: 10.258, y: 8.937 },
      radius: 9.016,
      startAngle: (305 * Math.PI) / 180,
      endAngle: (312 * Math.PI) / 180,
      counterClockwise: true,
    };
    const ellipse: EllipseEntityData = {
      id: 'ellipse',
      type: 'ellipse',
      layerId: 'layer',
      center: { x: -0.119, y: 2.797 },
      radiusX: 16.551,
      radiusY: 0.878,
      rotation: 3.112,
    };
    const pick = {
      x: target.center.x + target.radius * Math.cos(target.endAngle),
      y: target.center.y + target.radius * Math.sin(target.endAngle),
    };
    const result = extendEntityAtPoint(target, [target, ellipse], pick, 0.1);
    expect(result).toMatchObject({ type: 'arc' });
    if (!result || result.type !== 'arc') throw new Error('expected an arc');
    const TAU = Math.PI * 2;
    const normalized = ((result.endAngle % TAU) + TAU) % TAU;
    expect(normalized).toBeCloseTo(5.463365020195692, 6);
  });
});

describe('entityIntersectionPoints', () => {
  it('finds the crossing of two lines', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 5, y: -5 }, { x: 5, y: 5 });
    expect(entityIntersectionPoints(first, second)).toEqual([{ x: 5, y: 0 }]);
  });

  it('ignores lines that miss each other', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 5, y: 1 }, { x: 5, y: 5 });
    expect(entityIntersectionPoints(first, second)).toEqual([]);
  });

  it('finds line-circle crossings and filters arcs by their sweep', () => {
    const target = line('a', { x: -10, y: 0 }, { x: 10, y: 0 });
    const circle = {
      id: 'c',
      layerId: 'layer',
      type: 'circle',
      center: { x: 0, y: 0 },
      radius: 5,
    } as const;
    const points = entityIntersectionPoints(target, circle);
    expect(points).toHaveLength(2);
    // An arc covering only the right half keeps just the right crossing.
    const arc: ArcEntityData = {
      id: 'arc',
      layerId: 'layer',
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    const arcPoints = entityIntersectionPoints(target, arc);
    expect(arcPoints).toHaveLength(1);
    expect(arcPoints[0]!.x).toBeGreaterThan(0);
  });

  it('treats rectangles and polylines as segment sets', () => {
    const target = line('a', { x: 0, y: 5 }, { x: 20, y: 5 });
    const rectangle = {
      id: 'r',
      layerId: 'layer',
      type: 'rectangle',
      origin: { x: 5, y: 0 },
      width: 5,
      height: 10,
      rotation: 0,
    } as const;
    const points = entityIntersectionPoints(target, rectangle);
    expect(points).toHaveLength(2);
    expect(points.map((point) => point.x).sort((a, b) => a - b)).toEqual([
      5, 10,
    ]);
  });
});

describe('entityIntersectionPoints with ellipses', () => {
  const ellipse: EllipseEntityData = {
    id: 'ellipse',
    layerId: 'layer',
    type: 'ellipse',
    center: { x: 0, y: 0 },
    radiusX: 10,
    radiusY: 5,
  };

  it('finds line-ellipse crossings and respects segment bounds', () => {
    const full = line('a', { x: -20, y: 0 }, { x: 20, y: 0 });
    const points = entityIntersectionPoints(full, ellipse);
    expect(points).toHaveLength(2);
    expect(points.map((point) => point.x).sort((a, b) => a - b)).toEqual([
      -10, 10,
    ]);
    // A segment covering only the right half keeps one crossing.
    const half = line('b', { x: 0, y: 0 }, { x: 20, y: 0 });
    const halfPoints = entityIntersectionPoints(half, ellipse);
    expect(halfPoints).toHaveLength(1);
    expect(halfPoints[0]!.x).toBeCloseTo(10);
  });

  it('finds circle-ellipse crossings and filters arcs by their sweep', () => {
    const circle = {
      id: 'c',
      layerId: 'layer',
      type: 'circle',
      center: { x: 0, y: 0 },
      radius: 7,
    } as const;
    expect(entityIntersectionPoints(circle, ellipse)).toHaveLength(4);
    // Right-half arc keeps only the two crossings with positive x.
    const arc: ArcEntityData = {
      id: 'arc',
      layerId: 'layer',
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 7,
      startAngle: -Math.PI / 2,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    const arcPoints = entityIntersectionPoints(arc, ellipse);
    expect(arcPoints).toHaveLength(2);
    expect(arcPoints.every((point) => point.x > 0)).toBe(true);
  });
});

describe('splitEntityAtPoints', () => {
  it('splits a line at several points into ordered fragments', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 10, y: 0 });
    const fragments = splitEntityAtPoints(
      target,
      [
        { x: 7, y: 0 },
        { x: 3, y: 0 },
      ],
      ids(),
    );
    expect(fragments).toHaveLength(3);
    const lines = fragments! as ReturnType<typeof line>[];
    expect(lines[0]).toMatchObject({
      start: { x: 0, y: 0 },
      end: { x: 3, y: 0 },
    });
    expect(lines[1]).toMatchObject({
      start: { x: 3, y: 0 },
      end: { x: 7, y: 0 },
    });
    expect(lines[2]).toMatchObject({
      start: { x: 7, y: 0 },
      end: { x: 10, y: 0 },
    });
    expect(new Set(lines.map((fragment) => fragment.id)).size).toBe(3);
  });

  it('deduplicates near-identical points and skips endpoint hits', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 10, y: 0 });
    const fragments = splitEntityAtPoints(
      target,
      [
        { x: 5, y: 0 },
        { x: 5 + 1e-9, y: 0 },
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      ids(),
    );
    expect(fragments).toHaveLength(2);
  });

  it('returns null when no point splits anything', () => {
    const target = line('target', { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(splitEntityAtPoints(target, [{ x: 5, y: 5 }], ids())).toBeNull();
    expect(splitEntityAtPoints(target, [], ids())).toBeNull();
  });

  it('splits an open polyline at points on different segments', () => {
    const target: PolylineEntityData = {
      id: 'target',
      layerId: 'layer',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    };
    const fragments = splitEntityAtPoints(
      target,
      [
        { x: 5, y: 0 },
        { x: 10, y: 5 },
      ],
      ids(),
    );
    expect(fragments).toHaveLength(3);
    const polylines = fragments! as PolylineEntityData[];
    expect(polylines[0]!.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 5, y: 0 },
    ]);
    expect(polylines[1]!.vertices).toEqual([
      { x: 5, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
    ]);
    expect(polylines[2]!.vertices).toEqual([
      { x: 10, y: 5 },
      { x: 10, y: 10 },
    ]);
  });

  it('splits an arc at interior angles only', () => {
    const target: ArcEntityData = {
      id: 'target',
      layerId: 'layer',
      type: 'arc',
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI,
      counterClockwise: true,
    };
    const fragments = splitEntityAtPoints(
      target,
      [
        { x: 0, y: 10 },
        { x: -10, y: 0 },
      ],
      ids(),
    );
    // (0,10) is the arc midpoint, (-10,0) is the end point: one split.
    expect(fragments).toHaveLength(2);
  });
});
