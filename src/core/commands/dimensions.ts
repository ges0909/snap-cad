import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import { ANCHOR_TYPES } from '../storage/DocumentSchema';
import { dimensionLayerId } from '../layers/LayerManager';
import type {
  AddDimensionAlignedParams,
  AddDimensionAngularParams,
  AddDimensionAutoParams,
  AddDimensionLinearParams,
  AddDimensionRadialParams,
  CommandFailure,
  CommandOutcome,
  IdGenerator,
  SetDimensionTextParams,
  SetDimensionToleranceParams,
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

function resolveAnchorRef(
  document: SnapCadDocument,
  anchor: {
    entityId: string;
    anchorType: DimensionAnchorRef['anchorType'];
    cornerIndex?: number;
    vertexIndex?: number;
    segmentIndex?: number;
    quadrantIndex?: number;
    lineParameter?: number;
    fallbackPoint: { x: number; y: number };
  },
):
  { ok: true; ref: DimensionAnchorRef } | { ok: false; error: CommandFailure } {
  // Anchor fields are stored verbatim in the document; invalid values would
  // make every later serializeDocument() throw, so validate them here.
  if (!isRecord(anchor)) {
    return {
      ok: false,
      error: fail(document, 'INVALID_INPUT', 'Anchor must be an object'),
    };
  }
  if (!ANCHOR_TYPES.includes(anchor.anchorType)) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        `Invalid anchor type: ${anchor.anchorType}`,
        anchor.entityId,
      ),
    };
  }
  const fallback = anchor.fallbackPoint;
  if (!fallback || !checkFinite(fallback.x, fallback.y)) {
    return {
      ok: false,
      error: fail(
        document,
        'NON_FINITE_NUMBER',
        'Anchor fallback point must be finite',
        anchor.entityId,
      ),
    };
  }
  if (
    !checkIndex(anchor.cornerIndex, 3) ||
    !checkIndex(anchor.vertexIndex, Infinity) ||
    !checkIndex(anchor.segmentIndex, Infinity) ||
    !checkIndex(anchor.quadrantIndex, 3)
  ) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        'Anchor index must be a non-negative integer in range',
        anchor.entityId,
      ),
    };
  }
  if (
    anchor.lineParameter !== undefined &&
    (!Number.isFinite(anchor.lineParameter) ||
      anchor.lineParameter < 0 ||
      anchor.lineParameter > 1)
  ) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        'Line parameter must be between 0 and 1',
        anchor.entityId,
      ),
    };
  }
  const entity = document.entities.find((e) => e.id === anchor.entityId);
  if (!entity) {
    return {
      ok: false,
      error: fail(
        document,
        'ENTITY_NOT_FOUND',
        `Anchor entity not found: ${anchor.entityId}`,
        anchor.entityId,
      ),
    };
  }
  const ref: DimensionAnchorRef = {
    entityId: anchor.entityId,
    anchorType: anchor.anchorType,
    fallbackPoint: { ...anchor.fallbackPoint },
    ...(anchor.cornerIndex !== undefined
      ? { cornerIndex: anchor.cornerIndex }
      : {}),
    ...(anchor.vertexIndex !== undefined
      ? { vertexIndex: anchor.vertexIndex }
      : {}),
    ...(anchor.segmentIndex !== undefined
      ? { segmentIndex: anchor.segmentIndex }
      : {}),
    ...(anchor.quadrantIndex !== undefined
      ? { quadrantIndex: anchor.quadrantIndex }
      : {}),
    ...(anchor.lineParameter !== undefined
      ? { lineParameter: anchor.lineParameter }
      : {}),
  };
  return { ok: true, ref };
}

function resolveDimensionLayer(
  document: SnapCadDocument,
  layerId: string | undefined,
): { ok: true; layerId: string } | { ok: false; error: CommandFailure } {
  const target =
    layerId ?? dimensionLayerId(document.layers, document.activeLayerId);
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
  return { ok: true, layerId: target };
}

