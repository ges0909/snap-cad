import { expect } from 'vitest';
import type { LineEntityData, Point2D } from './storage/DocumentSchema';

/**
 * Shared helpers for unit tests, imported by test files only. Keeps the
 * copied id-counter and entity-factory helpers in one place instead of
 * repeating them in every test file.
 */

/** Fresh-id factory: each returned counter starts at 1 and prefixes the ids. */
export function makeIdFactory(prefix: string): () => string {
  let next = 0;
  return () => `${prefix}-${++next}`;
}

/** Line entity factory for a fixed layer; `extra` overrides the defaults. */
export function makeLineFactory(layerId: string) {
  return (
    id: string,
    start: Point2D,
    end: Point2D,
    extra: Partial<LineEntityData> = {},
  ): LineEntityData => ({
    id,
    layerId,
    type: 'line',
    start,
    end,
    ...extra,
  });
}

/** Trigonometry leaves float noise, so points compare with closeTo. */
export function expectPoint(
  actual: { x: number; y: number },
  x: number,
  y: number,
): void {
  expect(actual.x).toBeCloseTo(x);
  expect(actual.y).toBeCloseTo(y);
}
