import type { GeometryEntityData, Point2D } from '../storage/DocumentSchema';
import {
  add,
  angle,
  distance,
  fromAngle,
  projectPointToLine,
  rotate,
  scale,
  subtract,
  type Vector2,
} from '../math/Vector2';
import { refreshWallProvenance, transformWallSources } from './smartWall';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export const point = (p: Point2D): Vector2 => ({ x: p.x, y: p.y });

export function rectangleCorners(
  origin: Point2D,
  width: number,
  height: number,
  rotation = 0,
): Vector2[] {
  return [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ].map(([x, y]) => add(point(origin), rotate({ x: x!, y: y! }, rotation)));
}

export function arcContainsAngle(
  start: number,
  end: number,
  candidate: number,
  counterClockwise = true,
): boolean {
  const tau = Math.PI * 2;
  const norm = (value: number) => ((value % tau) + tau) % tau;
  const s = norm(start),
    e = norm(end),
    c = norm(candidate);
  const sweep = counterClockwise ? norm(e - s) : norm(s - e);
  const offset = counterClockwise ? norm(c - s) : norm(s - c);
  // Rounding can put an endpoint infinitesimally before the start angle.
  // Its normalized offset is then near 2π instead of near zero.
  return offset <= sweep + 1e-9 || tau - offset <= 1e-9;
}

export function entityBounds(entity: GeometryEntityData): Bounds {
  if (entity.type === 'line')
    return {
      minX: Math.min(entity.start.x, entity.end.x),
      minY: Math.min(entity.start.y, entity.end.y),
      maxX: Math.max(entity.start.x, entity.end.x),
      maxY: Math.max(entity.start.y, entity.end.y),
    };
  if (entity.type === 'circle')
    return {
      minX: entity.center.x - entity.radius,
      minY: entity.center.y - entity.radius,
      maxX: entity.center.x + entity.radius,
      maxY: entity.center.y + entity.radius,
    };
  if (entity.type === 'rectangle') {
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    return boundsOf(corners);
  }
  if (entity.type === 'polyline') return boundsOf(entity.vertices);
  if (entity.type === 'ellipse') {
    const rot = entity.rotation ?? 0;
    const cos = Math.cos(rot),
      sin = Math.sin(rot);
    const ex = Math.sqrt(
      (entity.radiusX * cos) ** 2 + (entity.radiusY * sin) ** 2,
    );
    const ey = Math.sqrt(
      (entity.radiusX * sin) ** 2 + (entity.radiusY * cos) ** 2,
    );
    return {
      minX: entity.center.x - ex,
      minY: entity.center.y - ey,
      maxX: entity.center.x + ex,
      maxY: entity.center.y + ey,
    };
  }

  const angles = [entity.startAngle, entity.endAngle];
  for (const cardinal of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
    if (
      arcContainsAngle(
        entity.startAngle,
        entity.endAngle,
        cardinal,
        entity.counterClockwise,
      )
    )
      angles.push(cardinal);
  }
  return boundsOf(
    angles.map((a) => ({
      x: entity.center.x + Math.cos(a) * entity.radius,
      y: entity.center.y + Math.sin(a) * entity.radius,
    })),
  );
}

/** The smallest box around both boxes; null boxes are ignored. */
export function unionBounds(
  bounds: Bounds | null,
  next: Bounds | null,
): Bounds | null {
  if (!next) return bounds;
  if (!bounds) return { ...next };
  return {
    minX: Math.min(bounds.minX, next.minX),
    minY: Math.min(bounds.minY, next.minY),
    maxX: Math.max(bounds.maxX, next.maxX),
    maxY: Math.max(bounds.maxY, next.maxY),
  };
}

