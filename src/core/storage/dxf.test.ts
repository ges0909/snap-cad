import { describe, expect, it } from 'vitest';
import { exportDxf, importDxf, type DxfExportWarningCode } from './dxf';
import { resolveDimension } from '../entities/dimensions';
import type { AlignedDimensionData, ScattoCadDocument } from './DocumentSchema';

function dimensionDxf(groups: Array<[number, string]>): string {
  return [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    '4',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
    '0',
    'DIMENSION',
    ...groups.flatMap(([code, value]) => [String(code), value]),
    '0',
    'ENDSEC',
    '0',
    'EOF',
  ].join('\n');
}

// Wraps entity lines in a minimal DXF file with explicit mm units, so tests
// that count warnings are not affected by the unitless-file warning.
function entitiesDxf(entityLines: string[]): string {
  return [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    '4',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
    ...entityLines,
    '0',
    'ENDSEC',
    '0',
    'EOF',
  ].join('\n');
}

// Two-vertex polyline with a bulge on each stored segment. Closed input also
// assigns the bulge to the closing last-to-first segment.
function bulgePolyline(bulge: number, closed = false): string[] {
  return [
    '0',
    'LWPOLYLINE',
    '8',
    '0',
    '90',
    '2',
    '70',
    closed ? '1' : '0',
    '10',
    '0',
    '20',
    '0',
    '42',
    String(bulge),
    '10',
    '10',
    '20',
    '0',
    ...(closed ? ['42', String(bulge)] : []),
  ];
}

// Wraps LAYER table entries in a minimal DXF file with explicit mm units.
function layerDxf(layerLines: string[]): string {
  return [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    '4',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'TABLES',
    '0',
    'TABLE',
    '2',
    'LAYER',
    '70',
    '1',
    ...layerLines,
    '0',
    'ENDTAB',
    '0',
    'ENDSEC',
    '0',
    'EOF',
  ].join('\n');
}

const layer: ScattoCadDocument['layers'][number] = {
  id: 'layer-0',
  name: 'Layer 0',
  color: '#123456',
  lineWidth: 1,
  lineStyle: 'solid',
  visible: true,
  locked: false,
};

function linearDocument(
  dimensions: ScattoCadDocument['dimensions'],
): ScattoCadDocument {
  return {
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: layer.id,
    layers: [layer],
    entities: [],
    dimensions,
  };
}

function asAligned(
  dimension: ScattoCadDocument['dimensions'][number],
): AlignedDimensionData {
  if (dimension.type !== 'dimension_aligned')
    throw new Error(`expected aligned dimension, got ${dimension.type}`);
  return dimension;
}

describe('DXF dimension import', () => {
  it('computes the signed perpendicular offset of an aligned dimension, not the Euclidean text distance', () => {
    // Anchors on the X axis, text point shifted both along (3) and perpendicular (2) to the anchor line.
    const imported = importDxf(
      dimensionDxf([
        [70, '1'],
        [13, '0'],
        [23, '0'],
        [14, '4'],
        [24, '0'],
        [10, '3'],
        [20, '2'],
      ]),
    );
    expect(asAligned(imported.dimensions[0]!).offsetDistance).toBeCloseTo(2);
    const [offsetA, offsetB] = resolveDimension(
      imported.dimensions[0]!,
      imported,
    ).segments[2]!;
    expect(offsetA.x).toBeCloseTo(0);
    expect(offsetA.y).toBeCloseTo(2);
    expect(offsetB.x).toBeCloseTo(4);
    expect(offsetB.y).toBeCloseTo(2);
  });

  it('keeps the sign of the aligned offset when the text point is on the opposite side', () => {
    const imported = importDxf(
      dimensionDxf([
        [70, '1'],
        [13, '0'],
        [23, '0'],
        [14, '4'],
        [24, '0'],
        [10, '3'],
        [20, '-2'],
      ]),
    );
    expect(asAligned(imported.dimensions[0]!).offsetDistance).toBeCloseTo(-2);
  });

  it('computes the perpendicular offset of a slanted aligned dimension', () => {
    // Anchor direction (3,4)/5, perpendicular (-0.8,0.6); text point (-2.5,5) has perpendicular component 5.
    const imported = importDxf(
      dimensionDxf([
        [70, '1'],
        [13, '0'],
        [23, '0'],
        [14, '3'],
        [24, '4'],
        [10, '-2.5'],
        [20, '5'],
      ]),
    );
    expect(asAligned(imported.dimensions[0]!).offsetDistance).toBeCloseTo(5);
  });

  it('derives linear orientation and offset from group 50 instead of the anchor delta', () => {
    // Vertical anchor delta, but group 50 = 0 declares a horizontal dimension line.
    const imported = importDxf(
      dimensionDxf([
        [70, '0'],
        [13, '0'],
        [23, '0'],
        [14, '0'],
        [24, '4'],
        [10, '3'],
        [20, '2'],
        [50, '0'],
      ]),
    );
    expect(imported.dimensions[0]).toMatchObject({
      type: 'dimension_linear',
      orientation: 'horizontal',
      offsetDistance: 2,
    });
  });

  it('derives a vertical linear dimension from group 50 = 90', () => {
    const imported = importDxf(
      dimensionDxf([
        [70, '0'],
        [13, '0'],
        [23, '0'],
        [14, '4'],
        [24, '0'],
        [10, '3'],
        [20, '2'],
        [50, '90'],
      ]),
    );
    expect(imported.dimensions[0]).toMatchObject({
      type: 'dimension_linear',
      orientation: 'vertical',
      offsetDistance: 3,
    });
  });

  it('treats group 50 angles modulo 180 degrees', () => {
    const imported = importDxf(
      dimensionDxf([
        [70, '0'],
        [13, '0'],
        [23, '0'],
        [14, '4'],
        [24, '0'],
        [10, '3'],
        [20, '2'],
        [50, '270'],
      ]),
    );
    expect(imported.dimensions[0]).toMatchObject({
      type: 'dimension_linear',
      orientation: 'vertical',
    });
  });

  it('treats empty and non-finite group 50 values as missing', () => {
    for (const value of ['', 'not-a-number', 'Infinity']) {
      const imported = importDxf(
        dimensionDxf([
          [70, '0'],
          [13, '0'],
          [23, '0'],
          [14, '0'],
          [24, '4'],
          [10, '3'],
          [20, '2'],
          [50, value],
        ]),
      );
      expect(imported.dimensions[0]).toMatchObject({
        type: 'dimension_linear',
        orientation: 'vertical',
        offsetDistance: 3,
      });
    }
  });

  it('falls back to the anchor delta when group 50 is missing or not axis-aligned', () => {
    const horizontal = importDxf(
      dimensionDxf([
        [70, '0'],
        [13, '0'],
        [23, '0'],
        [14, '4'],
        [24, '0'],
        [10, '2'],
        [20, '3'],
      ]),
    );
    expect(horizontal.dimensions[0]).toMatchObject({
      type: 'dimension_linear',
      orientation: 'horizontal',
      offsetDistance: 3,
    });
    const skewed = importDxf(
      dimensionDxf([
        [70, '0'],
        [13, '0'],
        [23, '0'],
        [14, '0'],
        [24, '4'],
        [10, '3'],
        [20, '2'],
        [50, '45'],
      ]),
    );
    expect(skewed.dimensions[0]).toMatchObject({
      type: 'dimension_linear',
      orientation: 'vertical',
      offsetDistance: 3,
    });
  });
});

