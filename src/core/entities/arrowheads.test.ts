import { describe, expect, it } from 'vitest';
import {
  arrowheadTriangles,
  DEFAULT_ARROWHEAD_WIDTH,
  type ArrowheadTriangle,
} from './arrowheads';
import type {
  ArcEntityData,
  LineEntityData,
  Point2D,
} from '../storage/DocumentSchema';

const line = (extra: Partial<LineEntityData> = {}): LineEntityData => ({
  id: 'line',
  type: 'line',
  layerId: 'layer',
  start: { x: 0, y: 0 },
  end: { x: 10, y: 0 },
  ...extra,
});

const arc = (extra: Partial<ArcEntityData> = {}): ArcEntityData => ({
  id: 'arc',
  type: 'arc',
  layerId: 'layer',
  center: { x: 0, y: 0 },
  radius: 10,
  startAngle: 0,
  endAngle: Math.PI / 2,
  ...extra,
});

function expectPoint(actual: Point2D, expected: Point2D): void {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
}

function expectTriangle(
  actual: ArrowheadTriangle | undefined,
  tip: Point2D,
  baseLeft: Point2D,
  baseRight: Point2D,
): void {
  expect(actual).toBeDefined();
  expectPoint(actual!.tip, tip);
  expectPoint(actual!.baseLeft, baseLeft);
  expectPoint(actual!.baseRight, baseRight);
}

describe('arrowhead triangles', () => {
  it('returns no triangles without arrowheads', () => {
    expect(arrowheadTriangles(line())).toEqual({});
    expect(arrowheadTriangles(arc())).toEqual({});
  });

  it('points line heads outward with length twice the width', () => {
    const heads = arrowheadTriangles(
      line({ arrowStart: true, arrowEnd: true, arrowWidth: 2 }),
    );
    // Width 2 -> length 4; the base lies inside the line body.
    expectTriangle(
      heads.start,
      { x: 0, y: 0 },
      { x: 4, y: -1 },
      { x: 4, y: 1 },
    );
    expectTriangle(heads.end, { x: 10, y: 0 }, { x: 6, y: 1 }, { x: 6, y: -1 });
  });

  it('supports a single head at either end', () => {
    expect(
      arrowheadTriangles(line({ arrowStart: true, arrowWidth: 2 })).end,
    ).toBeUndefined();
    expect(
      arrowheadTriangles(line({ arrowEnd: true, arrowWidth: 2 })).start,
    ).toBeUndefined();
  });

  it('falls back to the default width when none is stored', () => {
    const heads = arrowheadTriangles(line({ arrowEnd: true }));
    const length = DEFAULT_ARROWHEAD_WIDTH * 2;
    expectTriangle(
      heads.end,
      { x: 10, y: 0 },
      { x: 10 - length, y: DEFAULT_ARROWHEAD_WIDTH / 2 },
      { x: 10 - length, y: -DEFAULT_ARROWHEAD_WIDTH / 2 },
    );
  });

  it('returns no triangles for a degenerate zero-length line', () => {
    expect(
      arrowheadTriangles(
        line({
          start: { x: 5, y: 5 },
          end: { x: 5, y: 5 },
          arrowStart: true,
          arrowEnd: true,
        }),
      ),
    ).toEqual({});
  });

  it('follows the tangent of a counterclockwise arc', () => {
    // Quarter arc from (10,0) up to (0,10), traveled counterclockwise.
    const heads = arrowheadTriangles(
      arc({ arrowStart: true, arrowEnd: true, arrowWidth: 2 }),
    );
    // Start (10,0): travel is +y, so the head points -y with its base at (10,4).
    expectTriangle(
      heads.start,
      { x: 10, y: 0 },
      { x: 11, y: 4 },
      { x: 9, y: 4 },
    );
    // End (0,10): travel is -x, so the head points -x with its base at (4,10).
    expectTriangle(heads.end, { x: 0, y: 10 }, { x: 4, y: 9 }, { x: 4, y: 11 });
  });

  it('follows the tangent of a clockwise arc', () => {
    // Same quarter arc geometrically, but traveled clockwise from (0,10) to (10,0).
    const heads = arrowheadTriangles(
      arc({
        startAngle: Math.PI / 2,
        endAngle: 0,
        counterClockwise: false,
        arrowStart: true,
        arrowEnd: true,
        arrowWidth: 2,
      }),
    );
    // Start (0,10): clockwise travel is +x, so the head points -x, base (4,10).
    expectTriangle(
      heads.start,
      { x: 0, y: 10 },
      { x: 4, y: 9 },
      { x: 4, y: 11 },
    );
    // End (10,0): clockwise travel is -y, so the head points -y, base (10,4).
    expectTriangle(heads.end, { x: 10, y: 0 }, { x: 11, y: 4 }, { x: 9, y: 4 });
  });
});
