import { describe, expect, it } from 'vitest';
import { nextMenuIndex } from './menuNavigation';

describe('nextMenuIndex', () => {
  it('moves with the arrow keys and wraps around', () => {
    expect(nextMenuIndex('ArrowDown', 0, 3)).toBe(1);
    expect(nextMenuIndex('ArrowDown', 2, 3)).toBe(0);
    expect(nextMenuIndex('ArrowUp', 1, 3)).toBe(0);
    expect(nextMenuIndex('ArrowUp', 0, 3)).toBe(2);
  });

  it('jumps to the first and last entry', () => {
    expect(nextMenuIndex('Home', 2, 3)).toBe(0);
    expect(nextMenuIndex('End', 0, 3)).toBe(2);
  });

  it('ignores other keys', () => {
    expect(nextMenuIndex('a', 1, 3)).toBeNull();
    expect(nextMenuIndex('Enter', 1, 3)).toBeNull();
  });
});
