// Hit tests, bounds and area selection of resolved dimensions.
import type {
  DimensionEntityData,
  SnapCadDocument,
} from '../../storage/DocumentSchema';
import { arcContainsAngle, marqueeMatches, type Bounds } from '../geometry';
import {
  angle,
  distance,
  projectPointToSegment,
  subtract,
  type Vector2,
} from '../../math/Vector2';
import { resolveDimension, pointAt, type DimensionGeometry } from './resolve';

/** Hidden-style and invisible or locked layers keep a dimension out of every selection. */
function isDimensionSelectable(
  dimension: DimensionEntityData,
  document: SnapCadDocument,
): boolean {
  const layer = document.layers.find(
    (candidate) => candidate.id === dimension.layerId,
  );
  return (
    !!layer?.visible &&
    !layer.locked &&
    (dimension.lineStyle ?? layer.lineStyle) !== 'hidden'
  );
}
/** Ids of all dimensions that can currently be selected. */
export function selectableDimensionIds(
  dimensions: readonly DimensionEntityData[],
  document: SnapCadDocument,
): string[] {
  return dimensions
    .filter((dimension) => isDimensionSelectable(dimension, document))
    .map((dimension) => dimension.id);
}
/** Bounding box of lines, arc and text anchor; null for dimensions without geometry. */
export function dimensionBounds(geometry: DimensionGeometry): Bounds | null {
  const points: Vector2[] = [];
  for (const [start, end] of geometry.segments) points.push(start, end);
  if (geometry.arc) {
    const { center, radius, startAngle } = geometry.arc;
    let sweep = geometry.arc.endAngle - startAngle;
    while (sweep < 0) sweep += 2 * Math.PI;
    for (let step = 0; step <= 16; step++)
      points.push(pointAt(center, radius, startAngle + (sweep * step) / 16));
  }
  if (points.length === 0) return null;
  points.push(geometry.textPosition);
  return {
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}
/** Selectable dimensions inside (window) or touching (crossing) the area. */
export function dimensionsInArea(
  dimensions: readonly DimensionEntityData[],
  document: SnapCadDocument,
  area: Bounds,
  crossing: boolean,
): string[] {
  return dimensions
    .filter((dimension) => {
      if (!isDimensionSelectable(dimension, document)) return false;
      const bounds = dimensionBounds(resolveDimension(dimension, document));
      return !!bounds && marqueeMatches(bounds, area, crossing);
    })
    .map((dimension) => dimension.id);
}
// Screen size of the measurement label as SceneCanvas draws it at the standard
// 12 px font (4 px padding, box from 1 to 17 px above the text anchor).
// `fontScale` applies the active canvas text scale; width per character is an estimate.
const TEXT_CHAR_PX = 7;
const TEXT_PAD_PX = 4;
const TEXT_TOP_PX = 17;
const TEXT_BOTTOM_PX = 1;
/** Whether `point` lies on the drawn label box of `geometry`; `worldPerPixel` = 1 / zoom. */
export function isOnDimensionText(
  geometry: DimensionGeometry,
  point: Vector2,
  worldPerPixel: number,
  fontScale = 1,
): boolean {
  if (!geometry.text) return false;
  const halfWidth =
    ((geometry.text.length * TEXT_CHAR_PX * fontScale) / 2 +
      TEXT_PAD_PX * fontScale) *
    worldPerPixel;
  const dx = point.x - geometry.textPosition.x;
  const dy = point.y - geometry.textPosition.y;
  return (
    Math.abs(dx) <= halfWidth &&
    dy >= TEXT_BOTTOM_PX * fontScale * worldPerPixel &&
    dy <= TEXT_TOP_PX * fontScale * worldPerPixel
  );
}
/** Id of the topmost selectable dimension whose label is under `point`, or null. */
export function dimensionTextHitAt(
  dimensions: readonly DimensionEntityData[],
  document: SnapCadDocument,
  point: Vector2,
  worldPerPixel: number,
  fontScale = 1,
): string | null {
  for (let index = dimensions.length - 1; index >= 0; index--) {
    const dimension = dimensions[index]!;
    if (!isDimensionSelectable(dimension, document)) continue;
    const geometry = resolveDimension(dimension, document);
    if (geometry.segments.length === 0 && !geometry.arc) continue;
    if (isOnDimensionText(geometry, point, worldPerPixel, fontScale))
      return dimension.id;
  }
  return null;
}
/** Id of the dimension nearest to `point` within `tolerance`, or null. Hidden and locked layers are skipped. */
export function dimensionHitAt(
  dimensions: readonly DimensionEntityData[],
  document: SnapCadDocument,
  point: Vector2,
  tolerance: number,
): string | null {
  let best: { id: string; distance: number } | null = null;
  for (const dimension of dimensions) {
    if (!isDimensionSelectable(dimension, document)) continue;
    const geometry = resolveDimension(dimension, document);
    if (geometry.segments.length === 0 && !geometry.arc) continue;
    let bestDistance = distance(point, geometry.textPosition);
    for (const [start, end] of geometry.segments) {
      bestDistance = Math.min(
        bestDistance,
        distance(point, projectPointToSegment(point, start, end)),
      );
    }
    if (geometry.arc) {
      const radians = angle(subtract(point, geometry.arc.center));
      if (
        arcContainsAngle(
          geometry.arc.startAngle,
          geometry.arc.endAngle,
          radians,
        )
      ) {
        bestDistance = Math.min(
          bestDistance,
          Math.abs(distance(point, geometry.arc.center) - geometry.arc.radius),
        );
      }
    }
    if (bestDistance <= tolerance && (!best || bestDistance < best.distance))
      best = { id: dimension.id, distance: bestDistance };
  }
  return best?.id ?? null;
}
