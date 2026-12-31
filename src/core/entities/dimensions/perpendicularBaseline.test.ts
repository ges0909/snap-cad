import { describe, expect, it } from 'vitest';
import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  LineEntityData,
  PerpendicularBaselineDimensionData,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import { translateEntity } from '../geometry';
import { dimensionsWithTargets } from '../integrity';
import {
  buildActiveDimension,
  makeDimensionAnchor,
  makeLineParameterAnchor,
  measurePerpendicularBaseline,
  resolveAnchor,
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
const targetLine: LineEntityData = {
  id: 'target-line',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 30, y: 40 },
  end: { x: 30, y: 60 },
};
const entities: GeometryEntityData[] = [baseline, targetLine];
const baseAnchor = makeLineParameterAnchor({ x: 10, y: 0 }, baseline)!;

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

function freeAnchor(point: { x: number; y: number }): DimensionAnchorRef {
  return makeDimensionAnchor(point, null, entities);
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

function build(
  target: { x: number; y: number },
  stackIndex = 0,
  targetAnchor: DimensionAnchorRef = freeAnchor(target),
  currentEntities: readonly GeometryEntityData[] = entities,
): DimensionEntityData | null {
  return buildActiveDimension({
    activeTool: 'dimensionPerpendicularBaseline',
    dimensionPerpendicularBaselineId: baseline.id,
    dimensionPoints: [{ x: 10, y: 0 }, target],
    dimensionAnchors: [baseAnchor, targetAnchor],
    dimensionBaselineIndex: stackIndex,
    dimensionBaselineSpacing: 10,
    layers,
    activeLayerId: 'layer-0',
    entities: currentEntities,
    place: target,
    id: `dim-${stackIndex}`,
  });
}

function perpendicular(
  dimension: DimensionEntityData | null,
): PerpendicularBaselineDimensionData {
  if (dimension?.type !== 'dimension_perpendicularBaseline')
    throw new Error('expected perpendicular baseline dimension');
  return dimension;
}

describe('perpendicular baseline calculation examples', () => {
  it('measures P=(30,40) as 40 and stacks the first dimension line to x=40', () => {
    const target = { x: 30, y: 40 };
    const measurement = measurePerpendicularBaseline(baseline, target)!;
    expect(measurement.projection).toEqual({ x: 30, y: 0 });
    expect(measurement.distance).toBe(40);

    const dimension = perpendicular(build(target));
    expect(dimension).toMatchObject({
      type: 'dimension_perpendicularBaseline',
      baselineEntityId: 'baseline',
      layerId: 'layer-dimensions',
      offsetDistance: 10,
      anchor1: baseAnchor,
    });
    expect(dimension.textOverride).toBeUndefined();
    const geometry = resolveDimension(dimension, document());
    expect(geometry.text).toBe('40.00');
    expect(geometry.perpendicular?.projection).toEqual({ x: 30, y: 0 });
    expect(geometry.perpendicular?.target).toEqual(target);
    expect(geometry.segments).toHaveLength(3);
    expect(geometry.segments[2]).toEqual([
      { x: 40, y: 0 },
      { x: 40, y: 40 },
    ]);
    expect(geometry.textPosition).toEqual({ x: 40, y: 20 });
  });

  it('uses the absolute distance for Q=(60,-20) and stacks the second line to x=80', () => {
    const target = { x: 60, y: -20 };
    const measurement = measurePerpendicularBaseline(baseline, target)!;
    expect(measurement.projection).toEqual({ x: 60, y: 0 });
    expect(measurement.distance).toBe(20);

    const dimension = perpendicular(build(target, 1));
    expect(dimension.offsetDistance).toBe(20);
    const geometry = resolveDimension(dimension, document());
    expect(geometry.text).toBe('20.00');
    expect(geometry.segments[2]).toEqual([
      { x: 80, y: 0 },
      { x: 80, y: -20 },
    ]);
  });

  it('reverses the initial sign before the base and keeps it after target edits', () => {
    const initialTarget = { x: -20, y: 30 };
    const initialLine = { ...targetLine, start: initialTarget };
    const initialEntities = [baseline, initialLine];
    const dimension = perpendicular(
      build(
        initialTarget,
        0,
        endpointAnchor(initialLine, initialTarget),
        initialEntities,
      ),
    );
    expect(dimension.offsetDistance).toBe(-10);
    expect(
      resolveDimension(dimension, document(initialEntities)).segments[2],
    ).toEqual([
      { x: -30, y: 0 },
      { x: -30, y: 30 },
    ]);

    // The target crosses to the other side of the base. The stored sign must
    // not be recomputed from the new projection.
    const movedLine = translateEntity(initialLine, { x: 70, y: 20 });
    const movedEntities = [baseline, movedLine];
    const geometry = resolveDimension(dimension, document(movedEntities));
    expect(dimension.offsetDistance).toBe(-10);
    expect(geometry.perpendicular?.projection).toEqual({ x: 50, y: 0 });
    expect(geometry.segments[2]).toEqual([
      { x: 40, y: 0 },
      { x: 40, y: 50 },
    ]);
    expect(geometry.text).toBe('50.00');
  });
});

describe('perpendicular baseline associativity and guards', () => {
  it('keeps the base parameter and follows baseline and target movement', () => {
    const target = { x: 30, y: 40 };
    const dimension = perpendicular(
      build(target, 0, endpointAnchor(targetLine, target)),
    );
    const delta = { x: 5, y: 7 };
    const movedEntities = entities.map((entity) =>
      translateEntity(entity, delta),
    );
    const movedBaseline = movedEntities[0] as LineEntityData;
    expect(resolveAnchor(baseAnchor, movedEntities)).toEqual({ x: 15, y: 7 });
    expect(baseAnchor.lineParameter).toBe(0.1);

    const geometry = resolveDimension(dimension, document(movedEntities));
    expect(geometry.perpendicular?.projection).toEqual({ x: 35, y: 7 });
    expect(geometry.perpendicular?.target).toEqual({ x: 35, y: 47 });
    expect(geometry.segments[2]).toEqual([
      { x: 45, y: 7 },
      { x: 45, y: 47 },
    ]);
    expect(geometry.text).toBe('40.00');
    expect(movedBaseline.start).toEqual({ x: 5, y: 7 });
  });

  it('rejects targets on or within epsilon of the baseline', () => {
    expect(build({ x: 30, y: 0 })).toBeNull();
    expect(build({ x: 30, y: 1e-10 })).toBeNull();
    expect(build({ x: 30, y: -1e-10 })).toBeNull();
  });

  it('prunes a deleted baseline without phantom geometry or dangling references', () => {
    const dimension = perpendicular(build({ x: 30, y: 40 }));
    expect(dimensionsWithTargets([dimension], [targetLine], entities)).toEqual(
      [],
    );
    const geometry = resolveDimension(dimension, document([targetLine]));
    expect(geometry.segments).toEqual([]);
    expect(geometry.terminators).toEqual([]);
    expect(geometry.text).toBe('');
  });

  it('freezes a deleted target but retains a valid baseline reference', () => {
    const target = { x: 30, y: 40 };
    const dimension = perpendicular(
      build(target, 0, endpointAnchor(targetLine, target)),
    );
    const result = dimensionsWithTargets([dimension], [baseline], entities);
    expect(result).toHaveLength(1);
    const kept = perpendicular(result[0]!);
    expect(kept.baselineEntityId).toBe('baseline');
    expect(kept.anchor1.entityId).toBe('baseline');
    expect(kept.anchor2.entityId).toBe('');
    expect(kept.anchor2.fallbackPoint).toEqual(target);
  });
});
