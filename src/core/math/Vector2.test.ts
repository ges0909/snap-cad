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
