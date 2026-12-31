// Traces a closed boundary loop through a network of straight segments
// (Graphite 9-4 "Tracer Tool", adapted: ScattoCAD selects the entities forming
// the traced loop instead of creating temporary geometry, so the selection
// can feed Fill/Hatch directly).
import type {
  GeometryEntityData,
  LayerData,
  Point2D,
} from '../storage/DocumentSchema';
import { EPSILON, segmentIntersection, type Vector2 } from '../math/Vector2';
import { SpatialIndex } from '../spatial/SpatialIndex';
import { rectangleCorners } from './geometry';
import { isSelectableEntity } from './selection';

/** Points closer than this merge into one graph node (document units). */
const NODE_TOLERANCE = 1e-6;

interface SubEdge {
  a: Vector2;
  b: Vector2;
  entityId: string;
}

/** Flattens supported entities (line, polyline, rectangle) into segments. */
function flattenSegments(entities: readonly GeometryEntityData[]): SubEdge[] {
  const segments: SubEdge[] = [];
  const push = (a: Point2D, b: Point2D, entityId: string) => {
    if (Math.hypot(b.x - a.x, b.y - a.y) <= NODE_TOLERANCE) return;
    segments.push({ a: { ...a }, b: { ...b }, entityId });
  };
  for (const entity of entities) {
    if (entity.type === 'line') {
      push(entity.start, entity.end, entity.id);
    } else if (entity.type === 'polyline') {
      for (let index = 0; index + 1 < entity.vertices.length; index++)
        push(entity.vertices[index]!, entity.vertices[index + 1]!, entity.id);
      if (entity.closed && entity.vertices.length > 2)
        push(
          entity.vertices[entity.vertices.length - 1]!,
          entity.vertices[0]!,
          entity.id,
        );
    } else if (entity.type === 'rectangle') {
      const corners = rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      );
      for (let index = 0; index < 4; index++)
        push(corners[index]!, corners[(index + 1) % 4]!, entity.id);
    }
    // Curves (circle, arc, ellipse) do not participate in the v1 network.
  }
  return segments;
}

function edgeBounds(start: Vector2, end: Vector2) {
  return {
    minX: Math.min(start.x, end.x),
    minY: Math.min(start.y, end.y),
    maxX: Math.max(start.x, end.x),
    maxY: Math.max(start.y, end.y),
  };
}

/** Splits segments at mutual intersections into sub-edges. */
function splitSegments(segments: SubEdge[]): SubEdge[] {
  const cuts: Vector2[][] = segments.map((segment) => [segment.a, segment.b]);
  // Broad-phase through the existing R-Tree avoids comparing every pair.
  const index = new SpatialIndex<number>();
  index.load(
    segments.map((segment, value) => ({
      ...edgeBounds(segment.a, segment.b),
      value,
    })),
  );
  for (let i = 0; i < segments.length; i++) {
    const first = segments[i]!;
    for (const j of index.search(edgeBounds(first.a, first.b))) {
      if (j <= i) continue;
      const second = segments[j]!;
      const point = segmentIntersection(first.a, first.b, second.a, second.b);
      if (!point) continue;
      cuts[i]!.push(point);
      cuts[j]!.push(point);
    }
  }
  const result: SubEdge[] = [];
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;
    const dx = segment.b.x - segment.a.x;
    const dy = segment.b.y - segment.a.y;
    const lengthSq = dx * dx + dy * dy;
    const points = cuts[i]!.slice().sort((p, q) => {
      const tp =
        ((p.x - segment.a.x) * dx + (p.y - segment.a.y) * dy) / lengthSq;
      const tq =
        ((q.x - segment.a.x) * dx + (q.y - segment.a.y) * dy) / lengthSq;
      return tp - tq;
    });
    for (let index = 0; index + 1 < points.length; index++) {
      const a = points[index]!;
      const b = points[index + 1]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) <= NODE_TOLERANCE) continue;
      result.push({ a, b, entityId: segment.entityId });
    }
  }
  return result;
}

interface HalfEdgeGraph {
  nodes: Vector2[];
  /** Half-edges: even index a→b, odd index b→a of sub-edge i. */
  halfFrom: number[];
  halfTo: number[];
  halfEntity: string[];
  outgoing: Map<number, number[]>;
  /** First half-edge index per sub-edge (-1 when degenerate after merging). */
  halfIndices: number[];
}

/** Merges sub-edge endpoints into graph nodes (grid hash with neighbor
 *  search) and builds both half-edges per sub-edge. */
function buildHalfEdgeGraph(subEdges: SubEdge[]): HalfEdgeGraph {
  const nodes: Vector2[] = [];
  const cells = new Map<string, number[]>();
  const intern = (point: Vector2): number => {
    const cx = Math.round(point.x / NODE_TOLERANCE);
    const cy = Math.round(point.y / NODE_TOLERANCE);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        for (const index of cells.get(`${cx + ox}:${cy + oy}`) ?? []) {
          const node = nodes[index]!;
          if (Math.hypot(node.x - point.x, node.y - point.y) <= NODE_TOLERANCE)
            return index;
        }
      }
    }
    const index = nodes.length;
    nodes.push(point);
    const key = `${Math.round(point.x / NODE_TOLERANCE)}:${Math.round(point.y / NODE_TOLERANCE)}`;
    const cell = cells.get(key);
    if (cell) cell.push(index);
    else cells.set(key, [index]);
    return index;
  };

  const halfFrom: number[] = [];
  const halfTo: number[] = [];
  const halfEntity: string[] = [];
  const outgoing = new Map<number, number[]>();
  const halfIndices: number[] = [];
  subEdges.forEach((edge) => {
    const a = intern(edge.a);
    const b = intern(edge.b);
    if (a === b) {
      halfIndices.push(-1);
      return;
    }
    halfIndices.push(halfFrom.length);
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      const half = halfFrom.length;
      halfFrom.push(from);
      halfTo.push(to);
      halfEntity.push(edge.entityId);
      const list = outgoing.get(from);
      if (list) list.push(half);
      else outgoing.set(from, [half]);
    }
  });
  return { nodes, halfFrom, halfTo, halfEntity, outgoing, halfIndices };
}

