import { describe, expect, it } from 'vitest';
import type {
  ArcEntityData,
  CircleEntityData,
  EllipseEntityData,
  GeometryEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
  RectangleEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { expectPoint } from '../testHelpers';
import { getAnchors, snapPoints } from './query';
import type { SnapPointResult } from './types';

const line = (
  id: string,
  start: Point2D,
  end: Point2D,
  extra: Partial<LineEntityData> = {},
): LineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'line',
  start,
  end,
  ...extra,
});

const circle = (
  id: string,
  center: Point2D,
  radius: number,
): CircleEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'circle',
  center,
  radius,
});

const arc = (
  id: string,
  startAngle: number,
  endAngle: number,
  counterClockwise: boolean,
): ArcEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'arc',
  center: { x: 0, y: 0 },
  radius: 10,
  startAngle,
  endAngle,
  counterClockwise,
});

const rectangle = (
  id: string,
  origin: Point2D,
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

const ellipse = (
  id: string,
  center: Point2D,
  radiusX: number,
  radiusY: number,
  extra: Partial<EllipseEntityData> = {},
): EllipseEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'ellipse',
  center,
  radiusX,
  radiusY,
  ...extra,
});

const openPolyline = (id: string, vertices: Point2D[]): PolylineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'polyline',
  vertices,
  closed: false,
});

const document = (entities: GeometryEntityData[]): ScattoCadDocument => ({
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
});

const pointsNear = (
  doc: ScattoCadDocument,
  x: number,
  y: number,
  radius = 1,
): SnapPointResult[] => snapPoints(doc, { near: { x, y }, radius });

/** Trigonometry leaves float noise, so points compare with a tolerance. */
const hasPoint = (results: SnapPointResult[], x: number, y: number): boolean =>
  results.some(
    (r) => Math.abs(r.point.x - x) < 1e-9 && Math.abs(r.point.y - y) < 1e-9,
  );

describe('getAnchors', () => {
  it('returns only the center for a circle, no phantom fallback anchors', () => {
    const doc = document([circle('c', { x: 5, y: 5 }, 10)]);
    expect(getAnchors(doc, 'c')).toEqual([
      { anchorType: 'center', point: { x: 5, y: 5 } },
    ]);
  });

  it('returns line endpoints and midpoint, but no center', () => {
    const doc = document([line('l', { x: 0, y: 0 }, { x: 10, y: 0 })]);
    const anchors = getAnchors(doc, 'l');
    expect(anchors.map((a) => a.anchorType)).toEqual([
      'endpoint_start',
      'endpoint_end',
      'midpoint',
    ]);
    expectPoint(anchors[0]!.point, 0, 0);
    expectPoint(anchors[1]!.point, 10, 0);
    expectPoint(anchors[2]!.point, 5, 0);
  });

  it('returns real anchors for an arc', () => {
    const doc = document([arc('a', 0, Math.PI / 2, true)]);
    const anchors = getAnchors(doc, 'a');
    expect(anchors.map((a) => a.anchorType)).toEqual([
      'endpoint_start',
      'endpoint_end',
      'midpoint',
      'center',
    ]);
    expectPoint(anchors[0]!.point, 10, 0);
    expectPoint(anchors[1]!.point, 0, 10);
    expectPoint(anchors[2]!.point, 10 * Math.SQRT1_2, 10 * Math.SQRT1_2);
    expectPoint(anchors[3]!.point, 0, 0);
  });

  it('returns only the center for a rotated rectangle', () => {
    const doc = document([
      rectangle('r', { x: 1, y: 2 }, 4, 2, { rotation: Math.PI / 2 }),
    ]);
    const anchors = getAnchors(doc, 'r');
    expect(anchors.map((a) => a.anchorType)).toEqual(['center']);
    // Corners rotate to (1,2), (1,6), (-1,6), (-1,2); the center is the
    // midpoint of the first and third corner.
    expectPoint(anchors[0]!.point, 0, 4);
  });

  it('returns the center for an ellipse', () => {
    const doc = document([ellipse('e', { x: 3, y: 4 }, 5, 2)]);
    expect(getAnchors(doc, 'e')).toEqual([
      { anchorType: 'center', point: { x: 3, y: 4 } },
    ]);
  });

  it('returns polyline endpoints only', () => {
    const doc = document([
      openPolyline('p', [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ]),
    ]);
    const anchors = getAnchors(doc, 'p');
    expect(anchors.map((a) => a.anchorType)).toEqual([
      'endpoint_start',
      'endpoint_end',
    ]);
    expectPoint(anchors[0]!.point, 0, 0);
    expectPoint(anchors[1]!.point, 10, 10);
  });

  it('returns no anchors for an unknown entity id', () => {
    expect(getAnchors(document([]), 'nope')).toEqual([]);
  });
});

