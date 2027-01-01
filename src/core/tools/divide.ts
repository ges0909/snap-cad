import type {
  ArcEntityData,
  CircleEntityData,
  GeometryEntityBaseData,
  GeometryEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
  RectangleEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import {
  dimensionsWithTargets,
  hatchesWithBoundaries,
  remapDimensionsForSplit,
} from '../entities/integrity';
import { rectangleCorners } from '../entities/geometry';
import { hatchBoundaryIds } from '../entities/hatch';
import { distance, EPSILON } from '../math/Vector2';

/** Why a divide request was rejected; the UI maps each reason to a localized message. */
export type DivideRejection =
  | 'invalidCount'
  | 'tooManyParts'
  | 'smartWall'
  | 'unsupported'
  | 'degenerate'
  | 'hatchBoundary'
  | 'entityLocked';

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

/**
 * Divide fragments are independent geometry, not the original corner
 * connector, and internal fragment ends are artificial division points:
 * strip the connector marker from every fragment and keep arrowheads only
 * on the original outer ends (first fragment arrowStart, last arrowEnd).
 * arrowWidth stays as width metadata on every fragment. Fragment order
 * follows the division, so this holds for clockwise arcs too.
 */
function cleanFragmentMarkers<T extends LineEntityData | ArcEntityData>(
  fragments: T[],
): T[] {
  return fragments.map((fragment, index) => {
    const cleaned = { ...fragment };
    delete cleaned.cornerConnector;
    if (index > 0) delete cleaned.arrowStart;
    if (index < fragments.length - 1) delete cleaned.arrowEnd;
    return cleaned;
  });
}

/**
 * Caps the total fragments one divide creates (count x selection size): a huge
 * count would otherwise spawn fragments synchronously and freeze the tab.
 */
const MAX_DIVIDE_FRAGMENTS = 10000;

/** N line fragments of equal length. All fragments get fresh ids, like splitEntityAtPoint. */
function divideLine(
  target: LineEntityData,
  count: number,
  createId: () => string,
): LineEntityData[] | null {
  if (distance(target.start, target.end) <= EPSILON) return null;
  return cleanFragmentMarkers(
    Array.from({ length: count }, (_, index) => ({
      ...target,
      id: createId(),
      start: lerpPoint(target.start, target.end, index / count),
      end: lerpPoint(target.start, target.end, (index + 1) / count),
    })),
  );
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
  return cleanFragmentMarkers(
    Array.from({ length: count }, (_, index) => ({
      ...target,
      id: createId(),
      startAngle: target.startAngle + (sign * sweep * index) / count,
      endAngle: target.startAngle + (sign * sweep * (index + 1)) / count,
    })),
  );
}

/**
 * Point chains of `count` fragments with equal total arc length along an open
 * point chain. Existing vertices stay in place; division points are inserted,
 * and a division point landing on a vertex snaps to that vertex exactly.
 * Returns null for degenerate chains.
 */
function divideChainPoints(
  vertices: readonly Point2D[],
  count: number,
): Point2D[][] | null {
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

  const fragments: Point2D[][] = [];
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
    if (chain.length < 2) return null;
    fragments.push(chain);
  }
  return fragments;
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
  const chains = divideChainPoints(target.vertices, count);
  if (!chains) return null;
  return chains.map((chain) => ({
    ...target,
    id: createId(),
    vertices: chain,
    closed: false,
  }));
}

/**
 * Number of distinct vertices (a vertex counts when no earlier vertex lies
 * within EPSILON), counted with a spatial hash instead of the quadratic
 * pairwise scan. Every vertex joins the hash, kept or not, so chained
 * near-duplicates behave exactly like the pairwise scan. The cell size stays
 * above the EPSILON search radius (one ring of neighbor cells covers it) and
 * keeps the cell keys exact at large coordinates.
 */
