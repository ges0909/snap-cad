import { describe, expect, it } from 'vitest';
import { bringToFront, sendToBack } from './zorder';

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
