import type {
  GeometryEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
} from '../storage/DocumentSchema';
import {
  add,
  dot,
  EPSILON,
  normalize,
  rotate,
  scale,
  subtract,
  type Vector2,
} from '../math/Vector2';
import {
  cloneEntities,
  entityReferencePoint,
  point,
  rotateEntity,
  translateEntity,
} from './geometry';
import { refreshWallProvenance } from './smartWall';

/** Position and tangent angle at `distance` along a line or polyline path (closing segment only when closed). */
export function pointAtDistanceOnPath(
  path: LineEntityData | PolylineEntityData,
  distance: number,
): { point: Vector2; angle: number } | null {
  if (distance < 0) return null;
  const vertices: Point2D[] =
    path.type === 'line' ? [path.start, path.end] : path.vertices;
  const segmentCount =
    path.type === 'line'
      ? 1
      : path.closed
        ? vertices.length
        : vertices.length - 1;
  if (segmentCount < 1) return null;
  const segment = (k: number): [Point2D, Point2D] => [
    vertices[k]!,
    vertices[(k + 1) % vertices.length]!,
  ];
  let total = 0;
  for (let k = 0; k < segmentCount; k++) {
    const [a, b] = segment(k);
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (total <= EPSILON || total < distance) return null;
  let remaining = distance;
  let last: { point: Vector2; angle: number } | null = null;
  for (let k = 0; k < segmentCount; k++) {
    const [a, b] = segment(k);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length <= EPSILON) continue;
    const tangent = Math.atan2(dy, dx);
    if (remaining <= length) {
      const t = remaining / length;
      return { point: { x: a.x + dx * t, y: a.y + dy * t }, angle: tangent };
    }
    remaining -= length;
    last = { point: { x: b.x, y: b.y }, angle: tangent };
  }
  return last;
}

/** Offsets an entity perpendicular/outward by `distance` (positive = left of line direction / outward for circles). */
export function offsetEntity(
  entity: GeometryEntityData,
  distance: number,
): GeometryEntityData | null {
  if (entity.type === 'line') {
    const dx = entity.end.x - entity.start.x;
    const dy = entity.end.y - entity.start.y;
    const length = Math.hypot(dx, dy);
    if (length <= EPSILON) return null;
    const shift = { x: (-dy / length) * distance, y: (dx / length) * distance };
    const shifted = {
      ...entity,
      start: { x: entity.start.x + shift.x, y: entity.start.y + shift.y },
      end: { x: entity.end.x + shift.x, y: entity.end.y + shift.y },
    };
    // An offset copy is independent user geometry: strip the connector marker
    // like cloneEntities does, so re-treating a corner never deletes it.
    delete shifted.cornerConnector;
    return shifted;
  }
  if (entity.type === 'polyline') {
    const n = entity.vertices.length;
    const segmentCount = entity.closed ? n : n - 1;
    // left normal of segment k (vertices[k] -> vertices[k+1]), null for zero-length segments
    const segmentNormal = (k: number): Vector2 | null => {
      const a = entity.vertices[k]!;
      const b = entity.vertices[(k + 1) % n]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      return length <= EPSILON ? null : { x: -dy / length, y: dx / length };
    };
    return refreshWallProvenance({
      ...entity,
      vertices: entity.vertices.map((vertex, i) => {
        const normals: Vector2[] = [];
        const previous = entity.closed ? (i - 1 + n) % n : i - 1;
        if (previous >= 0 && previous < segmentCount) {
          const normal = segmentNormal(previous);
          if (normal) normals.push(normal);
        }
        if (i < segmentCount) {
          const normal = segmentNormal(i);
          if (normal) normals.push(normal);
        }
        if (normals.length === 0) return vertex;
        // Miter join: offset along the averaged normal, lengthened by
        // 1/cos(half angle) so the adjacent offset segments still meet
        // exactly at the corner instead of under-offsetting it.
        const average = scale(
          normals.reduce(add, { x: 0, y: 0 }),
          1 / normals.length,
        );
        const miter = normalize(average);
        const cosHalfAngle = dot(miter, normals[0]!);
        // Nearly reversed segments (cos ≈ 0) have no well-defined miter:
        // fall back to the uncorrected offset distance.
        const miterOffset =
          cosHalfAngle <= EPSILON ? distance : distance / cosHalfAngle;
        // Sharp corners would spike the miter beyond 10x the offset distance:
        // fall back to the uncorrected offset distance instead.
        const offset =
          Math.abs(miterOffset) > 10 * Math.abs(distance)
            ? distance
            : miterOffset;
        return add(point(vertex), scale(miter, offset));
      }),
    });
  }
  if (entity.type === 'circle' || entity.type === 'arc') {
    const radius = entity.radius + distance;
    if (radius <= 0) return null;
    const offset = { ...entity, radius };
    if (offset.type === 'arc') delete offset.cornerConnector;
    return offset;
  }
  if (entity.type === 'ellipse') {
    const radiusX = entity.radiusX + distance;
    const radiusY = entity.radiusY + distance;
    if (radiusX <= 0 || radiusY <= 0) return null;
    return { ...entity, radiusX, radiusY };
  }
  const width = entity.width + 2 * distance;
  const height = entity.height + 2 * distance;
  if (width <= 0 || height <= 0) return null;
  return {
    ...entity,
    origin: add(
      point(entity.origin),
      rotate({ x: -distance, y: -distance }, entity.rotation ?? 0),
    ),
    width,
    height,
  };
}