describe('DXF dimension export', () => {
  it('writes group 50 rotation for linear dimensions', () => {
    const dxf = exportDxf(
      linearDocument([
        {
          id: 'dim-h',
          type: 'dimension_linear',
          layerId: layer.id,
          orientation: 'horizontal',
          offsetDistance: 3,
          anchor1: {
            entityId: '',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 0, y: 0 },
          },
          anchor2: {
            entityId: '',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 4, y: 0 },
          },
        },
        {
          id: 'dim-v',
          type: 'dimension_linear',
          layerId: layer.id,
          orientation: 'vertical',
          offsetDistance: 5,
          anchor1: {
            entityId: '',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 0, y: 0 },
          },
          anchor2: {
            entityId: '',
            anchorType: 'endpoint_start',
            fallbackPoint: { x: 0, y: 4 },
          },
        },
      ]),
    );
    expect(dxf).toMatch(/\n50\n0\n/);
    expect(dxf).toMatch(/\n50\n90\n/);
  });
});

describe('DXF dimension roundtrip', () => {
  it('preserves linear orientation/offset and aligned perpendicular offset', () => {
    const document = linearDocument([
      {
        id: 'dim-h',
        type: 'dimension_linear',
        layerId: layer.id,
        orientation: 'horizontal',
        offsetDistance: 3,
        anchor1: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 4, y: 0 },
        },
      },
      {
        id: 'dim-v',
        type: 'dimension_linear',
        layerId: layer.id,
        orientation: 'vertical',
        offsetDistance: 5,
        anchor1: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 4 },
        },
      },
      {
        id: 'dim-a',
        type: 'dimension_aligned',
        layerId: layer.id,
        offsetDistance: 5,
        anchor1: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 3, y: 4 },
        },
      },
    ]);
    const imported = importDxf(exportDxf(document));
    expect(imported.dimensions).toHaveLength(3);
    expect(imported.dimensions[0]).toMatchObject({
      type: 'dimension_linear',
      orientation: 'horizontal',
      offsetDistance: 3,
    });
    expect(imported.dimensions[1]).toMatchObject({
      type: 'dimension_linear',
      orientation: 'vertical',
      offsetDistance: 5,
    });
    expect(asAligned(imported.dimensions[2]!).offsetDistance).toBeCloseTo(5);
  });

  it('writes measured values and warns about custom dimension text on import', () => {
    const document = linearDocument([
      {
        id: 'dim',
        type: 'dimension_linear',
        layerId: layer.id,
        orientation: 'horizontal',
        offsetDistance: 3,
        anchor1: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 4, y: 0 },
        },
      },
    ]);
    expect(exportDxf(document)).toContain('\n1\n\n');

    const groups: Array<[number, string]> = [
      [70, '0'],
      [13, '0'],
      [23, '0'],
      [14, '4'],
      [24, '0'],
      [10, '2'],
      [20, '3'],
    ];
    const warnings: string[] = [];
    const imported = importDxf(dimensionDxf([...groups, [1, '2x <>']]), () =>
      warnings.push('custom text'),
    );
    expect(warnings).toEqual(['custom text']);
    expect(imported.dimensions).toHaveLength(1);
    expect(resolveDimension(imported.dimensions[0]!, imported).text).toBe(
      '4.00',
    );

    importDxf(dimensionDxf([...groups, [1, '<>']]), () =>
      warnings.push('unexpected'),
    );
    expect(warnings).toEqual(['custom text']);
  });
});

describe('DXF import robustness', () => {
  it('skips angular and radial dimensions instead of aborting the import', () => {
    // Dimension type 2 (angular) and 3 (radial) carry no linear anchor groups.
    const angular = importDxf(dimensionDxf([[70, '2']]));
    expect(angular.dimensions).toHaveLength(0);
    const radial = importDxf(dimensionDxf([[70, '3']]));
    expect(radial.dimensions).toHaveLength(0);
  });

  it('still imports other entities when an unsupported dimension is present', () => {
    const imported = importDxf(
      [
        '0',
        'SECTION',
        '2',
        'ENTITIES',
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
        '0',
        'DIMENSION',
        '70',
        '2',
        '0',
        'ENDSEC',
        '0',
        'EOF',
      ].join('\n'),
    );
    expect(imported.entities.map((entity) => entity.type)).toEqual(['line']);
    expect(imported.dimensions).toHaveLength(0);
  });

  it('skips a linear dimension with missing required groups and warns instead of aborting', () => {
    let warnings = 0;
    const imported = importDxf(dimensionDxf([[70, '0']]), () => {
      warnings += 1;
    });
    expect(imported.dimensions).toHaveLength(0);
    expect(warnings).toBe(1);
  });

  it('skips degenerate arcs whose start and end angles coincide', () => {
    const imported = importDxf(
      [
        '0',
        'SECTION',
        '2',
        'ENTITIES',
        '0',
        'ARC',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '40',
        '5',
        '50',
        '0',
        '51',
        '360',
        '0',
        'ARC',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '40',
        '5',
        '50',
        '0',
        '51',
        '90',
        '0',
        'ENDSEC',
        '0',
        'EOF',
      ].join('\n'),
    );
    expect(imported.entities).toHaveLength(1);
    expect(imported.entities[0]).toMatchObject({
      type: 'arc',
      startAngle: 0,
      endAngle: Math.PI / 2,
    });
  });

  it('skips degenerate circles and arcs with a warning instead of aborting the import', () => {
    let warnings = 0;
    const imported = importDxf(
      entitiesDxf([
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
        // CIRCLE with radius 0
        '0',
        'CIRCLE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '40',
        '0',
        // ARC with a negative radius
        '0',
        'ARC',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '40',
        '-3',
        '50',
        '0',
        '51',
        '90',
        // second valid LINE
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '2',
        '20',
        '2',
        '11',
        '3',
        '21',
        '3',
      ]),
      () => {
        warnings += 1;
      },
    );
    expect(imported.entities.map((entity) => entity.type)).toEqual([
      'line',
      'line',
    ]);
    expect(warnings).toBe(2);
  });

  it('skips a radial dimension with a negative leader length instead of aborting the import', () => {
    let warnings = 0;
    const imported = importDxf(
      entitiesDxf([
        '0',
        'CIRCLE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '40',
        '5',
        // Radial dimension (type 4) on that circle with leader length -5.
        '0',
        'DIMENSION',
        '8',
        '0',
        '70',
        '4',
        '10',
        '0',
        '20',
        '0',
        '15',
        '5',
        '25',
        '0',
        '40',
        '-5',
      ]),
      () => {
        warnings += 1;
      },
    );
    expect(imported.entities).toHaveLength(1);
    expect(imported.dimensions).toHaveLength(0);
    expect(warnings).toBe(1);
  });

  it('skips recognized entities outside the ENTITIES section (BLOCKS) with a warning', () => {
    let warnings = 0;
    const imported = importDxf(
      [
        '0',
        'SECTION',
        '2',
        'HEADER',
        '9',
        '$INSUNITS',
        '70',
        '4',
        '0',
        'ENDSEC',
        '0',
        'SECTION',
        '2',
        'BLOCKS',
        '0',
        'BLOCK',
        '2',
        'BlockA',
        '70',
        '0',
        '10',
        '0',
        '20',
        '0',
        // Block-definition geometry must not become drawing content.
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '5',
        '21',
        '5',
        '0',
        'ENDBLK',
        '0',
        'ENDSEC',
        '0',
        'SECTION',
        '2',
        'ENTITIES',
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
        '0',
        'ENDSEC',
        '0',
        'EOF',
      ].join('\n'),
      () => {
        warnings += 1;
      },
    );
    expect(imported.entities).toHaveLength(1);
    expect(imported.entities[0]).toMatchObject({
      type: 'line',
      end: { x: 1, y: 1 },
    });
    expect(warnings).toBe(1);
  });

  it('still imports section-less minimal files', () => {
    const imported = importDxf(
      [
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
        '0',
        'EOF',
      ].join('\n'),
    );
    expect(imported.entities).toHaveLength(1);
  });
});

