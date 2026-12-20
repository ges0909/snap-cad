import { describe, expect, it } from 'vitest';
import { alignedOffsetDistance, linearOrientationForPlacement, resolveAnchor, resolveDimension } from './DimensionGeometry';
import type { GeometryEntityData, SnaplineDocument } from '../storage/DocumentSchema';

const document: SnaplineDocument = {
  format: 'snapline-cad', version: 1, units: 'mm', precision: 2, activeLayerId: 'layer-0',
  layers: [{ id: 'layer-0', name: 'Layer 0', color: '#000000', lineWidth: 1, lineStyle: 'solid', visible: true, locked: false }],
  entities: [
    { id: 'line-a', type: 'line', layerId: 'layer-0', start: { x: 0, y: 0 }, end: { x: 3, y: 4 } },
    { id: 'line-b', type: 'line', layerId: 'layer-0', start: { x: 0, y: 0 }, end: { x: 4, y: 0 } },
    { id: 'circle', type: 'circle', layerId: 'layer-0', center: { x: 5, y: 5 }, radius: 2 },
  ], dimensions: [],
};

describe('associative dimensions', () => {
  it('resolves anchors from current geometry so measurements update after edits', () => {
    const dimension = {
      id: 'dim', layerId: 'layer-0', type: 'dimension_linear' as const, orientation: 'horizontal' as const, offsetDistance: 3,
      anchor1: { entityId: 'line-a', anchorType: 'endpoint_start' as const, fallbackPoint: { x: 0, y: 0 } },
      anchor2: { entityId: 'line-a', anchorType: 'endpoint_end' as const, fallbackPoint: { x: 3, y: 4 } },
    };
    expect(resolveDimension(dimension, document).text).toBe('3.00');
    const movedEntities: GeometryEntityData[] = document.entities.map(entity => {
      if (entity.id !== 'line-a' || entity.type !== 'line') return entity;
      return { ...entity, end: { x: 8, y: 4 } };
    });
    const moved = { entities: movedEntities, precision: document.precision };
    expect(resolveDimension(dimension, moved).text).toBe('8.00');
  });

  it('measures aligned geometry and derives radius or diameter labels', () => {
    const aligned = {
      id: 'aligned', layerId: 'layer-0', type: 'dimension_aligned' as const, offsetDistance: 2,
      anchor1: { entityId: 'line-a', anchorType: 'endpoint_start' as const, fallbackPoint: { x: 0, y: 0 } },
      anchor2: { entityId: 'line-a', anchorType: 'endpoint_end' as const, fallbackPoint: { x: 3, y: 4 } },
    };
    expect(resolveDimension(aligned, document).text).toBe('5.00');
    const radial = { id: 'radius', layerId: 'layer-0', type: 'dimension_radial' as const, mode: 'diameter' as const, targetEntityId: 'circle', leaderAngle: 0, leaderLength: 4 };
    expect(resolveDimension(radial, document).text).toBe('Ø4.00');
  });

  it('calculates the enclosed angle of two lines', () => {
    const angular = { id: 'angle', layerId: 'layer-0', type: 'dimension_angular' as const, line1EntityId: 'line-b', line2EntityId: 'line-a', arcRadius: 2 };
    expect(resolveDimension(angular, document).text).toBe('53.13°');
  });

  it('resolves rectangle and polyline segment midpoints by their segment index', () => {
    const entities: GeometryEntityData[] = [
      { id: 'rect', type: 'rectangle', layerId: 'layer-0', origin: { x: 0, y: 0 }, width: 4, height: 2, rotation: Math.PI / 2 },
      { id: 'poly', type: 'polyline', layerId: 'layer-0', vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], closed: false },
    ];
    expect(resolveAnchor({ entityId: 'rect', anchorType: 'midpoint', segmentIndex: 2, fallbackPoint: { x: -2, y: 2 } }, entities)).toEqual({ x: -2, y: 2 });
    expect(resolveAnchor({ entityId: 'poly', anchorType: 'midpoint', segmentIndex: 1, fallbackPoint: { x: 10, y: 5 } }, entities)).toEqual({ x: 10, y: 5 });
  });

  it('keeps linear dimension lines strictly horizontal or vertical for diagonal anchors', () => {
    const horizontal = resolveDimension({
      id: 'h', layerId: 'layer-0', type: 'dimension_linear', orientation: 'horizontal', offsetDistance: 6,
      anchor1: { entityId: 'line-a', anchorType: 'endpoint_start', fallbackPoint: { x: 0, y: 0 } },
      anchor2: { entityId: 'line-a', anchorType: 'endpoint_end', fallbackPoint: { x: 3, y: 4 } },
    }, document);
    expect(horizontal.segments[2]).toEqual([{ x: 0, y: 6 }, { x: 3, y: 6 }]);

    const vertical = resolveDimension({
      id: 'v', layerId: 'layer-0', type: 'dimension_linear', orientation: 'vertical', offsetDistance: 8,
      anchor1: { entityId: 'line-a', anchorType: 'endpoint_start', fallbackPoint: { x: 0, y: 0 } },
      anchor2: { entityId: 'line-a', anchorType: 'endpoint_end', fallbackPoint: { x: 3, y: 4 } },
    }, document);
    expect(vertical.segments[2]).toEqual([{ x: 8, y: 0 }, { x: 8, y: 4 }]);
    expect(vertical.text).toBe('4.00');
  });

  it('chooses linear orientation from placement and computes exact signed aligned offset', () => {
    const a = { x: 0, y: 0 }, b = { x: 10, y: 6 };
    expect(linearOrientationForPlacement(a, b, { x: 5, y: 12 })).toBe('horizontal');
    expect(linearOrientationForPlacement(a, b, { x: 15, y: 3 })).toBe('vertical');
    expect(linearOrientationForPlacement({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 5 })).toBe('horizontal');
    expect(linearOrientationForPlacement({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 5, y: 20 })).toBe('vertical');

    const place = { x: 0, y: 5 };
    const offset = alignedOffsetDistance({ x: 0, y: 0 }, { x: 3, y: 4 }, place);
    expect(offset).toBeCloseTo(3);
    const aligned = resolveDimension({
      id: 'a-off', layerId: 'layer-0', type: 'dimension_aligned', offsetDistance: offset,
      anchor1: { entityId: 'line-a', anchorType: 'endpoint_start', fallbackPoint: { x: 0, y: 0 } },
      anchor2: { entityId: 'line-a', anchorType: 'endpoint_end', fallbackPoint: { x: 3, y: 4 } },
    }, document);
    expect(aligned.segments[2]![0].x).toBeCloseTo(-2.4);
    expect(aligned.segments[2]![0].y).toBeCloseTo(1.8);
  });
});
