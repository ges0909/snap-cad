import { describe, expect, it } from 'vitest';
import type {
  ArcEntityData,
  CircleEntityData,
  LineEntityData,
} from '../storage/DocumentSchema';
import { arcContainsAngle } from '../entities/geometry';
import {
  cornerLinePairAtPoint,
  cornerTrimAtPoint,
  cornerTrimLinePair,
  trimArcAtPoint,
  trimCircleAtPoint,
  trimEntityAtPoint,
  trimLineAtPoint,
} from './trim';

const arc = (
  startAngle: number,
  endAngle: number,
  counterClockwise = true,
): ArcEntityData => ({
  id: 'target',
  layerId: 'layer-0',
  type: 'arc',
  center: { x: 0, y: 0 },
  radius: 10,
  startAngle,
  endAngle,
  counterClockwise,
});

const verticalCutter = (x: number, id: string): LineEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'line',
  start: { x, y: -20 },
  end: { x, y: 20 },
});

const ids = () => {
  let count = 0;
  return () => `fresh-${++count}`;
};

describe('trimLineAtPoint', () => {
  it('removes the segment between two cutting intersections', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    };
    const cutters = [
      {
        id: 'left',
        layerId: 'layer-0',
        type: 'line' as const,
        start: { x: 3, y: -2 },
        end: { x: 3, y: 2 },
      },
      {
        id: 'right',
        layerId: 'layer-0',
        type: 'line' as const,
        start: { x: 7, y: -2 },
        end: { x: 7, y: 2 },
      },
    ];
    expect(
      trimLineAtPoint(
        target,
        [target, ...cutters],
        { x: 5, y: 0 },
        0.1,
        () => 'new',
      ),
    ).toEqual([
      { ...target, start: { x: 0, y: 0 }, end: { x: 3, y: 0 } },
      { ...target, id: 'new', start: { x: 7, y: 0 }, end: { x: 10, y: 0 } },
    ]);
  });

  it('uses arc containment when circle cutters cross the target', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    };
    const arc = {
      id: 'arc',
      layerId: 'layer-0',
      type: 'arc' as const,
      center: { x: 5, y: 0 },
      radius: 2,
      startAngle: 0,
      endAngle: Math.PI,
      counterClockwise: true,
    };
    const result = trimLineAtPoint(
      target,
      [target, arc],
      { x: 5, y: 0 },
      0.1,
      () => 'new',
    );
    expect(result).toHaveLength(2);
    expect(result![0]!.end.x).toBeCloseTo(3);
    expect(result![1]!.start.x).toBeCloseTo(7);

    const partialArc = { ...arc, startAngle: Math.PI / 2 };
    const partial = trimLineAtPoint(
      target,
      [target, partialArc],
      { x: 5, y: 0 },
      0.1,
      () => 'new',
    );
    expect(partial).toHaveLength(1);
    expect(partial![0]!.end.x).toBeCloseTo(3);
  });

  it('does not trim when the target has no cutter intersections', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    };
    expect(
      trimLineAtPoint(target, [target], { x: 5, y: 0 }, 0.1, () => 'new'),
    ).toBeNull();
  });

  it('relimit keeps only the picked interval as a single line', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    };
    const cutters = [
      {
        id: 'left',
        layerId: 'layer-0',
        type: 'line' as const,
        start: { x: 3, y: -2 },
        end: { x: 3, y: 2 },
      },
      {
        id: 'right',
        layerId: 'layer-0',
        type: 'line' as const,
        start: { x: 7, y: -2 },
        end: { x: 7, y: 2 },
      },
    ];
    expect(
      trimLineAtPoint(
        target,
        [target, ...cutters],
        { x: 5, y: 0 },
        0.1,
        () => 'new',
        'relimit',
      ),
    ).toEqual([{ ...target, start: { x: 3, y: 0 }, end: { x: 7, y: 0 } }]);
  });

  it('relimit returns null without cutter intersections', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    };
    expect(
      trimLineAtPoint(
        target,
        [target],
        { x: 5, y: 0 },
        0.1,
        () => 'new',
        'relimit',
      ),
    ).toBeNull();
  });

  it('trim mode is the default and stays unchanged', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'line' as const,
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    };
    const cutters = [
      {
        id: 'left',
        layerId: 'layer-0',
        type: 'line' as const,
        start: { x: 3, y: -2 },
        end: { x: 3, y: 2 },
      },
      {
        id: 'right',
        layerId: 'layer-0',
        type: 'line' as const,
        start: { x: 7, y: -2 },
        end: { x: 7, y: 2 },
      },
    ];
    const entities = [target, ...cutters];
    expect(
      trimLineAtPoint(
        target,
        entities,
        { x: 5, y: 0 },
        0.1,
        () => 'new',
        'trim',
      ),
    ).toEqual(
      trimLineAtPoint(target, entities, { x: 5, y: 0 }, 0.1, () => 'new'),
    );
  });
});