describe('DXF import warnings', () => {
  it('skips malformed entities (invalid numbers, missing groups) and imports the rest of the file', () => {
    let warnings = 0;
    const imported = importDxf(
      entitiesDxf([
        // LINE with a non-numeric X coordinate
        '0',
        'LINE',
        '8',
        '0',
        '10',
        'abc',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
        // CIRCLE missing the required radius group 40
        '0',
        'CIRCLE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        // valid LINE
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
      ]),
      () => {
        warnings += 1;
      },
    );
    expect(imported.entities.map((entity) => entity.type)).toEqual(['line']);
    expect(warnings).toBe(2);
  });

  it('warns when unsupported entity types are skipped in the entities section', () => {
    let warnings = 0;
    const imported = importDxf(
      entitiesDxf([
        '0',
        'MTEXT',
        '1',
        'Hello',
        '10',
        '0',
        '20',
        '0',
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
      ]),
      () => {
        warnings += 1;
      },
    );
    expect(imported.entities.map((entity) => entity.type)).toEqual(['line']);
    expect(warnings).toBe(1);
  });

  it('warns and skips TEXT with non-left alignment', () => {
    let warnings = 0;
    const imported = importDxf(
      entitiesDxf([
        '0',
        'TEXT',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '40',
        '5',
        '1',
        'Centered',
        '72',
        '1',
      ]),
      () => {
        warnings += 1;
      },
    );
    expect(imported.texts ?? []).toEqual([]);
    expect(warnings).toBe(1);
  });

  it('skips elliptical arcs but keeps explicit full ellipses', () => {
    let warnings = 0;
    const imported = importDxf(
      entitiesDxf([
        // Partial elliptical arc: importing it as a full ellipse would silently
        // add geometry that is not in the source file.
        '0',
        'ELLIPSE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '10',
        '21',
        '0',
        '40',
        '0.5',
        '41',
        '0',
        '42',
        String(Math.PI / 2),
        // An explicit complete sweep remains a valid full ellipse.
        '0',
        'ELLIPSE',
        '8',
        '0',
        '10',
        '20',
        '20',
        '0',
        '11',
        '10',
        '21',
        '0',
        '40',
        '0.5',
        '41',
        '0',
        '42',
        String(2 * Math.PI),
        '0',
        'LINE',
        '8',
        '0',
        '10',
        '0',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
      ]),
      () => {
        warnings += 1;
      },
    );
    expect(imported.entities.map((entity) => entity.type)).toEqual([
      'ellipse',
      'line',
    ]);
    expect(imported.entities[0]).toMatchObject({
      type: 'ellipse',
      center: { x: 20, y: 0 },
    });
    expect(warnings).toBe(1);
  });

  it('samples signed bulge arcs and warns about the approximation', () => {
    let warnings = 0;
    const imported = importDxf(
      entitiesDxf([
        // LWPOLYLINE with a single vertex: skipped.
        '0',
        'LWPOLYLINE',
        '8',
        '0',
        '90',
        '1',
        '70',
        '0',
        '10',
        '0',
        '20',
        '0',
        ...bulgePolyline(1),
        ...bulgePolyline(-1),
      ]),
      () => {
        warnings += 1;
      },
    );
    expect(imported.entities).toHaveLength(2);
    expect(warnings).toBe(3);
    const positive = imported.entities[0];
    const negative = imported.entities[1];
    if (positive?.type !== 'polyline' || negative?.type !== 'polyline')
      throw new Error('expected bulge polylines');
    expect(positive.vertices).toHaveLength(33);
    expect(negative.vertices).toHaveLength(33);
    expect(positive.vertices[0]).toEqual({ x: 0, y: 0 });
    expect(positive.vertices[16]!.x).toBeCloseTo(5);
    expect(positive.vertices[16]!.y).toBeCloseTo(-5);
    expect(positive.vertices[32]).toEqual({ x: 10, y: 0 });
    expect(negative.vertices[16]!.x).toBeCloseTo(5);
    expect(negative.vertices[16]!.y).toBeCloseTo(5);
  });

  it('samples bulges greater than one as long arcs', () => {
    const imported = importDxf(
      entitiesDxf(bulgePolyline(Math.tan((3 * Math.PI) / 8))),
    );
    const polyline = imported.entities[0];
    if (polyline?.type !== 'polyline') throw new Error('expected polyline');
    expect(polyline.vertices).toHaveLength(49);
    expect(polyline.vertices[24]!.x).toBeCloseTo(5);
    expect(polyline.vertices[24]!.y).toBeCloseTo(-5 - 5 * Math.SQRT2);
    expect(polyline.vertices.at(-1)).toEqual({ x: 10, y: 0 });
  });

  it('samples the closing bulge without duplicating the first vertex', () => {
    let warnings = 0;
    const imported = importDxf(entitiesDxf(bulgePolyline(1, true)), () => {
      warnings += 1;
    });
    const polyline = imported.entities[0];
    if (polyline?.type !== 'polyline') throw new Error('expected polyline');
    expect(polyline.closed).toBe(true);
    expect(polyline.vertices).toHaveLength(64);
    expect(polyline.vertices[0]).toEqual({ x: 0, y: 0 });
    expect(polyline.vertices[16]!.x).toBeCloseTo(5);
    expect(polyline.vertices[16]!.y).toBeCloseTo(-5);
    expect(polyline.vertices[32]!.x).toBeCloseTo(10);
    expect(polyline.vertices[32]!.y).toBeCloseTo(0);
    expect(polyline.vertices[48]!.x).toBeCloseTo(5);
    expect(polyline.vertices[48]!.y).toBeCloseTo(5);
    expect(polyline.vertices.at(-1)).not.toEqual(polyline.vertices[0]);
    expect(warnings).toBe(1);
  });

  it('does not warn for structural DXF markers in a clean file', () => {
    let warnings = 0;
    importDxf(exportDxf(linearDocument([])), () => {
      warnings += 1;
    });
    expect(warnings).toBe(0);
  });

  it('warns when angular or radial dimensions are skipped', () => {
    for (const dimensionType of ['2', '3']) {
      let warnings = 0;
      const imported = importDxf(dimensionDxf([[70, dimensionType]]), () => {
        warnings += 1;
      });
      expect(imported.dimensions).toHaveLength(0);
      expect(warnings).toBe(1);
    }
  });

  it('reuses a single layer when entities reference the same layer name', () => {
    const imported = importDxf(
      entitiesDxf([
        '0',
        'LINE',
        '8',
        'Walls',
        '10',
        '0',
        '20',
        '0',
        '11',
        '1',
        '21',
        '1',
        '0',
        'LINE',
        '8',
        'walls',
        '10',
        '0',
        '20',
        '0',
        '11',
        '2',
        '21',
        '1',
      ]),
    );
    const walls = imported.layers.filter(
      (layer) => layer.name.toLowerCase() === 'walls',
    );
    expect(walls).toHaveLength(1);
    expect(imported.entities[0]!.layerId).toBe(walls[0]!.id);
    expect(imported.entities[1]!.layerId).toBe(walls[0]!.id);
  });
});

