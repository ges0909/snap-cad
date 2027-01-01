import {
  dimensionTextLayout,
  type DimensionGeometry,
} from '../core/entities/dimensions';
import type { ResolvedTheme } from '../core/theme/ThemeDefinition';
import type { ViewportCamera } from './ViewportCamera';
import type { CanvasTextStyle } from './textStyle';

/** Draws a measurement label with the same layout used by dimension hit tests. */
export function drawDimensionText(
  context: CanvasRenderingContext2D,
  camera: ViewportCamera,
  geometry: DimensionGeometry,
  theme: ResolvedTheme,
  textStyle: CanvasTextStyle,
  color: string,
): void {
  if (!geometry.text) return;
  context.save();
  context.globalAlpha = 1;
  context.font = textStyle.font;
  const layout = dimensionTextLayout(
    geometry,
    1 / camera.scale,
    textStyle.scale,
    (text) => context.measureText(text).width,
  );
  if (!layout) {
    context.restore();
    return;
  }
  const topLeft = camera.worldToScreen({
    x: layout.bounds.minX,
    y: layout.bounds.maxY,
  });
  const bottomRight = camera.worldToScreen({
    x: layout.bounds.maxX,
    y: layout.bounds.minY,
  });
  if (geometry.textBackground !== false) {
    context.fillStyle = theme.tokens.dimensionTextBg;
    context.fillRect(
      topLeft.x,
      topLeft.y,
      bottomRight.x - topLeft.x,
      bottomRight.y - topLeft.y,
    );
  }
  const position = camera.worldToScreen(layout.textPosition);
  context.textAlign = 'center';
  context.textBaseline = 'bottom';
  context.fillStyle = color;
  context.fillText(geometry.text, position.x, position.y);
  context.restore();
}
