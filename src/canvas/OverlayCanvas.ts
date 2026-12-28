import {
  SNAP_RADIUS_PX,
  snapReleaseRadiusPx,
  type ConstructionLine,
  type SnapResult,
  type WakePoint,
} from '../core/assistant/SnapTypes';
import type { GeometryEntityData } from '../core/storage/DocumentSchema';
import { rectangleCorners } from '../core/entities/geometry';
import type { DimensionGeometry } from '../core/entities/dimensions';
import { t } from '../core/i18n';
import {
  getBuiltInTheme,
  type ResolvedTheme,
} from '../core/theme/ThemeDefinition';
import type { ViewportCamera } from './ViewportCamera';
import { getCanvasTextStyle } from './textStyle';

import { drawTerminators } from './dimensionTerminator';
interface ScreenSegment {
  start: { x: number; y: number };
  end: { x: number; y: number };
}

/**
 * Clips the infinite screen-space line through `origin` along `direction` to the
 * viewport rectangle (slab/parametric clipping). Returns null when the line does
 * not intersect the viewport.
 */
function clipLineToViewport(
  origin: { x: number; y: number },
  direction: { x: number; y: number },
  width: number,
  height: number,
): ScreenSegment | null {
  let tMin = -Infinity;
  let tMax = Infinity;
  const slabs: readonly (readonly [number, number, number, number])[] = [
    [origin.x, direction.x, 0, width],
    [origin.y, direction.y, 0, height],
  ];
  for (const [offset, delta, min, max] of slabs) {
    if (Math.abs(delta) < 1e-12) {
      if (offset < min || offset > max) return null;
      continue;
    }
    let t1 = (min - offset) / delta;
    let t2 = (max - offset) / delta;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax)) return null;
  return {
    start: {
      x: origin.x + direction.x * tMin,
      y: origin.y + direction.y * tMin,
    },
    end: {
      x: origin.x + direction.x * tMax,
      y: origin.y + direction.y * tMax,
    },
  };
}

