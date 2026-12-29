import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  GeometryEntityData,
  LayerData,
  LineEntityData,
} from '../../storage/DocumentSchema';
import {
  buildActiveDimension,
  makeDimensionAnchor,
  makeLineParameterAnchor,
} from '.';

const layers: LayerData[] = [
  {
    id: 'layer-0',
    name: 'Geometry',
    color: '#000000',
    lineWidth: 1,
    lineStyle: 'solid',
    visible: true,
    locked: false,
  },
  {
    id: 'layer-dimensions',
    name: 'Dimensions',
    color: '#7fa8c9',
    lineWidth: 0.8,
    lineStyle: 'solid',
    visible: true,
    locked: false,
  },
];

const entities: GeometryEntityData[] = [
  {
    id: 'line-1',
    type: 'line',
    layerId: 'layer-0',
    start: { x: 0, y: 0 },
    end: { x: 10, y: 0 },
  },
];

const anchorAt = (x: number): DimensionAnchorRef => ({
  entityId: 'line-1',
  anchorType: 'endpoint_start',
  fallbackPoint: { x, y: 0 },
});

describe('horizontal ordinate dimensions', () => {
  const build = (
    baseX: number,
    targetX: number,
    fixedOffset: number | null,
    id: string,
    stackIndex = 0,
  ) => {
    const dimension = buildActiveDimension({
      activeTool: 'dimensionHorizontalOrdinate',
      dimensionPoints: [
        { x: baseX, y: 0 },
        { x: targetX, y: 0 },
      ],
      dimensionAnchors: [anchorAt(baseX), anchorAt(targetX)],
      dimensionBaselineSpacing: 10,
      dimensionBaselineIndex: stackIndex,
      dimensionOrdinateOffset: fixedOffset,
      layers,
      activeLayerId: 'layer-0',
      entities,
      place: { x: targetX, y: 0 },
      id,
    });
    if (!dimension || dimension.type !== 'dimension_linear')
      throw new Error('expected a linear dimension');
    return dimension;
  };

  it('measures every dimension from the unchanged base anchor', () => {
    const first = build(0, 10, null, 'dim-1');
    const second = build(0, 25, first.offsetDistance, 'dim-2');
    const third = build(0, 40, first.offsetDistance, 'dim-3');
    for (const dimension of [first, second, third]) {
      expect(dimension.anchor1).toEqual(anchorAt(0));
      expect(dimension).toMatchObject({
        type: 'dimension_linear',
        layerId: 'layer-dimensions',
        orientation: 'horizontal',
      });
    }
    expect(second.anchor2).toEqual(anchorAt(25));
    expect(third.anchor2).toEqual(anchorAt(40));
  });

  it('fixes one shared offset from the first pick and never stacks', () => {
    const first = build(0, 10, null, 'dim-1');
    expect(first.offsetDistance).toBe(10);
    // Later targets reuse the fixed offset; the stack index is irrelevant.
    expect(build(0, 25, first.offsetDistance, 'dim-2', 1).offsetDistance).toBe(
      10,
    );
    expect(build(0, 40, first.offsetDistance, 'dim-3', 7).offsetDistance).toBe(
      10,
    );
  });

  it('keeps the fixed side when a later target lies on the opposite side of the base', () => {
    const first = build(0, 10, null, 'dim-1');
    expect(first.offsetDistance).toBe(10);
    // Right-to-left pick after the offset was fixed: side stays above.
    expect(
      build(0, -15, first.offsetDistance, 'dim-reversed').offsetDistance,
    ).toBe(10);
    // A fresh chain picked left-to-right first fixes the opposite side.
    expect(build(0, -15, null, 'dim-left').offsetDistance).toBe(-10);
  });

  it('builds no dimension for a zero-length pick, fixed offset or not', () => {
    for (const fixedOffset of [null, 10]) {
      expect(() => build(5, 5, fixedOffset, 'dim-zero')).toThrow(
        'expected a linear dimension',
      );
    }
  });

  it('leaves baseline stacking unchanged', () => {
    const stacked = buildActiveDimension({
      activeTool: 'dimensionHorizontalBaseline',
      dimensionPoints: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      dimensionAnchors: [anchorAt(0), anchorAt(10)],
      dimensionBaselineSpacing: 10,
      dimensionBaselineIndex: 2,
      layers,
      activeLayerId: 'layer-0',
      entities,
      place: { x: 10, y: 0 },
      id: 'dim-baseline',
    });
    if (!stacked || stacked.type !== 'dimension_linear')
      throw new Error('expected a linear dimension');
    expect(stacked.offsetDistance).toBe(30);
  });
});

