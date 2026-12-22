import {
  dimensionBounds,
  resolveDimension,
} from '../entities/DimensionGeometry';
import {
  entityBounds,
  rectangleCorners,
  type Bounds,
} from '../entities/geometry';
import { getHatchPattern, hatchLoops, hatchSegments } from '../entities/hatch';
import { DEFAULT_LAYER_STYLE } from '../layers/LayerManager';
import { MM_PER_UNIT } from '../math/units';
import type {
  GeometryEntityData,
  LayerData,
  LineStyle,
  Point2D,
  SnapCadDocument,
} from './DocumentSchema';

// SVG export for sharing and printing at real size: 1 drawing unit maps to its
// length in mm on paper. Only visible layers and visible line styles are written,
// the same as the scene shows. The theme-dependent default colour becomes black.

const PAPER_TEXT_MM = 3.5;
const PAPER_TICK_MM = 1.5;
const PAPER_MARGIN_MM = 5;
const TWO_PI = 2 * Math.PI;

const round = (value: number) => Number(value.toFixed(4));
/** SVG y grows downwards; the drawing's y grows upwards. */
const xy = (p: Point2D) => `${round(p.x)} ${round(-p.y)}`;
const escape = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function paperColor(color: string): string {
  return color.toLowerCase() === DEFAULT_LAYER_STYLE.color ? '#000000' : color;
}
function dash(style: LineStyle): string {
  if (style === 'dashed') return ' stroke-dasharray="8 5"';
  if (style === 'center') return ' stroke-dasharray="12 4 2 4"';
  return '';
}
function stroke(color: string, width: number, style: LineStyle = 'solid') {
  return `fill="none" stroke="${escape(paperColor(color))}" stroke-width="${round(width)}" stroke-linecap="round" stroke-linejoin="round"${dash(style)}`;
}

/** Path of an arc from `start` to `end` (radians), counter-clockwise unless `clockwise`. */
function arcPath(
  center: Point2D,
  radius: number,
  start: number,
  end: number,
  clockwise: boolean,
): string {
  const sweep = clockwise
    ? (((start - end) % TWO_PI) + TWO_PI) % TWO_PI
    : (((end - start) % TWO_PI) + TWO_PI) % TWO_PI;
  const at = (angle: number) => ({
    x: center.x + radius * Math.cos(angle),
    y: center.y + radius * Math.sin(angle),
  });
  const r = round(radius);
  // Counter-clockwise in the drawing is the negative angle direction in SVG.
  return `M ${xy(at(start))} A ${r} ${r} 0 ${sweep > Math.PI ? 1 : 0} ${clockwise ? 1 : 0} ${xy(at(end))}`;
}

function entityShape(entity: GeometryEntityData, attributes: string): string {
  if (entity.type === 'line')
    return `<path d="M ${xy(entity.start)} L ${xy(entity.end)}" ${attributes}/>`;
  if (entity.type === 'circle')
    return `<circle cx="${round(entity.center.x)}" cy="${round(-entity.center.y)}" r="${round(entity.radius)}" ${attributes}/>`;
  if (entity.type === 'arc')
    return `<path d="${arcPath(entity.center, entity.radius, entity.startAngle, entity.endAngle, entity.counterClockwise === false)}" ${attributes}/>`;
  const points =
    entity.type === 'rectangle'
      ? rectangleCorners(
          entity.origin,
          entity.width,
          entity.height,
          entity.rotation,
        )
      : entity.vertices;
  const closed = entity.type === 'rectangle' || entity.closed;
  return `<${closed ? 'polygon' : 'polyline'} points="${points.map((p) => xy(p).replace(' ', ',')).join(' ')}" ${attributes}/>`;
}

function grow(bounds: Bounds | null, next: Bounds | null): Bounds | null {
  if (!next) return bounds;
  if (!bounds) return { ...next };
  return {
    minX: Math.min(bounds.minX, next.minX),
    minY: Math.min(bounds.minY, next.minY),
    maxX: Math.max(bounds.maxX, next.maxX),
    maxY: Math.max(bounds.maxY, next.maxY),
  };
}

