import type { SnapFilter } from '../assistant/SnapTypes';

export type UnitSystem = 'mm' | 'cm' | 'm' | 'inch';
/** Runtime list of valid unit systems for input validation. */
export const UNIT_SYSTEMS: readonly string[] = ['mm', 'cm', 'm', 'inch'];

export const LINE_STYLES = ['solid', 'dashed', 'center', 'hidden'] as const;
export type LineStyle = (typeof LINE_STYLES)[number];

export interface Point2D {
  x: number;
  y: number;
}

export interface LayerStyleData {
  color: string;
  lineWidth: number;
  lineStyle: LineStyle;
}

export interface LayerData extends LayerStyleData {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
}

export interface DrawingSettings {
  gridSpacing: number;
  /** Explicit grid color; missing means the active theme's grid color. */
  gridColor?: string;
  /** Visual intervals per major grid spacing; missing in older files, then 1. */
  gridSubdivisions?: number;
  /** Arrow-key step in drawing units; missing in older files, then 1. */
  nudgeDistance?: number;
  /** Assistant capture radius in screen pixels; missing in older files, then 12. */
  hitRadiusPx?: number;
  /** Dimension texts show a leading zero for values below 1; missing in older files, then true. */
  dimensionLeadingZeros?: boolean;
  /** Dimension texts pad trailing zeros up to the precision; missing in older files, then true. */
  dimensionTrailingZeros?: boolean;
  /** Dimension texts show fractions rounded to 1/denominator instead of decimals; missing means decimal display. */
  dimensionFractionDenominator?: number;
  percentPoint: number;
  snapFilter: SnapFilter;
  baseAngles: string;
  additionalAngles: string;
  defaultLayerStyle: LayerStyleData;
}

interface BaseEntityData {
  id: string;
  layerId: string;
  groupId?: string;
  color?: string; // undefined = BY_LAYER
  lineWidth?: number; // undefined = BY_LAYER
  lineStyle?: LineStyle; // undefined = BY_LAYER
  /** Provenance: e.g. "agent" for agent-created entities. */
  provenance?: string;
  /** Batch identifier for agent-created entities. */
  batchId?: string;
}

/** Per-entity edit lock for plain geometry, dimensions and hatches;
 *  smart walls reject this flag. */
export interface LockableEntityBaseData extends BaseEntityData {
  locked?: boolean;
}

export type GeometryEntityBaseData = LockableEntityBaseData;

/**
 * Basic arrowheads (Graphite Ch. 11, "Arrowheads"): a filled triangle at the
 * start and/or end of a line or circular arc. Dimensions keep their own
 * terminators and never carry these fields.
 */
interface ArrowheadData {
  /** Filled triangle at the start point (line) or start-angle end (arc). */
  arrowStart?: boolean;
  /** Filled triangle at the end point (line) or end-angle end (arc). */
  arrowEnd?: boolean;
  /** Base width of the arrowhead triangle in document units. */
  arrowWidth?: number;
}

export interface LineEntityData extends GeometryEntityBaseData, ArrowheadData {
  type: 'line';
  start: Point2D;
  end: Point2D;
  /** Corner treatment marker: set on chamfer lines created by the corner
   *  tools, so re-treating a corner replaces only its own previous
   *  connector (cornerConnector in tools/cornerConnector.ts). */
  cornerConnector?: boolean;
  /** Infinite construction line: rendered across the whole viewport along
   *  the supporting line through start/end (Graphite infinite construction
   *  lines). Hit-testing uses the supporting line, not the stored segment. */
  infiniteConstruction?: boolean;
}

export interface CircleEntityData extends GeometryEntityBaseData {
  type: 'circle';
  center: Point2D;
  radius: number;
}

export interface ArcEntityData extends GeometryEntityBaseData, ArrowheadData {
  type: 'arc';
  center: Point2D;
  radius: number;
  startAngle: number; // radians
  endAngle: number; // radians
  counterClockwise?: boolean;
  /** Corner treatment marker: set on fillet arcs created by the corner
   *  tools, so re-treating a corner replaces only its own previous
   *  connector (cornerConnector in tools/cornerConnector.ts). */
  cornerConnector?: boolean;
}

