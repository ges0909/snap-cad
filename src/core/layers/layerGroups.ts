import type { LayerData, LayerGroupData } from '../storage/DocumentSchema';

/** Graphite allows up to 255 layer groups in a single file (13-10). */
export const MAX_LAYER_GROUPS = 255;

/** Recorded visibility of a layer in a group; layers missing from the map
 *  (created after the group was defined) are hidden. */
export function effectiveGroupVisibility(
  group: LayerGroupData,
  layerId: string,
): boolean {
  return group.visible[layerId] ?? false;
}

/** Captures the current layer visibility and work layer as a new group.
 *  `defaultName` is the localized base name ("Group"/"Gruppe"); the suffix is
 *  the smallest positive integer not already used, so renames and deletes
 *  never produce duplicate default names. Returns null at the 255-group cap.
 *  Pure: id generation is injected. */
export function createLayerGroup(
  layers: readonly LayerData[],
  activeLayerId: string,
  groups: readonly LayerGroupData[],
  defaultName: string,
  id: string,
): LayerGroupData | null {
  if (groups.length >= MAX_LAYER_GROUPS) return null;
  const names = new Set(groups.map((group) => group.name));
  let suffix = 1;
  while (names.has(`${defaultName} ${suffix}`)) suffix += 1;
  const visible: Record<string, boolean> = {};
  for (const layer of layers) visible[layer.id] = layer.visible;
  return {
    id,
    name: `${defaultName} ${suffix}`,
    visible,
    workLayerId: activeLayerId,
  };
}

/** Applies a group's recorded settings to the model: per-layer visibility
 *  from the map (missing keys hidden) and the work layer as active layer.
 *  A recorded work layer that no longer exists keeps the current active
 *  layer. Like updateLayer in App.svelte, the active layer stays visible and
 *  unlocked: when the resulting active layer is hidden or locked, the first
 *  visible unlocked layer takes over (if none exists, the active layer
 *  stays). Pure. */
export function applyLayerGroup(
  group: LayerGroupData,
  layers: readonly LayerData[],
  activeLayerId: string,
): { layers: LayerData[]; activeLayerId: string } {
  const nextLayers = layers.map((layer) => ({
    ...layer,
    visible: effectiveGroupVisibility(group, layer.id),
  }));
  let nextActiveId = layers.some((layer) => layer.id === group.workLayerId)
    ? group.workLayerId
    : activeLayerId;
  const active = nextLayers.find((layer) => layer.id === nextActiveId);
  if (active && (!active.visible || active.locked)) {
    const fallback = nextLayers.find((layer) => layer.visible && !layer.locked);
    if (fallback) nextActiveId = fallback.id;
  }
  return { layers: nextLayers, activeLayerId: nextActiveId };
}

/** Check mark semantics (Graphite 13-10): true when the model's current
 *  layer settings match the group, i.e. applying the group would change
 *  nothing. */
export function layerGroupMatches(
  group: LayerGroupData,
  layers: readonly LayerData[],
  activeLayerId: string,
): boolean {
  const applied = applyLayerGroup(group, layers, activeLayerId);
  return (
    applied.activeLayerId === activeLayerId &&
    applied.layers.every(
      (layer, index) => layer.visible === layers[index]!.visible,
    )
  );
}
