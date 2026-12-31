import type {
  LineEntityData,
  Point2D,
  PolylineEntityData,
  RectangleEntityData,
  UnitSystem,
} from '../storage/DocumentSchema';
import { MM_PER_UNIT } from '../math/units';
import { rectangleCorners } from '../entities/geometry';
import {
  add,
  distance,
  dot,
  lengthSquared,
  lineIntersection,
  normalize,
  projectPointToSegment,
  scale,
  subtract,
  type Vector2,
} from '../math/Vector2';

type ChamferFailure =
  'parallel' | 'invalidDistance' | 'tooLarge' | 'unsupported' | 'smartWall';

type ChamferOutcome =
  | {
      ok: true;
      first: LineEntityData;
      second: LineEntityData;
      chamfer: LineEntityData;
      /** Previous positions of the moved (corner-side) endpoints. */
      cornerEnds: [Point2D, Point2D];
    }
  | { ok: false; reason: ChamferFailure };

const EPSILON = 1e-9;

/** Graphite default chamfer distance: 0.25 inch, converted to document units. */
export function defaultChamferDistance(units: UnitSystem): number {
  return (0.25 * MM_PER_UNIT['inch']) / MM_PER_UNIT[units];
}

interface ChamferedSide {
  line: LineEntityData;
  point: Vector2;
  /** Previous position of the moved (corner-side) endpoint. */
  previous: Point2D;
  /**
   * Projection of the far (stationary) endpoint onto the picked ray from the
   * corner. The chamfer distance must stay below it, or the moved endpoint
   * crosses the stationary one and the line flips.
   */
  farSide: number;
}

/**
 * Moves the endpoint of `line` on the corner side to the point `chamferDistance`
 * away from `corner` on the picked side. Trims when the endpoint lies beyond that
 * point, extends when it lies short of it. A pick exactly on the corner (endpoint
 * snap) takes the side of the line body. Returns null only for degenerate lines.
 */
function chamferedSide(
  line: LineEntityData,
  pick: Vector2,
  corner: Vector2,
  chamferDistance: number,
): ChamferedSide | null {
  const direction = subtract(line.end, line.start);
  const denominator = lengthSquared(direction);
  if (denominator <= EPSILON) return null;
  const unit = normalize(direction);
  // Side of the corner the pick lies on, measured along the line.
  const t = dot(subtract(pick, line.start), direction) / denominator;
  const projected = add(line.start, scale(direction, t));
  let side = dot(subtract(projected, corner), unit);
  if (Math.abs(side) <= EPSILON) {
    // Pick on the corner (endpoint snap lands exactly there): the line body
    // defines the side, so use the endpoint farther from the corner.
    const farther =
      distance(line.start, corner) >= distance(line.end, corner)
        ? line.start
        : line.end;
    side = dot(subtract(farther, corner), unit);
  }
  if (Math.abs(side) <= EPSILON) return null;
  const pickDirection = scale(unit, side > 0 ? 1 : -1);
  const point = add(corner, scale(pickDirection, chamferDistance));
  // The endpoint on the corner side of the chamfer point (smaller distance along
  // the picked direction) moves to the chamfer point; the other endpoint stays.
  const startSide = dot(subtract(line.start, corner), pickDirection);
  const endSide = dot(subtract(line.end, corner), pickDirection);
  const farSide = Math.max(startSide, endSide);
  return startSide <= endSide
    ? { line: { ...line, start: point }, point, previous: line.start, farSide }
    : { line: { ...line, end: point }, point, previous: line.end, farSide };
}

/**
 * 2-entity chamfer (Graphite 10-2): cuts the corner between two lines at
 * `chamferDistance` from their intersection. The picked positions choose the
 * corner side on each line; both lines are trimmed or extended to the chamfer
 * points and a straight connecting line is created on `layerId`. Ids, layers
 * and styles of the existing lines are preserved. With `noTrim` (Graphite
 * Ctrl/Option = No trim) the lines keep their full length and only the
 * chamfer line is created; `cornerEnds` then holds the chamfer points so a
 * previous connector bridging them is still replaced. The inputs are not
 * modified.
 */
