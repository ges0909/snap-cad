import type {
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  ScattoCadDocument,
  TextEntityData,
} from '../storage/DocumentSchema';
import {
  cloneEntities,
  mirrorEntity,
  rotateEntity,
  scaleEntity,
} from '../entities/geometry';
import {
  linearDuplicateEntities,
  offsetEntity,
  polarDuplicateEntities,
} from '../entities/duplicate';
import { reassignToLayer } from '../layers/LayerManager';
import { hatchesWithBoundaries } from '../entities/integrity';
import { isSmartWall } from '../entities/smartWall';
import { applySmartWallEdit, applySmartWallInsert } from './smartWallEdit';
import type {
  CommandFailure,
  CommandOutcome,
  CopyParams,
  DeleteParams,
  EntityGroupParams,
  IdGenerator,
  LinearDuplicateParams,
  MirrorParams,
  MoveParams,
  OffsetParams,
  PolarDuplicateParams,
  RotateParams,
  ScaleParams,
  SetEntityLockParams,
  SetLayerParams,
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

function getEntities(
  document: ScattoCadDocument,
  entityIds: string[],
  allowLocked = false,
):
  | { ok: true; entities: GeometryEntityData[] }
  | { ok: false; error: CommandFailure } {
  if (!Array.isArray(entityIds)) {
    return {
      ok: false,
      error: fail(document, 'INVALID_INPUT', 'Entity ids must be an array'),
    };
  }
  const entities: GeometryEntityData[] = [];
  for (const id of entityIds) {
    const entity = document.entities.find((e) => e.id === id);
    if (!entity) {
      return {
        ok: false,
        error: fail(
          document,
          'ENTITY_NOT_FOUND',
          `Entity not found: ${id}`,
          id,
        ),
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
    if (entity.locked && !allowLocked) {
      return {
        ok: false,
        error: fail(document, 'ENTITY_LOCKED', `Entity is locked: ${id}`, id),
      };
    }
    entities.push(entity);
  }
  return { ok: true, entities };
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function checkFinitePoint(p: { x: number; y: number }): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Caps keep a single duplicate operation (agent command or UI dialog) from freezing the tab. */
export const MAX_DUPLICATE_COPIES = 10000;

/**
 * Work-based cap: every copy clones ALL vertices of the selection, so the copy
 * count alone does not bound the synchronous work (a 10k-vertex polyline x a
 * 100x100 grid would build ~1e8 point objects).
 */
export const MAX_DUPLICATE_WORK_POINTS = 1000000;

/** Point objects one duplicate round clones for the whole selection. */
export function duplicateWorkPoints(
  entities: readonly GeometryEntityData[],
): number {
  let points = 0;
  for (const entity of entities) {
    switch (entity.type) {
      case 'polyline':
        points += entity.vertices.length;
        break;
      case 'line':
        points += 2;
        break;
      case 'rectangle':
        points += 4;
        break;
      default:
        // circle, arc, ellipse
        points += 1;
    }
  }
  return points;
}

export function move(
  document: ScattoCadDocument,
  params: MoveParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome {
  if (!isRecord(params.delta)) {
    return fail(document, 'INVALID_INPUT', 'Delta must be a point');
  }
  if (!checkFinitePoint(params.delta)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Delta must be finite');
  }
  const result = getEntities(document, params.entityIds);
  if (!result.ok) return result.error;

  // Smart walls re-resolve against their same-layer neighbors (agent path uses
  // the exact touch tolerance; the UI passes its camera-based tolerance).
  const outcome = applySmartWallEdit(
    document,
    {
      kind: 'translate',
      entityIds: params.entityIds,
      delta: params.delta,
    },
    generateId,
  );
  if (!outcome.ok) {
    return fail(
      document,
      outcome.error.code,
      outcome.error.message,
      outcome.error.entityId,
    );
  }
  return {
    ok: true,
    document: outcome.document,
    changedIds: outcome.changedIds,
  };
}

export function copy(
  document: ScattoCadDocument,
  params: CopyParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entities: GeometryEntityData[] }> {
  if (!isRecord(params.delta)) {
    return fail(document, 'INVALID_INPUT', 'Delta must be a point');
  }
  if (!checkFinitePoint(params.delta)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Delta must be finite');
  }
  const result = getEntities(document, params.entityIds, true);
  if (!result.ok) return result.error;

  const copies = cloneEntities(result.entities, params.delta, generateId);
  const outcome = applySmartWallInsert(document, copies, generateId);
  if (!outcome.ok) {
    return fail(
      document,
      outcome.error.code,
      outcome.error.message,
      outcome.error.entityId,
    );
  }
  return {
    ok: true,
    document: outcome.document,
    changedIds: outcome.changedIds,
    data: { entities: copies },
  };
}

export function rotate(
  document: ScattoCadDocument,
  params: RotateParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome {
  if (!isRecord(params.basePoint)) {
    return fail(document, 'INVALID_INPUT', 'Base point must be a point');
  }
  if (
    !checkFinitePoint(params.basePoint) ||
    !Number.isFinite(params.angleRadians)
  ) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Base point and angle must be finite',
    );
  }
  const result = getEntities(document, params.entityIds);
  if (!result.ok) return result.error;

  // Smart walls re-resolve against their same-layer neighbors through the
  // shared core path (agent path uses the exact touch tolerance; the UI
  // passes its camera-based tolerance).
  const outcome = applySmartWallEdit(
    document,
    {
      kind: 'transform',
      entityIds: params.entityIds,
      transform: (entity) =>
        rotateEntity(entity, params.basePoint, params.angleRadians),
    },
    generateId,
  );
  if (!outcome.ok) {
    return fail(
      document,
      outcome.error.code,
      outcome.error.message,
      outcome.error.entityId,
    );
  }
  return {
    ok: true,
    document: outcome.document,
    changedIds: outcome.changedIds,
  };
}

export function mirror(
  document: ScattoCadDocument,
  params: MirrorParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome {
  if (!isRecord(params.axisPoint1) || !isRecord(params.axisPoint2)) {
    return fail(document, 'INVALID_INPUT', 'Axis points must be points');
  }
  if (
    !checkFinitePoint(params.axisPoint1) ||
    !checkFinitePoint(params.axisPoint2)
  ) {
    return fail(document, 'NON_FINITE_NUMBER', 'Axis points must be finite');
  }
  const result = getEntities(document, params.entityIds);
  if (!result.ok) return result.error;

  const outcome = applySmartWallEdit(
    document,
    {
      kind: 'transform',
      entityIds: params.entityIds,
      transform: (entity) =>
        mirrorEntity(entity, params.axisPoint1, params.axisPoint2),
    },
    generateId,
  );
  if (!outcome.ok) {
    return fail(
      document,
      outcome.error.code,
      outcome.error.message,
      outcome.error.entityId,
    );
  }
  return {
    ok: true,
    document: outcome.document,
    changedIds: outcome.changedIds,
  };
}

export function scale(
  document: ScattoCadDocument,
  params: ScaleParams,
): CommandOutcome {
  if (!isRecord(params.anchorPoint)) {
    return fail(document, 'INVALID_INPUT', 'Anchor point must be a point');
  }
  if (
    !checkFinitePoint(params.anchorPoint) ||
    !Number.isFinite(params.factor)
  ) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Anchor and factor must be finite',
    );
  }
  if (params.factor <= 0) {
    return fail(document, 'INVALID_INPUT', 'Scale factor must be positive');
  }
  const result = getEntities(document, params.entityIds);
  if (!result.ok) return result.error;

  const idSet = new Set(params.entityIds);
  const scaled: GeometryEntityData[] = [];
  for (const e of document.entities) {
    if (idSet.has(e.id)) {
      const s = scaleEntity(e, params.anchorPoint, params.factor);
      if (!s) {
        return fail(
          document,
          'INVALID_INPUT',
          `Cannot scale entity: ${e.id}`,
          e.id,
        );
      }
      scaled.push(s);
    } else {
      scaled.push(e);
    }
  }
  return {
    ok: true,
    document: { ...document, entities: scaled },
    changedIds: params.entityIds,
  };
}

export function offset(
  document: ScattoCadDocument,
  params: OffsetParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entities: GeometryEntityData[] }> {
  if (!Number.isFinite(params.distance)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Distance must be finite');
  }
  const result = getEntities(document, params.entityIds, true);
  if (!result.ok) return result.error;

  const offsetEntities = result.entities
    .map((e) => offsetEntity(e, params.distance))
    .filter((e): e is GeometryEntityData => e !== null);
  if (offsetEntities.length !== result.entities.length) {
    return fail(
      document,
      'INVALID_INPUT',
      'Cannot offset one or more entities',
    );
  }

  // Generate new IDs for the offset copies
  const withNewIds = offsetEntities.map((e) => ({
    ...e,
    id: generateId(),
  }));
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, ...withNewIds] },
    changedIds: withNewIds.map((e) => e.id),
    data: { entities: withNewIds },
  };
}