export class OverlayCanvas {
  private theme: ResolvedTheme = getBuiltInTheme('dark')!;
  private context: CanvasRenderingContext2D | null;
  private visibleGuideIds = new Set<string>();
  // CSS pixel size from the last resize(); drawn frames read this instead of
  // forcing a synchronous layout via getBoundingClientRect every pointermove.
  private viewportWidth = 0;
  private viewportHeight = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d');
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(rect.width * ratio);
    this.canvas.height = Math.round(rect.height * ratio);
    this.viewportWidth = rect.width;
    this.viewportHeight = rect.height;
    this.context = this.canvas.getContext('2d');
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.clear();
  }

  clear(): void {
    this.context?.clearRect(0, 0, this.viewportWidth, this.viewportHeight);
  }

  resetAssistant(): void {
    this.visibleGuideIds.clear();
    this.clear();
  }

  setTheme(theme: ResolvedTheme): void {
    this.theme = theme;
  }

  drawSelectionRect(
    start: { x: number; y: number },
    end: { x: number; y: number },
  ): void {
    const context = this.context;
    if (!context) return;
    context.save();
    context.fillStyle = this.theme.tokens.selection;
    context.strokeStyle = this.theme.tokens.selection;
    context.lineWidth = 1;
    context.setLineDash([5, 4]);
    context.beginPath();
    context.rect(start.x, start.y, end.x - start.x, end.y - start.y);
    context.globalAlpha = 0.08;
    context.fill();
    context.globalAlpha = 0.8;
    context.stroke();
    context.restore();
  }

  drawSelectionLine(
    start: { x: number; y: number },
    end: { x: number; y: number },
  ): void {
    const context = this.context;
    if (!context) return;
    context.save();
    context.strokeStyle = this.theme.tokens.selection;
    context.lineWidth = 1.5;
    context.setLineDash([5, 4]);
    context.globalAlpha = 0.9;
    context.beginPath();
    context.moveTo(start.x, start.y);
    context.lineTo(end.x, end.y);
    context.stroke();
    context.restore();
  }

  drawSelectionPolygon(
    camera: ViewportCamera,
    points: readonly { x: number; y: number }[],
    cursor: { x: number; y: number } | null,
  ): void {
    const context = this.context;
    if (!context || points.length === 0) return;
    const screen = points.map((point) => camera.worldToScreen(point));
    context.save();
    context.strokeStyle = this.theme.tokens.selection;
    context.fillStyle = this.theme.tokens.selection;
    context.lineWidth = 1.5;
    context.globalAlpha = 0.9;
    context.beginPath();
    context.moveTo(screen[0]!.x, screen[0]!.y);
    for (const point of screen.slice(1)) context.lineTo(point.x, point.y);
    context.stroke();
    if (screen.length >= 3) {
      const last = screen[screen.length - 1]!;
      context.setLineDash([5, 4]);
      context.beginPath();
      context.moveTo(last.x, last.y);
      context.lineTo(screen[0]!.x, screen[0]!.y);
      context.stroke();
    }
    if (cursor) {
      const last = screen[screen.length - 1]!;
      context.setLineDash([5, 4]);
      context.beginPath();
      context.moveTo(last.x, last.y);
      context.lineTo(cursor.x, cursor.y);
      context.stroke();
      context.setLineDash([]);
    }
    for (const point of screen) {
      context.beginPath();
      context.arc(point.x, point.y, 3, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  /** Rubber-band measurement line with a live distance label (Measuring tool). */
  drawMeasurePreview(
    camera: ViewportCamera,
    start: { x: number; y: number },
    cursor: { x: number; y: number },
    label: string,
  ): void {
    const context = this.context;
    if (!context) return;
    const from = camera.worldToScreen(start);
    context.save();
    context.strokeStyle = this.theme.tokens.selection;
    context.fillStyle = this.theme.tokens.selection;
    context.lineWidth = 1.5;
    context.setLineDash([5, 4]);
    context.globalAlpha = 0.9;
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(cursor.x, cursor.y);
    context.stroke();
    context.setLineDash([]);
    context.beginPath();
    context.arc(from.x, from.y, 3, 0, Math.PI * 2);
    context.fill();
    if (label) {
      const textStyle = getCanvasTextStyle(this.canvas, '--sl-font-xs', 11);
      const scale = textStyle.scale;
      const x = (from.x + cursor.x) / 2 + 12;
      const y = (from.y + cursor.y) / 2 - 12;
      context.font = textStyle.font;
      const textWidth = context.measureText(label).width;
      context.fillStyle = this.theme.tokens.overlayBg;
      context.beginPath();
      context.roundRect(
        x,
        y - 17 * scale,
        textWidth + 16 * scale,
        24 * scale,
        5 * scale,
      );
      context.fill();
      context.globalAlpha = 1;
      context.fillStyle = this.theme.tokens.accentText;
      context.fillText(label, x + 8 * scale, y - scale);
    }
    context.restore();
  }

  drawAssistant(
    camera: ViewportCamera,
    wakePoints: readonly WakePoint[],
    lines: readonly ConstructionLine[],
    result: SnapResult | null,
    cursor: { x: number; y: number } | null,
    hitRadiusPx = SNAP_RADIUS_PX,
    releaseRadiusPx = snapReleaseRadiusPx(hitRadiusPx),
    preview: GeometryEntityData | readonly GeometryEntityData[] | null = null,
    contextGuide?: {
      start: { x: number; y: number };
      end: { x: number; y: number };
    },
    dimensionPreview: DimensionGeometry | null = null,
    grips: readonly { x: number; y: number }[] = [],
    activeGripIndex = -1,
    selectedPoints: readonly { x: number; y: number }[] = [],
    previewColor?: string,
    pickFeedback?: { marker: { x: number; y: number } | null },
  ): void {
    this.clear();
    const context = this.context;
    if (!context) return;
    const width = this.viewportWidth,
      height = this.viewportHeight;
    const activeGuideIds = new Set(lines.map((line) => line.id));
    for (const id of this.visibleGuideIds) {
      if (!activeGuideIds.has(id)) this.visibleGuideIds.delete(id);
    }
    const pointerWorld = cursor ? camera.screenToWorld(cursor) : null;
    const visibleLines =
      pointerWorld && hitRadiusPx > 0
        ? lines.filter((line) => {
            const directionLength =
              Math.hypot(line.direction.x, line.direction.y) || 1;
            const offsetX = pointerWorld.x - line.origin.x;
            const offsetY = pointerWorld.y - line.origin.y;
            const distance =
              (Math.abs(
                offsetX * line.direction.y - offsetY * line.direction.x,
              ) /
                directionLength) *
              camera.scale;
            const threshold = this.visibleGuideIds.has(line.id)
              ? releaseRadiusPx
              : hitRadiusPx;
            if (distance <= threshold) {
              this.visibleGuideIds.add(line.id);
              return true;
            }
            this.visibleGuideIds.delete(line.id);
            return false;
          })
        : [];
    if (!pointerWorld || hitRadiusPx === 0) this.visibleGuideIds.clear();

    for (const wake of hitRadiusPx > 0 ? wakePoints : []) {
      const screen = camera.worldToScreen(wake.point);
      if (cursor && Math.hypot(cursor.x - screen.x, cursor.y - screen.y) < 2)
        continue;
      context.save();
      context.strokeStyle = this.theme.tokens.guide;
      context.fillStyle = this.theme.tokens.guide;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(screen.x, screen.y - 4);
      context.lineTo(screen.x + 4, screen.y);
      context.lineTo(screen.x, screen.y + 4);
      context.lineTo(screen.x - 4, screen.y);
      context.closePath();
      context.fill();
      context.restore();
    }

    context.save();
    context.globalAlpha = 0.43;
    context.strokeStyle = this.theme.tokens.guide;
    context.lineWidth = 1;
    context.setLineDash([5, 5]);
    for (const line of visibleLines) {
      const origin = camera.worldToScreen(line.origin);
      const dx = line.direction.x;
      const dy = -line.direction.y;
      const magnitude = Math.hypot(dx, dy) || 1;
      const segment = clipLineToViewport(
        origin,
        { x: dx / magnitude, y: dy / magnitude },
        width,
        height,
      );
      if (!segment) continue;
      context.beginPath();
      context.moveTo(segment.start.x, segment.start.y);
      context.lineTo(segment.end.x, segment.end.y);
      context.stroke();
    }
    context.restore();

    if (contextGuide) {
      const start = camera.worldToScreen(contextGuide.start);
      const end = camera.worldToScreen(contextGuide.end);
      context.save();
      context.strokeStyle =
        result?.type === 'tangent'
          ? this.theme.tokens.tangentGuide
          : this.theme.tokens.contextGuide;
      context.lineWidth = 1.4;
      context.setLineDash([4, 3]);
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
      context.restore();
    }

    if (preview) {
      const entities = Array.isArray(preview) ? preview : [preview];
      entities.forEach((entity, index) =>
        this.drawPreview(
          context,
          camera,
          entity,
          pickFeedback
            ? index === 0
              ? this.theme.tokens.selection
              : this.theme.tokens.preview
            : previewColor,
          pickFeedback !== undefined,
        ),
      );
    }
    if (pickFeedback?.marker) {
      // Filled dot at the first pick point so the marked side is unmistakable.
      const marker = camera.worldToScreen(pickFeedback.marker);
      context.save();
      context.beginPath();
      context.arc(marker.x, marker.y, 5, 0, Math.PI * 2);
      context.fillStyle = this.theme.tokens.preview;
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = this.theme.tokens.accentContrast;
      context.stroke();
      context.restore();
    }
    if (dimensionPreview)
      this.drawDimensionPreview(context, camera, dimensionPreview);

    if (result) {
      const snapped = camera.worldToScreen(result.point);
      context.save();
      context.strokeStyle =
        result.type === 'intersection'
          ? this.theme.tokens.snapIntersection
          : this.theme.tokens.snap;
      context.fillStyle = this.theme.tokens.overlayBg;
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(snapped.x, snapped.y, 6, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.strokeStyle = this.theme.tokens.crosshair;
      context.beginPath();
      context.moveTo(snapped.x - 9, snapped.y);
      context.lineTo(snapped.x + 9, snapped.y);
      context.moveTo(snapped.x, snapped.y - 9);
      context.lineTo(snapped.x, snapped.y + 9);
      context.stroke();
      context.restore();

      if (cursor) {
        let label = t(`snap.${result.type}` as `snap.${typeof result.type}`);
        if (result.type === 'align' && result.angle !== undefined) {
          const degrees =
            ((((Math.round((result.angle * 180) / Math.PI) + 180) % 360) +
              360) %
              360) -
            180;
          const direction =
            degrees === 0 || Math.abs(degrees) === 180
              ? 'X'
              : Math.abs(degrees) === 90
                ? 'Y'
                : `${degrees}°`;
          label = `${label}:${direction}`;
        }
        const x = cursor.x + 12;
        const y = cursor.y - 12;
        const textStyle = getCanvasTextStyle(this.canvas, '--sl-font-xs', 11);
        const scale = textStyle.scale;
        context.save();
        context.font = textStyle.font;
        const textWidth = context.measureText(label).width;
        context.fillStyle = this.theme.tokens.overlayBg;
        context.beginPath();
        context.roundRect(
          x,
          y - 17 * scale,
          textWidth + 16 * scale,
          24 * scale,
          5 * scale,
        );
        context.fill();
        context.globalAlpha = 0.45;
        context.strokeStyle = this.theme.tokens.accent;
        context.lineWidth = 1;
        context.stroke();
        context.globalAlpha = 1;
        context.fillStyle = this.theme.tokens.accentText;
        context.fillText(label, x + 8 * scale, y - scale);
        context.restore();
      }
    }

    for (const [index, grip] of grips.entries()) {
      const screen = camera.worldToScreen(grip);
      context.save();
      context.fillStyle = this.theme.tokens.canvasBackground;
      context.strokeStyle =
        index === activeGripIndex
          ? this.theme.tokens.gripActive
          : this.theme.tokens.snap;
      context.lineWidth = 1.5;
      context.beginPath();
      context.rect(screen.x - 4, screen.y - 4, 8, 8);
      context.globalAlpha = 0.9;
      context.fill();
      context.globalAlpha = 1;
      context.stroke();
      context.restore();
    }

    for (const point of selectedPoints) {
      const screen = camera.worldToScreen(point);
      context.save();
      context.fillStyle = this.theme.tokens.selection;
      context.fillRect(screen.x - 3, screen.y - 3, 6, 6);
      context.restore();
    }
  }

  private drawPreview(
    context: CanvasRenderingContext2D,
    camera: ViewportCamera,
    entity: GeometryEntityData,
    color?: string,
    strong = false,
  ): void {
    const toScreen = (p: { x: number; y: number }) => camera.worldToScreen(p);
    const line = (p: { x: number; y: number }) => {
      const s = toScreen(p);
      context.lineTo(s.x, s.y);
    };
    context.save();
    context.globalAlpha = strong ? 1 : 0.6;
    context.strokeStyle = color
      ? color.toLowerCase() === '#e2e8f0'
        ? this.theme.tokens.defaultLayer
        : color
      : this.theme.tokens.preview;
    context.lineWidth = strong ? 3 : 1.1;
    if (!strong) context.setLineDash([5, 5]);
    context.beginPath();
    if (entity.type === 'line') {
      const start = toScreen(entity.start);
      context.moveTo(start.x, start.y);
      line(entity.end);
    } else if (entity.type === 'circle') {
      const center = toScreen(entity.center);
      context.arc(
        center.x,
        center.y,
        entity.radius * camera.scale,
        0,
        Math.PI * 2,
      );
    } else if (entity.type === 'arc') {
      const center = toScreen(entity.center);
      context.arc(
        center.x,
        center.y,
        entity.radius * camera.scale,
        -entity.startAngle,
        -entity.endAngle,
        entity.counterClockwise !== false,
      );
    } else if (entity.type === 'rectangle') {
      const corners = rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      );
      const start = toScreen(corners[0]!);
      context.moveTo(start.x, start.y);
      corners.slice(1).forEach(line);
      context.closePath();
    } else if (entity.type === 'ellipse') {
      const center = toScreen(entity.center);
      context.ellipse(
        center.x,
        center.y,
        entity.radiusX * camera.scale,
        entity.radiusY * camera.scale,
        -(entity.rotation ?? 0),
        0,
        Math.PI * 2,
      );
    } else {
      entity.vertices.forEach((vertex, index) =>
        index === 0
          ? (() => {
              const start = toScreen(vertex);
              context.moveTo(start.x, start.y);
            })()
          : line(vertex),
      );
      if (entity.closed) context.closePath();
    }
    context.stroke();
    context.restore();
  }

  private drawDimensionPreview(
    context: CanvasRenderingContext2D,
    camera: ViewportCamera,
    geometry: DimensionGeometry,
  ): void {
    if (geometry.segments.length === 0 && !geometry.arc) return;
    const toScreen = (p: { x: number; y: number }) => camera.worldToScreen(p);
    context.save();
    context.globalAlpha = 0.75;
    context.strokeStyle = this.theme.tokens.preview;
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
      context.fillStyle = this.theme.tokens.preview;
      for (const point of [targetScreen, projectionScreen]) {
        context.beginPath();
        context.arc(point.x, point.y, 3, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.setLineDash([]);
    drawTerminators(context, geometry.terminators, toScreen);
    const text = toScreen(geometry.textPosition);
    const textStyle = getCanvasTextStyle(this.canvas, '--sl-font-sm', 12);
    const scale = textStyle.scale;
    context.globalAlpha = 1;
    context.font = textStyle.font;
    const width = context.measureText(geometry.text).width;
    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    context.fillStyle = this.theme.tokens.dimensionTextBg;
    context.fillRect(
      text.x - width / 2 - 4 * scale,
      text.y - 17 * scale,
      width + 8 * scale,
      16 * scale,
    );
    context.fillStyle = this.theme.tokens.dimensionText;
    context.fillText(geometry.text, text.x, text.y - 3 * scale);
    context.restore();
  }
}
