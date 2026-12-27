import type {
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  LockableEntityBaseData,
} from '../storage/DocumentSchema';
import { isSmartWall } from './smartWall';

/** Which document array an Eye Dropper participant lives in. The kind travels
 *  with the id so equal ids in different arrays never confuse source/target. */
export type EyeDropperKind = 'entity' | 'dimension' | 'hatch';

export interface EyeDropperRef {
  kind: EyeDropperKind;
  id: string;
}

export interface EyeDropperResult {
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
  hatches: HatchEntityData[];
}

type Participant = LockableEntityBaseData;

interface EyeDropperArrays {
  entities: readonly GeometryEntityData[];
  dimensions: readonly DimensionEntityData[];
  hatches: readonly HatchEntityData[];
}

function selectableLayer(
  item: Participant,
  layers: readonly LayerData[],
): LayerData | null {
  const layer = layers.find((candidate) => candidate.id === item.layerId);
  return layer?.visible &&
    !layer.locked &&
    (item.lineStyle ?? layer.lineStyle) !== 'hidden'
    ? layer
    : null;
}

function resolveRef(
  ref: EyeDropperRef,
  arrays: EyeDropperArrays,
): Participant | null {
  const items =
    ref.kind === 'entity'
      ? arrays.entities
      : ref.kind === 'dimension'
        ? arrays.dimensions
        : arrays.hatches;
  return items.find((item) => item.id === ref.id) ?? null;
}

/**
 * Copies resolved color, line weight, line style and layer from one source
 * (plain geometry, dimension or hatch) to targets of any of those kinds.
 * Invalid participants, individually locked targets and smart walls reject
 * the whole copy atomically; a locked source stays readable. Geometry, ids,
 * groups, anchors, text overrides/tolerances, hatch pattern data and
 * arrowheads stay untouched. Targets with identical effective values keep
 * their style inheritance and their array reference, so callers can detect
 * no-ops; smart walls are excluded because a layer change would require wall
 * re-resolution.
 */
export function copyEntityProperties(
  document: EyeDropperArrays & { layers: readonly LayerData[] },
  source: EyeDropperRef,
  targets: readonly EyeDropperRef[],
): EyeDropperResult | null {
  const { entities, dimensions, hatches, layers } = document;
  const arrays: EyeDropperArrays = { entities, dimensions, hatches };
  const sourceItem = resolveRef(source, arrays);
  const sourceLayer = sourceItem ? selectableLayer(sourceItem, layers) : null;
  if (!sourceItem || !sourceLayer) return null;
  if (source.kind === 'entity' && isSmartWall(sourceItem as GeometryEntityData))
    return null;
  const sourceKey = `${source.kind}:${source.id}`;
  const seen = new Set<string>();
  const targetRefs: EyeDropperRef[] = [];
  for (const target of targets) {
    const key = `${target.kind}:${target.id}`;
    if (key === sourceKey || seen.has(key)) continue;
    seen.add(key);
    targetRefs.push(target);
  }
  if (targetRefs.length === 0) return null;
  for (const ref of targetRefs) {
    const item = resolveRef(ref, arrays);
    if (
      !item ||
      !selectableLayer(item, layers) ||
      item.locked ||
      (ref.kind === 'entity' && isSmartWall(item as GeometryEntityData))
    )
      return null;
  }
  const color = sourceItem.color ?? sourceLayer.color;
  const lineWidth = sourceItem.lineWidth ?? sourceLayer.lineWidth;
  const lineStyle = sourceItem.lineStyle ?? sourceLayer.lineStyle;
  const applyKind = <T extends Participant>(
    items: readonly T[],
    kind: EyeDropperKind,
  ): T[] => {
    const ids = new Set(
      targetRefs.filter((ref) => ref.kind === kind).map((ref) => ref.id),
    );
    if (ids.size === 0) return items as T[];
    let changed = false;
    const next = items.map((item) => {
      if (!ids.has(item.id)) return item;
      const targetLayer = layers.find(
        (candidate) => candidate.id === item.layerId,
      )!;
      if (
        item.layerId === sourceItem.layerId &&
        (item.color ?? targetLayer.color) === color &&
        (item.lineWidth ?? targetLayer.lineWidth) === lineWidth &&
        (item.lineStyle ?? targetLayer.lineStyle) === lineStyle
      )
        return item;
      changed = true;
      return {
        ...item,
        layerId: sourceItem.layerId,
        color,
        lineWidth,
        lineStyle,
      };
    });
    // Unchanged kinds keep their array reference so callers detect no-ops.
    return changed ? next : (items as T[]);
  };
  return {
    entities: applyKind(entities, 'entity'),
    dimensions: applyKind(dimensions, 'dimension'),
    hatches: applyKind(hatches, 'hatch'),
  };
}