export function boundsOf(points: readonly Point2D[]): Bounds {
  if (points.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return points.reduce(
    (bounds, p) => ({
      minX: Math.min(bounds.minX, p.x),
      minY: Math.min(bounds.minY, p.y),
      maxX: Math.max(bounds.maxX, p.x),
      maxY: Math.max(bounds.maxY, p.y),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
}

export function pointOnCircle(
  center: Point2D,
  radius: number,
  radians: number,
): Vector2 {
  return add(point(center), fromAngle(radians, radius));
}

/** Position-based control points selectable via marquee; indices match entityGrips(). */
export function entityPoints(
  entity: GeometryEntityData,
): { index: number; point: Vector2 }[] {
  if (entity.type === 'line')
    return [
      { index: 0, point: point(entity.start) },
      { index: 1, point: point(entity.end) },
    ];
  if (entity.type === 'polyline')
    return entity.vertices.map((vertex, index) => ({
      index,
      point: point(vertex),
    }));
  if (entity.type === 'rectangle')
    return rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    ).map((corner, index) => ({ index, point: corner }));
  if (
    entity.type === 'circle' ||
    entity.type === 'arc' ||
    entity.type === 'ellipse'
  )
    return [{ index: 0, point: point(entity.center) }];
  return [];
}

/** Moves the given control points of an entity by delta; returns null for unsupported point sets. */
export function moveEntityPoints(
  entity: GeometryEntityData,
  indices: readonly number[],
  delta: Vector2,
): GeometryEntityData | null {
  const move = (p: Point2D): Point2D => ({
    x: p.x + delta.x,
    y: p.y + delta.y,
  });
  if (entity.type === 'line') {
    if (
      indices.length === 0 ||
      indices.some((index) => index !== 0 && index !== 1)
    )
      return null;
    return {
      ...entity,
      start: indices.includes(0) ? move(entity.start) : entity.start,
      end: indices.includes(1) ? move(entity.end) : entity.end,
    };
  }
  if (entity.type === 'polyline') {
    if (
      indices.length === 0 ||
      indices.some((index) => index < 0 || index >= entity.vertices.length)
    )
      return null;
    return {
      ...entity,
      vertices: entity.vertices.map((vertex, index) =>
        indices.includes(index) ? move(vertex) : vertex,
      ),
    };
  }
  if (
    (entity.type === 'circle' ||
      entity.type === 'arc' ||
      entity.type === 'ellipse') &&
    indices.length === 1 &&
    indices[0] === 0
  ) {
    return { ...entity, center: move(entity.center) };
  }
  if (entity.type === 'rectangle') {
    const unique = [...new Set(indices)];
    if (unique.length === 0 || unique.some((index) => index < 0 || index > 3))
      return null;
    // All four corners translate the whole rectangle; a single corner resizes
    // around the opposite one exactly like applyGrip(); two or three are unsupported.
    if (unique.length === 4) return { ...entity, origin: move(entity.origin) };
    if (unique.length > 1) return null;
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
    return applyGrip(entity, unique[0]!, add(corners[unique[0]!]!, delta));
  }
  return null;
}

/** Reference point used when duplicating an entity with Ctrl+click (start/center/origin/first vertex). */
export function entityReferencePoint(entity: GeometryEntityData): Vector2 {
  if (entity.type === 'line') return point(entity.start);
  if (
    entity.type === 'circle' ||
    entity.type === 'arc' ||
    entity.type === 'ellipse'
  )
    return point(entity.center);
  if (entity.type === 'rectangle') return point(entity.origin);
  return entity.vertices.length > 0
    ? point(entity.vertices[0]!)
    : { x: 0, y: 0 };
}

/** Control-point grips exposed while an entity is selected (index 0 is the center for circles/arcs). */
export function entityGrips(entity: GeometryEntityData): Vector2[] {
  if (entity.type === 'line') return [point(entity.start), point(entity.end)];
  if (entity.type === 'polyline') return entity.vertices.map(point);
  if (entity.type === 'rectangle')
    return rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      entity.rotation,
    );
  if (entity.type === 'circle') {
    return [
      point(entity.center),
      ...[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((radians) =>
        pointOnCircle(entity.center, entity.radius, radians),
      ),
    ];
  }
  if (entity.type === 'ellipse') {
    const rot = entity.rotation ?? 0;
    const cos = Math.cos(rot),
      sin = Math.sin(rot);
    const gripPoints = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((t) => {
      const lx = entity.radiusX * Math.cos(t);
      const ly = entity.radiusY * Math.sin(t);
      return {
        x: entity.center.x + lx * cos - ly * sin,
        y: entity.center.y + lx * sin + ly * cos,
      };
    });
    return [point(entity.center), ...gripPoints];
  }
  return [
    point(entity.center),
    pointOnCircle(entity.center, entity.radius, entity.startAngle),
    pointOnCircle(entity.center, entity.radius, entity.endAngle),
  ];
}

/** Returns the entity with control point `index` moved to `target`, or null when the edit is degenerate. */
export function applyGrip(
  entity: GeometryEntityData,
  index: number,
  target: Vector2,
): GeometryEntityData | null {
  if (entity.type === 'line') {
    if (index === 0) return { ...entity, start: { ...target } };
    if (index === 1) return { ...entity, end: { ...target } };
    return null;
  }
  if (entity.type === 'polyline') {
    if (index < 0 || index >= entity.vertices.length) return null;
    return {
      ...entity,
      vertices: entity.vertices.map((vertex, i) =>
        i === index ? { ...target } : vertex,
      ),
    };
  }
  if (entity.type === 'rectangle') {
    if (index < 0 || index > 3) return null;
    const rotation = entity.rotation ?? 0;
    const corners = rectangleCorners(
      entity.origin,
      entity.width,
      entity.height,
      rotation,
    );
    const opposite = corners[(index + 2) % 4]!;
    const localDelta = rotate(subtract(target, opposite), -rotation);
    const width = Math.abs(localDelta.x),
      height = Math.abs(localDelta.y);
    if (width < 1e-10 || height < 1e-10) return null;
    const oppositeLocal = {
      x: localDelta.x >= 0 ? 0 : width,
      y: localDelta.y >= 0 ? 0 : height,
    };
    return {
      ...entity,
      origin: subtract(opposite, rotate(oppositeLocal, rotation)),
      width,
      height,
      rotation,
    };
  }
  if (entity.type === 'circle') {
    if (index === 0) return { ...entity, center: { ...target } };
    const radius = distance(point(entity.center), target);
    return radius < 1e-10 ? null : { ...entity, radius };
  }
  if (entity.type === 'ellipse') {
    if (index === 0) return { ...entity, center: { ...target } };
    if (index < 1 || index > 4) return null;
    // Dragging a quadrant grip adjusts the corresponding semi-axis.
    // Transform target into the ellipse's local frame.
    const rot = entity.rotation ?? 0;
    const cos = Math.cos(-rot),
      sin = Math.sin(-rot);
    const dx = target.x - entity.center.x;
    const dy = target.y - entity.center.y;
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    if (index === 1 || index === 3) {
      const radiusX = Math.abs(lx);
      if (radiusX < 1e-10) return null;
      return { ...entity, radiusX };
    }
    const radiusY = Math.abs(ly);
    if (radiusY < 1e-10) return null;
    return { ...entity, radiusY };
  }
  if (index === 0) return { ...entity, center: { ...target } };
  if (index !== 1 && index !== 2) return null;
  const center = point(entity.center);
  if (distance(target, center) < 1e-10) return null;
  const radians = angle(subtract(target, center));
  const otherAngle = index === 1 ? entity.endAngle : entity.startAngle;
  const difference = Math.atan2(
    Math.sin(radians - otherAngle),
    Math.cos(radians - otherAngle),
  );
  if (Math.abs(difference) < 1e-9) return null;
  return index === 1
    ? { ...entity, startAngle: radians }
    : { ...entity, endAngle: radians };
}

export function translateEntity(
  entity: GeometryEntityData,
  delta: Point2D,
  id = entity.id,
  groupId = entity.groupId,
): GeometryEntityData {
  const move = (value: Point2D): Point2D => ({
    x: value.x + delta.x,
    y: value.y + delta.y,
  });
  if (entity.type === 'line')
    return {
      ...entity,
      id,
      groupId,
      start: move(entity.start),
      end: move(entity.end),
    };
  if (
    entity.type === 'circle' ||
    entity.type === 'arc' ||
    entity.type === 'ellipse'
  )
    return { ...entity, id, groupId, center: move(entity.center) };
  if (entity.type === 'rectangle')
    return { ...entity, id, groupId, origin: move(entity.origin) };
  return {
    ...entity,
    id,
    groupId,
    vertices: entity.vertices.map(move),
    ...(entity.wallSources
      ? { wallSources: transformWallSources(entity.wallSources, move) }
      : {}),
  };
}

export function cloneEntities(
  entities: readonly GeometryEntityData[],
  delta: Point2D,
  createId: () => string,
  resolveLayerId: (layerId: string) => string = (layerId) => layerId,
): GeometryEntityData[] {
  const groups = new Map<string, string>();
  return entities.map((entity) => {
    let groupId = entity.groupId;
    if (groupId) {
      const existing = groups.get(groupId);
      if (existing) groupId = existing;
      else {
        groupId = createId();
        groups.set(entity.groupId!, groupId);
      }
    }
    // Clones start their own logical wall: fresh provenance from the cloned
    // geometry instead of the original's shared sources.
    const clone = translateEntity(entity, delta, createId(), groupId);
    // A clone is independent user geometry, not the corner treatment's own
    // connector: strip the marker so re-treating a corner never matches (and
    // deletes) a pasted or duplicated copy.
    if (clone.type === 'line' || clone.type === 'arc')
      delete clone.cornerConnector;
    return refreshWallProvenance({
      ...clone,
      layerId: resolveLayerId(entity.layerId),
    });
  });
}

/** Rotates the entity counterclockwise around `center` by `radians` (world coordinates, Y-up). */
export function rotateEntity(
  entity: GeometryEntityData,
  center: Vector2,
  radians: number,
): GeometryEntityData {
  const turn = (p: Point2D): Vector2 =>
    add(center, rotate(subtract(point(p), center), radians));
  if (entity.type === 'line')
    return { ...entity, start: turn(entity.start), end: turn(entity.end) };
  if (entity.type === 'circle')
    return { ...entity, center: turn(entity.center) };
  if (entity.type === 'ellipse') {
    return {
      ...entity,
      center: turn(entity.center),
      rotation: (entity.rotation ?? 0) + radians,
    };
  }
  if (entity.type === 'arc') {
    return {
      ...entity,
      center: turn(entity.center),
      startAngle: entity.startAngle + radians,
      endAngle: entity.endAngle + radians,
    };
  }
  if (entity.type === 'rectangle') {
    return {
      ...entity,
      origin: turn(entity.origin),
      rotation: (entity.rotation ?? 0) + radians,
    };
  }
  return {
    ...entity,
    vertices: entity.vertices.map(turn),
    ...(entity.wallSources
      ? {
          wallSources: transformWallSources(
            entity.wallSources,
            (p) => turn(p),
            (v) => rotate(v, radians),
          ),
        }
      : {}),
  };
}

/** Mirrors the entity across the line through `axisStart`/`axisEnd`. */
export function mirrorEntity(
  entity: GeometryEntityData,
  axisStart: Vector2,
  axisEnd: Vector2,
): GeometryEntityData {
  const phi = angle(subtract(axisEnd, axisStart));
  const mirror = (p: Point2D): Vector2 => {
    const projected = projectPointToLine(point(p), axisStart, axisEnd);
    return { x: 2 * projected.x - p.x, y: 2 * projected.y - p.y };
  };
  if (entity.type === 'line')
    return { ...entity, start: mirror(entity.start), end: mirror(entity.end) };
  if (entity.type === 'circle')
    return { ...entity, center: mirror(entity.center) };
  if (entity.type === 'ellipse') {
    return {
      ...entity,
      center: mirror(entity.center),
      rotation: 2 * phi - (entity.rotation ?? 0),
    };
  }
  if (entity.type === 'arc') {
    return {
      ...entity,
      center: mirror(entity.center),
      startAngle: 2 * phi - entity.startAngle,
      endAngle: 2 * phi - entity.endAngle,
      counterClockwise: !(entity.counterClockwise ?? true),
    };
  }
  if (entity.type === 'rectangle') {
    const rotPrime = 2 * phi - (entity.rotation ?? 0);
    const mirroredOrigin = mirror(entity.origin);
    const offset = rotate({ x: 0, y: -entity.height }, rotPrime);
    return {
      ...entity,
      origin: {
        x: mirroredOrigin.x + offset.x,
        y: mirroredOrigin.y + offset.y,
      },
      rotation: rotPrime,
    };
  }
  const mirrorVector = (v: Point2D): Vector2 =>
    subtract(mirror(add(axisStart, v)), mirror(axisStart));
  return {
    ...entity,
    vertices: entity.vertices.map(mirror),
    ...(entity.wallSources
      ? {
          wallSources: transformWallSources(
            entity.wallSources,
            (p) => mirror(p),
            mirrorVector,
          ),
        }
      : {}),
  };
}

/**
 * Scale factor from two reference points (Graphite 10-7 Expand/Shrink): the
 * ratio of the anchor-to-end distance to the anchor-to-start distance, so the
 * beginning reference point meets the ending reference point. Returns null
 * when the beginning reference coincides with the anchor.
 */
export function referenceScaleFactor(
  anchor: Point2D,
  start: Point2D,
  end: Point2D,
): number | null {
  const startDistance = Math.hypot(start.x - anchor.x, start.y - anchor.y);
  if (startDistance <= 1e-10) return null;
  return Math.hypot(end.x - anchor.x, end.y - anchor.y) / startDistance;
}

/**
 * Stretch axis and factor from two reference points (Graphite 10-7 Stretch):
 * the axis angle runs from the anchor through the beginning reference, and
 * the factor projects the ending reference onto that axis relative to the
 * beginning reference, so the beginning reference meets the ending
 * reference's axis projection. Returns null when the beginning reference
 * coincides with the anchor.
 */
export function referenceStretchAxis(
  anchor: Point2D,
  start: Point2D,
  end: Point2D,
): { angle: number; factor: number } | null {
  const dx = start.x - anchor.x;
  const dy = start.y - anchor.y;
  const startDistance = Math.hypot(dx, dy);
  if (startDistance <= 1e-10) return null;
  const ux = dx / startDistance;
  const uy = dy / startDistance;
  const along = (end.x - anchor.x) * ux + (end.y - anchor.y) * uy;
  return { angle: Math.atan2(dy, dx), factor: along / startDistance };
}

/** Scales the entity relative to `anchor` by `factor`; returns null for non-positive or non-finite factors. */
export function scaleEntity(
  entity: GeometryEntityData,
  anchor: Vector2,
  factor: number,
): GeometryEntityData | null {
  if (factor <= 0 || !Number.isFinite(factor)) return null;
  const resize = (p: Point2D): Vector2 =>
    add(anchor, scale(subtract(point(p), anchor), factor));
  if (entity.type === 'line')
    return { ...entity, start: resize(entity.start), end: resize(entity.end) };
  if (entity.type === 'circle')
    return {
      ...entity,
      center: resize(entity.center),
      radius: entity.radius * factor,
    };
  if (entity.type === 'ellipse')
    return {
      ...entity,
      center: resize(entity.center),
      radiusX: entity.radiusX * factor,
      radiusY: entity.radiusY * factor,
    };
  if (entity.type === 'arc')
    return {
      ...entity,
      center: resize(entity.center),
      radius: entity.radius * factor,
    };
  if (entity.type === 'rectangle') {
    return {
      ...entity,
      origin: resize(entity.origin),
      width: entity.width * factor,
      height: entity.height * factor,
    };
  }
  // Scaling the vertices without the wall thickness leaves the canonical
  // wall shape; provenance is dropped and the wall stays a cutter only.
  return {
    ...entity,
    vertices: entity.vertices.map(resize),
    wallSources: undefined,
  };
}

/** Only plain lines and polylines can stretch: a non-uniform scale turns arcs
 *  into elliptical arcs, circles into ellipses (breaking hatch boundaries and
 *  radial anchors) and rectangles into parallelograms, none of which the
 *  native entity types represent; smart-wall geometry would distort. */
export function canStretchEntity(entity: GeometryEntityData): boolean {
  return (
    entity.type === 'line' ||
    (entity.type === 'polyline' &&
      entity.wallThickness === undefined &&
      entity.wallSources === undefined)
  );
}

/** Stretches the entity along the axis at `axisAngle` through `anchor` by
 *  `factor`; the perpendicular component stays unchanged. Returns null for
 *  non-positive/non-finite factors and unsupported entity types. */
export function stretchEntity(
  entity: GeometryEntityData,
  anchor: Vector2,
  axisAngle: number,
  factor: number,
): GeometryEntityData | null {
  if (factor <= 0 || !Number.isFinite(factor) || !canStretchEntity(entity))
    return null;
  const cos = Math.cos(axisAngle);
  const sin = Math.sin(axisAngle);
  const stretch = (p: Point2D): Vector2 => {
    const dx = p.x - anchor.x;
    const dy = p.y - anchor.y;
    const along = dx * cos + dy * sin;
    return {
      x: anchor.x + dx - along * cos + along * factor * cos,
      y: anchor.y + dy - along * sin + along * factor * sin,
    };
  };
  if (entity.type === 'line')
    return {
      ...entity,
      start: stretch(entity.start),
      end: stretch(entity.end),
    };
  if (entity.type === 'polyline')
    return { ...entity, vertices: entity.vertices.map(stretch) };
  return null;
}

export function marqueeMatches(
  bounds: Bounds,
  area: Bounds,
  crossing: boolean,
): boolean {
  if (crossing)
    return (
      bounds.minX <= area.maxX &&
      bounds.maxX >= area.minX &&
      bounds.minY <= area.maxY &&
      bounds.maxY >= area.minY
    );
  return (
    bounds.minX >= area.minX &&
    bounds.maxX <= area.maxX &&
    bounds.minY >= area.minY &&
    bounds.maxY <= area.maxY
  );
}
