import type {
  ArcEntityData,
  CircleEntityData,
  EllipseEntityData,
  GeometryEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
  RectangleEntityData,
} from '../storage/DocumentSchema';
import {
  arcContainsAngle,
  pointOnCircle,
  rectangleCorners,
} from '../entities/geometry';
import {
  add,
  angle,
  circleIntersections,
  distance,
  lineCircleIntersections,
  lineIntersection,
  normalize,
  pointOnSegment,
  projectPointToSegment,
  segmentCircleIntersections,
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
  if (target.type === 'arc')
    return trimArcAtPoint(target, entities, pick, tolerance, createId, mode);
  if (target.type === 'circle')
    return trimCircleAtPoint(target, entities, pick, tolerance, mode);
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

/** Cut offsets along a swept circle where boundary entities cross it:
 *  sorted, deduplicated, strictly interior. Boundaries contribute their
 *  segments (lines, polylines, rectangles), their circle filtered by the
 *  target sweep (circles, arcs) or their outline (ellipses). */
function sweepCutOffsets(
  center: Vector2,
  radius: number,
  targetId: string,
  entities: readonly GeometryEntityData[],
  contains: (hit: Vector2) => boolean,
  offsetOf: (hit: Vector2) => number,
  sweep: number,
): number[] {
  const offsets: number[] = [];
  for (const entity of entities) {
    if (entity.id === targetId) continue;
    const collect = (hit: Vector2) => {
      if (!contains(hit)) return;
      const offset = offsetOf(hit);
      if (offset > 1e-8 && offset < sweep - 1e-8) offsets.push(offset);
    };
    for (const [start, end] of cutterSegments(entity)) {
      for (const hit of segmentCircleIntersections(start, end, center, radius))
        collect(hit);
    }
    if (entity.type === 'circle' || entity.type === 'arc') {
      for (const hit of circleIntersections(
        center,
        radius,
        asVector(entity.center),
        entity.radius,
      )) {
        if (entity.type === 'arc' && !arcContainsPoint(entity, hit)) continue;
        collect(hit);
      }
    } else if (entity.type === 'ellipse') {
      for (const hit of circleEllipseIntersections(center, radius, entity))
        collect(hit);
    }
  }
  return offsets
    .sort((a, b) => a - b)
    .filter(
      (value, index, values) =>
        index === 0 || Math.abs(value - values[index - 1]!) > 1e-8,
    );
}

function arcCutOffsets(
  target: ArcEntityData,
  entities: readonly GeometryEntityData[],
): number[] {
  const center = asVector(target.center);
  const counterClockwise = target.counterClockwise !== false;
  const sweep = counterClockwise
    ? normalizedAngle(target.endAngle - target.startAngle)
    : normalizedAngle(target.startAngle - target.endAngle);
  return sweepCutOffsets(
    center,
    target.radius,
    target.id,
    entities,
    (hit) => arcContainsPoint(target, hit),
    (hit) => {
      const radians = angle(subtract(hit, center));
      return counterClockwise
        ? normalizedAngle(radians - target.startAngle)
        : normalizedAngle(target.startAngle - radians);
    },
    sweep,
  );
}

/** Trims the swept interval of an arc containing `pick`; returns untouched
 *  when no valid cutting hit exists. In 'relimit' mode only the picked
 *  interval is kept as a single arc. Fragments keep the sweep direction;
 *  the first keeps the target id, a second fragment gets a fresh id. */
export function trimArcAtPoint(
  target: ArcEntityData,
  entities: readonly GeometryEntityData[],
  pick: Vector2,
  tolerance: number,
  createId: () => string,
  mode: 'trim' | 'relimit' = 'trim',
): ArcEntityData[] | null {
  const center = asVector(target.center);
  if (
    target.radius <= EDIT_EPSILON ||
    Math.abs(distance(pick, center) - target.radius) > tolerance
  )
    return null;
  const counterClockwise = target.counterClockwise !== false;
  const sweep = counterClockwise
    ? normalizedAngle(target.endAngle - target.startAngle)
    : normalizedAngle(target.startAngle - target.endAngle);
  if (sweep <= EDIT_EPSILON) return null;
  const radians = angle(subtract(pick, center));
  if (
    !arcContainsAngle(
      target.startAngle,
      target.endAngle,
      radians,
      counterClockwise,
    )
  )
    return null;
  const pickOffset = counterClockwise
    ? normalizedAngle(radians - target.startAngle)
    : normalizedAngle(target.startAngle - radians);
  const cuts = arcCutOffsets(target, entities);
  const sorted = [0, ...cuts, sweep];
  if (sorted.length <= 2) return null;
  const interval = pickInterval(sorted, pickOffset);
  if (interval < 0) return null;
  const tA = sorted[interval]!,
    tB = sorted[interval + 1]!;
  const angleAt = (offset: number): number => {
    const raw = counterClockwise
      ? target.startAngle + offset
      : target.startAngle - offset;
    return Math.atan2(Math.sin(raw), Math.cos(raw));
  };
  if (mode === 'relimit') {
    if (tB - tA <= 1e-8) return null;
    return [{ ...target, startAngle: angleAt(tA), endAngle: angleAt(tB) }];
  }
  const fragments: ArcEntityData[] = [];
  if (tA > 1e-8)
    fragments.push({
      ...target,
      id: target.id,
      startAngle: angleAt(0),
      endAngle: angleAt(tA),
    });
  if (tB < sweep - 1e-8)
    fragments.push({
      ...target,
      id: fragments.length === 0 ? target.id : createId(),
      startAngle: angleAt(tB),
      endAngle: angleAt(sweep),
    });
  return fragments.length > 0 ? fragments : null;
}

/** Trims the picked interval of a circle. A circle is a closed ring, so the
 *  remainder is exactly one arc running from the interval end around to its
 *  start; in 'relimit' mode only the picked interval is kept as an arc. The
 *  result always changes the entity type from circle to arc and keeps the
 *  target id. Returns null when no boundary crosses the circle. */
export function trimCircleAtPoint(
  target: CircleEntityData,
  entities: readonly GeometryEntityData[],
  pick: Vector2,
  tolerance: number,
  mode: 'trim' | 'relimit' = 'trim',
): ArcEntityData[] | null {
  const center = asVector(target.center);
  if (
    target.radius <= EDIT_EPSILON ||
    Math.abs(distance(pick, center) - target.radius) > tolerance
  )
    return null;
  const cuts = sweepCutOffsets(
    center,
    target.radius,
    target.id,
    entities,
    () => true,
    (hit) => normalizedAngle(angle(subtract(hit, center))),
    TAU,
  );
  if (cuts.length === 0) return null;
  const pickOffset = normalizedAngle(angle(subtract(pick, center)));
  const sorted = [0, ...cuts, TAU];
  const interval = pickInterval(sorted, pickOffset);
  if (interval < 0) return null;
  const tA = sorted[interval]!,
    tB = sorted[interval + 1]!;
  if (tB - tA <= 1e-8) return null;
  const angleAt = (offset: number): number => {
    const wrapped = normalizedAngle(offset);
    return Math.atan2(Math.sin(wrapped), Math.cos(wrapped));
  };
  const arc = (startAngle: number, endAngle: number): ArcEntityData => ({
    id: target.id,
    layerId: target.layerId,
    groupId: target.groupId,
    color: target.color,
    lineWidth: target.lineWidth,
    lineStyle: target.lineStyle,
    type: 'arc',
    center: { x: center.x, y: center.y },
    radius: target.radius,
    startAngle,
    endAngle,
    counterClockwise: true,
  });
  if (mode === 'relimit') return [arc(angleAt(tA), angleAt(tB))];
  // Ring minus the picked interval: one arc from tB around to tA.
  return [arc(angleAt(tB), angleAt(tA))];
}

interface CornerCandidate {
  entity: LineEntityData;
  atStart: boolean;
  distance: number;
}

const CORNER_EPSILON = 1e-8;

/**
 * Moves the picked end of two independent lines to their supporting-line
 * intersection. Picks choose the endpoint and therefore the corner side.
 * With `noTrim`, intersections inside a finite line leave that line unchanged
 * instead of shortening it; outward intersections still extend it.
 */
export function cornerTrimLinePair(
  first: LineEntityData,
  second: LineEntityData,
  firstPick: Vector2,
  secondPick: Vector2,
  noTrim = false,
): LineEntityData[] | null {
  if (first.id === second.id) return null;
  const intersection = lineIntersection(
    asVector(first.start),
    asVector(first.end),
    asVector(second.start),
    asVector(second.end),
  );
  if (!intersection) return null;
  let changed = false;
  const moveEnd = (
    entity: LineEntityData,
    pick: Vector2,
  ): LineEntityData | null => {
    const start = asVector(entity.start);
    const end = asVector(entity.end);
    const atStart = distance(pick, start) <= distance(pick, end);
    const origin = atStart ? start : end;
    const other = atStart ? end : start;
    const direction = subtract(origin, other);
    const denominator = lengthSquared(direction);
    if (denominator <= CORNER_EPSILON) return null;
    // Parameter 0 is the opposite endpoint, 1 the picked endpoint. Values
    // above 1 extend outwards; negative values are not on the picked ray.
    const along = dot(subtract(intersection, other), direction) / denominator;
    if (along < -CORNER_EPSILON) return null;
    if (noTrim && along < 1 - CORNER_EPSILON) return entity;
    if (along <= CORNER_EPSILON) return null;
    if (Math.abs(along - 1) <= CORNER_EPSILON) return entity;
    changed = true;
    return atStart
      ? { ...entity, start: intersection }
      : { ...entity, end: intersection };
  };
  const firstUpdated = moveEnd(first, firstPick);
  const secondUpdated = moveEnd(second, secondPick);
  if (!firstUpdated || !secondUpdated || !changed) return null;
  return [firstUpdated, secondUpdated];
}

/** Two lines meeting at a corner near a pick, with the corner-side picks. */
export interface CornerLinePair {
  first: LineEntityData;
  firstPick: Vector2;
  second: LineEntityData;
  secondPick: Vector2;
  intersection: Vector2;
}

/**
 * Finds the two lines whose nearest endpoints form a corner at `pick`
 * (Graphite Shift = Corner one-click workflow): candidates are lines with an
 * endpoint within `tolerance`, the two nearest are paired when their
 * supporting lines intersect within `tolerance * 2` of the pick. The picks
 * are the corner-side endpoints. Returns null when no such pair exists.
 */
export function cornerLinePairAtPoint(
  entities: readonly GeometryEntityData[],
  pick: Vector2,
  tolerance: number,
): CornerLinePair | null {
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
  return {
    first: first.entity,
    firstPick: asVector(first.atStart ? first.entity.start : first.entity.end),
    second: second.entity,
    secondPick: asVector(
      second.atStart ? second.entity.start : second.entity.end,
    ),
    intersection,
  };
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
  noTrim = false,
): LineEntityData[] | null {
  const pair = cornerLinePairAtPoint(entities, pick, tolerance);
  if (!pair) return null;
  const result = cornerTrimLinePair(
    pair.first,
    pair.second,
    pair.firstPick,
    pair.secondPick,
    noTrim,
  );
  if (result) return result;
  // Preserve the unchanged pair at an existing corner so the UI can still
  // apply lock/hatch guards. The commit path suppresses its history entry.
  return distance(pair.intersection, pair.firstPick) <= CORNER_EPSILON &&
    distance(pair.intersection, pair.secondPick) <= CORNER_EPSILON
    ? [pair.first, pair.second]
    : null;
}

const EDIT_EPSILON = 1e-7;
const TAU = Math.PI * 2;
const normalizedAngle = (value: number): number => ((value % TAU) + TAU) % TAU;
const interpolate = (start: Vector2, end: Vector2, t: number): Vector2 => ({
  x: start.x + (end.x - start.x) * t,
  y: start.y + (end.y - start.y) * t,
});

type EllipseFrame = {
  center: Vector2;
  cos: number;
  sin: number;
  radiusX: number;
  radiusY: number;
};

function ellipseFrame(entity: EllipseEntityData): EllipseFrame {
  const rotation = entity.rotation ?? 0;
  return {
    center: asVector(entity.center),
    cos: Math.cos(rotation),
    sin: Math.sin(rotation),
    radiusX: entity.radiusX,
    radiusY: entity.radiusY,
  };
}

function ellipseLocal(point: Vector2, frame: EllipseFrame): Vector2 {
  const dx = point.x - frame.center.x;
  const dy = point.y - frame.center.y;
  return {
    x: (dx * frame.cos + dy * frame.sin) / frame.radiusX,
    y: (-dx * frame.sin + dy * frame.cos) / frame.radiusY,
  };
}

function ellipseWorld(point: Vector2, frame: EllipseFrame): Vector2 {
  const x = point.x * frame.radiusX;
  const y = point.y * frame.radiusY;
  return {
    x: frame.center.x + x * frame.cos - y * frame.sin,
    y: frame.center.y + x * frame.sin + y * frame.cos,
  };
}

function lineEllipseIntersections(
  start: Vector2,
  end: Vector2,
  entity: EllipseEntityData,
): Vector2[] {
  const frame = ellipseFrame(entity);
  return lineCircleIntersections(
    ellipseLocal(start, frame),
    ellipseLocal(end, frame),
    { x: 0, y: 0 },
    1,
  ).map((hit) => ellipseWorld(hit, frame));
}

/** Finds circle/ellipse crossings and tangent contacts on the target circle. */
function circleEllipseIntersections(
  center: Vector2,
  radius: number,
  entity: EllipseEntityData,
): Vector2[] {
  const frame = ellipseFrame(entity);
  // Exact rejects: the ellipse lies between its inscribed and bounding circle.
  const centerDistance = distance(center, frame.center);
  const maxRadius = Math.max(frame.radiusX, frame.radiusY);
  const minRadius = Math.min(frame.radiusX, frame.radiusY);
  if (centerDistance > radius + maxRadius) return [];
  if (centerDistance + maxRadius < radius) return [];
  if (centerDistance + radius < minRadius) return [];
  const evaluate = (radians: number): number => {
    const point = ellipseLocal(pointOnCircle(center, radius, radians), frame);
    return point.x * point.x + point.y * point.y - 1;
  };
  const roots: number[] = [];
  const addRoot = (radians: number) => {
    const normalized = normalizedAngle(radians);
    if (
      roots.some((existing) => {
        const difference = Math.abs(existing - normalized);
        return Math.min(difference, TAU - difference) <= 1e-6;
      })
    )
      return;
    roots.push(normalized);
  };
  const steps = 64;
  const step = TAU / steps;
  const values = Array.from({ length: steps + 1 }, (_, index) =>
    evaluate(index * step),
  );

  // Sign changes give transversal intersections. Same-sign intervals are
  // searched recursively: a pair of crossings hides inside one interval when
  // the dip between them misses every sample. The depth bounds the resolution
  // to step / 2^depth; narrower pairs are not found.
  const MAX_DEPTH = 5;
  const bisect = (low: number, high: number, lowValue: number): void => {
    let lo = low;
    let hi = high;
    let loValue = lowValue;
    for (let iteration = 0; iteration < 48; iteration++) {
      const middle = (lo + hi) / 2;
      const middleValue = evaluate(middle);
      if (loValue * middleValue <= 0) hi = middle;
      else {
        lo = middle;
        loValue = middleValue;
      }
    }
    addRoot((lo + hi) / 2);
  };
  const search = (
    low: number,
    high: number,
    lowValue: number,
    highValue: number,
    depth: number,
  ): void => {
    if (Math.abs(lowValue) <= 1e-9) addRoot(low);
    if (depth <= 0) {
      if (lowValue * highValue < 0) bisect(low, high, lowValue);
      return;
    }
    const middle = (low + high) / 2;
    const middleValue = evaluate(middle);
    search(low, middle, lowValue, middleValue, depth - 1);
    search(middle, high, middleValue, highValue, depth - 1);
  };
  for (let index = 0; index < steps; index++) {
    search(
      index * step,
      (index + 1) * step,
      values[index]!,
      values[index + 1]!,
      MAX_DEPTH,
    );
  }

  // A tangent has no sign change. Refine local minima of the squared distance.
  const ratio = (Math.sqrt(5) - 1) / 2;
  for (let index = 0; index < steps; index++) {
    const current = values[index]!;
    const previous = values[(index + steps - 1) % steps]!;
    const next = values[index + 1]!;
    if (
      Math.abs(current) > 0.5 ||
      Math.abs(current) > Math.abs(previous) ||
      Math.abs(current) > Math.abs(next)
    )
      continue;
    let low = (index - 1) * step;
    let high = (index + 1) * step;
    let first = high - ratio * (high - low);
    let second = low + ratio * (high - low);
    let firstValue = evaluate(first) ** 2;
    let secondValue = evaluate(second) ** 2;
    for (let iteration = 0; iteration < 48; iteration++) {
      if (firstValue < secondValue) {
        high = second;
        second = first;
        secondValue = firstValue;
        first = high - ratio * (high - low);
        firstValue = evaluate(first) ** 2;
      } else {
        low = first;
        first = second;
        firstValue = secondValue;
        second = low + ratio * (high - low);
        secondValue = evaluate(second) ** 2;
      }
    }
    const root = (low + high) / 2;
    if (Math.abs(evaluate(root)) <= 1e-9) addRoot(root);
  }
  return roots.map((radians) => pointOnCircle(center, radius, radians));
}

/** Splits an open line, polyline or arc at a picked point. Fresh ids let the
 * caller remap dependent references to the appropriate fragment. */
export function splitEntityAtPoint(
  target: GeometryEntityData,
  pick: Vector2,
  tolerance: number,
  createId: () => string,
): GeometryEntityData[] | null {
  if (target.type === 'line') {
    const start = asVector(target.start),
      end = asVector(target.end);
    const direction = subtract(end, start);
    const denominator = lengthSquared(direction);
    if (denominator <= EDIT_EPSILON) return null;
    const t = dot(subtract(pick, start), direction) / denominator;
    if (t <= EDIT_EPSILON || t >= 1 - EDIT_EPSILON) return null;
    const point = interpolate(start, end, t);
    if (distance(pick, point) > tolerance) return null;
    return [
      { ...target, id: createId(), end: point },
      { ...target, id: createId(), start: point },
    ];
  }

  if (target.type === 'arc') {
    const center = asVector(target.center);
    if (
      target.radius <= EDIT_EPSILON ||
      Math.abs(distance(pick, center) - target.radius) > tolerance
    )
      return null;
    const radians = angle(subtract(pick, center));
    const counterClockwise = target.counterClockwise !== false;
    if (
      !arcContainsAngle(
        target.startAngle,
        target.endAngle,
        radians,
        counterClockwise,
      )
    )
      return null;
    const sweep = counterClockwise
      ? normalizedAngle(target.endAngle - target.startAngle)
      : normalizedAngle(target.startAngle - target.endAngle);
    const offset = counterClockwise
      ? normalizedAngle(radians - target.startAngle)
      : normalizedAngle(target.startAngle - radians);
    if (
      sweep <= EDIT_EPSILON ||
      offset <= EDIT_EPSILON ||
      offset >= sweep - EDIT_EPSILON
    )
      return null;
    return [
      { ...target, id: createId(), endAngle: radians },
      { ...target, id: createId(), startAngle: radians },
    ];
  }

  if (target.type !== 'polyline' || target.closed) return null;
  const vertices = target.vertices.map(asVector);
  if (vertices.length < 2) return null;
  let best: {
    index: number;
    t: number;
    point: Vector2;
    distance: number;
  } | null = null;
  for (let index = 0; index < vertices.length - 1; index++) {
    const start = vertices[index]!,
      end = vertices[index + 1]!;
    const direction = subtract(end, start);
    const denominator = lengthSquared(direction);
    if (denominator <= EDIT_EPSILON) continue;
    const t = dot(subtract(pick, start), direction) / denominator;
    if (t < 0 || t > 1) continue;
    const point = interpolate(start, end, t);
    const currentDistance = distance(pick, point);
    if (
      currentDistance <= tolerance &&
      (!best || currentDistance < best.distance)
    )
      best = { index, t, point, distance: currentDistance };
  }
  if (!best) return null;

  let left: Vector2[];
  let right: Vector2[];
  if (best.t <= EDIT_EPSILON || best.t >= 1 - EDIT_EPSILON) {
    const vertexIndex = best.index + (best.t >= 1 - EDIT_EPSILON ? 1 : 0);
    if (vertexIndex <= 0 || vertexIndex >= vertices.length - 1) return null;
    left = vertices.slice(0, vertexIndex + 1);
    right = vertices.slice(vertexIndex);
  } else {
    left = [...vertices.slice(0, best.index + 1), best.point];
    right = [best.point, ...vertices.slice(best.index + 1)];
  }
  if (left.length < 2 || right.length < 2) return null;
  return [
    {
      ...target,
      id: createId(),
      vertices: left.map((point) => ({ ...point })),
      closed: false,
    },
    {
      ...target,
      id: createId(),
      vertices: right.map((point) => ({ ...point })),
      closed: false,
    },
  ];
}

/** True when the point lies on the arc's sweep. */
function arcContainsPoint(arc: ArcEntityData, point: Vector2): boolean {
  const radians = angle(subtract(point, asVector(arc.center)));
  return arcContainsAngle(
    arc.startAngle,
    arc.endAngle,
    radians,
    arc.counterClockwise,
  );
}

type CircleLike = Extract<GeometryEntityData, { type: 'circle' | 'arc' }>;

/**
 * Intersection points between two entities (Graphite Segment tool
 * boundaries): lines, polylines and rectangles contribute their segments,
 * circles and arcs their circle filtered by the arc sweep, ellipses their
 * outline (ellipse × ellipse pairs yield no points yet).
 */
export function entityIntersectionPoints(
  first: GeometryEntityData,
  second: GeometryEntityData,
): Vector2[] {
  const points: Vector2[] = [];
  const circleOf = (entity: GeometryEntityData): CircleLike | null =>
    entity.type === 'circle' || entity.type === 'arc' ? entity : null;
  const ellipseOf = (entity: GeometryEntityData): EllipseEntityData | null =>
    entity.type === 'ellipse' ? entity : null;
  const segmentEllipse = (
    segments: Array<[Vector2, Vector2]>,
    ellipse: EllipseEntityData,
  ) => {
    for (const [start, end] of segments) {
      for (const hit of lineEllipseIntersections(start, end, ellipse)) {
        if (pointOnSegment(hit, start, end)) points.push(hit);
      }
    }
  };
  const circleEllipse = (circle: CircleLike, ellipse: EllipseEntityData) => {
    for (const hit of circleEllipseIntersections(
      asVector(circle.center),
      circle.radius,
      ellipse,
    )) {
      if (circle.type === 'arc' && !arcContainsPoint(circle, hit)) continue;
      points.push(hit);
    }
  };
  const segmentCircle = (
    segments: Array<[Vector2, Vector2]>,
    circle: CircleLike,
  ) => {
    for (const [start, end] of segments) {
      for (const hit of segmentCircleIntersections(
        start,
        end,
        asVector(circle.center),
        circle.radius,
      )) {
        if (circle.type === 'arc' && !arcContainsPoint(circle, hit)) continue;
        points.push(hit);
      }
    }
  };
  for (const [aStart, aEnd] of cutterSegments(first)) {
    for (const [bStart, bEnd] of cutterSegments(second)) {
      const hit = segmentIntersection(aStart, aEnd, bStart, bEnd);
      if (hit) points.push(hit);
    }
  }
  const firstCircle = circleOf(first);
  const secondCircle = circleOf(second);
  if (secondCircle) segmentCircle(cutterSegments(first), secondCircle);
  if (firstCircle) segmentCircle(cutterSegments(second), firstCircle);
  if (firstCircle && secondCircle) {
    for (const hit of circleIntersections(
      asVector(firstCircle.center),
      firstCircle.radius,
      asVector(secondCircle.center),
      secondCircle.radius,
    )) {
      if (firstCircle.type === 'arc' && !arcContainsPoint(firstCircle, hit))
        continue;
      if (secondCircle.type === 'arc' && !arcContainsPoint(secondCircle, hit))
        continue;
      points.push(hit);
    }
  }
  const firstEllipse = ellipseOf(first);
  const secondEllipse = ellipseOf(second);
  if (secondEllipse) {
    segmentEllipse(cutterSegments(first), secondEllipse);
    if (firstCircle) circleEllipse(firstCircle, secondEllipse);
  }
  if (firstEllipse) {
    segmentEllipse(cutterSegments(second), firstEllipse);
    if (secondCircle) circleEllipse(secondCircle, firstEllipse);
  }
  return points;
}

/**
 * Splits an open line, polyline or arc at every given point that lies
 * strictly inside it (Graphite Segment tool: split at the intersections
 * with preselected boundary objects). Points are deduplicated and applied
 * one by one through splitEntityAtPoint, so endpoint hits and slivers are
 * skipped the same way as the single-point split. Returns null when no
 * point splits anything; every fragment gets a fresh id.
 */
export function splitEntityAtPoints(
  target: GeometryEntityData,
  points: readonly Vector2[],
  createId: () => string,
): GeometryEntityData[] | null {
  const tolerance = 1e-6;
  const unique: Vector2[] = [];
  for (const point of points) {
    if (!unique.some((other) => distance(point, other) <= tolerance))
      unique.push(point);
  }
  let fragments: GeometryEntityData[] = [target];
  let split = false;
  for (const point of unique) {
    for (let index = 0; index < fragments.length; index++) {
      const result = splitEntityAtPoint(
        fragments[index]!,
        point,
        tolerance,
        createId,
      );
      if (!result) continue;
      fragments = [
        ...fragments.slice(0, index),
        ...result,
        ...fragments.slice(index + 1),
      ];
      split = true;
      break;
    }
  }
  return split ? fragments : null;
}

function contactTolerance(...points: Vector2[]): number {
  const magnitude = points.reduce(
    (max, point) => Math.max(max, Math.abs(point.x), Math.abs(point.y)),
    1,
  );
  return Math.max(EDIT_EPSILON, 16 * Number.EPSILON * magnitude);
}

function segmentContainsPoint(
  point: Vector2,
  start: Vector2,
  end: Vector2,
): boolean {
  const direction = subtract(end, start);
  const denominator = lengthSquared(direction);
  const tolerance = contactTolerance(point, start, end);
  if (denominator <= EDIT_EPSILON) return distance(point, start) <= tolerance;
  const t = dot(subtract(point, start), direction) / denominator;
  return (
    t >= -EDIT_EPSILON &&
    t <= 1 + EDIT_EPSILON &&
    distance(point, projectPointToSegment(point, start, end)) <= tolerance
  );
}

/** Finds the nearest intersection on the ray starting at `origin`. */
function nearestRayIntersection(
  origin: Vector2,
  direction: Vector2,
  entities: readonly GeometryEntityData[],
  targetId: string,
): { point: Vector2; distance: number } | null {
  if (lengthSquared(direction) <= EDIT_EPSILON) return null;
  let nearest: { point: Vector2; distance: number } | null = null;
  const consider = (point: Vector2) => {
    // A contact at the picked end is not a new extend target.
    if (dot(subtract(point, origin), direction) <= EDIT_EPSILON) return;
    const currentDistance = distance(origin, point);
    if (!nearest || currentDistance < nearest.distance)
      nearest = { point, distance: currentDistance };
  };
  const rayEnd = add(origin, direction);
  for (const entity of entities) {
    if (entity.id === targetId) continue;
    for (const [start, end] of cutterSegments(entity)) {
      const hit = lineIntersection(origin, rayEnd, start, end);
      if (hit && segmentContainsPoint(hit, start, end)) consider(hit);
      // Parallel segments give no line intersection. An endpoint on the ray's
      // line still bounds the extension (collinear continuation). Direction is
      // unit length, so the cross product is the perpendicular distance.
      for (const endpoint of [start, end]) {
        const offset = subtract(endpoint, origin);
        if (
          Math.abs(offset.x * direction.y - offset.y * direction.x) <=
          contactTolerance(endpoint, origin)
        )
          consider(endpoint);
      }
    }
    if (entity.type === 'ellipse') {
      for (const hit of lineEllipseIntersections(origin, rayEnd, entity))
        consider(hit);
    }
    if (entity.type === 'circle' || entity.type === 'arc') {
      for (const hit of lineCircleIntersections(
        origin,
        rayEnd,
        asVector(entity.center),
        entity.radius,
      )) {
        if (entity.type === 'arc') {
          const radians = angle(subtract(hit, asVector(entity.center)));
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
        consider(hit);
      }
    }
  }
  return nearest;
}

function arcIntersectionAngles(
  target: ArcEntityData,
  entities: readonly GeometryEntityData[],
): number[] {
  const center = asVector(target.center);
  const result: number[] = [];
  const addHit = (hit: Vector2) => result.push(angle(subtract(hit, center)));
  for (const entity of entities) {
    if (entity.id === target.id) continue;
    for (const [start, end] of cutterSegments(entity)) {
      for (const hit of segmentCircleIntersections(
        start,
        end,
        center,
        target.radius,
      ))
        addHit(hit);
    }
    if (entity.type === 'circle' || entity.type === 'arc') {
      const otherCenter = asVector(entity.center);
      for (const hit of circleIntersections(
        center,
        target.radius,
        otherCenter,
        entity.radius,
      )) {
        if (entity.type === 'arc') {
          const radians = angle(subtract(hit, otherCenter));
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
        addHit(hit);
      }
    }
    if (entity.type === 'ellipse') {
      for (const hit of circleEllipseIntersections(
        center,
        target.radius,
        entity,
      ))
        addHit(hit);
    }
  }
  return result;
}

/** Extends the target end nearest to `pick` to the supporting-line intersection.
 *  The boundary is only a reference and is never shortened or otherwise changed. */
export function extendLineToLine(
  target: LineEntityData,
  boundary: LineEntityData,
  pick: Vector2,
): LineEntityData | null {
  if (target.id === boundary.id) return null;
  const start = asVector(target.start),
    end = asVector(target.end);
  const boundaryStart = asVector(boundary.start),
    boundaryEnd = asVector(boundary.end);
  const direction = subtract(end, start);
  const denominator = lengthSquared(direction);
  if (
    denominator <= EDIT_EPSILON ||
    lengthSquared(subtract(boundaryEnd, boundaryStart)) <= EDIT_EPSILON
  )
    return null;
  const intersection = lineIntersection(start, end, boundaryStart, boundaryEnd);
  if (!intersection) return null;
  const atStart = distance(pick, start) <= distance(pick, end);
  const origin = atStart ? start : end;
  const other = atStart ? end : start;
  const outward = subtract(origin, other);
  const along = dot(subtract(intersection, other), outward) / denominator;
  // Values up to 1 would shorten the target or leave it unchanged.
  if (along <= 1 + EDIT_EPSILON) return null;
  return atStart
    ? { ...target, start: intersection }
    : { ...target, end: intersection };
}

/** Extends the picked open end to the nearest boundary in its forward path. */
export function extendEntityAtPoint(
  target: GeometryEntityData,
  entities: readonly GeometryEntityData[],
  pick: Vector2,
  tolerance: number,
): GeometryEntityData | null {
  if (target.type === 'line') {
    const start = asVector(target.start),
      end = asVector(target.end);
    const atStart = distance(pick, start) <= distance(pick, end);
    const origin = atStart ? start : end;
    if (distance(pick, origin) > tolerance) return null;
    const direction = normalize(subtract(origin, atStart ? end : start));
    const hit = nearestRayIntersection(origin, direction, entities, target.id);
    if (!hit || hit.distance <= EDIT_EPSILON) return null;
    return atStart
      ? { ...target, start: hit.point }
      : { ...target, end: hit.point };
  }

  if (target.type === 'arc') {
    const start = pointOnCircle(
      target.center,
      target.radius,
      target.startAngle,
    );
    const end = pointOnCircle(target.center, target.radius, target.endAngle);
    const atStart = distance(pick, start) <= distance(pick, end);
    if (distance(pick, atStart ? start : end) > tolerance) return null;
    const endpointAngle = atStart ? target.startAngle : target.endAngle;
    const counterClockwise = target.counterClockwise !== false;
    const sweep = counterClockwise
      ? normalizedAngle(target.endAngle - target.startAngle)
      : normalizedAngle(target.startAngle - target.endAngle);
    if (sweep <= EDIT_EPSILON) return null;
    const direction = atStart
      ? counterClockwise
        ? -1
        : 1
      : counterClockwise
        ? 1
        : -1;
    let nearest: { radians: number; delta: number } | null = null;
    for (const candidate of arcIntersectionAngles(target, entities)) {
      const delta =
        direction > 0
          ? normalizedAngle(candidate - endpointAngle)
          : normalizedAngle(endpointAngle - candidate);
      // Do not wrap through the existing arc body or stop at its endpoint.
      if (delta <= EDIT_EPSILON || delta >= TAU - sweep - EDIT_EPSILON)
        continue;
      if (!nearest || delta < nearest.delta)
        nearest = { radians: candidate, delta };
    }
    if (!nearest || nearest.delta <= EDIT_EPSILON) return null;
    return atStart
      ? { ...target, startAngle: nearest.radians }
      : { ...target, endAngle: nearest.radians };
  }

  if (target.type !== 'polyline' || target.closed) return null;
  const vertices = target.vertices.map(asVector);
  if (vertices.length < 2) return null;
  const first = vertices[0]!,
    last = vertices.at(-1)!;
  const atStart = distance(pick, first) <= distance(pick, last);
  const origin = atStart ? first : last;
  if (distance(pick, origin) > tolerance) return null;
  const neighbor = atStart ? vertices[1]! : vertices[vertices.length - 2]!;
  const direction = normalize(subtract(origin, neighbor));
  const hit = nearestRayIntersection(origin, direction, entities, target.id);
  if (!hit || hit.distance <= EDIT_EPSILON) return null;
  const next = target.vertices.map((vertex) => ({ ...vertex }));
  next[atStart ? 0 : next.length - 1] = hit.point;
  return { ...target, vertices: next };
}
