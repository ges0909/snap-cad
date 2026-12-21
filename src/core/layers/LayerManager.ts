import type { SnapFilter } from '../assistant/SnapTypes';
import type {
  DrawingSettings,
  LayerData,
  LayerStyleData,
  SnapCadDocument,
} from '../storage/DocumentSchema';

export const DEFAULT_LAYER_STYLE: LayerStyleData = {
  color: '#e2e8f0',
  lineWidth: 1,
  lineStyle: 'solid',
};

export const DEFAULT_SNAP_FILTER: SnapFilter = {
  intersection: true,
  endpoint: true,
  vertex: true,
  midpoint: true,
  center: true,
  quadrant: true,
  perpendicular: true,
  tangent: true,
  align: true,
  on: true,
  percent: true,
  origin: true,
  grid: true,
};

export function normalizeDrawingSettings(
  settings: Partial<DrawingSettings> = {},
): DrawingSettings {
  return {
    gridSpacing: settings.gridSpacing ?? 10,
    percentPoint: settings.percentPoint ?? 50,
    snapFilter: { ...DEFAULT_SNAP_FILTER, ...settings.snapFilter },
    baseAngles: settings.baseAngles ?? '0;90',
    additionalAngles: settings.additionalAngles ?? '45;-45',
    defaultLayerStyle: {
      ...DEFAULT_LAYER_STYLE,
      ...settings.defaultLayerStyle,
    },
  };
}

export function createDefaultLayer(id = 'layer-0'): LayerData {
  return {
    id,
    name: 'Layer 0',
    ...DEFAULT_LAYER_STYLE,
    visible: true,
    locked: false,
  };
}

export class LayerManager {
  private readonly layers = new Map<string, LayerData>();
  private activeId: string;

  constructor(
    layers: readonly LayerData[] = [createDefaultLayer()],
    activeLayerId?: string,
  ) {
    for (const layer of layers) this.layers.set(layer.id, { ...layer });
    if (this.layers.size === 0)
      this.layers.set('layer-0', createDefaultLayer());
    this.activeId =
      activeLayerId && this.layers.has(activeLayerId)
        ? activeLayerId
        : this.layers.keys().next().value!;
  }

  get activeLayerId(): string {
    return this.activeId;
  }
  get activeLayer(): LayerData {
    return this.get(this.activeId)!;
  }
  getAll(): LayerData[] {
    return [...this.layers.values()].map((layer) => ({ ...layer }));
  }
  get(id: string): LayerData | undefined {
    const layer = this.layers.get(id);
    return layer ? { ...layer } : undefined;
  }

  add(layer: LayerData): void {
    if (!layer.id || this.layers.has(layer.id))
      throw new Error(`Layer id already exists: ${layer.id}`);
    this.layers.set(layer.id, { ...layer });
  }

  update(id: string, changes: Partial<Omit<LayerData, 'id'>>): void {
    const current = this.layers.get(id);
    if (!current) throw new Error(`Unknown layer: ${id}`);
    this.layers.set(id, { ...current, ...changes, id });
  }

  setActive(id: string): void {
    if (!this.layers.has(id)) throw new Error(`Unknown layer: ${id}`);
    this.activeId = id;
  }

  remove(id: string): void {
    if (!this.layers.has(id)) return;
    if (this.layers.size === 1) throw new Error('Cannot remove the last layer');
    this.layers.delete(id);
    if (this.activeId === id) this.activeId = this.layers.keys().next().value!;
  }
}

export const GEOMETRY_LAYER_ID = 'layer-0';
export const DIMENSIONS_LAYER_ID = 'layer-dimensions';

export function createDefaultLayers(names: {
  geometry: string;
  dimensions: string;
}): LayerData[] {
  return [
    {
      id: GEOMETRY_LAYER_ID,
      name: names.geometry,
      color: '#e2e8f0',
      lineWidth: 1.2,
      lineStyle: 'solid',
      visible: true,
      locked: false,
    },
    {
      id: DIMENSIONS_LAYER_ID,
      name: names.dimensions,
      color: '#7fa8c9',
      lineWidth: 0.8,
      lineStyle: 'solid',
      visible: true,
      locked: false,
    },
  ];
}

export function createEmptyDocument(
  names: {
    geometry: string;
    dimensions: string;
  },
  drawingSettings: Partial<DrawingSettings> = {},
): SnapCadDocument {
  return {
    format: 'snapcad',
    version: 1,
    units: 'mm',
    precision: 2,
    drawingSettings: normalizeDrawingSettings(drawingSettings),
    activeLayerId: GEOMETRY_LAYER_ID,
    layers: createDefaultLayers(names),
    entities: [],
    dimensions: [],
    hatches: [],
  };
}

/** Routes new dimensions to the dedicated dimensions layer when present. */
export function dimensionLayerId(
  layers: readonly LayerData[],
  activeLayerId: string,
): string {
  return layers.some((layer) => layer.id === DIMENSIONS_LAYER_ID)
    ? DIMENSIONS_LAYER_ID
    : activeLayerId;
}

/** Removes a layer and reassigns its entities/dimensions to the geometry layer (or first remaining). */
export function removeLayer(
  document: SnapCadDocument,
  id: string,
): SnapCadDocument | null {
  if (
    id === GEOMETRY_LAYER_ID ||
    document.layers.length <= 1 ||
    !document.layers.some((layer) => layer.id === id)
  )
    return null;
  const fallback =
    document.layers.find((layer) => layer.id === GEOMETRY_LAYER_ID) ??
    document.layers.find((layer) => layer.id !== id)!;
  return {
    ...document,
    layers: document.layers.filter((layer) => layer.id !== id),
    activeLayerId:
      document.activeLayerId === id ? fallback.id : document.activeLayerId,
    entities: document.entities.map((entity) =>
      entity.layerId === id ? { ...entity, layerId: fallback.id } : entity,
    ),
    dimensions: document.dimensions.map((dimension) =>
      dimension.layerId === id
        ? { ...dimension, layerId: fallback.id }
        : dimension,
    ),
    ...(document.hatches
      ? {
          hatches: document.hatches.map((hatch) =>
            hatch.layerId === id ? { ...hatch, layerId: fallback.id } : hatch,
          ),
        }
      : {}),
  };
}

export function reassignToLayer(
  document: SnapCadDocument,
  entityIds: ReadonlySet<string>,
  dimensionIds: ReadonlySet<string>,
  layerId: string,
): SnapCadDocument {
  if (!document.layers.some((layer) => layer.id === layerId)) return document;
  return {
    ...document,
    entities: document.entities.map((entity) =>
      entityIds.has(entity.id) ? { ...entity, layerId } : entity,
    ),
    dimensions: document.dimensions.map((dimension) =>
      dimensionIds.has(dimension.id) ? { ...dimension, layerId } : dimension,
    ),
  };
}

/** Moves a layer by one position; returns null at boundaries or for unknown ids. */
export function reorderLayer(
  document: SnapCadDocument,
  id: string,
  offset: -1 | 1,
): SnapCadDocument | null {
  const index = document.layers.findIndex((layer) => layer.id === id);
  const target = index + offset;
  if (index < 0 || target < 0 || target >= document.layers.length) return null;
  const layers = [...document.layers];
  const [layer] = layers.splice(index, 1);
  layers.splice(target, 0, layer);
  return { ...document, layers };
}
