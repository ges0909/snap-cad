import type { GeometryEntityData, Point2D } from '../storage/DocumentSchema';
import {
  arcContainsAngle,
  point,
  rectangleCorners,
} from '../entities/geometry';
import {
  add,
  angle,
  circleIntersections,
  distance,
  EPSILON,
  fromAngle,
  lengthSquared,
  lineCircleIntersections,
  lineIntersection,
  projectPointToLine,
  projectPointToSegment,
  segmentCircleIntersections,
  segmentIntersection,
  subtract,
  tangentPoints,
  type Vector2,
} from '../math/Vector2';
import {
  constructionLineIntersection,
  projectConstructionLines,
} from './ConstructionLines';
import { entityBounds, type Bounds } from '../entities/geometry';
import { SpatialIndex } from '../spatial/SpatialIndex';
import {
  MAX_WAKE_POINTS,
  SNAP_PRIORITY,
  SNAP_RADIUS_PX,
  snapReleaseRadiusPx,
  WAKE_DWELL_MS,
  type ConstructionLine,
  type SnapCandidate,
  type SnapFilter,
  type SnapResult,
  type SnapType,
  type WakePoint,
} from './SnapTypes';

interface Segment {
  start: Vector2;
  end: Vector2;
  entityId: string;
}
interface CircleGeometry {
  center: Vector2;
  radius: number;
  entityId: string;
  arc?: GeometryEntityData & { type: 'arc' };
}
interface HoverTarget {
  signature: string;
  point: Vector2;
  type: SnapType;
  entityIds: string[];
  startedAt: number;
}
interface SnapOptions {
  anchor?: Vector2;
  filter?: SnapFilter;
  shiftHeld?: boolean;
  showConstructionLines?: boolean;
  snapOverride?: SnapType | 'none';
  gridSpacing?: number;
  /** Drawing tools: grid beats X/Y anchor-guide align projections. */
  preferGridOnAxisGuide?: boolean;
  hitRadiusPx?: number;
  percentPoint?: number;
  /** Base guide angles through wake points and the anchor; defaults to [0, pi/2]. */
  baseAngles?: readonly number[];
  /** Extra diagonal guide angles through the anchor; defaults to [pi/4, -pi/4]. */
  additionalAnchorAngles?: readonly number[];
  lockedConstraint?: {
    type: 'tangent' | 'perpendicular';
    origin: Vector2;
    direction: Vector2;
    entityId: string;
  };
}

const WAKEABLE = new Set<SnapType>([
  'intersection',
  'endpoint',
  'vertex',
  'midpoint',
  'center',
  'quadrant',
]);
// Cap on nearby entities kept for candidate collection; pair tests are quadratic in this count.
const MAX_NEARBY_ENTITIES = 100;
const MAX_SNAP_SEGMENTS = 500;
const eligible = (filter: SnapFilter | undefined, type: SnapType) =>
  filter?.[type] !== false;
const candidateKey = (candidate: SnapCandidate) =>
  `${candidate.type}:${(candidate.entityIds ?? []).join(',')}:${candidate.point.x.toFixed(7)}:${candidate.point.y.toFixed(7)}`;
// With an alignment candidate in range, grid competes at its rank:
// closer wins and grid breaks ties.
const compareGridAlign = (a: SnapResult, b: SnapResult): number | null => {
  if (
    (a.type !== 'grid' || b.type !== 'align') &&
    (a.type !== 'align' || b.type !== 'grid')
  )
    return null;
  return a.screenDistance - b.screenDistance || (a.type === 'grid' ? -1 : 1);
};
// X/Y anchor projections yield to grid during geometry creation.
const isAxisAnchorGuide = (align: SnapResult): boolean => {
  if (
    align.type !== 'align' ||
    align.angle === undefined ||
    !align.constructionLineId?.startsWith('anchor:')
  )
    return false;
  return (
    Math.abs(Math.sin(align.angle)) <= EPSILON ||
    Math.abs(Math.cos(align.angle)) <= EPSILON
  );
};
const pointAt = (center: Vector2, radius: number, radians: number) =>
  add(center, fromAngle(radians, radius));