describe('DXF export warnings', () => {
  it('warns about hatches and unsupported dimensions instead of dropping them silently', () => {
    const warnings: string[] = [];
    const document: ScattoCadDocument = {
      ...linearDocument([
        {
          id: 'dim-r',
          type: 'dimension_radial',
          layerId: layer.id,
          mode: 'radius',
          targetEntityId: 'circle',
          leaderAngle: 0,
          leaderLength: 5,
        },
      ]),
      hatches: [
        {
          id: 'hatch-1',
          type: 'hatch',
          kind: 'pattern',
          pattern: 'lines-45',
          spacing: 2,
          angle: 0,
          layerId: layer.id,
          boundaries: [],
        },
      ],
    };
    const dxf = exportDxf(document, (message) => warnings.push(message));
    expect(dxf).toContain('EOF');
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('hatch');
    expect(warnings[1]).toContain('dim-r');
  });

  it('reports structured warning categories alongside detail messages', () => {
    const codes: DxfExportWarningCode[] = [];
    const messages: string[] = [];
    exportDxf(
      {
        ...linearDocument([]),
        entities: [
          {
            id: 'rectangle',
            type: 'rectangle',
            layerId: layer.id,
            origin: { x: 0, y: 0 },
            width: 2,
            height: 1,
          },
        ],
        texts: [
          {
            id: 'label',
            type: 'text',
            layerId: layer.id,
            position: { x: 1, y: 1 },
            text: 'Room',
            height: 2,
            locked: true,
          },
        ],
      },
      (message, code) => {
        messages.push(message);
        codes.push(code);
      },
    );
    expect(codes).toEqual(['text', 'rectangle']);
    expect(messages).toHaveLength(2);
  });

  it('exports without warnings when everything is supported', () => {
    const warnings: string[] = [];
    exportDxf(linearDocument([]), (message) => warnings.push(message));
    expect(warnings).toHaveLength(0);
  });

  it('warns and skips arc length dimensions', () => {
    const warnings: string[] = [];
    const document: ScattoCadDocument = {
      ...linearDocument([
        {
          id: 'dim-al',
          type: 'dimension_arcLength',
          layerId: layer.id,
          targetEntityId: 'arc',
          arcOffset: 3,
        },
      ]),
      entities: [
        {
          id: 'arc',
          type: 'arc',
          layerId: layer.id,
          center: { x: 0, y: 0 },
          radius: 5,
          startAngle: 0,
          endAngle: 1,
        },
      ],
    };
    const dxf = exportDxf(document, (message) => warnings.push(message));
    expect(dxf).toContain('EOF');
    expect(dxf).not.toContain('dim-al');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('dim-al');
  });

  it('warns about dropped arrowheads while still exporting the geometry', () => {
    const warnings: string[] = [];
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      entities: [
        {
          id: 'line',
          type: 'line',
          layerId: layer.id,
          start: { x: 0, y: 0 },
          end: { x: 10, y: 0 },
          arrowStart: true,
          arrowWidth: 2,
        },
        {
          id: 'arc',
          type: 'arc',
          layerId: layer.id,
          center: { x: 0, y: 0 },
          radius: 5,
          startAngle: 0,
          endAngle: 1,
          arrowEnd: true,
          arrowWidth: 2,
        },
      ],
    };
    const dxf = exportDxf(document, (message) => warnings.push(message));
    expect(dxf).toContain('LINE');
    expect(dxf).toContain('ARC');
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('arrowheads');
    expect(warnings[0]).toContain('line');
    expect(warnings[1]).toContain('arc');
  });
});

describe('DXF units', () => {
  it('exports and imports all document units', () => {
    for (const [units, code] of [
      ['mm', '4'],
      ['cm', '5'],
      ['m', '6'],
      ['inch', '1'],
    ] as const) {
      const document = { ...linearDocument([]), units };
      const dxf = exportDxf(document, () => {});
      expect(dxf).toContain(`$INSUNITS\n70\n${code}`);
      expect(importDxf(dxf).units).toBe(units);
    }
  });

  it('matches the $INSUNITS header case-insensitively', () => {
    const dxf = [
      '0',
      'SECTION',
      '2',
      'HEADER',
      '9',
      '$insunits',
      '70',
      '1',
      '0',
      'ENDSEC',
      '0',
      'EOF',
    ].join('\n');
    expect(importDxf(dxf).units).toBe('inch');
  });

  it('assumes millimeters with a warning when the file is unitless ($INSUNITS=0 or missing)', () => {
    const body = [
      '0',
      'SECTION',
      '2',
      'ENTITIES',
      '0',
      'LINE',
      '8',
      '0',
      '10',
      '0',
      '20',
      '0',
      '11',
      '1',
      '21',
      '1',
      '0',
      'ENDSEC',
      '0',
      'EOF',
    ];
    const headers: string[][] = [
      [], // no $INSUNITS header at all
      [
        '0',
        'SECTION',
        '2',
        'HEADER',
        '9',
        '$INSUNITS',
        '70',
        '0',
        '0',
        'ENDSEC',
      ],
    ];
    for (const header of headers) {
      let warnings = 0;
      const imported = importDxf([...header, ...body].join('\n'), () => {
        warnings += 1;
      });
      expect(imported.units).toBe('mm');
      expect(imported.entities).toHaveLength(1);
      expect(warnings).toBe(1);
    }
  });

  it('still throws for genuinely unsupported $INSUNITS values', () => {
    for (const value of ['2', 'abc']) {
      const dxf = [
        '0',
        'SECTION',
        '2',
        'HEADER',
        '9',
        '$INSUNITS',
        '70',
        value,
        '0',
        'ENDSEC',
        '0',
        'EOF',
      ].join('\n');
      expect(() => importDxf(dxf)).toThrow('Unsupported DXF $INSUNITS');
    }
  });
});

