import type { DimensionGeometry } from '../core/entities/dimensions';
import type { ResolvedTheme } from '../core/theme/ThemeDefinition';
import type { ViewportCamera } from './ViewportCamera';
import type { CanvasTextStyle } from './textStyle';
import { drawTerminators } from './dimensionTerminator';
import { drawDimensionText } from './dimensionText';

/** Shared creation/placement preview for dimension geometry and its measurement text. */
export function drawDimensionPreview(
  context: CanvasRenderingContext2D,
  camera: ViewportCamera,
  geometry: DimensionGeometry,
  theme: ResolvedTheme,
  textStyle: CanvasTextStyle,
): void {
  if (geometry.segments.length === 0 && !geometry.arc) return;
  const toScreen = (p: { x: number; y: number }) => camera.worldToScreen(p);
  context.save();
  context.globalAlpha = 0.75;
  context.strokeStyle = theme.tokens.preview;
  context.lineWidth = 1;
  context.setLineDash([5, 4]);
  context.beginPath();
  for (const [start, end] of geometry.segments) {
    const a = toScreen(start),
      b = toScreen(end);
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
  }
  if (geometry.arc) {
    const center = toScreen(geometry.arc.center);
    context.arc(
      center.x,
      center.y,
      geometry.arc.radius * camera.scale,
      -geometry.arc.startAngle,
      -geometry.arc.endAngle,
      true,
    );
  }
  context.stroke();
  if (geometry.perpendicular) {
    const { target, projection } = geometry.perpendicular;
    const targetScreen = toScreen(target);
    const projectionScreen = toScreen(projection);
    context.beginPath();
    context.moveTo(targetScreen.x, targetScreen.y);
    context.lineTo(projectionScreen.x, projectionScreen.y);
    context.stroke();
    context.fillStyle = theme.tokens.preview;
    for (const point of [targetScreen, projectionScreen]) {
      context.beginPath();
      context.arc(point.x, point.y, 3, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.setLineDash([]);
  drawTerminators(context, geometry.terminators, toScreen);
  drawDimensionText(
    context,
    camera,
    geometry,
    theme,
    textStyle,
    theme.tokens.dimensionText,
  );
  context.restore();
}