// Distance from a point to an axis-aligned bounds rectangle (0 when the point is inside).
const boundsDistance = (p: Vector2, b: Bounds): number => {
  const dx = Math.max(b.minX - p.x, 0, p.x - b.maxX);
  const dy = Math.max(b.minY - p.y, 0, p.y - b.maxY);
  return Math.hypot(dx, dy);
};
// Direction of an edge, undefined for degenerate (zero-length) segments.
const edgeAngle = (a: Vector2, b: Vector2): number | undefined => {
  const direction = subtract(b, a);
  return lengthSquared(direction) > 0 ? angle(direction) : undefined;
};

export class SnapEngine {
  private readonly spatialIndex = new SpatialIndex<GeometryEntityData>();
  private indexedEntities: readonly GeometryEntityData[] | null = null;
  private wakePoints: WakePoint[] = [];
  private hoverTarget: HoverTarget | null = null;
  private previous: SnapResult | null = null;
  private nextWakeId = 1;

  getWakePoints(): WakePoint[] {
    return this.wakePoints.map((wake) => ({
      ...wake,
      point: { ...wake.point },
      entityIds: [...wake.entityIds],
    }));
  }
  getConstructionLines(
    anchor?: Vector2,
    baseAngles?: readonly number[],
    additionalAnchorAngles?: readonly number[],
  ): ConstructionLine[] {
    return projectConstructionLines(
      this.wakePoints,
      anchor,
      baseAngles,
      additionalAnchorAngles,
    );
  }

  clearWakePoints(): void {
    this.wakePoints = [];
    this.hoverTarget = null;
  }

  reset(): void {
    this.clearWakePoints();
    this.previous = null;
  }

