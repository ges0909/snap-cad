import { describe, expect, it } from 'vitest';
import type { GeometryEntityData } from '../storage/DocumentSchema';
import { computeSelectedGroup } from './selection';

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

  it('returns false when one selected entity has no groupId', () => {
    const entities = [line('a', 'g1'), line('b')];
    expect(computeSelectedGroup(entities, ['a', 'b'])).toBe(false);
  });

  it('returns false for unknown ids', () => {
    const entities = [line('a', 'g1')];
    expect(computeSelectedGroup(entities, ['a', 'missing'])).toBe(false);
  });
});
