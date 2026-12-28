import { describe, expect, it } from 'vitest';
import { distance, rotate } from '../math/Vector2';
import { tangentArcFromSegment } from './tangentArc';

const arcPoint = (
  arc: NonNullable<ReturnType<typeof tangentArcFromSegment>>,
  angle: number,
) => ({
  x: arc.center.x + arc.radius * Math.cos(angle),
  y: arc.center.y + arc.radius * Math.sin(angle),
});

describe('tangentArcFromSegment', () => {
  it('starts tangent to the segment and passes through the target (left side)', () => {
    // Segment along +x ending at (10, 0); target above the line.
    const arc = tangentArcFromSegment(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      'layer-0',
      'arc',
    );
    expect(arc).not.toBeNull();
    if (!arc) return;
    // Center on the normal at the chain end: (10, 5), radius 5.
    expect(arc.center.x).toBeCloseTo(10);
    expect(arc.center.y).toBeCloseTo(5);
    expect(arc.radius).toBeCloseTo(5);
    expect(arc.counterClockwise).toBe(true);
    // Start point is the chain end, end point is the target.
    const start = arcPoint(arc, arc.startAngle);
    const end = arcPoint(arc, arc.endAngle);
    expect(distance(start, { x: 10, y: 0 })).toBeCloseTo(0);
    expect(distance(end, { x: 10, y: 10 })).toBeCloseTo(0);
    // Tangent at the start equals the segment direction (+x): the start
    // radius points along -y, so counterclockwise motion heads along +x.
    // The target straight above the chain end yields a forward-bulging
    // half circle (sweep pi).
    expect(arc.startAngle).toBeCloseTo(-Math.PI / 2);
    expect(arc.endAngle).toBeCloseTo(Math.PI / 2);
  });

  it('mirrors to the right side for a target below the segment', () => {
    const arc = tangentArcFromSegment(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: -10 },
      'layer-0',
      'arc',
    );
    expect(arc).not.toBeNull();
    if (!arc) return;
    expect(arc.center.y).toBeCloseTo(-5);
    expect(arc.counterClockwise).toBe(false);
    const end = arcPoint(arc, arc.endAngle);
    expect(distance(end, { x: 10, y: -10 })).toBeCloseTo(0);
  });

  it('keeps the tangent direction for angled segments', () => {
    // Segment at 45 degrees; target perpendicular-left of the chain end.
    const direction = rotate({ x: 1, y: 0 }, Math.PI / 4);
    const previous = { x: 0, y: 0 };
    const end = { x: direction.x * 10, y: direction.y * 10 };
    const normal = rotate(direction, Math.PI / 2);
    const target = { x: end.x + normal.x * 6, y: end.y + normal.y * 6 };
    const arc = tangentArcFromSegment(previous, end, target, 'layer-0', 'arc');
    expect(arc).not.toBeNull();
    if (!arc) return;
    // Tangent continuity: the arc tangent at the start (perpendicular to
    // the start radius, in travel direction) equals the segment direction.
    const startRadius = {
      x: Math.cos(arc.startAngle),
      y: Math.sin(arc.startAngle),
    };
    const travel = arc.counterClockwise
      ? rotate(startRadius, Math.PI / 2)
      : rotate(startRadius, -Math.PI / 2);
    expect(travel.x).toBeCloseTo(direction.x);
    expect(travel.y).toBeCloseTo(direction.y);
    const arcEnd = arcPoint(arc, arc.endAngle);
    expect(distance(arcEnd, target)).toBeCloseTo(0);
  });

  it('rejects degenerate picks', () => {
    // Coincident target.
    expect(
      tangentArcFromSegment(
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 0 },
        'layer-0',
        'arc',
      ),
    ).toBeNull();
    // Target on the tangent line (infinite radius).
    expect(
      tangentArcFromSegment(
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
        'layer-0',
        'arc',
      ),
    ).toBeNull();
    // Zero-length segment.
    expect(
      tangentArcFromSegment(
        { x: 5, y: 5 },
        { x: 5, y: 5 },
        { x: 10, y: 10 },
        'layer-0',
        'arc',
      ),
    ).toBeNull();
  });
});