describe('snapPoints', () => {
  it('respects rectangle rotation', () => {
    const doc = document([
      rectangle('r', { x: 0, y: 0 }, 10, 10, { rotation: Math.PI / 2 }),
    ]);
    // Rotated corners: (0,0), (0,10), (-10,10), (-10,0).
    const top = pointsNear(doc, 0, 10);
    expect(hasPoint(top, 0, 10)).toBe(true);
    expect(top[0]!.anchorType).toBe('corner');
    expect(top[0]!.entityId).toBe('r');
    expect(hasPoint(pointsNear(doc, -10, 0), -10, 0)).toBe(true);
    // The unrotated corner positions must not snap.
    expect(pointsNear(doc, 10, 0)).toHaveLength(0);
    expect(pointsNear(doc, 10, 10)).toHaveLength(0);
  });

  it('returns only quadrants inside a partial arc sweep', () => {
    const doc = document([arc('a', 0, Math.PI / 2, true)]);
    const start = pointsNear(doc, 10, 0);
    expect(hasPoint(start, 10, 0)).toBe(true);
    expect(start[0]!.anchorType).toBe('quadrant');
    expect(hasPoint(pointsNear(doc, 0, 10), 0, 10)).toBe(true);
    // Angles pi and 3pi/2 lie outside the sweep.
    expect(pointsNear(doc, -10, 0)).toHaveLength(0);
    expect(pointsNear(doc, 0, -10)).toHaveLength(0);
    // The center still snaps.
    expect(hasPoint(pointsNear(doc, 0, 0), 0, 0)).toBe(true);
  });

  it('respects clockwise arc sweeps', () => {
    // Clockwise from angle 0 to 3pi/2 covers only the fourth quadrant.
    const doc = document([arc('a', 0, (3 * Math.PI) / 2, false)]);
    expect(hasPoint(pointsNear(doc, 10, 0), 10, 0)).toBe(true);
    expect(hasPoint(pointsNear(doc, 0, -10), 0, -10)).toBe(true);
    expect(pointsNear(doc, 0, 10)).toHaveLength(0);
    expect(pointsNear(doc, -10, 0)).toHaveLength(0);
  });

  it('keeps all four quadrants for a full circle', () => {
    const doc = document([circle('c', { x: 0, y: 0 }, 10)]);
    const results = pointsNear(doc, 0, 0, 11);
    expect(results.filter((r) => r.anchorType === 'quadrant')).toHaveLength(4);
    expect(results.some((r) => r.anchorType === 'center')).toBe(true);
  });

  it('returns center and semi-axis endpoints for ellipses', () => {
    const doc = document([ellipse('e', { x: 0, y: 0 }, 10, 5)]);
    const quadrant = pointsNear(doc, 10, 0);
    expect(hasPoint(quadrant, 10, 0)).toBe(true);
    expect(quadrant[0]!.anchorType).toBe('quadrant');
    expect(hasPoint(pointsNear(doc, 0, 5), 0, 5)).toBe(true);
    expect(hasPoint(pointsNear(doc, -10, 0), -10, 0)).toBe(true);
    expect(hasPoint(pointsNear(doc, 0, -5), 0, -5)).toBe(true);
    const center = pointsNear(doc, 0, 0);
    expect(hasPoint(center, 0, 0)).toBe(true);
    expect(center[0]!.anchorType).toBe('center');
    // The bounding-box corner lies off the ellipse and must not snap.
    expect(pointsNear(doc, 10, 5)).toHaveLength(0);
  });

  it('respects ellipse rotation', () => {
    const doc = document([
      ellipse('e', { x: 0, y: 0 }, 10, 5, { rotation: Math.PI / 2 }),
    ]);
    // Semi-axis endpoints rotate with the ellipse: (0,10), (-5,0), (0,-10), (5,0).
    expect(hasPoint(pointsNear(doc, 0, 10), 0, 10)).toBe(true);
    expect(hasPoint(pointsNear(doc, 5, 0), 5, 0)).toBe(true);
    expect(pointsNear(doc, 10, 0)).toHaveLength(0);
    expect(pointsNear(doc, 0, 5)).toHaveLength(0);
  });
});
