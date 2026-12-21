import { describe, expect, it } from 'vitest';
import {
  createDefaultLayer,
  createEmptyDocument,
  dimensionLayerId,
  DIMENSIONS_LAYER_ID,
  GEOMETRY_LAYER_ID,
  LayerManager,
  removeLayer,
  reassignToLayer,
  reorderLayer,
} from './LayerManager';
import type { SnapCadDocument } from '../storage/DocumentSchema';

describe('LayerManager', () => {
  it('starts with the default layer and copies returned values', () => {
    const manager = new LayerManager();
    expect(manager.activeLayer.name).toBe('Layer 0');
    const copy = manager.activeLayer;
    copy.name = 'mutated';
    expect(manager.activeLayer.name).toBe('Layer 0');
  });

  it('updates and switches active layers', () => {
    const manager = new LayerManager();
    manager.add({ ...createDefaultLayer('other'), name: 'Other' });
    manager.update('other', { visible: false });
    manager.setActive('other');
    expect(manager.activeLayer.visible).toBe(false);
    expect(manager.activeLayerId).toBe('other');
  });

  it('prevents removing the last layer and selects a remaining layer on removal', () => {
    const manager = new LayerManager();
    expect(() => manager.remove('layer-0')).toThrow();
    manager.add(createDefaultLayer('other'));
    manager.setActive('other');
    manager.remove('other');
    expect(manager.activeLayerId).toBe('layer-0');
  });
});

describe('default layers and document helpers', () => {
  const names = { geometry: 'Drawing', dimensions: 'Dimensions' };

  it('creates a new drawing with geometry and dimensions layers', () => {
    const document = createEmptyDocument(names);
    expect(document.layers.map((layer) => layer.id)).toEqual([
      GEOMETRY_LAYER_ID,
      DIMENSIONS_LAYER_ID,
    ]);
    expect(document.activeLayerId).toBe(GEOMETRY_LAYER_ID);
    expect(document.layers[1]).toMatchObject({
      name: 'Dimensions',
      visible: true,
      locked: false,
    });
    expect(document.layers[1]!.lineWidth).toBeLessThan(
      document.layers[0]!.lineWidth,
    );
  });

  it('normalizes drawing settings and preserves partial snap filters', () => {
    const document = createEmptyDocument(names, {
      gridSpacing: 5,
      snapFilter: { endpoint: false },
    });
    expect(document.drawingSettings).toMatchObject({
      gridSpacing: 5,
      percentPoint: 50,
      baseAngles: '0;90',
      additionalAngles: '45;-45',
      snapFilter: { endpoint: false, grid: true },
      defaultLayerStyle: { color: '#e2e8f0', lineWidth: 1 },
    });
  });

  it('routes dimensions to the dimensions layer and falls back to the active layer', () => {
    const document = createEmptyDocument(names);
    expect(dimensionLayerId(document.layers, GEOMETRY_LAYER_ID)).toBe(
      DIMENSIONS_LAYER_ID,
    );
    expect(
      dimensionLayerId(
        document.layers.filter((layer) => layer.id !== DIMENSIONS_LAYER_ID),
        'custom',
      ),
    ).toBe('custom');
  });

  it('protects the geometry layer and reassigns orphans on removal', () => {
    const document = createEmptyDocument(names);
    const withContent: SnapCadDocument = {
      ...document,
      activeLayerId: DIMENSIONS_LAYER_ID,
      entities: [
        {
          id: 'line',
          type: 'line',
          layerId: DIMENSIONS_LAYER_ID,
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
        },
      ],
      dimensions: [
        {
          id: 'dim',
          type: 'dimension_aligned',
          layerId: DIMENSIONS_LAYER_ID,
          anchor1: {
            entityId: 'line',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 0, y: 0 },
          },
          anchor2: {
            entityId: 'line',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 1, y: 1 },
          },
          offsetDistance: 2,
        },
      ],
      hatches: [
        {
          id: 'hatch',
          type: 'hatch',
          kind: 'solid',
          pattern: 'lines-45',
          spacing: 2,
          angle: Math.PI / 4,
          layerId: DIMENSIONS_LAYER_ID,
          boundaries: ['line'],
        },
      ],
    };
    expect(removeLayer(withContent, GEOMETRY_LAYER_ID)).toBeNull();
    const next = removeLayer(withContent, DIMENSIONS_LAYER_ID)!;
    expect(next.layers.map((layer) => layer.id)).toEqual([GEOMETRY_LAYER_ID]);
    expect(next.activeLayerId).toBe(GEOMETRY_LAYER_ID);
    expect(next.entities[0]!.layerId).toBe(GEOMETRY_LAYER_ID);
    expect(next.dimensions[0]!.layerId).toBe(GEOMETRY_LAYER_ID);
    expect(next.hatches?.[0]?.layerId).toBe(GEOMETRY_LAYER_ID);
  });

  it('reorders layers while preserving active layer and content', () => {
    const document = createEmptyDocument({
      geometry: 'Drawing',
      dimensions: 'Dimensions',
    });
    const withCustom: SnapCadDocument = {
      ...document,
      layers: [
        ...document.layers,
        { ...createDefaultLayer('custom'), name: 'Custom' },
      ],
    };
    const moved = reorderLayer(withCustom, 'custom', -1)!;
    expect(moved.layers.map((layer) => layer.id)).toEqual([
      GEOMETRY_LAYER_ID,
      'custom',
      DIMENSIONS_LAYER_ID,
    ]);
    expect(moved.activeLayerId).toBe(withCustom.activeLayerId);
    expect(reorderLayer(withCustom, GEOMETRY_LAYER_ID, -1)).toBeNull();
    expect(
      reorderLayer(moved, 'custom', 1)!.layers.map((layer) => layer.id),
    ).toEqual([GEOMETRY_LAYER_ID, DIMENSIONS_LAYER_ID, 'custom']);
  });

  it('reassigns selected entities and dimensions to another layer', () => {
    const document = createEmptyDocument(names);
    const withContent: SnapCadDocument = {
      ...document,
      entities: [
        {
          id: 'line',
          type: 'line',
          layerId: GEOMETRY_LAYER_ID,
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
        },
      ],
    };
    const next = reassignToLayer(
      withContent,
      new Set(['line']),
      new Set(),
      DIMENSIONS_LAYER_ID,
    );
    expect(next.entities[0]!.layerId).toBe(DIMENSIONS_LAYER_ID);
    expect(
      reassignToLayer(withContent, new Set(['line']), new Set(), 'missing'),
    ).toBe(withContent);
  });
});
