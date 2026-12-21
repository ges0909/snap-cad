import type { GeometryEntityData } from '../storage/DocumentSchema';

export function computeSelectedGroup(
  entities: GeometryEntityData[],
  selectedIds: string[],
): boolean {
  if (selectedIds.length === 0) return false;
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  return selectedIds.every((id) => byId.get(id)?.groupId !== undefined);
}
