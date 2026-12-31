import { describe, expect, it } from 'vitest';
import type {
  PolylineEntityData,
  RectangleEntityData,
} from '../storage/DocumentSchema';
import { makeIdFactory, makeLineFactory } from '../testHelpers';
import {
  chamferLinePair,
  defaultChamferDistance,
  planChamfer,
  polylineSegmentIndexAt,
  rectangleEdgeIndexAt,
} from './chamfer';

const ids = () => makeIdFactory('chamfer');
const line = makeLineFactory('layer-0');

describe('defaultChamferDistance', () => {
  it('converts the Graphite default of 0.25 inch into document units', () => {
    expect(defaultChamferDistance('inch')).toBeCloseTo(0.25);
    expect(defaultChamferDistance('mm')).toBeCloseTo(6.35);
    expect(defaultChamferDistance('cm')).toBeCloseTo(0.635);
    expect(defaultChamferDistance('m')).toBeCloseTo(0.00635);
  });
});

describe('chamferLinePair', () => {
  it('cuts a right-angle corner at the given distance', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const result = chamferLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first).toEqual({
      ...first,
      end: { x: 8, y: 0 },
    });
    expect(result.second).toEqual({
      ...second,
      start: { x: 10, y: 2 },
    });
    expect(result.chamfer).toEqual({
      id: 'chamfer-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 8, y: 0 },
      end: { x: 10, y: 2 },
      cornerConnector: true,
    });
  });

  it('extends lines whose intersection lies outside the segments', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 4, y: 0 });
    const second = line('b', { x: 10, y: 2 }, { x: 10, y: 8 });
    // Supporting lines cross at (10, 0), beyond both segments.
    const result = chamferLinePair(
      first,
      { x: 2, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first.end).toEqual({ x: 8, y: 0 });
    expect(result.second.start).toEqual({ x: 10, y: 2 });
    expect(result.chamfer.start).toEqual({ x: 8, y: 0 });
    expect(result.chamfer.end).toEqual({ x: 10, y: 2 });
  });

  it('lets the picked positions choose the corner side', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: -10 }, { x: 10, y: 10 });
    // Picking below the corner on the vertical line chamfers the lower corner.
    const result = chamferLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: -5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first.end).toEqual({ x: 8, y: 0 });
    expect(result.second.end).toEqual({ x: 10, y: -2 });
    expect(result.second.start).toEqual({ x: 10, y: -10 });
  });

  it('preserves ids, layers and style overrides of the existing lines', () => {
    const first = line(
      'a',
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      {
        layerId: 'layer-7',
        color: '#ff0000',
        lineWidth: 3,
        groupId: 'group-1',
      },
    );
    const second = line(
      'b',
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { layerId: 'layer-8', lineStyle: 'dashed' },
    );
    const result = chamferLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first).toMatchObject({
      id: 'a',
      layerId: 'layer-7',
      color: '#ff0000',
      lineWidth: 3,
      groupId: 'group-1',
    });
    expect(result.second).toMatchObject({
      id: 'b',
      layerId: 'layer-8',
      lineStyle: 'dashed',
    });
    expect(result.chamfer.layerId).toBe('layer-0');
  });

  it('accepts picks exactly on the corner (endpoint snap)', () => {
    const first = line('a', { x: -100, y: 0 }, { x: 0, y: 0 });
    const second = line('b', { x: 0, y: 0 }, { x: 0, y: 100 });
    // Endpoint snap lands both picks exactly on the shared corner (0, 0).
    const result = chamferLinePair(
      first,
      { x: 0, y: 0 },
      second,
      { x: 0, y: 0 },
      10,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first).toEqual({ ...first, end: { x: -10, y: 0 } });
    expect(result.second).toEqual({ ...second, start: { x: 0, y: 10 } });
    expect(result.chamfer.start).toEqual({ x: -10, y: 0 });
    expect(result.chamfer.end).toEqual({ x: 0, y: 10 });
  });

  it('rejects parallel and coincident lines', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const parallel = line('b', { x: 0, y: 5 }, { x: 10, y: 5 });
    const coincident = line('c', { x: 2, y: 0 }, { x: 8, y: 0 });
    expect(
      chamferLinePair(
        first,
        { x: 5, y: 0 },
        parallel,
        { x: 5, y: 5 },
        2,
        'l',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'parallel' });
    expect(
      chamferLinePair(
        first,
        { x: 5, y: 0 },
        coincident,
        { x: 5, y: 0 },
        2,
        'l',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'parallel' });
  });

  it('rejects invalid distances without touching the inputs', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    for (const distance of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        chamferLinePair(
          first,
          { x: 5, y: 0 },
          second,
          { x: 10, y: 5 },
          distance,
          'l',
          ids(),
        ),
      ).toEqual({ ok: false, reason: 'invalidDistance' });
    }
    expect(first).toEqual(line('a', { x: 0, y: 0 }, { x: 10, y: 0 }));
    expect(second).toEqual(line('b', { x: 10, y: 0 }, { x: 10, y: 10 }));
  });

  it('rejects distances reaching past the far endpoint instead of flipping the line', () => {
    // Audit repro: with distance 25 the chamfer point (-5,0) lies beyond
    // A's far endpoint (0,0), which used to flip A to (0,0)-(-5,0).
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 20, y: -10 }, { x: 20, y: 10 });
    expect(
      chamferLinePair(
        first,
        { x: 5, y: 0 },
        second,
        { x: 20, y: 5 },
        25,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'tooLarge' });
    // Exactly reaching the far endpoint would leave a zero-length line.
    expect(
      chamferLinePair(
        first,
        { x: 5, y: 0 },
        second,
        { x: 20, y: 5 },
        20,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'tooLarge' });
  });

  it('accepts a large distance that stays before the far endpoint', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 20, y: -100 }, { x: 20, y: 100 });
    const result = chamferLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 20, y: 5 },
      15,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Corner (20,0): A keeps the ray portion from 15 to its far endpoint.
    expect(result.first).toEqual({ ...first, end: { x: 5, y: 0 } });
    expect(result.second).toEqual({ ...second, start: { x: 20, y: 15 } });
    expect(result.chamfer.start).toEqual({ x: 5, y: 0 });
    expect(result.chamfer.end).toEqual({ x: 20, y: 15 });
  });
});

