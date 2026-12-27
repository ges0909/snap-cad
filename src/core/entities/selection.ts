import type {
  ArcEntityData,
  CircleEntityData,
  DimensionEntityData,
  EllipseEntityData,
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  Point2D,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import {
  angle,
  cross,
  distance,
  dot,
  EPSILON,
  lengthSquared,
  scale,
  segmentCircleIntersections,
  segmentIntersection,
  subtract,
  type Vector2,
} from '../math/Vector2';
import {
  arcContainsAngle,
  entityPoints,
  point,
  rectangleCorners,
} from './geometry';
import { isClosedBoundary, isHatchSelectable } from './hatch';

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

/** True when every point of the finite segment is inside or on the polygon. */
function segmentEnclosedByPolygon(
  a: Vector2,
  b: Vector2,
  polygon: readonly Vector2[],
): boolean {
  if (!pointInUsablePolygon(a, polygon) || !pointInUsablePolygon(b, polygon))
    return false;
  const direction = subtract(b, a);
  const lengthSq = lengthSquared(direction);
  if (lengthSq <= EPSILON) return true;
  const cuts = [0, 1];
  const addCut = (p: Vector2) => {
    const t = dot(subtract(p, a), direction) / lengthSq;
    if (t >= -EPSILON && t <= 1 + EPSILON)
      cuts.push(Math.max(0, Math.min(1, t)));
  };
  for (let index = 0; index < polygon.length; index++) {
    const c = polygon[index]!;
    const d = polygon[(index + 1) % polygon.length]!;
    const hit = segmentIntersection(a, b, c, d);
    if (hit) addCut(hit);
    // Collinear overlaps have no single segmentIntersection. Their endpoints
    // still delimit the intervals whose midpoints decide inside versus outside.
    if (pointOnSegment(c, a, b)) addCut(c);
    if (pointOnSegment(d, a, b)) addCut(d);
  }
  cuts.sort((first, second) => first - second);
  let previous = cuts[0]!;
  for (const cut of cuts.slice(1)) {
    if (Math.abs(cut - previous) <= EPSILON) continue;
    const middle = (previous + cut) / 2;
    if (
      !pointInUsablePolygon(
        {
          x: a.x + direction.x * middle,
          y: a.y + direction.y * middle,
        },
        polygon,
      )
    )
      return false;
    previous = cut;
  }
  return true;
}

function chainEnclosedByPolygon(
  vertices: readonly Vector2[],
  closed: boolean,
  polygon: readonly Vector2[],
): boolean {
  if (vertices.length === 0) return false;
  if (vertices.length === 1) return pointInUsablePolygon(vertices[0]!, polygon);
  const segments = closed ? vertices.length : vertices.length - 1;
  for (let index = 0; index < segments; index++) {
    if (
      !segmentEnclosedByPolygon(
        vertices[index]!,
        vertices[(index + 1) % vertices.length]!,
        polygon,
      )
    )
      return false;
  }
  return true;
}

type CurvedEntity = CircleEntityData | ArcEntityData | EllipseEntityData;

/**
 * Exact curve enclosure after an affine transform to a unit circle. Polygon
 * edges stay straight under that transform. Intersection angles split the
 * curve into intervals; one midpoint per interval decides its inside state.
 */
function curveEnclosedByPolygon(
  entity: CurvedEntity,
  polygon: readonly Vector2[],
): boolean {
  const TAU = Math.PI * 2;
  const norm = (value: number) => ((value % TAU) + TAU) % TAU;
  let toLocal: (p: Vector2) => Vector2;
  let start = 0;
  let sweep = TAU;
  let sign = 1;
  if (entity.type === 'ellipse') {
    if (entity.radiusX <= EPSILON || entity.radiusY <= EPSILON) {
      // Valid positive radii may be below EPSILON. A vanishing minor axis is
      // the major-axis segment within the same tolerance; a vanishing major
      // axis is just the center point.
      const center = point(entity.center);
      const majorRadius = Math.max(entity.radiusX, entity.radiusY);
      if (majorRadius <= EPSILON) return pointInUsablePolygon(center, polygon);
      const rotation = entity.rotation ?? 0;
      const alongX = entity.radiusX >= entity.radiusY;
      const axis = alongX
        ? {
            x: Math.cos(rotation) * majorRadius,
            y: Math.sin(rotation) * majorRadius,
          }
        : {
            x: -Math.sin(rotation) * majorRadius,
            y: Math.cos(rotation) * majorRadius,
          };
      return segmentEnclosedByPolygon(
        { x: center.x - axis.x, y: center.y - axis.y },
        { x: center.x + axis.x, y: center.y + axis.y },
        polygon,
      );
    }
    toLocal = (p) => ellipseLocal(p, entity);
  } else {
    if (entity.radius <= EPSILON)
      return pointInUsablePolygon(point(entity.center), polygon);
    toLocal = (p) =>
      scale(subtract(p, point(entity.center)), 1 / entity.radius);
    if (entity.type === 'arc') {
      const counterClockwise = entity.counterClockwise !== false;
      start = entity.startAngle;
      sweep = counterClockwise
        ? norm(entity.endAngle - entity.startAngle)
        : norm(entity.startAngle - entity.endAngle);
      if (sweep <= EPSILON) return false;
      sign = counterClockwise ? 1 : -1;
    }
  }
  const localPolygon = polygon.map(toLocal);
  const atOffset = (offset: number): Vector2 => {
    const radians = start + sign * offset;
    return { x: Math.cos(radians), y: Math.sin(radians) };
  };
  if (
    !pointInUsablePolygon(atOffset(0), localPolygon) ||
    !pointInUsablePolygon(atOffset(sweep), localPolygon)
  )
    return false;
  const cuts = [0, sweep];
  for (let index = 0; index < localPolygon.length; index++) {
    const hits = segmentCircleIntersections(
      localPolygon[index]!,
      localPolygon[(index + 1) % localPolygon.length]!,
      { x: 0, y: 0 },
      1,
    );
    for (const hit of hits) {
      const hitAngle = angle(hit);
      const offset =
        sign === 1 ? norm(hitAngle - start) : norm(start - hitAngle);
      if (offset >= -EPSILON && offset <= sweep + EPSILON)
        cuts.push(Math.max(0, Math.min(sweep, offset)));
    }
  }
  cuts.sort((first, second) => first - second);
  let previous = cuts[0]!;
  for (const cut of cuts.slice(1)) {
    if (Math.abs(cut - previous) <= EPSILON) continue;
    if (!pointInUsablePolygon(atOffset((previous + cut) / 2), localPolygon))
      return false;
    previous = cut;
  }
  return true;
}

function entityEnclosedByPolygon(
  entity: GeometryEntityData,
  polygon: readonly Vector2[],
): boolean {
  if (entity.type === 'line')
    return chainEnclosedByPolygon(
      [point(entity.start), point(entity.end)],
      false,
      polygon,
    );
  if (entity.type === 'polyline')
    return chainEnclosedByPolygon(
      entity.vertices.map(point),
      entity.closed,
      polygon,
    );
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    return chainEnclosedByPolygon(corners, true, polygon);
  }
  return curveEnclosedByPolygon(entity, polygon);
}

