import type {
  GeometryEntityData,
  HatchEntityData,
  Point2D,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { EPSILON, equals, segmentsIntersect } from '../math/Vector2';
import { rectangleCorners, usablePolygon } from './geometry';

interface HatchPattern {
  id: string;
  name: string;
  angle: number; // radians
  spacing: number; // document units
  cross: boolean; // second line family at angle + 90°
}

/** Built-in starter patterns; a full DIN/ISO library can be added later. */
export const HATCH_PATTERNS: readonly HatchPattern[] = [
  { id: 'lines-0', name: 'Lines 0°', angle: 0, spacing: 2, cross: false },
  {
    id: 'lines-45',
    name: 'Lines 45°',
    angle: Math.PI / 4,
    spacing: 2,
    cross: false,
  },
  {
    id: 'lines-90',
    name: 'Lines 90°',
    angle: Math.PI / 2,
    spacing: 2,
    cross: false,
  },
  {
    id: 'cross-45',
    name: 'Crosshatch 45°',
    angle: Math.PI / 4,
    spacing: 2,
    cross: true,
  },
];

export function getHatchPattern(id: string): HatchPattern | undefined {
  return HATCH_PATTERNS.find((pattern) => pattern.id === id);
}

/** True when an entity can bound a hatch. */
function isClosedBoundary(entity: GeometryEntityData): boolean {
  return (
    (entity.type === 'polyline' &&
      entity.closed &&
      entity.vertices.length >= 3) ||
    entity.type === 'rectangle' ||
    entity.type === 'circle' ||
    (entity.type === 'ellipse' &&
      entity.radiusX > EPSILON &&
      entity.radiusY > EPSILON)
  );
}

/** The ids (in the given order) of existing entities that can bound a hatch. */
export function closedBoundaryIds(
  ids: readonly string[],
  entities: readonly GeometryEntityData[],
): string[] {
  return ids.filter((id) => {
    const entity = entities.find((candidate) => candidate.id === id);
    return !!entity && isClosedBoundary(entity);
  });
}

/** The ids of all entities that bound any hatch, closed or not. */
export function hatchBoundaryIds(
  hatches: readonly HatchEntityData[] | undefined,
): Set<string> {
  return new Set((hatches ?? []).flatMap((hatch) => hatch.boundaries));
}

/** Sample segments per full circle when flattening curves into loops. */
const CURVE_LOOP_SEGMENTS = 64;
const TAU = Math.PI * 2;

function sampleCurve(
  at: (angle: number) => Point2D,
  startAngle: number,
  sweep: number,
  clockwise: boolean,
  segmentsPerCircle: number = CURVE_LOOP_SEGMENTS,
): Point2D[] {
  const segments = Math.max(
    8,
    Math.ceil((segmentsPerCircle * Math.abs(sweep)) / TAU),
  );
  const points: Point2D[] = [];
  for (let index = 0; index <= segments; index++) {
    const angle =
      startAngle + ((clockwise ? -1 : 1) * (sweep * index)) / segments;
    points.push(at(angle));
  }
  return points;
}

interface BoundaryChain {
  points: Point2D[];
  closed: boolean;
}

/**
 * Flattens an entity into a boundary chain. Closed entities (circle, ellipse,
 * rectangle, closed polyline) become their own loop; lines, arcs and open
 * polylines become open chains. Degenerate geometry returns null.
 */
function boundaryChain(
  entity: GeometryEntityData,
  curveSegments: number = CURVE_LOOP_SEGMENTS,
): BoundaryChain | null {
  if (entity.type === 'line') {
    if (equals(entity.start, entity.end)) return null;
    return {
      points: [{ ...entity.start }, { ...entity.end }],
      closed: false,
    };
  }
  if (entity.type === 'polyline') {
    if (entity.vertices.length < 2) return null;
    if (entity.closed && entity.vertices.length < 3) return null;
    return {
      points: entity.vertices.map((vertex) => ({ ...vertex })),
      closed: entity.closed === true,
    };
  }
  if (entity.type === 'rectangle') {
    return {
      points: rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      ),
      closed: true,
    };
  }
  if (entity.type === 'circle') {
    if (entity.radius <= EPSILON) return null;
    // 64 segments from angle 0, like every flattened curve loop.
    return {
      points: sampleCurve(
        (angle) => ({
          x: entity.center.x + entity.radius * Math.cos(angle),
          y: entity.center.y + entity.radius * Math.sin(angle),
        }),
        0,
        TAU,
        false,
        curveSegments,
      ).slice(0, -1),
      closed: true,
    };
  }
  if (entity.type === 'ellipse') {
    if (entity.radiusX <= EPSILON || entity.radiusY <= EPSILON) return null;
    const rotation = entity.rotation ?? 0;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    return {
      points: sampleCurve(
        (angle) => {
          const x = entity.radiusX * Math.cos(angle);
          const y = entity.radiusY * Math.sin(angle);
          return {
            x: entity.center.x + x * cos - y * sin,
            y: entity.center.y + x * sin + y * cos,
          };
        },
        0,
        TAU,
        false,
        curveSegments,
      ).slice(0, -1),
      closed: true,
    };
  }
  if (entity.type === 'arc') {
    if (entity.radius <= EPSILON) return null;
    const clockwise = entity.counterClockwise === false;
    const rawSweep = clockwise
      ? entity.startAngle - entity.endAngle
      : entity.endAngle - entity.startAngle;
    const sweep = ((rawSweep % TAU) + TAU) % TAU;
    if (sweep <= EPSILON) return null;
    return {
      points: sampleCurve(
        (angle) => ({
          x: entity.center.x + entity.radius * Math.cos(angle),
          y: entity.center.y + entity.radius * Math.sin(angle),
        }),
        entity.startAngle,
        sweep,
        clockwise,
        curveSegments,
      ),
      closed: false,
    };
  }
  return null;
}

