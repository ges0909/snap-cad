import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  Point2D,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import { arcContainsAngle, point, rectangleCorners } from './geometry';
import {
  angle,
  distance,
  fromAngle,
  length,
  normalize,
  projectPointToSegment,
  rotate,
  subtract,
  type Vector2,
} from '../math/Vector2';

export interface DimensionGeometry {
  dimensionId: string;
  segments: Array<[Vector2, Vector2]>;
  arc?: {
    center: Vector2;
    radius: number;
    startAngle: number;
    endAngle: number;
  };
  text: string;
  textPosition: Vector2;
}

const asVector = (value: Point2D): Vector2 => ({ x: value.x, y: value.y });

export function resolveAnchor(
  reference: DimensionAnchorRef,
  entities: readonly GeometryEntityData[],
): Vector2 {
  const entity = entities.find(
    (candidate) => candidate.id === reference.entityId,
  );
  if (!entity) return asVector(reference.fallbackPoint);
  switch (reference.anchorType) {
    case 'endpoint_start':
      if (entity.type === 'line') return asVector(entity.start);
      if (entity.type === 'arc')
        return pointAt(entity.center, entity.radius, entity.startAngle);
      if (entity.type === 'polyline')
        return asVector(entity.vertices[0] ?? reference.fallbackPoint);
      break;
    case 'endpoint_end':
      if (entity.type === 'line') return asVector(entity.end);
      if (entity.type === 'arc')
        return pointAt(entity.center, entity.radius, entity.endAngle);
      if (entity.type === 'polyline')
        return asVector(entity.vertices.at(-1) ?? reference.fallbackPoint);
      break;
    case 'midpoint':
      if (entity.type === 'line') return midpoint(entity.start, entity.end);
      if (entity.type === 'arc') {
        const sweep =
          entity.counterClockwise === false
            ? -(
                (((entity.startAngle - entity.endAngle) % (2 * Math.PI)) +
                  2 * Math.PI) %
                (2 * Math.PI)
              )
            : (((entity.endAngle - entity.startAngle) % (2 * Math.PI)) +
                2 * Math.PI) %
              (2 * Math.PI);
        return pointAt(
          entity.center,
          entity.radius,
          entity.startAngle + sweep / 2,
        );
      }
      if (entity.type === 'rectangle') {
        const corners = rectangleCorners(
          entity.origin,
          entity.width,
          entity.height,
          entity.rotation,
        );
        const index = Math.max(
          0,
          Math.min(
            3,
            reference.segmentIndex ??
              nearestMidpointIndex(corners, reference.fallbackPoint),
          ),
        );
        return midpoint(corners[index]!, corners[(index + 1) % 4]!);
      }
      if (entity.type === 'polyline' && entity.vertices.length > 1) {
        const segmentCount =
          entity.vertices.length - 1 + (entity.closed ? 1 : 0);
        const index = Math.max(
          0,
          Math.min(
            segmentCount - 1,
            reference.segmentIndex ??
              nearestPolylineMidpointIndex(
                entity.vertices,
                reference.fallbackPoint,
                entity.closed,
              ),
          ),
        );
        return midpoint(
          entity.vertices[index]!,
          entity.vertices[(index + 1) % entity.vertices.length]!,
        );
      }
      break;
    case 'center':
      if (entity.type === 'circle' || entity.type === 'arc')
        return asVector(entity.center);
      if (entity.type === 'rectangle') {
        const corners = rectangleCorners(
          entity.origin,
          entity.width,
          entity.height,
          entity.rotation,
        );
        return midpoint(corners[0]!, corners[2]!);
      }
      break;
    case 'quadrant':
      if (entity.type === 'circle' || entity.type === 'arc') {
        const direction = angle({
          x: reference.fallbackPoint.x - entity.center.x,
          y: reference.fallbackPoint.y - entity.center.y,
        });
        return pointAt(entity.center, entity.radius, direction);
      }
      break;
    case 'corner':
      if (entity.type === 'rectangle')
        return (
          rectangleCorners(
            entity.origin,
            entity.width,
            entity.height,
            entity.rotation,
          )[reference.cornerIndex ?? 0] ?? asVector(reference.fallbackPoint)
        );
      break;
    case 'vertex':
      if (entity.type === 'polyline')
        return asVector(
          entity.vertices[reference.vertexIndex ?? 0] ??
            reference.fallbackPoint,
        );
      if (entity.type === 'rectangle')
        return (
          rectangleCorners(
            entity.origin,
            entity.width,
            entity.height,
            entity.rotation,
          )[reference.cornerIndex ?? 0] ?? asVector(reference.fallbackPoint)
        );
      break;
  }
  return asVector(reference.fallbackPoint);
}

