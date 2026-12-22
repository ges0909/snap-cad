import { describe, expect, it } from 'vitest';
import {
  closestPointsBetweenSegments,
  linePointAnchor,
  planAngularBetweenLines,
  planDistanceBetweenLines,
  planForDimensionOption,
  planForSecondLine,
  planLineLength,
  planPolylineSegmentLength,
  polylineSegmentAt,
  rectangleSidePlan,
} from './dimensionAuto';
import { buildActiveDimension } from './DimensionGeometry';
import type {
  ArcEntityData,
  LayerData,
  LineEntityData,
  PolylineEntityData,
  RectangleEntityData,
} from '../storage/DocumentSchema';

const line = (
  id: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
): LineEntityData => ({ id, type: 'line', layerId: 'layer', start, end });

const layer: LayerData = {
  id: 'layer',
  name: 'Layer',
  color: '#000000',
  lineWidth: 1,
  lineStyle: 'solid',
  visible: true,
  locked: false,
};

describe('planLineLength', () => {
  it('creates an aligned dimension between the endpoints', () => {
    const subject = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    const plan = planLineLength(subject);
    expect(plan.tool).toBe('dimensionAligned');
    expect(plan.points).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(plan.anchors[0]).toMatchObject({
      entityId: 'l',
      anchorType: 'endpoint_start',
    });
    expect(plan.anchors[1]).toMatchObject({
      entityId: 'l',
      anchorType: 'endpoint_end',
    });

    const dimension = buildActiveDimension({
      activeTool: plan.tool,
      dimensionPoints: plan.points,
      dimensionAnchors: plan.anchors,
      layers: [layer],
      activeLayerId: 'layer',
      entities: [subject],
      place: { x: 5, y: 8 },
      id: 'd1',
    });
    expect(dimension?.type).toBe('dimension_aligned');
  });
});

describe('planDistanceBetweenLines', () => {
  it('infers a linear dimension for horizontal parallel lines', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 0, y: 5 }, { x: 10, y: 5 });
    const plan = planDistanceBetweenLines(first, second);
    if (!plan) throw new Error('expected distance plan');
    expect(plan.tool).toBe('dimensionLinear');
    expect(plan.points[0].x).toBe(plan.points[1].x);
    expect(Math.abs(plan.points[0].y - plan.points[1].y)).toBe(5);
    expect(plan.anchors[0]).toMatchObject({
      entityId: 'a',
      anchorType: 'endpoint_start',
    });
    expect(plan.anchors[1]).toMatchObject({
      entityId: 'b',
      anchorType: 'endpoint_start',
    });

    const dimension = buildActiveDimension({
      activeTool: plan.tool,
      dimensionPoints: plan.points,
      dimensionAnchors: plan.anchors,
      layers: [layer],
      activeLayerId: 'layer',
      entities: [first, second],
      place: { x: 5, y: 10 },
      id: 'd1',
    });
    expect(dimension?.type).toBe('dimension_linear');
    if (dimension?.type === 'dimension_linear')
      expect(dimension.orientation).toBe('vertical');
  });

  it('infers a linear dimension for vertical parallel lines', () => {
    const plan = planDistanceBetweenLines(
      line('a', { x: 0, y: 0 }, { x: 0, y: 10 }),
      line('b', { x: 3, y: 0 }, { x: 3, y: 10 }),
    );
    if (!plan) throw new Error('expected distance plan');
    expect(plan.tool).toBe('dimensionLinear');
    expect(plan.points[0].y).toBe(plan.points[1].y);
    expect(Math.abs(plan.points[0].x - plan.points[1].x)).toBe(3);
  });

  it('infers an aligned dimension for diagonal parallel lines', () => {
    const plan = planDistanceBetweenLines(
      line('a', { x: 0, y: 0 }, { x: 10, y: 10 }),
      line('b', { x: 0, y: 2 }, { x: 8, y: 10 }),
    );
    if (!plan) throw new Error('expected distance plan');
    expect(plan.tool).toBe('dimensionAligned');
    const [a, b] = plan.points;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(Math.SQRT2, 6);
  });

  it('returns null for crossing lines', () => {
    expect(
      planDistanceBetweenLines(
        line('a', { x: 0, y: 0 }, { x: 10, y: 10 }),
        line('b', { x: 0, y: 10 }, { x: 10, y: 0 }),
      ),
    ).toBeNull();
  });

  it('measures the closest distance for non-parallel lines on request', () => {
    const plan = planDistanceBetweenLines(
      line('a', { x: 0, y: 0 }, { x: 1, y: 0 }),
      line('b', { x: 5, y: 5 }, { x: 6, y: 6 }),
    );
    if (!plan) throw new Error('expected distance plan');
    expect(plan.tool).toBe('dimensionAligned');
    const [a, b] = plan.points;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0);
  });
});

