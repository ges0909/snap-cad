import type { Vector2 } from '../core/math/Vector2';

export interface ScreenPoint extends Vector2 {}

export class ViewportCamera {
  private width = 0;
  private height = 0;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private initialized = false;
  private previousZooms: number[] = [];

  get scale(): number {
    return this.zoom;
  }
  get canZoomPrevious(): boolean {
    return this.previousZooms.length > 0;
  }
  get viewportSize(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  resize(width: number, height: number): void {
    const firstLayout = !this.initialized;
    this.initialized = true;
    this.width = Math.max(0, width);
    this.height = Math.max(0, height);
    if (firstLayout) {
      this.panX = width / 2;
      this.panY = height / 2;
    }
  }

  worldToScreen(point: Vector2): ScreenPoint {
    return {
      x: point.x * this.zoom + this.panX,
      y: -point.y * this.zoom + this.panY,
    };
  }

  screenToWorld(point: ScreenPoint): Vector2 {
    return {
      x: (point.x - this.panX) / this.zoom,
      y: -(point.y - this.panY) / this.zoom,
    };
  }

  panBy(screenDeltaX: number, screenDeltaY: number): void {
    this.panX += screenDeltaX;
    this.panY += screenDeltaY;
  }

  clearZoomHistory(): void {
    this.previousZooms = [];
  }

  zoomPrevious(): boolean {
    const previous = this.previousZooms.pop();
    if (previous === undefined) return false;
    const center = { x: this.width / 2, y: this.height / 2 };
    const anchor = this.screenToWorld(center);
    this.zoom = previous;
    this.panX = center.x - anchor.x * this.zoom;
    this.panY = center.y + anchor.y * this.zoom;
    return true;
  }

  private recordZoom(previous: number): void {
    if (previous === this.zoom) return;
    this.previousZooms.push(previous);
    if (this.previousZooms.length > 5) this.previousZooms.shift();
  }

  zoomAt(screenPoint: ScreenPoint, factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const previous = this.zoom;
    const anchor = this.screenToWorld(screenPoint);
    this.zoom = Math.max(1e-4, Math.min(1e4, this.zoom * factor));
    this.panX = screenPoint.x - anchor.x * this.zoom;
    this.panY = screenPoint.y + anchor.y * this.zoom;
    this.recordZoom(previous);
  }

  fitBounds(
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    padding = 48,
  ): void {
    const previous = this.zoom;
    const worldWidth = Math.max(bounds.maxX - bounds.minX, 1e-6);
    const worldHeight = Math.max(bounds.maxY - bounds.minY, 1e-6);
    const availableWidth = Math.max(1, this.width - padding * 2);
    const availableHeight = Math.max(1, this.height - padding * 2);
    this.zoom = Math.max(
      1e-4,
      Math.min(
        1e4,
        Math.min(availableWidth / worldWidth, availableHeight / worldHeight),
      ),
    );
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    this.panX = this.width / 2 - centerX * this.zoom;
    this.panY = this.height / 2 + centerY * this.zoom;
    this.recordZoom(previous);
  }
}
