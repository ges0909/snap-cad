// Anchors a dimension point to the snapped entity feature.
import type {
  DimensionAnchorRef,
  GeometryEntityData,
  LineEntityData,
  PolylineEntityData,
  RectangleEntityData,
} from '../../storage/DocumentSchema';
import { rectangleCorners } from '../geometry';
import {
  angle,
  distance,
  dot,
  lengthSquared,
  projectPointToSegment,
  subtract,
  type Vector2,
} from '../../math/Vector2';
import type { SnapResult } from '../../assistant/SnapTypes';
import { asVector } from './resolve';

/** Creates an associative normalized-position anchor on an independent line. */
export function makeLineParameterAnchor(
  point: { x: number; y: number },
  entity: LineEntityData,
): DimensionAnchorRef | null {
  const direction = subtract(entity.end, entity.start);
  const denominator = lengthSquared(direction);
  if (denominator <= 1e-9) return null;
  const parameter = dot(subtract(point, entity.start), direction) / denominator;
  if (parameter < -1e-9 || parameter > 1 + 1e-9) return null;
  const lineParameter = Math.max(0, Math.min(1, parameter));
  return {
    entityId: entity.id,
    anchorType: 'line_parameter',
    lineParameter,
    fallbackPoint: projectPointToSegment(point, entity.start, entity.end),
  };
}

/**
 * Creates an associative normalized-position anchor on the segment of a
 * polyline or rectangle nearest to `point` (an 'on' snap). The segment index
 * and the normalized parameter on that segment keep the anchor associative
 * when the entity moves.
 */
function makeSegmentParameterAnchor(
  point: { x: number; y: number },
  entity: PolylineEntityData | RectangleEntityData,
): DimensionAnchorRef | null {
  const vertices =
    entity.type === 'rectangle'
      ? rectangleCorners(
          entity.origin,
          entity.width,
          entity.height,
          entity.rotation,
        )
      : entity.vertices;
  const segmentCount =
    entity.type === 'rectangle'
      ? 4
      : vertices.length - 1 + (entity.closed ? 1 : 0);
  let best: {
    index: number;
    lineParameter: number;
    fallbackPoint: Vector2;
    distance: number;
  } | null = null;
  for (let index = 0; index < segmentCount; index++) {
    const start = vertices[index]!;
    const end = vertices[(index + 1) % vertices.length]!;
    const direction = subtract(end, start);
    const denominator = lengthSquared(direction);
    if (denominator <= 1e-9) continue;
    const projected = projectPointToSegment(point, start, end);
    const current = distance(point, projected);
    if (best && current >= best.distance) continue;
    const parameter = dot(subtract(point, start), direction) / denominator;
    best = {
      index,
      lineParameter: Math.max(0, Math.min(1, parameter)),
      fallbackPoint: projected,
      distance: current,
    };
  }
  if (!best) return null;
  return {
    entityId: entity.id,
    anchorType: 'line_parameter',
    segmentIndex: best.index,
    lineParameter: best.lineParameter,
    fallbackPoint: best.fallbackPoint,
  };
}

/** Index of the point in `points` nearest to `point`. */
function nearestPointIndex(
  points: readonly { x: number; y: number }[],
  point: { x: number; y: number },
): number {
  return points.reduce(
    (best, candidate, index) =>
      Math.hypot(candidate.x - point.x, candidate.y - point.y) <
      Math.hypot(points[best]!.x - point.x, points[best]!.y - point.y)
        ? index
        : best,
    0,
  );
}

/** Index of the segment whose midpoint is nearest to `point`. */
function nearestSegmentMidpointIndex(
  vertices: readonly { x: number; y: number }[],
  point: { x: number; y: number },
  segmentCount: number,
): number {
  return Array.from({ length: segmentCount }, (_, index) => index).reduce(
    (best, index) => {
      const start = vertices[index]!;
      const end = vertices[(index + 1) % vertices.length]!;
      const current = Math.hypot(
        (start.x + end.x) / 2 - point.x,
        (start.y + end.y) / 2 - point.y,
      );
      const bestStart = vertices[best]!,
        bestEnd = vertices[(best + 1) % vertices.length]!;
      const previous = Math.hypot(
        (bestStart.x + bestEnd.x) / 2 - point.x,
        (bestStart.y + bestEnd.y) / 2 - point.y,
      );
      return current < previous ? index : best;
    },
    0,
  );
}

function fallbackAnchor(point: { x: number; y: number }): DimensionAnchorRef {
  return {
    entityId: '',
    anchorType: 'endpoint_start',
    fallbackPoint: { ...point },
  };
}

