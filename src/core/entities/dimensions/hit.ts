// Hit tests, bounds and area selection of resolved dimensions.
import type {
  DimensionEntityData,
  Point2D,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import {
  arcContainsAngle,
  marqueeMatches,
  usablePolygon,
  type Bounds,
} from '../geometry';
import { arcEnclosedByPolygon, segmentEnclosedByPolygon } from '../selection';
import {
  angle,
  distance,
  EPSILON,
  projectPointToSegment,
  segmentCircleIntersections,
  segmentsIntersect,
  subtract,
  type Vector2,
} from '../../math/Vector2';
import {
  dimensionTextLayout,
  resolveDimension,
  pointAt,
  type DimensionGeometry,
  type DimensionTextMeasure,
} from './resolve';

const TAU = Math.PI * 2;
/**
 * Dimension arcs whose endAngle - startAngle spans 2π are full circles
 * (balloon frames resolve 0..2π); arcContainsAngle normalizes them to a
 * zero sweep, so hit tests must treat them as containing every angle.
 */
function isFullCircleArc(startAngle: number, endAngle: number): boolean {
  return endAngle - startAngle >= TAU - EPSILON;
}

/** Hidden-style and invisible or locked layers keep a dimension out of every selection. */
function isDimensionSelectable(
  dimension: DimensionEntityData,
  document: ScattoCadDocument,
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
  document: ScattoCadDocument,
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
  document: ScattoCadDocument,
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
// Estimated CSS-pixel width keeps headless callers deterministic; canvas callers
// supply actual measureText metrics to the shared layout function.
const TEXT_CHAR_PX = 7;
const estimateDimensionText =
  (fontScale: number): DimensionTextMeasure =>
  (text) =>
    text.length * TEXT_CHAR_PX * fontScale;
function dimensionTextBounds(
  geometry: DimensionGeometry,
  worldPerPixel: number,
  fontScale: number,
  measureText: DimensionTextMeasure,
): Bounds | null {
  return (
    dimensionTextLayout(geometry, worldPerPixel, fontScale, measureText)
      ?.bounds ?? null
  );
}
/** Whether `point` lies on the drawn label box of `geometry`; `worldPerPixel` = 1 / zoom. */
function isOnDimensionText(
  geometry: DimensionGeometry,
  point: Vector2,
  worldPerPixel: number,
  fontScale = 1,
  measureText: DimensionTextMeasure = estimateDimensionText(fontScale),
): boolean {
  if (!geometry.text) return false;
  const bounds = dimensionTextBounds(
    geometry,
    worldPerPixel,
    fontScale,
    measureText,
  );
  return (
    !!bounds &&
    point.x >= bounds.minX &&
    point.x <= bounds.maxX &&
    point.y >= bounds.minY &&
    point.y <= bounds.maxY
  );
}

function segmentIntersectsBounds(
  a: Vector2,
  b: Vector2,
  bounds: Bounds,
): boolean {
  const inside = (p: Vector2) =>
    p.x >= bounds.minX &&
    p.x <= bounds.maxX &&
    p.y >= bounds.minY &&
    p.y <= bounds.maxY;
  if (inside(a) || inside(b)) return true;
  const corners = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ];
  return corners.some((corner, index) =>
    segmentsIntersect(a, b, corner, corners[(index + 1) % 4]!),
  );
}

function dimensionIntersectsSegment(
  geometry: DimensionGeometry,
  a: Vector2,
  b: Vector2,
  worldPerPixel: number,
  fontScale: number,
  measureText: DimensionTextMeasure,
): boolean {
  if (geometry.segments.length === 0 && !geometry.arc) return false;
  if (
    geometry.segments.some(([start, end]) =>
      segmentsIntersect(a, b, start, end),
    )
  )
    return true;
  if (geometry.arc) {
    const { center, radius, startAngle, endAngle } = geometry.arc;
    const fullCircle = isFullCircleArc(startAngle, endAngle);
    if (
      segmentCircleIntersections(a, b, center, radius).some(
        (hit) =>
          fullCircle ||
          arcContainsAngle(startAngle, endAngle, angle(subtract(hit, center))),
      )
    )
      return true;
  }
  const textBounds = dimensionTextBounds(
    geometry,
    worldPerPixel,
    fontScale,
    measureText,
  );
  return !!textBounds && segmentIntersectsBounds(a, b, textBounds);
}

/** Ids of selectable dimensions whose drawn geometry intersects the finite segment, in document order. */
export function dimensionsIntersectingSegment(
  dimensions: readonly DimensionEntityData[],
  document: ScattoCadDocument,
  start: Vector2,
  end: Vector2,
  worldPerPixel: number,
  fontScale = 1,
  measureText: DimensionTextMeasure = estimateDimensionText(fontScale),
): string[] {
  return dimensions
    .filter((dimension) => {
      if (!isDimensionSelectable(dimension, document)) return false;
      return dimensionIntersectsSegment(
        resolveDimension(dimension, document),
        start,
        end,
        worldPerPixel,
        fontScale,
        measureText,
      );
    })
    .map((dimension) => dimension.id);
}
/**
 * Ids of selectable dimensions whose complete resolved geometry (segments,
 * arc and label box) is inside or on the polygon, in document order. Concave
 * polygon edges are checked exactly like entity enclosure: interval midpoints
 * decide inside versus outside, so a crossing edge rejects the dimension.
 */
export function dimensionsEnclosedByPolygon(
  dimensions: readonly DimensionEntityData[],
  document: ScattoCadDocument,
  polygon: readonly Point2D[],
  worldPerPixel: number,
  fontScale = 1,
  measureText: DimensionTextMeasure = estimateDimensionText(fontScale),
): string[] {
  const vertices = usablePolygon(polygon);
  if (!vertices) return [];
  return dimensions
    .filter((dimension) => {
      if (!isDimensionSelectable(dimension, document)) return false;
      const geometry = resolveDimension(dimension, document);
      if (geometry.segments.length === 0 && !geometry.arc) return false;
      if (
        !geometry.segments.every(([start, end]) =>
          segmentEnclosedByPolygon(start, end, vertices),
        )
      )
        return false;
      if (geometry.arc) {
        const { center, radius, startAngle, endAngle } = geometry.arc;
        if (
          !arcEnclosedByPolygon(center, radius, startAngle, endAngle, vertices)
        )
          return false;
      }
      const textBounds = dimensionTextBounds(
        geometry,
        worldPerPixel,
        fontScale,
        measureText,
      );
      if (textBounds) {
        const corners = [
          { x: textBounds.minX, y: textBounds.minY },
          { x: textBounds.maxX, y: textBounds.minY },
          { x: textBounds.maxX, y: textBounds.maxY },
          { x: textBounds.minX, y: textBounds.maxY },
        ];
        for (let index = 0; index < 4; index++) {
          if (
            !segmentEnclosedByPolygon(
              corners[index]!,
              corners[(index + 1) % 4]!,
              vertices,
            )
          )
            return false;
        }
      }
      return true;
    })
    .map((dimension) => dimension.id);
}

/** Id of the topmost selectable dimension whose label is under `point`, or null. */
export function dimensionTextHitAt(
  dimensions: readonly DimensionEntityData[],
  document: ScattoCadDocument,
  point: Vector2,
  worldPerPixel: number,
  fontScale = 1,
  measureText: DimensionTextMeasure = estimateDimensionText(fontScale),
): string | null {
  for (let index = dimensions.length - 1; index >= 0; index--) {
    const dimension = dimensions[index]!;
    if (!isDimensionSelectable(dimension, document)) continue;
    const geometry = resolveDimension(dimension, document);
    if (geometry.segments.length === 0 && !geometry.arc) continue;
    if (
      isOnDimensionText(geometry, point, worldPerPixel, fontScale, measureText)
    )
      return dimension.id;
  }
  return null;
}
/** Id of the dimension nearest to `point` within `tolerance`, or null. Hidden and locked layers are skipped. */
export function dimensionHitAt(
  dimensions: readonly DimensionEntityData[],
  document: ScattoCadDocument,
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
      const { center, radius, startAngle, endAngle } = geometry.arc;
      const radians = angle(subtract(point, center));
      if (
        isFullCircleArc(startAngle, endAngle) ||
        arcContainsAngle(startAngle, endAngle, radians)
      ) {
        bestDistance = Math.min(
          bestDistance,
          Math.abs(distance(point, center) - radius),
        );
      }
    }
    if (bestDistance <= tolerance && (!best || bestDistance < best.distance))
      best = { id: dimension.id, distance: bestDistance };
  }
  return best?.id ?? null;
}