/** Start half-edge: the sub-edge of the hit entity nearest to the click.
 *  Click on the left of a→b traces the left face traveling a→b. */
function findStartHalf(
  graph: HalfEdgeGraph,
  subEdges: SubEdge[],
  hitEntityId: string,
  clickPoint: Point2D,
): number {
  let startHalf = -1;
  let startDistance = Infinity;
  subEdges.forEach((edge, index) => {
    if (edge.entityId !== hitEntityId) return;
    const dx = edge.b.x - edge.a.x;
    const dy = edge.b.y - edge.a.y;
    const lengthSq = dx * dx + dy * dy;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((clickPoint.x - edge.a.x) * dx + (clickPoint.y - edge.a.y) * dy) /
          lengthSq,
      ),
    );
    const distance = Math.hypot(
      clickPoint.x - (edge.a.x + t * dx),
      clickPoint.y - (edge.a.y + t * dy),
    );
    if (distance < startDistance) {
      startDistance = distance;
      const side =
        dx * (clickPoint.y - edge.a.y) - dy * (clickPoint.x - edge.a.x);
      const first = graph.halfIndices[index]!;
      if (first >= 0) startHalf = side >= 0 ? first : first + 1;
    }
  });
  return startHalf;
}

/** Half-edge face traversal from the start half-edge. Returns the entity ids
 *  of the walked face, or null when the walk dead-ends or revisits an edge. */
function walkFace(graph: HalfEdgeGraph, startHalf: number): string[] | null {
  const { nodes, halfFrom, halfTo, halfEntity, outgoing } = graph;
  const angleOf = (half: number): number => {
    const from = nodes[halfFrom[half]!]!;
    const to = nodes[halfTo[half]!]!;
    return Math.atan2(to.y - from.y, to.x - from.x);
  };
  const TAU = Math.PI * 2;
  const clockwiseDelta = (from: number, to: number): number => {
    const delta = (from - to) % TAU;
    return delta < 0 ? delta + TAU : delta;
  };

  const visited = new Set<number>();
  const result: string[] = [];
  let current = startHalf;
  const maxSteps = halfFrom.length * 2 + 8;
  for (let step = 0; step < maxSteps; step++) {
    if (step > 0 && current === startHalf) return result;
    if (visited.has(current)) return null;
    visited.add(current);
    const entityId = halfEntity[current]!;
    if (!result.includes(entityId)) result.push(entityId);

    const node = halfTo[current]!;
    const back = angleOf(current ^ 1);
    const candidates = (outgoing.get(node) ?? []).filter(
      (half) => half !== (current ^ 1),
    );
    if (candidates.length === 0) return null;
    // Reaching the start half-edge again closes the loop.
    if (step > 0 && candidates.includes(startHalf)) {
      current = startHalf;
      continue;
    }
    let next = candidates[0]!;
    let bestDelta = Infinity;
    for (const candidate of candidates) {
      const delta = clockwiseDelta(back, angleOf(candidate));
      if (delta < bestDelta) {
        bestDelta = delta;
        next = candidate;
      }
    }
    current = next;
  }
  return null;
}

/**
 * Ids of the entities forming the closed boundary loop that the tracer walks
 * from the clicked entity, or null when the network on the clicked side does
 * not close. The click side (raw cursor position relative to the clicked
 * edge) chooses the traced face, like Graphite's inside/outside picks.
 *
 * The walk is a half-edge face traversal: at every node it takes the edge
 * with the smallest clockwise angle from the direction back, which keeps the
 * clicked face on the left of the travel direction. The start half-edge
 * closes the walk when reached again; dead ends fail the trace.
 */

export function traceBoundaryLoop(
  entities: readonly GeometryEntityData[],
  layers: readonly LayerData[],
  hitEntityId: string,
  clickPoint: Point2D,
  predicate: ((entity: GeometryEntityData) => boolean) | null = null,
): string[] | null {
  const network = entities.filter((entity) =>
    isSelectableEntity(entity, layers, predicate),
  );
  const hitEntity = network.find((entity) => entity.id === hitEntityId);
  // Closed curves have no graph endpoints. They are useful whole-object
  // boundaries for round rooms and garden beds; partial curved faces remain
  // outside this straight-network tracer.
  if (hitEntity?.type === 'circle' && hitEntity.radius > EPSILON)
    return [hitEntity.id];
  if (
    hitEntity?.type === 'ellipse' &&
    hitEntity.radiusX > EPSILON &&
    hitEntity.radiusY > EPSILON
  )
    return [hitEntity.id];
  const subEdges = splitSegments(flattenSegments(network));
  if (subEdges.length === 0) return null;

  const graph = buildHalfEdgeGraph(subEdges);
  const startHalf = findStartHalf(graph, subEdges, hitEntityId, clickPoint);
  if (startHalf < 0) return null;
  return walkFace(graph, startHalf);
}
