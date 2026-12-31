import type {
  ArcEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
  RectangleEntityData,
  UnitSystem,
} from '../storage/DocumentSchema';
import { MM_PER_UNIT } from '../math/units';
import {
  rectangleEdges,
  segmentLine,
  type DissolvedRectangle,
} from './chamfer';
import {
  add,
  distance,
  dot,
  lengthSquared,
  lineIntersection,
  normalize,
  scale,
  subtract,
  type Vector2,
} from '../math/Vector2';

type FilletFailure =
  | 'parallel'
  | 'invalidRadius'
  | 'degenerate'
  | 'tooLarge'
  | 'unsupported'
  | 'smartWall';

type FilletOutcome =
  | {
      ok: true;
      first: LineEntityData;
      second: LineEntityData;
      fillet: ArcEntityData;
      /** Previous positions of the moved (corner-side) endpoints. */
      cornerEnds: [Point2D, Point2D];
    }
  | { ok: false; reason: FilletFailure };

const EPSILON = 1e-9;

/** Graphite default fillet radius: 0.25 inch, converted to document units. */
export function defaultFilletRadius(units: UnitSystem): number {
  return (0.25 * MM_PER_UNIT['inch']) / MM_PER_UNIT[units];
}

interface CornerArc {
  fillet: ArcEntityData;
  firstTangent: Vector2;
  secondTangent: Vector2;
  tangentDistance: number;
}

/**
 * Tangent arc of `radius` for the corner at `corner` between two unit rays.
 * Tangent points sit d = r / tan(theta/2) from the corner on each ray; the
 * center sits on the angle bisector at r / sin(theta/2). The fillet is the
 * smallest arc between the tangent points (sweep pi - theta). Returns null
 * for collinear rays and degenerate geometry.
 */
function cornerArc(
  corner: Vector2,
  firstDirection: Vector2,
  secondDirection: Vector2,
  radius: number,
  layerId: string,
  createId: () => string,
): CornerArc | null {
  const cross =
    firstDirection.x * secondDirection.y - firstDirection.y * secondDirection.x;
  if (Math.abs(cross) <= EPSILON) return null;
  const cos = Math.max(-1, Math.min(1, dot(firstDirection, secondDirection)));
  const half = Math.acos(cos) / 2;
  const tangentDistance = radius / Math.tan(half);
  const centerDistance = radius / Math.sin(half);
  if (!Number.isFinite(tangentDistance) || !Number.isFinite(centerDistance))
    return null;
  const firstTangent = add(corner, scale(firstDirection, tangentDistance));
  const secondTangent = add(corner, scale(secondDirection, tangentDistance));
  const bisector = normalize(add(firstDirection, secondDirection));
  const center = add(corner, scale(bisector, centerDistance));
  const startAngle = Math.atan2(
    firstTangent.y - center.y,
    firstTangent.x - center.x,
  );
  const endAngle = Math.atan2(
    secondTangent.y - center.y,
    secondTangent.x - center.x,
  );
  const tau = Math.PI * 2;
  const ccwSweep = (((endAngle - startAngle) % tau) + tau) % tau;
  return {
    fillet: {
      id: createId(),
      layerId,
      type: 'arc',
      center: { x: center.x, y: center.y },
      radius,
      startAngle,
      endAngle,
      counterClockwise: ccwSweep <= Math.PI,
      cornerConnector: true,
    },
    firstTangent,
    secondTangent,
    tangentDistance,
  };
}

/**
 * Unit vector from `corner` along the side of `line` the pick lies on. A pick
 * exactly on the corner (endpoint snap lands exactly there) takes the side of
 * the line body, so the endpoint farther from the corner defines the side.
 * Returns null for degenerate lines and picks without a clear side.
 */
export function pickedSide(
  line: LineEntityData,
  pick: Vector2,
  corner: Vector2,
): Vector2 | null {
  const direction = subtract(line.end, line.start);
  const denominator = lengthSquared(direction);
  if (denominator <= EPSILON) return null;
  const unit = normalize(direction);
  const t = dot(subtract(pick, line.start), direction) / denominator;
  const projected = add(line.start, scale(direction, t));
  let side = dot(subtract(projected, corner), unit);
  if (Math.abs(side) <= EPSILON) {
    const farther =
      distance(line.start, corner) >= distance(line.end, corner)
        ? line.start
        : line.end;
    side = dot(subtract(farther, corner), unit);
  }
  if (Math.abs(side) <= EPSILON) return null;
  return scale(unit, side > 0 ? 1 : -1);
}

/**
 * Moves the endpoint of `line` on the corner side to `point` (trims or extends
 * it); the other endpoint stays. Ids, layers and styles are preserved.
 * Returns the updated line and the previous position of the moved endpoint.
 */