export function remove(
  document: ScattoCadDocument,
  params: DeleteParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome {
  if (
    (params.entityIds !== undefined && !Array.isArray(params.entityIds)) ||
    (params.dimensionIds !== undefined &&
      !Array.isArray(params.dimensionIds)) ||
    (params.hatchIds !== undefined && !Array.isArray(params.hatchIds))
  ) {
    return fail(document, 'INVALID_INPUT', 'Ids must be arrays');
  }
  const entityIds = new Set(params.entityIds ?? []);
  const dimensionIds = new Set(params.dimensionIds ?? []);
  const hatchIds = new Set(params.hatchIds ?? []);

  // Check that all entities exist and are on unlocked layers
  for (const id of entityIds) {
    const entity = document.entities.find((e) => e.id === id);
    if (!entity) {
      return fail(document, 'ENTITY_NOT_FOUND', `Entity not found: ${id}`, id);
    }
    const layer = document.layers.find((l) => l.id === entity.layerId);
    if (layer?.locked) {
      return fail(
        document,
        'LAYER_LOCKED',
        `Layer is locked: ${entity.layerId}`,
        id,
      );
    }
    if (entity.locked)
      return fail(document, 'ENTITY_LOCKED', `Entity is locked: ${id}`, id);
  }
  for (const id of dimensionIds) {
    const dim = document.dimensions.find((d) => d.id === id);
    if (!dim) {
      return fail(
        document,
        'DIMENSION_NOT_FOUND',
        `Dimension not found: ${id}`,
        id,
      );
    }
    const layer = document.layers.find((l) => l.id === dim.layerId);
    if (layer?.locked) {
      return fail(document, 'LAYER_LOCKED', `Layer is locked: ${layer.id}`, id);
    }
    if (dim.locked)
      return fail(document, 'ENTITY_LOCKED', `Dimension is locked: ${id}`, id);
  }
  for (const id of hatchIds) {
    const hatch = (document.hatches ?? []).find((h) => h.id === id);
    if (!hatch) {
      return fail(document, 'HATCH_NOT_FOUND', `Hatch not found: ${id}`, id);
    }
    const layer = document.layers.find((l) => l.id === hatch.layerId);
    if (layer?.locked) {
      return fail(document, 'LAYER_LOCKED', `Layer is locked: ${layer.id}`, id);
    }
    if (hatch.locked)
      return fail(document, 'ENTITY_LOCKED', `Hatch is locked: ${id}`, id);
  }

  // Entity deletion re-resolves remaining smart walls on the affected layers.
  const outcome = applySmartWallEdit(
    document,
    { kind: 'delete', entityIds: [...entityIds] },
    generateId,
  );
  if (!outcome.ok) {
    return fail(
      document,
      outcome.error.code,
      outcome.error.message,
      outcome.error.entityId,
    );
  }
  const next = outcome.document;
  const remainingHatches = (next.hatches ?? []).filter(
    (h) => !hatchIds.has(h.id),
  );
  return {
    ok: true,
    document: {
      ...next,
      dimensions: next.dimensions.filter((d) => !dimensionIds.has(d.id)),
      // Deleting boundary entities orphans their hatches; prune them like the app does.
      ...(next.hatches
        ? { hatches: hatchesWithBoundaries(remainingHatches, next.entities) }
        : {}),
    },
    changedIds: [
      ...new Set([...outcome.changedIds, ...dimensionIds, ...hatchIds]),
    ],
  };
}

export function setEntityLock(
  document: ScattoCadDocument,
  params: SetEntityLockParams,
): CommandOutcome {
  if (
    typeof params.locked !== 'boolean' ||
    (params.entityIds !== undefined && !Array.isArray(params.entityIds)) ||
    (params.dimensionIds !== undefined &&
      !Array.isArray(params.dimensionIds)) ||
    (params.hatchIds !== undefined && !Array.isArray(params.hatchIds)) ||
    (params.textIds !== undefined && !Array.isArray(params.textIds))
  ) {
    return fail(document, 'INVALID_INPUT', 'Invalid lock parameters');
  }
  const entityIds = new Set(params.entityIds ?? []);
  const dimensionIds = new Set(params.dimensionIds ?? []);
  const hatchIds = new Set(params.hatchIds ?? []);
  const textIds = new Set(params.textIds ?? []);
  if (entityIds.size + dimensionIds.size + hatchIds.size + textIds.size === 0)
    return fail(document, 'INVALID_INPUT', 'No entities selected');
  const checkLayer = (id: string, layerId: string): CommandFailure | null => {
    const layer = document.layers.find((candidate) => candidate.id === layerId);
    if (layer?.locked)
      return fail(document, 'LAYER_LOCKED', `Layer is locked: ${layerId}`, id);
    if (layer && !layer.visible)
      return fail(document, 'LAYER_HIDDEN', `Layer is hidden: ${layerId}`, id);
    return null;
  };
  const entities: GeometryEntityData[] = [];
  for (const id of entityIds) {
    const entity = document.entities.find((candidate) => candidate.id === id);
    if (!entity)
      return fail(document, 'ENTITY_NOT_FOUND', `Entity not found: ${id}`, id);
    const layerError = checkLayer(id, entity.layerId);
    if (layerError) return layerError;
    if (isSmartWall(entity))
      return fail(
        document,
        'INVALID_INPUT',
        `Smart Walls cannot be locked individually: ${id}`,
        id,
      );
    entities.push(entity);
  }
  const dimensions: DimensionEntityData[] = [];
  for (const id of dimensionIds) {
    const dimension = document.dimensions.find(
      (candidate) => candidate.id === id,
    );
    if (!dimension)
      return fail(
        document,
        'DIMENSION_NOT_FOUND',
        `Dimension not found: ${id}`,
        id,
      );
    const layerError = checkLayer(id, dimension.layerId);
    if (layerError) return layerError;
    dimensions.push(dimension);
  }
  const hatches: HatchEntityData[] = [];
  for (const id of hatchIds) {
    const hatch = (document.hatches ?? []).find(
      (candidate) => candidate.id === id,
    );
    if (!hatch)
      return fail(document, 'HATCH_NOT_FOUND', `Hatch not found: ${id}`, id);
    const layerError = checkLayer(id, hatch.layerId);
    if (layerError) return layerError;
    hatches.push(hatch);
  }
  const texts: TextEntityData[] = [];
  for (const id of textIds) {
    const text = (document.texts ?? []).find(
      (candidate) => candidate.id === id,
    );
    if (!text)
      return fail(document, 'ENTITY_NOT_FOUND', `Text not found: ${id}`, id);
    const layerError = checkLayer(id, text.layerId);
    if (layerError) return layerError;
    texts.push(text);
  }
  const changedIds = [
    ...entities
      .filter((entity) => !!entity.locked !== params.locked)
      .map((entity) => entity.id),
    ...dimensions
      .filter((dimension) => !!dimension.locked !== params.locked)
      .map((dimension) => dimension.id),
    ...hatches
      .filter((hatch) => !!hatch.locked !== params.locked)
      .map((hatch) => hatch.id),
    ...texts
      .filter((text) => !!text.locked !== params.locked)
      .map((text) => text.id),
  ];
  if (changedIds.length === 0) return { ok: true, document, changedIds: [] };
  const changed = new Set(changedIds);
  const withLock = <T extends { id: string; locked?: boolean }>(item: T): T =>
    changed.has(item.id) ? { ...item, locked: params.locked } : item;
  return {
    ok: true,
    document: {
      ...document,
      entities: document.entities.map(withLock),
      dimensions: document.dimensions.map(withLock),
      ...(document.hatches ? { hatches: document.hatches.map(withLock) } : {}),
      ...(document.texts ? { texts: document.texts.map(withLock) } : {}),
    },
    changedIds,
  };
}

export function setLayer(
  document: ScattoCadDocument,
  params: SetLayerParams,
): CommandOutcome {
  if (
    !Array.isArray(params.entityIds) ||
    (params.dimensionIds !== undefined &&
      !Array.isArray(params.dimensionIds)) ||
    (params.hatchIds !== undefined && !Array.isArray(params.hatchIds))
  ) {
    return fail(document, 'INVALID_INPUT', 'Ids must be arrays');
  }
  const targetLayer = document.layers.find((l) => l.id === params.layerId);
  if (!targetLayer) {
    return fail(
      document,
      'LAYER_NOT_FOUND',
      `Layer not found: ${params.layerId}`,
      params.layerId,
    );
  }
  if (targetLayer.locked) {
    return fail(
      document,
      'LAYER_LOCKED',
      `Target layer is locked: ${params.layerId}`,
      params.layerId,
    );
  }
  if (!targetLayer.visible) {
    return fail(
      document,
      'LAYER_HIDDEN',
      `Target layer is hidden: ${params.layerId}`,
      params.layerId,
    );
  }

  // Check source entities
  const entityIds = new Set(params.entityIds);
  const dimensionIds = new Set(params.dimensionIds ?? []);
  const hatchIds = new Set(params.hatchIds ?? []);
  for (const id of entityIds) {
    const entity = document.entities.find((e) => e.id === id);
    if (!entity) {
      return fail(document, 'ENTITY_NOT_FOUND', `Entity not found: ${id}`, id);
    }
    const layer = document.layers.find((l) => l.id === entity.layerId);
    if (layer?.locked) {
      return fail(
        document,
        'LAYER_LOCKED',
        `Source layer is locked: ${entity.layerId}`,
        id,
      );
    }
    if (entity.locked)
      return fail(document, 'ENTITY_LOCKED', `Entity is locked: ${id}`, id);
    // A layer change would require wall re-resolution (like Eye Dropper and
    // lock already reject smart walls); without it wall provenance corrupts.
    if (isSmartWall(entity)) {
      return fail(
        document,
        'INVALID_INPUT',
        `Smart Walls cannot be reassigned to another layer: ${id}`,
        id,
      );
    }
  }
  for (const id of dimensionIds) {
    const dim = document.dimensions.find((d) => d.id === id);
    if (!dim) {
      return fail(
        document,
        'DIMENSION_NOT_FOUND',
        `Dimension not found: ${id}`,
        id,
      );
    }
    const layer = document.layers.find((l) => l.id === dim.layerId);
    if (layer?.locked) {
      return fail(
        document,
        'LAYER_LOCKED',
        `Source layer is locked: ${layer.id}`,
        id,
      );
    }
    if (dim.locked)
      return fail(document, 'ENTITY_LOCKED', `Dimension is locked: ${id}`, id);
  }
  for (const id of hatchIds) {
    const hatch = (document.hatches ?? []).find((h) => h.id === id);
    if (!hatch) {
      return fail(document, 'HATCH_NOT_FOUND', `Hatch not found: ${id}`, id);
    }
    const layer = document.layers.find((l) => l.id === hatch.layerId);
    if (layer?.locked) {
      return fail(
        document,
        'LAYER_LOCKED',
        `Source layer is locked: ${layer.id}`,
        id,
      );
    }
    if (hatch.locked)
      return fail(document, 'ENTITY_LOCKED', `Hatch is locked: ${id}`, id);
  }

  const next = reassignToLayer(
    document,
    entityIds,
    dimensionIds,
    hatchIds,
    params.layerId,
  );
  if (next === document) {
    return fail(
      document,
      'INVALID_INPUT',
      'No changes: entities already on target layer',
    );
  }
  return {
    ok: true,
    document: next,
    changedIds: [...entityIds, ...dimensionIds, ...hatchIds],
  };
}

export function linearDuplicate(
  document: ScattoCadDocument,
  params: LinearDuplicateParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entities: GeometryEntityData[] }> {
  if (
    !Number.isInteger(params.countX) ||
    !Number.isInteger(params.countY) ||
    params.countX < 1 ||
    params.countY < 1 ||
    !Number.isFinite(params.stepX) ||
    !Number.isFinite(params.stepY)
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Invalid linear duplicate parameters',
    );
  }
  const result = getEntities(document, params.entityIds, true);
  if (!result.ok) return result.error;
  // Grid-only guard for the empty-selection case (the multiplied check below
  // is 0 there and linearDuplicateEntities still loops countX*countY times).
  // Runs after getEntities so ENTITY_NOT_FOUND/LAYER_LOCKED take precedence.
  if (
    result.entities.length === 0 &&
    params.countX * params.countY > MAX_DUPLICATE_COPIES
  ) {
    return fail(
      document,
      'LIMIT_EXCEEDED',
      `Duplicate grid is limited to ${MAX_DUPLICATE_COPIES} copies`,
    );
  }
  // The cap applies to the total copy count, not just the grid size.
  // Linear duplicate skips the (0,0) cell: actual copies are (cells - 1) per entity.
  if (
    (params.countX * params.countY - 1) * result.entities.length >
    MAX_DUPLICATE_COPIES
  ) {
    return fail(
      document,
      'LIMIT_EXCEEDED',
      `Duplicate grid is limited to ${MAX_DUPLICATE_COPIES} copies`,
    );
  }
  // Work-based cap: each copy round clones every vertex of the selection.
  if (
    (params.countX * params.countY - 1) * duplicateWorkPoints(result.entities) >
    MAX_DUPLICATE_WORK_POINTS
  ) {
    return fail(
      document,
      'LIMIT_EXCEEDED',
      `Duplicate work is limited to ${MAX_DUPLICATE_WORK_POINTS} points`,
    );
  }

  const copies = linearDuplicateEntities(
    result.entities,
    params.countX,
    params.countY,
    params.stepX,
    params.stepY,
    generateId,
  );
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, ...copies] },
    changedIds: copies.map((e) => e.id),
    data: { entities: copies },
  };
}

