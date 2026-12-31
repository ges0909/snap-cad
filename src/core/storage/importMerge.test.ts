import { describe, expect, it } from 'vitest';
import { mergeImportedDocument } from './importMerge';
import { importDxf } from './dxf';
import { convertDocumentUnits } from './unitConversion';
import { makeIdFactory } from '../testHelpers';
import type { ScattoCadDocument } from './DocumentSchema';

function makeDocument(
  overrides: Partial<ScattoCadDocument>,
): ScattoCadDocument {
  return {
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: 'target-layer',
    layers: [
      {
        id: 'target-layer',
        name: 'Target',
        color: '#123456',
        lineWidth: 1,
        lineStyle: 'solid',
        visible: true,
        locked: false,
      },
    ],
    entities: [],
    dimensions: [],
    ...overrides,
  };
}

describe('mergeImportedDocument', () => {
  it('remaps colliding IDs to fresh unique IDs and fixes references', () => {
    const target = makeDocument({
      entities: [
        {
          id: 'line-1',
          type: 'line',
          layerId: 'target-layer',
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
        },
      ],
    });
    const imported = makeDocument({
      activeLayerId: 'imported-layer',
      layers: [
        {
          id: 'target-layer', // collides with target layer ID
          name: 'Imported',
          color: '#654321',
          lineWidth: 2,
          lineStyle: 'dashed',
          visible: true,
          locked: false,
        },
      ],
      entities: [
        {
          id: 'line-1',
          type: 'line',
          layerId: 'target-layer',
          start: { x: 5, y: 5 },
          end: { x: 6, y: 6 },
        }, // collides with target entity ID
        {
          id: 'line-2',
          type: 'line',
          layerId: 'target-layer',
          start: { x: 7, y: 7 },
          end: { x: 8, y: 8 },
        },
      ],
      dimensions: [
        {
          id: 'line-1', // collides too
          type: 'dimension_linear',
          layerId: 'target-layer',
          orientation: 'horizontal',
          anchor1: {
            entityId: 'line-1',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 5, y: 5 },
          },
          anchor2: {
            entityId: 'line-2',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 8, y: 8 },
          },
          offsetDistance: 10,
        },
      ],
    });

    const result = mergeImportedDocument(
      target,
      imported,
      makeIdFactory('new'),
    );

    // All imported IDs are replaced, none collides with target IDs
    const allIds = [
      ...result.layers.map((l) => l.id),
      ...result.entities.map((e) => e.id),
      ...result.dimensions.map((d) => d.id),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds).not.toContain('line-1');
    expect(allIds).not.toContain('target-layer');

    // Layer mapping: imported layer got a fresh ID, entities point to it
    const mappedLayer = result.layers[0]!;
    expect(mappedLayer.name).toBe('Imported');
    expect(result.entities.map((e) => e.layerId)).toEqual([
      mappedLayer.id,
      mappedLayer.id,
    ]);

    // Dimension references point to the remapped entity IDs
    const dim = result.dimensions[0]!;
    expect(dim.type).toBe('dimension_linear');
    if (dim.type === 'dimension_linear') {
      expect(dim.anchor1.entityId).toBe(result.entities[0]!.id);
      expect(dim.anchor2.entityId).toBe(result.entities[1]!.id);
      expect(dim.layerId).toBe(mappedLayer.id);
    }
  });

  it('remaps non-colliding IDs as well (always fresh IDs)', () => {
    const target = makeDocument({});
    const imported = makeDocument({
      layers: [
        {
          id: 'imported-layer',
          name: 'Imported',
          color: '#654321',
          lineWidth: 1,
          lineStyle: 'solid',
          visible: true,
          locked: false,
        },
      ],
      entities: [
        {
          id: 'free-line',
          type: 'line',
          layerId: 'imported-layer',
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
        },
      ],
    });

    const result = mergeImportedDocument(
      target,
      imported,
      makeIdFactory('new'),
    );

    expect(result.layers[0]!.id).not.toBe('imported-layer');
    expect(result.entities[0]!.id).not.toBe('free-line');
    expect(result.entities[0]!.layerId).toBe(result.layers[0]!.id);
  });

  it('falls back to target activeLayerId for unmapped layers', () => {
    const target = makeDocument({});
    const imported = makeDocument({
      entities: [
        {
          id: 'line-1',
          type: 'line',
          layerId: 'unknown-layer',
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
        },
      ],
      dimensions: [
        {
          id: 'dim-1',
          type: 'dimension_radial',
          layerId: 'unknown-layer',
          mode: 'radius',
          targetEntityId: 'line-1',
          leaderAngle: 0,
          leaderLength: 5,
        },
      ],
    });

    const result = mergeImportedDocument(
      target,
      imported,
      makeIdFactory('new'),
    );

    expect(result.entities[0]!.layerId).toBe('target-layer');
    expect(result.dimensions[0]!.layerId).toBe('target-layer');
    // Entity reference is still remapped
    const dim = result.dimensions[0]!;
    expect(dim.type).toBe('dimension_radial');
    if (dim.type === 'dimension_radial') {
      expect(dim.targetEntityId).toBe(result.entities[0]!.id);
    }
  });

  it('remaps angular dimension line references', () => {
    const target = makeDocument({});
    const imported = makeDocument({
      entities: [
        {
          id: 'line-1',
          type: 'line',
          layerId: 'target-layer',
          start: { x: 0, y: 0 },
          end: { x: 1, y: 0 },
        },
        {
          id: 'line-2',
          type: 'line',
          layerId: 'target-layer',
          start: { x: 0, y: 0 },
          end: { x: 0, y: 1 },
        },
      ],
      dimensions: [
        {
          id: 'dim-1',
          type: 'dimension_angular',
          layerId: 'target-layer',
          line1EntityId: 'line-1',
          line2EntityId: 'line-2',
          arcRadius: 5,
        },
      ],
    });

    const result = mergeImportedDocument(
      target,
      imported,
      makeIdFactory('new'),
    );

    const dim = result.dimensions[0]!;
    expect(dim.type).toBe('dimension_angular');
    if (dim.type === 'dimension_angular') {
      expect(dim.line1EntityId).toBe(result.entities[0]!.id);
      expect(dim.line2EntityId).toBe(result.entities[1]!.id);
    }
  });

  it('remaps group ids so imported groups cannot collide with target groups', () => {
    const target = makeDocument({
      entities: [
        {
          id: 'target-line',
          type: 'line',
          layerId: 'target-layer',
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
          groupId: 'g1',
        },
      ],
    });
    const imported = makeDocument({
      layers: [
        {
          id: 'imported-layer',
          name: 'Imported',
          color: '#654321',
          lineWidth: 1,
          lineStyle: 'solid',
          visible: true,
          locked: false,
        },
      ],
      entities: [
        {
          id: 'line-1',
          type: 'line',
          layerId: 'imported-layer',
          start: { x: 5, y: 5 },
          end: { x: 6, y: 6 },
          groupId: 'g1', // collides with the target group id
        },
        {
          id: 'line-2',
          type: 'line',
          layerId: 'imported-layer',
          start: { x: 7, y: 7 },
          end: { x: 8, y: 8 },
          groupId: 'g1',
        },
        {
          id: 'line-3',
          type: 'line',
          layerId: 'imported-layer',
          start: { x: 9, y: 9 },
          end: { x: 10, y: 10 },
        },
      ],
      dimensions: [
        {
          id: 'dim-1',
          type: 'dimension_linear',
          layerId: 'imported-layer',
          orientation: 'horizontal',
          groupId: 'g1',
          anchor1: {
            entityId: 'line-1',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 5, y: 5 },
          },
          anchor2: {
            entityId: 'line-2',
            anchorType: 'endpoint_end',
            fallbackPoint: { x: 8, y: 8 },
          },
          offsetDistance: 1,
        },
      ],
    });

    const result = mergeImportedDocument(
      target,
      imported,
      makeIdFactory('new'),
    );

    const [first, second, ungrouped] = result.entities;
    // Entities sharing an imported group stay together under one fresh id...
    expect(first!.groupId).toBe(second!.groupId);
    // ...but that id must not collide with the target's group 'g1'.
    expect(first!.groupId).not.toBe('g1');
    expect(ungrouped!.groupId).toBeUndefined();
    // Dimensions of the same imported group get the same remapped id.
    expect(result.dimensions[0]!.groupId).toBe(first!.groupId);
  });

  it('keeps real sizes when an inch DXF is merged into a mm document', () => {
    // This is the flow importDrawingDxf uses: convert to the target units first.
    const dxf = [
      '0',
      'SECTION',
      '2',
      'HEADER',
      '9',
      '$INSUNITS',
      '70',
      '1',
      '0',
      'ENDSEC',
      '0',
      'SECTION',
      '2',
      'ENTITIES',
      '0',
      'LINE',
      '8',
      'Imported',
      '10',
      '0',
      '20',
      '0',
      '11',
      '10',
      '21',
      '0',
      '0',
      'ENDSEC',
      '0',
      'EOF',
    ].join('\n');
    const target = makeDocument({});
    const imported = convertDocumentUnits(importDxf(dxf), target.units);
    const result = mergeImportedDocument(
      target,
      imported,
      makeIdFactory('new'),
    );
    const line = result.entities[0]!;
    if (line?.type !== 'line') throw new Error('expected line');
    // 10 inches must become 254 mm, not 10 mm.
    expect(line.end.x).toBeCloseTo(254, 9);
    expect(line.end.y).toBeCloseTo(0, 9);
  });

  it('renames imported layers whose name collides with the target or an earlier imported layer', () => {
    const makeLayer = (
      id: string,
      name: string,
    ): ScattoCadDocument['layers'][number] => ({
      id,
      name,
      color: '#123456',
      lineWidth: 1,
      lineStyle: 'solid',
      visible: true,
      locked: false,
    });
    const target = makeDocument({
      layers: [
        makeLayer('target-layer', 'Target'),
        makeLayer('target-walls', 'Walls'),
        makeLayer('target-walls-2', 'Walls (2)'),
      ],
    });
    const imported = makeDocument({
      layers: [
        makeLayer('imported-1', 'Walls'),
        makeLayer('imported-2', 'Walls'),
        makeLayer('imported-3', 'Unique'),
      ],
      entities: [
        {
          id: 'line-1',
          type: 'line',
          layerId: 'imported-1',
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
        },
        {
          id: 'line-2',
          type: 'line',
          layerId: 'imported-2',
          start: { x: 0, y: 0 },
          end: { x: 2, y: 1 },
        },
      ],
    });

    const result = mergeImportedDocument(
      target,
      imported,
      makeIdFactory('new'),
    );

    // 'Walls' collides with the target ('Walls', 'Walls (2)') and with the
    // earlier imported layer, so it gets the next free numeric suffix.
    expect(result.layers.map((layer) => layer.name)).toEqual([
      'Walls (3)',
      'Walls (4)',
      'Unique',
    ]);
    // IDs are still remapped and entity references follow the remapped IDs.
    const [first, second] = result.layers;
    expect(first!.id).not.toBe('imported-1');
    expect(result.entities.map((entity) => entity.layerId)).toEqual([
      first!.id,
      second!.id,
    ]);
  });

  it('remaps imported text IDs, layers and groups', () => {
    const target = makeDocument({});
    const imported = makeDocument({
      activeLayerId: 'imported-layer',
      layers: [
        {
          id: 'imported-layer',
          name: 'Imported',
          color: '#123456',
          lineWidth: 1,
          lineStyle: 'solid',
          visible: true,
          locked: false,
        },
      ],
      texts: [
        {
          id: 'label',
          type: 'text',
          layerId: 'imported-layer',
          position: { x: 1, y: 2 },
          text: 'Room',
          height: 5,
          groupId: 'imported-group',
        },
      ],
    });
    const result = mergeImportedDocument(
      target,
      imported,
      makeIdFactory('new'),
    );
    expect(result.texts).toHaveLength(1);
    expect(result.texts![0]).toMatchObject({
      text: 'Room',
      layerId: result.layers[0]!.id,
    });
    expect(result.texts![0]!.id).not.toBe('label');
    expect(result.texts![0]!.groupId).not.toBe('imported-group');
  });
});
