<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { createEmptyDocument, dimensionLayerId, GEOMETRY_LAYER_ID, removeLayer, reassignToLayer, reorderLayer } from '../core/layers/LayerManager';
  import { bringToFront, sendToBack } from '../core/entities/zorder';
  import { boundaryLoop, getHatchPattern, HATCH_PATTERNS } from '../core/entities/hatch';
  import type { HatchEntityData } from '../core/storage/DocumentSchema';
  import type { SnaplineDocument, LineStyle } from '../core/storage/DocumentSchema';
  import { SceneCanvas } from '../canvas/SceneCanvas';
  import { OverlayCanvas } from '../canvas/OverlayCanvas';
  import { SnapEngine } from '../core/assistant/SnapEngine';
  import type { SnapType } from '../core/assistant/SnapTypes';
  import { applyGrip, cloneEntities, entityBounds, entityGrips, entityPoints, entityReferencePoint, mirrorEntity, moveEntityPoints, rectangleCorners, rotateEntity, scaleEntity, translateEntity } from '../core/entities/geometry';
  import { copyEntitiesAlongPath, linearDuplicateEntities, offsetEntity, polarDuplicateEntities } from '../core/entities/duplicate';
  import { alignedOffsetDistance, dimensionHitAt, linearOrientationForPlacement, lineIntersection, resolveDimension } from '../core/entities/DimensionGeometry';
  import { DrawingToolMachine, type DrawingTool, type ExactInput } from '../core/tools/DrawingToolMachine';
  import { cornerTrimAtPoint, trimEntityAtPoint } from '../core/tools/trim';
  import type { FileStorageProvider } from '../core/storage/FileStorageProvider';
  import { parseDocument, serializeDocument } from '../core/storage/serialization';
  import { exportDxf, importDxf } from '../core/storage/dxf';
  import { getLocale, setLocale, t, type Locale, type TranslationKey } from '../core/i18n';
  import { evaluateExpression } from '../core/math/expression';
  import { CONSTRUCTION_LAYER_ID, constructionLineEntity, strokeConstructionAngle, parseConstructionAngles } from '../core/assistant/PermanentConstruction';
  import { BUILT_IN_THEMES, DEFAULT_THEME_ID, getBuiltInTheme, parseThemeJson, resolveThemeById, type ResolvedTheme, type ThemeDefinition } from '../core/theme/ThemeDefinition';
  import { loadUserPreferences, saveUserPreferences } from '../adapters/UserPreferences';
  import SettingsDialog from './SettingsDialog.svelte';
  import ToolIcon from './ToolIcon.svelte';

  let { storage }: { storage: FileStorageProvider } = $props();
  const initialPreferences = loadUserPreferences();
  if (initialPreferences.language) setLocale(initialPreferences.language);
  let locale = $state(getLocale());
  function tr(key: TranslationKey): string { void locale; return t(key); }
  let sceneElement: HTMLCanvasElement;
  let overlayElement: HTMLCanvasElement;
  let scene: SceneCanvas;
  let overlay: OverlayCanvas;
  let selection = $state(tr('canvas.nothingSelected'));
  let selectedEntityIds = $state<string[]>([]);
  let selectedGroup = $state(false);
  let zoomPercent = $state('100%');
  let cursorPosition = $state({ x: 0, y: 0 });
  type DimensionTool = 'dimensionLinear' | 'dimensionAligned' | 'dimensionRadial' | 'dimensionAngular';
  type ActiveTool = 'select' | DrawingTool | 'trim' | DimensionTool | 'move' | 'copy' | 'rotate' | 'mirror' | 'scale';
  const transformTools: ActiveTool[] = ['move', 'copy', 'rotate', 'mirror', 'scale'];
  const isTransformTool = (tool: ActiveTool): boolean => transformTools.includes(tool);
  const dimensionTools: DimensionTool[] = ['dimensionLinear', 'dimensionAligned', 'dimensionRadial', 'dimensionAngular'];
  const isDimensionTool = (tool: ActiveTool): tool is DimensionTool => dimensionTools.includes(tool as DimensionTool);
  const drawingTools: DrawingTool[] = ['line', 'polyline', 'rectangle', 'circle', 'arc'];
  const isDrawingTool = (tool: ActiveTool): tool is DrawingTool => drawingTools.includes(tool as DrawingTool);
  let activeTool = $state<ActiveTool>('select');
  let operationActive = $state(false);
  let selectHoverMove = $state(false);
  let transformBasePoint = $state<import('../core/storage/DocumentSchema').Point2D | null>(null);
  let gripDrag = $state<{ entityId: string; index: number; point: import('../core/math/Vector2').Vector2;
    entity: import('../core/storage/DocumentSchema').GeometryEntityData; originalContent: string } | null>(null);
  let arcCounterClockwise = $state(true);
  let lastCreatedEntity = $state<import('../core/storage/DocumentSchema').GeometryEntityData | null>(null);
  let chainEntityIds: string[] = [];
  let selectedPoints = $state<{ entityId: string; index: number }[]>([]);
  let selectedDimensionIds = $state<string[]>([]);
  let dimensionTextDraft = $state('#');
  let dimTolUpperDraft = $state('');
  let dimTolLowerDraft = $state('');
  let trimRelimit = $state(false);
  let pointsDrag = $state<{ groups: { entity: import('../core/storage/DocumentSchema').GeometryEntityData; indices: number[] }[];
    start: import('../core/math/Vector2').Vector2; originalContent: string } | null>(null);
  let clipboardEntities: import('../core/storage/DocumentSchema').GeometryEntityData[] = [];
  let dimensionPoints = $state<import('../core/math/Vector2').Vector2[]>([]);
  let dimensionAnchors = $state<import('../core/storage/DocumentSchema').DimensionAnchorRef[]>([]);
  let dimensionRadialTargetId = $state<string | null>(null);
  let dimensionRadialMode = $state<'radius' | 'diameter'>('radius');
  let dimensionAngularLines = $state<string[]>([]);
  let hudValues = $state<Record<string, string>>({});
  let hudFieldIndex = $state(0);
  let snapEnabled = $state(initialPreferences.snapEnabled ?? true);
  let snapModesOpen = $state(false);
  let snapFilter = $state<Record<SnapType, boolean>>({ intersection: true, endpoint: true, vertex: true, midpoint: true, center: true, quadrant: true, perpendicular: true, tangent: true, align: true, on: true, percent: true, origin: true, grid: true, ...initialPreferences.snapFilter });
  let snapOverride = $state<SnapType | 'none' | null>(null);
  let gridEnabled = $state(initialPreferences.gridEnabled ?? true);
  let gridSpacing = $state(initialPreferences.gridSpacing ?? 10);
  let percentPoint = $state(initialPreferences.percentPoint ?? 50);
  let gridStepPx = $state(20);
  let gridOriginX = $state(0);
  let gridOriginY = $state(0);
  let customThemes = $state<ThemeDefinition[]>(initialPreferences.customThemes ?? []);
  let activeThemeId = $state(initialPreferences.themeId ?? DEFAULT_THEME_ID);
  let fontSize = $state(initialPreferences.fontSize ?? 'standard');
  let allThemes = $derived([...BUILT_IN_THEMES, ...customThemes.map(definition => resolveThemeById(definition.id, customThemes))]);
  let activeTheme = $derived(allThemes.find(theme => theme.id === activeThemeId) ?? getBuiltInTheme(DEFAULT_THEME_ID)!);
  let settingsOpen = $state(false);
  let currentPath = $state<string | undefined>(undefined);
  let currentName = $state<string | undefined>(undefined);
  let statusMessage = $state('');
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  function setStatusMessage(message: string) {
    statusMessage = message;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = message ? setTimeout(() => { statusMessage = ''; statusTimer = undefined; }, 4000) : undefined;
  }
  function clearStatusMessage() {
    if (statusTimer) { clearTimeout(statusTimer); statusTimer = undefined; }
    statusMessage = '';
  }
  let fileMenuOpen = $state(false);
  let helpMenuOpen = $state(false);
  let keyboardDialog: HTMLDialogElement;
  let editDialog: HTMLDialogElement;
  let editLayerId = $state('');
  let editColor = $state('#e2e8f0');
  let editLineWidth = $state(1);
  let editLineStyle = $state<LineStyle>('solid');
  let operationDialog: HTMLDialogElement;
  let hatchDialog: HTMLDialogElement;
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
  let contextMenu = $state<{ x: number; y: number; target: 'canvas' | 'entity' } | null>(null);
  let layersOpen = $state(true);
  let editingLayerId = $state<string | null>(null);
  let layerNameDraft = $state('');
  let layerNameInput = $state<HTMLInputElement>();
  let activeLayer = $derived(drawing.layers.find(layer => layer.id === drawing.activeLayerId) ?? drawing.layers[0]!);
  let canUndo = $state(false);
  let canRedo = $state(false);
  let isDirty = $state(false);
  let undoStack: string[] = [];
  let redoStack: string[] = [];
  let savedContent = '';
  const assistant = new SnapEngine();
  const snapTypes: SnapType[] = ['intersection', 'endpoint', 'vertex', 'midpoint', 'center', 'quadrant', 'perpendicular', 'tangent', 'align', 'on', 'percent', 'origin', 'grid'];
  const toolMachine = new DrawingToolMachine();
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  let constructionGuidesSuppressed = false;
  let guideSuppressionPosition: { x: number; y: number } | null = null;
  let baseAnglesInput = $state(initialPreferences.baseAngles ?? '0;90');
  let additionalAnglesInput = $state(initialPreferences.additionalAngles ?? '45;-45');
  let selectionMaskDialog: HTMLDialogElement;
  let maskTypes = $state<Record<string, boolean>>({ line: true, polyline: true, rectangle: true, circle: true, arc: true });
  let maskLayers = $state<Record<string, boolean>>({});
  let maskColors = $state<Record<string, boolean>>({});
  let selectionMaskActive = $state(false);
  let resetPointerInteraction: (() => void) | undefined;

  function syncHistoryButtons() { canUndo = undoStack.length > 0; canRedo = redoStack.length > 0; }
  function recordChange() {
    undoStack.push(serializeDocument(drawing));
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
    syncHistoryButtons();
    isDirty = true;
  }
  function replaceDrawing(next: SnaplineDocument, resetHistory = false) {
    drawing = next;
    transformBasePoint = null;
    gripDrag = null;
    lastCreatedEntity = null;
    chainEntityIds = [];
    selectedEntityIds = [];
    selectedGroup = false;
    selection = tr('canvas.nothingSelected');
    selectedPoints = [];
    pointsDrag = null;
    selectedDimensionIds = [];
    operationActive = false;
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionRadialTargetId = null;
    dimensionAngularLines = [];
    hudValues = {};
    constructionGuidesSuppressed = false;
    guideSuppressionPosition = null;
    snapOverride = null;
    selectionMaskActive = false;
    scene.setSelectionFilter(null);
    cachedSnapSource = null;
    toolMachine.cancel();
    resetPointerInteraction?.();
    if (isTransformTool(activeTool)) activeTool = 'select';
    scene.clearSelection();
    scene.setDocument(drawing);
    overlay.clear();
    assistant.reset();
    if (resetHistory) {
      undoStack = []; redoStack = []; savedContent = serializeDocument(drawing); isDirty = false;
    }
    syncHistoryButtons();
  }
  function restoreDrawing(content: string) {
    drawing = parseDocument(content);
    scene.setDocument(drawing);
    scene.clearSelection();
    selectedEntityIds = [];
    selectedGroup = false;
    selection = tr('canvas.nothingSelected');
    transformBasePoint = null;
    gripDrag = null;
    lastCreatedEntity = null;
    chainEntityIds = [];
    selectedPoints = [];
    pointsDrag = null;
    selectedDimensionIds = [];
    operationActive = false;
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionRadialTargetId = null;
    dimensionAngularLines = [];
    hudValues = {};
    constructionGuidesSuppressed = false;
    guideSuppressionPosition = null;
    snapOverride = null;
    selectionMaskActive = false;
    scene.setSelectionFilter(null);
    cachedSnapSource = null;
    toolMachine.cancel();
    if (isTransformTool(activeTool)) activeTool = 'select';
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
  function updateLayer(id: string, changes: Partial<import('../core/storage/DocumentSchema').LayerData>) {
    const target = drawing.layers.find(layer => layer.id === id);
    if (!target || !Object.entries(changes).some(([key, value]) => target[key as keyof typeof target] !== value)) return;
    recordChange();
    drawing.layers = drawing.layers.map(layer => layer.id === id ? { ...layer, ...changes } : layer);
    if (id === drawing.activeLayerId && changes.locked) {
      const unlocked = drawing.layers.find(layer => !layer.locked && layer.visible);
      if (unlocked) drawing.activeLayerId = unlocked.id;
    }
    if (id === drawing.activeLayerId && changes.visible === false) {
      const visible = drawing.layers.find(layer => !layer.locked && layer.visible);
      if (visible) drawing.activeLayerId = visible.id;
    }
    scene.setDocument(drawing);
    scene.setSelectedIds(scene.getSelectedIds());
    syncSelectionFromScene();
  }
  async function beginLayerRename(event: MouseEvent, layer: import('../core/storage/DocumentSchema').LayerData) {
    event.stopPropagation();
    editingLayerId = layer.id;
    layerNameDraft = layer.name;
    await tick();
    layerNameInput?.focus();
    layerNameInput?.select();
  }
  function finishLayerRename(layer: import('../core/storage/DocumentSchema').LayerData, commit: boolean) {
    const name = layerNameDraft.trim();
    if (commit && name && name !== layer.name) updateLayer(layer.id, { name });
    editingLayerId = null;
  }
  function setActiveLayer(id: string) {
    const target = drawing.layers.find(layer => layer.id === id);
    if (id === drawing.activeLayerId || !target || target.locked || !target.visible) return;
    recordChange();
    drawing.activeLayerId = id;
    scene.setDocument(drawing);
  }
  function addLayer() {
    const id = createId();
    const layer = { id, name: `${tr('layers.defaultName')} ${drawing.layers.length + 1}`, color: '#e2e8f0', lineWidth: 1, lineStyle: 'solid' as const, visible: true, locked: false };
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
    const target = drawing.layers.find(layer => layer.id === layerId);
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
  function selectionLayerLabel(): string {
    const layerIds = new Set<string>();
    for (const id of selectedEntityIds) {
      const entity = drawing.entities.find(candidate => candidate.id === id);
      if (entity) layerIds.add(entity.layerId);
    }
    for (const id of selectedDimensionIds) {
      const dimension = drawing.dimensions.find(candidate => candidate.id === id);
      if (dimension) layerIds.add(dimension.layerId);
    }
    if (layerIds.size === 0) return '—';
    if (layerIds.size > 1) return tr('layers.mixed');
    return drawing.layers.find(layer => layer.id === [...layerIds][0]!)?.name ?? '—';
  }

  function bringSelectionToFront() {
    if (selectedEntityIds.length === 0 && selectedDimensionIds.length === 0) return;
    recordChange();
    drawing.entities = bringToFront(drawing.entities, new Set(selectedEntityIds));
    drawing.dimensions = bringToFront(drawing.dimensions, new Set(selectedDimensionIds));
    scene.setDocument(drawing);
  }
  function sendSelectionToBack() {
    if (selectedEntityIds.length === 0 && selectedDimensionIds.length === 0) return;
    recordChange();
    drawing.entities = sendToBack(drawing.entities, new Set(selectedEntityIds));
    drawing.dimensions = sendToBack(drawing.dimensions, new Set(selectedDimensionIds));
    scene.setDocument(drawing);
  }
  function moveLayer(id: string, offset: -1 | 1) {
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
    if (wakeTimer) { clearTimeout(wakeTimer); wakeTimer = undefined; }
    constructionGuidesSuppressed = false;
    guideSuppressionPosition = null;
    operationActive = false;
    transformBasePoint = null;
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionRadialTargetId = null;
    dimensionAngularLines = [];
    hudValues = {};
    snapOverride = null;
    if (['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(tool)) toolMachine.setTool(tool as DrawingTool);
    toolMachine.cancel();
    if (scene && overlay) overlay.drawAssistant(scene.camera, [], [], null, null, null, undefined, null, selectionGrips());
  }

  function createId() { return globalThis.crypto?.randomUUID?.() ?? `entity-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  function canTransformSelection(): boolean {
    return selectedEntityIds.length > 0 && selectedEntityIds.every(id => {
      const entity = drawing.entities.find(candidate => candidate.id === id);
      const layer = drawing.layers.find(candidate => candidate.id === entity?.layerId);
      return !!entity && !!layer?.visible && !layer.locked;
    });
  }

  function parsedBaseAngles(): number[] {
    return parseConstructionAngles(baseAnglesInput) ?? [0, Math.PI / 2];
  }
  function parsedAdditionalAngles(): number[] {
    return parseConstructionAngles(additionalAnglesInput) ?? [Math.PI / 4, -Math.PI / 4];
  }
  function viewportDiagonalExtent(): number {
    const { width, height } = scene.camera.viewportSize;
    return Math.hypot(width, height) / scene.camera.scale;
  }
  function ensureConstructionLayer(): void {
    if (!drawing.layers.some(layer => layer.id === CONSTRUCTION_LAYER_ID)) {
      drawing.layers = [...drawing.layers, {
        id: CONSTRUCTION_LAYER_ID, name: tr('shortcuts.construction'), color: '#66d9bd',
        lineWidth: 1, lineStyle: 'center', visible: true, locked: true,
      }];
    }
  }
  function addConstructionLine(point: { x: number; y: number }, angleRadians: number): void {
    recordChange();
    ensureConstructionLayer();
    const entity = constructionLineEntity(point, angleRadians, viewportDiagonalExtent(), CONSTRUCTION_LAYER_ID, createId());
    drawing.entities = [...drawing.entities, entity];
    scene.setDocument(drawing);
  }
  function createConstructionAtCursor(): void {
    const point = { ...cursorPosition };
    recordChange();
    ensureConstructionLayer();
    const extent = viewportDiagonalExtent();
    const entities = parsedBaseAngles().map(angle =>
      constructionLineEntity(point, angle, extent, CONSTRUCTION_LAYER_ID, createId()));
    drawing.entities = [...drawing.entities, ...entities];
    scene.setDocument(drawing);
  }
  function deleteConstructions(): void {
    if (!drawing.entities.some(entity => entity.layerId === CONSTRUCTION_LAYER_ID)) return;
    recordChange();
    drawing.entities = drawing.entities.filter(entity => entity.layerId !== CONSTRUCTION_LAYER_ID);
    pruneOrphanedHatches();
    pruneOrphanedDimensions();
    selectedEntityIds = selectedEntityIds.filter(id => {
      const entity = drawing.entities.find(candidate => candidate.id === id);
      return !!entity && entity.layerId !== CONSTRUCTION_LAYER_ID;
    });
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
  }
  function effectiveEntityColor(entity: import('../core/storage/DocumentSchema').GeometryEntityData): string {
    const layer = drawing.layers.find(candidate => candidate.id === entity.layerId);
    return entity.color && entity.color !== 'BY_LAYER' ? entity.color : layer?.color ?? '#e2e8f0';
  }
  function selectionMaskPredicate(): ((entity: import('../core/storage/DocumentSchema').GeometryEntityData) => boolean) | null {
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
    selectedEntityIds = selectedEntityIds.filter(id => {
      const entity = drawing.entities.find(candidate => candidate.id === id);
      return !!entity && (!predicate || predicate(entity));
    });
    selectedPoints = [];
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    cachedSnapSource = null;
    selectionMaskDialog?.close();
  }
  function clearSelectionMask(): void {
    selectionMaskActive = false;
    scene.setSelectionFilter(null);
    cachedSnapSource = null;
    selectionMaskDialog?.close();
  }
  function openSelectionMaskDialog(): void {
    contextMenu = null;
    const layerIds = new Set(drawing.layers.map(layer => layer.id));
    maskLayers = Object.fromEntries([...layerIds].map(id => [id, maskLayers[id] !== false]));
    const colors = new Set(drawing.entities.map(entity => effectiveEntityColor(entity)));
    maskColors = Object.fromEntries([...colors].map(color => [color, maskColors[color] !== false]));
    selectionMaskDialog?.showModal();
  }

  function syncSelectionFromScene() {
    selectedEntityIds = scene.getSelectedIds();
    selectedPoints = [];
    selectedDimensionIds = selectedDimensionIds.filter(id => {
      const dimension = drawing.dimensions.find(candidate => candidate.id === id);
      const layer = drawing.layers.find(candidate => candidate.id === dimension?.layerId);
      return !!dimension && !!layer?.visible && !layer.locked && (dimension.lineStyle ?? layer.lineStyle) !== 'hidden';
    });
    selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
    const selected = selectedEntityIds.length === 1
      ? drawing.entities.find(candidate => candidate.id === selectedEntityIds[0])
      : undefined;
    const selectedDimension = selectedEntityIds.length === 0 && selectedDimensionIds.length === 1
      ? drawing.dimensions.find(candidate => candidate.id === selectedDimensionIds[0])
      : undefined;
    selection = selectedEntityIds.length > 1
      ? `${selectedEntityIds.length} ${tr('menu.selected')}`
      : selected
        ? `${entityLabel(selected.type)} · ${selected.id}`
        : selectedDimension
          ? `${tr('canvas.dimension')} · ${selectedDimension.id}`
          : selectedDimensionIds.length > 1
            ? `${selectedDimensionIds.length} ${tr('menu.selected')}`
            : tr('canvas.nothingSelected');
  }

  function selectAllEntities() {
    const predicate = selectionMaskPredicate();
    const selectableIds = drawing.entities
      .filter(entity => {
        const layer = drawing.layers.find(candidate => candidate.id === entity.layerId);
        return !!layer?.visible && !layer.locked && (!predicate || predicate(entity));
      })
      .map(entity => entity.id);
    scene.setSelectedIds(selectableIds);
    selectedDimensionIds = [];
    selectedPoints = [];
    syncSelectionFromScene();
  }

  function clearTransformState() {
    transformBasePoint = null;
    operationActive = false;
    hudValues = {};
    assistant.clearWakePoints();
    overlay.drawAssistant(scene.camera, [], [], null, null, null, undefined, null, selectionGrips());
  }

  function transformSelectedTo(target: import('../core/storage/DocumentSchema').Point2D, copyMode = activeTool === 'copy') {
    if (!transformBasePoint || !canTransformSelection()) { clearTransformState(); return; }
    const delta = { x: target.x - transformBasePoint.x, y: target.y - transformBasePoint.y };
    if (Math.hypot(delta.x, delta.y) < 1e-10) { clearTransformState(); return; }
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter(entity => ids.has(entity.id));
    recordChange();
    if (copyMode) {
      const copies = cloneEntities(selected, delta, createId);
      drawing.entities = [...drawing.entities, ...copies];
      selectedEntityIds = copies.map(entity => entity.id);
      selectedDimensionIds = [];
      selectedPoints = [];
      scene.setDocument(drawing);
      scene.setSelectedIds(selectedEntityIds);
    } else {
      drawing.entities = drawing.entities.map(entity => ids.has(entity.id) ? translateEntity(entity, delta) : entity);
      scene.setDocument(drawing);
    }
    selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
    selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : `${entityLabel(selected[0]!.type)} · ${selectedEntityIds[0]}`;
    syncSelectionFromScene();
    clearTransformState();
  }

  // Shared commit for rotate/mirror/scale: replace in place or append clones (fresh IDs, remapped groups).
  function applyEntityTransform(transform: (entity: import('../core/storage/DocumentSchema').GeometryEntityData) => import('../core/storage/DocumentSchema').GeometryEntityData, copyMode: boolean) {
    if (!canTransformSelection()) { clearTransformState(); return; }
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter(entity => ids.has(entity.id));
    recordChange();
    if (copyMode) {
      const copies = cloneEntities(selected, { x: 0, y: 0 }, createId).map(transform);
      drawing.entities = [...drawing.entities, ...copies];
      selectedEntityIds = copies.map(entity => entity.id);
      selectedDimensionIds = [];
      selectedPoints = [];
      scene.setDocument(drawing);
      scene.setSelectedIds(selectedEntityIds);
    } else {
      drawing.entities = drawing.entities.map(entity => ids.has(entity.id) ? transform(entity) : entity);
      scene.setDocument(drawing);
    }
    selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
    selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : `${entityLabel(selected[0]!.type)} · ${selectedEntityIds[0]}`;
    syncSelectionFromScene();
    clearTransformState();
  }

  // Pointer commit for rotate (direction click = angle from base point) and mirror (second axis point).
  function commitPointerTransform(target: import('../core/math/Vector2').Vector2, copyModifier: boolean) {
    if (!transformBasePoint || !canTransformSelection()) { clearTransformState(); return; }
    const base = transformBasePoint;
    if (activeTool === 'rotate') {
      const radians = Math.atan2(target.y - base.y, target.x - base.x);
      if (Math.abs(radians) < 1e-10) { clearTransformState(); return; }
      applyEntityTransform(entity => rotateEntity(entity, base, radians), copyModifier);
    } else if (activeTool === 'mirror') {
      if (Math.hypot(target.x - base.x, target.y - base.y) < 1e-10) { clearTransformState(); return; }
      applyEntityTransform(entity => mirrorEntity(entity, base, target), copyModifier);
    } else {
      clearTransformState();
    }
  }

  // Overlay preview for an active transform; move/copy/select-drag keep the translate preview.
  function transformPreview(target: import('../core/math/Vector2').Vector2) {
    if (!transformBasePoint) return null;
    const base = transformBasePoint;
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter(entity => ids.has(entity.id));
    if (activeTool === 'rotate') {
      const radians = Math.atan2(target.y - base.y, target.x - base.x);
      return selected.map(entity => rotateEntity(entity, base, radians));
    }
    if (activeTool === 'mirror') {
      if (Math.hypot(target.x - base.x, target.y - base.y) < 1e-10) return selected;
      return selected.map(entity => mirrorEntity(entity, base, target));
    }
    if (activeTool === 'scale') return null; // scale commits via HUD factor only
    return selected.map(entity => translateEntity(entity, { x: target.x - base.x, y: target.y - base.y }));
  }

  function activeInputFields(): readonly string[] {
    if (activeTool === 'select' || activeTool === 'mirror') return [];
    if (activeTool === 'move' || activeTool === 'copy') return transformBasePoint ? ['x', 'y'] : [];
    if (activeTool === 'rotate') return transformBasePoint ? ['angle'] : [];
    if (activeTool === 'scale') return transformBasePoint ? ['factor'] : [];
    if (isDrawingTool(activeTool) && !toolMachine.isActive) return ['x', 'y'];
    return toolMachine.inputFields;
  }

  function selectionGrips() {
    if (activeTool !== 'select' || selectedEntityIds.length !== 1) return [];
    const entity = drawing.entities.find(candidate => candidate.id === selectedEntityIds[0]);
    return entity ? entityGrips(entity) : [];
  }

  function selectedPointPositions() {
    return selectedPoints.flatMap(selected => {
      const entity = drawing.entities.find(candidate => candidate.id === selected.entityId);
      if (!entity) return [];
      const match = entityPoints(entity).find(point => point.index === selected.index);
      return match ? [match.point] : [];
    });
  }

  function pointsInRectangle(start: { x: number; y: number }, end: { x: number; y: number }, additive: boolean) {
    const a = scene.camera.screenToWorld(start), b = scene.camera.screenToWorld(end);
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
    const found = additive ? [...selectedPoints] : [];
    const predicate = selectionMaskPredicate();
    for (const entity of drawing.entities) {
      const layer = drawing.layers.find(candidate => candidate.id === entity.layerId);
      if (!layer?.visible || layer.locked || (predicate && !predicate(entity))) continue;
      for (const { index, point } of entityPoints(entity)) {
        if (point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY && !found.some(selected => selected.entityId === entity.id && selected.index === index)) {
          found.push({ entityId: entity.id, index });
        }
      }
    }
    return found;
  }

  function drawingHintKey(): TranslationKey {
    const count = toolMachine.pointCount;
    if (activeTool === 'line' || activeTool === 'polyline') return count === 0 ? 'hints.lineStart' : 'hints.lineNext';
    if (activeTool === 'rectangle') return count === 0 ? 'hints.rectStart' : 'hints.rectEnd';
    if (activeTool === 'circle') return count === 0 ? 'hints.circleCenter' : 'hints.circleRadius';
    return count === 0 ? 'hints.arcCenter' : count === 1 ? 'hints.arcStart' : 'hints.arcEnd';
  }

  function setArcDirection(counterClockwise: boolean) {
    arcCounterClockwise = counterClockwise;
    toolMachine.setArcDirection(counterClockwise);
  }

  function dimensionDistanceReady(): boolean {
    if (activeTool === 'dimensionLinear' || activeTool === 'dimensionAligned') return dimensionPoints.length === 2 && dimensionAnchors.length === 2;
    if (activeTool === 'dimensionRadial') return dimensionRadialTargetId !== null;
    if (activeTool === 'dimensionAngular') return dimensionAngularLines.length === 2;
    return false;
  }

  function commitDimensionDistance(): void {
    const raw = hudValues.distance?.trim();
    if (!raw) return;
    const value = evaluateExpression(raw, drawing.units);
    if (value === null) { setStatusMessage(tr('statusMessage.invalidInput')); return; }
    const dimension = buildActiveDimension(cursorPosition, createId(), value);
    if (!dimension) return;
    recordChange();
    drawing.dimensions = [...drawing.dimensions, dimension];
    scene.setDocument(drawing);
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionRadialTargetId = null;
    dimensionAngularLines = [];
    hudValues = {};
  }

  function copySelectionToClipboard() {
    if (!selectedEntityIds.length) return;
    const ids = new Set(selectedEntityIds);
    clipboardEntities = drawing.entities.filter(entity => ids.has(entity.id)).map(entity => structuredClone(entity));
  }

  function cutSelectionToClipboard() {
    if (!canTransformSelection()) return;
    copySelectionToClipboard();
    deleteSelected();
  }

  function pasteClipboard() {
    if (!clipboardEntities.length) return;
    const bounds = clipboardEntities.map(entityBounds).reduce((acc, b) => ({
      minX: Math.min(acc.minX, b.minX), minY: Math.min(acc.minY, b.minY),
      maxX: Math.max(acc.maxX, b.maxX), maxY: Math.max(acc.maxY, b.maxY),
    }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
    const { width, height } = scene.camera.viewportSize;
    const target = scene.camera.screenToWorld({ x: width / 2, y: height / 2 });
    const delta = { x: target.x - (bounds.minX + bounds.maxX) / 2, y: target.y - (bounds.minY + bounds.maxY) / 2 };
    const layerIds = new Set(drawing.layers.map(layer => layer.id));
    const pasted = cloneEntities(clipboardEntities, delta, createId, layerId => layerIds.has(layerId) ? layerId : drawing.activeLayerId);
    recordChange();
    drawing.entities = [...drawing.entities, ...pasted];
    selectedEntityIds = pasted.map(entity => entity.id);
    selectedDimensionIds = [];
    selectedPoints = [];
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
  }

  // shortcut: fixed 1-unit nudge (doubled with Ctrl), add configurable preference when settings UI exists
  function nudgeSelected(dx: number, dy: number) {
    if (!canTransformSelection()) return;
    const ids = new Set(selectedEntityIds);
    recordChange();
    drawing.entities = drawing.entities.map(entity => ids.has(entity.id) ? translateEntity(entity, { x: dx, y: dy }) : entity);
    scene.setDocument(drawing);
  }
  function groupSelected() {
    if (selectedEntityIds.length < 2) return;
    const ids = new Set(selectedEntityIds);
    const groupId = createId();
    recordChange();
    drawing.entities = drawing.entities.map(entity => ids.has(entity.id) ? { ...entity, groupId } : entity);
    selectedGroup = true;
    scene.setDocument(drawing);
  }

  function ungroupSelected() {
    const ids = new Set(selectedEntityIds);
    if (!drawing.entities.some(entity => ids.has(entity.id) && entity.groupId)) return;
    recordChange();
    drawing.entities = drawing.entities.map(entity => ids.has(entity.id) ? { ...entity, groupId: undefined } : entity);
    selectedGroup = false;
    scene.setDocument(drawing);
  }

  function applyDimensionText() {
    const id = selectedDimensionIds[0];
    if (!id || !drawing.dimensions.some(dimension => dimension.id === id)) return;
    recordChange();
    const parseTolerance = (raw: string): number | undefined => {
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      return evaluateExpression(trimmed, drawing.units) ?? undefined;
    };
    drawing.dimensions = drawing.dimensions.map(dimension => dimension.id === id ? {
      ...dimension,
      textOverride: dimensionTextDraft === '' ? undefined : dimensionTextDraft,
      toleranceUpper: parseTolerance(dimTolUpperDraft),
      toleranceLower: parseTolerance(dimTolLowerDraft),
    } : dimension);
    scene.setDocument(drawing);
  }

  function pruneOrphanedHatches() {
    if (!drawing.hatches) return;
    const entityIds = new Set(drawing.entities.map(entity => entity.id));
    drawing.hatches = drawing.hatches.filter(hatch => hatch.boundaries.every(id => entityIds.has(id)));
  }
  function pruneOrphanedDimensions() {
    const entityIds = new Set(drawing.entities.map(entity => entity.id));
    drawing.dimensions = drawing.dimensions.filter(dimension => {
      if (dimension.type === 'dimension_radial') return entityIds.has(dimension.targetEntityId);
      if (dimension.type === 'dimension_angular') return entityIds.has(dimension.line1EntityId) && entityIds.has(dimension.line2EntityId);
      return true;
    });
  }
  function deleteSelected() {
    if (!selectedEntityIds.length && !selectedDimensionIds.length) return;
    const ids = new Set(selectedEntityIds);
    recordChange();
    drawing.entities = drawing.entities.filter(entity => !ids.has(entity.id));
    pruneOrphanedHatches();
    pruneOrphanedDimensions();
    if (selectedDimensionIds.length) {
      const dimensionIds = new Set(selectedDimensionIds);
      drawing.dimensions = drawing.dimensions.filter(dimension => !dimensionIds.has(dimension.id));
    }
    scene.clearSelection();
    scene.setDocument(drawing);
    selectedEntityIds = [];
    selectedDimensionIds = [];
    selectedPoints = [];
    selectedGroup = false;
    selection = tr('canvas.nothingSelected');
  }

  function showCanvasContextMenu(event: MouseEvent) {
    event.preventDefault();
    const canvasBounds = sceneElement.getBoundingClientRect();
    const screenPoint = { x: event.clientX - canvasBounds.left, y: event.clientY - canvasBounds.top };
    const hit = scene.hitAt(screenPoint);
    if (hit && !scene.getSelectedIds().includes(hit.id)) scene.selectAt(screenPoint);
    selectedEntityIds = scene.getSelectedIds();
    if (hit) {
      selectedDimensionIds = [];
      selectedPoints = [];
    }
    selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
    selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : hit ? `${entityLabel(hit.type)} · ${hit.id}` : selectedEntityIds.length === 0 ? tr('canvas.nothingSelected') : selection;
    const bounds = sceneElement.parentElement!.getBoundingClientRect();
    const menuHeight = hit ? 560 : selectedEntityIds.length > 0 ? 900 : 450;
    contextMenu = {
      x: Math.max(4, Math.min(event.clientX - bounds.left, bounds.width - 220)),
      y: Math.max(4, Math.min(event.clientY - bounds.top, bounds.height - menuHeight)),
      target: hit ? 'entity' : 'canvas',
    };
  }

  function openKeyboardShortcuts() {
    helpMenuOpen = false;
    keyboardDialog?.showModal();
  }

  function openEditObjects() {
    const entity = drawing.entities.find(candidate => candidate.id === selectedEntityIds[0]);
    if (!entity) return;
    const layer = drawing.layers.find(candidate => candidate.id === entity.layerId);
    editLayerId = entity.layerId;
    editColor = entity.color ?? layer?.color ?? '#e2e8f0';
    editLineWidth = entity.lineWidth ?? layer?.lineWidth ?? 1;
    editLineStyle = entity.lineStyle ?? layer?.lineStyle ?? 'solid';
    editDialog?.showModal();
  }

  function applyEditObjects() {
    if (!selectedEntityIds.length) return;
    const ids = new Set(selectedEntityIds);
    recordChange();
    drawing.entities = drawing.entities.map(entity => ids.has(entity.id) ? {
      ...entity,
      layerId: drawing.layers.some(layer => layer.id === editLayerId) ? editLayerId : entity.layerId,
      color: editColor,
      lineWidth: Math.max(0.1, Number(editLineWidth) || 0.1),
      lineStyle: editLineStyle,
    } : entity);
    scene.setDocument(drawing);
  }

  function entityLabel(type: import('../core/storage/DocumentSchema').GeometryEntityData['type']) {
    return tr(`tools.${type}` as TranslationKey);
  }

  function operationTitleKey(kind: OperationKind): TranslationKey {
    return { linear: 'tools.duplicateLinear', polar: 'tools.duplicatePolar', offset: 'tools.offset', path: 'tools.copyPath' }[kind];
  }

  function closedBoundaryIds(): string[] {
    return selectedEntityIds.filter(id => {
      const entity = drawing.entities.find(candidate => candidate.id === id);
      return !!entity && boundaryLoop(entity) !== null;
    });
  }
  function createHatch(kind: 'pattern' | 'solid', patternId = 'lines-45', spacing = 2, angleDeg = 45) {
    const boundaries = closedBoundaryIds();
    if (boundaries.length === 0) { setStatusMessage(tr('statusMessage.selectClosedBoundaries')); return; }
    const pattern = getHatchPattern(patternId) ?? HATCH_PATTERNS[0]!;
    recordChange();
    const hatch: HatchEntityData = {
      id: createId(), type: 'hatch', kind, pattern: pattern.id,
      spacing: kind === 'solid' ? pattern.spacing : spacing,
      angle: kind === 'solid' ? pattern.angle : angleDeg * Math.PI / 180,
      layerId: drawing.activeLayerId, boundaries,
    };
    drawing.hatches = [...(drawing.hatches ?? []), hatch];
    scene.setDocument(drawing);
  }
  function openHatchDialog() {
    if (closedBoundaryIds().length === 0) { setStatusMessage(tr('statusMessage.selectClosedBoundaries')); return; }
    hatchDialog?.showModal();
  }
  function applyHatchDialog() {
    createHatch('pattern', hatchPatternId, hatchSpacing, hatchAngleDeg);
    hatchDialog?.close();
  }
  function openOperationDialog(kind: OperationKind) {
    if (!canTransformSelection()) return;
    contextMenu = null;
    operationKind = kind;
    operationError = false;
    if (kind === 'polar') {
      const ids = new Set(selectedEntityIds);
      const selected = drawing.entities.filter(entity => ids.has(entity.id));
      if (selected.length) {
        const bounds = selected.map(entityBounds).reduce((acc, b) => ({
          minX: Math.min(acc.minX, b.minX), minY: Math.min(acc.minY, b.minY),
          maxX: Math.max(acc.maxX, b.maxX), maxY: Math.max(acc.maxY, b.maxY),
        }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
        opCenterX = Number(((bounds.minX + bounds.maxX) / 2).toFixed(drawing.precision));
        opCenterY = Number(((bounds.minY + bounds.maxY) / 2).toFixed(drawing.precision));
      }
    }
    if (kind === 'path') {
      opPathId = drawing.entities.find(entity => entity.type === 'line' || entity.type === 'polyline')?.id ?? '';
    }
    operationDialog?.showModal();
  }

  function applyOperation() {
    operationError = false;
    if (!canTransformSelection()) { operationDialog.close(); return; }
    const ids = new Set(selectedEntityIds);
    const selected = drawing.entities.filter(entity => ids.has(entity.id));
    if (!selected.length) { operationDialog.close(); return; }
    let copies: import('../core/storage/DocumentSchema').GeometryEntityData[] = [];
    if (operationKind === 'linear') {
      const countX = Math.floor(opCountX), countY = Math.floor(opCountY);
      if (!Number.isFinite(countX) || !Number.isFinite(countY) || countX < 1 || countY < 1 || !Number.isFinite(opStepX) || !Number.isFinite(opStepY)) { operationError = true; return; }
      copies = linearDuplicateEntities(selected, countX, countY, opStepX, opStepY, createId);
    } else if (operationKind === 'polar') {
      const count = Math.floor(opCount);
      if (!Number.isFinite(count) || count < 2 || !Number.isFinite(opCenterX) || !Number.isFinite(opCenterY) || !Number.isFinite(opTotalAngle)) { operationError = true; return; }
      copies = polarDuplicateEntities(selected, { x: opCenterX, y: opCenterY }, count, opTotalAngle * Math.PI / 180, opRotateObjects, createId);
    } else if (operationKind === 'offset') {
      if (!Number.isFinite(opDistance)) { operationError = true; return; }
      const offset = cloneEntities(selected, { x: 0, y: 0 }, createId).map(entity => offsetEntity(entity, opDistance));
      if (offset.some(entity => entity === null)) { operationError = true; return; }
      copies = offset as import('../core/storage/DocumentSchema').GeometryEntityData[];
    } else {
      const path = drawing.entities.find((entity): entity is Extract<import('../core/storage/DocumentSchema').GeometryEntityData, { type: 'line' | 'polyline' }> => entity.id === opPathId && (entity.type === 'line' || entity.type === 'polyline'));
      const count = Math.floor(opPathCount);
      if (!path || !Number.isFinite(count) || count < 2 || !Number.isFinite(opPathStep) || opPathStep <= 0) { operationError = true; return; }
      copies = copyEntitiesAlongPath(selected, path, count, opPathStep, opRotateToPath, createId) ?? [];
      if (copies.length !== (count - 1) * selected.length) { operationError = true; return; }
    }
    if (!copies.length) { operationDialog.close(); return; }
    recordChange();
    drawing.entities = [...drawing.entities, ...copies];
    selectedEntityIds = copies.map(entity => entity.id);
    selectedDimensionIds = [];
    selectedPoints = [];
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    operationDialog.close();
  }

  function setLanguage(next: Locale) {
    locale = next;
    setLocale(next);
    clearStatusMessage();
    if (selectedEntityIds.length === 0) selection = tr('canvas.nothingSelected');
    else if (selectedEntityIds.length > 1) selection = `${selectedEntityIds.length} ${tr('menu.selected')}`;
    else {
      const selected = drawing.entities.find(entity => entity.id === selectedEntityIds[0]);
      if (selected) selection = `${entityLabel(selected.type)} · ${selected.id}`;
    }
  }

  function makeDimensionAnchor(point: { x: number; y: number }, snap: import('../core/assistant/SnapTypes').SnapResult | null) {
    const entityId = snap?.entityIds?.[0];
    const entity = drawing.entities.find(candidate => candidate.id === entityId);
    if (!entity || !snap) return { entityId: '', anchorType: 'endpoint_start' as const, fallbackPoint: { ...point } };
    if (snap.type === 'center') return { entityId, anchorType: 'center' as const, fallbackPoint: { ...point } };
    if (snap.type === 'midpoint') {
      if (entity.type === 'rectangle') {
        const corners = rectangleCorners(entity.origin, entity.width, entity.height, entity.rotation);
        const segmentIndex = corners.reduce((best, corner, index) => {
          const next = corners[(index + 1) % corners.length]!;
          const current = Math.hypot((corner.x + next.x) / 2 - point.x, (corner.y + next.y) / 2 - point.y);
          const bestStart = corners[best]!, bestEnd = corners[(best + 1) % corners.length]!;
          const previous = Math.hypot((bestStart.x + bestEnd.x) / 2 - point.x, (bestStart.y + bestEnd.y) / 2 - point.y);
          return current < previous ? index : best;
        }, 0);
        return { entityId, anchorType: 'midpoint' as const, segmentIndex, fallbackPoint: { ...point } };
      }
      if (entity.type === 'polyline' && entity.vertices.length > 1) {
        const segmentCount = entity.vertices.length - 1 + (entity.closed ? 1 : 0);
        const segmentIndex = Array.from({ length: segmentCount }, (_, index) => index).reduce((best, index) => {
          const vertex = entity.vertices[index]!;
          const next = entity.vertices[(index + 1) % entity.vertices.length]!;
          const current = Math.hypot((vertex.x + next.x) / 2 - point.x, (vertex.y + next.y) / 2 - point.y);
          const bestStart = entity.vertices[best]!, bestEnd = entity.vertices[(best + 1) % entity.vertices.length]!;
          const previous = Math.hypot((bestStart.x + bestEnd.x) / 2 - point.x, (bestStart.y + bestEnd.y) / 2 - point.y);
          return current < previous ? index : best;
        }, 0);
        return { entityId, anchorType: 'midpoint' as const, segmentIndex, fallbackPoint: { ...point } };
      }
      return { entityId, anchorType: 'midpoint' as const, fallbackPoint: { ...point } };
    }
    if (snap.type === 'quadrant') return { entityId, anchorType: 'quadrant' as const, fallbackPoint: { ...point } };
    if (snap.type === 'endpoint' || snap.type === 'vertex') {
      if (entity.type === 'line') {
        const anchorType = Math.hypot(entity.start.x - point.x, entity.start.y - point.y) <= Math.hypot(entity.end.x - point.x, entity.end.y - point.y) ? 'endpoint_start' as const : 'endpoint_end' as const;
        return { entityId, anchorType, fallbackPoint: { ...point } };
      }
      if (entity.type === 'arc') {
        const start = { x: entity.center.x + Math.cos(entity.startAngle) * entity.radius, y: entity.center.y + Math.sin(entity.startAngle) * entity.radius };
        const anchorType = Math.hypot(start.x - point.x, start.y - point.y) < 1e-6 ? 'endpoint_start' as const : 'endpoint_end' as const;
        return { entityId, anchorType, fallbackPoint: { ...point } };
      }
      if (entity.type === 'rectangle') {
        const corners = rectangleCorners(entity.origin, entity.width, entity.height, entity.rotation);
        const cornerIndex = corners.reduce((best, corner, index) => Math.hypot(corner.x - point.x, corner.y - point.y) < Math.hypot(corners[best]!.x - point.x, corners[best]!.y - point.y) ? index : best, 0);
        return { entityId, anchorType: snap.type === 'vertex' ? 'vertex' as const : 'corner' as const, cornerIndex, fallbackPoint: { ...point } };
      }
      if (entity.type === 'polyline' && snap.type === 'vertex') {
        const vertexIndex = entity.vertices.reduce((best, vertex, index) => Math.hypot(vertex.x - point.x, vertex.y - point.y) < Math.hypot(entity.vertices[best]!.x - point.x, entity.vertices[best]!.y - point.y) ? index : best, 0);
        return { entityId, anchorType: 'vertex' as const, vertexIndex, fallbackPoint: { ...point } };
      }
    }
    return { entityId: '', anchorType: 'endpoint_start' as const, fallbackPoint: { ...point } };
  }

  function buildActiveDimension(place: import('../core/math/Vector2').Vector2, id = 'dim-preview', distanceOverride?: number): import('../core/storage/DocumentSchema').DimensionEntityData | null {
    if (activeTool === 'dimensionLinear' && dimensionPoints.length === 2 && dimensionAnchors.length === 2) {
      const first = dimensionPoints[0]!, second = dimensionPoints[1]!;
      const orientation = linearOrientationForPlacement(first, second, place);
      return {
        id, type: 'dimension_linear', layerId: dimensionLayerId(drawing.layers, drawing.activeLayerId), orientation,
        anchor1: dimensionAnchors[0]!, anchor2: dimensionAnchors[1]!,
        offsetDistance: distanceOverride ?? (orientation === 'horizontal' ? place.y - first.y : place.x - first.x),
      };
    }
    if (activeTool === 'dimensionAligned' && dimensionPoints.length === 2 && dimensionAnchors.length === 2) {
      return {
        id, type: 'dimension_aligned', layerId: dimensionLayerId(drawing.layers, drawing.activeLayerId),
        anchor1: dimensionAnchors[0]!, anchor2: dimensionAnchors[1]!,
        offsetDistance: distanceOverride ?? alignedOffsetDistance(dimensionPoints[0]!, dimensionPoints[1]!, place),
      };
    }
    if (activeTool === 'dimensionRadial' && dimensionRadialTargetId) {
      const entity = drawing.entities.find(candidate => candidate.id === dimensionRadialTargetId);
      if (!entity || (entity.type !== 'circle' && entity.type !== 'arc')) return null;
      const dx = place.x - entity.center.x, dy = place.y - entity.center.y;
      return {
        id, type: 'dimension_radial', layerId: dimensionLayerId(drawing.layers, drawing.activeLayerId), mode: dimensionRadialMode,
        targetEntityId: entity.id, leaderAngle: Math.atan2(dy, dx), leaderLength: distanceOverride ?? Math.max(0, Math.hypot(dx, dy) - entity.radius),
      };
    }
    if (activeTool === 'dimensionAngular' && dimensionAngularLines.length === 2) {
      const first = drawing.entities.find((entity): entity is Extract<import('../core/storage/DocumentSchema').GeometryEntityData, { type: 'line' }> => entity.id === dimensionAngularLines[0] && entity.type === 'line');
      const second = drawing.entities.find((entity): entity is Extract<import('../core/storage/DocumentSchema').GeometryEntityData, { type: 'line' }> => entity.id === dimensionAngularLines[1] && entity.type === 'line');
      if (!first || !second) return null;
      const center = lineIntersection(first.start, first.end, second.start, second.end);
      if (!center) return null;
      return {
        id, type: 'dimension_angular', layerId: dimensionLayerId(drawing.layers, drawing.activeLayerId),
        line1EntityId: first.id, line2EntityId: second.id,
        arcRadius: Math.max(1, distanceOverride ?? Math.hypot(place.x - center.x, place.y - center.y)),
      };
    }
    return null;
  }

  function dimensionHintKey(): TranslationKey {
    if (activeTool === 'dimensionRadial') return dimensionRadialTargetId ? 'hints.dimRadialPlace' : 'hints.dimRadial';
    if (activeTool === 'dimensionAngular') {
      if (dimensionAngularLines.length === 0) return 'hints.dimAngularFirst';
      if (dimensionAngularLines.length === 1) return 'hints.dimAngularSecond';
      return 'hints.dimAngularPlace';
    }
    if (dimensionPoints.length === 0) return 'hints.dimFirst';
    if (dimensionPoints.length === 1) return 'hints.dimSecond';
    return 'hints.dimPlace';
  }

  function finishEntity(entity: import('../core/storage/DocumentSchema').GeometryEntityData | null) {
    if (!entity) return;
    lastCreatedEntity = entity;
    recordChange();
    const existing = drawing.entities.some(candidate => candidate.id === entity.id);
    drawing.entities = existing
      ? drawing.entities.map(candidate => candidate.id === entity.id ? entity : candidate)
      : [...drawing.entities, entity];
    scene.setDocument(drawing);
    if (toolMachine.isActive && (activeTool === 'line' || activeTool === 'polyline')) {
      chainEntityIds = activeTool === 'polyline' ? [entity.id] : [...chainEntityIds, entity.id];
    }
    if (!toolMachine.isActive) {
      assistant.clearWakePoints();
      if (wakeTimer) { clearTimeout(wakeTimer); wakeTimer = undefined; }
      constructionGuidesSuppressed = true;
      guideSuppressionPosition = null;
      overlay.drawAssistant(scene.camera, [], [], null, null, null, undefined, null, selectionGrips());
    }
    operationActive = toolMachine.isActive;
    hudValues = {};
    selection = `${entityLabel(entity.type)} · ${entity.id}`;
  }

  function commitHud(copyModifier = false) {
    if (isDimensionTool(activeTool)) { commitDimensionDistance(); return; }
    const input: ExactInput & { x?: number; y?: number; factor?: number } = {};
    for (const [field, value] of Object.entries(hudValues)) {
      if (value.trim() === '') continue;
      const number = evaluateExpression(value, drawing.units);
      if (number === null) { setStatusMessage(tr('statusMessage.invalidInput')); return; }
      if (field === 'x' || field === 'y' || field === 'length' || field === 'distance' || field === 'angle' || field === 'width' || field === 'height' || field === 'radius' || field === 'diameter' || field === 'factor') input[field] = number;
    }
    if ((activeTool === 'move' || activeTool === 'copy') && !transformBasePoint) return;
    if ((activeTool === 'move' || activeTool === 'copy') && transformBasePoint) {
      const dx = input.x ?? 0;
      const dy = input.y ?? 0;
      transformSelectedTo({ x: transformBasePoint.x + dx, y: transformBasePoint.y + dy }, activeTool === 'copy' || copyModifier);
      return;
    }
    if (activeTool === 'rotate' && transformBasePoint) {
      const degrees = input.angle;
      if (degrees === undefined) return;
      const radians = degrees * Math.PI / 180;
      if (Math.abs(radians) < 1e-10) { clearTransformState(); return; }
      applyEntityTransform(entity => rotateEntity(entity, transformBasePoint!, radians), copyModifier);
      return;
    }
    if (activeTool === 'scale' && transformBasePoint) {
      const factor = input.factor;
      if (factor === undefined) return;
      if (factor <= 0 || !Number.isFinite(factor)) { setStatusMessage(tr('operations.invalid')); return; }
      applyEntityTransform(entity => scaleEntity(entity, transformBasePoint!, factor)!, copyModifier);
      return;
    }
    if (activeTool === 'rotate' || activeTool === 'mirror' || activeTool === 'scale') return;
    const entity = toolMachine.commitExact(input, drawing.activeLayerId, createId());
    finishEntity(entity);
    operationActive = toolMachine.isActive;
    hudValues = {};
    constructionGuidesSuppressed = true;
    guideSuppressionPosition = null;
    if (scene && overlay) overlay.drawAssistant(scene.camera, assistant.getWakePoints(), [], null, null);
  }

  // Ctrl/Alt+click with a drawing tool duplicates the last created entity at the clicked reference point.
  function copyLastEntity(target: { x: number; y: number }) {
    if (!lastCreatedEntity) return;
    const reference = entityReferencePoint(lastCreatedEntity);
    const copies = cloneEntities([lastCreatedEntity], { x: target.x - reference.x, y: target.y - reference.y }, createId);
    recordChange();
    drawing.entities = [...drawing.entities, ...copies];
    scene.setDocument(drawing);
    selectedEntityIds = copies.map(entity => entity.id);
    selectedDimensionIds = [];
    selectedPoints = [];
    scene.setSelectedIds(selectedEntityIds);
    syncSelectionFromScene();
    lastCreatedEntity = copies[0]!;
  }

  function endChain() {
    toolMachine.cancel();
    operationActive = false;
    chainEntityIds = [];
    hudValues = {};
  }

  // Esc removes only the last segment of the current line/polyline chain.
  function removeLastChainSegment() {
    if (!toolMachine.removeLastSegment()) return;
    recordChange();
    if (activeTool === 'polyline') {
      const id = chainEntityIds[0];
      if (toolMachine.pointCount >= 2 && id) {
        const vertices = toolMachine.getPoints().map(point => ({ x: point.x, y: point.y }));
        drawing.entities = drawing.entities.map(entity => entity.id === id && entity.type === 'polyline' ? { ...entity, vertices } : entity);
        scene.setDocument(drawing);
      } else {
        drawing.entities = drawing.entities.filter(entity => entity.id !== id);
        scene.setDocument(drawing);
        endChain();
      }
    } else {
      const id = chainEntityIds.pop();
      if (id) {
        drawing.entities = drawing.entities.filter(entity => entity.id !== id);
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
      drawing.entities = drawing.entities.filter(entity => !ids.has(entity.id));
      pruneOrphanedHatches();
      pruneOrphanedDimensions();
      scene.setDocument(drawing);
    }
    endChain();
  }

  function newDrawing() {
    if (!confirmDiscardChanges()) return;
    replaceDrawing(createEmptyDocument({ geometry: tr('layers.drawingName'), dimensions: tr('layers.dimensionsName') }), true);
    currentPath = undefined;
    currentName = undefined;
    scene.clearSelection();
    overlay.clear();
    selectedEntityIds = [];
    selectedGroup = false;
    selection = tr('canvas.nothingSelected');
    assistant.reset();
    clearStatusMessage();
    fileMenuOpen = false;
  }

  async function saveDrawing(saveAs = false) {
    try {
      const result = await storage.saveFile(serializeDocument(drawing), currentName ?? 'untitled.snapline.json',
        [{ name: 'Snapline Drawing', extensions: ['snapline.json'] }], saveAs ? undefined : currentPath);
      if (result) {
        if (saveAs || !currentPath) currentName = result.name;
        if (result.confirmed && result.path) {
          currentPath = result.path;
          currentName = result.name;
          savedContent = serializeDocument(drawing); isDirty = false; setStatusMessage(tr('statusMessage.saved'));
        } else {
          setStatusMessage(tr('statusMessage.downloadStarted'));
        }
      }
    } catch { setStatusMessage(tr('statusMessage.fileError')); }
    finally { fileMenuOpen = false; }
  }

  async function openDrawing() {
    try {
      const result = await storage.openFile([{ name: 'Snapline Drawing', extensions: ['snapline.json', 'json'] }]);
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
      setStatusMessage(tr('statusMessage.opened'));
    } catch { setStatusMessage(tr('statusMessage.fileError')); }
    finally { fileMenuOpen = false; }
  }

  async function importDrawingDxf() {
    try {
      const result = await storage.openFile([{ name: 'DXF drawing', extensions: ['dxf'] }]);
      if (!result) return;
      const imported = importDxf(result.content);
      const layerMap = new Map<string, string>();
      const entityMap = new Map<string, string>();
      recordChange();
      for (const layer of imported.layers) {
        const newId = createId();
        layerMap.set(layer.id, newId);
        drawing.layers = [...drawing.layers, { ...layer, id: newId }];
      }
      const importedEntities = imported.entities.map(entity => {
        const newId = createId();
        entityMap.set(entity.id, newId);
        return { ...entity, id: newId, layerId: layerMap.get(entity.layerId) ?? drawing.activeLayerId };
      });
      drawing.entities = [...drawing.entities, ...importedEntities];
      const importedDimensions = imported.dimensions.map(dimension => {
        const layerId = layerMap.get(dimension.layerId) ?? drawing.activeLayerId;
        if (dimension.type === 'dimension_linear' || dimension.type === 'dimension_aligned') {
          return { ...dimension, id: createId(), layerId,
            anchor1: { ...dimension.anchor1, entityId: entityMap.get(dimension.anchor1.entityId) ?? dimension.anchor1.entityId },
            anchor2: { ...dimension.anchor2, entityId: entityMap.get(dimension.anchor2.entityId) ?? dimension.anchor2.entityId } };
        }
        if (dimension.type === 'dimension_radial') {
          return { ...dimension, id: createId(), layerId, targetEntityId: entityMap.get(dimension.targetEntityId) ?? dimension.targetEntityId };
        }
        return { ...dimension, id: createId(), layerId,
          line1EntityId: entityMap.get(dimension.line1EntityId) ?? dimension.line1EntityId,
          line2EntityId: entityMap.get(dimension.line2EntityId) ?? dimension.line2EntityId };
      });
      drawing.dimensions = [...drawing.dimensions, ...importedDimensions];
      scene.setDocument(drawing);
      scene.fitToContent();
      assistant.reset();
      overlay.clear();
      setStatusMessage(tr('statusMessage.imported'));
    } catch { setStatusMessage(tr('statusMessage.fileError')); }
    finally { fileMenuOpen = false; }
  }

  async function exportDrawingDxf() {
    try {
      const result = await storage.saveFile(exportDxf(drawing), 'drawing.dxf', [{ name: 'DXF drawing', extensions: ['dxf'] }]);
      if (result?.confirmed) setStatusMessage(tr('statusMessage.exported'));
      else if (result) setStatusMessage(tr('statusMessage.downloadStarted'));
    } catch { setStatusMessage(tr('statusMessage.fileError')); }
    finally { fileMenuOpen = false; }
  }

  function zoomBy(factor: number) {
    if (!scene || !overlay) return;
    const { width, height } = scene.camera.viewportSize;
    scene.zoomAt({ x: width / 2, y: height / 2 }, factor);
    syncGridPattern();
    zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
    overlay.drawAssistant(scene.camera, [], [], null, null, null, undefined, null, selectionGrips());
  }

  function fitDrawing() {
    if (!scene || !overlay) return;
    scene.fitToContent();
    syncGridPattern();
    zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
    overlay.drawAssistant(scene.camera, [], [], null, null, null, undefined, null, selectionGrips());
  }

  function applyTheme(theme: ResolvedTheme) {
    const tokens = theme.tokens;
    const root = globalThis.document?.documentElement;
    if (root) {
      const variables: Record<string, string> = {
        '--sl-bg-primary': tokens.bgPrimary, '--sl-bg-secondary': tokens.bgSecondary, '--sl-bg-elevated': tokens.bgElevated,
        '--sl-surface': tokens.surface, '--sl-surface-hover': tokens.surfaceHover, '--sl-surface-active': tokens.surfaceActive,
        '--sl-border': tokens.border, '--sl-border-strong': tokens.borderStrong,
        '--sl-text-primary': tokens.textPrimary, '--sl-text-muted': tokens.textMuted,
        '--sl-accent': tokens.accent, '--sl-accent-contrast': tokens.accentContrast, '--sl-accent-text': tokens.accentText,
        '--sl-input-bg': tokens.inputBg, '--sl-overlay-bg': tokens.overlayBg, '--sl-shadow': tokens.shadow,
        '--sl-canvas-bg': tokens.canvasBackground, '--sl-grid-minor': tokens.gridMinor, '--sl-grid-major': tokens.gridMajor,
      };
      for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
    }
    scene?.setTheme(theme);
    overlay?.setTheme(theme);
  }

  $effect(() => { applyTheme(activeTheme); });
  $effect(() => {
    saveUserPreferences({
      themeId: activeThemeId, customThemes, language: locale, fontSize,
      gridEnabled, snapEnabled, gridSpacing, percentPoint, snapFilter,
      baseAngles: baseAnglesInput, additionalAngles: additionalAnglesInput,
    });
  });

  function themeLabel(theme: ResolvedTheme): string {
    return BUILT_IN_THEMES.some(builtIn => builtIn.id === theme.id) ? tr(`theme.${theme.id}` as TranslationKey) : theme.name;
  }

  async function importThemeFile(file: File) {
    try {
      const theme = parseThemeJson(await file.text());
      customThemes = [...customThemes.filter(definition => definition.id !== theme.id), { id: theme.id, name: theme.name, tokens: theme.tokens }];
      activeThemeId = theme.id;
    } catch { setStatusMessage(tr('theme.invalid')); }
  }

  function removeCustomTheme(id: string) {
    customThemes = customThemes.filter(definition => definition.id !== id);
    if (activeThemeId === id) activeThemeId = DEFAULT_THEME_ID;
  }

  function syncGridPattern() {
    if (!scene) return;
    gridStepPx = gridSpacing * scene.camera.scale;
    const origin = scene.camera.worldToScreen({ x: 0, y: 0 });
    gridOriginX = origin.x;
    gridOriginY = origin.y;
  }

  let drawing = $state<SnaplineDocument>(createEmptyDocument({ geometry: tr('layers.drawingName'), dimensions: tr('layers.dimensionsName') }));

  let cachedSnapSource: SnaplineDocument['entities'] | null = null;
  let cachedLayerVisibility = '';
  let cachedSnapMaskKey = '';
  let cachedSnapEntities: SnaplineDocument['entities'] = [];
  function visibleSnapEntities() {
    const visibility = drawing.layers.map(layer => `${layer.id}:${layer.visible}:${layer.color}`).join('|');
    const maskKey = selectionMaskActive ? JSON.stringify([maskTypes, maskLayers, maskColors]) : '';
    if (cachedSnapSource !== drawing.entities || cachedLayerVisibility !== visibility || cachedSnapMaskKey !== maskKey) {
      cachedSnapSource = drawing.entities;
      cachedLayerVisibility = visibility;
      cachedSnapMaskKey = maskKey;
      const visible = new Set(drawing.layers.filter(layer => layer.visible).map(layer => layer.id));
      const predicate = selectionMaskPredicate();
      cachedSnapEntities = drawing.entities.filter(entity =>
        visible.has(entity.layerId) && (!predicate || predicate(entity)));
    }
    return cachedSnapEntities;
  }

  onMount(() => {
    scene = new SceneCanvas(sceneElement);
    overlay = new OverlayCanvas(overlayElement);
    applyTheme(activeTheme);
    scene.setDocument(drawing);
    savedContent = serializeDocument(drawing);
    const resizeObserver = new ResizeObserver(() => {
      scene.resize(); overlay.resize(); syncGridPattern();
      const cursor = scene.camera.worldToScreen(cursorPosition);
      overlay.drawAssistant(scene.camera, assistant.getWakePoints(), [], currentSnap, cursor, null, undefined, null,
        selectionGrips(), -1, selectedPointPositions());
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
    let currentSnap: import('../core/assistant/SnapTypes').SnapResult | null = null;
    let lastPointerEvent: PointerEvent | null = null;
    let snapOverrideKey: string | null = null;
    let tangentGestureStart: { point: { x: number; y: number }; center: { x: number; y: number }; entityId: string } | null = null;
    let lockedConstraint: { type: 'tangent' | 'perpendicular'; origin: { x: number; y: number }; direction: { x: number; y: number }; entityId: string } | undefined;
    let constructionGestureStart: { point: { x: number; y: number }; screen: { x: number; y: number } } | null = null;

    resetPointerInteraction = () => {
      if (activePointer !== null && sceneElement.hasPointerCapture(activePointer)) sceneElement.releasePointerCapture(activePointer);
      activePointer = null;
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

    const updateAssistant = (event: PointerEvent, scheduleWake = true) => {
      lastPointerEvent = event;
      if (wakeTimer) { clearTimeout(wakeTimer); wakeTimer = undefined; }
      const bounds = sceneElement.getBoundingClientRect();
      const cursor = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      const world = scene.camera.screenToWorld(cursor);
      if (activeTool === 'select' && activePointer === null) {
        const hover = scene.hitAt(cursor);
        selectHoverMove = !!hover && selectedEntityIds.includes(hover.id) && canTransformSelection();
      } else if (!selectDragMoving) {
        selectHoverMove = false;
      }
      const copyActive = activeTool === 'copy' || event.ctrlKey || event.altKey;
      const assistantActive = snapEnabled && (['line', 'polyline', 'rectangle', 'circle', 'arc', 'dimensionLinear', 'dimensionAligned', 'move', 'copy', 'rotate', 'mirror', 'scale'].includes(activeTool) || selectDragMoving || gripDrag !== null || pointsDrag !== null);
      const activeAnchor = transformBasePoint ?? gripDrag?.point ?? pointsDrag?.start ?? toolMachine.activeAnchor ?? dimensionPoints.at(-1);
      const dragEntityIds = new Set([...selectedEntityIds, ...(gripDrag ? [gripDrag.entityId] : []), ...(pointsDrag ? pointsDrag.groups.map(group => group.entity.id) : [])]);
      const snapEntities = (transformBasePoint || gripDrag || pointsDrag) && !copyActive
        ? visibleSnapEntities().filter(entity => !dragEntityIds.has(entity.id))
        : visibleSnapEntities();
      currentSnap = assistantActive ? assistant.solve(world, snapEntities, scene.camera.scale, performance.now(), {
        shiftHeld: event.shiftKey, anchor: activeAnchor, showConstructionLines: !constructionGuidesSuppressed,
        filter: snapFilter, snapOverride: snapOverride ?? undefined, gridSpacing, percentPoint: percentPoint / 100, lockedConstraint,
        baseAngles: parsedBaseAngles(), additionalAnchorAngles: parsedAdditionalAngles(),
      }) : null;
      cursorPosition = currentSnap?.point ?? world;
      toolMachine.updateCursor(currentSnap?.point ?? world);
      const preview = transformBasePoint
        ? transformPreview(cursorPosition)
        : operationActive ? toolMachine.preview(drawing.activeLayerId) : null;
      const activeDimension = isDimensionTool(activeTool) ? buildActiveDimension(cursorPosition) : null;
      const dimensionPreview = activeDimension ? resolveDimension(activeDimension, drawing) : null;
      const selectedDimension = selectedDimensionIds.length === 1 ? drawing.dimensions.find(dimension => dimension.id === selectedDimensionIds[0]) : undefined;
      const selectedDimensionGeometry = selectedDimension ? resolveDimension(selectedDimension, drawing) : null;
      const linesVisible = assistantActive && !constructionGuidesSuppressed;
      const contextGuide = linesVisible && activeAnchor && currentSnap && (currentSnap.type === 'tangent' || currentSnap.type === 'perpendicular')
        ? { start: activeAnchor, end: currentSnap.point } : undefined;
      overlay.drawAssistant(scene.camera, assistantActive ? assistant.getWakePoints() : [], linesVisible ? assistant.getConstructionLines(activeAnchor, parsedBaseAngles(), parsedAdditionalAngles()) : [], currentSnap, cursor, preview, contextGuide, dimensionPreview ?? selectedDimensionGeometry, selectionGrips(), gripDrag?.index ?? -1, selectedPointPositions(), !transformBasePoint && operationActive ? activeLayer.color : undefined);
      if (assistantActive && scheduleWake && !constructionGuidesSuppressed) {
        wakeTimer = setTimeout(() => { wakeTimer = undefined; updateAssistant(event, false); }, 301);
      }
    };

    const placeDrawingPoint = (world: import('../core/math/Vector2').Vector2) => {
      const entity = toolMachine.click(world, drawing.activeLayerId, createId());
      operationActive = toolMachine.isActive;
      hudValues = {};
      if (entity) finishEntity(entity);
    };

    const pointerDown = (event: PointerEvent) => {
      contextMenu = null;
      if (event.button !== 0 && event.button !== 1) return;
      if (event.button === 0) {
        const now = performance.now();
        const isDoubleClick = lastPointerDown !== null && now - lastPointerDown.time < 350 &&
          Math.hypot(event.clientX - lastPointerDown.x, event.clientY - lastPointerDown.y) < 6;
        lastPointerDown = { time: now, x: event.clientX, y: event.clientY };
        if (isDoubleClick && (activeTool === 'line' || activeTool === 'polyline') && toolMachine.isActive) {
          // Double-click ends the chain; a degenerate segment from the first click is removed.
          const points = toolMachine.getPoints();
          const last = points.at(-1)!, previous = points.at(-2);
          if (previous && Math.hypot(last.x - previous.x, last.y - previous.y) < 1e-8) removeLastChainSegment();
          endChain();
          return;
        }
      }
      const writesDrawing = ['line', 'polyline', 'rectangle', 'circle', 'arc', 'trim'].includes(activeTool) || isDimensionTool(activeTool);
      const activeLayer = drawing.layers.find(layer => layer.id === drawing.activeLayerId);
      if (event.button === 0 && writesDrawing && !(event.ctrlKey && event.shiftKey) && (!activeLayer || activeLayer.locked || !activeLayer.visible)) {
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
      const drawingTool = ['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(activeTool);
      if (event.button === 0 && drawingTool && !operationActive) {
        constructionGuidesSuppressed = false;
        guideSuppressionPosition = null;
      }
      sceneElement.setPointerCapture(event.pointerId);
      updateAssistant(event);
      const bounds = sceneElement.getBoundingClientRect();
      const cursor = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      if (event.button === 0 && event.ctrlKey && event.shiftKey) {
        constructionGestureStart = {
          point: { ...(currentSnap?.point ?? scene.camera.screenToWorld(cursor)) },
          screen: { ...cursor },
        };
        return;
      }
      if (event.button === 0 && isTransformTool(activeTool)) {
        if (activeTool === 'move' && event.shiftKey && !transformBasePoint) {
          const hit = scene.selectAt(cursor, true);
          selectedEntityIds = scene.getSelectedIds();
          selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
          selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : hit ? `${entityLabel(hit.type)} · ${hit.id}` : selectedEntityIds.length === 0 ? tr('canvas.nothingSelected') : selection;
          activePointer = null;
          return;
        }
        if (!canTransformSelection()) { activePointer = null; chooseTool('select'); return; }
      }
      if (event.button === 0 && activeTool === 'select' && selectedPoints.length > 0 && !event.shiftKey) {
        const hit = selectedPointPositions().findIndex(position => {
          const screen = scene.camera.worldToScreen(position);
          return Math.hypot(screen.x - cursor.x, screen.y - cursor.y) <= 8;
        });
        if (hit >= 0) {
          const byEntity = new Map<string, { entity: import('../core/storage/DocumentSchema').GeometryEntityData; indices: number[] }>();
          for (const selected of selectedPoints) {
            const entity = drawing.entities.find(candidate => candidate.id === selected.entityId);
            if (!entity) continue;
            const group = byEntity.get(selected.entityId) ?? { entity, indices: [] };
            group.indices.push(selected.index);
            byEntity.set(selected.entityId, group);
          }
          pointsDrag = { groups: [...byEntity.values()], start: currentSnap?.point ?? scene.camera.screenToWorld(cursor), originalContent: serializeDocument(drawing) };
          return;
        }
      }
      if (event.button === 0 && activeTool === 'select' && selectedEntityIds.length === 1 && !event.shiftKey) {
        const grips = selectionGrips();
        const gripIndex = grips.findIndex(grip => {
          const screen = scene.camera.worldToScreen(grip);
          return Math.hypot(screen.x - cursor.x, screen.y - cursor.y) <= 8;
        });
        if (gripIndex >= 0) {
          const entity = drawing.entities.find(candidate => candidate.id === selectedEntityIds[0])!;
          gripDrag = { entityId: entity.id, index: gripIndex, point: { ...grips[gripIndex]! }, entity, originalContent: serializeDocument(drawing) };
          return;
        }
      }
      selectDragMoving = false;
      selectDragCandidate = event.button === 0 && activeTool === 'select' && !event.shiftKey && canTransformSelection() && (() => {
        const hit = scene.hitAt(cursor);
        return !!hit && selectedEntityIds.includes(hit.id);
      })();
      pointerStartScreen = cursor;
      pointerStartWorld = currentSnap?.point ?? scene.camera.screenToWorld(cursor);
      if (event.button === 0 && drawingTool && !operationActive && currentSnap?.type === 'on') {
        const source = drawing.entities.find(entity => entity.id === currentSnap?.entityIds?.[0]);
        if (source?.type === 'circle' || source?.type === 'arc') {
          tangentGestureStart = { point: { ...pointerStartWorld }, center: { ...source.center }, entityId: source.id };
        }
      }
      if (event.button === 0 && ['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(activeTool) && !operationActive && (event.ctrlKey || event.altKey) && lastCreatedEntity) {
        copyLastEntity(pointerStartWorld);
      } else if (event.button === 0 && ['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(activeTool) && !operationActive) {
        chainEntityIds = [];
        placeDrawingPoint(pointerStartWorld);
        pointerStartedDrawingOperation = true;
        constructionGuidesSuppressed = true;
        guideSuppressionPosition = { x: event.clientX, y: event.clientY };
        updateAssistant(event);
      } else if (event.button === 0 && isTransformTool(activeTool) && !transformBasePoint) {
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
      const positioningPoint = operationActive || pointerStartedDrawingOperation;
      if (constructionGuidesSuppressed && positioningPoint && (!guideSuppressionPosition ||
        Math.hypot(event.clientX - guideSuppressionPosition.x, event.clientY - guideSuppressionPosition.y) > 1)) {
        constructionGuidesSuppressed = false;
        guideSuppressionPosition = null;
      }
      if (activePointer === event.pointerId) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        if (Math.hypot(dx, dy) > 2) moved = true;
        if (moved && tangentGestureStart && !lockedConstraint) {
          const bounds = sceneElement.getBoundingClientRect();
          const world = scene.camera.screenToWorld({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
          const drag = { x: world.x - tangentGestureStart.point.x, y: world.y - tangentGestureStart.point.y };
          const dragLength = Math.hypot(drag.x, drag.y);
          const radial = { x: tangentGestureStart.point.x - tangentGestureStart.center.x, y: tangentGestureStart.point.y - tangentGestureStart.center.y };
          const radialLength = Math.hypot(radial.x, radial.y);
          if (dragLength > 2 / scene.camera.scale && radialLength > 0) {
            const dragUnit = { x: drag.x / dragLength, y: drag.y / dragLength };
            const radialUnit = { x: radial.x / radialLength, y: radial.y / radialLength };
            const radialAlignment = Math.abs(dragUnit.x * radialUnit.x + dragUnit.y * radialUnit.y);
            const tangentAlignment = Math.abs(dragUnit.x * -radialUnit.y + dragUnit.y * radialUnit.x);
            const threshold = Math.cos(Math.PI / 8);
            if (tangentAlignment >= threshold) lockedConstraint = { type: 'tangent', origin: tangentGestureStart.point, direction: { x: -radialUnit.y, y: radialUnit.x }, entityId: tangentGestureStart.entityId };
            else if (radialAlignment >= threshold) lockedConstraint = { type: 'perpendicular', origin: tangentGestureStart.point, direction: radialUnit, entityId: tangentGestureStart.entityId };
          }
        }
        if (panGesture && moved) {
          scene.panBy(dx, dy);
          syncGridPattern();
          updateAssistant(event);
        } else if (moved && activeTool === 'select' && selectDragCandidate && !selectDragMoving && pointerStartWorld) {
          selectDragMoving = true;
          selectHoverMove = true;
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
        const currentScreen = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
        const currentWorld = scene.camera.screenToWorld(currentScreen);
        const angle = strokeConstructionAngle(constructionGestureStart.point, currentWorld, 3, scene.camera.scale);
        if (angle !== null) {
          const extent = viewportDiagonalExtent();
          const preview = constructionLineEntity(constructionGestureStart.point, angle, extent, CONSTRUCTION_LAYER_ID, 'preview');
          overlay.drawAssistant(scene.camera, [], [], null, currentScreen, preview, undefined, null, [], -1, []);
        }
      }
      const drag = gripDrag;
      if (drag && activePointer === event.pointerId) {
        const entity = drawing.entities.find(candidate => candidate.id === drag.entityId);
        const updated = entity ? applyGrip(entity, drag.index, cursorPosition) : null;
        if (updated) {
          drawing.entities = drawing.entities.map(candidate => candidate.id === updated.id ? updated : candidate);
          scene.setDocument(drawing);
        }
      }
      const pointDrag = pointsDrag;
      if (pointDrag && activePointer === event.pointerId) {
        const delta = { x: cursorPosition.x - pointDrag.start.x, y: cursorPosition.y - pointDrag.start.y };
        let changed = false;
        const next = drawing.entities.map(entity => {
          const group = pointDrag.groups.find(candidate => candidate.entity.id === entity.id);
          if (!group) return entity;
          const updated = moveEntityPoints(group.entity, group.indices, delta);
          if (updated) { changed = true; return updated; }
          return entity;
        });
        if (changed) { drawing.entities = next; scene.setDocument(drawing); }
      }
      if (activePointer === event.pointerId && !panGesture && moved && activeTool === 'select' && !selectDragMoving && pointerStartScreen) {
        const bounds = sceneElement.getBoundingClientRect();
        overlay.drawSelectionRect(pointerStartScreen, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
      }
    };
    const pointerUp = (event: PointerEvent) => {
      if (activePointer !== event.pointerId) return;
      if (!panGesture) {
        updateAssistant(event);
        const bounds = sceneElement.getBoundingClientRect();
        const screen = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
        const world = currentSnap?.point ?? scene.camera.screenToWorld(screen);
        if (constructionGestureStart) {
          const angle = strokeConstructionAngle(constructionGestureStart.point, world, 3, scene.camera.scale);
          if (angle !== null) addConstructionLine(constructionGestureStart.point, angle);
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
            undoStack.push(gripDrag.originalContent);
            if (undoStack.length > 100) undoStack.shift();
            redoStack = [];
            isDirty = true;
            syncHistoryButtons();
          }
          gripDrag = null;
        } else if (pointsDrag) {
          if (serializeDocument(drawing) !== pointsDrag.originalContent) {
            undoStack.push(pointsDrag.originalContent);
            if (undoStack.length > 100) undoStack.shift();
            redoStack = [];
            isDirty = true;
            syncHistoryButtons();
          }
          pointsDrag = null;
        } else if (selectDragMoving && transformBasePoint) {
          transformSelectedTo(world, event.ctrlKey || event.altKey);
          selectDragMoving = false;
          selectDragCandidate = false;
        } else if ((activeTool === 'move' || activeTool === 'copy') && transformBasePoint) {
          if (pointerHadDrawingOperation || (pointerStartedDrawingOperation && moved)) transformSelectedTo(world, activeTool === 'copy' || event.ctrlKey || event.altKey);
        } else if ((activeTool === 'rotate' || activeTool === 'mirror') && transformBasePoint) {
          if (pointerHadDrawingOperation || (pointerStartedDrawingOperation && moved)) commitPointerTransform(world, event.ctrlKey || event.altKey);
        } else if (['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(activeTool)) {
          if (pointerHadDrawingOperation || (pointerStartedDrawingOperation && moved)) {
            placeDrawingPoint(world);
            constructionGuidesSuppressed = true;
            guideSuppressionPosition = { x: event.clientX, y: event.clientY };
          }
        } else if (activeTool === 'select') {
          const additive = event.shiftKey || event.ctrlKey || event.metaKey;
          const hit = moved && pointerStartScreen
            ? (scene.selectInRectangle(pointerStartScreen, screen, additive), null)
            : scene.selectAt(screen, additive);
          const dimensionId = !moved && !hit ? dimensionHitAt(drawing.dimensions, drawing, world, 8 / scene.camera.scale) : null;
          if (dimensionId) {
            scene.clearSelection();
            selectedEntityIds = [];
            selectedPoints = [];
            selectedDimensionIds = [dimensionId];
            selectedGroup = false;
            selection = `${tr('canvas.dimension')} · ${dimensionId}`;
            const dimension = drawing.dimensions.find(candidate => candidate.id === dimensionId);
            dimensionTextDraft = dimension?.textOverride ?? '#';
            dimTolUpperDraft = dimension?.toleranceUpper?.toString() ?? '';
            dimTolLowerDraft = dimension?.toleranceLower?.toString() ?? '';
          } else {
            selectedDimensionIds = [];
            selectedEntityIds = scene.getSelectedIds();
            selectedPoints = moved && pointerStartScreen ? pointsInRectangle(pointerStartScreen, screen, additive) : [];
            selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
            selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : hit ? `${entityLabel(hit.type)} · ${hit.id}` : tr('canvas.nothingSelected');
          }
        } else if (!moved && activeTool === 'trim') {
          const hit = scene.selectAt(screen);
          selectedEntityIds = scene.getSelectedIds();
          const trimEntities = drawing.entities.filter(entity => {
            const layer = drawing.layers.find(candidate => candidate.id === entity.layerId);
            return !!layer?.visible && !layer.locked && (entity.lineStyle ?? layer.lineStyle) !== 'hidden';
          });
          const relimit = trimRelimit !== (event.ctrlKey || event.altKey);
          if (hit && (hit.type === 'line' || hit.type === 'polyline' || hit.type === 'rectangle')) {
            const trimmed = trimEntityAtPoint(hit, trimEntities, world, 8 / scene.camera.scale, createId, relimit ? 'relimit' : 'trim');
            if (trimmed) {
              recordChange();
              drawing.entities = [...drawing.entities.filter(entity => entity.id !== hit.id), ...trimmed];
              pruneOrphanedHatches();
              pruneOrphanedDimensions();
              scene.clearSelection();
              selectedEntityIds = [];
              selectedGroup = false;
              selection = tr('canvas.nothingSelected');
              scene.setDocument(drawing);
              assistant.clearWakePoints();
            } else if (!relimit && hit.type === 'line') {
              const corners = cornerTrimAtPoint(trimEntities, world, 8 / scene.camera.scale);
              if (corners) {
                recordChange();
                const byId = new Map(corners.map(line => [line.id, line]));
                drawing.entities = drawing.entities.map(entity => byId.get(entity.id) ?? entity);
                pruneOrphanedHatches();
                pruneOrphanedDimensions();
                scene.setDocument(drawing);
                assistant.clearWakePoints();
              }
            }
          }
        } else if (!moved && (activeTool === 'dimensionLinear' || activeTool === 'dimensionAligned')) {
          if (dimensionPoints.length === 2) {
            const dimension = buildActiveDimension(world, createId());
            if (dimension) {
              recordChange();
              drawing.dimensions = [...drawing.dimensions, dimension];
              scene.setDocument(drawing);
            }
            dimensionPoints = [];
            dimensionAnchors = [];
          } else {
            dimensionPoints = [...dimensionPoints, world];
            dimensionAnchors = [...dimensionAnchors, makeDimensionAnchor(world, currentSnap)];
          }
          constructionGuidesSuppressed = true;
          guideSuppressionPosition = { x: event.clientX, y: event.clientY };
        } else if (!moved && activeTool === 'dimensionRadial') {
          if (dimensionRadialTargetId) {
            const dimension = buildActiveDimension(world, createId());
            if (dimension) {
              recordChange();
              drawing.dimensions = [...drawing.dimensions, dimension];
              scene.setDocument(drawing);
            }
            dimensionRadialTargetId = null;
          } else {
            const hit = scene.hitAt(screen);
            if (hit && (hit.type === 'circle' || hit.type === 'arc')) dimensionRadialTargetId = hit.id;
          }
        } else if (!moved && activeTool === 'dimensionAngular') {
          if (dimensionAngularLines.length === 2) {
            const dimension = buildActiveDimension(world, createId());
            if (dimension) {
              recordChange();
              drawing.dimensions = [...drawing.dimensions, dimension];
              scene.setDocument(drawing);
            }
            dimensionAngularLines = [];
          } else {
            const hit = scene.hitAt(screen);
            if (hit?.type === 'line' && !dimensionAngularLines.includes(hit.id)) {
              if (dimensionAngularLines.length === 1) {
                const first = drawing.entities.find((entity): entity is Extract<import('../core/storage/DocumentSchema').GeometryEntityData, { type: 'line' }> => entity.id === dimensionAngularLines[0] && entity.type === 'line');
                if (first && lineIntersection(first.start, first.end, hit.start, hit.end)) dimensionAngularLines = [...dimensionAngularLines, hit.id];
              } else {
                dimensionAngularLines = [hit.id];
              }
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
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = sceneElement.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.001);
      scene.zoomAt({ x: event.clientX - bounds.left, y: event.clientY - bounds.top }, factor);
      syncGridPattern();
      zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
      updateAssistant(new PointerEvent('pointermove', { clientX: event.clientX, clientY: event.clientY }));
    };
    const keyDown = (event: KeyboardEvent) => {
      globalThis.document.documentElement.classList.add('kb-focus');
      if (settingsOpen) {
        if (event.key === 'Escape') { event.preventDefault(); settingsOpen = false; }
        return;
      }
      if (keyboardDialog?.open) {
        if (event.key === 'Escape') {
          event.preventDefault();
          keyboardDialog.close();
        }
        return;
      }
      if (editDialog?.open) {
        if (event.key === 'Escape') {
          event.preventDefault();
          editDialog.close();
        }
        return;
      }
      if (hatchDialog?.open) {
        if (event.key === 'Escape') { event.preventDefault(); hatchDialog.close(); }
        return;
      }
      if (operationDialog?.open) {
        if (event.key === 'Escape') {
          event.preventDefault();
          operationDialog.close();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          applyOperation();
        }
        return;
      }
      if (selectionMaskDialog?.open) {
        if (event.key === 'Escape') {
          event.preventDefault();
          selectionMaskDialog.close();
        }
        return;
      }
      const textEntry = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement;
      const formControl = textEntry || event.target instanceof HTMLButtonElement;
      const hudInput = event.target instanceof Element && !!event.target.closest('.hud-field input');
      if (event.key === 'Escape' && contextMenu) contextMenu = null;
      const snapKeys: Record<string, SnapType | 'none'> = { c: 'center', e: 'endpoint', g: 'grid', i: 'intersection', m: 'midpoint', n: 'none', o: 'on', p: 'perpendicular', q: 'quadrant', t: 'tangent', v: 'vertex', z: 'origin', '%': 'percent' };
      if (activePointer !== null && !textEntry) {
        if (event.key === ' ') {
          snapOverride = null; snapOverrideKey = null; event.preventDefault();
          if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
          if (pointerStartedDrawingOperation && lastPointerEvent) updateFirstPointFromPointer(lastPointerEvent);
          return;
        }
        const override = snapKeys[event.key.toLowerCase()] ?? (event.key === '%' ? 'percent' : undefined);
        if (override) {
          snapOverride = override; snapOverrideKey = event.key.toLowerCase(); event.preventDefault();
          if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
          if (pointerStartedDrawingOperation && lastPointerEvent) updateFirstPointFromPointer(lastPointerEvent);
          return;
        }
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
        return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault(); redo(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); void saveDrawing(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault(); void openDrawing(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault(); newDrawing(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault(); createHatch('solid'); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'h') {
        event.preventDefault(); openHatchDialog(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
        event.preventDefault(); layersOpen = !layersOpen; return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); createConstructionAtCursor(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault(); fitDrawing(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'i') {
        event.preventDefault(); openEditObjects(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault(); selectAllEntities(); return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey)) {
        const lower = event.key.toLowerCase();
        if (lower === 'c') { event.preventDefault(); copySelectionToClipboard(); return; }
        if (lower === 'x') { event.preventDefault(); cutSelectionToClipboard(); return; }
        if (lower === 'v') { event.preventDefault(); pasteClipboard(); return; }
      }
      if (!textEntry && activePointer === null && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const key = event.key.toLowerCase();
        if (event.shiftKey) {
          const shiftedTools: Record<string, ActiveTool> = { r: 'rotate', m: 'mirror', s: 'scale' };
          const shifted = shiftedTools[key];
          if (shifted) { event.preventDefault(); chooseTool(shifted); return; }
        } else {
          if (key === 'd') {
            event.preventDefault();
            const index = dimensionTools.indexOf(activeTool as DimensionTool);
            chooseTool(dimensionTools[(index + 1) % dimensionTools.length]!);
            return;
          }
          const toolKeys: Record<string, ActiveTool> = { v: 'select', l: 'line', p: 'polyline', r: 'rectangle', c: 'circle', a: 'arc', t: 'trim', m: 'move', o: 'copy' };
          const tool = toolKeys[key];
          if (tool) { event.preventDefault(); chooseTool(tool); return; }
        }
      }
      if (!textEntry && (activeTool === 'select' || activeTool === 'move') && selectedEntityIds.length > 0 &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        const step = event.ctrlKey || event.metaKey ? 2 : 1;
        nudgeSelected(event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0, event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0);
        return;
      }
      if (!textEntry && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g') {
        event.preventDefault();
        if (event.shiftKey) ungroupSelected(); else groupSelected();
        return;
      }
      if (!textEntry && (event.key === 'Delete' || event.key === 'Backspace')) {
        if ((activeTool === 'line' || activeTool === 'polyline') && toolMachine.isActive) {
          event.preventDefault();
          deleteChain();
        } else if (selectedEntityIds.length || selectedDimensionIds.length) { event.preventDefault(); deleteSelected(); }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (fileMenuOpen || helpMenuOpen || snapModesOpen || layersOpen || contextMenu) {
          fileMenuOpen = false; helpMenuOpen = false; snapModesOpen = false; layersOpen = false; contextMenu = null;
          return;
        }
        if (gripDrag) {
          // restore the pre-drag geometry without a history entry
          const drag = gripDrag;
          drawing.entities = drawing.entities.map(entity => entity.id === drag.entityId ? drag.entity : entity);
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
        const cancelling = operationActive || toolMachine.isActive || transformBasePoint !== null ||
          dimensionPoints.length > 0 || dimensionRadialTargetId !== null || dimensionAngularLines.length > 0;
        assistant.reset();
        if (cancelling && (activeTool === 'line' || activeTool === 'polyline') && toolMachine.pointCount >= 2) {
          // Esc entfernt nur das letzte Segment der aktuellen Kette.
          removeLastChainSegment();
        } else if (cancelling) {
          if (wakeTimer) { clearTimeout(wakeTimer); wakeTimer = undefined; }
          endChain();
          transformBasePoint = null;
          dimensionPoints = [];
          dimensionAnchors = [];
          dimensionRadialTargetId = null;
          dimensionAngularLines = [];
          constructionGuidesSuppressed = false;
          guideSuppressionPosition = null;
        } else {
          chooseTool('select');
        }
        overlay.drawAssistant(scene.camera, [], [], null, null, null, undefined, null, selectionGrips());
        return;
      }
      if (activeTool === 'dimensionRadial' && event.key === 'Tab' && !formControl) {
        event.preventDefault();
        dimensionRadialMode = dimensionRadialMode === 'radius' ? 'diameter' : 'radius';
        if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
        return;
      }
      if ((operationActive || isDrawingTool(activeTool)) && event.key === 'Tab' && (!formControl || hudInput)) {
        event.preventDefault();
        const fields = [...globalThis.document.querySelectorAll<HTMLInputElement>('.hud-field input')];
        if (!fields.length) return;
        hudFieldIndex = (hudFieldIndex + (event.shiftKey ? fields.length - 1 : 1)) % fields.length;
        fields[hudFieldIndex]?.focus();
      } else if ((operationActive || isDrawingTool(activeTool) || (isDimensionTool(activeTool) && dimensionDistanceReady())) && event.key === 'Enter' && (!formControl || hudInput)) {
        event.preventDefault();
        commitHud(event.ctrlKey || event.altKey);
      } else if ((operationActive || isDrawingTool(activeTool) || (isDimensionTool(activeTool) && dimensionDistanceReady())) && /^[0-9.,+-]$/.test(event.key) && !textEntry) {
        event.preventDefault();
        const fields = [...globalThis.document.querySelectorAll<HTMLInputElement>('.hud-field input')];
        const primary = fields[0];
        if (primary) {
          hudFieldIndex = 0;
          hudValues[activeInputFields()[0]!] = event.key;
          primary.value = event.key;
          primary.focus();
        }
      }
    };

    const updateFirstPointFromPointer = (event: PointerEvent) => {
      if (!pointerStartedDrawingOperation) return;
      const bounds = sceneElement.getBoundingClientRect();
      const world = scene.camera.screenToWorld({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
      const point = currentSnap?.point ?? world;
      toolMachine.replaceFirstPoint(point);
      pointerStartWorld = point;
      updateAssistant(event, false);
    };

    sceneElement.addEventListener('pointerdown', pointerDown);
    sceneElement.addEventListener('pointermove', pointerMove);
    sceneElement.addEventListener('pointerup', pointerUp);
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
      if (!target?.closest('.snap-settings') && !target?.closest('.snap-settings-trigger')) snapModesOpen = false;
    };
    window.addEventListener('keyup', keyUp);
    window.addEventListener('pointerdown', closeContextMenu);
    return () => {
      resetPointerInteraction = undefined;
      resizeObserver.disconnect();
      sceneElement.removeEventListener('pointerdown', pointerDown);
      sceneElement.removeEventListener('pointermove', pointerMove);
      sceneElement.removeEventListener('pointerup', pointerUp);
      sceneElement.removeEventListener('contextmenu', showCanvasContextMenu);
      sceneElement.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('pointerdown', closeContextMenu);
      if (wakeTimer) clearTimeout(wakeTimer);
      if (statusTimer) clearTimeout(statusTimer);
    };
  });
</script>

<svelte:head>
  <title>{tr('app.name')}</title>
  <meta name="description" content={tr('app.description')} />
</svelte:head>

<main class={`workspace ${layersOpen ? 'layers-open' : ''}`} data-font-size={fontSize}>
  <header class="topbar">
    <div class="brand"><span class="brand-mark">S</span><strong>Snapline</strong><span class="edition">CAD</span></div>
    <div class="file-menu-wrap"><button class={{ 'menu-trigger': true, open: fileMenuOpen }} aria-expanded={fileMenuOpen} onclick={() => fileMenuOpen = !fileMenuOpen}><ToolIcon name="fileMenu" /><span>{tr('menu.file')}</span><span class="menu-chevron" aria-hidden="true">⌄</span></button>
      {#if fileMenuOpen}<div class="file-menu" role="menu" tabindex="-1">
        <button role="menuitem" onclick={newDrawing}><ToolIcon name="newFile" /><span>{tr('menu.new')}</span></button>
        <button role="menuitem" onclick={openDrawing}><ToolIcon name="openFile" /><span>{tr('menu.open')}</span></button>
        <span class="file-menu-divider"></span>
        <button role="menuitem" onclick={() => saveDrawing()}><ToolIcon name="saveFile" /><span>{tr('menu.save')}</span><kbd>Ctrl+S</kbd></button>
        <button role="menuitem" onclick={() => saveDrawing(true)}><ToolIcon name="saveAs" /><span>{tr('menu.saveAs')}</span></button>
        <span class="file-menu-divider"></span>
        <button role="menuitem" onclick={importDrawingDxf}><ToolIcon name="importFile" /><span>{tr('menu.importDxf')}</span></button>
        <button role="menuitem" onclick={exportDrawingDxf}><ToolIcon name="exportFile" /><span>{tr('menu.exportDxf')}</span></button>
      </div>{/if}
    </div>
    <div class="help-menu-wrap"><button class={{ 'menu-trigger': true, open: helpMenuOpen }} aria-expanded={helpMenuOpen} onclick={() => helpMenuOpen = !helpMenuOpen}><ToolIcon name="help" /><span>{tr('menu.help')}</span><span class="menu-chevron" aria-hidden="true">⌄</span></button>
      {#if helpMenuOpen}<div class="help-menu" role="menu" tabindex="-1">
        <button role="menuitem" onclick={openKeyboardShortcuts}><span>{tr('menu.keyboardShortcuts')}</span></button>
      </div>{/if}
    </div>
    <div class="drawing-name">{currentName ?? tr('app.untitled')} <span class={{ 'saved-dot': true, unsaved: isDirty }}></span></div>
    <div class="top-actions"><button aria-label={tr('menu.undo')} title={tr('menu.undo')} disabled={!canUndo} onclick={undo}><ToolIcon name="undo" /></button><button aria-label={tr('menu.redo')} title={tr('menu.redo')} disabled={!canRedo} onclick={redo}><ToolIcon name="redo" /></button><button title={tr(selectedGroup ? 'menu.ungroup' : 'menu.group')} aria-label={tr(selectedGroup ? 'menu.ungroup' : 'menu.group')} disabled={selectedEntityIds.length < 2} onclick={() => selectedGroup ? ungroupSelected() : groupSelected()}><ToolIcon name="group" /></button><button aria-label={tr('menu.deleteSelection')} title={tr('menu.deleteSelection')} disabled={selectedEntityIds.length === 0 && selectedDimensionIds.length === 0} onclick={deleteSelected}><ToolIcon name="delete" /></button></div>
  </header>

  <aside class="toolrail" aria-label={tr('canvas.drawingTools')}>
    <button class={activeTool === 'select' ? 'tool active' : 'tool'} title={tr('tools.select')} aria-pressed={activeTool === 'select'} onclick={() => chooseTool('select')}><ToolIcon name="select" /></button>
    <span class="divider"></span>
    <button class={activeTool === 'move' ? 'tool active' : 'tool'} title={tr('tools.move')} aria-label={tr('tools.move')} aria-pressed={activeTool === 'move'} disabled={!canTransformSelection()} onclick={() => chooseTool('move')}><ToolIcon name="move" /></button>
    <button class={activeTool === 'copy' ? 'tool active' : 'tool'} title={tr('tools.copy')} aria-label={tr('tools.copy')} aria-pressed={activeTool === 'copy'} disabled={!canTransformSelection()} onclick={() => chooseTool('copy')}><ToolIcon name="copy" /></button>
    <button class={activeTool === 'rotate' ? 'tool active' : 'tool'} title={tr('tools.rotate')} aria-label={tr('tools.rotate')} aria-pressed={activeTool === 'rotate'} disabled={!canTransformSelection()} onclick={() => chooseTool('rotate')}><ToolIcon name="rotate" /></button>
    <button class={activeTool === 'mirror' ? 'tool active' : 'tool'} title={tr('tools.mirror')} aria-label={tr('tools.mirror')} aria-pressed={activeTool === 'mirror'} disabled={!canTransformSelection()} onclick={() => chooseTool('mirror')}><ToolIcon name="mirror" /></button>
    <button class={activeTool === 'scale' ? 'tool active' : 'tool'} title={tr('tools.scale')} aria-label={tr('tools.scale')} aria-pressed={activeTool === 'scale'} disabled={!canTransformSelection()} onclick={() => chooseTool('scale')}><ToolIcon name="scale" /></button>
    <span class="divider"></span>
    <button class={activeTool === 'line' ? 'tool active' : 'tool'} title={tr('tools.line')} aria-pressed={activeTool === 'line'} onclick={() => chooseTool('line')}><ToolIcon name="line" /></button>
    <button class={activeTool === 'polyline' ? 'tool active' : 'tool'} title={tr('tools.polyline')} aria-pressed={activeTool === 'polyline'} onclick={() => chooseTool('polyline')}><ToolIcon name="polyline" /></button>
    <button class={activeTool === 'rectangle' ? 'tool active' : 'tool'} title={tr('tools.rectangle')} aria-pressed={activeTool === 'rectangle'} onclick={() => chooseTool('rectangle')}><ToolIcon name="rectangle" /></button>
    <button class={activeTool === 'circle' ? 'tool active' : 'tool'} title={tr('tools.circle')} aria-pressed={activeTool === 'circle'} onclick={() => chooseTool('circle')}><ToolIcon name="circle" /></button>
    <button class={activeTool === 'arc' ? 'tool active' : 'tool'} title={tr('tools.arc')} aria-pressed={activeTool === 'arc'} onclick={() => chooseTool('arc')}><ToolIcon name="arc" /></button>
    <span class="divider"></span>
    <button class={isDimensionTool(activeTool) ? 'tool active' : 'tool'} title={tr('tools.dimensionLinear')} aria-pressed={isDimensionTool(activeTool)} onclick={() => chooseTool(isDimensionTool(activeTool) ? activeTool : 'dimensionLinear')}><ToolIcon name="dimension" /></button>
    <button class={activeTool === 'trim' ? 'tool active' : 'tool'} title={tr('tools.trim')} aria-pressed={activeTool === 'trim'} onclick={() => chooseTool('trim')}><ToolIcon name="trim" /></button>
  </aside>

  <section class={`drawing-area ${gridEnabled && gridStepPx >= 5 ? 'grid-visible' : ''}`} style={`--grid-step:${gridStepPx}px;--grid-x:${gridOriginX}px;--grid-y:${gridOriginY}px`}>
    <div class="canvas-stack">
      <canvas bind:this={sceneElement} class={activeTool === 'select' ? (selectHoverMove ? 'scene select-mode move-cursor' : 'scene select-mode') : 'scene'} aria-label={tr('canvas.drawingCanvas')}></canvas>
      <canvas bind:this={overlayElement} class="overlay" aria-hidden="true"></canvas>
    </div>
    <div class="canvas-label"><span class="live-dot"></span>{selection}</div>
    {#if contextMenu}
      <div class="canvas-context-menu" role="menu" tabindex="-1" style={`left:${contextMenu.x}px;top:${contextMenu.y}px`} onpointerdown={(event) => event.stopPropagation()}>
        {#if contextMenu.target === 'canvas'}
          <button role="menuitem" onclick={() => { chooseTool('select'); contextMenu = null; }}><ToolIcon name="select" /><span>{tr('tools.select')}</span></button>
          <span class="context-menu-divider"></span>
          <button role="menuitem" onclick={() => { chooseTool('line'); contextMenu = null; }}><ToolIcon name="line" /><span>{tr('tools.line')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('polyline'); contextMenu = null; }}><ToolIcon name="polyline" /><span>{tr('tools.polyline')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('rectangle'); contextMenu = null; }}><ToolIcon name="rectangle" /><span>{tr('tools.rectangle')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('circle'); contextMenu = null; }}><ToolIcon name="circle" /><span>{tr('tools.circle')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('arc'); contextMenu = null; }}><ToolIcon name="arc" /><span>{tr('tools.arc')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('dimensionLinear'); contextMenu = null; }}><ToolIcon name="dimension" /><span>{tr('tools.dimensionLinear')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('dimensionAligned'); contextMenu = null; }}><ToolIcon name="dimension" /><span>{tr('tools.dimensionAligned')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('dimensionRadial'); contextMenu = null; }}><ToolIcon name="dimension" /><span>{tr('tools.dimensionRadial')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('dimensionAngular'); contextMenu = null; }}><ToolIcon name="dimension" /><span>{tr('tools.dimensionAngular')}</span></button>
          <button role="menuitem" onclick={() => { chooseTool('trim'); contextMenu = null; }}><ToolIcon name="trim" /><span>{tr('tools.trim')}</span></button>
          <span class="context-menu-divider"></span>
          <button role="menuitem" onclick={() => { createConstructionAtCursor(); contextMenu = null; }}><span>{tr('shortcuts.construction')}</span><kbd>Ctrl+K</kbd></button>
          <button role="menuitem" disabled={!drawing.entities.some(entity => entity.layerId === CONSTRUCTION_LAYER_ID)} onclick={() => { deleteConstructions(); contextMenu = null; }}><span>{tr('shortcuts.deleteConstructions')}</span></button>
          <button role="menuitem" onclick={openSelectionMaskDialog}><span>{tr('shortcuts.selectionMask')}</span></button>
          {#if selectedEntityIds.length > 0}<span class="context-menu-divider"></span>{/if}
        {:else}
          <button role="menuitem" onclick={() => { chooseTool('select'); contextMenu = null; }}><ToolIcon name="select" /><span>{tr('tools.select')}</span></button>
          <span class="context-menu-divider"></span>
          <button role="menuitem" onclick={() => { createConstructionAtCursor(); contextMenu = null; }}><span>{tr('shortcuts.construction')}</span><kbd>Ctrl+K</kbd></button>
          <button role="menuitem" disabled={!drawing.entities.some(entity => entity.layerId === CONSTRUCTION_LAYER_ID)} onclick={() => { deleteConstructions(); contextMenu = null; }}><span>{tr('shortcuts.deleteConstructions')}</span></button>
          <button role="menuitem" onclick={openSelectionMaskDialog}><span>{tr('shortcuts.selectionMask')}</span></button>
          <span class="context-menu-divider"></span>
        {/if}
        {#if selectedEntityIds.length > 0}
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => { chooseTool('move'); contextMenu = null; }}><ToolIcon name="move" /><span>{tr('tools.move')}</span></button>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => { chooseTool('copy'); contextMenu = null; }}><ToolIcon name="copy" /><span>{tr('tools.copy')}</span></button>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => { chooseTool('rotate'); contextMenu = null; }}><ToolIcon name="rotate" /><span>{tr('tools.rotate')}</span></button>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => { chooseTool('mirror'); contextMenu = null; }}><ToolIcon name="mirror" /><span>{tr('tools.mirror')}</span></button>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => { chooseTool('scale'); contextMenu = null; }}><ToolIcon name="scale" /><span>{tr('tools.scale')}</span></button>
          <span class="context-menu-divider"></span>
          <button role="menuitem" disabled={selectedEntityIds.length < 2} onclick={() => { groupSelected(); contextMenu = null; }}><ToolIcon name="group" /><span>{tr('menu.group')}</span></button>
          <button role="menuitem" disabled={!selectedEntityIds.some(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined)} onclick={() => { ungroupSelected(); contextMenu = null; }}><ToolIcon name="group" /><span>{tr('menu.ungroup')}</span></button>
          <button role="menuitem" onclick={() => { deleteSelected(); contextMenu = null; }}><ToolIcon name="delete" /><span>{tr('menu.deleteSelection')}</span></button>
          <button role="menuitem" onclick={() => { bringSelectionToFront(); contextMenu = null; }}><ToolIcon name="bringToFront" /><span>{tr('menu.bringToFront')}</span></button>
          <button role="menuitem" onclick={() => { sendSelectionToBack(); contextMenu = null; }}><ToolIcon name="sendToBack" /><span>{tr('menu.sendToBack')}</span></button>
          <button role="menuitem" disabled={closedBoundaryIds().length === 0} onclick={() => { createHatch('solid'); contextMenu = null; }}><ToolIcon name="fill" /><span>{tr('menu.fill')}</span><kbd>Ctrl+B</kbd></button>
          <button role="menuitem" disabled={closedBoundaryIds().length === 0} onclick={() => { openHatchDialog(); contextMenu = null; }}><ToolIcon name="hatch" /><span>{tr('menu.hatch')}</span><kbd>Ctrl+H</kbd></button>
          <span class="context-menu-divider"></span>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => openOperationDialog('linear')}><ToolIcon name="duplicateLinear" /><span>{tr('tools.duplicateLinear')}</span></button>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => openOperationDialog('polar')}><ToolIcon name="duplicatePolar" /><span>{tr('tools.duplicatePolar')}</span></button>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => openOperationDialog('offset')}><ToolIcon name="offset" /><span>{tr('tools.offset')}</span></button>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => openOperationDialog('path')}><ToolIcon name="copyPath" /><span>{tr('tools.copyPath')}</span></button>
        {/if}
      </div>
    {/if}
    <div class="view-controls"><button aria-label={tr('canvas.zoomOut')} onclick={() => zoomBy(1 / 1.2)}>−</button><button aria-label={tr('canvas.zoomIn')} onclick={() => zoomBy(1.2)}>+</button><span class="control-divider"></span><button title={tr('menu.fit')} onclick={fitDrawing}>{tr('menu.fit')}</button></div>
    {#if activeTool === 'select' && selectedDimensionIds.length === 1}
      <div class="context-hud" role="group" aria-label={tr('canvas.dimension')}>
        <label class="hud-field"><span>{tr('hud.text')}</span><input type="text" autocomplete="off" bind:value={dimensionTextDraft} aria-label={tr('hud.text')} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); applyDimensionText(); } }} /></label>
        <label class="hud-field"><span>{tr('hud.toleranceUpper')}</span><input type="text" inputmode="decimal" autocomplete="off" bind:value={dimTolUpperDraft} aria-label={tr('hud.toleranceUpper')} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); applyDimensionText(); } }} /></label>
        <label class="hud-field"><span>{tr('hud.toleranceLower')}</span><input type="text" inputmode="decimal" autocomplete="off" bind:value={dimTolLowerDraft} aria-label={tr('hud.toleranceLower')} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); applyDimensionText(); } }} /></label>
        <button class="hud-mode" onclick={applyDimensionText}>{tr('menu.apply')}</button>
        <span class="hud-shortcut"># = {tr('hud.associative')}</span>
      </div>
    {/if}
    {#if operationActive || isDimensionTool(activeTool) || isDrawingTool(activeTool) || activeTool === 'trim' || (activeTool === 'select' && selectedDimensionIds.length !== 1) || activeTool === 'move' || activeTool === 'copy' || activeTool === 'rotate' || activeTool === 'mirror' || activeTool === 'scale'}
      <div class="context-hud" role="group" aria-label={tr(`tools.${activeTool}` as 'tools.line')}>
        {#if isDimensionTool(activeTool)}
          <div class="hud-modes">
            {#each dimensionTools as tool}
              <button class={activeTool === tool ? 'hud-mode active' : 'hud-mode'} aria-pressed={activeTool === tool} onclick={() => chooseTool(tool)}>{tr(`tools.${tool}` as TranslationKey)}</button>
            {/each}
          </div>
          {#if activeTool === 'dimensionRadial'}
            <div class="hud-modes">
              <button class={dimensionRadialMode === 'radius' ? 'hud-mode active' : 'hud-mode'} aria-pressed={dimensionRadialMode === 'radius'} onclick={() => dimensionRadialMode = 'radius'}>R</button>
              <button class={dimensionRadialMode === 'diameter' ? 'hud-mode active' : 'hud-mode'} aria-pressed={dimensionRadialMode === 'diameter'} onclick={() => dimensionRadialMode = 'diameter'}>Ø</button>
            </div>
          {/if}
          <span class="hud-hint">{tr(dimensionHintKey())}</span>
          {#if dimensionDistanceReady()}
            <label class="hud-field"><span>{tr('hud.distance')}</span><input type="text" inputmode="decimal" autocomplete="off" placeholder="—" bind:value={hudValues.distance} aria-label={tr('hud.distance')} /></label>
          {/if}
        {:else}
          {#if activeTool === 'trim'}
            <span class="hud-hint">{tr(trimRelimit ? 'hints.relimit' : 'hints.trim')}</span>
            <div class="hud-modes">
              <button class={!trimRelimit ? 'hud-mode active' : 'hud-mode'} aria-pressed={!trimRelimit} onclick={() => trimRelimit = false}>{tr('tools.trim')}</button>
              <button class={trimRelimit ? 'hud-mode active' : 'hud-mode'} aria-pressed={trimRelimit} onclick={() => trimRelimit = true}>{tr('tools.relimit')}</button>
            </div>
          {/if}
          {#if isDrawingTool(activeTool)}<span class="hud-hint">{tr(drawingHintKey())}</span>{/if}
          {#if activeTool === 'select'}<span class="hud-hint">{tr('hints.select')}</span>{/if}
          {#if activeTool === 'arc'}
            <div class="hud-modes">
              <button class={arcCounterClockwise ? 'hud-mode active' : 'hud-mode'} aria-pressed={arcCounterClockwise} onclick={() => setArcDirection(true)}>{tr('hud.ccw')}</button>
              <button class={!arcCounterClockwise ? 'hud-mode active' : 'hud-mode'} aria-pressed={!arcCounterClockwise} onclick={() => setArcDirection(false)}>{tr('hud.cw')}</button>
            </div>
          {/if}
          {#if isTransformTool(activeTool)}<span class="hud-hint">{tr(`hints.${activeTool}` as TranslationKey)}</span>{/if}
          {#each activeInputFields() as field, index}
            <label class="hud-field"><span>{tr(`hud.${field}` as 'hud.length')}</span><input type="text" inputmode="decimal" autocomplete="off" placeholder="—" bind:value={hudValues[field]} aria-label={tr(`hud.${field}` as 'hud.length')} onfocus={() => hudFieldIndex = index} /></label>
          {/each}
          {#if activeInputFields().length > 0}<span class="hud-shortcut">{tr('hud.legend')}</span>{/if}
        {/if}
      </div>
    {/if}
  </section>

  <button class="layer-sidebar-handle" aria-label={tr('layers.title')} title={tr('layers.title')} aria-expanded={layersOpen} aria-controls="layer-sidebar" onclick={() => layersOpen = !layersOpen}><ToolIcon name="layers" /></button>
  {#if layersOpen}
    <aside id="layer-sidebar" class="layer-panel layer-sidebar" aria-label={tr('layers.title')}>
      <div class="layer-panel-heading">
        <span>{tr('layers.title')}</span>
        <button aria-label={tr('layers.add')} title={tr('layers.add')} onclick={addLayer}>+</button>
      </div>
      {#each drawing.layers as layer, index (layer.id)}
        <div class={{ 'layer-row': true, 'active-layer': layer.id === drawing.activeLayerId }}>
          <div class="layer-select"><span class="layer-swatch" style={`background:${layer.color}`}></span>
            {#if editingLayerId === layer.id}
              <input class="layer-name-input" bind:this={layerNameInput} bind:value={layerNameDraft} aria-label={`${tr('layers.rename')}: ${layer.name}`} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); finishLayerRename(layer, true); } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishLayerRename(layer, false); } }} onblur={() => finishLayerRename(layer, true)} />
            {:else}
              <button class="layer-name" aria-pressed={layer.id === drawing.activeLayerId} title={tr('layers.renameHint')} onclick={() => setActiveLayer(layer.id)} ondblclick={(event) => beginLayerRename(event, layer)}>{layer.name}</button>
            {/if}
          </div>
          <button class="layer-move" aria-label={`${tr('layers.moveUp')}: ${layer.name}`} title={tr('layers.moveUp')} disabled={index === 0} onclick={() => moveLayer(layer.id, -1)}><ToolIcon name="chevronUp" /></button>
          <button class="layer-move" aria-label={`${tr('layers.moveDown')}: ${layer.name}`} title={tr('layers.moveDown')} disabled={index === drawing.layers.length - 1} onclick={() => moveLayer(layer.id, 1)}><ToolIcon name="chevronDown" /></button>
          <button class="layer-toggle" aria-pressed={layer.visible} aria-label={`${tr('layers.visible')}: ${layer.name}`} title={tr('layers.visible')} onclick={() => updateLayer(layer.id, { visible: !layer.visible })}><ToolIcon name="visible" /></button>
          <button class="layer-toggle" aria-pressed={layer.locked} aria-label={`${tr('layers.locked')}: ${layer.name}`} title={tr('layers.locked')} onclick={() => updateLayer(layer.id, { locked: !layer.locked })}><ToolIcon name="locked" /></button>
          <button class="layer-remove" aria-label={`${tr('layers.delete')}: ${layer.name}`} title={tr('layers.delete')} disabled={drawing.layers.length <= 1 || layer.id === GEOMETRY_LAYER_ID} onclick={() => deleteLayer(layer.id)}><ToolIcon name="deleteLayer" /></button>
          {#if layer.id === activeLayer.id}
            <div class="layer-properties">
              <label class="layer-color">{tr('layers.color')}<input aria-label={`${tr('layers.color')}: ${layer.name}`} title={tr('layers.color')} type="color" value={layer.color} onchange={(event) => updateLayer(layer.id, { color: event.currentTarget.value })}></label>
              <label>{tr('layers.lineWidth')}<input type="number" min="0.1" step="0.1" value={layer.lineWidth} onchange={(event) => updateLayer(layer.id, { lineWidth: Math.max(0.1, Number(event.currentTarget.value) || 0.1) })}></label>
              <label>{tr('layers.lineStyle')}<select aria-label={`${tr('layers.lineStyle')}: ${layer.name}`} value={layer.lineStyle} onchange={(event) => updateLayer(layer.id, { lineStyle: event.currentTarget.value as import('../core/storage/DocumentSchema').LineStyle })}>
                {#each ['solid', 'dashed', 'center', 'hidden'] as style}<option value={style}>{tr(`layers.styles.${style}` as TranslationKey)}</option>{/each}
              </select></label>
            </div>
          {/if}
        </div>
      {/each}
      {#if selectedEntityIds.length > 0 || selectedDimensionIds.length > 0}
        <div class="layer-move-selection">
          <span>{selectionLayerLabel()}</span>
          <select aria-label={tr('layers.moveTo')} value="" onchange={(event) => { moveSelectionToLayer(event.currentTarget.value); event.currentTarget.value = ''; }}>
            <option value="">{tr('layers.moveTo')}</option>
            {#each drawing.layers as layer (layer.id)}<option value={layer.id}>{layer.name}</option>{/each}
          </select>
        </div>
      {/if}
    </aside>
  {/if}
  <footer class="statusbar">
    <div class="status-left"><span class="coordinate">X&nbsp; {cursorPosition.x.toFixed(drawing.precision)}</span><span class="coordinate">Y&nbsp; {cursorPosition.y.toFixed(drawing.precision)}</span><span class="units">{drawing.units.toUpperCase()}</span>{#if statusMessage}<span class="status-message">{statusMessage}</span>{/if}</div>
    <div class="status-right"><select class="status-layer-select" aria-label={tr('layers.title')} value={drawing.activeLayerId} onchange={(event) => setActiveLayer(event.currentTarget.value)}>{#each drawing.layers as layer (layer.id)}<option value={layer.id} disabled={layer.locked || !layer.visible}>{layer.name}</option>{/each}</select><button class={gridEnabled ? 'status-toggle on' : 'status-toggle'} aria-pressed={gridEnabled} onclick={() => gridEnabled = !gridEnabled}>{tr('status.grid')}</button><button class={snapEnabled ? 'status-toggle on' : 'status-toggle'} aria-pressed={snapEnabled} onclick={() => { snapEnabled = !snapEnabled; if (!snapEnabled) overlay.clear(); }}>{tr('status.snap')}</button><button class={snapModesOpen ? 'status-toggle snap-settings-trigger on' : 'status-toggle snap-settings-trigger'} aria-label={tr('status.snapSettings')} title={tr('status.snapSettings')} aria-expanded={snapModesOpen} onclick={() => snapModesOpen = !snapModesOpen}><ToolIcon name="snap" /><span>⌄</span></button><button class={settingsOpen ? 'status-toggle on' : 'status-toggle'} aria-label={tr('settings.title')} title={tr('settings.title')} aria-expanded={settingsOpen} onclick={() => settingsOpen = !settingsOpen}><ToolIcon name="settings" /></button><span class="zoom-readout">{zoomPercent}</span></div>
    {#if snapModesOpen}
      <div class="snap-settings" role="group" aria-label={tr('status.snapSettings')}>
        <strong>{tr('status.snapSettings')}</strong>
        <label class="snap-setting-number">{tr('assistant.gridSpacing')}<input type="number" min="0.001" step="1" value={gridSpacing} onchange={(event) => { gridSpacing = Math.max(0.001, Number(event.currentTarget.value) || 10); syncGridPattern(); }}></label>
        <label class="snap-setting-number">{tr('assistant.percentPoint')}<input type="number" min="1" max="99" step="1" value={percentPoint} onchange={(event) => percentPoint = Math.max(1, Math.min(99, Number(event.currentTarget.value) || 50))}></label>
        <label class="snap-setting-number">{tr('shortcuts.constructionAngles')}<input type="text" bind:value={baseAnglesInput}></label>
        <label class="snap-setting-number">{tr('shortcuts.additionalConstructionAngles')}<input type="text" bind:value={additionalAnglesInput}></label>
        <div class="snap-filter-list">
          {#each snapTypes as snapType}
            <label><input type="checkbox" checked={snapFilter[snapType]} aria-label={tr(`snap.${snapType}` as TranslationKey)} onchange={(event) => snapFilter = { ...snapFilter, [snapType]: event.currentTarget.checked }}>{tr(`snap.${snapType}` as TranslationKey)}</label>
          {/each}
        </div>
      </div>
    {/if}
  </footer>
  <dialog class="keyboard-dialog" bind:this={hatchDialog} aria-labelledby="hatch-dialog-title">
    <div class="keyboard-dialog-heading">
      <h2 id="hatch-dialog-title">{tr('hatch.title')}</h2>
      <button class="keyboard-dialog-close" aria-label={tr('shortcuts.close')} onclick={() => hatchDialog.close()}>×</button>
    </div>
    <div class="shortcut-grid">
      <span>{tr('hatch.pattern')}</span>
      <select bind:value={hatchPatternId} aria-label={tr('hatch.pattern')}>{#each HATCH_PATTERNS as pattern}<option value={pattern.id}>{pattern.name}</option>{/each}</select>
      <span>{tr('hatch.spacing')}</span>
      <input type="number" min="0.001" step="0.5" bind:value={hatchSpacing} aria-label={tr('hatch.spacing')} />
      <span>{tr('hatch.angle')}</span>
      <input type="number" step="1" bind:value={hatchAngleDeg} aria-label={tr('hatch.angle')} />
    </div>
    <div class="edit-objects-actions">
      <button onclick={applyHatchDialog}>{tr('menu.apply')}</button>
      <button onclick={() => hatchDialog.close()}>{tr('shortcuts.close')}</button>
    </div>
  </dialog>
  <dialog class="keyboard-dialog shortcuts-dialog" bind:this={keyboardDialog} aria-labelledby="keyboard-shortcuts-title">
    <div class="keyboard-dialog-heading">
      <h2 id="keyboard-shortcuts-title">{tr('shortcuts.title')}</h2>
      <button class="keyboard-dialog-close" aria-label={tr('shortcuts.close')} onclick={() => keyboardDialog.close()}>×</button>
    </div>
    <div class="shortcut-grid shortcut-grid-2col">
      <span>{tr('menu.save')}</span><kbd>Ctrl+S</kbd>
      <span>{tr('menu.undo')}</span><kbd>Ctrl+Z</kbd>
      <span>{tr('menu.redo')}</span><kbd>Ctrl+Shift+Z / Ctrl+Y</kbd>
      <span>{tr('shortcuts.selectAll')}</span><kbd>Ctrl+A</kbd>
      <span>{tr('shortcuts.cut')}</span><kbd>Ctrl+X</kbd>
      <span>{tr('shortcuts.copy')}</span><kbd>Ctrl+C</kbd>
      <span>{tr('shortcuts.paste')}</span><kbd>Ctrl+V</kbd>
      <span>{tr('menu.group')}</span><kbd>Ctrl+G</kbd>
      <span>{tr('menu.ungroup')}</span><kbd>Ctrl+Shift+G</kbd>
      <span>{tr('menu.deleteSelection')}</span><kbd>Delete / Backspace</kbd>
      <span>{tr('shortcuts.nudge')}</span><kbd>↑ ↓ ← →</kbd>
      <span>{tr('shortcuts.nudgeFast')}</span><kbd>Ctrl+↑/↓/←/→</kbd>
      <span>{tr('shortcuts.copyModifier')}</span><kbd>Ctrl / Alt</kbd>
      <span>{tr('shortcuts.addSelectModifier')}</span><kbd>Shift / Ctrl / Cmd</kbd>
      <span>{tr('shortcuts.snapOverride')}</span><kbd>C E G I M N O P Q T V Z %</kbd>
      <span>{tr('shortcuts.radialMode')}</span><kbd>Tab</kbd>
      <span>{tr('shortcuts.commitHud')}</span><kbd>Enter</kbd>
      <span>{tr('shortcuts.cancel')}</span><kbd>Esc</kbd>
      <span>{tr('shortcuts.nextHudField')}</span><kbd>Tab</kbd>
      <span>{tr('menu.open')}</span><kbd>Ctrl+O</kbd>
      <span>{tr('menu.new')}</span><kbd>Ctrl+N</kbd>
      <span>{tr('menu.editObjects')}</span><kbd>Ctrl+I</kbd>
      <span>{tr('layers.title')}</span><kbd>Ctrl+L</kbd>
      <span>{tr('menu.fit')}</span><kbd>Ctrl+F</kbd>
      <span>{tr('shortcuts.construction')}</span><kbd>Ctrl+K</kbd>
      <span>{tr('shortcuts.construction')}</span><kbd>Ctrl+Shift+drag</kbd>
      <span>{tr('tools.select')}</span><kbd>V</kbd>
      <span>{tr('tools.line')}</span><kbd>L</kbd>
      <span>{tr('tools.polyline')}</span><kbd>P</kbd>
      <span>{tr('tools.rectangle')}</span><kbd>R</kbd>
      <span>{tr('tools.circle')}</span><kbd>C</kbd>
      <span>{tr('tools.arc')}</span><kbd>A</kbd>
      <span>{tr('tools.trim')}</span><kbd>T</kbd>
      <span>{tr('tools.move')}</span><kbd>M</kbd>
      <span>{tr('tools.copy')}</span><kbd>O</kbd>
      <span>{tr('shortcuts.dimensionCycle')}</span><kbd>D</kbd>
      <span>{tr('tools.rotate')}</span><kbd>Shift+R</kbd>
      <span>{tr('tools.mirror')}</span><kbd>Shift+M</kbd>
      <span>{tr('tools.scale')}</span><kbd>Shift+S</kbd>
    </div>
  </dialog>
  <dialog class="keyboard-dialog" bind:this={editDialog} aria-labelledby="edit-objects-title">
    <div class="keyboard-dialog-heading">
      <h2 id="edit-objects-title">{tr('menu.editObjects')}</h2>
      <button class="keyboard-dialog-close" aria-label={tr('shortcuts.close')} onclick={() => editDialog.close()}>×</button>
    </div>
    <div class="shortcut-grid">
      <span>{tr('layers.title')}</span>
      <select bind:value={editLayerId} aria-label={tr('layers.title')}>{#each drawing.layers as layer (layer.id)}<option value={layer.id}>{layer.name}</option>{/each}</select>
      <span>{tr('layers.color')}</span>
      <input type="color" bind:value={editColor} aria-label={tr('layers.color')} />
      <span>{tr('layers.lineWidth')}</span>
      <input type="number" min="0.1" step="0.1" bind:value={editLineWidth} aria-label={tr('layers.lineWidth')} />
      <span>{tr('layers.lineStyle')}</span>
      <select bind:value={editLineStyle} aria-label={tr('layers.lineStyle')}>{#each ['solid', 'dashed', 'center', 'hidden'] as style}<option value={style}>{tr(`layers.styles.${style}` as TranslationKey)}</option>{/each}</select>
    </div>
    <div class="edit-objects-actions">
      <button onclick={applyEditObjects}>{tr('menu.apply')}</button>
      <button onclick={() => editDialog.close()}>{tr('shortcuts.close')}</button>
    </div>
  </dialog>
  <dialog class="keyboard-dialog" bind:this={operationDialog} aria-labelledby="operation-dialog-title">
    <div class="keyboard-dialog-heading">
      <h2 id="operation-dialog-title">{tr(operationTitleKey(operationKind))}</h2>
      <button class="keyboard-dialog-close" aria-label={tr('shortcuts.close')} onclick={() => operationDialog.close()}>×</button>
    </div>
    <div class="shortcut-grid">
      {#if operationKind === 'linear'}
        <span>{tr('operations.countX')}</span><input type="number" min="1" step="1" bind:value={opCountX} aria-label={tr('operations.countX')} />
        <span>{tr('operations.countY')}</span><input type="number" min="1" step="1" bind:value={opCountY} aria-label={tr('operations.countY')} />
        <span>{tr('operations.stepX')}</span><input type="number" step="any" bind:value={opStepX} aria-label={tr('operations.stepX')} />
        <span>{tr('operations.stepY')}</span><input type="number" step="any" bind:value={opStepY} aria-label={tr('operations.stepY')} />
      {:else if operationKind === 'polar'}
        <span>{tr('operations.count')}</span><input type="number" min="2" step="1" bind:value={opCount} aria-label={tr('operations.count')} />
        <span>{tr('operations.centerX')}</span><input type="number" step="any" bind:value={opCenterX} aria-label={tr('operations.centerX')} />
        <span>{tr('operations.centerY')}</span><input type="number" step="any" bind:value={opCenterY} aria-label={tr('operations.centerY')} />
        <span>{tr('operations.totalAngle')}</span><input type="number" step="any" bind:value={opTotalAngle} aria-label={tr('operations.totalAngle')} />
        <span>{tr('operations.rotateObjects')}</span><input type="checkbox" bind:checked={opRotateObjects} aria-label={tr('operations.rotateObjects')} />
      {:else if operationKind === 'offset'}
        <span>{tr('operations.distance')}</span><input type="number" step="any" bind:value={opDistance} aria-label={tr('operations.distance')} />
      {:else}
        <span>{tr('operations.path')}</span>
        <select bind:value={opPathId} aria-label={tr('operations.path')}>
          {#each drawing.entities.filter(entity => entity.type === 'line' || entity.type === 'polyline') as path (path.id)}
            <option value={path.id}>{entityLabel(path.type)} · {path.id}</option>
          {/each}
        </select>
        <span>{tr('operations.count')}</span><input type="number" min="2" step="1" bind:value={opPathCount} aria-label={tr('operations.count')} />
        <span>{tr('operations.step')}</span><input type="number" step="any" bind:value={opPathStep} aria-label={tr('operations.step')} />
        <span>{tr('operations.rotateToPath')}</span><input type="checkbox" bind:checked={opRotateToPath} aria-label={tr('operations.rotateToPath')} />
      {/if}
    </div>
    {#if operationError}<p class="operation-error">{tr('operations.invalid')}</p>{/if}
    <div class="edit-objects-actions">
      <button onclick={applyOperation}>{tr('menu.apply')}</button>
      <button onclick={() => operationDialog.close()}>{tr('shortcuts.close')}</button>
    </div>
  </dialog>
  <dialog class="keyboard-dialog" bind:this={selectionMaskDialog} aria-labelledby="selection-mask-title">
    <div class="keyboard-dialog-heading">
      <h2 id="selection-mask-title">{tr('shortcuts.selectionMask')}</h2>
      <button class="keyboard-dialog-close" aria-label={tr('shortcuts.close')} onclick={() => selectionMaskDialog.close()}>×</button>
    </div>
    <div class="shortcut-grid">
      <span>{tr('shortcuts.maskTypes')}</span>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        {#each ['line', 'polyline', 'rectangle', 'circle', 'arc'] as type}
          <label style="display:flex;align-items:center;gap:4px;">
            <input type="checkbox" checked={maskTypes[type] !== false} aria-label={tr(`tools.${type}` as TranslationKey)} onchange={(event) => maskTypes = { ...maskTypes, [type]: event.currentTarget.checked }}>
            {tr(`tools.${type}` as TranslationKey)}
          </label>
        {/each}
      </div>
      <span>{tr('shortcuts.maskLayers')}</span>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        {#each drawing.layers as layer (layer.id)}
          <label style="display:flex;align-items:center;gap:4px;">
            <input type="checkbox" checked={maskLayers[layer.id] !== false} aria-label={layer.name} onchange={(event) => maskLayers = { ...maskLayers, [layer.id]: event.currentTarget.checked }}>
            {layer.name}
          </label>
        {/each}
      </div>
      <span>{tr('shortcuts.maskColors')}</span>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        {#each [...new Set(drawing.entities.map(entity => effectiveEntityColor(entity)))] as color}
          <label style="display:flex;align-items:center;gap:4px;">
            <input type="checkbox" checked={maskColors[color] !== false} aria-label={color} onchange={(event) => maskColors = { ...maskColors, [color]: event.currentTarget.checked }}>
            <span style={`display:inline-block;width:12px;height:12px;border-radius:2px;background:${color};border:1px solid #555;`}></span>
            {color}
          </label>
        {/each}
      </div>
    </div>
    <div class="edit-objects-actions">
      <button onclick={applySelectionMask}>{tr('menu.apply')}</button>
      <button onclick={clearSelectionMask}>{tr('shortcuts.clearMask')}</button>
      <button onclick={() => selectionMaskDialog.close()}>{tr('shortcuts.close')}</button>
    </div>
  </dialog>
  <SettingsDialog open={settingsOpen} themes={allThemes} activeThemeId={activeThemeId} customThemes={customThemes} language={locale} fontSize={fontSize} themeLabel={themeLabel}
    onClose={() => settingsOpen = false} onThemeChange={(id) => activeThemeId = id} onLanguageChange={setLanguage} onImportTheme={importThemeFile} onRemoveTheme={removeCustomTheme} onFontSizeChange={(value) => fontSize = value} />
</main>

<style>
  :root {
    --sl-bg-primary: #0b0e13; --sl-bg-secondary: #11151c; --sl-bg-elevated: #171d25;
    --sl-surface: #191f28; --sl-surface-hover: #27313b; --sl-surface-active: #19322f;
    --sl-border: #202630; --sl-border-strong: #35404d;
    --sl-text-primary: #e6eaf0; --sl-text-muted: #7f8a9a;
    --sl-accent: #7de3c0; --sl-accent-contrast: #081014; --sl-accent-text: #a4f3d9;
    --sl-input-bg: #0c1114; --sl-overlay-bg: rgba(17, 23, 28, .96); --sl-shadow: rgba(0, 0, 0, .5);
    --sl-canvas-bg: #10141a; --sl-grid-minor: #28313c; --sl-grid-major: #35404d;
    --sl-button-height: 36px;
    --sl-menu-item-height: 28px;
    --sl-menu-font-size: var(--sl-font-sm);
    --sl-font-mono: ui-monospace, SFMono-Regular, Menlo, monospace;
    --sl-font-xs: 11px; --sl-font-sm: 12px; --sl-font-md: 13px; --sl-font-lg: 14px; --sl-font-xl: 16px;
  }
  :global(*) { box-sizing: border-box; }
  :global(html, body, #app) { margin: 0; width: 100%; height: 100%; overflow: hidden; }
  :global(body) { font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--sl-bg-primary); color: var(--sl-text-primary); }
  .workspace { position: relative; display: grid; width: 100%; height: 100%; grid-template-columns: 66px minmax(0, 1fr) 0; grid-template-rows: 60px 1fr 48px; background: var(--sl-bg-primary); font-size: var(--sl-font-md); }
  .workspace.layers-open { grid-template-columns: 66px minmax(0, 1fr) clamp(240px, 30vw, 330px); }
  .workspace[data-font-size='compact'] { --sl-font-xs: 10px; --sl-font-sm: 11px; --sl-font-md: 12px; --sl-font-lg: 13px; --sl-font-xl: 15px; }
  .workspace[data-font-size='large'] { --sl-font-xs: 12px; --sl-font-sm: 13px; --sl-font-md: 14px; --sl-font-lg: 15px; --sl-font-xl: 18px; }
  .topbar { grid-column: 1 / -1; display: flex; align-items: center; padding: 0 18px; border-bottom: 1px solid var(--sl-border); background: var(--sl-bg-secondary); }
  .brand { display: flex; align-items: center; gap: 9px; font-size: var(--sl-font-lg); letter-spacing: -.02em; }
  .brand-mark { display: grid; place-items: center; width: 25px; height: 25px; border-radius: 7px; color: var(--sl-accent-contrast); background: var(--sl-accent); font-size: var(--sl-font-lg); font-weight: 800; }
  .edition { color: var(--sl-text-muted); font-size: 10px; font-weight: 700; letter-spacing: .12em; }
  .drawing-name { position: absolute; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; color: var(--sl-text-muted); font-size: var(--sl-font-lg); }
  .saved-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--sl-text-muted); }
  .saved-dot.unsaved { background: #f0ad4e; }
  .top-actions { display: flex; gap: 7px; margin-left: auto; }
  .file-menu-wrap { position: relative; margin-left: 22px; }
  .help-menu-wrap { position: relative; margin-left: 6px; }
  .menu-trigger { display: flex; align-items: center; gap: 9px; height: var(--sl-button-height); padding: 0 11px; font-size: var(--sl-font-md); font-weight: 550; }
  .menu-trigger :global(svg) { width: 18px; height: 18px; }
  .menu-chevron { font-size: var(--sl-font-sm); transition: transform 120ms ease; }
  .menu-trigger.open .menu-chevron { transform: rotate(180deg); }
  .file-menu { position: absolute; z-index: 4; top: 43px; left: 0; display: grid; min-width: 220px; padding: 6px; }
  .file-menu button { display: flex; align-items: center; justify-content: flex-start; gap: 9px; min-width: 0; height: var(--sl-menu-item-height); min-height: var(--sl-menu-item-height); padding: 5px 9px; text-align: left; font-size: var(--sl-menu-font-size); white-space: nowrap; }
  .file-menu button :global(svg) { width: 16px; height: 16px; flex: none; }
  .file-menu kbd { margin-left: auto; }
  .file-menu-divider { height: 1px; margin: 4px 5px; background: var(--sl-border); }
  .help-menu { position: absolute; z-index: 4; top: 43px; left: 6px; display: grid; min-width: 210px; padding: 6px; }
  .help-menu button { display: flex; align-items: center; height: var(--sl-menu-item-height); padding: 5px 9px; text-align: left; font-size: var(--sl-menu-font-size); }
  .keyboard-dialog { width: min(520px, calc(100% - 32px)); }
  .keyboard-dialog::backdrop { background: #05070a99; }
  .keyboard-dialog-heading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .keyboard-dialog-heading h2 { margin: 0; }
  .keyboard-dialog-close { width: 32px; height: 32px; font-size: 20px; }
  .shortcut-grid { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; row-gap: 6px; font-size: var(--sl-font-sm); }
  .shortcut-grid kbd { min-width: 42px; margin-left: 18px; }
  .shortcut-grid select, .shortcut-grid input { min-width: 90px; margin-left: 18px; }
  .shortcut-grid input[type='color'] { min-width: 42px; }
  .shortcut-grid input[type='checkbox'] { min-width: 0; width: auto; }
  .shortcuts-dialog { width: min(860px, calc(100% - 32px)); }
  .shortcut-grid-2col { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto; column-gap: 16px; }
  .shortcut-grid-2col kbd { margin-left: 0; }
  .operation-error { margin: 10px 0 0; color: #f0ad4e; font-size: var(--sl-font-sm); }
  .edit-objects-actions { display: flex; gap: 8px; margin-top: 14px; }
  .edit-objects-actions button { padding: 6px 12px; }
  .top-actions button { min-width: var(--sl-button-height); height: var(--sl-button-height); }
  .file-menu-wrap .file-menu button { min-width: 0; height: var(--sl-menu-item-height); min-height: var(--sl-menu-item-height); font-size: var(--sl-menu-font-size); }
  .top-actions :global(svg) { width: 18px; height: 18px; flex: none; vertical-align: middle; }
  .toolrail { z-index: 1; display: flex; flex-direction: column; align-items: center; gap: 7px; padding: 14px 0; border-right: 1px solid var(--sl-border); background: var(--sl-bg-secondary); }
  .tool { display: grid; place-items: center; width: var(--sl-button-height); height: var(--sl-button-height); }
  .tool :global(svg) { width: 20px; height: 20px; }
  .divider { width: 30px; height: 1px; margin: 4px 0; background: var(--sl-border); }
  .drawing-area { position: relative; min-width: 0; min-height: 0; background-color: var(--sl-canvas-bg); }
  .drawing-area.grid-visible { background-image: radial-gradient(var(--sl-grid-minor) 0.7px, transparent .7px), radial-gradient(var(--sl-grid-major) 0.9px, transparent .9px); background-size: var(--grid-step) var(--grid-step), calc(var(--grid-step) * 5) calc(var(--grid-step) * 5); background-position: var(--grid-x) var(--grid-y); }
  .canvas-stack { position: absolute; inset: 0; }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
  .scene { touch-action: none; cursor: crosshair; }
  .scene.select-mode { cursor: default; }
  .scene.select-mode.move-cursor { cursor: move; }
  .overlay { pointer-events: none; }
  .canvas-label { position: absolute; bottom: 17px; left: 19px; display: flex; align-items: center; gap: 8px; color: var(--sl-text-muted); font-size: 9px; font-weight: 700; letter-spacing: .1em; pointer-events: none; }
  .canvas-context-menu { position: absolute; z-index: 5; display: grid; min-width: 210px; max-height: calc(100% - 8px); overflow: auto; padding: 5px; font-size: var(--sl-menu-font-size); }
  .canvas-context-menu button { display: flex; align-items: center; gap: 9px; min-height: var(--sl-menu-item-height); padding: 5px 9px; text-align: left; font-size: var(--sl-menu-font-size); }
  .canvas-context-menu button :global(svg) { width: 18px; height: 18px; }
  .context-menu-divider { height: 1px; margin: 4px 2px; background: var(--sl-border); }
  .layer-panel { position: absolute; z-index: 2; top: 14px; right: 14px; display: grid; gap: 8px; width: min(330px, calc(100% - 28px)); max-height: calc(100% - 28px); overflow: auto; font-size: var(--sl-font-sm); }
  .layer-panel-heading, .layer-row { display: flex; align-items: center; gap: 7px; }
  .layer-panel-heading { justify-content: space-between; padding-bottom: 5px; border-bottom: 1px solid var(--sl-border); }
  .layer-panel-heading > span { font-weight: 700; }
  .layer-move-selection { display: flex; align-items: center; gap: 7px; }
  .layer-move-selection > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .layer-row { flex-wrap: wrap; gap: 4px; padding: 5px; border-radius: 5px; }
  .layer-row.active-layer { background: var(--sl-surface-active); }
  .layer-select { display: flex; flex: 1; align-items: center; gap: 7px; min-width: 90px; padding: 5px; text-align: left; }
  .layer-panel button.layer-name { flex: 1; min-width: 0; overflow: hidden; padding: 5px 3px; text-align: left; text-overflow: ellipsis; white-space: nowrap; font-size: var(--sl-font-sm); }
  .layer-name-input { flex: 1; min-width: 0; border-color: var(--sl-accent); outline: none; }
  .layer-swatch { width: 11px; height: 11px; flex: none; border: 1px solid var(--sl-text-muted); border-radius: 50%; }
  .layer-toggle, .layer-remove, .layer-move { width: 24px; height: 24px; padding: 0; display: grid; place-items: center; }
  :global(.layer-toggle svg), :global(.layer-remove svg), :global(.layer-move svg) { width: 16px; height: 16px; }
  .layer-properties { display: grid; grid-template-columns: 64px 96px 1fr; gap: 6px; width: 100%; padding: 4px 3px 1px; border-top: 1px solid var(--sl-border); }
  .layer-properties input, .layer-properties select { min-width: 0; }
  .layer-properties input[type="color"] { width: 32px; align-self: center; justify-self: center; }
  .layer-properties label { display: flex; flex-direction: column; align-items: stretch; grid-column: span 1; gap: 2px; }
  .layer-properties label input { width: 100%; }
  .layer-properties label.layer-color { align-items: center; text-align: center; }
  .layer-properties label.layer-color input { width: 32px; }
  .live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--sl-accent); box-shadow: 0 0 9px var(--sl-accent); }
  .view-controls { position: absolute; right: 18px; bottom: 14px; display: flex; align-items: center; gap: 9px; padding: 5px 7px; border: 1px solid var(--sl-border); border-radius: 8px; background: var(--sl-bg-elevated); color: var(--sl-text-muted); font-size: 10px; }
  .view-controls button { min-width: 20px; height: 20px; }
  .context-hud { position: absolute; top: 18px; left: 50%; display: flex; flex-wrap: wrap; align-items: end; gap: 9px; max-width: calc(100% - 24px); padding: 9px 11px; transform: translateX(-50%); border: 1px solid var(--sl-border); border-radius: 9px; background: var(--sl-overlay-bg); box-shadow: 0 8px 26px var(--sl-shadow); }
  .hud-field { display: grid; gap: 5px; color: var(--sl-text-muted); font-size: 9px; }
  .hud-hint { align-self: center; color: var(--sl-text-muted); font-size: var(--sl-font-xs); white-space: nowrap; }
  .hud-modes { display: flex; align-items: center; gap: 3px; padding: 2px; border: 1px solid var(--sl-border-strong); border-radius: 6px; background: var(--sl-input-bg); }
  .hud-mode { height: 24px; padding: 0 8px; font-size: var(--sl-font-xs); white-space: nowrap; }
  .hud-field input { width: 82px; outline: none; font-family: var(--sl-font-mono); }
  .hud-field input:focus { border-color: var(--sl-accent); box-shadow: 0 0 0 2px var(--sl-accent); }
  .hud-shortcut { padding: 0 2px 7px; color: var(--sl-text-muted); font-size: 9px; white-space: nowrap; }
  .control-divider { width: 1px; height: 14px; background: var(--sl-border); }
  .statusbar { position: relative; grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; padding: 0 13px 0 70px; border-top: 1px solid var(--sl-border); background: var(--sl-bg-secondary); color: var(--sl-text-muted); font-size: var(--sl-font-sm); }
  .status-left, .status-right { display: flex; align-items: center; }
  .status-left { gap: 15px; }
  .status-right { gap: 7px; }
  .coordinate { font-variant-numeric: tabular-nums; }
  .units { padding-left: 12px; border-left: 1px solid var(--sl-border); color: var(--sl-text-primary); font-size: 8px; font-weight: 700; letter-spacing: .1em; }
  .status-message { color: #f0ad4e; font-size: var(--sl-font-xs); }
  .status-layer-select { min-width: 90px; max-width: 160px; height: var(--sl-button-height); padding: 4px 8px; border: 1px solid var(--sl-border-strong); border-radius: 6px; background: var(--sl-surface); color: var(--sl-text-primary); font-size: var(--sl-font-xs); }
  .status-layer-select:hover { background: var(--sl-surface-hover); }
  .status-toggle { min-height: var(--sl-button-height); padding: 4px 8px; font-size: var(--sl-font-xs); }
  .status-toggle :global(svg) { width: 18px; height: 18px; }
  .status-toggle.snap-settings-trigger { display: flex; align-items: center; justify-content: center; gap: 5px; min-width: 42px; }
  .snap-settings-trigger span { font-size: var(--sl-font-sm); line-height: 1; }
  .snap-settings { position: absolute; z-index: 4; right: 88px; bottom: 42px; display: grid; gap: 8px; width: 250px; font-size: var(--sl-font-sm); }
  .snap-setting-number { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .snap-setting-number input { width: 76px; }
  .snap-filter-list { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .snap-filter-list label { display: flex; align-items: center; gap: 5px; }
  .zoom-readout { color: var(--sl-text-primary); font-variant-numeric: tabular-nums; }
  :global(.workspace :where(input:not([type='checkbox']):not([type='color']), select)) { height: 28px; padding: 4px 7px; border: 1px solid var(--sl-border-strong); border-radius: 6px; background: var(--sl-input-bg); color: var(--sl-text-primary); font: inherit; font-size: var(--sl-font-sm); }
  :global(.workspace :where(input[type='color'])) { padding: 2px; border: 1px solid var(--sl-border-strong); border-radius: 6px; background: var(--sl-input-bg); }
  :global(.workspace :where(input[type='checkbox'])) { accent-color: var(--sl-accent); }
  :global(.workspace :where(kbd)) { padding: 4px 7px; border: 1px solid var(--sl-border-strong); border-radius: 6px; background: var(--sl-input-bg); color: var(--sl-text-primary); font-family: var(--sl-font-mono); font-size: var(--sl-font-xs); text-align: center; }
  :global(.workspace h2) { font-size: var(--sl-font-xl); }
  :global(.workspace h3) { font-size: var(--sl-font-md); }
  :global(.workspace .settings-dialog), :global(.workspace .keyboard-dialog), :global(.workspace .layer-panel), :global(.workspace .snap-settings), :global(.workspace .file-menu), :global(.workspace .help-menu), :global(.workspace .canvas-context-menu) { border: 1px solid var(--sl-border-strong); border-radius: 10px; background: var(--sl-bg-elevated); color: var(--sl-text-primary); box-shadow: 0 16px 50px var(--sl-shadow); }
  :global(.workspace .settings-dialog), :global(.workspace .keyboard-dialog), :global(.workspace .layer-panel), :global(.workspace .snap-settings) { padding: 16px; }
  :global(.workspace button) { font: inherit; border: 1px solid var(--sl-border-strong); border-radius: 6px; background: var(--sl-surface); color: var(--sl-text-primary); cursor: pointer; }
  :global(.workspace button:focus), :global(.workspace select:focus) { outline: none; }
  :global(html.kb-focus .workspace button:focus), :global(html.kb-focus .workspace select:focus) { outline: 2px solid var(--sl-accent); outline-offset: 1px; }
  :global(.workspace button:hover) { background: var(--sl-surface-hover); }
  :global(.workspace button:disabled) { opacity: .85; cursor: default; }
  :global(.workspace button.active), :global(.workspace button.open), :global(.workspace button.on), :global(.workspace button[aria-pressed='true']) { background: var(--sl-surface-active); color: var(--sl-accent); }
  :global(.workspace button svg) { color: var(--sl-text-muted); }
  :global(.workspace button.active svg), :global(.workspace button.open svg), :global(.workspace button.on svg), :global(.workspace button[aria-pressed='true'] svg) { color: var(--sl-accent); }
  .layer-sidebar-handle { position: absolute; z-index: 6; top: 50%; right: 0; display: grid; place-items: center; width: var(--sl-button-height); height: var(--sl-button-height); padding: 0; transform: translateY(-50%); border-radius: 6px; }
  .layer-sidebar-handle :global(svg) { width: 18px; height: 18px; }
  .workspace.layers-open .layer-sidebar-handle { right: clamp(240px, 30vw, 330px); }
  :global(.workspace .layer-panel.layer-sidebar) { position: relative; z-index: 1; grid-column: 3; grid-row: 2; top: auto; right: auto; bottom: auto; box-sizing: border-box; align-content: start; width: 100%; min-width: 0; max-width: none; max-height: none; height: 100%; padding: 14px; border: 0; border-left: 1px solid var(--sl-border); border-radius: 0; background: var(--sl-bg-secondary); box-shadow: none; }
  @media (max-width: 680px) { .drawing-name { display: none; } .workspace { grid-template-columns: 56px minmax(0, 1fr) 0; } .workspace.layers-open { grid-template-columns: 56px minmax(0, 1fr) clamp(220px, 45vw, 280px); } .workspace.layers-open .layer-sidebar-handle { right: clamp(220px, 45vw, 280px); } .statusbar { padding-left: 55px; } .status-left { gap: 8px; } }
</style>
