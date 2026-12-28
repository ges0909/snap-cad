export interface Vector2 {
  x: number;
  y: number;
}

export const EPSILON = 1e-9;

export const vector = (x = 0, y = 0): Vector2 => ({ x, y });
export const add = (a: Vector2, b: Vector2): Vector2 => ({
  x: a.x + b.x,
  y: a.y + b.y,
});
export const subtract = (a: Vector2, b: Vector2): Vector2 => ({
  x: a.x - b.x,
  y: a.y - b.y,
});
export const scale = (v: Vector2, factor: number): Vector2 => ({
  x: v.x * factor,
  y: v.y * factor,
});
export const dot = (a: Vector2, b: Vector2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vector2, b: Vector2): number => a.x * b.y - a.y * b.x;
export const lengthSquared = (v: Vector2): number => dot(v, v);
export const length = (v: Vector2): number => Math.hypot(v.x, v.y);
export const distance = (a: Vector2, b: Vector2): number =>
  length(subtract(a, b));
export const normalize = (v: Vector2): Vector2 => {
  const magnitude = length(v);
  return magnitude <= EPSILON ? vector() : scale(v, 1 / magnitude);
};
export const midpoint = (a: Vector2, b: Vector2): Vector2 =>
  scale(add(a, b), 0.5);
export const rotate = (v: Vector2, radians: number): Vector2 => ({
  x: v.x * Math.cos(radians) - v.y * Math.sin(radians),
  y: v.x * Math.sin(radians) + v.y * Math.cos(radians),
});
export const fromAngle = (radians: number, magnitude = 1): Vector2 => ({
  x: Math.cos(radians) * magnitude,
  y: Math.sin(radians) * magnitude,
});
export const angle = (v: Vector2): number => Math.atan2(v.y, v.x);
export const equals = (a: Vector2, b: Vector2, epsilon = EPSILON): boolean =>
  distance(a, b) <= epsilon;

export function projectPointToLine(
  point: Vector2,
  start: Vector2,
  end: Vector2,
): Vector2 {
  const direction = subtract(end, start);
  const denominator = lengthSquared(direction);
  if (denominator <= EPSILON) return { ...start };
  return add(
    start,
    scale(direction, dot(subtract(point, start), direction) / denominator),
  );
}

export function projectPointToSegment(
  point: Vector2,
  start: Vector2,
  end: Vector2,
): Vector2 {
  const direction = subtract(end, start);
  const denominator = lengthSquared(direction);
  if (denominator <= EPSILON) return { ...start };
  const t = Math.max(
    0,
    Math.min(1, dot(subtract(point, start), direction) / denominator),
  );
  return add(start, scale(direction, t));
}

export function lineIntersection(
  a1: Vector2,
  a2: Vector2,
  b1: Vector2,
  b2: Vector2,
): Vector2 | null {
  const r = subtract(a2, a1);
  const s = subtract(b2, b1);
  const denominator = cross(r, s);
  if (Math.abs(denominator) <= EPSILON) return null;
  const t = cross(subtract(b1, a1), s) / denominator;
  return add(a1, scale(r, t));
}

export function segmentIntersection(
  a1: Vector2,
  a2: Vector2,
  b1: Vector2,
  b2: Vector2,
): Vector2 | null {
  const point = lineIntersection(a1, a2, b1, b2);
  if (!point) return null;
  // The tolerance grows with the coordinate magnitude: at large coordinates
  // the computed intersection point can deviate by more than the absolute
  // EPSILON (float rounding at that scale), which would discard valid
  // intersections near segment endpoints. Below ~3e5 the absolute EPSILON
  // dominates and behavior is unchanged.
  const within = (p: Vector2, start: Vector2, end: Vector2) => {
    const magnitude = Math.max(
      1,
      Math.abs(start.x),
      Math.abs(start.y),
      Math.abs(end.x),
      Math.abs(end.y),
      Math.abs(p.x),
      Math.abs(p.y),
    );
    const tolerance = Math.max(EPSILON, 16 * Number.EPSILON * magnitude);
    return (
      p.x >= Math.min(start.x, end.x) - tolerance &&
      p.x <= Math.max(start.x, end.x) + tolerance &&
      p.y >= Math.min(start.y, end.y) - tolerance &&
      p.y <= Math.max(start.y, end.y) + tolerance
    );
  };
  return within(point, a1, a2) && within(point, b1, b2) ? point : null;
}

