import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
} from '../storage/DocumentSchema';
import { resolveAnchor } from './dimensions';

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
 * dimensions always stay: their anchors fall back to stored points. Anchors
 * on entities that existed in `entitiesBefore` but are gone now are frozen at
 * the position they had, so the dimension stays where its geometry was.
 */
export function dimensionsWithTargets(
  dimensions: readonly DimensionEntityData[],
  entities: readonly GeometryEntityData[],
  entitiesBefore: readonly GeometryEntityData[] = entities,
): DimensionEntityData[] {
  const entityIds = new Set(entities.map((entity) => entity.id));
  const freeze = (anchor: DimensionAnchorRef): DimensionAnchorRef =>
    anchor.entityId === '' || entityIds.has(anchor.entityId)
      ? anchor
      : {
          ...anchor,
          entityId: '',
          fallbackPoint: { ...resolveAnchor(anchor, entitiesBefore) },
        };
  return dimensions.flatMap((dimension): DimensionEntityData[] => {
    if (dimension.type === 'dimension_radial')
      return entityIds.has(dimension.targetEntityId) ? [dimension] : [];
    if (dimension.type === 'dimension_angular')
      return entityIds.has(dimension.line1EntityId) &&
        entityIds.has(dimension.line2EntityId)
        ? [dimension]
        : [];
    const anchor1 = freeze(dimension.anchor1),
      anchor2 = freeze(dimension.anchor2);
    return anchor1 === dimension.anchor1 && anchor2 === dimension.anchor2
      ? [dimension]
      : [{ ...dimension, anchor1, anchor2 }];
  });
}
