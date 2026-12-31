import {
  evaluateAngleExpression,
  evaluateExpression,
} from '../math/expression';
import { anglesCoincide } from '../storage/serialization';
import type {
  ArcEntityData,
  CircleEntityData,
  EllipseEntityData,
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
  startAngle: string;
  endAngle: string;
  radiusX: string;
  radiusY: string;
  rotation: string;
}

export const EMPTY_GEOMETRY_DRAFTS: GeometryEditDrafts = {
  startX: '',
  startY: '',
  endX: '',
  endY: '',
  centerX: '',
  centerY: '',
  radius: '',
  startAngle: '',
  endAngle: '',
  radiusX: '',
  radiusY: '',
  rotation: '',
};

/** Entity types that get geometry fields in Edit Objects. */
export type GeometryEditKind =
  'line' | 'polyline' | 'circle' | 'arc' | 'ellipse';

/** Converts radians to a display degree value. */
const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

const format = (value: number): string => String(parseFloat(value.toFixed(6)));

const drafts = (partial: Partial<GeometryEditDrafts>): GeometryEditDrafts => ({
  ...EMPTY_GEOMETRY_DRAFTS,
  ...partial,
});

/**
 * Prefilled geometry drafts for the Edit Objects dialog, or null when the
 * entity gets no geometry fields: rectangles (the guide states width/height
 * are not editable in Edit Objects) and smart walls (edits need wall
 * re-resolution) are excluded. Arc angles and the ellipse rotation are
 * displayed in degrees; the guide lists absolute start/end point coordinates
 * per object type, and ScattoCAD edits the angles that define them, consistent
 * with the arc HUD (product-fixed interpretation).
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
      return drafts({
        centerX: format(entity.center.x),
        centerY: format(entity.center.y),
        radius: format(entity.radius),
      });
    case 'arc':
      return drafts({
        centerX: format(entity.center.x),
        centerY: format(entity.center.y),
        radius: format(entity.radius),
        startAngle: format(toDegrees(entity.startAngle)),
        endAngle: format(toDegrees(entity.endAngle)),
      });
    case 'ellipse':
      return drafts({
        centerX: format(entity.center.x),
        centerY: format(entity.center.y),
        radiusX: format(entity.radiusX),
        radiusY: format(entity.radiusY),
        rotation: format(toDegrees(entity.rotation ?? 0)),
      });
    default:
      return null;
  }
}

export type GeometryEditResult =
  { ok: true; entity: GeometryEntityData } | { ok: false };

/**
 * Applies edited geometry drafts to an entity. Drafts accept the same
 * formulas and unit suffixes as the HUD (Graphite 10-24 Tech Note); angle
 * drafts take degree values and formulas without length suffixes. Empty,
 * unparseable or non-finite values, non-positive radii and coincident arc
 * angles reject the whole edit; a zero-length line stays valid (it is a
 * point object).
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
  /** Degree values and formulas; length unit suffixes are not allowed. */
  const parseAngle = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const value = evaluateAngleExpression(trimmed);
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
    case 'circle': {
      const center = point(parse(values.centerX), parse(values.centerY));
      const radius = parse(values.radius);
      if (!center || radius === null || radius <= 0) return { ok: false };
      const updated: CircleEntityData = { ...entity, center, radius };
      return { ok: true, entity: updated };
    }
    case 'arc': {
      const center = point(parse(values.centerX), parse(values.centerY));
      const radius = parse(values.radius);
      const startDegrees = parseAngle(values.startAngle);
      const endDegrees = parseAngle(values.endAngle);
      if (
        !center ||
        radius === null ||
        radius <= 0 ||
        startDegrees === null ||
        endDegrees === null
      )
        return { ok: false };
      const startAngle = (startDegrees * Math.PI) / 180;
      const endAngle = (endDegrees * Math.PI) / 180;
      if (anglesCoincide(startAngle, endAngle)) return { ok: false };
      const updated: ArcEntityData = {
        ...entity,
        center,
        radius,
        startAngle,
        endAngle,
      };
      return { ok: true, entity: updated };
    }
    case 'ellipse': {
      const center = point(parse(values.centerX), parse(values.centerY));
      const radiusX = parse(values.radiusX);
      const radiusY = parse(values.radiusY);
      const rotationDegrees = parseAngle(values.rotation);
      if (
        !center ||
        radiusX === null ||
        radiusX <= 0 ||
        radiusY === null ||
        radiusY <= 0 ||
        rotationDegrees === null
      )
        return { ok: false };
      const updated: EllipseEntityData = {
        ...entity,
        center,
        radiusX,
        radiusY,
        rotation: (rotationDegrees * Math.PI) / 180,
      };
      return { ok: true, entity: updated };
    }
    default:
      return { ok: false };
  }
}

