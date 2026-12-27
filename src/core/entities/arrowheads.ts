import type {
  ArcEntityData,
  LineEntityData,
  Point2D,
} from '../storage/DocumentSchema';
import { EPSILON, normalize, scale, type Vector2 } from '../math/Vector2';

/**
 * Basic arrowheads (Graphite Ch. 11): a filled triangle at the start and/or
 * end of a line or circular arc. The tip sits on the endpoint and points
 * outward along the tangent; the base lies inside the entity body. Dimensions
 * keep their own terminators and never use these triangles.
 */

/** Fallback base width for hand-edited files that set an arrow without one. */
export const DEFAULT_ARROWHEAD_WIDTH = 2;

/** Triangle length as a multiple of the base width. */
const LENGTH_FACTOR = 2;

export interface ArrowheadTriangle {
  tip: Point2D;
  baseLeft: Point2D;
  baseRight: Point2D;
}

export interface EntityArrowheads {
  start?: ArrowheadTriangle;
  end?: ArrowheadTriangle;
}

/** Filled triangle with its tip at `tip`, pointing along unit `direction`. */
function triangle(
  tip: Vector2,
  direction: Vector2,
  width: number,
): ArrowheadTriangle {
  const base = scale(direction, -width * LENGTH_FACTOR);
  const half = scale({ x: -direction.y, y: direction.x }, width / 2);
  const center = { x: tip.x + base.x, y: tip.y + base.y };
  return {
    tip,
    baseLeft: { x: center.x + half.x, y: center.y + half.y },
    baseRight: { x: center.x - half.x, y: center.y - half.y },
  };
}

/**
 * World-space arrowhead triangles of a line or arc, or an empty result when
 * the entity carries no arrowheads. Arc heads follow the tangent at
 * startAngle/endAngle, respecting counterClockwise.
 */
export function arrowheadTriangles(
  entity: LineEntityData | ArcEntityData,
): EntityArrowheads {
  if (!entity.arrowStart && !entity.arrowEnd) return {};
  const width = entity.arrowWidth ?? DEFAULT_ARROWHEAD_WIDTH;
  if (entity.type === 'line') {
    const dx = entity.end.x - entity.start.x;
    const dy = entity.end.y - entity.start.y;
    if (Math.hypot(dx, dy) <= EPSILON) return {};
    const forward = normalize({ x: dx, y: dy });
    return {
      ...(entity.arrowStart
        ? { start: triangle(entity.start, scale(forward, -1), width) }
        : {}),
      ...(entity.arrowEnd ? { end: triangle(entity.end, forward, width) } : {}),
    };
  }
  const counterClockwise = entity.counterClockwise !== false;
  const pointAt = (radians: number): Vector2 => ({
    x: entity.center.x + Math.cos(radians) * entity.radius,
    y: entity.center.y + Math.sin(radians) * entity.radius,
  });
  // Travel direction along the arc at `radians` (derivative of pointAt).
  const travelAt = (radians: number): Vector2 =>
    counterClockwise
      ? { x: -Math.sin(radians), y: Math.cos(radians) }
      : { x: Math.sin(radians), y: -Math.cos(radians) };
  return {
    ...(entity.arrowStart
      ? {
          start: triangle(
            pointAt(entity.startAngle),
            scale(travelAt(entity.startAngle), -1),
            width,
          ),
        }
      : {}),
    ...(entity.arrowEnd
      ? {
          end: triangle(
            pointAt(entity.endAngle),
            travelAt(entity.endAngle),
            width,
          ),
        }
      : {}),
  };
}