export interface RectangleEntityData extends GeometryEntityBaseData {
  type: 'rectangle';
  origin: Point2D; // bottom-left corner
  width: number;
  height: number;
  rotation?: number; // radians
}

/**
 * Canonical source wall of a smart wall fragment. Fragments created by
 * trimming or splitting share the source `id` of the wall they were drawn
 * as; a merged wall carries one entry per absorbed source wall. The visible
 * vertices of a fragment are the resolution outcome of its sources against
 * the neighboring walls, so the full source geometry survives later edits.
 */
export interface WallSource {
  /** Logical identity: id of the entity the wall was originally drawn as. */
  id: string;
  /** Centerline start of the source wall. */
  axisStart: Point2D;
  /** Centerline end of the source wall. */
  axisEnd: Point2D;
  /** Side-to-side offset vector; its length equals the wall thickness. */
  offset: Point2D;
}

export interface PolylineEntityData extends GeometryEntityBaseData {
  type: 'polyline';
  vertices: Point2D[];
  closed: boolean;
  /** Smart Wall marker: wall thickness in document units. Only set on walls
   *  created with the smartWall tool; plain polylines leave it undefined. */
  wallThickness?: number;
  /** Canonical source walls this fragment derives from (smart walls only).
   *  Missing in older files; initialized from the current canonical
   *  geometry on the next resolution. */
  wallSources?: WallSource[];
}

export interface EllipseEntityData extends GeometryEntityBaseData {
  type: 'ellipse';
  center: Point2D;
  /** Semi-major axis length. */
  radiusX: number;
  /** Semi-minor axis length. */
  radiusY: number;
  /** Rotation of the major axis in radians. */
  rotation?: number;
}

export type GeometryEntityData =
  | LineEntityData
  | CircleEntityData
  | ArcEntityData
  | RectangleEntityData
  | PolylineEntityData
  | EllipseEntityData;

/** Runtime list of the geometry entity types, mirroring the
 * GeometryEntityData union. The MCP schema sync test compares the
 * list_entities type enum against this list. */
