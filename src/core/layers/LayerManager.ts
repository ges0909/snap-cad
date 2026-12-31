import { SNAP_RADIUS_PX, type SnapFilter } from '../assistant/SnapTypes';
import { CONSTRUCTION_LAYER_ID } from '../assistant/PermanentConstruction';
import type {
  DrawingSettings,
  LayerData,
  LayerStyleData,
  SnapCadDocument,
} from '../storage/DocumentSchema';

const DEFAULT_LAYER_STYLE: LayerStyleData = {
  color: '#e2e8f0',
  lineWidth: 1,
  lineStyle: 'solid',
};

const DEFAULT_SNAP_FILTER: SnapFilter = {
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
    ...(settings.gridColor !== undefined
      ? { gridColor: settings.gridColor }
      : {}),
    gridSubdivisions: settings.gridSubdivisions ?? 1,
    nudgeDistance: settings.nudgeDistance ?? 1,
    hitRadiusPx: settings.hitRadiusPx ?? SNAP_RADIUS_PX,
    dimensionLeadingZeros: settings.dimensionLeadingZeros ?? true,
    dimensionTrailingZeros: settings.dimensionTrailingZeros ?? true,
    ...(settings.dimensionFractionDenominator !== undefined
      ? {
          dimensionFractionDenominator: settings.dimensionFractionDenominator,
        }
      : {}),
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

export const GEOMETRY_LAYER_ID = 'layer-0';
export const DIMENSIONS_LAYER_ID = 'layer-dimensions';

function createDefaultLayers(names: {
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

/** Removes a layer and reassigns its content to the geometry layer (or first remaining). */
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
    // Construction lines are helpers: they go with their layer instead of
    // becoming geometry; callers prune hatches and dimensions that used them.
    entities:
      id === CONSTRUCTION_LAYER_ID
        ? document.entities.filter((entity) => entity.layerId !== id)
        : document.entities.map((entity) =>
            entity.layerId === id
              ? { ...entity, layerId: fallback.id }
              : entity,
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
    ...(document.texts
      ? {
          texts: document.texts.map((text) =>
            text.layerId === id ? { ...text, layerId: fallback.id } : text,
          ),
        }
      : {}),
  };
}

export function reassignToLayer(
  document: SnapCadDocument,
  entityIds: ReadonlySet<string>,
  dimensionIds: ReadonlySet<string>,
  hatchIds: ReadonlySet<string>,
  layerId: string,
  textIds: ReadonlySet<string> = new Set(),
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
    ...(document.hatches
      ? {
          hatches: document.hatches.map((hatch) =>
            hatchIds.has(hatch.id) ? { ...hatch, layerId } : hatch,
          ),
        }
      : {}),
    ...(document.texts
      ? {
          texts: document.texts.map((text) =>
            textIds.has(text.id) ? { ...text, layerId } : text,
          ),
        }
      : {}),
  };
}

/** Moves a layer by `offset` positions; returns null for no-ops, out-of-range targets or unknown ids. */
export function reorderLayer(
  document: SnapCadDocument,
  id: string,
  offset: number,
): SnapCadDocument | null {
  const index = document.layers.findIndex((layer) => layer.id === id);
  const target = index + offset;
  if (
    index < 0 ||
    offset === 0 ||
    target < 0 ||
    target >= document.layers.length
  )
    return null;
  const layers = [...document.layers];
  const [layer] = layers.splice(index, 1);
  layers.splice(target, 0, layer!);
  return { ...document, layers };
}
