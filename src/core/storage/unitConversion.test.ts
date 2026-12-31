import { describe, expect, it } from 'vitest';
import { convertDocumentUnits } from './unitConversion';
import { serializeDocument } from './serialization';
import { normalizeDrawingSettings } from '../layers/LayerManager';
import { MM_PER_UNIT } from '../math/units';
import type { Point2D, ScattoCadDocument } from './DocumentSchema';

const layer: ScattoCadDocument['layers'][number] = {
  id: 'layer',
  name: 'Layer',
  color: '#000000',
  lineWidth: 1,
  lineStyle: 'solid',
  visible: true,
  locked: false,
};

function createDocument(
  units: ScattoCadDocument['units'] = 'mm',
): ScattoCadDocument {
  return {
    format: 'scattocad',
    version: 1,
    units,
    precision: 2,
    activeLayerId: 'layer',
    layers: [layer],
    drawingSettings: normalizeDrawingSettings({
      gridSpacing: 10,
      gridColor: '#123456',
      gridSubdivisions: 4,
      nudgeDistance: 5,
      hitRadiusPx: 7,
    }),
    entities: [
      {
        id: 'line',
        type: 'line',
        layerId: 'layer',
        lineWidth: 2,
        start: { x: 0, y: 0 },
        end: { x: 100, y: 50 },
        arrowStart: true,
        arrowEnd: true,
        arrowWidth: 4,
      },
      {
        id: 'circle',
        type: 'circle',
        layerId: 'layer',
        center: { x: 10, y: 20 },
        radius: 5,
      },
      {
        id: 'arc',
        type: 'arc',
        layerId: 'layer',
        center: { x: 0, y: 0 },
        radius: 10,
        startAngle: 0,
        endAngle: 1,
        arrowEnd: true,
        arrowWidth: 6,
      },
      {
        id: 'rect',
        type: 'rectangle',
        layerId: 'layer',
        origin: { x: 1, y: 2 },
        width: 30,
        height: 40,
        rotation: 0.5,
      },
      {
        id: 'poly',
        type: 'polyline',
        layerId: 'layer',
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        closed: false,
      },
    ],
    dimensions: [
      {
        id: 'dim-linear',
        type: 'dimension_linear',
        layerId: 'layer',
        orientation: 'horizontal',
        offsetDistance: 5,
        toleranceUpper: 0.5,
        toleranceLower: 0.25,
        anchor1: {
          entityId: 'line',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: '',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 100, y: 50 },
        },
      },
      {
        id: 'dim-radial',
        type: 'dimension_radial',
        layerId: 'layer',
        lineWidth: 3,
        mode: 'radius',
        targetEntityId: 'circle',
        leaderAngle: 0,
        leaderLength: 8,
      },
      {
        id: 'dim-angular',
        type: 'dimension_angular',
        layerId: 'layer',
        line1EntityId: 'line',
        line2EntityId: 'line',
        arcRadius: 30,
        toleranceUpper: 2,
      },
      {
        id: 'dim-arc-length',
        type: 'dimension_arcLength',
        layerId: 'layer',
        targetEntityId: 'arc',
        arcOffset: 8,
        startAngle: 0.2,
        midAngle: 0.7,
        endAngle: 1.2,
        toleranceLower: 1,
      },
      {
        id: 'dim-center-line',
        type: 'dimension_centerLine',
        layerId: 'layer',
        targetEntityId: 'circle',
        overlap: 6,
        lineStyle: 'center',
      },
      {
        id: 'dim-balloon',
        type: 'dimension_balloon',
        layerId: 'layer',
        anchor: {
          entityId: 'line',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        balloonPoint: { x: 40, y: 60 },
        text: '7',
        width: 20,
      },
    ],
    hatches: [
      {
        id: 'hatch',
        type: 'hatch',
        layerId: 'layer',
        lineWidth: 4,
        kind: 'pattern',
        pattern: 'ANSI31',
        spacing: 2,
        angle: 0.5,
        boundaries: ['rect'],
      },
    ],
    texts: [
      {
        id: 'label',
        type: 'text',
        layerId: 'layer',
        lineWidth: 2,
        position: { x: 10, y: 20 },
        text: 'Living room',
        height: 5,
        rotation: 0.5,
      },
    ],
  };
}

