import { describe, expect, it } from 'vitest';
import { exportDxf, importDxf } from './dxf';
import { resolveDimension } from '../entities/DimensionGeometry';
import type { AlignedDimensionData, SnapCadDocument } from './DocumentSchema';

function dimensionDxf(groups: Array<[number, string]>): string {
  return [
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

const layer: SnapCadDocument['layers'][number] = {
  id: 'layer-0',
  name: 'Layer 0',
  color: '#123456',
  lineWidth: 1,
  lineStyle: 'solid',
  visible: true,
  locked: false,
};

function linearDocument(
  dimensions: SnapCadDocument['dimensions'],
): SnapCadDocument {
  return {
    format: 'snapcad',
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
  dimension: SnapCadDocument['dimensions'][number],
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

  it('still rejects a linear dimension with missing required groups', () => {
    expect(() => importDxf(dimensionDxf([[70, '0']]))).toThrow(
      'missing required group 13',
    );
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
});

describe('DXF export warnings', () => {
  it('warns about hatches and unsupported dimensions instead of dropping them silently', () => {
    const warnings: string[] = [];
    const document: SnapCadDocument = {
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

  it('exports without warnings when everything is supported', () => {
    const warnings: string[] = [];
    exportDxf(linearDocument([]), (message) => warnings.push(message));
    expect(warnings).toHaveLength(0);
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
});
