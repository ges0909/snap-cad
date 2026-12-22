import type {
  DimensionAnchorRef,
  GeometryEntityData,
  LineEntityData,
  PolylineEntityData,
  RectangleEntityData,
} from '../storage/DocumentSchema';
import { rectangleCorners } from './geometry';
import {
  distance,
  equals,
  lineIntersection,
  midpoint,
  projectPointToSegment,
  segmentIntersection,
  type Vector2,
} from '../math/Vector2';

export type DistanceDimensionPlan = {
  tool: 'dimensionLinear' | 'dimensionAligned';
  points: [Vector2, Vector2];
  anchors: [DimensionAnchorRef, DimensionAnchorRef];
};

export type AngularDimensionPlan = {
  tool: 'dimensionAngular';
  lineIds: [string, string];
};

const ANCHOR_EPSILON = 1e-6;

/** Closest points between two segments; the closest pair always touches an endpoint. */
export function closestPointsBetweenSegments(
  aStart: Vector2,
  aEnd: Vector2,
  bStart: Vector2,
  bEnd: Vector2,
): { a: Vector2; b: Vector2; distance: number } {
  const crossing = segmentIntersection(aStart, aEnd, bStart, bEnd);
  if (crossing) return { a: crossing, b: crossing, distance: 0 };
  const candidates: Array<[Vector2, Vector2]> = [
    [aStart, projectPointToSegment(aStart, bStart, bEnd)],
    [aEnd, projectPointToSegment(aEnd, bStart, bEnd)],
    [projectPointToSegment(bStart, aStart, aEnd), bStart],
    [projectPointToSegment(bEnd, aStart, aEnd), bEnd],
  ];
  let best = candidates[0]!;
  let bestDistance = distance(best[0], best[1]);
  for (const [a, b] of candidates.slice(1)) {
    const current = distance(a, b);
    if (current < bestDistance) {
      best = [a, b];
      bestDistance = current;
    }
  }
  return { a: best[0], b: best[1], distance: bestDistance };
}

/** Best-effort associative anchor for a point on a line; interior points fall back. */
export function linePointAnchor(
  line: LineEntityData,
  point: Vector2,
): DimensionAnchorRef {
  const fallbackPoint = { x: point.x, y: point.y };
  if (equals(point, line.start, ANCHOR_EPSILON))
    return { entityId: line.id, anchorType: 'endpoint_start', fallbackPoint };
  if (equals(point, line.end, ANCHOR_EPSILON))
    return { entityId: line.id, anchorType: 'endpoint_end', fallbackPoint };
  if (equals(point, midpoint(line.start, line.end), ANCHOR_EPSILON))
    return { entityId: line.id, anchorType: 'midpoint', fallbackPoint };
  return { entityId: '', anchorType: 'endpoint_start', fallbackPoint };
}

function isAxisAlignedPair(first: LineEntityData, second: LineEntityData) {
  const nearlyEqual = (a: number, b: number) =>
    Math.abs(a - b) <= ANCHOR_EPSILON;
  return (
    (nearlyEqual(first.start.y, first.end.y) &&
      nearlyEqual(second.start.y, second.end.y)) ||
    (nearlyEqual(first.start.x, first.end.x) &&
      nearlyEqual(second.start.x, second.end.x))
  );
}

/** Distance plan between two lines; null when they cross (distance would be 0). */
export function planDistanceBetweenLines(
  first: LineEntityData,
  second: LineEntityData,
): DistanceDimensionPlan | null {
  if (segmentIntersection(first.start, first.end, second.start, second.end))
    return null;
  const closest = closestPointsBetweenSegments(
    first.start,
    first.end,
    second.start,
    second.end,
  );
  return {
    tool: isAxisAlignedPair(first, second)
      ? 'dimensionLinear'
      : 'dimensionAligned',
    points: [closest.a, closest.b],
    anchors: [
      linePointAnchor(first, closest.a),
      linePointAnchor(second, closest.b),
    ],
  };
}

/** Length of a line as an aligned dimension between its endpoints. */
export function planLineLength(line: LineEntityData): DistanceDimensionPlan {
  return {
    tool: 'dimensionAligned',
    points: [{ ...line.start }, { ...line.end }],
    anchors: [
      {
        entityId: line.id,
        anchorType: 'endpoint_start',
        fallbackPoint: { ...line.start },
      },
      {
        entityId: line.id,
        anchorType: 'endpoint_end',
        fallbackPoint: { ...line.end },
      },
    ],
  };
}

/**
 * Side of a rectangle as an aligned dimension between its corners. Of the two
 * parallel edges the one nearer to `click` is measured (default: bottom/right).
 */
export function rectangleSidePlan(
  rectangle: RectangleEntityData,
  side: 'width' | 'height',
  click: Vector2 | null = null,
): DistanceDimensionPlan {
  const corners = rectangleCorners(
    rectangle.origin,
    rectangle.width,
    rectangle.height,
    rectangle.rotation,
  );
  // Corners: 0 bottom-left, 1 bottom-right, 2 top-right, 3 top-left.
  const [near, far] =
    side === 'width'
      ? [[0, 1] as const, [3, 2] as const]
      : [[1, 2] as const, [0, 3] as const];
  const middle = (edge: readonly [number, number]) =>
    midpoint(corners[edge[0]]!, corners[edge[1]]!);
  const [startIndex, endIndex] =
    click && distance(click, middle(far)) < distance(click, middle(near))
      ? far
      : near;
  const start = corners[startIndex]!;
  const end = corners[endIndex]!;
  return {
    tool: 'dimensionAligned',
    points: [start, end],
    anchors: [
      {
        entityId: rectangle.id,
        anchorType: 'corner',
        cornerIndex: startIndex,
        fallbackPoint: { ...start },
      },
      {
        entityId: rectangle.id,
        anchorType: 'corner',
        cornerIndex: endIndex,
        fallbackPoint: { ...end },
      },
    ],
  };
}