/**
 * Assembles closed boundary loops from entities (Graphite "Specifying the
 * Fill or Crosshatch Area"). Closed entities each form their own loop; open
 * chains (lines, arcs, open polylines) are joined end to end in either
 * orientation until every chain closes into a loop. Returns null when any
 * chain is degenerate or cannot be closed. Loops carry no duplicated closing
 * point, like the flattened curve loops. `curveSegments` controls curve
 * flattening and defaults to the hatch rendering resolution.
 */
export function assembleBoundaryLoops(
  entities: readonly GeometryEntityData[],
  tolerance: number = EPSILON,
  curveSegments: number = CURVE_LOOP_SEGMENTS,
): Point2D[][] | null {
  const loops: Point2D[][] = [];
  const open: Point2D[][] = [];
  for (const entity of entities) {
    const chain = boundaryChain(entity, curveSegments);
    if (!chain) return null;
    if (chain.closed) {
      // Degenerate closed geometry (out-and-back vertices, no area) rejects
      // like an open chain that cannot close.
      if (!usablePolygon(chain.points)) return null;
      loops.push(chain.points);
    } else {
      open.push(chain.points);
    }
  }
  const near = (a: Point2D, b: Point2D): boolean =>
    Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;
  const isClosed = (points: Point2D[]): boolean =>
    points.length >= 3 && near(points[0]!, points[points.length - 1]!);
  while (open.length > 0) {
    const current = open.shift()!;
    let extended = true;
    while (extended && !isClosed(current)) {
      extended = false;
      for (let index = 0; index < open.length; index++) {
        const candidate = open[index]!;
        const first = current[0]!;
        const last = current[current.length - 1]!;
        if (near(candidate[0]!, last)) {
          current.push(...candidate.slice(1));
        } else if (near(candidate[candidate.length - 1]!, last)) {
          current.push(...candidate.slice(0, -1).reverse());
        } else if (near(candidate[candidate.length - 1]!, first)) {
          current.unshift(...candidate.slice(0, -1));
        } else if (near(candidate[0]!, first)) {
          current.unshift(...candidate.slice(1).reverse());
        } else {
          continue;
        }
        open.splice(index, 1);
        extended = true;
        break;
      }
    }
    if (!isClosed(current)) return null;
    // Dropping the closing duplicate can leave an out-and-back chain with
    // fewer than three points or no area: reject it as degenerate geometry.
    const loop = current.slice(0, -1);
    if (!usablePolygon(loop)) return null;
    loops.push(loop);
  }
  return loops;
}

