import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  GeometryEntityData,
  LayerData,
} from '../../storage/DocumentSchema';
import { buildActiveDimension, horizontalBaselineOffset } from '.';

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

describe('horizontal baseline dimensions', () => {
  it('stacks positive offsets to the right and negative offsets to the left', () => {
    const base = { x: 0, y: 0 };
    const right = [0, 1, 2].map((index) =>
      horizontalBaselineOffset(base, { x: 10, y: 0 }, index, 10),
    );
    const left = [0, 1, 2].map((index) =>
      horizontalBaselineOffset(base, { x: -10, y: 0 }, index, 10),
    );

    expect(right).toEqual([10, 20, 30]);
    expect(left).toEqual([-10, -20, -30]);
    expect(right[1]! - right[0]!).toBe(10);
    expect(right[2]! - right[1]!).toBe(10);
    expect(left[1]! - left[0]!).toBe(-10);
    expect(left[2]! - left[1]!).toBe(-10);
  });

  it('rejects zero horizontal length, including a repeated base point', () => {
    expect(
      horizontalBaselineOffset({ x: 2, y: 3 }, { x: 2, y: 3 }, 0, 10),
    ).toBeNull();
    expect(
      horizontalBaselineOffset({ x: 2, y: 3 }, { x: 2, y: 8 }, 0, 10),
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

  it('builds no dimension for a zero-length pick', () => {
    expect(
      buildActiveDimension({
        activeTool: 'dimensionHorizontalBaseline',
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
