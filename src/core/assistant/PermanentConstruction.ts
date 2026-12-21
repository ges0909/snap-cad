import { fromAngle, type Vector2 } from '../math/Vector2';
import type { LineEntityData } from '../storage/DocumentSchema';

export const CONSTRUCTION_LAYER_ID = 'construction-layer';

export function constructionLineEntity(
  point: Vector2,
  angleRadians: number,
  extent: number,
  layerId: string,
  id: string,
): LineEntityData {
  const direction = fromAngle(angleRadians, extent);
  return {
    id,
    layerId,
    type: 'line',
    start: { x: point.x - direction.x, y: point.y - direction.y },
    end: { x: point.x + direction.x, y: point.y + direction.y },
    lineStyle: 'center',
  };
}

export function strokeConstructionAngle(
  start: Vector2,
  end: Vector2,
  minimumPixels = 3,
  zoom = 1,
): number | null {
  const dx = (end.x - start.x) * zoom;
  const dy = (end.y - start.y) * zoom;
  if (Math.abs(dx) < minimumPixels && Math.abs(dy) < minimumPixels) return null;
  if (Math.abs(dx) >= Math.abs(dy)) return 0;
  return Math.PI / 2;
}

export function parseConstructionAngles(input: string): number[] | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(';').map((part) => part.trim());
  const angles: number[] = [];
  for (const part of parts) {
    if (part === '') return null;
    const value = Number(part);
    if (!Number.isFinite(value)) return null;
    angles.push((value * Math.PI) / 180);
  }
  return angles.length > 0 ? angles : null;
}
