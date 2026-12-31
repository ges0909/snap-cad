import { describe, expect, it } from 'vitest';
import { parseDocument, serializeDocument } from './serialization';
import { exportDxf, importDxf } from './dxf';
import type {
  ArcEntityData,
  HatchEntityData,
  LineEntityData,
  SnapCadDocument,
  TextEntityData,
} from './DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';

const sample: SnapCadDocument = {
  format: 'snapcad',
  version: 1,
  units: 'mm',
  precision: 2,
  activeLayerId: 'layer-0',
  layers: [
    {
      id: 'layer-0',
      name: 'Layer 0',
      color: '#123456',
      lineWidth: 1,
      lineStyle: 'solid',
      visible: true,
      locked: false,
    },
  ],
  entities: [
    {
      id: 'line',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 },
    },
    {
      id: 'circle',
      type: 'circle',
      layerId: 'layer-0',
      center: { x: 5, y: 6 },
      radius: 2,
    },
    {
      id: 'arc',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 7, y: 8 },
      radius: 3,
      startAngle: 0,
      endAngle: Math.PI,
    },
    {
      id: 'polyline',
      type: 'polyline',
      layerId: 'layer-0',
      vertices: [
        { x: 0, y: 0 },
        { x: 1, y: 2 },
      ],
      closed: false,
    },
  ],
  dimensions: [
    {
      id: 'dim',
      type: 'dimension_linear',
      layerId: 'layer-0',
      orientation: 'horizontal',
      offsetDistance: 3,
      anchor1: {
        entityId: 'line',
        anchorType: 'endpoint_start',
        fallbackPoint: { x: 1, y: 2 },
      },
      anchor2: {
        entityId: 'line',
        anchorType: 'endpoint_end',
        fallbackPoint: { x: 3, y: 4 },
      },
    },
  ],
};

