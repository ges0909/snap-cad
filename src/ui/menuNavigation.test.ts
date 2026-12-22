import { describe, expect, it } from 'vitest';
import { nextGridIndex } from './menuNavigation';

describe('nextGridIndex', () => {
  // 11 entries, 5 columns: two full rows and one lone entry (index 10).
  it('moves by one column or one row and stops at the edges', () => {
    expect(nextGridIndex('ArrowRight', 3, 11, 5)).toBe(4);
    expect(nextGridIndex('ArrowLeft', 0, 11, 5)).toBe(0);
    expect(nextGridIndex('ArrowDown', 2, 11, 5)).toBe(7);
    expect(nextGridIndex('ArrowUp', 2, 11, 5)).toBe(0);
  });

  it('reaches the last entry from the row above and returns from it', () => {
    expect(nextGridIndex('ArrowDown', 7, 11, 5)).toBe(10);
    expect(nextGridIndex('ArrowUp', 10, 11, 5)).toBe(5);
  });

  it('jumps to the ends and ignores other keys', () => {
    expect(nextGridIndex('Home', 6, 11, 5)).toBe(0);
    expect(nextGridIndex('End', 6, 11, 5)).toBe(10);
    expect(nextGridIndex('x', 6, 11, 5)).toBeNull();
  });
});