/**
 * Absolute comparison tolerance for the no-op check: geometry drafts round
 * to 6 decimal places, so re-parsing an unchanged draft may differ from the
 * stored value by up to half a draft unit. Comparing within one draft unit
 * keeps an unchanged apply a no-op while real edits (at draft resolution)
 * still differ. Angles are drafted in degrees, so they compare in degrees.
 */
const GEOMETRY_EPSILON = 1e-6;

const sameNumber = (a: number, b: number): boolean =>
  Math.abs(a - b) <= GEOMETRY_EPSILON;

const samePoint = (a: Point2D, b: Point2D): boolean =>
  sameNumber(a.x, b.x) && sameNumber(a.y, b.y);

const sameAngle = (a: number, b: number): boolean =>
  sameNumber(toDegrees(a), toDegrees(b));

/** Field keys of the geometry drafts, for common-value merging. */
const DRAFT_KEYS = Object.keys(
  EMPTY_GEOMETRY_DRAFTS,
) as (keyof GeometryEditDrafts)[];

/**
 * Common geometry drafts for a multi-selection (Graphite 10-25: „only the
 * common information is displayed. Entries are blank when the information
 * isn't common"). All entities must share one supported type; per field the
 * shared formatted value is shown, otherwise the field stays blank. Returns
 * null for empty, mixed-type or unsupported selections (rectangles, smart
 * walls). A single entity yields its own drafts.
 */
export function commonGeometryDraftsFor(
  entities: readonly GeometryEntityData[],
): { kind: GeometryEditKind; drafts: GeometryEditDrafts } | null {
  const first = entities[0];
  if (!first) return null;
  const firstDrafts = geometryDraftsFor(first);
  if (!firstDrafts) return null;
  const kind = first.type as GeometryEditKind;
  const all: GeometryEditDrafts[] = [firstDrafts];
  for (const entity of entities.slice(1)) {
    if (entity.type !== kind) return null;
    const drafts = geometryDraftsFor(entity);
    if (!drafts) return null;
    all.push(drafts);
  }
  const merged = { ...EMPTY_GEOMETRY_DRAFTS };
  for (const key of DRAFT_KEYS) {
    const value = all[0]![key];
    merged[key] = all.every((drafts) => drafts[key] === value) ? value : '';
  }
  return { kind, drafts: merged };
}

/**
 * Lenient variant of applyGeometryDrafts for multi-selections: blank draft
 * fields keep the entity's current value (blank means „not common“, not
 * „clear“), filled fields apply. Single-entity edits keep the strict
 * applyGeometryDrafts semantics (empty rejects).
 */
export function applyCommonGeometryDrafts(
  entity: GeometryEntityData,
  values: GeometryEditDrafts,
  units: UnitSystem,
): GeometryEditResult {
  const current = geometryDraftsFor(entity);
  if (!current) return { ok: false };
  const merged = { ...values };
  for (const key of DRAFT_KEYS) {
    if (!merged[key].trim()) merged[key] = current[key];
  }
  return applyGeometryDrafts(entity, merged, units);
}

/**
 * Value-based geometry comparison for the Edit Objects no-op check, within
 * the draft display precision (see GEOMETRY_EPSILON).
 */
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
      return (
        samePoint(a.center, other.center) && sameNumber(a.radius, other.radius)
      );
    }
    case 'arc': {
      const other = b as ArcEntityData;
      return (
        samePoint(a.center, other.center) &&
        sameNumber(a.radius, other.radius) &&
        sameAngle(a.startAngle, other.startAngle) &&
        sameAngle(a.endAngle, other.endAngle) &&
        !!a.counterClockwise === !!other.counterClockwise
      );
    }
    case 'rectangle': {
      const other = b as Extract<GeometryEntityData, { type: 'rectangle' }>;
      return (
        samePoint(a.origin, other.origin) &&
        sameNumber(a.width, other.width) &&
        sameNumber(a.height, other.height) &&
        sameAngle(a.rotation ?? 0, other.rotation ?? 0)
      );
    }
    case 'ellipse': {
      const other = b as Extract<GeometryEntityData, { type: 'ellipse' }>;
      return (
        samePoint(a.center, other.center) &&
        sameNumber(a.radiusX, other.radiusX) &&
        sameNumber(a.radiusY, other.radiusY) &&
        sameAngle(a.rotation ?? 0, other.rotation ?? 0)
      );
    }
  }
}