export function chamferLinePair(
  first: LineEntityData,
  firstPick: Vector2,
  second: LineEntityData,
  secondPick: Vector2,
  chamferDistance: number,
  layerId: string,
  createId: () => string,
  noTrim = false,
): ChamferOutcome {
  if (!Number.isFinite(chamferDistance) || chamferDistance <= 0)
    return { ok: false, reason: 'invalidDistance' };
  const corner = lineIntersection(
    first.start,
    first.end,
    second.start,
    second.end,
  );
  if (!corner) return { ok: false, reason: 'parallel' };
  const firstSide = chamferedSide(first, firstPick, corner, chamferDistance);
  const secondSide = chamferedSide(second, secondPick, corner, chamferDistance);
  if (!firstSide || !secondSide) return { ok: false, reason: 'parallel' };
  // The chamfer point must not reach past the far endpoint on the picked ray
  // (same guard as the polyline vertex workflow and cornerTrimLinePair),
  // or the moved endpoint crosses the stationary one and the line flips.
  if (
    chamferDistance >= firstSide.farSide ||
    chamferDistance >= secondSide.farSide
  )
    return { ok: false, reason: 'tooLarge' };
  return {
    ok: true,
    first: noTrim ? first : firstSide.line,
    second: noTrim ? second : secondSide.line,
    chamfer: {
      id: createId(),
      layerId,
      type: 'line',
      start: { x: firstSide.point.x, y: firstSide.point.y },
      end: { x: secondSide.point.x, y: secondSide.point.y },
      cornerConnector: true,
    },
    cornerEnds: noTrim
      ? [firstSide.point, secondSide.point]
      : [firstSide.previous, secondSide.previous],
  };
}

/** Index of the rectangle edge nearest to `pick` within `tolerance`, or null. */
export function rectangleEdgeIndexAt(
  rectangle: RectangleEntityData,
  pick: Vector2,
  tolerance: number,
): number | null {
  const corners = rectangleCorners(
    rectangle.origin,
    rectangle.width,
    rectangle.height,
    rectangle.rotation,
  );
  let best: { index: number; distance: number } | null = null;
  for (let index = 0; index < 4; index++) {
    const start = corners[index]!,
      end = corners[(index + 1) % 4]!;
    const current = distance(pick, projectPointToSegment(pick, start, end));
    if (current <= tolerance && (!best || current < best.distance))
      best = { index, distance: current };
  }
  return best?.index ?? null;
}

/** A chamfer input: a whole line, one side of a rectangle or one polyline segment. */
export type ChamferTarget =
  | { kind: 'line'; line: LineEntityData }
  | {
      kind: 'rectangleEdge';
      rectangle: RectangleEntityData;
      edgeIndex: number;
    }
  | {
      kind: 'polylineSegment';
      polyline: PolylineEntityData;
      segmentIndex: number;
    };

export interface DissolvedRectangle {
  rectangle: RectangleEntityData;
  edges: LineEntityData[];
}

type ChamferPlanOutcome =
  | {
      ok: true;
      kind: 'lines';
      /** Lines trimmed or extended in place; ids are preserved. */
      updated: LineEntityData[];
      /** Rectangles replaced by their four edge lines (Graphite style). */
      dissolved: DissolvedRectangle[];
      chamfer: LineEntityData;
      /** Previous positions of the moved (corner-side) endpoints. */
      cornerEnds: [Point2D, Point2D];
    }
  | {
      ok: true;
      kind: 'polyline';
      /** Vertex chamfer inside one polyline; the chamfer segment joins the chain. */
      original: PolylineEntityData;
      updated: PolylineEntityData;
    }
  | { ok: false; reason: ChamferFailure };