  solve(
    cursor: Vector2,
    entities: readonly GeometryEntityData[],
    zoom: number,
    now: number,
    options: SnapOptions = {},
  ): SnapResult | null {
    if (!Number.isFinite(zoom) || zoom <= 0)
      throw new RangeError('Zoom must be a positive finite number');
    const hitRadiusPx = options.hitRadiusPx ?? SNAP_RADIUS_PX;
    const releaseRadiusPx = snapReleaseRadiusPx(hitRadiusPx);
    if (hitRadiusPx === 0) this.reset();
    if (options.snapOverride === 'none') return (this.previous = null);
    if (options.lockedConstraint) {
      const { type, origin, direction, entityId } = options.lockedConstraint;
      if (!eligible(options.filter, type)) return (this.previous = null);
      const point = projectPointToLine(cursor, origin, {
        x: origin.x + direction.x,
        y: origin.y + direction.y,
      });
      const result = {
        type,
        point,
        entityIds: [entityId],
        screenDistance: distance(cursor, point) * zoom,
      };
      this.previous = hitRadiusPx === 0 ? null : result;
      return result;
    }
    if (hitRadiusPx === 0 && !options.snapOverride) return null;
    const worldRadius = hitRadiusPx / zoom;
    const queryRadius = releaseRadiusPx / zoom;
    if (this.indexedEntities !== entities) {
      const previous = this.indexedEntities;
      // During drags the caller passes a fresh array every pointermove with
      // only a few replaced entity objects. Diff by reference and update just
      // the changed slots instead of reloading the whole R-Tree per move.
      // shortcut: the caller still rebuilds its filtered array per move (O(n)
      // per solve); upgrade path is a stable array plus an excludeIds option.
      let changed: number[] | null = null;
      if (previous !== null && previous.length === entities.length) {
        changed = [];
        for (let index = 0; index < entities.length; index++) {
          if (previous[index] !== entities[index]) {
            changed.push(index);
            if (changed.length > 16) {
              changed = null;
              break;
            }
          }
        }
      }
      if (changed !== null && previous !== null) {
        if (changed.length === 0) {
          // Same content under a new array identity: adopt it, index is current.
          this.indexedEntities = entities;
        } else {
          const next = previous.slice();
          for (const index of changed) {
            this.spatialIndex.remove(previous[index]!);
            const value = entities[index]!;
            this.spatialIndex.insert({ ...entityBounds(value), value });
            next[index] = value;
          }
          this.indexedEntities = next;
        }
      } else {
        this.spatialIndex.load(
          entities.map((value) => ({ ...entityBounds(value), value })),
        );
        this.indexedEntities = entities;
      }
    }
    const found = this.spatialIndex.search({
      minX: cursor.x - queryRadius,
      minY: cursor.y - queryRadius,
      maxX: cursor.x + queryRadius,
      maxY: cursor.y + queryRadius,
    });
    // At low zoom the query radius covers many entities; keep only the nearest ones so pair tests stay bounded.
    const nearbyEntities =
      found.length > MAX_NEARBY_ENTITIES
        ? found
            .map((entity) => ({
              entity,
              d: boundsDistance(cursor, entityBounds(entity)),
            }))
            .sort((a, b) => a.d - b.d)
            .slice(0, MAX_NEARBY_ENTITIES)
            .map((entry) => entry.entity)
        : found;
    const candidates = this.collectCandidates(
      cursor,
      nearbyEntities,
      worldRadius,
      options,
    );
    if (!options.snapOverride)
      this.updateWakeQueue(cursor, candidates, worldRadius, now);

    const enabled = options.snapOverride
      ? candidates.filter(
          (candidate) => candidate.type === options.snapOverride,
        )
      : candidates.filter((candidate) =>
          eligible(options.filter, candidate.type),
        );
    const results = enabled
      .map((candidate) => this.toResult(candidate, cursor, zoom))
      .filter(
        (candidate) =>
          candidate.screenDistance <=
          (options.shiftHeld && candidate.type === 'align'
            ? releaseRadiusPx
            : hitRadiusPx),
      );
    const gridAlignActive =
      !options.shiftHeld &&
      results.some((candidate) => candidate.type === 'align');
    const rank = (type: SnapType) =>
      SNAP_PRIORITY.indexOf(
        gridAlignActive && type === 'grid' ? 'align' : type,
      );
    const compareRetained = (a: SnapResult, b: SnapResult) => {
      const contextual = options.shiftHeld ? null : compareGridAlign(a, b);
      if (contextual !== null) return contextual;
      return rank(a.type) - rank(b.type) || a.screenDistance - b.screenDistance;
    };
    const best =
      results.sort((a, b) => {
        const byPriority = rank(a.type) - rank(b.type);
        if (byPriority) return byPriority;
        const contextual = gridAlignActive ? compareGridAlign(a, b) : null;
        return contextual ?? a.screenDistance - b.screenDistance;
      })[0] ?? null;

    let selected = best;
    const previous = this.previous;
    if (previous && eligible(options.filter, previous.type)) {
      const retained = enabled.find(
        (candidate) =>
          candidateKey(candidate) === candidateKey(previous) &&
          distance(cursor, candidate.point) <= releaseRadiusPx / zoom,
      );
      if (retained) {
        const retainedResult = this.toResult(retained, cursor, zoom);
        if (!best || compareRetained(retainedResult, best) <= 0)
          selected = retainedResult;
      }
    }

    const grid = results.find((candidate) => candidate.type === 'grid');
    if (
      options.preferGridOnAxisGuide &&
      !options.shiftHeld &&
      selected?.type === 'align' &&
      grid &&
      isAxisAnchorGuide(selected)
    )
      selected = grid;

    this.previous = hitRadiusPx === 0 ? null : selected;
    return selected;
  }

  private toResult(
    candidate: SnapCandidate,
    cursor: Vector2,
    zoom: number,
  ): SnapResult {
    return {
      ...candidate,
      point: { ...candidate.point },
      entityIds: candidate.entityIds ? [...candidate.entityIds] : undefined,
      screenDistance: distance(cursor, candidate.point) * zoom,
    };
  }