function countDistinctVertices(vertices: readonly Point2D[]): number {
  const CELL = 1e-6;
  const cells = new Map<string, Point2D[]>();
  let distinct = 0;
  for (const vertex of vertices) {
    const cx = Math.round(vertex.x / CELL);
    const cy = Math.round(vertex.y / CELL);
    let duplicate = false;
    for (let ox = -1; ox <= 1 && !duplicate; ox++) {
      for (let oy = -1; oy <= 1 && !duplicate; oy++) {
        for (const other of cells.get(`${cx + ox}:${cy + oy}`) ?? []) {
          if (distance(vertex, other) <= EPSILON) {
            duplicate = true;
            break;
          }
        }
      }
    }
    if (!duplicate) distinct++;
    const key = `${cx}:${cy}`;
    const cell = cells.get(key);
    if (cell) cell.push(vertex);
    else cells.set(key, [vertex]);
  }
  return distinct;
}

/**
 * N open polyline fragments of equal total arc length around a closed chain,
 * including the edge from the last vertex back to the first. Fragments stay
 * polylines with closed=false, even when they hold only two points.
 */
function divideClosedPolyline(
  target: PolylineEntityData,
  count: number,
  createId: () => string,
): PolylineEntityData[] | null {
  let vertices = target.vertices;
  // A repeated copy of the first vertex at the end must not create a
  // zero-length closing edge or duplicate points.
  if (
    vertices.length > 1 &&
    distance(vertices[0]!, vertices[vertices.length - 1]!) <= EPSILON
  ) {
    vertices = vertices.slice(0, -1);
  }
  if (countDistinctVertices(vertices) < 3) return null;
  // Append the first vertex so the closing edge takes part in the length.
  const chains = divideChainPoints([...vertices, vertices[0]!], count);
  if (!chains) return null;
  return chains.map((chain) => ({
    ...target,
    id: createId(),
    vertices: chain,
    closed: false,
  }));
}

/** Common entity properties carried over when the fragment type changes. */
function copyBase(
  target: GeometryEntityData,
  id: string,
): GeometryEntityBaseData {
  const base: GeometryEntityBaseData = { id, layerId: target.layerId };
  if (target.locked !== undefined) base.locked = target.locked;
  if (target.groupId !== undefined) base.groupId = target.groupId;
  if (target.color !== undefined) base.color = target.color;
  if (target.lineWidth !== undefined) base.lineWidth = target.lineWidth;
  if (target.lineStyle !== undefined) base.lineStyle = target.lineStyle;
  if (target.provenance !== undefined) base.provenance = target.provenance;
  if (target.batchId !== undefined) base.batchId = target.batchId;
  return base;
}

/**
 * N arc fragments of equal sweep 2π/N, starting deterministically at angle 0
 * counter-clockwise. The last arc ends at 2π so no fragment collapses to a
 * zero sweep through angle normalization; neighbouring arcs share their
 * boundary angles exactly.
 */
function divideCircle(
  target: CircleEntityData,
  count: number,
  createId: () => string,
): ArcEntityData[] | null {
  if (target.radius <= EPSILON) return null;
  const TAU = Math.PI * 2;
  const sweep = TAU / count;
  return Array.from({ length: count }, (_, index) => ({
    ...copyBase(target, createId()),
    type: 'arc' as const,
    center: { ...target.center },
    radius: target.radius,
    startAngle: sweep * index,
    endAngle: index === count - 1 ? TAU : sweep * (index + 1),
    counterClockwise: true,
  }));
}

/**
 * N fragments of equal arc length along the rectangle perimeter, starting at
 * the first corner of rectangleCorners() and including the closing side.
 * Rotation is preserved because the corners already carry it. A fragment
 * lying on one side becomes a line; a fragment spanning corners becomes an
 * open polyline holding the original corner points. Only common base
 * properties carry over, never rectangle-specific fields.
 */
