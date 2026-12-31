import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  LineEntityData,
  PerpendicularChainDimensionData,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import { translateEntity } from '../geometry';
import { dimensionsWithTargets, remapDimensionsForSplit } from '../integrity';
import {
  makeDimensionAnchor,
  makeLineParameterAnchor,
  measurePerpendicularChain,
  perpendicularChainOffset,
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

const baseline: LineEntityData = {
  id: 'baseline',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 0, y: 0 },
  end: { x: 100, y: 0 },
};
// Target carriers for the acceptance points B, C, D and the reversal point E.
const lineB: LineEntityData = {
  id: 'line-b',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 30, y: 40 },
  end: { x: 35, y: 40 },
};
const lineC: LineEntityData = {
  id: 'line-c',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 30, y: 70 },
  end: { x: 35, y: 70 },
};
const lineD: LineEntityData = {
  id: 'line-d',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 60, y: 50 },
  end: { x: 65, y: 50 },
};
const lineE: LineEntityData = {
  id: 'line-e',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 30, y: -40 },
  end: { x: 35, y: -40 },
};
const entities: GeometryEntityData[] = [baseline, lineB, lineC, lineD, lineE];

const A = { x: 10, y: 0 };
const B = { x: 30, y: 40 };
const C = { x: 30, y: 70 };
const D = { x: 60, y: 50 };
const E = { x: 30, y: -40 };

const baseAnchor = makeLineParameterAnchor(A, baseline)!;

function document(
  currentEntities: readonly GeometryEntityData[] = entities,
): ScattoCadDocument {
  return {
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: 'layer-0',
    layers,
    entities: [...currentEntities],
    dimensions: [],
  };
}

function endpointAnchor(
  entity: LineEntityData,
  point: { x: number; y: number },
): DimensionAnchorRef {
  return makeDimensionAnchor(
    point,
    {
      type: 'endpoint',
      point,
      entityIds: [entity.id],
      screenDistance: 0,
    },
    [entity],
  );
}

const anchorB = endpointAnchor(lineB, B);
const anchorC = endpointAnchor(lineC, C);
const anchorD = endpointAnchor(lineD, D);
const anchorE = endpointAnchor(lineE, E);

/**
 * Literal constructor for existing perpendicular chain dimensions: the
 * creation tool is gone, so tests assemble the stored entity data directly.
 * offsetDistance is the signed offset fixed once from the first segment and
 * reused by every later segment; chainSegmentIndex is 0 for the
 * baseline-anchored first segment.
 */
function buildChain(
  anchor1: DimensionAnchorRef,
  anchor2: DimensionAnchorRef,
  offsetDistance: number,
  id: string,
  segmentIndex = 0,
): PerpendicularChainDimensionData {
  return {
    id,
    type: 'dimension_perpendicularChain',
    layerId: 'layer-dimensions',
    baselineEntityId: baseline.id,
    anchor1,
    anchor2,
    chainSegmentIndex: segmentIndex,
    offsetDistance,
  };
}

function chain(
  dimension: DimensionEntityData | null,
): PerpendicularChainDimensionData {
  if (dimension?.type !== 'dimension_perpendicularChain')
    throw new Error('expected perpendicular chain dimension');
  return dimension;
}