  private updateWakeQueue(
    cursor: Vector2,
    candidates: SnapCandidate[],
    radius: number,
    now: number,
  ): void {
    const target = candidates
      .filter((candidate) => WAKEABLE.has(candidate.type))
      .map((candidate) => ({ candidate, d: distance(cursor, candidate.point) }))
      .filter((item) => item.d <= radius)
      .sort((a, b) => a.d - b.d)[0]?.candidate;
    if (!target) {
      this.hoverTarget = null;
      return;
    }
    const signature = candidateKey(target);
    if (!this.hoverTarget || this.hoverTarget.signature !== signature) {
      this.hoverTarget = {
        signature,
        point: { ...target.point },
        type: target.type,
        entityIds: target.entityIds ?? [],
        startedAt: now,
      };
      return;
    }
    if (
      now - this.hoverTarget.startedAt < WAKE_DWELL_MS ||
      this.wakePoints.some((wake) => distance(wake.point, target.point) < 1e-8)
    )
      return;
    this.wakePoints.push({
      id: `wake-${this.nextWakeId++}`,
      point: { ...target.point },
      type: target.type,
      entityIds: target.entityIds ? [...target.entityIds] : [],
      activatedAt: now,
      ...(target.angle !== undefined ? { angle: target.angle } : {}),
    });
    if (this.wakePoints.length > MAX_WAKE_POINTS) this.wakePoints.shift();
  }

