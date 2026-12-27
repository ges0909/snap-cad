import type {
  DimensionEntityData,
  EllipseEntityData,
  GeometryEntityData,
  LayerData,
  Point2D,
} from '../storage/DocumentSchema';
import {
  angle,
  cross,
  distance,
  dot,
  EPSILON,
  lengthSquared,
  segmentCircleIntersections,
  segmentIntersection,
  subtract,
  type Vector2,
} from '../math/Vector2';
import {
  arcContainsAngle,
  entityBounds,
  entityPoints,
  point,
  rectangleCorners,
} from './geometry';

interface SelectedPoint {
  entityId: string;
  index: number;
}

/**
 * Control points inside the world rectangle a-b on visible, unlocked layers
 * and unlocked entities, appended to `existing` without duplicates.
 */
export function pointsInArea(
  entities: readonly GeometryEntityData[],
  layers: readonly LayerData[],
  a: Point2D,
  b: Point2D,
  existing: readonly SelectedPoint[] = [],
  predicate: ((entity: GeometryEntityData) => boolean) | null = null,
): SelectedPoint[] {
  const minX = Math.min(a.x, b.x),
    maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y),
    maxY = Math.max(a.y, b.y);
  const found = [...existing];
  for (const entity of entities) {
    const layer = layers.find((candidate) => candidate.id === entity.layerId);
    if (
      !layer?.visible ||
      layer.locked ||
      entity.locked ||
      (predicate && !predicate(entity))
    )
      continue;
    for (const { index, point } of entityPoints(entity)) {
      if (
        point.x >= minX &&
        point.x <= maxX &&
        point.y >= minY &&
        point.y <= maxY &&
        !found.some(
          (selected) =>
            selected.entityId === entity.id && selected.index === index,
        )
      ) {
        found.push({ entityId: entity.id, index });
      }
    }
  }
  return found;
}

/** True when `p` lies on the finite segment start-end (within EPSILON). */
function pointOnSegment(p: Vector2, start: Vector2, end: Vector2): boolean {
  const magnitude = Math.max(
    1,
    Math.abs(p.x),
    Math.abs(p.y),
    Math.abs(start.x),
    Math.abs(start.y),
    Math.abs(end.x),
    Math.abs(end.y),
  );
  const tolerance = Math.max(EPSILON, 16 * Number.EPSILON * magnitude);
  const direction = subtract(end, start);
  const lengthSq = lengthSquared(direction);
  if (lengthSq <= EPSILON) return distance(p, start) <= tolerance;
  const relative = subtract(p, start);
  // |cross| / |direction| is the perpendicular distance from the line.
  if (Math.abs(cross(direction, relative)) > tolerance * Math.sqrt(lengthSq))
    return false;
  const t = dot(relative, direction) / lengthSq;
  const tTolerance = tolerance / Math.sqrt(lengthSq);
  return t >= -tTolerance && t <= 1 + tTolerance;
}

/**
 * True when the finite segments share at least one point. Unlike
 * segmentIntersection alone this also catches endpoint touch on parallel
 * segments and collinear overlap.
 */
function segmentsIntersect(
  a1: Vector2,
  a2: Vector2,
  b1: Vector2,
  b2: Vector2,
): boolean {
  if (segmentIntersection(a1, a2, b1, b2)) return true;
  return (
    pointOnSegment(a1, b1, b2) ||
    pointOnSegment(a2, b1, b2) ||
    pointOnSegment(b1, a1, a2) ||
    pointOnSegment(b2, a1, a2)
  );
}

/** Maps a world point into normalized ellipse-local coordinates (unit circle). */
function ellipseLocal(p: Vector2, entity: EllipseEntityData): Vector2 {
  const rotation = entity.rotation ?? 0;
  const cos = Math.cos(rotation),
    sin = Math.sin(rotation);
  const dx = p.x - entity.center.x,
    dy = p.y - entity.center.y;
  return {
    x: (dx * cos + dy * sin) / entity.radiusX,
    y: (-dx * sin + dy * cos) / entity.radiusY,
  };
}

/** True when the entity's actual geometry intersects the finite segment a-b. */
function entityIntersectsSegment(
  entity: GeometryEntityData,
  a: Vector2,
  b: Vector2,
): boolean {
  if (entity.type === 'line')
    return segmentsIntersect(a, b, point(entity.start), point(entity.end));
  if (entity.type === 'polyline') {
    const vertices = entity.vertices.map(point);
    for (let index = 1; index < vertices.length; index++) {
      if (segmentsIntersect(a, b, vertices[index - 1]!, vertices[index]!))
        return true;
    }
    return (
      entity.closed &&
      vertices.length > 1 &&
      segmentsIntersect(a, b, vertices[vertices.length - 1]!, vertices[0]!)
    );
  }
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    return corners.some((corner, index) =>
      segmentsIntersect(a, b, corner, corners[(index + 1) % 4]!),
    );
  }
  if (entity.type === 'circle')
    return (
      segmentCircleIntersections(a, b, point(entity.center), entity.radius)
        .length > 0
    );
  if (entity.type === 'arc') {
    const center = point(entity.center);
    return segmentCircleIntersections(a, b, center, entity.radius).some((hit) =>
      arcContainsAngle(
        entity.startAngle,
        entity.endAngle,
        angle(subtract(hit, center)),
        entity.counterClockwise ?? true,
      ),
    );
  }
  // Ellipse: transform the selection segment into normalized local
  // coordinates, where the outline is the unit circle.
  return (
    segmentCircleIntersections(
      ellipseLocal(a, entity),
      ellipseLocal(b, entity),
      { x: 0, y: 0 },
      1,
    ).length > 0
  );
}

