import type { SnapFilter } from '../assistant/SnapTypes';

export type UnitSystem = 'mm' | 'cm' | 'm' | 'inch';
export type LineStyle = 'solid' | 'dashed' | 'center' | 'hidden';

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
  /** Arrow-key step in drawing units; missing in older files, then 1. */
  nudgeDistance?: number;
  percentPoint: number;
  snapFilter: SnapFilter;
  baseAngles: string;
  additionalAngles: string;
  defaultLayerStyle: LayerStyleData;
}

export interface BaseEntityData {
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

export interface LineEntityData extends BaseEntityData {
  type: 'line';
  start: Point2D;
  end: Point2D;
}

export interface CircleEntityData extends BaseEntityData {
  type: 'circle';
  center: Point2D;
  radius: number;
}

export interface ArcEntityData extends BaseEntityData {
  type: 'arc';
  center: Point2D;
  radius: number;
  startAngle: number; // radians
  endAngle: number; // radians
  counterClockwise?: boolean;
}

export interface RectangleEntityData extends BaseEntityData {
  type: 'rectangle';
  origin: Point2D; // bottom-left corner
  width: number;
  height: number;
  rotation?: number; // radians
}

export interface PolylineEntityData extends BaseEntityData {
  type: 'polyline';
  vertices: Point2D[];
  closed: boolean;
  /** Smart Wall marker: wall thickness in document units. Only set on walls
   *  created with the smartWall tool; plain polylines leave it undefined. */
  wallThickness?: number;
}

export interface EllipseEntityData extends BaseEntityData {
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

export interface DimensionAnchorRef {
  entityId: string;
  anchorType:
    | 'endpoint_start'
    | 'endpoint_end'
    | 'midpoint'
    | 'center'
    | 'quadrant'
    | 'corner'
    | 'vertex';
  cornerIndex?: number; // 0..3 for rectangle corners
  vertexIndex?: number; // polyline vertex index
  segmentIndex?: number; // segment whose midpoint is referenced
  quadrantIndex?: number; // 0..3 = 0°, 90°, 180°, 270° on a circle or arc
  fallbackPoint: Point2D; // used if referenced entity is deleted
}

export interface LinearDimensionData extends BaseEntityData {
  type: 'dimension_linear';
  orientation: 'horizontal' | 'vertical';
  anchor1: DimensionAnchorRef;
  anchor2: DimensionAnchorRef;
  offsetDistance: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

export interface AlignedDimensionData extends BaseEntityData {
  type: 'dimension_aligned';
  anchor1: DimensionAnchorRef;
  anchor2: DimensionAnchorRef;
  offsetDistance: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

export interface RadialDimensionData extends BaseEntityData {
  type: 'dimension_radial';
  mode: 'radius' | 'diameter';
  targetEntityId: string;
  leaderAngle: number; // radians
  leaderLength: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

export interface AngularDimensionData extends BaseEntityData {
  type: 'dimension_angular';
  line1EntityId: string;
  line2EntityId: string;
  arcRadius: number;
  textOverride?: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

export type DimensionEntityData =
  | LinearDimensionData
  | AlignedDimensionData
  | RadialDimensionData
  | AngularDimensionData;

export interface HatchEntityData extends BaseEntityData {
  type: 'hatch';
  kind: 'pattern' | 'solid';
  pattern: string; // pattern id, e.g. from HATCH_PATTERNS
  spacing: number; // document units
  angle: number; // radians
  boundaries: string[]; // ids of closed boundary entities (polyline/rectangle/circle)
}

export interface SnapCadDocument {
  format: 'snapcad';
  version: 1;
  units: UnitSystem;
  precision: number;
  drawingSettings?: DrawingSettings;
  activeLayerId: string;
  layers: LayerData[];
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
  hatches?: HatchEntityData[];
}
