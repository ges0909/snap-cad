import { describe, expect, it } from 'vitest';
import { dimensionsWithTargets, hatchesWithBoundaries } from './integrity';
import type {
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
} from '../storage/DocumentSchema';

const line = (id: string): GeometryEntityData => ({
  id,
  type: 'line',
  layerId: 'layer',
  start: { x: 0, y: 0 },
  end: { x: 1, y: 0 },
});
const hatch = (id: string, boundaries: string[]): HatchEntityData => ({
  id,
  type: 'hatch',
  kind: 'pattern',
  pattern: 'lines-45',
  spacing: 2,
  angle: 0,
  layerId: 'layer',
  boundaries,
});
const anchor = (entityId: string) => ({
  entityId,
  anchorType: 'endpoint_start' as const,
  fallbackPoint: { x: 0, y: 0 },
});

describe('hatchesWithBoundaries', () => {
  it('keeps only hatches whose boundaries all exist', () => {
    const hatches = [hatch('a', ['l1']), hatch('b', ['l1', 'gone'])];
    expect(
      hatchesWithBoundaries(hatches, [line('l1')]).map((h) => h.id),
    ).toEqual(['a']);
  });
});

describe('dimensionsWithTargets', () => {
  it('drops radial and angular dimensions without targets, keeps linear and aligned', () => {
    const dimensions: DimensionEntityData[] = [
      {
        id: 'linear',
        type: 'dimension_linear',
        layerId: 'layer',
        orientation: 'horizontal',
        anchor1: anchor('gone'),
        anchor2: anchor('gone'),
        offsetDistance: 1,
      },
      {
        id: 'aligned',
        type: 'dimension_aligned',
        layerId: 'layer',
        anchor1: anchor('gone'),
        anchor2: anchor('gone'),
        offsetDistance: 1,
      },
      {
        id: 'radial-kept',
        type: 'dimension_radial',
        layerId: 'layer',
        mode: 'radius',
        targetEntityId: 'l1',
        leaderAngle: 0,
        leaderLength: 1,
      },
      {
        id: 'radial-dropped',
        type: 'dimension_radial',
        layerId: 'layer',
        mode: 'radius',
        targetEntityId: 'gone',
        leaderAngle: 0,
        leaderLength: 1,
      },
      {
        id: 'angular-kept',
        type: 'dimension_angular',
        layerId: 'layer',
        line1EntityId: 'l1',
        line2EntityId: 'l2',
        arcRadius: 1,
      },
      {
        id: 'angular-dropped',
        type: 'dimension_angular',
        layerId: 'layer',
        line1EntityId: 'l1',
        line2EntityId: 'gone',
        arcRadius: 1,
      },
    ];
    expect(
      dimensionsWithTargets(dimensions, [line('l1'), line('l2')]).map(
        (dimension) => dimension.id,
      ),
    ).toEqual(['linear', 'aligned', 'radial-kept', 'angular-kept']);
  });
});

describe('dimensionsWithTargets for deleted geometry', () => {
  it('freezes anchors of deleted entities at their last position', () => {
    // The line was moved after the dimension was created: the stored fallback is stale.
    const moved: GeometryEntityData = {
      id: 'l1',
      type: 'line',
      layerId: 'layer',
      start: { x: 100, y: 0 },
      end: { x: 110, y: 0 },
    };
    const dimension: DimensionEntityData = {
      id: 'linear',
      type: 'dimension_linear',
      layerId: 'layer',
      orientation: 'horizontal',
      anchor1: { ...anchor('l1'), anchorType: 'endpoint_start' },
      anchor2: { ...anchor('l1'), anchorType: 'endpoint_end' },
      offsetDistance: 1,
    };
    const [kept] = dimensionsWithTargets([dimension], [], [moved]);
    expect(kept).toMatchObject({
      anchor1: { entityId: '', fallbackPoint: { x: 100, y: 0 } },
      anchor2: { entityId: '', fallbackPoint: { x: 110, y: 0 } },
    });
    // Untouched dimensions stay the same object.
    expect(dimensionsWithTargets([dimension], [moved], [moved])[0]).toBe(
      dimension,
    );
  });
});