/** Serializes the visible drawing as a standalone SVG document at real size. */
export function exportSvg(document: SnapCadDocument): string {
  const mmPerUnit = MM_PER_UNIT[document.units] ?? 1;
  const textHeight = PAPER_TEXT_MM / mmPerUnit;
  const tick = PAPER_TICK_MM / mmPerUnit;
  const layers = new Map(document.layers.map((layer) => [layer.id, layer]));
  const shown = (item: {
    layerId: string;
    lineStyle?: LineStyle;
  }): LayerData | null => {
    const layer = layers.get(item.layerId);
    return layer?.visible && (item.lineStyle ?? layer.lineStyle) !== 'hidden'
      ? layer
      : null;
  };
  const colorOf = (item: { color?: string }, layer: LayerData) =>
    item.color && item.color !== 'BY_LAYER' ? item.color : layer.color;

  const body: string[] = [];
  let bounds: Bounds | null = null;

  for (const hatch of document.hatches ?? []) {
    const layer = shown(hatch);
    if (!layer) continue;
    const loops = hatchLoops(document, hatch);
    if (loops.length === 0) continue;
    const color = escape(paperColor(colorOf(hatch, layer)));
    if (hatch.kind === 'solid') {
      const d = loops
        .map((loop) => `M ${loop.map(xy).join(' L ')} Z`)
        .join(' ');
      body.push(
        `<path d="${d}" fill="${color}" fill-rule="evenodd" stroke="none"/>`,
      );
    } else {
      const segments = hatchSegments(
        loops,
        hatch.spacing,
        hatch.angle,
        getHatchPattern(hatch.pattern)?.cross ?? false,
      );
      const d = segments
        .map((segment) => `M ${xy(segment.start)} L ${xy(segment.end)}`)
        .join(' ');
      if (d)
        body.push(
          `<path d="${d}" ${stroke(colorOf(hatch, layer), hatch.lineWidth ?? layer.lineWidth)}/>`,
        );
    }
  }

  for (const entity of document.entities) {
    const layer = shown(entity);
    if (!layer) continue;
    bounds = grow(bounds, entityBounds(entity));
    body.push(
      entityShape(
        entity,
        stroke(
          colorOf(entity, layer),
          entity.lineWidth ?? layer.lineWidth,
          entity.lineStyle ?? layer.lineStyle,
        ),
      ),
    );
  }

  for (const dimension of document.dimensions) {
    const layer = shown(dimension);
    if (!layer) continue;
    const geometry = resolveDimension(dimension, document);
    if (geometry.segments.length === 0 && !geometry.arc) continue;
    bounds = grow(bounds, dimensionBounds(geometry));
    const color = colorOf(dimension, layer);
    const parts = geometry.segments.map(
      ([start, end]) => `M ${xy(start)} L ${xy(end)}`,
    );
    if (geometry.arc)
      parts.push(
        arcPath(
          geometry.arc.center,
          geometry.arc.radius,
          geometry.arc.startAngle,
          geometry.arc.endAngle,
          false,
        ),
      );
    // Same 45° end ticks as on screen, at paper size.
    for (const { point, direction } of geometry.terminators) {
      const angle = Math.atan2(direction.y, direction.x) + Math.PI / 4;
      const dx = Math.cos(angle) * tick,
        dy = Math.sin(angle) * tick;
      parts.push(
        `M ${xy({ x: point.x - dx, y: point.y - dy })} L ${xy({ x: point.x + dx, y: point.y + dy })}`,
      );
    }
    const width = dimension.lineWidth ?? layer.lineWidth;
    body.push(
      `<path d="${parts.join(' ')}" ${stroke(color, width, dimension.lineStyle ?? layer.lineStyle)}/>`,
    );
    const text = geometry.textPosition;
    body.push(
      `<text x="${round(text.x)}" y="${round(-text.y - textHeight * 0.3)}" font-size="${round(textHeight)}" font-family="sans-serif" text-anchor="middle" fill="${escape(paperColor(color))}">${escape(geometry.text)}</text>`,
    );
    // The label sits above its anchor; make room for it in the page.
    bounds = grow(bounds, {
      minX: text.x - textHeight * geometry.text.length * 0.3,
      maxX: text.x + textHeight * geometry.text.length * 0.3,
      minY: text.y,
      maxY: text.y + textHeight * 1.3,
    });
  }

  const margin = PAPER_MARGIN_MM / mmPerUnit;
  const box = bounds ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const x = box.minX - margin,
    y = -box.maxY - margin;
  const width = box.maxX - box.minX + 2 * margin,
    height = box.maxY - box.minY + 2 * margin;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round(width * mmPerUnit)}mm" height="${round(height * mmPerUnit)}mm" viewBox="${round(x)} ${round(y)} ${round(width)} ${round(height)}">`,
    ...body.map((line) => `  ${line}`),
    '</svg>',
    '',
  ].join('\n');
}
