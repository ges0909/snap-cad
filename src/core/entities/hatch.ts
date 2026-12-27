import type {
  GeometryEntityData,
  HatchEntityData,
  Point2D,
  SnapCadDocument,
} from '../storage/DocumentSchema';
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

/** Resolves the current boundary loops of a hatch from its referenced entities. */
export function hatchLoops(
  document: SnapCadDocument,
  hatch: HatchEntityData,
): Point2D[][] {
  const loops: Point2D[][] = [];
  for (const id of hatch.boundaries) {
    const entity = document.entities.find((candidate) => candidate.id === id);
    if (!entity) continue;
    const loop = boundaryLoop(entity);
    if (loop) loops.push(loop);
  }
  return loops;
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
