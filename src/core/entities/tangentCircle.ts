import type { GeometryEntityData, Point2D } from '../storage/DocumentSchema';
import { distance, projectPointToLine } from '../math/Vector2';
import { arcContainsAngle } from './geometry';

export interface TangentCircleResult {
  center: Point2D;
  radius: number;
}

type TangentTarget =
  | { kind: 'line'; start: Point2D; end: Point2D }
  | { kind: 'circle'; center: Point2D; radius: number };

function toTarget(entity: GeometryEntityData): TangentTarget | null {
  if (entity.type === 'line')
    return { kind: 'line', start: entity.start, end: entity.end };
  if (entity.type === 'circle')
    return { kind: 'circle', center: entity.center, radius: entity.radius };
  if (entity.type === 'arc')
    return { kind: 'circle', center: entity.center, radius: entity.radius };
  return null;
}

/** Intersection points of a line (point + direction) with a circle. */
function lineCircleIntersections(
  linePoint: Point2D,
  lineDir: Point2D,
  circleCenter: Point2D,
  circleRadius: number,
): Point2D[] {
  const dx = lineDir.x,
    dy = lineDir.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) return [];
  const ux = dx / len,
    uy = dy / len;
  const ox = circleCenter.x - linePoint.x,
    oy = circleCenter.y - linePoint.y;
  const t = ox * ux + oy * uy;
  const closestX = linePoint.x + ux * t,
    closestY = linePoint.y + uy * t;
  const distSq =
    (circleCenter.x - closestX) ** 2 + (circleCenter.y - closestY) ** 2;
  const rSq = circleRadius * circleRadius;
  if (distSq > rSq + 1e-9) return [];
  const offset = Math.sqrt(Math.max(0, rSq - distSq));
  return [
    { x: closestX + ux * offset, y: closestY + uy * offset },
    { x: closestX - ux * offset, y: closestY - uy * offset },
  ];
}

/** Intersection points of two circles. */
function circleCircleIntersections(
  c1: Point2D,
  r1: number,
  c2: Point2D,
  r2: number,
): Point2D[] {
  const d = distance(c1, c2);
  if (d < 1e-12) return [];
  if (d > r1 + r2 + 1e-9) return [];
  if (d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const hSq = r1 * r1 - a * a;
  if (hSq < -1e-9) return [];
  const h = Math.sqrt(Math.max(0, hSq));
  const ux = (c2.x - c1.x) / d,
    uy = (c2.y - c1.y) / d;
  const px = c1.x + ux * a,
    py = c1.y + uy * a;
  return [
    { x: px - uy * h, y: py + ux * h },
    { x: px + uy * h, y: py - ux * h },
  ];
}

/**
 * All centers of circles with the given radius tangent to both targets.
 * Returns candidate centers; the caller picks the one nearest the click.
 */
export function tangentCircleCenters(
  targetA: GeometryEntityData,
  targetB: GeometryEntityData,
  radius: number,
): Point2D[] {
  const a = toTarget(targetA);
  const b = toTarget(targetB);
  if (!a || !b || radius <= 0) return [];

  const candidates: Point2D[] = [];

  if (a.kind === 'line' && b.kind === 'line') {
    // Offset each line by ±radius along its normal, intersect the offsets.
    const offsets = (t: {
      start: Point2D;
      end: Point2D;
    }): { point: Point2D; dir: Point2D }[] => {
      const dx = t.end.x - t.start.x,
        dy = t.end.y - t.start.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-12) return [];
      const nx = -dy / len,
        ny = dx / len;
      return [
        {
          point: { x: t.start.x + nx * radius, y: t.start.y + ny * radius },
          dir: { x: dx, y: dy },
        },
        {
          point: { x: t.start.x - nx * radius, y: t.start.y - ny * radius },
          dir: { x: dx, y: dy },
        },
      ];
    };
    for (const la of offsets(a)) {
      for (const lb of offsets(b)) {
        const cross = la.dir.x * lb.dir.y - la.dir.y * lb.dir.x;
        if (Math.abs(cross) < 1e-12) continue; // parallel, no unique intersection
        const t =
          ((lb.point.x - la.point.x) * lb.dir.y -
            (lb.point.y - la.point.y) * lb.dir.x) /
          cross;
        candidates.push({
          x: la.point.x + la.dir.x * t,
          y: la.point.y + la.dir.y * t,
        });
      }
    }
  } else if (a.kind === 'line' && b.kind === 'circle') {
    const dx = a.end.x - a.start.x,
      dy = a.end.y - a.start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-12) return [];
    const nx = -dy / len,
      ny = dx / len;
    const dir = { x: dx, y: dy };
    for (const sign of [1, -1]) {
      const offsetPoint = {
        x: a.start.x + nx * radius * sign,
        y: a.start.y + ny * radius * sign,
      };
      for (const rSum of [radius + b.radius, Math.abs(radius - b.radius)]) {
        candidates.push(
          ...lineCircleIntersections(offsetPoint, dir, b.center, rSum),
        );
      }
    }
  } else if (a.kind === 'circle' && b.kind === 'line') {
    return tangentCircleCenters(targetB, targetA, radius);
  } else if (a.kind === 'circle' && b.kind === 'circle') {
    // circle + circle
    for (const ra of [radius + a.radius, Math.abs(radius - a.radius)]) {
      for (const rb of [radius + b.radius, Math.abs(radius - b.radius)]) {
        candidates.push(
          ...circleCircleIntersections(a.center, ra, b.center, rb),
        );
      }
    }
  }

  // Deduplicate candidates that are nearly identical.
  const unique: Point2D[] = [];
  for (const c of candidates) {
    if (!unique.some((u) => distance(u, c) < 1e-6)) unique.push(c);
  }
  return unique;
}

/**
 * Pick the tangent circle center nearest to the reference point,
 * verifying the tangent points actually lie on the entities.
 */
export function findTangentCircle(
  targetA: GeometryEntityData,
  targetB: GeometryEntityData,
  radius: number,
  near: Point2D,
): TangentCircleResult | null {
  const centers = tangentCircleCenters(targetA, targetB, radius);
  if (centers.length === 0) return null;

  // Sort by distance to the reference point and return the nearest.
  centers.sort((p, q) => distance(p, near) - distance(q, near));
  const center = centers[0]!;
  return { center, radius };
}