describe('perpendicular chain calculation examples', () => {
  it('measures A=(10,0) → B=(30,40) as 40 with offset +10 and line x=40', () => {
    const measurement = measurePerpendicularChain(baseline, A, B)!;
    expect(measurement.hA).toBe(0);
    expect(measurement.hB).toBe(40);
    expect(measurement.value).toBe(40);
    expect(measurement.projection).toEqual({ x: 30, y: 0 });

    const dimension = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    expect(dimension).toMatchObject({
      type: 'dimension_perpendicularChain',
      baselineEntityId: 'baseline',
      chainSegmentIndex: 0,
      layerId: 'layer-dimensions',
      offsetDistance: 10,
      anchor1: baseAnchor,
      anchor2: anchorB,
    });
    const geometry = resolveDimension(dimension, document());
    expect(geometry.text).toBe('40.00');
    expect(geometry.segments).toHaveLength(3);
    expect(geometry.segments[2]).toEqual([
      { x: 40, y: 0 },
      { x: 40, y: 40 },
    ]);
    expect(geometry.textPosition).toEqual({ x: 40, y: 20 });
    // Extension lines run parallel to the baseline (here: horizontal).
    expect(geometry.segments[0]![0].y).toBe(geometry.segments[0]![1].y);
    expect(geometry.segments[1]![0].y).toBe(geometry.segments[1]![1].y);
  });

  it('measures B → C=(30,70) as 30 with the unchanged offset and chained anchor', () => {
    const first = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    // anchor1 of the next segment is exactly the previous anchor2.
    const second = buildChain(first.anchor2, anchorC, 10, 'dim-2', 1);
    expect(second.offsetDistance).toBe(10);
    expect(second.chainSegmentIndex).toBe(1);
    expect(second.anchor1).toEqual(first.anchor2);
    const geometry = resolveDimension(second, document());
    expect(geometry.text).toBe('30.00');
    expect(geometry.segments[2]).toEqual([
      { x: 40, y: 40 },
      { x: 40, y: 70 },
    ]);
  });

  it('measures C → D=(60,50) as 20 with projection (60,0) and line (70,70)-(70,50)', () => {
    const first = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    const second = buildChain(first.anchor2, anchorC, 10, 'dim-2', 1);
    const third = buildChain(second.anchor2, anchorD, 10, 'dim-3', 2);
    expect(third.offsetDistance).toBe(10);
    expect(third.chainSegmentIndex).toBe(2);
    expect(third.anchor1).toEqual(second.anchor2);
    const geometry = resolveDimension(third, document());
    expect(geometry.text).toBe('20.00');
    expect(geometry.perpendicular?.projection).toEqual({ x: 60, y: 0 });
    expect(geometry.segments[2]).toEqual([
      { x: 70, y: 70 },
      { x: 70, y: 50 },
    ]);
    // Extension lines stay parallel to the x-axis.
    expect(geometry.segments[0]![0].y).toBe(geometry.segments[0]![1].y);
    expect(geometry.segments[1]![0].y).toBe(geometry.segments[1]![1].y);
  });
});

describe('perpendicular chain offset and guards', () => {
  it('fixes the sign once from base → projection, zero chooses positive', () => {
    expect(
      perpendicularChainOffset(A, { x: 30, y: 0 }, 10, { x: 1, y: 0 }, null),
    ).toBe(10);
    expect(
      perpendicularChainOffset(A, { x: 10, y: 0 }, 10, { x: 1, y: 0 }, null),
    ).toBe(10);
    expect(
      perpendicularChainOffset(A, { x: -20, y: 0 }, 10, { x: 1, y: 0 }, null),
    ).toBe(-10);
    // A fixed offset is reused unchanged, whatever the projection says.
    expect(
      perpendicularChainOffset(A, { x: -20, y: 0 }, 10, { x: 1, y: 0 }, 10),
    ).toBe(10);
    expect(
      perpendicularChainOffset(A, { x: 30, y: 0 }, 10, { x: 1, y: 0 }, -10),
    ).toBe(-10);
  });

  it('reverses the initial sign for a projection before the base', () => {
    const target = { x: -20, y: 30 };
    const dimension = buildChain(
      baseAnchor,
      makeDimensionAnchor(target, null, entities),
      -10,
      'dim-neg',
    );
    expect(dimension.offsetDistance).toBe(-10);
    const geometry = resolveDimension(dimension, document());
    expect(geometry.text).toBe('30.00');
    expect(geometry.segments[2]).toEqual([
      { x: -30, y: 0 },
      { x: -30, y: 30 },
    ]);
  });

  it('keeps the offset when the perpendicular direction reverses', () => {
    const first = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    // E=(30,-40) lies on the other side of the baseline: h flips sign.
    const second = buildChain(first.anchor2, anchorE, 10, 'dim-2', 1);
    expect(second.offsetDistance).toBe(10);
    const geometry = resolveDimension(second, document());
    expect(geometry.text).toBe('80.00');
    expect(geometry.segments[2]).toEqual([
      { x: 40, y: 40 },
      { x: 40, y: -40 },
    ]);
  });

  it('rejects a degenerate baseline', () => {
    const degenerate: LineEntityData = {
      ...baseline,
      id: 'degenerate',
      end: { x: 0, y: 0 },
    };
    expect(measurePerpendicularChain(degenerate, A, B)).toBeNull();
  });
});

