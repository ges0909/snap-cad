<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import {
    createDefaultLayer,
    createEmptyDocument,
    normalizeDrawingSettings,
    dimensionLayerId,
    removeLayer,
    reassignToLayer,
    reorderLayer,
  } from '../core/layers/LayerManager';
  import {
    applyLayerGroup,
    createLayerGroup,
    effectiveGroupVisibility,
    layerGroupMatches,
  } from '../core/layers/layerGroups';
  import {
    bringForward,
    bringToFront,
    sendBackward,
    sendToBack,
  } from '../core/entities/zorder';
  import { selectedAreaPerimeter } from '../core/entities/area';
  import {
    assembleBoundaryLoops,
    closedBoundaryIds,
    getHatchPattern,
    hatchBoundaryIds,
    hatchHitAt,
    hatchesIntersectingSegment,
    isHatchSelectable,
    selectableHatchIds,
    validHatchBoundaryIds,
    HATCH_PATTERNS,
  } from '../core/entities/hatch';
  import { traceBoundaryLoop } from '../core/entities/tracer';
  import {
    isTextSelectable,
    selectableTextIds,
    translateText,
  } from '../core/entities/text';
  import { createSymbolEntities } from '../core/entities/symbols';
  import {
    entitiesEnclosedByPolygon,
    entitiesIntersectingSegment,
    hatchesEnclosedByPolygon,
    isSelectableEntity,
    isSelectionPolygonUsable,
    pointsInArea,
    selectedLayerId,
  } from '../core/entities/selection';
  import {
    copyEntityProperties,
    type EyeDropperRef,
  } from '../core/entities/eyeDropper';
  import { DEFAULT_ARROWHEAD_WIDTH } from '../core/entities/arrowheads';
  import {
    EMPTY_GEOMETRY_DRAFTS,
    applyCommonGeometryDrafts,
    applyGeometryDrafts,
    commonGeometryDraftsFor,
    sameGeometry,
    type GeometryEditKind,
  } from '../core/entities/editGeometry';
  import {
    applySmartWall,
    isSmartWall,
    refreshWallProvenance,
  } from '../core/entities/smartWall';
  import { mergeImportedDocument } from '../core/storage/importMerge';
  import type {
    HatchEntityData,
    TextEntityData,
  } from '../core/storage/DocumentSchema';
  import type {
    SnapCadDocument,
    DimensionAnchorRef,
    DimensionEntityData,
    DrawingSettings,
    GeometryEntityData,
    LineEntityData,
    ArcEntityData,
    RectangleEntityData,
    LayerData,
    LayerStyleData,
    Point2D,
    UnitSystem,
  } from '../core/storage/DocumentSchema';
  import { SceneCanvas } from '../canvas/SceneCanvas';
  import { OverlayCanvas } from '../canvas/OverlayCanvas';
  import { SnapEngine } from '../core/assistant/SnapEngine';
  import {
    SNAP_RADIUS_PX,
    snapReleaseRadiusPx,
    type SnapFilter,
    type SnapResult,
    type SnapType,
  } from '../core/assistant/SnapTypes';
  import {
    applyGrip,
    cloneEntities,
    canStretchEntity,
    entityBounds,
    entityGrips,
    entityPoints,
    unionBounds,
    entityReferencePoint,
    mirrorEntity,
    moveEntityPoints,
    rectangleCorners,
    rotateEntity,
    referenceScaleFactor,
    referenceStretchAxis,
    scaleEntity,
    stretchEntity,
    translateEntity,
    pointOnCircle,
  } from '../core/entities/geometry';
  import {
    clipboardFallbackLayer,
    copyToClipboard,
    parseClipboard,
    pasteFromClipboard,
    serializeClipboard,
    type ClipboardData,
  } from '../core/entities/clipboard';
  import {
    copyEntitiesAlongPath,
    linearDuplicateEntities,
    offsetEntity,
    polarDuplicateEntities,
  } from '../core/entities/duplicate';
  import { createParallelLine } from '../core/entities/parallelLine';
  import { findTangentCircle } from '../core/entities/tangentCircle';
  import {
    alignedOffsetDistance,
    dimensionHitAt,
    dimensionTextHitAt,
    dimensionsIntersectingSegment,
    dimensionsEnclosedByPolygon,
    dimensionsInArea,
    selectableDimensionIds,
    linearOrientationForPlacement,
    lineIntersection,
    resolveDimension,
    buildActiveDimension,
    selectArcLengthSubArc,
    makeDimensionAnchor,
    makeLineParameterAnchor,
  } from '../core/entities/dimensions';
  import {
    planForDimensionOption,
    planForSecondLine,
  } from '../core/entities/dimensionAuto';
  import {
    DrawingToolMachine,
    type ArcMode,
    type CircleMode,
    type EllipseMode,
    type DrawingTool,
    type ExactInput,
  } from '../core/tools/DrawingToolMachine';
  import {
    applyEntityParameters,
    entityParameterFields,
    entityParameterValue,
    type EntityParameterField,
    type EntityParameterValues,
  } from '../core/entities/parameters';
  import {
    globalHelpItems,
    strokeZoomHelpItems,
    hintFor,
    stepHint,
    type HelpStep,
    type HoverContext,
  } from '../core/help/gestures';
  import {
    arcHelpStep,
    basicDrawingHelpStep,
    circleHelpStep,
    ellipseHelpStep,
    eyeDropperHelpStep,
    lineVariantHelpStep,
    parallelLineHelpStep,
    polygonHelpStep,
    selectPolygonHelpStep,
  } from '../core/help/guidance';
  import { commandForKey, toolForKey } from '../core/help/shortcuts';
  import {
    strokeZoomKind,
    strokeZoomOutFactor,
  } from '../core/tools/strokeZoom';
  import { parseZoomPercentage } from '../core/tools/zoomScale';
  import {
    cornerLinePairAtPoint,
    cornerTrimAtPoint,
    cornerTrimLinePair,
    extendEntityAtPoint,
    extendLineToLine,
    splitEntityAtPoint,
    splitEntityAtPoints,
    entityIntersectionPoints,
    trimEntityAtPoint,
  } from '../core/tools/trim';
  import { applyDivide, type DivideRejection } from '../core/tools/divide';
  import {
    planFlooringGrid,
    type FlooringGridValues,
    type FlooringRejection,
  } from '../core/tools/flooring';
  import { tangentArcFromSegment } from '../core/tools/tangentArc';
  import {
    chamferSideSegment,
    defaultChamferDistance,
    planChamfer,
    polylineSegmentIndexAt,
    rectangleEdgeIndexAt,
    type ChamferTarget,
  } from '../core/tools/chamfer';
  import {
    DEFAULT_ANGULAR_CHAMFER_ANGLE,
    angularChamferLinePair,
  } from '../core/tools/angularChamfer';
  import {
    defaultFilletRadius,
    planFillet,
    type FilletTarget,
  } from '../core/tools/fillet';
  import {
    cornerConnector,
    isCornerBridge,
  } from '../core/tools/cornerConnector';
  import type {
    FileResult,
    FileStorageProvider,
    RecentFileEntry,
  } from '../core/storage/FileStorageProvider';
  import type { SystemClipboardProvider } from '../core/storage/SystemClipboard';
  import {
    parseRecoveryEnvelope,
    type RecoveryEnvelope,
    type RecoveryStorage,
  } from '../core/storage/recovery';
  import { AutoSaveController } from '../core/storage/autoSave';
  import { convertDocumentUnits } from '../core/storage/unitConversion';
  import {
    parseDocument,
    serializeDocument,
  } from '../core/storage/serialization';
  import {
    exportDxf,
    importDxf,
    type DxfExportWarningCode,
  } from '../core/storage/dxf';
  import {
    getLocale,
    setLocale,
    t,
    type Locale,
    type TranslationKey,
  } from '../core/i18n';
  import {
    evaluateAngleExpression,
    evaluateExpression,
  } from '../core/math/expression';
  import { MM_PER_UNIT } from '../core/math/units';
  import {
    CONSTRUCTION_LAYER_ID,
    constructionLineEntity,
    strokeConstructionAngle,
    parseConstructionAngles,
  } from '../core/assistant/PermanentConstruction';
  import {
    BUILT_IN_THEMES,
    DEFAULT_THEME_ID,
    getBuiltInTheme,
    type ResolvedTheme,
  } from '../core/theme/ThemeDefinition';
  import {
    browserLocale,
    loadUserPreferences,
    saveUserPreferences,
    autoSaveSettings,
    clampAutoSaveInterval,
  } from '../adapters/UserPreferences';
  import SettingsDialog from './SettingsDialog.svelte';
  import DrawingSettingsDialog from './DrawingSettingsDialog.svelte';
  import ToolIcon from './ToolIcon.svelte';
  import {
    DIMENSION_TOOLS,
    isBaselineDimensionTool,
    isChainDimensionTool,
    isOrdinateDimensionTool,
    isDimensionTool,
    isDrawingTool,
    isTransformTool,
    type ActiveTool,
    type BaselineDimensionTool,
    type ChainDimensionTool,
    type DimensionTool,
  } from '../core/tools/ToolTypes';
  import type { DimensionOption } from '../core/entities/dimensionAuto';
  import { DocumentHistory } from '../core/history/DocumentHistory';
  import {
    beginAgentSession,
    createIdleSession,
    endAgentSession,
    isLocked,
    isTimedOut,
    stopAgentSession,
    touchSession,
    type AgentSession,
  } from '../core/commands/session';
  import * as commands from '../core/commands';
  import { MAX_DUPLICATE_COPIES } from '../core/commands/edit';
  import {
    normalize,
    projectPointToSegment,
    subtract,
    type Vector2,
  } from '../core/math/Vector2';
  import {
    tangentGestureConstraint,
    type GestureConstraint,
  } from '../core/assistant/tangentGesture';
  import {
    dimensionsWithTargets,
    hatchesWithBoundaries,
    remapChangedPolylineAnchors,
    remapDimensionsForPolylineChamfer,
    remapDimensionsForSplit,
  } from '../core/entities/integrity';
  import Header from './Header.svelte';
  import LayerSidebar from './LayerSidebar.svelte';
  import LayerGroupsDialog from './LayerGroupsDialog.svelte';
  import StatusBar from './StatusBar.svelte';
  import ToolRail from './ToolRail.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import HatchDialog from './HatchDialog.svelte';
  import ShortcutsDialog from './ShortcutsDialog.svelte';
  import AgentConnectDialog from './AgentConnectDialog.svelte';
  import EditObjectsDialog, {
    type EditValues,
  } from './EditObjectsDialog.svelte';
  import OperationDialog, {
    type OperationValues,
  } from './OperationDialog.svelte';
  import DivideDialog from './DivideDialog.svelte';
  import FlooringDialog from './FlooringDialog.svelte';
  import SelectionMaskDialog from './SelectionMaskDialog.svelte';
  import DimensionTextHud from './DimensionTextHud.svelte';
  import ToolModesHud from './ToolModesHud.svelte';
  import RecoveryDialog from './RecoveryDialog.svelte';
  import TextDialog, { type TextDialogValues } from './TextDialog.svelte';
  import SymbolDialog, { type SymbolDialogValues } from './SymbolDialog.svelte';
  import './App.css';

  import type {
    AgentConnectionError,
    AgentPort,
  } from '../core/commands/AgentPort';
  let {
    storage,
    agentBridge,
    recovery,
    systemClipboard,
  }: {
    storage: FileStorageProvider;
    agentBridge: AgentPort;
    recovery: RecoveryStorage;
    systemClipboard: SystemClipboardProvider;
  } = $props();
  const initialPreferences = loadUserPreferences();
  const initialDrawingSettings = normalizeDrawingSettings(initialPreferences);
  setLocale(initialPreferences.language ?? browserLocale());
  let locale = $state(getLocale());
  function tr(key: TranslationKey): string {
    void locale;
    return t(key);
  }
  let sceneElement: HTMLCanvasElement;
  let overlayElement: HTMLCanvasElement;
  let scene: SceneCanvas;
  let overlay: OverlayCanvas;
  let selectedEntityIds = $state<string[]>([]);
  let zoomPercent = $state('100%');
  let zoomScaleDraft = $state('100%');
  let zoomScaleEditing = $state(false);
  let canZoomPrevious = $state(false);
  let cursorPosition = $state({ x: 0, y: 0 });
  let snapType = $state<SnapType | null>(null);
  // Offset of the cursor from the running operation's start point, if any.
  let cursorDelta = $derived.by(() => {
    void operationActive;
    if (isDimensionTool(activeTool)) return null;
    const base = transformBasePoint ?? toolMachine.activeAnchor;
    return base
      ? { x: cursorPosition.x - base.x, y: cursorPosition.y - base.y }
      : null;
  });
  let activeTool = $state<ActiveTool>('select');
  let operationActive = $state(false);
  let hoverContext = $state<HoverContext>('empty');
  let heldShift = $state(false);
  let heldCtrl = $state(false);
  let heldMeta = $state(false);
  let heldAlt = $state(false);
  let heldCopy = $derived(heldCtrl || heldAlt);
  // Spacebar pan: while Space is held, a left-drag pans instead of using the tool.
  let spacePanActive = $state(false);
  let transformBasePoint = $state<Point2D | null>(null);
  /** Beginning reference point of the Graphite 10-7 Expand/Shrink workflow. */
  let scaleRefStart = $state<Point2D | null>(null);
  /** Beginning reference point of the Graphite 10-7 Stretch workflow. */
  let stretchRefStart = $state<Point2D | null>(null);
  let gripDrag = $state<{
    entityId: string;
    index: number;
    point: Vector2;
    entity: GeometryEntityData;
    originalContent: string;
  } | null>(null);
  let balloonDrag = $state<{
    id: string;
    start: Vector2;
    originalPoint: Vector2;
    originalContent: string;
  } | null>(null);
  /** Persistent balloon label (Graphite 12-20: text does not increment). */
  let lastBalloonText = $state('1');
  let arcMode = $state<ArcMode>('center');
  let circleMode = $state<CircleMode>('center');
  let ellipseMode = $state<EllipseMode>('center2Point');
  let lastCreatedEntity = $state<GeometryEntityData | null>(null);
  let chainEntityIds: string[] = [];
  let selectedPoints = $state<{ entityId: string; index: number }[]>([]);
  let polygonPoints = $state<Point2D[]>([]);
  let polygonDoubleClickBlockedUntil = 0;
  let eyeDropperSource = $state<EyeDropperRef | null>(null);
  // Measuring tool (Graphite 13-4): first click start, second click shows the distance.
  let measureStart = $state<Vector2 | null>(null);
  let selectedDimensionIds = $state<string[]>([]);
  let selectedHatchIds = $state<string[]>([]);
  let selectedTextIds = $state<string[]>([]);
  let textDialogOpen = $state(false);
  let textDialogEditId = $state<string | null>(null);
  let textDialogPosition = $state<Point2D>({ x: 0, y: 0 });
  let textDialogInitial = $state<TextDialogValues | null>(null);
  let symbolDialogOpen = $state(false);
  let symbolValues = $state<SymbolDialogValues | null>(null);
  let lastTextHeightMm = $state(5);
  let dimensionTextDraft = $state('#');
  let dimTolUpperDraft = $state('');
  let dimTolLowerDraft = $state('');
  let dimWidthDraft = $state('');
  let trimRelimit = $state(false);
  let constructionInfinite = $state(false);
  let extendFirst = $state<{ entityId: string; pick: Vector2 } | null>(null);
  let cornerTrimFirst = $state<{
    entityId: string;
    pick: Vector2;
    noTrim: boolean;
  } | null>(null);
  let chamferFirst = $state<{
    key: string;
    entityId: string;
    kind: 'line' | 'rectangleEdge' | 'polylineSegment';
    index: number | null;
    pick: Vector2;
    noTrim: boolean;
  } | null>(null);
  let chamferDistance = $state<number | null>(null);
  let angularChamferFirst = $state<{
    key: string;
    entityId: string;
    pick: Vector2;
    noTrim: boolean;
  } | null>(null);
  let angularChamferDistance = $state<number | null>(null);
  let angularChamferAngle = $state<number | null>(null);
  let filletFirst = $state<{
    key: string;
    entityId: string;
    kind: 'line' | 'rectangleEdge' | 'polylineSegment';
    index: number | null;
    pick: Vector2;
    noTrim: boolean;
  } | null>(null);
  let filletRadius = $state<number | null>(null);
  let wallFlip = $state(false);
  let pointsDrag = $state<{
    groups: {
      entity: GeometryEntityData;
      indices: number[];
    }[];
    start: Vector2;
    originalContent: string;
  } | null>(null);
  let clipboard: ClipboardData | null = null;
  let clipboardUnits: UnitSystem | null = null;
  let systemWriteFailed = false;
  let clipboardOperation = 0;
  let lastCopyOperation = 0;
  let dimensionPoints = $state<Vector2[]>([]);
  let dimensionAnchors = $state<DimensionAnchorRef[]>([]);
  let dimensionBaselineCount = $state(0);
  let dimensionPerpendicularBaselineId = $state<string | null>(null);
  // Ordinate dimensions share the baseline base anchor but keep one fixed
  // signed offset (no stacking); the first target fixes it.
  let dimensionOrdinateOffset = $state<number | null>(null);
  // Chain dimensions: the previous target point becomes anchor1 of the next
  // segment, and the first segment fixes the shared signed offset.
  let dimensionChainPoint = $state<Vector2 | null>(null);
  let dimensionChainAnchor = $state<DimensionAnchorRef | null>(null);
  let dimensionChainOffset = $state<number | null>(null);
  let dimensionChainCount = $state(0);
  // Oblique chain: direction of the first segment. Later segments keep the
  // resolved side by flipping the offset sign against this reference.
  let dimensionChainDirection = $state<Vector2 | null>(null);
  let dimensionRadialTargetId = $state<string | null>(null);
  let dimensionRadialMode = $state<'radius' | 'diameter'>('radius');
  let dimensionRadialInside = $state(false);
  let dimensionArcLengthTargetId = $state<string | null>(null);
  let dimensionCenterLineTargetId = $state<string | null>(null);
  let dimensionCenterLineThread = $state(false);
  let dimensionBalloonAnchor = $state<DimensionAnchorRef | null>(null);
  let dimensionArcLengthStartAngle = $state<number | null>(null);
  let dimensionArcLengthMidAngle = $state<number | null>(null);
  let dimensionArcLengthEndAngle = $state<number | null>(null);
  let dimensionAngularLines = $state<string[]>([]);
  let dimensionAutoStage = $state<'select' | 'secondLine' | 'place'>('select');
  let dimensionAutoFirstLineId = $state<string | null>(null);
  let dimensionAutoTool = $state<DimensionTool | null>(null);
  let dimensionAutoIntent = $state<'distance' | 'angle' | null>(null);
  let hudValues = $state<Record<string, string>>({});
  let hudFieldIndex = $state(0);
  let snapEnabled = $state(initialPreferences.snapEnabled ?? true);
  let agentSession = $state<AgentSession>(createIdleSession());
  let agentConnected = $state(false);
  let agentConnectionError = $state<AgentConnectionError | undefined>(
    undefined,
  );
  let documentRevision = $state(0);
  // Subscribe to connection changes
  $effect(() => {
    return agentBridge.onConnectionChange((connected, error) => {
      agentConnected = connected;
      agentConnectionError = error;
    });
  });
  // Emit events to the agent when selection or document revision changes.
  $effect(() => {
    agentBridge.emitEvent({
      type: 'selectionChanged',
      entityIds: [...selectedEntityIds],
      dimensionIds: [...selectedDimensionIds],
      hatchIds: [...selectedHatchIds],
    });
  });
  $effect(() => {
    agentBridge.emitEvent({
      type: 'documentChanged',
      revision: documentRevision,
    });
  });
  // Set up the command handler for incoming commands from the MCP server
  onMount(() => {
    agentBridge.setCommandHandler(async (method, params) => {
      return handleAgentCommand(method, params);
    });
  });
  // Offer a stored recovery copy at startup, regardless of the AutoSave setting.
  onMount(() => {
    void checkRecoveryAtStartup();
    void refreshRecentFiles();
  });
  // End the session on silence timeout; the lock releases directly.
  $effect(() => {
    if (agentSession.state !== 'agent_running') return;
    const timer = setInterval(() => {
      if (isTimedOut(agentSession, Date.now())) endAgentSessionHandler();
    }, 1000);
    return () => clearInterval(timer);
  });
  let showOrigin = $state(initialPreferences.showOrigin ?? true);
  // Show Points (Graphite 9-8): display control points of all selected entities.
  let showPoints = $state(initialPreferences.showPoints ?? false);
  let mouseScrollInvert = $state(initialPreferences.mouseScrollInvert ?? false);
  let snapFilter = $state<SnapFilter>({
    ...initialDrawingSettings.snapFilter,
  });
  let snapOverride = $state<SnapType | 'none' | null>(null);
  let gridEnabled = $state(initialPreferences.gridEnabled ?? true);
  let gridSpacing = $state(initialDrawingSettings.gridSpacing);
  let gridColor = $state(initialDrawingSettings.gridColor);
  let gridSubdivisions = $state(initialDrawingSettings.gridSubdivisions ?? 1);
  let nudgeDistance = $state(initialDrawingSettings.nudgeDistance ?? 1);
  let hitRadiusPx = $state(
    initialDrawingSettings.hitRadiusPx ?? SNAP_RADIUS_PX,
  );
  let assistantReleaseRadiusPx = $derived(snapReleaseRadiusPx(hitRadiusPx));
  let percentPoint = $state(initialDrawingSettings.percentPoint);
  let gridStepPx = $state(20);
  // Grid is drawn and snapped to only while enabled and spaced at least 5 px apart.
  let gridVisible = $derived(gridEnabled && gridStepPx >= 5);
  let gridSubdivisionStepPx = $derived(gridStepPx / gridSubdivisions);
  let gridSubdivisionsVisible = $derived(
    gridVisible && gridSubdivisions > 1 && gridSubdivisionStepPx >= 5,
  );
  let gridOriginX = $state(0);
  let gridOriginY = $state(0);
  let activeThemeId = $state(initialPreferences.themeId ?? DEFAULT_THEME_ID);
  let fontSize = $state(initialPreferences.fontSize ?? 'standard');
  let defaultLayerStyle = $state<LayerStyleData>(
    initialDrawingSettings.defaultLayerStyle,
  );
  let drawingDefaultLayerStyle = $state<LayerStyleData>({
    ...initialDrawingSettings.defaultLayerStyle,
  });
  let activeTheme = $derived(
    getBuiltInTheme(activeThemeId) ?? getBuiltInTheme(DEFAULT_THEME_ID)!,
  );
  let settingsOpen = $state(false);
  let drawingSettingsOpen = $state(false);
  let currentPath = $state<string | undefined>(undefined);
  let currentName = $state<string | undefined>(undefined);
  let hasFileCopy = $state(false);
  let recentFiles = $state<RecentFileEntry[]>([]);
  let statusMessage = $state('');
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  function setStatusMessage(message: string) {
    statusMessage = message;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = message
      ? setTimeout(() => {
          statusMessage = '';
          statusTimer = undefined;
        }, 4000)
      : undefined;
  }
  function clearStatusMessage() {
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = undefined;
    }
    statusMessage = '';
  }
  let fileMenuOpen = $state(false);
  let editMenuOpen = $state(false);
  let arrangeMenuOpen = $state(false);
  let helpMenuOpen = $state(false);
  let layerMenuOpen = $state(false);
  let keyboardOpen = $state(false);
  let editOpen = $state(false);
  let editError = $state<TranslationKey>();
  let operationOpen = $state(false);
  let divideOpen = $state(false);
  let flooringOpen = $state(false);
  let divideCount = $state(2);
  let divideError = $state(false);
  let hatchOpen = $state(false);
  let hatchEditId = $state<string | null>(null);
  let agentConnectOpen = $state(false);
  $effect(() => {
    if (agentConnectionError === 'auth') agentConnectOpen = true;
  });
  type OperationKind = 'linear' | 'polar' | 'offset' | 'path';
  let operationKind = $state<OperationKind>('linear');
  let operationError = $state(false);
  let operationLimitExceeded = $state(false);
  let editValues = $state<EditValues>({
    layerId: '',
    color: '#e2e8f0',
    lineWidth: 1,
    lineStyle: 'solid',
    locked: false,
    arrowStart: false,
    arrowEnd: false,
    arrowWidth: DEFAULT_ARROWHEAD_WIDTH,
    ...EMPTY_GEOMETRY_DRAFTS,
  });
  let editGeometry = $state<GeometryEditKind | null>(null);
  let editLockable = $state(true);
  let editArrowheads = $state(false);
  let operationValues = $state<OperationValues>({
    countX: 2,
    countY: 1,
    stepX: 10,
    stepY: 10,
    count: 4,
    centerX: 0,
    centerY: 0,
    totalAngle: 360,
    rotateObjects: true,
    distance: 10,
    pathId: '',
    pathCount: 2,
    pathStep: 10,
    rotateToPath: false,
  });
  type ContextMenuState = {
    x: number;
    y: number;
    target:
      | 'canvas'
      | 'entity'
      | 'dimension'
      | 'dimensionSelected'
      | 'hatch'
      | 'text';
    dimensionEntityId?: string;
    dimensionPoint?: { x: number; y: number };
  };
  type ContextMenuInput = Omit<ContextMenuState, 'x' | 'y'>;
  let contextMenu = $state<ContextMenuState | null>(null);
  let drawing = $state<SnapCadDocument>(
    createEmptyDocument(
      {
        geometry: tr('layers.drawingName'),
        dimensions: tr('layers.dimensionsName'),
      },
      initialDrawingSettings,
    ),
  );
  let layersOpen = $state(false);
  let layerSidebarWidth = $state<number | undefined>(
    initialPreferences.layerSidebarWidth,
  );
  let editingLayerId = $state<string | null>(null);
  let layerNameDraft = $state('');
  let layerGroupsOpen = $state(false);
  let selectedGroupId = $state<string | null>(null);
  let groupNameDraft = $state('');
  let activeLayer = $derived(
    drawing.layers.find((layer) => layer.id === drawing.activeLayerId) ??
      drawing.layers[0]!,
  );
  let entityMap = $derived(
    new Map(drawing.entities.map((entity) => [entity.id, entity])),
  );
  let layerMap = $derived(
    new Map(drawing.layers.map((layer) => [layer.id, layer])),
  );
  let canUndo = $state(false);
  let canRedo = $state(false);
  let isDirty = $state(false);
  const documentHistory = new DocumentHistory();
  let savedContent = '';
  const DOUBLE_CLICK_MS = 350;
  const DOUBLE_CLICK_DISTANCE_PX = 6;
  /** Screen-space tolerance for merging hand-drawn walls (half the snap capture radius). */
  const WALL_MERGE_TOLERANCE_PX = 6;
  const WAKE_DEBOUNCE_MS = 301;
  const assistant = new SnapEngine();
  const snapTypes: SnapType[] = [
    'intersection',
    'endpoint',
    'vertex',
    'midpoint',
    'center',
    'quadrant',
    'perpendicular',
    'tangent',
    'align',
    'on',
    'percent',
    'origin',
    'grid',
  ];
  const toolMachine = new DrawingToolMachine();
  let parallelSourceLine = $state<{
    start: { x: number; y: number };
    end: { x: number; y: number };
  } | null>(null);
  let tangentSourceA = $state<GeometryEntityData | null>(null);
  let tangentSourceB = $state<GeometryEntityData | null>(null);
  let tangentDiameter = $state<number>(10);
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  let constructionGuidesSuppressed = false;
  let guideSuppressionPosition: { x: number; y: number } | null = null;
  let baseAnglesInput = $state(initialDrawingSettings.baseAngles);
  let additionalAnglesInput = $state(initialDrawingSettings.additionalAngles);
  let drawingSettings = $derived<DrawingSettings>({
    gridSpacing,
    gridColor,
    gridSubdivisions,
    nudgeDistance,
    hitRadiusPx,
    percentPoint,
    snapFilter,
    baseAngles: baseAnglesInput,
    additionalAngles: additionalAnglesInput,
    defaultLayerStyle: drawingDefaultLayerStyle,
  });
  let selectionMaskOpen = $state(false);
  let selectionMaskSnapshot = $state<{
    types: Record<string, boolean>;
    layers: Record<string, boolean>;
    colors: Record<string, boolean>;
  } | null>(null);
  let maskTypes = $state<Record<string, boolean>>({
    line: true,
    polyline: true,
    rectangle: true,
    circle: true,
    arc: true,
    hatch: true,
  });
  let maskLayers = $state<Record<string, boolean>>({});
  let maskColors = $state<Record<string, boolean>>({});
  let selectionMaskActive = $state(false);
  let resetPointerInteraction: (() => void) | undefined;
  // toolMachine is not reactive; mirror its pointCount into state so the
  // drawing hint re-evaluates whenever a point is added or removed.
  let toolPointCount = $state(0);
  function syncToolPointCount() {
    toolPointCount = toolMachine.pointCount;
  }

  function syncHistoryButtons() {
    canUndo = documentHistory.canUndo;
    canRedo = documentHistory.canRedo;
  }
  function recordChangeWithContent(content: string) {
    documentHistory.record(content);
    documentRevision += 1;
    isDirty = true;
    syncHistoryButtons();
  }
  function recordChange() {
    if (isLocked(agentSession)) return;
    recordChangeWithContent(serializeDocument(drawing));
  }
  // ---------------------------------------------------------------------------
  // AutoSave & recovery (Graphite 15-4 adapted to the browser: the recovery
  // copy lives in IndexedDB, the original .snap file is never touched)
  // ---------------------------------------------------------------------------
  const initialAutoSave = autoSaveSettings(initialPreferences);
  let autoSaveEnabled = $state(initialAutoSave.enabled);
  let autoSaveIntervalMinutes = $state(initialAutoSave.intervalMinutes);
  let recoveryDialogOpen = $state(false);
  let pendingRecovery = $state<RecoveryEnvelope | null>(null);
  let recoveryCorrupt = $state(false);
  let recoveryDataExists = $state(false);

  const autoSave = new AutoSaveController(
    untrack(() => recovery),
    {
      isDirty: () => isDirty,
      serialize: () => serializeDocument(drawing),
      currentName: () => currentName,
      onWritten: () => {
        recoveryDataExists = true;
      },
      onWriteError: () => setStatusMessage(tr('statusMessage.autoSaveFailed')),
    },
  );

  // The timer restarts on every settings change and stops on disable/unmount.
  $effect(() => {
    if (autoSaveEnabled) autoSave.start(autoSaveIntervalMinutes);
    else autoSave.stop();
    return () => autoSave.stop();
  });

  /** Clears the stored recovery copy; keeps it (and warns) when storage fails. */
  async function clearRecoveryData(): Promise<boolean> {
    try {
      await recovery.clear();
    } catch {
      setStatusMessage(tr('statusMessage.autoSaveFailed'));
      return false;
    }
    recoveryDataExists = false;
    // The offer is resolved together with the copy: no phantom pending state
    // may survive a delete triggered by New/Open/save.
    pendingRecovery = null;
    recoveryCorrupt = false;
    autoSave.markClean(serializeDocument(drawing));
    autoSave.unblock();
    return true;
  }

  /** Startup check: offer a stored recovery copy, warn on damaged data. */
  async function checkRecoveryAtStartup(): Promise<void> {
    let raw: string | null;
    try {
      raw = await recovery.read();
    } catch {
      setStatusMessage(tr('statusMessage.recoveryUnavailable'));
      return;
    }
    if (raw === null) return;
    recoveryDataExists = true;
    try {
      pendingRecovery = parseRecoveryEnvelope(raw);
      // A kept recovery copy must never be overwritten by AutoSave; the block
      // lifts only on explicit restore or discard.
      autoSave.block();
    } catch {
      // Damaged or unsupported data: warn, keep it, never overwrite silently.
      recoveryCorrupt = true;
      autoSave.block();
    }
    recoveryDialogOpen = true;
  }

  function restoreRecovery(): void {
    const envelope = pendingRecovery;
    if (!envelope) return;
    let restored: SnapCadDocument;
    try {
      restored = parseDocument(envelope.content);
    } catch {
      setStatusMessage(tr('statusMessage.recoveryInvalid'));
      return;
    }
    // Never replace an already edited document without confirmation.
    if (isDirty && !globalThis.confirm(tr('statusMessage.discardChanges')))
      return;
    replaceDrawing(restored, true);
    // The recovered state was never written to a file: keep it dirty and
    // without a path so no automatic overwrite can happen.
    savedContent = '';
    isDirty = true;
    currentPath = undefined;
    currentName = envelope.currentName;
    hasFileCopy = false;
    autoSave.markClean(serializeDocument(drawing));
    autoSave.unblock();
    pendingRecovery = null;
    recoveryDialogOpen = false;
    setStatusMessage(tr('statusMessage.recovered'));
  }

  function discardRecovery(): void {
    if (!globalThis.confirm(tr('recovery.discardConfirm'))) return;
    void clearRecoveryData().then((cleared) => {
      // clearRecoveryData already resolved the offer state on success.
      if (cleared) recoveryDialogOpen = false;
    });
  }
  // ---------------------------------------------------------------------------
  // Agent session lock & direct mode
  // ---------------------------------------------------------------------------
  let agentSessionRecorded = false;
  function startAgentSession() {
    if (isLocked(agentSession)) return;
    agentSessionRecorded = false;
    agentSession = beginAgentSession(agentSession, Date.now());
  }
  function stopAgentSessionHandler() {
    agentSession = stopAgentSession(agentSession);
    agentBridge.emitEvent({ type: 'sessionStopped' });
  }
  function endAgentSessionHandler() {
    agentSession = endAgentSession(agentSession);
  }
  /** Applies an agent command result directly to the drawing. The first
   * change of a session records the history once, so the whole session
   * is a single undo step. */
  function applyAgentResult(result: commands.CommandOutcome<unknown>): void {
    if (!result.ok) return;
    if (!agentSessionRecorded) {
      documentHistory.record(serializeDocument(drawing));
      agentSessionRecorded = true;
      syncHistoryButtons();
    }
    isDirty = true;
    applyDocument(result.document);
  }
  // ---------------------------------------------------------------------------
  // Agent command dispatcher (Phase 4)
  // ---------------------------------------------------------------------------
  /** Strips the full document from a command result for the wire. */
  function trimCommandResult(
    result: commands.CommandOutcome<unknown>,
  ): unknown {
    if (!result.ok) return result;
    const { document: _document, ...rest } = result;
    return { ...rest, revision: documentRevision };
  }
  async function handleAgentCommand(
    method: string,
    params: Record<string, unknown>,
  ): Promise<unknown> {
    // Session commands
    if (method === 'agent.beginSession') {
      startAgentSession();
      return {
        ok: true,
        state: agentSession.state,
        revision: documentRevision,
      };
    }
    if (method === 'agent.endSession') {
      endAgentSessionHandler();
      return {
        ok: true,
        state: agentSession.state,
        revision: documentRevision,
      };
    }
    if (method === 'agent.stopSession') {
      stopAgentSessionHandler();
      return {
        ok: true,
        state: agentSession.state,
        revision: documentRevision,
      };
    }
    const isQuery = method.startsWith('query.');
    // Reset the silence timeout on every agent command.
    if (agentSession.state === 'agent_running') {
      agentSession = touchSession(agentSession, Date.now());
    }
    // Modifying commands run in a short-lived session: begin if needed and
    // end right after applying, so no lock or banner persists between
    // commands. Read-only commands never begin a session.
    const readOnly = isQuery || method === 'render.png';
    const autoSession = !readOnly && !isLocked(agentSession);
    if (autoSession) startAgentSession();
    const doc = drawing;

    // Query commands (don't modify the document)
    if (method === 'query.listEntities') {
      return {
        ok: true,
        entities: commands.listEntities(doc, params as never),
        revision: documentRevision,
      };
    }
    if (method === 'query.getEntity') {
      const entity = commands.getEntity(doc, params.entityId as string);
      return entity
        ? { ok: true, entity, revision: documentRevision }
        : {
            ok: false,
            error: { code: 'ENTITY_NOT_FOUND', message: 'Entity not found' },
          };
    }
    if (method === 'query.getBounds') {
      return {
        ok: true,
        bounds: commands.getBounds(doc, params as never),
        revision: documentRevision,
      };
    }
    if (method === 'query.getDocumentInfo') {
      return {
        ok: true,
        ...commands.getDocumentInfo(doc),
        revision: documentRevision,
      };
    }
    if (method === 'query.measure') {
      return {
        ok: true,
        ...commands.measure(doc, params as never),
        revision: documentRevision,
      };
    }
    if (method === 'query.validate') {
      return {
        ok: true,
        ...commands.validate(doc),
        revision: documentRevision,
      };
    }
    if (method === 'query.getAnchors') {
      return {
        ok: true,
        anchors: commands.getAnchors(doc, params.entityId as string),
        revision: documentRevision,
      };
    }
    if (method === 'query.intersections') {
      return {
        ok: true,
        intersections: commands.intersections(doc, params as never),
        revision: documentRevision,
      };
    }
    if (method === 'query.snapPoints') {
      return {
        ok: true,
        snapPoints: commands.snapPoints(doc, params as never),
        revision: documentRevision,
      };
    }

    // Render
    if (method === 'render.png') {
      const dataUrl = sceneElement.toDataURL('image/png');
      const imageData = dataUrl.replace(/^data:image\/png;base64,/, '');
      return { ok: true, imageData, revision: documentRevision };
    }

    // Create commands.
    const createMap: Record<
      string,
      (doc: SnapCadDocument, p: never) => commands.CommandOutcome<unknown>
    > = {
      'entity.addLine': commands.addLine,
      'entity.addPolyline': commands.addPolyline,
      'entity.addRectangle': commands.addRectangle,
      'entity.addCircle': commands.addCircle,
      'entity.addEllipse': commands.addEllipse,
      'entity.addArc': commands.addArc,
      'layer.add': commands.addLayer,
    };
    if (method in createMap) {
      try {
        const result = createMap[method](doc, params as never);
        applyAgentResult(result);
        return trimCommandResult(result);
      } finally {
        if (autoSession) endAgentSessionHandler();
      }
    }

    // Edit commands
    const editMap: Record<
      string,
      (doc: SnapCadDocument, p: never) => commands.CommandOutcome<unknown>
    > = {
      'entity.move': commands.move,
      'entity.copy': commands.copy,
      'entity.rotate': commands.rotate,
      'entity.mirror': commands.mirror,
      'entity.scale': commands.scale,
      'entity.offset': commands.offset,
      'entity.delete': commands.remove,
      'entity.setLayer': commands.setLayer,
      'entity.linearDuplicate': commands.linearDuplicate,
      'entity.polarDuplicate': commands.polarDuplicate,
    };
    if (method in editMap) {
      try {
        const result = editMap[method](doc, params as never);
        applyAgentResult(result);
        return trimCommandResult(result);
      } finally {
        if (autoSession) endAgentSessionHandler();
      }
    }

    // Dimension commands
    const dimMap: Record<
      string,
      (doc: SnapCadDocument, p: never) => commands.CommandOutcome<unknown>
    > = {
      'dimension.addLinear': commands.addDimensionLinear,
      'dimension.addAligned': commands.addDimensionAligned,
      'dimension.addRadial': commands.addDimensionRadial,
      'dimension.addAngular': commands.addDimensionAngular,
      'dimension.addAuto': commands.addDimensionAuto,
      'dimension.setText': commands.setDimensionText,
      'dimension.setTolerance': commands.setDimensionTolerance,
    };
    if (method in dimMap) {
      try {
        const result = dimMap[method](doc, params as never);
        applyAgentResult(result);
        return trimCommandResult(result);
      } finally {
        if (autoSession) endAgentSessionHandler();
      }
    }

    if (autoSession) endAgentSessionHandler();
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: `Unknown method: ${method}` },
    };
  }
  function combinedBounds(entities: GeometryEntityData[]) {
    return entities.map(entityBounds).reduce(unionBounds, null);
  }
  function resetBaselineChain() {
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionBaselineCount = 0;
    dimensionPerpendicularBaselineId = null;
    dimensionOrdinateOffset = null;
  }
  function resetDimensionChain() {
    dimensionChainPoint = null;
    dimensionChainAnchor = null;
    dimensionChainOffset = null;
    dimensionChainCount = 0;
    dimensionChainDirection = null;
  }
  function resetTransientInteractionState() {
    transformBasePoint = null;
    scaleRefStart = null;
    stretchRefStart = null;
    gripDrag = null;
    balloonDrag = null;
    lastCreatedEntity = null;
    chainEntityIds = [];
    selectedEntityIds = [];
    selectedPoints = [];
    polygonPoints = [];
    polygonDoubleClickBlockedUntil = 0;
    eyeDropperSource = null;
    measureStart = null;
    pointsDrag = null;
    selectedDimensionIds = [];
    selectedHatchIds = [];
    selectedTextIds = [];
    closeTextDialog();
    symbolDialogOpen = false;
    symbolValues = null;
    operationActive = false;
    resetBaselineChain();
    resetDimensionChain();
    dimensionRadialTargetId = null;
    dimensionArcLengthTargetId = null;
    dimensionCenterLineTargetId = null;
    dimensionCenterLineThread = false;
    dimensionBalloonAnchor = null;
    dimensionArcLengthStartAngle = null;
    dimensionArcLengthMidAngle = null;
    dimensionArcLengthEndAngle = null;
    dimensionAngularLines = [];
    dimensionAutoTool = null;
    dimensionAutoStage = 'select';
    dimensionAutoFirstLineId = null;
    dimensionAutoIntent = null;
    hudValues = {};
    constructionGuidesSuppressed = false;
    guideSuppressionPosition = null;
    snapOverride = null;
    selectionMaskActive = false;
    extendFirst = null;
    cornerTrimFirst = null;
    chamferFirst = null;
    chamferDistance = null;
    angularChamferFirst = null;
    angularChamferDistance = null;
    angularChamferAngle = null;
    filletFirst = null;
    filletRadius = null;
    parallelSourceLine = null;
    tangentSourceA = null;
    tangentSourceB = null;
    scene.setSelectionFilter(null);
    cachedSnapSource = null;
    toolMachine.cancel();
    syncToolPointCount();
    if (isTransformTool(activeTool)) activeTool = 'select';
  }
  function applyDrawingSettings(settings: DrawingSettings) {
    gridSpacing = settings.gridSpacing;
    gridColor = settings.gridColor;
    gridSubdivisions = settings.gridSubdivisions ?? 1;
    nudgeDistance = settings.nudgeDistance ?? 1;
    hitRadiusPx = settings.hitRadiusPx ?? SNAP_RADIUS_PX;
    scene.setHitRadius(hitRadiusPx);
    percentPoint = settings.percentPoint;
    snapFilter = { ...settings.snapFilter };
    baseAnglesInput = settings.baseAngles;
    additionalAnglesInput = settings.additionalAngles;
    drawingDefaultLayerStyle = { ...settings.defaultLayerStyle };
  }
  function updateDrawingSettings(changes: Partial<DrawingSettings>) {
    if (isLocked(agentSession)) return;
    const next = normalizeDrawingSettings({ ...drawingSettings, ...changes });
    if (JSON.stringify(drawingSettings) === JSON.stringify(next)) return;
    const hitRadiusChanged = next.hitRadiusPx !== drawingSettings.hitRadiusPx;
    recordChange();
    drawing = { ...drawing, drawingSettings: next };
    applyDrawingSettings(next);
    scene.setDocument(drawing);
    if (hitRadiusChanged) {
      assistant.reset();
      overlay.resetAssistant();
      refreshAssistant();
    }
    syncGridPattern();
  }
  function updateDocumentUnits(units: UnitSystem) {
    if (isLocked(agentSession)) return;
    if (drawing.units === units) return;
    recordChange();
    drawing = convertDocumentUnits(drawing, units);
    const settings = normalizeDrawingSettings(
      drawing.drawingSettings ?? applicationDrawingSettings(),
    );
    drawing = { ...drawing, drawingSettings: settings };
    applyDrawingSettings(settings);
    scene.setDocument(drawing);
    scene.clearSelection();
    resetTransientInteractionState();
    resetPointerInteraction?.();
    overlay.resetAssistant();
    assistant.reset();
    syncGridPattern();
  }
  function updateDocumentPrecision(precision: number) {
    if (isLocked(agentSession)) return;
    if (!Number.isFinite(precision)) return;
    const next = Math.max(0, Math.min(12, Math.round(precision)));
    if (drawing.precision === next) return;
    recordChange();
    drawing = { ...drawing, precision: next };
    scene.setDocument(drawing);
  }
  function applicationDrawingSettings(): DrawingSettings {
    return normalizeDrawingSettings({
      ...drawingSettings,
      defaultLayerStyle,
    });
  }
  /** Shows another document and resets all transient tool, HUD and pointer state. */
  function applyDocument(next: SnapCadDocument, resetZoomHistory = false) {
    documentRevision += 1;
    const settings = normalizeDrawingSettings(
      next.drawingSettings ?? applicationDrawingSettings(),
    );
    drawing = { ...next, drawingSettings: settings };
    applyDrawingSettings(settings);
    scene.setDocument(drawing);
    if (resetZoomHistory) scene.camera.clearZoomHistory();
    syncViewportReadout();
    scene.clearSelection();
    resetTransientInteractionState();
    resetPointerInteraction?.();
    overlay.resetAssistant();
    assistant.reset();
  }
  function replaceDrawing(next: SnapCadDocument, resetHistory = false) {
    applyDocument(next, resetHistory);
    if (resetHistory) {
      documentHistory.clear();
      savedContent = serializeDocument(drawing);
      isDirty = false;
    }
    syncHistoryButtons();
  }
  function restoreDrawing(content: string) {
    applyDocument(parseDocument(content));
    isDirty = serializeDocument(drawing) !== savedContent;
  }
  function undo() {
    if (isLocked(agentSession)) return;
    const previous = documentHistory.undo(serializeDocument(drawing));
    if (!previous) return;
    restoreDrawing(previous);
    syncHistoryButtons();
  }
  function redo() {
    if (isLocked(agentSession)) return;
    const next = documentHistory.redo(serializeDocument(drawing));
    if (!next) return;
    restoreDrawing(next);
    syncHistoryButtons();
  }
  function confirmDiscardChanges() {
    if (isDirty) return globalThis.confirm(tr('statusMessage.discardChanges'));
    // New/Open also retires a stored recovery copy: ask before deleting it.
    if (recoveryDataExists)
      return globalThis.confirm(tr('recovery.discardConfirm'));
    return true;
  }
  function updateLayer(id: string, changes: Partial<LayerData>) {
    if (isLocked(agentSession)) return;
    const target = drawing.layers.find((layer) => layer.id === id);
    if (
      !target ||
      !Object.entries(changes).some(
        ([key, value]) => target[key as keyof typeof target] !== value,
      )
    )
      return;
    recordChange();
    drawing.layers = drawing.layers.map((layer) =>
      layer.id === id ? { ...layer, ...changes } : layer,
    );
    if (id === drawing.activeLayerId && changes.locked) {
      const unlocked = drawing.layers.find(
        (layer) => !layer.locked && layer.visible,
      );
      if (unlocked) drawing.activeLayerId = unlocked.id;
    }
    if (id === drawing.activeLayerId && changes.visible === false) {
      const visible = drawing.layers.find(
        (layer) => !layer.locked && layer.visible,
      );
      if (visible) drawing.activeLayerId = visible.id;
    }
    scene.setDocument(drawing);
    scene.setSelectedIds(scene.getSelectedIds());
    syncSelectionFromScene();
  }
  function beginLayerRename(event: MouseEvent, layer: LayerData) {
    event.stopPropagation();
    editingLayerId = layer.id;
    layerNameDraft = layer.name;
  }
  function finishLayerRename(layer: LayerData, commit: boolean) {
    const name = layerNameDraft.trim();
    if (commit && name && name !== layer.name) updateLayer(layer.id, { name });
    editingLayerId = null;
  }
  function setActiveLayer(id: string, markDirty = true) {
    // Manual changes are locked during agent sessions; the selection-driven
    // caller checks the lock itself (see the selection $effect).
    if (markDirty && isLocked(agentSession)) return;
    const target = drawing.layers.find((layer) => layer.id === id);
    if (
      id === drawing.activeLayerId ||
      !target ||
      target.locked ||
      !target.visible
    )
      return;
    // View state only: the canvas neither renders nor indexes by active layer,
    // so serializing the document or re-rendering would just cause lag.
    // No undo entry by design (recordChange serializes the whole document).
    // Manual changes mark dirty so closing without saving warns about the lost
    // layer; selection-driven changes stay view-only.
    drawing.activeLayerId = id;
    if (markDirty) isDirty = true;
  }
  function openLayerGroups() {
    layerGroupsOpen = true;
    const first = drawing.layerGroups?.[0] ?? null;
    selectedGroupId = first?.id ?? null;
    groupNameDraft = first?.name ?? '';
  }
  function selectLayerGroup(id: string) {
    selectedGroupId = id;
    groupNameDraft =
      drawing.layerGroups?.find((group) => group.id === id)?.name ?? '';
  }
  function createLayerGroupAction() {
    if (isLocked(agentSession)) return;
    const group = createLayerGroup(
      drawing.layers,
      drawing.activeLayerId,
      drawing.layerGroups ?? [],
      tr('layerGroups.defaultName'),
      createId(),
    );
    if (!group) return;
    recordChange();
    drawing.layerGroups = [...(drawing.layerGroups ?? []), group];
    selectedGroupId = group.id;
    groupNameDraft = group.name;
  }
  function deleteLayerGroupAction() {
    if (isLocked(agentSession)) return;
    const groups = drawing.layerGroups ?? [];
    const index = groups.findIndex((group) => group.id === selectedGroupId);
    if (index < 0) return;
    recordChange();
    const remaining = groups.filter((group) => group.id !== selectedGroupId);
    drawing.layerGroups = remaining;
    const next = remaining[Math.min(index, remaining.length - 1)] ?? null;
    selectedGroupId = next?.id ?? null;
    groupNameDraft = next?.name ?? '';
  }
  function renameLayerGroupAction() {
    if (isLocked(agentSession)) return;
    const name = groupNameDraft.trim();
    const groups = drawing.layerGroups ?? [];
    const target = groups.find((group) => group.id === selectedGroupId);
    if (!target || !name || name === target.name) return;
    recordChange();
    drawing.layerGroups = groups.map((group) =>
      group.id === target.id ? { ...group, name } : group,
    );
  }
  function setLayerGroupAction() {
    if (isLocked(agentSession)) return;
    const group = (drawing.layerGroups ?? []).find(
      (candidate) => candidate.id === selectedGroupId,
    );
    if (!group) return;
    // No-op applies create no history entry, like the draw-order operations.
    if (layerGroupMatches(group, drawing.layers, drawing.activeLayerId)) return;
    const applied = applyLayerGroup(
      group,
      drawing.layers,
      drawing.activeLayerId,
    );
    recordChange();
    drawing.layers = applied.layers;
    drawing.activeLayerId = applied.activeLayerId;
    scene.setDocument(drawing);
    scene.setSelectedIds(scene.getSelectedIds());
    syncSelectionFromScene();
  }
  function toggleGroupLayerVisibility(layerId: string) {
    if (isLocked(agentSession)) return;
    const groups = drawing.layerGroups ?? [];
    const target = groups.find((group) => group.id === selectedGroupId);
    if (!target) return;
    recordChange();
    drawing.layerGroups = groups.map((group) =>
      group.id === target.id
        ? {
            ...group,
            visible: {
              ...group.visible,
              [layerId]: !effectiveGroupVisibility(group, layerId),
            },
          }
        : group,
    );
  }
  function setGroupWorkLayer(layerId: string) {
    if (isLocked(agentSession)) return;
    const groups = drawing.layerGroups ?? [];
    const target = groups.find((group) => group.id === selectedGroupId);
    if (!target || target.workLayerId === layerId) return;
    recordChange();
    drawing.layerGroups = groups.map((group) =>
      group.id === target.id ? { ...group, workLayerId: layerId } : group,
    );
  }
  function addLayer() {
    if (isLocked(agentSession)) return;
    const id = createId();
    const layer = {
      ...createDefaultLayer(id),
      name: `${tr('layers.defaultName')} ${drawing.layers.length + 1}`,
      ...drawingDefaultLayerStyle,
    };
    recordChange();
    drawing.layers = [...drawing.layers, layer];
    drawing.activeLayerId = id;
    scene.setDocument(drawing);
  }
  function deleteLayer(id: string) {
    if (isLocked(agentSession)) return;
    if (
      drawing.entities.some(
        (entity) => entity.layerId === id && entity.locked,
      ) ||
      drawing.dimensions.some(
        (dimension) => dimension.layerId === id && dimension.locked,
      ) ||
      (drawing.hatches ?? []).some(
        (hatch) => hatch.layerId === id && hatch.locked,
      ) ||
      (drawing.texts ?? []).some((text) => text.layerId === id && text.locked)
    ) {
      setStatusMessage(tr('statusMessage.entityLocked'));
      return;
    }
    const next = removeLayer(drawing, id);
    if (!next) return;
    recordChange();
    const entitiesBefore = drawing.entities;
    drawing = next;
    pruneOrphanedHatches();
    pruneOrphanedDimensions(entitiesBefore);
    scene.setDocument(drawing);
    scene.setSelectedIds(scene.getSelectedIds());
    syncSelectionFromScene();
  }
  function moveSelectionToLayer(layerId: string) {
    if (isLocked(agentSession)) return;
    if (rejectLockedSelection({ dimensions: true, hatches: true, texts: true }))
      return;
    const target = drawing.layers.find((layer) => layer.id === layerId);
    if (!target || target.locked || !target.visible) return;
    const entityIds = new Set(selectedEntityIds);
    const dimensionIds = new Set(selectedDimensionIds);
    const hatchIds = new Set(selectedHatchIds);
    const textIds = new Set(selectedTextIds);
    if (
      entityIds.size === 0 &&
      dimensionIds.size === 0 &&
      hatchIds.size === 0 &&
      textIds.size === 0
    )
      return;
    const next = reassignToLayer(
      drawing,
      entityIds,
      dimensionIds,
      hatchIds,
      layerId,
      textIds,
    );
    if (next === drawing) return;
    recordChange();
    drawing = next;
    scene.setDocument(drawing);
    scene.setSelectedIds(scene.getSelectedIds());
    syncSelectionFromScene();
  }
  let layerObjectCounts = $derived.by(() => {
    const counts: Record<string, number> = {};
    if (!layersOpen) return counts;
    for (const item of [
      ...drawing.entities,
      ...drawing.dimensions,
      ...(drawing.hatches ?? []),
      ...(drawing.texts ?? []),
    ])
      counts[item.layerId] = (counts[item.layerId] ?? 0) + 1;
    return counts;
  });
  function selectionLayerLabel(): string {
    const layerIds = new Set<string>();
    for (const id of selectedEntityIds) {
      const entity = drawing.entities.find((candidate) => candidate.id === id);
      if (entity) layerIds.add(entity.layerId);
    }
    for (const id of selectedDimensionIds) {
      const dimension = drawing.dimensions.find(
        (candidate) => candidate.id === id,
      );
      if (dimension) layerIds.add(dimension.layerId);
    }
    for (const id of selectedHatchIds) {
      const hatch = (drawing.hatches ?? []).find(
        (candidate) => candidate.id === id,
      );
      if (hatch) layerIds.add(hatch.layerId);
    }
    for (const id of selectedTextIds) {
      const text = (drawing.texts ?? []).find(
        (candidate) => candidate.id === id,
      );
      if (text) layerIds.add(text.layerId);
    }
    if (layerIds.size === 0) return '—';
    if (layerIds.size > 1) return tr('layers.mixed');
    return (
      drawing.layers.find((layer) => layer.id === [...layerIds][0]!)?.name ??
      '—'
    );
  }

  type ZOrderFunction = <T extends { id: string }>(
    items: readonly T[],
    ids: ReadonlySet<string>,
  ) => T[];
  function reorderSelection(reorder: ZOrderFunction) {
    if (isLocked(agentSession)) return;
    if (rejectLockedSelection({ dimensions: true })) return;
    if (selectedEntityIds.length === 0 && selectedDimensionIds.length === 0)
      return;
    const entities = reorder(drawing.entities, new Set(selectedEntityIds));
    const dimensions = reorder(
      drawing.dimensions,
      new Set(selectedDimensionIds),
    );
    if (
      entities.every((entity, index) => entity === drawing.entities[index]) &&
      dimensions.every(
        (dimension, index) => dimension === drawing.dimensions[index],
      )
    )
      return;
    recordChange();
    drawing.entities = entities;
    drawing.dimensions = dimensions;
    scene.setDocument(drawing);
  }
  function bringSelectionToFront() {
    reorderSelection(bringToFront);
  }
  function sendSelectionToBack() {
    reorderSelection(sendToBack);
  }
  function bringSelectionForward() {
    reorderSelection(bringForward);
  }
  function sendSelectionBackward() {
    reorderSelection(sendBackward);
  }
  function moveLayer(id: string, offset: number) {
    if (isLocked(agentSession)) return;
    const next = reorderLayer(drawing, id, offset);
    if (!next) return;
    recordChange();
    drawing = next;
    scene.setDocument(drawing);
  }
  function closeTextDialog(): void {
    textDialogOpen = false;
    textDialogEditId = null;
    textDialogInitial = null;
  }

  function openTextCreation(position: Point2D): void {
    if (isLocked(agentSession)) return;
    textDialogPosition = { ...position };
    textDialogEditId = null;
    textDialogInitial = null;
    textDialogOpen = true;
  }

  function openTextEditor(id: string): void {
    const text = drawing.texts?.find((candidate) => candidate.id === id);
    if (!text || isLocked(agentSession)) return;
    const layer = layerMap.get(text.layerId);
    if (text.locked || !layer?.visible || layer.locked) {
      setStatusMessage(tr('statusMessage.entityLocked'));
      return;
    }
    scene.clearSelection();
    selectedEntityIds = [];
    selectedDimensionIds = [];
    selectedHatchIds = [];
    selectedTextIds = [id];
    selectedPoints = [];
    textDialogPosition = { ...text.position };
    textDialogEditId = id;
    textDialogInitial = {
      text: text.text,
      height: text.height,
      rotationDeg: Number((((text.rotation ?? 0) * 180) / Math.PI).toFixed(12)),
    };
    textDialogOpen = true;
  }

  function applyTextDialog(values: TextDialogValues): void {
    if (isLocked(agentSession)) return;
    const rotation = (values.rotationDeg * Math.PI) / 180;
    if (textDialogEditId) {
      const id = textDialogEditId;
      const current = drawing.texts?.find((candidate) => candidate.id === id);
      const layer = current ? layerMap.get(current.layerId) : undefined;
      if (!current || current.locked || !layer?.visible || layer.locked) {
        setStatusMessage(tr('statusMessage.entityLocked'));
        return;
      }
      if (
        current.text === values.text &&
        current.height === values.height &&
        Math.abs((current.rotation ?? 0) - rotation) <= 1e-12
      ) {
        closeTextDialog();
        return;
      }
      recordChange();
      drawing.texts = (drawing.texts ?? []).map((candidate) =>
        candidate.id === id
          ? {
              ...candidate,
              text: values.text,
              height: values.height,
              rotation,
            }
          : candidate,
      );
    } else {
      const layer = layerMap.get(drawing.activeLayerId);
      if (!layer?.visible || layer.locked) {
        setStatusMessage(tr('statusMessage.activeLayerUnavailable'));
        return;
      }
      const text: TextEntityData = {
        id: createId(),
        layerId: drawing.activeLayerId,
        type: 'text',
        position: { ...textDialogPosition },
        text: values.text,
        height: values.height,
        rotation,
      };
      recordChange();
      drawing.texts = [...(drawing.texts ?? []), text];
    }
    lastTextHeightMm = values.height * MM_PER_UNIT[drawing.units];
    scene.setDocument(drawing);
    closeTextDialog();
  }

  function closeSymbolDialog(): void {
    symbolDialogOpen = false;
  }

  function openSymbolDialog(): void {
    if (isLocked(agentSession)) return;
    symbolValues = null;
    symbolDialogOpen = true;
  }

  function applySymbolDialog(values: SymbolDialogValues): void {
    if (isLocked(agentSession)) return;
    symbolValues = values;
    closeSymbolDialog();
    setStatusMessage(tr('statusMessage.symbolPlace'));
  }

  function placeSymbol(position: Point2D): void {
    if (isLocked(agentSession)) return;
    const values = symbolValues;
    if (!values) {
      openSymbolDialog();
      return;
    }
    const layer = layerMap.get(drawing.activeLayerId);
    if (!layer?.visible || layer.locked) {
      setStatusMessage(tr('statusMessage.activeLayerUnavailable'));
      return;
    }
    const entities = createSymbolEntities(
      values.kind,
      position,
      values.width,
      (values.rotationDeg * Math.PI) / 180,
      drawing.activeLayerId,
      createId,
    );
    if (!entities) {
      setStatusMessage(tr('symbolDialog.invalidValues'));
      openSymbolDialog();
      return;
    }
    recordChange();
    drawing.entities = [...drawing.entities, ...entities];
    selectedEntityIds = entities.map((entity) => entity.id);
    selectedDimensionIds = [];
    selectedHatchIds = [];
    selectedTextIds = [];
    selectedPoints = [];
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    setStatusMessage(tr('statusMessage.symbolDone'));
  }

  function chooseTool(tool: ActiveTool) {
    if (isLocked(agentSession) && tool !== 'select') return;
    // Graphite "Sizing an Object with the Move Tool": a points-only selection
    // (no entity selected) keeps its points when Move is activated.
    const pointSizing =
      tool === 'move' &&
      selectedEntityIds.length === 0 &&
      selectedPointsEditable();
    if (isTransformTool(tool) && !pointSizing) {
      const moveTool = tool === 'move' || tool === 'copy';
      if (selectedTextIds.length > 0 && !moveTool) {
        setStatusMessage(tr('statusMessage.textTransformUnsupported'));
        return;
      }
      const allowed = moveTool
        ? canMoveSelection(tool === 'copy')
        : canTransformSelection();
      if (!allowed) return;
    }
    activeTool = tool;
    tangentSourceA = null;
    tangentSourceB = null;
    gripDrag = null;
    balloonDrag = null;
    pointsDrag = null;
    if (tool !== 'move') selectedPoints = [];
    chainEntityIds = [];
    polygonPoints = [];
    polygonDoubleClickBlockedUntil = 0;
    eyeDropperSource = null;
    measureStart = null;
    if (wakeTimer) {
      clearTimeout(wakeTimer);
      wakeTimer = undefined;
    }
    constructionGuidesSuppressed = false;
    guideSuppressionPosition = null;
    operationActive = false;
    transformBasePoint = null;
    scaleRefStart = null;
    stretchRefStart = null;
    resetBaselineChain();
    resetDimensionChain();
    dimensionRadialTargetId = null;
    dimensionArcLengthTargetId = null;
    dimensionCenterLineTargetId = null;
    dimensionCenterLineThread = false;
    dimensionBalloonAnchor = null;
    dimensionArcLengthStartAngle = null;
    dimensionArcLengthMidAngle = null;
    dimensionArcLengthEndAngle = null;
    dimensionAngularLines = [];
    dimensionAutoTool = null;
    dimensionAutoStage = 'select';
    dimensionAutoFirstLineId = null;
    dimensionAutoIntent = null;
    hudValues = {};
    snapOverride = null;
    parallelSourceLine = null;
    extendFirst = null;
    cornerTrimFirst = null;
    chamferFirst = null;
    chamferDistance = null;
    angularChamferFirst = null;
    angularChamferDistance = null;
    angularChamferAngle = null;
    filletFirst = null;
    filletRadius = null;
    if (isDrawingTool(tool)) toolMachine.setTool(tool as DrawingTool);
    toolMachine.cancel();
    syncToolPointCount();
    if (scene && overlay)
      overlay.drawAssistant(
        scene.camera,
        [],
        [],
        null,
        null,
        hitRadiusPx,
        assistantReleaseRadiusPx,
        null,
        undefined,
        null,
        displayedGrips(),
      );
    if (tool === 'symbol') openSymbolDialog();
    else {
      symbolDialogOpen = false;
      symbolValues = null;
    }
  }

  function createId() {
    return (
      globalThis.crypto?.randomUUID?.() ??
      `entity-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );
  }
  function canEditSelection(allowLocked: boolean): boolean {
    return (
      selectedEntityIds.length > 0 &&
      selectedEntityIds.every((id) => {
        const entity = entityMap.get(id);
        const layer = entity ? layerMap.get(entity.layerId) : undefined;
        return (
          !!entity &&
          !!layer?.visible &&
          !layer.locked &&
          (allowLocked || !entity.locked)
        );
      })
    );
  }
  function canEditTexts(allowLocked: boolean): boolean {
    return selectedTextIds.every((id) => {
      const text = drawing.texts?.find((candidate) => candidate.id === id);
      const layer = text ? layerMap.get(text.layerId) : undefined;
      return (
        !!text &&
        !!layer?.visible &&
        !layer.locked &&
        (allowLocked || !text.locked)
      );
    });
  }
  /** Move/Copy also accept annotations; the other transforms remain geometry-only. */
  function canMoveSelection(allowLocked: boolean): boolean {
    return (
      (selectedEntityIds.length > 0 || selectedTextIds.length > 0) &&
      (selectedEntityIds.length === 0 || canEditSelection(allowLocked)) &&
      canEditTexts(allowLocked)
    );
  }
  function canTransformSelection(): boolean {
    return selectedTextIds.length === 0 && canEditSelection(false);
  }
  function canCopySelection(): boolean {
    return selectedTextIds.length === 0 && canEditSelection(true);
  }
  function rejectLockedEntity(
    entity: GeometryEntityData | null | undefined,
  ): boolean {
    if (!entity?.locked) return false;
    setStatusMessage(tr('statusMessage.entityLocked'));
    return true;
  }
  function selectionHasLockedEntity(): boolean {
    return selectedEntityIds.some((id) => entityMap.get(id)?.locked);
  }
  function selectionHasLockedDimension(): boolean {
    return selectedDimensionIds.some(
      (id) =>
        drawing.dimensions.find((dimension) => dimension.id === id)?.locked ===
        true,
    );
  }
  function selectionHasLockedHatch(): boolean {
    return selectedHatchIds.some(
      (id) =>
        (drawing.hatches ?? []).find((hatch) => hatch.id === id)?.locked ===
        true,
    );
  }
  function selectionHasLockedText(): boolean {
    return selectedTextIds.some(
      (id) => drawing.texts?.find((text) => text.id === id)?.locked === true,
    );
  }
  function rejectLockedSelection(
    include: { dimensions?: boolean; hatches?: boolean; texts?: boolean } = {},
  ): boolean {
    const locked =
      selectionHasLockedEntity() ||
      (include.dimensions === true && selectionHasLockedDimension()) ||
      (include.hatches === true && selectionHasLockedHatch()) ||
      (include.texts === true && selectionHasLockedText());
    if (!locked) return false;
    setStatusMessage(tr('statusMessage.entityLocked'));
    return true;
  }

  function parsedBaseAngles(): number[] {
    return parseConstructionAngles(baseAnglesInput) ?? [0, Math.PI / 2];
  }
  function parsedAdditionalAngles(): number[] {
    return (
      parseConstructionAngles(additionalAnglesInput) ?? [
        Math.PI / 4,
        -Math.PI / 4,
      ]
    );
  }
  function viewportDiagonalExtent(): number {
    const { width, height } = scene.camera.viewportSize;
    return Math.hypot(width, height) / scene.camera.scale;
  }
  function ensureConstructionLayer(): void {
    if (!drawing.layers.some((layer) => layer.id === CONSTRUCTION_LAYER_ID)) {
      drawing.layers = [
        ...drawing.layers,
        {
          id: CONSTRUCTION_LAYER_ID,
          name: tr('shortcuts.construction'),
          color: '#66d9bd',
          lineWidth: 1,
          lineStyle: 'center',
          visible: true,
          locked: true,
        },
      ];
    }
  }
  function addConstructionLine(
    point: { x: number; y: number },
    angleRadians: number,
  ): void {
    if (isLocked(agentSession)) return;
    recordChange();
    ensureConstructionLayer();
    const entity = constructionLineEntity(
      point,
      angleRadians,
      viewportDiagonalExtent(),
      CONSTRUCTION_LAYER_ID,
      createId(),
    );
    drawing.entities = [...drawing.entities, entity];
    scene.setDocument(drawing);
  }
  function createConstructionAtCursor(): void {
    if (isLocked(agentSession)) return;
    const point = { ...cursorPosition };
    recordChange();
    ensureConstructionLayer();
    const extent = viewportDiagonalExtent();
    const entities = parsedBaseAngles().map((angle) =>
      constructionLineEntity(
        point,
        angle,
        extent,
        CONSTRUCTION_LAYER_ID,
        createId(),
      ),
    );
    drawing.entities = [...drawing.entities, ...entities];
    scene.setDocument(drawing);
  }
  function deleteConstructions(): void {
    if (isLocked(agentSession)) return;
    if (
      !drawing.entities.some(
        (entity) => entity.layerId === CONSTRUCTION_LAYER_ID,
      )
    )
      return;
    recordChange();
    const entitiesBefore = drawing.entities;
    drawing.entities = drawing.entities.filter(
      (entity) => entity.layerId !== CONSTRUCTION_LAYER_ID,
    );
    pruneOrphanedHatches();
    pruneOrphanedDimensions(entitiesBefore);
    selectedEntityIds = selectedEntityIds.filter((id) => {
      const entity = drawing.entities.find((candidate) => candidate.id === id);
      return !!entity && entity.layerId !== CONSTRUCTION_LAYER_ID;
    });
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
  }
  function effectiveEntityColor(
    entity: GeometryEntityData | HatchEntityData,
  ): string {
    const layer = drawing.layers.find(
      (candidate) => candidate.id === entity.layerId,
    );
    return entity.color && entity.color !== 'BY_LAYER'
      ? entity.color
      : (layer?.color ?? '#e2e8f0');
  }
  function selectionMaskPredicate():
    ((entity: GeometryEntityData | HatchEntityData) => boolean) | null {
    if (!selectionMaskActive) return null;
    return (entity) => {
      if (maskTypes[entity.type] === false) return false;
      if (maskLayers[entity.layerId] === false) return false;
      if (maskColors[effectiveEntityColor(entity)] === false) return false;
      return true;
    };
  }
  function applySelectionMask(): void {
    selectionMaskActive = true;
    const predicate = selectionMaskPredicate();
    scene.setSelectionFilter(predicate);
    selectedEntityIds = selectedEntityIds.filter((id) => {
      const entity = drawing.entities.find((candidate) => candidate.id === id);
      return !!entity && (!predicate || predicate(entity));
    });
    selectedPoints = [];
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    cachedSnapSource = null;
    selectionMaskSnapshot = null;
    selectionMaskOpen = false;
  }
  function clearSelectionMask(): void {
    selectionMaskActive = false;
    scene.setSelectionFilter(null);
    cachedSnapSource = null;
    selectionMaskSnapshot = null;
    selectionMaskOpen = false;
  }
  function closeSelectionMaskDialog(): void {
    const snapshot = selectionMaskSnapshot;
    if (snapshot) {
      maskTypes = snapshot.types;
      maskLayers = snapshot.layers;
      maskColors = snapshot.colors;
    }
    selectionMaskSnapshot = null;
    selectionMaskOpen = false;
  }
  function openSelectionMaskDialog(): void {
    contextMenu = null;
    selectionMaskSnapshot = {
      types: { ...maskTypes },
      layers: { ...maskLayers },
      colors: { ...maskColors },
    };
    const layerIds = new Set(drawing.layers.map((layer) => layer.id));
    maskLayers = Object.fromEntries(
      [...layerIds].map((id) => [id, maskLayers[id] !== false]),
    );
    const colors = new Set([
      ...drawing.entities.map((entity) => effectiveEntityColor(entity)),
      ...(drawing.hatches ?? []).map((hatch) => effectiveEntityColor(hatch)),
    ]);
    maskColors = Object.fromEntries(
      [...colors].map((color) => [color, maskColors[color] !== false]),
    );
    selectionMaskOpen = true;
  }

  function syncSelectionFromScene() {
    selectedEntityIds = scene.getSelectedIds();
    selectedPoints = [];
    selectedDimensionIds = selectedDimensionIds.filter((id) => {
      const dimension = drawing.dimensions.find(
        (candidate) => candidate.id === id,
      );
      const layer = drawing.layers.find(
        (candidate) => candidate.id === dimension?.layerId,
      );
      return (
        !!dimension &&
        !!layer?.visible &&
        !layer.locked &&
        (dimension.lineStyle ?? layer.lineStyle) !== 'hidden'
      );
    });
    selectedHatchIds = selectedHatchIds.filter((id) => {
      const hatch = (drawing.hatches ?? []).find(
        (candidate) => candidate.id === id,
      );
      return !!hatch && isHatchSelectable(hatch, drawing);
    });
    selectedTextIds = selectedTextIds.filter((id) => {
      const text = (drawing.texts ?? []).find(
        (candidate) => candidate.id === id,
      );
      return !!text && isTextSelectable(text, drawing);
    });
  }

  function selectAllEntities() {
    const predicate = selectionMaskPredicate();
    const selectableIds = drawing.entities
      .filter((entity) => {
        const layer = drawing.layers.find(
          (candidate) => candidate.id === entity.layerId,
        );
        return (
          !!layer?.visible && !layer.locked && (!predicate || predicate(entity))
        );
      })
      .map((entity) => entity.id);
    scene.setSelectedIds(selectableIds);
    selectedDimensionIds = selectionMaskActive
      ? []
      : selectableDimensionIds(drawing.dimensions, drawing);
    selectedHatchIds = selectionMaskActive
      ? []
      : selectableHatchIds(drawing.hatches ?? [], drawing);
    selectedTextIds = selectionMaskActive
      ? []
      : selectableTextIds(drawing.texts ?? [], drawing);
    selectedPoints = [];
    syncSelectionFromScene();
  }

  function clearTransformState() {
    transformBasePoint = null;
    scaleRefStart = null;
    stretchRefStart = null;
    operationActive = false;
    hudValues = {};
    assistant.clearWakePoints();
    overlay.drawAssistant(
      scene.camera,
      [],
      [],
      null,
      null,
      hitRadiusPx,
      assistantReleaseRadiusPx,
      null,
      undefined,
      null,
      displayedGrips(),
    );
  }

  /** True when every selected point sits on an editable entity (visible, unlocked layer, no entity lock). */
  function selectedPointsEditable(): boolean {
    if (selectedPoints.length === 0) return false;
    return selectedPoints.every((selected) => {
      const entity = entityMap.get(selected.entityId);
      const layer = entity ? layerMap.get(entity.layerId) : undefined;
      return !!entity && !!layer?.visible && !layer.locked && !entity.locked;
    });
  }

  /**
   * Moves the selected points by `delta` as one undo step (Graphite "Sizing an
   * Object with the Move Tool"). Atomic: an unsupported point set moves
   * nothing. Smart walls re-resolve through the shared replace path.
   */
  function moveSelectedPointsBy(delta: { x: number; y: number }): void {
    if (isLocked(agentSession)) return;
    const byEntity = new Map<
      string,
      { entity: GeometryEntityData; indices: number[] }
    >();
    for (const selected of selectedPoints) {
      const entity = entityMap.get(selected.entityId);
      if (!entity) continue;
      const group = byEntity.get(selected.entityId) ?? {
        entity,
        indices: [],
      };
      group.indices.push(selected.index);
      byEntity.set(selected.entityId, group);
    }
    const updates: {
      entityId: string;
      entity: GeometryEntityData;
      wall: boolean;
    }[] = [];
    for (const group of byEntity.values()) {
      const updated = moveEntityPoints(group.entity, group.indices, delta);
      if (!updated) {
        setStatusMessage(tr('statusMessage.pointsUnsupported'));
        return;
      }
      updates.push({
        entityId: group.entity.id,
        entity: updated,
        wall: isSmartWall(group.entity),
      });
    }
    if (updates.length === 0) return;
    if (updates.some((update) => update.wall)) {
      const outcome = commands.applySmartWallEdit(
        drawing,
        {
          kind: 'replace',
          replacements: updates.map((update) => ({
            entityId: update.entityId,
            entity: update.entity,
          })),
        },
        createId,
        WALL_MERGE_TOLERANCE_PX / scene.camera.scale,
      );
      if (!outcome.ok) {
        setStatusMessage(
          tr(
            outcome.error.code === 'WALL_AMBIGUOUS_SOURCE'
              ? 'statusMessage.wallEditAmbiguous'
              : 'statusMessage.wallEditNonCanonical',
          ),
        );
        return;
      }
      recordChange();
      drawing = outcome.document;
      scene.setDocument(drawing);
      // Resolution may retire merged or absorbed entity ids.
      const existingIds = new Set(drawing.entities.map((entity) => entity.id));
      selectedPoints = selectedPoints.filter((selected) =>
        existingIds.has(selected.entityId),
      );
    } else {
      const byId = new Map(
        updates.map((update) => [update.entityId, update.entity]),
      );
      recordChange();
      drawing.entities = drawing.entities.map(
        (entity) => byId.get(entity.id) ?? entity,
      );
      scene.setDocument(drawing);
    }
  }

  function transformSelectedTo(
    target: Point2D,
    copyMode = activeTool === 'copy',
  ) {
    if (isLocked(agentSession)) return;
    // Points-only selection: Move sizes the selected points, not entities.
    if (!copyMode && pointSizingActive()) {
      if (!transformBasePoint) {
        clearTransformState();
        return;
      }
      const delta = {
        x: target.x - transformBasePoint.x,
        y: target.y - transformBasePoint.y,
      };
      if (Math.hypot(delta.x, delta.y) >= 1e-10) moveSelectedPointsBy(delta);
      clearTransformState();
      return;
    }
    if (!transformBasePoint || !canMoveSelection(copyMode)) {
      clearTransformState();
      return;
    }
    const delta = {
      x: target.x - transformBasePoint.x,
      y: target.y - transformBasePoint.y,
    };
    if (Math.hypot(delta.x, delta.y) < 1e-10) {
      clearTransformState();
      return;
    }
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter((entity) => ids.has(entity.id));
    const textIds = new Set(selectedTextIds);
    const selectedTexts = (drawing.texts ?? []).filter((text) =>
      textIds.has(text.id),
    );
    if (copyMode) {
      const copies = cloneEntities(selected, delta, createId);
      const groupIds = new Map<string, string>();
      selected.forEach((entity, index) => {
        const groupId = copies[index]?.groupId;
        if (entity.groupId && groupId) groupIds.set(entity.groupId, groupId);
      });
      const textCopies = selectedTexts.map((text) => {
        let groupId = text.groupId;
        if (groupId) {
          const mapped = groupIds.get(groupId) ?? createId();
          groupIds.set(groupId, mapped);
          groupId = mapped;
        }
        return translateText(text, delta, createId(), groupId);
      });
      const outcome = commands.applySmartWallInsert(
        drawing,
        copies,
        createId,
        WALL_MERGE_TOLERANCE_PX / scene.camera.scale,
      );
      if (!outcome.ok) {
        setStatusMessage(tr('statusMessage.invalidInput'));
        clearTransformState();
        return;
      }
      recordChange();
      drawing = outcome.document;
      if (textCopies.length > 0)
        drawing.texts = [...(drawing.texts ?? []), ...textCopies];
      selectedEntityIds = copies
        .map((entity) => entity.id)
        .filter((id) => drawing.entities.some((entity) => entity.id === id));
      selectedDimensionIds = [];
      selectedHatchIds = [];
      selectedTextIds = textCopies.map((text) => text.id);
      selectedPoints = [];
      scene.setDocument(drawing);
      scene.setSelectedIds(selectedEntityIds);
    } else {
      // Moves re-resolve smart walls through the shared core path (same as
      // the agent move command); unedited neighbors keep their priority.
      const outcome = commands.applySmartWallEdit(
        drawing,
        { kind: 'translate', entityIds: [...ids], delta },
        createId,
        WALL_MERGE_TOLERANCE_PX / scene.camera.scale,
      );
      if (!outcome.ok) {
        setStatusMessage(tr('statusMessage.invalidInput'));
        clearTransformState();
        return;
      }
      recordChange();
      drawing = outcome.document;
      if (textIds.size > 0)
        drawing.texts = (drawing.texts ?? []).map((text) =>
          textIds.has(text.id) ? translateText(text, delta) : text,
        );
      scene.setDocument(drawing);
    }
    syncSelectionFromScene();
    // Resolution may retire merged or absorbed entity ids.
    const existingIds = new Set(drawing.entities.map((entity) => entity.id));
    selectedEntityIds = selectedEntityIds.filter((id) => existingIds.has(id));
    scene.setSelectedIds(selectedEntityIds);
    clearTransformState();
  }

  // Shared commit for rotate/mirror/scale: replace in place or append clones (fresh IDs, remapped groups).
  // Rotate/mirror re-resolve smart walls through the shared core path (same as
  // the agent commands, with the camera-based touch tolerance); copies resolve
  // like newly inserted walls. Scale keeps its documented limit (no resolution).
  function applyEntityTransform(
    transform: (entity: GeometryEntityData) => GeometryEntityData,
    copyMode: boolean,
    resolveWalls = false,
  ) {
    if (isLocked(agentSession)) return;
    if (!(copyMode ? canCopySelection() : canTransformSelection())) {
      clearTransformState();
      return;
    }
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter((entity) => ids.has(entity.id));
    const touchTolerance = WALL_MERGE_TOLERANCE_PX / scene.camera.scale;
    if (copyMode) {
      // Clones get fresh ids and fresh sources from their current geometry.
      const copies = cloneEntities(selected, { x: 0, y: 0 }, createId).map(
        transform,
      );
      if (resolveWalls) {
        const outcome = commands.applySmartWallInsert(
          drawing,
          copies,
          createId,
          touchTolerance,
        );
        if (!outcome.ok) {
          setStatusMessage(tr('statusMessage.invalidInput'));
          clearTransformState();
          return;
        }
        recordChange();
        drawing = outcome.document;
        selectedEntityIds = copies
          .map((entity) => entity.id)
          .filter((id) => drawing.entities.some((entity) => entity.id === id));
      } else {
        recordChange();
        drawing.entities = [...drawing.entities, ...copies];
        selectedEntityIds = copies.map((entity) => entity.id);
      }
      selectedDimensionIds = [];
      selectedHatchIds = [];
      selectedPoints = [];
      scene.setDocument(drawing);
      scene.setSelectedIds(selectedEntityIds);
    } else if (resolveWalls) {
      const outcome = commands.applySmartWallEdit(
        drawing,
        { kind: 'transform', entityIds: [...ids], transform },
        createId,
        touchTolerance,
      );
      if (!outcome.ok) {
        setStatusMessage(tr('statusMessage.invalidInput'));
        clearTransformState();
        return;
      }
      recordChange();
      drawing = outcome.document;
      scene.setDocument(drawing);
      // Resolution may retire merged or absorbed entity ids.
      const existingIds = new Set(drawing.entities.map((entity) => entity.id));
      selectedEntityIds = selectedEntityIds.filter((id) => existingIds.has(id));
      scene.setSelectedIds(selectedEntityIds);
    } else {
      recordChange();
      drawing.entities = drawing.entities.map((entity) =>
        ids.has(entity.id) ? transform(entity) : entity,
      );
      scene.setDocument(drawing);
    }
    syncSelectionFromScene();
    clearTransformState();
  }

  // Pointer commit for rotate (direction click = angle from base point) and mirror (second axis point).
  function commitPointerTransform(target: Vector2, copyModifier: boolean) {
    if (
      !transformBasePoint ||
      !(copyModifier ? canCopySelection() : canTransformSelection())
    ) {
      clearTransformState();
      return;
    }
    const base = transformBasePoint;
    if (activeTool === 'rotate') {
      const radians = Math.atan2(target.y - base.y, target.x - base.x);
      if (Math.abs(radians) < 1e-10) {
        clearTransformState();
        return;
      }
      applyEntityTransform(
        (entity) => rotateEntity(entity, base, radians),
        copyModifier,
        true,
      );
    } else if (activeTool === 'mirror') {
      if (Math.hypot(target.x - base.x, target.y - base.y) < 1e-10) {
        clearTransformState();
        return;
      }
      applyEntityTransform(
        (entity) => mirrorEntity(entity, base, target),
        copyModifier,
        true,
      );
    } else {
      clearTransformState();
    }
  }

  /**
   * Graphite 10-7 Expand/Shrink reference points: the first click after the
   * anchor stores the beginning reference point, the second commits the scale
   * so the beginning reference meets the clicked ending reference.
   */
  function commitScalePointer(target: Vector2, copyModifier: boolean) {
    if (
      !transformBasePoint ||
      !(copyModifier ? canCopySelection() : canTransformSelection())
    ) {
      clearTransformState();
      return;
    }
    const base = transformBasePoint;
    if (!scaleRefStart) {
      scaleRefStart = { ...target };
      return;
    }
    const factor = referenceScaleFactor(base, scaleRefStart, target);
    if (factor === null) {
      // Beginning reference on the anchor: re-pick it with the next click.
      scaleRefStart = null;
      setStatusMessage(tr('operations.invalid'));
      return;
    }
    if (factor <= 0 || !Number.isFinite(factor)) {
      // Ending reference on the anchor: keep the beginning reference for a retry.
      setStatusMessage(tr('operations.invalid'));
      return;
    }
    applyEntityTransform(
      (entity) => scaleEntity(entity, base, factor)!,
      copyModifier,
    );
  }

  /**
   * Graphite 10-7 Stretch reference points: the first click after the fixed
   * point stores the beginning reference (it defines the axis angle), the
   * second commits the stretch along that axis so the beginning reference
   * meets the ending reference's axis projection.
   */
  function commitStretchPointer(target: Vector2, copyModifier: boolean) {
    if (
      !transformBasePoint ||
      !(copyModifier ? canCopySelection() : canTransformSelection())
    ) {
      clearTransformState();
      return;
    }
    const base = transformBasePoint;
    if (!stretchRefStart) {
      stretchRefStart = { ...target };
      return;
    }
    const axis = referenceStretchAxis(base, stretchRefStart, target);
    if (axis === null) {
      // Beginning reference on the fixed point: re-pick it with the next click.
      stretchRefStart = null;
      setStatusMessage(tr('operations.invalid'));
      return;
    }
    if (axis.factor <= 0 || !Number.isFinite(axis.factor)) {
      // Ending reference projecting behind the fixed point: keep the
      // beginning reference for a retry.
      setStatusMessage(tr('operations.invalid'));
      return;
    }
    const ids = new Set(selectedEntityIds);
    if (
      drawing.entities.some(
        (entity) => ids.has(entity.id) && !canStretchEntity(entity),
      )
    ) {
      setStatusMessage(tr('statusMessage.stretchUnsupported'));
      return;
    }
    applyEntityTransform(
      (entity) => stretchEntity(entity, base, axis.angle, axis.factor)!,
      copyModifier,
    );
  }

  // Finite value typed into a status-line field, or undefined while empty or invalid.
  function typedValue(field: string): number | undefined {
    const draft = hudValues[field];
    if (draft === undefined || draft.trim() === '') return undefined;
    const value = evaluateExpression(draft, drawing.units);
    return value !== null && Number.isFinite(value) ? value : undefined;
  }

  // Overlay preview for an active transform; typed values win over the cursor, as on commit.
  function transformPreview(target: Vector2) {
    if (!transformBasePoint) return null;
    const base = transformBasePoint;
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter((entity) => ids.has(entity.id));
    if (activeTool === 'rotate') {
      const degrees = typedValue('angle');
      const radians =
        degrees !== undefined
          ? (degrees * Math.PI) / 180
          : Math.atan2(target.y - base.y, target.x - base.x);
      return selected.map((entity) => rotateEntity(entity, base, radians));
    }
    if (activeTool === 'mirror') {
      if (Math.hypot(target.x - base.x, target.y - base.y) < 1e-10)
        return selected;
      return selected.map((entity) => mirrorEntity(entity, base, target));
    }
    if (activeTool === 'scale') {
      // Typed factor wins; otherwise the preview follows the cursor once the
      // beginning reference point is set (Graphite 10-7 Expand/Shrink).
      const factor =
        typedValue('factor') ??
        (scaleRefStart
          ? referenceScaleFactor(base, scaleRefStart, target)
          : undefined);
      if (factor === undefined || factor === null || factor <= 0) return null;
      return selected.flatMap(
        (entity) => scaleEntity(entity, base, factor) ?? [],
      );
    }
    if (activeTool === 'stretch') {
      // Typed values win; otherwise the preview follows the cursor once the
      // beginning reference point is set (Graphite 10-7 Stretch).
      const reference =
        stretchRefStart &&
        typedValue('factor') === undefined &&
        typedValue('angle') === undefined
          ? referenceStretchAxis(base, stretchRefStart, target)
          : null;
      const factor = typedValue('factor') ?? reference?.factor;
      const degrees = typedValue('angle');
      const radians =
        degrees !== undefined ? (degrees * Math.PI) / 180 : reference?.angle;
      if (factor === undefined || factor <= 0 || radians === undefined)
        return null;
      return selected.flatMap(
        (entity) => stretchEntity(entity, base, radians, factor) ?? [],
      );
    }
    const delta = {
      x: typedValue('x') ?? target.x - base.x,
      y: typedValue('y') ?? target.y - base.y,
    };
    return selected.map((entity) => translateEntity(entity, delta));
  }

  // The single selected entity whose size can be typed in the status line.
  function parameterEntity() {
    if (
      activeTool !== 'select' ||
      selectedEntityIds.length !== 1 ||
      selectedDimensionIds.length !== 0 ||
      selectedHatchIds.length !== 0
    )
      return undefined;
    const entity = entityMap.get(selectedEntityIds[0]!);
    return entity?.locked ? undefined : entity;
  }
  function selectionEditable(): boolean {
    return activeTool === 'select' && statusFields.length > 0;
  }

  /**
   * Move tool with a points-only selection sizes the selected points
   * (Graphite "Sizing an Object with the Move Tool"); the HUD offers X/Y
   * without a reference-point pick.
   */
  function pointSizingActive(): boolean {
    return (
      activeTool === 'move' &&
      selectedEntityIds.length === 0 &&
      selectedPoints.length > 0
    );
  }

  function activeInputFields(): readonly string[] {
    if (activeTool === 'symbol') return [];
    if (activeTool === 'select') {
      const entity = parameterEntity();
      return entity ? entityParameterFields(entity) : [];
    }
    if (activeTool === 'mirror') return [];
    if (activeTool === 'fillet') return ['radius'];
    if (activeTool === 'chamfer') return ['distance'];
    if (activeTool === 'chamferAngular') return ['distance', 'angle'];
    if (activeTool === 'move' || activeTool === 'copy')
      return transformBasePoint || pointSizingActive() ? ['x', 'y'] : [];
    if (activeTool === 'rotate') return transformBasePoint ? ['angle'] : [];
    if (activeTool === 'scale') return transformBasePoint ? ['factor'] : [];
    if (activeTool === 'stretch')
      return transformBasePoint ? ['factor', 'angle'] : [];
    if (activeTool === 'circle' && circleMode === 'tangent')
      return ['diameter'];
    if (isDrawingTool(activeTool) && !toolMachine.isActive) return ['x', 'y'];
    return toolMachine.inputFields;
  }

  let statusFields = $derived.by(() => {
    // toolMachine is not reactive; operationActive drives drawing-field changes.
    void operationActive;
    if (activeTool === 'dimensionBalloon')
      return dimensionBalloonAnchor ? ['text', 'width'] : [];
    if (activeTool === 'dimensionCenterLine')
      return dimensionCenterLineTargetId !== null ? ['overlap'] : [];
    if (isDimensionTool(activeTool))
      return dimensionDistanceReady() ? ['distance'] : [];
    return activeInputFields();
  });

  // Typed values belong to one entity: drop them when the selection changes.
  $effect(() => {
    void selectedEntityIds.join();
    untrack(() => {
      if (activeTool === 'select') hudValues = {};
    });
  });

  function liveStatusValue(field: string): number | undefined {
    if (activeTool === 'fillet' && field === 'radius')
      return filletRadius ?? defaultFilletRadius(drawing.units);
    if (activeTool === 'chamfer' && field === 'distance')
      return chamferDistance ?? defaultChamferDistance(drawing.units);
    if (activeTool === 'chamferAngular' && field === 'distance')
      return angularChamferDistance ?? defaultChamferDistance(drawing.units);
    if (activeTool === 'chamferAngular' && field === 'angle')
      return angularChamferAngle ?? DEFAULT_ANGULAR_CHAMFER_ANGLE;
    if (activeTool === 'select') {
      const entity = parameterEntity();
      return entity
        ? entityParameterValue(entity, field as EntityParameterField)
        : undefined;
    }
    if (field === 'x' || field === 'y') {
      const base =
        activeTool === 'move' || activeTool === 'copy'
          ? transformBasePoint
          : null;
      // Points-only Move without a reference point: no live value, the typed
      // draft is the delta (Graphite Status Line sizing).
      if (!base && pointSizingActive()) return undefined;
      return base ? cursorPosition[field] - base[field] : cursorPosition[field];
    }
    const anchor = toolMachine.activeAnchor;
    if (!anchor || isDimensionTool(activeTool)) return undefined;
    const dx = cursorPosition.x - anchor.x;
    const dy = cursorPosition.y - anchor.y;
    const length = Math.hypot(dx, dy);
    if (
      (activeTool === 'line' ||
        activeTool === 'polyline' ||
        activeTool === 'midPointLine' ||
        activeTool === 'constructionLine' ||
        activeTool === 'smartWall') &&
      field === 'length'
    )
      return length;
    if (
      (activeTool === 'line' ||
        activeTool === 'polyline' ||
        activeTool === 'midPointLine' ||
        activeTool === 'constructionLine' ||
        activeTool === 'smartWall') &&
      field === 'angle'
    )
      return (Math.atan2(dy, dx) * 180) / Math.PI;
    if (activeTool === 'smartWall' && field === 'thickness')
      return toolMachine.wallThicknessValue;
    if (activeTool === 'rectangle' && field === 'width') return Math.abs(dx);
    if (activeTool === 'rectangle' && field === 'height') return Math.abs(dy);
    if (activeTool === 'circle') {
      if (circleMode === 'center') {
        if (field === 'radius') return length;
        if (field === 'diameter') return length * 2;
      } else if (circleMode === 'opposite') {
        if (field === 'diameter') return length;
      } else if (circleMode === 'tangent') {
        if (field === 'diameter') return tangentDiameter;
      }
      // threePoint: no exact input fields
    }
    if (activeTool === 'arc' && arcMode === 'center' && field === 'radius')
      return length;
    if (
      activeTool === 'polygonInscribed' ||
      activeTool === 'polygonCircumscribed'
    ) {
      if (field === 'diameter') return length * 2;
      if (field === 'sides') return toolMachine.sidesCountValue;
    }
    return undefined;
  }

  function statusFieldValue(field: string): string {
    if (activeTool === 'dimensionBalloon' && field === 'text')
      return hudValues.text ?? defaultBalloonText();
    const draft = hudValues[field];
    if (draft !== undefined) return draft;
    const value = liveStatusValue(field);
    return value === undefined ? '' : value.toFixed(drawing.precision);
  }

  // Step the active tool waits for; the message line shows the matching gestures.
  function helpStep(): HelpStep | null {
    if (activeTool === 'selectLine') return 'selectLine';
    if (activeTool === 'tracer') return 'tracer';
    if (activeTool === 'selectPolygon')
      return selectPolygonHelpStep(polygonPoints.length, heldShift);
    if (activeTool === 'eyeDropper')
      return eyeDropperHelpStep(eyeDropperSource !== null);
    if (activeTool === 'measure')
      return measureStart ? 'measureSecond' : 'measureFirst';
    if (activeTool === 'zoom') return 'zoomTool';
    if (activeTool === 'symbol') return 'symbolStep';
    if (activeTool === 'text') return 'textStep';
    if (isDimensionTool(activeTool)) return dimensionHelpStep();
    if (activeTool === 'trim') return trimRelimit ? 'relimit' : 'trim';
    if (activeTool === 'cornerTrim')
      return cornerTrimFirst ? 'cornerTrimSecond' : 'cornerTrimFirst';
    if (activeTool === 'split') return 'split';
    if (activeTool === 'extend')
      return extendFirst ? 'extendBoundary' : 'extend';
    if (activeTool === 'fillet')
      return filletFirst ? 'filletSecond' : 'filletFirst';
    if (activeTool === 'chamfer')
      return chamferFirst ? 'chamferSecond' : 'chamferFirst';
    if (activeTool === 'chamferAngular')
      return angularChamferFirst
        ? 'angularChamferSecond'
        : 'angularChamferFirst';
    if (activeTool === 'parallelLine')
      return parallelLineHelpStep(parallelSourceLine !== null);
    if (isDrawingTool(activeTool)) return drawingHelpStep();
    if (activeTool === 'move' && pointSizingActive())
      return transformBasePoint ? 'movePointTarget' : 'movePointDelta';
    const steps: Partial<Record<ActiveTool, readonly [HelpStep, HelpStep]>> = {
      move: ['moveBase', 'moveTarget'],
      copy: ['copyBase', 'copyTarget'],
      rotate: ['rotateBase', 'rotateAngle'],
      mirror: ['mirrorFirst', 'mirrorSecond'],
      scale: ['scaleBase', 'scaleFactor'],
      stretch: ['stretchBase', 'stretchValues'],
    };
    if (activeTool === 'scale' && transformBasePoint && scaleRefStart)
      return 'scaleRefEnd';
    if (activeTool === 'stretch' && transformBasePoint && stretchRefStart)
      return 'stretchRefEnd';
    const pair = steps[activeTool];
    if (pair) return pair[transformBasePoint ? 1 : 0];
    return null;
  }

  // Objects that cut or can be trimmed: visible and not hidden-styled.
  // Locked entities are references for Extend, but never edit targets.
  function trimCandidates(allowLocked = false) {
    return drawing.entities.filter((entity) => {
      const layer = drawing.layers.find(
        (candidate) => candidate.id === entity.layerId,
      );
      return (
        !!layer?.visible &&
        (allowLocked || !layer.locked) &&
        (entity.lineStyle ?? layer.lineStyle) !== 'hidden'
      );
    });
  }

  // What a click would remove: in trim mode the picked interval, in relimit mode
  // everything else. That is exactly the result of the opposite mode.
  function trimRemovalPreview(
    screen: { x: number; y: number },
    world: { x: number; y: number },
  ) {
    const hit = scene.hitAt(screen);
    if (
      !hit ||
      (hit.type !== 'line' &&
        hit.type !== 'polyline' &&
        hit.type !== 'rectangle' &&
        hit.type !== 'arc' &&
        hit.type !== 'circle') ||
      isSmartWall(hit) ||
      hatchBoundaryIds(drawing.hatches).has(hit.id)
    )
      return null;
    const relimit = trimRelimit !== (heldCtrl || heldAlt);
    // Boundary mode mirrors the click path: a non-empty selection that does
    // not contain the hit cuts alone.
    const boundaryIds = new Set(selectedEntityIds);
    const cutters =
      boundaryIds.size > 0 && !boundaryIds.has(hit.id)
        ? drawing.entities.filter((entity) => boundaryIds.has(entity.id))
        : trimCandidates();
    return trimEntityAtPoint(
      hit,
      cutters,
      world,
      scene.hitRadiusWorld,
      () => 'trim-preview',
      relimit ? 'trim' : 'relimit',
    );
  }

  // Unlike target picks, an Extend reference may be on a locked layer. It is
  // hit in document z-order but never selected or modified.
  function extendReferenceAt(screen: {
    x: number;
    y: number;
  }): LineEntityData | null {
    if (hitRadiusPx === 0) return null;
    const tolerance = scene.hitRadiusWorld;
    return (
      [...trimCandidates(true)]
        .reverse()
        .find(
          (entity): entity is LineEntityData =>
            entity.type === 'line' &&
            scene.distanceToEntity(entity, screen) <= tolerance,
        ) ?? null
    );
  }

  function splitExtendPreview(
    screen: { x: number; y: number },
    world: { x: number; y: number },
  ) {
    if (activeTool === 'extend' && extendFirst) {
      const first = drawing.entities.find(
        (entity): entity is LineEntityData =>
          entity.id === extendFirst?.entityId && entity.type === 'line',
      );
      if (!first) return null;
      const boundary = heldCtrl || heldAlt ? extendReferenceAt(screen) : null;
      return boundary && boundary.id !== first.id ? [first, boundary] : [first];
    }
    const hit = scene.hitAt(screen);
    if (!hit || hatchBoundaryIds(drawing.hatches).has(hit.id)) return null;
    const tolerance = scene.hitRadiusWorld;
    if (activeTool === 'split') {
      // Boundary mode preview: fragments at the boundary intersections.
      const boundaryIds = new Set(selectedEntityIds);
      if (boundaryIds.size > 0 && !boundaryIds.has(hit.id)) {
        const points = drawing.entities
          .filter((entity) => boundaryIds.has(entity.id))
          .flatMap((boundary) => entityIntersectionPoints(hit, boundary));
        return splitEntityAtPoints(hit, points, () => 'split-preview');
      }
      return splitEntityAtPoint(hit, world, tolerance, () => 'split-preview');
    }
    return extendEntityAtPoint(hit, trimCandidates(true), world, tolerance);
  }

  // Rebuilds a stored chamfer pick against the current document.
  function resolveChamferTarget(
    entityId: string,
    kind: 'line' | 'rectangleEdge' | 'polylineSegment',
    index: number | null,
  ): ChamferTarget | null {
    const entity = drawing.entities.find(
      (candidate) => candidate.id === entityId,
    );
    if (kind === 'line' && entity?.type === 'line')
      return { kind: 'line', line: entity };
    if (
      kind === 'rectangleEdge' &&
      entity?.type === 'rectangle' &&
      index !== null
    )
      return { kind: 'rectangleEdge', rectangle: entity, edgeIndex: index };
    if (
      kind === 'polylineSegment' &&
      entity?.type === 'polyline' &&
      index !== null
    )
      return { kind: 'polylineSegment', polyline: entity, segmentIndex: index };
    return null;
  }

  // The chamfer side under the screen point, with its re-pick key. Side
  // identification uses the raw cursor position: a snapped pick lands exactly
  // on a shared corner and would always resolve to the same side.
  // Resolves the tool target under the cursor from all hit candidates, not
  // just the topmost: a previous treatment (chamfer line, fillet arc) lies on
  // top of its corner and yields to a non-bridge edge under it. Remaining
  // candidates use raw-cursor distance, so adjacent sides stay unambiguous
  // when both are inside the hit radius; an already picked side yields to the
  // nearest other side.
  function preferredTarget<T>(
    screen: { x: number; y: number },
    resolve: (entity: GeometryEntityData) => { target: T; key: string } | null,
    firstKey: string | null,
  ): { target: T; key: string } | null {
    const resolved = scene.hitAll(screen).flatMap((entity) => {
      const result = resolve(entity);
      return result
        ? [
            {
              ...result,
              entity,
              distance: scene.distanceToEntity(entity, screen),
            },
          ]
        : [];
    });
    if (resolved.length === 0) return null;
    const start =
      resolved.length > 1 &&
      isCornerBridge(resolved[0]!.entity, drawing.entities) &&
      resolved
        .slice(1)
        .some(
          (candidate) => !isCornerBridge(candidate.entity, drawing.entities),
        )
        ? 1
        : 0;
    const rest = resolved.slice(start).sort((a, b) => a.distance - b.distance);
    const preferred =
      rest.find((candidate) => candidate.key !== firstKey) ?? rest[0]!;
    return { target: preferred.target, key: preferred.key };
  }

  function chamferTargetAtCursor(screen: {
    x: number;
    y: number;
  }): { target: ChamferTarget; key: string } | null {
    const tolerance = scene.hitRadiusWorld;
    const raw = scene.camera.screenToWorld(screen);
    const firstKey = chamferFirst?.key ?? null;
    return preferredTarget<ChamferTarget>(
      screen,
      (hit): { target: ChamferTarget; key: string } | null => {
        if (hit.type === 'line')
          return { target: { kind: 'line', line: hit }, key: hit.id };
        if (hit.type === 'rectangle') {
          const edgeIndex = rectangleEdgeIndexAt(hit, raw, tolerance);
          if (edgeIndex !== null)
            return {
              target: { kind: 'rectangleEdge', rectangle: hit, edgeIndex },
              key: `${hit.id}:${edgeIndex}`,
            };
        }
        if (hit.type === 'polyline') {
          const segmentIndex = polylineSegmentIndexAt(hit, raw, tolerance);
          if (segmentIndex !== null)
            return {
              target: { kind: 'polylineSegment', polyline: hit, segmentIndex },
              key: `${hit.id}:${segmentIndex}`,
            };
        }
        return null;
      },
      firstKey,
    );
  }

  function cornerTrimHighlightPreview(screen: {
    x: number;
    y: number;
  }): readonly GeometryEntityData[] | null {
    const sides: GeometryEntityData[] = [];
    const first = cornerTrimFirst
      ? drawing.entities.find(
          (entity) =>
            entity.id === cornerTrimFirst?.entityId && entity.type === 'line',
        )
      : null;
    if (first) sides.push(first);
    const hover = scene.hitAt(screen);
    if (hover?.type === 'line' && hover.id !== cornerTrimFirst?.entityId)
      sides.push(hover);
    return sides.length > 0 ? sides : null;
  }

  // Overlay highlight for the chamfer tool: the first pick stays marked, the
  // side under the cursor is highlighted as well.
  function chamferHighlightPreview(screen: {
    x: number;
    y: number;
  }): readonly GeometryEntityData[] | null {
    const sides: GeometryEntityData[] = [];
    if (chamferFirst) {
      const first = resolveChamferTarget(
        chamferFirst.entityId,
        chamferFirst.kind,
        chamferFirst.index,
      );
      if (first) sides.push(chamferSideSegment(first));
    }
    const hover = chamferTargetAtCursor(screen);
    if (hover && hover.key !== chamferFirst?.key)
      sides.push(chamferSideSegment(hover.target));
    return sides.length > 0 ? sides : null;
  }

  function resolveAngularChamferTarget(
    entityId: string,
  ): LineEntityData | null {
    const entity = drawing.entities.find(
      (candidate) => candidate.id === entityId,
    );
    return entity?.type === 'line' ? entity : null;
  }

  function angularChamferTargetAtCursor(screen: {
    x: number;
    y: number;
  }): { target: LineEntityData; key: string } | null {
    return preferredTarget<LineEntityData>(
      screen,
      (hit) => (hit.type === 'line' ? { target: hit, key: hit.id } : null),
      angularChamferFirst?.key ?? null,
    );
  }

  function angularChamferHighlightPreview(screen: {
    x: number;
    y: number;
  }): readonly GeometryEntityData[] | null {
    const sides: GeometryEntityData[] = [];
    if (angularChamferFirst) {
      const first = resolveAngularChamferTarget(angularChamferFirst.entityId);
      if (first) sides.push(first);
    }
    const hover = angularChamferTargetAtCursor(screen);
    if (hover && hover.key !== angularChamferFirst?.key)
      sides.push(hover.target);
    return sides.length > 0 ? sides : null;
  }

  // Rebuilds a stored fillet pick against the current document.
  function resolveFilletTarget(
    entityId: string,
    kind: 'line' | 'rectangleEdge' | 'polylineSegment',
    index: number | null,
  ): FilletTarget | null {
    const entity = drawing.entities.find(
      (candidate) => candidate.id === entityId,
    );
    if (kind === 'line' && entity?.type === 'line')
      return { kind: 'line', line: entity };
    if (
      kind === 'rectangleEdge' &&
      entity?.type === 'rectangle' &&
      index !== null
    )
      return { kind: 'rectangleEdge', rectangle: entity, edgeIndex: index };
    if (
      kind === 'polylineSegment' &&
      entity?.type === 'polyline' &&
      index !== null
    )
      return { kind: 'polylineSegment', polyline: entity, segmentIndex: index };
    return null;
  }

  // The fillet target under the screen point, with its re-pick key. Side
  // identification uses the raw cursor position like the chamfer.
  function filletTargetAtCursor(screen: {
    x: number;
    y: number;
  }): { target: FilletTarget; key: string } | null {
    const tolerance = scene.hitRadiusWorld;
    const raw = scene.camera.screenToWorld(screen);
    const firstKey = filletFirst?.key ?? null;
    return preferredTarget<FilletTarget>(
      screen,
      (hit): { target: FilletTarget; key: string } | null => {
        if (hit.type === 'line')
          return { target: { kind: 'line', line: hit }, key: hit.id };
        if (hit.type === 'rectangle') {
          const edgeIndex = rectangleEdgeIndexAt(hit, raw, tolerance);
          if (edgeIndex !== null)
            return {
              target: { kind: 'rectangleEdge', rectangle: hit, edgeIndex },
              key: `${hit.id}:${edgeIndex}`,
            };
        }
        if (hit.type === 'polyline') {
          const segmentIndex = polylineSegmentIndexAt(hit, raw, tolerance);
          if (segmentIndex !== null)
            return {
              target: { kind: 'polylineSegment', polyline: hit, segmentIndex },
              key: `${hit.id}:${segmentIndex}`,
            };
        }
        return null;
      },
      firstKey,
    );
  }

  // Overlay highlight for the fillet tool: the first pick stays marked, the
  // side under the cursor is highlighted as well.
  function filletHighlightPreview(screen: {
    x: number;
    y: number;
  }): readonly GeometryEntityData[] | null {
    const sides: GeometryEntityData[] = [];
    if (filletFirst) {
      const first = resolveFilletTarget(
        filletFirst.entityId,
        filletFirst.kind,
        filletFirst.index,
      );
      if (first) sides.push(chamferSideSegment(first));
    }
    const hover = filletTargetAtCursor(screen);
    if (hover && hover.key !== filletFirst?.key)
      sides.push(chamferSideSegment(hover.target));
    return sides.length > 0 ? sides : null;
  }

  // Redraws the overlay at the last pointer position (typed values, held keys).
  let refreshAssistant = () => {};
  // Font changes also need a redraw when no pointer position is available.
  let refreshCanvasText = () => {};

  // Index of the grip of the single selected entity under the screen point, or -1.
  function gripIndexAt(screenPoint: { x: number; y: number }): number {
    if (hitRadiusPx === 0) return -1;
    return selectionGrips().findIndex((grip) => {
      const screen = scene.camera.worldToScreen(grip);
      return (
        Math.hypot(screen.x - screenPoint.x, screen.y - screenPoint.y) <=
        hitRadiusPx
      );
    });
  }

  // A dimension label wins over the geometry under it, so measurements stay clickable.
  function dimensionTextAt(world: { x: number; y: number }): string | null {
    return dimensionTextHitAt(
      drawing.dimensions,
      drawing,
      world,
      1 / scene.camera.scale,
      scene.dimensionTextScale,
      (text) => scene.measureDimensionText(text),
    );
  }

  // What the select tool would act on at the screen point; drives hints and pointer shape.
  function hoverContextAt(
    screenPoint: { x: number; y: number },
    world: { x: number; y: number },
  ): HoverContext {
    if (hitRadiusPx === 0) return 'empty';
    if (gripIndexAt(screenPoint) >= 0) return 'grip';
    const text = scene.hitTextAt(screenPoint);
    if (text)
      return selectedTextIds.includes(text.id) && canMoveSelection(false)
        ? 'selectedText'
        : 'text';
    if (dimensionTextAt(world)) return 'dimension';
    const hit = scene.hitAt(screenPoint);
    if (hit)
      return selectedEntityIds.includes(hit.id) && canTransformSelection()
        ? 'selectedObject'
        : 'object';
    if (
      dimensionHitAt(drawing.dimensions, drawing, world, scene.hitRadiusWorld)
    )
      return 'dimension';
    return 'empty';
  }

  // Pointer shape announces the action before the drag starts and follows Shift/Ctrl/Alt.
  let sceneClass = $derived.by(() => {
    if (spacePanActive) return 'scene cursor-pan';
    if (activeTool !== 'select') return 'scene';
    let shape = 'default';
    if (
      (hoverContext === 'selectedObject' || hoverContext === 'selectedText') &&
      !heldShift
    )
      shape = heldCopy ? 'copy' : 'move';
    else if (hoverContext === 'grip')
      shape = heldShift ? (heldCopy ? 'copy' : 'move') : 'resize';
    return `scene select-mode cursor-${shape}`;
  });
  let hintItems = $derived(
    hintFor(hoverContext, { editable: selectionEditable() }),
  );
  $effect(() => {
    const sync = (event: KeyboardEvent) => {
      const changed = heldCtrl !== event.ctrlKey || heldAlt !== event.altKey;
      heldShift = event.shiftKey;
      heldCtrl = event.ctrlKey;
      heldMeta = event.metaKey;
      heldAlt = event.altKey;
      // Ctrl/Alt swaps trim and relimit, so the removal preview changes.
      if (changed && activeTool === 'trim') refreshAssistant();
    };
    const reset = () => {
      heldShift = false;
      heldCtrl = false;
      heldMeta = false;
      heldAlt = false;
    };
    globalThis.addEventListener('keydown', sync);
    globalThis.addEventListener('keyup', sync);
    globalThis.addEventListener('blur', reset);
    return () => {
      globalThis.removeEventListener('keydown', sync);
      globalThis.removeEventListener('keyup', sync);
      globalThis.removeEventListener('blur', reset);
    };
  });

  function selectionGrips() {
    if (activeTool !== 'select' || selectedEntityIds.length !== 1) return [];
    const entity = entityMap.get(selectedEntityIds[0]);
    return entity && !entity.locked ? entityGrips(entity) : [];
  }

  /**
   * Control points drawn as squares. A single selection keeps its interactive
   * grips; with Show Points enabled, multi-selections display the control
   * points of every selected, unlocked entity (Graphite 9-8).
   */
  function displayedGrips() {
    if (!showPoints || selectedEntityIds.length <= 1) return selectionGrips();
    if (activeTool !== 'select') return [];
    return selectedEntityIds.flatMap((id) => {
      const entity = entityMap.get(id);
      return entity && !entity.locked
        ? entityPoints(entity).map((point) => point.point)
        : [];
    });
  }

  function selectedPointPositions() {
    return selectedPoints.flatMap((selected) => {
      const entity = entityMap.get(selected.entityId);
      if (!entity) return [];
      const match = entityPoints(entity).find(
        (point) => point.index === selected.index,
      );
      return match ? [match.point] : [];
    });
  }

  function pointsInRectangle(
    start: { x: number; y: number },
    end: { x: number; y: number },
    additive: boolean,
  ) {
    return pointsInArea(
      drawing.entities,
      drawing.layers,
      scene.camera.screenToWorld(start),
      scene.camera.screenToWorld(end),
      additive ? selectedPoints : [],
      selectionMaskPredicate(),
    );
  }

  function drawingHelpStep(): HelpStep {
    const first = toolPointCount === 0;
    if (
      activeTool === 'line' ||
      activeTool === 'polyline' ||
      activeTool === 'rectangle'
    )
      return basicDrawingHelpStep({
        tool: activeTool,
        pointCount: toolPointCount,
        copyModifier: heldCtrl || heldAlt,
      });
    if (activeTool === 'midPointLine' || activeTool === 'constructionLine')
      return lineVariantHelpStep(activeTool, toolPointCount);
    if (activeTool === 'smartWall')
      return first ? 'smartWallStart' : 'smartWallNext';
    if (activeTool === 'circle')
      return circleHelpStep({
        mode: circleMode,
        pointCount: toolPointCount,
        tangentSourcePicked: tangentSourceA !== null,
      });
    if (activeTool === 'ellipse')
      return ellipseHelpStep({ mode: ellipseMode, pointCount: toolPointCount });
    if (
      activeTool === 'polygonInscribed' ||
      activeTool === 'polygonCircumscribed' ||
      activeTool === 'parallelogram'
    )
      return polygonHelpStep(activeTool, toolPointCount);
    if (activeTool !== 'arc') return 'arcCenter';
    return arcHelpStep({ mode: arcMode, pointCount: toolPointCount });
  }

  function setArcMode(mode: ArcMode) {
    arcMode = mode;
    toolMachine.setArcMode(mode);
    syncToolPointCount();
    operationActive = toolMachine.isActive;
    hudValues = {};
  }

  function setCircleMode(mode: CircleMode) {
    circleMode = mode;
    toolMachine.setCircleMode(mode);
    tangentSourceA = null;
    tangentSourceB = null;
    syncToolPointCount();
    operationActive = toolMachine.isActive;
    hudValues = {};
  }

  function setEllipseMode(mode: EllipseMode) {
    ellipseMode = mode;
    toolMachine.setEllipseMode(mode);
    syncToolPointCount();
    operationActive = toolMachine.isActive;
    hudValues = {};
  }

  /** Default balloon label: the persistent field value (no auto-increment). */
  function defaultBalloonText(): string {
    return lastBalloonText;
  }

  function defaultBalloonWidth(): number {
    return 10 / MM_PER_UNIT[drawing.units];
  }

  /** HUD width draft evaluated; invalid or empty drafts fall back to default. */
  function balloonWidthDraft(): number {
    const raw = hudValues.width?.trim();
    if (!raw) return defaultBalloonWidth();
    const value = evaluateExpression(raw, drawing.units);
    return value !== null && value > 0 ? value : defaultBalloonWidth();
  }

  function dimensionDistanceReady(): boolean {
    if (activeTool === 'dimensionLinear' || activeTool === 'dimensionAligned')
      return dimensionPoints.length === 2 && dimensionAnchors.length === 2;
    if (activeTool === 'dimensionRadial')
      return dimensionRadialTargetId !== null;
    if (activeTool === 'dimensionArcLength')
      return dimensionArcLengthTargetId !== null;
    if (activeTool === 'dimensionCenterLine')
      return dimensionCenterLineTargetId !== null;
    if (activeTool === 'dimensionBalloon')
      return dimensionBalloonAnchor !== null;
    if (activeTool === 'dimensionAngular')
      return dimensionAngularLines.length === 2;
    if (activeTool === 'dimensionAuto')
      return dimensionAutoStage === 'place' && dimensionAutoTool !== null;
    return false;
  }

  function commitBalloonDimension(): void {
    if (isLocked(agentSession)) return;
    if (!dimensionBalloonAnchor) return;
    const raw = hudValues.width?.trim();
    if (raw) {
      const value = evaluateExpression(raw, drawing.units);
      if (value === null || value <= 0) {
        setStatusMessage(tr('statusMessage.invalidInput'));
        return;
      }
    }
    const dimension = buildActiveDimension(
      dimensionBuildInput(cursorPosition, createId()),
    );
    if (!dimension) return;
    recordChange();
    drawing.dimensions = [...drawing.dimensions, dimension];
    scene.setDocument(drawing);
    dimensionBalloonAnchor = null;
    hudValues = {};
  }

  function commitDimensionDistance(): void {
    if (isLocked(agentSession)) return;
    const raw = (hudValues.distance ?? hudValues.overlap)?.trim();
    if (!raw) return;
    const value = evaluateExpression(raw, drawing.units);
    if (value === null) {
      setStatusMessage(tr('statusMessage.invalidInput'));
      return;
    }
    const dimension = buildActiveDimension(
      dimensionBuildInput(cursorPosition, createId(), value),
    );
    if (!dimension) return;
    recordChange();
    drawing.dimensions = [...drawing.dimensions, dimension];
    scene.setDocument(drawing);
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionRadialTargetId = null;
    dimensionArcLengthTargetId = null;
    dimensionCenterLineTargetId = null;
    dimensionCenterLineThread = false;
    dimensionBalloonAnchor = null;
    dimensionArcLengthStartAngle = null;
    dimensionArcLengthMidAngle = null;
    dimensionArcLengthEndAngle = null;
    dimensionAngularLines = [];
    dimensionAutoTool = null;
    dimensionAutoStage = 'select';
    dimensionAutoFirstLineId = null;
    dimensionAutoIntent = null;
    hudValues = {};
  }

  function canCutClipboardSelection(): boolean {
    if (
      !selectedEntityIds.length &&
      !selectedDimensionIds.length &&
      !selectedHatchIds.length &&
      !selectedTextIds.length
    )
      return false;
    if (selectedEntityIds.length && !canEditSelection(false)) return false;
    const selectableDimensions = new Set(
      selectableDimensionIds(drawing.dimensions, drawing),
    );
    if (!selectedDimensionIds.every((id) => selectableDimensions.has(id)))
      return false;
    if (
      selectionHasLockedDimension() ||
      selectionHasLockedHatch() ||
      selectionHasLockedText()
    )
      return false;
    const hatchesSelectable = selectedHatchIds.every((id) => {
      const hatch = (drawing.hatches ?? []).find(
        (candidate) => candidate.id === id,
      );
      return !!hatch && isHatchSelectable(hatch, drawing);
    });
    return (
      hatchesSelectable &&
      selectedTextIds.every((id) => {
        const text = (drawing.texts ?? []).find(
          (candidate) => candidate.id === id,
        );
        return !!text && isTextSelectable(text, drawing);
      })
    );
  }

  function writeSystemClipboard(data: ClipboardData, operation: number): void {
    // Until the write succeeds, a valid but older OS clipboard must not win
    // over the newer local copy on Paste.
    systemWriteFailed = true;
    const text = serializeClipboard(data, drawing.units);
    if (!text) {
      setStatusMessage(tr('statusMessage.clipboardSystemWriteFailed'));
      return;
    }
    void systemClipboard
      .writeText(text)
      .then(() => {
        if (operation === lastCopyOperation) systemWriteFailed = false;
      })
      .catch(() => {
        if (operation === clipboardOperation)
          setStatusMessage(tr('statusMessage.clipboardSystemWriteFailed'));
      });
  }

  function localClipboardForDocument(): ClipboardData | null {
    if (!clipboard || !clipboardUnits) return null;
    if (clipboardUnits === drawing.units) return clipboard;
    const text = serializeClipboard(clipboard, clipboardUnits);
    return text ? parseClipboard(text, drawing.units) : null;
  }

  function copySelectionToClipboard(
    requireExplicitDependencies = false,
  ): boolean {
    if (
      !selectedEntityIds.length &&
      !selectedDimensionIds.length &&
      !selectedHatchIds.length &&
      !selectedTextIds.length
    )
      return false;
    const data = copyToClipboard(
      drawing,
      {
        entityIds: selectedEntityIds,
        dimensionIds: selectedDimensionIds,
        hatchIds: selectedHatchIds,
        textIds: selectedTextIds,
      },
      requireExplicitDependencies,
    );
    if (!data) {
      setStatusMessage(
        tr(
          requireExplicitDependencies
            ? 'statusMessage.clipboardCutFailed'
            : 'statusMessage.clipboardCopyFailed',
        ),
      );
      return false;
    }
    clipboard = $state.snapshot(data);
    clipboardUnits = drawing.units;
    const operation = ++clipboardOperation;
    lastCopyOperation = operation;
    writeSystemClipboard(data, operation);
    return true;
  }

  function cutSelectionToClipboard() {
    if (rejectLockedSelection({ dimensions: true, hatches: true, texts: true }))
      return;
    if (!canCutClipboardSelection()) return;
    if (!copySelectionToClipboard(true)) return;
    deleteSelected();
  }

  async function pasteClipboard(): Promise<void> {
    if (isLocked(agentSession)) return;
    const operation = ++clipboardOperation;
    const revision = documentRevision;
    let systemData: ClipboardData | null = null;
    if (!clipboard || !systemWriteFailed) {
      try {
        const text = await systemClipboard.readText();
        systemData = parseClipboard(text, drawing.units);
      } catch {
        // The local clipboard remains available when browser permission is denied.
      }
    }
    if (
      operation !== clipboardOperation ||
      revision !== documentRevision ||
      isLocked(agentSession) ||
      operationActive ||
      gripDrag !== null ||
      pointsDrag !== null
    )
      return;
    const pastedClipboard = systemData ?? localClipboardForDocument();
    if (!pastedClipboard) {
      setStatusMessage(tr('statusMessage.clipboardSystemReadFailed'));
      return;
    }
    if (systemData) {
      clipboard = $state.snapshot(systemData);
      clipboardUnits = drawing.units;
      systemWriteFailed = false;
    }
    const fallbackLayer = clipboardFallbackLayer(
      drawing.layers,
      drawing.activeLayerId,
    );
    if (!fallbackLayer) {
      setStatusMessage(tr('statusMessage.clipboardNoLayer'));
      return;
    }
    const { width, height } = scene.camera.viewportSize;
    const target = scene.camera.screenToWorld({ x: width / 2, y: height / 2 });
    const bounds = pastedClipboard.bounds;
    const delta = {
      x: target.x - (bounds.minX + bounds.maxX) / 2,
      y: target.y - (bounds.minY + bounds.maxY) / 2,
    };
    const outcome = pasteFromClipboard(
      drawing,
      pastedClipboard,
      delta,
      createId,
      (layerId) => {
        const layer = layerMap.get(layerId);
        return layer?.visible && !layer.locked ? layerId : fallbackLayer.id;
      },
    );
    if (!outcome) {
      setStatusMessage(tr('statusMessage.clipboardPasteFailed'));
      return;
    }
    recordChange();
    drawing = outcome.document;
    selectedEntityIds = outcome.entityIds;
    selectedDimensionIds = outcome.dimensionIds;
    selectedHatchIds = outcome.hatchIds;
    selectedTextIds = outcome.textIds;
    selectedPoints = [];
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    if (!systemData)
      setStatusMessage(tr('statusMessage.clipboardSystemFallback'));
  }

  function nudgeSelected(dx: number, dy: number) {
    if (isLocked(agentSession)) return;
    if (!canMoveSelection(false)) return;
    const ids = new Set(selectedEntityIds);
    const textIds = new Set(selectedTextIds);
    const outcome = commands.applySmartWallEdit(
      drawing,
      { kind: 'translate', entityIds: [...ids], delta: { x: dx, y: dy } },
      createId,
      WALL_MERGE_TOLERANCE_PX / scene.camera.scale,
    );
    if (!outcome.ok) {
      setStatusMessage(tr('statusMessage.invalidInput'));
      return;
    }
    recordChange();
    drawing = outcome.document;
    if (textIds.size > 0)
      drawing.texts = (drawing.texts ?? []).map((text) =>
        textIds.has(text.id) ? translateText(text, { x: dx, y: dy }) : text,
      );
    const existingIds = new Set(drawing.entities.map((entity) => entity.id));
    selectedEntityIds = selectedEntityIds.filter((id) => existingIds.has(id));
    scene.setSelectedIds(selectedEntityIds);
    scene.setDocument(drawing);
  }
  function setSelectionLocked(locked: boolean) {
    if (isLocked(agentSession)) return;
    const ids = new Set(selectedEntityIds);
    if (
      drawing.entities.some(
        (entity) => ids.has(entity.id) && isSmartWall(entity),
      )
    ) {
      setStatusMessage(tr('statusMessage.lockSmartWall'));
      return;
    }
    const outcome = commands.setEntityLock(drawing, {
      entityIds: selectedEntityIds,
      dimensionIds: selectedDimensionIds,
      hatchIds: selectedHatchIds,
      textIds: selectedTextIds,
      locked,
    });
    if (!outcome.ok) {
      setStatusMessage(tr('statusMessage.invalidInput'));
      return;
    }
    if (outcome.changedIds.length === 0) return;
    recordChange();
    drawing = outcome.document;
    selectedPoints = [];
    scene.setDocument(drawing);
    clearTransformState();
  }

  function groupSelected() {
    if (isLocked(agentSession)) return;
    if (selectedEntityIds.length < 2) return;
    const ids = new Set(selectedEntityIds);
    const groupId = createId();
    recordChange();
    drawing.entities = drawing.entities.map((entity) =>
      ids.has(entity.id) ? { ...entity, groupId } : entity,
    );
    scene.setDocument(drawing);
  }

  function ungroupSelected() {
    if (isLocked(agentSession)) return;
    const ids = new Set(selectedEntityIds);
    if (
      !drawing.entities.some((entity) => ids.has(entity.id) && entity.groupId)
    )
      return;
    recordChange();
    drawing.entities = drawing.entities.map((entity) =>
      ids.has(entity.id) ? { ...entity, groupId: undefined } : entity,
    );
    scene.setDocument(drawing);
  }

  function singleSelectedDimension(): DimensionEntityData | undefined {
    if (selectedDimensionIds.length !== 1) return undefined;
    return drawing.dimensions.find(
      (candidate) => candidate.id === selectedDimensionIds[0],
    );
  }

  function selectedDimensionHasText(): boolean {
    const dimension = singleSelectedDimension();
    return !!dimension && dimension.type !== 'dimension_centerLine';
  }

  function syncDimensionTextDrafts() {
    const single =
      selectedDimensionIds.length === 1
        ? drawing.dimensions.find(
            (candidate) => candidate.id === selectedDimensionIds[0],
          )
        : undefined;
    if (!single) return;
    if (single.type === 'dimension_centerLine') {
      dimensionTextDraft = '#';
      dimTolUpperDraft = '';
      dimTolLowerDraft = '';
      return;
    }
    if (single.type === 'dimension_balloon') {
      dimensionTextDraft = single.text;
      dimTolUpperDraft = '';
      dimTolLowerDraft = '';
      dimWidthDraft = String(parseFloat(single.width.toFixed(6)));
      return;
    }
    dimensionTextDraft = single.textOverride ?? '#';
    dimTolUpperDraft = single.toleranceUpper?.toString() ?? '';
    dimTolLowerDraft = single.toleranceLower?.toString() ?? '';
  }

  function applyDimensionText() {
    if (isLocked(agentSession)) return;
    const id = selectedDimensionIds[0];
    const dimension = drawing.dimensions.find(
      (candidate) => candidate.id === id,
    );
    if (!id || !dimension) return;
    if (dimension.locked) {
      setStatusMessage(tr('statusMessage.entityLocked'));
      return;
    }
    if (dimension.type === 'dimension_centerLine') {
      setStatusMessage(tr('statusMessage.dimensionTextUnsupported'));
      return;
    }
    if (dimension.type === 'dimension_balloon') {
      const width = evaluateExpression(dimWidthDraft.trim(), drawing.units);
      if (width === null || width <= 0) {
        setStatusMessage(tr('statusMessage.invalidInput'));
        return;
      }
      recordChange();
      drawing.dimensions = drawing.dimensions.map((candidate) =>
        candidate.id === id && candidate.type === 'dimension_balloon'
          ? { ...candidate, text: dimensionTextDraft, width }
          : candidate,
      );
      scene.setDocument(drawing);
      lastBalloonText = dimensionTextDraft;
      return;
    }
    const parseTolerance = (raw: string): number | undefined | null => {
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      return evaluateExpression(trimmed, drawing.units);
    };
    const toleranceUpper = parseTolerance(dimTolUpperDraft);
    const toleranceLower = parseTolerance(dimTolLowerDraft);
    if (toleranceUpper === null || toleranceLower === null) {
      setStatusMessage(tr('statusMessage.invalidInput'));
      return;
    }
    recordChange();
    drawing.dimensions = drawing.dimensions.map((dimension) =>
      dimension.id === id
        ? {
            ...dimension,
            textOverride:
              dimensionTextDraft === '' ? undefined : dimensionTextDraft,
            toleranceUpper,
            toleranceLower,
          }
        : dimension,
    );
    scene.setDocument(drawing);
  }

  function pruneOrphanedHatches() {
    if (!drawing.hatches) return;
    drawing.hatches = hatchesWithBoundaries(drawing.hatches, drawing.entities);
  }
  /** `entitiesBefore`: the entities before the change, to keep dimensions where their deleted geometry was. */
  function pruneOrphanedDimensions(entitiesBefore: GeometryEntityData[]) {
    drawing.dimensions = dimensionsWithTargets(
      drawing.dimensions,
      drawing.entities,
      entitiesBefore,
    );
  }
  function deleteSelected() {
    if (isLocked(agentSession)) return;
    if (rejectLockedSelection({ dimensions: true, hatches: true, texts: true }))
      return;
    if (
      !selectedEntityIds.length &&
      !selectedDimensionIds.length &&
      !selectedHatchIds.length &&
      !selectedTextIds.length
    )
      return;
    const ids = new Set(selectedEntityIds);
    // Deleting walls re-resolves the remaining same-layer walls (shared core
    // path, same as the agent delete command); dimensions and hatches are
    // pruned or frozen inside the outcome.
    const outcome = commands.applySmartWallEdit(
      drawing,
      { kind: 'delete', entityIds: [...ids] },
      createId,
      WALL_MERGE_TOLERANCE_PX / scene.camera.scale,
    );
    if (!outcome.ok) {
      setStatusMessage(tr('statusMessage.invalidInput'));
      return;
    }
    recordChange();
    drawing = outcome.document;
    if (selectedDimensionIds.length) {
      const dimensionIds = new Set(selectedDimensionIds);
      drawing.dimensions = drawing.dimensions.filter(
        (dimension) => !dimensionIds.has(dimension.id),
      );
    }
    if (selectedHatchIds.length) {
      const hatchIds = new Set(selectedHatchIds);
      drawing.hatches = (drawing.hatches ?? []).filter(
        (hatch) => !hatchIds.has(hatch.id),
      );
    }
    if (selectedTextIds.length) {
      const textIds = new Set(selectedTextIds);
      drawing.texts = (drawing.texts ?? []).filter(
        (text) => !textIds.has(text.id),
      );
    }
    scene.clearSelection();
    scene.setDocument(drawing);
    selectedEntityIds = [];
    selectedDimensionIds = [];
    selectedHatchIds = [];
    selectedTextIds = [];
    selectedPoints = [];
    overlay.drawAssistant(
      scene.camera,
      [],
      [],
      null,
      null,
      hitRadiusPx,
      assistantReleaseRadiusPx,
      null,
      undefined,
      null,
      displayedGrips(),
    );
  }

  async function placeContextMenu(
    event: MouseEvent,
    menu: ContextMenuInput,
  ): Promise<void> {
    const area = sceneElement.closest<HTMLElement>('.drawing-area')!;
    const bounds = area.getBoundingClientRect();
    contextMenu = {
      ...menu,
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
    await tick();
    const element = area.querySelector<HTMLElement>('.canvas-context-menu');
    if (!contextMenu || !element) return;
    contextMenu.x = Math.max(
      4,
      Math.min(contextMenu.x, bounds.width - element.offsetWidth - 4),
    );
    contextMenu.y = Math.max(
      4,
      Math.min(contextMenu.y, bounds.height - element.offsetHeight - 4),
    );
  }

  /** Opens the context menu for a single selected dimension or hatch. */
  function openTargetContextMenu(
    event: MouseEvent,
    target: 'dimensionSelected' | 'hatch',
    dimensionId: string | null,
    hatchId: string | null,
  ): void {
    scene.clearSelection();
    selectedEntityIds = [];
    selectedPoints = [];
    selectedDimensionIds = dimensionId ? [dimensionId] : [];
    selectedHatchIds = hatchId ? [hatchId] : [];
    selectedTextIds = [];
    void placeContextMenu(event, { target });
  }

  function showCanvasContextMenu(event: MouseEvent) {
    event.preventDefault();
    const canvasBounds = sceneElement.getBoundingClientRect();
    const screenPoint = {
      x: event.clientX - canvasBounds.left,
      y: event.clientY - canvasBounds.top,
    };
    const text = scene.hitTextAt(screenPoint);
    if (text) {
      if (!selectedTextIds.includes(text.id)) {
        scene.clearSelection();
        selectedEntityIds = [];
        selectedDimensionIds = [];
        selectedHatchIds = [];
        selectedTextIds = [text.id];
        selectedPoints = [];
      }
      void placeContextMenu(event, { target: 'text' });
      return;
    }
    const labelDimension = dimensionTextAt(
      scene.camera.screenToWorld(screenPoint),
    );
    const hit = labelDimension ? null : scene.hitAt(screenPoint);
    if (hit && !scene.getSelectedIds().includes(hit.id))
      scene.selectAt(screenPoint);
    selectedEntityIds = scene.getSelectedIds();
    if (hit) {
      selectedDimensionIds = [];
      selectedHatchIds = [];
      selectedTextIds = [];
      selectedPoints = [];
    }
    const dimensionId =
      labelDimension ??
      (!hit
        ? dimensionHitAt(
            drawing.dimensions,
            drawing,
            scene.camera.screenToWorld(screenPoint),
            scene.hitRadiusWorld,
          )
        : null);
    if (dimensionId) {
      openTargetContextMenu(event, 'dimensionSelected', dimensionId, null);
      return;
    }
    const hatchId =
      !hit && !dimensionId
        ? hatchHitAt(
            drawing.hatches ?? [],
            drawing,
            scene.camera.screenToWorld(screenPoint),
          )
        : null;
    if (hatchId) {
      openTargetContextMenu(event, 'hatch', null, hatchId);
      return;
    }
    void placeContextMenu(event, { target: hit ? 'entity' : 'canvas' });
  }

  function openKeyboardShortcuts() {
    helpMenuOpen = false;
    keyboardOpen = true;
  }

  function openEditObjects() {
    if (selectedTextIds.length > 0) {
      setStatusMessage(tr('statusMessage.textEditObjectsUnsupported'));
      return;
    }
    const entity = drawing.entities.find(
      (candidate) => candidate.id === selectedEntityIds[0],
    );
    if (!entity) return;
    const layer = drawing.layers.find(
      (candidate) => candidate.id === entity.layerId,
    );
    editLockable =
      selectedEntityIds.length === 1 &&
      selectedDimensionIds.length === 0 &&
      selectedHatchIds.length === 0 &&
      !isSmartWall(entity);
    editValues.locked = !!entity.locked;
    editValues.layerId = entity.layerId;
    editValues.color = entity.color ?? layer?.color ?? '#e2e8f0';
    editValues.lineWidth = entity.lineWidth ?? layer?.lineWidth ?? 1;
    editValues.lineStyle = entity.lineStyle ?? layer?.lineStyle ?? 'solid';
    const arrowSource = drawing.entities.find(
      (candidate): candidate is LineEntityData | ArcEntityData =>
        selectedEntityIds.includes(candidate.id) &&
        (candidate.type === 'line' || candidate.type === 'arc'),
    );
    editArrowheads = !!arrowSource;
    editValues.arrowStart = !!arrowSource?.arrowStart;
    editValues.arrowEnd = !!arrowSource?.arrowEnd;
    editValues.arrowWidth = arrowSource?.arrowWidth ?? DEFAULT_ARROWHEAD_WIDTH;
    // Geometry fields (Graphite 10-24/10-25): the common values across the
    // selected plain entities, blank when a value is not common. Mixed-type
    // selections, rectangles and smart walls get no geometry fields.
    const geometryEntities =
      selectedDimensionIds.length === 0 && selectedHatchIds.length === 0
        ? drawing.entities.filter((candidate) =>
            selectedEntityIds.includes(candidate.id),
          )
        : [];
    const common = commonGeometryDraftsFor(geometryEntities);
    editGeometry = common?.kind ?? null;
    Object.assign(editValues, common?.drafts ?? EMPTY_GEOMETRY_DRAFTS);
    editError = undefined;
    editOpen = true;
  }

  function rejectEditObjects(key: TranslationKey): void {
    editError = key;
    setStatusMessage(tr(key));
  }

  function applyEditObjects() {
    editError = undefined;
    if (!selectedEntityIds.length) return;
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter((entity) => ids.has(entity.id));
    // Arrowhead controls edit lines and arcs atomically: unsupported types,
    // locked entities/layers and agent_running reject the whole apply.
    const arrowWidth = Math.max(
      0.1,
      Number(editValues.arrowWidth) || DEFAULT_ARROWHEAD_WIDTH,
    );
    const wantsArrows = editValues.arrowStart || editValues.arrowEnd;
    const arrowChangeRequested =
      editArrowheads &&
      selected.some((entity) => {
        if (entity.type !== 'line' && entity.type !== 'arc') return false;
        if (!!entity.arrowStart !== editValues.arrowStart) return true;
        if (!!entity.arrowEnd !== editValues.arrowEnd) return true;
        return wantsArrows
          ? (entity.arrowWidth ?? DEFAULT_ARROWHEAD_WIDTH) !== arrowWidth
          : entity.arrowWidth !== undefined;
      });
    if (arrowChangeRequested) {
      if (isLocked(agentSession)) {
        rejectEditObjects('statusMessage.agentRunning');
        return;
      }
      if (
        selected.some(
          (entity) => entity.type !== 'line' && entity.type !== 'arc',
        )
      ) {
        rejectEditObjects('statusMessage.arrowheadsUnsupported');
        return;
      }
      if (
        selected.some((entity) => {
          if (entity.locked && (!editLockable || editValues.locked))
            return true;
          return !!drawing.layers.find((layer) => layer.id === entity.layerId)
            ?.locked;
        })
      ) {
        rejectEditObjects('statusMessage.entityLocked');
        return;
      }
    }
    if (isLocked(agentSession)) {
      rejectEditObjects('statusMessage.agentRunning');
      return;
    }
    const lockChangeRequested =
      editLockable &&
      selected.some((entity) => !!entity.locked !== editValues.locked);
    if (lockChangeRequested && selected.some((entity) => isSmartWall(entity))) {
      rejectEditObjects('statusMessage.lockSmartWall');
      return;
    }
    const targetLayer = drawing.layers.find(
      (layer) => layer.id === editValues.layerId,
    );
    const canMoveToTarget =
      !!targetLayer && !targetLayer.locked && targetLayer.visible;
    // Geometry drafts (Graphite 10-24/10-25) edit the selected plain entities
    // atomically with the style changes; invalid values reject the whole
    // apply. A single entity keeps the strict semantics (empty rejects),
    // multi-selections treat blank fields as unchanged.
    const geometryTargets = editGeometry
      ? drawing.entities.filter((entity) => ids.has(entity.id))
      : [];
    const geometryUpdates = new Map<string, GeometryEntityData>();
    for (const target of geometryTargets) {
      const result =
        geometryTargets.length === 1
          ? applyGeometryDrafts(target, editValues, drawing.units)
          : applyCommonGeometryDrafts(target, editValues, drawing.units);
      if (!result.ok) {
        rejectEditObjects('statusMessage.invalidInput');
        return;
      }
      geometryUpdates.set(target.id, result.entity);
    }
    const geometryChanged = geometryTargets.some(
      (target) => !sameGeometry(target, geometryUpdates.get(target.id)!),
    );
    const entities = drawing.entities.map((entity) => {
      if (
        !ids.has(entity.id) ||
        (entity.locked && (!editLockable || editValues.locked))
      )
        return entity;
      const base = geometryUpdates.get(entity.id) ?? entity;
      const style = {
        layerId: canMoveToTarget ? editValues.layerId : entity.layerId,
        color: editValues.color,
        lineWidth: Math.max(0.1, Number(editValues.lineWidth) || 0.1),
        lineStyle: editValues.lineStyle,
      };
      let updated: GeometryEntityData;
      if (
        arrowChangeRequested &&
        (entity.type === 'line' || entity.type === 'arc')
      ) {
        // base carries the same type as entity (geometryUpdate keeps it).
        const arrowed = { ...base, ...style } as LineEntityData | ArcEntityData;
        for (const key of ['arrowStart', 'arrowEnd'] as const) {
          if (editValues[key]) arrowed[key] = true;
          else delete arrowed[key];
        }
        if (wantsArrows) arrowed.arrowWidth = arrowWidth;
        else delete arrowed.arrowWidth;
        updated = arrowed;
      } else {
        updated = { ...base, ...style };
      }
      return lockChangeRequested && editLockable
        ? { ...updated, locked: editValues.locked }
        : updated;
    });
    // Value-based no-op check: an apply that changes nothing creates no
    // history entry (references always differ after the spread above).
    const sameEditEntity = (
      a: GeometryEntityData,
      b: GeometryEntityData,
    ): boolean => {
      if (
        a.layerId !== b.layerId ||
        a.color !== b.color ||
        a.lineWidth !== b.lineWidth ||
        a.lineStyle !== b.lineStyle ||
        a.locked !== b.locked
      )
        return false;
      if (!sameGeometry(a, b)) return false;
      if (a.type !== 'line' && a.type !== 'arc') return true;
      if (b.type !== 'line' && b.type !== 'arc') return true;
      return (
        !!a.arrowStart === !!b.arrowStart &&
        !!a.arrowEnd === !!b.arrowEnd &&
        (a.arrowWidth ?? DEFAULT_ARROWHEAD_WIDTH) ===
          (b.arrowWidth ?? DEFAULT_ARROWHEAD_WIDTH)
      );
    };
    const editChanged = entities.some(
      (entity, index) => !sameEditEntity(entity, drawing.entities[index]!),
    );
    if (!editChanged) return;
    if (!editLockable && selected.some((entity) => entity.locked)) {
      rejectEditObjects('statusMessage.entityLocked');
      return;
    }
    recordChange();
    drawing.entities = entities;
    scene.setDocument(drawing);
    if (lockChangeRequested || geometryChanged) {
      selectedPoints = [];
      clearTransformState();
    }
    const layerId = selectedLayerId(
      drawing.entities,
      drawing.dimensions,
      selectedEntityIds,
      selectedDimensionIds,
    );
    if (layerId) setActiveLayer(layerId, false);
  }

  function entityLabel(type: GeometryEntityData['type']) {
    return tr(`tools.${type}` as TranslationKey);
  }

  function operationTitleKey(kind: OperationKind): TranslationKey {
    const keys: Record<OperationKind, TranslationKey> = {
      linear: 'tools.duplicateLinear',
      polar: 'tools.duplicatePolar',
      offset: 'tools.offset',
      path: 'tools.copyPath',
    };
    return keys[kind];
  }

  function selectedBoundaryIds(): string[] {
    const selected = selectedEntityIds
      .map((id) => drawing.entities.find((entity) => entity.id === id))
      .filter((entity): entity is GeometryEntityData => !!entity);
    // Graphite "Specifying the Fill or Crosshatch Area": the whole selection
    // may form closed loops from lines, arcs and open polylines. When it does
    // not, fall back to the legacy closed-entity subset.
    if (selected.length > 0 && assembleBoundaryLoops(selected) !== null)
      return selected.map((entity) => entity.id);
    return closedBoundaryIds(selectedEntityIds, drawing.entities);
  }
  function showHatchDone(kind: 'pattern' | 'solid') {
    setStatusMessage(
      tr(
        kind === 'solid' ? 'statusMessage.fillDone' : 'statusMessage.hatchDone',
      ),
    );
  }
  function createHatch(
    kind: 'pattern' | 'solid',
    patternId = 'lines-45',
    spacing = 2,
    angleDeg = 45,
  ) {
    if (isLocked(agentSession)) return;
    const boundaries = selectedBoundaryIds();
    if (boundaries.length === 0) {
      setStatusMessage(tr('statusMessage.selectClosedBoundaries'));
      return;
    }
    const pattern = getHatchPattern(patternId) ?? HATCH_PATTERNS[0]!;
    recordChange();
    const hatch: HatchEntityData = {
      id: createId(),
      type: 'hatch',
      kind,
      pattern: pattern.id,
      spacing: kind === 'solid' ? pattern.spacing : spacing,
      angle: kind === 'solid' ? pattern.angle : (angleDeg * Math.PI) / 180,
      layerId: drawing.activeLayerId,
      boundaries,
    };
    drawing.hatches = [...(drawing.hatches ?? []), hatch];
    scene.setDocument(drawing);
    showHatchDone(hatch.kind);
  }
  /** The single selected hatch when no entities are selected (edit target). */
  function singleSelectedHatch(): HatchEntityData | undefined {
    if (
      selectedHatchIds.length !== 1 ||
      selectedEntityIds.length > 0 ||
      selectedDimensionIds.length > 0
    )
      return undefined;
    return (drawing.hatches ?? []).find(
      (hatch) => hatch.id === selectedHatchIds[0],
    );
  }
  /** Fill command: converts a single selected hatch to solid, else fills the selection. */
  function fillCommand() {
    if (isLocked(agentSession)) return;
    const editTarget = singleSelectedHatch();
    if (editTarget) {
      if (editTarget.locked) {
        setStatusMessage(tr('statusMessage.entityLocked'));
        return;
      }
      recordChange();
      drawing.hatches = (drawing.hatches ?? []).map((hatch) =>
        hatch.id === editTarget.id ? { ...hatch, kind: 'solid' } : hatch,
      );
      scene.setDocument(drawing);
      showHatchDone('solid');
      return;
    }
    createHatch('solid');
  }
  function openHatchDialog() {
    const editTarget = singleSelectedHatch();
    if (editTarget?.locked) {
      setStatusMessage(tr('statusMessage.entityLocked'));
      return;
    }
    hatchEditId = editTarget?.id ?? null;
    if (!editTarget && selectedBoundaryIds().length === 0) {
      setStatusMessage(tr('statusMessage.selectClosedBoundaries'));
      return;
    }
    hatchOpen = true;
  }
  const hatchEditInitial = $derived.by(() => {
    const hatch = (drawing.hatches ?? []).find(
      (candidate) => candidate.id === hatchEditId,
    );
    return hatch
      ? {
          patternId: hatch.pattern,
          spacing: hatch.spacing,
          angleDeg: (hatch.angle * 180) / Math.PI,
        }
      : null;
  });
  function applyHatchDialog(
    patternId: string,
    spacing: number,
    angleDeg: number,
  ) {
    if (isLocked(agentSession)) return;
    if (
      !Number.isFinite(spacing) ||
      spacing <= 0 ||
      !Number.isFinite(angleDeg)
    ) {
      setStatusMessage(tr('hatch.invalidValues'));
      return;
    }
    if (hatchEditId) {
      const edited = (drawing.hatches ?? []).find(
        (hatch) => hatch.id === hatchEditId,
      );
      if (edited?.locked) {
        setStatusMessage(tr('statusMessage.entityLocked'));
        return;
      }
      const pattern = getHatchPattern(patternId) ?? HATCH_PATTERNS[0]!;
      // Applying an unchanged pattern keeps a solid fill solid; picking a
      // different pattern converts it to pattern fill (crosshatch only for
      // patterns with cross: true).
      const resultKind =
        edited?.kind === 'solid' && patternId === edited.pattern
          ? 'solid'
          : 'pattern';
      recordChange();
      drawing.hatches = (drawing.hatches ?? []).map((hatch) => {
        if (hatch.id !== hatchEditId) return hatch;
        return {
          ...hatch,
          kind: resultKind,
          pattern: pattern.id,
          spacing,
          angle: (angleDeg * Math.PI) / 180,
        };
      });
      scene.setDocument(drawing);
      showHatchDone(resultKind);
      hatchEditId = null;
      hatchOpen = false;
      return;
    }
    createHatch('pattern', patternId, spacing, angleDeg);
    hatchOpen = false;
  }
  function openOperationDialog(kind: OperationKind) {
    if (isLocked(agentSession) || !canCopySelection()) return;
    contextMenu = null;
    operationKind = kind;
    operationError = false;
    operationLimitExceeded = false;
    if (kind === 'polar') {
      const ids = new Set(selectedEntityIds);
      const selected = drawing.entities.filter((entity) => ids.has(entity.id));
      const bounds = combinedBounds(selected);
      if (bounds) {
        operationValues.centerX = Number(
          ((bounds.minX + bounds.maxX) / 2).toFixed(drawing.precision),
        );
        operationValues.centerY = Number(
          ((bounds.minY + bounds.maxY) / 2).toFixed(drawing.precision),
        );
      }
    }
    if (kind === 'path') {
      operationValues.pathId =
        drawing.entities.find(
          (entity) => entity.type === 'line' || entity.type === 'polyline',
        )?.id ?? '';
    }
    operationOpen = true;
  }

  function applyOperation() {
    if (isLocked(agentSession)) return;
    operationError = false;
    operationLimitExceeded = false;
    if (!canCopySelection()) {
      operationOpen = false;
      return;
    }
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter((entity) => ids.has(entity.id));
    if (!selected.length) {
      operationOpen = false;
      return;
    }
    let copies: GeometryEntityData[] = [];
    if (operationKind === 'linear') {
      const countX = Math.floor(operationValues.countX),
        countY = Math.floor(operationValues.countY);
      if (
        !Number.isFinite(countX) ||
        !Number.isFinite(countY) ||
        countX < 1 ||
        countY < 1 ||
        !Number.isFinite(operationValues.stepX) ||
        !Number.isFinite(operationValues.stepY)
      ) {
        operationError = true;
        return;
      }
      if ((countX * countY - 1) * selected.length > MAX_DUPLICATE_COPIES) {
        operationLimitExceeded = true;
        return;
      }
      copies = linearDuplicateEntities(
        selected,
        countX,
        countY,
        operationValues.stepX,
        operationValues.stepY,
        createId,
      );
    } else if (operationKind === 'polar') {
      const count = Math.floor(operationValues.count);
      if (
        !Number.isFinite(count) ||
        count < 2 ||
        !Number.isFinite(operationValues.centerX) ||
        !Number.isFinite(operationValues.centerY) ||
        !Number.isFinite(operationValues.totalAngle)
      ) {
        operationError = true;
        return;
      }
      if ((count - 1) * selected.length > MAX_DUPLICATE_COPIES) {
        operationLimitExceeded = true;
        return;
      }
      copies = polarDuplicateEntities(
        selected,
        { x: operationValues.centerX, y: operationValues.centerY },
        count,
        (operationValues.totalAngle * Math.PI) / 180,
        operationValues.rotateObjects,
        createId,
      );
    } else if (operationKind === 'offset') {
      if (!Number.isFinite(operationValues.distance)) {
        operationError = true;
        return;
      }
      const offset = cloneEntities(selected, { x: 0, y: 0 }, createId).map(
        (entity) => offsetEntity(entity, operationValues.distance),
      );
      if (offset.some((entity) => entity === null)) {
        operationError = true;
        return;
      }
      copies = offset as GeometryEntityData[];
    } else {
      const path = drawing.entities.find(
        (
          entity,
        ): entity is Extract<
          GeometryEntityData,
          { type: 'line' | 'polyline' }
        > =>
          entity.id === operationValues.pathId &&
          (entity.type === 'line' || entity.type === 'polyline'),
      );
      const count = Math.floor(operationValues.pathCount);
      if (
        !path ||
        !Number.isFinite(count) ||
        count < 2 ||
        !Number.isFinite(operationValues.pathStep) ||
        operationValues.pathStep <= 0
      ) {
        operationError = true;
        return;
      }
      if ((count - 1) * selected.length > MAX_DUPLICATE_COPIES) {
        operationLimitExceeded = true;
        return;
      }
      copies =
        copyEntitiesAlongPath(
          selected,
          path,
          count,
          operationValues.pathStep,
          operationValues.rotateToPath,
          createId,
        ) ?? [];
      if (copies.length !== (count - 1) * selected.length) {
        operationError = true;
        return;
      }
    }
    if (!copies.length) {
      operationOpen = false;
      return;
    }
    recordChange();
    drawing.entities = [...drawing.entities, ...copies];
    selectedEntityIds = copies.map((entity) => entity.id);
    selectedDimensionIds = [];
    selectedPoints = [];
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    operationOpen = false;
  }

  function openDivideDialog() {
    if (isLocked(agentSession)) return;
    if (!canTransformSelection()) return;
    contextMenu = null;
    divideError = false;
    divideCount = 2;
    divideOpen = true;
  }

  const divideRejectionKeys: Record<DivideRejection, TranslationKey> = {
    invalidCount: 'divide.invalidCount',
    smartWall: 'statusMessage.divideSmartWall',
    unsupported: 'statusMessage.divideUnsupported',
    degenerate: 'statusMessage.divideDegenerate',
    hatchBoundary: 'statusMessage.divideHatchBoundary',
    entityLocked: 'statusMessage.entityLocked',
    tooManyParts: 'statusMessage.divideTooManyParts',
  };

  function applyDivideCommand() {
    if (isLocked(agentSession)) return;
    if (rejectLockedSelection()) {
      divideOpen = false;
      return;
    }
    divideError = false;
    if (!Number.isInteger(divideCount) || divideCount < 2) {
      divideError = true;
      return;
    }
    const outcome = applyDivide(
      drawing,
      selectedEntityIds,
      divideCount,
      createId,
    );
    if (!outcome.ok) {
      // Rejected selections leave document and revision untouched.
      divideOpen = false;
      setStatusMessage(tr(divideRejectionKeys[outcome.reason]));
      return;
    }
    // One history entry for the whole command.
    recordChange();
    drawing.entities = outcome.document.entities;
    drawing.dimensions = outcome.document.dimensions;
    drawing.hatches = outcome.document.hatches;
    // Select the fragments so the division points show through the existing
    // grip and point-selection mechanisms.
    selectedEntityIds = outcome.fragmentIds;
    selectedDimensionIds = [];
    selectedHatchIds = [];
    selectedPoints = [];
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    divideOpen = false;
    // Equal parts can render pixel-identical to the original (collinear
    // fragments), so confirm the command in the message line.
    setStatusMessage(tr('statusMessage.divideDone'));
  }

  function selectedFlooringRectangle(): RectangleEntityData | null {
    if (
      selectedEntityIds.length !== 1 ||
      selectedDimensionIds.length > 0 ||
      selectedHatchIds.length > 0 ||
      selectedTextIds.length > 0
    )
      return null;
    const entity = entityMap.get(selectedEntityIds[0]!);
    if (!entity || entity.type !== 'rectangle' || entity.locked) return null;
    const layer = layerMap.get(entity.layerId);
    return layer?.visible && !layer.locked ? entity : null;
  }

  function openFlooringDialog() {
    if (isLocked(agentSession)) return;
    if (!selectedFlooringRectangle()) {
      setStatusMessage(tr('flooringDialog.unsupported'));
      return;
    }
    contextMenu = null;
    flooringOpen = true;
  }

  const flooringRejectionKeys: Record<FlooringRejection, TranslationKey> = {
    invalidValues: 'flooringDialog.invalidValues',
    degenerate: 'flooringDialog.degenerate',
    tooManyTiles: 'flooringDialog.tooManyTiles',
  };

  function applyFlooringGrid(
    values: FlooringGridValues,
  ): TranslationKey | null {
    if (isLocked(agentSession)) return 'flooringDialog.unsupported';
    const rectangle = selectedFlooringRectangle();
    if (!rectangle) return 'flooringDialog.unsupported';
    const plan = planFlooringGrid(rectangle, values);
    if (!plan.ok) return flooringRejectionKeys[plan.reason];
    const tiles: RectangleEntityData[] = plan.tiles.map((tile) => ({
      id: createId(),
      type: 'rectangle',
      layerId: rectangle.layerId,
      color: rectangle.color,
      lineWidth: rectangle.lineWidth,
      lineStyle: rectangle.lineStyle,
      origin: tile.origin,
      width: tile.width,
      height: tile.height,
      rotation: tile.rotation,
    }));
    // The complete grid is one history entry; rejected plans change nothing.
    recordChange();
    drawing.entities = [...drawing.entities, ...tiles];
    selectedEntityIds = [rectangle.id, ...tiles.map((tile) => tile.id)];
    selectedDimensionIds = [];
    selectedHatchIds = [];
    selectedTextIds = [];
    selectedPoints = [];
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    flooringOpen = false;
    setStatusMessage(tr('statusMessage.flooringDone'));
    return null;
  }

  function setLanguage(next: Locale) {
    locale = next;
    setLocale(next);
    clearStatusMessage();
  }

  const BASELINE_TOOL_DETAILS = {
    dimensionHorizontalBaseline: {
      baseStep: 'dimHorizontalBaselineBase',
      nextStep: 'dimHorizontalBaselineNext',
      zeroLengthKey: 'statusMessage.horizontalBaselineZeroLength',
    },
    dimensionVerticalBaseline: {
      baseStep: 'dimVerticalBaselineBase',
      nextStep: 'dimVerticalBaselineNext',
      zeroLengthKey: 'statusMessage.verticalBaselineZeroLength',
    },
    dimensionObliqueBaseline: {
      baseStep: 'dimObliqueBaselineBase',
      nextStep: 'dimObliqueBaselineNext',
      zeroLengthKey: 'statusMessage.obliqueBaselineZeroLength',
    },
    dimensionPerpendicularBaseline: {
      baseStep: 'dimPerpendicularBaselineBase',
      nextStep: 'dimPerpendicularBaselineNext',
      zeroLengthKey: 'statusMessage.perpendicularBaselineZeroLength',
    },
    dimensionHorizontalOrdinate: {
      baseStep: 'dimHorizontalOrdinateBase',
      nextStep: 'dimHorizontalOrdinateNext',
      zeroLengthKey: 'statusMessage.horizontalOrdinateZeroLength',
    },
    dimensionVerticalOrdinate: {
      baseStep: 'dimVerticalOrdinateBase',
      nextStep: 'dimVerticalOrdinateNext',
      zeroLengthKey: 'statusMessage.verticalOrdinateZeroLength',
    },
    dimensionPerpendicularOrdinate: {
      baseStep: 'dimPerpendicularOrdinateBase',
      nextStep: 'dimPerpendicularOrdinateNext',
      zeroLengthKey: 'statusMessage.perpendicularOrdinateZeroLength',
    },
  } as const satisfies Record<
    BaselineDimensionTool,
    {
      baseStep: HelpStep;
      nextStep: HelpStep;
      zeroLengthKey: TranslationKey;
    }
  >;

  const CHAIN_TOOL_DETAILS = {
    dimensionHorizontalChain: {
      baseStep: 'dimHorizontalChainBase',
      nextStep: 'dimHorizontalChainNext',
      zeroLengthKey: 'statusMessage.horizontalChainZeroLength',
    },
    dimensionVerticalChain: {
      baseStep: 'dimVerticalChainBase',
      nextStep: 'dimVerticalChainNext',
      zeroLengthKey: 'statusMessage.verticalChainZeroLength',
    },
    dimensionObliqueChain: {
      baseStep: 'dimObliqueChainBase',
      nextStep: 'dimObliqueChainNext',
      zeroLengthKey: 'statusMessage.obliqueChainZeroLength',
    },
    dimensionPerpendicularChain: {
      baseStep: 'dimPerpendicularChainBase',
      nextStep: 'dimPerpendicularChainNext',
      zeroLengthKey: 'statusMessage.perpendicularChainZeroLength',
    },
  } as const satisfies Record<
    ChainDimensionTool,
    {
      baseStep: HelpStep;
      nextStep: HelpStep;
      zeroLengthKey: TranslationKey;
    }
  >;

  function dimensionBuildInput(
    place: Vector2,
    id?: string,
    distanceOverride?: number,
    targetAnchor?: DimensionAnchorRef,
  ) {
    const baselineTarget =
      isBaselineDimensionTool(activeTool) &&
      dimensionPoints.length === 1 &&
      dimensionAnchors.length === 1
        ? (targetAnchor ?? null)
        : null;
    const chainTarget =
      isChainDimensionTool(activeTool) &&
      dimensionChainPoint !== null &&
      dimensionChainAnchor !== null
        ? (targetAnchor ?? null)
        : null;
    return {
      activeTool:
        activeTool === 'dimensionAuto'
          ? (dimensionAutoTool ?? activeTool)
          : activeTool,
      dimensionPoints: baselineTarget
        ? [dimensionPoints[0]!, place]
        : chainTarget
          ? [dimensionChainPoint!, place]
          : dimensionPoints,
      dimensionAnchors: baselineTarget
        ? [dimensionAnchors[0]!, baselineTarget]
        : chainTarget
          ? [dimensionChainAnchor!, chainTarget]
          : dimensionAnchors,
      dimensionBaselineIndex: dimensionBaselineCount,
      dimensionBaselineSpacing: 10 / MM_PER_UNIT[drawing.units],
      dimensionOrdinateOffset,
      dimensionChainOffset,
      dimensionChainIndex: dimensionChainCount,
      dimensionChainDirection,
      dimensionRadialTargetId,
      dimensionRadialMode,
      dimensionRadialInside,
      dimensionArcLengthTargetId,
      dimensionArcLengthStartAngle,
      dimensionArcLengthMidAngle,
      dimensionArcLengthEndAngle,
      dimensionCenterLineTargetId,
      dimensionCenterLineOverlap: 3 / MM_PER_UNIT[drawing.units],
      dimensionCenterLineThread,
      dimensionBalloonAnchor,
      dimensionBalloonText: hudValues.text ?? defaultBalloonText(),
      dimensionBalloonWidth: balloonWidthDraft(),
      dimensionAngularLines,
      dimensionPerpendicularBaselineId,
      layers: drawing.layers,
      activeLayerId: drawing.activeLayerId,
      entities: drawing.entities,
      place,
      id,
      distanceOverride,
    };
  }
  function dimensionHelpStep(): HelpStep {
    if (activeTool === 'dimensionAuto') {
      if (dimensionAutoStage === 'select') return 'dimAutoFirst';
      if (dimensionAutoStage === 'secondLine') return 'dimAutoSecond';
      if (dimensionAutoTool === 'dimensionRadial') return 'dimRadialPlace';
      if (dimensionAutoTool === 'dimensionAngular') return 'dimAngularPlace';
      return 'dimPlace';
    }
    if (isBaselineDimensionTool(activeTool)) {
      const details = BASELINE_TOOL_DETAILS[activeTool];
      return dimensionPoints.length === 0 ? details.baseStep : details.nextStep;
    }
    if (isChainDimensionTool(activeTool)) {
      const details = CHAIN_TOOL_DETAILS[activeTool];
      return dimensionChainPoint === null ? details.baseStep : details.nextStep;
    }
    if (activeTool === 'dimensionRadial')
      return dimensionRadialTargetId ? 'dimRadialPlace' : 'dimRadial';
    if (activeTool === 'dimensionCenterLine')
      return dimensionCenterLineTargetId
        ? 'dimCenterLinePlace'
        : 'dimCenterLinePick';
    if (activeTool === 'dimensionBalloon')
      return dimensionBalloonAnchor ? 'dimBalloonPlace' : 'dimBalloonAnchor';
    if (activeTool === 'dimensionArcLength') {
      if (dimensionArcLengthEndAngle !== null) return 'dimArcLengthPlace';
      if (dimensionArcLengthMidAngle !== null) return 'dimArcLengthEnd';
      if (dimensionArcLengthStartAngle !== null) return 'dimArcLengthMid';
      return 'dimArcLength';
    }
    if (activeTool === 'dimensionAngular') {
      if (dimensionAngularLines.length === 0) return 'dimAngularFirst';
      if (dimensionAngularLines.length === 1) return 'dimAngularSecond';
      return 'dimAngularPlace';
    }
    if (dimensionPoints.length === 0) return 'dimFirst';
    if (dimensionPoints.length === 1) return 'dimSecond';
    return 'dimPlace';
  }

  function finishEntity(entity: GeometryEntityData | null) {
    if (isLocked(agentSession)) return;
    if (!entity) return;
    if (
      activeTool === 'constructionLine' &&
      constructionInfinite &&
      entity.type === 'line'
    ) {
      entity = { ...entity, infiniteConstruction: true };
    }
    recordChange();
    let added: GeometryEntityData | null = entity;
    if (isSmartWall(entity)) {
      // Smart Wall: trim/merge against same-layer walls before adding.
      const entitiesBefore = drawing.entities;
      const update = applySmartWall(
        drawing.entities,
        entity,
        createId,
        WALL_MERGE_TOLERANCE_PX / scene.camera.scale,
      );
      if (update) {
        const replacements = new Map(
          update.replacements.map((replacement) => [
            replacement.id,
            replacement,
          ]),
        );
        drawing.entities = drawing.entities
          .filter((candidate) => !update.removedIds.includes(candidate.id))
          .map((candidate) => replacements.get(candidate.id) ?? candidate)
          .concat(update.additions);
        // Walls that kept their id with changed vertices remap their anchors.
        drawing.dimensions = [
          ...remapChangedPolylineAnchors(
            drawing.dimensions,
            entitiesBefore,
            drawing.entities,
          ),
        ];
        pruneOrphanedHatches();
        pruneOrphanedDimensions(entitiesBefore);
        added = update.primary;
        if (!added) setStatusMessage(tr('statusMessage.wallAbsorbed'));
      }
    } else {
      const existing = drawing.entities.some(
        (candidate) => candidate.id === entity.id,
      );
      drawing.entities = existing
        ? drawing.entities.map((candidate) =>
            candidate.id === entity.id ? entity : candidate,
          )
        : [...drawing.entities, entity];
    }
    lastCreatedEntity = added;
    scene.setDocument(drawing);
    if (toolMachine.isActive && activeTool === 'polyline') {
      chainEntityIds = [...new Set([...chainEntityIds, entity.id])];
    }
    if (!toolMachine.isActive) {
      assistant.clearWakePoints();
      if (wakeTimer) {
        clearTimeout(wakeTimer);
        wakeTimer = undefined;
      }
      constructionGuidesSuppressed = true;
      guideSuppressionPosition = null;
      overlay.drawAssistant(
        scene.camera,
        [],
        [],
        null,
        null,
        hitRadiusPx,
        assistantReleaseRadiusPx,
        null,
        undefined,
        null,
        displayedGrips(),
      );
    }
    operationActive = toolMachine.isActive;
    hudValues = {};
  }

  /** Flips the smart wall to the other side of the dragged line (Shift key or HUD button). */
  function toggleWallFlip() {
    wallFlip = !wallFlip;
    toolMachine.setWallFlip(wallFlip);
    refreshAssistant();
  }

  // Fields whose typed value Enter could not evaluate; typing again clears the mark.
  let rejectedHudFields = $state<string[]>([]);
  function rejectHudField(field: string) {
    rejectedHudFields = [...rejectedHudFields, field];
    setStatusMessage(tr('statusMessage.invalidInput'));
  }

  // Effective chamfer distance: HUD draft, stored value or Graphite default.
  // Reports invalid input and returns null without touching the document.
  function resolveChamferDistance(): number | null {
    const raw = hudValues.distance?.trim();
    if (!raw) return chamferDistance ?? defaultChamferDistance(drawing.units);
    const value = evaluateExpression(raw, drawing.units);
    if (value === null || !Number.isFinite(value)) {
      rejectHudField('distance');
      return null;
    }
    if (value <= 0) {
      rejectedHudFields = [...rejectedHudFields, 'distance'];
      setStatusMessage(tr('statusMessage.chamferInvalidDistance'));
      return null;
    }
    return value;
  }

  function resolveAngularChamferValues(): {
    distance: number;
    angle: number;
  } | null {
    const distanceRaw = hudValues.distance?.trim();
    let distance =
      angularChamferDistance ?? defaultChamferDistance(drawing.units);
    if (distanceRaw) {
      const value = evaluateExpression(distanceRaw, drawing.units);
      if (value === null || !Number.isFinite(value)) {
        rejectHudField('distance');
        return null;
      }
      distance = value;
    }
    if (distance <= 0) {
      rejectedHudFields = [...rejectedHudFields, 'distance'];
      setStatusMessage(tr('statusMessage.chamferInvalidDistance'));
      return null;
    }

    const angleRaw = hudValues.angle?.trim();
    let angle = angularChamferAngle ?? DEFAULT_ANGULAR_CHAMFER_ANGLE;
    if (angleRaw) {
      const value = evaluateAngleExpression(angleRaw);
      if (value === null || !Number.isFinite(value)) {
        rejectHudField('angle');
        return null;
      }
      angle = value;
    }
    if (angle <= 0 || angle >= 180) {
      rejectedHudFields = [...rejectedHudFields, 'angle'];
      setStatusMessage(tr('statusMessage.angularChamferInvalidAngle'));
      return null;
    }
    return { distance, angle };
  }

  // Effective fillet radius: HUD draft, stored value or Graphite default.
  // Reports invalid input and returns null without touching the document.
  function resolveFilletRadius(): number | null {
    const raw = hudValues.radius?.trim();
    if (!raw) return filletRadius ?? defaultFilletRadius(drawing.units);
    const value = evaluateExpression(raw, drawing.units);
    if (value === null || !Number.isFinite(value)) {
      rejectHudField('radius');
      return null;
    }
    if (value <= 0) {
      rejectedHudFields = [...rejectedHudFields, 'radius'];
      setStatusMessage(tr('statusMessage.filletInvalidRadius'));
      return null;
    }
    return value;
  }

  // Enter in select: apply typed sizes to the selected entity (one undo step).
  function commitEntityParameters() {
    if (isLocked(agentSession)) return;
    const entity = parameterEntity();
    if (!entity) return;
    const values: EntityParameterValues = {};
    for (const field of statusFields) {
      const draft = hudValues[field];
      if (draft === undefined || draft.trim() === '') continue;
      const value = evaluateExpression(draft, drawing.units);
      if (value === null || !Number.isFinite(value)) {
        rejectHudField(field);
        return;
      }
      values[field as EntityParameterField] = value;
    }
    if (Object.keys(values).length === 0) return;
    const next = applyEntityParameters(entity, values);
    if (!next) {
      setStatusMessage(tr('operations.invalid'));
      return;
    }
    recordChange();
    drawing.entities = drawing.entities.map((candidate) =>
      candidate.id === entity.id ? next : candidate,
    );
    scene.setDocument(drawing);
    syncSelectionFromScene();
    clearTransformState();
    (globalThis.document.activeElement as HTMLElement | null)?.blur();
  }

  function commitHud(copyModifier = false) {
    if (isLocked(agentSession)) return;
    if (activeTool === 'dimensionBalloon') {
      commitBalloonDimension();
      return;
    }
    if (isDimensionTool(activeTool)) {
      commitDimensionDistance();
      return;
    }
    if (activeTool === 'select') {
      commitEntityParameters();
      return;
    }
    // parallelLine is handled in placeDrawingPoint, not by toolMachine.
    // Skip commitExact to avoid activating the toolMachine.
    if (activeTool === 'parallelLine') {
      hudValues = {};
      return;
    }
    // Chamfer stores the distance for the next two line picks.
    if (activeTool === 'chamfer') {
      const value = resolveChamferDistance();
      if (value === null) return;
      if (hudValues.distance?.trim()) chamferDistance = value;
      hudValues = {};
      return;
    }
    if (activeTool === 'chamferAngular') {
      const values = resolveAngularChamferValues();
      if (values === null) return;
      if (hudValues.distance?.trim()) angularChamferDistance = values.distance;
      if (hudValues.angle?.trim()) angularChamferAngle = values.angle;
      hudValues = {};
      return;
    }
    // Fillet stores the radius for the next two line picks.
    if (activeTool === 'fillet') {
      const value = resolveFilletRadius();
      if (value === null) return;
      if (hudValues.radius?.trim()) filletRadius = value;
      hudValues = {};
      return;
    }
    // Tangent circle: diameter is stored in component state, entities are
    // picked via hit-testing in placeDrawingPoint.
    if (activeTool === 'circle' && circleMode === 'tangent') {
      const draft = hudValues.diameter;
      if (draft !== undefined && draft.trim() !== '') {
        const value = evaluateExpression(draft, drawing.units);
        if (value === null || !Number.isFinite(value) || value <= 0) {
          rejectHudField('diameter');
          return;
        }
        tangentDiameter = value;
      }
      hudValues = {};
      return;
    }
    const input: ExactInput & { x?: number; y?: number; factor?: number } = {};
    for (const field of statusFields) {
      const draft = hudValues[field];
      if (draft !== undefined && draft.trim() === '') continue;
      const skipLiveValue =
        activeTool === 'circle' &&
        field === 'radius' &&
        hudValues.diameter !== undefined;
      let value: number | null | undefined;
      if (draft !== undefined) value = evaluateExpression(draft, drawing.units);
      else if (!skipLiveValue) value = liveStatusValue(field);
      if (value === undefined) continue;
      if (value === null || !Number.isFinite(value)) {
        rejectHudField(field);
        return;
      }
      if (field === 'sides' && (value < 3 || !Number.isInteger(value))) {
        rejectHudField(field);
        return;
      }
      if (
        field === 'x' ||
        field === 'y' ||
        field === 'length' ||
        field === 'distance' ||
        field === 'angle' ||
        field === 'width' ||
        field === 'height' ||
        field === 'radius' ||
        field === 'diameter' ||
        field === 'factor' ||
        field === 'thickness' ||
        field === 'sides'
      )
        input[field] = value;
    }
    if (!transformBasePoint && pointSizingActive()) {
      // Graphite "Sizing an Object with the Move Tool": typed X/Y values move
      // the selected points directly, without a reference-point pick.
      const dx = input.x ?? 0;
      const dy = input.y ?? 0;
      if (Math.hypot(dx, dy) >= 1e-10) moveSelectedPointsBy({ x: dx, y: dy });
      hudValues = {};
      return;
    }
    if ((activeTool === 'move' || activeTool === 'copy') && !transformBasePoint)
      return;
    if (
      (activeTool === 'move' || activeTool === 'copy') &&
      transformBasePoint
    ) {
      const dx = input.x ?? 0;
      const dy = input.y ?? 0;
      transformSelectedTo(
        { x: transformBasePoint.x + dx, y: transformBasePoint.y + dy },
        activeTool === 'copy' || copyModifier,
      );
      return;
    }
    if (activeTool === 'rotate' && transformBasePoint) {
      const degrees = input.angle;
      if (degrees === undefined) return;
      const radians = (degrees * Math.PI) / 180;
      if (Math.abs(radians) < 1e-10) {
        clearTransformState();
        return;
      }
      applyEntityTransform(
        (entity) => rotateEntity(entity, transformBasePoint!, radians),
        copyModifier,
        true,
      );
      return;
    }
    if (activeTool === 'scale' && transformBasePoint) {
      const factor = input.factor;
      if (factor === undefined) return;
      if (factor <= 0 || !Number.isFinite(factor)) {
        setStatusMessage(tr('operations.invalid'));
        return;
      }
      applyEntityTransform(
        (entity) => scaleEntity(entity, transformBasePoint!, factor)!,
        copyModifier,
      );
      return;
    }
    if (activeTool === 'stretch' && transformBasePoint) {
      const factor = input.factor;
      const degrees = input.angle;
      if (factor === undefined || degrees === undefined) return;
      if (factor <= 0 || !Number.isFinite(factor)) {
        setStatusMessage(tr('operations.invalid'));
        return;
      }
      const ids = new Set(selectedEntityIds);
      if (
        drawing.entities.some(
          (entity) => ids.has(entity.id) && !canStretchEntity(entity),
        )
      ) {
        setStatusMessage(tr('statusMessage.stretchUnsupported'));
        return;
      }
      const radians = (degrees * Math.PI) / 180;
      applyEntityTransform(
        (entity) =>
          stretchEntity(entity, transformBasePoint!, radians, factor)!,
        copyModifier,
      );
      return;
    }
    if (
      activeTool === 'rotate' ||
      activeTool === 'mirror' ||
      activeTool === 'scale' ||
      activeTool === 'stretch'
    )
      return;
    const entity = toolMachine.commitExact(
      input,
      drawing.activeLayerId,
      createId(),
    );
    syncToolPointCount();
    finishEntity(entity);
    operationActive = toolMachine.isActive;
    hudValues = {};
    constructionGuidesSuppressed = true;
    guideSuppressionPosition = null;
    if (scene && overlay)
      overlay.drawAssistant(
        scene.camera,
        assistant.getWakePoints(),
        [],
        null,
        null,
        hitRadiusPx,
        assistantReleaseRadiusPx,
      );
  }

  // Ctrl/Alt+click with a drawing tool duplicates the last created entity at the clicked reference point.
  function copyLastEntity(target: { x: number; y: number }) {
    if (isLocked(agentSession)) return;
    if (!lastCreatedEntity) return;
    const reference = entityReferencePoint(lastCreatedEntity);
    const copies = cloneEntities(
      [lastCreatedEntity],
      { x: target.x - reference.x, y: target.y - reference.y },
      createId,
    );
    recordChange();
    drawing.entities = [...drawing.entities, ...copies];
    scene.setDocument(drawing);
    selectedEntityIds = copies.map((entity) => entity.id);
    selectedDimensionIds = [];
    selectedPoints = [];
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    lastCreatedEntity = copies[0]!;
  }

  function endChain() {
    toolMachine.cancel();
    syncToolPointCount();
    operationActive = false;
    chainEntityIds = [];
    hudValues = {};
  }

  // True when a tangent arc restarted the polyline chain at the arc end and
  // no new segment exists yet: Esc steps back over the arc.
  function stepsBackOverTangentArc(): boolean {
    if (activeTool !== 'polyline' || toolMachine.pointCount !== 1) return false;
    const lastId = chainEntityIds.at(-1);
    return lastId !== undefined && entityMap.get(lastId)?.type === 'arc';
  }

  // Esc removes only the last segment of the current line/polyline chain.
  function removeLastChainSegment() {
    if (isLocked(agentSession)) return;
    if (chainEntityIds.some((id) => entityMap.get(id)?.locked)) {
      setStatusMessage(tr('statusMessage.entityLocked'));
      return;
    }
    // A tangent arc restarted the chain at the arc end and no new segment
    // exists yet: Esc steps back over the arc and resumes the polyline
    // part before it.
    if (stepsBackOverTangentArc()) {
      const arcId = chainEntityIds.at(-1)!;
      const arc = entityMap.get(arcId);
      if (arc?.type === 'arc') {
        const previousId = chainEntityIds.at(-2);
        const previous = previousId ? entityMap.get(previousId) : undefined;
        recordChange();
        const entitiesBefore = drawing.entities;
        drawing.entities = drawing.entities.filter(
          (entity) => entity.id !== arcId,
        );
        chainEntityIds = chainEntityIds.slice(0, -1);
        if (previous?.type === 'polyline') {
          toolMachine.restoreChain(previous.vertices, previous.id);
        } else {
          toolMachine.cancel();
        }
        syncToolPointCount();
        scene.setDocument(drawing);
        pruneOrphanedHatches();
        pruneOrphanedDimensions(entitiesBefore);
        operationActive = toolMachine.isActive;
        hudValues = {};
        return;
      }
    }
    if (!toolMachine.removeLastSegment()) return;
    syncToolPointCount();
    recordChange();
    const entitiesBefore = drawing.entities;
    if (activeTool === 'polyline') {
      const id = chainEntityIds.at(-1);
      if (toolMachine.pointCount >= 2 && id) {
        const vertices = toolMachine
          .getPoints()
          .map((point) => ({ x: point.x, y: point.y }));
        drawing.entities = drawing.entities.map((entity) =>
          entity.id === id && entity.type === 'polyline'
            ? { ...entity, vertices }
            : entity,
        );
        scene.setDocument(drawing);
      } else {
        // The current part has no segments left: remove its entity and step
        // back to the previous chain part. A tangent arc restarts the chain
        // at the arc end; without a previous part the chain ends.
        const previousId = chainEntityIds.at(-2);
        const previous = previousId ? entityMap.get(previousId) : undefined;
        drawing.entities = drawing.entities.filter(
          (entity) => entity.id !== id,
        );
        chainEntityIds = chainEntityIds.slice(0, -1);
        if (previous?.type === 'arc') {
          toolMachine.restartChainAt(
            pointOnCircle(previous.center, previous.radius, previous.endAngle),
          );
          syncToolPointCount();
          scene.setDocument(drawing);
        } else {
          scene.setDocument(drawing);
          endChain();
        }
      }
    } else {
      const id = chainEntityIds.pop();
      if (id) {
        drawing.entities = drawing.entities.filter(
          (entity) => entity.id !== id,
        );
        scene.setDocument(drawing);
      }
    }
    pruneOrphanedHatches();
    pruneOrphanedDimensions(entitiesBefore);
    operationActive = toolMachine.isActive;
    hudValues = {};
  }

  // Delete/Backspace during a chain removes all segments of the current construction.
  function deleteChain() {
    if (isLocked(agentSession)) return;
    if (chainEntityIds.some((id) => entityMap.get(id)?.locked)) {
      setStatusMessage(tr('statusMessage.entityLocked'));
      return;
    }
    if (chainEntityIds.length > 0) {
      recordChange();
      const entitiesBefore = drawing.entities;
      const ids = new Set(chainEntityIds);
      drawing.entities = drawing.entities.filter(
        (entity) => !ids.has(entity.id),
      );
      pruneOrphanedHatches();
      pruneOrphanedDimensions(entitiesBefore);
      scene.setDocument(drawing);
    }
    endChain();
  }

  function newDrawing() {
    if (isLocked(agentSession)) return;
    if (!confirmDiscardChanges()) return;
    replaceDrawing(
      createEmptyDocument(
        {
          geometry: tr('layers.drawingName'),
          dimensions: tr('layers.dimensionsName'),
        },
        applicationDrawingSettings(),
      ),
      true,
    );
    currentPath = undefined;
    currentName = undefined;
    hasFileCopy = false;
    if (recoveryDataExists) void clearRecoveryData();
    clearStatusMessage();
    fileMenuOpen = false;
  }

  /** Runs a file menu action: any failure shows one message, the menu always closes. */
  async function runFileAction(action: () => Promise<void>) {
    try {
      await action();
    } catch {
      setStatusMessage(tr('statusMessage.fileError'));
    } finally {
      fileMenuOpen = false;
    }
  }

  async function refreshRecentFiles(): Promise<void> {
    try {
      recentFiles = await storage.listRecentFiles();
    } catch {
      recentFiles = [];
    }
  }

  function saveDrawing(saveAs = false) {
    return runFileAction(async () => {
      const content = serializeDocument(drawing);
      const result = await storage.saveFile(
        content,
        currentName ?? tr('files.untitledSnap'),
        [{ name: tr('files.snapDrawing'), extensions: ['snap'] }],
        saveAs ? undefined : currentPath,
      );
      if (result) {
        if (saveAs || !currentPath) currentName = result.name;
        if (result.confirmed && result.path) {
          currentPath = result.path;
          currentName = result.name;
          hasFileCopy = true;
          savedContent = content;
          // Edits made while the write was in flight are not on disk yet.
          isDirty = serializeDocument(drawing) !== content;
          await refreshRecentFiles();
          setStatusMessage(tr('statusMessage.saved'));
          // A confirmed save without newer edits retires the recovery copy,
          // unless an offer is still pending or the stored copy is damaged:
          // discarding those requires explicit confirmation.
          if (
            !isDirty &&
            recoveryDataExists &&
            !pendingRecovery &&
            !recoveryCorrupt
          )
            void clearRecoveryData();
        } else {
          // An unconfirmed Save As download must not retain the old handle:
          // the next Save would otherwise overwrite a different file.
          if (saveAs || !currentPath) {
            currentPath = undefined;
            hasFileCopy = false;
          }
          setStatusMessage(tr('statusMessage.downloadStarted'));
        }
      }
    });
  }

  function openDrawing() {
    return runFileAction(async () => {
      if (isLocked(agentSession)) return;
      const result = await storage.openFile([
        { name: tr('files.snapDrawing'), extensions: ['snap', 'json'] },
      ]);
      await finishOpenDrawing(result);
    });
  }

  function openRecentDrawing(id: string) {
    return runFileAction(async () => {
      if (isLocked(agentSession)) return;
      const result = await storage.openRecentFile(id, [
        { name: tr('files.snapDrawing'), extensions: ['snap', 'json'] },
      ]);
      await finishOpenDrawing(result);
    });
  }

  async function finishOpenDrawing(result: FileResult | null): Promise<void> {
    // Re-check after the await: the session may have locked while the
    // picker was open, and the picked file must not replace the document.
    if (isLocked(agentSession) || !result) return;
    const opened = parseDocument(result.content);
    if (!confirmDiscardChanges()) return;
    currentPath = result.path;
    currentName = result.name;
    hasFileCopy = true;
    replaceDrawing(opened, true);
    if (recoveryDataExists) void clearRecoveryData();
    scene.fitToContent();
    syncViewportReadout();
    await storage.rememberRecentFile(result, [
      { name: tr('files.snapDrawing'), extensions: ['snap', 'json'] },
    ]);
    await refreshRecentFiles();
    setStatusMessage(tr('statusMessage.opened'));
  }

  function importDrawingDxf() {
    return runFileAction(async () => {
      if (isLocked(agentSession)) return;
      const result = await storage.openFile([
        { name: tr('files.dxfDrawing'), extensions: ['dxf'] },
      ]);
      // Re-check after the await: the session may have locked while the
      // picker was open, and the picked file must not be merged.
      if (isLocked(agentSession)) return;
      if (!result) return;
      let dxfWarning = false;
      const imported = convertDocumentUnits(
        importDxf(result.content, () => {
          dxfWarning = true;
        }),
        drawing.units,
      );
      recordChange();
      const merged = mergeImportedDocument(drawing, imported, createId);
      drawing.layers = [...drawing.layers, ...merged.layers];
      drawing.entities = [...drawing.entities, ...merged.entities];
      drawing.dimensions = [...drawing.dimensions, ...merged.dimensions];
      if (merged.texts)
        drawing.texts = [...(drawing.texts ?? []), ...merged.texts];
      scene.setDocument(drawing);
      scene.fitToContent();
      syncViewportReadout();
      assistant.reset();
      overlay.resetAssistant();
      if (dxfWarning) setStatusMessage(tr('statusMessage.dxfImportIncomplete'));
      else setStatusMessage(tr('statusMessage.imported'));
    });
  }

  const dxfExportWarningKeys: Record<DxfExportWarningCode, TranslationKey> = {
    layerGroups: 'statusMessage.dxfExportLayerGroups',
    lineWeight: 'statusMessage.dxfExportLineWeight',
    hatches: 'statusMessage.dxfExportHatches',
    text: 'statusMessage.dxfExportText',
    entity: 'statusMessage.dxfExportEntity',
    rectangle: 'statusMessage.dxfExportRectangle',
    polyline: 'statusMessage.dxfExportPolyline',
    dimensionTolerances: 'statusMessage.dxfExportDimensionTolerances',
    dimensionLock: 'statusMessage.dxfExportDimensionLock',
    dimension: 'statusMessage.dxfExportDimension',
  };
  function exportDrawingDxf() {
    return runFileAction(async () => {
      let dxfWarning: DxfExportWarningCode | null = null;
      const result = await storage.saveFile(
        exportDxf(drawing, (_message, code) => {
          if (dxfWarning === null) dxfWarning = code;
        }),
        tr('files.drawingDxf'),
        [{ name: tr('files.dxfDrawing'), extensions: ['dxf'] }],
      );
      if (dxfWarning !== null)
        setStatusMessage(tr(dxfExportWarningKeys[dxfWarning]));
      else if (result?.confirmed)
        setStatusMessage(tr('statusMessage.exported'));
      else if (result) setStatusMessage(tr('statusMessage.downloadStarted'));
    });
  }

  function refreshZoomOverlay() {
    if (!scene || !overlay) return;
    overlay.drawAssistant(
      scene.camera,
      [],
      [],
      null,
      null,
      hitRadiusPx,
      assistantReleaseRadiusPx,
      null,
      undefined,
      null,
      displayedGrips(),
    );
  }

  function zoomBy(factor: number) {
    if (!scene) return;
    const { width, height } = scene.camera.viewportSize;
    scene.zoomAt({ x: width / 2, y: height / 2 }, factor);
    syncViewportReadout();
    refreshZoomOverlay();
  }

  function commitZoomScale() {
    if (!scene) return;
    const percent = parseZoomPercentage(zoomScaleDraft, locale);
    if (percent === null) {
      setStatusMessage(tr('statusMessage.invalidZoomScale'));
      zoomScaleDraft = zoomPercent;
      return;
    }
    zoomBy(percent / 100 / scene.camera.scale);
  }

  function cancelZoomScaleInput() {
    zoomScaleDraft = zoomPercent;
  }

  function fitDrawing() {
    if (!scene) return;
    scene.fitToContent();
    syncViewportReadout();
    refreshZoomOverlay();
  }

  function zoomPrevious() {
    if (!scene?.zoomPrevious()) return;
    syncViewportReadout();
    refreshZoomOverlay();
  }

  function applyTheme(theme: ResolvedTheme) {
    const tokens = theme.tokens;
    const root = globalThis.document?.documentElement;
    if (root) {
      const variables: Record<string, string> = {
        '--sl-bg-primary': tokens.bgPrimary,
        '--sl-bg-secondary': tokens.bgSecondary,
        '--sl-bg-elevated': tokens.bgElevated,
        '--sl-surface': tokens.surface,
        '--sl-surface-hover': tokens.surfaceHover,
        '--sl-surface-active': tokens.surfaceActive,
        '--sl-border': tokens.border,
        '--sl-border-strong': tokens.borderStrong,
        '--sl-text-primary': tokens.textPrimary,
        '--sl-text-muted': tokens.textMuted,
        '--sl-accent': tokens.accent,
        '--sl-accent-contrast': tokens.accentContrast,
        '--sl-accent-text': tokens.accentText,
        '--sl-input-bg': tokens.inputBg,
        '--sl-overlay-bg': tokens.overlayBg,
        '--sl-shadow': tokens.shadow,
        '--sl-canvas-bg': tokens.canvasBackground,
        '--sl-grid-minor': tokens.gridMinor,
      };
      for (const [name, value] of Object.entries(variables))
        root.style.setProperty(name, value);
    }
    scene?.setTheme(theme);
    overlay?.setTheme(theme);
  }

  $effect(() => {
    applyTheme(activeTheme);
  });
  $effect(() => {
    const size = fontSize;
    untrack(() => {
      scene?.render();
      refreshCanvasText();
    });
    void size;
  });
  // Screen readers pick the voice from the document language.
  $effect(() => {
    globalThis.document.documentElement.lang = locale;
  });
  $effect(() => {
    // Read first: `scene?.f(x)` skips evaluating x while scene is unset, so the effect would track nothing.
    const show = showOrigin;
    scene?.setShowOrigin(show);
  });
  $effect(() => {
    const ids = [...selectedDimensionIds];
    scene?.setSelectedDimensionIds(ids);
  });
  $effect(() => {
    const ids = [...selectedHatchIds];
    scene?.setSelectedHatchIds(ids);
  });
  $effect(() => {
    const ids = [...selectedTextIds];
    scene?.setSelectedTextIds(ids);
  });
  function preferencesSnapshot(themeId = activeThemeId) {
    return {
      themeId,
      language: locale,
      fontSize,
      layerSidebarWidth,
      defaultLayerStyle,
      gridEnabled,
      snapEnabled,
      showOrigin,
      showPoints,
      mouseScrollInvert,
      gridSpacing,
      gridColor,
      gridSubdivisions,
      nudgeDistance,
      percentPoint,
      snapFilter,
      baseAngles: baseAnglesInput,
      additionalAngles: additionalAnglesInput,
      autoSaveEnabled,
      autoSaveIntervalMinutes,
    };
  }

  // Debounced preference persistence; the current document keeps its own settings.
  $effect(() => {
    const preferences = preferencesSnapshot();
    const timer = setTimeout(() => saveUserPreferences(preferences), 300);
    return () => clearTimeout(timer);
  });

  // Selecting objects activates their layer when the selection unambiguously
  // belongs to one layer. Track selection ids, but not entity edits: they must
  // not revert a manual layer choice while the same selection remains active.
  $effect(() => {
    const entityIds = selectedEntityIds;
    const dimensionIds = selectedDimensionIds;
    const textIds = selectedTextIds;
    const layerId = untrack(() =>
      selectedLayerId(
        drawing.entities,
        drawing.dimensions,
        entityIds,
        dimensionIds,
        drawing.texts ?? [],
        textIds,
      ),
    );
    // Active layer is serialized document state: never switch it while an
    // agent session holds the lock.
    if (layerId && !isLocked(agentSession))
      untrack(() => setActiveLayer(layerId, false));
  });

  function setTheme(id: string) {
    activeThemeId = id;
    saveUserPreferences(preferencesSnapshot(id));
  }

  function syncGridPattern() {
    if (!scene) return;
    gridStepPx = gridSpacing * scene.camera.scale;
    const origin = scene.camera.worldToScreen({ x: 0, y: 0 });
    gridOriginX = origin.x;
    gridOriginY = origin.y;
  }
  function syncViewportReadout() {
    syncGridPattern();
    if (scene) {
      zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
      if (!zoomScaleEditing) zoomScaleDraft = zoomPercent;
      canZoomPrevious = scene.camera.canZoomPrevious;
    }
  }

  let cachedSnapSource: SnapCadDocument['entities'] | null = null;
  let cachedLayerVisibility = '';
  let cachedSnapMaskKey = '';
  let cachedSnapEntities: SnapCadDocument['entities'] = [];
  function visibleSnapEntities() {
    const visibility = drawing.layers
      .map((layer) => `${layer.id}:${layer.visible}:${layer.color}`)
      .join('|');
    const maskKey = selectionMaskActive
      ? JSON.stringify([maskTypes, maskLayers, maskColors])
      : '';
    if (
      cachedSnapSource !== drawing.entities ||
      cachedLayerVisibility !== visibility ||
      cachedSnapMaskKey !== maskKey
    ) {
      cachedSnapSource = drawing.entities;
      cachedLayerVisibility = visibility;
      cachedSnapMaskKey = maskKey;
      const visible = new Set(
        drawing.layers
          .filter((layer) => layer.visible)
          .map((layer) => layer.id),
      );
      const predicate = selectionMaskPredicate();
      cachedSnapEntities = drawing.entities.filter(
        (entity) =>
          visible.has(entity.layerId) && (!predicate || predicate(entity)),
      );
    }
    return cachedSnapEntities;
  }

  const commandActions: Partial<Record<TranslationKey, () => void>> = {
    'menu.new': newDrawing,
    'menu.open': () => void openDrawing(),
    'menu.save': () => void saveDrawing(),
    'menu.undo': undo,
    'menu.redo': redo,
    'shortcuts.selectAll': selectAllEntities,
    'shortcuts.cut': cutSelectionToClipboard,
    'shortcuts.copy': copySelectionToClipboard,
    'shortcuts.paste': () => void pasteClipboard(),
    'menu.group': groupSelected,
    'menu.ungroup': ungroupSelected,
    'menu.editObjects': openEditObjects,
    'menu.fill': fillCommand,
    'menu.hatch': openHatchDialog,
    'layers.title': () => (layersOpen = !layersOpen),
    'menu.fit': fitDrawing,
    'canvas.zoomIn': () => zoomBy(2),
    'canvas.zoomOut': () => zoomBy(0.5),
    'shortcuts.construction': createConstructionAtCursor,
  };

  onMount(() => {
    scene = new SceneCanvas(sceneElement);
    scene.setHitRadius(hitRadiusPx);
    overlay = new OverlayCanvas(overlayElement);
    applyTheme(activeTheme);
    scene.setShowOrigin(showOrigin);
    scene.setDocument(drawing);
    savedContent = serializeDocument(drawing);
    const resizeObserver = new ResizeObserver(() => {
      scene.resize();
      overlay.resize();
      syncGridPattern();
      const cursor = scene.camera.worldToScreen(cursorPosition);
      overlay.drawAssistant(
        scene.camera,
        assistant.getWakePoints(),
        [],
        currentSnap,
        cursor,
        hitRadiusPx,
        assistantReleaseRadiusPx,
        null,
        undefined,
        null,
        displayedGrips(),
        -1,
        selectedPointPositions(),
      );
    });
    resizeObserver.observe(sceneElement.parentElement!);
    scene.resize();
    syncGridPattern();

    let activePointer: number | null = null;
    let lastPointerDown: { time: number; x: number; y: number } | null = null;
    let lastX = 0;
    let lastY = 0;
    let moved = false;
    let panGesture = false;
    // Stroke zoom: Shift+Ctrl on Windows, Shift+Cmd on macOS (SnapCAD deviation from Graphite 13-3).
    let strokeZoomStart: ScreenPoint | null = null;
    // Zoom tool (Graphite 13-2): click or drag a box, Ctrl/Alt zooms out.
    let zoomGestureStart: ScreenPoint | null = null;
    let pointerStartWorld: Vector2 | null = null;
    let pointerStartScreen: { x: number; y: number } | null = null;
    let pointerHadDrawingOperation = false;
    let pointerStartedDrawingOperation = false;
    let selectDragCandidate = false;
    let selectDragMoving = false;
    let currentSnap: SnapResult | null = null;
    let lastPointerEvent: PointerEvent | null = null;
    let snapOverrideKey: string | null = null;
    let tangentGestureStart: {
      point: { x: number; y: number };
      center: { x: number; y: number };
      entityId: string;
    } | null = null;
    let lockedConstraint: GestureConstraint | undefined;
    let constructionGestureStart: {
      point: { x: number; y: number };
      screen: { x: number; y: number };
    } | null = null;

    resetPointerInteraction = () => {
      // Clear activePointer first so a synchronously fired lostpointercapture
      // (caused by the release below) cannot re-enter this reset.
      const releasedPointer = activePointer;
      activePointer = null;
      if (
        releasedPointer !== null &&
        sceneElement.hasPointerCapture(releasedPointer)
      )
        sceneElement.releasePointerCapture(releasedPointer);
      endPointerGesture();
      lastPointerDown = null;
      lastPointerEvent = null;
      polygonDoubleClickBlockedUntil = 0;
      lastX = 0;
      lastY = 0;
      currentSnap = null;
      snapType = null;
      hudFieldIndex = 0;
    };
    /** Ends the current press: clears the gesture state, keeps double-click and snap state. */
    function endPointerGesture() {
      activePointer = null;
      snapOverride = null;
      snapOverrideKey = null;
      lockedConstraint = undefined;
      tangentGestureStart = null;
      constructionGestureStart = null;
      panGesture = false;
      strokeZoomStart = null;
      zoomGestureStart = null;
      moved = false;
      pointerStartWorld = null;
      pointerStartScreen = null;
      pointerHadDrawingOperation = false;
      pointerStartedDrawingOperation = false;
      selectDragCandidate = false;
      selectDragMoving = false;
    }

    refreshAssistant = () => {
      if (lastPointerEvent) updateAssistant(lastPointerEvent, false, true);
    };
    refreshCanvasText = () => {
      if (lastPointerEvent) {
        refreshAssistant();
      } else {
        overlay.drawAssistant(
          scene.camera,
          [],
          [],
          null,
          null,
          hitRadiusPx,
          assistantReleaseRadiusPx,
          null,
          undefined,
          null,
          displayedGrips(),
          -1,
          selectedPointPositions(),
        );
      }
    };
    // keepHeldKeys: a redraw for a key press must not take Shift/Ctrl/Alt from the old pointer event.
    // Ctrl/Alt during an active polyline chain previews the tangent arc
    // instead of the straight segment (null for degenerate cursor spots).
    const tangentArcPreview = (): GeometryEntityData | null => {
      const points = toolMachine.getPoints();
      const end = points.at(-1);
      const previous = points.at(-2);
      if (!end || !previous) return null;
      return tangentArcFromSegment(
        previous,
        end,
        cursorPosition,
        drawing.activeLayerId,
        'preview',
      );
    };
    const updateAssistant = (
      event: PointerEvent,
      scheduleWake = true,
      keepHeldKeys = false,
    ) => {
      const baseAngles = parsedBaseAngles();
      const additionalAngles = parsedAdditionalAngles();
      lastPointerEvent = event;
      if (wakeTimer) {
        clearTimeout(wakeTimer);
        wakeTimer = undefined;
      }
      const bounds = sceneElement.getBoundingClientRect();
      const cursor = {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      };
      const world = scene.camera.screenToWorld(cursor);
      if (!keepHeldKeys) {
        heldShift = event.shiftKey;
        heldCtrl = event.ctrlKey;
        heldMeta = event.metaKey;
        heldAlt = event.altKey;
      }
      if (activeTool === 'select' && activePointer === null)
        hoverContext = hoverContextAt(cursor, world);
      const copyActive = activeTool === 'copy' || event.ctrlKey || event.altKey;
      const assistantActive =
        snapEnabled &&
        (isDrawingTool(activeTool) ||
          activeTool === 'parallelLine' ||
          activeTool === 'split' ||
          activeTool === 'extend' ||
          isDimensionTool(activeTool) ||
          isTransformTool(activeTool) ||
          selectDragMoving ||
          gripDrag !== null ||
          pointsDrag !== null);
      const activeAnchor =
        transformBasePoint ??
        gripDrag?.point ??
        pointsDrag?.start ??
        toolMachine.activeAnchor ??
        dimensionPoints.at(-1);
      const dragEntityIds = new Set([
        ...selectedEntityIds,
        ...(gripDrag ? [gripDrag.entityId] : []),
        ...(pointsDrag
          ? pointsDrag.groups.map((group) => group.entity.id)
          : []),
      ]);
      const snapEntities =
        (transformBasePoint || gripDrag || pointsDrag) && !copyActive
          ? visibleSnapEntities().filter(
              (entity) => !dragEntityIds.has(entity.id),
            )
          : visibleSnapEntities();
      currentSnap = assistantActive
        ? assistant.solve(
            world,
            snapEntities,
            scene.camera.scale,
            performance.now(),
            {
              shiftHeld: event.shiftKey,
              anchor: activeAnchor,
              showConstructionLines: !constructionGuidesSuppressed,
              filter: snapFilter,
              snapOverride: snapOverride ?? undefined,
              // 0 disables the grid snap candidate while the grid is not drawn.
              gridSpacing: gridVisible ? gridSpacing : 0,
              hitRadiusPx,
              percentPoint: percentPoint / 100,
              lockedConstraint,
              baseAngles,
              additionalAnchorAngles: additionalAngles,
            },
          )
        : null;
      cursorPosition = currentSnap?.point ?? world;
      snapType = currentSnap?.type ?? null;
      toolMachine.updateCursor(currentSnap?.point ?? world);
      const preview = transformBasePoint
        ? transformPreview(cursorPosition)
        : operationActive
          ? activeTool === 'polyline' &&
            toolMachine.pointCount >= 2 &&
            (heldCtrl || heldAlt)
            ? tangentArcPreview()
            : toolMachine.preview(drawing.activeLayerId)
          : activeTool === 'trim' && activePointer === null
            ? trimRemovalPreview(cursor, world)
            : (activeTool === 'split' || activeTool === 'extend') &&
                activePointer === null
              ? splitExtendPreview(cursor, cursorPosition)
              : activeTool === 'cornerTrim' && !panGesture
                ? cornerTrimHighlightPreview(cursor)
                : activeTool === 'chamfer' && !panGesture
                  ? chamferHighlightPreview(cursor)
                  : activeTool === 'chamferAngular' && !panGesture
                    ? angularChamferHighlightPreview(cursor)
                    : activeTool === 'fillet' && !panGesture
                      ? filletHighlightPreview(cursor)
                      : null;
      // Strong pick feedback for the corner tools and Extend: thick highlight
      // plus a marker dot at the first pick point.
      const pickFeedback =
        (activeTool === 'cornerTrim' ||
          activeTool === 'chamfer' ||
          activeTool === 'chamferAngular' ||
          activeTool === 'fillet' ||
          activeTool === 'extend') &&
        preview &&
        !panGesture
          ? {
              marker:
                activeTool === 'cornerTrim'
                  ? (cornerTrimFirst?.pick ?? null)
                  : activeTool === 'chamfer'
                    ? (chamferFirst?.pick ?? null)
                    : activeTool === 'chamferAngular'
                      ? (angularChamferFirst?.pick ?? null)
                      : activeTool === 'fillet'
                        ? (filletFirst?.pick ?? null)
                        : (extendFirst?.pick ?? null),
            }
          : undefined;
      const activeDimension = isDimensionTool(activeTool)
        ? buildActiveDimension(
            dimensionBuildInput(
              cursorPosition,
              undefined,
              undefined,
              isBaselineDimensionTool(activeTool) ||
                isChainDimensionTool(activeTool)
                ? makeDimensionAnchor(
                    cursorPosition,
                    currentSnap,
                    drawing.entities,
                  )
                : undefined,
            ),
          )
        : null;
      const dimensionPreview = activeDimension
        ? resolveDimension(activeDimension, drawing)
        : null;
      const guidesVisible = assistantActive && !constructionGuidesSuppressed;
      const linesVisible = guidesVisible && hitRadiusPx > 0;
      const contextGuide =
        guidesVisible &&
        activeAnchor &&
        currentSnap &&
        (currentSnap.type === 'tangent' || currentSnap.type === 'perpendicular')
          ? { start: activeAnchor, end: currentSnap.point }
          : undefined;
      overlay.drawAssistant(
        scene.camera,
        assistantActive && hitRadiusPx > 0 ? assistant.getWakePoints() : [],
        linesVisible
          ? assistant.getConstructionLines(
              activeAnchor,
              baseAngles,
              additionalAngles,
            )
          : [],
        currentSnap,
        cursor,
        hitRadiusPx,
        assistantReleaseRadiusPx,
        preview,
        contextGuide,
        dimensionPreview,
        displayedGrips(),
        gripDrag?.index ?? -1,
        selectedPointPositions(),
        !transformBasePoint && operationActive ? activeLayer.color : undefined,
        pickFeedback,
      );
      if (activeTool === 'selectPolygon')
        overlay.drawSelectionPolygon(scene.camera, polygonPoints, cursor);
      if (activeTool === 'measure' && measureStart && cursor) {
        const world = currentSnap?.point ?? scene.camera.screenToWorld(cursor);
        overlay.drawMeasurePreview(
          scene.camera,
          measureStart,
          cursor,
          measureLabel(measureStart, world),
        );
      }
      if (
        assistantActive &&
        hitRadiusPx > 0 &&
        scheduleWake &&
        !constructionGuidesSuppressed
      ) {
        wakeTimer = setTimeout(() => {
          wakeTimer = undefined;
          updateAssistant(event, false);
        }, WAKE_DEBOUNCE_MS);
      }
    };

    const placeDrawingPoint = (world: Vector2, tangentModifier = false) => {
      if (
        tangentModifier &&
        activeTool === 'polyline' &&
        toolMachine.pointCount >= 2
      ) {
        placeTangentArc(world);
        return;
      }
      if (activeTool === 'circle' && circleMode === 'tangent') {
        const screen = scene.camera.worldToScreen(world);
        const hit = scene.hitAt(screen);
        if (
          !hit ||
          (hit.type !== 'line' && hit.type !== 'circle' && hit.type !== 'arc')
        ) {
          setStatusMessage(tr('statusMessage.pickTangentObject'));
          return;
        }
        if (!tangentSourceA) {
          tangentSourceA = hit;
          return;
        }
        if (!tangentSourceB) {
          tangentSourceB = hit;
          const result = findTangentCircle(
            tangentSourceA,
            tangentSourceB,
            tangentDiameter / 2,
            world,
          );
          tangentSourceA = null;
          tangentSourceB = null;
          if (result) {
            finishEntity({
              id: createId(),
              layerId: drawing.activeLayerId,
              type: 'circle',
              center: result.center,
              radius: result.radius,
            });
          } else {
            setStatusMessage(tr('statusMessage.noTangentCircle'));
          }
          return;
        }
        return;
      }
      if (activeTool === 'parallelLine') {
        if (!parallelSourceLine) {
          // First click: hit-test for a line entity to duplicate.
          const screen = scene.camera.worldToScreen(world);
          const hit = scene.hitAt(screen);
          if (hit && hit.type === 'line') {
            parallelSourceLine = {
              start: { ...hit.start },
              end: { ...hit.end },
            };
          }
          return;
        }
        // Second click: create parallel line at clicked position.
        const entity = createParallelLine(
          parallelSourceLine,
          world,
          drawing.activeLayerId,
          createId(),
        );
        parallelSourceLine = null;
        if (entity) finishEntity(entity);
        return;
      }
      const entity = toolMachine.click(
        world,
        drawing.activeLayerId,
        createId(),
      );
      syncToolPointCount();
      operationActive = toolMachine.isActive;
      hudValues = {};
      if (entity) finishEntity(entity);
    };

    // Ctrl/Alt+click during an active polyline chain continues it with a
    // tangent arc (Graphite Ch. 7, Connected Lines tool). Arcs cannot join
    // a polyline chain, so the arc becomes a separate entity and the chain
    // restarts at the arc end as a fresh polyline part on the next click.
    const placeTangentArc = (world: Vector2) => {
      if (isLocked(agentSession)) return;
      const points = toolMachine.getPoints();
      const end = points.at(-1)!;
      const previous = points.at(-2)!;
      const arc = tangentArcFromSegment(
        previous,
        end,
        world,
        drawing.activeLayerId,
        createId(),
      );
      if (!arc) {
        setStatusMessage(tr('statusMessage.degenerateTangentArc'));
        return;
      }
      recordChange();
      drawing.entities = [...drawing.entities, arc];
      chainEntityIds = [...chainEntityIds, arc.id];
      toolMachine.restartChainAt(world);
      syncToolPointCount();
      operationActive = toolMachine.isActive;
      hudValues = {};
      lastCreatedEntity = arc;
      scene.setDocument(drawing);
    };

    // Double-click ends the chain; a degenerate segment from the first click is removed.
    const endChainOnDoubleClick = () => {
      const points = toolMachine.getPoints();
      const last = points.at(-1)!,
        previous = points.at(-2);
      if (
        previous &&
        Math.hypot(last.x - previous.x, last.y - previous.y) < 1e-8
      )
        removeLastChainSegment();
      endChain();
    };
    /** Starts dragging the selected control points when the cursor is on one of them. */
    /** Control point of a selected, unlocked entity under the cursor (Show Points). */
    const displayedPointAt = (cursor: {
      x: number;
      y: number;
    }): { entityId: string; index: number } | null => {
      if (hitRadiusPx === 0) return null;
      for (const id of selectedEntityIds) {
        const entity = drawing.entities.find(
          (candidate) => candidate.id === id,
        );
        if (!entity || entity.locked) continue;
        for (const point of entityPoints(entity)) {
          const screen = scene.camera.worldToScreen(point.point);
          if (
            Math.hypot(screen.x - cursor.x, screen.y - cursor.y) <= hitRadiusPx
          )
            return { entityId: id, index: point.index };
        }
      }
      return null;
    };
    const startPointsDrag = (cursor: { x: number; y: number }): boolean => {
      if (hitRadiusPx === 0) return false;
      const hit = selectedPointPositions().findIndex((position) => {
        const screen = scene.camera.worldToScreen(position);
        return (
          Math.hypot(screen.x - cursor.x, screen.y - cursor.y) <= hitRadiusPx
        );
      });
      if (hit >= 0) {
        const byEntity = new Map<
          string,
          {
            entity: GeometryEntityData;
            indices: number[];
          }
        >();
        for (const selected of selectedPoints) {
          const entity = drawing.entities.find(
            (candidate) => candidate.id === selected.entityId,
          );
          if (!entity) continue;
          const group = byEntity.get(selected.entityId) ?? {
            entity,
            indices: [],
          };
          group.indices.push(selected.index);
          byEntity.set(selected.entityId, group);
        }
        const groups = [...byEntity.values()];
        // Reject unsupported point sets (e.g. two or three rectangle corners)
        // before any geometry changes; a zero delta only validates the set.
        if (
          groups.some(
            (group) =>
              moveEntityPoints(group.entity, group.indices, { x: 0, y: 0 }) ===
              null,
          )
        ) {
          setStatusMessage(tr('statusMessage.pointsUnsupported'));
          return true;
        }
        pointsDrag = {
          groups,
          start: currentSnap?.point ?? scene.camera.screenToWorld(cursor),
          originalContent: serializeDocument(drawing),
        };
        return true;
      }
      return false;
    };
    /** Starts dragging a grip of the single selected entity when the cursor is on it. */
    const startGripDrag = (cursor: { x: number; y: number }): boolean => {
      const grips = selectionGrips();
      const gripIndex = gripIndexAt(cursor);
      if (gripIndex >= 0) {
        const entity = drawing.entities.find(
          (candidate) => candidate.id === selectedEntityIds[0],
        )!;
        gripDrag = {
          entityId: entity.id,
          index: gripIndex,
          point: { ...grips[gripIndex]! },
          entity,
          originalContent: serializeDocument(drawing),
        };
        return true;
      }
      return false;
    };
    /** A drag that starts on a circle or arc may become a tangent line. */
    const startTangentGesture = (start: Vector2) => {
      const source = drawing.entities.find(
        (entity) => entity.id === currentSnap?.entityIds?.[0],
      );
      if (source?.type === 'circle' || source?.type === 'arc') {
        tangentGestureStart = {
          point: { ...start },
          center: { ...source.center },
          entityId: source.id,
        };
      }
    };
    const pointerDown = (event: PointerEvent) => {
      contextMenu = null;
      // While agent session is locked, allow only pan and selection gestures.
      if (isLocked(agentSession)) {
        if (
          activeTool !== 'selectLine' &&
          activeTool !== 'selectPolygon' &&
          activeTool !== 'tracer' &&
          activeTool !== 'measure'
        )
          chooseTool('select');
        constructionGestureStart = null;
        selectDragMoving = false;
        selectDragCandidate = false;
      }
      if (event.button !== 0 && event.button !== 1) return;
      if (event.button === 0 && spacePanActive) {
        // Spacebar pan: drag moves the view only, the running operation and
        // the document stay untouched (Graphite 13-4, Spacebar Pan).
        activePointer = event.pointerId;
        snapOverride = null;
        snapOverrideKey = null;
        lockedConstraint = undefined;
        tangentGestureStart = null;
        lastX = event.clientX;
        lastY = event.clientY;
        moved = false;
        panGesture = true;
        pointerHadDrawingOperation = operationActive;
        pointerStartedDrawingOperation = false;
        lastPointerDown = null;
        sceneElement.setPointerCapture(event.pointerId);
        return;
      }
      const modifierBounds = sceneElement.getBoundingClientRect();
      const modifierCursor = {
        x: event.clientX - modifierBounds.left,
        y: event.clientY - modifierBounds.top,
      };
      // Grip gestures keep priority over stroke zoom and construction drag.
      const onSelectionGrip =
        activeTool === 'select' && gripIndexAt(modifierCursor) >= 0;
      if (
        event.button === 0 &&
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        !onSelectionGrip
      ) {
        // Stroke zoom (Graphite 13-3): drag diagonally without leaving the
        // current tool. Shift+Ctrl+Alt is the construction-line gesture.
        strokeZoomStart = { ...modifierCursor };
        activePointer = event.pointerId;
        snapOverride = null;
        snapOverrideKey = null;
        lastX = event.clientX;
        lastY = event.clientY;
        moved = false;
        lastPointerDown = null;
        sceneElement.setPointerCapture(event.pointerId);
        return;
      }
      if (event.button === 0 && activeTool === 'zoom') {
        // Zoom tool (Graphite 13-2): click zooms by a factor around the click
        // point, dragging a box fits that area; Ctrl/Alt zooms out.
        const bounds = sceneElement.getBoundingClientRect();
        zoomGestureStart = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        activePointer = event.pointerId;
        snapOverride = null;
        snapOverrideKey = null;
        lastX = event.clientX;
        lastY = event.clientY;
        moved = false;
        lastPointerDown = null;
        sceneElement.setPointerCapture(event.pointerId);
        return;
      }
      if (event.button === 0) {
        const now = performance.now();
        const isDoubleClick =
          lastPointerDown !== null &&
          now - lastPointerDown.time < DOUBLE_CLICK_MS &&
          Math.hypot(
            event.clientX - lastPointerDown.x,
            event.clientY - lastPointerDown.y,
          ) < DOUBLE_CLICK_DISTANCE_PX;
        lastPointerDown = { time: now, x: event.clientX, y: event.clientY };
        if (
          isDoubleClick &&
          (activeTool === 'polyline' || activeTool === 'smartWall') &&
          toolMachine.isActive
        ) {
          endChainOnDoubleClick();
          return;
        }
        if (
          isDoubleClick &&
          ((isBaselineDimensionTool(activeTool) &&
            dimensionPoints.length > 0) ||
            (isChainDimensionTool(activeTool) && dimensionChainPoint !== null))
        ) {
          event.preventDefault();
          resetBaselineChain();
          resetDimensionChain();
          constructionGuidesSuppressed = false;
          guideSuppressionPosition = null;
          updateAssistant(event);
          return;
        }
      }
      const writesDrawing =
        isDrawingTool(activeTool) ||
        activeTool === 'parallelLine' ||
        activeTool === 'trim' ||
        activeTool === 'cornerTrim' ||
        activeTool === 'split' ||
        activeTool === 'extend' ||
        activeTool === 'fillet' ||
        activeTool === 'chamfer' ||
        activeTool === 'chamferAngular' ||
        activeTool === 'text' ||
        activeTool === 'symbol' ||
        isDimensionTool(activeTool);
      const activeLayer = drawing.layers.find(
        (layer) => layer.id === drawing.activeLayerId,
      );
      if (
        event.button === 0 &&
        writesDrawing &&
        !(event.ctrlKey && event.shiftKey) &&
        (!activeLayer || activeLayer.locked || !activeLayer.visible)
      ) {
        setStatusMessage(tr('statusMessage.activeLayerUnavailable'));
        return;
      }
      activePointer = event.pointerId;
      snapOverride = null;
      snapOverrideKey = null;
      lockedConstraint = undefined;
      tangentGestureStart = null;
      lastX = event.clientX;
      lastY = event.clientY;
      moved = false;
      panGesture = event.button === 1;
      pointerHadDrawingOperation = operationActive;
      pointerStartedDrawingOperation = false;
      const drawingTool =
        isDrawingTool(activeTool) || activeTool === 'parallelLine';
      if (event.button === 0 && drawingTool && !operationActive) {
        constructionGuidesSuppressed = false;
        guideSuppressionPosition = null;
      }
      sceneElement.setPointerCapture(event.pointerId);
      updateAssistant(event);
      const bounds = sceneElement.getBoundingClientRect();
      const cursor = {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      };
      if (isLocked(agentSession) && event.button === 0) {
        pointerStartScreen = cursor;
        pointerStartWorld =
          currentSnap?.point ?? scene.camera.screenToWorld(cursor);
        return;
      }
      if (
        event.button === 0 &&
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.altKey &&
        activeTool !== 'selectPolygon' &&
        !onSelectionGrip
      ) {
        constructionGestureStart = {
          point: {
            ...(currentSnap?.point ?? scene.camera.screenToWorld(cursor)),
          },
          screen: { ...cursor },
        };
        return;
      }
      if (event.button === 0 && isTransformTool(activeTool)) {
        // Graphite 10-5: Shift+click selects more objects instead of
        // starting the operation (Move/Rotate 10-6, Expand/Shrink/Stretch
        // 10-7, Mirror 10-8). Copy is SnapCAD's separate tool.
        if (
          (activeTool === 'move' ||
            activeTool === 'rotate' ||
            activeTool === 'mirror' ||
            activeTool === 'scale' ||
            activeTool === 'stretch') &&
          event.shiftKey &&
          !transformBasePoint
        ) {
          scene.selectAt(cursor, true);
          selectedEntityIds = scene.getSelectedIds();
          activePointer = null;
          return;
        }
        const copyRequested =
          activeTool === 'copy' || event.ctrlKey || event.altKey;
        const pointSizing = !copyRequested && pointSizingActive();
        const selectionAllowed =
          activeTool === 'move' || activeTool === 'copy'
            ? canMoveSelection(copyRequested)
            : copyRequested
              ? canCopySelection()
              : canTransformSelection();
        if (!pointSizing && !selectionAllowed) {
          activePointer = null;
          chooseTool('select');
          return;
        }
      }
      if (
        event.button === 0 &&
        activeTool === 'select' &&
        selectedPoints.length > 0 &&
        !event.shiftKey
      ) {
        if (startPointsDrag(cursor)) return;
      }
      if (event.button === 0 && activeTool === 'select' && showPoints) {
        // Show Points: clicking a displayed control point selects it for
        // dragging (Shift toggles it additively), like a marquee-collected point.
        const hit = displayedPointAt(cursor);
        if (hit) {
          const exists = selectedPoints.some(
            (point) =>
              point.entityId === hit.entityId && point.index === hit.index,
          );
          selectedPoints = event.shiftKey
            ? exists
              ? selectedPoints.filter(
                  (point) =>
                    !(
                      point.entityId === hit.entityId &&
                      point.index === hit.index
                    ),
                )
              : [...selectedPoints, hit]
            : [hit];
          if (startPointsDrag(cursor)) return;
        }
      }
      if (
        event.button === 0 &&
        activeTool === 'select' &&
        selectedEntityIds.length === 1 &&
        !event.shiftKey
      ) {
        if (startGripDrag(cursor)) return;
      }
      if (
        event.button === 0 &&
        activeTool === 'select' &&
        selectedDimensionIds.length > 0 &&
        !event.shiftKey
      ) {
        if (startBalloonDrag(cursor)) return;
      }
      selectDragMoving = false;
      const selectionDragAllowed =
        canMoveSelection(false) ||
        ((event.ctrlKey || event.altKey) && canMoveSelection(true));
      // Shift on a grip moves the whole object by that grip point (plain drag resizes).
      const moveGrip =
        event.button === 0 &&
        activeTool === 'select' &&
        event.shiftKey &&
        selectedEntityIds.length === 1 &&
        canTransformSelection()
          ? (selectionGrips()[gripIndexAt(cursor)] ?? null)
          : null;
      selectDragCandidate =
        event.button === 0 &&
        activeTool === 'select' &&
        selectionDragAllowed &&
        (!!moveGrip ||
          (!event.shiftKey &&
            (() => {
              const text = scene.hitTextAt(cursor);
              if (text) return selectedTextIds.includes(text.id);
              const hit = scene.hitAt(cursor);
              return !!hit && selectedEntityIds.includes(hit.id);
            })()));
      pointerStartScreen = cursor;
      pointerStartWorld = moveGrip
        ? { ...moveGrip }
        : (currentSnap?.point ?? scene.camera.screenToWorld(cursor));
      if (
        event.button === 0 &&
        drawingTool &&
        !operationActive &&
        currentSnap?.type === 'on'
      ) {
        startTangentGesture(pointerStartWorld);
      }
      if (
        event.button === 0 &&
        drawingTool &&
        !operationActive &&
        (event.ctrlKey || event.altKey) &&
        lastCreatedEntity &&
        (activeTool !== 'parallelLine' || parallelSourceLine === null) &&
        (activeTool !== 'circle' ||
          circleMode !== 'tangent' ||
          tangentSourceA === null)
      ) {
        copyLastEntity(pointerStartWorld);
      } else if (event.button === 0 && drawingTool && !operationActive) {
        chainEntityIds = [];
        placeDrawingPoint(pointerStartWorld);
        pointerStartedDrawingOperation = true;
        constructionGuidesSuppressed = true;
        guideSuppressionPosition = { x: event.clientX, y: event.clientY };
        updateAssistant(event);
      } else if (
        event.button === 0 &&
        isTransformTool(activeTool) &&
        !transformBasePoint
      ) {
        transformBasePoint = { ...pointerStartWorld };
        operationActive = true;
        pointerStartedDrawingOperation = true;
        hudValues = {};
        constructionGuidesSuppressed = true;
        guideSuppressionPosition = { x: event.clientX, y: event.clientY };
        updateAssistant(event);
      }
    };
    /** Previews the construction line a Ctrl+Shift drag from `start` would add. */
    const previewConstructionGesture = (
      event: PointerEvent,
      start: Vector2,
    ) => {
      const bounds = sceneElement.getBoundingClientRect();
      const currentScreen = {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      };
      const currentWorld = scene.camera.screenToWorld(currentScreen);
      const angle = strokeConstructionAngle(
        start,
        currentWorld,
        3,
        scene.camera.scale,
      );
      if (angle !== null) {
        const extent = viewportDiagonalExtent();
        const preview = constructionLineEntity(
          start,
          angle,
          extent,
          CONSTRUCTION_LAYER_ID,
          'preview',
        );
        overlay.drawAssistant(
          scene.camera,
          [],
          [],
          null,
          currentScreen,
          hitRadiusPx,
          assistantReleaseRadiusPx,
          preview,
          undefined,
          null,
          [],
          -1,
          [],
        );
      }
    };
    /**
     * Starts dragging a selected balloon frame (Graphite 12-20: move the
     * dimension by dragging the text). Locked balloons never start a drag.
     */
    const startBalloonDrag = (cursor: { x: number; y: number }): boolean => {
      if (hitRadiusPx === 0 || isLocked(agentSession)) return false;
      const world = scene.camera.screenToWorld(cursor);
      for (const id of selectedDimensionIds) {
        const dimension = drawing.dimensions.find(
          (candidate) => candidate.id === id,
        );
        if (
          !dimension ||
          dimension.type !== 'dimension_balloon' ||
          dimension.locked
        )
          continue;
        const radius = dimension.width / 2 + 2 / scene.camera.scale;
        if (
          Math.hypot(
            world.x - dimension.balloonPoint.x,
            world.y - dimension.balloonPoint.y,
          ) > radius
        )
          continue;
        balloonDrag = {
          id,
          start: { ...world },
          originalPoint: { ...dimension.balloonPoint },
          originalContent: serializeDocument(drawing),
        };
        return true;
      }
      return false;
    };
    /** Moves the dragged balloon frame with the snapped cursor. */
    const dragBalloon = (drag: NonNullable<typeof balloonDrag>) => {
      const delta = {
        x: cursorPosition.x - drag.start.x,
        y: cursorPosition.y - drag.start.y,
      };
      drawing.dimensions = drawing.dimensions.map((candidate) =>
        candidate.id === drag.id && candidate.type === 'dimension_balloon'
          ? {
              ...candidate,
              balloonPoint: {
                x: drag.originalPoint.x + delta.x,
                y: drag.originalPoint.y + delta.y,
              },
            }
          : candidate,
      );
      scene.setDocument(drawing);
    };
    /** Applies a grip drag to the cursor position. */
    const dragGrip = (drag: NonNullable<typeof gripDrag>) => {
      const entity = drawing.entities.find(
        (candidate) => candidate.id === drag.entityId,
      );
      const updated = entity
        ? applyGrip(entity, drag.index, cursorPosition)
        : null;
      if (updated) {
        drawing.entities = drawing.entities.map((candidate) =>
          candidate.id === updated.id ? updated : candidate,
        );
        // Single-entity update: keep the array replacement (SnapEngine caches
        // by array identity) but skip the full index reload of setDocument.
        scene.updateEntity(updated);
      }
    };
    /** Moves the dragged control points by the cursor offset. */
    const dragSelectedPoints = (pointDrag: NonNullable<typeof pointsDrag>) => {
      const delta = {
        x: cursorPosition.x - pointDrag.start.x,
        y: cursorPosition.y - pointDrag.start.y,
      };
      const updates = new Map<string, GeometryEntityData>();
      for (const group of pointDrag.groups) {
        const updated = moveEntityPoints(group.entity, group.indices, delta);
        // Atomic: an unsupported or degenerate point set moves nothing at all.
        if (!updated) return;
        updates.set(updated.id, updated);
      }
      drawing.entities = drawing.entities.map(
        (entity) => updates.get(entity.id) ?? entity,
      );
      // One batched index update + one render per pointermove, not one per point.
      scene.updateEntities([...updates.values()]);
    };
    /**
     * Commits a finished grip/point drag that involved smart walls: the whole
     * operation (edited wall plus all affected neighbors) re-resolves through
     * the shared core path as one undo step. Rejected wall edits restore the
     * pre-drag document. Returns nothing; callers only invoke this when the
     * drag actually involved a smart wall.
     */
    const commitWallDrag = (
      originalContent: string,
      replacements: { entityId: string; entity: GeometryEntityData }[],
    ) => {
      if (serializeDocument(drawing) === originalContent) return;
      const preDocument = parseDocument(originalContent);
      const outcome = commands.applySmartWallEdit(
        preDocument,
        { kind: 'replace', replacements },
        createId,
        WALL_MERGE_TOLERANCE_PX / scene.camera.scale,
      );
      if (outcome.ok) {
        recordChangeWithContent(originalContent);
        drawing = outcome.document;
      } else {
        drawing = preDocument;
        setStatusMessage(
          tr(
            outcome.error.code === 'WALL_AMBIGUOUS_SOURCE'
              ? 'statusMessage.wallEditAmbiguous'
              : 'statusMessage.wallEditNonCanonical',
          ),
        );
      }
      scene.setDocument(drawing);
      const existingIds = new Set(drawing.entities.map((entity) => entity.id));
      selectedEntityIds = selectedEntityIds.filter((id) => existingIds.has(id));
      scene.setSelectedIds(selectedEntityIds);
    };
    const pointerMove = (event: PointerEvent) => {
      if (strokeZoomStart && activePointer === event.pointerId) {
        // Rubber-band rectangle for the pending stroke zoom.
        const bounds = sceneElement.getBoundingClientRect();
        const screen = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        if (Math.hypot(event.clientX - lastX, event.clientY - lastY) > 2)
          moved = true;
        lastX = event.clientX;
        lastY = event.clientY;
        updateAssistant(event);
        overlay.drawSelectionRect(strokeZoomStart, screen);
        return;
      }
      if (zoomGestureStart && activePointer === event.pointerId) {
        // Rubber-band rectangle for the zoom tool's box zoom.
        const bounds = sceneElement.getBoundingClientRect();
        const screen = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        if (Math.hypot(event.clientX - lastX, event.clientY - lastY) > 2)
          moved = true;
        lastX = event.clientX;
        lastY = event.clientY;
        updateAssistant(event);
        overlay.drawSelectionRect(zoomGestureStart, screen);
        return;
      }
      // While locked, allow pan and marquee selection but no edit previews.
      if (isLocked(agentSession)) {
        const bounds = sceneElement.getBoundingClientRect();
        const screen = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        cursorPosition = scene.camera.screenToWorld(screen);
        if (
          (activeTool === 'selectPolygon' || activeTool === 'measure') &&
          !panGesture
        )
          updateAssistant(event);
        if (activePointer === event.pointerId) {
          const dx = event.clientX - lastX;
          const dy = event.clientY - lastY;
          if (Math.hypot(dx, dy) > 2) moved = true;
          lastX = event.clientX;
          lastY = event.clientY;
          if (panGesture && moved) {
            scene.panBy(dx, dy);
            syncGridPattern();
            updateAssistant(event);
          } else if (
            moved &&
            (activeTool === 'select' || activeTool === 'selectLine') &&
            !selectDragMoving &&
            pointerStartScreen
          ) {
            updateAssistant(event);
            if (activeTool === 'selectLine')
              overlay.drawSelectionLine(pointerStartScreen, screen);
            else overlay.drawSelectionRect(pointerStartScreen, screen);
          }
        }
        return;
      }
      const positioningPoint =
        operationActive || pointerStartedDrawingOperation;
      if (
        constructionGuidesSuppressed &&
        positioningPoint &&
        (!guideSuppressionPosition ||
          Math.hypot(
            event.clientX - guideSuppressionPosition.x,
            event.clientY - guideSuppressionPosition.y,
          ) > 1)
      ) {
        constructionGuidesSuppressed = false;
        guideSuppressionPosition = null;
      }
      if (activePointer === event.pointerId) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        if (Math.hypot(dx, dy) > 2) moved = true;
        if (moved && tangentGestureStart && !lockedConstraint) {
          const bounds = sceneElement.getBoundingClientRect();
          const world = scene.camera.screenToWorld({
            x: event.clientX - bounds.left,
            y: event.clientY - bounds.top,
          });
          lockedConstraint =
            tangentGestureConstraint(
              tangentGestureStart,
              world,
              2 / scene.camera.scale,
            ) ?? undefined;
        }
        if (panGesture && moved) {
          scene.panBy(dx, dy);
          syncGridPattern();
          updateAssistant(event);
        } else if (
          moved &&
          activeTool === 'select' &&
          selectDragCandidate &&
          !selectDragMoving &&
          pointerStartWorld
        ) {
          selectDragMoving = true;
          transformBasePoint = { ...pointerStartWorld };
          constructionGuidesSuppressed = false;
          guideSuppressionPosition = null;
        }
        lastX = event.clientX;
        lastY = event.clientY;
      }
      if (!panGesture || !moved) updateAssistant(event);
      if (activePointer === event.pointerId) {
        if (constructionGestureStart)
          previewConstructionGesture(event, constructionGestureStart.point);
        if (gripDrag) dragGrip(gripDrag);
        if (balloonDrag) dragBalloon(balloonDrag);
        if (pointsDrag) dragSelectedPoints(pointsDrag);
      }
      if (
        activePointer === event.pointerId &&
        !panGesture &&
        moved &&
        (activeTool === 'select' || activeTool === 'selectLine') &&
        !selectDragMoving &&
        pointerStartScreen
      ) {
        const bounds = sceneElement.getBoundingClientRect();
        const end = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        if (activeTool === 'selectLine')
          overlay.drawSelectionLine(pointerStartScreen, end);
        else overlay.drawSelectionRect(pointerStartScreen, end);
      }
    };
    // Steps that a click (pointer up without a pan) finishes, per tool.
    type ScreenPoint = { x: number; y: number };
    const addActiveDimension = (
      world: Vector2,
      targetAnchor?: DimensionAnchorRef,
    ): DimensionEntityData | null => {
      if (isLocked(agentSession)) return null;
      const dimension = buildActiveDimension(
        dimensionBuildInput(world, createId(), undefined, targetAnchor),
      );
      if (!dimension) return null;
      recordChange();
      drawing.dimensions = [...drawing.dimensions, dimension];
      scene.setDocument(drawing);
      return dimension;
    };
    const expandedEntitySelection = (hits: Set<string>): string[] => {
      const groupIds = new Set(
        drawing.entities.flatMap((entity) =>
          hits.has(entity.id) && entity.groupId ? [entity.groupId] : [],
        ),
      );
      return drawing.entities
        .filter(
          (entity) =>
            hits.has(entity.id) ||
            (entity.groupId !== undefined && groupIds.has(entity.groupId)),
        )
        .map((entity) => entity.id);
    };
    const applyEntitySelection = (
      hits: Set<string>,
      additive: boolean,
      hatchHits: readonly string[] | null = null,
      dimensionHits: readonly string[] | null = null,
    ) => {
      const ids = expandedEntitySelection(hits);
      scene.setSelectedIds(additive ? [...selectedEntityIds, ...ids] : ids);
      selectedEntityIds = scene.getSelectedIds();
      if (!additive) {
        selectedDimensionIds = dimensionHits ? [...dimensionHits] : [];
        selectedHatchIds = hatchHits ? [...hatchHits] : [];
      } else {
        if (dimensionHits)
          selectedDimensionIds = [
            ...new Set([...selectedDimensionIds, ...dimensionHits]),
          ];
        if (hatchHits)
          selectedHatchIds = [...new Set([...selectedHatchIds, ...hatchHits])];
      }
      if (!additive) selectedTextIds = [];
      selectedPoints = [];
      syncDimensionTextDrafts();
    };
    /** Formats a measured distance in the document units, like the status bar. */
    const measureLabel = (start: Vector2, end: Vector2): string =>
      `${Math.hypot(end.x - start.x, end.y - start.y).toFixed(drawing.precision)} ${tr(`units.${drawing.units}`)}`;
    const measureAt = (world: Vector2) => {
      if (!measureStart) {
        measureStart = { ...world };
        return;
      }
      const label = measureLabel(measureStart, world);
      measureStart = null;
      setStatusMessage(`${tr('statusMessage.measuredDistance')} ${label}`);
    };
    const eyeDropperAt = (screen: ScreenPoint) => {
      if (hitRadiusPx === 0) {
        chooseTool('select');
        return;
      }
      const world = scene.camera.screenToWorld(screen);
      if (scene.hitTextAt(screen)) {
        setStatusMessage(tr('statusMessage.eyeDropperUnsupported'));
        return;
      }
      // Same pick priority as the select tool: dimension label, geometry,
      // dimension body, hatch area. Text annotations are not supported.
      const labelDimension = dimensionTextAt(world);
      const hit = labelDimension ? null : scene.hitAt(screen);
      const dimensionId =
        labelDimension ??
        (hit
          ? null
          : dimensionHitAt(
              drawing.dimensions,
              drawing,
              world,
              scene.hitRadiusWorld,
            ));
      const hatchId =
        !hit && !dimensionId
          ? hatchHitAt(drawing.hatches ?? [], drawing, world)
          : null;
      let pick: EyeDropperRef | null = null;
      if (dimensionId) pick = { kind: 'dimension', id: dimensionId };
      else if (hit) {
        if (isSmartWall(hit)) {
          setStatusMessage(tr('statusMessage.eyeDropperUnsupported'));
          return;
        }
        pick = { kind: 'entity', id: hit.id };
      } else if (hatchId) pick = { kind: 'hatch', id: hatchId };
      if (!pick) {
        scene.clearSelection();
        selectedEntityIds = [];
        selectedDimensionIds = [];
        selectedHatchIds = [];
        selectedTextIds = [];
        chooseTool('select');
        return;
      }
      if (!eyeDropperSource) {
        eyeDropperSource = pick;
        scene.clearSelection();
        selectedEntityIds = [];
        selectedDimensionIds = [];
        selectedHatchIds = [];
        selectedTextIds = [];
        if (pick.kind === 'entity') {
          scene.setSelectedIds([pick.id]);
          selectedEntityIds = scene.getSelectedIds();
        } else if (pick.kind === 'dimension') {
          selectedDimensionIds = [pick.id];
        } else {
          selectedHatchIds = [pick.id];
        }
        selectedPoints = [];
        return;
      }
      if (
        pick.kind === eyeDropperSource.kind &&
        pick.id === eyeDropperSource.id
      )
        return;
      const target =
        pick.kind === 'entity'
          ? drawing.entities.find((entity) => entity.id === pick.id)
          : pick.kind === 'dimension'
            ? drawing.dimensions.find((dimension) => dimension.id === pick.id)
            : (drawing.hatches ?? []).find((hatch) => hatch.id === pick.id);
      if (target?.locked) {
        setStatusMessage(tr('statusMessage.entityLocked'));
        return;
      }
      const hatches = drawing.hatches ?? [];
      const result = copyEntityProperties(
        {
          entities: drawing.entities,
          dimensions: drawing.dimensions,
          hatches,
          layers: drawing.layers,
        },
        eyeDropperSource,
        [pick],
      );
      if (!result) {
        setStatusMessage(tr('statusMessage.eyeDropperUnsupported'));
        return;
      }
      if (
        result.entities === drawing.entities &&
        result.dimensions === drawing.dimensions &&
        result.hatches === hatches
      )
        return;
      recordChange();
      if (result.entities !== drawing.entities)
        drawing.entities = result.entities;
      if (result.dimensions !== drawing.dimensions)
        drawing.dimensions = result.dimensions;
      if (result.hatches !== hatches) drawing.hatches = result.hatches;
      scene.setDocument(drawing);
    };
    const finishSelectLine = (event: PointerEvent, screen: ScreenPoint) => {
      if (!moved || !pointerStartScreen) return;
      const start = scene.camera.screenToWorld(pointerStartScreen);
      const end = scene.camera.screenToWorld(screen);
      const hits = new Set(
        entitiesIntersectingSegment(
          drawing.entities,
          drawing.layers,
          start,
          end,
          selectionMaskPredicate(),
        ),
      );
      // An active geometry selection mask excludes dimensions like Select All.
      const dimensionHits = selectionMaskActive
        ? []
        : dimensionsIntersectingSegment(
            drawing.dimensions,
            drawing,
            start,
            end,
            1 / scene.camera.scale,
            scene.dimensionTextScale,
            (text) => scene.measureDimensionText(text),
          );
      const hatchHits = hatchesIntersectingSegment(
        drawing.hatches ?? [],
        drawing,
        start,
        end,
        selectionMaskPredicate(),
      );
      applyEntitySelection(hits, event.shiftKey, hatchHits, dimensionHits);
    };
    const tracerClick = (event: PointerEvent, screen: ScreenPoint) => {
      const hit = scene.hitAt(screen);
      if (!hit) {
        setStatusMessage(tr('statusMessage.tracerPickBoundary'));
        return;
      }
      const raw = scene.camera.screenToWorld(screen);
      const predicate = selectionMaskPredicate();
      const ids = traceBoundaryLoop(
        drawing.entities,
        drawing.layers,
        hit.id,
        raw,
        predicate,
      );
      if (!ids) {
        setStatusMessage(tr('statusMessage.tracerNoLoop'));
        return;
      }
      const addedIds = expandedEntitySelection(new Set(ids));
      const combinedIds = [
        ...new Set(
          event.shiftKey ? [...selectedEntityIds, ...addedIds] : addedIds,
        ),
      ];
      const entitiesById = new Map(
        drawing.entities.map((entity) => [entity.id, entity]),
      );
      const selectableIds = combinedIds.filter((id) => {
        const entity = entitiesById.get(id);
        return (
          !!entity && isSelectableEntity(entity, drawing.layers, predicate)
        );
      });
      // A traced face can run along only part of an entity. Select it only
      // when the resulting whole objects really assemble into closed loops;
      // otherwise Fill/Hatch would silently fall back to a different subset.
      if (!validHatchBoundaryIds(selectableIds, drawing.entities)) {
        setStatusMessage(tr('statusMessage.tracerInvalidBoundary'));
        return;
      }
      applyEntitySelection(new Set(ids), event.shiftKey, null, null);
      setStatusMessage(tr('statusMessage.tracerLoopSelected'));
    };
    const addSelectPolygonPoint = (world: Vector2) => {
      const last = polygonPoints[polygonPoints.length - 1];
      if (last && Math.hypot(last.x - world.x, last.y - world.y) < 1e-8) return;
      polygonPoints = [...polygonPoints, { x: world.x, y: world.y }];
    };
    const finishSelectPolygon = (additive: boolean) => {
      const usable = isSelectionPolygonUsable(polygonPoints);
      const points = [...polygonPoints];
      polygonPoints = [];
      if (!usable && points.length >= 3)
        setStatusMessage(tr('statusMessage.selectionPolygonDegenerate'));
      if (usable) {
        const hits = new Set(
          entitiesEnclosedByPolygon(
            drawing.entities,
            drawing.layers,
            points,
            selectionMaskPredicate(),
          ),
        );
        const hatchHits = hatchesEnclosedByPolygon(
          drawing.hatches ?? [],
          drawing,
          points,
          selectionMaskPredicate(),
        );
        // An active geometry selection mask excludes dimensions like Select All.
        const dimensionHits = selectionMaskActive
          ? []
          : dimensionsEnclosedByPolygon(
              drawing.dimensions,
              drawing,
              points,
              1 / scene.camera.scale,
              scene.dimensionTextScale,
              (text) => scene.measureDimensionText(text),
            );
        applyEntitySelection(hits, additive, hatchHits, dimensionHits);
      }
    };
    const doubleClick = (event: MouseEvent) => {
      if (spacePanActive) return;
      if (activeTool === 'select' && event.button === 0) {
        const bounds = sceneElement.getBoundingClientRect();
        const text = scene.hitTextAt({
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        });
        if (text) {
          event.preventDefault();
          openTextEditor(text.id);
          return;
        }
      }
      if (activeTool !== 'selectPolygon' || event.button !== 0) return;
      if (performance.now() < polygonDoubleClickBlockedUntil) {
        polygonDoubleClickBlockedUntil = 0;
        return;
      }
      if (polygonPoints.length < 3) return;
      event.preventDefault();
      finishSelectPolygon(event.shiftKey);
      refreshAssistant();
    };
    const finishSelectClick = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
    ) => {
      if (!moved && hitRadiusPx === 0) return;
      const additive = event.shiftKey || event.ctrlKey || event.metaKey;
      const textId = moved ? null : (scene.hitTextAt(screen)?.id ?? null);
      const labelDimension =
        moved || textId
          ? null
          : dimensionTextAt(scene.camera.screenToWorld(screen));
      const hit =
        moved && pointerStartScreen
          ? (scene.selectInRectangle(pointerStartScreen, screen, additive),
            null)
          : labelDimension || textId
            ? null
            : scene.selectAt(screen, additive);
      const dimensionId =
        labelDimension ??
        (!moved && !hit && !textId
          ? dimensionHitAt(
              drawing.dimensions,
              drawing,
              world,
              scene.hitRadiusWorld,
            )
          : null);
      const hatchId =
        !moved && !hit && !dimensionId && !textId
          ? hatchHitAt(drawing.hatches ?? [], drawing, world)
          : null;
      if (moved && pointerStartScreen) {
        const first = scene.camera.screenToWorld(pointerStartScreen);
        const inArea = dimensionsInArea(
          drawing.dimensions,
          drawing,
          {
            minX: Math.min(first.x, world.x),
            minY: Math.min(first.y, world.y),
            maxX: Math.max(first.x, world.x),
            maxY: Math.max(first.y, world.y),
          },
          screen.x < pointerStartScreen.x,
        );
        const textInArea = scene.textIdsInRectangle(
          pointerStartScreen,
          screen,
          screen.x < pointerStartScreen.x,
        );
        selectedDimensionIds = additive
          ? [...new Set([...selectedDimensionIds, ...inArea])]
          : inArea;
        selectedTextIds = additive
          ? [...new Set([...selectedTextIds, ...textInArea])]
          : textInArea;
        if (!additive) selectedHatchIds = [];
        selectedEntityIds = scene.getSelectedIds();
        selectedPoints = pointsInRectangle(
          pointerStartScreen,
          screen,
          additive,
        );
      } else if (textId) {
        if (additive) {
          selectedTextIds = selectedTextIds.includes(textId)
            ? selectedTextIds.filter((id) => id !== textId)
            : [...selectedTextIds, textId];
        } else {
          scene.clearSelection();
          selectedEntityIds = [];
          selectedDimensionIds = [];
          selectedHatchIds = [];
          selectedTextIds = [textId];
          selectedPoints = [];
        }
      } else if (dimensionId) {
        if (additive) {
          selectedDimensionIds = selectedDimensionIds.includes(dimensionId)
            ? selectedDimensionIds.filter((id) => id !== dimensionId)
            : [...selectedDimensionIds, dimensionId];
        } else {
          scene.clearSelection();
          selectedEntityIds = [];
          selectedPoints = [];
          selectedDimensionIds = [dimensionId];
          selectedHatchIds = [];
          selectedTextIds = [];
        }
      } else if (hatchId) {
        if (additive) {
          selectedHatchIds = selectedHatchIds.includes(hatchId)
            ? selectedHatchIds.filter((id) => id !== hatchId)
            : [...selectedHatchIds, hatchId];
        } else {
          scene.clearSelection();
          selectedEntityIds = [];
          selectedPoints = [];
          selectedDimensionIds = [];
          selectedHatchIds = [hatchId];
          selectedTextIds = [];
        }
      } else {
        if (!additive) selectedDimensionIds = [];
        if (!additive) selectedHatchIds = [];
        if (!additive) selectedTextIds = [];
        selectedEntityIds = scene.getSelectedIds();
        selectedPoints = [];
      }
      syncDimensionTextDrafts();
    };
    const commitEntityReplacement = (
      hit: GeometryEntityData,
      replacement: readonly GeometryEntityData[],
      preserveSelection?: ReadonlySet<string>,
    ) => {
      if (isLocked(agentSession)) return;
      if (rejectLockedEntity(hit)) return;
      // Split/extend results start their own logical walls (fresh provenance
      // from the new geometry) instead of carrying stale sources.
      const refreshed = replacement.map(refreshWallProvenance);
      recordChange();
      const entitiesBefore = drawing.entities;
      drawing.entities = drawing.entities.flatMap((entity) =>
        entity.id === hit.id ? refreshed : [entity],
      );
      const original = entitiesBefore.find((entity) => entity.id === hit.id);
      if (original && refreshed.length > 1) {
        drawing.dimensions = remapDimensionsForSplit(
          drawing.dimensions,
          original,
          refreshed,
        );
      }
      pruneOrphanedHatches();
      pruneOrphanedDimensions(entitiesBefore);
      scene.setDocument(drawing);
      if (preserveSelection) {
        // Boundary mode keeps the boundary objects selected so several
        // targets can be segmented against them; ids of replaced entities
        // drop out. Assign only on real changes: a new array with the same
        // ids would retrigger the selection $effect and revert a manual
        // active-layer choice to the selection's layer.
        const remaining = new Set(drawing.entities.map((entity) => entity.id));
        const next = [...preserveSelection].filter((id) => remaining.has(id));
        if (
          next.length !== selectedEntityIds.length ||
          next.some((id, index) => id !== selectedEntityIds[index])
        ) {
          selectedEntityIds = next;
          scene.setSelectedIds(selectedEntityIds);
        }
      } else {
        scene.clearSelection();
        selectedEntityIds = [];
      }
      assistant.clearWakePoints();
      clearStatusMessage();
    };
    // Ctrl/Option = Current pen (Graphite Segment tool): the fragments get
    // what a newly drawn entity gets - the active layer and no per-entity
    // style overrides (product-fixed interpretation; Graphite's pen is
    // independent of layers, SnapCAD couples pen characteristics to layers).
    const applyCurrentPen = (
      fragments: GeometryEntityData[],
    ): GeometryEntityData[] =>
      fragments.map((fragment) => ({
        ...fragment,
        layerId: drawing.activeLayerId,
        color: undefined,
        lineWidth: undefined,
        lineStyle: undefined,
      }));

    const splitAt = (
      screen: ScreenPoint,
      world: Vector2,
      shiftKey = false,
      currentPen = false,
    ) => {
      const hit = scene.hitAt(screen);
      // Shift+click toggles a boundary object in the selection (Graphite
      // Segment tool: Shift = Select boundary).
      if (shiftKey) {
        if (!hit || rejectLockedEntity(hit)) return;
        const ids = new Set(selectedEntityIds);
        if (ids.has(hit.id)) ids.delete(hit.id);
        else ids.add(hit.id);
        selectedEntityIds = [...ids];
        scene.setSelectedIds(selectedEntityIds);
        return;
      }
      const boundaryIds = new Set(selectedEntityIds);
      if (boundaryIds.size > 0 && !hit) return; // stray clicks keep the selection
      if (hit && boundaryIds.size > 0 && !boundaryIds.has(hit.id)) {
        // Boundary mode (Graphite Segment tool workflow): the selection
        // holds the boundary objects; the clicked target (outside the
        // selection) splits at its intersections with them. Clicking a
        // selected entity itself keeps the point-split behavior.
        if (rejectLockedEntity(hit)) return;
        if (hatchBoundaryIds(drawing.hatches).has(hit.id)) {
          setStatusMessage(tr('statusMessage.trimHatchBoundary'));
          return;
        }
        const boundaries = drawing.entities.filter((entity) =>
          boundaryIds.has(entity.id),
        );
        const points = boundaries.flatMap((boundary) =>
          entityIntersectionPoints(hit, boundary),
        );
        const fragments = splitEntityAtPoints(hit, points, createId);
        if (fragments)
          commitEntityReplacement(
            hit,
            currentPen ? applyCurrentPen(fragments) : fragments,
            boundaryIds,
          );
        else setStatusMessage(tr('statusMessage.splitNoIntersections'));
        return;
      }
      // Point mode (empty selection): split at the picked point.
      const selected = scene.selectAt(screen);
      selectedEntityIds = scene.getSelectedIds();
      if (!selected || rejectLockedEntity(selected)) return;
      if (hatchBoundaryIds(drawing.hatches).has(selected.id)) {
        setStatusMessage(tr('statusMessage.trimHatchBoundary'));
        return;
      }
      const replacement = splitEntityAtPoint(
        selected,
        world,
        scene.hitRadiusWorld,
        createId,
      );
      if (replacement)
        commitEntityReplacement(
          selected,
          currentPen ? applyCurrentPen(replacement) : replacement,
        );
      else setStatusMessage(tr('statusMessage.splitFailed'));
    };
    const extendAt = (
      screen: ScreenPoint,
      world: Vector2,
      theoretical: boolean,
    ) => {
      if (isLocked(agentSession)) return;
      const first = extendFirst;
      if (first) {
        if (!theoretical) {
          setStatusMessage(tr('statusMessage.extendBoundaryNeeded'));
          return;
        }
        const target = drawing.entities.find(
          (entity): entity is LineEntityData =>
            entity.id === first.entityId && entity.type === 'line',
        );
        if (!target) {
          extendFirst = null;
          setStatusMessage(tr('statusMessage.extendTheoreticalFailed'));
          return;
        }
        const boundary = extendReferenceAt(screen);
        if (!boundary) {
          setStatusMessage(tr('statusMessage.extendBoundaryNeeded'));
          return;
        }
        const replacement = extendLineToLine(target, boundary, first.pick);
        if (!replacement) {
          setStatusMessage(tr('statusMessage.extendTheoreticalFailed'));
          return;
        }
        extendFirst = null;
        commitEntityReplacement(target, [replacement]);
        return;
      }
      const hit = scene.selectAt(screen);
      selectedEntityIds = scene.getSelectedIds();
      if (!hit || rejectLockedEntity(hit)) return;
      if (hatchBoundaryIds(drawing.hatches).has(hit.id)) {
        setStatusMessage(tr('statusMessage.trimHatchBoundary'));
        return;
      }
      const replacement = theoretical
        ? null
        : extendEntityAtPoint(
            hit,
            trimCandidates(true),
            world,
            scene.hitRadiusWorld,
          );
      if (replacement) commitEntityReplacement(hit, [replacement]);
      else if (hit.type === 'line') {
        extendFirst = {
          entityId: hit.id,
          pick: scene.camera.screenToWorld(screen),
        };
        clearStatusMessage();
      } else setStatusMessage(tr('statusMessage.extendFailed'));
    };
    const chamferAt = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
    ) => {
      if (isLocked(agentSession)) return;
      const noTrim = event.ctrlKey || event.altKey;
      let firstTarget: ChamferTarget;
      let firstPick: Vector2;
      let target: ChamferTarget;
      let secondPick: Vector2;
      let combinedNoTrim = noTrim;
      if (event.shiftKey) {
        // Graphite Shift = Corner: one click inside the corner chamfers the
        // two lines meeting there (plain lines only, like corner trim).
        const pair = cornerLinePairAtPoint(
          trimCandidates(),
          world,
          scene.hitRadiusWorld,
        );
        if (!pair) {
          setStatusMessage(tr('statusMessage.chamferNeedsLines'));
          return;
        }
        firstTarget = { kind: 'line', line: pair.first };
        firstPick = pair.firstPick;
        target = { kind: 'line', line: pair.second };
        secondPick = pair.secondPick;
        chamferFirst = null;
      } else {
        const hover = chamferTargetAtCursor(screen);
        if (!hover) {
          setStatusMessage(tr('statusMessage.chamferNeedsLines'));
          return;
        }
        target = hover.target;
        secondPick = world;
        const pickedEntity =
          target.kind === 'line'
            ? target.line
            : target.kind === 'rectangleEdge'
              ? target.rectangle
              : target.polyline;
        if (rejectLockedEntity(pickedEntity)) return;
        const first = chamferFirst;
        if (!first || first.key === hover.key) {
          // First pick, or a re-pick of the same side.
          chamferFirst = {
            key: hover.key,
            entityId:
              target.kind === 'line'
                ? target.line.id
                : target.kind === 'rectangleEdge'
                  ? target.rectangle.id
                  : target.polyline.id,
            kind: target.kind,
            index:
              target.kind === 'line'
                ? null
                : target.kind === 'rectangleEdge'
                  ? target.edgeIndex
                  : target.segmentIndex,
            pick: { ...world },
            noTrim,
          };
          return;
        }
        const resolved = resolveChamferTarget(
          first.entityId,
          first.kind,
          first.index,
        );
        if (!resolved) {
          chamferFirst = null;
          setStatusMessage(tr('statusMessage.chamferNeedsLines'));
          return;
        }
        firstTarget = resolved;
        firstPick = first.pick;
        combinedNoTrim = first.noTrim || noTrim;
      }
      // Guards before any change: smart walls and hatch boundaries cannot be
      // chamfered (hatch boundaries must be single closed entities).
      const sides = [firstTarget, target];
      if (
        sides.some((side) =>
          rejectLockedEntity(
            side.kind === 'line'
              ? side.line
              : side.kind === 'rectangleEdge'
                ? side.rectangle
                : side.polyline,
          ),
        )
      )
        return;
      if (
        sides.some(
          (side) =>
            side.kind === 'polylineSegment' && isSmartWall(side.polyline),
        )
      ) {
        setStatusMessage(tr('statusMessage.chamferSmartWall'));
        return;
      }
      const hatchBoundaries = hatchBoundaryIds(drawing.hatches);
      if (
        sides.some((side) => {
          if (side.kind === 'rectangleEdge')
            return hatchBoundaries.has(side.rectangle.id);
          if (side.kind === 'polylineSegment')
            return hatchBoundaries.has(side.polyline.id);
          return false;
        })
      ) {
        setStatusMessage(tr('statusMessage.chamferHatchBoundary'));
        return;
      }
      const distance = resolveChamferDistance();
      if (distance === null) return;
      const outcome = planChamfer(
        firstTarget,
        firstPick,
        target,
        secondPick,
        distance,
        drawing.activeLayerId,
        createId,
        combinedNoTrim,
      );
      if (!outcome.ok) {
        const reasonKeys = {
          parallel: 'statusMessage.chamferParallel',
          invalidDistance: 'statusMessage.chamferInvalidDistance',
          tooLarge: 'statusMessage.chamferTooLarge',
          unsupported: 'statusMessage.chamferUnsupported',
          smartWall: 'statusMessage.chamferSmartWall',
        } as const;
        setStatusMessage(tr(reasonKeys[outcome.reason]));
        return;
      }
      // Two plain lines: a previous chamfer line or fillet arc bridging the
      // corner-side endpoints is replaced, not left over (locked layers keep
      // their connector).
      const connector =
        outcome.kind === 'lines' &&
        firstTarget.kind === 'line' &&
        target.kind === 'line'
          ? cornerConnector(
              drawing.entities,
              outcome.cornerEnds[0],
              outcome.cornerEnds[1],
              [firstTarget.line.id, target.line.id],
            )
          : null;
      const connectorLayer = connector
        ? drawing.layers.find((layer) => layer.id === connector.layerId)
        : undefined;
      const replacedId =
        connector && !connector.locked && !connectorLayer?.locked
          ? connector.id
          : null;
      recordChange();
      const entitiesBefore = drawing.entities;
      if (outcome.kind === 'polyline') {
        // Vertex chamfer inside one polyline; the chamfer segment joins the chain.
        drawing.entities = drawing.entities.map((entity) =>
          entity.id === outcome.updated.id ? outcome.updated : entity,
        );
        drawing.dimensions = remapDimensionsForPolylineChamfer(
          drawing.dimensions,
          outcome.original,
          outcome.updated,
        );
      } else {
        const removed = new Set(
          outcome.dissolved.map(({ rectangle }) => rectangle.id),
        );
        if (replacedId) removed.add(replacedId);
        const updated = new Map(outcome.updated.map((line) => [line.id, line]));
        drawing.entities = [
          ...drawing.entities
            .filter((entity) => !removed.has(entity.id))
            .map((entity) => updated.get(entity.id) ?? entity),
          ...outcome.dissolved.flatMap(({ edges }) => edges),
          outcome.chamfer,
        ];
        for (const { rectangle, edges } of outcome.dissolved)
          drawing.dimensions = remapDimensionsForSplit(
            drawing.dimensions,
            rectangle,
            edges,
          );
      }
      pruneOrphanedHatches();
      pruneOrphanedDimensions(entitiesBefore);
      scene.clearSelection();
      selectedEntityIds = [];
      scene.setDocument(drawing);
      assistant.clearWakePoints();
      chamferFirst = null;
      hudValues = {};
      clearStatusMessage();
    };
    const angularChamferAt = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
    ) => {
      if (isLocked(agentSession)) return;
      const noTrim = event.ctrlKey || event.altKey;
      const hover = angularChamferTargetAtCursor(screen);
      if (!hover) {
        setStatusMessage(tr('statusMessage.angularChamferNeedsLines'));
        return;
      }
      const { target, key } = hover;
      if (rejectLockedEntity(target)) return;
      const first = angularChamferFirst;
      if (!first || first.key === key) {
        angularChamferFirst = {
          key,
          entityId: target.id,
          pick: { ...world },
          noTrim,
        };
        return;
      }
      const firstTarget = resolveAngularChamferTarget(first.entityId);
      if (!firstTarget) {
        angularChamferFirst = null;
        setStatusMessage(tr('statusMessage.angularChamferNeedsLines'));
        return;
      }
      const sides = [firstTarget, target];
      if (sides.some((side) => rejectLockedEntity(side))) return;
      const hatchBoundaries = hatchBoundaryIds(drawing.hatches);
      if (sides.some((side) => hatchBoundaries.has(side.id))) {
        setStatusMessage(tr('statusMessage.chamferHatchBoundary'));
        return;
      }
      const values = resolveAngularChamferValues();
      if (values === null) return;
      const outcome = angularChamferLinePair(
        firstTarget,
        first.pick,
        target,
        world,
        values.distance,
        values.angle,
        drawing.activeLayerId,
        createId,
        first.noTrim || noTrim,
      );
      if (!outcome.ok) {
        const reasonKeys = {
          parallel: 'statusMessage.chamferParallel',
          invalidDistance: 'statusMessage.chamferInvalidDistance',
          invalidAngle: 'statusMessage.angularChamferInvalidAngle',
          degenerate: 'statusMessage.angularChamferDegenerate',
        } as const;
        setStatusMessage(tr(reasonKeys[outcome.reason]));
        return;
      }
      const connector = cornerConnector(
        drawing.entities,
        outcome.cornerEnds[0],
        outcome.cornerEnds[1],
        [firstTarget.id, target.id],
      );
      const connectorLayer = connector
        ? drawing.layers.find((layer) => layer.id === connector.layerId)
        : undefined;
      const replacedId =
        connector && !connector.locked && !connectorLayer?.locked
          ? connector.id
          : null;
      recordChange();
      const entitiesBefore = drawing.entities;
      const updated = new Map([
        [outcome.first.id, outcome.first],
        [outcome.second.id, outcome.second],
      ]);
      drawing.entities = [
        ...drawing.entities
          .filter((entity) => entity.id !== replacedId)
          .map((entity) => updated.get(entity.id) ?? entity),
        outcome.chamfer,
      ];
      pruneOrphanedHatches();
      pruneOrphanedDimensions(entitiesBefore);
      scene.clearSelection();
      selectedEntityIds = [];
      scene.setDocument(drawing);
      assistant.clearWakePoints();
      angularChamferFirst = null;
      hudValues = {};
      clearStatusMessage();
    };
    const filletAt = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
    ) => {
      if (isLocked(agentSession)) return;
      const noTrim = event.ctrlKey || event.altKey;
      let firstTarget: FilletTarget;
      let firstPick: Vector2;
      let target: FilletTarget;
      let secondPick: Vector2;
      let combinedNoTrim = noTrim;
      if (event.shiftKey) {
        // Graphite Shift = Corner: one click inside the corner fillets the
        // two lines meeting there (plain lines only, like corner trim).
        const pair = cornerLinePairAtPoint(
          trimCandidates(),
          world,
          scene.hitRadiusWorld,
        );
        if (!pair) {
          setStatusMessage(tr('statusMessage.filletNeedsLines'));
          return;
        }
        firstTarget = { kind: 'line', line: pair.first };
        firstPick = pair.firstPick;
        target = { kind: 'line', line: pair.second };
        secondPick = pair.secondPick;
        filletFirst = null;
      } else {
        const hover = filletTargetAtCursor(screen);
        if (!hover) {
          setStatusMessage(tr('statusMessage.filletNeedsLines'));
          return;
        }
        target = hover.target;
        secondPick = world;
        const pickedEntity =
          target.kind === 'line'
            ? target.line
            : target.kind === 'rectangleEdge'
              ? target.rectangle
              : target.polyline;
        if (rejectLockedEntity(pickedEntity)) return;
        const first = filletFirst;
        if (!first || first.key === hover.key) {
          // First pick, or a re-pick of the same side.
          filletFirst = {
            key: hover.key,
            entityId:
              target.kind === 'line'
                ? target.line.id
                : target.kind === 'rectangleEdge'
                  ? target.rectangle.id
                  : target.polyline.id,
            kind: target.kind,
            index:
              target.kind === 'line'
                ? null
                : target.kind === 'rectangleEdge'
                  ? target.edgeIndex
                  : target.segmentIndex,
            pick: { ...world },
            noTrim,
          };
          return;
        }
        const resolved = resolveFilletTarget(
          first.entityId,
          first.kind,
          first.index,
        );
        if (!resolved) {
          filletFirst = null;
          setStatusMessage(tr('statusMessage.filletNeedsLines'));
          return;
        }
        firstTarget = resolved;
        firstPick = first.pick;
        combinedNoTrim = first.noTrim || noTrim;
      }
      // Guards before any change: smart walls and hatch boundaries cannot be
      // filleted (hatch boundaries must be single closed entities).
      const sides = [firstTarget, target];
      if (
        sides.some((side) =>
          rejectLockedEntity(
            side.kind === 'line'
              ? side.line
              : side.kind === 'rectangleEdge'
                ? side.rectangle
                : side.polyline,
          ),
        )
      )
        return;
      const hatchBoundaries = hatchBoundaryIds(drawing.hatches);
      if (
        sides.some((side) => {
          if (side.kind === 'rectangleEdge')
            return hatchBoundaries.has(side.rectangle.id);
          if (side.kind === 'polylineSegment')
            return hatchBoundaries.has(side.polyline.id);
          return false;
        })
      ) {
        setStatusMessage(tr('statusMessage.filletHatchBoundary'));
        return;
      }
      const radius = resolveFilletRadius();
      if (radius === null) return;
      const outcome = planFillet(
        firstTarget,
        firstPick,
        target,
        secondPick,
        radius,
        drawing.activeLayerId,
        createId,
        combinedNoTrim,
      );
      if (!outcome.ok) {
        const reasonKeys = {
          parallel: 'statusMessage.filletParallel',
          invalidRadius: 'statusMessage.filletInvalidRadius',
          degenerate: 'statusMessage.filletDegenerate',
          tooLarge: 'statusMessage.filletTooLarge',
          unsupported: 'statusMessage.filletUnsupported',
          smartWall: 'statusMessage.filletSmartWall',
        } as const;
        setStatusMessage(tr(reasonKeys[outcome.reason]));
        return;
      }
      recordChange();
      const entitiesBefore = drawing.entities;
      if (outcome.kind === 'polyline') {
        // Vertex fillet: the chain splits at the tangent points; the arc bridges
        // the gap as a separate entity (arcs cannot join a polyline chain).
        drawing.entities = [
          ...drawing.entities.flatMap((entity) =>
            entity.id === outcome.original.id ? outcome.fragments : [entity],
          ),
          outcome.fillet,
        ];
        drawing.dimensions = remapDimensionsForSplit(
          drawing.dimensions,
          outcome.original,
          outcome.fragments,
        );
      } else {
        // Two plain lines: a previous chamfer line or fillet arc bridging the
        // corner-side endpoints is replaced, not left over (locked layers
        // keep theirs).
        const connector =
          firstTarget.kind === 'line' && target.kind === 'line'
            ? cornerConnector(
                drawing.entities,
                outcome.cornerEnds[0],
                outcome.cornerEnds[1],
                [firstTarget.line.id, target.line.id],
              )
            : null;
        const connectorLayer = connector
          ? drawing.layers.find((layer) => layer.id === connector.layerId)
          : undefined;
        const replacedId =
          connector && !connector.locked && !connectorLayer?.locked
            ? connector.id
            : null;
        const removed = new Set(
          outcome.dissolved.map(({ rectangle }) => rectangle.id),
        );
        if (replacedId) removed.add(replacedId);
        // Lines are modified in place (ids, layers, styles and dimension
        // anchors stay valid); dissolved rectangles become edge lines and the
        // arc joins on the active layer.
        const updated = new Map(outcome.updated.map((line) => [line.id, line]));
        drawing.entities = [
          ...drawing.entities
            .filter((entity) => !removed.has(entity.id))
            .map((entity) => updated.get(entity.id) ?? entity),
          ...outcome.dissolved.flatMap(({ edges }) => edges),
          outcome.fillet,
        ];
        for (const { rectangle, edges } of outcome.dissolved)
          drawing.dimensions = remapDimensionsForSplit(
            drawing.dimensions,
            rectangle,
            edges,
          );
      }
      pruneOrphanedHatches();
      pruneOrphanedDimensions(entitiesBefore);
      scene.clearSelection();
      selectedEntityIds = [];
      scene.setDocument(drawing);
      assistant.clearWakePoints();
      filletFirst = null;
      hudValues = {};
      clearStatusMessage();
    };
    const commitCornerTrim = (corners: LineEntityData[]) => {
      if (corners.some((line) => rejectLockedEntity(line))) return;
      const boundaries = hatchBoundaryIds(drawing.hatches);
      if (corners.some((line) => boundaries.has(line.id))) {
        setStatusMessage(tr('statusMessage.trimHatchBoundary'));
        return;
      }
      if (
        corners.every((line) =>
          drawing.entities.some((entity) => entity === line),
        )
      ) {
        cornerTrimFirst = null;
        clearStatusMessage();
        return;
      }
      recordChange();
      const entitiesBefore = drawing.entities;
      const byId = new Map(corners.map((line) => [line.id, line]));
      drawing.entities = drawing.entities.map(
        (entity) => byId.get(entity.id) ?? entity,
      );
      pruneOrphanedHatches();
      pruneOrphanedDimensions(entitiesBefore);
      scene.setDocument(drawing);
      assistant.clearWakePoints();
      cornerTrimFirst = null;
      clearStatusMessage();
    };
    const cornerTrimAt = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
    ) => {
      if (isLocked(agentSession)) return;
      const tolerance = scene.hitRadiusWorld;
      const noTrim = event.ctrlKey || event.altKey;
      if (event.shiftKey) {
        const corners = cornerTrimAtPoint(
          trimCandidates(),
          world,
          tolerance,
          noTrim,
        );
        if (corners) commitCornerTrim(corners);
        else setStatusMessage(tr('statusMessage.cornerTrimFailed'));
        return;
      }
      const hit = scene.selectAt(screen);
      selectedEntityIds = scene.getSelectedIds();
      if (!hit || hit.type !== 'line') {
        setStatusMessage(tr('statusMessage.cornerTrimFailed'));
        return;
      }
      if (rejectLockedEntity(hit)) return;
      if (hatchBoundaryIds(drawing.hatches).has(hit.id)) {
        setStatusMessage(tr('statusMessage.trimHatchBoundary'));
        return;
      }
      const first = cornerTrimFirst;
      if (!first || first.entityId === hit.id) {
        cornerTrimFirst = { entityId: hit.id, pick: world, noTrim };
        clearStatusMessage();
        return;
      }
      const firstLine = drawing.entities.find(
        (entity) => entity.id === first.entityId && entity.type === 'line',
      );
      if (!firstLine || firstLine.type !== 'line') {
        cornerTrimFirst = null;
        setStatusMessage(tr('statusMessage.cornerTrimFailed'));
        return;
      }
      const corners = cornerTrimLinePair(
        firstLine,
        hit,
        first.pick,
        world,
        first.noTrim || noTrim,
      );
      if (!corners) {
        setStatusMessage(tr('statusMessage.cornerTrimFailed'));
        return;
      }
      commitCornerTrim(corners);
    };
    const trimAt = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
    ) => {
      if (isLocked(agentSession)) return;
      const hit = scene.hitAt(screen);
      const relimit = trimRelimit !== (event.ctrlKey || event.altKey);
      // Shift+click toggles a boundary object in the selection (Graphite
      // Trim/Relimit: Shift = Select boundary).
      if (event.shiftKey) {
        if (!hit || rejectLockedEntity(hit)) return;
        const ids = new Set(selectedEntityIds);
        if (ids.has(hit.id)) ids.delete(hit.id);
        else ids.add(hit.id);
        selectedEntityIds = [...ids];
        scene.setSelectedIds(selectedEntityIds);
        return;
      }
      // Boundary mode (Graphite Trim/Relimit workflow): the selection holds
      // the cutting objects; the clicked target outside the selection trims
      // at its intersections with them only. Otherwise the click selects the
      // hit like before and every visible entity cuts.
      const boundaryIds = new Set(selectedEntityIds);
      const boundaryMode =
        !!hit && boundaryIds.size > 0 && !boundaryIds.has(hit.id);
      if (!boundaryMode) {
        scene.selectAt(screen);
        selectedEntityIds = scene.getSelectedIds();
      }
      const trimEntities = boundaryMode
        ? drawing.entities.filter((entity) => boundaryIds.has(entity.id))
        : trimCandidates();
      if (
        hit &&
        (hit.type === 'line' ||
          hit.type === 'polyline' ||
          hit.type === 'rectangle' ||
          hit.type === 'arc' ||
          hit.type === 'circle')
      ) {
        if (rejectLockedEntity(hit)) return;
        if (isSmartWall(hit)) {
          setStatusMessage(tr('statusMessage.trimSmartWall'));
          return;
        }
        if (hatchBoundaryIds(drawing.hatches).has(hit.id)) {
          setStatusMessage(tr('statusMessage.trimHatchBoundary'));
          return;
        }
        const trimmed = trimEntityAtPoint(
          hit,
          trimEntities,
          world,
          scene.hitRadiusWorld,
          createId,
          relimit ? 'relimit' : 'trim',
        )?.map(refreshWallProvenance);
        if (trimmed) {
          recordChange();
          const entitiesBefore = drawing.entities;
          drawing.entities = [
            ...drawing.entities.filter((entity) => entity.id !== hit.id),
            ...trimmed,
          ];
          // A split keeps the id on one fragment only: remap anchors that
          // belonged to the other fragments before pruning orphans. A type
          // change (circle to arc) remaps even with one fragment.
          if (
            trimmed.length > 1 ||
            trimmed.some((entity) => entity.type !== hit.type)
          ) {
            drawing.dimensions = remapDimensionsForSplit(
              drawing.dimensions,
              hit,
              trimmed,
            );
          }
          pruneOrphanedHatches();
          pruneOrphanedDimensions(entitiesBefore);
          if (!boundaryMode) {
            scene.clearSelection();
            selectedEntityIds = [];
          }
          scene.setDocument(drawing);
          assistant.clearWakePoints();
        } else if (!relimit && hit.type === 'line' && !boundaryMode) {
          const corners = cornerTrimAtPoint(
            trimEntities,
            world,
            scene.hitRadiusWorld,
          );
          if (corners) commitCornerTrim(corners);
          else setStatusMessage(tr('statusMessage.trimNoIntersection'));
        } else {
          setStatusMessage(tr('statusMessage.trimNoIntersection'));
        }
      } else if (hit) {
        setStatusMessage(tr('statusMessage.trimUnsupported'));
      }
    };
    const linearDimensionClick = (event: PointerEvent, world: Vector2) => {
      if (dimensionPoints.length === 2) {
        addActiveDimension(world);
        dimensionPoints = [];
        dimensionAnchors = [];
      } else {
        dimensionPoints = [...dimensionPoints, world];
        dimensionAnchors = [
          ...dimensionAnchors,
          makeDimensionAnchor(world, currentSnap, drawing.entities),
        ];
      }
      constructionGuidesSuppressed = true;
      guideSuppressionPosition = { x: event.clientX, y: event.clientY };
    };
    // Shared first pick of the perpendicular tools: the body of an
    // independent line, never an endpoint, projected onto the line.
    const pickPerpendicularBaselineAnchor = (
      screen: ScreenPoint,
    ): { baseline: LineEntityData; anchor: DimensionAnchorRef } | null => {
      const raw = scene.camera.screenToWorld(screen);
      const baseline = scene
        .hitAll(screen)
        .find((entity): entity is LineEntityData => entity.type === 'line');
      const snappedToBaseline =
        !!baseline && currentSnap?.entityIds?.includes(baseline.id) === true;
      if (
        !baseline ||
        (snappedToBaseline && currentSnap?.type === 'endpoint')
      ) {
        setStatusMessage(tr('statusMessage.perpendicularBaselinePickLine'));
        return null;
      }
      const picked = snappedToBaseline ? currentSnap!.point : raw;
      const point = projectPointToSegment(picked, baseline.start, baseline.end);
      const anchor = makeLineParameterAnchor(point, baseline);
      if (
        !anchor ||
        anchor.lineParameter === undefined ||
        anchor.lineParameter <= 1e-9 ||
        anchor.lineParameter >= 1 - 1e-9
      ) {
        setStatusMessage(tr('statusMessage.perpendicularBaselinePickLine'));
        return null;
      }
      return { baseline, anchor };
    };
    const perpendicularBaselineDimensionClick = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
      tool: BaselineDimensionTool,
    ) => {
      if (dimensionPoints.length === 0) {
        const picked = pickPerpendicularBaselineAnchor(screen);
        if (!picked) return;
        dimensionPerpendicularBaselineId = picked.baseline.id;
        dimensionPoints = [{ ...picked.anchor.fallbackPoint }];
        dimensionAnchors = [picked.anchor];
        dimensionBaselineCount = 0;
      } else {
        const anchor = makeDimensionAnchor(
          world,
          currentSnap,
          drawing.entities,
        );
        const dimension = addActiveDimension(world, anchor);
        if (!dimension) {
          setStatusMessage(tr(BASELINE_TOOL_DETAILS[tool].zeroLengthKey));
          return;
        }
        // Ordinate keeps one fixed offset: the first created dimension fixes
        // it, later picks never flip the side.
        if (
          isOrdinateDimensionTool(tool) &&
          dimensionOrdinateOffset === null &&
          dimension.type === 'dimension_perpendicularBaseline'
        )
          dimensionOrdinateOffset = dimension.offsetDistance;
        dimensionBaselineCount += 1;
      }
      constructionGuidesSuppressed = true;
      guideSuppressionPosition = { x: event.clientX, y: event.clientY };
    };
    const baselineDimensionClick = (
      event: PointerEvent,
      world: Vector2,
      tool: BaselineDimensionTool,
    ) => {
      const anchor = makeDimensionAnchor(world, currentSnap, drawing.entities);
      if (dimensionPoints.length === 0) {
        dimensionPoints = [world];
        dimensionAnchors = [anchor];
        dimensionBaselineCount = 0;
      } else {
        const dimension = addActiveDimension(world, anchor);
        if (!dimension) {
          setStatusMessage(tr(BASELINE_TOOL_DETAILS[tool].zeroLengthKey));
          return;
        }
        // Ordinate dimensions share one fixed offset: the first created
        // dimension fixes it, later picks never flip the side.
        if (
          isOrdinateDimensionTool(tool) &&
          dimensionOrdinateOffset === null &&
          dimension.type === 'dimension_linear'
        )
          dimensionOrdinateOffset = dimension.offsetDistance;
        dimensionBaselineCount += 1;
      }
      constructionGuidesSuppressed = true;
      guideSuppressionPosition = { x: event.clientX, y: event.clientY };
    };
    const chainDimensionClick = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
      tool: ChainDimensionTool,
    ) => {
      if (
        tool === 'dimensionPerpendicularChain' &&
        (dimensionChainPoint === null || dimensionChainAnchor === null)
      ) {
        // First click picks the baseline body and sets the first chain
        // point on it, like the perpendicular baseline tool.
        const picked = pickPerpendicularBaselineAnchor(screen);
        if (!picked) return;
        dimensionPerpendicularBaselineId = picked.baseline.id;
        dimensionChainPoint = { ...picked.anchor.fallbackPoint };
        dimensionChainAnchor = picked.anchor;
        dimensionChainOffset = null;
        dimensionChainCount = 0;
        dimensionChainDirection = null;
        constructionGuidesSuppressed = true;
        guideSuppressionPosition = { x: event.clientX, y: event.clientY };
        return;
      }
      const anchor = makeDimensionAnchor(world, currentSnap, drawing.entities);
      if (dimensionChainPoint === null || dimensionChainAnchor === null) {
        dimensionChainPoint = world;
        dimensionChainAnchor = anchor;
        dimensionChainOffset = null;
        dimensionChainCount = 0;
        dimensionChainDirection = null;
      } else {
        const previous = dimensionChainPoint;
        const dimension = addActiveDimension(world, anchor);
        if (!dimension) {
          setStatusMessage(tr(CHAIN_TOOL_DETAILS[tool].zeroLengthKey));
          return;
        }
        dimensionChainCount += 1;
        // The created segment fixes the shared offset and becomes the next
        // segment's anchor1.
        if (
          dimensionChainOffset === null &&
          (dimension.type === 'dimension_linear' ||
            dimension.type === 'dimension_perpendicularChain')
        )
          dimensionChainOffset = dimension.offsetDistance;
        if (
          dimensionChainDirection === null &&
          dimension.type === 'dimension_aligned'
        )
          dimensionChainDirection = normalize(subtract(world, previous));
        dimensionChainPoint = world;
        dimensionChainAnchor = anchor;
      }
      constructionGuidesSuppressed = true;
      guideSuppressionPosition = { x: event.clientX, y: event.clientY };
    };
    const radialDimensionClick = (screen: ScreenPoint, world: Vector2) => {
      if (dimensionRadialTargetId) {
        addActiveDimension(world);
        dimensionRadialTargetId = null;
      } else {
        const hit = scene.hitAt(screen);
        if (hit && (hit.type === 'circle' || hit.type === 'arc'))
          dimensionRadialTargetId = hit.id;
      }
    };
    const balloonDimensionClick = (world: Vector2) => {
      if (dimensionBalloonAnchor) {
        const created = addActiveDimension(world);
        if (created) {
          dimensionBalloonAnchor = null;
          if (created.type === 'dimension_balloon') {
            lastBalloonText = created.text;
          }
        }
      } else {
        dimensionBalloonAnchor = makeDimensionAnchor(
          world,
          currentSnap,
          drawing.entities,
        );
      }
    };
    const centerLineDimensionClick = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
    ) => {
      if (dimensionCenterLineTargetId) {
        addActiveDimension(world);
        dimensionCenterLineTargetId = null;
        dimensionCenterLineThread = false;
        dimensionBalloonAnchor = null;
      } else {
        const hit = scene.hitAt(screen);
        if (hit && (hit.type === 'circle' || hit.type === 'arc')) {
          dimensionCenterLineTargetId = hit.id;
          // Ctrl/Option+click on a circle adds the thread symbol (Graphite
          // 12-19); arcs never carry one.
          dimensionCenterLineThread =
            (event.ctrlKey || event.altKey) && hit.type === 'circle';
        }
      }
    };
    const arcLengthDimensionClick = (screen: ScreenPoint, world: Vector2) => {
      const resetPicks = () => {
        dimensionArcLengthTargetId = null;
        dimensionArcLengthStartAngle = null;
        dimensionArcLengthMidAngle = null;
        dimensionArcLengthEndAngle = null;
      };
      const hit = scene.hitAt(screen);
      if (!dimensionArcLengthTargetId) {
        // First click: pick the arc and the start point on it.
        if (hit?.type === 'arc') {
          const raw = scene.camera.screenToWorld(screen);
          dimensionArcLengthTargetId = hit.id;
          dimensionArcLengthStartAngle = Math.atan2(
            raw.y - hit.center.y,
            raw.x - hit.center.x,
          );
        }
        return;
      }
      const target = drawing.entities.find(
        (entity): entity is Extract<GeometryEntityData, { type: 'arc' }> =>
          entity.id === dimensionArcLengthTargetId && entity.type === 'arc',
      );
      if (!target) {
        resetPicks();
        return;
      }
      if (dimensionArcLengthEndAngle !== null) {
        // All three points picked: this click places the dimension.
        addActiveDimension(world);
        resetPicks();
        return;
      }
      const onTarget = hit?.type === 'arc' && hit.id === target.id;
      const pickAngle = () => {
        const raw = scene.camera.screenToWorld(screen);
        return Math.atan2(raw.y - target.center.y, raw.x - target.center.x);
      };
      if (dimensionArcLengthMidAngle !== null) {
        // Waiting for the opposite end point on the same arc.
        if (!onTarget) {
          setStatusMessage(tr('statusMessage.arcLengthPickOnArc'));
          return;
        }
        const angle = pickAngle();
        if (
          selectArcLengthSubArc(
            dimensionArcLengthStartAngle!,
            dimensionArcLengthMidAngle,
            angle,
          )
        ) {
          dimensionArcLengthEndAngle = angle;
        } else {
          setStatusMessage(tr('statusMessage.arcLengthInvalidPick'));
        }
        return;
      }
      if (onTarget) {
        // Second click on the arc: mid point that picks the arc direction.
        const angle = pickAngle();
        const tau = Math.PI * 2;
        const delta =
          (((angle - dimensionArcLengthStartAngle!) % tau) + tau) % tau;
        if (delta < 1e-9 || tau - delta < 1e-9) {
          setStatusMessage(tr('statusMessage.arcLengthInvalidPick'));
          return;
        }
        dimensionArcLengthMidAngle = angle;
        return;
      }
      // Click outside the arc: legacy workflow, place the full-arc dimension.
      addActiveDimension(world);
      resetPicks();
    };
    const angularDimensionClick = (screen: ScreenPoint, world: Vector2) => {
      if (dimensionAngularLines.length === 2) {
        addActiveDimension(world);
        dimensionAngularLines = [];
      } else {
        const hit = scene.hitAt(screen);
        if (hit?.type === 'line' && !dimensionAngularLines.includes(hit.id)) {
          if (dimensionAngularLines.length === 1) {
            const first = drawing.entities.find(
              (
                entity,
              ): entity is Extract<GeometryEntityData, { type: 'line' }> =>
                entity.id === dimensionAngularLines[0] &&
                entity.type === 'line',
            );
            if (
              first &&
              lineIntersection(first.start, first.end, hit.start, hit.end)
            )
              dimensionAngularLines = [...dimensionAngularLines, hit.id];
          } else {
            dimensionAngularLines = [hit.id];
          }
        }
      }
    };
    const guidedDimensionClick = (
      event: PointerEvent,
      screen: ScreenPoint,
      world: Vector2,
    ) => {
      if (dimensionAutoStage === 'place') {
        addActiveDimension(world);
        dimensionPoints = [];
        dimensionAnchors = [];
        dimensionRadialTargetId = null;
        dimensionArcLengthTargetId = null;
        dimensionCenterLineTargetId = null;
        dimensionCenterLineThread = false;
        dimensionBalloonAnchor = null;
        dimensionArcLengthStartAngle = null;
        dimensionArcLengthMidAngle = null;
        dimensionArcLengthEndAngle = null;
        dimensionAngularLines = [];
        dimensionAutoTool = null;
        dimensionAutoStage = 'select';
        dimensionAutoFirstLineId = null;
        dimensionAutoIntent = null;
      } else if (dimensionAutoStage === 'secondLine') {
        const hit = scene.hitAt(screen);
        const entity = hit
          ? drawing.entities.find((candidate) => candidate.id === hit.id)
          : undefined;
        const first = drawing.entities.find(
          (
            candidate,
          ): candidate is Extract<GeometryEntityData, { type: 'line' }> =>
            candidate.id === dimensionAutoFirstLineId &&
            candidate.type === 'line',
        );
        if (
          first &&
          entity?.type === 'line' &&
          entity.id !== dimensionAutoFirstLineId
        ) {
          const result = planForSecondLine(
            first,
            entity,
            dimensionAutoIntent ?? 'distance',
          );
          if (result.stage === 'error') {
            setStatusMessage(
              tr(
                result.reason === 'parallel'
                  ? 'statusMessage.parallelLines'
                  : 'statusMessage.linesCross',
              ),
            );
            dimensionAutoStage = 'select';
          } else if (result.tool === 'dimensionAngular') {
            dimensionAngularLines = [...result.lineIds];
            dimensionAutoTool = 'dimensionAngular';
            dimensionAutoStage = 'place';
          } else {
            dimensionPoints = [...result.points];
            dimensionAnchors = [...result.anchors];
            dimensionAutoTool = result.tool;
            dimensionAutoStage = 'place';
          }
          dimensionAutoFirstLineId = null;
          dimensionAutoIntent = null;
        }
      } else {
        const hit = scene.hitAt(screen);
        const entity = hit
          ? drawing.entities.find((candidate) => candidate.id === hit.id)
          : undefined;
        if (entity) {
          void placeContextMenu(event, {
            target: 'dimension',
            dimensionEntityId: entity.id,
            dimensionPoint: { x: world.x, y: world.y },
          });
        }
      }
    };
    const pointerUp = (event: PointerEvent) => {
      if (activePointer !== event.pointerId) return;
      if (zoomGestureStart) {
        const start = zoomGestureStart;
        zoomGestureStart = null;
        const bounds = sceneElement.getBoundingClientRect();
        const end = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        const zoomOut = event.ctrlKey || event.altKey;
        const boxWidth = Math.abs(end.x - start.x);
        const boxHeight = Math.abs(end.y - start.y);
        if (moved && boxWidth >= 8 && boxHeight >= 8) {
          // Dragged box: fit the area, or shrink the screen to it when zooming out.
          if (zoomOut) {
            scene.zoomAt(
              { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
              strokeZoomOutFactor(start, end, scene.camera.viewportSize),
            );
          } else {
            const a = scene.camera.screenToWorld(start);
            const b = scene.camera.screenToWorld(end);
            scene.fitBounds(
              {
                minX: Math.min(a.x, b.x),
                minY: Math.min(a.y, b.y),
                maxX: Math.max(a.x, b.x),
                maxY: Math.max(a.y, b.y),
              },
              0,
            );
          }
        } else {
          // Click: factor 2 (or 1/2 with Ctrl/Alt), centered on the click point.
          scene.zoomAt(start, zoomOut ? 0.5 : 2);
          const { width, height } = scene.camera.viewportSize;
          scene.panBy(width / 2 - start.x, height / 2 - start.y);
        }
        syncViewportReadout();
        refreshZoomOverlay();
        endPointerGesture();
        return;
      }
      if (strokeZoomStart) {
        const start = strokeZoomStart;
        strokeZoomStart = null;
        const bounds = sceneElement.getBoundingClientRect();
        const end = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        const kind = moved ? strokeZoomKind(start, end) : null;
        if (kind === 'in') {
          // Upper left → lower right: fit the stroked area to the viewport.
          const a = scene.camera.screenToWorld(start);
          const b = scene.camera.screenToWorld(end);
          scene.fitBounds(
            {
              minX: Math.min(a.x, b.x),
              minY: Math.min(a.y, b.y),
              maxX: Math.max(a.x, b.x),
              maxY: Math.max(a.y, b.y),
            },
            0,
          );
          syncViewportReadout();
          refreshZoomOverlay();
        } else if (kind === 'out') {
          // Upper right → lower left: shrink the current screen to the stroke.
          const factor = strokeZoomOutFactor(
            start,
            end,
            scene.camera.viewportSize,
          );
          scene.zoomAt(
            { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
            factor,
          );
          syncViewportReadout();
          refreshZoomOverlay();
        } else if (kind === 'previous') {
          // Reverse diagonals restore the previous magnification.
          zoomPrevious();
        }
        endPointerGesture();
        return;
      }
      if (isLocked(agentSession) && !panGesture) {
        if (
          activeTool !== 'selectLine' &&
          activeTool !== 'selectPolygon' &&
          activeTool !== 'tracer' &&
          activeTool !== 'measure'
        )
          chooseTool('select');
        constructionGestureStart = null;
        selectDragMoving = false;
        selectDragCandidate = false;
        updateAssistant(event);
        const bounds = sceneElement.getBoundingClientRect();
        const screen = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        const world = currentSnap?.point ?? scene.camera.screenToWorld(screen);
        if (activeTool === 'selectLine') finishSelectLine(event, screen);
        else if (activeTool === 'selectPolygon') {
          if (!moved) addSelectPolygonPoint(world);
          updateAssistant(event);
        } else if (activeTool === 'measure') {
          if (!moved) measureAt(world);
          updateAssistant(event);
        } else finishSelectClick(event, screen, world);
        endPointerGesture();
        return;
      }
      if (!panGesture) {
        updateAssistant(event);
        const bounds = sceneElement.getBoundingClientRect();
        const screen = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        const world = currentSnap?.point ?? scene.camera.screenToWorld(screen);
        if (constructionGestureStart) {
          const angle = strokeConstructionAngle(
            constructionGestureStart.point,
            world,
            3,
            scene.camera.scale,
          );
          if (angle !== null)
            addConstructionLine(constructionGestureStart.point, angle);
          constructionGestureStart = null;
          snapOverride = null;
          snapOverrideKey = null;
          lockedConstraint = undefined;
          tangentGestureStart = null;
          updateAssistant(event);
          endPointerGesture();
          return;
        }
        if (gripDrag) {
          const drag = gripDrag;
          gripDrag = null;
          if (isSmartWall(drag.entity)) {
            const current = drawing.entities.find(
              (candidate) => candidate.id === drag.entityId,
            );
            if (current) {
              commitWallDrag(drag.originalContent, [
                { entityId: drag.entityId, entity: current },
              ]);
            }
          } else if (serializeDocument(drawing) !== drag.originalContent) {
            recordChangeWithContent(drag.originalContent);
          }
        } else if (pointsDrag) {
          const drag = pointsDrag;
          pointsDrag = null;
          if (drag.groups.some((group) => isSmartWall(group.entity))) {
            const replacements = drag.groups.flatMap((group) => {
              const current = drawing.entities.find(
                (candidate) => candidate.id === group.entity.id,
              );
              return current
                ? [{ entityId: group.entity.id, entity: current }]
                : [];
            });
            commitWallDrag(drag.originalContent, replacements);
          } else if (serializeDocument(drawing) !== drag.originalContent) {
            recordChangeWithContent(drag.originalContent);
          }
        } else if (balloonDrag) {
          const drag = balloonDrag;
          balloonDrag = null;
          if (serializeDocument(drawing) !== drag.originalContent) {
            recordChangeWithContent(drag.originalContent);
          }
        } else if (selectDragMoving && transformBasePoint) {
          transformSelectedTo(world, event.ctrlKey || event.altKey);
          selectDragMoving = false;
          selectDragCandidate = false;
        } else if (
          (activeTool === 'move' || activeTool === 'copy') &&
          transformBasePoint
        ) {
          if (
            pointerHadDrawingOperation ||
            (pointerStartedDrawingOperation && moved)
          )
            transformSelectedTo(
              world,
              activeTool === 'copy' || event.ctrlKey || event.altKey,
            );
        } else if (
          (activeTool === 'rotate' || activeTool === 'mirror') &&
          transformBasePoint
        ) {
          if (
            pointerHadDrawingOperation ||
            (pointerStartedDrawingOperation && moved)
          )
            commitPointerTransform(world, event.ctrlKey || event.altKey);
        } else if (activeTool === 'scale' && transformBasePoint) {
          if (
            pointerHadDrawingOperation ||
            (pointerStartedDrawingOperation && moved)
          )
            commitScalePointer(world, event.ctrlKey || event.altKey);
        } else if (activeTool === 'stretch' && transformBasePoint) {
          if (
            pointerHadDrawingOperation ||
            (pointerStartedDrawingOperation && moved)
          )
            commitStretchPointer(world, event.ctrlKey || event.altKey);
        } else if (isDrawingTool(activeTool)) {
          if (
            pointerHadDrawingOperation ||
            (pointerStartedDrawingOperation && moved)
          ) {
            placeDrawingPoint(world, event.ctrlKey || event.altKey);
            constructionGuidesSuppressed = true;
            guideSuppressionPosition = { x: event.clientX, y: event.clientY };
          }
        } else if (activeTool === 'symbol') {
          if (!moved) placeSymbol(world);
        } else if (activeTool === 'text') {
          if (!moved) openTextCreation(world);
        } else if (activeTool === 'measure') {
          if (!moved) measureAt(world);
        } else if (activeTool === 'eyeDropper') {
          if (!moved) eyeDropperAt(screen);
        } else if (activeTool === 'selectPolygon') {
          if (!moved) addSelectPolygonPoint(world);
        } else if (activeTool === 'selectLine') {
          finishSelectLine(event, screen);
        } else if (activeTool === 'tracer') {
          if (!moved) tracerClick(event, screen);
        } else if (activeTool === 'select') {
          finishSelectClick(event, screen, world);
        } else if (!moved && activeTool === 'cornerTrim') {
          cornerTrimAt(event, screen, world);
        } else if (!moved && activeTool === 'trim') {
          trimAt(event, screen, world);
        } else if (!moved && activeTool === 'split') {
          splitAt(screen, world, event.shiftKey, event.ctrlKey || event.altKey);
        } else if (!moved && activeTool === 'extend') {
          extendAt(screen, world, event.ctrlKey || event.altKey);
        } else if (!moved && activeTool === 'fillet') {
          filletAt(event, screen, world);
        } else if (!moved && activeTool === 'chamfer') {
          chamferAt(event, screen, world);
        } else if (!moved && activeTool === 'chamferAngular') {
          angularChamferAt(event, screen, world);
        } else if (
          !moved &&
          (activeTool === 'dimensionPerpendicularBaseline' ||
            activeTool === 'dimensionPerpendicularOrdinate')
        ) {
          perpendicularBaselineDimensionClick(event, screen, world, activeTool);
        } else if (!moved && isBaselineDimensionTool(activeTool)) {
          baselineDimensionClick(event, world, activeTool);
        } else if (!moved && isChainDimensionTool(activeTool)) {
          chainDimensionClick(event, screen, world, activeTool);
        } else if (
          !moved &&
          (activeTool === 'dimensionLinear' ||
            activeTool === 'dimensionAligned')
        ) {
          linearDimensionClick(event, world);
        } else if (!moved && activeTool === 'dimensionRadial') {
          radialDimensionClick(screen, world);
        } else if (!moved && activeTool === 'dimensionBalloon') {
          balloonDimensionClick(world);
        } else if (!moved && activeTool === 'dimensionCenterLine') {
          centerLineDimensionClick(event, screen, world);
        } else if (!moved && activeTool === 'dimensionArcLength') {
          arcLengthDimensionClick(screen, world);
        } else if (!moved && activeTool === 'dimensionAngular') {
          angularDimensionClick(screen, world);
        } else if (!moved && activeTool === 'dimensionAuto') {
          guidedDimensionClick(event, screen, world);
        }
        snapOverride = null;
        snapOverrideKey = null;
        lockedConstraint = undefined;
        tangentGestureStart = null;
        updateAssistant(event);
      }
      endPointerGesture();
    };
    // Interrupted drags (pointercancel/lostpointercapture) must not hang:
    // keep already-applied geometry, record history, drop pending transforms.
    const pointerCancel = (event: PointerEvent) => {
      if (activePointer !== event.pointerId) return;
      // Cancel keeps the already-applied geometry like the existing grip/point
      // drag; wall drags commit through the resolution path so no stale
      // source data remains.
      if (!isLocked(agentSession) && gripDrag) {
        const drag = gripDrag;
        if (isSmartWall(drag.entity)) {
          const current = drawing.entities.find(
            (candidate) => candidate.id === drag.entityId,
          );
          if (current) {
            commitWallDrag(drag.originalContent, [
              { entityId: drag.entityId, entity: current },
            ]);
          }
        } else if (serializeDocument(drawing) !== drag.originalContent) {
          recordChangeWithContent(drag.originalContent);
        }
      }
      if (!isLocked(agentSession) && pointsDrag) {
        const drag = pointsDrag;
        if (drag.groups.some((group) => isSmartWall(group.entity))) {
          const replacements = drag.groups.flatMap((group) => {
            const current = drawing.entities.find(
              (candidate) => candidate.id === group.entity.id,
            );
            return current
              ? [{ entityId: group.entity.id, entity: current }]
              : [];
          });
          commitWallDrag(drag.originalContent, replacements);
        } else if (serializeDocument(drawing) !== drag.originalContent) {
          recordChangeWithContent(drag.originalContent);
        }
      }
      if (!isLocked(agentSession) && balloonDrag) {
        const drag = balloonDrag;
        if (serializeDocument(drawing) !== drag.originalContent) {
          recordChangeWithContent(drag.originalContent);
        }
      }
      gripDrag = null;
      pointsDrag = null;
      balloonDrag = null;
      if (transformBasePoint) clearTransformState();
      resetPointerInteraction?.();
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = sceneElement.getBoundingClientRect();
      const deltaModeScale =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
      const factor = Math.exp(
        (mouseScrollInvert && !event.ctrlKey ? 1 : -1) *
          event.deltaY *
          deltaModeScale *
          0.001,
      );
      scene.zoomAt(
        { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
        factor,
      );
      syncViewportReadout();
      updateAssistant(
        new PointerEvent('pointermove', {
          clientX: event.clientX,
          clientY: event.clientY,
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
        }),
      );
    };
    const keyDown = (event: KeyboardEvent) => {
      globalThis.document.documentElement.classList.add('kb-focus');
      const dialogGates: [boolean, () => void][] = [
        [settingsOpen, () => (settingsOpen = false)],
        [drawingSettingsOpen, () => (drawingSettingsOpen = false)],
        // Esc only closes the recovery offer; the recovery data stays.
        [recoveryDialogOpen, () => (recoveryDialogOpen = false)],
        [keyboardOpen, () => (keyboardOpen = false)],
        [editOpen, () => (editOpen = false)],
        [
          hatchOpen,
          () => {
            hatchOpen = false;
            hatchEditId = null;
          },
        ],
        [textDialogOpen, closeTextDialog],
        [symbolDialogOpen, closeSymbolDialog],
        [operationOpen, () => (operationOpen = false)],
        [divideOpen, () => (divideOpen = false)],
        [flooringOpen, () => (flooringOpen = false)],
        [layerGroupsOpen, () => (layerGroupsOpen = false)],
        [selectionMaskOpen, closeSelectionMaskDialog],
        [agentConnectOpen, () => (agentConnectOpen = false)],
      ];
      for (const [isOpen, close] of dialogGates) {
        if (!isOpen) continue;
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
        return;
      }
      const textEntry =
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLTextAreaElement;
      const formControl =
        textEntry || event.target instanceof HTMLButtonElement;
      const hudInput =
        event.target instanceof Element &&
        !!event.target.closest('.hud-field input');
      if (event.key === ' ' && !textEntry) {
        if (activePointer !== null) {
          // Space during a drag still clears a snap override.
          event.preventDefault();
          snapOverride = null;
          snapOverrideKey = null;
          if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
          if (pointerStartedDrawingOperation && lastPointerEvent)
            updateFirstPointFromPointer(lastPointerEvent);
          return;
        }
        // Keep keyboard activation of focused buttons working.
        if (event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        spacePanActive = true;
        return;
      }
      // While agent session is locked, block editing shortcuts.
      // Allow: Escape, Graphite zoom commands, pan.
      if (isLocked(agentSession)) {
        const key = event.key.toLowerCase();
        const isZoom =
          ((event.ctrlKey || event.metaKey) &&
            (key === 'f' || key === ']' || key === '[')) ||
          key === 'escape';
        const isToolHotkey =
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          ['v', 'l', 'p', 'r', 'c', 'a', 't', 'm', 'o', 'd', 'x'].includes(key);
        const isEditingShortcut =
          (event.ctrlKey || event.metaKey) &&
          ['x', 'c', 'v', 'z', 'y'].includes(key);
        const isDelete =
          (key === 'delete' || key === 'backspace') &&
          !(activeTool === 'selectPolygon' && polygonPoints.length > 0);
        const isNudge = key.startsWith('arrow');
        if (isToolHotkey || isEditingShortcut || isDelete || isNudge) {
          event.preventDefault();
          return;
        }
        if (!isZoom) {
          // Block all other keys while locked except zoom/escape.
          if (!textEntry) event.preventDefault();
        }
      }
      const snapKeys: Record<string, SnapType | 'none'> = {
        c: 'center',
        e: 'endpoint',
        g: 'grid',
        i: 'intersection',
        m: 'midpoint',
        n: 'none',
        o: 'on',
        p: 'perpendicular',
        q: 'quadrant',
        t: 'tangent',
        v: 'vertex',
        z: 'origin',
        '%': 'percent',
      };
      if (activePointer !== null && !textEntry) {
        const override =
          snapKeys[event.key.toLowerCase()] ??
          (event.key === '%' ? 'percent' : undefined);
        if (override) {
          snapOverride = override;
          snapOverrideKey = event.key.toLowerCase();
          event.preventDefault();
          if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
          if (pointerStartedDrawingOperation && lastPointerEvent)
            updateFirstPointFromPointer(lastPointerEvent);
          return;
        }
      }
      // Smart Wall: Shift flips which side of the construction line the wall is on.
      if (
        !textEntry &&
        activeTool === 'smartWall' &&
        event.key === 'Shift' &&
        toolMachine.isActive
      ) {
        event.preventDefault();
        toggleWallFlip();
        return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey)) {
        // Ctrl+letter commands come from the list the shortcuts dialog shows.
        const command = commandForKey(event.key, event.shiftKey);
        const action = command ? commandActions[command] : undefined;
        if (action) {
          event.preventDefault();
          action();
          return;
        }
      }
      if (
        !textEntry &&
        activePointer === null &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        // Hotkeys come from the shared list that the shortcuts dialog shows.
        const tool = toolForKey(event.key, event.shiftKey);
        if (tool === 'dimensionAuto') {
          event.preventDefault();
          const index = DIMENSION_TOOLS.indexOf(activeTool as DimensionTool);
          chooseTool(DIMENSION_TOOLS[(index + 1) % DIMENSION_TOOLS.length]!);
          return;
        }
        if (tool) {
          event.preventDefault();
          chooseTool(tool);
          return;
        }
      }
      if (
        !textEntry &&
        (activeTool === 'select' || activeTool === 'move') &&
        (selectedEntityIds.length > 0 || selectedTextIds.length > 0) &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
      ) {
        event.preventDefault();
        // Arrow keys move by the drawing's nudge distance, Ctrl doubles it.
        const step = (event.ctrlKey || event.metaKey ? 2 : 1) * nudgeDistance;
        nudgeSelected(
          event.key === 'ArrowRight'
            ? step
            : event.key === 'ArrowLeft'
              ? -step
              : 0,
          event.key === 'ArrowUp'
            ? step
            : event.key === 'ArrowDown'
              ? -step
              : 0,
        );
        return;
      }
      if (!textEntry && (event.key === 'Delete' || event.key === 'Backspace')) {
        if (activeTool === 'measure' && measureStart !== null) {
          event.preventDefault();
          measureStart = null;
          refreshCanvasText();
        } else if (activeTool === 'eyeDropper' && eyeDropperSource !== null) {
          event.preventDefault();
          eyeDropperSource = null;
          scene.clearSelection();
          selectedEntityIds = [];
          selectedDimensionIds = [];
          selectedHatchIds = [];
          selectedTextIds = [];
          refreshCanvasText();
        } else if (activeTool === 'selectPolygon' && polygonPoints.length > 0) {
          event.preventDefault();
          polygonPoints = [];
          polygonDoubleClickBlockedUntil = 0;
          refreshCanvasText();
        } else if (
          (activeTool === 'line' || activeTool === 'polyline') &&
          toolMachine.isActive
        ) {
          event.preventDefault();
          deleteChain();
        } else if (
          selectedEntityIds.length ||
          selectedDimensionIds.length ||
          selectedHatchIds.length ||
          selectedTextIds.length
        ) {
          event.preventDefault();
          deleteSelected();
        }
        return;
      }
      const statusInput =
        event.target instanceof HTMLInputElement &&
        !!event.target.closest('.status-inputs');
      // Esc in a status-bar field drops the typed value and leaves the field;
      // the next Esc cancels the operation.
      if (statusInput && event.key === 'Escape') {
        event.preventDefault();
        const field = statusFields[hudFieldIndex];
        if (field !== undefined) {
          delete hudValues[field];
          rejectedHudFields = rejectedHudFields.filter(
            (name) => name !== field,
          );
        }
        (event.target as HTMLInputElement).blur();
        hudFieldIndex = 0;
        refreshAssistant();
        return;
      }
      // Not while typing in HUD/dialog inputs: Escape must not cancel the
      // running operation or clear the selection from a text field.
      if (!textEntry && event.key === 'Escape') {
        event.preventDefault();
        const headerMenuTrigger = fileMenuOpen
          ? '.file-menu-wrap > .menu-trigger'
          : editMenuOpen
            ? '.edit-menu-wrap > .menu-trigger'
            : arrangeMenuOpen
              ? '.arrange-menu-wrap > .menu-trigger'
              : helpMenuOpen
                ? '.help-menu-wrap > .menu-trigger'
                : layerMenuOpen
                  ? '.layer-menu-wrap > .menu-trigger'
                  : null;
        if (
          fileMenuOpen ||
          editMenuOpen ||
          arrangeMenuOpen ||
          helpMenuOpen ||
          layerMenuOpen ||
          layersOpen ||
          contextMenu
        ) {
          fileMenuOpen = false;
          editMenuOpen = false;
          arrangeMenuOpen = false;
          helpMenuOpen = false;
          layerMenuOpen = false;
          layersOpen = false;
          contextMenu = null;
          if (headerMenuTrigger) {
            globalThis.document
              .querySelector<HTMLButtonElement>(headerMenuTrigger)
              ?.focus();
          }
          return;
        }
        if (gripDrag) {
          // Restore pre-drag geometry without history when editing is allowed.
          const drag = gripDrag;
          if (!isLocked(agentSession)) {
            drawing.entities = drawing.entities.map((entity) =>
              entity.id === drag.entityId ? drag.entity : entity,
            );
            scene.setDocument(drawing);
          }
          gripDrag = null;
        }
        if (pointsDrag) {
          if (!isLocked(agentSession)) {
            drawing = parseDocument(pointsDrag.originalContent);
            scene.setDocument(drawing);
          }
          pointsDrag = null;
          selectedPoints = [];
        }
        if (balloonDrag) {
          if (!isLocked(agentSession)) {
            drawing = parseDocument(balloonDrag.originalContent);
            scene.setDocument(drawing);
          }
          balloonDrag = null;
        }
        resetPointerInteraction?.();
        contextMenu = null;
        snapOverride = null;
        // Esc cancels the running operation but keeps the tool; when idle it returns to select.
        const removingPolygonVertex =
          activeTool === 'selectPolygon' && polygonPoints.length > 0;
        const cancelling =
          removingPolygonVertex ||
          operationActive ||
          toolMachine.isActive ||
          transformBasePoint !== null ||
          dimensionPoints.length > 0 ||
          dimensionChainPoint !== null ||
          dimensionRadialTargetId !== null ||
          dimensionArcLengthTargetId !== null ||
          dimensionCenterLineTargetId !== null ||
          dimensionBalloonAnchor !== null ||
          dimensionAngularLines.length > 0 ||
          dimensionAutoTool !== null ||
          dimensionAutoFirstLineId !== null ||
          extendFirst !== null ||
          filletFirst !== null ||
          cornerTrimFirst !== null ||
          chamferFirst !== null ||
          angularChamferFirst !== null ||
          measureStart !== null ||
          eyeDropperSource !== null;
        assistant.reset();
        if (removingPolygonVertex) {
          polygonPoints = polygonPoints.slice(0, -1);
          polygonDoubleClickBlockedUntil = performance.now() + DOUBLE_CLICK_MS;
        } else if (
          cancelling &&
          (activeTool === 'line' || activeTool === 'polyline') &&
          (toolMachine.pointCount >= 2 || stepsBackOverTangentArc())
        ) {
          // Esc entfernt nur das letzte Segment der aktuellen Kette.
          removeLastChainSegment();
        } else if (cancelling) {
          if (wakeTimer) {
            clearTimeout(wakeTimer);
            wakeTimer = undefined;
          }
          endChain();
          transformBasePoint = null;
          scaleRefStart = null;
          stretchRefStart = null;
          resetBaselineChain();
          resetDimensionChain();
          dimensionRadialTargetId = null;
          dimensionArcLengthTargetId = null;
          dimensionCenterLineTargetId = null;
          dimensionCenterLineThread = false;
          dimensionBalloonAnchor = null;
          dimensionArcLengthStartAngle = null;
          dimensionArcLengthMidAngle = null;
          dimensionArcLengthEndAngle = null;
          dimensionAngularLines = [];
          dimensionAutoTool = null;
          dimensionAutoStage = 'select';
          dimensionAutoFirstLineId = null;
          dimensionAutoIntent = null;
          extendFirst = null;
          filletFirst = null;
          cornerTrimFirst = null;
          chamferFirst = null;
          angularChamferFirst = null;
          measureStart = null;
          if (activeTool === 'eyeDropper') {
            eyeDropperSource = null;
            scene.clearSelection();
            selectedEntityIds = [];
            selectedDimensionIds = [];
            selectedHatchIds = [];
            selectedTextIds = [];
          }
          constructionGuidesSuppressed = false;
          guideSuppressionPosition = null;
        } else {
          chooseTool('select');
        }
        overlay.drawAssistant(
          scene.camera,
          [],
          [],
          null,
          null,
          hitRadiusPx,
          assistantReleaseRadiusPx,
          null,
          undefined,
          null,
          displayedGrips(),
        );
        if (activeTool === 'selectPolygon')
          overlay.drawSelectionPolygon(
            scene.camera,
            polygonPoints,
            scene.camera.worldToScreen(cursorPosition),
          );
        return;
      }
      if (
        activeTool === 'dimensionRadial' &&
        event.key === 'Tab' &&
        !formControl
      ) {
        event.preventDefault();
        dimensionRadialMode =
          dimensionRadialMode === 'radius' ? 'diameter' : 'radius';
        if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
        return;
      }
      if (
        (operationActive ||
          isDrawingTool(activeTool) ||
          selectionEditable() ||
          pointSizingActive() ||
          activeTool === 'fillet' ||
          activeTool === 'chamfer' ||
          activeTool === 'chamferAngular') &&
        event.key === 'Tab' &&
        (!formControl || hudInput)
      ) {
        const fields = [
          ...globalThis.document.querySelectorAll<HTMLInputElement>(
            '.hud-field input',
          ),
        ];
        if (!fields.length) return;
        event.preventDefault();
        hudFieldIndex =
          (hudFieldIndex + (event.shiftKey ? fields.length - 1 : 1)) %
          fields.length;
        fields[hudFieldIndex]?.focus();
      } else if (
        (operationActive ||
          isDrawingTool(activeTool) ||
          selectionEditable() ||
          pointSizingActive() ||
          activeTool === 'fillet' ||
          activeTool === 'chamfer' ||
          activeTool === 'chamferAngular' ||
          (isDimensionTool(activeTool) && dimensionDistanceReady())) &&
        event.key === 'Enter' &&
        (!formControl || hudInput)
      ) {
        event.preventDefault();
        commitHud(event.ctrlKey || event.altKey);
        // Leave the field so the next digit starts fresh in the primary field.
        if (statusInput && rejectedHudFields.length === 0) {
          (event.target as HTMLInputElement).blur();
          hudFieldIndex = 0;
        }
      } else if (
        (operationActive ||
          isDrawingTool(activeTool) ||
          selectionEditable() ||
          pointSizingActive() ||
          activeTool === 'fillet' ||
          activeTool === 'chamfer' ||
          activeTool === 'chamferAngular' ||
          (isDimensionTool(activeTool) && dimensionDistanceReady())) &&
        /^[0-9.,+-]$/.test(event.key) &&
        !textEntry
      ) {
        event.preventDefault();
        const fields = [
          ...globalThis.document.querySelectorAll<HTMLInputElement>(
            '.hud-field input',
          ),
        ];
        const primary = fields[0];
        if (primary) {
          hudFieldIndex = 0;
          hudValues[statusFields[0]!] = event.key;
          // Focus first (it selects the old value), then replace it.
          primary.focus();
          primary.value = event.key;
        }
      }
    };

    const updateFirstPointFromPointer = (event: PointerEvent) => {
      if (!pointerStartedDrawingOperation) return;
      const bounds = sceneElement.getBoundingClientRect();
      const world = scene.camera.screenToWorld({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });
      const point = currentSnap?.point ?? world;
      toolMachine.replaceFirstPoint(point);
      pointerStartWorld = point;
      updateAssistant(event, false);
    };

    sceneElement.addEventListener('pointerdown', pointerDown);
    sceneElement.addEventListener('pointermove', pointerMove);
    sceneElement.addEventListener('pointerup', pointerUp);
    sceneElement.addEventListener('dblclick', doubleClick);
    sceneElement.addEventListener('pointercancel', pointerCancel);
    sceneElement.addEventListener('lostpointercapture', pointerCancel);
    sceneElement.addEventListener('contextmenu', showCanvasContextMenu);
    sceneElement.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', keyDown);
    const keyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') spacePanActive = false;
      if (snapOverrideKey && event.key.toLowerCase() === snapOverrideKey) {
        snapOverride = null;
        snapOverrideKey = null;
        if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
      }
    };
    const closeContextMenu = (event: PointerEvent) => {
      globalThis.document.documentElement.classList.remove('kb-focus');
      contextMenu = null;
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest('.file-menu-wrap')) fileMenuOpen = false;
      if (!target?.closest('.edit-menu-wrap')) editMenuOpen = false;
      if (!target?.closest('.arrange-menu-wrap')) arrangeMenuOpen = false;
      if (!target?.closest('.help-menu-wrap')) helpMenuOpen = false;
      if (!target?.closest('.layer-menu-wrap')) layerMenuOpen = false;
      // The panel's own toggles handle themselves; closing here would reopen it.
      if (
        !target?.closest(
          '#layer-sidebar, .layer-sidebar-handle, .layers-toggle, .layer-menu-wrap',
        )
      )
        layersOpen = false;
    };
    const warnUnsavedChanges = (event: BeforeUnloadEvent) => {
      if (isDirty) event.preventDefault();
    };
    // A window blur while Space is held must not leave the pan mode stuck.
    const resetSpacePan = () => {
      spacePanActive = false;
    };
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', resetSpacePan);
    window.addEventListener('pointerdown', closeContextMenu);
    window.addEventListener('beforeunload', warnUnsavedChanges);
    return () => {
      resetPointerInteraction = undefined;
      resizeObserver.disconnect();
      sceneElement.removeEventListener('pointerdown', pointerDown);
      sceneElement.removeEventListener('pointermove', pointerMove);
      sceneElement.removeEventListener('pointerup', pointerUp);
      sceneElement.removeEventListener('dblclick', doubleClick);
      sceneElement.removeEventListener('pointercancel', pointerCancel);
      sceneElement.removeEventListener('lostpointercapture', pointerCancel);
      sceneElement.removeEventListener('contextmenu', showCanvasContextMenu);
      sceneElement.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', resetSpacePan);
      window.removeEventListener('pointerdown', closeContextMenu);
      window.removeEventListener('beforeunload', warnUnsavedChanges);
      if (wakeTimer) clearTimeout(wakeTimer);
      if (statusTimer) clearTimeout(statusTimer);
    };
  });

  function toggleHeaderMenu(
    menu: 'file' | 'edit' | 'arrange' | 'help' | 'layer',
  ): void {
    const isOpen =
      menu === 'file'
        ? fileMenuOpen
        : menu === 'edit'
          ? editMenuOpen
          : menu === 'arrange'
            ? arrangeMenuOpen
            : menu === 'help'
              ? helpMenuOpen
              : layerMenuOpen;
    fileMenuOpen = menu === 'file' && !isOpen;
    editMenuOpen = menu === 'edit' && !isOpen;
    arrangeMenuOpen = menu === 'arrange' && !isOpen;
    helpMenuOpen = menu === 'help' && !isOpen;
    layerMenuOpen = menu === 'layer' && !isOpen;
  }

  const headerActions = {
    toggleFileMenu: () => toggleHeaderMenu('file'),
    toggleEditMenu: () => toggleHeaderMenu('edit'),
    toggleArrangeMenu: () => toggleHeaderMenu('arrange'),
    zoom: (command: 'all' | 'in' | 'out' | 'previous') => {
      arrangeMenuOpen = false;
      if (command === 'all') fitDrawing();
      else if (command === 'in') zoomBy(2);
      else if (command === 'out') zoomBy(0.5);
      else zoomPrevious();
    },
    cut: () => {
      editMenuOpen = false;
      cutSelectionToClipboard();
    },
    copy: () => {
      editMenuOpen = false;
      copySelectionToClipboard();
    },
    paste: () => {
      editMenuOpen = false;
      void pasteClipboard();
    },
    operation: (kind: 'linear' | 'polar' | 'offset') => {
      editMenuOpen = false;
      openOperationDialog(kind);
    },
    openApplicationSettings: () => {
      drawingSettingsOpen = false;
      settingsOpen = true;
      fileMenuOpen = false;
    },
    openDrawingSettings: () => {
      settingsOpen = false;
      drawingSettingsOpen = true;
      fileMenuOpen = false;
    },
    toggleHelp: () => toggleHeaderMenu('help'),
    openRecovery: () => {
      recoveryDialogOpen = true;
    },
    toggleGrid: () => {
      gridEnabled = !gridEnabled;
    },
    toggleLayerMenu: () => toggleHeaderMenu('layer'),
    selectLayer: (id: string) => {
      setActiveLayer(id);
      layerMenuOpen = false;
    },
    toggleOrigin: () => {
      showOrigin = !showOrigin;
    },
    toggleShowPoints: () => {
      showPoints = !showPoints;
      if (!showPoints) selectedPoints = [];
      refreshAssistant();
    },
    toggleSnap: () => {
      snapEnabled = !snapEnabled;
      if (!snapEnabled) {
        assistant.reset();
        overlay.resetAssistant();
        refreshAssistant();
      }
    },
    newDrawing: () => newDrawing(),
    openDrawing: () => {
      void openDrawing();
    },
    openRecent: (id: string) => {
      void openRecentDrawing(id);
    },
    saveDrawing: (saveAs: boolean) => {
      void saveDrawing(saveAs);
    },
    importDxf: () => {
      void importDrawingDxf();
    },
    exportDxf: () => {
      void exportDrawingDxf();
    },
    openKeyboardShortcuts: () => openKeyboardShortcuts(),
    undo: () => undo(),
    redo: () => redo(),
    openAgentConnect: () => {
      agentConnectOpen = true;
      fileMenuOpen = false;
    },
    toggleLayers: () => {
      layersOpen = !layersOpen;
    },
  };
  const layerActions = {
    add: () => addLayer(),
    openGroups: () => openLayerGroups(),
    beginRename: (event: MouseEvent, layer: LayerData) =>
      beginLayerRename(event, layer),
    finishRename: (layer: LayerData, commit: boolean) =>
      finishLayerRename(layer, commit),
    draftChange: (value: string) => {
      layerNameDraft = value;
    },
    setActive: (id: string) => setActiveLayer(id),
    toggleOpen: () => {
      layersOpen = !layersOpen;
    },
    resizeSidebar: (width: number) => {
      layerSidebarWidth = width;
    },
    move: (id: string, offset: number) => moveLayer(id, offset),
    update: (id: string, changes: Partial<LayerData>) =>
      updateLayer(id, changes),
    delete: (id: string) => deleteLayer(id),
    moveSelection: (layerId: string) => moveSelectionToLayer(layerId),
  };
  const layerGroupsActions = {
    select: (id: string) => selectLayerGroup(id),
    create: () => createLayerGroupAction(),
    remove: () => deleteLayerGroupAction(),
    rename: () => renameLayerGroupAction(),
    setGroup: () => setLayerGroupAction(),
    toggleVisibility: (layerId: string) => toggleGroupLayerVisibility(layerId),
    setWorkLayer: (layerId: string) => setGroupWorkLayer(layerId),
    draftChange: (value: string) => {
      groupNameDraft = value;
    },
  };
  const statusActions = {
    fieldInput: (field: string, value: string) => {
      hudValues[field] = value;
      rejectedHudFields = rejectedHudFields.filter((name) => name !== field);
      refreshAssistant();
    },
    fieldFocus: (index: number) => {
      hudFieldIndex = index;
    },
    zoomScaleInput: (value: string) => {
      zoomScaleDraft = value;
    },
    zoomScaleFocus: (focused: boolean) => {
      zoomScaleEditing = focused;
    },
    zoomScaleCommit: commitZoomScale,
    zoomScaleCancel: cancelZoomScaleInput,
  };
  let statusInputItems = $derived(
    statusFields.map((field) => ({
      field,
      value: statusFieldValue(field),
      // Only after a failed Enter, so half-typed input like "-" or "8*" stays neutral.
      invalid:
        hudValues[field] !== undefined && rejectedHudFields.includes(field),
    })),
  );

  function measureSelectedArea() {
    const selected = new Set(selectedEntityIds);
    const entities = drawing.entities.filter((entity) =>
      selected.has(entity.id),
    );
    const result = selectedAreaPerimeter(entities);
    if (!result) {
      setStatusMessage(tr('statusMessage.areaUnsupported'));
      return;
    }
    const unit = tr(`units.${drawing.units}`);
    setStatusMessage(
      `${tr('statusMessage.measuredArea')} ${result.area.toFixed(drawing.precision)} ${unit}² · ${tr('statusMessage.measuredPerimeter')} ${result.perimeter.toFixed(drawing.precision)} ${unit}`,
    );
  }

  const contextMenuActions = {
    chooseTool: (tool: ActiveTool) => {
      chooseTool(tool);
      contextMenu = null;
    },
    construction: () => {
      createConstructionAtCursor();
      contextMenu = null;
    },
    deleteConstructions: () => {
      deleteConstructions();
      contextMenu = null;
    },
    selectionMask: () => openSelectionMaskDialog(),
    group: () => {
      groupSelected();
      contextMenu = null;
    },
    ungroup: () => {
      ungroupSelected();
      contextMenu = null;
    },
    lock: () => {
      setSelectionLocked(true);
      contextMenu = null;
    },
    unlock: () => {
      setSelectionLocked(false);
      contextMenu = null;
    },
    delete: () => {
      deleteSelected();
      contextMenu = null;
    },
    editText: () => {
      const id = selectedTextIds.length === 1 ? selectedTextIds[0] : undefined;
      contextMenu = null;
      if (id) openTextEditor(id);
    },
    toFront: () => {
      bringSelectionToFront();
      contextMenu = null;
    },
    toBack: () => {
      sendSelectionToBack();
      contextMenu = null;
    },
    forward: () => {
      bringSelectionForward();
      contextMenu = null;
    },
    backward: () => {
      sendSelectionBackward();
      contextMenu = null;
    },
    fill: () => {
      fillCommand();
      contextMenu = null;
    },
    hatch: () => {
      openHatchDialog();
      contextMenu = null;
    },
    dimensionOption: (option: DimensionOption) => {
      const menu = contextMenu;
      contextMenu = null;
      const entity = menu?.dimensionEntityId
        ? drawing.entities.find(
            (candidate) => candidate.id === menu.dimensionEntityId,
          )
        : undefined;
      if (!entity) return;
      const plan = planForDimensionOption(
        entity,
        option,
        menu?.dimensionPoint ?? null,
      );
      if (!plan) return;
      if (plan.stage === 'secondLine') {
        dimensionAutoIntent = plan.intent;
        dimensionAutoFirstLineId = plan.lineId;
        dimensionAutoStage = 'secondLine';
        return;
      }
      if (plan.tool === 'dimensionRadial') {
        dimensionRadialTargetId = plan.targetEntityId;
        dimensionRadialMode = plan.mode;
      } else {
        dimensionPoints = [...plan.points];
        dimensionAnchors = [...plan.anchors];
      }
      dimensionAutoTool = plan.tool;
      dimensionAutoStage = 'place';
    },
    measureArea: () => {
      measureSelectedArea();
      contextMenu = null;
    },
    divide: () => openDivideDialog(),
    flooringGrid: () => openFlooringDialog(),
  };
  let contextHasConstructions = $derived(
    drawing.entities.some((entity) => entity.layerId === CONSTRUCTION_LAYER_ID),
  );
  let contextDimensionEntity = $derived.by(() => {
    const dimensionEntityId =
      contextMenu?.target === 'dimension'
        ? contextMenu.dimensionEntityId
        : undefined;
    return dimensionEntityId
      ? (drawing.entities.find((entity) => entity.id === dimensionEntityId) ??
          null)
      : null;
  });
  let contextCanFlooring = $derived(
    !isLocked(agentSession) && selectedFlooringRectangle() !== null,
  );
  let contextCanUngroup = $derived(
    selectedEntityIds.some(
      (id) =>
        drawing.entities.find((entity) => entity.id === id)?.groupId !==
        undefined,
    ),
  );
  let contextCanLock = $derived(
    selectedEntityIds.some((id) => {
      const entity = entityMap.get(id);
      return !!entity && !isSmartWall(entity) && !entity.locked;
    }) ||
      selectedDimensionIds.some((id) => {
        const dimension = drawing.dimensions.find(
          (candidate) => candidate.id === id,
        );
        return !!dimension && !dimension.locked;
      }) ||
      selectedHatchIds.some((id) => {
        const hatch = (drawing.hatches ?? []).find(
          (candidate) => candidate.id === id,
        );
        return !!hatch && !hatch.locked;
      }) ||
      selectedTextIds.some((id) => {
        const text = (drawing.texts ?? []).find(
          (candidate) => candidate.id === id,
        );
        return !!text && !text.locked;
      }),
  );
  let contextCanUnlock = $derived(
    selectedEntityIds.some((id) => {
      const entity = entityMap.get(id);
      return !!entity && !isSmartWall(entity) && !!entity.locked;
    }) ||
      selectionHasLockedDimension() ||
      selectionHasLockedHatch() ||
      selectionHasLockedText(),
  );
  let contextHasBoundaries = $derived(selectedBoundaryIds().length > 0);
  let maskColorOptions = $derived([
    ...new Set([
      ...drawing.entities.map((entity) => effectiveEntityColor(entity)),
      ...(drawing.hatches ?? []).map((hatch) => effectiveEntityColor(hatch)),
    ]),
  ]);
</script>

<svelte:head>
  <title>{tr('app.name')}</title>
  <meta name="description" content={tr('app.description')} />
</svelte:head>

<main
  class={`workspace ${layersOpen ? 'layers-open' : ''}`}
  data-font-size={fontSize}
  style={layerSidebarWidth === undefined
    ? undefined
    : `--sl-layer-sidebar-width: ${layerSidebarWidth}px`}
>
  <Header
    language={locale}
    {fileMenuOpen}
    {editMenuOpen}
    {arrangeMenuOpen}
    {helpMenuOpen}
    {gridEnabled}
    gridTooFine={gridStepPx < 5}
    {gridSpacing}
    units={drawing.units}
    {showOrigin}
    {snapEnabled}
    {showPoints}
    {layerMenuOpen}
    {canZoomPrevious}
    layers={drawing.layers}
    activeLayerId={drawing.activeLayerId}
    {layersOpen}
    {currentName}
    {hasFileCopy}
    {recentFiles}
    {isDirty}
    {canUndo}
    {canRedo}
    canCut={!isLocked(agentSession) && canCutClipboardSelection()}
    canCopy={!isLocked(agentSession) &&
      (selectedEntityIds.length > 0 ||
        selectedDimensionIds.length > 0 ||
        selectedHatchIds.length > 0 ||
        selectedTextIds.length > 0)}
    canDuplicate={!isLocked(agentSession) && canCopySelection()}
    canPaste={!isLocked(agentSession)}
    recoveryPending={pendingRecovery !== null || recoveryCorrupt}
    actions={headerActions}
  />

  <ToolRail
    {activeTool}
    canTransformSelection={canTransformSelection()}
    canCopySelection={canCopySelection()}
    canMoveSelection={canMoveSelection(false)}
    canCopyMoveSelection={canMoveSelection(true)}
    language={locale}
    {arcMode}
    {circleMode}
    {ellipseMode}
    onSelect={chooseTool}
    onSelectAll={selectAllEntities}
    onOperation={openOperationDialog}
    onArcModeChange={setArcMode}
    onCircleModeChange={setCircleMode}
    onEllipseModeChange={setEllipseMode}
    disabled={isLocked(agentSession)}
  />

  <section
    class={`drawing-area ${gridVisible ? 'grid-visible' : ''} ${gridSubdivisionsVisible ? 'grid-subdivided' : ''}`}
    style={`--grid-step:${gridStepPx}px;--grid-subdivision-step:${gridSubdivisionStepPx}px;--grid-x:${gridOriginX}px;--grid-y:${gridOriginY}px${gridColor ? `;--grid-color:${gridColor}` : ''}`}
  >
    <div class="canvas-stack">
      <canvas
        bind:this={sceneElement}
        class={sceneClass}
        aria-label={tr('canvas.drawingCanvas')}
      ></canvas>
      <canvas bind:this={overlayElement} class="overlay" aria-hidden="true"
      ></canvas>
    </div>
    {#if contextMenu}
      <ContextMenu
        menu={contextMenu}
        dimensionEntity={contextDimensionEntity}
        language={locale}
        {activeTool}
        selectedEntityCount={selectedEntityIds.length}
        selectedDimensionCount={selectedDimensionIds.length}
        selectedHatchCount={selectedHatchIds.length}
        selectedTextCount={selectedTextIds.length}
        canTransform={canTransformSelection()}
        canFlooring={contextCanFlooring}
        canLock={contextCanLock}
        canUnlock={contextCanUnlock}
        hasConstructions={contextHasConstructions}
        canUngroup={contextCanUngroup}
        hasClosedBoundaries={contextHasBoundaries}
        actions={contextMenuActions}
      />
    {/if}
    {#if activeTool === 'select' && selectedDimensionHasText()}
      <DimensionTextHud
        language={locale}
        bind:dimensionTextDraft
        bind:dimTolUpperDraft
        bind:dimTolLowerDraft
        bind:dimWidthDraft
        showTolerances={singleSelectedDimension()?.type !== 'dimension_balloon'}
        showWidth={singleSelectedDimension()?.type === 'dimension_balloon'}
        onapply={applyDimensionText}
      />
    {/if}
    {#if activeTool === 'dimensionRadial' || activeTool === 'trim' || activeTool === 'smartWall' || activeTool === 'constructionLine'}
      <ToolModesHud
        language={locale}
        {activeTool}
        bind:dimensionRadialMode
        bind:dimensionRadialInside
        bind:trimRelimit
        bind:constructionInfinite
        {wallFlip}
        onToggleWallFlip={toggleWallFlip}
      />
    {/if}
  </section>

  <LayerSidebar
    open={layersOpen}
    layers={drawing.layers}
    objectCounts={layerObjectCounts}
    activeLayerId={drawing.activeLayerId}
    {editingLayerId}
    {layerNameDraft}
    selectedEntityCount={selectedEntityIds.length}
    selectedDimensionCount={selectedDimensionIds.length}
    selectedHatchCount={selectedHatchIds.length}
    selectedTextCount={selectedTextIds.length}
    selectionLayerLabel={selectionLayerLabel()}
    language={locale}
    actions={layerActions}
  />
  <StatusBar
    {cursorPosition}
    {cursorDelta}
    {snapType}
    precision={drawing.precision}
    units={drawing.units}
    {statusMessage}
    helpItems={spacePanActive
      ? globalHelpItems()
      : heldShift &&
          (heldCtrl || heldMeta) &&
          !heldAlt &&
          hoverContext !== 'grip'
        ? strokeZoomHelpItems()
        : activeTool === 'select'
          ? hintItems
          : helpStep()
            ? stepHint(helpStep()!, {
                hasLastEntity: lastCreatedEntity !== null,
              })
            : []}
    held={{ shift: heldShift, ctrl: heldCtrl || heldMeta, alt: heldAlt }}
    items={statusInputItems}
    {activeTool}
    {snapEnabled}
    {agentConnected}
    agentActive={isLocked(agentSession)}
    language={locale}
    {zoomScaleDraft}
    actions={statusActions}
  />
  <TextDialog
    open={textDialogOpen}
    onclose={closeTextDialog}
    language={locale}
    units={drawing.units}
    defaultHeight={lastTextHeightMm / MM_PER_UNIT[drawing.units]}
    initial={textDialogInitial}
    onapply={applyTextDialog}
  />
  <SymbolDialog
    open={symbolDialogOpen}
    onclose={closeSymbolDialog}
    language={locale}
    units={drawing.units}
    onapply={applySymbolDialog}
  />
  <HatchDialog
    open={hatchOpen}
    onclose={() => {
      hatchOpen = false;
      hatchEditId = null;
    }}
    language={locale}
    onapply={applyHatchDialog}
    initial={hatchEditInitial}
  />
  <ShortcutsDialog
    open={keyboardOpen}
    onclose={() => (keyboardOpen = false)}
    language={locale}
  />
  <AgentConnectDialog
    open={agentConnectOpen}
    onclose={() => (agentConnectOpen = false)}
    language={locale}
    connected={agentConnected}
    error={agentConnectionError}
    ondisconnect={() => agentBridge.disconnect()}
    onconnect={(url, token) => {
      agentConnectionError = undefined;
      return agentBridge.connect(url, token).catch((error: unknown) => {
        // Immediate rejections (invalid or non-localhost URL) happen before
        // any socket opens, so the bridge never reports them through its
        // connection-change callback. Surface them through the dialog's
        // existing error path unless the bridge already reported a reason.
        if (agentConnectionError === undefined)
          agentConnectionError = 'connection';
        throw error;
      });
    }}
  />
  <EditObjectsDialog
    open={editOpen}
    onclose={() => (editOpen = false)}
    language={locale}
    layers={drawing.layers}
    lockable={editLockable}
    arrowheads={editArrowheads}
    geometry={editGeometry}
    error={editError ? tr(editError) : undefined}
    onapply={applyEditObjects}
    bind:values={editValues}
  />
  <OperationDialog
    open={operationOpen}
    onclose={() => (operationOpen = false)}
    language={locale}
    {operationKind}
    titleKey={operationTitleKey(operationKind)}
    {operationError}
    {operationLimitExceeded}
    entities={drawing.entities}
    {entityLabel}
    onapply={applyOperation}
    bind:values={operationValues}
  />
  <DivideDialog
    open={divideOpen}
    onclose={() => (divideOpen = false)}
    language={locale}
    bind:count={divideCount}
    error={divideError}
    onapply={applyDivideCommand}
  />
  <FlooringDialog
    open={flooringOpen}
    onclose={() => (flooringOpen = false)}
    language={locale}
    units={drawing.units}
    onapply={applyFlooringGrid}
  />
  <LayerGroupsDialog
    open={layerGroupsOpen}
    onclose={() => (layerGroupsOpen = false)}
    language={locale}
    groups={drawing.layerGroups ?? []}
    layers={drawing.layers}
    activeLayerId={drawing.activeLayerId}
    {selectedGroupId}
    nameDraft={groupNameDraft}
    groupActions={layerGroupsActions}
  />
  <SelectionMaskDialog
    open={selectionMaskOpen}
    onclose={closeSelectionMaskDialog}
    language={locale}
    layers={drawing.layers}
    colors={maskColorOptions}
    bind:maskTypes
    bind:maskLayers
    bind:maskColors
    onapply={applySelectionMask}
    onclear={clearSelectionMask}
  />
  <SettingsDialog
    open={settingsOpen}
    themes={BUILT_IN_THEMES}
    {activeThemeId}
    language={locale}
    {fontSize}
    {defaultLayerStyle}
    {mouseScrollInvert}
    {autoSaveEnabled}
    {autoSaveIntervalMinutes}
    onDefaultLayerStyleChange={(value) => (defaultLayerStyle = value)}
    onClose={() => (settingsOpen = false)}
    onThemeChange={setTheme}
    onLanguageChange={setLanguage}
    onFontSizeChange={(value) => (fontSize = value)}
    onMouseScrollInvertChange={(value) => (mouseScrollInvert = value)}
    onAutoSaveEnabledChange={(value) => (autoSaveEnabled = value)}
    onAutoSaveIntervalChange={(value) =>
      (autoSaveIntervalMinutes = clampAutoSaveInterval(value))}
  />
  <DrawingSettingsDialog
    open={drawingSettingsOpen}
    language={locale}
    units={drawing.units}
    precision={drawing.precision}
    settings={drawingSettings}
    themeGridColor={activeTheme.tokens.gridMinor}
    {snapTypes}
    onClose={() => (drawingSettingsOpen = false)}
    onUnitsChange={updateDocumentUnits}
    onPrecisionChange={updateDocumentPrecision}
    onSettingsChange={updateDrawingSettings}
  />
  <RecoveryDialog
    open={recoveryDialogOpen}
    language={locale}
    recovery={pendingRecovery}
    corrupt={recoveryCorrupt}
    onRestore={restoreRecovery}
    onDiscard={discardRecovery}
    onClose={() => (recoveryDialogOpen = false)}
  />
</main>