export interface PolylineSegment {
  start: Vector2;
  end: Vector2;
  startIndex: number;
  endIndex: number;
}

/** Segment of a polyline nearest to the clicked point (includes closing segment). */
export function polylineSegmentAt(
  polyline: PolylineEntityData,
  click: Vector2,
): PolylineSegment | null {
  const vertices = polyline.vertices;
  if (vertices.length < 2) return null;
  const segmentCount = vertices.length - 1 + (polyline.closed ? 1 : 0);
  let best: (PolylineSegment & { distance: number }) | null = null;
  for (let index = 0; index < segmentCount; index++) {
    const start = vertices[index]!;
    const end = vertices[(index + 1) % vertices.length]!;
    const current = distance(click, projectPointToSegment(click, start, end));
    if (!best || current < best.distance)
      best = {
        start: { ...start },
        end: { ...end },
        startIndex: index,
        endIndex: (index + 1) % vertices.length,
        distance: current,
      };
  }
  return best
    ? {
        start: best.start,
        end: best.end,
        startIndex: best.startIndex,
        endIndex: best.endIndex,
      }
    : null;
}

/** Length of a polyline segment as an aligned dimension between its vertices. */
export function planPolylineSegmentLength(
  polyline: PolylineEntityData,
  segment: PolylineSegment,
): DistanceDimensionPlan {
  return {
    tool: 'dimensionAligned',
    points: [segment.start, segment.end],
    anchors: [
      {
        entityId: polyline.id,
        anchorType: 'vertex',
        vertexIndex: segment.startIndex,
        fallbackPoint: { ...segment.start },
      },
      {
        entityId: polyline.id,
        anchorType: 'vertex',
        vertexIndex: segment.endIndex,
        fallbackPoint: { ...segment.end },
      },
    ],
  };
}

/** Angular plan for two lines; null when they are parallel. */
export function planAngularBetweenLines(
  first: LineEntityData,
  second: LineEntityData,
): AngularDimensionPlan | null {
  if (!lineIntersection(first.start, first.end, second.start, second.end))
    return null;
  return { tool: 'dimensionAngular', lineIds: [first.id, second.id] };
}

export type DimensionOption =
  | 'radius'
  | 'diameter'
  | 'length'
  | 'segmentLength'
  | 'width'
  | 'height'
  | 'distance'
  | 'angle';

export type DimensionOptionPlan =
  | {
      stage: 'place';
      tool: 'dimensionRadial';
      targetEntityId: string;
      mode: 'radius' | 'diameter';
    }
  | ({ stage: 'place' } & DistanceDimensionPlan)
  | { stage: 'secondLine'; intent: 'distance' | 'angle'; lineId: string };

/** Maps a context-menu choice to a dimension plan, or null when invalid. */
export function planForDimensionOption(
  entity: GeometryEntityData,
  option: DimensionOption,
  point: Vector2 | null,
): DimensionOptionPlan | null {
  if (option === 'radius' || option === 'diameter') {
    if (entity.type !== 'circle' && entity.type !== 'arc') return null;
    return {
      stage: 'place',
      tool: 'dimensionRadial',
      targetEntityId: entity.id,
      mode: option,
    };
  }
  if (option === 'length' && entity.type === 'line')
    return { stage: 'place', ...planLineLength(entity) };
  if (option === 'segmentLength' && entity.type === 'polyline') {
    if (!point) return null;
    const segment = polylineSegmentAt(entity, point);
    if (!segment) return null;
    return { stage: 'place', ...planPolylineSegmentLength(entity, segment) };
  }
  if (
    (option === 'width' || option === 'height') &&
    entity.type === 'rectangle'
  )
    return {
      stage: 'place',
      ...rectangleSidePlan(entity, option, point),
    };
  if ((option === 'distance' || option === 'angle') && entity.type === 'line')
    return { stage: 'secondLine', intent: option, lineId: entity.id };
  return null;
}

export type SecondLineResult =
  | { stage: 'place'; tool: 'dimensionAngular'; lineIds: [string, string] }
  | ({ stage: 'place' } & DistanceDimensionPlan)
  | { stage: 'error'; reason: 'parallel' | 'crossing' };

/** Resolves the second clicked line for a distance or angle intent. */
export function planForSecondLine(
  first: LineEntityData,
  second: LineEntityData,
  intent: 'distance' | 'angle',
): SecondLineResult {
  if (intent === 'angle') {
    const plan = planAngularBetweenLines(first, second);
    return plan
      ? { stage: 'place', ...plan }
      : { stage: 'error', reason: 'parallel' };
  }
  const plan = planDistanceBetweenLines(first, second);
  return plan
    ? { stage: 'place', ...plan }
    : { stage: 'error', reason: 'crossing' };
}
