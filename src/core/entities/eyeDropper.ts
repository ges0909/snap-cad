import type { GeometryEntityData, LayerData } from '../storage/DocumentSchema';
import { isSmartWall } from './smartWall';

function selectable(
  entity: GeometryEntityData,
  layers: readonly LayerData[],
): LayerData | null {
  const layer = layers.find((candidate) => candidate.id === entity.layerId);
  return layer?.visible &&
    !layer.locked &&
    (entity.lineStyle ?? layer.lineStyle) !== 'hidden'
    ? layer
    : null;
}

/**
 * Copies resolved color, line weight, line style and layer from one plain
 * geometry entity to other selectable plain geometry entities. Invalid participants
 * and individually locked targets reject the whole copy; locked sources are readable.
 * Geometry, groups and provenance
 * stay untouched. Effective identical targets keep their style inheritance.
 * Smart Walls are excluded because changing their layer would require wall
 * re-resolution.
 */
export function copyEntityProperties(
  entities: readonly GeometryEntityData[],
  layers: readonly LayerData[],
  sourceId: string,
  targetIds: readonly string[],
): GeometryEntityData[] | null {
  const source = entities.find((entity) => entity.id === sourceId);
  const sourceLayer = source ? selectable(source, layers) : null;
  if (!source || !sourceLayer || isSmartWall(source)) return null;
  const ids = new Set(targetIds);
  ids.delete(sourceId);
  if (ids.size === 0) return null;
  const targets = entities.filter((entity) => ids.has(entity.id));
  if (
    targets.length !== ids.size ||
    targets.some(
      (entity) =>
        !selectable(entity, layers) || entity.locked || isSmartWall(entity),
    )
  )
    return null;
  const color = source.color ?? sourceLayer.color;
  const lineWidth = source.lineWidth ?? sourceLayer.lineWidth;
  const lineStyle = source.lineStyle ?? sourceLayer.lineStyle;
  return entities.map((entity) => {
    if (!ids.has(entity.id)) return entity;
    const targetLayer = layers.find(
      (candidate) => candidate.id === entity.layerId,
    )!;
    if (
      entity.layerId === source.layerId &&
      (entity.color ?? targetLayer.color) === color &&
      (entity.lineWidth ?? targetLayer.lineWidth) === lineWidth &&
      (entity.lineStyle ?? targetLayer.lineStyle) === lineStyle
    )
      return entity;
    return {
      ...entity,
      layerId: source.layerId,
      color,
      lineWidth,
      lineStyle,
    };
  });
}