/** Grid copies of the entities: every (i, j) except (0,0) translated by (i*stepX, j*stepY). */
export function linearDuplicateEntities(
  entities: readonly GeometryEntityData[],
  countX: number,
  countY: number,
  stepX: number,
  stepY: number,
  createId: () => string,
): GeometryEntityData[] {
  if (
    !Number.isInteger(countX) ||
    !Number.isInteger(countY) ||
    countX < 1 ||
    countY < 1 ||
    !Number.isFinite(stepX) ||
    !Number.isFinite(stepY)
  )
    return [];
  const copies: GeometryEntityData[] = [];
  for (let i = 0; i < countX; i++) {
    for (let j = 0; j < countY; j++) {
      if (i === 0 && j === 0) continue;
      copies.push(
        ...cloneEntities(entities, { x: i * stepX, y: j * stepY }, createId),
      );
    }
  }
  return copies;
}

function entityForwardAngle(entity: GeometryEntityData): number {
  if (entity.type === 'line')
    return Math.atan2(
      entity.end.y - entity.start.y,
      entity.end.x - entity.start.x,
    );
  if (entity.type === 'polyline' && entity.vertices.length > 1) {
    const first = entity.vertices[0]!,
      second = entity.vertices[1]!;
    return Math.atan2(second.y - first.y, second.x - first.x);
  }
  if (entity.type === 'rectangle') return entity.rotation ?? 0;
  return 0;
}

/** Copies a selection along a path, preserving its relative layout and remapping IDs/groups per position. */
export function copyEntitiesAlongPath(
  entities: readonly GeometryEntityData[],
  path: LineEntityData | PolylineEntityData,
  count: number,
  step: number,
  rotateToPath: boolean,
  createId: () => string,
): GeometryEntityData[] | null {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    !Number.isFinite(step) ||
    step <= 0
  )
    return null;
  if (count === 1 || entities.length === 0) return [];
  const positions: { point: Vector2; angle: number }[] = [];
  for (let i = 1; i < count; i++) {
    const at = pointAtDistanceOnPath(path, i * step);
    if (!at) return null;
    positions.push(at);
  }
  const anchor = entityReferencePoint(entities[0]!);
  const forwardAngle = entityForwardAngle(entities[0]!);
  const copies: GeometryEntityData[] = [];
  for (const at of positions) {
    const stepEntities = cloneEntities(
      entities,
      { x: at.point.x - anchor.x, y: at.point.y - anchor.y },
      createId,
    );
    if (rotateToPath) {
      const deltaAngle = at.angle - forwardAngle;
      for (let i = 0; i < stepEntities.length; i++)
        stepEntities[i] = rotateEntity(stepEntities[i]!, at.point, deltaAngle);
    }
    copies.push(...stepEntities);
  }
  return copies;
}

/** Polar copies around `center`; `count` includes the original, copies sit at i * totalAngle / (count - 1). */
export function polarDuplicateEntities(
  entities: readonly GeometryEntityData[],
  center: Vector2,
  count: number,
  totalAngleRadians: number,
  rotateObjects: boolean,
  createId: () => string,
): GeometryEntityData[] {
  if (
    !Number.isInteger(count) ||
    count <= 1 ||
    !Number.isFinite(totalAngleRadians)
  )
    return [];
  const copies: GeometryEntityData[] = [];
  for (let i = 1; i < count; i++) {
    const theta = (i * totalAngleRadians) / (count - 1);
    const stepEntities = cloneEntities(entities, { x: 0, y: 0 }, createId);
    for (const entity of stepEntities) {
      if (rotateObjects) {
        copies.push(rotateEntity(entity, center, theta));
      } else {
        const reference = entityReferencePoint(entity);
        const rotatedReference = add(
          center,
          rotate(subtract(reference, center), theta),
        );
        copies.push(
          translateEntity(entity, subtract(rotatedReference, reference)),
        );
      }
    }
  }
  return copies;
}
