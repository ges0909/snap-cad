import type {
  AnchorType,
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  LineStyle,
  Point2D,
  SnapCadDocument,
  UnitSystem,
} from '../storage/DocumentSchema';

/** Machine-readable error code. */
export type CommandErrorCode =
  | 'INVALID_INPUT'
  | 'ENTITY_NOT_FOUND'
  | 'DIMENSION_NOT_FOUND'
  | 'HATCH_NOT_FOUND'
  | 'LAYER_NOT_FOUND'
  | 'LAYER_LOCKED'
  | 'ENTITY_LOCKED'
  | 'LAYER_HIDDEN'
  | 'INVALID_REFERENCE'
  | 'LIMIT_EXCEEDED'
  | 'NON_FINITE_NUMBER'
  | 'DUPLICATE_REQUEST_ID'
  | 'WALL_AMBIGUOUS_SOURCE'
  | 'WALL_NON_CANONICAL';

interface CommandError {
  code: CommandErrorCode;
  message: string;
  entityId?: string;
}

export interface CommandResult<T = undefined> {
  ok: true;
  document: SnapCadDocument;
  /** IDs of created or changed entities/dimensions/layers. */
  changedIds: string[];
  data?: T;
}

export interface CommandFailure {
  ok: false;
  error: CommandError;
  /** The original document, unchanged. */
  document: SnapCadDocument;
}

export type CommandOutcome<T = undefined> = CommandResult<T> | CommandFailure;

/** Generates a unique ID for a new entity, dimension, or layer. */
export type IdGenerator = () => string;

