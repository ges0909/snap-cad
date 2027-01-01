import { describe, expect, it } from 'vitest';
import { parseDocument, serializeDocument } from './serialization';
import type { ScattoCadDocument } from './DocumentSchema';

// Characterization tests for the .scatto contract: what a saved drawing may contain
// and which damaged files are refused, with the message the user sees.

const layer = {
  id: 'layer-0',
  name: 'Drawing',
  color: '#123456',
  lineWidth: 1,
  lineStyle: 'solid' as const,
  visible: true,
  locked: false,
};
const anchor = (entityId: string, x: number, y: number) => ({
  entityId,
  anchorType: 'corner' as const,
  cornerIndex: 0,
  fallbackPoint: { x, y },
});

/** A drawing that uses every entity, dimension and optional field. */
const full: ScattoCadDocument = {
  format: 'scattocad',
  version: 1,
  units: 'cm',
  precision: 3,
  activeLayerId: 'layer-0',
  layers: [layer, { ...layer, id: 'layer-1', visible: false, locked: true }],
  entities: [
    {
      id: 'rect',
      type: 'rectangle',
      layerId: 'layer-0',
      origin: { x: 0, y: 0 },
      width: 4,
      height: 2,
      rotation: 0.5,
      groupId: 'g1',
      color: '#ff0000',
      lineWidth: 0.3,
      lineStyle: 'dashed',
    },
    {
      id: 'circle',
      type: 'circle',
      layerId: 'layer-1',
      center: { x: 5, y: 5 },
      radius: 2,
      groupId: 'g1',
    },
    {
      id: 'arc',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 3,
      startAngle: 0,
      endAngle: 1,
      counterClockwise: false,
    },
    {
      id: 'a',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 0, y: 0 },
      end: { x: 4, y: 0 },
      cornerConnector: true,
    },
    {
      id: 'b',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 4 },
    },
    {
      id: 'poly',
      type: 'polyline',
      layerId: 'layer-0',
      vertices: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 0 },
      ],
      closed: true,
    },
  ],
  dimensions: [
    {
      id: 'aligned',
      type: 'dimension_aligned',
      layerId: 'layer-0',
      anchor1: anchor('rect', 0, 0),
      anchor2: { ...anchor('rect', 4, 0), cornerIndex: 1 },
      offsetDistance: -1.5,
      textOverride: '# mm',
      toleranceUpper: 0.1,
      toleranceLower: 0.05,
      color: 'BY_LAYER',
    },
    {
      id: 'radial',
      type: 'dimension_radial',
      layerId: 'layer-0',
      mode: 'diameter',
      targetEntityId: 'circle',
      leaderAngle: 0.7,
      leaderLength: 0,
    },
    {
      id: 'angular',
      type: 'dimension_angular',
      layerId: 'layer-0',
      line1EntityId: 'a',
      line2EntityId: 'b',
      arcRadius: 2,
    },
    {
      id: 'segment',
      type: 'dimension_linear',
      layerId: 'layer-0',
      orientation: 'vertical',
      anchor1: {
        entityId: 'poly',
        anchorType: 'vertex',
        vertexIndex: 0,
        segmentIndex: 1,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'poly',
        anchorType: 'midpoint',
        fallbackPoint: { x: 1, y: 1 },
      },
      offsetDistance: 2,
    },
    {
      id: 'quadrant',
      type: 'dimension_aligned',
      layerId: 'layer-0',
      anchor1: {
        entityId: 'circle',
        anchorType: 'quadrant',
        quadrantIndex: 1,
        fallbackPoint: { x: 5, y: 7 },
      },
      anchor2: anchor('rect', 0, 0),
      offsetDistance: 1,
    },
    {
      id: 'arc-length',
      type: 'dimension_arcLength',
      layerId: 'layer-0',
      targetEntityId: 'arc',
      arcOffset: 1.5,
      startAngle: 0.25,
      midAngle: 0.5,
      endAngle: 1.25,
      textOverride: '# cm',
      toleranceUpper: 0.1,
    },
  ],
  hatches: [
    {
      id: 'solid',
      type: 'hatch',
      kind: 'solid',
      pattern: 'solid',
      spacing: 1,
      angle: 0,
      layerId: 'layer-0',
      boundaries: ['rect'],
      groupId: 'g1',
      color: '#00ff00',
      lineWidth: 0.5,
      lineStyle: 'dashed',
    },
  ],
};