describe('planAngularBetweenLines', () => {
  it('creates an angular plan for intersecting lines', () => {
    expect(
      planAngularBetweenLines(
        line('a', { x: 0, y: 0 }, { x: 10, y: 0 }),
        line('b', { x: 5, y: -5 }, { x: 5, y: 5 }),
      ),
    ).toEqual({ tool: 'dimensionAngular', lineIds: ['a', 'b'] });
  });

  it('also works when the segments do not touch (infinite lines)', () => {
    expect(
      planAngularBetweenLines(
        line('a', { x: 0, y: 0 }, { x: 1, y: 0 }),
        line('b', { x: 5, y: 5 }, { x: 6, y: 6 }),
      )?.tool,
    ).toBe('dimensionAngular');
  });

  it('returns null for parallel lines', () => {
    expect(
      planAngularBetweenLines(
        line('a', { x: 0, y: 0 }, { x: 10, y: 0 }),
        line('b', { x: 0, y: 5 }, { x: 10, y: 5 }),
      ),
    ).toBeNull();
  });
});

describe('closestPointsBetweenSegments', () => {
  it('finds the endpoint distance of disjoint segments', () => {
    const closest = closestPointsBetweenSegments(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 3, y: 1 },
      { x: 4, y: 1 },
    );
    expect(closest.distance).toBeCloseTo(Math.sqrt(5), 6);
    expect(closest.a).toEqual({ x: 1, y: 0 });
    expect(closest.b).toEqual({ x: 3, y: 1 });
  });

  it('returns zero distance for crossing segments', () => {
    const closest = closestPointsBetweenSegments(
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
      { x: 10, y: 0 },
    );
    expect(closest.distance).toBe(0);
    expect(closest.a).toEqual({ x: 5, y: 5 });
    expect(closest.b).toEqual({ x: 5, y: 5 });
  });

  it('finds the perpendicular distance of overlapping parallel segments', () => {
    const closest = closestPointsBetweenSegments(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 2, y: 1 },
      { x: 8, y: 1 },
    );
    expect(closest.distance).toBeCloseTo(1, 6);
  });
});

describe('linePointAnchor', () => {
  const subject = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });

  it('creates associative anchors on endpoints and midpoint', () => {
    expect(linePointAnchor(subject, { x: 0, y: 0 })).toMatchObject({
      entityId: 'l',
      anchorType: 'endpoint_start',
    });
    expect(linePointAnchor(subject, { x: 10, y: 0 })).toMatchObject({
      entityId: 'l',
      anchorType: 'endpoint_end',
    });
    expect(linePointAnchor(subject, { x: 5, y: 0 })).toMatchObject({
      entityId: 'l',
      anchorType: 'midpoint',
    });
  });

  it('falls back for interior points', () => {
    expect(linePointAnchor(subject, { x: 2, y: 0 })).toEqual({
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 2, y: 0 },
    });
  });
});