/** A chamfer or fillet input as a standalone line segment. */
export function segmentLine(target: ChamferTarget): LineEntityData {
  if (target.kind === 'line') return target.line;
  if (target.kind === 'polylineSegment') {
    const vertices = target.polyline.vertices;
    const start = vertices[target.segmentIndex]!;
    const end = vertices[(target.segmentIndex + 1) % vertices.length]!;
    return {
      id: `segment:${target.polyline.id}:${target.segmentIndex}`,
      layerId: target.polyline.layerId,
      type: 'line',
      start: { x: start.x, y: start.y },
      end: { x: end.x, y: end.y },
    };
  }
  const corners = rectangleCorners(
    target.rectangle.origin,
    target.rectangle.width,
    target.rectangle.height,
    target.rectangle.rotation,
  );
  const start = corners[target.edgeIndex]!,
    end = corners[(target.edgeIndex + 1) % 4]!;
  return {
    id: `edge:${target.rectangle.id}:${target.edgeIndex}`,
    layerId: target.rectangle.layerId,
    type: 'line',
    start: { x: start.x, y: start.y },
    end: { x: end.x, y: end.y },
  };
}

/** The picked side as a standalone line segment, e.g. for overlay previews. */
export function chamferSideSegment(target: ChamferTarget): LineEntityData {
  return segmentLine(target);
}

/** The four sides of a rectangle as separate lines, Graphite style. */
export function rectangleEdges(
  rectangle: RectangleEntityData,
  createId: () => string,
): LineEntityData[] {
  const corners = rectangleCorners(
    rectangle.origin,
    rectangle.width,
    rectangle.height,
    rectangle.rotation,
  );
  return corners.map((start, index) => {
    const end = corners[(index + 1) % 4]!;
    return {
      id: createId(),
      layerId: rectangle.layerId,
      groupId: rectangle.groupId,
      color: rectangle.color,
      lineWidth: rectangle.lineWidth,
      lineStyle: rectangle.lineStyle,
      type: 'line',
      start: { x: start.x, y: start.y },
      end: { x: end.x, y: end.y },
    };
  });
}

/** Index of the polyline segment nearest to `pick` within `tolerance`, or null. */
export function polylineSegmentIndexAt(
  polyline: PolylineEntityData,
  pick: Vector2,
  tolerance: number,
): number | null {
  const vertices = polyline.vertices;
  const count = vertices.length - 1 + (polyline.closed ? 1 : 0);
  let best: { index: number; distance: number } | null = null;
  for (let index = 0; index < count; index++) {
    const start = vertices[index]!,
      end = vertices[(index + 1) % vertices.length]!;
    const current = distance(pick, projectPointToSegment(pick, start, end));
    if (current <= tolerance && (!best || current < best.distance))
      best = { index, distance: current };
  }
  return best?.index ?? null;
}

/**
 * Chamfers the corner shared by two adjacent segments of one polyline: the
 * shared vertex is replaced by the two chamfer points and the chamfer segment
 * becomes part of the chain. Rejects non-adjacent segments ('unsupported') and
 * distances reaching past a neighbouring vertex ('tooLarge').
 */
function chamferPolylineVertex(
  polyline: PolylineEntityData,
  firstSegment: number,
  secondSegment: number,
  chamferDistance: number,
):
  | { ok: true; updated: PolylineEntityData }
  | { ok: false; reason: ChamferFailure } {
  // Smart Wall marker: wallThickness set (same check as isSmartWall, but
  // without its type predicate narrowing the parameter to never here).
  // Smart walls re-resolve from their sources; an in-chain chamfer would
  // leave stale provenance, so reject them here like planDivide does.
  if (polyline.wallThickness !== undefined)
    return { ok: false, reason: 'smartWall' };
  const vertices = polyline.vertices;
  const count = vertices.length;
  const closed = polyline.closed === true;
  const segmentCount = count - 1 + (closed ? 1 : 0);
  const a = Math.min(firstSegment, secondSegment);
  const b = Math.max(firstSegment, secondSegment);
  if (segmentCount < 2 || a === b || a < 0 || b >= segmentCount)
    return { ok: false, reason: 'unsupported' };
  // Consecutive segments share vertex b; the closed wrap pair (0, last) shares vertex 0.
  const wrap = closed && a === 0 && b === segmentCount - 1;
  if (b !== a + 1 && !wrap) return { ok: false, reason: 'unsupported' };
  const corner = wrap ? 0 : b;
  const cornerPoint = vertices[corner]!;
  const previous = vertices[(corner - 1 + count) % count]!;
  const next = vertices[(corner + 1) % count]!;
  const previousLength = distance(cornerPoint, previous);
  const nextLength = distance(cornerPoint, next);
  if (
    previousLength <= 0 ||
    nextLength <= 0 ||
    chamferDistance >= previousLength ||
    chamferDistance >= nextLength
  )
    return { ok: false, reason: 'tooLarge' };
  const towards = (target: Point2D): Point2D => {
    const length = distance(cornerPoint, target);
    return {
      x:
        cornerPoint.x + ((target.x - cornerPoint.x) / length) * chamferDistance,
      y:
        cornerPoint.y + ((target.y - cornerPoint.y) / length) * chamferDistance,
    };
  };
  const before = towards(previous);
  const after = towards(next);
  const updated =
    closed && corner === 0
      ? [before, after, ...vertices.slice(1)]
      : [
          ...vertices.slice(0, corner),
          before,
          after,
          ...vertices.slice(corner + 1),
        ];
  return { ok: true, updated: { ...polyline, vertices: updated } };
}

