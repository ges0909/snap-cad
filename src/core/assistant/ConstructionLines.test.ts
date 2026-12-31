import { describe, expect, it } from 'vitest';
import {
  parseConstructionAngles,
  projectConstructionLines,
} from './ConstructionLines';
import type { WakePoint } from './SnapTypes';

const wake = (angle?: number): WakePoint => ({
  id: 'wake-1',
  point: { x: 0, y: 0 },
  type: 'endpoint',
  entityIds: ['a'],
  activatedAt: 0,
  ...(angle !== undefined ? { angle } : {}),
});

describe('projectConstructionLines', () => {
  it('dedupes wake guide angles that overlap the base angles', () => {
    // Hovered edge angle 0 equals a base angle: without dedupe this yields
    // four guides with duplicate ids ("wake-1:0" twice, etc.).
    const lines = projectConstructionLines([wake(0)], undefined, [
      0,
      Math.PI / 2,
    ]);
    expect(lines.map((line) => line.id)).toEqual([
      'wake-1:0',
      `wake-1:${Math.PI / 2}`,
    ]);
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
  });

  it('dedupes the perpendicular inferred angle when it overlaps a base angle', () => {
    // Hovered edge angle π/2: its perpendicular (π) and itself collide with
    // base angles; angle 0 appears only once.
    const lines = projectConstructionLines([wake(Math.PI / 2)], undefined, [
      0,
      Math.PI / 2,
    ]);
    expect(lines.map((line) => line.angle)).toEqual([0, Math.PI / 2, Math.PI]);
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
  });

  it('dedupes overlapping base and additional anchor angles', () => {
    const lines = projectConstructionLines(
      [],
      { x: 1, y: 2 },
      [0, Math.PI / 2],
      [Math.PI / 2, Math.PI / 4],
    );
    expect(lines.map((line) => line.id)).toEqual([
      'anchor:0',
      `anchor:${Math.PI / 2}`,
      `anchor:${Math.PI / 4}`,
    ]);
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
  });

  it('keeps duplicate-free angle lists unchanged', () => {
    const lines = projectConstructionLines(
      [wake(Math.PI / 4)],
      { x: 3, y: 4 },
      [0, Math.PI / 2],
      [Math.PI / 4, -Math.PI / 4],
    );
    expect(lines.map((line) => line.id)).toEqual([
      'wake-1:0',
      `wake-1:${Math.PI / 2}`,
      `wake-1:${Math.PI / 4}`,
      `wake-1:${(Math.PI / 4) * 3}`,
      'anchor:0',
      `anchor:${Math.PI / 2}`,
      `anchor:${Math.PI / 4}`,
      `anchor:${-Math.PI / 4}`,
    ]);
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
  });
});

describe('parseConstructionAngles', () => {
  it('parses semicolon-separated degree values into radians', () => {
    expect(parseConstructionAngles('0;45;90')).toEqual([
      0,
      Math.PI / 4,
      Math.PI / 2,
    ]);
  });

  it('handles whitespace and negative values', () => {
    expect(parseConstructionAngles(' 30 ; -45 ')).toEqual([
      Math.PI / 6,
      -Math.PI / 4,
    ]);
  });

  it('returns null for empty or invalid input', () => {
    expect(parseConstructionAngles('')).toBeNull();
    expect(parseConstructionAngles('   ')).toBeNull();
    expect(parseConstructionAngles('abc')).toBeNull();
    expect(parseConstructionAngles('0;abc;90')).toBeNull();
    expect(parseConstructionAngles('0;;90')).toBeNull();
    expect(parseConstructionAngles('0;')).toBeNull();
    expect(parseConstructionAngles('0;Infinity')).toBeNull();
  });
});