describe('rectangleSidePlan', () => {
  const rectangle: RectangleEntityData = {
    id: 'r1',
    type: 'rectangle',
    layerId: 'layer',
    origin: { x: 0, y: 0 },
    width: 10,
    height: 4,
  };

  it('plans the width between corners 0 and 1', () => {
    const plan = rectangleSidePlan(rectangle, 'width');
    expect(plan.tool).toBe('dimensionAligned');
    expect(plan.points).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(plan.anchors[0]).toMatchObject({
      entityId: 'r1',
      anchorType: 'corner',
      cornerIndex: 0,
    });
    expect(plan.anchors[1]).toMatchObject({ cornerIndex: 1 });

    const dimension = buildActiveDimension({
      activeTool: plan.tool,
      dimensionPoints: plan.points,
      dimensionAnchors: plan.anchors,
      layers: [layer],
      activeLayerId: 'layer',
      entities: [rectangle],
      place: { x: 5, y: -3 },
      id: 'd1',
    });
    expect(dimension?.type).toBe('dimension_aligned');
  });

  it('plans the height between corners 1 and 2', () => {
    const plan = rectangleSidePlan(rectangle, 'height');
    expect(plan.points).toEqual([
      { x: 10, y: 0 },
      { x: 10, y: 4 },
    ]);
    expect(plan.anchors[0]).toMatchObject({ cornerIndex: 1 });
    expect(plan.anchors[1]).toMatchObject({ cornerIndex: 2 });
  });

  it('measures the edge nearer to the click', () => {
    const top = rectangleSidePlan(rectangle, 'width', { x: 5, y: 3.5 });
    expect(top.points).toEqual([
      { x: 0, y: 4 },
      { x: 10, y: 4 },
    ]);
    expect(top.anchors[0]).toMatchObject({ cornerIndex: 3 });
    expect(top.anchors[1]).toMatchObject({ cornerIndex: 2 });
    const bottom = rectangleSidePlan(rectangle, 'width', { x: 5, y: 0.5 });
    expect(bottom.anchors[0]).toMatchObject({ cornerIndex: 0 });
    const left = rectangleSidePlan(rectangle, 'height', { x: 1, y: 2 });
    expect(left.points).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 4 },
    ]);
    const right = rectangleSidePlan(rectangle, 'height', { x: 9, y: 2 });
    expect(right.anchors[0]).toMatchObject({ cornerIndex: 1 });
  });

  it('keeps side lengths under rotation', () => {
    const plan = rectangleSidePlan(
      { ...rectangle, rotation: Math.PI / 2 },
      'width',
    );
    const [a, b] = plan.points;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(10, 6);
  });
});

describe('polylineSegmentAt', () => {
  const open: PolylineEntityData = {
    id: 'p1',
    type: 'polyline',
    layerId: 'layer',
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ],
    closed: false,
  };

  it('finds the nearest segment of an open polyline', () => {
    expect(polylineSegmentAt(open, { x: 5, y: 0.2 })).toEqual({
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
      startIndex: 0,
      endIndex: 1,
    });
    expect(polylineSegmentAt(open, { x: 10.2, y: 5 })).toEqual({
      start: { x: 10, y: 0 },
      end: { x: 10, y: 10 },
      startIndex: 1,
      endIndex: 2,
    });
  });

  it('includes the closing segment of a closed polyline', () => {
    const closed: PolylineEntityData = { ...open, closed: true };
    expect(polylineSegmentAt(closed, { x: -0.2, y: 5 })).toEqual({
      start: { x: 10, y: 10 },
      end: { x: 0, y: 0 },
      startIndex: 2,
      endIndex: 0,
    });
  });
});

describe('planPolylineSegmentLength', () => {
  it('creates vertex-anchored aligned dimensions', () => {
    const polyline: PolylineEntityData = {
      id: 'p1',
      type: 'polyline',
      layerId: 'layer',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    };
    const segment = polylineSegmentAt(polyline, { x: 5, y: 0.2 })!;
    const plan = planPolylineSegmentLength(polyline, segment);
    expect(plan.tool).toBe('dimensionAligned');
    expect(plan.anchors[0]).toMatchObject({
      entityId: 'p1',
      anchorType: 'vertex',
      vertexIndex: 0,
    });
    expect(plan.anchors[1]).toMatchObject({ vertexIndex: 1 });

    const dimension = buildActiveDimension({
      activeTool: plan.tool,
      dimensionPoints: plan.points,
      dimensionAnchors: plan.anchors,
      layers: [layer],
      activeLayerId: 'layer',
      entities: [polyline],
      place: { x: 5, y: -4 },
      id: 'd1',
    });
    expect(dimension?.type).toBe('dimension_aligned');
  });
});