/**
 * Ids whose complete geometry is inside or on the selection polygon, in
 * document order. Layer, line-style and predicate filtering matches segment
 * selection. Dimensions and hatches are handled separately by the UI.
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
    if (entityEnclosedByPolygon(entity, vertices)) ids.push(entity.id);
  }
  return ids;
}

/**
 * Ids of hatches whose every boundary is completely inside or on the polygon,
 * in document order. Filters apply to the hatch itself; boundary geometry is
 * checked without layer, lock, style or mask filtering. Missing, empty and
 * invalid boundaries reject the hatch.
 */
export function hatchesEnclosedByPolygon(
  hatches: readonly HatchEntityData[],
  document: SnapCadDocument,
  polygon: readonly Point2D[],
  predicate: ((hatch: HatchEntityData) => boolean) | null = null,
): string[] {
  const vertices = usablePolygon(polygon);
  if (!vertices) return [];
  const entitiesById = new Map(
    document.entities.map((entity) => [entity.id, entity]),
  );
  const ids: string[] = [];
  for (const hatch of hatches) {
    if (!isHatchSelectable(hatch, document)) continue;
    if (predicate && !predicate(hatch)) continue;
    if (hatch.boundaries.length === 0) continue;
    const boundaries = hatch.boundaries.map((id) => entitiesById.get(id));
    if (
      boundaries.some((entity) => !entity || !isClosedBoundary(entity)) ||
      !boundaries.every((entity) => entityEnclosedByPolygon(entity!, vertices))
    )
      continue;
    ids.push(hatch.id);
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
