import { evaluateExpression } from '../math/expression';
import type {
  ArcEntityData,
  CircleEntityData,
  GeometryEntityData,
  LineEntityData,
  Point2D,
  PolylineEntityData,
  UnitSystem,
} from '../storage/DocumentSchema';

/** Draft strings for the Edit Objects geometry fields (Graphite 10-24). */
export interface GeometryEditDrafts {
  startX: string;
  startY: string;
  endX: string;
  endY: string;
  centerX: string;
  centerY: string;
  radius: string;
}

export const EMPTY_GEOMETRY_DRAFTS: GeometryEditDrafts = {
  startX: '',
  startY: '',
  endX: '',
  endY: '',
  centerX: '',
  centerY: '',
  radius: '',
};

/** Entity types that get geometry fields in Edit Objects. */
export type GeometryEditKind = 'line' | 'polyline' | 'circle' | 'arc';

const format = (value: number): string => String(parseFloat(value.toFixed(6)));

const drafts = (partial: Partial<GeometryEditDrafts>): GeometryEditDrafts => ({
  ...EMPTY_GEOMETRY_DRAFTS,
  ...partial,
});

/**
 * Prefilled geometry drafts for the Edit Objects dialog, or null when the
 * entity gets no geometry fields: rectangles (the guide states width/height
 * are not editable in Edit Objects), ellipses (unspecified) and smart walls
 * (edits need wall re-resolution) are excluded.
 */
export function geometryDraftsFor(
  entity: GeometryEntityData,
): GeometryEditDrafts | null {
  switch (entity.type) {
    case 'line':
      return drafts({
        startX: format(entity.start.x),
        startY: format(entity.start.y),
        endX: format(entity.end.x),
        endY: format(entity.end.y),
      });
    case 'polyline': {
      if (entity.wallThickness !== undefined || entity.vertices.length < 2)
        return null;
      const first = entity.vertices[0]!;
      const last = entity.vertices[entity.vertices.length - 1]!;
      return drafts({
        startX: format(first.x),
        startY: format(first.y),
        endX: format(last.x),
        endY: format(last.y),
      });
    }
    case 'circle':
    case 'arc':
      return drafts({
        centerX: format(entity.center.x),
        centerY: format(entity.center.y),
        radius: format(entity.radius),
      });
    default:
      return null;
  }
}

export type GeometryEditResult =
  { ok: true; entity: GeometryEntityData } | { ok: false };

/**
 * Applies edited geometry drafts to an entity. Drafts accept the same
 * formulas and unit suffixes as the HUD (Graphite 10-24 Tech Note). Empty,
 * unparseable or non-finite values and non-positive radii reject the whole
 * edit; a zero-length line stays valid (it is a point object).
 */
export function applyGeometryDrafts(
  entity: GeometryEntityData,
  values: GeometryEditDrafts,
  units: UnitSystem,
): GeometryEditResult {
  const parse = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const value = evaluateExpression(trimmed, units);
    return value === null || !Number.isFinite(value) ? null : value;
  };
  const point = (x: number | null, y: number | null): Point2D | null =>
    x === null || y === null ? null : { x, y };
  switch (entity.type) {
    case 'line': {
      const start = point(parse(values.startX), parse(values.startY));
      const end = point(parse(values.endX), parse(values.endY));
      if (!start || !end) return { ok: false };
      const updated: LineEntityData = { ...entity, start, end };
      return { ok: true, entity: updated };
    }
    case 'polyline': {
      if (entity.wallThickness !== undefined || entity.vertices.length < 2)
        return { ok: false };
      const first = point(parse(values.startX), parse(values.startY));
      const last = point(parse(values.endX), parse(values.endY));
      if (!first || !last) return { ok: false };
      const vertices = entity.vertices.map((vertex) => ({ ...vertex }));
      vertices[0] = first;
      vertices[vertices.length - 1] = last;
      const updated: PolylineEntityData = { ...entity, vertices };
      return { ok: true, entity: updated };
    }
    case 'circle':
    case 'arc': {
      const center = point(parse(values.centerX), parse(values.centerY));
      const radius = parse(values.radius);
      if (!center || radius === null || radius <= 0) return { ok: false };
      const updated: CircleEntityData | ArcEntityData = {
        ...entity,
        center,
        radius,
      };
      return { ok: true, entity: updated };
    }
    default:
      return { ok: false };
  }
}

const samePoint = (a: Point2D, b: Point2D): boolean =>
  a.x === b.x && a.y === b.y;

/** Value-based geometry comparison for the Edit Objects no-op check. */
export function sameGeometry(
  a: GeometryEntityData,
  b: GeometryEntityData,
): boolean {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case 'line': {
      const other = b as LineEntityData;
      return samePoint(a.start, other.start) && samePoint(a.end, other.end);
    }
    case 'polyline': {
      const other = b as PolylineEntityData;
      return (
        a.closed === other.closed &&
        a.vertices.length === other.vertices.length &&
        a.vertices.every((vertex, index) =>
          samePoint(vertex, other.vertices[index]!),
        )
      );
    }
    case 'circle': {
      const other = b as CircleEntityData;
      return samePoint(a.center, other.center) && a.radius === other.radius;
    }
    case 'arc': {
      const other = b as ArcEntityData;
      return (
        samePoint(a.center, other.center) &&
        a.radius === other.radius &&
        a.startAngle === other.startAngle &&
        a.endAngle === other.endAngle &&
        !!a.counterClockwise === !!other.counterClockwise
      );
    }
    case 'rectangle': {
      const other = b as Extract<GeometryEntityData, { type: 'rectangle' }>;
      return (
        samePoint(a.origin, other.origin) &&
        a.width === other.width &&
        a.height === other.height &&
        (a.rotation ?? 0) === (other.rotation ?? 0)
      );
    }
    case 'ellipse': {
      const other = b as Extract<GeometryEntityData, { type: 'ellipse' }>;
      return (
        samePoint(a.center, other.center) &&
        a.radiusX === other.radiusX &&
        a.radiusY === other.radiusY &&
        (a.rotation ?? 0) === (other.rotation ?? 0)
      );
    }
  }
}
