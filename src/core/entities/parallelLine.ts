import type { LineEntityData, Point2D } from '../storage/DocumentSchema';
import { type Vector2 } from '../math/Vector2';

const asVector = (p: Point2D): Vector2 => ({ x: p.x, y: p.y });
const toPoint = (v: Vector2): Point2D => ({ x: v.x, y: v.y });

/**
 * Create a line parallel to a source line, offset to the clicked position.
 *
 * The offset distance is the perpendicular projection of the click point
 * onto the source line's normal direction. Returns null if the click is
 * on the source line itself (zero offset) or the source line is degenerate.
 */
export function createParallelLine(
  source: { start: Point2D; end: Point2D },
  clickPoint: Point2D,
  layerId: string,
  id: string,
): LineEntityData | null {
  const s = asVector(source.start);
  const e = asVector(source.end);
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-8) return null;

  // Perpendicular unit normal.
  const nx = -dy / len;
  const ny = dx / len;

  // Perpendicular distance from source line to click point.
  const click = asVector(clickPoint);
  const offsetX = click.x - s.x;
  const offsetY = click.y - s.y;
  const distance = offsetX * nx + offsetY * ny;
  if (Math.abs(distance) <= 1e-8) return null;

  return {
    id,
    layerId,
    type: 'line',
    start: toPoint({ x: s.x + nx * distance, y: s.y + ny * distance }),
    end: toPoint({ x: e.x + nx * distance, y: e.y + ny * distance }),
  };
}