describe('rectangleEdgeIndexAt', () => {
  const rectangle: RectangleEntityData = {
    id: 'rect',
    type: 'rectangle',
    layerId: 'layer',
    origin: { x: 0, y: 0 },
    width: 100,
    height: 50,
  };

  it('finds the nearest edge within tolerance', () => {
    expect(rectangleEdgeIndexAt(rectangle, { x: 50, y: 0 }, 1)).toBe(0);
    expect(rectangleEdgeIndexAt(rectangle, { x: 100, y: 25 }, 1)).toBe(1);
    expect(rectangleEdgeIndexAt(rectangle, { x: 50, y: 50 }, 1)).toBe(2);
    expect(rectangleEdgeIndexAt(rectangle, { x: 0, y: 25 }, 1)).toBe(3);
    expect(rectangleEdgeIndexAt(rectangle, { x: 50, y: 25 }, 1)).toBeNull();
    expect(rectangleEdgeIndexAt(rectangle, { x: 50, y: 0.7 }, 0.5)).toBeNull();
  });
});

describe('planChamfer', () => {
  const rectangle = (): RectangleEntityData => ({
    id: 'rect',
    type: 'rectangle',
    layerId: 'layer-7',
    origin: { x: 0, y: 0 },
    width: 100,
    height: 50,
    color: '#ff0000',
    lineWidth: 2,
    groupId: 'g1',
  });

  it('keeps the line-line path in place', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const result = planChamfer(
      { kind: 'line', line: first },
      { x: 5, y: 0 },
      { kind: 'line', line: second },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'lines') return;
    expect(result.updated).toEqual([
      { ...first, end: { x: 8, y: 0 } },
      { ...second, start: { x: 10, y: 2 } },
    ]);
    expect(result.dissolved).toEqual([]);
    expect(result.chamfer).toMatchObject({
      start: { x: 8, y: 0 },
      end: { x: 10, y: 2 },
    });
  });

  it('dissolves a rectangle into four lines and chamfers the picked corner', () => {
    const rect = rectangle();
    const result = planChamfer(
      { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 0 },
      { x: 50, y: 0 },
      { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 1 },
      { x: 100, y: 25 },
      10,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'lines') return;
    expect(result.updated).toEqual([]);
    expect(result.dissolved).toHaveLength(1);
    const { rectangle: dissolved, edges } = result.dissolved[0]!;
    expect(dissolved.id).toBe('rect');
    expect(edges).toHaveLength(4);
    expect(edges[0]).toMatchObject({
      start: { x: 0, y: 0 },
      end: { x: 90, y: 0 },
      layerId: 'layer-7',
      color: '#ff0000',
      lineWidth: 2,
      groupId: 'g1',
    });
    expect(edges[1]).toMatchObject({
      start: { x: 100, y: 10 },
      end: { x: 100, y: 50 },
    });
    expect(edges[2]).toMatchObject({
      start: { x: 100, y: 50 },
      end: { x: 0, y: 50 },
    });
    expect(edges[3]).toMatchObject({
      start: { x: 0, y: 50 },
      end: { x: 0, y: 0 },
    });
    expect(result.chamfer).toMatchObject({
      layerId: 'layer-0',
      start: { x: 90, y: 0 },
      end: { x: 100, y: 10 },
    });
    const allIds = [...edges.map((edge) => edge.id), result.chamfer.id];
    expect(new Set(allIds).size).toBe(5);
    expect(allIds).not.toContain('rect');
  });

  it('chambers between a rectangle side and a separate line', () => {
    const rect = rectangle();
    const external = line('ext', { x: 100, y: 0 }, { x: 200, y: 0 });
    const result = planChamfer(
      { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 1 },
      { x: 100, y: 25 },
      { kind: 'line', line: external },
      { x: 150, y: 0 },
      10,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'lines') return;
    expect(result.updated).toEqual([{ ...external, start: { x: 110, y: 0 } }]);
    expect(result.dissolved).toHaveLength(1);
    expect(result.dissolved[0]!.edges[1]).toMatchObject({
      start: { x: 100, y: 10 },
      end: { x: 100, y: 50 },
    });
    expect(result.chamfer).toMatchObject({
      start: { x: 100, y: 10 },
      end: { x: 110, y: 0 },
    });
  });

  it('rejects opposite rectangle edges as parallel', () => {
    const rect = rectangle();
    expect(
      planChamfer(
        { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 0 },
        { x: 50, y: 0 },
        { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 2 },
        { x: 50, y: 50 },
        10,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'parallel' });
  });

  it('rejects invalid distances', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    expect(
      planChamfer(
        { kind: 'line', line: first },
        { x: 5, y: 0 },
        { kind: 'line', line: second },
        { x: 10, y: 5 },
        0,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'invalidDistance' });
  });

  it('rejects smart-wall polylines at the core level', () => {
    const wall: PolylineEntityData = {
      id: 'w',
      type: 'polyline',
      layerId: 'layer-0',
      closed: true,
      wallThickness: 2,
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
    };
    expect(
      planChamfer(
        { kind: 'polylineSegment', polyline: wall, segmentIndex: 0 },
        { x: 5, y: 0 },
        { kind: 'polylineSegment', polyline: wall, segmentIndex: 1 },
        { x: 10, y: 5 },
        2,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'smartWall' });
  });
});

