import type {
  ArcEntityData,
  GeometryEntityData,
  Point2D,
} from '../storage/DocumentSchema';
import { rectangleCorners } from '../entities/geometry';
import { distance } from '../math/Vector2';

/** Start or end point of an arc entity. */
function arcEndpoint(arc: ArcEntityData, angle: number): Point2D {
  return {
    x: arc.center.x + Math.cos(angle) * arc.radius,
    y: arc.center.y + Math.sin(angle) * arc.radius,
  };
}

/** Points where an entity ends or vertices meet; circles/ellipses have none. */
function entityEndpoints(entity: GeometryEntityData): Point2D[] {
  if (entity.type === 'line') return [entity.start, entity.end];
  if (entity.type === 'arc')
    return [
      arcEndpoint(entity, entity.startAngle),
      arcEndpoint(entity, entity.endAngle),
    ];
  if (entity.type === 'polyline') return entity.vertices;
  if (entity.type === 'rectangle')
    return rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
  return [];
}

/**
 * Finds a previous corner treatment bridging `firstPoint` and `secondPoint`:
 * a line (chamfer) or arc (fillet) created by the corner tools (tagged
 * `cornerConnector`), excluding `excludeIds`, whose two endpoints coincide
 * with them. Fillet and chamfer remove it so treating a corner that was
 * already chamfered or filleted replaces the old treatment instead of
 * leaving it over. Untagged entities are never matched: a user-drawn line
 * bridging the same points is not a treatment and must not be deleted.
 * Connectors from older files carry no tag and are left in place.
 * Returns null when nothing matches.
 */
export function cornerConnector(
  entities: readonly GeometryEntityData[],
  firstPoint: Point2D,
  secondPoint: Point2D,
  excludeIds: readonly string[],
): GeometryEntityData | null {
  const near = (a: Point2D, b: Point2D) => distance(a, b) <= 1e-6;
  for (const entity of entities) {
    if (excludeIds.includes(entity.id)) continue;
    if (entity.type !== 'line' && entity.type !== 'arc') continue;
    if (entity.cornerConnector !== true) continue;
    const [a, b]: [Point2D, Point2D] =
      entity.type === 'line'
        ? [entity.start, entity.end]
        : [
            arcEndpoint(entity, entity.startAngle),
            arcEndpoint(entity, entity.endAngle),
          ];
    if (
      (near(a, firstPoint) && near(b, secondPoint)) ||
      (near(a, secondPoint) && near(b, firstPoint))
    )
      return entity;
  }
  return null;
}

/**
 * Whether `entity` is a corner bridge: a line or arc whose both endpoints
 * coincide with endpoints of other entities, like a chamfer line or fillet
 * arc left by a previous corner treatment. Tool picks prefer the edges under
 * such a bridge so re-treating a corner replaces it instead of hitting it.
 */
export function isCornerBridge(
  entity: GeometryEntityData,
  others: readonly GeometryEntityData[],
): boolean {
  if (entity.type !== 'line' && entity.type !== 'arc') return false;
  const endpoints = entityEndpoints(entity);
  return endpoints.every((point) =>
    others.some(
      (other) =>
        other.id !== entity.id &&
        entityEndpoints(other).some(
          (candidate) => distance(candidate, point) <= 1e-6,
        ),
    ),
  );
}
