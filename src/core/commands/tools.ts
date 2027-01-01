import type {
  GeometryEntityData,
  RectangleEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { EPSILON } from '../math/Vector2';
import { applyDivide } from '../tools/divide';
import { planFlooringGrid } from '../tools/flooring';
import {
  bringForward,
  bringToFront,
  sendBackward,
  sendToBack,
} from '../entities/zorder';
import { copyEntityProperties } from '../entities/eyeDropper';
import type { EyeDropperRef } from '../entities/eyeDropper';
import { selectedAreaPerimeter } from '../entities/area';
import type { AreaPerimeter } from '../entities/area';
import { applySmartWallInsert } from './smartWallEdit';
import type {
  AddSmartWallParams,
  AreaPerimeterParams,
  CommandFailure,
  CommandOutcome,
  CopyPropertiesParams,
  DivideEntitiesParams,
  DrawOrderParams,
  FlooringGridParams,
  IdGenerator,
} from './types';
import { defaultIdGenerator } from './types';
import { resolveLayerId } from './create';

function fail(
  document: ScattoCadDocument,
  code: CommandFailure['error']['code'],
  message: string,
  entityId?: string,
): CommandFailure {
  return { ok: false, error: { code, message, entityId }, document };
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function checkFinitePoint(p: { x: number; y: number }): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Existence + layer guard for an entity the command will modify. */
export function getEditableEntity(
  document: ScattoCadDocument,
  id: string,
):
  | { ok: true; entity: GeometryEntityData }
  | { ok: false; error: CommandFailure } {
  const entity = document.entities.find((e) => e.id === id);
  if (!entity) {
    return {
      ok: false,
      error: fail(document, 'ENTITY_NOT_FOUND', `Entity not found: ${id}`, id),
    };
  }
  const layer = document.layers.find((l) => l.id === entity.layerId);
  if (layer?.locked) {
    return {
      ok: false,
      error: fail(
        document,
        'LAYER_LOCKED',
        `Layer is locked: ${entity.layerId}`,
        id,
      ),
    };
  }
  if (layer && !layer.visible) {
    return {
      ok: false,
      error: fail(
        document,
        'LAYER_HIDDEN',
        `Layer is hidden: ${entity.layerId}`,
        id,
      ),
    };
  }
  if (entity.locked) {
    return {
      ok: false,
      error: fail(document, 'ENTITY_LOCKED', `Entity is locked: ${id}`, id),
    };
  }
  return { ok: true, entity };
}

const DIVIDE_REJECTION_CODES: Record<
  string,
  { code: CommandFailure['error']['code']; message: string }
> = {
  invalidCount: {
    code: 'INVALID_INPUT',
    message: 'Divide count must be an integer >= 2',
  },
  tooManyParts: {
    code: 'LIMIT_EXCEEDED',
    message: 'Divide would create too many fragments',
  },
  entityLocked: {
    code: 'ENTITY_LOCKED',
    message: 'Divide rejects locked entities',
  },
  smartWall: { code: 'INVALID_INPUT', message: 'Divide rejects smart walls' },
  unsupported: {
    code: 'INVALID_INPUT',
    message:
      'Divide rejects infinite construction lines and unsupported geometry',
  },
  degenerate: {
    code: 'INVALID_INPUT',
    message: 'Divide rejects degenerate geometry',
  },
  hatchBoundary: {
    code: 'INVALID_INPUT',
    message: 'Divide rejects entities bounding a hatch',
  },
};

export function divideEntities(
  document: ScattoCadDocument,
  params: DivideEntitiesParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ fragmentIds: string[] }> {
  if (!Array.isArray(params.entityIds) || params.entityIds.length === 0) {
    return fail(document, 'INVALID_INPUT', 'Divide requires entity ids');
  }
  for (const id of params.entityIds) {
    const result = getEditableEntity(document, id);
    if (!result.ok) return result.error;
  }
  const outcome = applyDivide(
    document,
    params.entityIds,
    params.count,
    generateId,
  );
  if (!outcome.ok) {
    const rejection = DIVIDE_REJECTION_CODES[outcome.reason] ?? {
      code: 'INVALID_INPUT' as const,
      message: `Divide rejected: ${outcome.reason}`,
    };
    return fail(document, rejection.code, rejection.message);
  }
  return {
    ok: true,
    document: outcome.document,
    changedIds: outcome.fragmentIds,
    data: { fragmentIds: outcome.fragmentIds },
  };
}

const FLOORING_REJECTION_CODES: Record<
  string,
  { code: CommandFailure['error']['code']; message: string }
> = {
  invalidValues: {
    code: 'INVALID_INPUT',
    message:
      'Flooring values must be finite, tile dimensions positive, joint/stagger non-negative',
  },
  degenerate: {
    code: 'INVALID_INPUT',
    message: 'Flooring rejects a degenerate parent rectangle',
  },
  tooManyTiles: {
    code: 'LIMIT_EXCEEDED',
    message: 'Flooring grid is limited to 10000 tiles',
  },
};

export function flooringGrid(
  document: ScattoCadDocument,
  params: FlooringGridParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ tileIds: string[] }> {
  const result = getEditableEntity(document, params.rectangleId);
  if (!result.ok) return result.error;
  const rectangle = result.entity;
  if (rectangle.type !== 'rectangle') {
    return fail(
      document,
      'INVALID_INPUT',
      'Flooring grid requires a rectangle entity',
      rectangle.id,
    );
  }
  const plan = planFlooringGrid(rectangle, {
    tileWidth: params.tileWidth,
    tileHeight: params.tileHeight,
    joint: params.joint,
    stagger: params.stagger,
  });
  if (!plan.ok) {
    const rejection = FLOORING_REJECTION_CODES[plan.reason] ?? {
      code: 'INVALID_INPUT' as const,
      message: `Flooring rejected: ${plan.reason}`,
    };
    return fail(document, rejection.code, rejection.message, rectangle.id);
  }
  // Same tile mapping as the UI: parent layer and style overrides carry over,
  // group/lock/provenance do not; tiles are independent of the parent.
  const tiles: RectangleEntityData[] = plan.tiles.map((tile) => ({
    id: generateId(),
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
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, ...tiles] },
    changedIds: tiles.map((tile) => tile.id),
    data: { tileIds: tiles.map((tile) => tile.id) },
  };
}

/** Read-only area/perimeter measurement over the given entities. */
export function areaPerimeter(
  document: ScattoCadDocument,
  params: AreaPerimeterParams,
): CommandOutcome<AreaPerimeter> {
  if (!Array.isArray(params.entityIds) || params.entityIds.length === 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Area measurement requires entity ids',
    );
  }
  const entities: GeometryEntityData[] = [];
  for (const id of params.entityIds) {
    const entity = document.entities.find((e) => e.id === id);
    if (!entity) {
      return fail(document, 'ENTITY_NOT_FOUND', `Entity not found: ${id}`, id);
    }
    entities.push(entity);
  }
  const result = selectedAreaPerimeter(entities);
  if (!result) {
    return fail(
      document,
      'INVALID_INPUT',
      'Selection does not assemble into measurable closed loops',
    );
  }
  return { ok: true, document, changedIds: [], data: result };
}

const DRAW_ORDER_FUNCTIONS = {
  front: bringToFront,
  back: sendToBack,
  forward: bringForward,
  backward: sendBackward,
} as const;

export function setDrawOrder(
  document: ScattoCadDocument,
  params: DrawOrderParams,
): CommandOutcome {
  const operation = params.operation;
  if (!(operation in DRAW_ORDER_FUNCTIONS)) {
    return fail(
      document,
      'INVALID_INPUT',
      `Invalid draw order operation: ${operation}`,
    );
  }
  if (
    (params.entityIds !== undefined && !Array.isArray(params.entityIds)) ||
    (params.dimensionIds !== undefined && !Array.isArray(params.dimensionIds))
  ) {
    return fail(document, 'INVALID_INPUT', 'Ids must be arrays');
  }
  const entityIds = new Set(params.entityIds ?? []);
  const dimensionIds = new Set(params.dimensionIds ?? []);
  if (entityIds.size + dimensionIds.size === 0) {
    return fail(document, 'INVALID_INPUT', 'No entities selected');
  }
  for (const id of entityIds) {
    const result = getEditableEntity(document, id);
    if (!result.ok) return result.error;
  }
  for (const id of dimensionIds) {
    const dimension = document.dimensions.find((d) => d.id === id);
    if (!dimension) {
      return fail(
        document,
        'DIMENSION_NOT_FOUND',
        `Dimension not found: ${id}`,
        id,
      );
    }
    const layer = document.layers.find((l) => l.id === dimension.layerId);
    if (layer?.locked) {
      return fail(
        document,
        'LAYER_LOCKED',
        `Layer is locked: ${dimension.layerId}`,
        id,
      );
    }
    if (layer && !layer.visible) {
      return fail(
        document,
        'LAYER_HIDDEN',
        `Layer is hidden: ${dimension.layerId}`,
        id,
      );
    }
    if (dimension.locked) {
      return fail(document, 'ENTITY_LOCKED', `Dimension is locked: ${id}`, id);
    }
  }

  const reorder = DRAW_ORDER_FUNCTIONS[operation];
  const entities = reorder(document.entities, entityIds);
  const dimensions = reorder(document.dimensions, dimensionIds);
  // Reference comparison per index: an operation that moves nothing creates
  // no history entry and leaves the document untouched.
  const sameEntities =
    entities.length === document.entities.length &&
    entities.every((entity, index) => entity === document.entities[index]);
  const sameDimensions =
    dimensions.length === document.dimensions.length &&
    dimensions.every(
      (dimension, index) => dimension === document.dimensions[index],
    );
  if (sameEntities && sameDimensions) {
    return { ok: true, document, changedIds: [] };
  }
  const changedIds = [
    ...[...entityIds].filter((id) => {
      const before = document.entities.findIndex((e) => e.id === id);
      const after = entities.findIndex((e) => e.id === id);
      return before !== after;
    }),
    ...[...dimensionIds].filter((id) => {
      const before = document.dimensions.findIndex((d) => d.id === id);
      const after = dimensions.findIndex((d) => d.id === id);
      return before !== after;
    }),
  ];
  return {
    ok: true,
    document: { ...document, entities, dimensions },
    changedIds,
  };
}

const REF_KIND_CODES = {
  entity: 'ENTITY_NOT_FOUND',
  dimension: 'DIMENSION_NOT_FOUND',
  hatch: 'HATCH_NOT_FOUND',
} as const;

function resolvePropertyRef(
  document: ScattoCadDocument,
  ref: { kind: string; id: string },
):
  | { ok: true; item: { id: string; layerId: string; locked?: boolean } }
  | { ok: false; error: CommandFailure } {
  if (
    ref.kind !== 'entity' &&
    ref.kind !== 'dimension' &&
    ref.kind !== 'hatch'
  ) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        `Invalid reference kind: ${ref.kind}`,
      ),
    };
  }
  const arrays = {
    entity: document.entities,
    dimension: document.dimensions,
    hatch: document.hatches ?? [],
  } as const;
  const item = arrays[ref.kind].find((candidate) => candidate.id === ref.id);
  if (!item) {
    return {
      ok: false,
      error: fail(
        document,
        REF_KIND_CODES[ref.kind],
        `${ref.kind} not found: ${ref.id}`,
        ref.id,
      ),
    };
  }
  return { ok: true, item };
}