/**
 * True when the ids reference existing, distinct entities that assemble into
 * closed boundary loops. Used by hatch creation, serialization validation and
 * integrity pruning.
 */
export function validHatchBoundaryIds(
  ids: readonly string[],
  entities: readonly GeometryEntityData[],
): boolean {
  if (ids.length === 0 || new Set(ids).size !== ids.length) return false;
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  const list: GeometryEntityData[] = [];
  for (const id of ids) {
    const entity = byId.get(id);
    if (!entity) return false;
    list.push(entity);
  }
  return assembleBoundaryLoops(list) !== null;
}

/** Resolves the current boundary loops of a hatch from its referenced entities. */
export function hatchLoops(
  document: ScattoCadDocument,
  hatch: HatchEntityData,
): Point2D[][] {
  const byId = new Map(document.entities.map((entity) => [entity.id, entity]));
  const entities = hatch.boundaries
    .map((id) => byId.get(id))
    .filter((entity): entity is GeometryEntityData => !!entity);
  // Missing boundaries leave the remaining closed loops renderable, like
  // legacy files; open chains without their loop render nothing.
  return assembleBoundaryLoops(entities) ?? [];
}

/** Ray-casting point-in-polygon test for a single loop. */
export function pointInLoop(loop: readonly Point2D[], point: Point2D): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i]!;
    const b = loop[j]!;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

/**
 * Id of the topmost hatch whose area contains the point, or null. Loops combine
 * with the even-odd rule like the rendering, so holes are excluded. Hatches on
 * invisible, locked or hidden-styled layers are not hit, mirroring entity
 * selectability.
 */
/** Mirrors entity selectability: visible, unlocked, not hidden-styled layer. */
export function isHatchSelectable(
  hatch: HatchEntityData,
  document: ScattoCadDocument,
): boolean {
  const layer = document.layers.find(
    (candidate) => candidate.id === hatch.layerId,
  );
  return (
    !!layer?.visible &&
    !layer.locked &&
    (hatch.lineStyle ?? layer.lineStyle) !== 'hidden'
  );
}

/** Ids of all selectable hatches, in document order. */
export function selectableHatchIds(
  hatches: readonly HatchEntityData[],
  document: ScattoCadDocument,
): string[] {
  return hatches
    .filter((hatch) => isHatchSelectable(hatch, document))
    .map((hatch) => hatch.id);
}

export function hatchHitAt(
  hatches: readonly HatchEntityData[],
  document: ScattoCadDocument,
  point: Point2D,
): string | null {
  for (let index = hatches.length - 1; index >= 0; index--) {
    const hatch = hatches[index]!;
    if (!isHatchSelectable(hatch, document)) continue;
    let inside = false;
    for (const loop of hatchLoops(document, hatch)) {
      if (pointInLoop(loop, point)) inside = !inside;
    }
    if (inside) return hatch.id;
  }
  return null;
}

/**
 * Ids of selectable hatches whose area or boundary the finite segment
 * intersects, in document order (Select by Line). Endpoint containment uses
 * the even-odd rule over the resolved loops, so holes stay excluded; any loop
 * edge crossing counts as a hit, like entity outline intersections.
 */