describe('polylineSegmentIndexAt', () => {
  const polyline: PolylineEntityData = {
    id: 'poly',
    type: 'polyline',
    layerId: 'layer',
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ],
    closed: false,
  };

  it('finds the nearest segment within tolerance', () => {
    expect(polylineSegmentIndexAt(polyline, { x: 5, y: 0 }, 1)).toBe(0);
    expect(polylineSegmentIndexAt(polyline, { x: 10, y: 5 }, 1)).toBe(1);
    expect(polylineSegmentIndexAt(polyline, { x: 5, y: 5 }, 1)).toBeNull();
  });
});

describe('planChamfer polyline vertex', () => {
  const openPolyline = (): PolylineEntityData => ({
    id: 'poly',
    type: 'polyline',
    layerId: 'layer-4',
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ],
    closed: false,
  });

  const segmentTarget = (polyline: PolylineEntityData, segmentIndex: number) =>
    ({ kind: 'polylineSegment', polyline, segmentIndex }) as const;

  it('replaces the shared vertex by the two chamfer points inside the chain', () => {
    const polyline = openPolyline();
    const result = planChamfer(
      segmentTarget(polyline, 0),
      { x: 5, y: 0 },
      segmentTarget(polyline, 1),
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result).toMatchObject({ ok: true, kind: 'polyline' });
    if (!result.ok || result.kind !== 'polyline') return;
    expect(result.original.id).toBe('poly');
    expect(result.updated).toEqual({
      ...polyline,
      vertices: [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 10, y: 2 },
        { x: 10, y: 10 },
        { x: 20, y: 10 },
      ],
    });
  });

  it('chambers the wrap corner of a closed polyline', () => {
    const polyline: PolylineEntityData = {
      id: 'square',
      type: 'polyline',
      layerId: 'layer',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      closed: true,
    };
    const result = planChamfer(
      segmentTarget(polyline, 3),
      { x: 0, y: 5 },
      segmentTarget(polyline, 0),
      { x: 5, y: 0 },
      2,
      'layer-0',
      ids(),
    );
    expect(result).toMatchObject({ ok: true, kind: 'polyline' });
    if (!result.ok || result.kind !== 'polyline') return;
    expect(result.updated).toEqual({
      ...polyline,
      vertices: [
        { x: 0, y: 2 },
        { x: 2, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      closed: true,
    });
  });

  it('rejects non-adjacent segments, different polylines and mixed targets', () => {
    const polyline = openPolyline();
    const other = { ...openPolyline(), id: 'other' };
    const external = line('ext', { x: 0, y: 0 }, { x: 10, y: 0 });
    const pick = { x: 5, y: 0 };
    expect(
      planChamfer(
        segmentTarget(polyline, 0),
        pick,
        segmentTarget(polyline, 2),
        pick,
        2,
        'l',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'unsupported' });
    expect(
      planChamfer(
        segmentTarget(polyline, 0),
        pick,
        segmentTarget(other, 1),
        pick,
        2,
        'l',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'unsupported' });
    expect(
      planChamfer(
        segmentTarget(polyline, 0),
        pick,
        { kind: 'line', line: external },
        pick,
        2,
        'l',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('rejects distances reaching past a neighbouring vertex', () => {
    const polyline = openPolyline();
    const pick = { x: 5, y: 0 };
    expect(
      planChamfer(
        segmentTarget(polyline, 0),
        pick,
        segmentTarget(polyline, 1),
        pick,
        10,
        'l',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'tooLarge' });
  });
});

describe('chamferLinePair cornerEnds', () => {
  it('reports the previous corner-side endpoints', () => {
    // Post-chamfer state: both lines end at the old chamfer points.
    const first = line('a', { x: -100, y: 0 }, { x: -6, y: 0 });
    const second = line('b', { x: 0, y: 6 }, { x: 0, y: 100 });
    const result = chamferLinePair(
      first,
      { x: -50, y: 0 },
      second,
      { x: 0, y: 50 },
      4,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cornerEnds[0]).toEqual({ x: -6, y: 0 });
    expect(result.cornerEnds[1]).toEqual({ x: 0, y: 6 });
    // New chamfer points at distance 4 from the supporting intersection.
    expect(result.first.end).toEqual({ x: -4, y: 0 });
    expect(result.second.start).toEqual({ x: 0, y: 4 });
  });
});

describe('chamfer noTrim (Graphite Ctrl/Option = No trim)', () => {
  it('keeps both lines at full length and only creates the chamfer line', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const result = chamferLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first).toEqual(first);
    expect(result.second).toEqual(second);
    expect(result.chamfer).toEqual({
      id: 'chamfer-1',
      layerId: 'layer-0',
      type: 'line',
      start: { x: 8, y: 0 },
      end: { x: 10, y: 2 },
      cornerConnector: true,
    });
    // cornerEnds are the chamfer points so a previous connector bridging
    // them is still replaced on a re-treatment.
    expect(result.cornerEnds).toEqual([
      { x: 8, y: 0 },
      { x: 10, y: 2 },
    ]);
  });

  it('passes noTrim through planChamfer and rejects polyline vertices', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const lines = planChamfer(
      { kind: 'line', line: first },
      { x: 5, y: 0 },
      { kind: 'line', line: second },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
      true,
    );
    expect(lines.ok).toBe(true);
    if (!lines.ok || lines.kind !== 'lines') return;
    expect(lines.updated).toEqual([first, second]);

    const polyline: PolylineEntityData = {
      id: 'p',
      layerId: 'layer-0',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    };
    const vertex = planChamfer(
      { kind: 'polylineSegment', polyline, segmentIndex: 0 },
      { x: 5, y: 0 },
      { kind: 'polylineSegment', polyline, segmentIndex: 1 },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
      true,
    );
    expect(vertex).toEqual({ ok: false, reason: 'unsupported' });
  });
});