export function copyProperties(
  document: ScattoCadDocument,
  params: CopyPropertiesParams,
): CommandOutcome {
  if (!isRecord(params.source) || !Array.isArray(params.targets)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Invalid copy properties parameters',
    );
  }
  if (params.targets.length === 0) {
    return fail(document, 'INVALID_INPUT', 'Copy properties requires targets');
  }
  const source = resolvePropertyRef(document, params.source);
  if (!source.ok) return source.error;
  for (const target of params.targets) {
    if (!isRecord(target)) {
      return fail(document, 'INVALID_INPUT', 'Each target must be a reference');
    }
    const resolved = resolvePropertyRef(document, target);
    if (!resolved.ok) return resolved.error;
    if (resolved.item.locked) {
      return fail(
        document,
        'ENTITY_LOCKED',
        `Target is locked: ${target.id}`,
        target.id,
      );
    }
  }
  const hatches = document.hatches ?? [];
  const result = copyEntityProperties(
    {
      entities: document.entities,
      dimensions: document.dimensions,
      hatches,
      layers: document.layers,
    },
    params.source as EyeDropperRef,
    params.targets as EyeDropperRef[],
  );
  if (!result) {
    return fail(
      document,
      'INVALID_INPUT',
      'Properties could not be copied (hidden/locked layer, smart wall or invalid participant)',
    );
  }
  // Unchanged arrays keep their reference: detect the no-op so no history
  // entry is created.
  if (
    result.entities === document.entities &&
    result.dimensions === document.dimensions &&
    result.hatches === hatches
  ) {
    return { ok: true, document, changedIds: [] };
  }
  const before = {
    entity: document.entities,
    dimension: document.dimensions,
    hatch: hatches,
  } as const;
  const after = {
    entity: result.entities,
    dimension: result.dimensions,
    hatch: result.hatches,
  } as const;
  const changedIds: string[] = [];
  const seen = new Set<string>();
  for (const target of params.targets) {
    const key = `${target.kind}:${target.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (key === `${params.source.kind}:${params.source.id}`) continue;
    const original = before[target.kind].find((item) => item.id === target.id);
    const updated = after[target.kind].find((item) => item.id === target.id);
    if (original !== updated) changedIds.push(target.id);
  }
  return {
    ok: true,
    document: {
      ...document,
      entities: result.entities,
      dimensions: result.dimensions,
      ...(document.hatches ? { hatches: result.hatches } : {}),
    },
    changedIds,
  };
}

export function addSmartWall(
  document: ScattoCadDocument,
  params: AddSmartWallParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ wallId: string; absorbed: boolean }> {
  if (!isRecord(params.axisStart) || !isRecord(params.axisEnd)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Wall axis endpoints must be points',
    );
  }
  if (
    !checkFinitePoint(params.axisStart) ||
    !checkFinitePoint(params.axisEnd)
  ) {
    return fail(document, 'NON_FINITE_NUMBER', 'Wall axis must be finite');
  }
  const dx = params.axisEnd.x - params.axisStart.x;
  const dy = params.axisEnd.y - params.axisStart.y;
  const wallLength = Math.hypot(dx, dy);
  if (wallLength <= EPSILON) {
    return fail(
      document,
      'INVALID_INPUT',
      'Wall axis must have a positive length',
    );
  }
  // Thickness 0 is a plain line in the UI; agents use entity.addLine for that.
  if (!Number.isFinite(params.thickness) || params.thickness <= 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Wall thickness must be a positive finite number',
    );
  }
  if (params.flip !== undefined && typeof params.flip !== 'boolean') {
    return fail(document, 'INVALID_INPUT', 'Flip must be a boolean');
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  // Same wall construction as the drawing tool: one side on the axis, the
  // other offset by the thickness along the axis normal.
  const sign = params.flip ? -1 : 1;
  const ox = (-dy / wallLength) * params.thickness * sign;
  const oy = (dx / wallLength) * params.thickness * sign;
  const wall: GeometryEntityData = {
    id: generateId(),
    type: 'polyline',
    layerId: layerResult.layerId,
    vertices: [
      { ...params.axisStart },
      { ...params.axisEnd },
      { x: params.axisEnd.x + ox, y: params.axisEnd.y + oy },
      { x: params.axisStart.x + ox, y: params.axisStart.y + oy },
    ],
    closed: true,
    wallThickness: params.thickness,
  };
  // Insert resolves like a freshly drawn wall: it yields to existing walls,
  // collinear touching walls merge, crossed walls split. Provenance
  // initializes lazily inside the resolution.
  const outcome = applySmartWallInsert(document, [wall], generateId);
  if (!outcome.ok) {
    return fail(
      document,
      outcome.error.code,
      outcome.error.message,
      outcome.error.entityId,
    );
  }
  const absorbed = !outcome.document.entities.some((e) => e.id === wall.id);
  return {
    ok: true,
    document: outcome.document,
    changedIds: outcome.changedIds,
    data: { wallId: wall.id, absorbed },
  };
}
