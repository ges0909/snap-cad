import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  GeometryEntityData,
  LayerData,
} from '../../storage/DocumentSchema';
import { buildActiveDimension, baselineOffset } from '.';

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
  {
    id: 'line-vertical',
    type: 'line',
    layerId: 'layer-0',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 10 },
  },
];

const baseAnchor: DimensionAnchorRef = {
  entityId: 'line-1',
  anchorType: 'endpoint_start',
  fallbackPoint: { x: 0, y: 0 },
};
const targetAnchor: DimensionAnchorRef = {
  entityId: 'line-1',
  anchorType: 'endpoint_end',
  fallbackPoint: { x: 10, y: 0 },
};

describe('baseline dimensions', () => {
  it('stacks positive horizontal offsets to the right and negative offsets to the left', () => {
    const base = { x: 0, y: 0 };
    const right = [0, 1, 2].map((index) =>
      baselineOffset(base, { x: 10, y: 0 }, index, 10, 'horizontal'),
    );
    const left = [0, 1, 2].map((index) =>
      baselineOffset(base, { x: -10, y: 0 }, index, 10, 'horizontal'),
    );

    expect(right).toEqual([10, 20, 30]);
    expect(left).toEqual([-10, -20, -30]);
    expect(right[1]! - right[0]!).toBe(10);
    expect(right[2]! - right[1]!).toBe(10);
    expect(left[1]! - left[0]!).toBe(-10);
    expect(left[2]! - left[1]!).toBe(-10);
  });

  it('stacks positive and negative vertical offsets in pick direction', () => {
    const base = { x: 0, y: 0 };
    const up = [0, 1, 2].map((index) =>
      baselineOffset(base, { x: 0, y: 10 }, index, 10, 'vertical'),
    );
    const down = [0, 1, 2].map((index) =>
      baselineOffset(base, { x: 0, y: -10 }, index, 10, 'vertical'),
    );

    expect(up).toEqual([10, 20, 30]);
    expect(down).toEqual([-10, -20, -30]);
    expect(up[1]! - up[0]!).toBe(10);
    expect(up[2]! - up[1]!).toBe(10);
    expect(down[1]! - down[0]!).toBe(-10);
    expect(down[2]! - down[1]!).toBe(-10);
  });

  it('rejects zero horizontal length, including a repeated base point', () => {
    expect(
      baselineOffset({ x: 2, y: 3 }, { x: 2, y: 3 }, 0, 10, 'horizontal'),
    ).toBeNull();
    expect(
      baselineOffset({ x: 2, y: 3 }, { x: 2, y: 8 }, 0, 10, 'horizontal'),
    ).toBeNull();
  });

  it('rejects zero and near-zero vertical length', () => {
    expect(
      baselineOffset({ x: 2, y: 3 }, { x: 2, y: 3 }, 0, 10, 'vertical'),
    ).toBeNull();
    expect(
      baselineOffset({ x: 2, y: 3 }, { x: 8, y: 3 }, 0, 10, 'vertical'),
    ).toBeNull();
    expect(
      baselineOffset({ x: 2, y: 3 }, { x: 2, y: 3 + 5e-10 }, 0, 10, 'vertical'),
    ).toBeNull();
  });

  it('builds associative horizontal linear dimensions on the dimensions layer', () => {
    const build = (stackIndex: number) =>
      buildActiveDimension({
        activeTool: 'dimensionHorizontalBaseline',
        dimensionPoints: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        dimensionAnchors: [baseAnchor, targetAnchor],
        dimensionBaselineIndex: stackIndex,
        dimensionBaselineSpacing: 10,
        layers,
        activeLayerId: 'layer-0',
        entities,
        place: { x: 10, y: 0 },
        id: `dim-${stackIndex}`,
      });

    const first = build(0);
    const second = build(1);
    expect(first).toMatchObject({
      type: 'dimension_linear',
      layerId: 'layer-dimensions',
      orientation: 'horizontal',
      anchor1: baseAnchor,
      anchor2: targetAnchor,
      offsetDistance: 10,
    });
    expect(second).toMatchObject({
      anchor1: baseAnchor,
      anchor2: targetAnchor,
      offsetDistance: 20,
    });
  });

  it('builds associative vertical linear dimensions on the dimensions layer', () => {
    const verticalBaseAnchor = {
      ...baseAnchor,
      entityId: 'line-vertical',
    };
    const verticalTargetAnchor = {
      ...targetAnchor,
      entityId: 'line-vertical',
      fallbackPoint: { x: 0, y: 10 },
    };
    const build = (stackIndex: number) =>
      buildActiveDimension({
        activeTool: 'dimensionVerticalBaseline',
        dimensionPoints: [
          { x: 0, y: 0 },
          { x: 0, y: 10 },
        ],
        dimensionAnchors: [verticalBaseAnchor, verticalTargetAnchor],
        dimensionBaselineIndex: stackIndex,
        dimensionBaselineSpacing: 10,
        layers,
        activeLayerId: 'layer-0',
        entities,
        place: { x: 0, y: 10 },
        id: `dim-vertical-${stackIndex}`,
      });

    const first = build(0);
    const second = build(1);
    expect(first).toMatchObject({
      type: 'dimension_linear',
      layerId: 'layer-dimensions',
      orientation: 'vertical',
      anchor1: verticalBaseAnchor,
      anchor2: verticalTargetAnchor,
      offsetDistance: 10,
    });
    expect(second).toMatchObject({
      anchor1: verticalBaseAnchor,
      anchor2: verticalTargetAnchor,
      offsetDistance: 20,
    });
  });

  it.each([
    'dimensionHorizontalBaseline',
    'dimensionVerticalBaseline',
  ] as const)('builds no dimension for a zero-length %s pick', (activeTool) => {
    expect(
      buildActiveDimension({
        activeTool,
        dimensionPoints: [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ],
        dimensionAnchors: [baseAnchor, baseAnchor],
        layers,
        activeLayerId: 'layer-0',
        entities,
        place: { x: 0, y: 0 },
      }),
    ).toBeNull();
  });
});
