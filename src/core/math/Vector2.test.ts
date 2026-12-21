import { describe, expect, it } from 'vitest';
import {
  circleIntersections,
  lineCircleIntersections,
  lineIntersection,
  projectPointToSegment,
  segmentIntersection,
  tangentPoints,
} from './Vector2';

describe('Vector2 geometry', () => {
  it('projects onto a segment and clamps to its endpoint', () => {
    expect(
      projectPointToSegment({ x: 2, y: 3 }, { x: 0, y: 0 }, { x: 4, y: 0 }),
    ).toEqual({ x: 2, y: 0 });
    expect(
      projectPointToSegment({ x: -2, y: 0 }, { x: 0, y: 0 }, { x: 4, y: 0 }),
    ).toEqual({ x: 0, y: 0 });
  });

  it('finds line intersections and rejects parallel lines', () => {
    expect(
      lineIntersection(
        { x: 0, y: 0 },
        { x: 2, y: 2 },
        { x: 0, y: 2 },
        { x: 2, y: 0 },
      ),
    ).toEqual({ x: 1, y: 1 });
    expect(
      lineIntersection(
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ),
    ).toBeNull();
  });

  it('clips segment intersections to both finite segments', () => {
    expect(
      segmentIntersection(
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: -1 },
        { x: 2, y: 1 },
      ),
    ).toBeNull();
  });

  it('keeps valid intersections near endpoints at large coordinates', () => {
    // Regression: long segments (~5e7) at large coordinates (~1e9) make the
    // computed point deviate by more than the absolute EPSILON through float
    // rounding, which used to discard this valid intersection (verified with
    // exact rational arithmetic: the true crossing lies inside both segments).
    const hit = segmentIntersection(
      { x: 1000000723.7179991, y: 1000000796.0757982 },
      { x: 953116137.0915607, y: 971766349.3506472 },
      { x: 983418462.9790969, y: 990484284.0846871 },
      { x: 953256585.0111593, y: 971850928.7313968 },
    );
    expect(hit).not.toBeNull();
    expect(hit!.x).toBeCloseTo(953256585.0111594, 3);
    expect(hit!.y).toBeCloseTo(971850928.7313969, 3);
  });

  it('still rejects disjoint segments at large coordinates', () => {
    expect(
      segmentIntersection(
        { x: 1e9, y: 1e9 },
        { x: 1e9 + 10, y: 1e9 + 10 },
        { x: 1e9 + 20, y: 1e9 - 5 },
        { x: 1e9 + 20, y: 1e9 + 5 },
      ),
    ).toBeNull();
  });

  it('handles tangent and secant circle intersections', () => {
    expect(
      circleIntersections({ x: 0, y: 0 }, 1, { x: 2, y: 0 }, 1),
    ).toHaveLength(1);
    expect(
      circleIntersections({ x: 0, y: 0 }, 2, { x: 2, y: 0 }, 2),
    ).toHaveLength(2);
    expect(
      lineCircleIntersections(
        { x: -2, y: 1 },
        { x: 2, y: 1 },
        { x: 0, y: 0 },
        1,
      ),
    ).toHaveLength(1);
  });

  it('computes both tangent points from an external point', () => {
    expect(tangentPoints({ x: 2, y: 0 }, { x: 0, y: 0 }, 1)).toHaveLength(2);
    expect(tangentPoints({ x: 0.5, y: 0 }, { x: 0, y: 0 }, 1)).toEqual([]);
  });
});
