import type {
  GeometryEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
  RectangleEntityData,
} from '../storage/DocumentSchema';
import { arcContainsAngle, rectangleCorners } from '../entities/geometry';
import {
  angle,
  distance,
  lineCircleIntersections,
  lineIntersection,
  segmentIntersection,
  subtract,
  dot,
  lengthSquared,
  type Vector2,
} from '../math/Vector2';

const asVector = (point: Point2D): Vector2 => ({ x: point.x, y: point.y });

function cutterSegments(entity: GeometryEntityData): Array<[Vector2, Vector2]> {
  if (entity.type === 'line')
    return [[asVector(entity.start), asVector(entity.end)]];
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    return corners.map((corner, index) => [corner, corners[(index + 1) % 4]!]);
  }
  if (entity.type === 'polyline') {
    const result = entity.vertices
      .slice(1)
      .map(
        (vertex, index) =>
          [asVector(entity.vertices[index]!), asVector(vertex)] as [
            Vector2,
            Vector2,
          ],
      );
    if (entity.closed && entity.vertices.length > 1)
      result.push([
        asVector(entity.vertices.at(-1)!),
        asVector(entity.vertices[0]!),
      ]);
    return result;
  }
  return [];
}

interface CutContext {
  start: Vector2;
  direction: Vector2;
  denominator: number;
  cuts: number[]; // sorted, deduplicated, strictly inside (0, 1)
}

function cutContext(
  start: Vector2,
  end: Vector2,
  entities: readonly GeometryEntityData[],
  targetId: string,
): CutContext | null {
  const direction = subtract(end, start);
  const denominator = lengthSquared(direction);
  if (denominator === 0) return null;
  const cuts: number[] = [];
  for (const entity of entities) {
    if (entity.id === targetId) continue;
    for (const [cutStart, cutEnd] of cutterSegments(entity)) {
      const hit = segmentIntersection(start, end, cutStart, cutEnd);
      if (hit) {
        const t = dot(subtract(hit, start), direction) / denominator;
        if (t > 1e-8 && t < 1 - 1e-8) cuts.push(t);
      }
    }
    if (entity.type === 'circle' || entity.type === 'arc') {
      for (const hit of lineCircleIntersections(
        start,
        end,
        asVector(entity.center),
        entity.radius,
      )) {
        const t = dot(subtract(hit, start), direction) / denominator;
        if (t <= 1e-8 || t >= 1 - 1e-8) continue;
        if (entity.type === 'arc') {
          const radians = angle({
            x: hit.x - entity.center.x,
            y: hit.y - entity.center.y,
          });
          if (
            !arcContainsAngle(
              entity.startAngle,
              entity.endAngle,
              radians,
              entity.counterClockwise,
            )
          )
            continue;
        }
        cuts.push(t);
      }
    }
  }
  const sorted = cuts
    .sort((a, b) => a - b)
    .filter(
      (value, index, values) =>
        index === 0 || Math.abs(value - values[index - 1]!) > 1e-8,
    );
  return { start, direction, denominator, cuts: sorted };
}

const parameterAt = (ctx: CutContext, p: Vector2): number =>
  dot(subtract(p, ctx.start), ctx.direction) / ctx.denominator;
const pointAt = (ctx: CutContext, t: number): Vector2 => ({
  x: ctx.start.x + ctx.direction.x * t,
  y: ctx.start.y + ctx.direction.y * t,
});

/** Index of the breakpoint interval containing `pickT`, or -1. */
function pickInterval(sorted: readonly number[], pickT: number): number {
  for (let index = 0; index < sorted.length - 1; index++) {
    if (pickT >= sorted[index]! - 1e-8 && pickT <= sorted[index + 1]! + 1e-8)
      return index;
  }
  return -1;
}

/** Trims the segment of a line containing `pick`; returns untouched when no valid cutting hit exists.
 * In 'relimit' mode only the picked interval is kept as a single line. */
export function trimLineAtPoint(
  target: LineEntityData,
  entities: readonly GeometryEntityData[],
  pick: Vector2,
  tolerance: number,
  createId: () => string,
  mode: 'trim' | 'relimit' = 'trim',
): LineEntityData[] | null {
  const start = asVector(target.start),
    end = asVector(target.end);
  const ctx = cutContext(start, end, entities, target.id);
  if (!ctx) return null;
  const pickT = parameterAt(ctx, pick);
  if (pickT < 0 || pickT > 1 || distance(pick, pointAt(ctx, pickT)) > tolerance)
    return null;
  const sorted = [0, ...ctx.cuts, 1];
  if (sorted.length <= 2) return null;
  const interval = pickInterval(sorted, pickT);
  if (interval < 0) return null;
  if (mode === 'relimit') {
    return [
      {
        ...target,
        start: pointAt(ctx, sorted[interval]!),
        end: pointAt(ctx, sorted[interval + 1]!),
      },
    ];
  }
  // Keep at most one line on each side of the removed interval; further cuts on the
  // same side do not split the line, so there are no collinear leftovers.
  const retained: Array<[number, number]> = [];
  if (interval > 0) retained.push([0, sorted[interval]!]);
  if (interval < sorted.length - 2) retained.push([sorted[interval + 1]!, 1]);
  return retained.map(([a, b], index) => ({
    ...target,
    id: index === 0 ? target.id : createId(),
    start: pointAt(ctx, a),
    end: pointAt(ctx, b),
  }));
}

