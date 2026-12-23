import type { Point2D } from '../storage/DocumentSchema';

export interface EllipseAxes {
  radiusX: number;
  radiusY: number;
  rotation: number;
}

/**
 * Normalize ellipse axes so that radiusX >= radiusY (major axis first).
 * If radiusY > radiusX, swaps the axes and rotates by 90°.
 * This invariant is required for DXF export (ratio must be ≤ 1).
 */
export function normalizeEllipseAxes(axes: EllipseAxes): EllipseAxes {
  if (axes.radiusY <= axes.radiusX) return axes;
  return {
    radiusX: axes.radiusY,
    radiusY: axes.radiusX,
    rotation: axes.rotation + Math.PI / 2,
  };
}

/**
 * Compute the principal axes of an ellipse given by conjugate semi-diameter
 * vectors a and b (ellipse: P(t) = center + a*cos(t) + b*sin(t)).
 *
 * The semi-axis lengths are the singular values of the matrix [a b],
 * which equal the square roots of the eigenvalues of the Gram matrix
 * G = [[a·a, a·b], [a·b, b·b]].
 */
export function principalAxesFromConjugate(
  a: Point2D,
  b: Point2D,
): EllipseAxes | null {
  const g11 = a.x * a.x + a.y * a.y;
  const g22 = b.x * b.x + b.y * b.y;
  const g12 = a.x * b.x + a.y * b.y;

  const trace = g11 + g22;
  const det = g11 * g22 - g12 * g12;
  if (det <= 1e-12) return null; // degenerate (collinear a, b)

  const disc = Math.sqrt(Math.max(0, trace * trace - 4 * det));
  const lambdaMax = (trace + disc) / 2;
  const lambdaMin = (trace - disc) / 2;

  const radiusX = Math.sqrt(lambdaMax);
  const radiusY = Math.sqrt(lambdaMin);

  // Eigenvector for lambdaMax: (g12, lambdaMax - g11) or (lambdaMax - g22, g12)
  let v1: number, v2: number;
  if (Math.abs(g12) > 1e-12) {
    v1 = g12;
    v2 = lambdaMax - g11;
  } else if (g11 >= g22) {
    v1 = 1;
    v2 = 0;
  } else {
    v1 = 0;
    v2 = 1;
  }

  // Direction in world coordinates: v1*a + v2*b
  const dx = v1 * a.x + v2 * b.x;
  const dy = v1 * a.y + v2 * b.y;
  const rotation = Math.atan2(dy, dx);

  return normalizeEllipseAxes({ radiusX, radiusY, rotation });
}

/**
 * 3-Point Center Ellipse: given center C, side midpoint M, and corner P
 * of a parallelogram, compute the inscribed ellipse.
 *
 * The parallelogram has center C, side midpoints at C±a and C±b, and
 * corners at C±a±b. Given M = C+a and P = C+a+b:
 *   a = M - C,  b = P - M
 * The ellipse P(t) = C + a*cos(t) + b*sin(t) is tangent to all sides.
 *
 * Returns the ellipse data including center.
 * Returns null if C, M, P are collinear (degenerate parallelogram).
 */
export function ellipseFromCenterSideCorner(
  center: Point2D,
  sideMidpoint: Point2D,
  corner: Point2D,
): (EllipseAxes & { center: Point2D }) | null {
  const a = { x: sideMidpoint.x - center.x, y: sideMidpoint.y - center.y };
  const b = { x: corner.x - sideMidpoint.x, y: corner.y - sideMidpoint.y };
  const axes = principalAxesFromConjugate(a, b);
  if (!axes) return null;
  return { ...axes, center };
}

/**
 * 3-Corner Ellipse: given three corners of a parallelogram in any order,
 * compute the inscribed ellipse.
 *
 * The three points could be any three of the four corners. We determine
 * which pair are opposite corners (the farthest pair — the longer diagonal
 * of the parallelogram), then the third point is adjacent to both.
 *
 * The fourth corner is D = P1 + P3 - P2 where P2 is the middle (adjacent)
 * corner. Center = (P1 + P3) / 2 = (P2 + D) / 2.
 */
export function ellipseFromThreeCorners(
  a1: Point2D,
  b1: Point2D,
  c1: Point2D,
): (EllipseAxes & { center: Point2D }) | null {
  const dist = (p: Point2D, q: Point2D) => Math.hypot(p.x - q.x, p.y - q.y);
  const dAB = dist(a1, b1);
  const dAC = dist(a1, c1);
  const dBC = dist(b1, c1);

  // The farthest pair are opposite corners; the third is adjacent to both.
  let p1: Point2D, p2: Point2D, p3: Point2D;
  if (dAB >= dAC && dAB >= dBC) {
    // A and B are opposite; C is the middle (adjacent) corner
    p1 = a1;
    p2 = c1;
    p3 = b1;
  } else if (dAC >= dAB && dAC >= dBC) {
    // A and C are opposite; B is the middle corner
    p1 = a1;
    p2 = b1;
    p3 = c1;
  } else {
    // B and C are opposite; A is the middle corner
    p1 = b1;
    p2 = a1;
    p3 = c1;
  }

  const center = { x: (p1.x + p3.x) / 2, y: (p1.y + p3.y) / 2 };
  const m1 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const m2 = { x: (p2.x + p3.x) / 2, y: (p2.y + p3.y) / 2 };
  const u = { x: m1.x - center.x, y: m1.y - center.y };
  const v = { x: m2.x - center.x, y: m2.y - center.y };
  const axes = principalAxesFromConjugate(u, v);
  if (!axes) return null;
  return { ...axes, center };
}
