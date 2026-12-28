import type {
  GeometryEntityData,
  HatchEntityData,
  Point2D,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import { EPSILON, equals, segmentsIntersect } from '../math/Vector2';
import { rectangleCorners } from './geometry';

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
export function isClosedBoundary(entity: GeometryEntityData): boolean {
  return (
    (entity.type === 'polyline' &&
      entity.closed &&
      entity.vertices.length >= 3) ||
    entity.type === 'rectangle' ||
    entity.type === 'circle'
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

/** Flattens a closed boundary entity into a polygon loop; circles are approximated. */
export function boundaryLoop(entity: GeometryEntityData): Point2D[] | null {
  if (
    entity.type === 'polyline' &&
    entity.closed &&
    entity.vertices.length >= 3
  )
    return entity.vertices.map((vertex) => ({ ...vertex }));
  if (entity.type === 'rectangle')
    return rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
  if (entity.type === 'circle') {
    const segments = 64;
    const points: Point2D[] = [];
    for (let index = 0; index < segments; index++) {
      const angle = (index / segments) * Math.PI * 2;
      points.push({
        x: entity.center.x + entity.radius * Math.cos(angle),
        y: entity.center.y + entity.radius * Math.sin(angle),
      });
    }
    return points;
  }
  return null;
}

/** Sample segments per full circle when flattening curves into loops. */
const CURVE_LOOP_SEGMENTS = 64;
const TAU = Math.PI * 2;

function sampleCurve(
  at: (angle: number) => Point2D,
  startAngle: number,
  sweep: number,
  clockwise: boolean,
): Point2D[] {
  const segments = Math.max(
    8,
    Math.ceil((CURVE_LOOP_SEGMENTS * Math.abs(sweep)) / TAU),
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
function boundaryChain(entity: GeometryEntityData): BoundaryChain | null {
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
    // Same sampling as the legacy boundaryLoop: 64 segments from angle 0.
    return {
      points: sampleCurve(
        (angle) => ({
          x: entity.center.x + entity.radius * Math.cos(angle),
          y: entity.center.y + entity.radius * Math.sin(angle),
        }),
        0,
        TAU,
        false,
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
 * point, like the legacy boundaryLoop output.
 */
export function assembleBoundaryLoops(
  entities: readonly GeometryEntityData[],
  tolerance: number = EPSILON,
): Point2D[][] | null {
  const loops: Point2D[][] = [];
  const open: Point2D[][] = [];
  for (const entity of entities) {
    const chain = boundaryChain(entity);
    if (!chain) return null;
    if (chain.closed) {
      if (chain.points.length < 3) return null;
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
    loops.push(current.slice(0, -1));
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
  document: SnapCadDocument,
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
function pointInLoop(loop: Point2D[], point: Point2D): boolean {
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
  document: SnapCadDocument,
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
  document: SnapCadDocument,
): string[] {
  return hatches
    .filter((hatch) => isHatchSelectable(hatch, document))
    .map((hatch) => hatch.id);
}

export function hatchHitAt(
  hatches: readonly HatchEntityData[],
  document: SnapCadDocument,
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
  document: SnapCadDocument,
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

function scanLoops(
  loops: Point2D[][],
  spacing: number,
  angle: number,
): HatchSegment[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rotate = (point: Point2D): Point2D => ({
    x: point.x * cos + point.y * sin,
    y: -point.x * sin + point.y * cos,
  });
  const unrotate = (point: Point2D): Point2D => ({
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  });
  const rotated = loops.map((loop) => loop.map(rotate));
  let minY = Infinity;
  let maxY = -Infinity;
  for (const loop of rotated) {
    for (const point of loop) {
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  }
  const segments: HatchSegment[] = [];
  const maxIterations = 10_000;
  const extent = maxY - minY;
  const effectiveSpacing = Math.max(
    spacing,
    extent / maxIterations,
    Number.EPSILON * Math.max(1, Math.abs(minY), Math.abs(maxY)) * 4,
  );
  const startY = Math.ceil(minY / effectiveSpacing) * effectiveSpacing;
  for (
    let y = startY, count = 0;
    y < maxY && count < maxIterations;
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