export function resolveDimension(
  dimension: DimensionEntityData,
  document: Pick<SnapCadDocument, 'entities' | 'precision'>,
): DimensionGeometry {
  if (dimension.type === 'dimension_linear') {
    const first = resolveAnchor(dimension.anchor1, document.entities);
    const second = resolveAnchor(dimension.anchor2, document.entities);
    const horizontal = dimension.orientation === 'horizontal';
    const dimY = first.y + dimension.offsetDistance;
    const dimX = first.x + dimension.offsetDistance;
    const offsetA = horizontal
      ? { x: first.x, y: dimY }
      : { x: dimX, y: first.y };
    const offsetB = horizontal
      ? { x: second.x, y: dimY }
      : { x: dimX, y: second.y };
    const measured = horizontal
      ? Math.abs(second.x - first.x)
      : Math.abs(second.y - first.y);
    return {
      dimensionId: dimension.id,
      segments: [
        [extensionStart(first, offsetA), extensionEnd(first, offsetA)],
        [extensionStart(second, offsetB), extensionEnd(second, offsetB)],
        [offsetA, offsetB],
      ],
      text: withTolerances(
        dimensionText(
          dimension.textOverride,
          measured.toFixed(document.precision),
        ),
        dimension,
        document.precision,
      ),
      textPosition: midpoint(offsetA, offsetB),
    };
  }
  if (dimension.type === 'dimension_aligned') {
    const first = resolveAnchor(dimension.anchor1, document.entities);
    const second = resolveAnchor(dimension.anchor2, document.entities);
    const direction = normalize(subtract(second, first));
    const perpendicular = rotate(direction, Math.PI / 2);
    const offset = {
      x: perpendicular.x * dimension.offsetDistance,
      y: perpendicular.y * dimension.offsetDistance,
    };
    const offsetA = { x: first.x + offset.x, y: first.y + offset.y };
    const offsetB = { x: second.x + offset.x, y: second.y + offset.y };
    return {
      dimensionId: dimension.id,
      segments: [
        [extensionStart(first, offsetA), extensionEnd(first, offsetA)],
        [extensionStart(second, offsetB), extensionEnd(second, offsetB)],
        [offsetA, offsetB],
      ],
      text: withTolerances(
        dimensionText(
          dimension.textOverride,
          distance(first, second).toFixed(document.precision),
        ),
        dimension,
        document.precision,
      ),
      textPosition: midpoint(offsetA, offsetB),
    };
  }
  if (dimension.type === 'dimension_radial') {
    const entity = document.entities.find(
      (candidate) => candidate.id === dimension.targetEntityId,
    );
    if (!entity || (entity.type !== 'circle' && entity.type !== 'arc')) {
      // Missing target: no phantom leader geometry at the origin, mirroring the angular fallback.
      return {
        dimensionId: dimension.id,
        segments: [],
        text: dimensionText(dimension.textOverride, ''),
        textPosition: { x: 0, y: 0 },
      };
    }
    const center = asVector(entity.center);
    const radius = entity.radius;
    const radial = fromAngle(dimension.leaderAngle, radius);
    const circlePoint = { x: center.x + radial.x, y: center.y + radial.y };
    const leaderEnd = {
      x:
        center.x +
        fromAngle(dimension.leaderAngle, radius + dimension.leaderLength).x,
      y:
        center.y +
        fromAngle(dimension.leaderAngle, radius + dimension.leaderLength).y,
    };
    const value =
      dimension.mode === 'radius'
        ? `R${radius.toFixed(document.precision)}`
        : `Ø${(radius * 2).toFixed(document.precision)}`;
    return {
      dimensionId: dimension.id,
      segments: [
        [center, circlePoint],
        [circlePoint, leaderEnd],
      ],
      text: withTolerances(
        dimensionText(dimension.textOverride, value),
        dimension,
        document.precision,
      ),
      textPosition: leaderEnd,
    };
  }

  const first = document.entities.find(
    (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
      entity.id === dimension.line1EntityId && entity.type === 'line',
  );
  const second = document.entities.find(
    (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
      entity.id === dimension.line2EntityId && entity.type === 'line',
  );
  if (!first || !second)
    return {
      dimensionId: dimension.id,
      segments: [],
      text: dimensionText(dimension.textOverride, '0°'),
      textPosition: { x: 0, y: 0 },
    };
  const directionA = subtract(asVector(first.end), asVector(first.start));
  const directionB = subtract(asVector(second.end), asVector(second.start));
  let startAngle = angle(directionA),
    endAngle = angle(directionB);
  while (endAngle < startAngle) endAngle += 2 * Math.PI;
  if (endAngle - startAngle > Math.PI)
    [startAngle, endAngle] = [endAngle, startAngle + 2 * Math.PI];
  const center =
    lineIntersection(
      asVector(first.start),
      asVector(first.end),
      asVector(second.start),
      asVector(second.end),
    ) ?? asVector(first.start);
  const textPosition = pointAt(
    center,
    dimension.arcRadius,
    (startAngle + endAngle) / 2,
  );
  const degrees =
    (Math.min(endAngle - startAngle, 2 * Math.PI - (endAngle - startAngle)) *
      180) /
    Math.PI;
  return {
    dimensionId: dimension.id,
    segments: [],
    arc: { center, radius: dimension.arcRadius, startAngle, endAngle },
    text: withTolerances(
      dimensionText(
        dimension.textOverride,
        `${degrees.toFixed(document.precision)}°`,
      ),
      dimension,
      document.precision,
    ),
    textPosition,
  };
}

function midpoint(a: Point2D, b: Point2D): Vector2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
// '#' in the text override keeps the dimension associative and is replaced by the live value.
function dimensionText(override: string | undefined, value: string): string {
  return override === undefined ? value : override.replaceAll('#', value);
}
function withTolerances(
  text: string,
  dimension: { toleranceUpper?: number; toleranceLower?: number },
  precision: number,
): string {
  const parts: string[] = [];
  if (dimension.toleranceUpper !== undefined)
    parts.push(`+${Math.abs(dimension.toleranceUpper).toFixed(precision)}`);
  if (dimension.toleranceLower !== undefined)
    parts.push(`-${Math.abs(dimension.toleranceLower).toFixed(precision)}`);
  return parts.length > 0 ? `${text} ${parts.join('/')}` : text;
}
function nearestMidpointIndex(
  corners: readonly Point2D[],
  target: Point2D,
): number {
  return corners.reduce((best, corner, index) => {
    const next = corners[(index + 1) % corners.length]!;
    const currentDistance = Math.hypot(
      (corner.x + next.x) / 2 - target.x,
      (corner.y + next.y) / 2 - target.y,
    );
    const bestStart = corners[best]!,
      bestEnd = corners[(best + 1) % corners.length]!;
    const bestDistance = Math.hypot(
      (bestStart.x + bestEnd.x) / 2 - target.x,
      (bestStart.y + bestEnd.y) / 2 - target.y,
    );
    return currentDistance < bestDistance ? index : best;
  }, 0);
}
function nearestPolylineMidpointIndex(
  vertices: readonly Point2D[],
  target: Point2D,
  closed: boolean,
): number {
  const segmentCount = vertices.length - 1 + (closed ? 1 : 0);
  return Array.from({ length: segmentCount }, (_, index) => index).reduce(
    (best, index) => {
      const vertex = vertices[index]!;
      const end = vertices[(index + 1) % vertices.length]!;
      const currentDistance = Math.hypot(
        (vertex.x + end.x) / 2 - target.x,
        (vertex.y + end.y) / 2 - target.y,
      );
      const bestStart = vertices[best]!,
        bestEnd = vertices[(best + 1) % vertices.length]!;
      const bestDistance = Math.hypot(
        (bestStart.x + bestEnd.x) / 2 - target.x,
        (bestStart.y + bestEnd.y) / 2 - target.y,
      );
      return currentDistance < bestDistance ? index : best;
    },
    0,
  );
}
function pointAt(center: Point2D, radius: number, radians: number): Vector2 {
  return {
    x: center.x + radius * Math.cos(radians),
    y: center.y + radius * Math.sin(radians),
  };
}
function extensionStart(origin: Vector2, dimensionPoint: Vector2): Vector2 {
  const direction = normalize(subtract(dimensionPoint, origin));
  return { x: origin.x + direction.x * 2, y: origin.y + direction.y * 2 };
}
function extensionEnd(origin: Vector2, dimensionPoint: Vector2): Vector2 {
  const direction = normalize(subtract(dimensionPoint, origin));
  return {
    x: dimensionPoint.x + direction.x * 2,
    y: dimensionPoint.y + direction.y * 2,
  };
}
export function linearOrientationForPlacement(
  first: Point2D,
  second: Point2D,
  place: Point2D,
): 'horizontal' | 'vertical' {
  const minX = Math.min(first.x, second.x),
    maxX = Math.max(first.x, second.x);
  const minY = Math.min(first.y, second.y),
    maxY = Math.max(first.y, second.y);
  const inX = place.x >= minX && place.x <= maxX;
  const inY = place.y >= minY && place.y <= maxY;
  if (inX && !inY) return 'horizontal';
  if (inY && !inX) return 'vertical';
  if (maxX === minX && maxY !== minY) return 'vertical';
  if (maxY === minY && maxX !== minX) return 'horizontal';
  const midX = (minX + maxX) / 2,
    midY = (minY + maxY) / 2;
  return Math.abs(place.y - midY) >= Math.abs(place.x - midX)
    ? 'horizontal'
    : 'vertical';
}

export function alignedOffsetDistance(
  first: Point2D,
  second: Point2D,
  place: Point2D,
): number {
  const direction = normalize(subtract(asVector(second), asVector(first)));
  const perpendicular = rotate(direction, Math.PI / 2);
  const delta = subtract(asVector(place), asVector(first));
  return delta.x * perpendicular.x + delta.y * perpendicular.y;
}

export function lineIntersection(
  a1: Vector2,
  a2: Vector2,
  b1: Vector2,
  b2: Vector2,
): Vector2 | null {
  const r = subtract(a2, a1),
    s = subtract(b2, b1);
  const denominator = r.x * s.y - r.y * s.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((b1.x - a1.x) * s.y - (b1.y - a1.y) * s.x) / denominator;
  return { x: a1.x + t * r.x, y: a1.y + t * r.y };
}

/** Id of the dimension nearest to `point` within `tolerance`, or null. Hidden and locked layers are skipped. */
export function dimensionHitAt(
  dimensions: readonly DimensionEntityData[],
  document: SnapCadDocument,
  point: Vector2,
  tolerance: number,
): string | null {
  let best: { id: string; distance: number } | null = null;
  for (const dimension of dimensions) {
    const layer = document.layers.find(
      (candidate) => candidate.id === dimension.layerId,
    );
    if (
      !layer?.visible ||
      layer.locked ||
      (dimension.lineStyle ?? layer.lineStyle) === 'hidden'
    )
      continue;
    const geometry = resolveDimension(dimension, document);
    if (geometry.segments.length === 0 && !geometry.arc) continue;
    let bestDistance = distance(point, geometry.textPosition);
    for (const [start, end] of geometry.segments) {
      bestDistance = Math.min(
        bestDistance,
        distance(point, projectPointToSegment(point, start, end)),
      );
    }
    if (geometry.arc) {
      const radians = angle(subtract(point, geometry.arc.center));
      if (
        arcContainsAngle(
          geometry.arc.startAngle,
          geometry.arc.endAngle,
          radians,
        )
      ) {
        bestDistance = Math.min(
          bestDistance,
          Math.abs(distance(point, geometry.arc.center) - geometry.arc.radius),
        );
      }
    }
    if (bestDistance <= tolerance && (!best || bestDistance < best.distance))
      best = { id: dimension.id, distance: bestDistance };
  }
  return best?.id ?? null;
}
