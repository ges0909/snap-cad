import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  GeometryEntityData,
  LayerData,
  PolylineEntityData,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import { normalize, subtract } from '../../math/Vector2';
import { buildActiveDimension, obliqueChainOffset, resolveDimension } from '.';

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

// v0 → v1 → v2 run collinear on the x-axis, v3 branches off perpendicular
// from v1, v4 runs back from v2 against the first segment's direction.
const chain = polyline('oblique-chain', [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 20, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
]);
const entities: GeometryEntityData[] = [chain];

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

const vertexAnchor = (vertexIndex: number): DimensionAnchorRef => ({
  entityId: chain.id,
  anchorType: 'vertex',
  vertexIndex,
  fallbackPoint: chain.vertices[vertexIndex]!,
});

function buildObliqueChain(
  from: number,
  to: number,
  referenceDirection: { x: number; y: number } | null,
  id: string,
) {
  return buildActiveDimension({
    activeTool: 'dimensionObliqueChain',
    dimensionPoints: [chain.vertices[from]!, chain.vertices[to]!],
    dimensionAnchors: [vertexAnchor(from), vertexAnchor(to)],
    dimensionBaselineSpacing: 10,
    dimensionChainDirection: referenceDirection,
    layers,
    activeLayerId: 'layer-0',
    entities,
    place: chain.vertices[to]!,
    id,
  });
}

/** Resolved dimension line (segments[2]) of a built dimension. */
function dimensionLine(
  dimension: NonNullable<ReturnType<typeof buildObliqueChain>>,
) {
  const geometry = resolveDimension(dimension, document);
  return geometry.segments[2]!;
}

describe('oblique chain offset', () => {
  it('fixes a positive offset for the first segment in any direction', () => {
    expect(obliqueChainOffset({ x: 0, y: 0 }, { x: 10, y: 0 }, 10, null)).toBe(
      10,
    );
    expect(obliqueChainOffset({ x: 0, y: 0 }, { x: -10, y: 0 }, 10, null)).toBe(
      10,
    );
    expect(obliqueChainOffset({ x: 0, y: 0 }, { x: 3, y: 4 }, 10, null)).toBe(
      10,
    );
  });

  it('rejects zero and near-zero segments with and without a reference', () => {
    expect(
      obliqueChainOffset({ x: 2, y: 3 }, { x: 2, y: 3 }, 10, null),
    ).toBeNull();
    expect(
      obliqueChainOffset({ x: 2, y: 3 }, { x: 2, y: 3 }, 10, { x: 1, y: 0 }),
    ).toBeNull();
    expect(
      obliqueChainOffset({ x: 2, y: 3 }, { x: 2 + 5e-10, y: 3 }, 10, {
        x: 1,
        y: 0,
      }),
    ).toBeNull();
  });

  it('keeps the sign for aligned directions and flips it on reversal', () => {
    const reference = { x: 1, y: 0 };
    // Same direction along the reference.
    expect(
      obliqueChainOffset({ x: 10, y: 0 }, { x: 20, y: 0 }, 10, reference),
    ).toBe(10);
    // Collinear reversal opposes the reference.
    expect(
      obliqueChainOffset({ x: 20, y: 0 }, { x: 0, y: 0 }, 10, reference),
    ).toBe(-10);
    // A reversed reference flips the rule as well.
    expect(
      obliqueChainOffset({ x: 0, y: 0 }, { x: 10, y: 0 }, 10, { x: -1, y: 0 }),
    ).toBe(-10);
  });

  it('stays deterministic for non-collinear directions', () => {
    const reference = { x: 1, y: 0 };
    // Perpendicular (dot = 0) keeps the positive sign.
    expect(
      obliqueChainOffset({ x: 10, y: 0 }, { x: 10, y: 10 }, 10, reference),
    ).toBe(10);
    // Forward diagonal (dot > 0) keeps it, backward diagonals flip it.
    expect(
      obliqueChainOffset({ x: 0, y: 0 }, { x: 10, y: 10 }, 10, reference),
    ).toBe(10);
    expect(
      obliqueChainOffset({ x: 20, y: 0 }, { x: 10, y: 10 }, 10, reference),
    ).toBe(-10);
    expect(
      obliqueChainOffset({ x: 10, y: 10 }, { x: 0, y: 0 }, 10, reference),
    ).toBe(-10);
  });
});

