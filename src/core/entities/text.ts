import type {
  Point2D,
  ScattoCadDocument,
  TextEntityData,
} from '../storage/DocumentSchema';
import { marqueeMatches, type Bounds } from './geometry';
import { add, rotate } from '../math/Vector2';

const DESCENDER_RATIO = 0.25;
const ESTIMATED_CHARACTER_WIDTH = 0.6;

export type TextWidthMeasure = (text: TextEntityData) => number;

/** Font-independent width used by headless selection and clipboard code. */
export const estimateTextWidth: TextWidthMeasure = (text) =>
  Array.from(text.text).length * text.height * ESTIMATED_CHARACTER_WIDTH;

export function isTextSelectable(
  text: TextEntityData,
  document: ScattoCadDocument,
): boolean {
  const layer = document.layers.find(
    (candidate) => candidate.id === text.layerId,
  );
  return (
    !!layer?.visible &&
    !layer.locked &&
    (text.lineStyle ?? layer.lineStyle) !== 'hidden'
  );
}

export function selectableTextIds(
  texts: readonly TextEntityData[],
  document: ScattoCadDocument,
): string[] {
  return texts
    .filter((text) => isTextSelectable(text, document))
    .map((text) => text.id);
}

/** Rotated em box around the left baseline; descenders extend below it. */
export function textBounds(
  text: TextEntityData,
  measureWidth: TextWidthMeasure = estimateTextWidth,
): Bounds {
  const width = measureWidth(text);
  const height = text.height;
  const radians = text.rotation ?? 0;
  const corners = [
    { x: 0, y: -height * DESCENDER_RATIO },
    { x: width, y: -height * DESCENDER_RATIO },
    { x: width, y: height },
    { x: 0, y: height },
  ].map((point) => add(text.position, rotate(point, radians)));
  return {
    minX: Math.min(...corners.map((point) => point.x)),
    minY: Math.min(...corners.map((point) => point.y)),
    maxX: Math.max(...corners.map((point) => point.x)),
    maxY: Math.max(...corners.map((point) => point.y)),
  };
}

export function textHitAt(
  texts: readonly TextEntityData[],
  document: ScattoCadDocument,
  point: Point2D,
  tolerance: number,
  measureWidth: TextWidthMeasure = estimateTextWidth,
): string | null {
  for (let index = texts.length - 1; index >= 0; index--) {
    const text = texts[index]!;
    if (!isTextSelectable(text, document)) continue;
    const radians = text.rotation ?? 0;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const dx = point.x - text.position.x;
    const dy = point.y - text.position.y;
    const localX = cos * dx + sin * dy;
    const localY = -sin * dx + cos * dy;
    if (
      localX >= -tolerance &&
      localX <= measureWidth(text) + tolerance &&
      localY >= -text.height * DESCENDER_RATIO - tolerance &&
      localY <= text.height + tolerance
    )
      return text.id;
  }
  return null;
}

export function textsInArea(
  texts: readonly TextEntityData[],
  document: ScattoCadDocument,
  area: Bounds,
  crossing: boolean,
  measureWidth: TextWidthMeasure = estimateTextWidth,
): string[] {
  return texts
    .filter(
      (text) =>
        isTextSelectable(text, document) &&
        marqueeMatches(textBounds(text, measureWidth), area, crossing),
    )
    .map((text) => text.id);
}

export function translateText(
  text: TextEntityData,
  delta: Point2D,
  id = text.id,
  groupId = text.groupId,
): TextEntityData {
  return {
    ...text,
    id,
    groupId,
    position: add(text.position, delta),
  };
}
