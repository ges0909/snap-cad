import type {
  DimensionEntityData,
  GeometryEntityData,
} from '../storage/DocumentSchema';

export function computeSelectedGroup(
  entities: GeometryEntityData[],
  selectedIds: string[],
): boolean {
  if (selectedIds.length === 0) return false;
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  const [first, ...rest] = selectedIds.map((id) => byId.get(id)?.groupId);
  // Every selected entity must belong to the same, defined group.
  return first !== undefined && rest.every((groupId) => groupId === first);
}

/** Layer shared by the whole selection, or undefined for empty/mixed selections. */
export function selectedLayerId(
  entities: readonly GeometryEntityData[],
  dimensions: readonly DimensionEntityData[],
  selectedEntityIds: readonly string[],
  selectedDimensionIds: readonly string[],
): string | undefined {
  if (selectedEntityIds.length + selectedDimensionIds.length === 0)
    return undefined;
  const entityIds = new Set(selectedEntityIds);
  const dimensionIds = new Set(selectedDimensionIds);
  const layerIds = new Set<string>();
  for (const entity of entities) {
    if (entityIds.has(entity.id)) layerIds.add(entity.layerId);
  }
  for (const dimension of dimensions) {
    if (dimensionIds.has(dimension.id)) layerIds.add(dimension.layerId);
  }
  if (layerIds.size !== 1) return undefined;
  return [...layerIds][0];
}