describe('document serialization', () => {
  it('round trips the native project format as readable JSON', () => {
    const text = serializeDocument(sample);
    expect(text).toContain('\n  "format"');
    expect(parseDocument(text)).toEqual(sample);
  });

  it('round trips default geometry and dimensions layers', () => {
    const document = createEmptyDocument({
      geometry: 'Drawing',
      dimensions: 'Dimensions',
    });
    expect(parseDocument(serializeDocument(document))).toEqual(document);
  });

  it('round trips layer groups', () => {
    const document: SnapCadDocument = {
      ...sample,
      layerGroups: [
        {
          id: 'group-1',
          name: 'Group 1',
          visible: { 'layer-0': true, 'deleted-layer': false },
          workLayerId: 'layer-0',
        },
      ],
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
  });

  it('rejects invalid layer groups', () => {
    const invalid = (layerGroups: unknown) => ({
      ...sample,
      layerGroups,
    });
    expect(() =>
      parseDocument(
        serializeDocument(invalid('no-array') as unknown as SnapCadDocument),
      ),
    ).toThrow('layer groups must be an array');
    expect(() =>
      parseDocument(
        serializeDocument(
          invalid([
            {
              id: 'g',
              name: 'G',
              visible: { 'layer-0': 'yes' },
              workLayerId: 'layer-0',
            },
          ]) as unknown as SnapCadDocument,
        ),
      ),
    ).toThrow('invalid layer group');
    expect(() =>
      parseDocument(
        serializeDocument(
          invalid([
            { id: 'g', name: 'G', visible: {}, workLayerId: 'layer-0' },
            { id: 'g', name: 'H', visible: {}, workLayerId: 'layer-0' },
          ]) as unknown as SnapCadDocument,
        ),
      ),
    ).toThrow('Duplicate layer group id');
  });

  it('rejects layer and layer group names with line breaks', () => {
    // A raw newline in a name would corrupt the line-based DXF export.
    const parseWith = (override: Record<string, unknown>) => () =>
      parseDocument(JSON.stringify({ ...sample, ...override }));
    for (const name of ['Bad\n0\nEOF\nname', 'Bad\rname']) {
      expect(parseWith({ layers: [{ ...sample.layers[0]!, name }] })).toThrow(
        'invalid layer',
      );
      expect(
        parseWith({
          layerGroups: [{ id: 'g', name, visible: {}, workLayerId: 'layer-0' }],
        }),
      ).toThrow('invalid layer group');
    }
  });

  it('round trips drawing settings and rejects invalid values', () => {
    const document: SnapCadDocument = {
      ...sample,
      drawingSettings: {
        gridSpacing: 5,
        gridColor: '#abcdef',
        gridSubdivisions: 4,
        hitRadiusPx: 4,
        dimensionLeadingZeros: false,
        dimensionTrailingZeros: false,
        dimensionFractionDenominator: 16,
        percentPoint: 25,
        snapFilter: { endpoint: false, grid: false },
        baseAngles: '0;45;90',
        additionalAngles: '30;-30',
        defaultLayerStyle: {
          color: '#abcdef',
          lineWidth: 0.8,
          lineStyle: 'dashed',
        },
      },
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...document,
        drawingSettings: { ...document.drawingSettings!, gridSpacing: -1 },
      }),
    ).toThrow('invalid drawing settings');
    for (const dimensionFractionDenominator of [0, 1.5, 257, '16']) {
      expect(() =>
        serializeDocument({
          ...document,
          drawingSettings: {
            ...document.drawingSettings!,
            dimensionFractionDenominator,
          },
        } as unknown as SnapCadDocument),
      ).toThrow('invalid drawing settings');
    }
    for (const key of [
      'dimensionLeadingZeros',
      'dimensionTrailingZeros',
    ] as const) {
      expect(() =>
        serializeDocument({
          ...document,
          drawingSettings: { ...document.drawingSettings!, [key]: 'yes' },
        } as unknown as SnapCadDocument),
      ).toThrow('invalid drawing settings');
    }
    for (const hitRadiusPx of [0, 100]) {
      const boundary = {
        ...document,
        drawingSettings: { ...document.drawingSettings!, hitRadiusPx },
      };
      expect(parseDocument(serializeDocument(boundary))).toEqual(boundary);
    }
    for (const hitRadiusPx of [
      -1,
      101,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(() =>
        serializeDocument({
          ...document,
          drawingSettings: { ...document.drawingSettings!, hitRadiusPx },
        }),
      ).toThrow('invalid drawing settings');
    }
    expect(() =>
      serializeDocument({
        ...document,
        drawingSettings: {
          ...document.drawingSettings!,
          hitRadiusPx: '12',
        },
      } as unknown as SnapCadDocument),
    ).toThrow('invalid drawing settings');
    for (const gridSubdivisions of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '4',
    ]) {
      expect(() =>
        serializeDocument({
          ...document,
          drawingSettings: {
            ...document.drawingSettings!,
            gridSubdivisions,
          },
        } as unknown as SnapCadDocument),
      ).toThrow('invalid drawing settings');
    }
    for (const gridColor of ['red', '#fff', 42, null]) {
      expect(() =>
        serializeDocument({
          ...document,
          drawingSettings: {
            ...document.drawingSettings!,
            gridColor,
          },
        } as unknown as SnapCadDocument),
      ).toThrow('invalid drawing settings');
    }
    const legacy = {
      ...document,
      drawingSettings: { ...document.drawingSettings! },
    };
    delete legacy.drawingSettings.gridColor;
    delete legacy.drawingSettings.gridSubdivisions;
    expect(parseDocument(serializeDocument(legacy))).toEqual(legacy);
    expect(() =>
      serializeDocument({
        ...document,
        drawingSettings: {
          ...document.drawingSettings!,
          snapFilter: { bogus: true },
        },
      } as unknown as SnapCadDocument),
    ).toThrow('invalid snap filter');
  });

  it('round trips hatch entities', () => {
    const document: SnapCadDocument = {
      ...sample,
      hatches: [
        {
          id: 'hatch',
          type: 'hatch',
          kind: 'pattern',
          pattern: 'lines-45',
          spacing: 2,
          angle: Math.PI / 4,
          layerId: 'layer-0',
          boundaries: ['circle'],
          groupId: 'g1',
          color: '#123456',
          lineWidth: 0.5,
          lineStyle: 'dashed',
        },
      ],
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
  });

  it('round trips text annotations and rejects invalid content', () => {
    const text: TextEntityData = {
      id: 'label',
      type: 'text',
      layerId: 'layer-0',
      position: { x: 4, y: 5 },
      text: 'Living room',
      height: 3,
      rotation: 0.25,
      color: '#ff0000',
    };
    const document: SnapCadDocument = { ...sample, texts: [text] };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(parseDocument(serializeDocument(sample)).texts).toBeUndefined();

    const parseTexts = (texts: unknown) => () =>
      parseDocument(JSON.stringify({ ...sample, texts }));
    for (const invalid of [
      { ...text, text: '' },
      { ...text, text: '   ' },
      { ...text, text: 'two\nlines' },
      { ...text, height: 0 },
      { ...text, height: Number.POSITIVE_INFINITY },
      { ...text, rotation: Number.NaN },
      { ...text, position: { x: 0, y: Number.NaN } },
    ])
      expect(parseTexts([invalid])).toThrow('invalid content');
    expect(parseTexts([{ ...text, layerId: 'missing' }])).toThrow(
      'invalid text or layer reference',
    );
    expect(parseTexts([{ ...text, lineWidth: 'wide' }])).toThrow(
      'invalid text or layer reference',
    );
    expect(parseTexts([text, text])).toThrow('invalid text or layer reference');
    expect(parseTexts('no-array')).toThrow('texts must be an array');
  });

  it('round trips hatches bounded by a loop of lines and rejects open chains', () => {
    const lines: LineEntityData[] = [
      {
        id: 'a',
        type: 'line',
        layerId: 'layer-0',
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
      },
      {
        id: 'b',
        type: 'line',
        layerId: 'layer-0',
        start: { x: 10, y: 0 },
        end: { x: 10, y: 10 },
      },
      {
        id: 'c',
        type: 'line',
        layerId: 'layer-0',
        start: { x: 10, y: 10 },
        end: { x: 0, y: 10 },
      },
      {
        id: 'd',
        type: 'line',
        layerId: 'layer-0',
        start: { x: 0, y: 10 },
        end: { x: 0, y: 0 },
      },
    ];
    const hatch: HatchEntityData = {
      id: 'hatch',
      type: 'hatch',
      kind: 'solid',
      pattern: 'solid',
      spacing: 1,
      angle: 0,
      layerId: 'layer-0',
      boundaries: ['a', 'b', 'c', 'd'],
    };
    const document: SnapCadDocument = {
      ...sample,
      entities: lines,
      hatches: [hatch],
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);

    // An open chain of boundaries is invalid, like a missing boundary.
    expect(() =>
      parseDocument(
        JSON.stringify({
          ...document,
          hatches: [{ ...hatch, boundaries: ['a', 'b', 'c'] }],
        }),
      ),
    ).toThrow('invalid hatch boundaries');
    expect(() =>
      parseDocument(
        JSON.stringify({
          ...document,
          hatches: [{ ...hatch, boundaries: ['a', 'missing', 'c', 'd'] }],
        }),
      ),
    ).toThrow('invalid hatch boundaries');
  });

  it('refuses hatches with invalid style fields', () => {
    const document = {
      ...sample,
      hatches: [
        {
          id: 'hatch',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          layerId: 'layer-0',
          boundaries: ['circle'],
          lineWidth: 'abc',
        },
      ],
    };
    expect(() => parseDocument(JSON.stringify(document))).toThrow(
      'invalid hatch or layer reference',
    );
  });

  it('accepts all document units and rejects unknown ones', () => {
    for (const units of ['mm', 'cm', 'm', 'inch'] as const) {
      const document: SnapCadDocument = { ...sample, units };
      expect(parseDocument(serializeDocument(document)).units).toBe(units);
    }
    expect(() =>
      serializeDocument({
        ...sample,
        units: 'yd',
      } as unknown as SnapCadDocument),
    ).toThrow('Document units');
  });

  it('rejects invalid formats and unresolved active layers', () => {
    expect(() => parseDocument('{')).toThrow('not valid JSON');
    expect(() =>
      serializeDocument({
        ...sample,
        format: 'other',
      } as unknown as SnapCadDocument),
    ).toThrow('Unsupported document format');
    expect(() =>
      serializeDocument({ ...sample, activeLayerId: 'missing' }),
    ).toThrow('Active layer');
    const malformed = {
      ...sample,
      entities: [{ id: 'bad-line', type: 'line', layerId: 'layer-0' }],
    };
    expect(() =>
      serializeDocument(malformed as unknown as SnapCadDocument),
    ).toThrow('invalid geometry');
  });

  it('round trips entity locks and rejects invalid lock values', () => {
    const document: SnapCadDocument = {
      ...sample,
      entities: sample.entities.map((entity, index) =>
        index === 0 ? { ...entity, locked: true } : entity,
      ),
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...sample,
        entities: [{ ...sample.entities[0]!, locked: 'yes' }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid entity styling');
  });

  it('round trips dimension and hatch locks and rejects invalid lock values', () => {
    const document: SnapCadDocument = {
      ...sample,
      dimensions: sample.dimensions.map((dimension) => ({
        ...dimension,
        locked: true,
      })),
      hatches: [
        {
          id: 'hatch',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          layerId: 'layer-0',
          boundaries: ['circle'],
          locked: true,
        },
      ],
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...sample,
        dimensions: [{ ...sample.dimensions[0]!, locked: 'yes' }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid dimension or layer reference');
    expect(() =>
      serializeDocument({
        ...sample,
        hatches: [
          {
            id: 'hatch',
            type: 'hatch',
            kind: 'solid',
            pattern: 'solid',
            spacing: 1,
            angle: 0,
            layerId: 'layer-0',
            boundaries: ['circle'],
            locked: 1,
          },
        ],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid hatch or layer reference');
  });

  it('round trips the infinite construction flag and rejects invalid values', () => {
    const line: LineEntityData = {
      id: 'line',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 },
      infiniteConstruction: true,
    };
    const document: SnapCadDocument = { ...sample, entities: [line] };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...sample,
        entities: [{ ...line, infiniteConstruction: 'yes' }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid geometry');
  });

  it('round trips arrowheads and rejects invalid arrowhead values', () => {
    const line: LineEntityData = {
      id: 'line',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 },
      arrowStart: true,
      arrowEnd: true,
      arrowWidth: 3,
    };
    const arc: ArcEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 7, y: 8 },
      radius: 3,
      startAngle: 0,
      endAngle: Math.PI,
      arrowEnd: true,
      arrowWidth: 2,
    };
    const document: SnapCadDocument = { ...sample, entities: [line, arc] };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...sample,
        entities: [{ ...line, arrowStart: 'yes' }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid geometry');
    expect(() =>
      serializeDocument({
        ...sample,
        entities: [{ ...arc, arrowEnd: 1 }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid geometry');
    expect(() =>
      serializeDocument({
        ...sample,
        entities: [{ ...line, arrowWidth: 0 }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid geometry');
    expect(() =>
      serializeDocument({
        ...sample,
        entities: [{ ...line, arrowWidth: -2 }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid geometry');
  });

  it('rejects individually locked smart walls', () => {
    const document = {
      ...sample,
      entities: [
        {
          id: 'wall',
          type: 'polyline',
          layerId: 'layer-0',
          vertices: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 2 },
            { x: 0, y: 2 },
          ],
          closed: true,
          wallThickness: 2,
          locked: true,
        },
      ],
    };
    expect(() => serializeDocument(document as SnapCadDocument)).toThrow(
      'invalid geometry',
    );
  });

  it('validates smart-wall source offset lengths', () => {
    const wall = {
      id: 'wall',
      type: 'polyline',
      layerId: 'layer-0',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 2 },
        { x: 0, y: 2 },
      ],
      closed: true,
      wallThickness: 2,
      wallSources: [
        {
          id: 'source',
          axisStart: { x: 0, y: 0 },
          axisEnd: { x: 10, y: 0 },
          offset: { x: 0, y: 2 },
        },
      ],
    } satisfies SnapCadDocument['entities'][number];
    const document: SnapCadDocument = { ...sample, entities: [wall] };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...document,
        entities: [
          {
            ...wall,
            wallSources: [{ ...wall.wallSources[0]!, offset: { x: 0, y: 99 } }],
          },
        ],
      }),
    ).toThrow('invalid geometry');
  });

  it('rejects unsupported hatch boundary references', () => {
    for (const boundary of ['line', 'polyline', 'arc', 'missing']) {
      const document: SnapCadDocument = {
        ...sample,
        hatches: [
          {
            id: 'hatch',
            type: 'hatch',
            kind: 'solid',
            pattern: 'solid',
            spacing: 1,
            angle: 0,
            layerId: 'layer-0',
            boundaries: [boundary],
          },
        ],
      };
      expect(() => serializeDocument(document)).toThrow(
        'invalid hatch boundaries',
      );
    }
  });

  it('rejects arcs whose start and end angles coincide (zero sweep)', () => {
    const degenerate = (endAngle: number) =>
      serializeDocument({
        ...sample,
        entities: [
          {
            id: 'arc',
            type: 'arc',
            layerId: 'layer-0',
            center: { x: 0, y: 0 },
            radius: 1,
            startAngle: 0,
            endAngle,
          },
        ],
      } as unknown as SnapCadDocument);
    expect(() => degenerate(0)).toThrow('invalid geometry');
    expect(() => degenerate(2 * Math.PI)).toThrow('invalid geometry');
    expect(() => degenerate(-2 * Math.PI)).toThrow('invalid geometry');
    // A nearly full circle is a valid, visible arc.
    expect(() => degenerate(2 * Math.PI - 0.001)).not.toThrow();
  });
});

describe('ASCII DXF interchange', () => {
  it('warns when exporting layer groups', () => {
    const warnings: string[] = [];
    exportDxf(
      {
        ...sample,
        layerGroups: [
          {
            id: 'group-1',
            name: 'Group 1',
            visible: { 'layer-0': true },
            workLayerId: 'layer-0',
          },
        ],
      },
      (message) => warnings.push(message),
    );
    expect(warnings.some((message) => message.includes('layer groups'))).toBe(
      true,
    );
  });

  it('exports and imports supported geometry with layer names', () => {
    const imported = importDxf(exportDxf(sample));
    expect(imported.layers.map((layer) => layer.name)).toEqual(['Layer 0']);
    expect(imported.entities.map((entity) => entity.type)).toEqual([
      'line',
      'circle',
      'arc',
      'polyline',
    ]);
    expect(imported.entities[0]).toMatchObject({
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 },
    });
    expect(imported.entities[1]).toMatchObject({
      center: { x: 5, y: 6 },
      radius: 2,
    });
    expect(imported.dimensions).toHaveLength(1);
    expect(imported.dimensions[0]).toMatchObject({
      type: 'dimension_linear',
      anchor1: { fallbackPoint: { x: 1, y: 2 } },
    });
    // The measured value stays associative instead of becoming fixed text.
    expect(imported.dimensions[0]).not.toHaveProperty('textOverride');
  });

  it('round trips layer color and line style via DXF', () => {
    const document: SnapCadDocument = {
      ...sample,
      layers: [
        {
          id: 'layer-0',
          name: 'Layer 0',
          color: '#123456',
          lineWidth: 1,
          lineStyle: 'center',
          visible: true,
          locked: false,
        },
        {
          id: 'dim-layer',
          name: 'Dimensions',
          color: '#7fa8c9',
          lineWidth: 0.8,
          lineStyle: 'hidden',
          visible: true,
          locked: false,
        },
      ],
      entities: [
        {
          id: 'line',
          type: 'line',
          layerId: 'layer-0',
          start: { x: 1, y: 2 },
          end: { x: 3, y: 4 },
        },
      ],
      dimensions: [],
    };
    const imported = importDxf(exportDxf(document));
    expect(
      imported.layers.find((layer) => layer.name === 'Layer 0'),
    ).toMatchObject({ color: '#123456', lineStyle: 'center' });
    expect(
      imported.layers.find((layer) => layer.name === 'Dimensions'),
    ).toMatchObject({ color: '#7fa8c9', lineStyle: 'hidden' });
  });

  it('preserves the path of clockwise arcs by reversing DXF start and end angles', () => {
    const clockwise: SnapCadDocument = {
      ...sample,
      entities: [
        {
          id: 'cw',
          type: 'arc',
          layerId: 'layer-0',
          center: { x: 0, y: 0 },
          radius: 5,
          startAngle: Math.PI / 2,
          endAngle: 0,
          counterClockwise: false,
        },
      ],
      dimensions: [],
    };
    const imported = importDxf(exportDxf(clockwise));
    expect(imported.entities[0]).toMatchObject({
      type: 'arc',
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    });
  });

  it('does not leak the next DXF record name into a nameless LAYER entry', () => {
    const dxf = [
      '0',
      'SECTION',
      '2',
      'TABLES',
      '0',
      'TABLE',
      '2',
      'LAYER',
      '0',
      'LAYER',
      '70',
      '0',
      '0',
      'LAYER',
      '2',
      'Walls',
      '0',
      'ENDTAB',
      '0',
      'ENDSEC',
      '0',
      'EOF',
    ].join('\n');
    expect(importDxf(dxf).layers.map((layer) => layer.name)).toEqual(['Walls']);
  });
});

describe('center line dimension serialization', () => {
  const centerLine = {
    id: 'dim-cl',
    type: 'dimension_centerLine',
    layerId: 'layer-0',
    targetEntityId: 'circle',
    overlap: 3,
    lineStyle: 'center',
  } as const;

  it('round trips and rejects invalid overlap or target refs', () => {
    const document: SnapCadDocument = {
      ...sample,
      dimensions: [...sample.dimensions, centerLine],
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...document,
        dimensions: [{ ...centerLine, overlap: -1 }],
      }),
    ).toThrow('invalid geometry');
    expect(() =>
      serializeDocument({
        ...document,
        dimensions: [{ ...centerLine, targetEntityId: '' }],
      }),
    ).toThrow('invalid geometry');
    expect(() =>
      serializeDocument({
        ...document,
        dimensions: [{ ...centerLine, threadSymbol: 'yes' }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid geometry');
  });

  it('round trips the thread symbol flag', () => {
    const document: SnapCadDocument = {
      ...sample,
      dimensions: [{ ...centerLine, threadSymbol: true }],
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
  });
});

describe('radial dimension serialization', () => {
  const radial = {
    id: 'dim-r',
    type: 'dimension_radial',
    layerId: 'layer-0',
    mode: 'radius',
    targetEntityId: 'circle',
    leaderAngle: 0,
    leaderLength: 4,
  } as const;

  it('round trips the arrow-inside flag and rejects invalid values', () => {
    const document: SnapCadDocument = {
      ...sample,
      dimensions: [{ ...radial, arrowInside: true }],
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...document,
        dimensions: [{ ...radial, arrowInside: 'yes' }],
      } as unknown as SnapCadDocument),
    ).toThrow('invalid geometry');
  });
});

describe('balloon dimension serialization', () => {
  const balloon = {
    id: 'dim-b',
    type: 'dimension_balloon',
    layerId: 'layer-0',
    anchor: {
      entityId: 'line',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 1, y: 2 },
    },
    balloonPoint: { x: 10, y: 20 },
    text: '7',
    width: 10,
  } as const;

  it('round trips and rejects invalid width or anchor', () => {
    const document: SnapCadDocument = {
      ...sample,
      dimensions: [...sample.dimensions, balloon],
    };
    expect(parseDocument(serializeDocument(document))).toEqual(document);
    expect(() =>
      serializeDocument({
        ...document,
        dimensions: [{ ...balloon, width: 0 }],
      }),
    ).toThrow('invalid geometry');
    expect(() =>
      serializeDocument({
        ...document,
        dimensions: [{ ...balloon, text: 7 as unknown as string }],
      }),
    ).toThrow('invalid geometry');
  });
});
