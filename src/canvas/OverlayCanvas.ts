import { SNAP_RADIUS_PX, SNAP_RELEASE_RADIUS_PX, type ConstructionLine, type SnapResult, type WakePoint } from '../core/assistant/SnapTypes';
import type { GeometryEntityData } from '../core/storage/DocumentSchema';
import { rectangleCorners } from '../core/entities/geometry';
import type { DimensionGeometry } from '../core/entities/DimensionGeometry';
import { t } from '../core/i18n';
import type { ViewportCamera } from './ViewportCamera';

export class OverlayCanvas {
  private theme: 'dark' | 'light' = 'dark';
  private context: CanvasRenderingContext2D | null;
  private visibleGuideIds = new Set<string>();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d');
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(rect.width * ratio);
    this.canvas.height = Math.round(rect.height * ratio);
    this.context = this.canvas.getContext('2d');
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.clear();
  }

  clear(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.context?.clearRect(0, 0, rect.width, rect.height);
  }

  setTheme(theme: 'dark' | 'light'): void { this.theme = theme; }

  drawSelectionRect(start: { x: number; y: number }, end: { x: number; y: number }): void {
    const context = this.context;
    if (!context) return;
    context.save();
    context.strokeStyle = 'rgba(125, 180, 227, .8)';
    context.fillStyle = 'rgba(125, 180, 227, .08)';
    context.lineWidth = 1;
    context.setLineDash([5, 4]);
    context.beginPath();
    context.rect(start.x, start.y, end.x - start.x, end.y - start.y);
    context.fill();
    context.stroke();
    context.restore();
  }

  drawAssistant(camera: ViewportCamera, wakePoints: readonly WakePoint[], lines: readonly ConstructionLine[],
    result: SnapResult | null, cursor: { x: number; y: number } | null, preview: GeometryEntityData | readonly GeometryEntityData[] | null = null,
    contextGuide?: { start: { x: number; y: number }; end: { x: number; y: number } }, dimensionPreview: DimensionGeometry | null = null,
    grips: readonly { x: number; y: number }[] = [], activeGripIndex = -1,
    selectedPoints: readonly { x: number; y: number }[] = []): void {
    this.clear();
    const context = this.context;
    if (!context) return;
    const { width, height } = this.canvas.getBoundingClientRect();
    const diagonal = Math.hypot(width, height) * 1.5;
    const activeGuideIds = new Set(lines.map(line => line.id));
    for (const id of this.visibleGuideIds) {
      if (!activeGuideIds.has(id)) this.visibleGuideIds.delete(id);
    }
    const pointerWorld = cursor ? camera.screenToWorld(cursor) : null;
    const visibleLines = pointerWorld ? lines.filter(line => {
      const directionLength = Math.hypot(line.direction.x, line.direction.y) || 1;
      const offsetX = pointerWorld.x - line.origin.x;
      const offsetY = pointerWorld.y - line.origin.y;
      const distance = Math.abs(offsetX * line.direction.y - offsetY * line.direction.x) / directionLength * camera.scale;
      const threshold = this.visibleGuideIds.has(line.id) ? SNAP_RELEASE_RADIUS_PX : SNAP_RADIUS_PX;
      if (distance <= threshold) {
        this.visibleGuideIds.add(line.id);
        return true;
      }
      this.visibleGuideIds.delete(line.id);
      return false;
    }) : [];
    if (!pointerWorld) this.visibleGuideIds.clear();

    for (const wake of wakePoints) {
      const screen = camera.worldToScreen(wake.point);
      if (cursor && Math.hypot(cursor.x - screen.x, cursor.y - screen.y) < 2) continue;
      context.save();
      context.strokeStyle = '#66d9bd';
      context.fillStyle = '#66d9bd';
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(screen.x, screen.y - 4);
      context.lineTo(screen.x + 4, screen.y);
      context.lineTo(screen.x, screen.y + 4);
      context.lineTo(screen.x - 4, screen.y);
      context.closePath(); context.fill();
      context.restore();
    }

    context.save();
    context.strokeStyle = 'rgba(102, 217, 189, .43)';
    context.lineWidth = 1;
    context.setLineDash([5, 5]);
    for (const line of visibleLines) {
      const origin = camera.worldToScreen(line.origin);
      const dx = line.direction.x;
      const dy = -line.direction.y;
      const magnitude = Math.hypot(dx, dy) || 1;
      const vx = (dx / magnitude) * diagonal;
      const vy = (dy / magnitude) * diagonal;
      context.beginPath(); context.moveTo(origin.x - vx, origin.y - vy); context.lineTo(origin.x + vx, origin.y + vy); context.stroke();
    }
    context.restore();

    if (contextGuide) {
      const start = camera.worldToScreen(contextGuide.start);
      const end = camera.worldToScreen(contextGuide.end);
      context.save();
      context.strokeStyle = result?.type === 'tangent' ? '#d38aff' : '#ffbd66';
      context.lineWidth = 1.4;
      context.setLineDash([4, 3]);
      context.beginPath(); context.moveTo(start.x, start.y); context.lineTo(end.x, end.y); context.stroke();
      context.restore();
    }

    if (preview) {
      for (const entity of Array.isArray(preview) ? preview : [preview]) this.drawPreview(context, camera, entity);
    }
    if (dimensionPreview) this.drawDimensionPreview(context, camera, dimensionPreview);

    if (result) {
      const snapped = camera.worldToScreen(result.point);
      context.save();
      context.strokeStyle = result.type === 'intersection' ? '#ffd37a' : '#7de3c0';
      context.fillStyle = 'rgba(11, 14, 19, .9)';
      context.lineWidth = 1.5;
      context.beginPath(); context.arc(snapped.x, snapped.y, 6, 0, Math.PI * 2); context.fill(); context.stroke();
      context.beginPath(); context.moveTo(snapped.x - 9, snapped.y); context.lineTo(snapped.x + 9, snapped.y);
      context.moveTo(snapped.x, snapped.y - 9); context.lineTo(snapped.x, snapped.y + 9); context.stroke();
      context.restore();

      if (cursor) {
        let label = t(`snap.${result.type}` as `snap.${typeof result.type}`);
        if (result.type === 'align' && result.angle !== undefined) {
          const degrees = ((Math.round(result.angle * 180 / Math.PI) + 180) % 360 + 360) % 360 - 180;
          const direction = degrees === 0 || Math.abs(degrees) === 180 ? 'X' : Math.abs(degrees) === 90 ? 'Y' : `${degrees}°`;
          label = `${label}:${direction}`;
        }
        const x = cursor.x + 12;
        const y = cursor.y - 12;
        context.save();
        context.font = '11px Inter, ui-sans-serif, system-ui, sans-serif';
        const textWidth = context.measureText(label).width;
        context.fillStyle = 'rgba(17, 21, 28, .96)';
        context.strokeStyle = 'rgba(125, 227, 192, .45)';
        context.lineWidth = 1;
        context.beginPath(); context.roundRect(x, y - 17, textWidth + 16, 24, 5); context.fill(); context.stroke();
        context.fillStyle = '#a4f3d9'; context.fillText(label, x + 8, y - 1);
        context.restore();
      }
    }

    for (const [index, grip] of grips.entries()) {
      const screen = camera.worldToScreen(grip);
      context.save();
      context.strokeStyle = index === activeGripIndex ? '#ffd37a' : '#7de3c0';
      context.fillStyle = this.theme === 'light' ? 'rgba(242, 244, 247, .9)' : 'rgba(11, 14, 19, .9)';
      context.lineWidth = 1.5;
      context.beginPath();
      context.rect(screen.x - 4, screen.y - 4, 8, 8);
      context.fill(); context.stroke();
      context.restore();
    }

    for (const point of selectedPoints) {
      const screen = camera.worldToScreen(point);
      context.save();
      context.fillStyle = '#0EA5E9';
      context.fillRect(screen.x - 3, screen.y - 3, 6, 6);
      context.restore();
    }
  }

  private drawPreview(context: CanvasRenderingContext2D, camera: ViewportCamera, entity: GeometryEntityData): void {
    const toScreen = (p: { x: number; y: number }) => camera.worldToScreen(p);
    const line = (p: { x: number; y: number }) => { const s = toScreen(p); context.lineTo(s.x, s.y); };
    context.save();
    context.strokeStyle = this.theme === 'light' ? 'rgba(38, 63, 91, .8)' : 'rgba(125, 227, 192, .55)';
    context.lineWidth = 1.1;
    context.setLineDash([5, 5]);
    context.beginPath();
    if (entity.type === 'line') {
      const start = toScreen(entity.start); context.moveTo(start.x, start.y); line(entity.end);
    } else if (entity.type === 'circle') {
      const center = toScreen(entity.center); context.arc(center.x, center.y, entity.radius * camera.scale, 0, Math.PI * 2);
    } else if (entity.type === 'arc') {
      const center = toScreen(entity.center);
      context.arc(center.x, center.y, entity.radius * camera.scale, -entity.startAngle, -entity.endAngle, entity.counterClockwise === true);
    } else if (entity.type === 'rectangle') {
      const corners = rectangleCorners(entity.origin, entity.width, entity.height, entity.rotation);
      const start = toScreen(corners[0]!); context.moveTo(start.x, start.y);
      corners.slice(1).forEach(line); context.closePath();
    } else {
      entity.vertices.forEach((vertex, index) => index === 0 ? (() => { const start = toScreen(vertex); context.moveTo(start.x, start.y); })() : line(vertex));
      if (entity.closed) context.closePath();
    }
    context.stroke();
    context.restore();
  }

  private drawDimensionPreview(context: CanvasRenderingContext2D, camera: ViewportCamera, geometry: DimensionGeometry): void {
    const toScreen = (p: { x: number; y: number }) => camera.worldToScreen(p);
    context.save();
    context.strokeStyle = this.theme === 'light' ? 'rgba(38, 63, 91, .85)' : 'rgba(125, 227, 192, .75)';
    context.lineWidth = 1;
    context.setLineDash([5, 4]);
    context.beginPath();
    for (const [start, end] of geometry.segments) {
      const a = toScreen(start), b = toScreen(end);
      context.moveTo(a.x, a.y); context.lineTo(b.x, b.y);
    }
    if (geometry.arc) {
      const center = toScreen(geometry.arc.center);
      context.arc(center.x, center.y, geometry.arc.radius * camera.scale, -geometry.arc.startAngle, -geometry.arc.endAngle, true);
    }
    context.stroke();
    const text = toScreen(geometry.textPosition);
    context.font = '12px Inter, ui-sans-serif, system-ui, sans-serif';
    const width = context.measureText(geometry.text).width;
    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    context.fillStyle = this.theme === 'light' ? 'rgba(242, 244, 247, .9)' : 'rgba(16, 20, 26, .9)';
    context.fillRect(text.x - width / 2 - 4, text.y - 17, width + 8, 16);
    context.fillStyle = this.theme === 'light' ? '#263f5b' : '#a4f3d9';
    context.fillText(geometry.text, text.x, text.y - 3);
    context.restore();
  }
}