function makeOnAnchor(
  point: { x: number; y: number },
  entity: GeometryEntityData,
): DimensionAnchorRef | null {
  if (entity.type === 'line') return makeLineParameterAnchor(point, entity);
  if (entity.type === 'polyline' || entity.type === 'rectangle')
    return makeSegmentParameterAnchor(point, entity);
  return null;
}

function makeMidpointAnchor(
  point: { x: number; y: number },
  entityId: string,
  entity: GeometryEntityData,
): DimensionAnchorRef {
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    return {
      entityId,
      anchorType: 'midpoint',
      segmentIndex: nearestSegmentMidpointIndex(corners, point, 4),
      fallbackPoint: { ...point },
    };
  }
  if (entity.type === 'polyline' && entity.vertices.length > 1) {
    const segmentCount = entity.vertices.length - 1 + (entity.closed ? 1 : 0);
    return {
      entityId,
      anchorType: 'midpoint',
      segmentIndex: nearestSegmentMidpointIndex(
        entity.vertices,
        point,
        segmentCount,
      ),
      fallbackPoint: { ...point },
    };
  }
  return { entityId, anchorType: 'midpoint', fallbackPoint: { ...point } };
}

function makeQuadrantAnchor(
  point: { x: number; y: number },
  entityId: string,
  entity: GeometryEntityData,
): DimensionAnchorRef {
  // Store which quadrant, so the anchor stays at it when the circle moves.
  const quadrantIndex =
    entity.type === 'circle' || entity.type === 'arc'
      ? ((Math.round(
          angle(subtract(point, asVector(entity.center))) / (Math.PI / 2),
        ) %
          4) +
          4) %
        4
      : undefined;
  return {
    entityId,
    anchorType: 'quadrant',
    ...(quadrantIndex !== undefined ? { quadrantIndex } : {}),
    fallbackPoint: { ...point },
  };
}

function makeEndpointAnchor(
  point: { x: number; y: number },
  snapType: 'endpoint' | 'vertex',
  entityId: string,
  entity: GeometryEntityData,
): DimensionAnchorRef | null {
  if (entity.type === 'line') {
    const anchorType =
      Math.hypot(entity.start.x - point.x, entity.start.y - point.y) <=
      Math.hypot(entity.end.x - point.x, entity.end.y - point.y)
        ? ('endpoint_start' as const)
        : ('endpoint_end' as const);
    return { entityId, anchorType, fallbackPoint: { ...point } };
  }
  if (entity.type === 'arc') {
    const start = {
      x: entity.center.x + Math.cos(entity.startAngle) * entity.radius,
      y: entity.center.y + Math.sin(entity.startAngle) * entity.radius,
    };
    const anchorType =
      Math.hypot(start.x - point.x, start.y - point.y) < 1e-6
        ? ('endpoint_start' as const)
        : ('endpoint_end' as const);
    return { entityId, anchorType, fallbackPoint: { ...point } };
  }
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    return {
      entityId,
      anchorType: snapType === 'vertex' ? 'vertex' : 'corner',
      cornerIndex: nearestPointIndex(corners, point),
      fallbackPoint: { ...point },
    };
  }
  if (entity.type === 'polyline' && snapType === 'vertex') {
    return {
      entityId,
      anchorType: 'vertex',
      vertexIndex: nearestPointIndex(entity.vertices, point),
      fallbackPoint: { ...point },
    };
  }
  return null;
}

/**
 * Creates a dimension anchor reference from a snap result and the target point.
 * Pure function: no DOM, no UI dependencies.
 */
export function makeDimensionAnchor(
  point: { x: number; y: number },
  snap: SnapResult | null,
  entities: readonly GeometryEntityData[],
): DimensionAnchorRef {
  const entityId = snap?.entityIds?.[0];
  const entity = entities.find((candidate) => candidate.id === entityId);
  if (!entityId || !entity || !snap) return fallbackAnchor(point);
  if (snap.type === 'on') {
    const anchor = makeOnAnchor(point, entity);
    if (anchor) return anchor;
  }
  if (snap.type === 'center')
    return { entityId, anchorType: 'center', fallbackPoint: { ...point } };
  if (snap.type === 'midpoint')
    return makeMidpointAnchor(point, entityId, entity);
  if (snap.type === 'quadrant')
    return makeQuadrantAnchor(point, entityId, entity);
  if (snap.type === 'endpoint' || snap.type === 'vertex') {
    const anchor = makeEndpointAnchor(point, snap.type, entityId, entity);
    if (anchor) return anchor;
  }
  return fallbackAnchor(point);
}