function isSelectableEntity(
  entity: GeometryEntityData,
  layers: readonly LayerData[],
  predicate: ((entity: GeometryEntityData) => boolean) | null,
): boolean {
  const layer = layers.find((candidate) => candidate.id === entity.layerId);
  return (
    !!layer?.visible &&
    !layer.locked &&
    (entity.lineStyle ?? layer.lineStyle) !== 'hidden' &&
    (!predicate || predicate(entity))
  );
}

/**
 * Ids of entities whose geometry intersects the finite selection segment
 * start-end, in document order. Selectability mirrors SceneCanvas: only
 * visible, unlocked layers with an effective line style other than 'hidden',
 * plus the optional predicate. A degenerate segment (start == end) behaves
 * as a point and only hits geometry passing through that point.
 */
export function entitiesIntersectingSegment(
  entities: readonly GeometryEntityData[],
  layers: readonly LayerData[],
  start: Point2D,
  end: Point2D,
  predicate: ((entity: GeometryEntityData) => boolean) | null = null,
): string[] {
  const a = point(start),
    b = point(end);
  const ids: string[] = [];
  for (const entity of entities) {
    if (!isSelectableEntity(entity, layers, predicate)) continue;
    if (entityIntersectsSegment(entity, a, b)) ids.push(entity.id);
  }
  return ids;
}

/** Removes repeated adjacent vertices and rejects chains without polygon area. */
function usablePolygon(polygon: readonly Point2D[]): Vector2[] | null {
  const vertices: Vector2[] = [];
  for (const vertex of polygon) {
    const p = point(vertex);
    if (
      vertices.length === 0 ||
      distance(p, vertices[vertices.length - 1]!) > EPSILON
    )
      vertices.push(p);
  }
  if (
    vertices.length > 1 &&
    distance(vertices[0]!, vertices[vertices.length - 1]!) <= EPSILON
  )
    vertices.pop();
  if (vertices.length < 3) return null;
  const origin = vertices[0]!;
  let twiceArea = 0;
  for (let index = 1; index < vertices.length - 1; index++) {
    twiceArea += cross(
      subtract(vertices[index]!, origin),
      subtract(vertices[index + 1]!, origin),
    );
  }
  return Math.abs(twiceArea) <= EPSILON ? null : vertices;
}

/** True when the chain has at least three distinct vertices and non-zero area. */
export function isSelectionPolygonUsable(polygon: readonly Point2D[]): boolean {
  return usablePolygon(polygon) !== null;
}

/** Ray-casting point-in-polygon test; points on an edge or vertex count as inside. */
function pointInUsablePolygon(
  p: Vector2,
  vertices: readonly Vector2[],
): boolean {
  let inside = false;
  for (
    let index = 0, previous = vertices.length - 1;
    index < vertices.length;
    previous = index++
  ) {
    const a = vertices[previous]!,
      b = vertices[index]!;
    if (pointOnSegment(p, a, b)) return true;
    if (a.y > p.y !== b.y > p.y) {
      const crossingX = a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (crossingX > p.x) inside = !inside;
    }
  }
  return inside;
}

/**
 * Ids whose four entityBounds corners are inside or on the selection polygon,
 * in document order. This is deliberately bounds-based, not exact curve
 * enclosure. Layer, line-style and predicate filtering matches segment selection.
 */
export function entitiesEnclosedByPolygon(
  entities: readonly GeometryEntityData[],
  layers: readonly LayerData[],
  polygon: readonly Point2D[],
  predicate: ((entity: GeometryEntityData) => boolean) | null = null,
): string[] {
  const vertices = usablePolygon(polygon);
  if (!vertices) return [];
  const ids: string[] = [];
  for (const entity of entities) {
    if (!isSelectableEntity(entity, layers, predicate)) continue;
    const bounds = entityBounds(entity);
    const corners = [
      { x: bounds.minX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.maxY },
      { x: bounds.minX, y: bounds.maxY },
    ];
    if (corners.every((corner) => pointInUsablePolygon(corner, vertices)))
      ids.push(entity.id);
  }
  return ids;
}

export function computeSelectedGroup(
  entities: GeometryEntityData[],
  selectedIds: string[],
): boolean {
  if (selectedIds.length === 0) return false;
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  const [first, ...rest] = selectedIds.map((id) => byId.get(id)?.groupId);
  // Every selected entity must belong to the same, defined group.
  return first !== undefined && rest.every((groupId) => groupId === first);
}

/** Layer shared by the whole selection, or undefined for empty/mixed selections. */
export function selectedLayerId(
  entities: readonly GeometryEntityData[],
  dimensions: readonly DimensionEntityData[],
  selectedEntityIds: readonly string[],
  selectedDimensionIds: readonly string[],
): string | undefined {
  if (selectedEntityIds.length + selectedDimensionIds.length === 0)
    return undefined;
  const entityIds = new Set(selectedEntityIds);
  const dimensionIds = new Set(selectedDimensionIds);
  const layerIds = new Set<string>();
  for (const entity of entities) {
    if (entityIds.has(entity.id)) layerIds.add(entity.layerId);
  }
  for (const dimension of dimensions) {
    if (dimensionIds.has(dimension.id)) layerIds.add(dimension.layerId);
  }
  if (layerIds.size !== 1) return undefined;
  return [...layerIds][0];
}
