import type { GeometryEntityData } from '../storage/DocumentSchema';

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
