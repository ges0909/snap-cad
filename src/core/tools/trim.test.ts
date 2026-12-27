import { describe, expect, it } from 'vitest';
import {
  cornerTrimAtPoint,
  cornerTrimLinePair,
  trimEntityAtPoint,
  trimLineAtPoint,
} from './trim';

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
