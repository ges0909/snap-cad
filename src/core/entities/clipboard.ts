import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  Point2D,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import {
  boundsOf,
  cloneEntities,
  entityBounds,
  unionBounds,
  type Bounds,
} from './geometry';
import { dimensionBounds, resolveDimension } from './dimensions';
import { hatchLoops } from './hatch';

export interface ClipboardSelection {
  entityIds: readonly string[];
  dimensionIds: readonly string[];
  hatchIds: readonly string[];
}

/** A self-contained clipboard: referenced geometry travels with dimensions and hatches. */
export interface ClipboardData {
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
  hatches: HatchEntityData[];
  bounds: Bounds;
}

export interface ClipboardPaste {
  document: SnapCadDocument;
  entityIds: string[];
  dimensionIds: string[];
  hatchIds: string[];
}

/** Active layer when editable, otherwise the first visible, unlocked layer. */
export function clipboardFallbackLayer(
  layers: readonly LayerData[],
  activeLayerId: string,
): LayerData | null {
  return (
    layers.find(
      (layer) => layer.id === activeLayerId && layer.visible && !layer.locked,
    ) ??
    layers.find((layer) => layer.visible && !layer.locked) ??
    null
  );
}

function dimensionReferences(dimension: DimensionEntityData): string[] {
  if (dimension.type === 'dimension_radial') return [dimension.targetEntityId];
  if (dimension.type === 'dimension_angular')
    return [dimension.line1EntityId, dimension.line2EntityId];
  return [dimension.anchor1.entityId, dimension.anchor2.entityId].filter(
    (id) => id !== '',
  );
}

/**
 * Copies the explicit selection plus geometry referenced by its dimensions and
 * hatches. The dependency closure makes every later paste self-contained.
 * Missing source references reject the copy instead of producing dangling data.
 * With requireExplicitDependencies, referenced geometry must already be selected;
 * this keeps Cut from silently duplicating dependency geometry on a later paste.
 */
export function copyToClipboard(
  document: SnapCadDocument,
  selection: ClipboardSelection,
  requireExplicitDependencies = false,
): ClipboardData | null {
  const selectedEntityIds = new Set(selection.entityIds);
  const selectedDimensionIds = new Set(selection.dimensionIds);
  const selectedHatchIds = new Set(selection.hatchIds);
  if (
    selectedEntityIds.size +
      selectedDimensionIds.size +
      selectedHatchIds.size ===
    0
  )
    return null;

  const dimensions = document.dimensions.filter((dimension) =>
    selectedDimensionIds.has(dimension.id),
  );
  const hatches = (document.hatches ?? []).filter((hatch) =>
    selectedHatchIds.has(hatch.id),
  );
  if (
    dimensions.length !== selectedDimensionIds.size ||
    hatches.length !== selectedHatchIds.size
  )
    return null;

  const entityIds = new Set(selectedEntityIds);
  for (const dimension of dimensions) {
    for (const id of dimensionReferences(dimension)) {
      if (!document.entities.some((entity) => entity.id === id)) return null;
      entityIds.add(id);
    }
  }
  for (const hatch of hatches) {
    for (const id of hatch.boundaries) {
      if (!document.entities.some((entity) => entity.id === id)) return null;
      entityIds.add(id);
    }
  }

  if (requireExplicitDependencies && entityIds.size !== selectedEntityIds.size)
    return null;

  const entities = document.entities.filter((entity) =>
    entityIds.has(entity.id),
  );
  if (entities.length !== entityIds.size) return null;

  let bounds: Bounds | null = null;
  for (const entity of entities)
    bounds = unionBounds(bounds, entityBounds(entity));
  for (const dimension of dimensions)
    bounds = unionBounds(
      bounds,
      dimensionBounds(resolveDimension(dimension, document)),
    );
  for (const hatch of hatches) {
    const points = hatchLoops(document, hatch).flat();
    bounds = unionBounds(bounds, points.length > 0 ? boundsOf(points) : null);
  }
  if (!bounds) return null;

  return { entities, dimensions, hatches, bounds };
}