describe('perpendicular chain associativity and pruning', () => {
  it('follows baseline and target movement with unchanged values', () => {
    const dimension = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    const delta = { x: 5, y: 7 };
    const movedEntities = entities.map((entity) =>
      translateEntity(entity, delta),
    );
    const geometry = resolveDimension(dimension, document(movedEntities));
    expect(geometry.text).toBe('40.00');
    expect(dimension.offsetDistance).toBe(10);
    expect(geometry.segments[2]).toEqual([
      { x: 45, y: 7 },
      { x: 45, y: 47 },
    ]);
    expect(baseAnchor.lineParameter).toBe(0.1);
  });

  it('prunes a deleted baseline without phantom geometry', () => {
    const dimension = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    const withoutBaseline = entities.filter(
      (entity) => entity.id !== 'baseline',
    );
    expect(
      dimensionsWithTargets([dimension], withoutBaseline, entities),
    ).toEqual([]);
    const geometry = resolveDimension(dimension, document(withoutBaseline));
    expect(geometry.segments).toEqual([]);
    expect(geometry.terminators).toEqual([]);
    expect(geometry.text).toBe('');
  });

  it('prunes the dimension when the baseline is split', () => {
    const dimension = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    const fragments: LineEntityData[] = [
      { ...baseline, id: 'frag-1', end: { x: 50, y: 0 } },
      { ...baseline, id: 'frag-2', start: { x: 50, y: 0 } },
    ];
    expect(remapDimensionsForSplit([dimension], baseline, fragments)).toEqual(
      [],
    );
  });

  it('freezes a deleted target but retains a valid baseline reference', () => {
    const first = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    const second = buildChain(first.anchor2, anchorC, 10, 'dim-2', 1);
    // Deleting line-b freezes anchor2 of the first and anchor1 of the second
    // segment at B; the baseline reference stays valid.
    const withoutB = entities.filter((entity) => entity.id !== 'line-b');
    const result = dimensionsWithTargets([first, second], withoutB, entities);
    expect(result).toHaveLength(2);
    const keptFirst = chain(result[0]!);
    const keptSecond = chain(result[1]!);
    expect(keptFirst.baselineEntityId).toBe('baseline');
    expect(keptFirst.anchor2.entityId).toBe('');
    expect(keptFirst.anchor2.fallbackPoint).toEqual(B);
    expect(keptSecond.anchor1.entityId).toBe('');
    expect(keptSecond.anchor1.fallbackPoint).toEqual(B);
    expect(keptSecond.anchor2).toEqual(anchorC);
  });

  it('remaps a split target entity for both chain anchors', () => {
    const first = buildChain(baseAnchor, anchorB, 10, 'dim-1', 0);
    const second = buildChain(first.anchor2, anchorC, 10, 'dim-2', 1);
    const fragments: LineEntityData[] = [
      { ...lineB, id: 'b-frag-1', end: { x: 32, y: 40 } },
      { ...lineB, id: 'b-frag-2', start: { x: 32, y: 40 } },
    ];
    const result = remapDimensionsForSplit([first, second], lineB, fragments);
    expect(result).toHaveLength(2);
    // B=(30,40) is the start of line-b and survives on the first fragment.
    const keptFirst = chain(result[0]!);
    const keptSecond = chain(result[1]!);
    expect(keptFirst.anchor2.entityId).toBe('b-frag-1');
    expect(keptSecond.anchor1.entityId).toBe('b-frag-1');
    expect(keptSecond.anchor2).toEqual(anchorC);
  });
});