function chainEntity(
  target: PolylineEntityData | RectangleEntityData,
  id: string,
  chain: readonly Vector2[],
): PolylineEntityData {
  return {
    id,
    layerId: target.layerId,
    groupId: target.groupId,
    color: target.color,
    lineWidth: target.lineWidth,
    lineStyle: target.lineStyle,
    type: 'polyline',
    vertices: chain.map((p) => ({ x: p.x, y: p.y })),
    closed: false,
  };
}

/**
 * Trims the edge of a polyline or rectangle containing `pick`. The picked interval between the
 * neighbouring cutting intersections is deleted; polylines split into up to two chains and a
 * rectangle becomes an open polyline chain. Returns null when nothing can be trimmed.
 * In 'relimit' mode only the picked interval is kept as one open polyline.
 */
export function trimEntityAtPoint(
  target: GeometryEntityData,
  entities: readonly GeometryEntityData[],
  pick: Vector2,
  tolerance: number,
  createId: () => string,
  mode: 'trim' | 'relimit' = 'trim',
): GeometryEntityData[] | null {
  if (target.type === 'line')
    return trimLineAtPoint(target, entities, pick, tolerance, createId, mode);
  if (target.type !== 'polyline' && target.type !== 'rectangle') return null;
  const vertices =
    target.type === 'rectangle'
      ? rectangleCorners(
          target.origin,
          target.width,
          target.height,
          target.rotation,
        )
      : target.vertices.map(asVector);
  const closed = target.type === 'rectangle' || target.closed;
  if (vertices.length < 2) return null;
  const segmentCount = vertices.length - 1 + (closed ? 1 : 0);

  let picked = -1;
  let pickT = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < segmentCount; index++) {
    const a = vertices[index]!,
      b = vertices[(index + 1) % vertices.length]!;
    const direction = subtract(b, a);
    const denominator = lengthSquared(direction);
    if (denominator === 0) continue;
    const t = dot(subtract(pick, a), direction) / denominator;
    if (t < 0 || t > 1) continue;
    const d = distance(
      pick,
      pointAt({ start: a, direction, denominator, cuts: [] }, t),
    );
    if (d <= tolerance && d < bestDistance) {
      bestDistance = d;
      picked = index;
      pickT = t;
    }
  }
  if (picked < 0) return null;

  const ctx = cutContext(
    vertices[picked]!,
    vertices[(picked + 1) % vertices.length]!,
    entities,
    target.id,
  );
  if (!ctx || ctx.cuts.length === 0) return null;
  const sorted = [0, ...ctx.cuts, 1];
  const interval = pickInterval(sorted, pickT);
  if (interval < 0) return null;
  const tA = sorted[interval]!,
    tB = sorted[interval + 1]!;
  if (mode === 'relimit') {
    const a = pointAt(ctx, tA),
      b = pointAt(ctx, tB);
    if (distance(a, b) <= 1e-8) return null;
    return [chainEntity(target, target.id, [a, b])];
  }
  const keepA = tA > 1e-8,
    keepB = tB < 1 - 1e-8;

  if (closed) {
    // Ring minus the picked interval is one open chain from B around to A.
    const chain: Vector2[] = [];
    if (keepB) chain.push(pointAt(ctx, tB));
    chain.push(...vertices.slice(picked + 1), ...vertices.slice(0, picked + 1));
    if (keepA) chain.push(pointAt(ctx, tA));
    return chain.length >= 2 ? [chainEntity(target, target.id, chain)] : null;
  }

  const left = vertices.slice(0, picked + 1);
  if (keepA) left.push(pointAt(ctx, tA));
  const right: Vector2[] = [];
  if (keepB) right.push(pointAt(ctx, tB));
  right.push(...vertices.slice(picked + 1));
  const chains = [left, right].filter((chain) => chain.length >= 2);
  if (chains.length === 0) return null;
  return chains.map((chain, index) =>
    chainEntity(target, index === 0 ? target.id : createId(), chain),
  );
}

interface CornerCandidate {
  entity: LineEntityData;
  atStart: boolean;
  distance: number;
}

/**
 * Corner trimming: takes the two line entities with an endpoint nearest to `pick` (within `tolerance`)
 * and moves those endpoints to the intersection of their supporting lines. Returns null when fewer
 * than two candidate lines exist or their lines are parallel. The input entities are not modified.
 */
export function cornerTrimAtPoint(
  entities: readonly GeometryEntityData[],
  pick: Vector2,
  tolerance: number,
): LineEntityData[] | null {
  const candidates: CornerCandidate[] = [];
  for (const entity of entities) {
    if (entity.type !== 'line') continue;
    const startDistance = distance(pick, asVector(entity.start));
    const endDistance = distance(pick, asVector(entity.end));
    if (startDistance > tolerance && endDistance > tolerance) continue;
    candidates.push(
      startDistance <= endDistance
        ? { entity, atStart: true, distance: startDistance }
        : { entity, atStart: false, distance: endDistance },
    );
  }
  if (candidates.length < 2) return null;
  candidates.sort((a, b) => a.distance - b.distance);
  const first = candidates[0]!,
    second = candidates[1]!;
  const intersection = lineIntersection(
    asVector(first.entity.start),
    asVector(first.entity.end),
    asVector(second.entity.start),
    asVector(second.entity.end),
  );
  if (!intersection || distance(intersection, pick) > tolerance * 2)
    return null;
  const extend = (candidate: CornerCandidate): LineEntityData =>
    candidate.atStart
      ? { ...candidate.entity, start: intersection }
      : { ...candidate.entity, end: intersection };
  return [extend(first), extend(second)];
}
