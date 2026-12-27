import { describe, expect, it } from 'vitest';
import { bringForward, bringToFront, sendBackward, sendToBack } from './zorder';

const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

describe('z-order', () => {
  it('bringToFront moves selected items to the end preserving order', () => {
    expect(
      bringToFront(items, new Set(['b', 'd'])).map((item) => item.id),
    ).toEqual(['a', 'c', 'b', 'd']);
  });

  it('sendToBack moves selected items to the start preserving order', () => {
    expect(
      sendToBack(items, new Set(['b', 'd'])).map((item) => item.id),
    ).toEqual(['b', 'd', 'a', 'c']);
  });

  it('bringForward moves noncontiguous and contiguous selections one step', () => {
    expect(
      bringForward(items, new Set(['a', 'c'])).map((item) => item.id),
    ).toEqual(['b', 'a', 'd', 'c']);
    expect(
      bringForward(items, new Set(['b', 'c'])).map((item) => item.id),
    ).toEqual(['a', 'd', 'b', 'c']);
  });

  it('sendBackward moves noncontiguous and contiguous selections one step', () => {
    expect(
      sendBackward(items, new Set(['b', 'd'])).map((item) => item.id),
    ).toEqual(['b', 'a', 'd', 'c']);
    expect(
      sendBackward(items, new Set(['b', 'c'])).map((item) => item.id),
    ).toEqual(['b', 'c', 'a', 'd']);
  });

  it('single-step ordering is a no-op at the boundaries and for unknown ids', () => {
    expect(bringForward(items, new Set(['d'])).map((item) => item.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(
      sendBackward(items, new Set(['a', 'missing'])).map((item) => item.id),
    ).toEqual(['a', 'b', 'c', 'd']);
  });

  it('ignores unknown ids and keeps all items', () => {
    expect(
      bringToFront(items, new Set(['missing'])).map((item) => item.id),
    ).toEqual(['a', 'b', 'c', 'd']);
    expect(sendToBack(items, new Set()).map((item) => item.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });
});