describe('trimEntityAtPoint', () => {
  const cutter = {
    id: 'cutter',
    layerId: 'layer-0',
    type: 'line' as const,
    start: { x: 5, y: -2 },
    end: { x: 5, y: 12 },
  };

  it('splits an open polyline into two chains', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'polyline' as const,
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    };
    const result = trimEntityAtPoint(
      target,
      [target, cutter],
      { x: 7, y: 0 },
      0.1,
      () => 'new',
    );
    expect(result).toEqual([
      {
        id: 'target',
        layerId: 'layer-0',
        groupId: undefined,
        color: undefined,
        lineWidth: undefined,
        lineStyle: undefined,
        type: 'polyline',
        vertices: [
          { x: 0, y: 0 },
          { x: 5, y: 0 },
        ],
        closed: false,
      },
      {
        id: 'new',
        layerId: 'layer-0',
        groupId: undefined,
        color: undefined,
        lineWidth: undefined,
        lineStyle: undefined,
        type: 'polyline',
        vertices: [
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        closed: false,
      },
    ]);
  });

  it('turns a trimmed rectangle into an open polyline chain', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'rectangle' as const,
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    const result = trimEntityAtPoint(
      target,
      [target, cutter],
      { x: 7, y: 0 },
      0.1,
      () => 'new',
    );
    expect(result).toHaveLength(1);
    expect(result![0]).toMatchObject({
      id: 'target',
      type: 'polyline',
      closed: false,
      vertices: [
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
        { x: 0, y: 0 },
        { x: 5, y: 0 },
      ],
    });
  });

  it('returns null without cutter intersections or for circular targets', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'polyline' as const,
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      closed: false,
    };
    expect(
      trimEntityAtPoint(target, [target], { x: 5, y: 0 }, 0.1, () => 'new'),
    ).toBeNull();
    const circle = {
      id: 'circle',
      layerId: 'layer-0',
      type: 'circle' as const,
      center: { x: 0, y: 0 },
      radius: 5,
    };
    expect(
      trimEntityAtPoint(circle, [circle], { x: 5, y: 0 }, 0.1, () => 'new'),
    ).toBeNull();
  });

  it('relimit keeps only the picked interval as one open polyline', () => {
    const target = {
      id: 'target',
      layerId: 'layer-0',
      type: 'polyline' as const,
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    };
    const result = trimEntityAtPoint(
      target,
      [target, cutter],
      { x: 7, y: 0 },
      0.1,
      () => 'new',
      'relimit',
    );
    expect(result).toEqual([
      {
        id: 'target',
        layerId: 'layer-0',
        groupId: undefined,
        color: undefined,
        lineWidth: undefined,
        lineStyle: undefined,
        type: 'polyline',
        vertices: [
          { x: 5, y: 0 },
          { x: 10, y: 0 },
        ],
        closed: false,
      },
    ]);
  });
});

