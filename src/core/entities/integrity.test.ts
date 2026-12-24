import { describe, expect, it } from 'vitest';
import {
  dimensionsWithTargets,
  hatchesWithBoundaries,
  remapDimensionsForSplit,
} from './integrity';
import type {
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  LineEntityData,
  PolylineEntityData,
} from '../storage/DocumentSchema';

const line = (id: string): LineEntityData => ({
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

describe('remapDimensionsForSplit', () => {
  const original: LineEntityData = {
    ...line('old'),
    end: { x: 10, y: 0 },
  };
  const fragments: GeometryEntityData[] = [
    { ...original, id: 'left', end: { x: 4, y: 0 } },
    { ...original, id: 'right', start: { x: 4, y: 0 } },
  ];

  it('remaps line endpoints to the fragments containing them', () => {
    const dimension: DimensionEntityData = {
      id: 'linear',
      type: 'dimension_linear',
      layerId: 'layer',
      orientation: 'horizontal',
      anchor1: anchor('old'),
      anchor2: { ...anchor('old'), anchorType: 'endpoint_end' },
      offsetDistance: 1,
    };
    const [result] = remapDimensionsForSplit([dimension], original, fragments);
    expect(result).toMatchObject({
      anchor1: { entityId: 'left', anchorType: 'endpoint_start' },
      anchor2: { entityId: 'right', anchorType: 'endpoint_end' },
    });
  });

  it('keeps radial dimensions on the fragment containing the leader', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    const arcFragments: GeometryEntityData[] = [
      { ...arc, id: 'arc-left', endAngle: Math.PI / 4 },
      { ...arc, id: 'arc-right', startAngle: Math.PI / 4 },
    ];
    const dimension: DimensionEntityData = {
      id: 'radial',
      type: 'dimension_radial',
      layerId: 'layer',
      mode: 'radius',
      targetEntityId: 'arc',
      leaderAngle: Math.PI / 3,
      leaderLength: 1,
    };
    const [result] = remapDimensionsForSplit([dimension], arc, arcFragments);
    expect(result).toMatchObject({ targetEntityId: 'arc-right' });
  });

  it('keeps angular dimensions linked to a collinear fragment', () => {
    const dimension: DimensionEntityData = {
      id: 'angular',
      type: 'dimension_angular',
      layerId: 'layer',
      line1EntityId: 'old',
      line2EntityId: 'other',
      arcRadius: 2,
    };
    const [result] = remapDimensionsForSplit([dimension], original, fragments);
    expect(result).toMatchObject({
      line1EntityId: 'right',
      line2EntityId: 'other',
    });
  });

  it('remaps polyline vertex indices and freezes ambiguous midpoints', () => {
    const polyline: PolylineEntityData = {
      id: 'poly',
      type: 'polyline',
      layerId: 'layer',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 20, y: 10 },
      ],
      closed: false,
    };
    const polyFragments: GeometryEntityData[] = [
      { ...polyline, id: 'poly-left', vertices: polyline.vertices.slice(0, 2) },
      { ...polyline, id: 'poly-right', vertices: polyline.vertices.slice(1) },
    ];
    const vertexDimension: DimensionEntityData = {
      id: 'vertex',
      type: 'dimension_aligned',
      layerId: 'layer',
      anchor1: {
        ...anchor('poly'),
        anchorType: 'vertex',
        vertexIndex: 2,
      },
      anchor2: { ...anchor('poly'), anchorType: 'vertex', vertexIndex: 0 },
      offsetDistance: 1,
    };
    const [vertexResult] = remapDimensionsForSplit(
      [vertexDimension],
      polyline,
      polyFragments,
    );
    expect(vertexResult).toMatchObject({
      anchor1: { entityId: 'poly-right', vertexIndex: 1 },
      anchor2: { entityId: 'poly-left', vertexIndex: 0 },
    });

    const midpointDimension: DimensionEntityData = {
      id: 'midpoint',
      type: 'dimension_aligned',
      layerId: 'layer',
      anchor1: { ...anchor('old'), anchorType: 'midpoint' },
      anchor2: { ...anchor('old'), anchorType: 'endpoint_end' },
      offsetDistance: 1,
    };
    const [midpointResult] = remapDimensionsForSplit(
      [midpointDimension],
      original,
      fragments,
    );
    expect(midpointResult).toMatchObject({
      anchor1: { entityId: '', fallbackPoint: { x: 5, y: 0 } },
      anchor2: { entityId: 'right' },
    });
  });
});