export const ENTITY_TYPES = [
  'line',
  'circle',
  'arc',
  'rectangle',
  'polyline',
  'ellipse',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

// Compile-time guard: the runtime list and the union must not drift apart.
type EntityTypesInSync = [
  Exclude<GeometryEntityData['type'], EntityType>,
  Exclude<EntityType, GeometryEntityData['type']>,
] extends [never, never]
  ? true
  : never;
const entityTypesInSync: EntityTypesInSync = true;

export const ANCHOR_TYPES = [
  'endpoint_start',
  'endpoint_end',
  'midpoint',
  'center',
  'quadrant',
  'corner',
  'vertex',
  'line_parameter',
] as const;
export type AnchorType = (typeof ANCHOR_TYPES)[number];

export interface DimensionAnchorRef {
  entityId: string;
  anchorType: AnchorType;
  cornerIndex?: number; // 0..3 for rectangle corners
  vertexIndex?: number; // polyline vertex index
  segmentIndex?: number; // segment whose midpoint is referenced
  quadrantIndex?: number; // 0..3 = 0°, 90°, 180°, 270° on a circle or arc
  /** Normalized position on a line, 0 = start and 1 = end. */
  lineParameter?: number;
  fallbackPoint: Point2D; // used if referenced entity is deleted
}

export interface LinearDimensionData extends LockableEntityBaseData {
  type: 'dimension_linear';
  orientation: 'horizontal' | 'vertical';
  anchor1: DimensionAnchorRef;
  anchor2: DimensionAnchorRef;
  offsetDistance: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

export interface AlignedDimensionData extends LockableEntityBaseData {
  type: 'dimension_aligned';
  anchor1: DimensionAnchorRef;
  anchor2: DimensionAnchorRef;
  offsetDistance: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

/** Absolute perpendicular distance from a target to an independent line.
 *  anchor1 is the associative base point on the baseline; anchor2 is the
 *  target. offsetDistance is the signed stacking offset fixed at creation. */
export interface PerpendicularBaselineDimensionData extends LockableEntityBaseData {
  type: 'dimension_perpendicularBaseline';
  baselineEntityId: string;
  anchor1: DimensionAnchorRef;
  anchor2: DimensionAnchorRef;
  offsetDistance: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

/** Absolute difference of the signed perpendicular coordinates of two
 *  consecutive chain points against an independent baseline line.
 *  anchor1 is the previous chain point (the first one is an associative
 *  line_parameter anchor on the baseline), anchor2 the new target.
 *  offsetDistance is the signed offset along the baseline, fixed once from
 *  the first segment and reused by every later segment. */
export interface PerpendicularChainDimensionData extends LockableEntityBaseData {
  type: 'dimension_perpendicularChain';
  baselineEntityId: string;
  anchor1: DimensionAnchorRef;
  anchor2: DimensionAnchorRef;
  /** Zero for the baseline-anchored first segment; later segments are > 0. */
  chainSegmentIndex: number;
  offsetDistance: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

interface RadialDimensionData extends LockableEntityBaseData {
  type: 'dimension_radial';
  mode: 'radius' | 'diameter';
  targetEntityId: string;
  leaderAngle: number; // radians
  leaderLength: number;
  /** Graphite Arrow In variant: leader and text stay inside the geometry.
   *  Missing means the Arrow Out placement (leader reaches outside). */
  arrowInside?: boolean;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

interface AngularDimensionData extends LockableEntityBaseData {
  type: 'dimension_angular';
  line1EntityId: string;
  line2EntityId: string;
  arcRadius: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

interface ArcLengthDimensionData extends LockableEntityBaseData {
  type: 'dimension_arcLength';
  targetEntityId: string;
  /** Radial distance of the dimension arc outside the measured arc. */
  arcOffset: number;
  /**
   * Optional three-point sub-arc picks as absolute world angles (radians)
   * around the target arc center. All three together select the measured
   * sub-arc; without them the full arc is measured.
   */
  startAngle?: number;
  midAngle?: number;
  endAngle?: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

/** Center lines through a circle or arc center (Graphite 12-19). Each arm
 *  extends `overlap` beyond the target outline; the geometry is recomputed
 *  from the current target on every resolution, so center/radius edits follow. */
interface CenterLineDimensionData extends LockableEntityBaseData {
  type: 'dimension_centerLine';
  targetEntityId: string;
  /** How far each arm reaches past the circle/arc outline, document units. */
  overlap: number;
  /** ISO-style thread symbol (270° arc at 75% of the radius, gap lower
   *  right) on circle targets; Graphite 12-19 Ctrl/Option+click. The guide
   *  does not specify the geometry, so the ratio is product-fixed. */
  threadSymbol?: boolean;
}

/** Balloon label attached to geometry (Graphite 12-20). anchor is the
 *  associative arrow-tip point on the geometry; balloonPoint is the free
 *  frame center; text is the label inside the frame; width is the frame
 *  diameter in document units. */
interface BalloonDimensionData extends LockableEntityBaseData {
  type: 'dimension_balloon';
  anchor: DimensionAnchorRef;
  balloonPoint: Point2D;
  text: string;
  width: number;
}

export type DimensionEntityData =
  | LinearDimensionData
  | AlignedDimensionData
  | PerpendicularBaselineDimensionData
  | PerpendicularChainDimensionData
  | RadialDimensionData
  | AngularDimensionData
  | ArcLengthDimensionData
  | CenterLineDimensionData
  | BalloonDimensionData;

export interface HatchEntityData extends LockableEntityBaseData {
  type: 'hatch';
  kind: 'pattern' | 'solid';
  pattern: string; // pattern id, e.g. from HATCH_PATTERNS
  spacing: number; // document units
  angle: number; // radians
  boundaries: string[]; // ids of closed boundary entities (polyline/rectangle/circle)
}

/** Single-line annotation for room names, garden labels and DIY notes. */
export interface TextEntityData extends LockableEntityBaseData {
  type: 'text';
  /** Left end of the text baseline in world coordinates. */
  position: Point2D;
  text: string;
  /** Font size in document units. */
  height: number;
  /** Rotation in radians; missing means zero. */
  rotation?: number;
}

export interface ScattoCadDocument {
  format: 'scattocad';
  version: 1;
  units: UnitSystem;
  precision: number;
  drawingSettings?: DrawingSettings;
  activeLayerId: string;
  layers: LayerData[];
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
  hatches?: HatchEntityData[];
  texts?: TextEntityData[];
}
