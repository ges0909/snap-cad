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
});
