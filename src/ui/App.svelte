<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { SnaplineDocument } from '../core/storage/DocumentSchema';
  import { SceneCanvas } from '../canvas/SceneCanvas';
  import { OverlayCanvas } from '../canvas/OverlayCanvas';
  import { SnapEngine } from '../core/assistant/SnapEngine';
  import type { SnapType } from '../core/assistant/SnapTypes';
  import { cloneEntities, entityBounds, rectangleCorners, translateEntity } from '../core/entities/geometry';
  import { alignedOffsetDistance, linearOrientationForPlacement, lineIntersection, resolveDimension } from '../core/entities/DimensionGeometry';
  import { DrawingToolMachine, type DrawingTool, type ExactInput } from '../core/tools/DrawingToolMachine';
  import { trimLineAtPoint } from '../core/tools/trim';
  import type { FileStorageProvider } from '../core/storage/FileStorageProvider';
  import { parseDocument, serializeDocument } from '../core/storage/serialization';
  import { exportDxf, importDxf } from '../core/storage/dxf';
  import { getLocale, setLocale, t, type Locale, type TranslationKey } from '../core/i18n';
  import ToolIcon from './ToolIcon.svelte';

  let { storage }: { storage: FileStorageProvider } = $props();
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
  type ActiveTool = 'select' | DrawingTool | 'trim' | DimensionTool | 'move' | 'copy';
  const dimensionTools: DimensionTool[] = ['dimensionLinear', 'dimensionAligned', 'dimensionRadial', 'dimensionAngular'];
  const isDimensionTool = (tool: ActiveTool): tool is DimensionTool => dimensionTools.includes(tool as DimensionTool);
  let activeTool = $state<ActiveTool>('select');
  let operationActive = $state(false);
  let selectHoverMove = $state(false);
  let transformBasePoint = $state<import('../core/storage/DocumentSchema').Point2D | null>(null);
  let clipboardEntities: import('../core/storage/DocumentSchema').GeometryEntityData[] = [];
  let dimensionPoints = $state<import('../core/math/Vector2').Vector2[]>([]);
  let dimensionAnchors = $state<import('../core/storage/DocumentSchema').DimensionAnchorRef[]>([]);
  let dimensionRadialTargetId = $state<string | null>(null);
  let dimensionRadialMode = $state<'radius' | 'diameter'>('radius');
  let dimensionAngularLines = $state<string[]>([]);
  let hudValues = $state<Record<string, string>>({});
  let hudFieldIndex = $state(0);
  let snapEnabled = $state(true);
  let snapModesOpen = $state(false);
  let snapFilter = $state<Record<SnapType, boolean>>({ intersection: true, endpoint: true, vertex: true, midpoint: true, center: true, quadrant: true, perpendicular: true, tangent: true, align: true, on: true, percent: true, grid: true });
  let snapOverride = $state<SnapType | 'none' | null>(null);
  let gridEnabled = $state(true);
  let gridSpacing = $state(10);
  let percentPoint = $state(50);
  let gridStepPx = $state(20);
  let gridOriginX = $state(0);
  let gridOriginY = $state(0);
  let canvasTheme = $state<'dark' | 'light'>('dark');
  let currentPath = $state<string | undefined>(undefined);
  let statusMessage = $state('');
  let fileMenuOpen = $state(false);
  let contextMenu = $state<{ x: number; y: number; target: 'canvas' | 'entity' } | null>(null);
  let layersOpen = $state(false);
  let editingLayerId = $state<string | null>(null);
  let editingLayerLocation = $state<'title' | 'row' | null>(null);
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
  const snapTypes: SnapType[] = ['intersection', 'endpoint', 'vertex', 'midpoint', 'center', 'quadrant', 'perpendicular', 'tangent', 'align', 'on', 'percent', 'grid'];
  const toolMachine = new DrawingToolMachine();
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  let constructionGuidesSuppressed = false;
  let guideSuppressionPosition: { x: number; y: number } | null = null;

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
    scene.setDocument(drawing);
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
    operationActive = false;
    dimensionPoints = [];
    dimensionAnchors = [];
    dimensionRadialTargetId = null;
    dimensionAngularLines = [];
    hudValues = {};
    constructionGuidesSuppressed = false;
    guideSuppressionPosition = null;
    snapOverride = null;
    toolMachine.cancel();
    if (activeTool === 'move' || activeTool === 'copy') activeTool = 'select';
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
  }
  async function beginLayerRename(event: MouseEvent, layer: import('../core/storage/DocumentSchema').LayerData, location: 'title' | 'row' = 'row') {
    event.stopPropagation();
    editingLayerId = layer.id;
    editingLayerLocation = location;
    layerNameDraft = layer.name;
    await tick();
    layerNameInput?.focus();
    layerNameInput?.select();
  }
  function finishLayerRename(layer: import('../core/storage/DocumentSchema').LayerData, commit: boolean) {
    const name = layerNameDraft.trim();
    if (commit && name && name !== layer.name) updateLayer(layer.id, { name });
    editingLayerId = null;
    editingLayerLocation = null;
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
    const layer = { id, name: `${tr('layers.defaultName')} ${drawing.layers.length}`, color: '#e2e8f0', lineWidth: 1, lineStyle: 'solid' as const, visible: true, locked: false };
    recordChange();
    drawing.layers = [...drawing.layers, layer];
    drawing.activeLayerId = id;
    scene.setDocument(drawing);
  }
  function deleteLayer(id: string) {
    if (drawing.layers.length <= 1 || drawing.entities.some(entity => entity.layerId === id) || drawing.dimensions.some(dimension => dimension.layerId === id)) return;
    recordChange();
    drawing.layers = drawing.layers.filter(layer => layer.id !== id);
    if (drawing.activeLayerId === id) drawing.activeLayerId = drawing.layers.find(layer => !layer.locked && layer.visible)?.id ?? drawing.layers[0]!.id;
    scene.setDocument(drawing);
  }

  function chooseTool(tool: ActiveTool) {
    if ((tool === 'move' || tool === 'copy') && !canTransformSelection()) return;
    activeTool = tool;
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
    if (scene && overlay) overlay.drawAssistant(scene.camera, [], [], null, null);
  }

  function createId() { return globalThis.crypto?.randomUUID?.() ?? `entity-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  function canTransformSelection(): boolean {
    return selectedEntityIds.length > 0 && selectedEntityIds.every(id => {
      const entity = drawing.entities.find(candidate => candidate.id === id);
      const layer = drawing.layers.find(candidate => candidate.id === entity?.layerId);
      return !!entity && !!layer?.visible && !layer.locked;
    });
  }

  function clearTransformState() {
    transformBasePoint = null;
    operationActive = false;
    hudValues = {};
    assistant.clearWakePoints();
    overlay.drawAssistant(scene.camera, [], [], null, null);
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
      scene.setDocument(drawing);
      scene.setSelectedIds(selectedEntityIds);
    } else {
      drawing.entities = drawing.entities.map(entity => ids.has(entity.id) ? translateEntity(entity, delta) : entity);
      scene.setDocument(drawing);
    }
    selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
    selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : `${entityLabel(selected[0]!.type)} · ${selectedEntityIds[0]}`;
    clearTransformState();
  }

  function activeInputFields(): readonly string[] {
    return activeTool === 'move' || activeTool === 'copy' ? ['x', 'y'] : toolMachine.inputFields;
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
    selectedGroup = selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
    selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : `${entityLabel(pasted[0]!.type)} · ${pasted[0]!.id}`;
    scene.setDocument(drawing);
    scene.setSelectedIds(selectedEntityIds);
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

  function deleteSelected() {
    if (!selectedEntityIds.length) return;
    const ids = new Set(selectedEntityIds);
    recordChange();
    drawing.entities = drawing.entities.filter(entity => !ids.has(entity.id));
    scene.clearSelection();
    scene.setDocument(drawing);
    selectedEntityIds = [];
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
    selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
    selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : hit ? `${entityLabel(hit.type)} · ${hit.id}` : selectedEntityIds.length === 0 ? tr('canvas.nothingSelected') : selection;
    const bounds = sceneElement.parentElement!.getBoundingClientRect();
    const menuHeight = hit ? 290 : 450;
    contextMenu = {
      x: Math.max(4, Math.min(event.clientX - bounds.left, bounds.width - 220)),
      y: Math.max(4, Math.min(event.clientY - bounds.top, bounds.height - menuHeight)),
      target: hit ? 'entity' : 'canvas',
    };
  }

  function entityLabel(type: import('../core/storage/DocumentSchema').GeometryEntityData['type']) {
    return tr(`tools.${type}` as TranslationKey);
  }

  function toggleLanguage() {
    locale = (locale === 'de' ? 'en' : 'de') as Locale;
    setLocale(locale);
    statusMessage = '';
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

  function buildActiveDimension(place: import('../core/math/Vector2').Vector2, id = 'dim-preview'): import('../core/storage/DocumentSchema').DimensionEntityData | null {
    if (activeTool === 'dimensionLinear' && dimensionPoints.length === 2 && dimensionAnchors.length === 2) {
      const first = dimensionPoints[0]!, second = dimensionPoints[1]!;
      const orientation = linearOrientationForPlacement(first, second, place);
      return {
        id, type: 'dimension_linear', layerId: drawing.activeLayerId, orientation,
        anchor1: dimensionAnchors[0]!, anchor2: dimensionAnchors[1]!,
        offsetDistance: orientation === 'horizontal' ? place.y - first.y : place.x - first.x,
      };
    }
    if (activeTool === 'dimensionAligned' && dimensionPoints.length === 2 && dimensionAnchors.length === 2) {
      return {
        id, type: 'dimension_aligned', layerId: drawing.activeLayerId,
        anchor1: dimensionAnchors[0]!, anchor2: dimensionAnchors[1]!,
        offsetDistance: alignedOffsetDistance(dimensionPoints[0]!, dimensionPoints[1]!, place),
      };
    }
    if (activeTool === 'dimensionRadial' && dimensionRadialTargetId) {
      const entity = drawing.entities.find(candidate => candidate.id === dimensionRadialTargetId);
      if (!entity || (entity.type !== 'circle' && entity.type !== 'arc')) return null;
      const dx = place.x - entity.center.x, dy = place.y - entity.center.y;
      return {
        id, type: 'dimension_radial', layerId: drawing.activeLayerId, mode: dimensionRadialMode,
        targetEntityId: entity.id, leaderAngle: Math.atan2(dy, dx), leaderLength: Math.max(0, Math.hypot(dx, dy) - entity.radius),
      };
    }
    if (activeTool === 'dimensionAngular' && dimensionAngularLines.length === 2) {
      const first = drawing.entities.find((entity): entity is Extract<import('../core/storage/DocumentSchema').GeometryEntityData, { type: 'line' }> => entity.id === dimensionAngularLines[0] && entity.type === 'line');
      const second = drawing.entities.find((entity): entity is Extract<import('../core/storage/DocumentSchema').GeometryEntityData, { type: 'line' }> => entity.id === dimensionAngularLines[1] && entity.type === 'line');
      if (!first || !second) return null;
      const center = lineIntersection(first.start, first.end, second.start, second.end);
      if (!center) return null;
      return {
        id, type: 'dimension_angular', layerId: drawing.activeLayerId,
        line1EntityId: first.id, line2EntityId: second.id,
        arcRadius: Math.max(1, Math.hypot(place.x - center.x, place.y - center.y)),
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
    recordChange();
    const existing = drawing.entities.some(candidate => candidate.id === entity.id);
    drawing.entities = existing
      ? drawing.entities.map(candidate => candidate.id === entity.id ? entity : candidate)
      : [...drawing.entities, entity];
    scene.setDocument(drawing);
    if (!toolMachine.isActive) {
      assistant.clearWakePoints();
      if (wakeTimer) { clearTimeout(wakeTimer); wakeTimer = undefined; }
      constructionGuidesSuppressed = true;
      guideSuppressionPosition = null;
      overlay.drawAssistant(scene.camera, [], [], null, null);
    }
    operationActive = activeTool === 'polyline' && toolMachine.isActive;
    hudValues = {};
    selection = `${entityLabel(entity.type)} · ${entity.id}`;
  }

  function commitHud(copyModifier = false) {
    const input: ExactInput & { x?: number; y?: number } = {};
    for (const [field, value] of Object.entries(hudValues)) {
      if (value.trim() === '') continue;
      const number = Number(value.replace(',', '.'));
      if (!Number.isFinite(number)) return;
      if (field === 'x' || field === 'y' || field === 'length' || field === 'distance' || field === 'angle' || field === 'width' || field === 'height' || field === 'radius' || field === 'diameter') input[field] = number;
    }
    if ((activeTool === 'move' || activeTool === 'copy') && transformBasePoint) {
      const dx = input.x ?? 0;
      const dy = input.y ?? 0;
      transformSelectedTo({ x: transformBasePoint.x + dx, y: transformBasePoint.y + dy }, activeTool === 'copy' || copyModifier);
      return;
    }
    finishEntity(toolMachine.commitExact(input, drawing.activeLayerId, createId()));
    operationActive = toolMachine.isActive;
    constructionGuidesSuppressed = true;
    guideSuppressionPosition = null;
    if (scene && overlay) overlay.drawAssistant(scene.camera, assistant.getWakePoints(), [], null, null);
  }

  function newDrawing() {
    if (!confirmDiscardChanges()) return;
    const newLayer = { id: 'layer-0', name: tr('layers.defaultName'), color: '#e2e8f0', lineWidth: 1.2, lineStyle: 'solid' as const, visible: true, locked: false };
    replaceDrawing({ format: 'snapline-cad', version: 1, units: 'mm', precision: 2, activeLayerId: newLayer.id, layers: [newLayer], entities: [], dimensions: [] }, true);
    currentPath = undefined;
    scene.clearSelection();
    overlay.clear();
    selectedEntityIds = [];
    selectedGroup = false;
    selection = tr('canvas.nothingSelected');
    assistant.reset();
    statusMessage = '';
    fileMenuOpen = false;
  }

  async function saveDrawing(saveAs = false) {
    try {
      const path = await storage.saveFile(serializeDocument(drawing), 'untitled.snapline.json',
        [{ name: 'Snapline Drawing', extensions: ['snapline.json'] }], saveAs ? undefined : currentPath);
      if (path) { currentPath = path; savedContent = serializeDocument(drawing); isDirty = false; statusMessage = tr('statusMessage.saved'); }
    } catch { statusMessage = tr('statusMessage.fileError'); }
    fileMenuOpen = false;
  }

  async function openDrawing() {
    try {
      const result = await storage.openFile([{ name: 'Snapline Drawing', extensions: ['snapline.json', 'json'] }]);
      if (!result) return;
      const opened = parseDocument(result.content);
      if (!confirmDiscardChanges()) return;
      currentPath = result.path;
      replaceDrawing(opened, true);
      scene.clearSelection();
      overlay.clear();
      assistant.reset();
      scene.fitToContent();
      statusMessage = tr('statusMessage.opened');
    } catch { statusMessage = tr('statusMessage.fileError'); }
    fileMenuOpen = false;
  }

  async function importDrawingDxf() {
    try {
      const result = await storage.openFile([{ name: 'DXF drawing', extensions: ['dxf'] }]);
      if (!result) return;
      const imported = importDxf(result.content);
      const layerMap = new Map<string, string>();
      recordChange();
      for (const layer of imported.layers) {
        const newId = createId();
        layerMap.set(layer.id, newId);
        drawing.layers = [...drawing.layers, { ...layer, id: newId }];
      }
      drawing.entities = [...drawing.entities, ...imported.entities.map(entity => ({
        ...entity, id: createId(), layerId: layerMap.get(entity.layerId) ?? drawing.activeLayerId,
      }))];
      scene.setDocument(drawing);
      scene.fitToContent();
      assistant.reset();
      overlay.clear();
      statusMessage = tr('statusMessage.imported');
    } catch { statusMessage = tr('statusMessage.fileError'); }
    fileMenuOpen = false;
  }

  async function exportDrawingDxf() {
    try {
      await storage.saveFile(exportDxf(drawing), 'drawing.dxf', [{ name: 'DXF drawing', extensions: ['dxf'] }]);
      statusMessage = tr('statusMessage.exported');
    } catch { statusMessage = tr('statusMessage.fileError'); }
    fileMenuOpen = false;
  }

  function zoomBy(factor: number) {
    if (!scene || !overlay) return;
    const { width, height } = scene.camera.viewportSize;
    scene.zoomAt({ x: width / 2, y: height / 2 }, factor);
    syncGridPattern();
    zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
    overlay.drawAssistant(scene.camera, [], [], null, null);
  }

  function fitDrawing() {
    if (!scene || !overlay) return;
    scene.fitToContent();
    syncGridPattern();
    zoomPercent = `${Math.round(scene.camera.scale * 100)}%`;
    overlay.drawAssistant(scene.camera, [], [], null, null);
  }

  function toggleCanvasTheme() {
    canvasTheme = canvasTheme === 'dark' ? 'light' : 'dark';
    scene.setTheme(canvasTheme);
    overlay.setTheme(canvasTheme);
  }

  function syncGridPattern() {
    if (!scene) return;
    gridStepPx = gridSpacing * scene.camera.scale;
    const origin = scene.camera.worldToScreen({ x: 0, y: 0 });
    gridOriginX = origin.x;
    gridOriginY = origin.y;
  }

  let drawing = $state<SnaplineDocument>({
    format: 'snapline-cad', version: 1, units: 'mm', precision: 2, activeLayerId: 'layer-0',
    layers: [
      { id: 'layer-0', name: 'Layer 0', color: '#e2e8f0', lineWidth: 1.2, lineStyle: 'solid', visible: true, locked: false },
    ],
    entities: [],
    dimensions: [],
  });

  let cachedSnapSource: SnaplineDocument['entities'] | null = null;
  let cachedLayerVisibility = '';
  let cachedSnapEntities: SnaplineDocument['entities'] = [];
  function visibleSnapEntities() {
    const visibility = drawing.layers.map(layer => `${layer.id}:${layer.visible}`).join('|');
    if (cachedSnapSource !== drawing.entities || cachedLayerVisibility !== visibility) {
      cachedSnapSource = drawing.entities;
      cachedLayerVisibility = visibility;
      const visible = new Set(drawing.layers.filter(layer => layer.visible).map(layer => layer.id));
      cachedSnapEntities = drawing.entities.filter(entity => visible.has(entity.layerId));
    }
    return cachedSnapEntities;
  }

  onMount(() => {
    scene = new SceneCanvas(sceneElement);
    overlay = new OverlayCanvas(overlayElement);
    scene.setDocument(drawing);
    savedContent = serializeDocument(drawing);
    const resizeObserver = new ResizeObserver(() => { scene.resize(); overlay.resize(); syncGridPattern(); });
    resizeObserver.observe(sceneElement.parentElement!);
    scene.resize();
    syncGridPattern();

    let activePointer: number | null = null;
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
      const assistantActive = snapEnabled && (['line', 'polyline', 'rectangle', 'circle', 'arc', 'dimensionLinear', 'dimensionAligned', 'move', 'copy'].includes(activeTool) || selectDragMoving);
      const activeAnchor = transformBasePoint ?? toolMachine.activeAnchor ?? dimensionPoints.at(-1);
      const snapEntities = transformBasePoint && !copyActive
        ? visibleSnapEntities().filter(entity => !selectedEntityIds.includes(entity.id))
        : visibleSnapEntities();
      currentSnap = assistantActive ? assistant.solve(world, snapEntities, scene.camera.scale, performance.now(), {
        shiftHeld: event.shiftKey, anchor: activeAnchor, showConstructionLines: !constructionGuidesSuppressed,
        filter: snapFilter, snapOverride: snapOverride ?? undefined, gridSpacing, percentPoint: percentPoint / 100, lockedConstraint,
      }) : null;
      cursorPosition = currentSnap?.point ?? world;
      toolMachine.updateCursor(currentSnap?.point ?? world);
      const preview = transformBasePoint
        ? drawing.entities.filter(entity => selectedEntityIds.includes(entity.id)).map(entity => translateEntity(entity, {
          x: cursorPosition.x - transformBasePoint.x, y: cursorPosition.y - transformBasePoint.y,
        }))
        : operationActive ? toolMachine.preview(drawing.activeLayerId) : null;
      const activeDimension = isDimensionTool(activeTool) ? buildActiveDimension(cursorPosition) : null;
      const dimensionPreview = activeDimension ? resolveDimension(activeDimension, drawing) : null;
      const linesVisible = assistantActive && !constructionGuidesSuppressed;
      const contextGuide = linesVisible && activeAnchor && currentSnap && (currentSnap.type === 'tangent' || currentSnap.type === 'perpendicular')
        ? { start: activeAnchor, end: currentSnap.point } : undefined;
      overlay.drawAssistant(scene.camera, assistantActive ? assistant.getWakePoints() : [], linesVisible ? assistant.getConstructionLines(activeAnchor) : [], currentSnap, cursor, preview, contextGuide, dimensionPreview);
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
      const writesDrawing = ['line', 'polyline', 'rectangle', 'circle', 'arc', 'trim'].includes(activeTool) || isDimensionTool(activeTool);
      const activeLayer = drawing.layers.find(layer => layer.id === drawing.activeLayerId);
      if (event.button === 0 && writesDrawing && (!activeLayer || activeLayer.locked || !activeLayer.visible)) {
        statusMessage = tr('statusMessage.activeLayerUnavailable');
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
      if (event.button === 0 && (activeTool === 'move' || activeTool === 'copy')) {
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
      if (event.button === 0 && ['line', 'polyline', 'rectangle', 'circle', 'arc'].includes(activeTool) && !operationActive) {
        placeDrawingPoint(pointerStartWorld);
        pointerStartedDrawingOperation = true;
        constructionGuidesSuppressed = true;
        guideSuppressionPosition = { x: event.clientX, y: event.clientY };
        updateAssistant(event);
      } else if (event.button === 0 && (activeTool === 'move' || activeTool === 'copy') && !transformBasePoint) {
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
        if (selectDragMoving && transformBasePoint) {
          transformSelectedTo(world, event.ctrlKey || event.altKey);
          selectDragMoving = false;
          selectDragCandidate = false;
        } else if ((activeTool === 'move' || activeTool === 'copy') && transformBasePoint) {
          if (pointerHadDrawingOperation || (pointerStartedDrawingOperation && moved)) transformSelectedTo(world, activeTool === 'copy' || event.ctrlKey || event.altKey);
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
          selectedEntityIds = scene.getSelectedIds();
          selectedGroup = selectedEntityIds.length > 0 && selectedEntityIds.every(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined);
          selection = selectedEntityIds.length > 1 ? `${selectedEntityIds.length} ${tr('menu.selected')}` : hit ? `${entityLabel(hit.type)} · ${hit.id}` : tr('canvas.nothingSelected');
        } else if (!moved && activeTool === 'trim') {
          const hit = scene.selectAt(screen);
          if (hit?.type === 'line') {
            const trimmed = trimLineAtPoint(hit, drawing.entities, scene.camera.screenToWorld(screen), 8 / scene.camera.scale, createId);
            if (trimmed) {
              recordChange();
              drawing.entities = [...drawing.entities.filter(entity => entity.id !== hit.id), ...trimmed];
              scene.setDocument(drawing);
              assistant.clearWakePoints();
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
      if (event.key === 'Escape' && contextMenu) contextMenu = null;
      const snapKeys: Record<string, SnapType | 'none'> = { c: 'center', e: 'endpoint', g: 'grid', i: 'intersection', m: 'midpoint', n: 'none', o: 'on', p: 'perpendicular', q: 'quadrant', t: 'tangent', v: 'vertex', '%': 'percent' };
      if (activePointer !== null && !(event.target instanceof HTMLInputElement)) {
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
      if (!(event.target instanceof HTMLInputElement) && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
        return;
      }
      if (!(event.target instanceof HTMLInputElement) && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault(); redo(); return;
      }
      if (!(event.target instanceof HTMLInputElement) && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); void saveDrawing(); return;
      }
      if (!(event.target instanceof HTMLInputElement) && (event.ctrlKey || event.metaKey)) {
        const lower = event.key.toLowerCase();
        if (lower === 'c') { event.preventDefault(); copySelectionToClipboard(); return; }
        if (lower === 'x') { event.preventDefault(); cutSelectionToClipboard(); return; }
        if (lower === 'v') { event.preventDefault(); pasteClipboard(); return; }
      }
      if (!(event.target instanceof HTMLInputElement) && (activeTool === 'select' || activeTool === 'move') && selectedEntityIds.length > 0 &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        const step = event.ctrlKey || event.metaKey ? 2 : 1;
        nudgeSelected(event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0, event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g') {
        event.preventDefault();
        if (event.shiftKey) ungroupSelected(); else groupSelected();
        return;
      }
      if (!(event.target instanceof HTMLInputElement) && (event.key === 'Delete' || event.key === 'Backspace')) {
        if (selectedEntityIds.length) { event.preventDefault(); deleteSelected(); }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (activePointer !== null && sceneElement.hasPointerCapture(activePointer)) sceneElement.releasePointerCapture(activePointer);
        activePointer = null;
        panGesture = false;
        moved = false;
        pointerStartWorld = null;
        pointerStartScreen = null;
        pointerHadDrawingOperation = false;
        pointerStartedDrawingOperation = false;
        selectDragCandidate = false;
        selectDragMoving = false;
        assistant.reset();
        chooseTool('select');
        snapOverride = null;
        snapOverrideKey = null;
        lockedConstraint = undefined;
        tangentGestureStart = null;
        contextMenu = null;
        overlay.drawAssistant(scene.camera, [], [], null, null);
        return;
      }
      if (activeTool === 'dimensionRadial' && event.key === 'Tab' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        dimensionRadialMode = dimensionRadialMode === 'radius' ? 'diameter' : 'radius';
        if (lastPointerEvent) updateAssistant(lastPointerEvent, false);
        return;
      }
      if (operationActive && event.key === 'Tab') {
        event.preventDefault();
        const fields = [...globalThis.document.querySelectorAll<HTMLInputElement>('.hud-field input')];
        if (!fields.length) return;
        hudFieldIndex = (hudFieldIndex + (event.shiftKey ? fields.length - 1 : 1)) % fields.length;
        fields[hudFieldIndex]?.focus();
      } else if (operationActive && event.key === 'Enter') {
        event.preventDefault();
        commitHud(event.ctrlKey || event.altKey);
      } else if (operationActive && /^[0-9.,+-]$/.test(event.key) && !(event.target instanceof HTMLInputElement)) {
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
      contextMenu = null;
      if (!(event.target instanceof Element) || !event.target.closest('.file-menu-wrap')) fileMenuOpen = false;
    };
    window.addEventListener('keyup', keyUp);
    window.addEventListener('pointerdown', closeContextMenu);
    return () => {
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
    };
  });
</script>

<svelte:head>
  <title>Snapline CAD</title>
  <meta name="description" content="A direct, precise 2D drafting workspace." />
</svelte:head>

<main class="workspace">
  <header class="topbar">
    <div class="brand"><span class="brand-mark">S</span><strong>Snapline</strong><span class="edition">CAD</span></div>
    <div class="file-menu-wrap"><button class={{ 'file-menu-trigger': true, open: fileMenuOpen }} aria-expanded={fileMenuOpen} onclick={() => fileMenuOpen = !fileMenuOpen}><ToolIcon name="fileMenu" /><span>{tr('menu.file')}</span><span class="file-menu-chevron" aria-hidden="true">⌄</span></button>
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
    <div class="drawing-name">{tr('app.untitled')} <span class={{ 'saved-dot': true, unsaved: isDirty }}></span></div>
    <div class="top-actions"><button aria-label={tr('menu.undo')} title={tr('menu.undo')} disabled={!canUndo} onclick={undo}>↶</button><button aria-label={tr('menu.redo')} title={tr('menu.redo')} disabled={!canRedo} onclick={redo}>↷</button><button title={tr(selectedGroup ? 'menu.ungroup' : 'menu.group')} aria-label={tr(selectedGroup ? 'menu.ungroup' : 'menu.group')} disabled={selectedEntityIds.length < 2} onclick={() => selectedGroup ? ungroupSelected() : groupSelected()}><ToolIcon name="group" /></button><button aria-label={tr('menu.deleteSelection')} title={tr('menu.deleteSelection')} disabled={selectedEntityIds.length === 0} onclick={deleteSelected}><ToolIcon name="delete" /></button><button aria-label={tr('layers.title')} title={tr('layers.title')} aria-expanded={layersOpen} onclick={() => layersOpen = !layersOpen}>▤</button></div>
  </header>

  <aside class="toolrail" aria-label={tr('canvas.drawingTools')}>
    <button class={activeTool === 'select' ? 'tool active' : 'tool'} title={tr('tools.select')} aria-pressed={activeTool === 'select'} onclick={() => chooseTool('select')}><ToolIcon name="select" /></button>
    <span class="divider"></span>
    <button class={activeTool === 'move' ? 'tool active' : 'tool'} title={tr('tools.move')} aria-label={tr('tools.move')} aria-pressed={activeTool === 'move'} disabled={!canTransformSelection()} onclick={() => chooseTool('move')}><ToolIcon name="move" /></button>
    <button class={activeTool === 'copy' ? 'tool active' : 'tool'} title={tr('tools.copy')} aria-label={tr('tools.copy')} aria-pressed={activeTool === 'copy'} disabled={!canTransformSelection()} onclick={() => chooseTool('copy')}><ToolIcon name="copy" /></button>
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

  <section class={`drawing-area ${gridEnabled && gridStepPx >= 5 ? 'grid-visible' : ''} ${canvasTheme}`} style={`--grid-step:${gridStepPx}px;--grid-x:${gridOriginX}px;--grid-y:${gridOriginY}px`}>
    <div class="canvas-stack">
      <canvas bind:this={sceneElement} class={activeTool === 'select' ? (selectHoverMove ? 'scene select-mode move-cursor' : 'scene select-mode') : 'scene'} aria-label={tr('canvas.drawingCanvas')}></canvas>
      <canvas bind:this={overlayElement} class="overlay" aria-hidden="true"></canvas>
    </div>
    <div class="canvas-label"><span class="live-dot"></span>{selection}{#if statusMessage}<span class="label-separator">/</span>{statusMessage}{/if}</div>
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
          {#if selectedEntityIds.length > 0}<span class="context-menu-divider"></span>{/if}
        {:else}
          <button role="menuitem" onclick={() => { chooseTool('select'); contextMenu = null; }}><ToolIcon name="select" /><span>{tr('tools.select')}</span></button>
          <span class="context-menu-divider"></span>
        {/if}
        {#if selectedEntityIds.length > 0}
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => { chooseTool('move'); contextMenu = null; }}><ToolIcon name="move" /><span>{tr('tools.move')}</span></button>
          <button role="menuitem" disabled={!canTransformSelection()} onclick={() => { chooseTool('copy'); contextMenu = null; }}><ToolIcon name="copy" /><span>{tr('tools.copy')}</span></button>
          <span class="context-menu-divider"></span>
          <button role="menuitem" disabled={selectedEntityIds.length < 2} onclick={() => { groupSelected(); contextMenu = null; }}><ToolIcon name="group" /><span>{tr('menu.group')}</span></button>
          <button role="menuitem" disabled={!selectedEntityIds.some(id => drawing.entities.find(entity => entity.id === id)?.groupId !== undefined)} onclick={() => { ungroupSelected(); contextMenu = null; }}><ToolIcon name="group" /><span>{tr('menu.ungroup')}</span></button>
          <button role="menuitem" onclick={() => { deleteSelected(); contextMenu = null; }}><ToolIcon name="delete" /><span>{tr('menu.deleteSelection')}</span></button>
        {/if}
      </div>
    {/if}
    {#if layersOpen}
      <aside class="layer-panel" aria-label={tr('layers.title')}>
        <div class="layer-panel-heading">
          {#if editingLayerId === activeLayer.id && editingLayerLocation === 'title'}
            <input class="layer-panel-title-input" bind:this={layerNameInput} bind:value={layerNameDraft} aria-label={`${tr('layers.rename')}: ${activeLayer.name}`} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); finishLayerRename(activeLayer, true); } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishLayerRename(activeLayer, false); } }} onblur={() => finishLayerRename(activeLayer, true)} />
          {:else}
            <button class="layer-panel-title" aria-label={`${tr('layers.rename')}: ${activeLayer.name}`} title={tr('layers.rename')} onclick={(event) => beginLayerRename(event, activeLayer, 'title')}>{activeLayer.name}</button>
          {/if}
          <button aria-label={tr('layers.add')} title={tr('layers.add')} onclick={addLayer}>+</button>
        </div>
        {#each drawing.layers as layer (layer.id)}
          <div class={{ 'layer-row': true, 'active-layer': layer.id === drawing.activeLayerId }}>
            <div class="layer-select"><span class="layer-swatch" style={`background:${layer.color}`}></span>
              {#if editingLayerId === layer.id && editingLayerLocation === 'row'}
                <input class="layer-name-input" bind:this={layerNameInput} bind:value={layerNameDraft} aria-label={`${tr('layers.rename')}: ${layer.name}`} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); finishLayerRename(layer, true); } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishLayerRename(layer, false); } }} onblur={() => finishLayerRename(layer, true)} />
              {:else if layer.id === activeLayer.id}
                <span class="active-layer-label">{tr('layers.active')}</span>
              {:else}
                <button class="layer-name" aria-pressed={layer.id === drawing.activeLayerId} title={tr('layers.renameHint')} onclick={() => setActiveLayer(layer.id)} ondblclick={(event) => beginLayerRename(event, layer)}>{layer.name}</button>
              {/if}
            </div>
            <label title={tr('layers.visible')}><input type="checkbox" checked={layer.visible} aria-label={`${tr('layers.visible')}: ${layer.name}`} onchange={(event) => updateLayer(layer.id, { visible: event.currentTarget.checked })}>◉</label>
            <label title={tr('layers.locked')}><input type="checkbox" checked={layer.locked} aria-label={`${tr('layers.locked')}: ${layer.name}`} onchange={(event) => updateLayer(layer.id, { locked: event.currentTarget.checked })}>⌑</label>
            <button class="layer-remove" aria-label={`${tr('layers.delete')}: ${layer.name}`} title={tr('layers.delete')} disabled={drawing.layers.length <= 1 || drawing.entities.some(entity => entity.layerId === layer.id) || drawing.dimensions.some(dimension => dimension.layerId === layer.id)} onclick={() => deleteLayer(layer.id)}>×</button>
            {#if layer.id === activeLayer.id}
              <div class="layer-properties">
                <input aria-label={`${tr('layers.color')}: ${layer.name}`} title={tr('layers.color')} type="color" value={layer.color} onchange={(event) => updateLayer(layer.id, { color: event.currentTarget.value })}>
                <label>{tr('layers.lineWidth')}<input type="number" min="0.1" step="0.1" value={layer.lineWidth} onchange={(event) => updateLayer(layer.id, { lineWidth: Math.max(0.1, Number(event.currentTarget.value) || 0.1) })}></label>
                <label>{tr('layers.lineStyle')}<select aria-label={`${tr('layers.lineStyle')}: ${layer.name}`} value={layer.lineStyle} onchange={(event) => updateLayer(layer.id, { lineStyle: event.currentTarget.value as import('../core/storage/DocumentSchema').LineStyle })}>
                  {#each ['solid', 'dashed', 'center', 'hidden'] as style}<option value={style}>{tr(`layers.styles.${style}` as TranslationKey)}</option>{/each}
                </select></label>
              </div>
            {/if}
          </div>
        {/each}
      </aside>
    {/if}
    <div class="view-controls"><button aria-label={tr('canvas.zoomOut')} onclick={() => zoomBy(1 / 1.2)}>−</button><button aria-label={tr('canvas.zoomIn')} onclick={() => zoomBy(1.2)}>+</button><span class="control-divider"></span><button title={tr('menu.fit')} onclick={fitDrawing}>{tr('menu.fit')}</button></div>
    {#if operationActive || isDimensionTool(activeTool)}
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
        {:else}
          {#if activeTool === 'move' || activeTool === 'copy'}<span class="hud-hint">{tr(`hints.${activeTool}` as TranslationKey)}</span>{/if}
          {#each activeInputFields() as field, index}
            <label class="hud-field"><span>{tr(`hud.${field}` as 'hud.length')}</span><input type="text" inputmode="decimal" autocomplete="off" placeholder="—" bind:value={hudValues[field]} aria-label={tr(`hud.${field}` as 'hud.length')} onfocus={() => hudFieldIndex = index} /></label>
          {/each}
          <span class="hud-shortcut">Tab ↔ · Enter ↵ · Esc</span>
        {/if}
      </div>
    {/if}
  </section>

  <footer class="statusbar">
    <div class="status-left"><span class="coordinate">X&nbsp; {cursorPosition.x.toFixed(drawing.precision)}</span><span class="coordinate">Y&nbsp; {cursorPosition.y.toFixed(drawing.precision)}</span><span class="units">{drawing.units.toUpperCase()}</span></div>
    <div class="status-right"><button class={gridEnabled ? 'status-toggle on' : 'status-toggle'} aria-pressed={gridEnabled} onclick={() => gridEnabled = !gridEnabled}>{tr('status.grid')}</button><button class={snapEnabled ? 'status-toggle on' : 'status-toggle'} aria-pressed={snapEnabled} onclick={() => { snapEnabled = !snapEnabled; if (!snapEnabled) overlay.clear(); }}>{tr('status.snap')}</button><button class={snapModesOpen ? 'status-toggle snap-settings-trigger on' : 'status-toggle snap-settings-trigger'} aria-label={tr('status.snapSettings')} title={tr('status.snapSettings')} aria-expanded={snapModesOpen} onclick={() => snapModesOpen = !snapModesOpen}><ToolIcon name="snap" /><span>⌄</span></button><button class="status-toggle language-toggle" aria-label={tr('menu.language')} title={tr('menu.language')} onclick={toggleLanguage}>{locale.toUpperCase()}</button><button class={canvasTheme === 'light' ? 'status-toggle on theme-toggle' : 'status-toggle theme-toggle'} aria-label={tr(canvasTheme === 'dark' ? 'canvas.lightBackground' : 'canvas.darkBackground')} title={tr(canvasTheme === 'dark' ? 'canvas.lightBackground' : 'canvas.darkBackground')} aria-pressed={canvasTheme === 'light'} onclick={toggleCanvasTheme}><ToolIcon name={canvasTheme === 'dark' ? 'sun' : 'moon'} /></button><span class="zoom-readout">{zoomPercent}</span></div>
    {#if snapModesOpen}
      <div class="snap-settings" role="group" aria-label={tr('status.snapSettings')}>
        <strong>{tr('status.snapSettings')}</strong>
        <label class="snap-setting-number">{tr('assistant.gridSpacing')}<input type="number" min="0.001" step="1" value={gridSpacing} onchange={(event) => { gridSpacing = Math.max(0.001, Number(event.currentTarget.value) || 10); syncGridPattern(); }}></label>
        <label class="snap-setting-number">{tr('assistant.percentPoint')}<input type="number" min="1" max="99" step="1" value={percentPoint} onchange={(event) => percentPoint = Math.max(1, Math.min(99, Number(event.currentTarget.value) || 50))}></label>
        <div class="snap-filter-list">
          {#each snapTypes as snapType}
            <label><input type="checkbox" checked={snapFilter[snapType]} aria-label={tr(`snap.${snapType}` as TranslationKey)} onchange={(event) => snapFilter = { ...snapFilter, [snapType]: event.currentTarget.checked }}>{tr(`snap.${snapType}` as TranslationKey)}</label>
          {/each}
        </div>
      </div>
    {/if}
  </footer>
</main>

<style>
  :global(*) { box-sizing: border-box; }
  :global(html, body, #app) { margin: 0; width: 100%; height: 100%; overflow: hidden; }
  :global(body) { font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0b0e13; color: #e6eaf0; }
  button { color: inherit; font: inherit; border: 0; cursor: pointer; }
  .workspace { display: grid; width: 100%; height: 100%; grid-template-columns: 66px 1fr; grid-template-rows: 60px 1fr 48px; background: #0b0e13; }
  .topbar { grid-column: 1 / -1; display: flex; align-items: center; padding: 0 18px; border-bottom: 1px solid #202630; background: #11151c; }
  .brand { display: flex; align-items: center; gap: 9px; font-size: 14px; letter-spacing: -.02em; }
  .brand-mark { display: grid; place-items: center; width: 25px; height: 25px; border-radius: 7px; color: #081014; background: #7de3c0; font-size: 14px; font-weight: 800; }
  .edition { color: #748091; font-size: 10px; font-weight: 700; letter-spacing: .12em; }
  .drawing-name { position: absolute; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; color: #a4acb9; font-size: 14px; }
  .saved-dot { width: 5px; height: 5px; border-radius: 50%; background: #677486; }
  .saved-dot.unsaved { background: #f0ad4e; }
  .top-actions { display: flex; gap: 7px; margin-left: auto; }
  .file-menu-wrap { position: relative; }
  .file-menu-trigger { display: flex; align-items: center; gap: 9px; width: 104px; height: 36px; margin-left: 22px; padding: 0 11px; border: 1px solid #35404d; border-radius: 6px; background: #191f28; color: #d3dce7; font-size: 13px; font-weight: 550; }
  .file-menu-trigger:hover, .file-menu-trigger.open { border-color: #536273; background: #222a35; color: #fff; }
  .file-menu-trigger :global(svg) { width: 18px; height: 18px; color: #91a0b2; }
  .file-menu-trigger.open :global(svg) { color: #8fe6c8; }
  .file-menu-chevron { margin-left: auto; color: #8491a1; font-size: 12px; transition: transform 120ms ease; }
  .file-menu-trigger.open .file-menu-chevron { transform: rotate(180deg); }
  .file-menu { position: absolute; z-index: 4; top: 43px; left: 0; display: grid; min-width: 220px; padding: 6px; border: 1px solid #2b3540; border-radius: 8px; background: #171d25; box-shadow: 0 8px 26px #0007; }
  .file-menu button { display: flex; align-items: center; justify-content: flex-start; gap: 9px; min-width: 0; height: 32px; min-height: 32px; padding: 6px 9px; border-radius: 5px; background: transparent; color: #c3ccd8; text-align: left; font-size: 11px; white-space: nowrap; }
  .file-menu button :global(svg) { width: 16px; height: 16px; flex: none; color: #aab4c2; }
  .file-menu button:hover { background: #27313b; color: #fff; }
  .file-menu kbd { margin-left: auto; color: #778393; font: 10px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .file-menu-divider { height: 1px; margin: 4px 5px; background: #303943; }
  .top-actions button { min-width: 36px; height: 36px; border-radius: 6px; background: transparent; color: #c1cad6; font-size: 20px; }
  .file-menu-wrap .file-menu button { min-width: 0; height: 32px; min-height: 32px; font-size: 12px; }
  .top-actions button:hover { background: #242a34; color: #fff; }
  .top-actions button:disabled { opacity: .72; color: #8d99a9; cursor: default; }
  .top-actions :global(svg) { width: 22px; height: 22px; flex: none; vertical-align: middle; }
  .file-menu-wrap .file-menu button :global(svg) { width: 15px; height: 15px; }
  .toolrail { z-index: 1; display: flex; flex-direction: column; align-items: center; gap: 7px; padding: 14px 0; border-right: 1px solid #202630; background: #11151c; }
  .tool { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 9px; background: transparent; color: #8792a3; }
  .tool :global(svg) { width: 24px; height: 24px; }
  .tool:hover { color: #e8edf5; background: #202630; }
  .tool.active { color: #80e4c2; background: #19322f; }
  .tool:disabled { opacity: .38; cursor: default; }
  .divider { width: 30px; height: 1px; margin: 4px 0; background: #29303a; }
  .drawing-area { position: relative; min-width: 0; min-height: 0; background-color: #10141a; }
  .drawing-area.grid-visible { background-image: radial-gradient(#28313c 0.7px, transparent .7px); background-size: var(--grid-step) var(--grid-step); background-position: var(--grid-x) var(--grid-y); }
  .drawing-area.light { background-color: #f2f4f7; }
  .drawing-area.light.grid-visible { background-image: radial-gradient(#cbd3dd 0.7px, transparent .7px); }
  .canvas-stack { position: absolute; inset: 0; }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
  .scene { touch-action: none; cursor: crosshair; }
  .scene.select-mode { cursor: default; }
  .scene.select-mode.move-cursor { cursor: move; }
  .overlay { pointer-events: none; }
  .canvas-label { position: absolute; bottom: 17px; left: 19px; display: flex; align-items: center; gap: 8px; color: #798596; font-size: 9px; font-weight: 700; letter-spacing: .1em; pointer-events: none; }
  .canvas-context-menu { position: absolute; z-index: 5; display: grid; min-width: 210px; max-height: calc(100% - 8px); overflow: auto; padding: 5px; border: 1px solid #35404d; border-radius: 7px; background: #171d25; color: #d7dee8; box-shadow: 0 8px 26px #0008; }
  .canvas-context-menu button { display: flex; align-items: center; gap: 9px; min-height: 36px; padding: 7px 10px; border-radius: 4px; background: transparent; color: inherit; text-align: left; font-size: 13px; }
  .canvas-context-menu button :global(svg) { width: 18px; height: 18px; color: #aab4c2; }
  .canvas-context-menu button:hover { background: #27313b; color: #fff; }
  .canvas-context-menu button:disabled { opacity: .42; cursor: default; }
  .canvas-context-menu button:disabled:hover { background: transparent; color: inherit; }
  .context-menu-divider { height: 1px; margin: 4px 2px; background: #303943; }
  .layer-panel { position: absolute; z-index: 2; top: 14px; right: 14px; display: grid; gap: 8px; width: min(330px, calc(100% - 28px)); max-height: calc(100% - 28px); overflow: auto; padding: 11px; border: 1px solid #2a323e; border-radius: 8px; background: #171c24ed; color: #c5ccd6; box-shadow: 0 8px 26px #0005; font-size: 11px; }
  .layer-panel-heading, .layer-row { display: flex; align-items: center; gap: 7px; }
  .layer-panel-heading { justify-content: space-between; padding-bottom: 5px; border-bottom: 1px solid #303743; }
  .layer-panel button.layer-panel-title { min-width: 0; padding: 3px 4px; overflow: hidden; color: #d3dae4; text-align: left; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; font-weight: 700; }
  .layer-panel .layer-panel-title-input { flex: 1; min-width: 0; height: 25px; padding: 3px 5px; border: 1px solid #67d7b4; border-radius: 4px; outline: none; background: #10141a; color: #e8fff7; font: inherit; }
  .layer-panel button { border-radius: 4px; background: transparent; color: #aeb8c6; }
  .layer-panel button:hover:not(:disabled) { background: #27313b; color: #fff; }
  .layer-panel button:disabled { opacity: .35; cursor: default; }
  .layer-row { flex-wrap: wrap; padding: 5px; border-radius: 5px; }
  .layer-row.active-layer { background: #20302f; }
  .layer-select { display: flex; flex: 1; align-items: center; gap: 7px; min-width: 90px; padding: 5px; text-align: left; }
  .layer-panel button.layer-name { flex: 1; min-width: 0; overflow: hidden; padding: 5px 3px; color: #c5ccd6; text-align: left; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
  .active-layer-label { flex: 1; color: #7de3c0; font-size: 10px; font-weight: 700; }
  .layer-name-input { flex: 1; min-width: 0; height: 27px; padding: 4px 6px; border: 1px solid #67d7b4; border-radius: 4px; outline: none; background: #10141a; color: #e8fff7; font: inherit; }
  .layer-swatch { width: 11px; height: 11px; flex: none; border: 1px solid #8994a2; border-radius: 50%; }
  .layer-row label { display: flex; align-items: center; gap: 4px; color: #9aa5b3; font-size: 9px; }
  .layer-row input[type="checkbox"] { accent-color: #7de3c0; }
  .layer-remove { width: 21px; height: 21px; font-size: 16px; }
  .layer-properties { display: grid; grid-template-columns: 34px 1fr 1fr; gap: 6px; width: 100%; padding: 4px 3px 1px; border-top: 1px solid #2a323e; }
  .layer-properties input, .layer-properties select { min-width: 0; height: 25px; padding: 3px 5px; border: 1px solid #303c42; border-radius: 4px; background: #10141a; color: #d3dae4; font: inherit; }
  .layer-properties input[type="color"] { width: 32px; padding: 2px; }
  .layer-properties label { display: flex; flex-direction: column; align-items: stretch; grid-column: span 1; gap: 2px; }
  .layer-properties label input { width: 100%; }
  .layer-properties > input:last-child { grid-column: span 2; }
  .live-dot { width: 6px; height: 6px; border-radius: 50%; background: #7de3c0; box-shadow: 0 0 9px #7de3c080; }
  .label-separator { color: #424b58; }
  .view-controls { position: absolute; right: 18px; bottom: 14px; display: flex; align-items: center; gap: 9px; padding: 5px 7px; border: 1px solid #2a323e; border-radius: 8px; background: #171c24eF; color: #96a0ae; font-size: 10px; }
  .view-controls button { min-width: 20px; height: 20px; border-radius: 4px; background: transparent; color: #abb4c1; }
  .view-controls button:hover { background: #2a323e; }
  .context-hud { position: absolute; top: 18px; left: 50%; display: flex; flex-wrap: wrap; align-items: end; gap: 9px; max-width: calc(100% - 24px); padding: 9px 11px; transform: translateX(-50%); border: 1px solid #33413f; border-radius: 9px; background: rgba(17, 23, 28, .96); box-shadow: 0 8px 26px #0005; }
  .hud-field { display: grid; gap: 5px; color: #8c9a9d; font-size: 9px; }
  .hud-hint { align-self: center; color: #aab4c2; font-size: 11px; white-space: nowrap; }
  .hud-modes { display: flex; align-items: center; gap: 3px; padding: 2px; border: 1px solid #2b3540; border-radius: 6px; background: #0c1114; }
  .hud-mode { height: 24px; padding: 0 8px; border-radius: 4px; background: transparent; color: #8c9a9d; font-size: 11px; white-space: nowrap; }
  .hud-mode:hover { background: #1e2831; color: #e6eaf0; }
  .hud-mode.active { background: #19322f; color: #80e4c2; }
  .hud-field input { width: 82px; height: 28px; padding: 0 8px; border: 1px solid #303c42; border-radius: 5px; outline: none; background: #0c1114; color: #e8fff7; font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .hud-field input:focus { border-color: #67d7b4; box-shadow: 0 0 0 2px #67d7b422; }
  .hud-shortcut { padding: 0 2px 7px; color: #647274; font-size: 9px; white-space: nowrap; }
  .control-divider { width: 1px; height: 14px; background: #333c49; }
  .statusbar { position: relative; grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; padding: 0 13px 0 70px; border-top: 1px solid #202630; background: #11151c; color: #7f8a9a; font-size: 12px; }
  .status-left, .status-right { display: flex; align-items: center; gap: 15px; }
  .coordinate { font-variant-numeric: tabular-nums; }
  .units { padding-left: 12px; border-left: 1px solid #303743; color: #a5afbd; font-size: 8px; font-weight: 700; letter-spacing: .1em; }
  .status-toggle { min-height: 30px; padding: 4px 8px; border-radius: 5px; background: transparent; color: #707b8b; font-size: 11px; }
  .status-toggle.on { color: #7de3c0; background: #18302d; }
  .status-toggle.language-toggle { min-width: 38px; border: 1px solid #45515f; color: #d3dce7; font-size: 10px; font-weight: 700; }
  .status-toggle.language-toggle:hover { border-color: #7de3c0; color: #9af0d0; background: #18302d; }
  .status-toggle.snap-settings-trigger { display: flex; align-items: center; justify-content: center; gap: 5px; min-width: 42px; border: 1px solid #45515f; color: #d3dce7; }
  .status-toggle.snap-settings-trigger:hover, .status-toggle.snap-settings-trigger[aria-expanded="true"] { border-color: #7de3c0; color: #9af0d0; background: #18302d; }
  .snap-settings-trigger :global(svg) { width: 19px; height: 19px; }
  .snap-settings-trigger span { font-size: 12px; line-height: 1; }
  .snap-settings { position: absolute; z-index: 4; right: 88px; bottom: 42px; display: grid; gap: 8px; width: 250px; padding: 11px; border: 1px solid #2a323e; border-radius: 8px; background: #171c24; color: #c5ccd6; box-shadow: 0 8px 26px #0007; font-size: 11px; }
  .snap-setting-number { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .snap-setting-number input { width: 76px; height: 25px; padding: 3px 5px; border: 1px solid #303c42; border-radius: 4px; background: #10141a; color: #d3dae4; font: inherit; }
  .snap-filter-list { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .snap-filter-list label { display: flex; align-items: center; gap: 5px; }
  .snap-filter-list input { accent-color: #7de3c0; }
  .status-toggle.theme-toggle { display: grid; place-items: center; width: 25px; height: 23px; padding: 3px; }
  .theme-toggle :global(svg) { width: 15px; height: 15px; }
  .zoom-readout { padding-left: 5px; color: #abb4c1; font-variant-numeric: tabular-nums; }
  @media (max-width: 680px) { .drawing-name { display: none; } .workspace { grid-template-columns: 56px 1fr; } .tool { width: 40px; height: 40px; } .statusbar { padding-left: 55px; } .status-left { gap: 8px; } }
</style>
