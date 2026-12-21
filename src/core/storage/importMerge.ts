import type {
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  SnapCadDocument,
} from './DocumentSchema';

export interface ImportMergeResult {
  layers: LayerData[];
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
}

/**
 * Remaps the IDs of an imported document into a target document.
 * Every imported layer/entity/dimension gets a fresh ID; layer references
 * are remapped via the layer ID map, dimension entity references via the
 * entity ID map. References that cannot be resolved keep their original ID;
 * unmapped layers fall back to the target's active layer.
 * Pure: no DOM APIs, ID generation is injected.
 */
export function mergeImportedDocument(
  target: SnapCadDocument,
  imported: SnapCadDocument,
  createId: () => string,
): ImportMergeResult {
  const layerMap = new Map<string, string>();
  const entityMap = new Map<string, string>();

  const layers = imported.layers.map((layer) => {
    const newId = createId();
    layerMap.set(layer.id, newId);
    return { ...layer, id: newId };
  });

  const entities = imported.entities.map((entity) => {
    const newId = createId();
    entityMap.set(entity.id, newId);
    return {
      ...entity,
      id: newId,
      layerId: layerMap.get(entity.layerId) ?? target.activeLayerId,
    };
  });

  const dimensions = imported.dimensions.map((dimension) => {
    const layerId = layerMap.get(dimension.layerId) ?? target.activeLayerId;
    if (
      dimension.type === 'dimension_linear' ||
      dimension.type === 'dimension_aligned'
    ) {
      return {
        ...dimension,
        id: createId(),
        layerId,
        anchor1: {
          ...dimension.anchor1,
          entityId:
            entityMap.get(dimension.anchor1.entityId) ??
            dimension.anchor1.entityId,
        },
        anchor2: {
          ...dimension.anchor2,
          entityId:
            entityMap.get(dimension.anchor2.entityId) ??
            dimension.anchor2.entityId,
        },
      };
    }
    if (dimension.type === 'dimension_radial') {
      return {
        ...dimension,
        id: createId(),
        layerId,
        targetEntityId:
          entityMap.get(dimension.targetEntityId) ?? dimension.targetEntityId,
      };
    }
    return {
      ...dimension,
      id: createId(),
      layerId,
      line1EntityId:
        entityMap.get(dimension.line1EntityId) ?? dimension.line1EntityId,
      line2EntityId:
        entityMap.get(dimension.line2EntityId) ?? dimension.line2EntityId,
    };
  });

  return { layers, entities, dimensions };
}
