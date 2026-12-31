import { describe, expect, it } from 'vitest';
import type {
  DimensionEntityData,
  PolylineEntityData,
  RectangleEntityData,
} from '../storage/DocumentSchema';
import { expectPoint, makeIdFactory, makeLineFactory } from '../testHelpers';
import { arcContainsAngle } from '../entities/geometry';
import { resolveAnchor } from '../entities/dimensions';
import { remapDimensionsForSplit } from '../entities/integrity';
import { distance, projectPointToLine } from '../math/Vector2';
import { defaultFilletRadius, filletLinePair, planFillet } from './fillet';

const ids = () => makeIdFactory('fillet');
const line = makeLineFactory('layer-0');

describe('defaultFilletRadius', () => {
  it('converts the Graphite default of 0.25 inch into document units', () => {
    expect(defaultFilletRadius('inch')).toBeCloseTo(0.25);
    expect(defaultFilletRadius('mm')).toBeCloseTo(6.35);
    expect(defaultFilletRadius('cm')).toBeCloseTo(0.635);
    expect(defaultFilletRadius('m')).toBeCloseTo(0.00635);
  });
});

describe('filletLinePair', () => {
  it('rounds a right-angle corner with a tangent quarter arc', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const result = filletLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // d = r / tan(45°) = 2: both lines are trimmed to the tangent points.
    expect(result.first.id).toBe('a');
    expectPoint(result.first.start, 0, 0);
    expectPoint(result.first.end, 8, 0);
    expect(result.second.id).toBe('b');
    expectPoint(result.second.start, 10, 2);
    expectPoint(result.second.end, 10, 10);
    const arc = result.fillet;
    expect(arc.type).toBe('arc');
    expect(arc.id).toBe('fillet-1');
    expect(arc.layerId).toBe('layer-0');
    expect(arc.radius).toBe(2);
    // Tagged as a corner treatment so re-filleting replaces it (F7).
    expect(arc.cornerConnector).toBe(true);
    // Center on the bisector at r / sin(45°) = 2*sqrt(2) from (10,0).
    expect(arc.center.x).toBeCloseTo(8);
    expect(arc.center.y).toBeCloseTo(2);
    // Tangent points lie on the arc; the sweep is pi - theta = 90°.
    expect(distance(arc.center, { x: 8, y: 0 })).toBeCloseTo(2);
    expect(distance(arc.center, { x: 10, y: 2 })).toBeCloseTo(2);
    const sweep = arc.counterClockwise
      ? (((arc.endAngle - arc.startAngle) % (2 * Math.PI)) + 2 * Math.PI) %
        (2 * Math.PI)
      : (((arc.startAngle - arc.endAngle) % (2 * Math.PI)) + 2 * Math.PI) %
        (2 * Math.PI);
    expect(sweep).toBeCloseTo(Math.PI / 2);
  });

  // The first ray points from the corner (10,0) towards (0,0) (180°); the
  // second ray leaves the corner at 60° (theta = 120°, obtuse) or at 120°
  // (theta = 60°, acute).
  it.each([
    { degrees: 120, secondEnd: { x: 15, y: 5 * Math.sqrt(3) } },
    { degrees: 60, secondEnd: { x: 5, y: 5 * Math.sqrt(3) } },
  ])(
    'rounds a $degrees° corner with d = r / tan(theta/2)',
    ({ degrees, secondEnd }) => {
      const corner = { x: 10, y: 0 };
      const first = line('a', { x: 0, y: 0 }, corner);
      const second = line('b', corner, secondEnd);
      const theta = (degrees * Math.PI) / 180;
      const radius = 3;
      const result = filletLinePair(
        first,
        { x: 5, y: 0 },
        second,
        { x: (corner.x + secondEnd.x) / 2, y: secondEnd.y / 2 },
        radius,
        'layer-0',
        ids(),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const d = radius / Math.tan(theta / 2);
      // Both tangent points lie within the segments here: the corner-side
      // endpoints move to them (first.end, second.start).
      const firstTangent = result.first.end;
      const secondTangent = result.second.start;
      expect(distance(corner, firstTangent)).toBeCloseTo(d);
      expect(distance(corner, secondTangent)).toBeCloseTo(d);
      expect(result.first.start).toEqual({ x: 0, y: 0 });
      expect(result.second.end).toEqual(secondEnd);
      // Center on the bisector at r / sin(theta/2), tangent to both lines.
      const arc = result.fillet;
      expect(distance(corner, arc.center)).toBeCloseTo(
        radius / Math.sin(theta / 2),
      );
      expect(
        distance(
          arc.center,
          projectPointToLine(arc.center, first.start, first.end),
        ),
      ).toBeCloseTo(radius);
      expect(
        distance(
          arc.center,
          projectPointToLine(arc.center, second.start, second.end),
        ),
      ).toBeCloseTo(radius);
      // Smallest arc: sweep = pi - theta < pi, tangent points on the arc.
      const tau = Math.PI * 2;
      const norm = (value: number) => ((value % tau) + tau) % tau;
      const sweep = arc.counterClockwise
        ? norm(arc.endAngle - arc.startAngle)
        : norm(arc.startAngle - arc.endAngle);
      expect(sweep).toBeCloseTo(Math.PI - theta);
      expect(sweep).toBeLessThan(Math.PI);
      const firstAngle = Math.atan2(
        firstTangent.y - arc.center.y,
        firstTangent.x - arc.center.x,
      );
      const secondAngle = Math.atan2(
        secondTangent.y - arc.center.y,
        secondTangent.x - arc.center.x,
      );
      expect(
        arcContainsAngle(
          arc.startAngle,
          arc.endAngle,
          firstAngle,
          arc.counterClockwise,
        ),
      ).toBe(true);
      expect(
        arcContainsAngle(
          arc.startAngle,
          arc.endAngle,
          secondAngle,
          arc.counterClockwise,
        ),
      ).toBe(true);
    },
  );

  it('uses the smallest arc of the chosen corner, not the opposite one', () => {
    // Crossing lines: picks choose the corner in the +x/+y quadrant.
    const first = line('a', { x: -10, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 0, y: -10 }, { x: 0, y: 10 });
    const result = filletLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 0, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const arc = result.fillet;
    expect(arc.center.x).toBeCloseTo(2);
    expect(arc.center.y).toBeCloseTo(2);
    // The arc midpoint faces the corner at the origin; the opposite point
    // of the circle (away from the corner) is not part of the arc.
    const midAngle = Math.atan2(-arc.center.y, -arc.center.x);
    expect(
      arcContainsAngle(
        arc.startAngle,
        arc.endAngle,
        midAngle,
        arc.counterClockwise,
      ),
    ).toBe(true);
    const oppositeAngle = Math.atan2(arc.center.y, arc.center.x);
    expect(
      arcContainsAngle(
        arc.startAngle,
        arc.endAngle,
        oppositeAngle,
        arc.counterClockwise,
      ),
    ).toBe(false);
  });

  it('lets the picks choose among the four corners of crossing lines', () => {
    const first = line('a', { x: -10, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 0, y: -10 }, { x: 0, y: 10 });
    const quadrants = [
      {
        firstPick: { x: 5, y: 0 },
        secondPick: { x: 0, y: 5 },
        center: { x: 2, y: 2 },
      },
      {
        firstPick: { x: -5, y: 0 },
        secondPick: { x: 0, y: 5 },
        center: { x: -2, y: 2 },
      },
      {
        firstPick: { x: -5, y: 0 },
        secondPick: { x: 0, y: -5 },
        center: { x: -2, y: -2 },
      },
      {
        firstPick: { x: 5, y: 0 },
        secondPick: { x: 0, y: -5 },
        center: { x: 2, y: -2 },
      },
    ];
    for (const { firstPick, secondPick, center } of quadrants) {
      const result = filletLinePair(
        first,
        firstPick,
        second,
        secondPick,
        2,
        'layer-0',
        ids(),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.fillet.center.x).toBeCloseTo(center.x);
      expect(result.fillet.center.y).toBeCloseTo(center.y);
    }
  });

  it('takes the line body side when a pick lands exactly on the intersection', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    // Both picks snap exactly onto the shared corner (10,0).
    const result = filletLinePair(
      first,
      { x: 10, y: 0 },
      second,
      { x: 10, y: 0 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The line bodies point away from the corner: first towards (0,0),
    // second towards (10,10), so the corner at (10,0) is rounded.
    expectPoint(result.first.start, 0, 0);
    expectPoint(result.first.end, 8, 0);
    expectPoint(result.second.start, 10, 2);
    expectPoint(result.second.end, 10, 10);
    expect(result.fillet.center.x).toBeCloseTo(8);
    expect(result.fillet.center.y).toBeCloseTo(2);
  });

  it('extends lines whose intersection lies outside the segments', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 4, y: 0 });
    const second = line('b', { x: 10, y: 3 }, { x: 10, y: 8 });
    // Supporting lines cross at (10,0), beyond both segments.
    const result = filletLinePair(
      first,
      { x: 2, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // d = 2 at 90°: the first line grows from (4,0) to (8,0), the second
    // grows down from (10,3) to the tangent point (10,2).
    expectPoint(result.first.start, 0, 0);
    expectPoint(result.first.end, 8, 0);
    expectPoint(result.second.start, 10, 2);
    expectPoint(result.second.end, 10, 8);
    expect(result.fillet.center.x).toBeCloseTo(8);
    expect(result.fillet.center.y).toBeCloseTo(2);
  });

  it('preserves ids, layers and styles of the trimmed lines', () => {
    const first = line(
      'a',
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      {
        layerId: 'layer-7',
        color: '#ff0000',
        lineWidth: 3,
        lineStyle: 'dashed',
        groupId: 'group-1',
      },
    );
    const second = line(
      'b',
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      {
        layerId: 'layer-8',
        color: '#00ff00',
      },
    );
    const result = filletLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-active',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Ids stay stable, so dimension anchors on the endpoints stay valid.
    expect(result.first.id).toBe('a');
    expect(result.second.id).toBe('b');
    expect(result.first).toMatchObject({
      layerId: 'layer-7',
      color: '#ff0000',
      lineWidth: 3,
      lineStyle: 'dashed',
      groupId: 'group-1',
    });
    expect(result.second).toMatchObject({
      layerId: 'layer-8',
      color: '#00ff00',
    });
    // The arc is created on the active layer with a fresh id.
    expect(result.fillet.layerId).toBe('layer-active');
    expect(result.fillet.id).not.toBe('a');
    expect(result.fillet.id).not.toBe('b');
  });

  it('does not modify the input lines', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const snapshot = JSON.stringify([first, second]);
    filletLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(JSON.stringify([first, second])).toBe(snapshot);
  });

  it('rejects parallel and coincident lines', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const parallel = line('b', { x: 0, y: 5 }, { x: 10, y: 5 });
    const coincident = line('c', { x: 2, y: 0 }, { x: 8, y: 0 });
    expect(
      filletLinePair(
        first,
        { x: 5, y: 0 },
        parallel,
        { x: 5, y: 5 },
        2,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'parallel' });
    expect(
      filletLinePair(
        first,
        { x: 5, y: 0 },
        coincident,
        { x: 5, y: 0 },
        2,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'parallel' });
  });

  it('rejects degenerate lines and collinear picks', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const zeroLength = line('b', { x: 5, y: 5 }, { x: 5, y: 5 });
    expect(
      filletLinePair(
        first,
        { x: 5, y: 0 },
        zeroLength,
        { x: 5, y: 5 },
        2,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'degenerate' });
    // Two collinear lines end to end have no single intersection point.
    const second = line('c', { x: 10, y: 0 }, { x: 20, y: 0 });
    expect(
      filletLinePair(
        first,
        { x: 5, y: 0 },
        second,
        { x: 15, y: 0 },
        2,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'parallel' });
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid radius %s',
    (radius) => {
      const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
      const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
      expect(
        filletLinePair(
          first,
          { x: 5, y: 0 },
          second,
          { x: 10, y: 5 },
          radius,
          'layer-0',
          ids(),
        ),
      ).toEqual({ ok: false, reason: 'invalidRadius' });
    },
  );

  it('reports the previous corner-side endpoints in cornerEnds', () => {
    // Post-chamfer state: both lines end at the chamfer points (-6,0), (0,6).
    const first = line('a', { x: -100, y: 0 }, { x: -6, y: 0 });
    const second = line('b', { x: 0, y: 6 }, { x: 0, y: 100 });
    const result = filletLinePair(
      first,
      { x: -50, y: 0 },
      second,
      { x: 0, y: 50 },
      6,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expectPoint(result.cornerEnds[0], -6, 0);
    expectPoint(result.cornerEnds[1], 0, 6);
  });

  it('rejects radii whose tangent points reach past the far endpoint', () => {
    // Audit repro: with radius 25 the tangent point (-5,0) lies beyond A's
    // far endpoint (0,0), which used to flip A to (0,0)-(-5,0).
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 20, y: -10 }, { x: 20, y: 10 });
    expect(
      filletLinePair(
        first,
        { x: 5, y: 0 },
        second,
        { x: 20, y: 5 },
        25,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'tooLarge' });
    // 90° corner: tangent distance = radius; exactly reaching the far
    // endpoint would leave a zero-length line.
    expect(
      filletLinePair(
        first,
        { x: 5, y: 0 },
        second,
        { x: 20, y: 5 },
        20,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'tooLarge' });
  });

  it('accepts a large radius whose tangent points stay before the far endpoints', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 20, y: -100 }, { x: 20, y: 100 });
    const result = filletLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 20, y: 5 },
      15,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Corner (20,0), 90°: tangent distance = radius = 15 on both rays.
    expectPoint(result.first.start, 0, 0);
    expectPoint(result.first.end, 5, 0);
    expectPoint(result.second.start, 20, 15);
    expectPoint(result.second.end, 20, 100);
    expect(result.fillet.radius).toBe(15);
  });
});