export function trimToPoint(
  line: LineEntityData,
  corner: Vector2,
  direction: Vector2,
  point: Vector2,
): { line: LineEntityData; previous: Point2D } {
  const startSide = dot(subtract(line.start, corner), direction);
  const endSide = dot(subtract(line.end, corner), direction);
  return startSide <= endSide
    ? {
        line: { ...line, start: { x: point.x, y: point.y } },
        previous: line.start,
      }
    : {
        line: { ...line, end: { x: point.x, y: point.y } },
        previous: line.end,
      };
}

/**
 * 2-entity fillet (Graphite 10-2) for two independent lines: rounds the corner
 * between them with a tangent arc of `radius`. The picked positions choose the
 * corner side on each line; both lines are trimmed or extended to the tangent
 * points and the smallest arc of the chosen corner is created on `layerId`.
 * Ids, layers and styles of the existing lines are preserved. Intersections
 * outside the finite segments work by extending. With `noTrim` (Graphite
 * Ctrl/Option = No trim) the lines keep their full length and only the arc is
 * created; `cornerEnds` then holds the arc's tangent points so a previous
 * connector bridging them is still replaced. The inputs are not modified.
 */
export function filletLinePair(
  first: LineEntityData,
  firstPick: Vector2,
  second: LineEntityData,
  secondPick: Vector2,
  radius: number,
  layerId: string,
  createId: () => string,
  noTrim = false,
): FilletOutcome {
  if (!Number.isFinite(radius) || radius <= 0)
    return { ok: false, reason: 'invalidRadius' };
  if (
    lengthSquared(subtract(first.end, first.start)) <= EPSILON ||
    lengthSquared(subtract(second.end, second.start)) <= EPSILON
  )
    return { ok: false, reason: 'degenerate' };
  const corner = lineIntersection(
    first.start,
    first.end,
    second.start,
    second.end,
  );
  if (!corner) return { ok: false, reason: 'parallel' };
  const firstDirection = pickedSide(first, firstPick, corner);
  const secondDirection = pickedSide(second, secondPick, corner);
  if (!firstDirection || !secondDirection)
    return { ok: false, reason: 'degenerate' };
  const arc = cornerArc(
    corner,
    firstDirection,
    secondDirection,
    radius,
    layerId,
    createId,
  );
  if (!arc) return { ok: false, reason: 'degenerate' };
  // The tangent points must not reach past the far endpoint on the picked
  // ray (same guard as the polyline vertex workflow and cornerTrimLinePair),
  // or the moved endpoint crosses the stationary one and the line flips.
  const reachesFarEndpoint = (
    line: LineEntityData,
    direction: Vector2,
  ): boolean => {
    const startSide = dot(subtract(line.start, corner), direction);
    const endSide = dot(subtract(line.end, corner), direction);
    return arc.tangentDistance >= Math.max(startSide, endSide);
  };
  if (
    reachesFarEndpoint(first, firstDirection) ||
    reachesFarEndpoint(second, secondDirection)
  )
    return { ok: false, reason: 'tooLarge' };
  if (noTrim) {
    return {
      ok: true,
      first,
      second,
      fillet: arc.fillet,
      cornerEnds: [arc.firstTangent, arc.secondTangent],
    };
  }
  const firstTrim = trimToPoint(
    first,
    corner,
    firstDirection,
    arc.firstTangent,
  );
  const secondTrim = trimToPoint(
    second,
    corner,
    secondDirection,
    arc.secondTangent,
  );
  return {
    ok: true,
    first: firstTrim.line,
    second: secondTrim.line,
    fillet: arc.fillet,
    cornerEnds: [firstTrim.previous, secondTrim.previous],
  };
}

/** A fillet input: a whole line, one side of a rectangle or one polyline segment. */
export type FilletTarget =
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

type FilletPlanOutcome =
  | {
      ok: true;
      kind: 'lines';
      /** Lines trimmed or extended in place; ids are preserved. */
      updated: LineEntityData[];
      /** Rectangles replaced by their four edge lines (Graphite style). */
      dissolved: DissolvedRectangle[];
      fillet: ArcEntityData;
      cornerEnds: [Point2D, Point2D];
    }
  | {
      ok: true;
      kind: 'polyline';
      original: PolylineEntityData;
      /**
       * Replacement chains after the corner is rounded: open chain(s) that
       * end/start at the tangent points, so no straight chord is drawn across
       * the arc. An open chain becomes two chains (the first keeps the
       * original id, like trim), a closed chain one open chain running from
       * the second tangent point around to the first.
       */
      fragments: PolylineEntityData[];
      fillet: ArcEntityData;
    }
  | { ok: false; reason: FilletFailure };

