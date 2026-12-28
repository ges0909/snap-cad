import { describe, expect, it } from 'vitest';
import { ViewportCamera } from './ViewportCamera';

describe('ViewportCamera', () => {
  it('maps world origin to the viewport center and round-trips coordinates', () => {
    const camera = new ViewportCamera();
    camera.resize(800, 600);
    expect(camera.worldToScreen({ x: 0, y: 0 })).toEqual({ x: 400, y: 300 });
    const world = { x: 12.5, y: -7.25 };
    const screen = camera.worldToScreen(world);
    expect(camera.screenToWorld(screen)).toEqual(world);
  });

  it('keeps the cursor world point fixed while zooming', () => {
    const camera = new ViewportCamera();
    camera.resize(800, 600);
    const cursor = { x: 173, y: 281 };
    const before = camera.screenToWorld(cursor);
    camera.zoomAt(cursor, 2);
    const after = camera.screenToWorld(cursor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(camera.scale).toBe(2);
  });

  it('pans by screen-space deltas', () => {
    const camera = new ViewportCamera();
    camera.resize(200, 100);
    camera.panBy(10, -5);
    expect(camera.worldToScreen({ x: 0, y: 0 })).toEqual({ x: 110, y: 45 });
  });

  it('fits world bounds inside the viewport with padding', () => {
    const camera = new ViewportCamera();
    camera.resize(800, 600);
    camera.fitBounds({ minX: -50, minY: -25, maxX: 50, maxY: 25 }, 50);
    const topLeft = camera.worldToScreen({ x: -50, y: 25 });
    const bottomRight = camera.worldToScreen({ x: 50, y: -25 });
    expect(topLeft.x).toBeGreaterThanOrEqual(50);
    expect(topLeft.y).toBeGreaterThanOrEqual(50);
    expect(bottomRight.x).toBeLessThanOrEqual(750);
    expect(bottomRight.y).toBeLessThanOrEqual(550);
  });

  it('restores the previous magnification around the current viewport center', () => {
    const camera = new ViewportCamera();
    camera.resize(800, 600);
    const center = { x: 400, y: 300 };
    camera.zoomAt(center, 2);
    camera.panBy(50, -20);
    const before = camera.screenToWorld(center);

    expect(camera.canZoomPrevious).toBe(true);
    expect(camera.zoomPrevious()).toBe(true);
    expect(camera.scale).toBe(1);
    const after = camera.screenToWorld(center);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(camera.canZoomPrevious).toBe(false);
    expect(camera.zoomPrevious()).toBe(false);
  });

  it('walks back at most five magnification steps', () => {
    const camera = new ViewportCamera();
    camera.resize(800, 600);
    const center = { x: 400, y: 300 };
    for (let index = 0; index < 6; index++) camera.zoomAt(center, 2);

    const restored: number[] = [];
    while (camera.canZoomPrevious) {
      camera.zoomPrevious();
      restored.push(camera.scale);
    }
    expect(restored).toEqual([32, 16, 8, 4, 2]);
    expect(camera.scale).toBe(2);
  });

  it('records fit zoom, ignores no-op fits and clears history explicitly', () => {
    const camera = new ViewportCamera();
    camera.resize(800, 600);
    const bounds = { minX: -50, minY: -25, maxX: 50, maxY: 25 };
    camera.fitBounds(bounds, 50);
    const fitted = camera.scale;
    expect(camera.canZoomPrevious).toBe(true);

    camera.clearZoomHistory();
    expect(camera.canZoomPrevious).toBe(false);
    camera.fitBounds(bounds, 50);
    expect(camera.canZoomPrevious).toBe(false);

    camera.zoomAt({ x: 400, y: 300 }, 2);
    expect(camera.canZoomPrevious).toBe(true);
    camera.zoomPrevious();
    expect(camera.scale).toBe(fitted);
  });
});