export function polarDuplicate(
  document: ScattoCadDocument,
  params: PolarDuplicateParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ entities: GeometryEntityData[] }> {
  if (
    !isRecord(params.center) ||
    !Number.isInteger(params.count) ||
    params.count < 2 ||
    !checkFinitePoint(params.center) ||
    !Number.isFinite(params.totalAngleRadians) ||
    typeof params.rotateObjects !== 'boolean'
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Invalid polar duplicate parameters',
    );
  }
  const result = getEntities(document, params.entityIds, true);
  if (!result.ok) return result.error;
  // Count-only guard for the empty-selection case (the multiplied check below
  // is 0 there). Runs after getEntities so ENTITY_NOT_FOUND/LAYER_LOCKED take
  // precedence.
  if (result.entities.length === 0 && params.count > MAX_DUPLICATE_COPIES) {
    return fail(
      document,
      'LIMIT_EXCEEDED',
      `Polar duplicate is limited to ${MAX_DUPLICATE_COPIES} copies`,
    );
  }
  // The cap applies to the total copy count, not just the count per entity.
  // Polar duplicate creates count - 1 copies per entity (the original stays).
  if ((params.count - 1) * result.entities.length > MAX_DUPLICATE_COPIES) {
    return fail(
      document,
      'LIMIT_EXCEEDED',
      `Polar duplicate is limited to ${MAX_DUPLICATE_COPIES} copies`,
    );
  }
  // Work-based cap: each copy round clones every vertex of the selection.
  if (
    (params.count - 1) * duplicateWorkPoints(result.entities) >
    MAX_DUPLICATE_WORK_POINTS
  ) {
    return fail(
      document,
      'LIMIT_EXCEEDED',
      `Duplicate work is limited to ${MAX_DUPLICATE_WORK_POINTS} points`,
    );
  }

  const copies = polarDuplicateEntities(
    result.entities,
    params.center,
    params.count,
    params.totalAngleRadians,
    params.rotateObjects,
    generateId,
  );
  return {
    ok: true,
    document: { ...document, entities: [...document.entities, ...copies] },
    changedIds: copies.map((e) => e.id),
    data: { entities: copies },
  };
}