describe('planFillet', () => {
  const polyline = (
    id: string,
    vertices: { x: number; y: number }[],
    closed = false,
  ): PolylineEntityData => ({
    id,
    layerId: 'layer-0',
    type: 'polyline',
    vertices,
    closed,
  });

  it('rounds a polyline corner inside an open chain', () => {
    const chain = polyline('p', [
      { x: -100, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 100 },
    ]);
    const result = planFillet(
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 0 },
      { x: -50, y: 0 },
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 1 },
      { x: 0, y: 50 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'polyline') return;
    // The shared vertex (0,0) is replaced by the tangent points (-2,0), (0,2)
    // and the chain splits there: no chord may remain across the arc.
    expect(result.fragments).toHaveLength(2);
    const [left, right] = result.fragments;
    // The first chain keeps the original id (trim convention).
    expect(left!.id).toBe('p');
    expect(left!.closed).toBe(false);
    expect(left!.vertices).toHaveLength(2);
    expectPoint(left!.vertices[0]!, -100, 0);
    expectPoint(left!.vertices[1]!, -2, 0);
    expect(right!.id).not.toBe('p');
    expect(right!.closed).toBe(false);
    expect(right!.vertices).toHaveLength(2);
    expectPoint(right!.vertices[0]!, 0, 2);
    expectPoint(right!.vertices[1]!, 0, 100);
    // The arc bridges the gap as a separate entity on the active layer.
    expect(result.fillet.type).toBe('arc');
    expect(result.fillet.layerId).toBe('layer-0');
    expect(result.fillet.radius).toBe(2);
    expect(result.fillet.center.x).toBeCloseTo(-2);
    expect(result.fillet.center.y).toBeCloseTo(2);
    // The input chain is not modified.
    expect(chain.vertices).toHaveLength(3);
  });

  it('rounds the wrap corner of a closed chain', () => {
    const chain = polyline(
      'p',
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      true,
    );
    // Segments 3 (last) and 0 share vertex 0 at the origin.
    const result = planFillet(
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 3 },
      { x: 0, y: 5 },
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 0 },
      { x: 5, y: 0 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'polyline') return;
    // The ring opens at the corner: one open chain from the second tangent
    // point (2,0) around to the first tangent point (0,2).
    expect(result.fragments).toHaveLength(1);
    const [fragment] = result.fragments;
    expect(fragment!.id).toBe('p');
    expect(fragment!.closed).toBe(false);
    expect(fragment!.vertices).toHaveLength(5);
    expectPoint(fragment!.vertices[0]!, 2, 0);
    expectPoint(fragment!.vertices[1]!, 10, 0);
    expectPoint(fragment!.vertices[2]!, 10, 10);
    expectPoint(fragment!.vertices[3]!, 0, 10);
    expectPoint(fragment!.vertices[4]!, 0, 2);
    expect(result.fillet.center.x).toBeCloseTo(2);
    expect(result.fillet.center.y).toBeCloseTo(2);
  });

  it('rounds a non-wrap corner of a closed chain into one open chain', () => {
    const chain = polyline(
      'p',
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      true,
    );
    // Segments 0 and 1 share vertex 1 at (10,0).
    const result = planFillet(
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 0 },
      { x: 5, y: 0 },
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 1 },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'polyline') return;
    // One open chain from the second tangent point (10,2) around the ring
    // to the first tangent point (8,0); the corner (10,0) is gone.
    expect(result.fragments).toHaveLength(1);
    const [fragment] = result.fragments;
    expect(fragment!.id).toBe('p');
    expect(fragment!.closed).toBe(false);
    expect(fragment!.vertices).toHaveLength(5);
    expectPoint(fragment!.vertices[0]!, 10, 2);
    expectPoint(fragment!.vertices[1]!, 10, 10);
    expectPoint(fragment!.vertices[2]!, 0, 10);
    expectPoint(fragment!.vertices[3]!, 0, 0);
    expectPoint(fragment!.vertices[4]!, 8, 0);
    expect(result.fillet.center.x).toBeCloseTo(8);
    expect(result.fillet.center.y).toBeCloseTo(2);
  });

  it('keeps endpoint-anchored dimensions associative when a closed chain opens', () => {
    const chain = polyline(
      'p',
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      true,
    );
    const result = planFillet(
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 0 },
      { x: 5, y: 0 },
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 1 },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'polyline') return;
    // The chain's first/last vertices survive inside the opened chain (at
    // indices 3 and 2), so endpoint anchors must follow them instead of
    // freezing at their fallback points.
    const dimension: DimensionEntityData = {
      id: 'd1',
      type: 'dimension_aligned',
      layerId: 'layer-0',
      anchor1: {
        entityId: 'p',
        anchorType: 'endpoint_start',
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'p',
        anchorType: 'endpoint_end',
        fallbackPoint: { x: 0, y: 10 },
      },
      offsetDistance: 5,
    };
    const remapped = remapDimensionsForSplit(
      [dimension],
      chain,
      result.fragments,
    )[0]!;
    if (remapped.type !== 'dimension_aligned')
      throw new Error('unexpected dimension type');
    expect(remapped.anchor1.entityId).toBe(result.fragments[0]!.id);
    expect(remapped.anchor2.entityId).toBe(result.fragments[0]!.id);
    expectPoint(resolveAnchor(remapped.anchor1, result.fragments), 0, 0);
    expectPoint(resolveAnchor(remapped.anchor2, result.fragments), 0, 10);
  });

  it('rejects smart-wall polylines at the core level', () => {
    const wall = {
      ...polyline(
        'w',
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
          { x: 0, y: 10 },
        ],
        true,
      ),
      wallThickness: 2,
    };
    const result = planFillet(
      { kind: 'polylineSegment', polyline: wall, segmentIndex: 0 },
      { x: 5, y: 0 },
      { kind: 'polylineSegment', polyline: wall, segmentIndex: 1 },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result).toEqual({ ok: false, reason: 'smartWall' });
  });

  it('rejects radii reaching past a neighbouring vertex', () => {
    const chain = polyline('p', [
      { x: -100, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 5 },
    ]);
    const result = planFillet(
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 0 },
      { x: -50, y: 0 },
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 1 },
      { x: 0, y: 2 },
      6,
      'layer-0',
      ids(),
    );
    expect(result).toEqual({ ok: false, reason: 'tooLarge' });
  });

  it('rejects non-adjacent segments, different polylines and mixed picks', () => {
    const chain = polyline('p', [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ]);
    const other = polyline('q', [
      { x: 0, y: 0 },
      { x: 0, y: 10 },
    ]);
    const segment = (poly: PolylineEntityData, segmentIndex: number) =>
      ({ kind: 'polylineSegment', polyline: poly, segmentIndex }) as const;
    // Non-adjacent segments of the same chain.
    expect(
      planFillet(
        segment(chain, 0),
        { x: 5, y: 0 },
        segment(chain, 2),
        { x: 10, y: 5 },
        2,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'unsupported' });
    // Segments of two different polylines.
    expect(
      planFillet(
        segment(chain, 0),
        { x: 5, y: 0 },
        segment(other, 0),
        { x: 0, y: 5 },
        2,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'unsupported' });
    // Mixed polyline + line.
    const single = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(
      planFillet(
        segment(chain, 0),
        { x: 5, y: 0 },
        { kind: 'line', line: single },
        { x: 5, y: 0 },
        2,
        'layer-0',
        ids(),
      ),
    ).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('rejects collinear segments', () => {
    const chain = polyline('p', [
      { x: -10, y: 0 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    const result = planFillet(
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 0 },
      { x: -5, y: 0 },
      { kind: 'polylineSegment', polyline: chain, segmentIndex: 1 },
      { x: 5, y: 0 },
      2,
      'layer-0',
      ids(),
    );
    expect(result).toEqual({ ok: false, reason: 'degenerate' });
  });

  it('keeps the lines path for two independent lines', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const result = planFillet(
      { kind: 'line', line: first },
      { x: 5, y: 0 },
      { kind: 'line', line: second },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'lines') return;
    expectPoint(result.cornerEnds[0], 10, 0);
    expectPoint(result.cornerEnds[1], 10, 0);
    expect(result.fillet.radius).toBe(2);
  });
});

describe('planFillet rectangles', () => {
  const rectangle = (
    id: string,
    extra: Partial<RectangleEntityData> = {},
  ): RectangleEntityData => ({
    id,
    layerId: 'layer-0',
    type: 'rectangle',
    origin: { x: -100, y: -50 },
    width: 200,
    height: 100,
    ...extra,
  });

  it('dissolves a rectangle and rounds the picked corner', () => {
    const rect = rectangle('r', { groupId: 'g1', color: '#ff0000' });
    // Bottom edge (index 0) and right edge (index 1) share the corner (100,-50).
    const result = planFillet(
      { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 0 },
      { x: 0, y: -50 },
      { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 1 },
      { x: 100, y: 0 },
      10,
      'layer-active',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'lines') return;
    // The rectangle dissolves into four edge lines with fresh ids.
    expect(result.dissolved).toHaveLength(1);
    const { rectangle: original, edges } = result.dissolved[0]!;
    expect(original.id).toBe('r');
    expect(edges).toHaveLength(4);
    expect(new Set(edges.map((edge) => edge.id)).size).toBe(4);
    expect(edges.every((edge) => edge.groupId === 'g1')).toBe(true);
    expect(edges.every((edge) => edge.color === '#ff0000')).toBe(true);
    // No plain lines were updated; the picked edges carry the fillet geometry.
    expect(result.updated).toHaveLength(0);
    // d = r at 90°: bottom edge ends at (90,-50), right edge starts at (100,-40).
    expectPoint(edges[0]!.end, 90, -50);
    expectPoint(edges[1]!.start, 100, -40);
    // The arc joins on the active layer.
    expect(result.fillet.layerId).toBe('layer-active');
    expect(result.fillet.radius).toBe(10);
    expect(result.fillet.center.x).toBeCloseTo(90);
    expect(result.fillet.center.y).toBeCloseTo(-40);
    // cornerEnds are the previous corner-side endpoints (the rectangle corner).
    expectPoint(result.cornerEnds[0], 100, -50);
    expectPoint(result.cornerEnds[1], 100, -50);
    // The input rectangle is not modified.
    expect(rect.width).toBe(200);
  });

  it('fillets a mixed line + rectangle side pick', () => {
    const rect = rectangle('r');
    const single = line('a', { x: 100, y: -50 }, { x: 200, y: -50 });
    const result = planFillet(
      { kind: 'line', line: single },
      { x: 150, y: -50 },
      { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 1 },
      { x: 100, y: 0 },
      10,
      'layer-0',
      ids(),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'lines') return;
    expect(result.updated).toHaveLength(1);
    expect(result.updated[0]!.id).toBe('a');
    expect(result.dissolved).toHaveLength(1);
  });
});

describe('fillet noTrim (Graphite Ctrl/Option = No trim)', () => {
  it('keeps both lines at full length and only creates the arc', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const result = filletLinePair(
      first,
      { x: 5, y: 0 },
      second,
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.first).toEqual(first);
    expect(result.second).toEqual(second);
    expect(result.fillet.cornerConnector).toBe(true);
    expect(result.fillet.radius).toBe(2);
    // cornerEnds are the tangent points so a previous connector bridging
    // them is still replaced on a re-treatment.
    expectPoint(result.cornerEnds[0], 8, 0);
    expectPoint(result.cornerEnds[1], 10, 2);
  });

  it('passes noTrim through planFillet for two lines', () => {
    const first = line('a', { x: 0, y: 0 }, { x: 10, y: 0 });
    const second = line('b', { x: 10, y: 0 }, { x: 10, y: 10 });
    const result = planFillet(
      { kind: 'line', line: first },
      { x: 5, y: 0 },
      { kind: 'line', line: second },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'lines') return;
    expect(result.updated).toEqual([first, second]);
    expect(result.dissolved).toHaveLength(0);
  });

  it('keeps dissolved rectangle edges at full length', () => {
    const rect: RectangleEntityData = {
      id: 'r',
      layerId: 'layer-0',
      type: 'rectangle',
      origin: { x: -100, y: -50 },
      width: 200,
      height: 100,
    };
    const result = planFillet(
      { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 0 },
      { x: 0, y: -50 },
      { kind: 'rectangleEdge', rectangle: rect, edgeIndex: 1 },
      { x: 100, y: 0 },
      10,
      'layer-0',
      ids(),
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.kind !== 'lines') return;
    expect(result.dissolved).toHaveLength(1);
    const edges = result.dissolved[0]!.edges;
    // Full rectangle edges: bottom edge keeps its corner endpoint.
    expectPoint(edges[0]!.end, 100, -50);
    expectPoint(edges[1]!.start, 100, -50);
    expect(result.fillet.radius).toBe(10);
  });

  it('rejects the polyline vertex workflow as unsupported', () => {
    const polyline: PolylineEntityData = {
      id: 'p',
      layerId: 'layer-0',
      type: 'polyline',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    };
    const result = planFillet(
      { kind: 'polylineSegment', polyline, segmentIndex: 0 },
      { x: 5, y: 0 },
      { kind: 'polylineSegment', polyline, segmentIndex: 1 },
      { x: 10, y: 5 },
      2,
      'layer-0',
      ids(),
      true,
    );
    expect(result).toEqual({ ok: false, reason: 'unsupported' });
  });
});
