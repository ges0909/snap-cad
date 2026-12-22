import type {
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  Point2D,
} from '../storage/DocumentSchema';
import { entityPoints } from './geometry';

export interface SelectedPoint {
  entityId: string;
  index: number;
}

/**
 * Control points inside the world rectangle a-b on visible, unlocked layers,
 * appended to `existing` without duplicates.
 */
export function pointsInArea(
  entities: readonly GeometryEntityData[],
  layers: readonly LayerData[],
  a: Point2D,
  b: Point2D,
  existing: readonly SelectedPoint[] = [],
  predicate: ((entity: GeometryEntityData) => boolean) | null = null,
): SelectedPoint[] {
  const minX = Math.min(a.x, b.x),
    maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y),
    maxY = Math.max(a.y, b.y);
  const found = [...existing];
  for (const entity of entities) {
    const layer = layers.find((candidate) => candidate.id === entity.layerId);
    if (!layer?.visible || layer.locked || (predicate && !predicate(entity)))
      continue;
    for (const { index, point } of entityPoints(entity)) {
      if (
        point.x >= minX &&
        point.x <= maxX &&
        point.y >= minY &&
        point.y <= maxY &&
        !found.some(
          (selected) =>
            selected.entityId === entity.id && selected.index === index,
        )
      ) {
        found.push({ entityId: entity.id, index });
      }
    }
  }
  return found;
}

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
