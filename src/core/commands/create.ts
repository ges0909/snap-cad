import type {
  GeometryEntityData,
  LayerData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { LINE_STYLES } from '../storage/DocumentSchema';
import { anglesCoincide } from '../storage/serialization';
import { createDefaultLayer, dimensionLayerId } from '../layers/LayerManager';
import { EPSILON } from '../math/Vector2';
import { createParallelLine } from '../entities/parallelLine';
import { MAX_POLYGON_SIDES } from '../tools/DrawingToolMachine';
import type {
  AddArcParams,
  AddCircleParams,
  AddEllipseParams,
  AddLayerParams,
  AddLineParams,
  AddMidpointLineParams,
  AddParallelLineParams,
  AddParallelogramParams,
  AddPolygonParams,
  AddPolylineParams,
  AddRectangleParams,
  CommandFailure,
  CommandOutcome,
  CommandResult,
  IdGenerator,
} from './types';
import { defaultIdGenerator } from './types';

function fail(
  document: ScattoCadDocument,
  code: CommandFailure['error']['code'],
  message: string,
  entityId?: string,
): CommandFailure {
  return { ok: false, error: { code, message, entityId }, document };
}

export function resolveLayerId(
  document: ScattoCadDocument,
  layerId: string | undefined,
): { ok: true; layerId: string } | { ok: false; error: CommandFailure } {
  const target = layerId ?? document.activeLayerId;
  const layer = document.layers.find((l) => l.id === target);
  if (!layer) {
    return {
      ok: false,
      error: fail(
        document,
        'LAYER_NOT_FOUND',
        `Layer not found: ${target}`,
        target,
      ),
    };
  }
  if (layer.locked) {
    return {
      ok: false,
      error: fail(
        document,
        'LAYER_LOCKED',
        `Layer is locked: ${target}`,
        target,
      ),
    };
  }
  if (!layer.visible) {
    return {
      ok: false,
      error: fail(
        document,
        'LAYER_HIDDEN',
        `Layer is hidden: ${target}`,
        target,
      ),
    };
  }
  return { ok: true, layerId: target };
}

function checkFinite(...values: number[]): boolean {
  return values.every((v) => Number.isFinite(v));
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

/** Caps keep a single agent command from freezing the tab (LIMIT_EXCEEDED). */
const MAX_POLYLINE_VERTICES = 10000;

export function addLine(
  document: ScattoCadDocument,
  params: AddLineParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  if (!isRecord(params.start) || !isRecord(params.end)) {
    return fail(document, 'INVALID_INPUT', 'Line start and end must be points');
  }
  if (
    !checkFinite(params.start.x, params.start.y, params.end.x, params.end.y)
  ) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Line coordinates must be finite',
    );
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;
  if (
    params.infiniteConstruction !== undefined &&
    typeof params.infiniteConstruction !== 'boolean'
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'infiniteConstruction must be a boolean',
    );
  }

  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'line',
    layerId: layerResult.layerId,
    start: { ...params.start },
    end: { ...params.end },
    ...(params.infiniteConstruction !== undefined
      ? { infiniteConstruction: params.infiniteConstruction }
      : {}),
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addPolyline(
  document: ScattoCadDocument,
  params: AddPolylineParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  if (typeof params.closed !== 'boolean') {
    return fail(document, 'INVALID_INPUT', 'Closed must be a boolean');
  }
  if (!Array.isArray(params.vertices)) {
    return fail(document, 'INVALID_INPUT', 'Vertices must be an array');
  }
  if (params.vertices.length < 2) {
    return fail(
      document,
      'INVALID_INPUT',
      'Polyline requires at least 2 vertices',
    );
  }
  if (params.vertices.length > MAX_POLYLINE_VERTICES) {
    return fail(
      document,
      'LIMIT_EXCEEDED',
      `Polyline supports at most ${MAX_POLYLINE_VERTICES} vertices`,
    );
  }
  for (const v of params.vertices) {
    if (!isRecord(v)) {
      return fail(document, 'INVALID_INPUT', 'Each vertex must be a point');
    }
    if (!checkFinite(v.x, v.y)) {
      return fail(
        document,
        'NON_FINITE_NUMBER',
        'Vertex coordinates must be finite',
      );
    }
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'polyline',
    layerId: layerResult.layerId,
    vertices: params.vertices.map((v) => ({ ...v })),
    closed: params.closed,
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addRectangle(
  document: ScattoCadDocument,
  params: AddRectangleParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  if (!isRecord(params.origin)) {
    return fail(document, 'INVALID_INPUT', 'Rectangle origin must be a point');
  }
  if (
    !checkFinite(params.origin.x, params.origin.y, params.width, params.height)
  ) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Rectangle values must be finite',
    );
  }
  if (params.width <= 0 || params.height <= 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Rectangle width and height must be positive',
    );
  }
  if (params.rotation !== undefined && !Number.isFinite(params.rotation)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Rotation must be finite');
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'rectangle',
    layerId: layerResult.layerId,
    origin: { ...params.origin },
    width: params.width,
    height: params.height,
    ...(params.rotation !== undefined ? { rotation: params.rotation } : {}),
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addCircle(
  document: ScattoCadDocument,
  params: AddCircleParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  if (!isRecord(params.center)) {
    return fail(document, 'INVALID_INPUT', 'Circle center must be a point');
  }
  if (!checkFinite(params.center.x, params.center.y, params.radius)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Circle values must be finite');
  }
  if (params.radius <= 0) {
    return fail(document, 'INVALID_INPUT', 'Circle radius must be positive');
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'circle',
    layerId: layerResult.layerId,
    center: { ...params.center },
    radius: params.radius,
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addEllipse(
  document: ScattoCadDocument,
  params: AddEllipseParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  if (!isRecord(params.center)) {
    return fail(document, 'INVALID_INPUT', 'Ellipse center must be a point');
  }
  if (
    !checkFinite(
      params.center.x,
      params.center.y,
      params.radiusX,
      params.radiusY,
    )
  ) {
    return fail(document, 'NON_FINITE_NUMBER', 'Ellipse values must be finite');
  }
  if (params.radiusX <= 0 || params.radiusY <= 0) {
    return fail(document, 'INVALID_INPUT', 'Ellipse radii must be positive');
  }
  if (params.rotation !== undefined && !Number.isFinite(params.rotation)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Rotation must be finite');
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'ellipse',
    layerId: layerResult.layerId,
    center: { ...params.center },
    radiusX: params.radiusX,
    radiusY: params.radiusY,
    ...(params.rotation !== undefined ? { rotation: params.rotation } : {}),
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addArc(
  document: ScattoCadDocument,
  params: AddArcParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  if (!isRecord(params.center)) {
    return fail(document, 'INVALID_INPUT', 'Arc center must be a point');
  }
  if (
    !checkFinite(
      params.center.x,
      params.center.y,
      params.radius,
      params.startAngle,
      params.endAngle,
    )
  ) {
    return fail(document, 'NON_FINITE_NUMBER', 'Arc values must be finite');
  }
  if (params.radius <= 0) {
    return fail(document, 'INVALID_INPUT', 'Arc radius must be positive');
  }
  // serialization rejects zero-sweep arcs on save; match that rule exactly.
  if (anglesCoincide(params.startAngle, params.endAngle)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Arc start and end angles must not coincide',
    );
  }
  if (
    params.counterClockwise !== undefined &&
    typeof params.counterClockwise !== 'boolean'
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Counterclockwise must be a boolean',
    );
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'arc',
    layerId: layerResult.layerId,
    center: { ...params.center },
    radius: params.radius,
    startAngle: params.startAngle,
    endAngle: params.endAngle,
    ...(params.counterClockwise !== undefined
      ? { counterClockwise: params.counterClockwise }
      : {}),
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addLayer(
  document: ScattoCadDocument,
  params: AddLayerParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ layer: LayerData }> {
  if (typeof params.name !== 'string' || !params.name.trim()) {
    return fail(document, 'INVALID_INPUT', 'Layer name must not be empty');
  }
  if (/[\r\n]/.test(params.name)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Layer name must be a single-line string',
    );
  }
  // Secondary fields reach the document verbatim on the agent path; invalid
  // values would make every later serializeDocument() throw.
  if (params.color !== undefined && typeof params.color !== 'string') {
    return fail(document, 'INVALID_INPUT', 'Layer color must be a string');
  }
  if (params.lineWidth !== undefined) {
    if (!Number.isFinite(params.lineWidth)) {
      return fail(
        document,
        'NON_FINITE_NUMBER',
        'Layer line width must be finite',
      );
    }
    if (params.lineWidth <= 0) {
      return fail(
        document,
        'INVALID_INPUT',
        'Layer line width must be positive',
      );
    }
  }
  if (
    params.lineStyle !== undefined &&
    !LINE_STYLES.includes(params.lineStyle)
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      `Invalid line style: ${params.lineStyle}`,
    );
  }
  const id = generateId();
  const layer: LayerData = {
    ...createDefaultLayer(id),
    name: params.name.trim(),
    ...(params.color !== undefined ? { color: params.color } : {}),
    ...(params.lineWidth !== undefined ? { lineWidth: params.lineWidth } : {}),
    ...(params.lineStyle !== undefined ? { lineStyle: params.lineStyle } : {}),
  };
  return {
    ok: true,
    document: {
      ...document,
      layers: [...document.layers, layer],
      activeLayerId: id,
    },
    changedIds: [id],
    data: { layer },
  };
}

export function addPolygon(
  document: ScattoCadDocument,
  params: AddPolygonParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  if (!isRecord(params.center)) {
    return fail(document, 'INVALID_INPUT', 'Polygon center must be a point');
  }
  if (!checkFinite(params.center.x, params.center.y, params.radius)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Polygon values must be finite');
  }
  if (params.radius <= 0) {
    return fail(document, 'INVALID_INPUT', 'Polygon radius must be positive');
  }
  if (
    !Number.isInteger(params.sides) ||
    params.sides < 3 ||
    params.sides > MAX_POLYGON_SIDES
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      `Polygon sides must be an integer between 3 and ${MAX_POLYGON_SIDES}`,
    );
  }
  const inscribed = params.inscribed ?? true;
  if (typeof inscribed !== 'boolean') {
    return fail(document, 'INVALID_INPUT', 'Inscribed must be a boolean');
  }
  const baseAngle = params.baseAngle ?? 0;
  if (!checkFinite(baseAngle)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Base angle must be finite');
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  // Same vertex construction as the drawing tool: inscribed vertices on the
  // circle; circumscribed vertices on the circumcircle with the side midpoint
  // facing the base angle.
  const vertices = [];
  const radius = inscribed
    ? params.radius
    : params.radius / Math.cos(Math.PI / params.sides);
  for (let k = 0; k < params.sides; k++) {
    const angle =
      baseAngle +
      (inscribed ? 0 : Math.PI / params.sides) +
      (2 * Math.PI * k) / params.sides;
    vertices.push({
      x: params.center.x + radius * Math.cos(angle),
      y: params.center.y + radius * Math.sin(angle),
    });
  }
  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'polyline',
    layerId: layerResult.layerId,
    vertices,
    closed: true,
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addParallelogram(
  document: ScattoCadDocument,
  params: AddParallelogramParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  for (const [name, point] of [
    ['a', params.a],
    ['b', params.b],
    ['c', params.c],
  ] as const) {
    if (!isRecord(point) || !checkFinite(point.x, point.y)) {
      return fail(
        document,
        'INVALID_INPUT',
        `Parallelogram corner ${name} must be a finite point`,
      );
    }
  }
  // Fourth corner: D = A + C - B (B is adjacent to both A and C).
  const d = {
    x: params.a.x + params.c.x - params.b.x,
    y: params.a.y + params.c.y - params.b.y,
  };
  // No three consecutive collinear points.
  const cross1 =
    (params.b.x - params.a.x) * (params.c.y - params.b.y) -
    (params.b.y - params.a.y) * (params.c.x - params.b.x);
  const cross2 =
    (params.c.x - params.b.x) * (d.y - params.c.y) -
    (params.c.y - params.b.y) * (d.x - params.c.x);
  if (Math.abs(cross1) < EPSILON || Math.abs(cross2) < EPSILON) {
    return fail(
      document,
      'INVALID_INPUT',
      'Parallelogram corners are collinear',
    );
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'polyline',
    layerId: layerResult.layerId,
    vertices: [{ ...params.a }, { ...params.b }, { ...params.c }, d],
    closed: true,
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addMidpointLine(
  document: ScattoCadDocument,
  params: AddMidpointLineParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  if (
    !isRecord(params.center) ||
    !isRecord(params.end) ||
    !checkFinite(params.center.x, params.center.y, params.end.x, params.end.y)
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Midpoint line points must be finite points',
    );
  }
  const dx = params.end.x - params.center.x;
  const dy = params.end.y - params.center.y;
  if (Math.hypot(dx, dy) <= EPSILON) {
    return fail(
      document,
      'INVALID_INPUT',
      'Midpoint line center and end must differ',
    );
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  // The line is mirrored symmetrically around the center point.
  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'line',
    layerId: layerResult.layerId,
    start: { x: params.center.x - dx, y: params.center.y - dy },
    end: { ...params.end },
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addParallelLine(
  document: ScattoCadDocument,
  params: AddParallelLineParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entity: GeometryEntityData }> {
  const source = document.entities.find((e) => e.id === params.sourceId);
  if (!source) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Source entity not found: ${params.sourceId}`,
      params.sourceId,
    );
  }
  if (source.type !== 'line') {
    return fail(
      document,
      'INVALID_REFERENCE',
      'Parallel line source must be a line',
      params.sourceId,
    );
  }
  const sourceLayer = document.layers.find((l) => l.id === source.layerId);
  if (sourceLayer?.locked) {
    return fail(
      document,
      'LAYER_LOCKED',
      `Layer is locked: ${source.layerId}`,
      source.id,
    );
  }
  if (sourceLayer && !sourceLayer.visible) {
    return fail(
      document,
      'LAYER_HIDDEN',
      `Layer is hidden: ${source.layerId}`,
      source.id,
    );
  }
  if (!isRecord(params.point) || !checkFinite(params.point.x, params.point.y)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Parallel line point must be finite',
    );
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const line = createParallelLine(
    source,
    params.point,
    layerResult.layerId,
    generateId(),
  );
  if (!line) {
    return fail(
      document,
      'INVALID_INPUT',
      'Parallel line point lies on the source line or the source is degenerate',
      params.sourceId,
    );
  }
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, line] },
    changedIds: [line.id],
    data: { entity: line },
  };
}