/** Applies `change` to a deep copy of the full drawing. */
function damaged(change: (doc: Record<string, any>) => void): string {
  const copy = JSON.parse(JSON.stringify(full));
  change(copy);
  return JSON.stringify(copy);
}

describe('.scatto contract', () => {
  it('keeps every entity, dimension, hatch and optional field on save and load', () => {
    expect(parseDocument(serializeDocument(full))).toEqual(full);
  });

  it('loads drawing settings without a nudge distance from older files', () => {
    const settings = {
      gridSpacing: 10,
      percentPoint: 50,
      snapFilter: {},
      baseAngles: '0;90',
      additionalAngles: '',
      defaultLayerStyle: {
        color: '#ffffff',
        lineWidth: 1,
        lineStyle: 'solid' as const,
      },
    };
    const older = { ...full, drawingSettings: settings };
    expect(parseDocument(JSON.stringify(older)).drawingSettings).toEqual(
      settings,
    );
  });

  it('refuses a file that is not a scattocad object', () => {
    expect(() => parseDocument('null')).toThrow('must be a JSON object');
    expect(() => parseDocument('[]')).toThrow('Unsupported document format');
    expect(() => parseDocument(damaged((d) => (d.version = 2)))).toThrow(
      'Unsupported document version: 2',
    );
  });

  const refused: Array<[string, (doc: Record<string, any>) => void, string]> = [
    ['precision above 12', (d) => (d.precision = 13), 'precision'],
    ['precision not an integer', (d) => (d.precision = 1.5), 'precision'],
    ['layers not an array', (d) => (d.layers = {}), 'must be arrays'],
    ['layer without name', (d) => delete d.layers[0].name, 'invalid layer'],
    [
      'layer with zero line width',
      (d) => (d.layers[1].lineWidth = 0),
      'invalid layer',
    ],
    [
      'two layers with one id',
      (d) => (d.layers[1].id = 'layer-0'),
      'Duplicate layer id: layer-0',
    ],
    [
      'entity on an unknown layer',
      (d) => (d.entities[0].layerId = 'nope'),
      'invalid entity or layer reference',
    ],
    [
      'two entities with one id',
      (d) => (d.entities[1].id = 'rect'),
      'invalid entity or layer reference',
    ],
    [
      'empty group id',
      (d) => (d.entities[0].groupId = ''),
      'invalid entity styling',
    ],
    [
      'unknown line style',
      (d) => (d.entities[0].lineStyle = 'dotted'),
      'invalid entity styling',
    ],
    [
      'unknown entity type',
      (d) => (d.entities[0].type = 'spline'),
      'unsupported entity type',
    ],
    [
      'rectangle with negative width',
      (d) => (d.entities[0].width = -4),
      'Entity rect contains invalid geometry',
    ],
    [
      'rectangle with non-numeric rotation',
      (d) => (d.entities[0].rotation = 'x'),
      'Entity rect contains invalid geometry',
    ],
    [
      'circle with zero radius',
      (d) => (d.entities[1].radius = 0),
      'Entity circle contains invalid geometry',
    ],
    [
      'arc with a non-boolean direction',
      (d) => (d.entities[2].counterClockwise = 'yes'),
      'Entity arc contains invalid geometry',
    ],
    [
      'polyline with one vertex',
      (d) => (d.entities[5].vertices = [{ x: 0, y: 0 }]),
      'Entity poly contains invalid geometry',
    ],
    [
      'dimension on an unknown layer',
      (d) => (d.dimensions[0].layerId = 'nope'),
      'invalid dimension or layer reference',
    ],
    [
      'two dimensions with one id',
      (d) => (d.dimensions[1].id = 'aligned'),
      'invalid dimension or layer reference',
    ],
    [
      'non-text override',
      (d) => (d.dimensions[0].textOverride = 5),
      'Dimension aligned has invalid text',
    ],
    [
      'multiline text override',
      (d) => (d.dimensions[0].textOverride = '12\n34'),
      'Dimension aligned has invalid text',
    ],
    [
      'infinite tolerance',
      (d) => (d.dimensions[0].toleranceLower = null),
      'Dimension aligned has invalid tolerances',
    ],
    [
      'corner index out of range',
      (d) => (d.dimensions[0].anchor1.cornerIndex = 4),
      'Dimension aligned contains invalid geometry',
    ],
    [
      'negative vertex index',
      (d) => (d.dimensions[3].anchor1.vertexIndex = -1),
      'Dimension segment contains invalid geometry',
    ],
    [
      'nudge distance of zero',
      (d) =>
        (d.drawingSettings = {
          gridSpacing: 10,
          nudgeDistance: 0,
          percentPoint: 50,
          snapFilter: {},
          baseAngles: '',
          additionalAngles: '',
          defaultLayerStyle: {
            color: '#fff',
            lineWidth: 1,
            lineStyle: 'solid',
          },
        }),
      'invalid drawing settings',
    ],
    [
      'quadrant index out of range',
      (d) => (d.dimensions[4].anchor1.quadrantIndex = 4),
      'Dimension quadrant contains invalid geometry',
    ],
    [
      'unknown anchor type',
      (d) => (d.dimensions[3].anchor2.anchorType = 'nearest'),
      'Dimension segment contains invalid geometry',
    ],
    [
      'radial dimension with unknown mode',
      (d) => (d.dimensions[1].mode = 'chord'),
      'Dimension radial contains invalid geometry',
    ],
    [
      'radial dimension with negative leader',
      (d) => (d.dimensions[1].leaderLength = -1),
      'Dimension radial contains invalid geometry',
    ],
    [
      'angular dimension without second line',
      (d) => delete d.dimensions[2].line2EntityId,
      'Dimension angular contains invalid geometry',
    ],
    [
      'arc length dimension with negative offset',
      (d) => (d.dimensions[5].arcOffset = -1),
      'Dimension arc-length contains invalid geometry',
    ],
    [
      'arc length dimension with non-numeric start angle',
      (d) => (d.dimensions[5].startAngle = 'x'),
      'Dimension arc-length contains invalid geometry',
    ],
    [
      'arc length dimension with null mid angle',
      (d) => (d.dimensions[5].midAngle = null),
      'Dimension arc-length contains invalid geometry',
    ],
    [
      'unknown dimension type',
      (d) => (d.dimensions[2].type = 'dimension_ordinate'),
      'Dimension angular contains invalid geometry',
    ],
    ['hatches not an array', (d) => (d.hatches = {}), 'must be an array'],
    [
      'hatch on an unknown layer',
      (d) => (d.hatches[0].layerId = 'nope'),
      'invalid hatch or layer reference',
    ],
    [
      'hatch with zero spacing',
      (d) => (d.hatches[0].spacing = 0),
      'invalid hatch',
    ],
    [
      'hatch with a non-text boundary',
      (d) => (d.hatches[0].boundaries = [1]),
      'invalid hatch boundaries',
    ],
    [
      'hatch with a non-numeric line width',
      (d) => (d.hatches[0].lineWidth = 'abc'),
      'invalid hatch or layer reference',
    ],
    [
      'hatch with an unknown line style',
      (d) => (d.hatches[0].lineStyle = 'dotted'),
      'invalid hatch or layer reference',
    ],
    [
      'line with a non-boolean connector marker',
      (d) => (d.entities[3].cornerConnector = 'yes'),
      'Entity a contains invalid geometry',
    ],
    [
      'default layer style with zero width',
      (d) =>
        (d.drawingSettings = {
          gridSpacing: 10,
          percentPoint: 50,
          snapFilter: {},
          baseAngles: '',
          additionalAngles: '',
          defaultLayerStyle: {
            color: '#fff',
            lineWidth: 0,
            lineStyle: 'solid',
          },
        }),
      'invalid default layer style',
    ],
  ];

  it.each(refused)('refuses a %s', (_case, change, message) => {
    expect(() => parseDocument(damaged(change))).toThrow(message);
  });
});
