import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  GeometryEntityData,
  LayerData,
  PolylineEntityData,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import {
  buildActiveDimension,
  obliqueBaselineOffset,
  resolveDimension,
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

function polyline(id: string, vertices: { x: number; y: number }[]) {
  return {
    id,
    type: 'polyline',
    layerId: 'layer-0',
    vertices,
    closed: false,
  } satisfies PolylineEntityData;
}

const forward = polyline('chain-forward', [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 20, y: 0 },
  { x: 30, y: 0 },
]);
const reverse = polyline('chain-reverse', [
  { x: 0, y: 0 },
  { x: -10, y: 0 },
  { x: -20, y: 0 },
  { x: -30, y: 0 },
]);
const entities: GeometryEntityData[] = [forward, reverse];

const vertexAnchor = (
  entityId: string,
  vertexIndex: number,
  fallbackPoint: { x: number; y: number },
): DimensionAnchorRef => ({
  entityId,
  anchorType: 'vertex',
  vertexIndex,
  fallbackPoint,
});

const document: ScattoCadDocument = {
  format: 'scattocad',
  version: 1,
  units: 'mm',
  precision: 2,
  activeLayerId: 'layer-0',
  layers,
  entities,
  dimensions: [],
};

function buildOblique(
  base: { x: number; y: number },
  target: { x: number; y: number },
  baseAnchor: DimensionAnchorRef,
  targetAnchor: DimensionAnchorRef,
  stackIndex: number,
) {
  return buildActiveDimension({
    activeTool: 'dimensionObliqueBaseline',
    dimensionPoints: [base, target],
    dimensionAnchors: [baseAnchor, targetAnchor],
    dimensionBaselineIndex: stackIndex,
    dimensionBaselineSpacing: 10,
    layers,
    activeLayerId: 'layer-0',
    entities,
    place: target,
    id: `dim-${stackIndex}`,
  });
}

describe('oblique baseline offset', () => {
  it('stacks increasing magnitudes from the stack index', () => {
    const base = { x: 0, y: 0 };
    const offsets = [0, 1, 2].map((index) =>
      obliqueBaselineOffset(base, { x: 10, y: 0 }, index, 10),
    );
    expect(offsets).toEqual([10, 20, 30]);
    expect(offsets[1]! - offsets[0]!).toBe(10);
    expect(offsets[2]! - offsets[1]!).toBe(10);
    // Direction does not change the magnitude.
    expect(obliqueBaselineOffset(base, { x: 3, y: 4 }, 0, 10)).toBe(10);
    expect(obliqueBaselineOffset(base, { x: -10, y: 0 }, 2, 10)).toBe(30);
  });

  it('rejects zero-length targets within the epsilon', () => {
    expect(
      obliqueBaselineOffset({ x: 2, y: 3 }, { x: 2, y: 3 }, 0, 10),
    ).toBeNull();
    expect(
      obliqueBaselineOffset({ x: 2, y: 3 }, { x: 2 + 5e-10, y: 3 }, 1, 10),
    ).toBeNull();
  });
});

