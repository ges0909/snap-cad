import { describe, expect, it } from 'vitest';
import {
  alignedOffsetDistance,
  dimensionHitAt,
  linearOrientationForPlacement,
  resolveAnchor,
  resolveDimension,
} from './DimensionGeometry';
import type {
  GeometryEntityData,
  SnapCadDocument,
} from '../storage/DocumentSchema';

const document: SnapCadDocument = {
  format: 'snapcad',
  version: 1,
  units: 'mm',
  precision: 2,
  activeLayerId: 'layer-0',
  layers: [
    {
      id: 'layer-0',
      name: 'Layer 0',
      color: '#000000',
      lineWidth: 1,
      lineStyle: 'solid',
      visible: true,
      locked: false,
    },
  ],
  entities: [
    {
      id: 'line-a',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 0, y: 0 },
      end: { x: 3, y: 4 },
    },
    {
      id: 'line-b',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 0, y: 0 },
      end: { x: 4, y: 0 },
    },
    {
      id: 'circle',
      type: 'circle',
      layerId: 'layer-0',
      center: { x: 5, y: 5 },
      radius: 2,
    },
  ],
  dimensions: [],
};

describe('associative dimensions', () => {
  it('resolves anchors from current geometry so measurements update after edits', () => {
    const dimension = {
      id: 'dim',
      layerId: 'layer-0',
      type: 'dimension_linear' as const,
      orientation: 'horizontal' as const,
      offsetDistance: 3,
      anchor1: {
        entityId: 'line-a',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line-a',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 3, y: 4 },
      },
    };
    expect(resolveDimension(dimension, document).text).toBe('3.00');
    const movedEntities: GeometryEntityData[] = document.entities.map(
      (entity) => {
        if (entity.id !== 'line-a' || entity.type !== 'line') return entity;
        return { ...entity, end: { x: 8, y: 4 } };
      },
    );
    const moved = { entities: movedEntities, precision: document.precision };
    expect(resolveDimension(dimension, moved).text).toBe('8.00');
  });

  it('measures aligned geometry and derives radius or diameter labels', () => {
    const aligned = {
      id: 'aligned',
      layerId: 'layer-0',
      type: 'dimension_aligned' as const,
      offsetDistance: 2,
      anchor1: {
        entityId: 'line-a',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line-a',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 3, y: 4 },
      },
    };
    expect(resolveDimension(aligned, document).text).toBe('5.00');
    const radial = {
      id: 'radius',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'diameter' as const,
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 4,
    };
    expect(resolveDimension(radial, document).text).toBe('Ø4.00');
  });

  it('calculates the enclosed angle of two lines', () => {
    const angular = {
      id: 'angle',
      layerId: 'layer-0',
      type: 'dimension_angular' as const,
      line1EntityId: 'line-b',
      line2EntityId: 'line-a',
      arcRadius: 2,
    };
    expect(resolveDimension(angular, document).text).toBe('53.13°');
  });

  it('resolves rectangle and polyline segment midpoints by their segment index', () => {
    const entities: GeometryEntityData[] = [
      {
        id: 'rect',
        type: 'rectangle',
        layerId: 'layer-0',
        origin: { x: 0, y: 0 },
        width: 4,
        height: 2,
        rotation: Math.PI / 2,
      },
      {
        id: 'poly',
        type: 'polyline',
        layerId: 'layer-0',
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        closed: false,
      },
    ];
    expect(
      resolveAnchor(
        {
          entityId: 'rect',
          anchorType: 'midpoint',
          segmentIndex: 2,
          fallbackPoint: { x: -2, y: 2 },
        },
        entities,
      ),
    ).toEqual({ x: -2, y: 2 });
    expect(
      resolveAnchor(
        {
          entityId: 'poly',
          anchorType: 'midpoint',
          segmentIndex: 1,
          fallbackPoint: { x: 10, y: 5 },
        },
        entities,
      ),
    ).toEqual({ x: 10, y: 5 });
  });

  it('clamps the rectangle midpoint segment index to the valid edge range', () => {
    const entities: GeometryEntityData[] = [
      {
        id: 'rect',
        type: 'rectangle',
        layerId: 'layer-0',
        origin: { x: 0, y: 0 },
        width: 4,
        height: 2,
        rotation: 0,
      },
    ];
    // Corners (0,0), (4,0), (4,2), (0,2); edge midpoints (2,0), (4,1), (2,2), (0,1).
    expect(
      resolveAnchor(
        {
          entityId: 'rect',
          anchorType: 'midpoint',
          segmentIndex: 7,
          fallbackPoint: { x: 0, y: 0 },
        },
        entities,
      ),
    ).toEqual({ x: 0, y: 1 });
    expect(
      resolveAnchor(
        {
          entityId: 'rect',
          anchorType: 'midpoint',
          segmentIndex: -2,
          fallbackPoint: { x: 0, y: 0 },
        },
        entities,
      ),
    ).toEqual({ x: 2, y: 0 });
  });

  it('returns empty geometry without a phantom value when the radial target is missing', () => {
    const radial = {
      id: 'radial',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'radius' as const,
      targetEntityId: 'deleted',
      leaderAngle: 0,
      leaderLength: 4,
    };
    const missing = resolveDimension(radial, document);
    expect(missing.segments).toEqual([]);
    expect(missing.textPosition).toEqual({ x: 0, y: 0 });
    expect(missing.text).toBe('');
    // A target that exists but is not a circle or arc behaves the same way.
    expect(
      resolveDimension({ ...radial, targetEntityId: 'line-a' }, document)
        .segments,
    ).toEqual([]);
    expect(
      resolveDimension({ ...radial, textOverride: 'fix' }, document).text,
    ).toBe('fix');
  });

  it('keeps linear dimension lines strictly horizontal or vertical for diagonal anchors', () => {
    const horizontal = resolveDimension(
      {
        id: 'h',
        layerId: 'layer-0',
        type: 'dimension_linear',
        orientation: 'horizontal',
        offsetDistance: 6,
        anchor1: {
          entityId: 'line-a',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: 'line-a',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 3, y: 4 },
        },
      },
      document,
    );
    expect(horizontal.segments[2]).toEqual([
      { x: 0, y: 6 },
      { x: 3, y: 6 },
    ]);

    const vertical = resolveDimension(
      {
        id: 'v',
        layerId: 'layer-0',
        type: 'dimension_linear',
        orientation: 'vertical',
        offsetDistance: 8,
        anchor1: {
          entityId: 'line-a',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: 'line-a',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 3, y: 4 },
        },
      },
      document,
    );
    expect(vertical.segments[2]).toEqual([
      { x: 8, y: 0 },
      { x: 8, y: 4 },
    ]);
    expect(vertical.text).toBe('4.00');
  });

  it('supports text overrides with associative # placeholder and tolerances', () => {
    const base = {
      id: 'dim',
      layerId: 'layer-0',
      type: 'dimension_linear' as const,
      orientation: 'horizontal' as const,
      offsetDistance: 3,
      anchor1: {
        entityId: 'line-a',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line-a',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 3, y: 4 },
      },
    };
    expect(
      resolveDimension(
        {
          ...base,
          textOverride: 'Länge #',
          toleranceUpper: 0.1,
          toleranceLower: 0.2,
        },
        document,
      ).text,
    ).toBe('Länge 3.00 +0.10/-0.20');
    expect(
      resolveDimension(
        { ...base, toleranceUpper: -0.1, toleranceLower: -0.2 },
        document,
      ).text,
    ).toBe('3.00 +0.10/-0.20');
    expect(
      resolveDimension({ ...base, textOverride: 'fix' }, document).text,
    ).toBe('fix');
    expect(
      resolveDimension({ ...base, textOverride: '#' }, document).text,
    ).toBe('3.00');
  });

  it('hit-tests dimensions by their geometry and skips locked layers', () => {
    const dimension = {
      id: 'dim',
      layerId: 'layer-0',
      type: 'dimension_linear' as const,
      orientation: 'horizontal' as const,
      offsetDistance: 6,
      anchor1: {
        entityId: 'line-b',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line-b',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 4, y: 0 },
      },
    };
    const doc = { ...document, dimensions: [dimension] };
    // The dimension line runs at y=6 from x=0 to x=4.
    expect(dimensionHitAt(doc.dimensions, doc, { x: 2, y: 6 }, 0.5)).toBe(
      'dim',
    );
    expect(dimensionHitAt(doc.dimensions, doc, { x: 2, y: 6.3 }, 0.5)).toBe(
      'dim',
    );
    expect(
      dimensionHitAt(doc.dimensions, doc, { x: 2, y: 10 }, 0.5),
    ).toBeNull();
    const locked = { ...doc, layers: [{ ...doc.layers[0]!, locked: true }] };
    expect(
      dimensionHitAt(locked.dimensions, locked, { x: 2, y: 6 }, 0.5),
    ).toBeNull();
  });

  it('skips hidden and empty dimensions during hit testing', () => {
    const radial = {
      id: 'radial',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'radius' as const,
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 4,
    };
    const hiddenDoc = {
      ...document,
      layers: [{ ...document.layers[0]!, lineStyle: 'hidden' as const }],
      dimensions: [radial],
    };
    expect(
      dimensionHitAt(hiddenDoc.dimensions, hiddenDoc, { x: 11, y: 5 }, 1),
    ).toBeNull();
    const missingDoc = {
      ...document,
      dimensions: [{ ...radial, targetEntityId: 'deleted' }],
    };
    expect(
      dimensionHitAt(missingDoc.dimensions, missingDoc, { x: 0, y: 0 }, 1),
    ).toBeNull();
  });

  it('chooses linear orientation from placement and computes exact signed aligned offset', () => {
    const a = { x: 0, y: 0 },
      b = { x: 10, y: 6 };
    expect(linearOrientationForPlacement(a, b, { x: 5, y: 12 })).toBe(
      'horizontal',
    );
    expect(linearOrientationForPlacement(a, b, { x: 15, y: 3 })).toBe(
      'vertical',
    );
    expect(
      linearOrientationForPlacement(
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 5 },
      ),
    ).toBe('horizontal');
    expect(
      linearOrientationForPlacement(
        { x: 0, y: 0 },
        { x: 0, y: 10 },
        { x: 5, y: 20 },
      ),
    ).toBe('vertical');

    const place = { x: 0, y: 5 };
    const offset = alignedOffsetDistance({ x: 0, y: 0 }, { x: 3, y: 4 }, place);
    expect(offset).toBeCloseTo(3);
    const aligned = resolveDimension(
      {
        id: 'a-off',
        layerId: 'layer-0',
        type: 'dimension_aligned',
        offsetDistance: offset,
        anchor1: {
          entityId: 'line-a',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: 'line-a',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 3, y: 4 },
        },
      },
      document,
    );
    expect(aligned.segments[2]![0].x).toBeCloseTo(-2.4);
    expect(aligned.segments[2]![0].y).toBeCloseTo(1.8);
  });
});
