import type { ArcEntityData } from '../storage/DocumentSchema';
import {
  add,
  dot,
  EPSILON,
  length,
  normalize,
  scale,
  subtract,
  type Vector2,
} from '../math/Vector2';

const TWO_PI = Math.PI * 2;

/**
 * Tangent arc continuing a chain segment (Graphite Ch. 7, Connected Lines
 * tool, Ctrl/Option modifier): the arc starts at `end`, tangent to the
 * segment previous -> end, and passes through `target`. The center lies on
 * the normal of the segment direction at `end`; the signed radius
 * r = |v|^2 / (2 * (v . n)) with v = target - end and n the left normal of
 * the travel direction picks the side (positive: center left of travel,
 * counterclockwise sweep). Targets behind the chain end produce a
 * correspondingly large sweep, keeping the tangent direction continuous.
 * Returns null for degenerate picks: coincident points, a target on the
 * tangent line (infinite radius) or coincident arc angles.
 */
export function tangentArcFromSegment(
  previous: Vector2,
  end: Vector2,
  target: Vector2,
  layerId: string,
  id: string,
): ArcEntityData | null {
  const direction = subtract(end, previous);
  if (length(direction) <= EPSILON) return null;
  const tangent = normalize(direction);
  const normal = { x: -tangent.y, y: tangent.x };
  const v = subtract(target, end);
  const squaredLength = dot(v, v);
  if (squaredLength <= EPSILON) return null;
  const denominator = 2 * dot(v, normal);
  if (Math.abs(denominator) <= EPSILON) return null;
  const signedRadius = squaredLength / denominator;
  const center = add(end, scale(normal, signedRadius));
  const startAngle = Math.atan2(end.y - center.y, end.x - center.x);
  const endAngle = Math.atan2(target.y - center.y, target.x - center.x);
  const counterClockwise = signedRadius > 0;
  const sweep = counterClockwise
    ? (((endAngle - startAngle) % TWO_PI) + TWO_PI) % TWO_PI
    : (((startAngle - endAngle) % TWO_PI) + TWO_PI) % TWO_PI;
  if (sweep <= EPSILON || TWO_PI - sweep <= EPSILON) return null;
  return {
    id,
    layerId,
    type: 'arc',
    center: { x: center.x, y: center.y },
    radius: Math.abs(signedRadius),
    startAngle,
    endAngle,
    counterClockwise,
  };
}
