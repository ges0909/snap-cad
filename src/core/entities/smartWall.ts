import type {
  GeometryEntityData,
  Point2D,
  PolylineEntityData,
  WallSource,
} from '../storage/DocumentSchema';
import {
  add,
  cross,
  distance,
  dot,
  scale,
  segmentIntersection,
  subtract,
  type Vector2,
} from '../math/Vector2';

const EPS = 1e-9;
/** Walls that meet within this gap count as touching (merge or split). */
const TOUCH_EPS = 1e-6;
/** Default touch tolerance for resolutions without a UI camera (agent path). */
export const DEFAULT_WALL_TOUCH_TOLERANCE = TOUCH_EPS;

const asVec = (p: Point2D): Vector2 => ({ x: p.x, y: p.y });
const toPoint = (v: Vector2): Point2D => ({ x: v.x, y: v.y });

/** A polyline created by the smartWall tool carries its thickness as marker. */
export function isSmartWall(
  entity: GeometryEntityData,
): entity is PolylineEntityData {
  return entity.type === 'polyline' && entity.wallThickness !== undefined;
}

interface SmartWallUpdate {
  /** New entities to append (surviving pieces of the drawn wall, split-off pieces). */
  additions: PolylineEntityData[];
  /** Existing entities to replace in place (same id): merged walls, largest split pieces. */
  replacements: PolylineEntityData[];
  /** Ids of existing walls absorbed by a merge whose id did not survive. */
  removedIds: string[];
  /** Entity representing the just-drawn wall, or null when fully absorbed. */
  primary: PolylineEntityData | null;
}

interface WallGeometry {
  axisStart: Vector2;
  axisEnd: Vector2;
  dir: Vector2;
  offset: Vector2;
  length: number;
  thickness: number;
}

/**
 * Centerline and offset of a canonical wall rectangle (4 vertices, one pair of
 * opposite sides spaced by the wall thickness). Returns null for walls whose
 * vertices were edited away from the canonical shape; those still act as
 * cutters but are never merged or split themselves.
 */
function geometryFromVertices(
  vertices: Vector2[],
  thickness: number,
): WallGeometry | null {
  if (vertices.length !== 4) return null;
  for (let i = 0; i < 4; i++) {
    const s = vertices[i]!,
      e = vertices[(i + 1) % 4]!,
      e2 = vertices[(i + 2) % 4]!,
      s2 = vertices[(i + 3) % 4]!;
    const offset = subtract(e2, e);
    if (Math.abs(Math.hypot(offset.x, offset.y) - thickness) > TOUCH_EPS)
      continue;
    const dirVec = subtract(e, s);
    const len = Math.hypot(dirVec.x, dirVec.y);
    if (len <= EPS) continue;
    if (distance(s2, add(s, offset)) > TOUCH_EPS) continue;
    if (Math.abs(dot(dirVec, offset)) > TOUCH_EPS * len * thickness) continue;
    return {
      axisStart: add(s, scale(offset, 0.5)),
      axisEnd: add(e, scale(offset, 0.5)),
      dir: scale(dirVec, 1 / len),
      offset,
      length: len,
      thickness,
    };
  }
  return null;
}

function wallGeometry(wall: PolylineEntityData): WallGeometry | null {
  return geometryFromVertices(wall.vertices.map(asVec), wall.wallThickness!);
}

/** Canonical wall rectangle around a centerline segment (same vertex order as the tool). */
function wallPolygon(
  axisStart: Vector2,
  axisEnd: Vector2,
  offset: Vector2,
): Vector2[] {
  const half = scale(offset, 0.5);
  return [
    subtract(axisStart, half),
    subtract(axisEnd, half),
    add(axisEnd, half),
    add(axisStart, half),
  ];
}

/** True when the wall vertices still form the canonical wall rectangle. */
export function isCanonicalSmartWall(wall: PolylineEntityData): boolean {
  return wallGeometry(wall) !== null;
}

/** Canonical source wall for arbitrary wall geometry; null when non-canonical. */
export function wallSourceFromGeometry(
  vertices: Point2D[],
  thickness: number,
  id: string,
): WallSource | null {
  const geometry = geometryFromVertices(vertices.map(asVec), thickness);
  if (!geometry) return null;
  return {
    id,
    axisStart: toPoint(geometry.axisStart),
    axisEnd: toPoint(geometry.axisEnd),
    offset: toPoint(geometry.offset),
  };
}

