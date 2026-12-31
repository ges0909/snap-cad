import type { Point2D, RectangleEntityData } from '../storage/DocumentSchema';
import { EPSILON } from '../math/Vector2';

export interface FlooringGridValues {
  tileWidth: number;
  tileHeight: number;
  joint: number;
  stagger: number;
}

interface FlooringTileGeometry {
  origin: Point2D;
  width: number;
  height: number;
  rotation: number;
}

export type FlooringRejection = 'invalidValues' | 'degenerate' | 'tooManyTiles';

type FlooringPlan =
  | { ok: true; tiles: FlooringTileGeometry[] }
  | { ok: false; reason: FlooringRejection };

const MAX_FLOORING_TILES = 10000;

/**
 * Plans real tile/panel rectangles inside a selected rectangle. Joints are
 * empty gaps between tiles, alternate rows shift left by `stagger`, and edge
 * tiles are clipped to the parent. The parent remains unchanged; callers add
 * ids, layer and style only after a complete plan succeeds.
 */
export function planFlooringGrid(
  rectangle: RectangleEntityData,
  values: FlooringGridValues,
): FlooringPlan {
  if (
    !Number.isFinite(values.tileWidth) ||
    !Number.isFinite(values.tileHeight) ||
    !Number.isFinite(values.joint) ||
    !Number.isFinite(values.stagger) ||
    values.tileWidth <= EPSILON ||
    values.tileHeight <= EPSILON ||
    values.joint < 0 ||
    values.stagger < 0
  )
    return { ok: false, reason: 'invalidValues' };
  const rotation = rectangle.rotation ?? 0;
  if (
    !Number.isFinite(rectangle.origin.x) ||
    !Number.isFinite(rectangle.origin.y) ||
    !Number.isFinite(rectangle.width) ||
    !Number.isFinite(rectangle.height) ||
    !Number.isFinite(rotation) ||
    rectangle.width <= EPSILON ||
    rectangle.height <= EPSILON
  )
    return { ok: false, reason: 'degenerate' };

  const pitchX = values.tileWidth + values.joint;
  const pitchY = values.tileHeight + values.joint;
  if (!Number.isFinite(pitchX) || !Number.isFinite(pitchY))
    return { ok: false, reason: 'invalidValues' };
  const stagger = values.stagger % pitchX;
  const rowCount = Math.ceil(rectangle.height / pitchY);
  // Conservative upper bound, including one partial tile per row. It keeps
  // pathological inputs from entering a long synchronous generation loop.
  const columnUpperBound = Math.ceil((rectangle.width + stagger) / pitchX) + 1;
  if (
    !Number.isFinite(rowCount) ||
    !Number.isFinite(columnUpperBound) ||
    rowCount * columnUpperBound > MAX_FLOORING_TILES
  )
    return { ok: false, reason: 'tooManyTiles' };

  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const worldOrigin = (x: number, y: number): Point2D => ({
    x: rectangle.origin.x + x * cos - y * sin,
    y: rectangle.origin.y + x * sin + y * cos,
  });
  const tiles: FlooringTileGeometry[] = [];
  for (let row = 0; row < rowCount; row++) {
    const bottom = row * pitchY;
    const height = Math.min(values.tileHeight, rectangle.height - bottom);
    if (height <= EPSILON) continue;
    const offset = row % 2 === 1 ? stagger : 0;
    for (let x = -offset; x < rectangle.width; x += pitchX) {
      const left = Math.max(0, x);
      const right = Math.min(rectangle.width, x + values.tileWidth);
      const width = right - left;
      if (width <= EPSILON) continue;
      tiles.push({
        origin: worldOrigin(left, bottom),
        width,
        height,
        rotation,
      });
      if (tiles.length > MAX_FLOORING_TILES)
        return { ok: false, reason: 'tooManyTiles' };
    }
  }
  if (tiles.length === 0) return { ok: false, reason: 'degenerate' };
  return { ok: true, tiles };
}
