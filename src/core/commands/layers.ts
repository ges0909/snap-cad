import type { LayerData, ScattoCadDocument } from '../storage/DocumentSchema';
import { LINE_STYLES } from '../storage/DocumentSchema';
import {
  GEOMETRY_LAYER_ID,
  removeLayer as removeLayerCore,
  reorderLayer as reorderLayerCore,
} from '../layers/LayerManager';
import {
  dimensionsWithTargets,
  hatchesWithBoundaries,
} from '../entities/integrity';
import { isSmartWall } from '../entities/smartWall';
import type {
  CommandFailure,
  CommandOutcome,
  DeleteLayerParams,
  ReorderLayerParams,
  SetActiveLayerParams,
  UpdateLayerParams,
} from './types';

function fail(
  document: ScattoCadDocument,
  code: CommandFailure['error']['code'],
  message: string,
  entityId?: string,
): CommandFailure {
  return { ok: false, error: { code, message, entityId }, document };
}

export function updateLayer(
  document: ScattoCadDocument,
  params: UpdateLayerParams,
): CommandOutcome {
  const layer = document.layers.find((l) => l.id === params.layerId);
  if (!layer) {
    return fail(
      document,
      'LAYER_NOT_FOUND',
      `Layer not found: ${params.layerId}`,
      params.layerId,
    );
  }
  const changes: Partial<LayerData> = {};
  if (params.name !== undefined) {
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
    changes.name = params.name.trim();
  }
  if (params.color !== undefined) {
    if (typeof params.color !== 'string') {
      return fail(document, 'INVALID_INPUT', 'Layer color must be a string');
    }
    changes.color = params.color;
  }
  if (params.lineWidth !== undefined) {
    if (!Number.isFinite(params.lineWidth) || params.lineWidth <= 0) {
      return fail(
        document,
        'INVALID_INPUT',
        'Layer line width must be a positive finite number',
      );
    }
    changes.lineWidth = params.lineWidth;
  }
  if (params.lineStyle !== undefined) {
    if (!LINE_STYLES.includes(params.lineStyle)) {
      return fail(
        document,
        'INVALID_INPUT',
        `Invalid line style: ${params.lineStyle}`,
      );
    }
    changes.lineStyle = params.lineStyle;
  }
  if (params.visible !== undefined) {
    if (typeof params.visible !== 'boolean') {
      return fail(document, 'INVALID_INPUT', 'Visible must be a boolean');
    }
    changes.visible = params.visible;
  }
  if (params.locked !== undefined) {
    if (typeof params.locked !== 'boolean') {
      return fail(document, 'INVALID_INPUT', 'Locked must be a boolean');
    }
    changes.locked = params.locked;
  }
  const changed = (Object.keys(changes) as (keyof LayerData)[]).some(
    (key) => layer[key] !== changes[key],
  );
  if (!changed) {
    return { ok: true, document, changedIds: [] };
  }
  const layers = document.layers.map((l) =>
    l.id === layer.id ? { ...l, ...changes } : l,
  );
  // Active-layer invariant like the UI: a locked or hidden active layer moves
  // to the first visible unlocked layer; if none exists it stays (invalid).
  let activeLayerId = document.activeLayerId;
  const active = layers.find((l) => l.id === activeLayerId);
  if (active && (active.locked || !active.visible)) {
    activeLayerId =
      layers.find((l) => !l.locked && l.visible)?.id ?? activeLayerId;
  }
  return {
    ok: true,
    document: { ...document, layers, activeLayerId },
    changedIds: [layer.id],
  };
}