describe('cornerTrimAtPoint', () => {
  const horizontal = {
    id: 'h',
    layerId: 'layer-0',
    type: 'line' as const,
    start: { x: 0, y: 0 },
    end: { x: 9, y: 0 },
  };
  const vertical = {
    id: 'v',
    layerId: 'layer-0',
    type: 'line' as const,
    start: { x: 10, y: 1 },
    end: { x: 10, y: 10 },
  };

  it('extends two perpendicular lines meeting near a corner to their intersection', () => {
    expect(
      cornerTrimAtPoint([horizontal, vertical], { x: 9.4, y: 0.4 }, 1),
    ).toEqual([
      { ...horizontal, end: { x: 10, y: 0 } },
      { ...vertical, start: { x: 10, y: 0 } },
    ]);
  });

  it('shortens or extends picked ends and noTrim only suppresses shortening', () => {
    const longHorizontal = { ...horizontal, end: { x: 100, y: 0 } };
    const firstPick = { x: 100, y: 0 };
    const secondPick = { x: 10, y: 1 };
    expect(
      cornerTrimLinePair(longHorizontal, vertical, firstPick, secondPick),
    ).toEqual([
      { ...longHorizontal, end: { x: 10, y: 0 } },
      { ...vertical, start: { x: 10, y: 0 } },
    ]);
    expect(
      cornerTrimLinePair(longHorizontal, vertical, firstPick, secondPick, true),
    ).toEqual([longHorizontal, { ...vertical, start: { x: 10, y: 0 } }]);
  });

  it('rejects an unclear corner side, identical lines and no-op results', () => {
    expect(
      cornerTrimLinePair(horizontal, vertical, { x: 0, y: 0 }, { x: 10, y: 1 }),
    ).toBeNull();
    expect(
      cornerTrimLinePair(
        horizontal,
        horizontal,
        { x: 9, y: 0 },
        { x: 9, y: 0 },
      ),
    ).toBeNull();
    const meetingHorizontal = { ...horizontal, end: { x: 10, y: 0 } };
    const meetingVertical = { ...vertical, start: { x: 10, y: 0 } };
    expect(
      cornerTrimLinePair(
        meetingHorizontal,
        meetingVertical,
        { x: 10, y: 0 },
        { x: 10, y: 0 },
      ),
    ).toBeNull();
  });

  it('returns the original pair at an existing corner for UI guard handling', () => {
    const meetingHorizontal = { ...horizontal, end: { x: 10, y: 0 } };
    const meetingVertical = { ...vertical, start: { x: 10, y: 0 } };
    const result = cornerTrimAtPoint(
      [meetingHorizontal, meetingVertical],
      { x: 10, y: 0 },
      1,
    );
    expect(result).toHaveLength(2);
    expect(result?.[0]).toBe(meetingHorizontal);
    expect(result?.[1]).toBe(meetingVertical);
  });

  it('passes noTrim through the single-pick corner helper', () => {
    const shortHorizontal = { ...horizontal, end: { x: 1, y: 0 } };
    const crossingVertical = {
      ...vertical,
      start: { x: 0.5, y: 0.5 },
      end: { x: 0.5, y: 10 },
    };
    const result = cornerTrimAtPoint(
      [shortHorizontal, crossingVertical],
      { x: 0.5, y: 0.4 },
      1,
      true,
    );
    expect(result).toHaveLength(2);
    expect(result).toEqual(
      expect.arrayContaining([
        shortHorizontal,
        { ...crossingVertical, start: { x: 0.5, y: 0 } },
      ]),
    );
  });

  it('returns null for parallel lines', () => {
    const parallel = {
      id: 'p',
      layerId: 'layer-0',
      type: 'line' as const,
      start: { x: 0, y: 1 },
      end: { x: 9, y: 1 },
    };
    expect(
      cornerTrimAtPoint([horizontal, parallel], { x: 9.4, y: 0.5 }, 1),
    ).toBeNull();
  });

  it('returns null when the pick is far from any endpoint', () => {
    expect(
      cornerTrimAtPoint([horizontal, vertical], { x: 100, y: 100 }, 1),
    ).toBeNull();
  });
});