/** Resolves entity ids for group commands; locked entities stay groupable
 *  (Graphite Arrange Lock/Unlock keeps them selectable and groupable). */
function groupTargets(
  document: ScattoCadDocument,
  entityIds: string[],
):
  | { ok: true; entities: GeometryEntityData[] }
  | { ok: false; error: CommandFailure } {
  if (!Array.isArray(entityIds) || entityIds.length === 0) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        'Entity ids must be a non-empty array',
      ),
    };
  }
  const entities: GeometryEntityData[] = [];
  for (const id of entityIds) {
    const entity = document.entities.find((candidate) => candidate.id === id);
    if (!entity) {
      return {
        ok: false,
        error: fail(
          document,
          'ENTITY_NOT_FOUND',
          `Entity not found: ${id}`,
          id,
        ),
      };
    }
    entities.push(entity);
  }
  return { ok: true, entities };
}

/** Groups entities under one fresh groupId, like the UI Ctrl+G command.
 *  Requires at least two entities; always assigns a fresh id like the UI. */
export function groupEntities(
  document: ScattoCadDocument,
  params: EntityGroupParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome {
  const resolved = groupTargets(document, params.entityIds);
  if (!resolved.ok) return resolved.error;
  if (resolved.entities.length < 2) {
    return fail(
      document,
      'INVALID_INPUT',
      'Group requires at least two entities',
    );
  }
  const groupId = generateId();
  const ids = new Set(resolved.entities.map((entity) => entity.id));
  return {
    ok: true,
    document: {
      ...document,
      entities: document.entities.map((entity) =>
        ids.has(entity.id) ? { ...entity, groupId } : entity,
      ),
    },
    changedIds: [...ids],
  };
}

/** Clears the groupId of the given entities, like the UI Ctrl+Shift+G
 *  command. Entities without a group are untouched; when nothing changes
 *  the command is a no-op. */
export function ungroupEntities(
  document: ScattoCadDocument,
  params: EntityGroupParams,
): CommandOutcome {
  const resolved = groupTargets(document, params.entityIds);
  if (!resolved.ok) return resolved.error;
  const ids = new Set(
    resolved.entities
      .filter((entity) => entity.groupId)
      .map((entity) => entity.id),
  );
  if (ids.size === 0) return { ok: true, document, changedIds: [] };
  return {
    ok: true,
    document: {
      ...document,
      entities: document.entities.map((entity) =>
        ids.has(entity.id) ? { ...entity, groupId: undefined } : entity,
      ),
    },
    changedIds: [...ids],
  };
}