describe('vertical ordinate dimensions', () => {
  const anchorAtY = (y: number): DimensionAnchorRef => ({
    entityId: 'line-1',
    anchorType: 'endpoint_start',
    fallbackPoint: { x: 0, y },
  });

  const build = (
    baseY: number,
    targetY: number,
    fixedOffset: number | null,
    id: string,
    stackIndex = 0,
  ) => {
    const dimension = buildActiveDimension({
      activeTool: 'dimensionVerticalOrdinate',
      dimensionPoints: [
        { x: 0, y: baseY },
        { x: 0, y: targetY },
      ],
      dimensionAnchors: [anchorAtY(baseY), anchorAtY(targetY)],
      dimensionBaselineSpacing: 10,
      dimensionBaselineIndex: stackIndex,
      dimensionOrdinateOffset: fixedOffset,
      layers,
      activeLayerId: 'layer-0',
      entities,
      place: { x: 0, y: targetY },
      id,
    });
    if (!dimension || dimension.type !== 'dimension_linear')
      throw new Error('expected a linear dimension');
    return dimension;
  };

  it('measures from the unchanged base anchor with one fixed offset', () => {
    const first = build(0, 10, null, 'dim-1');
    expect(first).toMatchObject({
      type: 'dimension_linear',
      layerId: 'layer-dimensions',
      orientation: 'vertical',
      offsetDistance: 10,
    });
    expect(first.anchor1).toEqual(anchorAtY(0));
    // Bottom-to-top pick is positive; no stacking regardless of index.
    expect(build(0, 25, first.offsetDistance, 'dim-2', 3).offsetDistance).toBe(
      10,
    );
    expect(build(0, 25, first.offsetDistance, 'dim-2b', 3).anchor1).toEqual(
      anchorAtY(0),
    );
  });

  it('fixes the side from the first pick and keeps it on opposite-side targets', () => {
    // Top-to-bottom first pick fixes the negative (left) side.
    const first = build(0, -10, null, 'dim-1');
    expect(first.offsetDistance).toBe(-10);
    // A later target above the base keeps the fixed side.
    expect(build(0, 20, first.offsetDistance, 'dim-2').offsetDistance).toBe(
      -10,
    );
  });

  it('builds no dimension for a zero-length pick, fixed offset or not', () => {
    for (const fixedOffset of [null, 10]) {
      expect(() => build(5, 5, fixedOffset, 'dim-zero')).toThrow(
        'expected a linear dimension',
      );
    }
  });
});

describe('perpendicular ordinate dimensions', () => {
  const baseline: LineEntityData = {
    id: 'baseline',
    type: 'line',
    layerId: 'layer-0',
    start: { x: 0, y: 0 },
    end: { x: 100, y: 0 },
  };
  const perpEntities: GeometryEntityData[] = [baseline, ...entities];
  const baseAnchor = makeLineParameterAnchor({ x: 10, y: 0 }, baseline)!;

  const build = (
    target: { x: number; y: number },
    fixedOffset: number | null,
    id: string,
    stackIndex = 0,
  ) => {
    const dimension = buildActiveDimension({
      activeTool: 'dimensionPerpendicularOrdinate',
      dimensionPoints: [{ x: 10, y: 0 }, target],
      dimensionAnchors: [
        baseAnchor,
        makeDimensionAnchor(target, null, perpEntities),
      ],
      dimensionPerpendicularBaselineId: baseline.id,
      dimensionBaselineSpacing: 10,
      dimensionBaselineIndex: stackIndex,
      dimensionOrdinateOffset: fixedOffset,
      layers,
      activeLayerId: 'layer-0',
      entities: perpEntities,
      place: target,
      id,
    });
    if (!dimension || dimension.type !== 'dimension_perpendicularBaseline')
      throw new Error('expected a perpendicular baseline dimension');
    return dimension;
  };

  it('measures the lot distance from the unchanged base with one fixed offset', () => {
    const first = build({ x: 30, y: 40 }, null, 'dim-1');
    expect(first).toMatchObject({
      type: 'dimension_perpendicularBaseline',
      layerId: 'layer-dimensions',
      baselineEntityId: 'baseline',
      offsetDistance: 10,
    });
    expect(first.anchor1).toEqual(baseAnchor);
    expect(first.anchor1.anchorType).toBe('line_parameter');
    // No stacking: later targets reuse the fixed offset, index irrelevant.
    expect(
      build({ x: 60, y: -20 }, first.offsetDistance, 'dim-2', 4).offsetDistance,
    ).toBe(10);
    expect(
      build({ x: 60, y: -20 }, first.offsetDistance, 'dim-2b', 4).anchor1,
    ).toEqual(baseAnchor);
  });

  it('keeps the fixed side when a later projection lies before the base', () => {
    const first = build({ x: 30, y: 40 }, null, 'dim-1');
    expect(first.offsetDistance).toBe(10);
    // Projection at x=-20 lies before the base at x=10: a fresh pick would
    // fix -10, but the fixed offset wins.
    expect(
      build({ x: -20, y: 30 }, first.offsetDistance, 'dim-2').offsetDistance,
    ).toBe(10);
    expect(build({ x: -20, y: 30 }, null, 'dim-fresh').offsetDistance).toBe(
      -10,
    );
  });

  it('builds no dimension for a target on the baseline', () => {
    for (const fixedOffset of [null, 10]) {
      expect(() => build({ x: 50, y: 0 }, fixedOffset, 'dim-zero')).toThrow(
        'expected a perpendicular baseline dimension',
      );
    }
  });

  it('leaves perpendicular baseline stacking unchanged', () => {
    const stacked = buildActiveDimension({
      activeTool: 'dimensionPerpendicularBaseline',
      dimensionPoints: [
        { x: 10, y: 0 },
        { x: 30, y: 40 },
      ],
      dimensionAnchors: [
        baseAnchor,
        makeDimensionAnchor({ x: 30, y: 40 }, null, perpEntities),
      ],
      dimensionPerpendicularBaselineId: baseline.id,
      dimensionBaselineSpacing: 10,
      dimensionBaselineIndex: 2,
      layers,
      activeLayerId: 'layer-0',
      entities: perpEntities,
      place: { x: 30, y: 40 },
      id: 'dim-stacked',
    });
    if (!stacked || stacked.type !== 'dimension_perpendicularBaseline')
      throw new Error('expected a perpendicular baseline dimension');
    expect(stacked.offsetDistance).toBe(30);
  });
});
