import type { DimensionTerminator } from '../core/entities/DimensionGeometry';

/** Single global definition of dimension end marks: a short tick, 45° to the dimension line. */
const DIMENSION_TERMINATOR = {
  angle: Math.PI / 4,
  halfLengthPx: 4,
} as const;

export function drawTerminators(
  context: CanvasRenderingContext2D,
  terminators: readonly DimensionTerminator[],
  toScreen: (point: { x: number; y: number }) => { x: number; y: number },
): void {
  const { angle, halfLengthPx } = DIMENSION_TERMINATOR;
  context.beginPath();
  for (const { point, direction } of terminators) {
    const at = toScreen(point);
    const along = toScreen({
      x: point.x + direction.x,
      y: point.y + direction.y,
    });
    const theta = Math.atan2(along.y - at.y, along.x - at.x) + angle;
    const dx = Math.cos(theta) * halfLengthPx;
    const dy = Math.sin(theta) * halfLengthPx;
    context.moveTo(at.x - dx, at.y - dy);
    context.lineTo(at.x + dx, at.y + dy);
  }
  context.stroke();
}
