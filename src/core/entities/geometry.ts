import type { GeometryEntityData, Point2D } from '../storage/DocumentSchema';
import { add, fromAngle, rotate, type Vector2 } from '../math/Vector2';

export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }
export const point = (p: Point2D): Vector2 => ({ x: p.x, y: p.y });

export function rectangleCorners(origin: Point2D, width: number, height: number, rotation = 0): Vector2[] {
  return [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) =>
    add(point(origin), rotate({ x: x!, y: y! }, rotation)));
}

export function arcContainsAngle(start: number, end: number, candidate: number, counterClockwise = true): boolean {
  const tau = Math.PI * 2;
  const norm = (value: number) => ((value % tau) + tau) % tau;
  const s = norm(start), e = norm(end), c = norm(candidate);
  return counterClockwise
    ? (norm(e - s) >= norm(c - s) - 1e-9)
    : (norm(s - e) >= norm(s - c) - 1e-9);
}

export function entityBounds(entity: GeometryEntityData): Bounds {
  if (entity.type === 'line') return {
    minX: Math.min(entity.start.x, entity.end.x), minY: Math.min(entity.start.y, entity.end.y),
    maxX: Math.max(entity.start.x, entity.end.x), maxY: Math.max(entity.start.y, entity.end.y),
  };
  if (entity.type === 'circle') return {
    minX: entity.center.x - entity.radius, minY: entity.center.y - entity.radius,
    maxX: entity.center.x + entity.radius, maxY: entity.center.y + entity.radius,
  };
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(entity.origin, entity.width, entity.height, entity.rotation);
    return boundsOf(corners);
  }
  if (entity.type === 'polyline') return boundsOf(entity.vertices);

  const angles = [entity.startAngle, entity.endAngle];
  for (const cardinal of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
    if (arcContainsAngle(entity.startAngle, entity.endAngle, cardinal, entity.counterClockwise)) angles.push(cardinal);
  }
  return boundsOf(angles.map(a => ({ x: entity.center.x + Math.cos(a) * entity.radius, y: entity.center.y + Math.sin(a) * entity.radius })));
}

function boundsOf(points: readonly Point2D[]): Bounds {
  if (points.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return points.reduce((bounds, p) => ({
    minX: Math.min(bounds.minX, p.x), minY: Math.min(bounds.minY, p.y),
    maxX: Math.max(bounds.maxX, p.x), maxY: Math.max(bounds.maxY, p.y),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
}

export function pointOnCircle(center: Point2D, radius: number, radians: number): Vector2 {
  return add(point(center), fromAngle(radians, radius));
}

export function translateEntity(entity: GeometryEntityData, delta: Point2D, id = entity.id, groupId = entity.groupId): GeometryEntityData {
  const move = (value: Point2D): Point2D => ({ x: value.x + delta.x, y: value.y + delta.y });
  if (entity.type === 'line') return { ...entity, id, groupId, start: move(entity.start), end: move(entity.end) };
  if (entity.type === 'circle' || entity.type === 'arc') return { ...entity, id, groupId, center: move(entity.center) };
  if (entity.type === 'rectangle') return { ...entity, id, groupId, origin: move(entity.origin) };
  return { ...entity, id, groupId, vertices: entity.vertices.map(move) };
}

export function cloneEntities(
  entities: readonly GeometryEntityData[],
  delta: Point2D,
  createId: () => string,
  resolveLayerId: (layerId: string) => string = layerId => layerId,
): GeometryEntityData[] {
  const groups = new Map<string, string>();
  return entities.map(entity => {
    let groupId = entity.groupId;
    if (groupId) {
      const existing = groups.get(groupId);
      if (existing) groupId = existing;
      else { groupId = createId(); groups.set(entity.groupId!, groupId); }
    }
    return { ...translateEntity(entity, delta, createId(), groupId), layerId: resolveLayerId(entity.layerId) };
  });
}
