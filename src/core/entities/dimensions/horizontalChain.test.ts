import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  GeometryEntityData,
  LayerData,
} from '../../storage/DocumentSchema';
import { buildActiveDimension, chainOffset } from '.';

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

describe('chain dimensions', () => {
  it('fixes the horizontal side from the first pick direction and keeps it on reversal', () => {
    expect(
      chainOffset({ x: 0, y: 0 }, { x: 10, y: 0 }, 10, null, 'horizontal'),
    ).toBe(10);
    expect(
      chainOffset({ x: 0, y: 0 }, { x: -10, y: 0 }, 10, null, 'horizontal'),
    ).toBe(-10);
    // Direction change after the first segment must not flip the offset.
    expect(
      chainOffset({ x: 10, y: 0 }, { x: 0, y: 0 }, 10, 10, 'horizontal'),
    ).toBe(10);
    expect(
      chainOffset({ x: 0, y: 0 }, { x: 10, y: 0 }, 10, -10, 'horizontal'),
    ).toBe(-10);
  });

  it('rejects zero and near-zero deltaX even with a fixed offset', () => {
    expect(
      chainOffset({ x: 2, y: 3 }, { x: 2, y: 3 }, 10, null, 'horizontal'),
    ).toBeNull();
    expect(
      chainOffset({ x: 2, y: 3 }, { x: 2, y: 8 }, 10, null, 'horizontal'),
    ).toBeNull();
    expect(
      chainOffset({ x: 2, y: 3 }, { x: 2 + 5e-10, y: 3 }, 10, 10, 'horizontal'),
    ).toBeNull();
  });

  it('fixes the vertical side from the first pick direction and keeps it on reversal', () => {
    expect(
      chainOffset({ x: 0, y: 0 }, { x: 0, y: 10 }, 10, null, 'vertical'),
    ).toBe(10);
    expect(
      chainOffset({ x: 0, y: 0 }, { x: 0, y: -10 }, 10, null, 'vertical'),
    ).toBe(-10);
    expect(
      chainOffset({ x: 0, y: 10 }, { x: 0, y: 0 }, 10, 10, 'vertical'),
    ).toBe(10);
    expect(
      chainOffset({ x: 0, y: 0 }, { x: 0, y: 10 }, 10, -10, 'vertical'),
    ).toBe(-10);
  });

  it('rejects zero and near-zero deltaY even with a fixed offset', () => {
    expect(
      chainOffset({ x: 2, y: 3 }, { x: 2, y: 3 }, 10, null, 'vertical'),
    ).toBeNull();
    expect(
      chainOffset({ x: 2, y: 3 }, { x: 8, y: 3 }, 10, null, 'vertical'),
    ).toBeNull();
    expect(
      chainOffset({ x: 2, y: 3 }, { x: 2, y: 3 + 5e-10 }, 10, 10, 'vertical'),
    ).toBeNull();
  });

  it('chains anchor1 of each segment to the previous anchor2 with one shared offset', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 25, y: 0 },
      { x: 40, y: 0 },
    ];
    const anchors = points.map((point) => anchorAt(point.x));
    const build = (
      from: number,
      to: number,
      fixedOffset: number | null,
      id: string,
    ) => {
      const dimension = buildActiveDimension({
        activeTool: 'dimensionHorizontalChain',
        dimensionPoints: [points[from]!, points[to]!],
        dimensionAnchors: [anchors[from]!, anchors[to]!],
        dimensionBaselineSpacing: 10,
        dimensionChainOffset: fixedOffset,
        layers,
        activeLayerId: 'layer-0',
        entities,
        place: points[to]!,
        id,
      });
      if (!dimension || dimension.type !== 'dimension_linear')
        throw new Error('expected a linear dimension');
      return dimension;
    };
    // Segment 1 fixes the offset; segments 2 and 3 reuse it, even though the
    // last pick runs right-to-left.
    const picks = [
      build(0, 1, null, 'dim-1'),
      build(1, 2, 10, 'dim-2'),
      build(2, 3, 10, 'dim-3'),
    ];
    const reversed = build(3, 2, 10, 'dim-reversed');

    for (const [index, dimension] of picks.entries()) {
      expect(dimension).toMatchObject({
        type: 'dimension_linear',
        layerId: 'layer-dimensions',
        orientation: 'horizontal',
        offsetDistance: 10,
      });
      expect(dimension.anchor1).toEqual(anchors[index]!);
      expect(dimension.anchor2).toEqual(anchors[index + 1]!);
    }
    // anchor1 of every later segment is the previous segment's anchor2.
    expect(picks[1]!.anchor1).toEqual(picks[0]!.anchor2);
    expect(picks[2]!.anchor1).toEqual(picks[1]!.anchor2);
    expect(reversed.offsetDistance).toBe(10);
    expect(reversed.anchor1).toEqual(anchors[3]!);
    expect(reversed.anchor2).toEqual(anchors[2]!);
  });

  it.each(['dimensionHorizontalChain', 'dimensionVerticalChain'] as const)(
    'builds no dimension for a zero-length %s pick',
    (activeTool) => {
      expect(
        buildActiveDimension({
          activeTool,
          dimensionPoints: [
            { x: 5, y: 0 },
            { x: 5, y: 0 },
          ],
          dimensionAnchors: [anchorAt(5), anchorAt(5)],
          dimensionBaselineSpacing: 10,
          dimensionChainOffset: 10,
          layers,
          activeLayerId: 'layer-0',
          entities,
          place: { x: 5, y: 0 },
        }),
      ).toBeNull();
    },
  );

  it('chains vertical anchors with one fixed offset across a direction reversal', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0, y: 10 },
      { x: 0, y: 25 },
      { x: 0, y: 40 },
    ];
    const anchors = points.map((point) => ({
      ...anchorAt(0),
      fallbackPoint: point,
    }));
    const build = (
      from: number,
      to: number,
      fixedOffset: number | null,
      id: string,
    ) => {
      const dimension = buildActiveDimension({
        activeTool: 'dimensionVerticalChain',
        dimensionPoints: [points[from]!, points[to]!],
        dimensionAnchors: [anchors[from]!, anchors[to]!],
        dimensionBaselineSpacing: 10,
        dimensionChainOffset: fixedOffset,
        layers,
        activeLayerId: 'layer-0',
        entities,
        place: points[to]!,
        id,
      });
      if (!dimension || dimension.type !== 'dimension_linear')
        throw new Error('expected a linear dimension');
      return dimension;
    };

    const picks = [
      build(0, 1, null, 'vertical-1'),
      build(1, 2, 10, 'vertical-2'),
      build(2, 1, 10, 'vertical-reversed'),
    ];
    expect(
      picks.every(
        (dimension) =>
          dimension.orientation === 'vertical' &&
          dimension.offsetDistance === 10 &&
          dimension.layerId === 'layer-dimensions',
      ),
    ).toBe(true);
    expect(picks[1]!.anchor1).toEqual(picks[0]!.anchor2);
    expect(picks[2]!.anchor1).toEqual(picks[1]!.anchor2);
    expect(picks[2]!.anchor2).toEqual(anchors[1]);
  });

  it('leaves baseline stacking untouched by chain state', () => {
    const baseAnchor = anchorAt(0);
    const targetAnchor = anchorAt(10);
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
        dimensionChainOffset: -99,
        layers,
        activeLayerId: 'layer-0',
        entities,
        place: { x: 10, y: 0 },
        id: `dim-${stackIndex}`,
      });

    expect(build(0)).toMatchObject({ offsetDistance: 10 });
    expect(build(1)).toMatchObject({ offsetDistance: 20 });
  });
});
