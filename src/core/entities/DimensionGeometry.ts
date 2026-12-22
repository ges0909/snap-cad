import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  Point2D,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import {
  arcContainsAngle,
  marqueeMatches,
  point,
  rectangleCorners,
  type Bounds,
} from './geometry';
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
import type { SnapResult } from '../assistant/SnapTypes';
import { dimensionLayerId } from '../layers/LayerManager';

/** End mark on a dimension line: its position and the unit direction of the line it terminates. */
export interface DimensionTerminator {
  point: Vector2;
  direction: Vector2;
}

export interface DimensionGeometry {
  dimensionId: string;
  segments: Array<[Vector2, Vector2]>;
  terminators: DimensionTerminator[];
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
        if (reference.quadrantIndex !== undefined)
          return pointAt(
            entity.center,
            entity.radius,
            (reference.quadrantIndex * Math.PI) / 2,
          );
        // Files saved before quadrantIndex: direction from the current centre.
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
      terminators: lineTerminators(offsetA, offsetB),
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
      terminators: lineTerminators(offsetA, offsetB),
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
        terminators: [],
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
    const isDiameter = dimension.mode === 'diameter';
    const leaderDirection = fromAngle(dimension.leaderAngle, 1);
    return {
      dimensionId: dimension.id,
      terminators: isDiameter
        ? [
            { point: circlePoint, direction: leaderDirection },
            {
              point: { x: center.x - radial.x, y: center.y - radial.y },
              direction: leaderDirection,
            },
          ]
        : [{ point: circlePoint, direction: leaderDirection }],
      segments: isDiameter
        ? [
            [circlePoint, leaderEnd],
            [{ x: center.x - radial.x, y: center.y - radial.y }, circlePoint],
          ]
        : [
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
      terminators: [],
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
    terminators: [startAngle, endAngle].map((arcAngle) => ({
      point: pointAt(center, dimension.arcRadius, arcAngle),
      direction: fromAngle(arcAngle + Math.PI / 2, 1),
    })),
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

function lineTerminators(a: Vector2, b: Vector2): DimensionTerminator[] {
  const direction =
    length(subtract(b, a)) > 0 ? normalize(subtract(b, a)) : { x: 1, y: 0 };
  return [
    { point: a, direction },
    { point: b, direction },
  ];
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

/** Hidden-style and invisible or locked layers keep a dimension out of every selection. */
function isDimensionSelectable(
  dimension: DimensionEntityData,
  document: SnapCadDocument,
): boolean {
  const layer = document.layers.find(
    (candidate) => candidate.id === dimension.layerId,
  );
  return (
    !!layer?.visible &&
    !layer.locked &&
    (dimension.lineStyle ?? layer.lineStyle) !== 'hidden'
  );
}

/** Ids of all dimensions that can currently be selected. */
export function selectableDimensionIds(
  dimensions: readonly DimensionEntityData[],
  document: SnapCadDocument,
): string[] {
  return dimensions
    .filter((dimension) => isDimensionSelectable(dimension, document))
    .map((dimension) => dimension.id);
}

/** Bounding box of lines, arc and text anchor; null for dimensions without geometry. */
export function dimensionBounds(geometry: DimensionGeometry): Bounds | null {
  const points: Vector2[] = [];
  for (const [start, end] of geometry.segments) points.push(start, end);
  if (geometry.arc) {
    const { center, radius, startAngle } = geometry.arc;
    let sweep = geometry.arc.endAngle - startAngle;
    while (sweep < 0) sweep += 2 * Math.PI;
    for (let step = 0; step <= 16; step++)
      points.push(pointAt(center, radius, startAngle + (sweep * step) / 16));
  }
  if (points.length === 0) return null;
  points.push(geometry.textPosition);
  return {
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}

/** Selectable dimensions inside (window) or touching (crossing) the area. */
export function dimensionsInArea(
  dimensions: readonly DimensionEntityData[],
  document: SnapCadDocument,
  area: Bounds,
  crossing: boolean,
): string[] {
  return dimensions
    .filter((dimension) => {
      if (!isDimensionSelectable(dimension, document)) return false;
      const bounds = dimensionBounds(resolveDimension(dimension, document));
      return !!bounds && marqueeMatches(bounds, area, crossing);
    })
    .map((dimension) => dimension.id);
}

// Screen size of the measurement label as SceneCanvas draws it (12 px font, 4 px padding,
// box from 1 to 17 px above the text anchor). Width per character is an estimate.
const TEXT_CHAR_PX = 7;
const TEXT_PAD_PX = 4;
const TEXT_TOP_PX = 17;
const TEXT_BOTTOM_PX = 1;

/** Whether `point` lies on the drawn label box of `geometry`; `worldPerPixel` = 1 / zoom. */
export function isOnDimensionText(
  geometry: DimensionGeometry,
  point: Vector2,
  worldPerPixel: number,
): boolean {
  if (!geometry.text) return false;
  const halfWidth =
    ((geometry.text.length * TEXT_CHAR_PX) / 2 + TEXT_PAD_PX) * worldPerPixel;
  const dx = point.x - geometry.textPosition.x;
  const dy = point.y - geometry.textPosition.y;
  return (
    Math.abs(dx) <= halfWidth &&
    dy >= TEXT_BOTTOM_PX * worldPerPixel &&
    dy <= TEXT_TOP_PX * worldPerPixel
  );
}

/** Id of the topmost selectable dimension whose label is under `point`, or null. */
export function dimensionTextHitAt(
  dimensions: readonly DimensionEntityData[],
  document: SnapCadDocument,
  point: Vector2,
  worldPerPixel: number,
): string | null {
  for (let index = dimensions.length - 1; index >= 0; index--) {
    const dimension = dimensions[index]!;
    if (!isDimensionSelectable(dimension, document)) continue;
    const geometry = resolveDimension(dimension, document);
    if (geometry.segments.length === 0 && !geometry.arc) continue;
    if (isOnDimensionText(geometry, point, worldPerPixel)) return dimension.id;
  }
  return null;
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
    if (!isDimensionSelectable(dimension, document)) continue;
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

/**
 * Builds a dimension entity for the currently active dimension tool.
 * Pure function: no DOM, no UI dependencies.
 */
export function buildActiveDimension(input: {
  activeTool: string;
  dimensionPoints: Vector2[];
  dimensionAnchors: DimensionAnchorRef[];
  dimensionRadialTargetId?: string | null;
  dimensionRadialMode?: 'radius' | 'diameter';
  dimensionAngularLines?: string[];
  layers: readonly LayerData[];
  activeLayerId: string;
  entities: readonly GeometryEntityData[];
  place: Vector2;
  id?: string;
  distanceOverride?: number;
}): DimensionEntityData | null {
  const {
    activeTool,
    dimensionPoints,
    dimensionAnchors,
    dimensionRadialTargetId,
    dimensionRadialMode = 'radius',
    dimensionAngularLines = [],
    layers,
    activeLayerId,
    entities,
    place,
    id = 'dim-preview',
    distanceOverride,
  } = input;
  const layerId = dimensionLayerId(layers, activeLayerId);
  if (
    activeTool === 'dimensionLinear' &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    const first = dimensionPoints[0]!,
      second = dimensionPoints[1]!;
    const orientation = linearOrientationForPlacement(first, second, place);
    return {
      id,
      type: 'dimension_linear',
      layerId,
      orientation,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance:
        distanceOverride ??
        (orientation === 'horizontal' ? place.y - first.y : place.x - first.x),
    };
  }
  if (
    activeTool === 'dimensionAligned' &&
    dimensionPoints.length === 2 &&
    dimensionAnchors.length === 2
  ) {
    return {
      id,
      type: 'dimension_aligned',
      layerId,
      anchor1: dimensionAnchors[0]!,
      anchor2: dimensionAnchors[1]!,
      offsetDistance:
        distanceOverride ??
        alignedOffsetDistance(dimensionPoints[0]!, dimensionPoints[1]!, place),
    };
  }
  if (activeTool === 'dimensionRadial' && dimensionRadialTargetId) {
    const entity = entities.find(
      (candidate) => candidate.id === dimensionRadialTargetId,
    );
    if (!entity || (entity.type !== 'circle' && entity.type !== 'arc'))
      return null;
    const dx = place.x - entity.center.x,
      dy = place.y - entity.center.y;
    return {
      id,
      type: 'dimension_radial',
      layerId,
      mode: dimensionRadialMode,
      targetEntityId: entity.id,
      leaderAngle: Math.atan2(dy, dx),
      leaderLength:
        distanceOverride ?? Math.max(0, Math.hypot(dx, dy) - entity.radius),
    };
  }
  if (activeTool === 'dimensionAngular' && dimensionAngularLines.length === 2) {
    const first = entities.find(
      (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
        entity.id === dimensionAngularLines[0] && entity.type === 'line',
    );
    const second = entities.find(
      (entity): entity is Extract<GeometryEntityData, { type: 'line' }> =>
        entity.id === dimensionAngularLines[1] && entity.type === 'line',
    );
    if (!first || !second) return null;
    const center = lineIntersection(
      first.start,
      first.end,
      second.start,
      second.end,
    );
    if (!center) return null;
    return {
      id,
      type: 'dimension_angular',
      layerId,
      line1EntityId: first.id,
      line2EntityId: second.id,
      arcRadius: Math.max(
        1,
        distanceOverride ?? Math.hypot(place.x - center.x, place.y - center.y),
      ),
    };
  }
  return null;
}
