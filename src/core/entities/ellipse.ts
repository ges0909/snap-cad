import type { Point2D } from '../storage/DocumentSchema';

export interface EllipseAxes {
  radiusX: number;
  radiusY: number;
  rotation: number;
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

  return { radiusX, radiusY, rotation };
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
 * 3-Corner Ellipse: given three corners A, B, C of a parallelogram
 * clicked in order around the shape (B adjacent to both A and C),
 * compute the inscribed ellipse.
 *
 * The fourth corner is D = A + C - B. The center is (A+C)/2 = (B+D)/2.
 * Side midpoints: M1 = (A+B)/2, M2 = (B+C)/2.
 * Conjugate radii: u = M1 - center, v = M2 - center.
 */
export function ellipseFromThreeCorners(
  a1: Point2D,
  b1: Point2D,
  c1: Point2D,
): (EllipseAxes & { center: Point2D }) | null {
  const center = { x: (a1.x + c1.x) / 2, y: (a1.y + c1.y) / 2 };
  const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
  const m2 = { x: (b1.x + c1.x) / 2, y: (b1.y + c1.y) / 2 };
  const u = { x: m1.x - center.x, y: m1.y - center.y };
  const v = { x: m2.x - center.x, y: m2.y - center.y };
  const axes = principalAxesFromConjugate(u, v);
  if (!axes) return null;
  return { ...axes, center };
}