/**
 * Plans a 2-entity chamfer over lines, rectangle sides and polyline segments.
 * Picked rectangle sides dissolve their whole rectangle into four edge lines
 * (fresh ids, layer, group and style copied); the picked edges carry the
 * chamfered geometry. Two adjacent segments of the same polyline chamfer their
 * shared vertex inside the chain. Existing lines are modified in place.
 * The inputs are not modified.
 */
export function planChamfer(
  first: ChamferTarget,
  firstPick: Vector2,
  second: ChamferTarget,
  secondPick: Vector2,
  chamferDistance: number,
  layerId: string,
  createId: () => string,
  noTrim = false,
): ChamferPlanOutcome {
  if (!Number.isFinite(chamferDistance) || chamferDistance <= 0)
    return { ok: false, reason: 'invalidDistance' };
  if (first.kind === 'polylineSegment' || second.kind === 'polylineSegment') {
    // No-trim keeps the chain untouched; the vertex workflow has no
    // untrimmed variant, so the combination is rejected as unsupported.
    if (noTrim) return { ok: false, reason: 'unsupported' };
    if (
      first.kind !== 'polylineSegment' ||
      second.kind !== 'polylineSegment' ||
      first.polyline.id !== second.polyline.id
    )
      return { ok: false, reason: 'unsupported' };
    const result = chamferPolylineVertex(
      first.polyline,
      first.segmentIndex,
      second.segmentIndex,
      chamferDistance,
    );
    if (!result.ok) return result;
    return {
      ok: true,
      kind: 'polyline',
      original: first.polyline,
      updated: result.updated,
    };
  }
  const outcome = chamferLinePair(
    segmentLine(first),
    firstPick,
    segmentLine(second),
    secondPick,
    chamferDistance,
    layerId,
    createId,
    noTrim,
  );
  if (!outcome.ok) return outcome;
  const updated: LineEntityData[] = [];
  const dissolved = new Map<string, DissolvedRectangle>();
  const applySide = (target: ChamferTarget, chamfered: LineEntityData) => {
    if (target.kind === 'line') {
      updated.push(chamfered);
      return;
    }
    if (target.kind === 'polylineSegment') return;
    let entry = dissolved.get(target.rectangle.id);
    if (!entry) {
      entry = {
        rectangle: target.rectangle,
        edges: rectangleEdges(target.rectangle, createId),
      };
      dissolved.set(target.rectangle.id, entry);
    }
    const edge = entry.edges[target.edgeIndex]!;
    entry.edges[target.edgeIndex] = {
      ...edge,
      start: chamfered.start,
      end: chamfered.end,
    };
  };
  applySide(first, outcome.first);
  applySide(second, outcome.second);
  return {
    ok: true,
    kind: 'lines',
    updated,
    dissolved: [...dissolved.values()],
    chamfer: outcome.chamfer,
    cornerEnds: outcome.cornerEnds,
  };
}