describe('DXF truecolor', () => {
  // #123456 = 0x123456 = 1193046, #0000ff = 255.
  it('exports R2004 layer truecolor as group 420, never as group 42', () => {
    const dxf = exportDxf(linearDocument([]));
    expect(dxf).toContain('$ACADVER\n1\nAC1018\n');
    expect(dxf).toContain('\n420\n1193046\n');
    expect(dxf).not.toMatch(/\n42\n/);
  });

  it('round trips the layer color through export and import', () => {
    const imported = importDxf(exportDxf(linearDocument([])));
    expect(imported.layers[0]).toMatchObject({
      name: 'Layer 0',
      color: '#123456',
    });
  });

  it('imports legacy group 42 truecolor from older ScattoCAD files', () => {
    const imported = importDxf(
      layerDxf([
        '0',
        'LAYER',
        '2',
        'Legacy',
        '70',
        '0',
        '62',
        '7',
        '42',
        '255',
      ]),
    );
    expect(imported.layers[0]).toMatchObject({
      name: 'Legacy',
      color: '#0000ff',
    });
  });

  it('prefers group 420 over group 42 regardless of order', () => {
    for (const colorGroups of [
      ['42', '255', '420', '1193046'],
      ['420', '1193046', '42', '255'],
    ]) {
      const imported = importDxf(
        layerDxf([
          '0',
          'LAYER',
          '2',
          'Both',
          '70',
          '0',
          '62',
          '7',
          ...colorGroups,
        ]),
      );
      expect(imported.layers[0]).toMatchObject({
        name: 'Both',
        color: '#123456',
      });
    }
  });

  it('falls back when truecolor values are invalid or blank', () => {
    for (const invalid of ['99999999', '']) {
      const imported = importDxf(
        layerDxf([
          '0',
          'LAYER',
          '2',
          'Invalid420',
          '70',
          '0',
          '62',
          '7',
          '420',
          invalid,
          '42',
          '255',
        ]),
      );
      expect(imported.layers[0]).toMatchObject({
        name: 'Invalid420',
        color: '#0000ff',
      });
    }

    const imported = importDxf(
      layerDxf(['0', 'LAYER', '2', 'Blank42', '70', '0', '62', '7', '42', '']),
    );
    expect(imported.layers[0]).toMatchObject({
      name: 'Blank42',
      color: '#e2e8f0',
    });
  });
  it('warns instead of silently dropping ACI color indices', () => {
    for (const value of ['5', '-5', 'abc']) {
      let warnings = 0;
      const imported = importDxf(
        layerDxf(['0', 'LAYER', '2', 'ACI', '70', '0', '62', value]),
        () => warnings++,
      );
      expect(imported.layers[0]!.color).toBe('#e2e8f0');
      expect(warnings).toBe(1);
      if (value === '-5') expect(imported.layers[0]!.visible).toBe(false);
    }
    let warnings = 0;
    importDxf(
      layerDxf(['0', 'LAYER', '2', 'ByBlock', '70', '0', '62', '0']),
      () => warnings++,
    );
    expect(warnings).toBe(0);
  });
});

describe('DXF layer state and line weight', () => {
  it('round trips visibility, lock and line width', () => {
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      layers: [
        layer,
        {
          ...layer,
          id: 'layer-1',
          name: 'Off and locked',
          visible: false,
          locked: true,
          lineWidth: 2,
        },
      ],
    };
    const dxf = exportDxf(document);
    expect(dxf).toContain('\n70\n5\n62\n7\n6\nCONTINUOUS\n370\n200\n');
    const imported = importDxf(dxf);
    expect(imported.layers).toHaveLength(2);
    expect(imported.layers[0]).toMatchObject({
      visible: true,
      locked: false,
      lineWidth: 1,
    });
    expect(imported.layers[1]).toMatchObject({
      name: 'Off and locked',
      visible: false,
      locked: true,
      lineWidth: 2,
    });
  });

  it('round trips duplicate native layer names without merging entities or styles', () => {
    const first: ScattoCadDocument['layers'][number] = {
      ...layer,
      id: 'layer-a',
      name: 'Shared',
      color: '#111111',
      lineWidth: 1,
      lineStyle: 'solid',
    };
    const second: ScattoCadDocument['layers'][number] = {
      ...layer,
      id: 'layer-b',
      name: 'shared',
      color: '#222222',
      lineWidth: 2,
      lineStyle: 'dashed',
      visible: false,
      locked: true,
    };
    const dimension = (
      id: string,
      layerId: string,
    ): ScattoCadDocument['dimensions'][number] => ({
      id,
      type: 'dimension_linear',
      layerId,
      orientation: 'horizontal',
      offsetDistance: 3,
      anchor1: {
        entityId: '',
        anchorType: 'endpoint_start',
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: '',
        anchorType: 'endpoint_start',
        fallbackPoint: { x: 4, y: 0 },
      },
    });
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      activeLayerId: first.id,
      layers: [first, second],
      entities: [
        {
          id: 'line-a',
          type: 'line',
          layerId: first.id,
          start: { x: 0, y: 0 },
          end: { x: 1, y: 1 },
        },
        {
          id: 'line-b',
          type: 'line',
          layerId: second.id,
          start: { x: 2, y: 2 },
          end: { x: 3, y: 3 },
        },
      ],
      dimensions: [dimension('dim-a', first.id), dimension('dim-b', second.id)],
      texts: [
        {
          id: 'text-a',
          type: 'text',
          layerId: first.id,
          position: { x: 0, y: 0 },
          text: 'First',
          height: 5,
        },
        {
          id: 'text-b',
          type: 'text',
          layerId: second.id,
          position: { x: 2, y: 2 },
          text: 'Second',
          height: 5,
        },
      ],
    };

    const imported = importDxf(exportDxf(document));
    expect(imported.layers.map((entry) => entry.name)).toEqual([
      'Shared',
      'shared (2)',
    ]);
    expect(imported.layers[0]).toMatchObject({
      color: '#111111',
      lineWidth: 1,
      lineStyle: 'solid',
      visible: true,
      locked: false,
    });
    expect(imported.layers[1]).toMatchObject({
      color: '#222222',
      lineWidth: 2,
      lineStyle: 'dashed',
      visible: false,
      locked: true,
    });
    const layerIds = imported.layers.map((entry) => entry.id);
    expect(imported.entities.map((entity) => entity.layerId)).toEqual(layerIds);
    expect(imported.dimensions.map((entry) => entry.layerId)).toEqual(layerIds);
    expect(imported.texts?.map((entry) => entry.layerId)).toEqual(layerIds);
  });

  it('defines and round trips every layer linetype', () => {
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      layers: [
        layer,
        { ...layer, id: 'layer-1', name: 'Dashed', lineStyle: 'dashed' },
        { ...layer, id: 'layer-2', name: 'Center', lineStyle: 'center' },
        { ...layer, id: 'layer-3', name: 'Hidden', lineStyle: 'hidden' },
      ],
    };
    const dxf = exportDxf(document);
    expect(dxf).toContain('\n2\nLTYPE\n70\n4\n');
    for (const name of ['CONTINUOUS', 'DASHED', 'CENTER', 'HIDDEN'])
      expect(dxf).toContain(`\n0\nLTYPE\n2\n${name}\n`);
    expect(importDxf(dxf).layers.map((entry) => entry.lineStyle)).toEqual([
      'solid',
      'dashed',
      'center',
      'hidden',
    ]);
  });

  it('imports frozen and locked flags independently of a negative color index', () => {
    const flagged = importDxf(
      layerDxf(['0', 'LAYER', '2', 'Flagged', '70', '5', '62', '7']),
    );
    expect(flagged.layers[0]).toMatchObject({
      visible: false,
      locked: true,
    });
    const negative = importDxf(
      layerDxf(['0', 'LAYER', '2', 'Off', '70', '0', '62', '-7']),
    );
    expect(negative.layers[0]).toMatchObject({
      visible: false,
      locked: false,
    });
  });

  it('converts line weight between document units and DXF millimeters', () => {
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      units: 'inch',
      layers: [{ ...layer, lineWidth: 1.2 / 25.4 }],
    };
    const dxf = exportDxf(document);
    expect(dxf).toContain('\n370\n120\n');
    const imported = importDxf(dxf);
    expect(imported.units).toBe('inch');
    expect(imported.layers[0]!.lineWidth).toBeCloseTo(1.2 / 25.4);
  });

  it('quantizes non-enum export widths with a warning', () => {
    const warnings: string[] = [];
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      layers: [
        { ...layer, lineWidth: 5 },
        { ...layer, id: 'layer-1', name: 'Tiny', lineWidth: 0.004 },
      ],
    };
    const dxf = exportDxf(document, (message) => warnings.push(message));
    expect(dxf).toContain('\n370\n211\n');
    expect(dxf).toContain('\n370\n5\n');
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('quantizes');
    const imported = importDxf(dxf);
    expect(imported.layers[0]!.lineWidth).toBeCloseTo(2.11);
    expect(imported.layers[1]!.lineWidth).toBeCloseTo(0.05);
  });

  it('warns about zero, negative, invalid and non-enum import weights', () => {
    let warnings = 0;
    const zero = importDxf(
      layerDxf(['0', 'LAYER', '2', 'Zero', '70', '0', '370', '0']),
      () => warnings++,
    );
    expect(zero.layers[0]!.lineWidth).toBeCloseTo(0.05);
    expect(warnings).toBe(1);

    for (const value of ['-3', '-2', '-1', 'abc', '', '1e2', '0x10']) {
      warnings = 0;
      const imported = importDxf(
        layerDxf(['0', 'LAYER', '2', 'Default', '70', '0', '370', value]),
        () => warnings++,
      );
      expect(imported.layers[0]!.lineWidth).toBe(layer.lineWidth);
      expect(warnings).toBe(1);
    }

    warnings = 0;
    const custom = importDxf(
      layerDxf(['0', 'LAYER', '2', 'Custom', '70', '0', '370', '250']),
      () => warnings++,
    );
    expect(custom.layers[0]!.lineWidth).toBeCloseTo(2.5);
    expect(warnings).toBe(1);
  });

  it('keeps default flags and warns for invalid group 70 values', () => {
    for (const value of ['-1', '1.5', 'abc', '', '1e2', '0x10']) {
      let warnings = 0;
      const imported = importDxf(
        layerDxf(['0', 'LAYER', '2', 'Invalid', '70', value]),
        () => warnings++,
      );
      expect(imported.layers[0]).toMatchObject({
        visible: true,
        locked: false,
      });
      expect(warnings).toBe(1);
    }
  });
});

