import type {
  GeometryEntityData,
  LayerData,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import { LINE_STYLES } from '../storage/DocumentSchema';
import { anglesCoincide } from '../storage/serialization';
import { createDefaultLayer, dimensionLayerId } from '../layers/LayerManager';
import type {
  AddArcParams,
  AddCircleParams,
  AddEllipseParams,
  AddLayerParams,
  AddLineParams,
  AddPolylineParams,
  AddRectangleParams,
  CommandFailure,
  CommandOutcome,
  CommandResult,
  IdGenerator,
} from './types';
import { defaultIdGenerator } from './types';

function fail(
  document: SnapCadDocument,
  code: CommandFailure['error']['code'],
  message: string,
  entityId?: string,
): CommandFailure {
  return { ok: false, error: { code, message, entityId }, document };
}

function resolveLayerId(
  document: SnapCadDocument,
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
  document: SnapCadDocument,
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

  const entity: GeometryEntityData = {
    id: generateId(),
    type: 'line',
    layerId: layerResult.layerId,
    start: { ...params.start },
    end: { ...params.end },
  };
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, entity] },
    changedIds: [entity.id],
    data: { entity },
  };
}

export function addPolyline(
  document: SnapCadDocument,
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
  document: SnapCadDocument,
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
  document: SnapCadDocument,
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
  document: SnapCadDocument,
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
  document: SnapCadDocument,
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
  document: SnapCadDocument,
  params: AddLayerParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ layer: LayerData }> {
  if (typeof params.name !== 'string' || !params.name.trim()) {
    return fail(document, 'INVALID_INPUT', 'Layer name must not be empty');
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
