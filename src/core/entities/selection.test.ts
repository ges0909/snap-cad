import { describe, expect, it } from 'vitest';
import type {
  DimensionEntityData,
  GeometryEntityData,
} from '../storage/DocumentSchema';
import {
  computeSelectedGroup,
  pointsInArea,
  selectedLayerId,
} from './selection';

function line(id: string, groupId?: string): GeometryEntityData {
  return {
    id,
    type: 'line',
    layerId: 'layer-1',
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
    groupId,
  };
}

describe('computeSelectedGroup', () => {
  it('returns false for empty selection', () => {
    expect(computeSelectedGroup([line('a', 'g1')], [])).toBe(false);
  });

  it('returns true when all selected entities have a groupId', () => {
    const entities = [line('a', 'g1'), line('b', 'g1'), line('c', 'g2')];
    expect(computeSelectedGroup(entities, ['a', 'b'])).toBe(true);
  });

  it('returns false when selected entities belong to different groups', () => {
    const entities = [line('a', 'g1'), line('b', 'g2'), line('c', 'g1')];
    expect(computeSelectedGroup(entities, ['a', 'b'])).toBe(false);
    expect(computeSelectedGroup(entities, ['a', 'b', 'c'])).toBe(false);
    expect(computeSelectedGroup(entities, ['a', 'c'])).toBe(true);
  });

  it('returns false when one selected entity has no groupId', () => {
    const entities = [line('a', 'g1'), line('b')];
    expect(computeSelectedGroup(entities, ['a', 'b'])).toBe(false);
  });

  it('returns false for unknown ids', () => {
    const entities = [line('a', 'g1')];
    expect(computeSelectedGroup(entities, ['a', 'missing'])).toBe(false);
  });
});

function lineOnLayer(id: string, layerId: string): GeometryEntityData {
  return { ...line(id), layerId };
}

function radialDimension(id: string, layerId: string): DimensionEntityData {
  return {
    id,
    type: 'dimension_radial',
    layerId,
    mode: 'radius',
    targetEntityId: 'a',
    leaderAngle: 0,
    leaderLength: 1,
  };
}

describe('selectedLayerId', () => {
  it('returns the layer of a single selected entity', () => {
    const entities = [lineOnLayer('a', 'layer-1'), lineOnLayer('b', 'layer-2')];
    expect(selectedLayerId(entities, [], ['a'], [])).toBe('layer-1');
  });

  it('returns the shared layer for a same-layer multi-selection', () => {
    const entities = [lineOnLayer('a', 'layer-1'), lineOnLayer('b', 'layer-1')];
    expect(selectedLayerId(entities, [], ['a', 'b'], [])).toBe('layer-1');
  });

  it('returns undefined for mixed layers or an empty selection', () => {
    const entities = [lineOnLayer('a', 'layer-1'), lineOnLayer('b', 'layer-2')];
    expect(selectedLayerId(entities, [], ['a', 'b'], [])).toBeUndefined();
    expect(selectedLayerId(entities, [], [], [])).toBeUndefined();
  });

  it('includes selected dimensions', () => {
    const dimensions = [radialDimension('d', 'layer-2')];
    expect(selectedLayerId([], dimensions, [], ['d'])).toBe('layer-2');
  });
});

describe('pointsInArea', () => {
  const layer = (id: string, visible = true, locked = false) => ({
    id,
    name: id,
    color: '#000000',
    lineWidth: 1,
    lineStyle: 'solid' as const,
    visible,
    locked,
  });
  const segment = (id: string, layerId: string): GeometryEntityData => ({
    id,
    type: 'line',
    layerId,
    start: { x: 0, y: 0 },
    end: { x: 10, y: 0 },
  });

  it('collects points inside the area on visible, unlocked layers only', () => {
    const entities = [
      segment('a', 'open'),
      segment('hidden', 'hidden'),
      segment('locked', 'locked'),
    ];
    const layers = [
      layer('open'),
      layer('hidden', false),
      layer('locked', true, true),
    ];
    // The area is given corner to corner in any order and includes its edges.
    expect(
      pointsInArea(entities, layers, { x: 10, y: 1 }, { x: -1, y: -1 }),
    ).toEqual([
      { entityId: 'a', index: 0 },
      { entityId: 'a', index: 1 },
    ]);
    expect(
      pointsInArea(entities, layers, { x: 5, y: 1 }, { x: 11, y: -1 }),
    ).toEqual([{ entityId: 'a', index: 1 }]);
  });

  it('adds to existing points without duplicates and honours the mask', () => {
    const entities = [segment('a', 'open'), segment('b', 'open')];
    const layers = [layer('open')];
    expect(
      pointsInArea(
        entities,
        layers,
        { x: -1, y: -1 },
        { x: 1, y: 1 },
        [{ entityId: 'a', index: 0 }],
        (entity) => entity.id === 'a',
      ),
    ).toEqual([{ entityId: 'a', index: 0 }]);
  });

  it('collects rectangle corners like other control points', () => {
    const rectangle: GeometryEntityData = {
      id: 'rect',
      type: 'rectangle',
      layerId: 'open',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    const layers = [
      layer('open'),
      layer('hidden', false),
      layer('locked', true, true),
    ];
    // A fence around one corner collects only that point.
    expect(
      pointsInArea([rectangle], layers, { x: 9, y: 9 }, { x: 11, y: 11 }),
    ).toEqual([{ entityId: 'rect', index: 2 }]);
    // A fence around the whole rectangle collects all four corners.
    expect(
      pointsInArea([rectangle], layers, { x: -1, y: -1 }, { x: 11, y: 11 }),
    ).toEqual([
      { entityId: 'rect', index: 0 },
      { entityId: 'rect', index: 1 },
      { entityId: 'rect', index: 2 },
      { entityId: 'rect', index: 3 },
    ]);
    // Hidden or locked layers stay excluded.
    const hidden = { ...rectangle, layerId: 'hidden' };
    const locked = { ...rectangle, layerId: 'locked' };
    expect(
      pointsInArea(
        [hidden, locked],
        layers,
        { x: -1, y: -1 },
        { x: 11, y: 11 },
      ),
    ).toEqual([]);
  });
});