describe('DXF radial and angular dimensions', () => {
  const geometryDocument = (
    dimensions: ScattoCadDocument['dimensions'],
  ): ScattoCadDocument => ({
    ...linearDocument(dimensions),
    entities: [
      {
        id: 'circle',
        type: 'circle',
        layerId: layer.id,
        center: { x: 10, y: 5 },
        radius: 3,
      },
      {
        id: 'line-a',
        type: 'line',
        layerId: layer.id,
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
      },
      {
        id: 'line-b',
        type: 'line',
        layerId: layer.id,
        start: { x: 0, y: 0 },
        end: { x: 5, y: 5 },
      },
    ],
  });

  it('round trips radius, diameter and angular dimensions associatively', () => {
    const document = geometryDocument([
      {
        id: 'r',
        type: 'dimension_radial',
        layerId: layer.id,
        mode: 'radius',
        targetEntityId: 'circle',
        leaderAngle: Math.PI / 4,
        leaderLength: 2,
      },
      {
        id: 'd',
        type: 'dimension_radial',
        layerId: layer.id,
        mode: 'diameter',
        targetEntityId: 'circle',
        leaderAngle: -Math.PI / 3,
        leaderLength: 4,
      },
      {
        id: 'a',
        type: 'dimension_angular',
        layerId: layer.id,
        line1EntityId: 'line-a',
        line2EntityId: 'line-b',
        arcRadius: 6,
      },
    ]);
    const warnings: string[] = [];
    const dxf = exportDxf(document, (message) => warnings.push(message));
    expect(warnings).toEqual([]);
    expect(dxf).toContain('\n1\n\n');
    const imported = importDxf(dxf, () => warnings.push('import'));
    expect(warnings).toEqual([]);
    const [circle, lineA, lineB] = imported.entities;
    const [radius, diameter, angular] = imported.dimensions;
    expect(radius).toMatchObject({
      type: 'dimension_radial',
      mode: 'radius',
      targetEntityId: circle!.id,
      leaderLength: 2,
    });
    expect(diameter).toMatchObject({
      type: 'dimension_radial',
      mode: 'diameter',
      targetEntityId: circle!.id,
      leaderLength: 4,
    });
    expect(angular).toMatchObject({
      type: 'dimension_angular',
      line1EntityId: lineA!.id,
      line2EntityId: lineB!.id,
    });
    for (const [index, original] of document.dimensions.entries()) {
      const before = resolveDimension(original, document);
      const after = resolveDimension(imported.dimensions[index]!, imported);
      expect(after.text).toBe(before.text);
      expect(after.textPosition.x).toBeCloseTo(before.textPosition.x);
      expect(after.textPosition.y).toBeCloseTo(before.textPosition.y);
    }
  });

  it('warns and skips angular dimensions with parallel lines on export', () => {
    const document = geometryDocument([
      {
        id: 'a',
        type: 'dimension_angular',
        layerId: layer.id,
        line1EntityId: 'line-a',
        line2EntityId: 'line-b',
        arcRadius: 6,
      },
    ]);
    document.entities = document.entities.map((entity) =>
      entity.id === 'line-b' && entity.type === 'line'
        ? {
            ...entity,
            start: { x: 0, y: 5 },
            end: { x: 10, y: 5 },
          }
        : entity,
    );
    const warnings: string[] = [];
    const dxf = exportDxf(document, (message) => warnings.push(message));
    expect(warnings).toEqual([
      expect.stringContaining('parallel or degenerate'),
    ]);
    expect(dxf).not.toContain('\nDIMENSION\n');
  });

  it('warns and skips radial or angular dimensions whose geometry is missing', () => {
    const dxf = exportDxf(
      geometryDocument([
        {
          id: 'r',
          type: 'dimension_radial',
          layerId: layer.id,
          mode: 'radius',
          targetEntityId: 'circle',
          leaderAngle: 0,
          leaderLength: 2,
        },
        {
          id: 'a',
          type: 'dimension_angular',
          layerId: layer.id,
          line1EntityId: 'line-a',
          line2EntityId: 'line-b',
          arcRadius: 6,
        },
      ]),
    );
    // Drop the geometry so only the dimensions remain in the file.
    const onlyDimensions = dxf.replace(
      /0\nCIRCLE\n[\s\S]*?(?=0\nDIMENSION)/,
      '',
    );
    let warnings = 0;
    const imported = importDxf(onlyDimensions, () => {
      warnings += 1;
    });
    expect(imported.entities).toHaveLength(0);
    expect(imported.dimensions).toHaveLength(0);
    expect(warnings).toBe(2);
  });

  it('warns and skips a radial dimension when two identical circles match instead of attaching to the first', () => {
    const document: ScattoCadDocument = {
      ...linearDocument([
        {
          id: 'r',
          type: 'dimension_radial',
          layerId: layer.id,
          mode: 'radius',
          targetEntityId: 'circle-a',
          leaderAngle: Math.PI / 4,
          leaderLength: 2,
        },
      ]),
      entities: [
        {
          id: 'circle-a',
          type: 'circle',
          layerId: layer.id,
          center: { x: 10, y: 5 },
          radius: 3,
        },
        {
          id: 'circle-b',
          type: 'circle',
          layerId: layer.id,
          center: { x: 10, y: 5 },
          radius: 3,
        },
      ],
    };
    const dxf = exportDxf(document);
    let warnings = 0;
    const imported = importDxf(dxf, () => {
      warnings += 1;
    });
    expect(imported.entities).toHaveLength(2);
    expect(imported.dimensions).toHaveLength(0);
    expect(warnings).toBe(1);
  });

  it('warns and skips an angular dimension when two identical lines match instead of attaching to the first', () => {
    const document: ScattoCadDocument = {
      ...linearDocument([
        {
          id: 'a',
          type: 'dimension_angular',
          layerId: layer.id,
          line1EntityId: 'line-a',
          line2EntityId: 'line-b',
          arcRadius: 6,
        },
      ]),
      entities: [
        {
          id: 'line-a',
          type: 'line',
          layerId: layer.id,
          start: { x: 0, y: 0 },
          end: { x: 10, y: 0 },
        },
        {
          id: 'line-a-copy',
          type: 'line',
          layerId: layer.id,
          start: { x: 0, y: 0 },
          end: { x: 10, y: 0 },
        },
        {
          id: 'line-b',
          type: 'line',
          layerId: layer.id,
          start: { x: 0, y: 0 },
          end: { x: 5, y: 5 },
        },
      ],
    };
    const dxf = exportDxf(document);
    let warnings = 0;
    const imported = importDxf(dxf, () => {
      warnings += 1;
    });
    expect(imported.entities).toHaveLength(3);
    expect(imported.dimensions).toHaveLength(0);
    expect(warnings).toBe(1);
  });
});

