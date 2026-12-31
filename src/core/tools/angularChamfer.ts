import type { LineEntityData, Point2D } from '../storage/DocumentSchema';
import {
  EPSILON,
  add,
  dot,
  lengthSquared,
  lineIntersection,
  scale,
  subtract,
  type Vector2,
} from '../math/Vector2';
import { pickedSide, trimToPoint } from './fillet';

export const DEFAULT_ANGULAR_CHAMFER_ANGLE = 45;

type AngularChamferFailure =
  'parallel' | 'invalidDistance' | 'invalidAngle' | 'degenerate' | 'tooLarge';

type AngularChamferOutcome =
  | {
      ok: true;
      first: LineEntityData;
      second: LineEntityData;
      chamfer: LineEntityData;
      /** Previous positions of the moved (corner-side) endpoints. */
      cornerEnds: [Point2D, Point2D];
    }
  | { ok: false; reason: AngularChamferFailure };

/**
 * Angular chamfer (Graphite 10-3) for two independent lines. `distance` is
 * measured from the supporting-line intersection along the picked side of the
 * SECOND line. `angleDegrees` is the triangle angle between the chamfer and
 * that second line, so pick order is significant. Both lines are trimmed or
 * extended to the computed points and a straight chamfer is created on
 * `layerId`. Ids, layers and styles of the inputs are preserved. With
 * `noTrim` (Graphite Ctrl/Option = No trim) the lines keep their full length
 * and only the chamfer line is created; `cornerEnds` then holds the chamfer
 * points so a previous connector bridging them is still replaced.
 */
export function angularChamferLinePair(
  first: LineEntityData,
  firstPick: Vector2,
  second: LineEntityData,
  secondPick: Vector2,
  chamferDistance: number,
  angleDegrees: number,
  layerId: string,
  createId: () => string,
  noTrim = false,
): AngularChamferOutcome {
  if (!Number.isFinite(chamferDistance) || chamferDistance <= 0)
    return { ok: false, reason: 'invalidDistance' };
  if (
    !Number.isFinite(angleDegrees) ||
    angleDegrees <= 0 ||
    angleDegrees >= 180
  )
    return { ok: false, reason: 'invalidAngle' };
  if (
    lengthSquared(subtract(first.end, first.start)) <= EPSILON ||
    lengthSquared(subtract(second.end, second.start)) <= EPSILON
  )
    return { ok: false, reason: 'degenerate' };
  const corner = lineIntersection(
    first.start,
    first.end,
    second.start,
    second.end,
  );
  if (!corner) return { ok: false, reason: 'parallel' };
  const firstDirection = pickedSide(first, firstPick, corner);
  const secondDirection = pickedSide(second, secondPick, corner);
  if (!firstDirection || !secondDirection)
    return { ok: false, reason: 'degenerate' };

  const cosCorner = Math.max(
    -1,
    Math.min(1, dot(firstDirection, secondDirection)),
  );
  const cornerAngle = Math.acos(cosCorner);
  if (cornerAngle <= EPSILON || Math.PI - cornerAngle <= EPSILON)
    return { ok: false, reason: 'degenerate' };
  const angle = (angleDegrees * Math.PI) / 180;
  const denominator = Math.sin(cornerAngle + angle);
  if (
    angle <= EPSILON ||
    cornerAngle + angle >= Math.PI ||
    Math.abs(denominator) <= EPSILON
  )
    return { ok: false, reason: 'invalidAngle' };

  // Law of sines for corner C, first point A and second point B:
  // |CA| / sin(angle at B) = |CB| / sin(angle at A), and the angle at A is
  // pi - cornerAngle - angle. Thus |CA| = d*sin(angle)/sin(cornerAngle+angle).
  const firstDistance = (chamferDistance * Math.sin(angle)) / denominator;
  if (!Number.isFinite(firstDistance) || firstDistance <= 0)
    return { ok: false, reason: 'invalidAngle' };
  const firstPoint = add(corner, scale(firstDirection, firstDistance));
  const secondPoint = add(corner, scale(secondDirection, chamferDistance));
  if (
    !Number.isFinite(firstPoint.x) ||
    !Number.isFinite(firstPoint.y) ||
    !Number.isFinite(secondPoint.x) ||
    !Number.isFinite(secondPoint.y)
  )
    return { ok: false, reason: 'degenerate' };

  // The chamfer points must not reach past the far endpoint on the picked
  // rays (same guard as chamfer/fillet and cornerTrimLinePair), or the moved
  // endpoint crosses the stationary one and the line flips.
  const reachesFarEndpoint = (
    line: LineEntityData,
    direction: Vector2,
    distance: number,
  ): boolean => {
    const startSide = dot(subtract(line.start, corner), direction);
    const endSide = dot(subtract(line.end, corner), direction);
    return distance >= Math.max(startSide, endSide);
  };
  if (
    reachesFarEndpoint(first, firstDirection, firstDistance) ||
    reachesFarEndpoint(second, secondDirection, chamferDistance)
  )
    return { ok: false, reason: 'tooLarge' };

  if (noTrim) {
    return {
      ok: true,
      first,
      second,
      chamfer: {
        id: createId(),
        layerId,
        type: 'line',
        start: { x: firstPoint.x, y: firstPoint.y },
        end: { x: secondPoint.x, y: secondPoint.y },
        cornerConnector: true,
      },
      cornerEnds: [firstPoint, secondPoint],
    };
  }
  const firstTrim = trimToPoint(first, corner, firstDirection, firstPoint);
  const secondTrim = trimToPoint(second, corner, secondDirection, secondPoint);
  return {
    ok: true,
    first: firstTrim.line,
    second: secondTrim.line,
    chamfer: {
      id: createId(),
      layerId,
      type: 'line',
      start: { x: firstPoint.x, y: firstPoint.y },
      end: { x: secondPoint.x, y: secondPoint.y },
      cornerConnector: true,
    },
    cornerEnds: [firstTrim.previous, secondTrim.previous],
  };
}
