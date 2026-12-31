const CANVAS_FONT_FAMILY = 'Inter, ui-sans-serif, system-ui, sans-serif';

export interface CanvasTextStyle {
  font: string;
  scale: number;
}

export function getCanvasFontFamily(canvas: HTMLCanvasElement): string {
  const styles = canvas.ownerDocument?.defaultView?.getComputedStyle?.(canvas);
  return styles?.getPropertyValue('--sl-font-ui')?.trim() || CANVAS_FONT_FAMILY;
}

export function getCanvasTextStyle(
  canvas: HTMLCanvasElement,
  sizeVariable: '--sl-font-xs' | '--sl-font-sm',
  baseSize: number,
): CanvasTextStyle {
  const styles = canvas.ownerDocument?.defaultView?.getComputedStyle?.(canvas);
  const parsedSize = Number.parseFloat(
    styles?.getPropertyValue(sizeVariable) ?? '',
  );
  const fontSize =
    Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : baseSize;
  return {
    font: `${fontSize}px ${getCanvasFontFamily(canvas)}`,
    scale: fontSize / baseSize,
  };
}