describe('planForDimensionOption', () => {
  const circle = {
    id: 'c1',
    type: 'circle' as const,
    layerId: 'layer',
    center: { x: 0, y: 0 },
    radius: 5,
  };
  const rectangle: RectangleEntityData = {
    id: 'r1',
    type: 'rectangle',
    layerId: 'layer',
    origin: { x: 0, y: 0 },
    width: 10,
    height: 4,
  };
  const polyline: PolylineEntityData = {
    id: 'p1',
    type: 'polyline',
    layerId: 'layer',
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ],
    closed: false,
  };

  it('plans radius and diameter for circles and arcs', () => {
    expect(planForDimensionOption(circle, 'radius', null)).toEqual({
      stage: 'place',
      tool: 'dimensionRadial',
      targetEntityId: 'c1',
      mode: 'radius',
    });
    expect(planForDimensionOption(circle, 'diameter', null)).toMatchObject({
      tool: 'dimensionRadial',
      mode: 'diameter',
    });
    const arc: ArcEntityData = {
      id: 'a1',
      type: 'arc',
      layerId: 'layer',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: 1,
    };
    expect(planForDimensionOption(arc, 'radius', null)).toMatchObject({
      targetEntityId: 'a1',
    });
  });

  it('plans line length, distance and angle', () => {
    const subject = line('l', { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(planForDimensionOption(subject, 'length', null)).toMatchObject({
      stage: 'place',
      tool: 'dimensionAligned',
    });
    expect(planForDimensionOption(subject, 'distance', null)).toEqual({
      stage: 'secondLine',
      intent: 'distance',
      lineId: 'l',
    });
    expect(planForDimensionOption(subject, 'angle', null)).toEqual({
      stage: 'secondLine',
      intent: 'angle',
      lineId: 'l',
    });
  });

  it('plans rectangle width and height', () => {
    expect(planForDimensionOption(rectangle, 'width', null)).toMatchObject({
      stage: 'place',
      tool: 'dimensionAligned',
    });
    expect(planForDimensionOption(rectangle, 'height', null)).toMatchObject({
      stage: 'place',
    });
  });

  it('plans polyline segment length from the click point', () => {
    expect(planForDimensionOption(polyline, 'segmentLength', null)).toBeNull();
    expect(
      planForDimensionOption(polyline, 'segmentLength', { x: 5, y: 0.2 }),
    ).toMatchObject({ stage: 'place', tool: 'dimensionAligned' });
  });

  it('rejects invalid object and option combinations', () => {
    expect(
      planForDimensionOption(
        line('l', { x: 0, y: 0 }, { x: 1, y: 0 }),
        'radius',
        null,
      ),
    ).toBeNull();
    expect(planForDimensionOption(circle, 'width', null)).toBeNull();
    expect(planForDimensionOption(rectangle, 'length', null)).toBeNull();
    expect(planForDimensionOption(circle, 'distance', null)).toBeNull();
  });
});

describe('planForSecondLine', () => {
  const horizontal = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
  const vertical = line('b', { x: 5, y: -5 }, { x: 5, y: 5 });
  const parallel = line('c', { x: 0, y: 5 }, { x: 10, y: 5 });

  it('plans angle for intersecting lines', () => {
    expect(planForSecondLine(horizontal, vertical, 'angle')).toEqual({
      stage: 'place',
      tool: 'dimensionAngular',
      lineIds: ['a', 'b'],
    });
  });

  it('reports parallel for angle intent', () => {
    expect(planForSecondLine(horizontal, parallel, 'angle')).toEqual({
      stage: 'error',
      reason: 'parallel',
    });
  });

  it('plans distance for parallel lines', () => {
    expect(planForSecondLine(horizontal, parallel, 'distance')).toMatchObject({
      stage: 'place',
      tool: 'dimensionLinear',
    });
  });

  it('reports crossing for distance intent', () => {
    const crosser = line('d', { x: 2, y: -5 }, { x: 8, y: 5 });
    expect(planForSecondLine(horizontal, crosser, 'distance')).toEqual({
      stage: 'error',
      reason: 'crossing',
    });
  });

  it('plans aligned distance for disjoint non-parallel lines', () => {
    const disjoint = line('e', { x: 5, y: 5 }, { x: 6, y: 6 });
    expect(planForSecondLine(horizontal, disjoint, 'distance')).toMatchObject({
      stage: 'place',
      tool: 'dimensionAligned',
    });
  });
});
