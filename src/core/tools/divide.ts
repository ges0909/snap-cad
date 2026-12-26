import type {
  ArcEntityData,
  GeometryEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import {
  dimensionsWithTargets,
  hatchesWithBoundaries,
  remapDimensionsForSplit,
} from '../entities/integrity';
import { distance, EPSILON } from '../math/Vector2';

/** Why a divide request was rejected; the UI maps each reason to a localized message. */
export type DivideRejection =
  | 'invalidCount'
  | 'closedPolyline'
  | 'smartWall'
  | 'unsupported'
  | 'degenerate';

export type DividePlan =
  | {
      ok: true;
      parts: {
        original: GeometryEntityData;
        fragments: GeometryEntityData[];
      }[];
    }
  | { ok: false; reason: DivideRejection };

const lerpPoint = (a: Point2D, b: Point2D, t: number): Point2D => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** N line fragments of equal length. All fragments get fresh ids, like splitEntityAtPoint. */
function divideLine(
  target: LineEntityData,
  count: number,
  createId: () => string,
): LineEntityData[] | null {
  if (distance(target.start, target.end) <= EPSILON) return null;
  return Array.from({ length: count }, (_, index) => ({
    ...target,
    id: createId(),
    start: lerpPoint(target.start, target.end, index / count),
    end: lerpPoint(target.start, target.end, (index + 1) / count),
  }));
}

/** N arc fragments of equal sweep. Center, radius and direction stay untouched. */
function divideArc(
  target: ArcEntityData,
  count: number,
  createId: () => string,
): ArcEntityData[] | null {
  if (target.radius <= EPSILON) return null;
  const counterClockwise = target.counterClockwise !== false;
  const TAU = Math.PI * 2;
  const norm = (value: number) => ((value % TAU) + TAU) % TAU;
  const sweep = counterClockwise
    ? norm(target.endAngle - target.startAngle)
    : norm(target.startAngle - target.endAngle);
  if (sweep <= EPSILON) return null;
  const sign = counterClockwise ? 1 : -1;
  return Array.from({ length: count }, (_, index) => ({
    ...target,
    id: createId(),
    startAngle: target.startAngle + (sign * sweep * index) / count,
    endAngle: target.startAngle + (sign * sweep * (index + 1)) / count,
  }));
}

/**
 * N open polyline chains of equal total arc length across the whole chain.
 * Existing vertices stay in place; division points are inserted, and a
 * division point landing on a vertex snaps to that vertex exactly.
 */
function dividePolyline(
  target: PolylineEntityData,
  count: number,
  createId: () => string,
): PolylineEntityData[] | null {
  const vertices = target.vertices;
  if (vertices.length < 2) return null;
  const cumulative: number[] = [0];
  for (let index = 1; index < vertices.length; index++) {
    cumulative.push(
      cumulative[index - 1]! + distance(vertices[index - 1]!, vertices[index]!),
    );
  }
  const total = cumulative[cumulative.length - 1]!;
  if (total <= EPSILON) return null;
  const snap = Math.max(EPSILON, total * 1e-9);

  const pointAtLength = (arcLength: number): Point2D => {
    for (let index = 0; index < cumulative.length; index++) {
      if (Math.abs(cumulative[index]! - arcLength) <= snap)
        return { ...vertices[index]! };
    }
    let segment = 0;
    while (cumulative[segment + 1]! < arcLength) segment += 1;
    const segmentLength = cumulative[segment + 1]! - cumulative[segment]!;
    const t =
      segmentLength <= EPSILON
        ? 0
        : (arcLength - cumulative[segment]!) / segmentLength;
    return lerpPoint(vertices[segment]!, vertices[segment + 1]!, t);
  };

  const fragments: PolylineEntityData[] = [];
  for (let part = 0; part < count; part++) {
    const from = (total * part) / count;
    const to = (total * (part + 1)) / count;
    const chain: Point2D[] = [pointAtLength(from)];
    for (let index = 1; index < vertices.length - 1; index++) {
      const at = cumulative[index]!;
      if (at <= from + snap || at >= to - snap) continue;
      const previous = chain[chain.length - 1]!;
      if (distance(previous, vertices[index]!) <= snap) continue;
      chain.push({ ...vertices[index]! });
    }
    const end = pointAtLength(to);
    if (distance(chain[chain.length - 1]!, end) > snap) chain.push(end);
    fragments.push({
      ...target,
      id: createId(),
      vertices: chain,
      closed: false,
    });
  }
  return fragments;
}

/**
 * Plans dividing every given entity into `count` equal parts. Pure: the input
 * entities are never modified. Any rejection aborts the whole plan, so the
 * caller can leave document and revision untouched. Layers, styles, groups
 * and other properties carry over to every fragment via the entity spread.
 */
export function planDivide(
  entities: readonly GeometryEntityData[],
  count: number,
  createId: () => string,
): DividePlan {
  if (!Number.isInteger(count) || count < 2)
    return { ok: false, reason: 'invalidCount' };
  const parts: {
    original: GeometryEntityData;
    fragments: GeometryEntityData[];
  }[] = [];
  for (const entity of entities) {
    // Smart Wall marker: wallThickness set (same check as isSmartWall, but
    // without its type predicate narrowing away plain polylines here).
    if (entity.type === 'polyline' && entity.wallThickness !== undefined)
      return { ok: false, reason: 'smartWall' };
    let fragments: GeometryEntityData[] | null = null;
    if (entity.type === 'line') {
      fragments = divideLine(entity, count, createId);
    } else if (entity.type === 'arc') {
      fragments = divideArc(entity, count, createId);
    } else if (entity.type === 'polyline') {
      if (entity.closed) return { ok: false, reason: 'closedPolyline' };
      fragments = dividePolyline(entity, count, createId);
    } else {
      return { ok: false, reason: 'unsupported' };
    }
    if (!fragments) return { ok: false, reason: 'degenerate' };
    parts.push({ original: entity, fragments });
  }
  if (parts.length === 0) return { ok: false, reason: 'unsupported' };
  return { ok: true, parts };
}

export type DivideOutcome =
  | { ok: true; document: SnapCadDocument; fragmentIds: string[] }
  | { ok: false; reason: DivideRejection };

/**
 * Applies a divide plan to a document: entities are replaced by their
 * fragments, dimension anchors remap through the split conventions and
 * orphaned dimensions and hatches are pruned. Rejections return the reason
 * without touching the document, so the caller keeps document and revision
 * unchanged. The caller records exactly one history step for the outcome.
 */
export function applyDivide(
  document: SnapCadDocument,
  entityIds: readonly string[],
  count: number,
  createId: () => string,
): DivideOutcome {
  const ids = new Set(entityIds);
  const selected = document.entities.filter((entity) => ids.has(entity.id));
  const plan = planDivide(selected, count, createId);
  if (!plan.ok) return plan;
  const entitiesBefore = document.entities;
  const replacementById = new Map(
    plan.parts.map((part) => [part.original.id, part.fragments]),
  );
  const entities = document.entities.flatMap(
    (entity) => replacementById.get(entity.id) ?? [entity],
  );
  let dimensions = document.dimensions;
  for (const part of plan.parts) {
    dimensions = remapDimensionsForSplit(
      dimensions,
      part.original,
      part.fragments,
    );
  }
  dimensions = dimensionsWithTargets(dimensions, entities, entitiesBefore);
  const next: SnapCadDocument = { ...document, entities, dimensions };
  if (document.hatches) {
    next.hatches = hatchesWithBoundaries(document.hatches, entities);
  }
  return {
    ok: true,
    document: next,
    fragmentIds: plan.parts.flatMap((part) =>
      part.fragments.map((fragment) => fragment.id),
    ),
  };
}