/** Default ID generator using crypto.randomUUID with fallback. */
export function defaultIdGenerator(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `entity-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
}

// ---------------------------------------------------------------------------
// Create command params
// ---------------------------------------------------------------------------

export interface AddLineParams {
  start: Point2D;
  end: Point2D;
  layerId?: string;
}

export interface AddPolylineParams {
  vertices: Point2D[];
  closed: boolean;
  layerId?: string;
}

export interface AddRectangleParams {
  origin: Point2D;
  width: number;
  height: number;
  rotation?: number;
  layerId?: string;
}

export interface AddCircleParams {
  center: Point2D;
  radius: number;
  layerId?: string;
}

export interface AddEllipseParams {
  center: Point2D;
  radiusX: number;
  radiusY: number;
  rotation?: number;
  layerId?: string;
}

export interface AddArcParams {
  center: Point2D;
  radius: number;
  startAngle: number;
  endAngle: number;
  counterClockwise?: boolean;
  layerId?: string;
}

export interface AddLayerParams {
  name: string;
  color?: string;
  lineWidth?: number;
  lineStyle?: LineStyle;
}

// ---------------------------------------------------------------------------
// Edit command params
// ---------------------------------------------------------------------------

export interface MoveParams {
  entityIds: string[];
  delta: Point2D;
}

export interface CopyParams {
  entityIds: string[];
  delta: Point2D;
}

export interface RotateParams {
  entityIds: string[];
  basePoint: Point2D;
  angleRadians: number;
}

export interface MirrorParams {
  entityIds: string[];
  axisPoint1: Point2D;
  axisPoint2: Point2D;
}

export interface ScaleParams {
  entityIds: string[];
  anchorPoint: Point2D;
  factor: number;
}

export interface OffsetParams {
  entityIds: string[];
  distance: number;
}

export interface DeleteParams {
  entityIds?: string[];
  dimensionIds?: string[];
  hatchIds?: string[];
}

export interface SetEntityLockParams {
  entityIds?: string[];
  dimensionIds?: string[];
  hatchIds?: string[];
  textIds?: string[];
  locked: boolean;
}

export interface SetLayerParams {
  entityIds: string[];
  dimensionIds?: string[];
  hatchIds?: string[];
  layerId: string;
}

export interface LinearDuplicateParams {
  entityIds: string[];
  countX: number;
  countY: number;
  stepX: number;
  stepY: number;
}

export interface PolarDuplicateParams {
  entityIds: string[];
  center: Point2D;
  count: number;
  totalAngleRadians: number;
  rotateObjects: boolean;
}

// ---------------------------------------------------------------------------
// Dimension command params
// ---------------------------------------------------------------------------

interface DimensionAnchorInput {
  entityId: string;
  anchorType: AnchorType;
  cornerIndex?: number;
  vertexIndex?: number;
  segmentIndex?: number;
  quadrantIndex?: number;
  lineParameter?: number;
  fallbackPoint: Point2D;
}

export interface AddDimensionLinearParams {
  anchor1: DimensionAnchorInput;
  anchor2: DimensionAnchorInput;
  orientation: 'horizontal' | 'vertical';
  offsetDistance: number;
  layerId?: string;
}

export interface AddDimensionAlignedParams {
  anchor1: DimensionAnchorInput;
  anchor2: DimensionAnchorInput;
  offsetDistance: number;
  layerId?: string;
}

export interface AddDimensionRadialParams {
  targetEntityId: string;
  mode: 'radius' | 'diameter';
  leaderAngle: number;
  leaderLength: number;
  layerId?: string;
}

export interface AddDimensionAngularParams {
  line1EntityId: string;
  line2EntityId: string;
  arcRadius: number;
  layerId?: string;
}

export interface AddDimensionAutoParams {
  /** Entity to dimension: line, circle or arc. With secondEntityId, two lines for an angular dimension. */
  entityId: string;
  /** Optional second line entity for an angular dimension. */
  secondEntityId?: string;
  /** Offset for an aligned line dimension (default 10 document units). */
  offsetDistance?: number;
  /** Radial mode for circle/arc (default 'radius'). */
  mode?: 'radius' | 'diameter';
  /** Leader angle in radians for circle/arc (default 0). */
  leaderAngle?: number;
  /** Leader length for circle/arc (default 2× radius). */
  leaderLength?: number;
  /** Arc radius for an angular dimension (default 10 document units). */
  arcRadius?: number;
  layerId?: string;
}

export interface SetDimensionTextParams {
  dimensionId: string;
  textOverride?: string;
}

export interface SetDimensionToleranceParams {
  dimensionId: string;
  toleranceUpper?: number;
  toleranceLower?: number;
}

// ---------------------------------------------------------------------------
// Query command params & results
// ---------------------------------------------------------------------------

export interface ListEntitiesParams {
  layerId?: string;
  type?: GeometryEntityData['type'];
}

export interface GetBoundsParams {
  entityIds?: string[];
}

export interface BoundsResult {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface MeasureParams {
  point1: Point2D;
  point2: Point2D;
}

export interface MeasureResult {
  distance: number;
  angleRadians: number;
}

export interface IntersectionsParams {
  entityIds?: string[];
}

export interface IntersectionResult {
  point: Point2D;
  entityIds: [string, string];
}

export interface SnapPointsParams {
  near: Point2D;
  radius: number;
}

export interface SnapPointResult {
  point: Point2D;
  entityId: string;
  anchorType: string;
}

export interface GetDocumentInfoResult {
  units: UnitSystem;
  precision: number;
  entityCount: number;
  dimensionCount: number;
  layerCount: number;
  layers: Array<{
    id: string;
    name: string;
    entityCount: number;
    visible: boolean;
    locked: boolean;
  }>;
  bounds: BoundsResult | null;
}

// ---------------------------------------------------------------------------
// Validation command
// ---------------------------------------------------------------------------

type ValidationIssueType =
  | 'open_contour'
  | 'duplicate_entity'
  | 'dangling_dimension_reference'
  | 'undimensioned_contour'
  | 'entity_on_locked_layer'
  | 'entity_on_hidden_layer';

export interface ValidationIssue {
  type: ValidationIssueType;
  entityId?: string;
  dimensionId?: string;
  message: string;
}

export interface ValidateResult {
  valid: boolean;
  issues: ValidationIssue[];
}