function checkFinite(...values: number[]): boolean {
  return values.every((v) => Number.isFinite(v));
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

/** undefined passes; otherwise an integer in [0, max] (max = Infinity = unbounded). */
function checkIndex(value: number | undefined, max: number): boolean {
  return (
    value === undefined ||
    (Number.isInteger(value) && value >= 0 && value <= max)
  );
}

export function addDimensionLinear(
  document: SnapCadDocument,
  params: AddDimensionLinearParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  if (
    params.orientation !== 'horizontal' &&
    params.orientation !== 'vertical'
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      `Invalid orientation: ${params.orientation}`,
    );
  }
  if (!checkFinite(params.offsetDistance)) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Offset distance must be finite',
    );
  }
  const a1 = resolveAnchorRef(document, params.anchor1);
  if (!a1.ok) return a1.error;
  const a2 = resolveAnchorRef(document, params.anchor2);
  if (!a2.ok) return a2.error;
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_linear',
    layerId: layerResult.layerId,
    orientation: params.orientation,
    anchor1: a1.ref,
    anchor2: a2.ref,
    offsetDistance: params.offsetDistance,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionAligned(
  document: SnapCadDocument,
  params: AddDimensionAlignedParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  if (!checkFinite(params.offsetDistance)) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Offset distance must be finite',
    );
  }
  const a1 = resolveAnchorRef(document, params.anchor1);
  if (!a1.ok) return a1.error;
  const a2 = resolveAnchorRef(document, params.anchor2);
  if (!a2.ok) return a2.error;
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_aligned',
    layerId: layerResult.layerId,
    anchor1: a1.ref,
    anchor2: a2.ref,
    offsetDistance: params.offsetDistance,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionRadial(
  document: SnapCadDocument,
  params: AddDimensionRadialParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  if (params.mode !== 'radius' && params.mode !== 'diameter') {
    return fail(document, 'INVALID_INPUT', `Invalid mode: ${params.mode}`);
  }
  const target = document.entities.find((e) => e.id === params.targetEntityId);
  if (!target) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Target entity not found: ${params.targetEntityId}`,
      params.targetEntityId,
    );
  }
  if (target.type !== 'circle' && target.type !== 'arc') {
    return fail(
      document,
      'INVALID_REFERENCE',
      'Radial dimension target must be a circle or arc',
      params.targetEntityId,
    );
  }
  if (!checkFinite(params.leaderAngle, params.leaderLength)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Leader values must be finite');
  }
  // serialization requires leaderLength >= 0; match that rule exactly.
  if (params.leaderLength < 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Leader length must not be negative',
      params.targetEntityId,
    );
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_radial',
    layerId: layerResult.layerId,
    mode: params.mode,
    targetEntityId: params.targetEntityId,
    leaderAngle: params.leaderAngle,
    leaderLength: params.leaderLength,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionAngular(
  document: SnapCadDocument,
  params: AddDimensionAngularParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const line1 = document.entities.find((e) => e.id === params.line1EntityId);
  if (!line1 || line1.type !== 'line') {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Line 1 not found or not a line: ${params.line1EntityId}`,
      params.line1EntityId,
    );
  }
  const line2 = document.entities.find((e) => e.id === params.line2EntityId);
  if (!line2 || line2.type !== 'line') {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Line 2 not found or not a line: ${params.line2EntityId}`,
      params.line2EntityId,
    );
  }
  if (!checkFinite(params.arcRadius)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Arc radius must be finite');
  }
  if (params.arcRadius <= 0) {
    return fail(document, 'INVALID_INPUT', 'Arc radius must be positive');
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_angular',
    layerId: layerResult.layerId,
    line1EntityId: params.line1EntityId,
    line2EntityId: params.line2EntityId,
    arcRadius: params.arcRadius,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionAuto(
  document: SnapCadDocument,
  params: AddDimensionAutoParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const entity = document.entities.find((e) => e.id === params.entityId);
  if (!entity) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Entity not found: ${params.entityId}`,
      params.entityId,
    );
  }

  // Two lines -> angular dimension
  if (entity.type === 'line' && params.secondEntityId) {
    const line2 = document.entities.find((e) => e.id === params.secondEntityId);
    if (!line2 || line2.type !== 'line') {
      return fail(
        document,
        'INVALID_REFERENCE',
        `Second entity not found or not a line: ${params.secondEntityId}`,
        params.secondEntityId,
      );
    }
    return addDimensionAngular(
      document,
      {
        line1EntityId: entity.id,
        line2EntityId: line2.id,
        arcRadius: params.arcRadius ?? 10,
        layerId: params.layerId,
      },
      generateId,
    );
  }

  if (params.secondEntityId) {
    return fail(
      document,
      'INVALID_INPUT',
      'secondEntityId is only valid together with a line entity',
      params.entityId,
    );
  }

  // Single line -> aligned dimension along its length
  if (entity.type === 'line') {
    return addDimensionAligned(
      document,
      {
        anchor1: {
          entityId: entity.id,
          anchorType: 'endpoint_start',
          fallbackPoint: entity.start,
        },
        anchor2: {
          entityId: entity.id,
          anchorType: 'endpoint_end',
          fallbackPoint: entity.end,
        },
        offsetDistance: params.offsetDistance ?? 10,
        layerId: params.layerId,
      },
      generateId,
    );
  }

  // Circle / arc -> radial dimension
  if (entity.type === 'circle' || entity.type === 'arc') {
    return addDimensionRadial(
      document,
      {
        targetEntityId: entity.id,
        mode: params.mode ?? 'radius',
        leaderAngle: params.leaderAngle ?? 0,
        leaderLength: params.leaderLength ?? entity.radius * 2,
        layerId: params.layerId,
      },
      generateId,
    );
  }

  // Rectangle / polyline: ambiguous (which side, which segment?)
  return fail(
    document,
    'INVALID_INPUT',
    `Automatic dimensioning is not supported for entity type '${entity.type}'`,
    entity.id,
  );
}

