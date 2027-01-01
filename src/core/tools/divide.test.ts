import { describe, expect, it } from 'vitest';
import type {
  ArcEntityData,
  CircleEntityData,
  GeometryEntityData,
  LineEntityData,
  PolylineEntityData,
  RectangleEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { resolveAnchor } from '../entities/dimensions';
import { arcContainsAngle, rectangleCorners } from '../entities/geometry';
import { applyDivide, planDivide } from './divide';

const ids = () => {
  let next = 0;
  return () => `div-${++next}`;
};

const line = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  extra: Partial<LineEntityData> = {},
): LineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'line',
  start,
  end,
  ...extra,
});

const openPolyline = (
  id: string,
  vertices: { x: number; y: number }[],
  extra: Partial<PolylineEntityData> = {},
): PolylineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'polyline',
  vertices,
  closed: false,
  ...extra,
});

const arc = (
  id: string,
  startAngle: number,
  endAngle: number,
  counterClockwise: boolean,
  extra: Partial<ArcEntityData> = {},
): ArcEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'arc',
  center: { x: 0, y: 0 },
  radius: 10,
  startAngle,
  endAngle,
  counterClockwise,
  ...extra,
});

const rectangle = (
  id: string,
  origin: { x: number; y: number },
  width: number,
  height: number,
  extra: Partial<RectangleEntityData> = {},
): RectangleEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'rectangle',
  origin,
  width,
  height,
  ...extra,
});

const circle = (
  id: string,
  center: { x: number; y: number },
  radius: number,
  extra: Partial<CircleEntityData> = {},
): CircleEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'circle',
  center,
  radius,
  ...extra,
});

const closedPolyline = (
  id: string,
  vertices: { x: number; y: number }[],
  extra: Partial<PolylineEntityData> = {},
): PolylineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'polyline',
  vertices,
  closed: true,
  ...extra,
});

/** Total arc length of a fragment's point chain. */
const chainLength = (points: { x: number; y: number }[]): number =>
  points.reduce(
    (sum, point, index) =>
      index === 0
        ? 0
        : sum +
          Math.hypot(
            point.x - points[index - 1]!.x,
            point.y - points[index - 1]!.y,
          ),
    0,
  );

const fragmentLength = (fragment: GeometryEntityData): number => {
  if (fragment.type === 'line')
    return Math.hypot(
      fragment.end.x - fragment.start.x,
      fragment.end.y - fragment.start.y,
    );
  if (fragment.type === 'polyline') return chainLength(fragment.vertices);
  throw new Error(`unexpected fragment type ${fragment.type}`);
};

/** Start and end point of a line or polyline fragment. */
const fragmentEnds = (
  fragment: GeometryEntityData,
): { start: { x: number; y: number }; end: { x: number; y: number } } => {
  if (fragment.type === 'line')
    return { start: fragment.start, end: fragment.end };
  if (fragment.type === 'polyline')
    return {
      start: fragment.vertices[0]!,
      end: fragment.vertices[fragment.vertices.length - 1]!,
    };
  throw new Error(`unexpected fragment type ${fragment.type}`);
};

const document = (
  entities: GeometryEntityData[],
  extra: Partial<ScattoCadDocument> = {},
): ScattoCadDocument => ({
  format: 'scattocad',
  version: 1,
  units: 'mm',
  precision: 2,
  activeLayerId: 'layer-0',
  layers: [
    {
      id: 'layer-0',
      name: 'Geometry',
      visible: true,
      locked: false,
      color: '#ffffff',
      lineWidth: 0.25,
      lineStyle: 'solid',
    },
  ],
  entities,
  dimensions: [],
  ...extra,
});

const norm = (value: number) => {
  const TAU = Math.PI * 2;
  return ((value % TAU) + TAU) % TAU;
};

const arcSweep = (entity: ArcEntityData) =>
  entity.counterClockwise === false
    ? norm(entity.startAngle - entity.endAngle)
    : norm(entity.endAngle - entity.startAngle);

