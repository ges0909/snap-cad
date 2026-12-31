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
  if (!entityId || !entity || !snap)
    return {
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { ...point },
    };
  if (snap.type === 'on') {
    if (entity.type === 'line') {
      const anchor = makeLineParameterAnchor(point, entity);
      if (anchor) return anchor;
    } else if (entity.type === 'polyline' || entity.type === 'rectangle') {
      const anchor = makeSegmentParameterAnchor(point, entity);
      if (anchor) return anchor;
    }
  }
  if (snap.type === 'center')
    return { entityId, anchorType: 'center', fallbackPoint: { ...point } };
  if (snap.type === 'midpoint') {
    if (entity.type === 'rectangle') {
      const corners = rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      );
      const segmentIndex = corners.reduce((best, corner, index) => {
        const next = corners[(index + 1) % corners.length]!;
        const current = Math.hypot(
          (corner.x + next.x) / 2 - point.x,
          (corner.y + next.y) / 2 - point.y,
        );
        const bestStart = corners[best]!,
          bestEnd = corners[(best + 1) % corners.length]!;
        const previous = Math.hypot(
          (bestStart.x + bestEnd.x) / 2 - point.x,
          (bestStart.y + bestEnd.y) / 2 - point.y,
        );
        return current < previous ? index : best;
      }, 0);
      return {
        entityId,
        anchorType: 'midpoint',
        segmentIndex,
        fallbackPoint: { ...point },
      };
    }
    if (entity.type === 'polyline' && entity.vertices.length > 1) {
      const segmentCount = entity.vertices.length - 1 + (entity.closed ? 1 : 0);
      const segmentIndex = Array.from(
        { length: segmentCount },
        (_, index) => index,
      ).reduce((best, index) => {
        const vertex = entity.vertices[index]!;
        const next = entity.vertices[(index + 1) % entity.vertices.length]!;
        const current = Math.hypot(
          (vertex.x + next.x) / 2 - point.x,
          (vertex.y + next.y) / 2 - point.y,
        );
        const bestStart = entity.vertices[best]!,
          bestEnd = entity.vertices[(best + 1) % entity.vertices.length]!;
        const previous = Math.hypot(
          (bestStart.x + bestEnd.x) / 2 - point.x,
          (bestStart.y + bestEnd.y) / 2 - point.y,
        );
        return current < previous ? index : best;
      }, 0);
      return {
        entityId,
        anchorType: 'midpoint',
        segmentIndex,
        fallbackPoint: { ...point },
      };
    }
    return { entityId, anchorType: 'midpoint', fallbackPoint: { ...point } };
  }
  if (snap.type === 'quadrant') {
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
  if (snap.type === 'endpoint' || snap.type === 'vertex') {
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
      const cornerIndex = corners.reduce(
        (best, corner, index) =>
          Math.hypot(corner.x - point.x, corner.y - point.y) <
          Math.hypot(corners[best]!.x - point.x, corners[best]!.y - point.y)
            ? index
            : best,
        0,
      );
      return {
        entityId,
        anchorType: snap.type === 'vertex' ? 'vertex' : 'corner',
        cornerIndex,
        fallbackPoint: { ...point },
      };
    }
    if (entity.type === 'polyline' && snap.type === 'vertex') {
      const vertexIndex = entity.vertices.reduce(
        (best, vertex, index) =>
          Math.hypot(vertex.x - point.x, vertex.y - point.y) <
          Math.hypot(
            entity.vertices[best]!.x - point.x,
            entity.vertices[best]!.y - point.y,
          )
            ? index
            : best,
        0,
      );
      return {
        entityId,
        anchorType: 'vertex',
        vertexIndex,
        fallbackPoint: { ...point },
      };
    }
  }
  return {
    entityId: '',
    anchorType: 'endpoint_start',
    fallbackPoint: { ...point },
  };
}