  private collectCandidates(
    cursor: Vector2,
    entities: readonly GeometryEntityData[],
    radius: number,
    options: SnapOptions,
  ): SnapCandidate[] {
    const output: SnapCandidate[] = [];
    const push = (
      type: SnapType,
      p: Vector2,
      entityIds?: string[],
      constructionLineId?: string,
      angle?: number,
    ) => {
      if (Number.isFinite(p.x) && Number.isFinite(p.y))
        output.push({ type, point: p, entityIds, constructionLineId, angle });
    };
    const gridSpacing = options.gridSpacing ?? 10;
    push('origin', { x: 0, y: 0 });
    if (Number.isFinite(gridSpacing) && gridSpacing > 0) {
      push('grid', {
        x: Math.round(cursor.x / gridSpacing) * gridSpacing,
        y: Math.round(cursor.y / gridSpacing) * gridSpacing,
      });
    }
    let segments = this.segments(entities);
    let circles = this.circles(entities);
    if (segments.length > MAX_SNAP_SEGMENTS) {
      segments = segments
        .map((segment) => ({
          segment,
          d: distance(
            cursor,
            projectPointToSegment(cursor, segment.start, segment.end),
          ),
        }))
        .sort((a, b) => a.d - b.d)
        .slice(0, MAX_SNAP_SEGMENTS)
        .map((entry) => entry.segment);
    }
    if (circles.length > MAX_NEARBY_ENTITIES) {
      circles = circles
        .map((circle) => ({
          circle,
          d: Math.max(0, distance(cursor, circle.center) - circle.radius),
        }))
        .sort((a, b) => a.d - b.d)
        .slice(0, MAX_NEARBY_ENTITIES)
        .map((entry) => entry.circle);
    }

    for (const entity of entities) {
      if (entity.type === 'line') {
        const start = point(entity.start),
          end = point(entity.end);
        const edge = edgeAngle(start, end);
        push('endpoint', start, [entity.id], undefined, edge);
        push('endpoint', end, [entity.id], undefined, edge);
        push(
          'midpoint',
          { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
          [entity.id],
          undefined,
          edge,
        );
        const percent = Math.max(0, Math.min(1, options.percentPoint ?? 0.5));
        push(
          'percent',
          {
            x: start.x + (end.x - start.x) * percent,
            y: start.y + (end.y - start.y) * percent,
          },
          [entity.id],
        );
        push('on', projectPointToSegment(cursor, start, end), [entity.id]);
      } else if (entity.type === 'circle') {
        const center = point(entity.center);
        push('center', center, [entity.id]);
        for (const radians of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2])
          push('quadrant', pointAt(center, entity.radius, radians), [
            entity.id,
          ]);
        const a = angle({ x: cursor.x - center.x, y: cursor.y - center.y });
        push('on', pointAt(center, entity.radius, a), [entity.id]);
      } else if (entity.type === 'arc') {
        const center = point(entity.center);
        push('center', center, [entity.id]);
        const start = pointAt(center, entity.radius, entity.startAngle);
        const end = pointAt(center, entity.radius, entity.endAngle);
        push('endpoint', start, [entity.id]);
        push('endpoint', end, [entity.id]);
        const sweep =
          entity.counterClockwise === false
            ? -(
                (((entity.startAngle - entity.endAngle) % (2 * Math.PI)) +
                  2 * Math.PI) %
                (2 * Math.PI)
              )
            : (((entity.endAngle - entity.startAngle) % (2 * Math.PI)) +
                2 * Math.PI) %
              (2 * Math.PI);
        push(
          'midpoint',
          pointAt(center, entity.radius, entity.startAngle + sweep / 2),
          [entity.id],
        );
        for (const radians of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
          if (
            arcContainsAngle(
              entity.startAngle,
              entity.endAngle,
              radians,
              entity.counterClockwise,
            )
          )
            push('quadrant', pointAt(center, entity.radius, radians), [
              entity.id,
            ]);
        }
        const cursorAngle = angle({
          x: cursor.x - center.x,
          y: cursor.y - center.y,
        });
        if (
          arcContainsAngle(
            entity.startAngle,
            entity.endAngle,
            cursorAngle,
            entity.counterClockwise,
          )
        )
          push('on', pointAt(center, entity.radius, cursorAngle), [entity.id]);
      } else if (entity.type === 'rectangle') {
        const corners = rectangleCorners(
          entity.origin,
          entity.width,
          entity.height,
          entity.rotation,
        );
        corners.forEach((corner, index) => {
          const next = corners[(index + 1) % 4]!;
          const edge = edgeAngle(corner, next);
          push('vertex', corner, [entity.id], undefined, edge);
          push(
            'midpoint',
            { x: (corner.x + next.x) / 2, y: (corner.y + next.y) / 2 },
            [entity.id],
            undefined,
            edge,
          );
          const percent = Math.max(0, Math.min(1, options.percentPoint ?? 0.5));
          push(
            'percent',
            {
              x: corner.x + (next.x - corner.x) * percent,
              y: corner.y + (next.y - corner.y) * percent,
            },
            [entity.id],
          );
          push('on', projectPointToSegment(cursor, corner, next), [entity.id]);
        });
      } else if (entity.type === 'polyline') {
        entity.vertices.forEach((vertex, index) => {
          const hasNext = index < entity.vertices.length - 1 || entity.closed;
          const edge = hasNext
            ? edgeAngle(
                point(vertex),
                point(entity.vertices[(index + 1) % entity.vertices.length]!),
              )
            : undefined;
          push('vertex', point(vertex), [entity.id], undefined, edge);
        });
        const segmentCount =
          entity.vertices.length -
          1 +
          (entity.closed && entity.vertices.length > 1 ? 1 : 0);
        for (let i = 0; i < segmentCount; i++) {
          const a = point(entity.vertices[i]!);
          const b = point(entity.vertices[(i + 1) % entity.vertices.length]!);
          push('midpoint', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, [
            entity.id,
          ]);
          const percent = Math.max(0, Math.min(1, options.percentPoint ?? 0.5));
          push(
            'percent',
            { x: a.x + (b.x - a.x) * percent, y: a.y + (b.y - a.y) * percent },
            [entity.id],
          );
          push('on', projectPointToSegment(cursor, a, b), [entity.id]);
        }
      }
    }

    this.addEntityIntersections(segments, circles, push);
    this.addContextualCandidates(
      cursor,
      segments,
      circles,
      options.anchor,
      push,
    );
    if (options.showConstructionLines !== false)
      this.addConstructionCandidates(
        cursor,
        radius,
        segments,
        circles,
        options,
        push,
      );
    return output;
  }