function divideRectangle(
  target: RectangleEntityData,
  count: number,
  createId: () => string,
): GeometryEntityData[] | null {
  if (target.width <= EPSILON || target.height <= EPSILON) return null;
  const corners = rectangleCorners(
    target.origin,
    target.width,
    target.height,
    target.rotation,
  );
  const chains = divideChainPoints([...corners, corners[0]!], count);
  if (!chains) return null;
  return chains.map((chain): GeometryEntityData => {
    const base = copyBase(target, createId());
    return chain.length === 2
      ? { ...base, type: 'line', start: chain[0]!, end: chain[1]! }
      : { ...base, type: 'polyline', vertices: chain, closed: false };
  });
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
  // Selection rejections are more specific than the cap: report them even
  // when count x selection size exceeds it. Fragment generation stays below
  // the cap so an over-cap selection never spawns fragments.
  for (const entity of entities) {
    if (entity.locked) return { ok: false, reason: 'entityLocked' };
    // Smart Wall marker: wallThickness set (same check as isSmartWall, but
    // without its type predicate narrowing away plain polylines here).
    if (entity.type === 'polyline' && entity.wallThickness !== undefined)
      return { ok: false, reason: 'smartWall' };
    // Infinite construction lines render across the whole viewport; every
    // fragment would inherit the marker and render infinitely too, so the
    // selection is rejected instead of copying the marker onto fragments.
    if (entity.type === 'line' && entity.infiniteConstruction)
      return { ok: false, reason: 'unsupported' };
    switch (entity.type) {
      case 'line':
      case 'arc':
      case 'circle':
      case 'rectangle':
      case 'polyline':
        break;
      default:
        return { ok: false, reason: 'unsupported' };
    }
  }
  if (count * entities.length > MAX_DIVIDE_FRAGMENTS)
    return { ok: false, reason: 'tooManyParts' };
  const parts: {
    original: GeometryEntityData;
    fragments: GeometryEntityData[];
  }[] = [];
  for (const entity of entities) {
    let fragments: GeometryEntityData[] | null = null;
    if (entity.type === 'line') {
      fragments = divideLine(entity, count, createId);
    } else if (entity.type === 'arc') {
      fragments = divideArc(entity, count, createId);
    } else if (entity.type === 'circle') {
      fragments = divideCircle(entity, count, createId);
    } else if (entity.type === 'rectangle') {
      fragments = divideRectangle(entity, count, createId);
    } else if (entity.type === 'polyline') {
      fragments = entity.closed
        ? divideClosedPolyline(entity, count, createId)
        : dividePolyline(entity, count, createId);
    } else {
      // Unreachable: unsupported types are rejected above.
      return { ok: false, reason: 'unsupported' };
    }
    if (!fragments) return { ok: false, reason: 'degenerate' };
    parts.push({ original: entity, fragments });
  }
  if (parts.length === 0) return { ok: false, reason: 'unsupported' };
  return { ok: true, parts };
}

export type DivideOutcome =
  | { ok: true; document: ScattoCadDocument; fragmentIds: string[] }
  | { ok: false; reason: DivideRejection };

/**
 * Applies a divide plan to a document: entities are replaced by their
 * fragments, dimension anchors remap through the split conventions and
 * orphaned dimensions and hatches are pruned. Rejections return the reason
 * without touching the document, so the caller keeps document and revision
 * unchanged. The caller records exactly one history step for the outcome.
 */
export function applyDivide(
  document: ScattoCadDocument,
  entityIds: readonly string[],
  count: number,
  createId: () => string,
): DivideOutcome {
  const ids = new Set(entityIds);
  const selected = document.entities.filter((entity) => ids.has(entity.id));
  // Hatch boundaries must stay single closed entities; dividing one would
  // silently invalidate its hatch, so reject the whole selection instead of
  // letting the hatch be pruned away. Checked before planning so this
  // selection property wins over count-related rejections.
  const boundaryIds = hatchBoundaryIds(document.hatches);
  if (selected.some((entity) => boundaryIds.has(entity.id)))
    return { ok: false, reason: 'hatchBoundary' };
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
  const next: ScattoCadDocument = { ...document, entities, dimensions };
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
