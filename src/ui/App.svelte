<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    createDefaultLayer,
    createEmptyDocument,
    normalizeDrawingSettings,
    dimensionLayerId,
    removeLayer,
    reassignToLayer,
    reorderLayer,
  } from '../core/layers/LayerManager';
  import { bringToFront, sendToBack } from '../core/entities/zorder';
  import {
    boundaryLoop,
    getHatchPattern,
    HATCH_PATTERNS,
  } from '../core/entities/hatch';
  import { selectedLayerId } from '../core/entities/selection';
  import { mergeImportedDocument } from '../core/storage/importMerge';
  import type { HatchEntityData } from '../core/storage/DocumentSchema';
  import type {
    SnapCadDocument,
    DrawingSettings,
    LineStyle,
    LayerData,
    LayerStyleData,
    UnitSystem,
  } from '../core/storage/DocumentSchema';
  import { SceneCanvas } from '../canvas/SceneCanvas';
  import { OverlayCanvas } from '../canvas/OverlayCanvas';
  import { SnapEngine } from '../core/assistant/SnapEngine';
  import type { SnapFilter, SnapType } from '../core/assistant/SnapTypes';
  import {
    applyGrip,
    cloneEntities,
    entityBounds,
    entityGrips,
    entityPoints,
    entityReferencePoint,
    mirrorEntity,
    moveEntityPoints,
    rectangleCorners,
    rotateEntity,
    scaleEntity,
    translateEntity,
  } from '../core/entities/geometry';
  import {
    copyEntitiesAlongPath,
    linearDuplicateEntities,
    offsetEntity,
    polarDuplicateEntities,
  } from '../core/entities/duplicate';
  import {
    alignedOffsetDistance,
    dimensionHitAt,
    dimensionTextHitAt,
    dimensionsInArea,
    selectableDimensionIds,
    linearOrientationForPlacement,
    lineIntersection,
    resolveDimension,
    buildActiveDimension,
    makeDimensionAnchor,
  } from '../core/entities/DimensionGeometry';
  import {
    planForDimensionOption,
    planForSecondLine,
  } from '../core/entities/dimensionAuto';
  import {
    DrawingToolMachine,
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
    hintFor,
    stepHint,
    type HelpStep,
    type HoverContext,
  } from '../core/help/gestures';
  import { toolForKey } from '../core/help/shortcuts';
  import { cornerTrimAtPoint, trimEntityAtPoint } from '../core/tools/trim';
  import type { FileStorageProvider } from '../core/storage/FileStorageProvider';
  import { convertDocumentUnits } from '../core/storage/unitConversion';
  import {
    parseDocument,
    serializeDocument,
  } from '../core/storage/serialization';
  import { exportDxf, importDxf } from '../core/storage/dxf';
  import { exportSvg } from '../core/storage/svg';
  import {
    getLocale,
    setLocale,
    t,
    type Locale,
    type TranslationKey,
  } from '../core/i18n';
  import { evaluateExpression } from '../core/math/expression';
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
    loadUserPreferences,
    saveUserPreferences,
  } from '../adapters/UserPreferences';
  import SettingsDialog from './SettingsDialog.svelte';
  import DrawingSettingsDialog from './DrawingSettingsDialog.svelte';
  import ToolIcon from './ToolIcon.svelte';
  import {
    DIMENSION_TOOLS,
    type ActiveTool,
    type DimensionOption,
    type DimensionTool,
  } from './AppTypes';
  import Header from './Header.svelte';
  import LayerSidebar from './LayerSidebar.svelte';
  import StatusBar from './StatusBar.svelte';
  import ToolRail from './ToolRail.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import IntroCard from './IntroCard.svelte';
  import HelpLine from './HelpLine.svelte';
  import HatchDialog from './HatchDialog.svelte';
  import ShortcutsDialog from './ShortcutsDialog.svelte';
  import EditObjectsDialog from './EditObjectsDialog.svelte';
  import OperationDialog from './OperationDialog.svelte';
  import SelectionMaskDialog from './SelectionMaskDialog.svelte';
  import DimensionTextHud from './DimensionTextHud.svelte';
  import ToolModesHud from './ToolModesHud.svelte';
  import './App.css';

  let { storage }: { storage: FileStorageProvider } = $props();
  const initialPreferences = loadUserPreferences();
  const initialDrawingSettings = normalizeDrawingSettings(initialPreferences);
  if (initialPreferences.language) setLocale(initialPreferences.language);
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
  let cursorPosition = $state({ x: 0, y: 0 });
  const transformTools: ActiveTool[] = [
    'move',
    'copy',
    'rotate',
    'mirror',
    'scale',
  ];
  const isTransformTool = (tool: ActiveTool): boolean =>
    transformTools.includes(tool);
  const dimensionTools = DIMENSION_TOOLS;
  const isDimensionTool = (tool: ActiveTool): tool is DimensionTool =>
    dimensionTools.includes(tool as DimensionTool);
  const drawingTools: DrawingTool[] = [
    'line',
    'polyline',
    'rectangle',
    'circle',
    'arc',
  ];
  const isDrawingTool = (tool: ActiveTool): tool is DrawingTool =>
    drawingTools.includes(tool as DrawingTool);
  let activeTool = $state<ActiveTool>('select');
  let operationActive = $state(false);
  let hoverContext = $state<HoverContext>('empty');
  let heldShift = $state(false);
  let heldCtrl = $state(false);
  let heldAlt = $state(false);
  let heldCopy = $derived(heldCtrl || heldAlt);
  let transformBasePoint = $state<
    import('../core/storage/DocumentSchema').Point2D | null
  >(null);
  let gripDrag = $state<{
    entityId: string;
    index: number;
    point: import('../core/math/Vector2').Vector2;
    entity: import('../core/storage/DocumentSchema').GeometryEntityData;
    originalContent: string;
  } | null>(null);
  let arcCounterClockwise = $state(true);
  let lastCreatedEntity = $state<
    import('../core/storage/DocumentSchema').GeometryEntityData | null
  >(null);
  let chainEntityIds: string[] = [];
  let selectedPoints = $state<{ entityId: string; index: number }[]>([]);
  let selectedDimensionIds = $state<string[]>([]);
  let dimensionTextDraft = $state('#');
  let dimTolUpperDraft = $state('');
  let dimTolLowerDraft = $state('');
  let trimRelimit = $state(false);
  let pointsDrag = $state<{
    groups: {
      entity: import('../core/storage/DocumentSchema').GeometryEntityData;
      indices: number[];
    }[];
    start: import('../core/math/Vector2').Vector2;
    originalContent: string;
  } | null>(null);
  let clipboardEntities: import('../core/storage/DocumentSchema').GeometryEntityData[] =
    [];
  let dimensionPoints = $state<import('../core/math/Vector2').Vector2[]>([]);
  let dimensionAnchors = $state<
    import('../core/storage/DocumentSchema').DimensionAnchorRef[]
  >([]);
  let dimensionRadialTargetId = $state<string | null>(null);
  let dimensionRadialMode = $state<'radius' | 'diameter'>('radius');
  let dimensionAngularLines = $state<string[]>([]);
  let dimensionAutoStage = $state<'select' | 'secondLine' | 'place'>('select');
  let dimensionAutoFirstLineId = $state<string | null>(null);
  let dimensionAutoTool = $state<DimensionTool | null>(null);
  let dimensionAutoIntent = $state<'distance' | 'angle' | null>(null);
  let hudValues = $state<Record<string, string>>({});
  let hudFieldIndex = $state(0);
  let snapEnabled = $state(initialPreferences.snapEnabled ?? true);
  let showOrigin = $state(initialPreferences.showOrigin ?? true);
  // First-start card; Help > Getting started shows it again.
  let introSeen = $state(initialPreferences.introSeen ?? false);
  let snapFilter = $state<SnapFilter>({
    ...initialDrawingSettings.snapFilter,
  });
  let snapOverride = $state<SnapType | 'none' | null>(null);
  let gridEnabled = $state(initialPreferences.gridEnabled ?? true);
  let gridSpacing = $state(initialDrawingSettings.gridSpacing);
  let nudgeDistance = $state(initialDrawingSettings.nudgeDistance ?? 1);
  let percentPoint = $state(initialDrawingSettings.percentPoint);
  let gridStepPx = $state(20);
  // Grid is drawn and snapped to only while enabled and spaced at least 5 px apart.
  let gridVisible = $derived(gridEnabled && gridStepPx >= 5);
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
  let helpMenuOpen = $state(false);
  let keyboardOpen = $state(false);
  let editOpen = $state(false);
  let editLayerId = $state('');
  let editColor = $state('#e2e8f0');
  let editLineWidth = $state(1);
  let editLineStyle = $state<LineStyle>('solid');
  let operationOpen = $state(false);
  let hatchOpen = $state(false);
  let hatchPatternId = $state('lines-45');
  let hatchSpacing = $state(2);
  let hatchAngleDeg = $state(45);
  type OperationKind = 'linear' | 'polar' | 'offset' | 'path';
  let operationKind = $state<OperationKind>('linear');
  let operationError = $state(false);
  let opCountX = $state(2);
  let opCountY = $state(1);
  let opStepX = $state(10);
  let opStepY = $state(10);
  let opCount = $state(4);
  let opCenterX = $state(0);
  let opCenterY = $state(0);
  let opTotalAngle = $state(360);
  let opRotateObjects = $state(true);
  let opDistance = $state(10);
  let opPathId = $state('');
  let opPathCount = $state(2);
  let opPathStep = $state(10);
  let opRotateToPath = $state(false);
  let contextMenu = $state<{
    x: number;
    y: number;
    target: 'canvas' | 'entity' | 'dimension' | 'dimensionSelected';
    dimensionEntityId?: string;
    dimensionPoint?: { x: number; y: number };
  } | null>(null);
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
  let undoStack: string[] = [];
  let redoStack: string[] = [];
  let savedContent = '';
  const CONTEXT_MENU_HEIGHT_ENTITY = 560;
  const CONTEXT_MENU_HEIGHT_SELECTION = 900;
  const CONTEXT_MENU_HEIGHT_CANVAS = 450;
  const DOUBLE_CLICK_MS = 350;
  const DOUBLE_CLICK_DISTANCE_PX = 6;
  const GRIP_HIT_RADIUS_PX = 8;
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
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  let constructionGuidesSuppressed = false;
  let guideSuppressionPosition: { x: number; y: number } | null = null;
  let baseAnglesInput = $state(initialDrawingSettings.baseAngles);
  let additionalAnglesInput = $state(initialDrawingSettings.additionalAngles);
  let drawingSettings = $derived<DrawingSettings>({
    gridSpacing,
    nudgeDistance,
    percentPoint,
    snapFilter,
    baseAngles: baseAnglesInput,
    additionalAngles: additionalAnglesInput,
    defaultLayerStyle: drawingDefaultLayerStyle,
  });
  let selectionMaskOpen = $state(false);
  let maskTypes = $state<Record<string, boolean>>({
    line: true,
    polyline: true,
    rectangle: true,
    circle: true,
    arc: true,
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
    canUndo = undoStack.length > 0;
    canRedo = redoStack.length > 0;
  }
  function recordChangeWithContent(content: string) {
    undoStack.push(content);
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
    isDirty = true;
    syncHistoryButtons();
  }
  function recordChange() {
    recordChangeWithContent(serializeDocument(drawing));
  }
  function combinedBounds(
    entities: import('../core/storage/DocumentSchema').GeometryEntityData[],
  ) {
    return entities.map(entityBounds).reduce(
      (acc, b) => ({
        minX: Math.min(acc.minX, b.minX),
        minY: Math.min(acc.minY, b.minY),
        maxX: Math.max(acc.maxX, b.maxX),
        maxY: Math.max(acc.maxY, b.maxY),
      }),
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
  }
  function resetTransientInteractionState() {
    transformBasePoint = null;
    gripDrag = null;
    lastCreatedEntity = null;
    chainEntityIds = [];
    selectedEntityIds = [];
    selectedPoints = [];
    pointsDrag = null;
    selectedDimensionIds = [];
    operationActive = false;
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionRadialTargetId = null;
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
    scene.setSelectionFilter(null);
    cachedSnapSource = null;
    toolMachine.cancel();
    syncToolPointCount();
    if (isTransformTool(activeTool)) activeTool = 'select';
  }
  function applyDrawingSettings(settings: DrawingSettings) {
    gridSpacing = settings.gridSpacing;
    nudgeDistance = settings.nudgeDistance ?? 1;
    percentPoint = settings.percentPoint;
    snapFilter = { ...settings.snapFilter };
    baseAnglesInput = settings.baseAngles;
    additionalAnglesInput = settings.additionalAngles;
    drawingDefaultLayerStyle = { ...settings.defaultLayerStyle };
  }
  function updateDrawingSettings(changes: Partial<DrawingSettings>) {
    const next = normalizeDrawingSettings({ ...drawingSettings, ...changes });
    if (JSON.stringify(drawingSettings) === JSON.stringify(next)) return;
    recordChange();
    drawing = { ...drawing, drawingSettings: next };
    applyDrawingSettings(next);
    scene.setDocument(drawing);
    syncGridPattern();
  }
  function updateDocumentUnits(units: UnitSystem) {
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
    overlay.clear();
    assistant.reset();
    syncGridPattern();
  }
  function updateDocumentPrecision(precision: number) {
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
  function replaceDrawing(next: SnapCadDocument, resetHistory = false) {
    const fallbackSettings = applicationDrawingSettings();
    const settings = normalizeDrawingSettings(
      next.drawingSettings ?? fallbackSettings,
    );
    drawing = { ...next, drawingSettings: settings };
    applyDrawingSettings(settings);
    resetTransientInteractionState();
    resetPointerInteraction?.();
    scene.clearSelection();
    scene.setDocument(drawing);
    syncViewportReadout();
    overlay.clear();
    assistant.reset();
    if (resetHistory) {
      undoStack = [];
      redoStack = [];
      savedContent = serializeDocument(drawing);
      isDirty = false;
    }
    syncHistoryButtons();
  }
  function restoreDrawing(content: string) {
    const fallbackSettings = applicationDrawingSettings();
    const restored = parseDocument(content);
    const settings = normalizeDrawingSettings(
      restored.drawingSettings ?? fallbackSettings,
    );
    drawing = { ...restored, drawingSettings: settings };
    applyDrawingSettings(settings);
    scene.setDocument(drawing);
    syncViewportReadout();
    scene.clearSelection();
    resetTransientInteractionState();
    resetPointerInteraction?.();
    overlay.clear();
    assistant.reset();
    isDirty = serializeDocument(drawing) !== savedContent;
  }
  function undo() {
    const previous = undoStack.pop();
    if (!previous) return;
    redoStack.push(serializeDocument(drawing));
    restoreDrawing(previous);
    syncHistoryButtons();
  }
  function redo() {
    const next = redoStack.pop();
    if (!next) return;
    undoStack.push(serializeDocument(drawing));
    restoreDrawing(next);
    syncHistoryButtons();
  }
  function confirmDiscardChanges() {
    return !isDirty || globalThis.confirm(tr('statusMessage.discardChanges'));
  }
  function updateLayer(
    id: string,
    changes: Partial<import('../core/storage/DocumentSchema').LayerData>,
  ) {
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
  function finishLayerRename(
    layer: import('../core/storage/DocumentSchema').LayerData,
    commit: boolean,
  ) {
    const name = layerNameDraft.trim();
    if (commit && name && name !== layer.name) updateLayer(layer.id, { name });
    editingLayerId = null;
  }
  function setActiveLayer(id: string, markDirty = true) {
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
  function addLayer() {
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
    const next = removeLayer(drawing, id);
    if (!next) return;
    recordChange();
    drawing = next;
    scene.setDocument(drawing);
    scene.setSelectedIds(scene.getSelectedIds());
    syncSelectionFromScene();
  }
  function moveSelectionToLayer(layerId: string) {
    const target = drawing.layers.find((layer) => layer.id === layerId);
    if (!target || target.locked || !target.visible) return;
    const entityIds = new Set(selectedEntityIds);
    const dimensionIds = new Set(selectedDimensionIds);
    if (entityIds.size === 0 && dimensionIds.size === 0) return;
    const next = reassignToLayer(drawing, entityIds, dimensionIds, layerId);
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
    if (layerIds.size === 0) return '—';
    if (layerIds.size > 1) return tr('layers.mixed');
    return (
      drawing.layers.find((layer) => layer.id === [...layerIds][0]!)?.name ??
      '—'
    );
  }

  function bringSelectionToFront() {
    if (selectedEntityIds.length === 0 && selectedDimensionIds.length === 0)
      return;
    recordChange();
    drawing.entities = bringToFront(
      drawing.entities,
      new Set(selectedEntityIds),
    );
    drawing.dimensions = bringToFront(
      drawing.dimensions,
      new Set(selectedDimensionIds),
    );
    scene.setDocument(drawing);
  }
  function sendSelectionToBack() {
    if (selectedEntityIds.length === 0 && selectedDimensionIds.length === 0)
      return;
    recordChange();
    drawing.entities = sendToBack(drawing.entities, new Set(selectedEntityIds));
    drawing.dimensions = sendToBack(
      drawing.dimensions,
      new Set(selectedDimensionIds),
    );
    scene.setDocument(drawing);
  }
  function moveLayer(id: string, offset: number) {
    const next = reorderLayer(drawing, id, offset);
    if (!next) return;
    recordChange();
    drawing = next;
    scene.setDocument(drawing);
  }
  function chooseTool(tool: ActiveTool) {
    if (isTransformTool(tool) && !canTransformSelection()) return;
    activeTool = tool;
    gripDrag = null;
    pointsDrag = null;
    selectedPoints = [];
    chainEntityIds = [];
    if (wakeTimer) {
      clearTimeout(wakeTimer);
      wakeTimer = undefined;
    }
    constructionGuidesSuppressed = false;
    guideSuppressionPosition = null;
    operationActive = false;
    transformBasePoint = null;
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionRadialTargetId = null;
    dimensionAngularLines = [];
    dimensionAutoTool = null;
    dimensionAutoStage = 'select';
    dimensionAutoFirstLineId = null;
    dimensionAutoIntent = null;
    hudValues = {};
    snapOverride = null;
    if (['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(tool))
      toolMachine.setTool(tool as DrawingTool);
    toolMachine.cancel();
    syncToolPointCount();
    if (scene && overlay)
      overlay.drawAssistant(
        scene.camera,
        [],
        [],
        null,
        null,
        null,
        undefined,
        null,
        selectionGrips(),
      );
  }

  function createId() {
    return (
      globalThis.crypto?.randomUUID?.() ??
      `entity-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );
  }
  function canTransformSelection(): boolean {
    return (
      selectedEntityIds.length > 0 &&
      selectedEntityIds.every((id) => {
        const entity = entityMap.get(id);
        const layer = entity ? layerMap.get(entity.layerId) : undefined;
        return !!entity && !!layer?.visible && !layer.locked;
      })
    );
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
    if (
      !drawing.entities.some(
        (entity) => entity.layerId === CONSTRUCTION_LAYER_ID,
      )
    )
      return;
    recordChange();
    drawing.entities = drawing.entities.filter(
      (entity) => entity.layerId !== CONSTRUCTION_LAYER_ID,
    );
    pruneOrphanedHatches();
    pruneOrphanedDimensions();
    selectedEntityIds = selectedEntityIds.filter((id) => {
      const entity = drawing.entities.find((candidate) => candidate.id === id);
      return !!entity && entity.layerId !== CONSTRUCTION_LAYER_ID;
    });
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
  }
  function effectiveEntityColor(
    entity: import('../core/storage/DocumentSchema').GeometryEntityData,
  ): string {
    const layer = drawing.layers.find(
      (candidate) => candidate.id === entity.layerId,
    );
    return entity.color && entity.color !== 'BY_LAYER'
      ? entity.color
      : (layer?.color ?? '#e2e8f0');
  }
  function selectionMaskPredicate():
    | ((
        entity: import('../core/storage/DocumentSchema').GeometryEntityData,
      ) => boolean)
    | null {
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
    selectionMaskOpen = false;
  }
  function clearSelectionMask(): void {
    selectionMaskActive = false;
    scene.setSelectionFilter(null);
    cachedSnapSource = null;
    selectionMaskOpen = false;
  }
  function openSelectionMaskDialog(): void {
    contextMenu = null;
    const layerIds = new Set(drawing.layers.map((layer) => layer.id));
    maskLayers = Object.fromEntries(
      [...layerIds].map((id) => [id, maskLayers[id] !== false]),
    );
    const colors = new Set(
      drawing.entities.map((entity) => effectiveEntityColor(entity)),
    );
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
    selectedPoints = [];
    syncSelectionFromScene();
  }

  function clearTransformState() {
    transformBasePoint = null;
    operationActive = false;
    hudValues = {};
    assistant.clearWakePoints();
    overlay.drawAssistant(
      scene.camera,
      [],
      [],
      null,
      null,
      null,
      undefined,
      null,
      selectionGrips(),
    );
  }

  function transformSelectedTo(
    target: import('../core/storage/DocumentSchema').Point2D,
    copyMode = activeTool === 'copy',
  ) {
    if (!transformBasePoint || !canTransformSelection()) {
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
    recordChange();
    if (copyMode) {
      const copies = cloneEntities(selected, delta, createId);
      drawing.entities = [...drawing.entities, ...copies];
      selectedEntityIds = copies.map((entity) => entity.id);
      selectedDimensionIds = [];
      selectedPoints = [];
      scene.setDocument(drawing);
      scene.setSelectedIds(selectedEntityIds);
    } else {
      drawing.entities = drawing.entities.map((entity) =>
        ids.has(entity.id) ? translateEntity(entity, delta) : entity,
      );
      scene.setDocument(drawing);
    }
    syncSelectionFromScene();
    clearTransformState();
  }

  // Shared commit for rotate/mirror/scale: replace in place or append clones (fresh IDs, remapped groups).
  function applyEntityTransform(
    transform: (
      entity: import('../core/storage/DocumentSchema').GeometryEntityData,
    ) => import('../core/storage/DocumentSchema').GeometryEntityData,
    copyMode: boolean,
  ) {
    if (!canTransformSelection()) {
      clearTransformState();
      return;
    }
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter((entity) => ids.has(entity.id));
    recordChange();
    if (copyMode) {
      const copies = cloneEntities(selected, { x: 0, y: 0 }, createId).map(
        transform,
      );
      drawing.entities = [...drawing.entities, ...copies];
      selectedEntityIds = copies.map((entity) => entity.id);
      selectedDimensionIds = [];
      selectedPoints = [];
      scene.setDocument(drawing);
      scene.setSelectedIds(selectedEntityIds);
    } else {
      drawing.entities = drawing.entities.map((entity) =>
        ids.has(entity.id) ? transform(entity) : entity,
      );
      scene.setDocument(drawing);
    }
    syncSelectionFromScene();
    clearTransformState();
  }

  // Pointer commit for rotate (direction click = angle from base point) and mirror (second axis point).
  function commitPointerTransform(
    target: import('../core/math/Vector2').Vector2,
    copyModifier: boolean,
  ) {
    if (!transformBasePoint || !canTransformSelection()) {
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
      );
    } else if (activeTool === 'mirror') {
      if (Math.hypot(target.x - base.x, target.y - base.y) < 1e-10) {
        clearTransformState();
        return;
      }
      applyEntityTransform(
        (entity) => mirrorEntity(entity, base, target),
        copyModifier,
      );
    } else {
      clearTransformState();
    }
  }

  // Finite value typed into a status-line field, or undefined while empty or invalid.
  function typedValue(field: string): number | undefined {
    const draft = hudValues[field];
    if (draft === undefined || draft.trim() === '') return undefined;
    const value = evaluateExpression(draft, drawing.units);
    return value !== null && Number.isFinite(value) ? value : undefined;
  }

  // Overlay preview for an active transform; typed values win over the cursor, as on commit.
  function transformPreview(target: import('../core/math/Vector2').Vector2) {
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
      // Scale has no pointer reference; the preview follows the typed factor.
      const factor = typedValue('factor');
      if (factor === undefined || factor <= 0) return null;
      return selected.flatMap(
        (entity) => scaleEntity(entity, base, factor) ?? [],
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
    return activeTool === 'select' &&
      selectedEntityIds.length === 1 &&
      selectedDimensionIds.length === 0
      ? entityMap.get(selectedEntityIds[0]!)
      : undefined;
  }
  function selectionEditable(): boolean {
    return activeTool === 'select' && statusFields.length > 0;
  }

  function activeInputFields(): readonly string[] {
    if (activeTool === 'select') {
      const entity = parameterEntity();
      return entity ? entityParameterFields(entity) : [];
    }
    if (activeTool === 'mirror') return [];
    if (activeTool === 'move' || activeTool === 'copy')
      return transformBasePoint ? ['x', 'y'] : [];
    if (activeTool === 'rotate') return transformBasePoint ? ['angle'] : [];
    if (activeTool === 'scale') return transformBasePoint ? ['factor'] : [];
    if (isDrawingTool(activeTool) && !toolMachine.isActive) return ['x', 'y'];
    return toolMachine.inputFields;
  }

  let statusFields = $derived.by(() => {
    // toolMachine is not reactive; operationActive drives drawing-field changes.
    void operationActive;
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
      return base ? cursorPosition[field] - base[field] : cursorPosition[field];
    }
    const anchor = toolMachine.activeAnchor;
    if (!anchor || isDimensionTool(activeTool)) return undefined;
    const dx = cursorPosition.x - anchor.x;
    const dy = cursorPosition.y - anchor.y;
    const length = Math.hypot(dx, dy);
    if (
      (activeTool === 'line' || activeTool === 'polyline') &&
      field === 'length'
    )
      return length;
    if (
      (activeTool === 'line' || activeTool === 'polyline') &&
      field === 'angle'
    )
      return (Math.atan2(dy, dx) * 180) / Math.PI;
    if (activeTool === 'rectangle' && field === 'width') return Math.abs(dx);
    if (activeTool === 'rectangle' && field === 'height') return Math.abs(dy);
    if ((activeTool === 'circle' || activeTool === 'arc') && field === 'radius')
      return length;
    if (activeTool === 'circle' && field === 'diameter') return length * 2;
    return undefined;
  }

  function statusFieldValue(field: string): string {
    const draft = hudValues[field];
    if (draft !== undefined) return draft;
    const value = liveStatusValue(field);
    return value === undefined ? '' : value.toFixed(drawing.precision);
  }

  // Step the active tool waits for; the message line shows the matching gestures.
  function helpStep(): HelpStep | null {
    if (isDimensionTool(activeTool)) return dimensionHelpStep();
    if (activeTool === 'trim') return trimRelimit ? 'relimit' : 'trim';
    if (isDrawingTool(activeTool)) return drawingHelpStep();
    const steps: Partial<Record<ActiveTool, readonly [HelpStep, HelpStep]>> = {
      move: ['moveBase', 'moveTarget'],
      copy: ['copyBase', 'copyTarget'],
      rotate: ['rotateBase', 'rotateAngle'],
      mirror: ['mirrorFirst', 'mirrorSecond'],
      scale: ['scaleBase', 'scaleFactor'],
    };
    const pair = steps[activeTool];
    if (pair) return pair[transformBasePoint ? 1 : 0];
    return null;
  }

  // Objects that cut or can be trimmed: visible, unlocked, not hidden-styled.
  function trimCandidates() {
    return drawing.entities.filter((entity) => {
      const layer = drawing.layers.find(
        (candidate) => candidate.id === entity.layerId,
      );
      return (
        !!layer?.visible &&
        !layer.locked &&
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
        hit.type !== 'rectangle')
    )
      return null;
    const relimit = trimRelimit !== (heldCtrl || heldAlt);
    return trimEntityAtPoint(
      hit,
      trimCandidates(),
      world,
      8 / scene.camera.scale,
      () => 'trim-preview',
      relimit ? 'trim' : 'relimit',
    );
  }

  // Redraws the overlay at the last pointer position (typed values, held keys).
  let refreshAssistant = () => {};

  // Index of the grip of the single selected entity under the screen point, or -1.
  function gripIndexAt(screenPoint: { x: number; y: number }): number {
    return selectionGrips().findIndex((grip) => {
      const screen = scene.camera.worldToScreen(grip);
      return (
        Math.hypot(screen.x - screenPoint.x, screen.y - screenPoint.y) <=
        GRIP_HIT_RADIUS_PX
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
    );
  }

  // What the select tool would act on at the screen point; drives hints and pointer shape.
  function hoverContextAt(
    screenPoint: { x: number; y: number },
    world: { x: number; y: number },
  ): HoverContext {
    if (gripIndexAt(screenPoint) >= 0) return 'grip';
    if (dimensionTextAt(world)) return 'dimension';
    const hit = scene.hitAt(screenPoint);
    if (hit)
      return selectedEntityIds.includes(hit.id) && canTransformSelection()
        ? 'selectedObject'
        : 'object';
    if (
      dimensionHitAt(drawing.dimensions, drawing, world, 8 / scene.camera.scale)
    )
      return 'dimension';
    return 'empty';
  }

  // Pointer shape announces the action before the drag starts and follows Shift/Ctrl/Alt.
  let sceneClass = $derived.by(() => {
    if (activeTool !== 'select') return 'scene';
    let shape = 'default';
    if (hoverContext === 'selectedObject' && !heldShift)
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
      heldAlt = event.altKey;
      // Ctrl/Alt swaps trim and relimit, so the removal preview changes.
      if (changed && activeTool === 'trim') refreshAssistant();
    };
    const reset = () => {
      heldShift = false;
      heldCtrl = false;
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
    return entity ? entityGrips(entity) : [];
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
    const a = scene.camera.screenToWorld(start),
      b = scene.camera.screenToWorld(end);
    const minX = Math.min(a.x, b.x),
      maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y),
      maxY = Math.max(a.y, b.y);
    const found = additive ? [...selectedPoints] : [];
    const predicate = selectionMaskPredicate();
    for (const entity of drawing.entities) {
      const layer = drawing.layers.find(
        (candidate) => candidate.id === entity.layerId,
      );
      if (!layer?.visible || layer.locked || (predicate && !predicate(entity)))
        continue;
      for (const { index, point } of entityPoints(entity)) {
        if (
          point.x >= minX &&
          point.x <= maxX &&
          point.y >= minY &&
          point.y <= maxY &&
          !found.some(
            (selected) =>
              selected.entityId === entity.id && selected.index === index,
          )
        ) {
          found.push({ entityId: entity.id, index });
        }
      }
    }
    return found;
  }

  function drawingHelpStep(): HelpStep {
    const first = toolPointCount === 0;
    if (activeTool === 'line') return first ? 'lineStart' : 'lineNext';
    if (activeTool === 'polyline') return first ? 'lineStart' : 'polylineNext';
    if (activeTool === 'rectangle') return first ? 'rectStart' : 'rectEnd';
    if (activeTool === 'circle') return first ? 'circleCenter' : 'circleRadius';
    return first ? 'arcCenter' : toolPointCount === 1 ? 'arcStart' : 'arcEnd';
  }

  function setArcDirection(counterClockwise: boolean) {
    arcCounterClockwise = counterClockwise;
    toolMachine.setArcDirection(counterClockwise);
  }

  function dimensionDistanceReady(): boolean {
    if (activeTool === 'dimensionLinear' || activeTool === 'dimensionAligned')
      return dimensionPoints.length === 2 && dimensionAnchors.length === 2;
    if (activeTool === 'dimensionRadial')
      return dimensionRadialTargetId !== null;
    if (activeTool === 'dimensionAngular')
      return dimensionAngularLines.length === 2;
    if (activeTool === 'dimensionAuto')
      return dimensionAutoStage === 'place' && dimensionAutoTool !== null;
    return false;
  }

  function commitDimensionDistance(): void {
    const raw = hudValues.distance?.trim();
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
    dimensionAngularLines = [];
    dimensionAutoTool = null;
    dimensionAutoStage = 'select';
    dimensionAutoFirstLineId = null;
    dimensionAutoIntent = null;
    hudValues = {};
  }

  function copySelectionToClipboard() {
    if (!selectedEntityIds.length) return;
    const ids = new Set(selectedEntityIds);
    clipboardEntities = drawing.entities
      .filter((entity) => ids.has(entity.id))
      .map((entity) => structuredClone(entity));
  }

  function cutSelectionToClipboard() {
    if (!canTransformSelection()) return;
    copySelectionToClipboard();
    deleteSelected();
  }

  function pasteClipboard() {
    if (!clipboardEntities.length) return;
    const bounds = combinedBounds(clipboardEntities);
    const { width, height } = scene.camera.viewportSize;
    const target = scene.camera.screenToWorld({ x: width / 2, y: height / 2 });
    const delta = {
      x: target.x - (bounds.minX + bounds.maxX) / 2,
      y: target.y - (bounds.minY + bounds.maxY) / 2,
    };
    const layerIds = new Set(drawing.layers.map((layer) => layer.id));
    const pasted = cloneEntities(
      clipboardEntities,
      delta,
      createId,
      (layerId) => (layerIds.has(layerId) ? layerId : drawing.activeLayerId),
    );
    recordChange();
    drawing.entities = [...drawing.entities, ...pasted];
    selectedEntityIds = pasted.map((entity) => entity.id);
    selectedDimensionIds = [];
    selectedPoints = [];
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
  }

  function nudgeSelected(dx: number, dy: number) {
    if (!canTransformSelection()) return;
    const ids = new Set(selectedEntityIds);
    recordChange();
    drawing.entities = drawing.entities.map((entity) =>
      ids.has(entity.id) ? translateEntity(entity, { x: dx, y: dy }) : entity,
    );
    scene.setDocument(drawing);
  }
  function groupSelected() {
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

  function applyDimensionText() {
    const id = selectedDimensionIds[0];
    if (!id || !drawing.dimensions.some((dimension) => dimension.id === id))
      return;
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
    const entityIds = new Set(drawing.entities.map((entity) => entity.id));
    drawing.hatches = drawing.hatches.filter((hatch) =>
      hatch.boundaries.every((id) => entityIds.has(id)),
    );
  }
  function pruneOrphanedDimensions() {
    const entityIds = new Set(drawing.entities.map((entity) => entity.id));
    drawing.dimensions = drawing.dimensions.filter((dimension) => {
      if (dimension.type === 'dimension_radial')
        return entityIds.has(dimension.targetEntityId);
      if (dimension.type === 'dimension_angular')
        return (
          entityIds.has(dimension.line1EntityId) &&
          entityIds.has(dimension.line2EntityId)
        );
      return true;
    });
  }
  function deleteSelected() {
    if (!selectedEntityIds.length && !selectedDimensionIds.length) return;
    const ids = new Set(selectedEntityIds);
    recordChange();
    drawing.entities = drawing.entities.filter((entity) => !ids.has(entity.id));
    pruneOrphanedHatches();
    pruneOrphanedDimensions();
    if (selectedDimensionIds.length) {
      const dimensionIds = new Set(selectedDimensionIds);
      drawing.dimensions = drawing.dimensions.filter(
        (dimension) => !dimensionIds.has(dimension.id),
      );
    }
    scene.clearSelection();
    scene.setDocument(drawing);
    selectedEntityIds = [];
    selectedDimensionIds = [];
    selectedPoints = [];
    overlay.drawAssistant(
      scene.camera,
      [],
      [],
      null,
      null,
      null,
      undefined,
      null,
      selectionGrips(),
    );
  }

  function showCanvasContextMenu(event: MouseEvent) {
    event.preventDefault();
    const canvasBounds = sceneElement.getBoundingClientRect();
    const screenPoint = {
      x: event.clientX - canvasBounds.left,
      y: event.clientY - canvasBounds.top,
    };
    const labelDimension = dimensionTextAt(
      scene.camera.screenToWorld(screenPoint),
    );
    const hit = labelDimension ? null : scene.hitAt(screenPoint);
    if (hit && !scene.getSelectedIds().includes(hit.id))
      scene.selectAt(screenPoint);
    selectedEntityIds = scene.getSelectedIds();
    if (hit) {
      selectedDimensionIds = [];
      selectedPoints = [];
    }
    const dimensionId =
      labelDimension ??
      (!hit
        ? dimensionHitAt(
            drawing.dimensions,
            drawing,
            scene.camera.screenToWorld(screenPoint),
            8 / scene.camera.scale,
          )
        : null);
    if (dimensionId) {
      scene.clearSelection();
      selectedEntityIds = [];
      selectedPoints = [];
      selectedDimensionIds = [dimensionId];
      const bounds = sceneElement.parentElement!.getBoundingClientRect();
      contextMenu = {
        x: Math.max(
          4,
          Math.min(event.clientX - bounds.left, bounds.width - 220),
        ),
        y: Math.max(
          4,
          Math.min(event.clientY - bounds.top, bounds.height - 120),
        ),
        target: 'dimensionSelected',
      };
      return;
    }
    const bounds = sceneElement.parentElement!.getBoundingClientRect();
    const menuHeight = hit
      ? CONTEXT_MENU_HEIGHT_ENTITY
      : selectedEntityIds.length > 0
        ? CONTEXT_MENU_HEIGHT_SELECTION
        : CONTEXT_MENU_HEIGHT_CANVAS;
    contextMenu = {
      x: Math.max(4, Math.min(event.clientX - bounds.left, bounds.width - 220)),
      y: Math.max(
        4,
        Math.min(event.clientY - bounds.top, bounds.height - menuHeight),
      ),
      target: hit ? 'entity' : 'canvas',
    };
  }

  function openKeyboardShortcuts() {
    helpMenuOpen = false;
    keyboardOpen = true;
  }

  function openIntro() {
    helpMenuOpen = false;
    introSeen = false;
  }

  function openEditObjects() {
    const entity = drawing.entities.find(
      (candidate) => candidate.id === selectedEntityIds[0],
    );
    if (!entity) return;
    const layer = drawing.layers.find(
      (candidate) => candidate.id === entity.layerId,
    );
    editLayerId = entity.layerId;
    editColor = entity.color ?? layer?.color ?? '#e2e8f0';
    editLineWidth = entity.lineWidth ?? layer?.lineWidth ?? 1;
    editLineStyle = entity.lineStyle ?? layer?.lineStyle ?? 'solid';
    editOpen = true;
  }

  function applyEditObjects() {
    if (!selectedEntityIds.length) return;
    const ids = new Set(selectedEntityIds);
    const targetLayer = drawing.layers.find(
      (layer) => layer.id === editLayerId,
    );
    const canMoveToTarget =
      !!targetLayer && !targetLayer.locked && targetLayer.visible;
    recordChange();
    drawing.entities = drawing.entities.map((entity) =>
      ids.has(entity.id)
        ? {
            ...entity,
            layerId: canMoveToTarget ? editLayerId : entity.layerId,
            color: editColor,
            lineWidth: Math.max(0.1, Number(editLineWidth) || 0.1),
            lineStyle: editLineStyle,
          }
        : entity,
    );
    scene.setDocument(drawing);
  }

  function entityLabel(
    type: import('../core/storage/DocumentSchema').GeometryEntityData['type'],
  ) {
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

  function closedBoundaryIds(): string[] {
    return selectedEntityIds.filter((id) => {
      const entity = drawing.entities.find((candidate) => candidate.id === id);
      return !!entity && boundaryLoop(entity) !== null;
    });
  }
  function createHatch(
    kind: 'pattern' | 'solid',
    patternId = 'lines-45',
    spacing = 2,
    angleDeg = 45,
  ) {
    const boundaries = closedBoundaryIds();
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
  }
  function openHatchDialog() {
    if (closedBoundaryIds().length === 0) {
      setStatusMessage(tr('statusMessage.selectClosedBoundaries'));
      return;
    }
    hatchOpen = true;
  }
  function applyHatchDialog() {
    createHatch('pattern', hatchPatternId, hatchSpacing, hatchAngleDeg);
    hatchOpen = false;
  }
  function openOperationDialog(kind: OperationKind) {
    if (!canTransformSelection()) return;
    contextMenu = null;
    operationKind = kind;
    operationError = false;
    if (kind === 'polar') {
      const ids = new Set(selectedEntityIds);
      const selected = drawing.entities.filter((entity) => ids.has(entity.id));
      if (selected.length) {
        const bounds = combinedBounds(selected);
        opCenterX = Number(
          ((bounds.minX + bounds.maxX) / 2).toFixed(drawing.precision),
        );
        opCenterY = Number(
          ((bounds.minY + bounds.maxY) / 2).toFixed(drawing.precision),
        );
      }
    }
    if (kind === 'path') {
      opPathId =
        drawing.entities.find(
          (entity) => entity.type === 'line' || entity.type === 'polyline',
        )?.id ?? '';
    }
    operationOpen = true;
  }

  function applyOperation() {
    operationError = false;
    if (!canTransformSelection()) {
      operationOpen = false;
      return;
    }
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter((entity) => ids.has(entity.id));
    if (!selected.length) {
      operationOpen = false;
      return;
    }
    let copies: import('../core/storage/DocumentSchema').GeometryEntityData[] =
      [];
    if (operationKind === 'linear') {
      const countX = Math.floor(opCountX),
        countY = Math.floor(opCountY);
      if (
        !Number.isFinite(countX) ||
        !Number.isFinite(countY) ||
        countX < 1 ||
        countY < 1 ||
        !Number.isFinite(opStepX) ||
        !Number.isFinite(opStepY)
      ) {
        operationError = true;
        return;
      }
      copies = linearDuplicateEntities(
        selected,
        countX,
        countY,
        opStepX,
        opStepY,
        createId,
      );
    } else if (operationKind === 'polar') {
      const count = Math.floor(opCount);
      if (
        !Number.isFinite(count) ||
        count < 2 ||
        !Number.isFinite(opCenterX) ||
        !Number.isFinite(opCenterY) ||
        !Number.isFinite(opTotalAngle)
      ) {
        operationError = true;
        return;
      }
      copies = polarDuplicateEntities(
        selected,
        { x: opCenterX, y: opCenterY },
        count,
        (opTotalAngle * Math.PI) / 180,
        opRotateObjects,
        createId,
      );
    } else if (operationKind === 'offset') {
      if (!Number.isFinite(opDistance)) {
        operationError = true;
        return;
      }
      const offset = cloneEntities(selected, { x: 0, y: 0 }, createId).map(
        (entity) => offsetEntity(entity, opDistance),
      );
      if (offset.some((entity) => entity === null)) {
        operationError = true;
        return;
      }
      copies =
        offset as import('../core/storage/DocumentSchema').GeometryEntityData[];
    } else {
      const path = drawing.entities.find(
        (
          entity,
        ): entity is Extract<
          import('../core/storage/DocumentSchema').GeometryEntityData,
          { type: 'line' | 'polyline' }
        > =>
          entity.id === opPathId &&
          (entity.type === 'line' || entity.type === 'polyline'),
      );
      const count = Math.floor(opPathCount);
      if (
        !path ||
        !Number.isFinite(count) ||
        count < 2 ||
        !Number.isFinite(opPathStep) ||
        opPathStep <= 0
      ) {
        operationError = true;
        return;
      }
      copies =
        copyEntitiesAlongPath(
          selected,
          path,
          count,
          opPathStep,
          opRotateToPath,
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

  function setLanguage(next: Locale) {
    locale = next;
    setLocale(next);
    clearStatusMessage();
  }

  function dimensionBuildInput(
    place: import('../core/math/Vector2').Vector2,
    id?: string,
    distanceOverride?: number,
  ) {
    return {
      activeTool:
        activeTool === 'dimensionAuto'
          ? (dimensionAutoTool ?? activeTool)
          : activeTool,
      dimensionPoints,
      dimensionAnchors,
      dimensionRadialTargetId,
      dimensionRadialMode,
      dimensionAngularLines,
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
    if (activeTool === 'dimensionRadial')
      return dimensionRadialTargetId ? 'dimRadialPlace' : 'dimRadial';
    if (activeTool === 'dimensionAngular') {
      if (dimensionAngularLines.length === 0) return 'dimAngularFirst';
      if (dimensionAngularLines.length === 1) return 'dimAngularSecond';
      return 'dimAngularPlace';
    }
    if (dimensionPoints.length === 0) return 'dimFirst';
    if (dimensionPoints.length === 1) return 'dimSecond';
    return 'dimPlace';
  }

  function finishEntity(
    entity: import('../core/storage/DocumentSchema').GeometryEntityData | null,
  ) {
    if (!entity) return;
    lastCreatedEntity = entity;
    recordChange();
    const existing = drawing.entities.some(
      (candidate) => candidate.id === entity.id,
    );
    drawing.entities = existing
      ? drawing.entities.map((candidate) =>
          candidate.id === entity.id ? entity : candidate,
        )
      : [...drawing.entities, entity];
    scene.setDocument(drawing);
    if (toolMachine.isActive && activeTool === 'polyline') {
      chainEntityIds = [entity.id];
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
        null,
        undefined,
        null,
        selectionGrips(),
      );
    }
    operationActive = toolMachine.isActive;
    hudValues = {};
  }

  // Enter in select: apply typed sizes to the selected entity (one undo step).
  function commitEntityParameters() {
    const entity = parameterEntity();
    if (!entity) return;
    const values: EntityParameterValues = {};
    for (const field of statusFields) {
      const draft = hudValues[field];
      if (draft === undefined || draft.trim() === '') continue;
      const value = evaluateExpression(draft, drawing.units);
      if (value === null || !Number.isFinite(value)) {
        setStatusMessage(tr('statusMessage.invalidInput'));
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
    if (isDimensionTool(activeTool)) {
      commitDimensionDistance();
      return;
    }
    if (activeTool === 'select') {
      commitEntityParameters();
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
        setStatusMessage(tr('statusMessage.invalidInput'));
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
        field === 'factor'
      )
        input[field] = value;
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
    if (
      activeTool === 'rotate' ||
      activeTool === 'mirror' ||
      activeTool === 'scale'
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
      );
  }

  // Ctrl/Alt+click with a drawing tool duplicates the last created entity at the clicked reference point.
  function copyLastEntity(target: { x: number; y: number }) {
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

  // Esc removes only the last segment of the current line/polyline chain.
  function removeLastChainSegment() {
    if (!toolMachine.removeLastSegment()) return;
    syncToolPointCount();
    recordChange();
    if (activeTool === 'polyline') {
      const id = chainEntityIds[0];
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
        drawing.entities = drawing.entities.filter(
          (entity) => entity.id !== id,
        );
        scene.setDocument(drawing);
        endChain();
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
    pruneOrphanedDimensions();
    operationActive = toolMachine.isActive;
    hudValues = {};
  }

  // Delete/Backspace during a chain removes all segments of the current construction.
  function deleteChain() {
    if (chainEntityIds.length > 0) {
      recordChange();
      const ids = new Set(chainEntityIds);
      drawing.entities = drawing.entities.filter(
        (entity) => !ids.has(entity.id),
      );
      pruneOrphanedHatches();
      pruneOrphanedDimensions();
      scene.setDocument(drawing);
    }
    endChain();
  }

  function newDrawing() {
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
    scene.clearSelection();
    overlay.clear();
    selectedEntityIds = [];
    assistant.reset();
    clearStatusMessage();
    fileMenuOpen = false;
  }

  async function saveDrawing(saveAs = false) {
    try {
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
          savedContent = content;
          // Edits made while the write was in flight are not on disk yet.
          isDirty = serializeDocument(drawing) !== content;
          setStatusMessage(tr('statusMessage.saved'));
        } else {
          setStatusMessage(tr('statusMessage.downloadStarted'));
        }
      }
    } catch {
      setStatusMessage(tr('statusMessage.fileError'));
    } finally {
      fileMenuOpen = false;
    }
  }

  async function openDrawing() {
    try {
      const result = await storage.openFile([
        { name: tr('files.snapDrawing'), extensions: ['snap', 'json'] },
      ]);
      if (!result) return;
      const opened = parseDocument(result.content);
      if (!confirmDiscardChanges()) return;
      currentPath = result.path;
      currentName = result.name;
      replaceDrawing(opened, true);
      scene.clearSelection();
      overlay.clear();
      assistant.reset();
      scene.fitToContent();
      syncViewportReadout();
      setStatusMessage(tr('statusMessage.opened'));
    } catch {
      setStatusMessage(tr('statusMessage.fileError'));
    } finally {
      fileMenuOpen = false;
    }
  }

  async function importDrawingDxf() {
    try {
      const result = await storage.openFile([
        { name: tr('files.dxfDrawing'), extensions: ['dxf'] },
      ]);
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
      scene.setDocument(drawing);
      scene.fitToContent();
      syncViewportReadout();
      assistant.reset();
      overlay.clear();
      if (dxfWarning) setStatusMessage(tr('statusMessage.dxfImportIncomplete'));
      else setStatusMessage(tr('statusMessage.imported'));
    } catch {
      setStatusMessage(tr('statusMessage.fileError'));
    } finally {
      fileMenuOpen = false;
    }
  }

  async function exportDrawingSvg() {
    try {
      const result = await storage.saveFile(
        exportSvg(drawing),
        tr('files.drawingSvg'),
        [{ name: tr('files.svgDrawing'), extensions: ['svg'] }],
      );
      if (result?.confirmed) setStatusMessage(tr('statusMessage.svgExported'));
      else if (result) setStatusMessage(tr('statusMessage.downloadStarted'));
    } catch {
      setStatusMessage(tr('statusMessage.fileError'));
    } finally {
      fileMenuOpen = false;
    }
  }

  async function exportDrawingDxf() {
    try {
      let dxfWarning = false;
      const result = await storage.saveFile(
        exportDxf(drawing, () => {
          dxfWarning = true;
        }),
        tr('files.drawingDxf'),
        [{ name: tr('files.dxfDrawing'), extensions: ['dxf'] }],
      );
      if (dxfWarning) setStatusMessage(tr('statusMessage.dxfExportIncomplete'));
      else if (result?.confirmed)
        setStatusMessage(tr('statusMessage.exported'));
      else if (result) setStatusMessage(tr('statusMessage.downloadStarted'));
    } catch {
      setStatusMessage(tr('statusMessage.fileError'));
    } finally {
      fileMenuOpen = false;
    }
  }

  function zoomBy(factor: number) {
    if (!scene || !overlay) return;
    const { width, height } = scene.camera.viewportSize;
    scene.zoomAt({ x: width / 2, y: height / 2 }, factor);
    syncGridPattern();
    zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
    overlay.drawAssistant(
      scene.camera,
      [],
      [],
      null,
      null,
      null,
      undefined,
      null,
      selectionGrips(),
    );
  }

  function fitDrawing() {
    if (!scene || !overlay) return;
    scene.fitToContent();
    syncGridPattern();
    zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
    overlay.drawAssistant(
      scene.camera,
      [],
      [],
      null,
      null,
      null,
      undefined,
      null,
      selectionGrips(),
    );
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
        '--sl-grid-major': tokens.gridMajor,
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
      introSeen,
      gridSpacing,
      nudgeDistance,
      percentPoint,
      snapFilter,
      baseAngles: baseAnglesInput,
      additionalAngles: additionalAnglesInput,
    };
  }

  // Debounced preference persistence; the current document keeps its own settings.
  $effect(() => {
    const preferences = preferencesSnapshot();
    const timer = setTimeout(() => saveUserPreferences(preferences), 300);
    return () => clearTimeout(timer);
  });

  // Selecting objects activates their layer when the selection unambiguously
  // belongs to one layer. untrack keeps manual layer changes from being
  // reverted while the same selection remains active.
  $effect(() => {
    const layerId = selectedLayerId(
      drawing.entities,
      drawing.dimensions,
      selectedEntityIds,
      selectedDimensionIds,
    );
    if (layerId) untrack(() => setActiveLayer(layerId, false));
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
    if (scene) zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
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

  onMount(() => {
    scene = new SceneCanvas(sceneElement);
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
        null,
        undefined,
        null,
        selectionGrips(),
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
    let pointerStartWorld: import('../core/math/Vector2').Vector2 | null = null;
    let pointerStartScreen: { x: number; y: number } | null = null;
    let pointerHadDrawingOperation = false;
    let pointerStartedDrawingOperation = false;
    let selectDragCandidate = false;
    let selectDragMoving = false;
    let currentSnap: import('../core/assistant/SnapTypes').SnapResult | null =
      null;
    let lastPointerEvent: PointerEvent | null = null;
    let snapOverrideKey: string | null = null;
    let tangentGestureStart: {
      point: { x: number; y: number };
      center: { x: number; y: number };
      entityId: string;
    } | null = null;
    let lockedConstraint:
      | {
          type: 'tangent' | 'perpendicular';
          origin: { x: number; y: number };
          direction: { x: number; y: number };
          entityId: string;
        }
      | undefined;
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
      lastPointerDown = null;
      lastPointerEvent = null;
      lastX = 0;
      lastY = 0;
      currentSnap = null;
      selectDragCandidate = false;
      selectDragMoving = false;
      panGesture = false;
      moved = false;
      pointerStartWorld = null;
      pointerStartScreen = null;
      pointerHadDrawingOperation = false;
      pointerStartedDrawingOperation = false;
      snapOverride = null;
      snapOverrideKey = null;
      hudFieldIndex = 0;
      lockedConstraint = undefined;
      tangentGestureStart = null;
      constructionGestureStart = null;
    };

    refreshAssistant = () => {
      if (lastPointerEvent) updateAssistant(lastPointerEvent, false, true);
    };
    // keepHeldKeys: a redraw for a key press must not take Shift/Ctrl/Alt from the old pointer event.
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
        heldAlt = event.altKey;
      }
      if (activeTool === 'select' && activePointer === null)
        hoverContext = hoverContextAt(cursor, world);
      const copyActive = activeTool === 'copy' || event.ctrlKey || event.altKey;
      const assistantActive =
        snapEnabled &&
        ([
          'line',
          'polyline',
          'rectangle',
          'circle',
          'arc',
          'dimensionLinear',
          'dimensionAligned',
          'dimensionAuto',
          'move',
          'copy',
          'rotate',
          'mirror',
          'scale',
        ].includes(activeTool) ||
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
              percentPoint: percentPoint / 100,
              lockedConstraint,
              baseAngles,
              additionalAnchorAngles: additionalAngles,
            },
          )
        : null;
      cursorPosition = currentSnap?.point ?? world;
      toolMachine.updateCursor(currentSnap?.point ?? world);
      const preview = transformBasePoint
        ? transformPreview(cursorPosition)
        : operationActive
          ? toolMachine.preview(drawing.activeLayerId)
          : activeTool === 'trim' && activePointer === null
            ? trimRemovalPreview(cursor, world)
            : null;
      const activeDimension = isDimensionTool(activeTool)
        ? buildActiveDimension(dimensionBuildInput(cursorPosition))
        : null;
      const dimensionPreview = activeDimension
        ? resolveDimension(activeDimension, drawing)
        : null;
      const linesVisible = assistantActive && !constructionGuidesSuppressed;
      const contextGuide =
        linesVisible &&
        activeAnchor &&
        currentSnap &&
        (currentSnap.type === 'tangent' || currentSnap.type === 'perpendicular')
          ? { start: activeAnchor, end: currentSnap.point }
          : undefined;
      overlay.drawAssistant(
        scene.camera,
        assistantActive ? assistant.getWakePoints() : [],
        linesVisible
          ? assistant.getConstructionLines(
              activeAnchor,
              baseAngles,
              additionalAngles,
            )
          : [],
        currentSnap,
        cursor,
        preview,
        contextGuide,
        dimensionPreview,
        selectionGrips(),
        gripDrag?.index ?? -1,
        selectedPointPositions(),
        !transformBasePoint && operationActive ? activeLayer.color : undefined,
      );
      if (assistantActive && scheduleWake && !constructionGuidesSuppressed) {
        wakeTimer = setTimeout(() => {
          wakeTimer = undefined;
          updateAssistant(event, false);
        }, WAKE_DEBOUNCE_MS);
      }
    };

    const placeDrawingPoint = (
      world: import('../core/math/Vector2').Vector2,
    ) => {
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

    const pointerDown = (event: PointerEvent) => {
      contextMenu = null;
      if (event.button !== 0 && event.button !== 1) return;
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
          activeTool === 'polyline' &&
          toolMachine.isActive
        ) {
          // Double-click ends the chain; a degenerate segment from the first click is removed.
          const points = toolMachine.getPoints();
          const last = points.at(-1)!,
            previous = points.at(-2);
          if (
            previous &&
            Math.hypot(last.x - previous.x, last.y - previous.y) < 1e-8
          )
            removeLastChainSegment();
          endChain();
          return;
        }
      }
      const writesDrawing =
        ['line', 'polyline', 'rectangle', 'circle', 'arc', 'trim'].includes(
          activeTool,
        ) || isDimensionTool(activeTool);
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
      const drawingTool = [
        'line',
        'polyline',
        'rectangle',
        'circle',
        'arc',
      ].includes(activeTool);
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
      // On a grip of the selection, Ctrl+Shift+drag copies the object (Ctrl = copy everywhere).
      const onSelectionGrip =
        activeTool === 'select' && gripIndexAt(cursor) >= 0;
      if (
        event.button === 0 &&
        event.ctrlKey &&
        event.shiftKey &&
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
        if (activeTool === 'move' && event.shiftKey && !transformBasePoint) {
          scene.selectAt(cursor, true);
          selectedEntityIds = scene.getSelectedIds();
          activePointer = null;
          return;
        }
        if (!canTransformSelection()) {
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
        const hit = selectedPointPositions().findIndex((position) => {
          const screen = scene.camera.worldToScreen(position);
          return (
            Math.hypot(screen.x - cursor.x, screen.y - cursor.y) <=
            GRIP_HIT_RADIUS_PX
          );
        });
        if (hit >= 0) {
          const byEntity = new Map<
            string,
            {
              entity: import('../core/storage/DocumentSchema').GeometryEntityData;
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
          pointsDrag = {
            groups: [...byEntity.values()],
            start: currentSnap?.point ?? scene.camera.screenToWorld(cursor),
            originalContent: serializeDocument(drawing),
          };
          return;
        }
      }
      if (
        event.button === 0 &&
        activeTool === 'select' &&
        selectedEntityIds.length === 1 &&
        !event.shiftKey
      ) {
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
          return;
        }
      }
      selectDragMoving = false;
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
        canTransformSelection() &&
        (!!moveGrip ||
          (!event.shiftKey &&
            (() => {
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
        const source = drawing.entities.find(
          (entity) => entity.id === currentSnap?.entityIds?.[0],
        );
        if (source?.type === 'circle' || source?.type === 'arc') {
          tangentGestureStart = {
            point: { ...pointerStartWorld },
            center: { ...source.center },
            entityId: source.id,
          };
        }
      }
      if (
        event.button === 0 &&
        ['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(
          activeTool,
        ) &&
        !operationActive &&
        (event.ctrlKey || event.altKey) &&
        lastCreatedEntity
      ) {
        copyLastEntity(pointerStartWorld);
      } else if (
        event.button === 0 &&
        ['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(
          activeTool,
        ) &&
        !operationActive
      ) {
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
    const pointerMove = (event: PointerEvent) => {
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
          const drag = {
            x: world.x - tangentGestureStart.point.x,
            y: world.y - tangentGestureStart.point.y,
          };
          const dragLength = Math.hypot(drag.x, drag.y);
          const radial = {
            x: tangentGestureStart.point.x - tangentGestureStart.center.x,
            y: tangentGestureStart.point.y - tangentGestureStart.center.y,
          };
          const radialLength = Math.hypot(radial.x, radial.y);
          if (dragLength > 2 / scene.camera.scale && radialLength > 0) {
            const dragUnit = { x: drag.x / dragLength, y: drag.y / dragLength };
            const radialUnit = {
              x: radial.x / radialLength,
              y: radial.y / radialLength,
            };
            const radialAlignment = Math.abs(
              dragUnit.x * radialUnit.x + dragUnit.y * radialUnit.y,
            );
            const tangentAlignment = Math.abs(
              dragUnit.x * -radialUnit.y + dragUnit.y * radialUnit.x,
            );
            const threshold = Math.cos(Math.PI / 8);
            if (tangentAlignment >= threshold)
              lockedConstraint = {
                type: 'tangent',
                origin: tangentGestureStart.point,
                direction: { x: -radialUnit.y, y: radialUnit.x },
                entityId: tangentGestureStart.entityId,
              };
            else if (radialAlignment >= threshold)
              lockedConstraint = {
                type: 'perpendicular',
                origin: tangentGestureStart.point,
                direction: radialUnit,
                entityId: tangentGestureStart.entityId,
              };
          }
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
      if (constructionGestureStart && activePointer === event.pointerId) {
        const bounds = sceneElement.getBoundingClientRect();
        const currentScreen = {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        };
        const currentWorld = scene.camera.screenToWorld(currentScreen);
        const angle = strokeConstructionAngle(
          constructionGestureStart.point,
          currentWorld,
          3,
          scene.camera.scale,
        );
        if (angle !== null) {
          const extent = viewportDiagonalExtent();
          const preview = constructionLineEntity(
            constructionGestureStart.point,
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
            preview,
            undefined,
            null,
            [],
            -1,
            [],
          );
        }
      }
      const drag = gripDrag;
      if (drag && activePointer === event.pointerId) {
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
          scene.setDocument(drawing);
        }
      }
      const pointDrag = pointsDrag;
      if (pointDrag && activePointer === event.pointerId) {
        const delta = {
          x: cursorPosition.x - pointDrag.start.x,
          y: cursorPosition.y - pointDrag.start.y,
        };
        let changed = false;
        const next = drawing.entities.map((entity) => {
          const group = pointDrag.groups.find(
            (candidate) => candidate.entity.id === entity.id,
          );
          if (!group) return entity;
          const updated = moveEntityPoints(group.entity, group.indices, delta);
          if (updated) {
            changed = true;
            return updated;
          }
          return entity;
        });
        if (changed) {
          drawing.entities = next;
          scene.setDocument(drawing);
        }
      }
      if (
        activePointer === event.pointerId &&
        !panGesture &&
        moved &&
        activeTool === 'select' &&
        !selectDragMoving &&
        pointerStartScreen
      ) {
        const bounds = sceneElement.getBoundingClientRect();
        overlay.drawSelectionRect(pointerStartScreen, {
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top,
        });
      }
    };
    const pointerUp = (event: PointerEvent) => {
      if (activePointer !== event.pointerId) return;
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
          activePointer = null;
          moved = false;
          pointerStartWorld = null;
          pointerStartScreen = null;
          pointerHadDrawingOperation = false;
          pointerStartedDrawingOperation = false;
          selectDragCandidate = false;
          selectDragMoving = false;
          panGesture = false;
          return;
        }
        if (gripDrag) {
          if (serializeDocument(drawing) !== gripDrag.originalContent) {
            recordChangeWithContent(gripDrag.originalContent);
          }
          gripDrag = null;
        } else if (pointsDrag) {
          if (serializeDocument(drawing) !== pointsDrag.originalContent) {
            recordChangeWithContent(pointsDrag.originalContent);
          }
          pointsDrag = null;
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
        } else if (
          ['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(
            activeTool,
          )
        ) {
          if (
            pointerHadDrawingOperation ||
            (pointerStartedDrawingOperation && moved)
          ) {
            placeDrawingPoint(world);
            constructionGuidesSuppressed = true;
            guideSuppressionPosition = { x: event.clientX, y: event.clientY };
          }
        } else if (activeTool === 'select') {
          const additive = event.shiftKey || event.ctrlKey || event.metaKey;
          const labelDimension = moved
            ? null
            : dimensionTextAt(scene.camera.screenToWorld(screen));
          const hit =
            moved && pointerStartScreen
              ? (scene.selectInRectangle(pointerStartScreen, screen, additive),
                null)
              : labelDimension
                ? null
                : scene.selectAt(screen, additive);
          const dimensionId =
            labelDimension ??
            (!moved && !hit
              ? dimensionHitAt(
                  drawing.dimensions,
                  drawing,
                  world,
                  8 / scene.camera.scale,
                )
              : null);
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
            selectedDimensionIds = additive
              ? [...new Set([...selectedDimensionIds, ...inArea])]
              : inArea;
            selectedEntityIds = scene.getSelectedIds();
            selectedPoints = pointsInRectangle(
              pointerStartScreen,
              screen,
              additive,
            );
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
            }
          } else {
            if (!additive) selectedDimensionIds = [];
            selectedEntityIds = scene.getSelectedIds();
            selectedPoints = [];
          }
          const single =
            selectedDimensionIds.length === 1
              ? drawing.dimensions.find(
                  (candidate) => candidate.id === selectedDimensionIds[0],
                )
              : undefined;
          if (single) {
            dimensionTextDraft = single.textOverride ?? '#';
            dimTolUpperDraft = single.toleranceUpper?.toString() ?? '';
            dimTolLowerDraft = single.toleranceLower?.toString() ?? '';
          }
        } else if (!moved && activeTool === 'trim') {
          const hit = scene.selectAt(screen);
          selectedEntityIds = scene.getSelectedIds();
          const trimEntities = trimCandidates();
          const relimit = trimRelimit !== (event.ctrlKey || event.altKey);
          if (
            hit &&
            (hit.type === 'line' ||
              hit.type === 'polyline' ||
              hit.type === 'rectangle')
          ) {
            const trimmed = trimEntityAtPoint(
              hit,
              trimEntities,
              world,
              8 / scene.camera.scale,
              createId,
              relimit ? 'relimit' : 'trim',
            );
            if (trimmed) {
              recordChange();
              drawing.entities = [
                ...drawing.entities.filter((entity) => entity.id !== hit.id),
                ...trimmed,
              ];
              pruneOrphanedHatches();
              pruneOrphanedDimensions();
              scene.clearSelection();
              selectedEntityIds = [];
              scene.setDocument(drawing);
              assistant.clearWakePoints();
            } else if (!relimit && hit.type === 'line') {
              const corners = cornerTrimAtPoint(
                trimEntities,
                world,
                8 / scene.camera.scale,
              );
              if (corners) {
                recordChange();
                const byId = new Map(corners.map((line) => [line.id, line]));
                drawing.entities = drawing.entities.map(
                  (entity) => byId.get(entity.id) ?? entity,
                );
                pruneOrphanedHatches();
                pruneOrphanedDimensions();
                scene.setDocument(drawing);
                assistant.clearWakePoints();
              }
            }
          }
        } else if (
          !moved &&
          (activeTool === 'dimensionLinear' ||
            activeTool === 'dimensionAligned')
        ) {
          if (dimensionPoints.length === 2) {
            const dimension = buildActiveDimension(
              dimensionBuildInput(world, createId()),
            );
            if (dimension) {
              recordChange();
              drawing.dimensions = [...drawing.dimensions, dimension];
              scene.setDocument(drawing);
            }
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
        } else if (!moved && activeTool === 'dimensionRadial') {
          if (dimensionRadialTargetId) {
            const dimension = buildActiveDimension(
              dimensionBuildInput(world, createId()),
            );
            if (dimension) {
              recordChange();
              drawing.dimensions = [...drawing.dimensions, dimension];
              scene.setDocument(drawing);
            }
            dimensionRadialTargetId = null;
          } else {
            const hit = scene.hitAt(screen);
            if (hit && (hit.type === 'circle' || hit.type === 'arc'))
              dimensionRadialTargetId = hit.id;
          }
        } else if (!moved && activeTool === 'dimensionAngular') {
          if (dimensionAngularLines.length === 2) {
            const dimension = buildActiveDimension(
              dimensionBuildInput(world, createId()),
            );
            if (dimension) {
              recordChange();
              drawing.dimensions = [...drawing.dimensions, dimension];
              scene.setDocument(drawing);
            }
            dimensionAngularLines = [];
          } else {
            const hit = scene.hitAt(screen);
            if (
              hit?.type === 'line' &&
              !dimensionAngularLines.includes(hit.id)
            ) {
              if (dimensionAngularLines.length === 1) {
                const first = drawing.entities.find(
                  (
                    entity,
                  ): entity is Extract<
                    import('../core/storage/DocumentSchema').GeometryEntityData,
                    { type: 'line' }
                  > =>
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
        } else if (!moved && activeTool === 'dimensionAuto') {
          if (dimensionAutoStage === 'place') {
            const dimension = buildActiveDimension(
              dimensionBuildInput(world, createId()),
            );
            if (dimension) {
              recordChange();
              drawing.dimensions = [...drawing.dimensions, dimension];
              scene.setDocument(drawing);
            }
            dimensionPoints = [];
            dimensionAnchors = [];
            dimensionRadialTargetId = null;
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
              ): candidate is Extract<
                import('../core/storage/DocumentSchema').GeometryEntityData,
                { type: 'line' }
              > =>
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
              const menuBounds =
                sceneElement.parentElement!.getBoundingClientRect();
              contextMenu = {
                x: Math.max(
                  4,
                  Math.min(
                    event.clientX - menuBounds.left,
                    menuBounds.width - 220,
                  ),
                ),
                y: Math.max(
                  4,
                  Math.min(
                    event.clientY - menuBounds.top,
                    menuBounds.height - 170,
                  ),
                ),
                target: 'dimension',
                dimensionEntityId: entity.id,
                dimensionPoint: { x: world.x, y: world.y },
              };
            }
          }
        }
        snapOverride = null;
        snapOverrideKey = null;
        lockedConstraint = undefined;
        tangentGestureStart = null;
        updateAssistant(event);
      }
      activePointer = null;
      snapOverride = null;
      snapOverrideKey = null;
      lockedConstraint = undefined;
      tangentGestureStart = null;
      constructionGestureStart = null;
      panGesture = false;
      moved = false;
      pointerStartWorld = null;
      pointerStartScreen = null;
      pointerHadDrawingOperation = false;
      pointerStartedDrawingOperation = false;
      selectDragCandidate = false;
      selectDragMoving = false;
    };
    // Interrupted drags (pointercancel/lostpointercapture) must not hang:
    // keep already-applied geometry, record history, drop pending transforms.
    const pointerCancel = (event: PointerEvent) => {
      if (activePointer !== event.pointerId) return;
      if (gripDrag && serializeDocument(drawing) !== gripDrag.originalContent)
        recordChangeWithContent(gripDrag.originalContent);
      if (
        pointsDrag &&
        serializeDocument(drawing) !== pointsDrag.originalContent
      )
        recordChangeWithContent(pointsDrag.originalContent);
      gripDrag = null;
      pointsDrag = null;
      if (transformBasePoint) clearTransformState();
      resetPointerInteraction?.();
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = sceneElement.getBoundingClientRect();
      const deltaModeScale =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
      const factor = Math.exp(-event.deltaY * deltaModeScale * 0.001);
      scene.zoomAt(
        { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
        factor,
      );
      syncGridPattern();
      zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
      updateAssistant(
        new PointerEvent('pointermove', {
          clientX: event.clientX,
          clientY: event.clientY,
        }),
      );
    };
    const keyDown = (event: KeyboardEvent) => {
      globalThis.document.documentElement.classList.add('kb-focus');
      const dialogGates: [boolean, () => void, (() => void)?][] = [
        [settingsOpen, () => (settingsOpen = false)],
        [drawingSettingsOpen, () => (drawingSettingsOpen = false)],
        [keyboardOpen, () => (keyboardOpen = false)],
        [editOpen, () => (editOpen = false)],
        [hatchOpen, () => (hatchOpen = false)],
        [operationOpen, () => (operationOpen = false), applyOperation],
        [selectionMaskOpen, () => (selectionMaskOpen = false)],
      ];
      for (const [isOpen, close, onEnter] of dialogGates) {
        if (!isOpen) continue;
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        } else if (event.key === 'Enter' && onEnter) {
          event.preventDefault();
          onEnter();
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
        if (event.key === ' ') {
          snapOverride = null;
          snapOverrideKey = null;
          event.preventDefault();
          if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
          if (pointerStartedDrawingOperation && lastPointerEvent)
            updateFirstPointFromPointer(lastPointerEvent);
          return;
        }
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
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'z'
      ) {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'y'
      ) {
        event.preventDefault();
        redo();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 's'
      ) {
        event.preventDefault();
        void saveDrawing();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'o'
      ) {
        event.preventDefault();
        void openDrawing();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'n'
      ) {
        event.preventDefault();
        newDrawing();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'b'
      ) {
        event.preventDefault();
        createHatch('solid');
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'h'
      ) {
        event.preventDefault();
        openHatchDialog();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'l'
      ) {
        event.preventDefault();
        layersOpen = !layersOpen;
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        createConstructionAtCursor();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'f'
      ) {
        event.preventDefault();
        fitDrawing();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'i'
      ) {
        event.preventDefault();
        openEditObjects();
        return;
      }
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'a'
      ) {
        event.preventDefault();
        selectAllEntities();
        return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey)) {
        const lower = event.key.toLowerCase();
        if (lower === 'c') {
          event.preventDefault();
          copySelectionToClipboard();
          return;
        }
        if (lower === 'x') {
          event.preventDefault();
          cutSelectionToClipboard();
          return;
        }
        if (lower === 'v') {
          event.preventDefault();
          pasteClipboard();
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
          const index = dimensionTools.indexOf(activeTool as DimensionTool);
          chooseTool(dimensionTools[(index + 1) % dimensionTools.length]!);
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
        selectedEntityIds.length > 0 &&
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
      if (
        !textEntry &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'g'
      ) {
        event.preventDefault();
        if (event.shiftKey) ungroupSelected();
        else groupSelected();
        return;
      }
      if (!textEntry && (event.key === 'Delete' || event.key === 'Backspace')) {
        if (
          (activeTool === 'line' || activeTool === 'polyline') &&
          toolMachine.isActive
        ) {
          event.preventDefault();
          deleteChain();
        } else if (selectedEntityIds.length || selectedDimensionIds.length) {
          event.preventDefault();
          deleteSelected();
        }
        return;
      }
      // Not while typing in HUD/dialog inputs: Escape must not cancel the
      // running operation or clear the selection from a text field.
      if (!textEntry && event.key === 'Escape') {
        event.preventDefault();
        if (fileMenuOpen || helpMenuOpen || layersOpen || contextMenu) {
          fileMenuOpen = false;
          helpMenuOpen = false;
          layersOpen = false;
          contextMenu = null;
          return;
        }
        if (gripDrag) {
          // restore the pre-drag geometry without a history entry
          const drag = gripDrag;
          drawing.entities = drawing.entities.map((entity) =>
            entity.id === drag.entityId ? drag.entity : entity,
          );
          scene.setDocument(drawing);
          gripDrag = null;
        }
        if (pointsDrag) {
          drawing = parseDocument(pointsDrag.originalContent);
          scene.setDocument(drawing);
          pointsDrag = null;
          selectedPoints = [];
        }
        resetPointerInteraction?.();
        contextMenu = null;
        snapOverride = null;
        // Esc cancels the running operation but keeps the tool; when idle it returns to select.
        const cancelling =
          operationActive ||
          toolMachine.isActive ||
          transformBasePoint !== null ||
          dimensionPoints.length > 0 ||
          dimensionRadialTargetId !== null ||
          dimensionAngularLines.length > 0 ||
          dimensionAutoTool !== null ||
          dimensionAutoFirstLineId !== null;
        assistant.reset();
        if (
          cancelling &&
          (activeTool === 'line' || activeTool === 'polyline') &&
          toolMachine.pointCount >= 2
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
          dimensionPoints = [];
          dimensionAnchors = [];
          dimensionRadialTargetId = null;
          dimensionAngularLines = [];
          dimensionAutoTool = null;
          dimensionAutoStage = 'select';
          dimensionAutoFirstLineId = null;
          dimensionAutoIntent = null;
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
          null,
          undefined,
          null,
          selectionGrips(),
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
        (operationActive || isDrawingTool(activeTool) || selectionEditable()) &&
        event.key === 'Tab' &&
        (!formControl || hudInput)
      ) {
        event.preventDefault();
        const fields = [
          ...globalThis.document.querySelectorAll<HTMLInputElement>(
            '.hud-field input',
          ),
        ];
        if (!fields.length) return;
        hudFieldIndex =
          (hudFieldIndex + (event.shiftKey ? fields.length - 1 : 1)) %
          fields.length;
        fields[hudFieldIndex]?.focus();
      } else if (
        (operationActive ||
          isDrawingTool(activeTool) ||
          selectionEditable() ||
          (isDimensionTool(activeTool) && dimensionDistanceReady())) &&
        event.key === 'Enter' &&
        (!formControl || hudInput)
      ) {
        event.preventDefault();
        commitHud(event.ctrlKey || event.altKey);
      } else if (
        (operationActive ||
          isDrawingTool(activeTool) ||
          selectionEditable() ||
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
          primary.value = event.key;
          primary.focus();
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
    sceneElement.addEventListener('pointercancel', pointerCancel);
    sceneElement.addEventListener('lostpointercapture', pointerCancel);
    sceneElement.addEventListener('contextmenu', showCanvasContextMenu);
    sceneElement.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', keyDown);
    const keyUp = (event: KeyboardEvent) => {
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
      if (!target?.closest('.help-menu-wrap')) helpMenuOpen = false;
    };
    const warnUnsavedChanges = (event: BeforeUnloadEvent) => {
      if (isDirty) event.preventDefault();
    };
    window.addEventListener('keyup', keyUp);
    window.addEventListener('pointerdown', closeContextMenu);
    window.addEventListener('beforeunload', warnUnsavedChanges);
    return () => {
      resetPointerInteraction = undefined;
      resizeObserver.disconnect();
      sceneElement.removeEventListener('pointerdown', pointerDown);
      sceneElement.removeEventListener('pointermove', pointerMove);
      sceneElement.removeEventListener('pointerup', pointerUp);
      sceneElement.removeEventListener('pointercancel', pointerCancel);
      sceneElement.removeEventListener('lostpointercapture', pointerCancel);
      sceneElement.removeEventListener('contextmenu', showCanvasContextMenu);
      sceneElement.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('pointerdown', closeContextMenu);
      window.removeEventListener('beforeunload', warnUnsavedChanges);
      if (wakeTimer) clearTimeout(wakeTimer);
      if (statusTimer) clearTimeout(statusTimer);
    };
  });

  const headerActions = {
    toggleFileMenu: () => {
      fileMenuOpen = !fileMenuOpen;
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
    toggleHelp: () => {
      helpMenuOpen = !helpMenuOpen;
    },
    newDrawing: () => newDrawing(),
    openDrawing: () => {
      void openDrawing();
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
    exportSvg: () => {
      void exportDrawingSvg();
    },
    openKeyboardShortcuts: () => openKeyboardShortcuts(),
    openIntro: () => openIntro(),
    undo: () => undo(),
    redo: () => redo(),
    toggleLayers: () => {
      layersOpen = !layersOpen;
    },
  };
  const layerActions = {
    add: () => addLayer(),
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
  const statusActions = {
    fieldInput: (field: string, value: string) => {
      hudValues[field] = value;
      refreshAssistant();
    },
    fieldFocus: (index: number) => {
      hudFieldIndex = index;
    },
    activeLayerChange: (id: string) => setActiveLayer(id),
    toggleGrid: () => {
      gridEnabled = !gridEnabled;
    },
    toggleSnap: () => {
      snapEnabled = !snapEnabled;
      if (!snapEnabled) overlay.clear();
    },
    toggleOrigin: () => {
      showOrigin = !showOrigin;
    },
    zoomOut: () => zoomBy(1 / 1.2),
    zoomIn: () => zoomBy(1.2),
    zoomReset: () => zoomBy(1 / scene.camera.scale),
    fit: fitDrawing,
  };
  let statusInputItems = $derived(
    statusFields.map((field) => ({ field, value: statusFieldValue(field) })),
  );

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
    delete: () => {
      deleteSelected();
      contextMenu = null;
    },
    toFront: () => {
      bringSelectionToFront();
      contextMenu = null;
    },
    toBack: () => {
      sendSelectionToBack();
      contextMenu = null;
    },
    fill: () => {
      createHatch('solid');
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
    operation: (kind: OperationKind) => openOperationDialog(kind),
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
  let contextCanUngroup = $derived(
    selectedEntityIds.some(
      (id) =>
        drawing.entities.find((entity) => entity.id === id)?.groupId !==
        undefined,
    ),
  );
  let contextHasBoundaries = $derived(closedBoundaryIds().length > 0);
  let maskColorOptions = $derived([
    ...new Set(drawing.entities.map((entity) => effectiveEntityColor(entity))),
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
    {helpMenuOpen}
    {layersOpen}
    {currentName}
    {isDirty}
    {canUndo}
    {canRedo}
    actions={headerActions}
  />

  <ToolRail
    {activeTool}
    canTransformSelection={canTransformSelection()}
    language={locale}
    onSelect={chooseTool}
  />

  <section
    class={`drawing-area ${gridVisible ? 'grid-visible' : ''}`}
    style={`--grid-step:${gridStepPx}px;--grid-x:${gridOriginX}px;--grid-y:${gridOriginY}px`}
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
    {#if !introSeen}
      <IntroCard language={locale} onClose={() => (introSeen = true)} />
    {/if}
    {#if activeTool === 'select'}
      <HelpLine
        items={hintItems}
        held={{ shift: heldShift, ctrl: heldCtrl, alt: heldAlt }}
        language={locale}
      />
    {:else if helpStep()}
      <HelpLine
        items={stepHint(helpStep()!, {
          hasLastEntity: lastCreatedEntity !== null,
        })}
        held={{ shift: heldShift, ctrl: heldCtrl, alt: heldAlt }}
        language={locale}
      />
    {/if}
    {#if contextMenu}
      <ContextMenu
        menu={contextMenu}
        dimensionEntity={contextDimensionEntity}
        language={locale}
        selectedEntityCount={selectedEntityIds.length}
        canTransform={canTransformSelection()}
        hasConstructions={contextHasConstructions}
        canUngroup={contextCanUngroup}
        hasClosedBoundaries={contextHasBoundaries}
        actions={contextMenuActions}
      />
    {/if}
    {#if activeTool === 'select' && selectedDimensionIds.length === 1}
      <DimensionTextHud
        language={locale}
        bind:dimensionTextDraft
        bind:dimTolUpperDraft
        bind:dimTolLowerDraft
        onapply={applyDimensionText}
      />
    {/if}
    {#if isDimensionTool(activeTool) || activeTool === 'trim' || activeTool === 'arc'}
      <ToolModesHud
        language={locale}
        {activeTool}
        isDimensionTool={isDimensionTool(activeTool)}
        bind:dimensionRadialMode
        bind:trimRelimit
        {arcCounterClockwise}
        onArcDirectionChange={setArcDirection}
        onChooseTool={chooseTool}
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
    selectionLayerLabel={selectionLayerLabel()}
    language={locale}
    actions={layerActions}
  />
  <StatusBar
    {cursorPosition}
    precision={drawing.precision}
    units={drawing.units}
    {statusMessage}
    items={statusInputItems}
    {activeTool}
    layers={drawing.layers}
    activeLayerId={drawing.activeLayerId}
    {gridEnabled}
    {snapEnabled}
    {showOrigin}
    {zoomPercent}
    language={locale}
    actions={statusActions}
  />
  <HatchDialog
    open={hatchOpen}
    onclose={() => (hatchOpen = false)}
    language={locale}
    bind:hatchPatternId
    bind:hatchSpacing
    bind:hatchAngleDeg
    onapply={applyHatchDialog}
  />
  <ShortcutsDialog
    open={keyboardOpen}
    onclose={() => (keyboardOpen = false)}
    language={locale}
  />
  <EditObjectsDialog
    open={editOpen}
    onclose={() => (editOpen = false)}
    language={locale}
    layers={drawing.layers}
    bind:editLayerId
    bind:editColor
    bind:editLineWidth
    bind:editLineStyle
    onapply={applyEditObjects}
  />
  <OperationDialog
    open={operationOpen}
    onclose={() => (operationOpen = false)}
    language={locale}
    {operationKind}
    titleKey={operationTitleKey(operationKind)}
    {operationError}
    entities={drawing.entities}
    {entityLabel}
    onapply={applyOperation}
    bind:opCountX
    bind:opCountY
    bind:opStepX
    bind:opStepY
    bind:opCount
    bind:opCenterX
    bind:opCenterY
    bind:opTotalAngle
    bind:opRotateObjects
    bind:opDistance
    bind:opPathId
    bind:opPathCount
    bind:opPathStep
    bind:opRotateToPath
  />
  <SelectionMaskDialog
    open={selectionMaskOpen}
    onclose={() => (selectionMaskOpen = false)}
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
    onDefaultLayerStyleChange={(value) => (defaultLayerStyle = value)}
    onClose={() => (settingsOpen = false)}
    onThemeChange={setTheme}
    onLanguageChange={setLanguage}
    onFontSizeChange={(value) => (fontSize = value)}
  />
  <DrawingSettingsDialog
    open={drawingSettingsOpen}
    language={locale}
    units={drawing.units}
    precision={drawing.precision}
    settings={drawingSettings}
    {snapTypes}
    onClose={() => (drawingSettingsOpen = false)}
    onUnitsChange={updateDocumentUnits}
    onPrecisionChange={updateDocumentPrecision}
    onSettingsChange={updateDrawingSettings}
  />
</main>