/** Id of the Home-Core dimension label or nearest main placement geometry under `point`.
 * Labels keep selection priority. Extension lines, anchors and witness lines never start placement drags. */
export function dimensionPlacementHandleHitAt(
  dimensions: readonly DimensionEntityData[],
  document: ScattoCadDocument,
  point: Vector2,
  tolerance: number,
  worldPerPixel: number,
  fontScale = 1,
  measureText: DimensionTextMeasure = estimateDimensionText(fontScale),
): string | null {
  let best: { id: string; distance: number } | null = null;
  for (let index = dimensions.length - 1; index >= 0; index--) {
    const dimension = dimensions[index]!;
    if (!isDimensionSelectable(dimension, document)) continue;
    if (
      dimension.type !== 'dimension_linear' &&
      dimension.type !== 'dimension_aligned' &&
      dimension.type !== 'dimension_radial' &&
      dimension.type !== 'dimension_angular' &&
      dimension.type !== 'dimension_arcLength'
    )
      continue;
    if (dimension.type === 'dimension_radial' && dimension.arrowInside)
      continue;
    const geometry = resolveDimension(dimension, document);
    if (
      isOnDimensionText(geometry, point, worldPerPixel, fontScale, measureText)
    )
      return dimension.id;

    let hitDistance: number | null = null;
    if (
      dimension.type === 'dimension_linear' ||
      dimension.type === 'dimension_aligned'
    ) {
      const main = geometry.segments.at(-1);
      if (main)
        hitDistance = distance(
          point,
          projectPointToSegment(point, main[0], main[1]),
        );
    } else if (dimension.type === 'dimension_radial') {
      const leader = geometry.segments[dimension.mode === 'diameter' ? 0 : 1];
      if (leader && distance(leader[0], leader[1]) > EPSILON)
        hitDistance = distance(
          point,
          projectPointToSegment(point, leader[0], leader[1]),
        );
    } else if (geometry.arc) {
      const { center, radius, startAngle, endAngle } = geometry.arc;
      const radians = angle(subtract(point, center));
      if (
        isFullCircleArc(startAngle, endAngle) ||
        arcContainsAngle(startAngle, endAngle, radians)
      )
        hitDistance = Math.abs(distance(point, center) - radius);
    }
    if (
      hitDistance !== null &&
      hitDistance <= tolerance &&
      (!best || hitDistance < best.distance)
    )
      best = { id: dimension.id, distance: hitDistance };
  }
  return best?.id ?? null;
}
