import type { GeometryEntityData, LineEntityData, Point2D } from '../storage/DocumentSchema';
import { arcContainsAngle, rectangleCorners } from '../entities/geometry';
import { angle, distance, lineCircleIntersections, segmentIntersection, subtract, dot, lengthSquared, type Vector2 } from '../math/Vector2';

const asVector = (point: Point2D): Vector2 => ({ x: point.x, y: point.y });

function cutterSegments(entity: GeometryEntityData): Array<[Vector2, Vector2]> {
  if (entity.type === 'line') return [[asVector(entity.start), asVector(entity.end)]];
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(entity.origin, entity.width, entity.height, entity.rotation);
    return corners.map((corner, index) => [corner, corners[(index + 1) % 4]!]);
  }
  if (entity.type === 'polyline') {
    const result = entity.vertices.slice(1).map((vertex, index) => [asVector(entity.vertices[index]!), asVector(vertex)] as [Vector2, Vector2]);
    if (entity.closed && entity.vertices.length > 1) result.push([asVector(entity.vertices.at(-1)!), asVector(entity.vertices[0]!)]);
    return result;
  }
  return [];
}

/** Trims the segment of a line containing `pick`; returns untouched when no valid cutting hit exists. */
export function trimLineAtPoint(target: LineEntityData, entities: readonly GeometryEntityData[], pick: Vector2,
  tolerance: number, createId: () => string): LineEntityData[] | null {
  const start = asVector(target.start), end = asVector(target.end);
  const direction = subtract(end, start);
  const denominator = lengthSquared(direction);
  if (denominator === 0) return null;
  const pickT = dot(subtract(pick, start), direction) / denominator;
  if (pickT < 0 || pickT > 1 || distance(pick, { x: start.x + direction.x * pickT, y: start.y + direction.y * pickT }) > tolerance) return null;

  const cuts: number[] = [];
  for (const entity of entities) {
    if (entity.id === target.id) continue;
    for (const [cutStart, cutEnd] of cutterSegments(entity)) {
      const hit = segmentIntersection(start, end, cutStart, cutEnd);
      if (hit) cuts.push(dot(subtract(hit, start), direction) / denominator);
    }
    if (entity.type === 'circle' || entity.type === 'arc') {
      for (const hit of lineCircleIntersections(start, end, asVector(entity.center), entity.radius)) {
        const t = dot(subtract(hit, start), direction) / denominator;
        if (t < 0 || t > 1) continue;
        if (entity.type === 'arc') {
          const radians = angle({ x: hit.x - entity.center.x, y: hit.y - entity.center.y });
          if (!arcContainsAngle(entity.startAngle, entity.endAngle, radians, entity.counterClockwise)) continue;
        }
        cuts.push(t);
      }
    }
  }
  const sorted = [0, ...cuts.filter(value => value > 1e-8 && value < 1 - 1e-8).sort((a, b) => a - b), 1]
    .filter((value, index, values) => index === 0 || Math.abs(value - values[index - 1]!) > 1e-8);
  if (sorted.length <= 2) return null;
  let interval = -1;
  for (let index = 0; index < sorted.length - 1; index++) {
    if (pickT >= sorted[index]! - 1e-8 && pickT <= sorted[index + 1]! + 1e-8) { interval = index; break; }
  }
  if (interval < 0) return null;
  const retained: Array<[number, number]> = [];
  for (let index = 0; index < sorted.length - 1; index++) if (index !== interval) retained.push([sorted[index]!, sorted[index + 1]!]);
  return retained.map(([a, b], index) => ({
    ...target,
    id: index === 0 ? target.id : createId(),
    start: { x: start.x + direction.x * a, y: start.y + direction.y * a },
    end: { x: start.x + direction.x * b, y: start.y + direction.y * b },
  }));
}