function referencesAreInternal(clipboard: ClipboardData): boolean {
  const entityIds = new Set(clipboard.entities.map((entity) => entity.id));
  return (
    clipboard.dimensions.every((dimension) =>
      dimensionReferences(dimension).every((id) => entityIds.has(id)),
    ) &&
    clipboard.hatches.every((hatch) =>
      hatch.boundaries.every((id) => entityIds.has(id)),
    )
  );
}

/** Pastes a self-contained clipboard with fresh ids and remapped references. */
export function pasteFromClipboard(
  document: SnapCadDocument,
  clipboard: ClipboardData,
  delta: Point2D,
  createId: () => string,
  resolveLayerId: (layerId: string) => string = (layerId) => layerId,
): ClipboardPaste | null {
  if (
    clipboard.entities.length +
      clipboard.dimensions.length +
      clipboard.hatches.length ===
      0 ||
    !referencesAreInternal(clipboard)
  )
    return null;

  const entities = cloneEntities(
    clipboard.entities,
    delta,
    createId,
    resolveLayerId,
  );
  const entityIdMap = new Map(
    clipboard.entities.map((entity, index) => [entity.id, entities[index]!.id]),
  );
  const groupIdMap = new Map<string, string>();
  clipboard.entities.forEach((entity, index) => {
    const groupId = entities[index]!.groupId;
    if (entity.groupId && groupId) groupIdMap.set(entity.groupId, groupId);
  });

  function withFreshBase<
    T extends { id: string; layerId: string; groupId?: string },
  >(object: T): T {
    let groupId = object.groupId;
    if (groupId) {
      const mapped = groupIdMap.get(groupId) ?? createId();
      groupIdMap.set(groupId, mapped);
      groupId = mapped;
    }
    return {
      ...object,
      id: createId(),
      layerId: resolveLayerId(object.layerId),
      ...(groupId ? { groupId } : {}),
    };
  }

  const movePoint = (point: Point2D): Point2D => ({
    x: point.x + delta.x,
    y: point.y + delta.y,
  });
  const moveAnchor = (anchor: DimensionAnchorRef): DimensionAnchorRef => ({
    ...anchor,
    entityId: anchor.entityId ? entityIdMap.get(anchor.entityId)! : '',
    fallbackPoint: movePoint(anchor.fallbackPoint),
  });

  const dimensions = clipboard.dimensions.map((dimension) => {
    if (dimension.type === 'dimension_radial')
      return {
        ...withFreshBase(dimension),
        targetEntityId: entityIdMap.get(dimension.targetEntityId)!,
      };
    if (dimension.type === 'dimension_angular')
      return {
        ...withFreshBase(dimension),
        line1EntityId: entityIdMap.get(dimension.line1EntityId)!,
        line2EntityId: entityIdMap.get(dimension.line2EntityId)!,
      };
    return {
      ...withFreshBase(dimension),
      anchor1: moveAnchor(dimension.anchor1),
      anchor2: moveAnchor(dimension.anchor2),
    };
  });
  const hatches = clipboard.hatches.map((hatch) => ({
    ...withFreshBase(hatch),
    boundaries: hatch.boundaries.map((id) => entityIdMap.get(id)!),
  }));

  return {
    document: {
      ...document,
      entities: [...document.entities, ...entities],
      dimensions: [...document.dimensions, ...dimensions],
      ...(document.hatches || clipboard.hatches.length > 0
        ? { hatches: [...(document.hatches ?? []), ...hatches] }
        : {}),
    },
    entityIds: entities.map((entity) => entity.id),
    dimensionIds: dimensions.map((dimension) => dimension.id),
    hatchIds: hatches.map((hatch) => hatch.id),
  };
}
