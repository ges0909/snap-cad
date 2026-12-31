import type {
  AnchorType,
  DimensionEntityData,
  DrawingSettings,
  GeometryEntityData,
  LayerData,
  LineStyle,
  Point2D,
  ScattoCadDocument,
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
  document: ScattoCadDocument;
  /** IDs of created or changed entities/dimensions/layers. */
  changedIds: string[];
  data?: T;
}

export interface CommandFailure {
  ok: false;
  error: CommandError;
  /** The original document, unchanged. */
  document: ScattoCadDocument;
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
  /** Stamps the infinite-construction-line marker (legacy feature). */
  infiniteConstruction?: boolean;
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
// Annotation command params (text, hatch)
// ---------------------------------------------------------------------------

export interface AddTextParams {
  position: Point2D;
  text: string;
  height: number;
  /** Rotation in radians (optional). */
  rotation?: number;
  layerId?: string;
}

export interface EditTextParams {
  textId: string;
  text?: string;
  height?: number;
  /** Rotation in radians (optional). */
  rotation?: number;
}

export interface CreateHatchParams {
  boundaryIds: string[];
  kind?: 'pattern' | 'solid';
  /** Pattern id from HATCH_PATTERNS (default 'lines-45'). */
  patternId?: string;
  /** Pattern spacing in document units (default: pattern value). Solid fills always use the pattern values. */
  spacing?: number;
  /** Pattern angle in radians (default: pattern value). Solid fills always use the pattern values. */
  angle?: number;
  layerId?: string;
}

export interface FillHatchParams {
  hatchId: string;
}

// ---------------------------------------------------------------------------
// Tool command params (divide, flooring, draw order, properties, smart wall)
// ---------------------------------------------------------------------------

export interface DivideEntitiesParams {
  entityIds: string[];
  count: number;
}

export interface FlooringGridParams {
  rectangleId: string;
  tileWidth: number;
  tileHeight: number;
  joint: number;
  stagger: number;
}

export interface AreaPerimeterParams {
  entityIds: string[];
}

export type DrawOrderOperation = 'front' | 'back' | 'forward' | 'backward';

export interface DrawOrderParams {
  entityIds?: string[];
  dimensionIds?: string[];
  operation: DrawOrderOperation;
}

export interface PropertyRefParams {
  kind: 'entity' | 'dimension' | 'hatch';
  id: string;
}

export interface CopyPropertiesParams {
  source: PropertyRefParams;
  targets: PropertyRefParams[];
}

export interface AddSmartWallParams {
  axisStart: Point2D;
  axisEnd: Point2D;
  /** Wall thickness in document units; must be positive (thickness 0 is a plain line, use entity.addLine). */
  thickness: number;
  /** Flip the wall to the other side of the axis (like Shift in the UI). */
  flip?: boolean;
  layerId?: string;
}

// ---------------------------------------------------------------------------
// Gesture tool command params (trim, split, extend, corner trim, fillet, chamfer)
// ---------------------------------------------------------------------------

/** Pick tolerance in document units; picks should lie on the geometry (default 1e-6). */
export interface TrimEntityParams {
  entityId: string;
  point: Point2D;
  mode?: 'trim' | 'relimit';
  /** Cutter entities (Segment-tool boundary mode); default: all visible, unlocked, non-hidden entities. */
  boundaryIds?: string[];
  tolerance?: number;
}

export interface SplitEntityParams {
  entityId: string;
  /** Point split pick; required unless boundaryIds are given. */
  point?: Point2D;
  /** Boundary entities: split at all intersections with them (Segment-tool boundary mode). */
  boundaryIds?: string[];
  /** Give fragments the current pen (active layer, no style overrides), like Ctrl/Alt+click in the UI. */
  currentPen?: boolean;
  tolerance?: number;
}

export interface ExtendEntityParams {
  entityId: string;
  point: Point2D;
  /** Reference line for the theoretical extend (Graphite two-line workflow); target must be a line. */
  referenceEntityId?: string;
  tolerance?: number;
}

export interface CornerTrimParams {
  line1Id: string;
  pick1: Point2D;
  line2Id: string;
  pick2: Point2D;
  /** No Trim modifier: intersections inside a finite line leave it unchanged. */
  noTrim?: boolean;
}

export interface FilletParams {
  firstId: string;
  firstPick: Point2D;
  secondId: string;
  secondPick: Point2D;
  radius: number;
  noTrim?: boolean;
  /** Layer for the fillet arc (default: active layer). */
  layerId?: string;
  tolerance?: number;
}

export interface ChamferParams {
  firstId: string;
  firstPick: Point2D;
  secondId: string;
  secondPick: Point2D;
  distance: number;
  noTrim?: boolean;
  /** Layer for the chamfer line (default: active layer). */
  layerId?: string;
  tolerance?: number;
}

export interface AngularChamferParams {
  line1Id: string;
  pick1: Point2D;
  line2Id: string;
  pick2: Point2D;
  /** Distance from the corner to the chamfer point on the SECOND line. */
  distance: number;
  /** Angle between the chamfer and the second line, in degrees (default 45). */
  angleDegrees?: number;
  noTrim?: boolean;
  /** Layer for the chamfer line (default: active layer). */
  layerId?: string;
}

// ---------------------------------------------------------------------------
// Additional dimension command params
// ---------------------------------------------------------------------------

export interface AddDimensionArcLengthParams {
  targetEntityId: string;
  /** Radial distance of the dimension arc outside the measured arc (>= 0). */
  arcOffset: number;
  layerId?: string;
  /** Sub-arc picks as absolute world angles in radians. All three or none. */
  startAngle?: number;
  midAngle?: number;
  endAngle?: number;
}

/** Selection for clipboard copy; referenced geometry travels with dimensions and hatches. */
export interface ClipboardCopyParams {
  entityIds?: string[];
  dimensionIds?: string[];
  hatchIds?: string[];
  textIds?: string[];
}

export interface ClipboardPasteParams {
  /** Serialized `scattocad-clipboard` envelope JSON (from clipboard copy). */
  data: string;
  /** World point the pasted bounds are centered on. */
  center: Point2D;
}

export interface EntityGroupParams {
  entityIds: string[];
}

export interface SetUnitsParams {
  units: UnitSystem;
}

export interface SetDrawingSettingsParams {
  /** Partial merge into the current drawing settings; omitted fields stay. */
  settings?: Partial<DrawingSettings>;
  /** Document precision, integer 0-12. */
  precision?: number;
}

export interface AddDimensionCenterLineParams {
  targetEntityId: string;
  /** Arm overlap past the outline (default: 3 mm converted to document units). */
  overlap?: number;
  /** ISO thread symbol; circle targets only. */
  threadSymbol?: boolean;
  layerId?: string;
}

export interface AddDimensionBalloonParams {
  anchor: DimensionAnchorInput;
  /** Frame center point. */
  point: Point2D;
  /** Label text (default '1'). */
  text?: string;
  /** Frame diameter (default: 10 mm converted to document units). */
  width?: number;
  layerId?: string;
}

export interface AddDimensionPerpendicularBaselineParams {
  baselineEntityId: string;
  /** Base point on the baseline line (becomes a line_parameter anchor). */
  basePoint: Point2D;
  targetAnchor: DimensionAnchorInput;
  /** Signed offset along the baseline; default: computed 10 mm stacking offset. */
  offsetDistance?: number;
  /** Stacking index for the default offset (default 0). */
  stackIndex?: number;
  layerId?: string;
}

export interface AddDimensionPerpendicularChainParams {
  baselineEntityId: string;
  anchor1: DimensionAnchorInput;
  anchor2: DimensionAnchorInput;
  /** 0 for the baseline-anchored first segment, > 0 for later segments. */
  chainSegmentIndex: number;
  /** Signed offset; default: computed 10 mm offset with fixed sign. */
  offsetDistance?: number;
  layerId?: string;
}

// ---------------------------------------------------------------------------
// Additional drawing tool params
// ---------------------------------------------------------------------------

export interface AddPolygonParams {
  center: Point2D;
  /** Inscribed: circumcircle radius. Circumscribed: side-midpoint distance. */
  radius: number;
  /** Number of sides (3..1000, MAX_POLYGON_SIDES). */
  sides: number;
  /** Inscribed in the circle (default) or circumscribed around it. */
  inscribed?: boolean;
  /** Rotation of the first vertex/side midpoint in radians (default 0). */
  baseAngle?: number;
  layerId?: string;
}

export interface AddParallelogramParams {
  /** Three corners in click order; the fourth is computed as A + C - B. */
  a: Point2D;
  b: Point2D;
  c: Point2D;
  layerId?: string;
}

export interface AddMidpointLineParams {
  /** Center point; the line is mirrored symmetrically around it. */
  center: Point2D;
  end: Point2D;
  layerId?: string;
}

export interface AddParallelLineParams {
  /** Source line entity ID. */
  sourceId: string;
  /** Click point; its perpendicular projection sets side and distance. */
  point: Point2D;
  layerId?: string;
}

// ---------------------------------------------------------------------------
// Hatch edit and layer command params
// ---------------------------------------------------------------------------

export interface EditHatchParams {
  hatchId: string;
  /** Pattern id (default: current pattern). Changing the pattern converts a solid fill to a pattern fill. */
  patternId?: string;
  /** Pattern spacing in document units (default: current value). */
  spacing?: number;
  /** Pattern angle in radians (default: current value). */
  angle?: number;
}

export interface UpdateLayerParams {
  layerId: string;
  name?: string;
  color?: string;
  lineWidth?: number;
  lineStyle?: LineStyle;
  visible?: boolean;
  locked?: boolean;
}

export interface DeleteLayerParams {
  layerId: string;
}

export interface SetActiveLayerParams {
  layerId: string;
}

export interface ReorderLayerParams {
  layerId: string;
  /** Positions to move (positive = down the list). */
  offset: number;
}

// ---------------------------------------------------------------------------
// Edit Objects command params
// ---------------------------------------------------------------------------

export interface EditEntitiesStyleParams {
  layerId?: string;
  color?: string;
  lineWidth?: number;
  lineStyle?: LineStyle;
  locked?: boolean;
}

export interface EditEntitiesArrowheadParams {
  arrowStart?: boolean;
  arrowEnd?: boolean;
  arrowWidth?: number;
}

/** Numeric geometry fields; angles in degrees like the Edit Objects dialog. Omitted fields stay unchanged. */
export interface EditEntitiesGeometryParams {
  startX?: number;
  startY?: number;
  endX?: number;
  endY?: number;
  centerX?: number;
  centerY?: number;
  radius?: number;
  startAngleDeg?: number;
  endAngleDeg?: number;
  radiusX?: number;
  radiusY?: number;
  rotationDeg?: number;
}

export interface EditEntitiesParams {
  entityIds: string[];
  style?: EditEntitiesStyleParams;
  /** Lines and arcs only. */
  arrowheads?: EditEntitiesArrowheadParams;
  /** Lines, polylines (first/last vertex), circles, arcs, ellipses. */
  geometry?: EditEntitiesGeometryParams;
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