export function hatchesIntersectingSegment(
  hatches: readonly HatchEntityData[],
  document: ScattoCadDocument,
  start: Point2D,
  end: Point2D,
  predicate: ((hatch: HatchEntityData) => boolean) | null = null,
): string[] {
  const ids: string[] = [];
  for (const hatch of hatches) {
    if (!isHatchSelectable(hatch, document)) continue;
    if (predicate && !predicate(hatch)) continue;
    const loops = hatchLoops(document, hatch);
    if (loops.length === 0) continue;
    const inside = (point: Point2D): boolean =>
      loops.reduce(
        (result, loop) => (pointInLoop(loop, point) ? !result : result),
        false,
      );
    if (inside(start) || inside(end)) {
      ids.push(hatch.id);
      continue;
    }
    const crosses = loops.some((loop) =>
      loop.some((point, index) =>
        segmentsIntersect(start, end, point, loop[(index + 1) % loop.length]!),
      ),
    );
    if (crosses) ids.push(hatch.id);
  }
  return ids;
}

export interface HatchSegment {
  start: Point2D;
  end: Point2D;
}

/** Generates parallel hatch lines clipped to the loops using the even-odd rule (holes excluded). */
export function hatchSegments(
  loops: Point2D[][],
  spacing: number,
  angle: number,
  cross = false,
): HatchSegment[] {
  if (spacing <= 0 || loops.length === 0) return [];
  const segments = scanLoops(loops, spacing, angle);
  if (cross) segments.push(...scanLoops(loops, spacing, angle + Math.PI / 2));
  return segments;
}

const MAX_HATCH_SCAN_LINES = 10_000;

function prepareScan(loops: Point2D[][], spacing: number, angle: number) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rotated = loops.map((loop) =>
    loop.map((point) => ({
      x: point.x * cos + point.y * sin,
      y: -point.x * sin + point.y * cos,
    })),
  );
  let minY = Infinity;
  let maxY = -Infinity;
  for (const loop of rotated) {
    for (const point of loop) {
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  }
  const effectiveSpacing = Math.max(
    spacing,
    (maxY - minY) / MAX_HATCH_SCAN_LINES,
    Number.EPSILON * Math.max(1, Math.abs(minY), Math.abs(maxY)) * 4,
  );
  return { cos, sin, rotated, minY, maxY, effectiveSpacing };
}

/** True when rendering can use the requested spacing without hitting its safety cap. */
export function hatchSpacingSupported(
  loops: Point2D[][],
  spacing: number,
  angle: number,
  cross = false,
): boolean {
  if (!Number.isFinite(spacing) || spacing <= 0 || loops.length === 0)
    return false;
  const fits = (scanAngle: number): boolean =>
    prepareScan(loops, spacing, scanAngle).effectiveSpacing === spacing;
  return fits(angle) && (!cross || fits(angle + Math.PI / 2));
}

function scanLoops(
  loops: Point2D[][],
  spacing: number,
  angle: number,
): HatchSegment[] {
  const { cos, sin, rotated, minY, maxY, effectiveSpacing } = prepareScan(
    loops,
    spacing,
    angle,
  );
  const unrotate = (point: Point2D): Point2D => ({
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  });
  const segments: HatchSegment[] = [];
  const startY = Math.ceil(minY / effectiveSpacing) * effectiveSpacing;
  for (
    let y = startY, count = 0;
    y < maxY && count < MAX_HATCH_SCAN_LINES;
    y += effectiveSpacing, count++
  ) {
    const intersections: number[] = [];
    for (const loop of rotated) {
      for (let index = 0; index < loop.length; index++) {
        const a = loop[index]!;
        const b = loop[(index + 1) % loop.length]!;
        if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
          const t = (y - a.y) / (b.y - a.y);
          intersections.push(a.x + t * (b.x - a.x));
        }
      }
    }
    intersections.sort((a, b) => a - b);
    for (let index = 0; index + 1 < intersections.length; index += 2) {
      segments.push({
        start: unrotate({ x: intersections[index]!, y }),
        end: unrotate({ x: intersections[index + 1]!, y }),
      });
    }
  }
  return segments;
}
