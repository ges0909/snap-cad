import { fromAngle, lineIntersection, type Vector2 } from '../math/Vector2';
import {
  ADDITIONAL_SNAP_ANGLES,
  SNAP_ANGLES,
  type ConstructionLine,
  type WakePoint,
} from './SnapTypes';

// Exact-value dedupe: overlapping angle lists would otherwise produce
// duplicate guide ids (e.g. a hovered edge parallel to a base angle, or
// base and additional anchor angles that coincide).
const uniqueAngles = (angles: readonly number[]): number[] => [
  ...new Set(angles),
];

export function projectConstructionLines(
  wakePoints: readonly WakePoint[],
  anchor?: Vector2,
  baseAngles: readonly number[] = SNAP_ANGLES,
  additionalAnchorAngles: readonly number[] = ADDITIONAL_SNAP_ANGLES,
): ConstructionLine[] {
  const active = wakePoints.flatMap((wake) => {
    // Besides the base angles, infer guides parallel and perpendicular to the hovered edge.
    const angles =
      wake.angle === undefined
        ? uniqueAngles(baseAngles)
        : uniqueAngles([...baseAngles, wake.angle, wake.angle + Math.PI / 2]);
    return angles.map((angle) => ({
      id: `${wake.id}:${angle}`,
      origin: wake.point,
      direction: fromAngle(angle),
      angle,
      wakePointId: wake.id,
    }));
  });
  if (!anchor) return active;
  return [
    ...active,
    ...uniqueAngles([...baseAngles, ...additionalAnchorAngles]).map(
      (angle) => ({
        id: `anchor:${angle}`,
        origin: anchor,
        direction: fromAngle(angle),
        angle,
        wakePointId: 'anchor',
      }),
    ),
  ];
}

export function constructionLineIntersection(
  a: ConstructionLine,
  b: ConstructionLine,
): Vector2 | null {
  const aEnd = { x: a.origin.x + a.direction.x, y: a.origin.y + a.direction.y };
  const bEnd = { x: b.origin.x + b.direction.x, y: b.origin.y + b.direction.y };
  return lineIntersection(a.origin, aEnd, b.origin, bEnd);
}

/**
 * Parses a semicolon-separated degree string (the baseAngles/additionalAngles
 * drawing settings) into radians. Returns null for empty or invalid input.
 * Moved here from PermanentConstruction: it serves the drafting-assistant
 * angle guides, not the removed permanent construction lines.
 */
export function parseConstructionAngles(input: string): number[] | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(';').map((part) => part.trim());
  const angles: number[] = [];
  for (const part of parts) {
    if (part === '') return null;
    const value = Number(part);
    if (!Number.isFinite(value)) return null;
    angles.push((value * Math.PI) / 180);
  }
  return angles.length > 0 ? angles : null;
}