describe('DXF export loss warnings', () => {
  it('warns when a rectangle is flattened into a closed polyline', () => {
    const warnings: string[] = [];
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      entities: [
        {
          id: 'rect-1',
          type: 'rectangle',
          layerId: layer.id,
          origin: { x: 0, y: 0 },
          width: 10,
          height: 5,
        },
      ],
    };
    const dxf = exportDxf(document, (message) => warnings.push(message));
    expect(dxf).toContain('LWPOLYLINE');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('rect-1');
  });

  it('warns when a smart-wall polyline loses wall data and overrides, but not for a plain polyline', () => {
    const warnings: string[] = [];
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      entities: [
        {
          id: 'wall-1',
          type: 'polyline',
          layerId: layer.id,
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
              id: 'wall-1',
              axisStart: { x: 0, y: 0 },
              axisEnd: { x: 10, y: 0 },
              offset: { x: 0, y: 2 },
            },
          ],
          color: '#ff0000',
          groupId: 'g1',
        },
        {
          id: 'plain-1',
          type: 'polyline',
          layerId: layer.id,
          vertices: [
            { x: 0, y: 0 },
            { x: 5, y: 5 },
          ],
          closed: false,
        },
      ],
    };
    exportDxf(document, (message) => warnings.push(message));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('wall-1');
  });
});

describe('DXF ellipse axes', () => {
  it('normalizes radiusY > radiusX on export so the ratio stays <= 1 and the ellipse survives the round-trip', () => {
    const warnings: string[] = [];
    const document: ScattoCadDocument = {
      ...linearDocument([]),
      entities: [
        {
          id: 'ell-1',
          type: 'ellipse',
          layerId: layer.id,
          center: { x: 1, y: 2 },
          radiusX: 5,
          radiusY: 10,
          rotation: 0,
        },
      ],
    };
    const dxf = exportDxf(document, (message) => warnings.push(message));
    expect(warnings).toHaveLength(0);
    const ratio = Number(/0\nELLIPSE\n[\s\S]*?\n40\n([^\n]+)/.exec(dxf)?.[1]);
    expect(ratio).toBeGreaterThan(0);
    expect(ratio).toBeLessThanOrEqual(1);
    const imported = importDxf(dxf);
    expect(imported.entities).toHaveLength(1);
    const ellipse = imported.entities[0];
    expect(ellipse?.type).toBe('ellipse');
    if (ellipse?.type === 'ellipse') {
      expect(ellipse.center).toEqual({ x: 1, y: 2 });
      expect(ellipse.radiusX).toBeCloseTo(10);
      expect(ellipse.radiusY).toBeCloseTo(5);
    }
  });

  it('warns when an imported ellipse has an invalid axis ratio instead of dropping it silently', () => {
    let warnings = 0;
    const dxf = entitiesDxf([
      '0',
      'ELLIPSE',
      '8',
      '0',
      '10',
      '0',
      '20',
      '0',
      '11',
      '5',
      '21',
      '0',
      '40',
      '2',
    ]);
    const imported = importDxf(dxf, () => {
      warnings += 1;
    });
    expect(warnings).toBe(1);
    expect(imported.entities).toHaveLength(0);
  });
});