describe('oblique baseline dimensions', () => {
  it('builds associative aligned dimensions on the dimensions layer', () => {
    const baseAnchor = vertexAnchor('chain-forward', 0, { x: 0, y: 0 });
    const build = (stackIndex: number) =>
      buildOblique(
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        baseAnchor,
        vertexAnchor('chain-forward', 1, { x: 10, y: 0 }),
        stackIndex,
      );

    const first = build(0);
    const second = build(1);
    expect(first).toMatchObject({
      type: 'dimension_aligned',
      layerId: 'layer-dimensions',
      anchor1: baseAnchor,
      offsetDistance: 10,
    });
    expect(second).toMatchObject({
      type: 'dimension_aligned',
      anchor1: baseAnchor,
      offsetDistance: 20,
    });
  });

  it('builds no dimension for a zero-length pick', () => {
    const baseAnchor = vertexAnchor('chain-forward', 0, { x: 0, y: 0 });
    expect(
      buildOblique({ x: 0, y: 0 }, { x: 0, y: 0 }, baseAnchor, baseAnchor, 0),
    ).toBeNull();
  });

  it('stacks collinear targets and flips the side for reversed picks', () => {
    const forwardBase = vertexAnchor('chain-forward', 0, { x: 0, y: 0 });
    const forwardDims = [1, 2, 3].map((vertexIndex, stackIndex) =>
      buildOblique(
        { x: 0, y: 0 },
        { x: vertexIndex * 10, y: 0 },
        forwardBase,
        vertexAnchor('chain-forward', vertexIndex, {
          x: vertexIndex * 10,
          y: 0,
        }),
        stackIndex,
      ),
    );
    // Every dimension keeps the same associative base anchor.
    for (const dimension of forwardDims) {
      expect(dimension?.type).toBe('dimension_aligned');
      if (dimension?.type === 'dimension_aligned') {
        expect(dimension.anchor1).toBe(forwardBase);
      }
    }

    // Resolved geometry: the dimension line (segments[2]) stacks at
    // y = 10, 20, 30 on the perpendicular side of base → target.
    const forwardLines = forwardDims.map((dimension) => {
      const geometry = resolveDimension(dimension!, document);
      return geometry.segments[2]!;
    });
    for (const [index, [a, b]] of forwardLines.entries()) {
      expect(a.x).toBeCloseTo(0);
      expect(a.y).toBeCloseTo((index + 1) * 10);
      expect(b.x).toBeCloseTo((index + 1) * 10);
      expect(b.y).toBeCloseTo((index + 1) * 10);
    }

    // Reversed pick direction: base → target points the other way, so the
    // resolved dimension lines land on the opposite side.
    const reverseBase = vertexAnchor('chain-reverse', 0, { x: 0, y: 0 });
    const reverseDims = [1, 2, 3].map((vertexIndex, stackIndex) =>
      buildOblique(
        { x: 0, y: 0 },
        { x: -vertexIndex * 10, y: 0 },
        reverseBase,
        vertexAnchor('chain-reverse', vertexIndex, {
          x: -vertexIndex * 10,
          y: 0,
        }),
        stackIndex,
      ),
    );
    const reverseLines = reverseDims.map((dimension) => {
      const geometry = resolveDimension(dimension!, document);
      return geometry.segments[2]!;
    });
    for (const [index, [a, b]] of reverseLines.entries()) {
      expect(a.x).toBeCloseTo(0);
      expect(a.y).toBeCloseTo(-(index + 1) * 10);
      expect(b.x).toBeCloseTo(-(index + 1) * 10);
      expect(b.y).toBeCloseTo(-(index + 1) * 10);
    }
  });

  it('uses the own aligned direction for non-collinear targets', () => {
    const diagonal = polyline('chain-diagonal', [
      { x: 0, y: 0 },
      { x: 0, y: 10 },
    ]);
    const diagonalDocument: ScattoCadDocument = {
      ...document,
      entities: [diagonal],
    };
    const baseAnchor = vertexAnchor('chain-diagonal', 0, { x: 0, y: 0 });
    const dimension = buildActiveDimension({
      activeTool: 'dimensionObliqueBaseline',
      dimensionPoints: [
        { x: 0, y: 0 },
        { x: 0, y: 10 },
      ],
      dimensionAnchors: [
        baseAnchor,
        vertexAnchor('chain-diagonal', 1, { x: 0, y: 10 }),
      ],
      dimensionBaselineIndex: 0,
      dimensionBaselineSpacing: 10,
      layers,
      activeLayerId: 'layer-0',
      entities: [diagonal],
      place: { x: 0, y: 10 },
    });
    expect(dimension).toMatchObject({
      type: 'dimension_aligned',
      offsetDistance: 10,
    });
    // Direction (0, 1): the perpendicular points along -x.
    const geometry = resolveDimension(dimension!, diagonalDocument);
    const [a, b] = geometry.segments[2]!;
    expect(a.x).toBeCloseTo(-10);
    expect(a.y).toBeCloseTo(0);
    expect(b.x).toBeCloseTo(-10);
    expect(b.y).toBeCloseTo(10);
  });
});