describe('trimArcAtPoint', () => {
  // Upper half arc from angle 0 to pi (counterclockwise), radius 10.
  // Vertical cutters at x=-5 and x=5 cross it at 120 deg and 60 deg.
  const cutters = [verticalCutter(-5, 'left'), verticalCutter(5, 'right')];

  it('removes the picked interval between two crossings', () => {
    // Pick near the top (90 deg), between the two crossings.
    const result = trimArcAtPoint(
      arc(0, Math.PI),
      cutters,
      { x: 0, y: 10 },
      0.5,
      ids(),
      'trim',
    );
    expect(result).toHaveLength(2);
    const [first, second] = result!;
    // First fragment: 0 deg to 60 deg (keeps the target id).
    expect(first!.id).toBe('target');
    expect(first!.startAngle).toBeCloseTo(0);
    expect(first!.endAngle).toBeCloseTo(Math.PI / 3);
    // Second fragment: 120 deg to 180 deg (fresh id).
    expect(second!.id).toBe('fresh-1');
    expect(second!.startAngle).toBeCloseTo((2 * Math.PI) / 3);
    expect(second!.endAngle).toBeCloseTo(Math.PI);
  });

  it('keeps only the picked interval in relimit mode', () => {
    const result = trimArcAtPoint(
      arc(0, Math.PI),
      cutters,
      { x: 0, y: 10 },
      0.5,
      ids(),
      'relimit',
    );
    expect(result).toHaveLength(1);
    expect(result![0]!.startAngle).toBeCloseTo(Math.PI / 3);
    expect(result![0]!.endAngle).toBeCloseTo((2 * Math.PI) / 3);
  });

  it('keeps a single side when the pick is at the arc start', () => {
    // Pick near angle 30 deg: the removed interval is [0, 60 deg], so the
    // remaining [60, 180 deg] stays one arc (further crossings on the kept
    // side do not split it, same as trimLineAtPoint).
    const result = trimArcAtPoint(
      arc(0, Math.PI),
      cutters,
      { x: 10 * Math.cos(Math.PI / 6), y: 10 * Math.sin(Math.PI / 6) },
      0.5,
      ids(),
      'trim',
    );
    expect(result).toHaveLength(1);
    expect(result![0]!.id).toBe('target');
    expect(result![0]!.startAngle).toBeCloseTo(Math.PI / 3);
    expect(result![0]!.endAngle).toBeCloseTo(Math.PI);
  });

  it('handles clockwise arcs', () => {
    // Same upper half but clockwise: start pi, end 0.
    const result = trimArcAtPoint(
      arc(Math.PI, 0, false),
      cutters,
      { x: 0, y: 10 },
      0.5,
      ids(),
      'trim',
    );
    expect(result).toHaveLength(2);
    for (const fragment of result!) {
      expect(fragment.counterClockwise).toBe(false);
      // Every fragment angle still lies on the original upper half.
      expect(
        arcContainsAngle(0, Math.PI, fragment.startAngle, true) ||
          Math.abs(fragment.startAngle) < 1e-9 ||
          Math.abs(fragment.startAngle - Math.PI) < 1e-9,
      ).toBe(true);
    }
    const sweeps = result!.map((fragment) =>
      Math.abs(fragment.endAngle - fragment.startAngle),
    );
    expect(sweeps[0]!).toBeCloseTo(Math.PI / 3);
    expect(sweeps[1]!).toBeCloseTo(Math.PI / 3);
  });

  it('returns null without crossings or for off-arc picks', () => {
    expect(
      trimArcAtPoint(arc(0, Math.PI), [], { x: 0, y: 10 }, 0.5, ids(), 'trim'),
    ).toBeNull();
    // Pick on the lower half, outside the arc sweep.
    expect(
      trimArcAtPoint(
        arc(0, Math.PI),
        cutters,
        { x: 0, y: -10 },
        0.5,
        ids(),
        'trim',
      ),
    ).toBeNull();
    // Pick far from the arc radius.
    expect(
      trimArcAtPoint(
        arc(0, Math.PI),
        cutters,
        { x: 0, y: 5 },
        0.5,
        ids(),
        'trim',
      ),
    ).toBeNull();
  });

  it('is wired into trimEntityAtPoint', () => {
    const result = trimEntityAtPoint(
      arc(0, Math.PI),
      cutters,
      { x: 0, y: 10 },
      0.5,
      ids(),
      'trim',
    );
    expect(result).toHaveLength(2);
  });
});

