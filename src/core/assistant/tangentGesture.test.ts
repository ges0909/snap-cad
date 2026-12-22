import { describe, expect, it } from 'vitest';
import { tangentGestureConstraint } from './tangentGesture';

// Start on the right quadrant of a circle around the origin: the radius points
// along +x, the tangent along +y.
const start = { point: { x: 10, y: 0 }, center: { x: 0, y: 0 }, entityId: 'c' };
const at = (degrees: number, length = 5) => ({
  x: 10 + length * Math.cos((degrees * Math.PI) / 180),
  y: length * Math.sin((degrees * Math.PI) / 180),
});

describe('tangentGestureConstraint', () => {
  it('locks to the tangent within 22.5 degrees of it, in both directions', () => {
    for (const degrees of [90, 70, -90, 250])
      expect(tangentGestureConstraint(start, at(degrees), 1)).toMatchObject({
        type: 'tangent',
        origin: start.point,
        direction: { x: -0, y: 1 },
        entityId: 'c',
      });
  });

  it('locks to the radius within 22.5 degrees of it', () => {
    for (const degrees of [0, 20, 180])
      expect(tangentGestureConstraint(start, at(degrees), 1)).toMatchObject({
        type: 'perpendicular',
        direction: { x: 1, y: 0 },
      });
  });

  it('stays free between the two and for short drags', () => {
    expect(tangentGestureConstraint(start, at(45), 1)).toBeNull();
    expect(tangentGestureConstraint(start, at(90, 1), 1)).toBeNull();
    expect(
      tangentGestureConstraint({ ...start, point: start.center }, at(90), 1),
    ).toBeNull();
  });
});