describe('DXF export dropped entity data warnings', () => {
  const entityDocument = (
    entities: ScattoCadDocument['entities'],
  ): ScattoCadDocument => ({ ...linearDocument([]), entities });

  it('warns for per-entity overrides on line/circle/arc/ellipse; plain entities stay silent', () => {
    const warnings: string[] = [];
    const document = entityDocument([
      {
        id: 'line-1',
        type: 'line',
        layerId: layer.id,
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
        color: '#ff0000',
      },
      {
        id: 'line-2',
        type: 'line',
        layerId: layer.id,
        start: { x: 0, y: 1 },
        end: { x: 10, y: 1 },
      },
      {
        id: 'circle-1',
        type: 'circle',
        layerId: layer.id,
        center: { x: 0, y: 0 },
        radius: 5,
        lineWidth: 2,
      },
      {
        id: 'arc-1',
        type: 'arc',
        layerId: layer.id,
        center: { x: 0, y: 0 },
        radius: 5,
        startAngle: 0,
        endAngle: 1,
        lineStyle: 'dashed',
      },
      {
        id: 'ellipse-1',
        type: 'ellipse',
        layerId: layer.id,
        center: { x: 0, y: 0 },
        radiusX: 5,
        radiusY: 3,
        groupId: 'g1',
      },
      {
        id: 'circle-2',
        type: 'circle',
        layerId: layer.id,
        center: { x: 20, y: 20 },
        radius: 2,
      },
    ]);
    exportDxf(document, (message) => warnings.push(message));
    expect(warnings).toHaveLength(4);
    expect(warnings[0]).toContain('overrides');
    expect(warnings[0]).toContain('line-1');
    expect(warnings[1]).toContain('circle-1');
    expect(warnings[2]).toContain('arc-1');
    expect(warnings[3]).toContain('ellipse-1');
  });

  it('warns when an entity lock is dropped and stays silent for unlocked entities', () => {
    const warnings: string[] = [];
    const line = (id: string, locked: boolean) => ({
      id,
      type: 'line' as const,
      layerId: layer.id,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
      locked,
    });
    exportDxf(
      entityDocument([line('entity-locked', true), line('unlocked', false)]),
      (message) => warnings.push(message),
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('entity-locked');
    expect(warnings[0]).toContain('groupId and locked');
  });

  it('warns when dimension and hatch locks are dropped', () => {
    const warnings: string[] = [];
    const frozen = (id: string, locked?: boolean) => ({
      id,
      type: 'dimension_linear' as const,
      layerId: layer.id,
      orientation: 'horizontal' as const,
      offsetDistance: 3,
      ...(locked === undefined ? {} : { locked }),
      anchor1: {
        entityId: '',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: '',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 4, y: 0 },
      },
    });
    exportDxf(
      {
        ...linearDocument([frozen('dim-locked', true), frozen('dim-plain')]),
        hatches: [
          {
            id: 'hatch-locked',
            type: 'hatch',
            kind: 'solid',
            pattern: 'solid',
            spacing: 1,
            angle: 0,
            layerId: layer.id,
            boundaries: [],
            locked: true,
          },
        ],
      },
      (message) => warnings.push(message),
    );
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('hatch');
    expect(warnings[0]).toContain('entity lock');
    expect(warnings[1]).toContain('entity lock');
    expect(warnings[1]).toContain('1 dimension(s)');

    const silent: string[] = [];
    exportDxf(linearDocument([frozen('dim-plain')]), (message) =>
      silent.push(message),
    );
    expect(silent).toHaveLength(0);
  });

  it('warns for the cornerConnector marker on lines and arcs; untagged entities stay silent', () => {
    const warnings: string[] = [];
    const document = entityDocument([
      {
        id: 'chamfer-1',
        type: 'line',
        layerId: layer.id,
        start: { x: 0, y: 0 },
        end: { x: 5, y: 5 },
        cornerConnector: true,
      },
      {
        id: 'fillet-1',
        type: 'arc',
        layerId: layer.id,
        center: { x: 0, y: 0 },
        radius: 3,
        startAngle: 0,
        endAngle: 1,
        cornerConnector: true,
      },
      {
        id: 'plain-1',
        type: 'line',
        layerId: layer.id,
        start: { x: 0, y: 0 },
        end: { x: 1, y: 1 },
      },
      {
        id: 'plain-2',
        type: 'arc',
        layerId: layer.id,
        center: { x: 9, y: 9 },
        radius: 2,
        startAngle: 0,
        endAngle: 1,
      },
    ]);
    exportDxf(document, (message) => warnings.push(message));
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('cornerConnector');
    expect(warnings[0]).toContain('chamfer-1');
    expect(warnings[1]).toContain('cornerConnector');
    expect(warnings[1]).toContain('fillet-1');
  });

  it('combines flattening and override loss into one warning per rectangle and does not double-warn polylines', () => {
    const warnings: string[] = [];
    const document = entityDocument([
      {
        id: 'rect-1',
        type: 'rectangle',
        layerId: layer.id,
        origin: { x: 0, y: 0 },
        width: 10,
        height: 5,
        color: '#ff0000',
      },
      {
        id: 'rect-2',
        type: 'rectangle',
        layerId: layer.id,
        origin: { x: 20, y: 0 },
        width: 4,
        height: 4,
      },
      {
        id: 'poly-1',
        type: 'polyline',
        layerId: layer.id,
        vertices: [
          { x: 0, y: 0 },
          { x: 5, y: 5 },
        ],
        closed: false,
        groupId: 'g1',
      },
    ]);
    exportDxf(document, (message) => warnings.push(message));
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain('rect-1');
    expect(warnings[0]).toContain('overrides');
    expect(warnings[1]).toContain('rect-2');
    expect(warnings[1]).not.toContain('overrides');
    expect(warnings[2]).toContain('poly-1');
  });

  it('warns once per polyline for each dropped data concern with identical wording, silent for plain polylines', () => {
    const warnings: string[] = [];
    const vertices = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
    ];
    const document = entityDocument([
      {
        id: 'p-color',
        type: 'polyline',
        layerId: layer.id,
        vertices,
        closed: false,
        color: '#ff0000',
      },
      {
        id: 'p-width',
        type: 'polyline',
        layerId: layer.id,
        vertices,
        closed: false,
        lineWidth: 2,
      },
      {
        id: 'p-style',
        type: 'polyline',
        layerId: layer.id,
        vertices,
        closed: false,
        lineStyle: 'dashed',
      },
      {
        id: 'p-group',
        type: 'polyline',
        layerId: layer.id,
        vertices,
        closed: false,
        groupId: 'g1',
      },
      {
        id: 'p-wall',
        type: 'polyline',
        layerId: layer.id,
        vertices,
        closed: false,
        wallThickness: 2,
      },
      {
        id: 'p-plain',
        type: 'polyline',
        layerId: layer.id,
        vertices,
        closed: false,
      },
    ]);
    exportDxf(document, (message) => warnings.push(message));
    expect(warnings).toHaveLength(5);
    expect(warnings).toEqual(
      ['p-color', 'p-width', 'p-style', 'p-group', 'p-wall'].map(
        (id) =>
          `DXF export flattens polyline ${id}: smart-wall data and per-entity overrides are not supported by the DXF exporter.`,
      ),
    );
  });

  it('round trips native single-line text annotations without warnings', () => {
    const warnings: string[] = [];
    const dxf = exportDxf(
      {
        ...linearDocument([]),
        texts: [
          {
            id: 'label',
            type: 'text',
            layerId: layer.id,
            position: { x: 1, y: 2 },
            text: 'Room Süd',
            height: 5,
            rotation: Math.PI / 6,
          },
        ],
      },
      (message) => warnings.push(message),
    );
    expect(warnings).toEqual([]);
    expect(dxf).toContain('\n0\nTEXT\n');
    expect(dxf).toContain('\n1\nRoom Süd\n');
    const imported = importDxf(dxf);
    expect(imported.texts).toHaveLength(1);
    expect(imported.texts![0]).toMatchObject({
      type: 'text',
      layerId: imported.layers[0]!.id,
      position: { x: 1, y: 2 },
      text: 'Room Süd',
      height: 5,
    });
    expect(imported.texts![0]!.rotation).toBeCloseTo(Math.PI / 6);
  });

  it('preserves leading and trailing spaces in native text', () => {
    const imported = importDxf(
      exportDxf({
        ...linearDocument([]),
        texts: [
          {
            id: 'label',
            type: 'text',
            layerId: layer.id,
            position: { x: 1, y: 2 },
            text: '  Room  ',
            height: 5,
          },
        ],
      }),
    );
    expect(imported.texts?.[0]).toMatchObject({
      position: { x: 1, y: 2 },
      text: '  Room  ',
      height: 5,
    });
  });

  it('warns about dropped text overrides while exporting the label', () => {
    const warnings: string[] = [];
    const dxf = exportDxf(
      {
        ...linearDocument([]),
        texts: [
          {
            id: 'label',
            type: 'text',
            layerId: layer.id,
            position: { x: 1, y: 2 },
            text: 'Room',
            height: 5,
            groupId: 'group-1',
            locked: true,
          },
        ],
      },
      (message) => warnings.push(message),
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('text label');
    expect(warnings[0]).toContain('overrides');
    expect(dxf).toContain('\n1\nRoom\n');
  });
});