describe('trimCircleAtPoint', () => {
  const circle = (
    overrides: Partial<CircleEntityData> = {},
  ): CircleEntityData => ({
    id: 'target',
    layerId: 'layer-0',
    type: 'circle',
    center: { x: 0, y: 0 },
    radius: 10,
    ...overrides,
  });
  // Vertical cutters at x=-5 and x=5 cross the circle at 120 deg and 60 deg.
  const cutters = [verticalCutter(-5, 'left'), verticalCutter(5, 'right')];

  it('removes the picked interval and keeps one complementary arc', () => {
    // Pick at the top (90 deg), between the crossings at 60 and 120 deg.
    const result = trimCircleAtPoint(circle(), cutters, { x: 0, y: 10 }, 0.5);
    expect(result).toHaveLength(1);
    const fragment = result![0]!;
    expect(fragment.type).toBe('arc');
    expect(fragment.id).toBe('target');
    expect(fragment.radius).toBe(10);
    expect(fragment.center).toEqual({ x: 0, y: 0 });
    expect(fragment.counterClockwise).toBe(true);
    // The ring minus [60, 120 deg] runs from 120 deg around to 60 deg.
    expect(fragment.startAngle).toBeCloseTo((2 * Math.PI) / 3);
    expect(fragment.endAngle).toBeCloseTo(Math.PI / 3);
    // The removed pick angle is gone, the opposite side remains.
    expect(
      arcContainsAngle(
        fragment.startAngle,
        fragment.endAngle,
        Math.PI / 2,
        true,
      ),
    ).toBe(false);
    expect(
      arcContainsAngle(fragment.startAngle, fragment.endAngle, Math.PI, true),
    ).toBe(true);
  });

  it('keeps only the picked interval in relimit mode', () => {
    const result = trimCircleAtPoint(
      circle(),
      cutters,
      { x: 0, y: 10 },
      0.5,
      'relimit',
    );
    expect(result).toHaveLength(1);
    expect(result![0]!.startAngle).toBeCloseTo(Math.PI / 3);
    expect(result![0]!.endAngle).toBeCloseTo((2 * Math.PI) / 3);
  });

  it('wraps around angle 0 when the first interval is picked', () => {
    // Pick at 30 deg: the interval [0, 60 deg] is removed.
    const pick = {
      x: 10 * Math.cos(Math.PI / 6),
      y: 10 * Math.sin(Math.PI / 6),
    };
    const result = trimCircleAtPoint(circle(), cutters, pick, 0.5);
    expect(result).toHaveLength(1);
    expect(result![0]!.startAngle).toBeCloseTo(Math.PI / 3);
    expect(result![0]!.endAngle).toBeCloseTo(0);
  });

  it('carries style overrides onto the arc fragment', () => {
    const result = trimCircleAtPoint(
      circle({ color: '#ff0000', lineWidth: 0.5 }),
      cutters,
      { x: 0, y: 10 },
      0.5,
    );
    expect(result![0]!.color).toBe('#ff0000');
    expect(result![0]!.lineWidth).toBe(0.5);
    expect(result![0]!.layerId).toBe('layer-0');
  });

  it('returns null without crossings or with a pick off the circle', () => {
    expect(trimCircleAtPoint(circle(), [], { x: 0, y: 10 }, 0.5)).toBeNull();
    expect(
      trimCircleAtPoint(circle(), cutters, { x: 0, y: 5 }, 0.5),
    ).toBeNull();
  });

  it('is wired into trimEntityAtPoint', () => {
    const result = trimEntityAtPoint(
      circle(),
      cutters,
      { x: 0, y: 10 },
      0.5,
      ids(),
      'trim',
    );
    expect(result).toHaveLength(1);
    expect(result![0]!.type).toBe('arc');
  });
});

describe('cornerLinePairAtPoint', () => {
  const horizontal = {
    id: 'h',
    layerId: 'layer-0',
    type: 'line' as const,
    start: { x: 0, y: 0 },
    end: { x: 10, y: 0 },
  };
  const vertical = {
    id: 'v',
    layerId: 'layer-0',
    type: 'line' as const,
    start: { x: 10, y: 0 },
    end: { x: 10, y: 10 },
  };

  it('finds the two lines meeting at the picked corner with endpoint picks', () => {
    const pair = cornerLinePairAtPoint(
      [horizontal, vertical],
      { x: 10, y: 0 },
      2,
    );
    expect(pair).not.toBeNull();
    expect(pair!.first.id).toBe('h');
    expect(pair!.second.id).toBe('v');
    expect(pair!.firstPick).toEqual({ x: 10, y: 0 });
    expect(pair!.secondPick).toEqual({ x: 10, y: 0 });
    expect(pair!.intersection).toEqual({ x: 10, y: 0 });
  });

  it('returns null without two candidates, with parallel lines or a distant intersection', () => {
    expect(cornerLinePairAtPoint([horizontal], { x: 10, y: 0 }, 2)).toBeNull();
    const collinear = {
      ...vertical,
      start: { x: 10, y: 0 },
      end: { x: 20, y: 0 },
    };
    expect(
      cornerLinePairAtPoint([horizontal, collinear], { x: 10, y: 0 }, 2),
    ).toBeNull();
    const far = { ...vertical, start: { x: 50, y: 0 }, end: { x: 50, y: 10 } };
    expect(
      cornerLinePairAtPoint([horizontal, far], { x: 10, y: 0 }, 2),
    ).toBeNull();
  });
});