/** Canonical source wall of a wall entity (source id = entity id). */
export function wallSourceFromWall(
  wall: PolylineEntityData,
): WallSource | null {
  return wallSourceFromGeometry(wall.vertices, wall.wallThickness!, wall.id);
}

/**
 * Source walls of a wall entity. Legacy walls without provenance initialize
 * from their current canonical geometry; non-canonical walls have none.
 */
export function sourcesOf(wall: PolylineEntityData): WallSource[] {
  if (wall.wallSources && wall.wallSources.length > 0) return wall.wallSources;
  const source = wallSourceFromWall(wall);
  return source ? [source] : [];
}

/** Canonical wall polygon vertices for a source wall. */
export function wallVerticesFromSource(source: WallSource): Point2D[] {
  return wallPolygon(
    asVec(source.axisStart),
    asVec(source.axisEnd),
    asVec(source.offset),
  ).map(toPoint);
}

/**
 * Fresh provenance from the entity's current geometry under its own id
 * (clones, trim/split/offset results). Non-canonical walls lose provenance.
 */
export function refreshWallProvenance(
  entity: GeometryEntityData,
): GeometryEntityData {
  if (!isSmartWall(entity)) return entity;
  const source = wallSourceFromWall(entity);
  return source
    ? { ...entity, wallSources: [source] }
    : { ...entity, wallSources: undefined };
}

/** Union of source lists, deduplicated by source id (first entry wins). */
function unionSources(
  a: readonly WallSource[],
  b: readonly WallSource[],
): WallSource[] {
  const seen = new Set(a.map((source) => source.id));
  return [...a, ...b.filter((source) => !seen.has(source.id))];
}

/**
 * True when deleting the given walls lets the source regrow: all carriers
 * survive, the carriers leave a gap along the source axis (the source was
 * trimmed), and the deleted walls cover one gap completely. Gaps still
 * covered by surviving walls keep the current geometry — re-resolution trims
 * against those walls again. Detection is geometric (axis projection plus a
 * deterministic 3x3 sample grid over the gap strip), so no extra provenance
 * is needed.
 */
export function sourceRegrowsAfterDelete(
  source: WallSource,
  carriers: readonly PolylineEntityData[],
  deletedWalls: readonly PolylineEntityData[],
): boolean {
  const axisStart = asVec(source.axisStart);
  const dirVec = subtract(asVec(source.axisEnd), axisStart);
  const length = Math.hypot(dirVec.x, dirVec.y);
  if (length <= EPS) return false;
  const dir = scale(dirVec, 1 / length);
  const offset = asVec(source.offset);
  if (Math.hypot(offset.x, offset.y) <= EPS) return false;

  // Covered intervals along the source axis (carrier vertex projections).
  const covered: [number, number][] = [];
  for (const carrier of carriers) {
    let lo = Infinity,
      hi = -Infinity;
    for (const vertex of carrier.vertices) {
      const t = dot(subtract(asVec(vertex), axisStart), dir);
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
    covered.push([lo, hi]);
  }
  covered.sort((a, b) => a[0] - b[0]);
  const gaps: [number, number][] = [];
  let cursor = 0;
  for (const [lo, hi] of covered) {
    if (lo > cursor + TOUCH_EPS) gaps.push([cursor, Math.min(lo, length)]);
    if (hi > cursor) cursor = hi;
  }
  if (cursor < length - TOUCH_EPS) gaps.push([cursor, length]);
  if (gaps.length === 0 || deletedWalls.length === 0) return false;

  const deletedPolygons = deletedWalls.map((wall) => wall.vertices.map(asVec));
  const isCoveredByDeleted = (p: Vector2) =>
    deletedPolygons.some(
      (polygon) =>
        pointInPolygon(p, polygon) || pointOnPolygonBoundary(p, polygon),
    );
  // A gap closes when the deleted walls cover its whole strip (corners, edge
  // midpoints and center of the full-width gap rectangle).
  return gaps.some(([lo, hi]) => {
    if (hi - lo <= TOUCH_EPS) return false;
    for (let i = 0; i <= 2; i++) {
      const t = lo + ((hi - lo) * i) / 2;
      for (let j = 0; j <= 2; j++) {
        const p = add(
          add(axisStart, scale(dir, t)),
          scale(offset, (j - 1) * 0.5),
        );
        if (!isCoveredByDeleted(p)) return false;
      }
    }
    return true;
  });
}

/**
 * Transforms source walls with a point map. The offset is a free vector and
 * uses `mapVector` (default: unchanged, correct for translations).
 */
export function transformWallSources(
  sources: readonly WallSource[],
  mapPoint: (p: Point2D) => Point2D,
  mapVector: (v: Point2D) => Point2D = (v) => v,
): WallSource[] {
  return sources.map((source) => ({
    ...source,
    axisStart: mapPoint(source.axisStart),
    axisEnd: mapPoint(source.axisEnd),
    offset: mapVector(source.offset),
  }));
}

function polygonArea(vertices: Vector2[]): number {
  let sum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const p = vertices[i]!,
      q = vertices[(i + 1) % vertices.length]!;
    sum += cross(p, q);
  }
  return Math.abs(sum) / 2;
}