export function setDimensionText(
  document: SnapCadDocument,
  params: SetDimensionTextParams,
): CommandOutcome {
  if (
    params.textOverride !== undefined &&
    typeof params.textOverride !== 'string'
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Text override must be a string',
      params.dimensionId,
    );
  }
  const index = document.dimensions.findIndex(
    (d) => d.id === params.dimensionId,
  );
  if (index < 0) {
    return fail(
      document,
      'DIMENSION_NOT_FOUND',
      `Dimension not found: ${params.dimensionId}`,
      params.dimensionId,
    );
  }
  const dim = document.dimensions[index]!;
  const layer = document.layers.find((l) => l.id === dim.layerId);
  if (layer?.locked) {
    return fail(
      document,
      'LAYER_LOCKED',
      `Layer is locked: ${dim.layerId}`,
      params.dimensionId,
    );
  }
  if (dim.locked) {
    return fail(
      document,
      'ENTITY_LOCKED',
      `Dimension is locked: ${params.dimensionId}`,
      params.dimensionId,
    );
  }
  if (dim.type === 'dimension_centerLine') {
    return fail(
      document,
      'INVALID_INPUT',
      'Center line dimensions have no measurement text',
      params.dimensionId,
    );
  }
  if (dim.type === 'dimension_balloon') {
    const updated: DimensionEntityData = {
      ...dim,
      text: params.textOverride ?? '',
    };
    const dimensions = [...document.dimensions];
    dimensions[index] = updated;
    return {
      ok: true,
      document: { ...document, dimensions },
      changedIds: [params.dimensionId],
    };
  }

  const updated: DimensionEntityData = {
    ...dim,
    textOverride: params.textOverride,
  };
  const dimensions = [...document.dimensions];
  dimensions[index] = updated;
  return {
    ok: true,
    document: { ...document, dimensions },
    changedIds: [params.dimensionId],
  };
}

export function setDimensionTolerance(
  document: SnapCadDocument,
  params: SetDimensionToleranceParams,
): CommandOutcome {
  const index = document.dimensions.findIndex(
    (d) => d.id === params.dimensionId,
  );
  if (index < 0) {
    return fail(
      document,
      'DIMENSION_NOT_FOUND',
      `Dimension not found: ${params.dimensionId}`,
      params.dimensionId,
    );
  }
  const dim = document.dimensions[index]!;
  const layer = document.layers.find((l) => l.id === dim.layerId);
  if (layer?.locked) {
    return fail(
      document,
      'LAYER_LOCKED',
      `Layer is locked: ${dim.layerId}`,
      params.dimensionId,
    );
  }
  if (dim.locked) {
    return fail(
      document,
      'ENTITY_LOCKED',
      `Dimension is locked: ${params.dimensionId}`,
      params.dimensionId,
    );
  }
  if (
    (params.toleranceUpper !== undefined &&
      !Number.isFinite(params.toleranceUpper)) ||
    (params.toleranceLower !== undefined &&
      !Number.isFinite(params.toleranceLower))
  ) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Tolerance values must be finite',
    );
  }

  if (dim.type === 'dimension_centerLine' || dim.type === 'dimension_balloon') {
    return fail(
      document,
      'INVALID_INPUT',
      'This dimension type has no tolerances',
      params.dimensionId,
    );
  }

  const updated: DimensionEntityData = {
    ...dim,
    toleranceUpper: params.toleranceUpper,
    toleranceLower: params.toleranceLower,
  };
  const dimensions = [...document.dimensions];
  dimensions[index] = updated;
  return {
    ok: true,
    document: { ...document, dimensions },
    changedIds: [params.dimensionId],
  };
}
