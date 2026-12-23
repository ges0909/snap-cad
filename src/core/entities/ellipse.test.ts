import { describe, expect, it } from 'vitest';
import {
  ellipseFromCenterSideCorner,
  ellipseFromThreeCorners,
  normalizeEllipseAxes,
  principalAxesFromConjugate,
} from './ellipse';

describe('ellipse math', () => {
  it('principal axes of perpendicular conjugate radii', () => {
    // a = (10, 0), b = (0, 5) — already principal axes
    const result = principalAxesFromConjugate({ x: 10, y: 0 }, { x: 0, y: 5 });
    expect(result).not.toBeNull();
    expect(result!.radiusX).toBeCloseTo(10);
    expect(result!.radiusY).toBeCloseTo(5);
    expect(result!.rotation).toBeCloseTo(0);
  });

  it('principal axes of rotated conjugate radii', () => {
    // a = (5, 5), b = (-5, 5) — 45° rotated, perpendicular
    // |a| = |b| = sqrt(50) ≈ 7.07
    // The ellipse is a circle of radius sqrt(50) since a ⊥ b and |a| = |b|
    const result = principalAxesFromConjugate({ x: 5, y: 5 }, { x: -5, y: 5 });
    expect(result).not.toBeNull();
    expect(result!.radiusX).toBeCloseTo(Math.sqrt(50));
    expect(result!.radiusY).toBeCloseTo(Math.sqrt(50));
  });

  it('principal axes of non-perpendicular conjugate radii', () => {
    // a = (10, 0), b = (5, 5) — not perpendicular
    // Gram matrix: [[100, 50], [50, 50]]
    // trace = 150, det = 5000 - 2500 = 2500
    // λ = (150 ± sqrt(22500 - 10000)) / 2 = (150 ± sqrt(12500)) / 2
    // sqrt(12500) ≈ 111.8
    // λ_max ≈ 130.9, λ_min ≈ 19.1
    // radiusX ≈ 11.44, radiusY ≈ 4.37
    const result = principalAxesFromConjugate({ x: 10, y: 0 }, { x: 5, y: 5 });
    expect(result).not.toBeNull();
    expect(result!.radiusX).toBeGreaterThan(result!.radiusY);
    expect(result!.radiusX).toBeCloseTo(11.44, 1);
    expect(result!.radiusY).toBeCloseTo(4.37, 1);
  });

  it('returns null for collinear conjugate radii', () => {
    const result = principalAxesFromConjugate({ x: 1, y: 1 }, { x: 2, y: 2 });
    expect(result).toBeNull();
  });

  it('3-point center ellipse: rectangle case', () => {
    // Center (0,0), side midpoint (5,0), corner (5,3)
    // Parallelogram is a rectangle: a = (5,0), b = (0,3)
    // Ellipse: radiusX=5, radiusY=3, rotation=0
    const result = ellipseFromCenterSideCorner(
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 3 },
    );
    expect(result).not.toBeNull();
    expect(result!.center).toEqual({ x: 0, y: 0 });
    expect(result!.radiusX).toBeCloseTo(5);
    expect(result!.radiusY).toBeCloseTo(3);
    expect(result!.rotation).toBeCloseTo(0);
  });

  it('3-point center ellipse: rotated parallelogram', () => {
    // Center (0,0), side midpoint (3,4), corner (6,8)
    // a = (3,4), b = (3,4) — collinear! degenerate
    // Let's try: center (0,0), side midpoint (4,0), corner (6,3)
    // a = (4,0), b = (2,3)
    // Gram: [[16, 8], [8, 13]]
    // trace = 29, det = 208 - 64 = 144
    // λ = (29 ± sqrt(841 - 576)) / 2 = (29 ± sqrt(265)) / 2
    // sqrt(265) ≈ 16.28
    // λ_max ≈ 22.64, λ_min ≈ 6.36
    // radiusX ≈ 4.76, radiusY ≈ 2.52
    const result = ellipseFromCenterSideCorner(
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 6, y: 3 },
    );
    expect(result).not.toBeNull();
    expect(result!.radiusX).toBeCloseTo(4.76, 1);
    expect(result!.radiusY).toBeCloseTo(2.52, 1);
  });

  it('3-corner ellipse: rectangle case', () => {
    // Three corners of a rectangle: (0,0), (10,0), (10,6)
    // The fourth corner is (0,6). Center = (5,3).
    // Side midpoints: (5,0) and (10,3).
    // Conjugate radii from center: (0,-3) and (5,0).
    // Ellipse: radiusX=5, radiusY=3, rotation=0
    const result = ellipseFromThreeCorners(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
    );
    expect(result).not.toBeNull();
    expect(result!.center.x).toBeCloseTo(5);
    expect(result!.center.y).toBeCloseTo(3);
    expect(result!.radiusX).toBeCloseTo(5);
    expect(result!.radiusY).toBeCloseTo(3);
  });

  it('3-corner ellipse: rotated parallelogram', () => {
    // Parallelogram with corners (0,0), (4,2), (6,5)
    // Fourth corner: (0,0) + (6,5) - (4,2) = (2,3)
    // Center: ((0,0)+(6,5))/2 = (3, 2.5)
    // Side midpoints: ((0,0)+(4,2))/2 = (2,1), ((4,2)+(6,5))/2 = (5, 3.5)
    // u = (2,1) - (3,2.5) = (-1, -1.5)
    // v = (5,3.5) - (3,2.5) = (2, 1)
    // This should produce a valid ellipse
    const result = ellipseFromThreeCorners(
      { x: 0, y: 0 },
      { x: 4, y: 2 },
      { x: 6, y: 5 },
    );
    expect(result).not.toBeNull();
    expect(result!.radiusX).toBeGreaterThan(0);
    expect(result!.radiusY).toBeGreaterThan(0);
    expect(result!.radiusX).toBeGreaterThanOrEqual(result!.radiusY);
  });

  it('3-corner ellipse: handles arbitrary click order', () => {
    // Same three corners clicked in different orders should give same ellipse
    const corners = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
    ];
    // Order 1: A, B, C (natural)
    const r1 = ellipseFromThreeCorners(corners[0]!, corners[1]!, corners[2]!);
    // Order 2: A, C, B (swapped)
    const r2 = ellipseFromThreeCorners(corners[0]!, corners[2]!, corners[1]!);
    // Order 3: B, A, C
    const r3 = ellipseFromThreeCorners(corners[1]!, corners[0]!, corners[2]!);

    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    expect(r3).not.toBeNull();
    // All should give the same center (5, 3)
    expect(r1!.center.x).toBeCloseTo(5);
    expect(r1!.center.y).toBeCloseTo(3);
    expect(r2!.center.x).toBeCloseTo(5);
    expect(r2!.center.y).toBeCloseTo(3);
    expect(r3!.center.x).toBeCloseTo(5);
    expect(r3!.center.y).toBeCloseTo(3);
  });

  it('normalizeEllipseAxes swaps axes when radiusY > radiusX', () => {
    const result = normalizeEllipseAxes({
      radiusX: 3,
      radiusY: 5,
      rotation: 0,
    });
    expect(result.radiusX).toBe(5);
    expect(result.radiusY).toBe(3);
    expect(result.rotation).toBeCloseTo(Math.PI / 2);
  });

  it('normalizeEllipseAxes keeps order when radiusX >= radiusY', () => {
    const result = normalizeEllipseAxes({
      radiusX: 5,
      radiusY: 3,
      rotation: 0.5,
    });
    expect(result.radiusX).toBe(5);
    expect(result.radiusY).toBe(3);
    expect(result.rotation).toBe(0.5);
  });
});
