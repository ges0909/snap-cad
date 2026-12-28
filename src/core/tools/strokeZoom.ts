import type { Vector2 } from '../math/Vector2';

export type StrokeZoomKind = 'in' | 'out' | 'previous';

/**
 * Classifies a diagonal stroke-zoom drag in screen coordinates (y grows
 * downward), Graphite 13-3, "Using Stroke Zoom":
 * - upper left → lower right: zoom into the stroked area,
 * - upper right → lower left: zoom out to the stroked area size,
 * - the two reverse diagonals restore the previous magnification.
 * Axis-aligned or tiny drags are not a stroke and return null.
 */
export function strokeZoomKind(
  start: Vector2,
  end: Vector2,
  thresholdPx = 4,
): StrokeZoomKind | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.hypot(dx, dy) < thresholdPx) return null;
  if (dx === 0 || dy === 0) return null;
  if (dx > 0 && dy > 0) return 'in';
  if (dx < 0 && dy > 0) return 'out';
  return 'previous';
}

/**
 * Zoom-out factor for a stroke: the current screen shrinks to the stroked
 * area size, so the smaller axis ratio wins and the content stays inside.
 */
export function strokeZoomOutFactor(
  start: Vector2,
  end: Vector2,
  viewport: { width: number; height: number },
): number {
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  return Math.min(
    Math.abs(end.x - start.x) / width,
    Math.abs(end.y - start.y) / height,
  );
}
