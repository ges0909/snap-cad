import type { LineEntityData, Point2D } from '../../storage/DocumentSchema';
import {
  EPSILON,
  distance,
  dot,
  projectPointToLine,
  subtract,
  type Vector2,
} from '../../math/Vector2';

export interface PerpendicularBaselineMeasurement {
  /** Unit direction from the baseline start to its end. */
  direction: Vector2;
  /** Orthogonal projection onto the baseline's supporting line. */
  projection: Vector2;
  /** Absolute distance from the target to the supporting line. */
  distance: number;
}

/** Measures a target against the current geometry of an independent line. */
export function measurePerpendicularBaseline(
  baseline: LineEntityData,
  target: Point2D,
): PerpendicularBaselineMeasurement | null {
  const axis = subtract(baseline.end, baseline.start);
  const axisLength = Math.hypot(axis.x, axis.y);
  if (axisLength <= EPSILON) return null;
  const direction = { x: axis.x / axisLength, y: axis.y / axisLength };
  const projection = projectPointToLine(target, baseline.start, baseline.end);
  return {
    direction,
    projection,
    distance: distance(target, projection),
  };
}

/**
 * Returns the signed stack offset along the baseline. The sign is determined
 * once from base → projection; zero along the baseline takes the positive side.
 * The returned scalar is stored on the dimension and is not recomputed later.
 */
export function perpendicularBaselineOffset(
  base: Point2D,
  projection: Point2D,
  stackIndex: number,
  spacing: number,
  direction: Vector2,
): number {
  const along = dot(subtract(projection, base), direction);
  return (along < 0 ? -1 : 1) * spacing * (stackIndex + 1);
}