export function deleteLayer(
  document: ScattoCadDocument,
  params: DeleteLayerParams,
): CommandOutcome {
  const layer = document.layers.find((l) => l.id === params.layerId);
  if (!layer) {
    return fail(
      document,
      'LAYER_NOT_FOUND',
      `Layer not found: ${params.layerId}`,
      params.layerId,
    );
  }
  if (layer.id === GEOMETRY_LAYER_ID) {
    return fail(
      document,
      'INVALID_INPUT',
      'The geometry layer cannot be deleted',
      layer.id,
    );
  }
  if (document.layers.length <= 1) {
    return fail(document, 'INVALID_INPUT', 'The last layer cannot be deleted');
  }
  // Like the UI: a layer holding locked content cannot be deleted.
  const lockedContent =
    document.entities.some((e) => e.layerId === layer.id && e.locked) ||
    document.dimensions.some((d) => d.layerId === layer.id && d.locked) ||
    (document.hatches ?? []).some((h) => h.layerId === layer.id && h.locked) ||
    (document.texts ?? []).some((t) => t.layerId === layer.id && t.locked);
  if (lockedContent) {
    return fail(
      document,
      'ENTITY_LOCKED',
      'Layer holds locked objects and cannot be deleted',
      layer.id,
    );
  }
  if (
    document.entities.some(
      (entity) => entity.layerId === layer.id && isSmartWall(entity),
    )
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Layer holds smart walls and cannot be deleted',
      layer.id,
    );
  }
  const next = removeLayerCore(document, layer.id);
  if (!next) {
    return fail(document, 'INVALID_INPUT', 'Layer cannot be deleted', layer.id);
  }
  // Reassignment can orphan hatches/dimensions; prune like the UI does.
  const entitiesBefore = document.entities;
  const dimensions = dimensionsWithTargets(
    next.dimensions,
    next.entities,
    entitiesBefore,
  );
  const affectedIds = [
    ...document.entities.filter((e) => e.layerId === layer.id).map((e) => e.id),
    ...document.dimensions
      .filter((d) => d.layerId === layer.id)
      .map((d) => d.id),
    ...(document.hatches ?? [])
      .filter((h) => h.layerId === layer.id)
      .map((h) => h.id),
    ...(document.texts ?? [])
      .filter((t) => t.layerId === layer.id)
      .map((t) => t.id),
  ];
  return {
    ok: true,
    document: {
      ...next,
      dimensions,
      ...(document.hatches
        ? { hatches: hatchesWithBoundaries(next.hatches ?? [], next.entities) }
        : {}),
    },
    changedIds: [layer.id, ...affectedIds],
  };
}

export function setActiveLayer(
  document: ScattoCadDocument,
  params: SetActiveLayerParams,
): CommandOutcome {
  const layer = document.layers.find((l) => l.id === params.layerId);
  if (!layer) {
    return fail(
      document,
      'LAYER_NOT_FOUND',
      `Layer not found: ${params.layerId}`,
      params.layerId,
    );
  }
  if (layer.locked) {
    return fail(
      document,
      'LAYER_LOCKED',
      `Layer is locked: ${params.layerId}`,
      params.layerId,
    );
  }
  if (!layer.visible) {
    return fail(
      document,
      'LAYER_HIDDEN',
      `Layer is hidden: ${params.layerId}`,
      params.layerId,
    );
  }
  if (document.activeLayerId === layer.id) {
    return { ok: true, document, changedIds: [] };
  }
  return {
    ok: true,
    document: { ...document, activeLayerId: layer.id },
    changedIds: [layer.id],
  };
}

export function reorderLayer(
  document: ScattoCadDocument,
  params: ReorderLayerParams,
): CommandOutcome {
  if (!Number.isInteger(params.offset) || params.offset === 0) {
    return fail(document, 'INVALID_INPUT', 'Offset must be a non-zero integer');
  }
  if (!document.layers.some((l) => l.id === params.layerId)) {
    return fail(
      document,
      'LAYER_NOT_FOUND',
      `Layer not found: ${params.layerId}`,
      params.layerId,
    );
  }
  const next = reorderLayerCore(document, params.layerId, params.offset);
  if (!next) {
    return fail(
      document,
      'INVALID_INPUT',
      'Layer reorder is out of range',
      params.layerId,
    );
  }
  return {
    ok: true,
    document: next,
    changedIds: [params.layerId],
  };
}
