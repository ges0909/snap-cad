import type {
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
} from '../storage/DocumentSchema';

/** Hatches whose boundary entities all still exist. */
export function hatchesWithBoundaries(
  hatches: readonly HatchEntityData[],
  entities: readonly GeometryEntityData[],
): HatchEntityData[] {
  const entityIds = new Set(entities.map((entity) => entity.id));
  return hatches.filter((hatch) =>
    hatch.boundaries.every((id) => entityIds.has(id)),
  );
}

/**
 * Dimensions whose referenced entities still exist. Linear and aligned
 * dimensions always stay: their anchors fall back to stored points.
 */
export function dimensionsWithTargets(
  dimensions: readonly DimensionEntityData[],
  entities: readonly GeometryEntityData[],
): DimensionEntityData[] {
  const entityIds = new Set(entities.map((entity) => entity.id));
  return dimensions.filter((dimension) => {
    if (dimension.type === 'dimension_radial')
      return entityIds.has(dimension.targetEntityId);
    if (dimension.type === 'dimension_angular')
      return (
        entityIds.has(dimension.line1EntityId) &&
        entityIds.has(dimension.line2EntityId)
      );
    return true;
  });
}
