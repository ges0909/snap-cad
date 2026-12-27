import type { LineEntityData, Point2D } from '../../storage/DocumentSchema';
import {
  EPSILON,
  dot,
  projectPointToLine,
  subtract,
  type Vector2,
} from '../../math/Vector2';

export interface PerpendicularChainMeasurement {
  /** Unit direction from the baseline start to its end. */
  direction: Vector2;
  /** Baseline normal: direction rotated +90°. */
  normal: Vector2;
  /** Orthogonal projection of the segment end B onto the supporting line. */
  projection: Vector2;
  /** Signed perpendicular coordinate of A: dot(A - baseline.start, normal). */
  hA: number;
  /** Signed perpendicular coordinate of B. */
  hB: number;
  /** Measured value: abs(hB - hA). */
  value: number;
}

/**
 * Measures one chain segment A → B against the current geometry of an
 * independent baseline line. The value is the absolute difference of the
 * signed perpendicular coordinates, not the distance of each point to the
 * baseline. Returns null only for a degenerate baseline.
 */
export function measurePerpendicularChain(
  baseline: LineEntityData,
  a: Point2D,
  b: Point2D,
): PerpendicularChainMeasurement | null {
  const axis = subtract(baseline.end, baseline.start);
  const axisLength = Math.hypot(axis.x, axis.y);
  if (axisLength <= EPSILON) return null;
  const direction = { x: axis.x / axisLength, y: axis.y / axisLength };
  // Exact +90° rotation (same as rotate(direction, π/2), without trig noise).
  const normal = { x: -direction.y, y: direction.x };
  const hA = dot(subtract(a, baseline.start), normal);
  const hB = dot(subtract(b, baseline.start), normal);
  const projection = projectPointToLine(b, baseline.start, baseline.end);
  return {
    direction,
    normal,
    projection,
    hA,
    hB,
    value: Math.abs(hB - hA),
  };
}

/**
 * Signed offset along the baseline for one chain segment. The first segment
 * fixes the sign once from base → projection (zero along the baseline takes
 * the positive side); every later segment reuses the fixed offset, so a
 * reversal of the perpendicular direction never changes it. There is no
 * stacking: the magnitude is always the converted 10 mm spacing.
 */
export function perpendicularChainOffset(
  base: Point2D,
  projection: Point2D,
  spacing: number,
  direction: Vector2,
  fixedOffset: number | null,
): number {
  if (fixedOffset !== null) return fixedOffset;
  const along = dot(subtract(projection, base), direction);
  return (along < 0 ? -1 : 1) * spacing;
}
