import { describe, expect, it } from 'vitest';
import type {
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  SnapCadDocument,
} from '../../storage/DocumentSchema';
import { dimensionsIntersectingSegment } from './hit';
import { resolveDimension } from './resolve';

const layer: LayerData = {
  id: 'layer-0',
  name: 'Layer 0',
  color: '#000000',
  lineWidth: 1,
  lineStyle: 'solid',
  visible: true,
  locked: false,
};

function documentWith(
  dimensions: DimensionEntityData[],
  entities: GeometryEntityData[] = [],
  layers: LayerData[] = [layer],
): SnapCadDocument {
  return {
    format: 'snapcad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: layer.id,
    layers,
    entities,
    dimensions,
  };
}

function linearDimension(): DimensionEntityData {
  return {
    id: 'dimension',
    layerId: layer.id,
    type: 'dimension_linear',
    orientation: 'horizontal',
    offsetDistance: 5,
    anchor1: {
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 0, y: 0 },
    },
    anchor2: {
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 10, y: 0 },
    },
  };
}

function arcLengthDimension(): DimensionEntityData {
  return {
    id: 'arc-length',
    layerId: layer.id,
    type: 'dimension_arcLength',
    targetEntityId: 'arc',
    arcOffset: 5,
  };
}

function hits(
  document: SnapCadDocument,
  start: { x: number; y: number },
  end: { x: number; y: number },
  worldPerPixel = 0.001,
): string[] {
  return dimensionsIntersectingSegment(
    document.dimensions,
    document,
    start,
    end,
    worldPerPixel,
  );
}

describe('dimensionsIntersectingSegment', () => {
  it('selects exact line hits and collinear overlaps, not bounding-box near misses', () => {
    const document = documentWith([linearDimension()]);
    expect(hits(document, { x: 2, y: 0 }, { x: 2, y: 6 })).toEqual([
      'dimension',
    ]);
    expect(hits(document, { x: 0, y: 0 }, { x: 0, y: 10 })).toEqual([
      'dimension',
    ]);
    expect(hits(document, { x: 2, y: 2 }, { x: 8, y: 4 })).toEqual([]);
  });

  it('checks the actual dimension arc sweep', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: layer.id,
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI / 2,
    };
    const document = documentWith([arcLengthDimension()], [arc]);
    const angle = 0.2;
    expect(
      hits(
        document,
        { x: 0, y: 0 },
        { x: 20 * Math.cos(angle), y: 20 * Math.sin(angle) },
      ),
    ).toEqual(['arc-length']);
    expect(hits(document, { x: -20, y: 0 }, { x: -5, y: 0 })).toEqual([]);
  });

  it('includes resolved arc endpoints when angles wrap', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: layer.id,
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 5.8,
      endAngle: 0.2,
    };
    const document = documentWith([arcLengthDimension()], [arc]);
    const geometry = resolveDimension(document.dimensions[0]!, document);
    for (const angle of [geometry.arc!.startAngle, geometry.arc!.endAngle]) {
      const endpoint = {
        x: geometry.arc!.radius * Math.cos(angle),
        y: geometry.arc!.radius * Math.sin(angle),
      };
      expect(hits(document, { x: 0, y: 0 }, endpoint)).toEqual(['arc-length']);
    }
  });

  it('checks the drawn label box', () => {
    const document = documentWith([linearDimension()]);
    expect(hits(document, { x: 5, y: 5.5 }, { x: 5, y: 6.5 }, 1)).toEqual([
      'dimension',
    ]);
    expect(hits(document, { x: 30, y: 5.5 }, { x: 30, y: 6.5 }, 1)).toEqual([]);
  });

  it('uses rendered text metrics at zoom and font scales', () => {
    const labelHit = (
      document: SnapCadDocument,
      offset: number,
      worldPerPixel: number,
      fontScale: number,
      measuredWidth: number,
    ) =>
      dimensionsIntersectingSegment(
        document.dimensions,
        document,
        {
          x: 5 + offset,
          y: 5 + 0.5 * fontScale * worldPerPixel,
        },
        {
          x: 5 + offset,
          y: 5 + 18 * fontScale * worldPerPixel,
        },
        worldPerPixel,
        fontScale,
        () => measuredWidth,
      );
    const wide = documentWith([{ ...linearDimension(), textOverride: 'WWWW' }]);
    expect(labelHit(wide, 22, 1, 1, 47.46)).toEqual(['dimension']);
    expect(labelHit(wide, 22, 0.5, 2, 94.92)).toEqual(['dimension']);
    const narrow = documentWith([
      { ...linearDimension(), textOverride: 'iiii' },
    ]);
    expect(labelHit(narrow, 12, 1, 1, 10)).toEqual([]);
  });

  it('skips unavailable layers, hidden styles and missing targets', () => {
    const dimension = linearDimension();
    expect(
      hits(
        documentWith([dimension], [], [{ ...layer, locked: true }]),
        { x: 2, y: 0 },
        { x: 2, y: 6 },
      ),
    ).toEqual([]);
    expect(
      hits(
        documentWith([dimension], [], [{ ...layer, visible: false }]),
        { x: 2, y: 0 },
        { x: 2, y: 6 },
      ),
    ).toEqual([]);
    expect(
      hits(
        documentWith([{ ...dimension, lineStyle: 'hidden' }]),
        { x: 2, y: 0 },
        { x: 2, y: 6 },
      ),
    ).toEqual([]);
    expect(
      hits(
        documentWith([arcLengthDimension()]),
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ),
    ).toEqual([]);
  });
});
