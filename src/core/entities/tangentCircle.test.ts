import { describe, expect, it } from 'vitest';
import type { GeometryEntityData } from '../storage/DocumentSchema';
import { findTangentCircle, tangentCircleCenters } from './tangentCircle';

const line = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): GeometryEntityData => ({
  id: 'l',
  layerId: 'layer',
  type: 'line',
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
});

const circle = (cx: number, cy: number, r: number): GeometryEntityData => ({
  id: 'c',
  layerId: 'layer',
  type: 'circle',
  center: { x: cx, y: cy },
  radius: r,
});

describe('tangentCircle', () => {
  it('finds circle tangent to two perpendicular lines', () => {
    // Two perpendicular lines: x-axis and y-axis. Radius 5.
    // Centers should be at (±5, ±5) — 4 candidates.
    const centers = tangentCircleCenters(
      line(0, 0, 10, 0),
      line(0, 0, 0, 10),
      5,
    );
    expect(centers.length).toBe(4);
    const has = (x: number, y: number) =>
      centers.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.y - y) < 1e-6);
    expect(has(5, 5)).toBe(true);
    expect(has(5, -5)).toBe(true);
    expect(has(-5, 5)).toBe(true);
    expect(has(-5, -5)).toBe(true);
  });

  it('finds circle tangent to a line and a circle (external)', () => {
    // Line: x-axis. Circle at (0, 10) radius 3. New circle radius 2.
    // Center must be at y = ±2 (distance 2 from x-axis)
    // and at distance 2+3=5 or |2-3|=1 from (0,10).
    // For y=2: distance to (0,10) is 8. Not 5 or 1. No solution there.
    // For y=-2: distance to (0,10) is 12. No.
    // Let's try: circle at (0, 7) radius 3, new radius 2.
    // Center at y=2: distance to (0,7) = 5 = 2+3. External tangency!
    // x can be anything? No — distance from (x, 2) to (0, 7) = sqrt(x² + 25) = 5 → x = 0.
    // So center is (0, 2).
    const centers = tangentCircleCenters(
      line(-10, 0, 10, 0),
      circle(0, 7, 3),
      2,
    );
    expect(centers.length).toBeGreaterThan(0);
    const has = centers.some(
      (c) => Math.abs(c.x - 0) < 1e-6 && Math.abs(c.y - 2) < 1e-6,
    );
    expect(has).toBe(true);
  });

  it('finds circle tangent to two circles (external-external)', () => {
    // Two circles at (0,0) r=3 and (10,0) r=3. New circle radius 2.
    // Center at distance 5 from both → intersection of circles r=5 around each.
    // Centers at (5, ±sqrt(25-25)) = (5, 0)... wait:
    // d=10, r1=r2=5. a = (25-25+100)/20 = 5. h = sqrt(25-25) = 0.
    // So only one intersection at (5, 0). That's tangent externally to both.
    const centers = tangentCircleCenters(circle(0, 0, 3), circle(10, 0, 3), 2);
    expect(centers.length).toBeGreaterThan(0);
    const has = centers.some(
      (c) => Math.abs(c.x - 5) < 1e-6 && Math.abs(c.y - 0) < 1e-6,
    );
    expect(has).toBe(true);
  });

  it('finds circle tangent to two circles with internal tangency', () => {
    // Circle at (0,0) r=10. New circle radius 3 inside it, tangent internally.
    // Center at distance 10-3=7 from (0,0).
    // Second target: line x=7 (vertical). Center at distance 3 from it → x=4 or x=10.
    // Intersection of circle r=7 around (0,0) with line x=4: y = ±sqrt(49-16) = ±sqrt(33).
    // With line x=10: no intersection (10 > 7).
    const centers = tangentCircleCenters(
      circle(0, 0, 10),
      line(7, -10, 7, 10),
      3,
    );
    expect(centers.length).toBeGreaterThan(0);
    // Center at (4, ±sqrt(33)) — distance 3 from line x=7, distance 7 from origin.
    const has = centers.some(
      (c) =>
        Math.abs(c.x - 4) < 1e-6 &&
        Math.abs(Math.abs(c.y) - Math.sqrt(33)) < 1e-6,
    );
    expect(has).toBe(true);
  });

  it('returns empty for parallel lines too far apart', () => {
    // Two parallel horizontal lines at y=0 and y=10. Radius 2.
    // Offset lines at y=±2 and y=8,12. No intersections (all parallel).
    const centers = tangentCircleCenters(
      line(0, 0, 10, 0),
      line(0, 10, 10, 10),
      2,
    );
    expect(centers.length).toBe(0);
  });

  it('findTangentCircle picks nearest center to reference point', () => {
    // Two perpendicular lines, radius 5. Four centers at (±5, ±5).
    // Near point (4, 4) → should pick (5, 5).
    const result = findTangentCircle(line(0, 0, 10, 0), line(0, 0, 0, 10), 5, {
      x: 4,
      y: 4,
    });
    expect(result).not.toBeNull();
    expect(result!.center.x).toBeCloseTo(5);
    expect(result!.center.y).toBeCloseTo(5);
    expect(result!.radius).toBe(5);
  });

  it('returns null when no tangent circle exists', () => {
    // Two parallel lines 10 apart, radius 2 — no circle fits.
    const result = findTangentCircle(
      line(0, 0, 10, 0),
      line(0, 10, 10, 10),
      2,
      { x: 5, y: 5 },
    );
    expect(result).toBeNull();
  });
});