function polygonCentroid(vertices: Vector2[]): Vector2 {
  let area = 0,
    cx = 0,
    cy = 0;
  for (let i = 0; i < vertices.length; i++) {
    const p = vertices[i]!,
      q = vertices[(i + 1) % vertices.length]!;
    const f = cross(p, q);
    area += f;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  if (Math.abs(area) <= EPS) {
    const n = vertices.length;
    return {
      x: vertices.reduce((sum, v) => sum + v.x, 0) / n,
      y: vertices.reduce((sum, v) => sum + v.y, 0) / n,
    };
  }
  return { x: cx / (3 * area), y: cy / (3 * area) };
}

function pointInPolygon(point: Vector2, vertices: Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[i]!,
      b = vertices[j]!;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

function bboxOf(vertices: Vector2[]) {
  return vertices.reduce(
    (box, v) => ({
      minX: Math.min(box.minX, v.x),
      minY: Math.min(box.minY, v.y),
      maxX: Math.max(box.maxX, v.x),
      maxY: Math.max(box.maxY, v.y),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
}

function bboxesOverlap(a: Vector2[], b: Vector2[]): boolean {
  const boxA = bboxOf(a),
    boxB = bboxOf(b);
  return (
    boxA.minX <= boxB.maxX + TOUCH_EPS &&
    boxB.minX <= boxA.maxX + TOUCH_EPS &&
    boxA.minY <= boxB.maxY + TOUCH_EPS &&
    boxB.minY <= boxA.maxY + TOUCH_EPS
  );
}

function pointOnPolygonBoundary(p: Vector2, polygon: Vector2[]): boolean {
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!,
      b = polygon[(i + 1) % polygon.length]!;
    const ab = subtract(b, a);
    const denominator = dot(ab, ab);
    const t =
      denominator <= EPS
        ? 0
        : Math.max(0, Math.min(1, dot(subtract(p, a), ab) / denominator));
    if (distance(p, add(a, scale(ab, t))) <= TOUCH_EPS) return true;
  }
  return false;
}

function pointStrictlyInside(p: Vector2, polygon: Vector2[]): boolean {
  return !pointOnPolygonBoundary(p, polygon) && pointInPolygon(p, polygon);
}

/**
 * True when the segment passes through the polygon's interior. Mere boundary
 * touches (a shared point or collinear edge) do not count, so walls that only
 * meet at a corner are never cut apart.
 */
function segmentCrossesInterior(
  a: Vector2,
  b: Vector2,
  polygon: Vector2[],
): boolean {
  if (pointStrictlyInside(a, polygon) || pointStrictlyInside(b, polygon))
    return true;
  const hits: Vector2[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const hit = segmentIntersection(
      a,
      b,
      polygon[i]!,
      polygon[(i + 1) % polygon.length]!,
    );
    if (hit && !hits.some((h) => distance(h, hit) <= TOUCH_EPS)) hits.push(hit);
  }
  return hits.length >= 2;
}

/** Sutherland-Hodgman clip of a convex polygon against one half-plane. */
function clipHalfPlane(
  vertices: Vector2[],
  linePoint: Vector2,
  lineDir: Vector2,
  sign: 1 | -1,
): Vector2[] {
  const side = (v: Vector2) => sign * cross(lineDir, subtract(v, linePoint));
  const result: Vector2[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const current = vertices[i]!,
      next = vertices[(i + 1) % vertices.length]!;
    const sCurrent = side(current),
      sNext = side(next);
    if (sCurrent >= -EPS) result.push(current);
    if ((sCurrent > EPS && sNext < -EPS) || (sCurrent < -EPS && sNext > EPS)) {
      const t = sCurrent / (sCurrent - sNext);
      result.push(add(current, scale(subtract(next, current), t)));
    }
  }
  return result;
}

/** Splits a convex polygon by an infinite line; returns [vertices] when the line misses. */
function splitByLine(
  vertices: Vector2[],
  linePoint: Vector2,
  lineDir: Vector2,
): Vector2[][] {
  const sides = vertices.map((v) => cross(lineDir, subtract(v, linePoint)));
  if (sides.every((s) => s >= -EPS) || sides.every((s) => s <= EPS))
    return [vertices];
  const a = clipHalfPlane(vertices, linePoint, lineDir, 1);
  const b = clipHalfPlane(vertices, linePoint, lineDir, -1);
  if (a.length < 3 || b.length < 3) return [vertices];
  if (polygonArea(a) <= EPS || polygonArea(b) <= EPS) return [vertices];
  return [a, b];
}

/**
 * Phase A: cuts the drawn wall along the edges of existing walls that touch it
 * and drops every piece lying inside an existing wall (the new wall yields).
 */
function trimAgainstWalls(
  newVertices: Vector2[],
  wallPolygons: Vector2[][],
): Vector2[][] {
  let pieces: Vector2[][] = [newVertices];
  for (const wall of wallPolygons) {
    const next: Vector2[][] = [];
    for (const piece of pieces) {
      if (!bboxesOverlap(piece, wall)) {
        next.push(piece);
        continue;
      }
      let current = [piece];
      for (let i = 0; i < wall.length; i++) {
        const a = wall[i]!,
          b = wall[(i + 1) % wall.length]!;
        const dir = subtract(b, a);
        if (Math.hypot(dir.x, dir.y) <= EPS) continue;
        current = current.flatMap((p) =>
          segmentCrossesInterior(a, b, p) ? splitByLine(p, a, dir) : [p],
        );
      }
      next.push(...current);
    }
    pieces = next;
  }
  const box = bboxOf(newVertices);
  const extent = Math.max(
    1,
    Math.hypot(box.maxX - box.minX, box.maxY - box.minY),
  );
  const areaEps = 1e-9 * extent * extent;
  return pieces.filter((piece) => {
    if (polygonArea(piece) <= areaEps) return false;
    const centroid = polygonCentroid(piece);
    return !wallPolygons.some((wall) => pointInPolygon(centroid, wall));
  });
}

/**
 * Union of two nearly collinear wall centerlines that touch or overlap, or
 * null when the walls are not mergeable. `tol` is the touch tolerance in
 * world units: perpendicular deviations are additionally capped at half the
 * wall thickness so back-to-back (flipped) walls never merge, and the angle
 * is bounded by the deviation over the longer wall. Gaps up to `tol` are
 * bridged. Piece-to-piece merges pass TOUCH_EPS so trimmed stubs never fuse
 * back across an existing wall.
 */
function mergeInterval(
  a: WallGeometry,
  b: WallGeometry,
  tol: number,
): { start: Vector2; end: Vector2; offset: Vector2 } | null {
  const posTol = Math.min(tol, Math.min(a.thickness, b.thickness) / 2);
  if (Math.abs(cross(a.dir, b.dir)) > posTol / Math.max(a.length, b.length))
    return null;
  if (Math.abs(cross(a.dir, subtract(b.axisStart, a.axisStart))) > posTol)
    return null;
  if (Math.abs(cross(a.dir, subtract(b.axisEnd, a.axisStart))) > posTol)
    return null;
  if (Math.abs(a.thickness - b.thickness) > posTol) return null;
  const t0 = dot(subtract(b.axisStart, a.axisStart), a.dir),
    t1 = dot(subtract(b.axisEnd, a.axisStart), a.dir);
  const bLo = Math.min(t0, t1),
    bHi = Math.max(t0, t1);
  if (Math.max(0, bLo) > Math.min(a.length, bHi) + tol) return null;
  const lo = Math.min(0, bLo),
    hi = Math.max(a.length, bHi);
  return {
    start: add(a.axisStart, scale(a.dir, lo)),
    end: add(a.axisStart, scale(a.dir, hi)),
    offset: a.offset,
  };
}

interface WorkItem {
  vertices: Vector2[];
  thickness: number;
  source: PolylineEntityData | null;
  sources: WallSource[];
}

/** Phase A: initialize provenance on the drawn wall (legacy callers may pass
 *  walls without wallSources) so every output fragment can carry its source. */
function prepareDrawnWall(newWall: PolylineEntityData): PolylineEntityData {
  if (newWall.wallSources && newWall.wallSources.length > 0) return newWall;
  const source = wallSourceFromWall(newWall);
  return source ? { ...newWall, wallSources: [source] } : newWall;
}

/** Phase B: merge collinear touching walls. Work items are the surviving
 *  pieces of the drawn wall; an item carries the id and style of the first
 *  existing wall it absorbed. Returns the work items and the ids of existing
 *  walls absorbed by a merge. */
function mergeWallPieces(
  pieces: Vector2[][],
  newWall: PolylineEntityData,
  walls: PolylineEntityData[],
  touchTolerance: number,
): { work: WorkItem[]; consumed: Set<string> } {
  const work: WorkItem[] = pieces.map((vertices) => ({
    vertices,
    thickness: newWall.wallThickness!,
    source: null,
    sources: sourcesOf(newWall),
  }));
  const consumed = new Set<string>();
  const geometryOf = (item: WorkItem) =>
    geometryFromVertices(item.vertices, item.thickness);
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < work.length && !changed; i++) {
      for (let j = i + 1; j < work.length && !changed; j++) {
        const ga = geometryOf(work[i]!),
          gb = geometryOf(work[j]!);
        if (!ga || !gb) continue;
        // Strict: pieces of the same drawn wall only fuse when they meet
        // exactly, so stubs trimmed at an existing wall never fuse back.
        const interval = mergeInterval(ga, gb, TOUCH_EPS);
        if (!interval) continue;
        work[i] = {
          vertices: wallPolygon(interval.start, interval.end, interval.offset),
          thickness: work[i]!.thickness,
          source: work[i]!.source ?? work[j]!.source,
          sources: unionSources(work[i]!.sources, work[j]!.sources),
        };
        work.splice(j, 1);
        changed = true;
      }
      if (changed) break;
      for (const wall of walls) {
        if (consumed.has(wall.id)) continue;
        const ga = geometryOf(work[i]!),
          gb = wallGeometry(wall);
        if (!ga || !gb) continue;
        // On the first merge the existing wall keeps its line and the drawn
        // piece straightens onto it; later merges extend the item's own line.
        const first = work[i]!.source === null;
        const interval = first
          ? mergeInterval(gb, ga, touchTolerance)
          : mergeInterval(ga, gb, touchTolerance);
        if (!interval) continue;
        work[i] = {
          vertices: wallPolygon(interval.start, interval.end, interval.offset),
          thickness: first ? gb.thickness : work[i]!.thickness,
          source: work[i]!.source ?? wall,
          sources: unionSources(work[i]!.sources, sourcesOf(wall)),
        };
        consumed.add(wall.id);
        changed = true;
        break;
      }
    }
  }
  return { work, consumed };
}

/** Assembles additions/replacements/removedIds from the merged work items.
 *  The largest surviving piece keeps the drawn wall's id, the rest get fresh ones. */
function assembleMergeResults(
  work: WorkItem[],
  consumed: Set<string>,
  walls: PolylineEntityData[],
  newWall: PolylineEntityData,
  createId: () => string,
): {
  additions: PolylineEntityData[];
  replacements: PolylineEntityData[];
  removedIds: string[];
} {
  const carriedIds = new Set(
    work.map((item) => item.source?.id).filter((id): id is string => !!id),
  );
  const removedIds = walls
    .filter((wall) => consumed.has(wall.id) && !carriedIds.has(wall.id))
    .map((wall) => wall.id);

  const replacements: PolylineEntityData[] = [];
  const additions: PolylineEntityData[] = [];
  const unassigned: WorkItem[] = [];
  for (const item of work) {
    if (item.source) {
      replacements.push({
        ...item.source,
        vertices: item.vertices.map(toPoint),
        wallThickness: item.thickness,
        wallSources: item.sources.length > 0 ? item.sources : undefined,
      });
    } else {
      unassigned.push(item);
    }
  }
  unassigned.sort((a, b) => polygonArea(b.vertices) - polygonArea(a.vertices));
  unassigned.forEach((item, index) => {
    additions.push({
      ...newWall,
      id: index === 0 ? newWall.id : createId(),
      vertices: item.vertices.map(toPoint),
      wallThickness: item.thickness,
      wallSources: item.sources.length > 0 ? item.sources : undefined,
    });
  });
  return { additions, replacements, removedIds };
}

/** Phase C: split existing walls where the drawn wall's centerline crosses theirs. */
function splitCrossedWalls(
  walls: PolylineEntityData[],
  consumed: Set<string>,
  drawn: WallGeometry,
  createId: () => string,
): { additions: PolylineEntityData[]; replacements: PolylineEntityData[] } {
  const additions: PolylineEntityData[] = [];
  const replacements: PolylineEntityData[] = [];
  for (const wall of walls) {
    if (consumed.has(wall.id)) continue;
    const gv = wallGeometry(wall);
    if (!gv) continue;
    const p = segmentIntersection(
      drawn.axisStart,
      drawn.axisEnd,
      gv.axisStart,
      gv.axisEnd,
    );
    if (!p) continue;
    const t = dot(subtract(p, gv.axisStart), gv.dir);
    if (t <= TOUCH_EPS || t >= gv.length - TOUCH_EPS) continue;
    // No split that leaves a sliver shorter than the wall is thick: at
    // corners the axis crossing always sits within one thickness of the
    // wall end, and the sliver plus its seam lines show as an artifact.
    if (Math.min(t, gv.length - t) < gv.thickness) continue;
    const first = wallPolygon(gv.axisStart, p, gv.offset);
    const second = wallPolygon(p, gv.axisEnd, gv.offset);
    const [keep, other] =
      t >= gv.length - t ? [first, second] : [second, first];
    const splitSources = sourcesOf(wall);
    replacements.push({
      ...wall,
      vertices: keep.map(toPoint),
      wallSources: splitSources,
    });
    additions.push({
      ...wall,
      id: createId(),
      vertices: other.map(toPoint),
      wallSources: splitSources,
    });
  }
  return { additions, replacements };
}

/**
 * Smart Wall resolution when a wall is committed. Same-layer walls only:
 * the drawn wall is trimmed against existing walls (it yields), collinear
 * touching walls merge into one, and existing walls are split where the drawn
 * wall's centerline crosses theirs. `touchTolerance` (world units) relaxes
 * the merge checks for hand-drawn imprecision; it defaults to exact matching.
 * Returns null when the entity is no wall.
 */
export function applySmartWall(
  entities: GeometryEntityData[],
  newWall: PolylineEntityData,
  createId: () => string,
  touchTolerance: number = TOUCH_EPS,
): SmartWallUpdate | null {
  if (!isSmartWall(newWall)) return null;
  const prepared = prepareDrawnWall(newWall);
  const walls = entities.filter(
    (e): e is PolylineEntityData =>
      isSmartWall(e) && e.layerId === prepared.layerId && e.id !== prepared.id,
  );
  const wallPolygons = walls.map((w) => w.vertices.map(asVec));

  const pieces = trimAgainstWalls(prepared.vertices.map(asVec), wallPolygons);
  if (pieces.length === 0) {
    return { additions: [], replacements: [], removedIds: [], primary: null };
  }

  const { work, consumed } = mergeWallPieces(
    pieces,
    prepared,
    walls,
    touchTolerance,
  );
  const merged = assembleMergeResults(
    work,
    consumed,
    walls,
    prepared,
    createId,
  );

  const drawn = wallGeometry(prepared);
  const split = drawn
    ? splitCrossedWalls(walls, consumed, drawn, createId)
    : { additions: [], replacements: [] };

  const additions = [...merged.additions, ...split.additions];
  const replacements = [...merged.replacements, ...split.replacements];
  const primary =
    additions.find((entity) => entity.id === prepared.id) ??
    replacements.find((entity) => consumed.has(entity.id)) ??
    null;
  return { additions, replacements, removedIds: merged.removedIds, primary };
}