/**
 * Rounds the corner shared by two adjacent segments of one polyline: the
 * shared vertex is replaced by the two tangent points and the chain is split
 * there, so the tangent arc (a separate entity on `layerId`, arcs cannot
 * join a polyline chain) bridges a real gap instead of overlapping a chord.
 * Rejects non-adjacent segments ('unsupported'), radii reaching past a
 * neighbouring vertex ('tooLarge') and collinear segments ('degenerate').
 */
function filletPolylineVertex(
  polyline: PolylineEntityData,
  firstSegment: number,
  secondSegment: number,
  radius: number,
  layerId: string,
  createId: () => string,
):
  | { ok: true; fragments: PolylineEntityData[]; fillet: ArcEntityData }
  | { ok: false; reason: FilletFailure } {
  // Smart Wall marker: wallThickness set (same check as isSmartWall, but
  // without its type predicate narrowing the parameter to never here).
  // Smart walls re-resolve from their sources; fillet fragments would carry
  // stale provenance, so reject them here like planDivide does.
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
  if (previousLength <= 0 || nextLength <= 0)
    return { ok: false, reason: 'degenerate' };
  // Rays from the corner along the two segment bodies.
  const firstDirection = normalize(subtract(previous, cornerPoint));
  const secondDirection = normalize(subtract(next, cornerPoint));
  const arc = cornerArc(
    cornerPoint,
    firstDirection,
    secondDirection,
    radius,
    layerId,
    createId,
  );
  if (!arc) return { ok: false, reason: 'degenerate' };
  // Tangent points must not reach past the neighbouring vertices.
  if (
    arc.tangentDistance >= previousLength ||
    arc.tangentDistance >= nextLength
  )
    return { ok: false, reason: 'tooLarge' };
  const first = { x: arc.firstTangent.x, y: arc.firstTangent.y };
  const second = { x: arc.secondTangent.x, y: arc.secondTangent.y };
  // Split the chain at the tangent points: the arc bridges the gap, no
  // straight chord may remain across the rounded corner. Closed chains keep
  // one open chain running from the second tangent around to the first; at
  // the wrap corner (corner = 0) the slices reduce to vertices.slice(1).
  const chains: Point2D[][] = closed
    ? [
        [
          second,
          ...vertices.slice(corner + 1),
          ...vertices.slice(0, corner),
          first,
        ],
      ]
    : [
        [...vertices.slice(0, corner), first],
        [second, ...vertices.slice(corner + 1)],
      ];
  // First chain keeps the original id (same convention as trim).
  const fragments = chains.map((chain, index) => ({
    ...polyline,
    id: index === 0 ? polyline.id : createId(),
    vertices: chain,
    closed: false,
  }));
  return { ok: true, fragments, fillet: arc.fillet };
}

/**
 * Plans a 2-entity fillet over lines, rectangle sides and polyline segments.
 * Two independent lines are rounded like `filletLinePair`. A picked rectangle
 * side dissolves its whole rectangle into four edge lines (fresh ids, layer,
 * group and style copied); the picked edges carry the filleted geometry. Two
 * adjacent segments of the SAME polyline round their shared vertex by
 * splitting the chain at the tangent points (the arc bridges the gap);
 * mixed polyline combinations (polyline+line, different polylines,
 * non-adjacent segments) are rejected as 'unsupported'. The inputs are not
 * modified.
 */
export function planFillet(
  first: FilletTarget,
  firstPick: Vector2,
  second: FilletTarget,
  secondPick: Vector2,
  radius: number,
  layerId: string,
  createId: () => string,
  noTrim = false,
): FilletPlanOutcome {
  if (!Number.isFinite(radius) || radius <= 0)
    return { ok: false, reason: 'invalidRadius' };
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
    const result = filletPolylineVertex(
      first.polyline,
      first.segmentIndex,
      second.segmentIndex,
      radius,
      layerId,
      createId,
    );
    if (!result.ok) return result;
    return {
      ok: true,
      kind: 'polyline',
      original: first.polyline,
      fragments: result.fragments,
      fillet: result.fillet,
    };
  }
  const outcome = filletLinePair(
    segmentLine(first),
    firstPick,
    segmentLine(second),
    secondPick,
    radius,
    layerId,
    createId,
    noTrim,
  );
  if (!outcome.ok) return outcome;
  const updated: LineEntityData[] = [];
  const dissolved = new Map<string, DissolvedRectangle>();
  const applySide = (target: FilletTarget, filleted: LineEntityData) => {
    if (target.kind === 'line') {
      updated.push(filleted);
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
      start: filleted.start,
      end: filleted.end,
    };
  };
  applySide(first, outcome.first);
  applySide(second, outcome.second);
  return {
    ok: true,
    kind: 'lines',
    updated,
    dissolved: [...dissolved.values()],
    fillet: outcome.fillet,
    cornerEnds: outcome.cornerEnds,
  };
}