describe('oblique chain dimensions', () => {
  it('builds aligned dimensions with chained anchors and one offset magnitude', () => {
    const first = buildObliqueChain(0, 1, null, 'dim-1');
    expect(first).toMatchObject({
      type: 'dimension_aligned',
      layerId: 'layer-dimensions',
      offsetDistance: 10,
    });
    if (!first || first.type !== 'dimension_aligned')
      throw new Error('expected an aligned dimension');
    expect(first.anchor1).toEqual(vertexAnchor(0));
    expect(first.anchor2).toEqual(vertexAnchor(1));

    // The first segment's direction becomes the reference for later segments.
    const reference = normalize(
      subtract(chain.vertices[1]!, chain.vertices[0]!),
    );
    const second = buildObliqueChain(1, 2, reference, 'dim-2');
    const third = buildObliqueChain(2, 0, reference, 'dim-3');
    for (const dimension of [second, third]) {
      expect(dimension?.type).toBe('dimension_aligned');
      if (dimension?.type !== 'dimension_aligned')
        throw new Error('expected an aligned dimension');
      // No baseline stacking: every segment keeps the spacing magnitude.
      expect(Math.abs(dimension.offsetDistance)).toBe(10);
    }
    if (
      !second ||
      second.type !== 'dimension_aligned' ||
      !third ||
      third.type !== 'dimension_aligned'
    )
      throw new Error('expected aligned dimensions');
    // anchor1 of every later segment is the previous segment's anchor2.
    expect(second.anchor1).toEqual(first.anchor2);
    expect(third.anchor1).toEqual(second.anchor2);
    expect(third.anchor2).toEqual(vertexAnchor(0));
    // The collinear reversal flips the stored sign, not the magnitude.
    expect(second.offsetDistance).toBe(10);
    expect(third.offsetDistance).toBe(-10);
  });

  it('builds no dimension for a zero-length pick', () => {
    expect(buildObliqueChain(1, 1, null, 'dim-zero')).toBeNull();
    expect(buildObliqueChain(1, 1, { x: 1, y: 0 }, 'dim-zero-ref')).toBeNull();
  });

  it('keeps collinear segments on one line and side across a reversal', () => {
    const reference = normalize(
      subtract(chain.vertices[1]!, chain.vertices[0]!),
    );
    const dimensions = [
      buildObliqueChain(0, 1, null, 'dim-1')!,
      buildObliqueChain(1, 2, reference, 'dim-2')!,
      buildObliqueChain(2, 0, reference, 'dim-3')!,
    ];
    // All three resolved dimension lines lie on y = 10, the side the first
    // segment picked — including the reversed third segment.
    const lines = dimensions.map(dimensionLine);
    expect(lines[0]![0].y).toBeCloseTo(10);
    expect(lines[0]![1].y).toBeCloseTo(10);
    expect(lines[1]![0].y).toBeCloseTo(10);
    expect(lines[1]![1].y).toBeCloseTo(10);
    expect(lines[2]![0].y).toBeCloseTo(10);
    expect(lines[2]![1].y).toBeCloseTo(10);
    // The reversed segment still spans its own endpoints on that line.
    expect(lines[2]![0].x).toBeCloseTo(20);
    expect(lines[2]![1].x).toBeCloseTo(0);
  });

  it('resolves a fresh reversed chain to the other side', () => {
    // Same points, clicked in reverse order: v2 → v1 → v0.
    const first = buildObliqueChain(2, 1, null, 'rev-1')!;
    const reference = normalize(
      subtract(chain.vertices[1]!, chain.vertices[2]!),
    );
    const second = buildObliqueChain(1, 0, reference, 'rev-2')!;
    expect(first.type).toBe('dimension_aligned');
    expect(second.type).toBe('dimension_aligned');
    if (
      first.type !== 'dimension_aligned' ||
      second.type !== 'dimension_aligned'
    )
      throw new Error('expected aligned dimensions');
    // The stored offsets stay positive; the reversed direction moves the
    // resolved geometry to the opposite side (y = -10).
    expect(first.offsetDistance).toBe(10);
    expect(second.offsetDistance).toBe(10);
    for (const [a, b] of [dimensionLine(first), dimensionLine(second)]) {
      expect(a.y).toBeCloseTo(-10);
      expect(b.y).toBeCloseTo(-10);
    }
  });

  it('follows the own segment direction for non-collinear segments', () => {
    const reference = normalize(
      subtract(chain.vertices[1]!, chain.vertices[0]!),
    );
    // Perpendicular branch v1 → v3 (dot = 0): positive sign, own direction.
    const perpendicular = buildObliqueChain(1, 3, reference, 'dim-perp')!;
    if (perpendicular.type !== 'dimension_aligned')
      throw new Error('expected an aligned dimension');
    expect(perpendicular.offsetDistance).toBe(10);
    const [pa, pb] = dimensionLine(perpendicular);
    // Direction (0, 1): the perpendicular points along -x.
    expect(pa.x).toBeCloseTo(0);
    expect(pa.y).toBeCloseTo(0);
    expect(pb.x).toBeCloseTo(0);
    expect(pb.y).toBeCloseTo(10);

    // Backward diagonal v2 → v4 (dot < 0): the sign flips so the resolved
    // offset vector still points to the reference side (positive y).
    const backward = buildObliqueChain(2, 4, reference, 'dim-back')!;
    if (backward.type !== 'dimension_aligned')
      throw new Error('expected an aligned dimension');
    expect(backward.offsetDistance).toBe(-10);
    const [ba, bb] = dimensionLine(backward);
    // Direction (-2/√5, 1/√5): the flipped offset vector is (2√5, 4√5).
    const root5 = Math.sqrt(5);
    expect(ba.x).toBeCloseTo(20 + 2 * root5);
    expect(ba.y).toBeCloseTo(4 * root5);
    expect(bb.x).toBeCloseTo(2 * root5);
    expect(bb.y).toBeCloseTo(10 + 4 * root5);
    // Offset vector of both non-collinear segments never points against the
    // reference perpendicular (0, 1): its y-component stays non-negative.
    expect(pa.y - chain.vertices[1]!.y).toBeGreaterThanOrEqual(0);
    expect(ba.y - chain.vertices[2]!.y).toBeGreaterThan(0);
  });
});
