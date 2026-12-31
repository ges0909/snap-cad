import { describe, expect, it } from 'vitest';
import {
  createDefaultLayer,
  createEmptyDocument,
  dimensionLayerId,
  DIMENSIONS_LAYER_ID,
  GEOMETRY_LAYER_ID,
  removeLayer,
  reassignToLayer,
  reorderLayer,
} from './LayerManager';
import { CONSTRUCTION_LAYER_ID } from '../assistant/PermanentConstruction';
import type { SnapCadDocument } from '../storage/DocumentSchema';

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
      gridColor: '#123456',
      snapFilter: { endpoint: false },
    });
    expect(document.drawingSettings).toMatchObject({
      gridSpacing: 5,
      gridColor: '#123456',
      gridSubdivisions: 1,
      nudgeDistance: 1,
      hitRadiusPx: 12,
      percentPoint: 50,
      baseAngles: '0;90',
      additionalAngles: '45;-45',
      snapFilter: { endpoint: false, grid: true },
      defaultLayerStyle: { color: '#e2e8f0', lineWidth: 1 },
    });
    expect(
      createEmptyDocument(names, { hitRadiusPx: 0 }).drawingSettings
        ?.hitRadiusPx,
    ).toBe(0);
    expect(
      createEmptyDocument(names, { gridSubdivisions: 4 }).drawingSettings
        ?.gridSubdivisions,
    ).toBe(4);
    expect(createEmptyDocument(names).drawingSettings).not.toHaveProperty(
      'gridColor',
    );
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
      texts: [
        {
          id: 'label',
          type: 'text',
          layerId: DIMENSIONS_LAYER_ID,
          position: { x: 2, y: 3 },
          text: 'Room',
          height: 5,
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
    expect(next.texts?.[0]?.layerId).toBe(GEOMETRY_LAYER_ID);
  });

  it('removes construction lines with their layer instead of moving them', () => {
    const document = createEmptyDocument({
      geometry: 'Drawing',
      dimensions: 'Dimensions',
    });
    const withConstruction: SnapCadDocument = {
      ...document,
      layers: [
        ...document.layers,
        { ...document.layers[0]!, id: CONSTRUCTION_LAYER_ID, name: 'Help' },
      ],
      entities: [
        {
          id: 'helper',
          type: 'line',
          layerId: CONSTRUCTION_LAYER_ID,
          start: { x: 0, y: 0 },
          end: { x: 1, y: 0 },
        },
        {
          id: 'kept',
          type: 'line',
          layerId: GEOMETRY_LAYER_ID,
          start: { x: 0, y: 0 },
          end: { x: 0, y: 1 },
        },
      ],
    };
    const next = removeLayer(withConstruction, CONSTRUCTION_LAYER_ID)!;
    expect(next.entities.map((entity) => entity.id)).toEqual(['kept']);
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
    expect(
      reorderLayer(withCustom, 'custom', -2)!.layers.map((layer) => layer.id),
    ).toEqual(['custom', GEOMETRY_LAYER_ID, DIMENSIONS_LAYER_ID]);
    expect(reorderLayer(withCustom, 'custom', 0)).toBeNull();
    expect(reorderLayer(withCustom, 'custom', -3)).toBeNull();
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
      new Set(),
      DIMENSIONS_LAYER_ID,
    );
    expect(next.entities[0]!.layerId).toBe(DIMENSIONS_LAYER_ID);
    expect(
      reassignToLayer(
        withContent,
        new Set(['line']),
        new Set(),
        new Set(),
        'missing',
      ),
    ).toBe(withContent);
  });

  it('reassignToLayer moves hatches and keeps documents without hatches unchanged in shape', () => {
    const withLine: SnapCadDocument = {
      ...createEmptyDocument(names),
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
    const withHatch: SnapCadDocument = {
      ...withLine,
      hatches: [
        {
          id: 'hatch',
          type: 'hatch',
          kind: 'solid',
          pattern: 'lines-45',
          spacing: 2,
          angle: Math.PI / 4,
          layerId: GEOMETRY_LAYER_ID,
          boundaries: ['line'],
        },
      ],
    };
    const next = reassignToLayer(
      withHatch,
      new Set(),
      new Set(),
      new Set(['hatch']),
      DIMENSIONS_LAYER_ID,
    );
    expect(next.hatches![0]!.layerId).toBe(DIMENSIONS_LAYER_ID);
    // Documents without a hatches key must not gain one.
    const { hatches: _omitted, ...withoutHatches } = withLine;
    const plain = reassignToLayer(
      withoutHatches,
      new Set(),
      new Set(),
      new Set(),
      DIMENSIONS_LAYER_ID,
    );
    expect('hatches' in plain).toBe(false);
  });

  it('reassigns texts without adding a texts key to older documents', () => {
    const withText: SnapCadDocument = {
      ...createEmptyDocument(names),
      texts: [
        {
          id: 'label',
          type: 'text',
          layerId: GEOMETRY_LAYER_ID,
          position: { x: 0, y: 0 },
          text: 'Room',
          height: 5,
        },
      ],
    };
    const next = reassignToLayer(
      withText,
      new Set(),
      new Set(),
      new Set(),
      DIMENSIONS_LAYER_ID,
      new Set(['label']),
    );
    expect(next.texts![0]!.layerId).toBe(DIMENSIONS_LAYER_ID);
    const { texts: _omitted, ...withoutTexts } = withText;
    const plain = reassignToLayer(
      withoutTexts,
      new Set(),
      new Set(),
      new Set(),
      DIMENSIONS_LAYER_ID,
    );
    expect('texts' in plain).toBe(false);
  });
});