describe('planDivide', () => {
  it('divides a line into N=2 equal parts with fresh ids', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.parts).toHaveLength(1);
    const fragments = plan.parts[0]!.fragments as LineEntityData[];
    expect(fragments).toHaveLength(2);
    expect(fragments[0]).toMatchObject({
      type: 'line',
      start: { x: 0, y: 0 },
      end: { x: 5, y: 0 },
    });
    expect(fragments[1]).toMatchObject({
      type: 'line',
      start: { x: 5, y: 0 },
      end: { x: 10, y: 0 },
    });
    expect(fragments.map((fragment) => fragment.id)).toEqual([
      'div-1',
      'div-2',
    ]);
    expect(fragments.some((fragment) => fragment.id === 'l')).toBe(false);
  });

  it('divides a line into N>2 equal parts', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 0, y: 9 });
    const plan = planDivide([target], 4, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as LineEntityData[];
    expect(fragments).toHaveLength(4);
    const lengths = fragments.map((fragment) =>
      Math.hypot(
        fragment.end.x - fragment.start.x,
        fragment.end.y - fragment.start.y,
      ),
    );
    for (const length of lengths) expect(length).toBeCloseTo(2.25, 9);
    expect(fragments[0]!.start).toEqual({ x: 0, y: 0 });
    expect(fragments[3]!.end).toEqual({ x: 0, y: 9 });
  });

  it('divides an open polyline by total arc length, keeping existing vertices', () => {
    // Segments of unequal length: 3 + 4 = 7 total.
    const target = openPolyline('p', [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 4 },
    ]);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as PolylineEntityData[];
    expect(fragments).toHaveLength(2);
    // Division at arc length 3.5 lies inside the second segment.
    expect(fragments[0]!.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 0.5 },
    ]);
    expect(fragments[1]!.vertices).toEqual([
      { x: 3, y: 0.5 },
      { x: 3, y: 4 },
    ]);
    expect(fragments.every((fragment) => fragment.closed === false)).toBe(true);
  });

  it('snaps a division point onto an existing vertex', () => {
    const target = openPolyline('p', [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as PolylineEntityData[];
    expect(fragments[0]!.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(fragments[1]!.vertices).toEqual([
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
  });

  it('divides a counter-clockwise arc into equal sweeps', () => {
    const target = arc('a', 0, Math.PI / 2, true);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as ArcEntityData[];
    expect(fragments).toHaveLength(2);
    expect(fragments[0]!.startAngle).toBeCloseTo(0, 9);
    expect(fragments[0]!.endAngle).toBeCloseTo(Math.PI / 4, 9);
    expect(fragments[1]!.startAngle).toBeCloseTo(Math.PI / 4, 9);
    expect(fragments[1]!.endAngle).toBeCloseTo(Math.PI / 2, 9);
    for (const fragment of fragments) {
      expect(arcSweep(fragment)).toBeCloseTo(Math.PI / 4, 9);
      expect(fragment.counterClockwise).toBe(true);
      expect(fragment.center).toEqual({ x: 0, y: 0 });
      expect(fragment.radius).toBe(10);
    }
  });

  it('divides a clockwise arc into equal sweeps, keeping the direction', () => {
    const target = arc('a', Math.PI / 2, 0, false);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as ArcEntityData[];
    expect(fragments).toHaveLength(2);
    expect(fragments[0]!.startAngle).toBeCloseTo(Math.PI / 2, 9);
    expect(fragments[0]!.endAngle).toBeCloseTo(Math.PI / 4, 9);
    expect(fragments[1]!.startAngle).toBeCloseTo(Math.PI / 4, 9);
    expect(fragments[1]!.endAngle).toBeCloseTo(0, 9);
    for (const fragment of fragments) {
      expect(arcSweep(fragment)).toBeCloseTo(Math.PI / 4, 9);
      expect(fragment.counterClockwise).toBe(false);
    }
  });

  it('divides a square into one line per side at N=4', () => {
    const target = rectangle('r', { x: 0, y: 0 }, 10, 10);
    const plan = planDivide([target], 4, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments;
    expect(fragments).toHaveLength(4);
    const corners = rectangleCorners(target.origin, 10, 10);
    for (const [index, fragment] of fragments.entries()) {
      expect(fragment.type).toBe('line');
      if (fragment.type !== 'line') return;
      expect(fragment.start).toEqual(corners[index]!);
      expect(fragment.end).toEqual(corners[(index + 1) % 4]!);
      expect(fragmentLength(fragment)).toBeCloseTo(10, 9);
      // No rectangle-specific fields leak onto the line fragments.
      expect(fragment).not.toHaveProperty('origin');
      expect(fragment).not.toHaveProperty('width');
      expect(fragment).not.toHaveProperty('height');
      expect(fragment).not.toHaveProperty('rotation');
    }
  });

  it('divides a 10x5 rectangle at N=2 into two polylines of perimeter length 15', () => {
    const target = rectangle('r', { x: 0, y: 0 }, 10, 5);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as PolylineEntityData[];
    expect(fragments).toHaveLength(2);
    expect(fragments[0]!.type).toBe('polyline');
    expect(fragments[0]!.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
    ]);
    expect(fragments[1]!.vertices).toEqual([
      { x: 10, y: 5 },
      { x: 0, y: 5 },
      { x: 0, y: 0 },
    ]);
    for (const fragment of fragments) {
      expect(fragment.closed).toBe(false);
      expect(fragmentLength(fragment)).toBeCloseTo(15, 9);
    }
  });

  it('divides a 10x5 rectangle at N=4 into contiguous lines and polylines of length 7.5', () => {
    const target = rectangle('r', { x: 0, y: 0 }, 10, 5);
    const plan = planDivide([target], 4, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments;
    expect(fragments).toHaveLength(4);
    expect(fragments.map((fragment) => fragment.type)).toEqual([
      'line',
      'polyline',
      'line',
      'polyline',
    ]);
    for (const fragment of fragments) {
      expect(fragmentLength(fragment)).toBeCloseTo(7.5, 9);
    }
    // Contiguous: every fragment starts where the previous one ended, and the
    // last one closes back at the first corner.
    for (let index = 0; index < fragments.length; index++) {
      const ends = fragmentEnds(fragments[index]!);
      const next = fragmentEnds(fragments[(index + 1) % fragments.length]!);
      expect(ends.end.x).toBeCloseTo(next.start.x, 9);
      expect(ends.end.y).toBeCloseTo(next.start.y, 9);
    }
    // The union covers the perimeter exactly once.
    const total = fragments.reduce(
      (sum, fragment) => sum + fragmentLength(fragment),
      0,
    );
    expect(total).toBeCloseTo(30, 9);
  });

  it('divides a rotated rectangle in its local axes, keeping the rotation', () => {
    const rotation = Math.PI / 2;
    const target = rectangle('r', { x: 1, y: 2 }, 10, 5, { rotation });
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as PolylineEntityData[];
    expect(fragments).toHaveLength(2);
    const corners = rectangleCorners(target.origin, 10, 5, rotation);
    // Both fragments are polylines holding the original (rotated) corners.
    expect(fragments[0]!.vertices).toEqual([
      corners[0]!,
      corners[1]!,
      corners[2]!,
    ]);
    expect(fragments[1]!.vertices).toEqual([
      corners[2]!,
      corners[3]!,
      corners[0]!,
    ]);
    for (const fragment of fragments) {
      expect(fragmentLength(fragment)).toBeCloseTo(15, 9);
    }
  });

  it('divides a circle at N=2 into two half arcs starting at angle 0', () => {
    const target = circle('ci', { x: 3, y: 4 }, 5);
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as ArcEntityData[];
    expect(fragments).toHaveLength(2);
    expect(fragments[0]!.startAngle).toBeCloseTo(0, 9);
    expect(fragments[0]!.endAngle).toBeCloseTo(Math.PI, 9);
    expect(fragments[1]!.startAngle).toBeCloseTo(Math.PI, 9);
    expect(fragments[1]!.endAngle).toBeCloseTo(2 * Math.PI, 9);
    for (const fragment of fragments) {
      expect(fragment.type).toBe('arc');
      expect(fragment.counterClockwise).toBe(true);
      expect(fragment.center).toEqual({ x: 3, y: 4 });
      expect(fragment.radius).toBe(5);
      expect(arcSweep(fragment)).toBeCloseTo(Math.PI, 9);
    }
    // Neighbouring arcs share their boundary angles exactly.
    expect(fragments[0]!.endAngle).toBe(fragments[1]!.startAngle);
  });

  it('divides a circle at N>2 into equal sweeps covering the full circle once', () => {
    const target = circle('ci', { x: 0, y: 0 }, 5);
    const plan = planDivide([target], 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as ArcEntityData[];
    expect(fragments).toHaveLength(3);
    let covered = 0;
    for (const [index, fragment] of fragments.entries()) {
      const sweep = arcSweep(fragment);
      expect(sweep).toBeCloseTo((2 * Math.PI) / 3, 9);
      expect(sweep).toBeGreaterThan(0);
      covered += sweep;
      expect(fragment.startAngle).toBeCloseTo((2 * Math.PI * index) / 3, 9);
    }
    expect(covered).toBeCloseTo(2 * Math.PI, 9);
    // The last arc may end at 2π; no fragment collapses to a zero sweep.
    expect(fragments[2]!.endAngle).toBeCloseTo(2 * Math.PI, 9);
  });

  it('divides a closed polyline by perimeter including the closing edge', () => {
    // Sides of unequal length: 4 + 3 + closing edge 5 = 12 total.
    const target = closedPolyline('c', [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
    ]);
    const plan = planDivide([target], 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as PolylineEntityData[];
    expect(fragments).toHaveLength(3);
    for (const fragment of fragments) {
      expect(fragment.type).toBe('polyline');
      expect(fragment.closed).toBe(false);
      expect(fragmentLength(fragment)).toBeCloseTo(4, 9);
    }
    // Two-point fragments stay polylines.
    expect(fragments[0]!.vertices).toEqual([
      { x: 0, y: 0 },
      { x: 4, y: 0 },
    ]);
    // Existing vertices are kept; the division point at arc length 8 lies on
    // the closing edge.
    expect(fragments[1]!.vertices).toEqual([
      { x: 4, y: 0 },
      { x: 4, y: 3 },
      { x: 3.2, y: 2.4 },
    ]);
    expect(fragments[2]!.vertices).toEqual([
      { x: 3.2, y: 2.4 },
      { x: 0, y: 0 },
    ]);
    // Contiguous, and the last fragment ends at the first vertex.
    for (let index = 0; index < fragments.length; index++) {
      const ends = fragmentEnds(fragments[index]!);
      const next = fragmentEnds(fragments[(index + 1) % fragments.length]!);
      expect(ends.end.x).toBeCloseTo(next.start.x, 9);
      expect(ends.end.y).toBeCloseTo(next.start.y, 9);
    }
  });

  it('ignores a repeated first/last vertex copy on a closed polyline', () => {
    const target = closedPolyline('c', [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
      { x: 0, y: 0 },
    ]);
    const plan = planDivide([target], 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as PolylineEntityData[];
    expect(fragments).toHaveLength(3);
    for (const fragment of fragments) {
      expect(fragmentLength(fragment)).toBeCloseTo(4, 9);
      // No duplicate points and no zero-length edges inside a fragment.
      for (let index = 1; index < fragment.vertices.length; index++) {
        const previous = fragment.vertices[index - 1]!;
        const vertex = fragment.vertices[index]!;
        expect(
          Math.hypot(vertex.x - previous.x, vertex.y - previous.y),
        ).toBeGreaterThan(1e-9);
      }
    }
    expect(fragments[2]!.vertices[fragments[2]!.vertices.length - 1]).toEqual({
      x: 0,
      y: 0,
    });
  });

  it('divides every entity of a mixed multi-selection across old and new types', () => {
    const targets = [
      line('l', { x: 0, y: 0 }, { x: 6, y: 0 }),
      arc('a', 0, Math.PI, true),
      openPolyline('p', [
        { x: 0, y: 0 },
        { x: 3, y: 0 },
        { x: 3, y: 4 },
      ]),
      circle('ci', { x: 20, y: 0 }, 5),
      rectangle('r', { x: 40, y: 0 }, 10, 5),
      closedPolyline('c', [
        { x: 60, y: 0 },
        { x: 64, y: 0 },
        { x: 64, y: 3 },
      ]),
    ];
    const plan = planDivide(targets, 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.parts).toHaveLength(6);
    for (const part of plan.parts) expect(part.fragments).toHaveLength(2);
    const fragmentIds = plan.parts.flatMap((part) =>
      part.fragments.map((fragment) => fragment.id),
    );
    expect(new Set(fragmentIds).size).toBe(12);
    for (const target of targets) expect(fragmentIds).not.toContain(target.id);
  });

  it('rejects invalid part counts', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    for (const count of [1, 0, -2, 2.5, Number.NaN]) {
      expect(planDivide([target], count, ids())).toEqual({
        ok: false,
        reason: 'invalidCount',
      });
    }
  });

  it('rejects counts whose total fragments exceed the cap, atomically', () => {
    const first = line('l1', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('l2', { x: 0, y: 5 }, { x: 10, y: 5 });
    // 2 entities x 5001 parts = 10002 fragments > 10000 cap.
    expect(planDivide([first, second], 5001, ids())).toEqual({
      ok: false,
      reason: 'tooManyParts',
    });
    // One huge count alone also exceeds the cap.
    expect(planDivide([first], 10001, ids())).toEqual({
      ok: false,
      reason: 'tooManyParts',
    });
    // Exactly at the cap (2 x 5000 = 10000) is still accepted.
    const atCap = planDivide([first, second], 5000, ids());
    expect(atCap.ok).toBe(true);
    if (atCap.ok) {
      expect(atCap.parts).toHaveLength(2);
      expect(atCap.parts[0]!.fragments).toHaveLength(5000);
      expect(atCap.parts[1]!.fragments).toHaveLength(5000);
    }
  });

  it('reports selection rejections before the cap', () => {
    const target = line('l', { x: 0, y: 5 }, { x: 10, y: 5 });
    const wall = closedPolyline(
      'w',
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      { wallThickness: 2 },
    );
    // 2 entities x 6000 parts = 12000 fragments: over the cap, but the
    // smart wall reason is more specific and wins.
    expect(planDivide([wall, target], 6000, ids())).toEqual({
      ok: false,
      reason: 'smartWall',
    });
    // Same for an unsupported type.
    const ellipse: GeometryEntityData = {
      id: 'e',
      layerId: 'layer-0',
      type: 'ellipse',
      center: { x: 0, y: 0 },
      radiusX: 5,
      radiusY: 3,
    };
    expect(planDivide([ellipse, target], 6000, ids())).toEqual({
      ok: false,
      reason: 'unsupported',
    });
  });

  it('rejects smart walls, ellipses and other unsupported types', () => {
    const wall = closedPolyline(
      'w',
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      { wallThickness: 2 },
    );
    expect(planDivide([wall], 2, ids())).toEqual({
      ok: false,
      reason: 'smartWall',
    });
    const ellipse: GeometryEntityData = {
      id: 'e',
      layerId: 'layer-0',
      type: 'ellipse',
      center: { x: 0, y: 0 },
      radiusX: 5,
      radiusY: 3,
    };
    expect(planDivide([ellipse], 2, ids())).toEqual({
      ok: false,
      reason: 'unsupported',
    });
  });

  it('rejects infinite construction lines atomically', () => {
    const infinite = line(
      'i',
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      {
        infiniteConstruction: true,
      },
    );
    expect(planDivide([infinite], 2, ids())).toEqual({
      ok: false,
      reason: 'unsupported',
    });
    // A mixed selection is rejected as a whole, not just the marked line.
    const plain = line('p', { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(planDivide([plain, infinite], 2, ids())).toEqual({
      ok: false,
      reason: 'unsupported',
    });
    // Without the marker the same line divides normally.
    expect(planDivide([plain], 2, ids()).ok).toBe(true);
    // An explicit false marker also divides normally.
    const markedFalse = line(
      'f',
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      {
        infiniteConstruction: false,
      },
    );
    expect(planDivide([markedFalse], 2, ids()).ok).toBe(true);
  });

  it('rejects degenerate geometry', () => {
    const zeroLine = line('l', { x: 1, y: 1 }, { x: 1, y: 1 });
    expect(planDivide([zeroLine], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    const zeroArc = arc('a', 0, Math.PI, true, { radius: 0 });
    expect(planDivide([zeroArc], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    const zeroPolyline = openPolyline('p', [
      { x: 2, y: 2 },
      { x: 2, y: 2 },
    ]);
    expect(planDivide([zeroPolyline], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    const flatRectangle = rectangle('r', { x: 0, y: 0 }, 0, 5);
    expect(planDivide([flatRectangle], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    const zeroCircle = circle('ci', { x: 0, y: 0 }, 0);
    expect(planDivide([zeroCircle], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    // Fewer than three distinct corners cannot form a closed chain.
    const twoCorners = closedPolyline('c', [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 0, y: 0 },
    ]);
    expect(planDivide([twoCorners], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    const pointChain = closedPolyline('c', [
      { x: 1, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 1 },
    ]);
    expect(planDivide([pointChain], 2, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
  });

  it('rejects divisions that would create one-point fragments', () => {
    const tiny = openPolyline('tiny', [
      { x: 0, y: 0 },
      { x: 1e-6, y: 0 },
    ]);
    expect(planDivide([tiny], 10000, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
    const tinyRectangle = rectangle('tiny-r', { x: 0, y: 0 }, 2e-9, 2e-9);
    expect(planDivide([tinyRectangle], 10000, ids())).toEqual({
      ok: false,
      reason: 'degenerate',
    });
  });

  it('rejects locked entities and preserves unlocked state on type changes', () => {
    const lockedCircle = circle('locked', { x: 0, y: 0 }, 5, { locked: true });
    expect(planDivide([lockedCircle], 4, ids())).toEqual({
      ok: false,
      reason: 'entityLocked',
    });
    const unlockedCircle = circle('unlocked', { x: 0, y: 0 }, 5, {
      locked: false,
    });
    const plan = planDivide([unlockedCircle], 4, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(
      plan.parts[0]!.fragments.every((fragment) => fragment.locked === false),
    ).toBe(true);
  });

  it('keeps layer, style and group on every fragment', () => {
    const target = line(
      'l',
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      {
        layerId: 'layer-1',
        groupId: 'g1',
        color: '#ff0000',
        lineWidth: 0.5,
        lineStyle: 'dashed',
      },
    );
    const plan = planDivide([target], 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    for (const fragment of plan.parts[0]!.fragments) {
      expect(fragment).toMatchObject({
        layerId: 'layer-1',
        groupId: 'g1',
        color: '#ff0000',
        lineWidth: 0.5,
        lineStyle: 'dashed',
      });
    }
  });

  it('keeps layer, style and group on fragments of the new types', () => {
    const extra = {
      layerId: 'layer-1',
      groupId: 'g1',
      color: '#ff0000',
      lineWidth: 0.5,
      lineStyle: 'dashed',
    } as const;
    const targets = [
      circle('ci', { x: 0, y: 0 }, 5, extra),
      rectangle('r', { x: 20, y: 0 }, 10, 5, extra),
      closedPolyline(
        'c',
        [
          { x: 40, y: 0 },
          { x: 44, y: 0 },
          { x: 44, y: 3 },
        ],
        extra,
      ),
    ];
    const plan = planDivide(targets, 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    for (const part of plan.parts) {
      for (const fragment of part.fragments) {
        expect(fragment).toMatchObject({
          layerId: 'layer-1',
          groupId: 'g1',
          color: '#ff0000',
          lineWidth: 0.5,
          lineStyle: 'dashed',
        });
      }
    }
  });

  it('strips the cornerConnector marker from line fragments and leaves the input unchanged', () => {
    const target = line(
      'l',
      { x: 0, y: 0 },
      { x: 12, y: 0 },
      {
        cornerConnector: true,
      },
    );
    const before = JSON.stringify(target);
    const plan = planDivide([target], 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as LineEntityData[];
    expect(fragments).toHaveLength(3);
    for (const fragment of fragments) {
      expect('cornerConnector' in fragment).toBe(false);
    }
    expect(JSON.stringify(target)).toBe(before);
    expect(target.cornerConnector).toBe(true);
  });

  it('strips the cornerConnector marker from arc fragments', () => {
    const target = arc('a', 0, Math.PI / 2, true, { cornerConnector: true });
    const plan = planDivide([target], 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as ArcEntityData[];
    expect(fragments).toHaveLength(3);
    for (const fragment of fragments) {
      expect('cornerConnector' in fragment).toBe(false);
    }
    expect(target.cornerConnector).toBe(true);
  });

  it('keeps arrowheads only on the original outer ends of a divided line', () => {
    const target = line(
      'l',
      { x: 0, y: 0 },
      { x: 12, y: 0 },
      {
        arrowStart: true,
        arrowEnd: true,
        arrowWidth: 2,
      },
    );
    const plan = planDivide([target], 3, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as LineEntityData[];
    expect(fragments).toHaveLength(3);
    expect(fragments[0]!.arrowStart).toBe(true);
    expect(fragments[0]!.arrowEnd).toBeUndefined();
    expect(fragments[1]!.arrowStart).toBeUndefined();
    expect(fragments[1]!.arrowEnd).toBeUndefined();
    expect(fragments[2]!.arrowStart).toBeUndefined();
    expect(fragments[2]!.arrowEnd).toBe(true);
    // arrowWidth stays as width metadata on every fragment.
    for (const fragment of fragments) expect(fragment.arrowWidth).toBe(2);
  });

  it('creates no opposite arrowhead when only one is set', () => {
    const target = line(
      'l',
      { x: 0, y: 0 },
      { x: 12, y: 0 },
      {
        arrowEnd: true,
      },
    );
    const plan = planDivide([target], 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const fragments = plan.parts[0]!.fragments as LineEntityData[];
    expect(fragments[0]!.arrowStart).toBeUndefined();
    expect(fragments[0]!.arrowEnd).toBeUndefined();
    expect(fragments[1]!.arrowStart).toBeUndefined();
    expect(fragments[1]!.arrowEnd).toBe(true);
  });

  it('keeps arc arrowheads on the original outer sweep ends in both directions', () => {
    for (const counterClockwise of [true, false]) {
      const target = arc('a', 0, Math.PI / 2, counterClockwise, {
        arrowStart: true,
        arrowEnd: true,
      });
      const plan = planDivide([target], 2, ids());
      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      const fragments = plan.parts[0]!.fragments as ArcEntityData[];
      expect(fragments).toHaveLength(2);
      // The first fragment starts at the original start angle, the last one
      // ends at the original end angle, in either sweep direction.
      expect(fragments[0]!.startAngle).toBeCloseTo(target.startAngle, 9);
      expect(norm(fragments[1]!.endAngle)).toBeCloseTo(
        norm(target.endAngle),
        9,
      );
      expect(fragments[0]!.arrowStart).toBe(true);
      expect(fragments[0]!.arrowEnd).toBeUndefined();
      expect(fragments[1]!.arrowStart).toBeUndefined();
      expect(fragments[1]!.arrowEnd).toBe(true);
    }
  });

  it('copies no marker or arrowhead fields through copyBase on type changes', () => {
    // Foreign or legacy data can carry fields the schema does not define for
    // these types; copyBase must not propagate them to the new types.
    const targets = [
      {
        ...circle('ci', { x: 0, y: 0 }, 5),
        cornerConnector: true,
        arrowStart: true,
        arrowEnd: true,
        arrowWidth: 3,
      } as CircleEntityData,
      {
        ...rectangle('r', { x: 20, y: 0 }, 10, 5),
        cornerConnector: true,
        arrowStart: true,
        arrowEnd: true,
        arrowWidth: 3,
      } as RectangleEntityData,
    ];
    const plan = planDivide(targets, 2, ids());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    for (const part of plan.parts) {
      for (const fragment of part.fragments) {
        expect('cornerConnector' in fragment).toBe(false);
        expect('arrowStart' in fragment).toBe(false);
        expect('arrowEnd' in fragment).toBe(false);
        expect('arrowWidth' in fragment).toBe(false);
      }
    }
  });

  it('does not mutate the input entities', () => {
    const targets = [
      line('l', { x: 0, y: 0 }, { x: 10, y: 0 }),
      circle('ci', { x: 0, y: 0 }, 5),
      rectangle('r', { x: 20, y: 0 }, 10, 5, { rotation: 0.3 }),
      closedPolyline('c', [
        { x: 40, y: 0 },
        { x: 44, y: 0 },
        { x: 44, y: 3 },
      ]),
    ];
    const before = JSON.stringify(targets);
    planDivide(targets, 3, ids());
    expect(JSON.stringify(targets)).toBe(before);
  });
});

describe('applyDivide', () => {
  it('remaps dimension anchors to the fragments', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_linear',
          orientation: 'horizontal',
          anchor1: {
            entityId: 'l',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 0, y: 0 },
          },
          anchor2: {
            entityId: 'l',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 10, y: 0 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['l'], 2, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.document.entities).toHaveLength(2);
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_linear')
      throw new Error('unexpected dimension type');
    const entityIds = new Set(
      outcome.document.entities.map((entity) => entity.id),
    );
    // No dangling reference to the removed original id.
    expect(entityIds.has(dimension.anchor1.entityId)).toBe(true);
    expect(entityIds.has(dimension.anchor2.entityId)).toBe(true);
    expect(dimension.anchor1.entityId).not.toBe('l');
    expect(dimension.anchor2.entityId).not.toBe('l');
    // The anchors still resolve to the original points.
    expect(resolveAnchor(dimension.anchor1, outcome.document.entities)).toEqual(
      { x: 0, y: 0 },
    );
    expect(resolveAnchor(dimension.anchor2, outcome.document.entities)).toEqual(
      { x: 10, y: 0 },
    );
  });

  it('freezes anchors whose point no longer exists instead of dangling', () => {
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_aligned',
          anchor1: {
            entityId: 'l',
            anchorType: 'midpoint',
            fallbackPoint: { x: 5, y: 0 },
          },
          anchor2: {
            entityId: 'l',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 10, y: 0 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['l'], 2, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_aligned')
      throw new Error('unexpected dimension type');
    // The original midpoint is a fragment boundary, not a fragment midpoint:
    // the anchor freezes at its old position rather than dangling.
    expect(dimension.anchor1.entityId).toBe('');
    expect(dimension.anchor1.fallbackPoint).toEqual({ x: 5, y: 0 });
    expect(dimension.anchor2.entityId).not.toBe('l');
  });

  it('remaps a radial dimension to the fragment under its leader', () => {
    const target = arc('a', 0, Math.PI, true);
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_radial',
          mode: 'radius',
          targetEntityId: 'a',
          leaderAngle: Math.PI / 4,
          leaderLength: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['a'], 2, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_radial')
      throw new Error('unexpected dimension type');
    expect(dimension.targetEntityId).not.toBe('a');
    const target2 = outcome.document.entities.find(
      (entity) => entity.id === dimension.targetEntityId,
    );
    expect(target2?.type).toBe('arc');
  });

  it('remaps rectangle corner anchors to fragment endpoints or vertices', () => {
    // N=4 on a square: every side survives as one line fragment.
    const square = rectangle('r', { x: 0, y: 0 }, 10, 10);
    const doc = document([square], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_linear',
          orientation: 'horizontal',
          anchor1: {
            entityId: 'r',
            anchorType: 'corner',
            cornerIndex: 0,
            fallbackPoint: { x: 0, y: 0 },
          },
          anchor2: {
            entityId: 'r',
            anchorType: 'corner',
            cornerIndex: 2,
            fallbackPoint: { x: 10, y: 10 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['r'], 4, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_linear')
      throw new Error('unexpected dimension type');
    const entityIds = new Set(
      outcome.document.entities.map((entity) => entity.id),
    );
    expect(entityIds.has(dimension.anchor1.entityId)).toBe(true);
    expect(entityIds.has(dimension.anchor2.entityId)).toBe(true);
    expect(dimension.anchor1.entityId).not.toBe('r');
    expect(resolveAnchor(dimension.anchor1, outcome.document.entities)).toEqual(
      { x: 0, y: 0 },
    );
    expect(resolveAnchor(dimension.anchor2, outcome.document.entities)).toEqual(
      { x: 10, y: 10 },
    );

    // N=2 on a 10x5 rectangle: corners live on as polyline vertices.
    const wide = rectangle('r', { x: 0, y: 0 }, 10, 5);
    const wideDoc = document([wide], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_aligned',
          anchor1: {
            entityId: 'r',
            anchorType: 'corner',
            cornerIndex: 1,
            fallbackPoint: { x: 10, y: 0 },
          },
          anchor2: {
            entityId: 'r',
            anchorType: 'corner',
            cornerIndex: 3,
            fallbackPoint: { x: 0, y: 5 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const wideOutcome = applyDivide(wideDoc, ['r'], 2, ids());
    expect(wideOutcome.ok).toBe(true);
    if (!wideOutcome.ok) return;
    const wideDimension = wideOutcome.document.dimensions[0]!;
    if (wideDimension.type !== 'dimension_aligned')
      throw new Error('unexpected dimension type');
    expect(
      resolveAnchor(wideDimension.anchor1, wideOutcome.document.entities),
    ).toEqual({ x: 10, y: 0 });
    expect(
      resolveAnchor(wideDimension.anchor2, wideOutcome.document.entities),
    ).toEqual({ x: 0, y: 5 });
    const wideIds = new Set(
      wideOutcome.document.entities.map((entity) => entity.id),
    );
    expect(wideIds.has(wideDimension.anchor1.entityId)).toBe(true);
    expect(wideIds.has(wideDimension.anchor2.entityId)).toBe(true);
  });

  it('remaps a rectangle side midpoint anchor when the side survives as a line', () => {
    const target = rectangle('r', { x: 0, y: 0 }, 10, 10);
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_aligned',
          anchor1: {
            entityId: 'r',
            anchorType: 'midpoint',
            segmentIndex: 0,
            fallbackPoint: { x: 5, y: 0 },
          },
          anchor2: {
            entityId: 'r',
            anchorType: 'corner',
            cornerIndex: 0,
            fallbackPoint: { x: 0, y: 0 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['r'], 4, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_aligned')
      throw new Error('unexpected dimension type');
    // The side midpoint is the midpoint of the surviving line fragment.
    expect(dimension.anchor1.entityId).not.toBe('r');
    expect(dimension.anchor1.entityId).not.toBe('');
    expect(resolveAnchor(dimension.anchor1, outcome.document.entities)).toEqual(
      { x: 5, y: 0 },
    );
  });

  it('remaps radial dimensions of a circle to the arc under the leader', () => {
    const target = circle('ci', { x: 0, y: 0 }, 10);
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_radial',
          mode: 'radius',
          targetEntityId: 'ci',
          leaderAngle: Math.PI / 4,
          leaderLength: 5,
        },
        {
          id: 'd2',
          layerId: 'layer-0',
          type: 'dimension_radial',
          mode: 'radius',
          targetEntityId: 'ci',
          leaderAngle: (3 * Math.PI) / 2,
          leaderLength: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['ci'], 2, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const [first, second] = outcome.document.dimensions;
    if (
      first?.type !== 'dimension_radial' ||
      second?.type !== 'dimension_radial'
    )
      throw new Error('unexpected dimension type');
    expect(first.targetEntityId).not.toBe('ci');
    expect(second.targetEntityId).not.toBe('ci');
    expect(first.targetEntityId).not.toBe(second.targetEntityId);
    const firstArc = outcome.document.entities.find(
      (entity) => entity.id === first.targetEntityId,
    );
    const secondArc = outcome.document.entities.find(
      (entity) => entity.id === second.targetEntityId,
    );
    if (firstArc?.type !== 'arc' || secondArc?.type !== 'arc')
      throw new Error('expected arc fragments');
    expect(
      arcContainsAngle(
        firstArc.startAngle,
        firstArc.endAngle,
        Math.PI / 4,
        firstArc.counterClockwise,
      ),
    ).toBe(true);
    expect(
      arcContainsAngle(
        secondArc.startAngle,
        secondArc.endAngle,
        (3 * Math.PI) / 2,
        secondArc.counterClockwise,
      ),
    ).toBe(true);
  });

  it('remaps circle center and quadrant anchors to the arc fragments', () => {
    const target = circle('ci', { x: 3, y: 4 }, 10);
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_linear',
          orientation: 'horizontal',
          anchor1: {
            entityId: 'ci',
            anchorType: 'center',
            fallbackPoint: { x: 3, y: 4 },
          },
          anchor2: {
            entityId: 'ci',
            anchorType: 'quadrant',
            quadrantIndex: 0,
            fallbackPoint: { x: 13, y: 4 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['ci'], 4, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_linear')
      throw new Error('unexpected dimension type');
    const entityIds = new Set(
      outcome.document.entities.map((entity) => entity.id),
    );
    expect(entityIds.has(dimension.anchor1.entityId)).toBe(true);
    expect(entityIds.has(dimension.anchor2.entityId)).toBe(true);
    expect(resolveAnchor(dimension.anchor1, outcome.document.entities)).toEqual(
      { x: 3, y: 4 },
    );
    expect(resolveAnchor(dimension.anchor2, outcome.document.entities)).toEqual(
      { x: 13, y: 4 },
    );
  });

  it('remaps closed polyline vertex anchors to the fragment vertices', () => {
    const target = closedPolyline('c', [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
    ]);
    const doc = document([target], {
      dimensions: [
        {
          id: 'd1',
          layerId: 'layer-0',
          type: 'dimension_aligned',
          anchor1: {
            entityId: 'c',
            anchorType: 'vertex',
            vertexIndex: 1,
            fallbackPoint: { x: 4, y: 0 },
          },
          anchor2: {
            entityId: 'c',
            anchorType: 'vertex',
            vertexIndex: 2,
            fallbackPoint: { x: 4, y: 3 },
          },
          offsetDistance: 5,
        },
      ],
    });
    const outcome = applyDivide(doc, ['c'], 3, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const dimension = outcome.document.dimensions[0]!;
    if (dimension.type !== 'dimension_aligned')
      throw new Error('unexpected dimension type');
    const entityIds = new Set(
      outcome.document.entities.map((entity) => entity.id),
    );
    expect(entityIds.has(dimension.anchor1.entityId)).toBe(true);
    expect(entityIds.has(dimension.anchor2.entityId)).toBe(true);
    expect(dimension.anchor1.entityId).not.toBe('c');
    expect(resolveAnchor(dimension.anchor1, outcome.document.entities)).toEqual(
      { x: 4, y: 0 },
    );
    expect(resolveAnchor(dimension.anchor2, outcome.document.entities)).toEqual(
      { x: 4, y: 3 },
    );
  });

  it('keeps hatches whose boundaries are untouched', () => {
    const circle: GeometryEntityData = {
      id: 'ci',
      layerId: 'layer-0',
      type: 'circle',
      center: { x: 50, y: 50 },
      radius: 10,
    };
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([circle, target], {
      hatches: [
        {
          id: 'h1',
          layerId: 'layer-0',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          boundaries: ['ci'],
        },
      ],
    });
    const outcome = applyDivide(doc, ['l'], 3, ids());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.document.hatches).toHaveLength(1);
    expect(outcome.document.hatches![0]!.boundaries).toEqual(['ci']);
    expect(outcome.document.entities).toHaveLength(4);
  });

  it('leaves the document untouched on rejection', () => {
    const ellipse: GeometryEntityData = {
      id: 'e',
      layerId: 'layer-0',
      type: 'ellipse',
      center: { x: 0, y: 0 },
      radiusX: 5,
      radiusY: 3,
    };
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([ellipse, target]);
    const before = JSON.stringify(doc);
    // Mixed selection: one unsupported member rejects the whole command.
    const outcome = applyDivide(doc, ['e', 'l'], 2, ids());
    expect(outcome).toEqual({ ok: false, reason: 'unsupported' });
    expect(JSON.stringify(doc)).toBe(before);

    const invalid = applyDivide(doc, ['l'], 1, ids());
    expect(invalid).toEqual({ ok: false, reason: 'invalidCount' });
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('rejects infinite construction lines without touching the document', () => {
    const infinite = line(
      'i',
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      {
        infiniteConstruction: true,
      },
    );
    const plain = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([infinite, plain]);
    const before = JSON.stringify(doc);
    // Mixed selection: the marked line rejects the whole command.
    const outcome = applyDivide(doc, ['i', 'l'], 2, ids());
    expect(outcome).toEqual({ ok: false, reason: 'unsupported' });
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('rejects dividing a hatch boundary atomically and keeps other hatches', () => {
    const boundaryCircle = circle('ci', { x: 50, y: 50 }, 10);
    const boundaryRectangle = rectangle('r', { x: 80, y: 80 }, 10, 5);
    const target = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const doc = document([boundaryCircle, boundaryRectangle, target], {
      hatches: [
        {
          id: 'h1',
          layerId: 'layer-0',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          boundaries: ['ci'],
        },
        {
          id: 'h2',
          layerId: 'layer-0',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          boundaries: ['r'],
        },
      ],
    });
    const before = JSON.stringify(doc);
    // A selected hatch boundary rejects the whole operation.
    const outcome = applyDivide(doc, ['ci', 'l'], 2, ids());
    expect(outcome).toEqual({ ok: false, reason: 'hatchBoundary' });
    expect(JSON.stringify(doc)).toBe(before);

    const rectangleOutcome = applyDivide(doc, ['r'], 2, ids());
    expect(rectangleOutcome).toEqual({ ok: false, reason: 'hatchBoundary' });
    expect(JSON.stringify(doc)).toBe(before);

    // Dividing an unrelated entity keeps every hatch untouched.
    const ok = applyDivide(doc, ['l'], 3, ids());
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.document.hatches).toEqual(doc.hatches);
    expect(ok.document.entities).toHaveLength(5);
  });

  it('reports hatchBoundary before the cap for over-cap counts', () => {
    const boundary = line('b', { x: 0, y: 0 }, { x: 10, y: 0 });
    const target = line('l', { x: 0, y: 5 }, { x: 10, y: 5 });
    const doc = document([boundary, target], {
      hatches: [
        {
          id: 'h1',
          layerId: 'layer-0',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          boundaries: ['b'],
        },
      ],
    });
    // 2 entities x 6000 parts = 12000 fragments: over the cap, but the hatch
    // boundary reason is more specific and wins.
    expect(applyDivide(doc, ['b', 'l'], 6000, ids())).toEqual({
      ok: false,
      reason: 'hatchBoundary',
    });
  });
});