function expectPoint(actual: Point2D | undefined, x: number, y: number) {
  expect(actual?.x).toBeCloseTo(x, 12);
  expect(actual?.y).toBeCloseTo(y, 12);
}

describe('convertDocumentUnits', () => {
  it('scales geometry, dimensions and settings to the new unit', () => {
    const source = createDocument('mm');
    const result = convertDocumentUnits(source, 'cm');
    expect(result.units).toBe('cm');

    const line = result.entities.find((entity) => entity.id === 'line');
    if (line?.type !== 'line') throw new Error('expected line');
    expectPoint(line.start, 0, 0);
    expectPoint(line.end, 10, 5);
    expect(line.lineWidth).toBeCloseTo(0.2, 12);
    expect(line.arrowStart).toBe(true);
    expect(line.arrowEnd).toBe(true);
    expect(line.arrowWidth).toBeCloseTo(0.4, 12);

    const circle = result.entities.find((entity) => entity.id === 'circle');
    if (circle?.type !== 'circle') throw new Error('expected circle');
    expectPoint(circle.center, 1, 2);
    expect(circle.radius).toBeCloseTo(0.5, 12);
    expect(circle.lineWidth).toBeUndefined();

    const arc = result.entities.find((entity) => entity.id === 'arc');
    if (arc?.type !== 'arc') throw new Error('expected arc');
    expect(arc.radius).toBeCloseTo(1, 12);
    expect(arc.startAngle).toBe(0);
    expect(arc.endAngle).toBe(1);
    expect(arc.arrowEnd).toBe(true);
    expect(arc.arrowWidth).toBeCloseTo(0.6, 12);

    const rect = result.entities.find((entity) => entity.id === 'rect');
    if (rect?.type !== 'rectangle') throw new Error('expected rectangle');
    expectPoint(rect.origin, 0.1, 0.2);
    expect(rect.width).toBeCloseTo(3, 12);
    expect(rect.height).toBeCloseTo(4, 12);
    expect(rect.rotation).toBe(0.5);

    const poly = result.entities.find((entity) => entity.id === 'poly');
    if (poly?.type !== 'polyline') throw new Error('expected polyline');
    expectPoint(poly.vertices[1], 1, 0);
    expectPoint(poly.vertices[2], 1, 1);

    const linear = result.dimensions.find((d) => d.id === 'dim-linear');
    if (linear?.type !== 'dimension_linear')
      throw new Error('expected linear dimension');
    expect(linear.offsetDistance).toBeCloseTo(0.5, 12);
    expect(linear.toleranceUpper).toBeCloseTo(0.05, 12);
    expect(linear.toleranceLower).toBeCloseTo(0.025, 12);
    expect(linear.anchor1.entityId).toBe('line');
    expectPoint(linear.anchor1.fallbackPoint, 0, 0);
    expectPoint(linear.anchor2.fallbackPoint, 10, 5);

    const radial = result.dimensions.find((d) => d.id === 'dim-radial');
    if (radial?.type !== 'dimension_radial')
      throw new Error('expected radial dimension');
    expect(radial.leaderLength).toBeCloseTo(0.8, 12);
    expect(radial.lineWidth).toBeCloseTo(0.3, 12);
    expect(radial.toleranceUpper).toBeUndefined();

    const angular = result.dimensions.find((d) => d.id === 'dim-angular');
    if (angular?.type !== 'dimension_angular')
      throw new Error('expected angular dimension');
    expect(angular.arcRadius).toBeCloseTo(3, 12);
    expect(angular.toleranceUpper).toBeCloseTo(0.2, 12);

    const arcLength = result.dimensions.find((d) => d.id === 'dim-arc-length');
    if (arcLength?.type !== 'dimension_arcLength')
      throw new Error('expected arc length dimension');
    expect(arcLength.arcOffset).toBeCloseTo(0.8, 12);
    expect(arcLength.toleranceLower).toBeCloseTo(0.1, 12);
    // Angles are not lengths: unit conversion leaves them unchanged.
    expect(arcLength.startAngle).toBe(0.2);
    expect(arcLength.midAngle).toBe(0.7);
    expect(arcLength.endAngle).toBe(1.2);

    const centerLine = result.dimensions.find(
      (d) => d.id === 'dim-center-line',
    );
    if (centerLine?.type !== 'dimension_centerLine')
      throw new Error('expected center line dimension');
    expect(centerLine.overlap).toBeCloseTo(0.6, 12);
    expect(centerLine.lineStyle).toBe('center');

    const balloon = result.dimensions.find((d) => d.id === 'dim-balloon');
    if (balloon?.type !== 'dimension_balloon')
      throw new Error('expected balloon dimension');
    expect(balloon.width).toBeCloseTo(2, 12);
    expectPoint(balloon.balloonPoint, 4, 6);
    expect(balloon.text).toBe('7');

    const hatch = result.hatches?.[0];
    expect(hatch?.spacing).toBeCloseTo(0.2, 12);
    expect(hatch?.lineWidth).toBeCloseTo(0.4, 12);
    expect(hatch?.angle).toBe(0.5);
    expect(hatch?.boundaries).toEqual(['rect']);
    const text = result.texts?.[0];
    expectPoint(text?.position, 1, 2);
    expect(text?.height).toBeCloseTo(0.5, 12);
    expect(text?.lineWidth).toBeCloseTo(0.2, 12);
    expect(text?.rotation).toBe(0.5);
    expect(text?.text).toBe('Living room');
    expect(result.layers[0]!.lineWidth).toBeCloseTo(0.1, 12);
    expect(result.drawingSettings?.gridSpacing).toBeCloseTo(1, 12);
    expect(result.drawingSettings?.gridColor).toBe('#123456');
    expect(result.drawingSettings?.gridSubdivisions).toBe(4);
    expect(result.drawingSettings?.nudgeDistance).toBeCloseTo(0.5, 12);
    expect(result.drawingSettings?.hitRadiusPx).toBe(7);
    if (!source.drawingSettings) throw new Error('expected drawing settings');
    expect(result.drawingSettings?.defaultLayerStyle.lineWidth).toBeCloseTo(
      source.drawingSettings.defaultLayerStyle.lineWidth * 0.1,
      12,
    );
  });

  it('keeps smart-wall source offsets valid after unit conversion', () => {
    const source: ScattoCadDocument = {
      ...createDocument('mm'),
      entities: [
        {
          id: 'wall',
          type: 'polyline',
          layerId: 'layer',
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
        },
      ],
      dimensions: [],
      hatches: [],
    };
    const result = convertDocumentUnits(source, 'inch');
    const wall = result.entities[0];
    if (wall?.type !== 'polyline') throw new Error('expected wall');
    expect(wall.wallThickness).toBeCloseTo(2 / MM_PER_UNIT.inch, 12);
    expectPoint(wall.wallSources?.[0]?.offset, 0, 2 / MM_PER_UNIT.inch);
    expect(() => serializeDocument(result)).not.toThrow();
  });

  it('preserves real-world sizes', () => {
    const source = createDocument('mm');
    const result = convertDocumentUnits(source, 'm');
    const original = source.entities.find((entity) => entity.id === 'line');
    const converted = result.entities.find((entity) => entity.id === 'line');
    if (original?.type !== 'line' || converted?.type !== 'line')
      throw new Error('expected lines');
    const length = (entity: typeof original) =>
      Math.hypot(entity.end.x - entity.start.x, entity.end.y - entity.start.y);
    expect(length(converted) * MM_PER_UNIT.m).toBeCloseTo(
      length(original) * MM_PER_UNIT.mm,
      9,
    );
  });

  it('converts from inch to millimeters', () => {
    const result = convertDocumentUnits(createDocument('inch'), 'mm');
    const line = result.entities.find((entity) => entity.id === 'line');
    if (line?.type !== 'line') throw new Error('expected line');
    expect(line.end.x).toBeCloseTo(2540, 9);
    expect(line.end.y).toBeCloseTo(1270, 9);
  });

  it('keeps hit radius unchanged through a unit round trip', () => {
    const result = convertDocumentUnits(
      convertDocumentUnits(createDocument('mm'), 'inch'),
      'mm',
    );
    expect(result.drawingSettings?.hitRadiusPx).toBe(7);
    expect(result.drawingSettings?.gridSpacing).toBeCloseTo(10, 12);
    expect(result.drawingSettings?.gridSubdivisions).toBe(4);
  });

  it('returns the same document when the unit does not change', () => {
    const document = createDocument();
    expect(convertDocumentUnits(document, 'mm')).toBe(document);
  });
});
