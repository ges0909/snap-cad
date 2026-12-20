import { describe, expect, it } from 'vitest';
import { SpatialIndex } from './SpatialIndex';

describe('SpatialIndex', () => {
  it('loads, queries, inserts and removes indexed values', () => {
    const index = new SpatialIndex<string>();
    index.load([{ value: 'a', minX: 0, minY: 0, maxX: 2, maxY: 2 }]);
    index.insert({ value: 'b', minX: 5, minY: 5, maxX: 6, maxY: 6 });
    expect(index.search({ minX: 1, minY: 1, maxX: 3, maxY: 3 })).toEqual(['a']);
    index.remove('a');
    expect(index.all()).toEqual(['b']);
    index.clear();
    expect(index.all()).toEqual([]);
  });
});
