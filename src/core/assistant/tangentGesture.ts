import type { Point2D } from '../storage/DocumentSchema';

/** Direction a line drag locks to after starting on a circle or arc. */
export interface GestureConstraint {
  type: 'tangent' | 'perpendicular';
  origin: Point2D;
  direction: Point2D;
  entityId: string;
}

export interface TangentGestureStart {
  point: Point2D; // on the curve
  center: Point2D;
  entityId: string;
}

// Within 22.5° of the tangent or the radius the drag locks to it.
const LOCK_THRESHOLD = Math.cos(Math.PI / 8);

/**
 * Tangent or perpendicular constraint for a drag from `start.point` to `world`,
 * or null while the drag is shorter than `minDragLength` or points elsewhere.
 */
export function tangentGestureConstraint(
  start: TangentGestureStart,
  world: Point2D,
  minDragLength: number,
): GestureConstraint | null {
  const drag = { x: world.x - start.point.x, y: world.y - start.point.y };
  const dragLength = Math.hypot(drag.x, drag.y);
  const radial = {
    x: start.point.x - start.center.x,
    y: start.point.y - start.center.y,
  };
  const radialLength = Math.hypot(radial.x, radial.y);
  if (dragLength <= minDragLength || radialLength <= 0) return null;
  const dragUnit = { x: drag.x / dragLength, y: drag.y / dragLength };
  const radialUnit = { x: radial.x / radialLength, y: radial.y / radialLength };
  const radialAlignment = Math.abs(
    dragUnit.x * radialUnit.x + dragUnit.y * radialUnit.y,
  );
  const tangentAlignment = Math.abs(
    dragUnit.x * -radialUnit.y + dragUnit.y * radialUnit.x,
  );
  if (tangentAlignment >= LOCK_THRESHOLD)
    return {
      type: 'tangent',
      origin: start.point,
      direction: { x: -radialUnit.y, y: radialUnit.x },
      entityId: start.entityId,
    };
  if (radialAlignment >= LOCK_THRESHOLD)
    return {
      type: 'perpendicular',
      origin: start.point,
      direction: radialUnit,
      entityId: start.entityId,
    };
  return null;
}