  private addEntityIntersections(
    segments: Segment[],
    circles: CircleGeometry[],
    push: (type: SnapType, p: Vector2, ids?: string[]) => void,
  ): void {
    // Pair tests are quadratic in the (capped) segment/circle counts, so
    // bounding boxes prune disjoint pairs before the expensive math. Boxes
    // are padded conservatively so pruning never skips a pair that the
    // intersection routines could still report within their tolerances.
    const boxes = segments.map((segment) => {
      const minX = Math.min(segment.start.x, segment.end.x);
      const maxX = Math.max(segment.start.x, segment.end.x);
      const minY = Math.min(segment.start.y, segment.end.y);
      const maxY = Math.max(segment.start.y, segment.end.y);
      const magnitude = Math.max(
        1,
        Math.abs(minX),
        Math.abs(maxX),
        Math.abs(minY),
        Math.abs(maxY),
      );
      // Covers the segmentIntersection within-tolerance (16·Number.EPSILON·magnitude)
      // and the segmentCircleIntersections parameter tolerance (EPSILON·length).
      const pad = Math.max(
        EPSILON,
        32 * Number.EPSILON * magnitude,
        EPSILON * distance(segment.start, segment.end),
      );
      return {
        minX: minX - pad,
        maxX: maxX + pad,
        minY: minY - pad,
        maxY: maxY + pad,
      };
    });
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const boxA = boxes[i]!,
          boxB = boxes[j]!;
        if (
          boxA.maxX < boxB.minX ||
          boxB.maxX < boxA.minX ||
          boxA.maxY < boxB.minY ||
          boxB.maxY < boxA.minY
        )
          continue;
        const a = segments[i]!,
          b = segments[j]!;
        const hit = segmentIntersection(a.start, a.end, b.start, b.end);
        if (hit && a.entityId !== b.entityId)
          push('intersection', hit, [a.entityId, b.entityId].sort());
      }
    }
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i]!;
      const box = boxes[i]!;
      for (const circle of circles) {
        // Quick reject: circle center further than its radius from the box.
        const dx = Math.max(
          box.minX - circle.center.x,
          0,
          circle.center.x - box.maxX,
        );
        const dy = Math.max(
          box.minY - circle.center.y,
          0,
          circle.center.y - box.maxY,
        );
        if (dx * dx + dy * dy > circle.radius * circle.radius) continue;
        for (const hit of segmentCircleIntersections(
          segment.start,
          segment.end,
          circle.center,
          circle.radius,
        )) {
          if (circle.arc && !this.arcHasPoint(circle.arc, hit)) continue;
          if (segment.entityId !== circle.entityId)
            push(
              'intersection',
              hit,
              [segment.entityId, circle.entityId].sort(),
            );
        }
      }
    }
    for (let i = 0; i < circles.length; i++)
      for (let j = i + 1; j < circles.length; j++) {
        const a = circles[i]!,
          b = circles[j]!;
        if (a.entityId === b.entityId) continue;
        for (const hit of circleIntersections(
          a.center,
          a.radius,
          b.center,
          b.radius,
        )) {
          if (a.arc && !this.arcHasPoint(a.arc, hit)) continue;
          if (b.arc && !this.arcHasPoint(b.arc, hit)) continue;
          push('intersection', hit, [a.entityId, b.entityId].sort());
        }
      }
  }

  private addContextualCandidates(
    cursor: Vector2,
    segments: Segment[],
    circles: CircleGeometry[],
    anchor: Vector2 | undefined,
    push: (type: SnapType, p: Vector2, ids?: string[]) => void,
  ): void {
    if (!anchor) return;
    for (const segment of segments)
      push(
        'perpendicular',
        projectPointToSegment(anchor, segment.start, segment.end),
        [segment.entityId],
      );
    for (const circle of circles) {
      const towardAnchor = angle({
        x: anchor.x - circle.center.x,
        y: anchor.y - circle.center.y,
      });
      const foot = pointAt(circle.center, circle.radius, towardAnchor);
      if (!circle.arc || this.arcHasPoint(circle.arc, foot))
        push('perpendicular', foot, [circle.entityId]);
      for (const tangent of tangentPoints(
        anchor,
        circle.center,
        circle.radius,
      )) {
        if (!circle.arc || this.arcHasPoint(circle.arc, tangent))
          push('tangent', tangent, [circle.entityId]);
      }
    }
    void cursor;
  }

  private addConstructionCandidates(
    cursor: Vector2,
    radius: number,
    segments: Segment[],
    circles: CircleGeometry[],
    options: SnapOptions,
    push: (
      type: SnapType,
      p: Vector2,
      ids?: string[],
      lineId?: string,
      angle?: number,
    ) => void,
  ): void {
    const construction = projectConstructionLines(
      this.wakePoints,
      options.anchor,
      options.baseAngles,
      options.additionalAnchorAngles,
    );
    for (const line of construction) {
      // Truncate each guide around its own origin, reaching at least past
      // the cursor: measuring from the world origin would cut guides whose
      // origin is far from the cursor before they reach the cursor's area.
      const extent = Math.max(
        100_000,
        distance(line.origin, cursor) + radius * 2,
      );
      const start = {
        x: line.origin.x - line.direction.x * extent,
        y: line.origin.y - line.direction.y * extent,
      };
      const end = {
        x: line.origin.x + line.direction.x * extent,
        y: line.origin.y + line.direction.y * extent,
      };
      push(
        'align',
        projectPointToLine(cursor, line.origin, {
          x: line.origin.x + line.direction.x,
          y: line.origin.y + line.direction.y,
        }),
        [],
        line.id,
        line.angle,
      );
      for (const segment of segments) {
        const hit = segmentIntersection(start, end, segment.start, segment.end);
        if (hit) push('intersection', hit, [segment.entityId], line.id);
      }
      for (const circle of circles) {
        for (const hit of lineCircleIntersections(
          start,
          end,
          circle.center,
          circle.radius,
        )) {
          if (!circle.arc || this.arcHasPoint(circle.arc, hit))
            push('intersection', hit, [circle.entityId], line.id);
        }
      }
    }
    for (let i = 0; i < construction.length; i++)
      for (let j = i + 1; j < construction.length; j++) {
        if (construction[i]!.wakePointId === construction[j]!.wakePointId)
          continue;
        const hit = constructionLineIntersection(
          construction[i]!,
          construction[j]!,
        );
        if (hit)
          push(
            'intersection',
            hit,
            [],
            `${construction[i]!.id}|${construction[j]!.id}`,
          );
      }
  }

  private segments(entities: readonly GeometryEntityData[]): Segment[] {
    return entities.flatMap((entity) => {
      let edges: readonly (readonly [Point2D, Point2D])[] = [];
      if (entity.type === 'line') edges = [[entity.start, entity.end]];
      else if (entity.type === 'rectangle') {
        const corners = rectangleCorners(
          entity.origin,
          entity.width,
          entity.height,
          entity.rotation,
        );
        edges = corners.map(
          (corner, i) => [corner, corners[(i + 1) % corners.length]!] as const,
        );
      } else if (entity.type === 'polyline') {
        edges = entity.vertices
          .slice(1)
          .map((vertex, i) => [entity.vertices[i]!, vertex] as const);
        if (entity.closed && entity.vertices.length > 1)
          edges = [
            ...edges,
            [entity.vertices.at(-1)!, entity.vertices[0]!] as const,
          ];
      }
      return edges.map(([start, end]) => ({
        start: point(start),
        end: point(end),
        entityId: entity.id,
      }));
    });
  }

  private circles(entities: readonly GeometryEntityData[]): CircleGeometry[] {
    return entities.flatMap((entity) =>
      entity.type === 'circle' || entity.type === 'arc'
        ? [
            {
              center: point(entity.center),
              radius: entity.radius,
              entityId: entity.id,
              ...(entity.type === 'arc' ? { arc: entity } : {}),
            },
          ]
        : [],
    );
  }

  private arcHasPoint(arc: CircleGeometry['arc'], p: Vector2): boolean {
    if (!arc) return true;
    const radians = angle({ x: p.x - arc.center.x, y: p.y - arc.center.y });
    return arcContainsAngle(
      arc.startAngle,
      arc.endAngle,
      radians,
      arc.counterClockwise,
    );
  }
}