/** True when `p` lies on the finite segment start-end (within EPSILON). */
export function pointOnSegment(
  p: Vector2,
  start: Vector2,
  end: Vector2,
): boolean {
  const magnitude = Math.max(
    1,
    Math.abs(p.x),
    Math.abs(p.y),
    Math.abs(start.x),
    Math.abs(start.y),
    Math.abs(end.x),
    Math.abs(end.y),
  );
  const tolerance = Math.max(EPSILON, 16 * Number.EPSILON * magnitude);
  const direction = subtract(end, start);
  const lengthSq = lengthSquared(direction);
  if (lengthSq <= EPSILON) return distance(p, start) <= tolerance;
  const relative = subtract(p, start);
  // |cross| / |direction| is the perpendicular distance from the line.
  if (Math.abs(cross(direction, relative)) > tolerance * Math.sqrt(lengthSq))
    return false;
  const t = dot(relative, direction) / lengthSq;
  const tTolerance = tolerance / Math.sqrt(lengthSq);
  return t >= -tTolerance && t <= 1 + tTolerance;
}

/**
 * True when the finite segments share at least one point. Unlike
 * segmentIntersection alone this also catches endpoint touch on parallel
 * segments and collinear overlap.
 */
export function segmentsIntersect(
  a1: Vector2,
  a2: Vector2,
  b1: Vector2,
  b2: Vector2,
): boolean {
  if (segmentIntersection(a1, a2, b1, b2)) return true;
  return (
    pointOnSegment(a1, b1, b2) ||
    pointOnSegment(a2, b1, b2) ||
    pointOnSegment(b1, a1, a2) ||
    pointOnSegment(b2, a1, a2)
  );
}

export function circleIntersections(
  c1: Vector2,
  r1: number,
  c2: Vector2,
  r2: number,
): Vector2[] {
  const d = distance(c1, c2);
  if (d <= EPSILON && Math.abs(r1 - r2) <= EPSILON) return [];
  if (d > r1 + r2 + EPSILON || d < Math.abs(r1 - r2) - EPSILON || d <= EPSILON)
    return [];
  const along = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const heightSquared = Math.max(0, r1 * r1 - along * along);
  const direction = scale(subtract(c2, c1), 1 / d);
  const base = add(c1, scale(direction, along));
  const offset = scale(
    { x: -direction.y, y: direction.x },
    Math.sqrt(heightSquared),
  );
  const first = add(base, offset);
  return heightSquared <= EPSILON ? [first] : [first, subtract(base, offset)];
}

export function lineCircleIntersections(
  start: Vector2,
  end: Vector2,
  center: Vector2,
  radius: number,
): Vector2[] {
  const direction = subtract(end, start);
  const a = lengthSquared(direction);
  if (a <= EPSILON)
    return Math.abs(distance(start, center) - radius) <= EPSILON
      ? [{ ...start }]
      : [];
  const relative = subtract(start, center);
  const b = 2 * dot(relative, direction);
  const c = lengthSquared(relative) - radius * radius;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < -EPSILON) return [];
  const root = Math.sqrt(Math.max(0, discriminant));
  const first = add(start, scale(direction, (-b - root) / (2 * a)));
  if (root <= EPSILON) return [first];
  return [first, add(start, scale(direction, (-b + root) / (2 * a)))];
}

export function segmentCircleIntersections(
  start: Vector2,
  end: Vector2,
  center: Vector2,
  radius: number,
): Vector2[] {
  const direction = subtract(end, start);
  const denominator = lengthSquared(direction);
  if (denominator <= EPSILON)
    return Math.abs(distance(start, center) - radius) <= EPSILON
      ? [{ ...start }]
      : [];
  return lineCircleIntersections(start, end, center, radius).filter((point) => {
    const t = dot(subtract(point, start), direction) / denominator;
    return t >= -EPSILON && t <= 1 + EPSILON;
  });
}

export function tangentPoints(
  point: Vector2,
  center: Vector2,
  radius: number,
): Vector2[] {
  const offset = subtract(point, center);
  const d = length(offset);
  if (d < radius - EPSILON || d <= EPSILON) return [];
  if (Math.abs(d - radius) <= EPSILON) return [{ ...point }];
  const baseAngle = angle(offset);
  const tangentAngle = Math.acos(radius / d);
  return [
    add(center, fromAngle(baseAngle + tangentAngle, radius)),
    add(center, fromAngle(baseAngle - tangentAngle, radius)),
  ];
}
