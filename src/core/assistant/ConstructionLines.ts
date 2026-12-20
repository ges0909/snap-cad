import { fromAngle, lineIntersection, type Vector2 } from '../math/Vector2';
import { ADDITIONAL_SNAP_ANGLES, SNAP_ANGLES, type ConstructionLine, type WakePoint } from './SnapTypes';

export function projectConstructionLines(wakePoints: readonly WakePoint[], anchor?: Vector2): ConstructionLine[] {
  const active = wakePoints.flatMap(wake => SNAP_ANGLES.map(angle => ({
    id: `${wake.id}:${angle}`,
    origin: wake.point,
    direction: fromAngle(angle),
    angle,
    wakePointId: wake.id,
  })));
  if (!anchor) return active;
  return [...active, ...SNAP_ANGLES.map(angle => ({
    id: `anchor:${angle}`,
    origin: anchor,
    direction: fromAngle(angle),
    angle,
    wakePointId: 'anchor',
  })), ...ADDITIONAL_SNAP_ANGLES.map(angle => ({
    id: `anchor:${angle}`,
    origin: anchor,
    direction: fromAngle(angle),
    angle,
    wakePointId: 'anchor',
  }))];
}

export function constructionLineIntersection(a: ConstructionLine, b: ConstructionLine): Vector2 | null {
  const aEnd = { x: a.origin.x + a.direction.x, y: a.origin.y + a.direction.y };
  const bEnd = { x: b.origin.x + b.direction.x, y: b.origin.y + b.direction.y };
  return lineIntersection(a.origin, aEnd, b.origin, bEnd);
}
