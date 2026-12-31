import {
  cross,
  distance,
  EPSILON,
  segmentsIntersect,
  subtract,
  type Vector2,
} from '../math/Vector2';
import type { GeometryEntityData, Point2D } from '../storage/DocumentSchema';
import { SpatialIndex } from '../spatial/SpatialIndex';
import { rectangleCorners } from './geometry';
import { assembleBoundaryLoops } from './hatch';
import { usablePolygon } from './selection';

export interface AreaPerimeter {
  area: number;
  perimeter: number;
}

function measurement(area: number, perimeter: number): AreaPerimeter | null {
  return Number.isFinite(area) &&
    Number.isFinite(perimeter) &&
    area > EPSILON &&
    perimeter > EPSILON
    ? { area, perimeter }
    : null;
}

function edgeBounds(start: Vector2, end: Vector2) {
  return {
    minX: Math.min(start.x, end.x),
    minY: Math.min(start.y, end.y),
    maxX: Math.max(start.x, end.x),
    maxY: Math.max(start.y, end.y),
  };
}

function isSimplePolygon(points: readonly Vector2[]): boolean {
  // Broad-phase through the existing R-Tree avoids comparing every edge pair.
  const index = new SpatialIndex<number>();
  index.load(
    points.map((start, first) => ({
      ...edgeBounds(start, points[(first + 1) % points.length]!),
      value: first,
    })),
  );
  for (let first = 0; first < points.length; first++) {
    const start = points[first]!;
    const end = points[(first + 1) % points.length]!;
    for (const second of index.search(edgeBounds(start, end))) {
      if (second <= first + 1 || (first === 0 && second === points.length - 1))
        continue;
      if (
        segmentsIntersect(
          start,
          end,
          points[second]!,
          points[(second + 1) % points.length]!,
        )
      )
        return false;
    }
  }
  return true;
}

function polygonMeasurement(
  vertices: readonly Point2D[],
): AreaPerimeter | null {
  const points = usablePolygon(vertices);
  if (!points || !isSimplePolygon(points)) return null;
  const origin = points[0]!;
  let twiceArea = 0;
  let perimeter = 0;
  for (let index = 0; index < points.length; index++) {
    const current = points[index]!;
    const next = points[(index + 1) % points.length]!;
    perimeter += distance(current, next);
    if (index > 0 && index < points.length - 1) {
      twiceArea += cross(
        subtract(current, origin),
        subtract(points[index + 1]!, origin),
      );
    }
  }
  return measurement(Math.abs(twiceArea) / 2, perimeter);
}

type Integrand = (value: number) => number;

/** Adaptive Simpson integration for the smooth ellipse circumference integral. */
function integrate(
  integrand: Integrand,
  start: number,
  end: number,
  fa: number,
  fm: number,
  fb: number,
  whole: number,
  tolerance: number,
  depth: number,
): number {
  const middle = (start + end) / 2;
  const leftMiddle = (start + middle) / 2;
  const rightMiddle = (middle + end) / 2;
  const fl = integrand(leftMiddle);
  const fr = integrand(rightMiddle);
  const left = ((middle - start) * (fa + 4 * fl + fm)) / 6;
  const right = ((end - middle) * (fm + 4 * fr + fb)) / 6;
  const delta = left + right - whole;
  if (depth <= 0 || Math.abs(delta) <= 15 * tolerance)
    return left + right + delta / 15;
  return (
    integrate(
      integrand,
      start,
      middle,
      fa,
      fl,
      fm,
      left,
      tolerance / 2,
      depth - 1,
    ) +
    integrate(
      integrand,
      middle,
      end,
      fm,
      fr,
      fb,
      right,
      tolerance / 2,
      depth - 1,
    )
  );
}

function ellipsePerimeter(radiusX: number, radiusY: number): number {
  if (Math.abs(radiusX - radiusY) <= EPSILON) return 2 * Math.PI * radiusX;
  const end = Math.PI / 2;
  const integrand = (angle: number) =>
    Math.hypot(radiusX * Math.sin(angle), radiusY * Math.cos(angle));
  const fa = integrand(0);
  const fm = integrand(end / 2);
  const fb = integrand(end);
  const whole = (end * (fa + 4 * fm + fb)) / 6;
  const tolerance = 1e-10 * Math.max(1, Math.abs(whole));
  return 4 * integrate(integrand, 0, end, fa, fm, fb, whole, tolerance, 20);
}

/**
 * Area and perimeter of one closed, non-degenerate native entity.
 * Open chains, arcs, smart walls and unsupported types return null.
 */
export function closedEntityAreaPerimeter(
  entity: GeometryEntityData,
): AreaPerimeter | null {
  if (entity.type === 'rectangle') {
    if (entity.width <= EPSILON || entity.height <= EPSILON) return null;
    return polygonMeasurement(
      rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      ),
    );
  }
  if (entity.type === 'circle') {
    if (entity.radius <= EPSILON || !Number.isFinite(entity.radius))
      return null;
    return measurement(
      Math.PI * entity.radius * entity.radius,
      2 * Math.PI * entity.radius,
    );
  }
  if (entity.type === 'ellipse') {
    if (
      entity.radiusX <= EPSILON ||
      entity.radiusY <= EPSILON ||
      !Number.isFinite(entity.radiusX) ||
      !Number.isFinite(entity.radiusY)
    )
      return null;
    return measurement(
      Math.PI * entity.radiusX * entity.radiusY,
      ellipsePerimeter(entity.radiusX, entity.radiusY),
    );
  }
  if (
    entity.type === 'polyline' &&
    entity.closed &&
    entity.wallThickness === undefined &&
    entity.wallSources === undefined
  )
    return polygonMeasurement(entity.vertices);
  return null;
}

/**
 * Area and perimeter of the selected geometry. Multiple entities must be
 * straight, open chains that assemble into exactly one closed loop. Curved
 * loops stay excluded because hatch loop assembly samples their curves.
 */
export function selectedAreaPerimeter(
  entities: readonly GeometryEntityData[],
): AreaPerimeter | null {
  if (entities.length === 1) return closedEntityAreaPerimeter(entities[0]!);
  if (
    entities.length < 2 ||
    entities.some(
      (entity) =>
        entity.type !== 'line' &&
        (entity.type !== 'polyline' ||
          entity.closed ||
          entity.wallThickness !== undefined ||
          entity.wallSources !== undefined),
    )
  )
    return null;
  const loops = assembleBoundaryLoops(entities);
  return loops?.length === 1 ? polygonMeasurement(loops[0]!) : null;
}
