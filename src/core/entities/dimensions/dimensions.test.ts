import { describe, expect, it } from 'vitest';
import type { SnapResult } from '../../assistant/SnapTypes';
import type {
  GeometryEntityData,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import {
  alignedOffsetDistance,
  buildActiveDimension,
  dimensionHitAt,
  dimensionTextHitAt,
  dimensionsInArea,
  linearOrientationForPlacement,
  makeDimensionAnchor,
  resolveAnchor,
  resolveDimension,
  selectArcLengthSubArc,
  selectableDimensionIds,
} from '.';

const document: ScattoCadDocument = {
  format: 'scattocad',
  version: 1,
  units: 'mm',
  precision: 2,
  activeLayerId: 'layer-0',
  layers: [
    {
      id: 'layer-0',
      name: 'Layer 0',
      color: '#000000',
      lineWidth: 1,
      lineStyle: 'solid',
      visible: true,
      locked: false,
    },
  ],
  entities: [
    {
      id: 'line-a',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 0, y: 0 },
      end: { x: 3, y: 4 },
    },
    {
      id: 'line-b',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 0, y: 0 },
      end: { x: 4, y: 0 },
    },
    {
      id: 'circle',
      type: 'circle',
      layerId: 'layer-0',
      center: { x: 5, y: 5 },
      radius: 2,
    },
  ],
  dimensions: [],
};

describe('associative dimensions', () => {
  it('resolves anchors from current geometry so measurements update after edits', () => {
    const dimension = {
      id: 'dim',
      layerId: 'layer-0',
      type: 'dimension_linear' as const,
      orientation: 'horizontal' as const,
      offsetDistance: 3,
      anchor1: {
        entityId: 'line-a',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line-a',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 3, y: 4 },
      },
    };
    expect(resolveDimension(dimension, document).text).toBe('3.00');
    const movedEntities: GeometryEntityData[] = document.entities.map(
      (entity) => {
        if (entity.id !== 'line-a' || entity.type !== 'line') return entity;
        return { ...entity, end: { x: 8, y: 4 } };
      },
    );
    const moved = { entities: movedEntities, precision: document.precision };
    expect(resolveDimension(dimension, moved).text).toBe('8.00');
  });

  it('measures aligned geometry and derives radius or diameter labels', () => {
    const aligned = {
      id: 'aligned',
      layerId: 'layer-0',
      type: 'dimension_aligned' as const,
      offsetDistance: 2,
      anchor1: {
        entityId: 'line-a',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line-a',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 3, y: 4 },
      },
    };
    expect(resolveDimension(aligned, document).text).toBe('5.00');
    const radial = {
      id: 'radius',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'diameter' as const,
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 4,
    };
    expect(resolveDimension(radial, document).text).toBe('Ø4.00');
  });

  it('spans the full diameter line instead of a radius half-line', () => {
    const radial = {
      id: 'radial',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'diameter' as const,
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 4,
    };
    const diameterGeometry = resolveDimension(radial, document);
    expect(diameterGeometry.segments).toContainEqual([
      { x: 3, y: 5 },
      { x: 7, y: 5 },
    ]);
    const radiusGeometry = resolveDimension(
      { ...radial, mode: 'radius' },
      document,
    );
    expect(radiusGeometry.segments).toContainEqual([
      { x: 5, y: 5 },
      { x: 7, y: 5 },
    ]);
    expect(radiusGeometry.segments).not.toContainEqual([
      { x: 3, y: 5 },
      { x: 7, y: 5 },
    ]);
  });

  it('keeps leader and text inside the geometry for the arrow-in variants', () => {
    const radial = {
      id: 'radial',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'radius' as const,
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 4,
      arrowInside: true,
    };
    const radiusIn = resolveDimension(radial, document);
    // Radius in: only the center-to-outline leader, text at its midpoint.
    expect(radiusIn.segments).toEqual([
      [
        { x: 5, y: 5 },
        { x: 7, y: 5 },
      ],
    ]);
    expect(radiusIn.textPosition).toEqual({ x: 6, y: 5 });
    expect(radiusIn.terminators).toEqual([
      { point: { x: 7, y: 5 }, direction: { x: 1, y: 0 } },
    ]);
    const diameterIn = resolveDimension(
      { ...radial, mode: 'diameter' },
      document,
    );
    // Diameter in: the full chord through the center, text at the center.
    expect(diameterIn.segments).toEqual([
      [
        { x: 3, y: 5 },
        { x: 7, y: 5 },
      ],
    ]);
    expect(diameterIn.textPosition).toEqual({ x: 5, y: 5 });
    expect(diameterIn.terminators.map((t) => t.point)).toEqual([
      { x: 7, y: 5 },
      { x: 3, y: 5 },
    ]);
    // Without the flag the arrow-out placement is unchanged.
    const out = resolveDimension(
      { ...radial, arrowInside: undefined },
      document,
    );
    expect(out.segments).toHaveLength(2);
    expect(out.textPosition).toEqual({ x: 11, y: 5 });
  });

  it('places end marks on the dimension line ends of every dimension kind', () => {
    const anchor = (
      anchorType: 'endpoint_start' | 'endpoint_end',
      fallbackPoint: { x: number; y: number },
    ) => ({ entityId: 'line-a', anchorType, fallbackPoint });
    const linear = resolveDimension(
      {
        id: 'linear',
        layerId: 'layer-0',
        type: 'dimension_linear',
        orientation: 'horizontal',
        offsetDistance: 3,
        anchor1: anchor('endpoint_start', { x: 0, y: 0 }),
        anchor2: anchor('endpoint_end', { x: 3, y: 4 }),
      },
      document,
    );
    expect(linear.terminators).toEqual([
      { point: { x: 0, y: 3 }, direction: { x: 1, y: 0 } },
      { point: { x: 3, y: 3 }, direction: { x: 1, y: 0 } },
    ]);

    const radial = {
      id: 'radial',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'diameter' as const,
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 4,
    };
    expect(
      resolveDimension(radial, document).terminators.map((t) => t.point),
    ).toEqual([
      { x: 7, y: 5 },
      { x: 3, y: 5 },
    ]);
    expect(
      resolveDimension({ ...radial, mode: 'radius' }, document).terminators,
    ).toEqual([{ point: { x: 7, y: 5 }, direction: { x: 1, y: 0 } }]);

    const angular = resolveDimension(
      {
        id: 'angle',
        layerId: 'layer-0',
        type: 'dimension_angular',
        line1EntityId: 'line-b',
        line2EntityId: 'line-a',
        arcRadius: 2,
      },
      document,
    );
    expect(angular.terminators).toHaveLength(2);
    expect(
      resolveDimension({ ...radial, targetEntityId: 'missing' }, document)
        .terminators,
    ).toEqual([]);
  });

  it('calculates the enclosed angle of two lines', () => {
    const angular = {
      id: 'angle',
      layerId: 'layer-0',
      type: 'dimension_angular' as const,
      line1EntityId: 'line-b',
      line2EntityId: 'line-a',
      arcRadius: 2,
    };
    expect(resolveDimension(angular, document).text).toBe('53.13°');
  });

  it('measures arc length as radius times sweep on an offset dimension arc', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI / 2,
    };
    const geometry = resolveDimension(
      {
        id: 'arc-length',
        layerId: 'layer-0',
        type: 'dimension_arcLength' as const,
        targetEntityId: 'arc',
        arcOffset: 5,
      },
      { ...document, entities: [arc] },
    );
    // 10 * pi/2 = 15.71
    expect(geometry.text).toBe('15.71');
    expect(geometry.segments).toEqual([]);
    expect(geometry.arc).toEqual({
      center: { x: 0, y: 0 },
      radius: 15,
      startAngle: 0,
      endAngle: Math.PI / 2,
    });
    const points = geometry.terminators.map((t) => t.point);
    expect(points).toHaveLength(2);
    expect(points[0]!.x).toBeCloseTo(15);
    expect(points[0]!.y).toBeCloseTo(0);
    expect(points[1]!.x).toBeCloseTo(0);
    expect(points[1]!.y).toBeCloseTo(15);
    expect(geometry.textPosition.x).toBeCloseTo(15 * Math.cos(Math.PI / 4));
    expect(geometry.textPosition.y).toBeCloseTo(15 * Math.sin(Math.PI / 4));
  });

  it('measures clockwise arcs over their actual sweep', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: Math.PI / 2,
      endAngle: 0,
      counterClockwise: false,
    };
    const geometry = resolveDimension(
      {
        id: 'arc-length',
        layerId: 'layer-0',
        type: 'dimension_arcLength' as const,
        targetEntityId: 'arc',
        arcOffset: 5,
      },
      { ...document, entities: [arc] },
    );
    expect(geometry.text).toBe('15.71');
    expect(geometry.segments).toEqual([]);
    // Drawn counterclockwise from the arc end angle to its start angle.
    expect(geometry.arc?.startAngle).toBe(0);
    expect(geometry.arc?.endAngle).toBe(Math.PI / 2);
  });

  it('adds radial witness lines with gap and overshoot at exactly 180 degrees', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 3, y: 4 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI,
    };
    const dimension = {
      id: 'arc-length',
      layerId: 'layer-0',
      type: 'dimension_arcLength' as const,
      targetEntityId: 'arc',
      arcOffset: 5,
    };
    const geometry = resolveDimension(dimension, {
      ...document,
      entities: [arc],
    });
    expect(geometry.segments).toHaveLength(2);
    expect(geometry.segments[0]).toEqual([
      { x: 15, y: 4 },
      { x: 20, y: 4 },
    ]);
    expect(geometry.segments[1]![0]!.x).toBeCloseTo(-9);
    expect(geometry.segments[1]![0]!.y).toBeCloseTo(4);
    expect(geometry.segments[1]![1]!.x).toBeCloseTo(-14);
    expect(geometry.segments[1]![1]!.y).toBeCloseTo(4);

    const coincident = resolveDimension(
      { ...dimension, arcOffset: 0 },
      { ...document, entities: [arc] },
    );
    expect(coincident.segments).toEqual([]);
  });

  it('adds witness lines for clockwise sweeps over 180 degrees', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: false,
    };
    const geometry = resolveDimension(
      {
        id: 'arc-length',
        layerId: 'layer-0',
        type: 'dimension_arcLength',
        targetEntityId: 'arc',
        arcOffset: 5,
      },
      { ...document, entities: [arc] },
    );
    expect(geometry.text).toBe('47.12');
    expect(geometry.segments).toHaveLength(2);
    for (const [start, end] of geometry.segments) {
      expect(Math.hypot(start.x, start.y)).toBeCloseTo(12);
      expect(Math.hypot(end.x, end.y)).toBeCloseTo(17);
    }
  });

  it('resolves arc length dimensions without phantom geometry when the target is missing or not an arc', () => {
    for (const targetEntityId of ['missing', 'circle']) {
      const geometry = resolveDimension(
        {
          id: 'arc-length',
          layerId: 'layer-0',
          type: 'dimension_arcLength' as const,
          targetEntityId,
          arcOffset: 5,
        },
        document,
      );
      expect(geometry.segments).toEqual([]);
      expect(geometry.arc).toBeUndefined();
      expect(geometry.terminators).toEqual([]);
      expect(geometry.text).toBe('');
    }
  });

  const quarterArc: GeometryEntityData = {
    id: 'arc',
    type: 'arc',
    layerId: 'layer-0',
    center: { x: 0, y: 0 },
    radius: 10,
    startAngle: 0,
    endAngle: Math.PI / 2,
  };
  const subArcDimension = (
    startAngle: number,
    midAngle: number,
    endAngle: number,
  ) =>
    resolveDimension(
      {
        id: 'arc-length',
        layerId: 'layer-0',
        type: 'dimension_arcLength' as const,
        targetEntityId: 'arc',
        arcOffset: 5,
        startAngle,
        midAngle,
        endAngle,
      },
      { ...document, entities: [quarterArc] },
    );

  it('measures a three-point sub-arc counterclockwise', () => {
    const geometry = subArcDimension(0.2, 0.7, 1.2);
    // sweep 1 rad -> 10 * 1 = 10.00
    expect(geometry.text).toBe('10.00');
    expect(geometry.segments).toEqual([]);
    expect(geometry.arc?.radius).toBe(15);
    expect(geometry.arc?.startAngle).toBeCloseTo(0.2);
    expect(geometry.arc?.endAngle).toBeCloseTo(1.2);
    const points = geometry.terminators.map((t) => t.point);
    expect(points).toHaveLength(2);
    expect(points[0]!.x).toBeCloseTo(15 * Math.cos(0.2));
    expect(points[0]!.y).toBeCloseTo(15 * Math.sin(0.2));
    expect(points[1]!.x).toBeCloseTo(15 * Math.cos(1.2));
    expect(points[1]!.y).toBeCloseTo(15 * Math.sin(1.2));
    expect(geometry.textPosition.x).toBeCloseTo(15 * Math.cos(0.7));
    expect(geometry.textPosition.y).toBeCloseTo(15 * Math.sin(0.7));
  });

  it('measures a three-point sub-arc clockwise', () => {
    // Same section, picked in reverse order along the arc.
    const geometry = subArcDimension(1.2, 0.7, 0.2);
    expect(geometry.text).toBe('10.00');
    // Drawn counterclockwise over the same point set, from the end angle.
    expect(geometry.arc?.startAngle).toBeCloseTo(0.2);
    expect(geometry.arc?.endAngle).toBeCloseTo(1.2);
    const points = geometry.terminators.map((t) => t.point);
    expect(points[0]!.x).toBeCloseTo(15 * Math.cos(1.2));
    expect(points[0]!.y).toBeCloseTo(15 * Math.sin(1.2));
    expect(points[1]!.x).toBeCloseTo(15 * Math.cos(0.2));
    expect(points[1]!.y).toBeCloseTo(15 * Math.sin(0.2));
    expect(geometry.textPosition.x).toBeCloseTo(15 * Math.cos(0.7));
    expect(geometry.textPosition.y).toBeCloseTo(15 * Math.sin(0.7));
  });

  it('lets the mid angle choose between the two arc directions', () => {
    const counterclockwise = subArcDimension(0.2, 0.7, 1.2);
    expect(counterclockwise.text).toBe('10.00');
    // Mid angle on the other side: the long clockwise way around.
    const clockwise = subArcDimension(0.2, 5.5, 1.2);
    // cw sweep = 2π - 1 -> 10 * 5.2832 = 52.83
    expect(clockwise.text).toBe('52.83');
    expect(clockwise.arc?.startAngle).toBeCloseTo(1.2);
    expect(clockwise.arc?.endAngle).toBeCloseTo(1.2 + (2 * Math.PI - 1));
    expect(clockwise.segments).toHaveLength(2);
    for (const [start, end] of clockwise.segments) {
      expect(Math.hypot(start.x, start.y)).toBeCloseTo(12);
      expect(Math.hypot(end.x, end.y)).toBeCloseTo(17);
    }
  });

  it('rejects degenerate three-point picks', () => {
    expect(selectArcLengthSubArc(0.2, 0.2, 1.2)).toBeNull();
    expect(selectArcLengthSubArc(0.2, 1.2, 1.2)).toBeNull();
    expect(selectArcLengthSubArc(0.2, 0.7, 0.2)).toBeNull();
    expect(selectArcLengthSubArc(0.2, 0.7, 1.2)?.sweep).toBeCloseTo(1);
    expect(selectArcLengthSubArc(1.2, 0.7, 0.2)?.sweep).toBeCloseTo(-1);
  });

  it('falls back to the full arc when stored sub-arc angles are degenerate', () => {
    const geometry = subArcDimension(0.2, 0.2, 1.2);
    // Full quarter arc: 10 * π/2 = 15.71
    expect(geometry.text).toBe('15.71');
  });

  it('resolves rectangle and polyline segment midpoints by their segment index', () => {
    const entities: GeometryEntityData[] = [
      {
        id: 'rect',
        type: 'rectangle',
        layerId: 'layer-0',
        origin: { x: 0, y: 0 },
        width: 4,
        height: 2,
        rotation: Math.PI / 2,
      },
      {
        id: 'poly',
        type: 'polyline',
        layerId: 'layer-0',
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
        closed: false,
      },
    ];
    expect(
      resolveAnchor(
        {
          entityId: 'rect',
          anchorType: 'midpoint',
          segmentIndex: 2,
          fallbackPoint: { x: -2, y: 2 },
        },
        entities,
      ),
    ).toEqual({ x: -2, y: 2 });
    expect(
      resolveAnchor(
        {
          entityId: 'poly',
          anchorType: 'midpoint',
          segmentIndex: 1,
          fallbackPoint: { x: 10, y: 5 },
        },
        entities,
      ),
    ).toEqual({ x: 10, y: 5 });
  });

  it('clamps the rectangle midpoint segment index to the valid edge range', () => {
    const entities: GeometryEntityData[] = [
      {
        id: 'rect',
        type: 'rectangle',
        layerId: 'layer-0',
        origin: { x: 0, y: 0 },
        width: 4,
        height: 2,
        rotation: 0,
      },
    ];
    // Corners (0,0), (4,0), (4,2), (0,2); edge midpoints (2,0), (4,1), (2,2), (0,1).
    expect(
      resolveAnchor(
        {
          entityId: 'rect',
          anchorType: 'midpoint',
          segmentIndex: 7,
          fallbackPoint: { x: 0, y: 0 },
        },
        entities,
      ),
    ).toEqual({ x: 0, y: 1 });
    expect(
      resolveAnchor(
        {
          entityId: 'rect',
          anchorType: 'midpoint',
          segmentIndex: -2,
          fallbackPoint: { x: 0, y: 0 },
        },
        entities,
      ),
    ).toEqual({ x: 2, y: 0 });
  });

  it('returns empty geometry without a phantom value when the radial target is missing', () => {
    const radial = {
      id: 'radial',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'radius' as const,
      targetEntityId: 'deleted',
      leaderAngle: 0,
      leaderLength: 4,
    };
    const missing = resolveDimension(radial, document);
    expect(missing.segments).toEqual([]);
    expect(missing.textPosition).toEqual({ x: 0, y: 0 });
    expect(missing.text).toBe('');
    // A target that exists but is not a circle or arc behaves the same way.
    expect(
      resolveDimension({ ...radial, targetEntityId: 'line-a' }, document)
        .segments,
    ).toEqual([]);
    expect(
      resolveDimension({ ...radial, textOverride: 'fix' }, document).text,
    ).toBe('fix');
  });

  it('keeps linear dimension lines strictly horizontal or vertical for diagonal anchors', () => {
    const horizontal = resolveDimension(
      {
        id: 'h',
        layerId: 'layer-0',
        type: 'dimension_linear',
        orientation: 'horizontal',
        offsetDistance: 6,
        anchor1: {
          entityId: 'line-a',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: 'line-a',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 3, y: 4 },
        },
      },
      document,
    );
    expect(horizontal.segments[2]).toEqual([
      { x: 0, y: 6 },
      { x: 3, y: 6 },
    ]);

    const vertical = resolveDimension(
      {
        id: 'v',
        layerId: 'layer-0',
        type: 'dimension_linear',
        orientation: 'vertical',
        offsetDistance: 8,
        anchor1: {
          entityId: 'line-a',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: 'line-a',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 3, y: 4 },
        },
      },
      document,
    );
    expect(vertical.segments[2]).toEqual([
      { x: 8, y: 0 },
      { x: 8, y: 4 },
    ]);
    expect(vertical.text).toBe('4.00');
  });

  it('supports text overrides with associative # placeholder and tolerances', () => {
    const base = {
      id: 'dim',
      layerId: 'layer-0',
      type: 'dimension_linear' as const,
      orientation: 'horizontal' as const,
      offsetDistance: 3,
      anchor1: {
        entityId: 'line-a',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line-a',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 3, y: 4 },
      },
    };
    expect(
      resolveDimension(
        {
          ...base,
          textOverride: 'Länge #',
          toleranceUpper: 0.1,
          toleranceLower: 0.2,
        },
        document,
      ).text,
    ).toBe('Länge 3.00 +0.10/-0.20');
    expect(
      resolveDimension(
        { ...base, toleranceUpper: -0.1, toleranceLower: -0.2 },
        document,
      ).text,
    ).toBe('3.00 +0.10/-0.20');
    expect(
      resolveDimension({ ...base, textOverride: 'fix' }, document).text,
    ).toBe('fix');
    expect(
      resolveDimension({ ...base, textOverride: '#' }, document).text,
    ).toBe('3.00');
  });

  it('hit-tests dimensions by their geometry and skips locked layers', () => {
    const dimension = {
      id: 'dim',
      layerId: 'layer-0',
      type: 'dimension_linear' as const,
      orientation: 'horizontal' as const,
      offsetDistance: 6,
      anchor1: {
        entityId: 'line-b',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line-b',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 4, y: 0 },
      },
    };
    const doc = { ...document, dimensions: [dimension] };
    // The dimension line runs at y=6 from x=0 to x=4.
    expect(dimensionHitAt(doc.dimensions, doc, { x: 2, y: 6 }, 0.5)).toBe(
      'dim',
    );
    expect(dimensionHitAt(doc.dimensions, doc, { x: 2, y: 6.3 }, 0.5)).toBe(
      'dim',
    );
    expect(
      dimensionHitAt(doc.dimensions, doc, { x: 2, y: 10 }, 0.5),
    ).toBeNull();
    const locked = { ...doc, layers: [{ ...doc.layers[0]!, locked: true }] };
    expect(
      dimensionHitAt(locked.dimensions, locked, { x: 2, y: 6 }, 0.5),
    ).toBeNull();
  });

  it('skips hidden and empty dimensions during hit testing', () => {
    const radial = {
      id: 'radial',
      layerId: 'layer-0',
      type: 'dimension_radial' as const,
      mode: 'radius' as const,
      targetEntityId: 'circle',
      leaderAngle: 0,
      leaderLength: 4,
    };
    const hiddenDoc = {
      ...document,
      layers: [{ ...document.layers[0]!, lineStyle: 'hidden' as const }],
      dimensions: [radial],
    };
    expect(
      dimensionHitAt(hiddenDoc.dimensions, hiddenDoc, { x: 11, y: 5 }, 1),
    ).toBeNull();
    const missingDoc = {
      ...document,
      dimensions: [{ ...radial, targetEntityId: 'deleted' }],
    };
    expect(
      dimensionHitAt(missingDoc.dimensions, missingDoc, { x: 0, y: 0 }, 1),
    ).toBeNull();
  });

  it('chooses linear orientation from placement and computes exact signed aligned offset', () => {
    const a = { x: 0, y: 0 },
      b = { x: 10, y: 6 };
    expect(linearOrientationForPlacement(a, b, { x: 5, y: 12 })).toBe(
      'horizontal',
    );
    expect(linearOrientationForPlacement(a, b, { x: 15, y: 3 })).toBe(
      'vertical',
    );
    expect(
      linearOrientationForPlacement(
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 5 },
      ),
    ).toBe('horizontal');
    expect(
      linearOrientationForPlacement(
        { x: 0, y: 0 },
        { x: 0, y: 10 },
        { x: 5, y: 20 },
      ),
    ).toBe('vertical');

    const place = { x: 0, y: 5 };
    const offset = alignedOffsetDistance({ x: 0, y: 0 }, { x: 3, y: 4 }, place);
    expect(offset).toBeCloseTo(3);
    const aligned = resolveDimension(
      {
        id: 'a-off',
        layerId: 'layer-0',
        type: 'dimension_aligned',
        offsetDistance: offset,
        anchor1: {
          entityId: 'line-a',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        anchor2: {
          entityId: 'line-a',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 3, y: 4 },
        },
      },
      document,
    );
    expect(aligned.segments[2]![0].x).toBeCloseTo(-2.4);
    expect(aligned.segments[2]![0].y).toBeCloseTo(1.8);
  });
});

describe('makeDimensionAnchor', () => {
  const entities: GeometryEntityData[] = [
    {
      id: 'line-1',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    },
    {
      id: 'rect-1',
      type: 'rectangle',
      layerId: 'layer-0',
      origin: { x: 0, y: 0 },
      width: 4,
      height: 2,
      rotation: 0,
    },
    {
      id: 'poly-1',
      type: 'polyline',
      layerId: 'layer-0',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed: false,
    },
  ];

  it('returns fallback when snap is null', () => {
    const result = makeDimensionAnchor({ x: 5, y: 5 }, null, entities);
    expect(result).toEqual({
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 5, y: 5 },
    });
  });

  it('returns fallback when snap has empty entityIds', () => {
    const snap: SnapResult = {
      type: 'endpoint',
      point: { x: 0, y: 0 },
      screenDistance: 0,
      entityIds: [],
    };
    const result = makeDimensionAnchor({ x: 5, y: 5 }, snap, entities);
    expect(result).toEqual({
      entityId: '',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 5, y: 5 },
    });
  });

  it('returns center anchor for center snap', () => {
    const snap: SnapResult = {
      type: 'center',
      point: { x: 5, y: 5 },
      screenDistance: 0,
      entityIds: ['line-1'],
    };
    const result = makeDimensionAnchor({ x: 5, y: 5 }, snap, entities);
    expect(result).toEqual({
      entityId: 'line-1',
      anchorType: 'center',
      fallbackPoint: { x: 5, y: 5 },
    });
  });

  it('computes midpoint segmentIndex for rectangle', () => {
    // Rectangle corners: (0,0), (4,0), (4,2), (0,2)
    // Edge midpoints: (2,0), (4,1), (2,2), (0,1)
    // Point near (4,1) should select segment index 1
    const snap: SnapResult = {
      type: 'midpoint',
      point: { x: 4, y: 1 },
      screenDistance: 0,
      entityIds: ['rect-1'],
    };
    const result = makeDimensionAnchor({ x: 4, y: 1 }, snap, entities);
    expect(result).toEqual({
      entityId: 'rect-1',
      anchorType: 'midpoint',
      segmentIndex: 1,
      fallbackPoint: { x: 4, y: 1 },
    });
  });

  it('computes midpoint segmentIndex for polyline', () => {
    // Polyline vertices: (0,0), (10,0), (10,10)
    // Segments: (0,0)-(10,0) mid=(5,0), (10,0)-(10,10) mid=(10,5)
    // Point near (10,5) should select segment index 1
    const snap: SnapResult = {
      type: 'midpoint',
      point: { x: 10, y: 5 },
      screenDistance: 0,
      entityIds: ['poly-1'],
    };
    const result = makeDimensionAnchor({ x: 10, y: 5 }, snap, entities);
    expect(result).toEqual({
      entityId: 'poly-1',
      anchorType: 'midpoint',
      segmentIndex: 1,
      fallbackPoint: { x: 10, y: 5 },
    });
  });

  it('returns endpoint_start for line endpoint snap near start', () => {
    const snap: SnapResult = {
      type: 'endpoint',
      point: { x: 0, y: 0 },
      screenDistance: 0,
      entityIds: ['line-1'],
    };
    const result = makeDimensionAnchor({ x: 0, y: 0 }, snap, entities);
    expect(result).toEqual({
      entityId: 'line-1',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 0, y: 0 },
    });
  });

  it('returns endpoint_end for line endpoint snap near end', () => {
    const snap: SnapResult = {
      type: 'endpoint',
      point: { x: 10, y: 0 },
      screenDistance: 0,
      entityIds: ['line-1'],
    };
    const result = makeDimensionAnchor({ x: 10, y: 0 }, snap, entities);
    expect(result).toEqual({
      entityId: 'line-1',
      anchorType: 'endpoint_end',
      fallbackPoint: { x: 10, y: 0 },
    });
  });
});

describe('buildActiveDimension', () => {
  const layers = [
    {
      id: 'layer-0',
      name: 'Layer 0',
      color: '#000000',
      lineWidth: 1,
      lineStyle: 'solid' as const,
      visible: true,
      locked: false,
    },
    {
      id: 'layer-dimensions',
      name: 'Dimensions',
      color: '#7fa8c9',
      lineWidth: 0.8,
      lineStyle: 'solid' as const,
      visible: true,
      locked: false,
    },
  ];

  const entities: GeometryEntityData[] = [
    {
      id: 'line-1',
      type: 'line',
      layerId: 'layer-0',
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    },
  ];

  it('builds linear dimension with 2 points and 2 anchors', () => {
    const anchors = [
      {
        entityId: 'line-1',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      {
        entityId: 'line-1',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 10, y: 0 },
      },
    ];
    const result = buildActiveDimension({
      activeTool: 'dimensionLinear',
      dimensionPoints: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      dimensionAnchors: anchors,
      layers,
      activeLayerId: 'layer-0',
      entities,
      place: { x: 5, y: 5 },
      id: 'dim-1',
    });
    expect(result).toEqual({
      id: 'dim-1',
      type: 'dimension_linear',
      layerId: 'layer-dimensions',
      orientation: 'horizontal',
      anchor1: anchors[0],
      anchor2: anchors[1],
      offsetDistance: 5,
    });
  });

  it('builds linear dimension with distanceOverride', () => {
    const anchors = [
      {
        entityId: 'line-1',
        anchorType: 'endpoint_start' as const,
        fallbackPoint: { x: 0, y: 0 },
      },
      {
        entityId: 'line-1',
        anchorType: 'endpoint_end' as const,
        fallbackPoint: { x: 10, y: 0 },
      },
    ];
    const result = buildActiveDimension({
      activeTool: 'dimensionLinear',
      dimensionPoints: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      dimensionAnchors: anchors,
      layers,
      activeLayerId: 'layer-0',
      entities,
      place: { x: 5, y: 5 },
      id: 'dim-1',
      distanceOverride: 3,
    });
    expect(result).toEqual({
      id: 'dim-1',
      type: 'dimension_linear',
      layerId: 'layer-dimensions',
      orientation: 'horizontal',
      anchor1: anchors[0],
      anchor2: anchors[1],
      offsetDistance: 3,
    });
  });

  it('routes radial dimensions to the dimensions layer', () => {
    const circle: GeometryEntityData = {
      id: 'circle-1',
      type: 'circle',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 5,
    };
    const result = buildActiveDimension({
      activeTool: 'dimensionRadial',
      dimensionPoints: [],
      dimensionAnchors: [],
      dimensionRadialTargetId: 'circle-1',
      layers,
      activeLayerId: 'layer-dimensions',
      entities: [circle],
      place: { x: 10, y: 0 },
      id: 'dim-r',
    });
    expect(result?.type).toBe('dimension_radial');
    expect(result?.layerId).toBe('layer-dimensions');
    expect(result).not.toHaveProperty('arrowInside');
    const inside = buildActiveDimension({
      activeTool: 'dimensionRadial',
      dimensionPoints: [],
      dimensionAnchors: [],
      dimensionRadialTargetId: 'circle-1',
      dimensionRadialInside: true,
      layers,
      activeLayerId: 'layer-dimensions',
      entities: [circle],
      place: { x: 10, y: 0 },
      id: 'dim-r',
    });
    expect(inside).toMatchObject({ arrowInside: true });
  });

  it('routes angular dimensions to the dimensions layer', () => {
    const second: GeometryEntityData = {
      id: 'line-2',
      type: 'line',
      layerId: 'layer-dimensions',
      start: { x: 5, y: -5 },
      end: { x: 5, y: 5 },
    };
    const result = buildActiveDimension({
      activeTool: 'dimensionAngular',
      dimensionPoints: [],
      dimensionAnchors: [],
      dimensionAngularLines: ['line-1', 'line-2'],
      layers,
      activeLayerId: 'layer-dimensions',
      entities: [...entities, second],
      place: { x: 5, y: 5 },
      id: 'dim-a',
    });
    expect(result?.type).toBe('dimension_angular');
    expect(result?.layerId).toBe('layer-dimensions');
  });

  it('builds arc length dimensions from an arc target and rejects other types', () => {
    const arc: GeometryEntityData = {
      id: 'arc-1',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: 1,
    };
    const result = buildActiveDimension({
      activeTool: 'dimensionArcLength',
      dimensionPoints: [],
      dimensionAnchors: [],
      dimensionArcLengthTargetId: 'arc-1',
      layers,
      activeLayerId: 'layer-dimensions',
      entities: [arc],
      place: { x: 12, y: 0 },
      id: 'dim-al',
    });
    if (result?.type !== 'dimension_arcLength')
      throw new Error('expected arc length dimension');
    expect(result.layerId).toBe('layer-dimensions');
    expect(result.targetEntityId).toBe('arc-1');
    expect(result.arcOffset).toBeCloseTo(7);

    const circle: GeometryEntityData = {
      id: 'circle-1',
      type: 'circle',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 5,
    };
    expect(
      buildActiveDimension({
        activeTool: 'dimensionArcLength',
        dimensionPoints: [],
        dimensionAnchors: [],
        dimensionArcLengthTargetId: 'circle-1',
        layers,
        activeLayerId: 'layer-dimensions',
        entities: [circle],
        place: { x: 12, y: 0 },
      }),
    ).toBeNull();
  });

  it('builds arc length dimensions with three-point sub-arc angles', () => {
    const arc: GeometryEntityData = {
      id: 'arc-1',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: 1,
    };
    const input = {
      activeTool: 'dimensionArcLength',
      dimensionPoints: [],
      dimensionAnchors: [],
      dimensionArcLengthTargetId: 'arc-1',
      layers,
      activeLayerId: 'layer-dimensions',
      entities: [arc],
      place: { x: 12, y: 0 },
      id: 'dim-al',
    };
    const result = buildActiveDimension({
      ...input,
      dimensionArcLengthStartAngle: 0.2,
      dimensionArcLengthMidAngle: 0.5,
      dimensionArcLengthEndAngle: 0.8,
    });
    if (result?.type !== 'dimension_arcLength')
      throw new Error('expected arc length dimension');
    expect(result.startAngle).toBe(0.2);
    expect(result.midAngle).toBe(0.5);
    expect(result.endAngle).toBe(0.8);
    expect(result.arcOffset).toBeCloseTo(7);
    // Degenerate picks build no dimension.
    expect(
      buildActiveDimension({
        ...input,
        dimensionArcLengthStartAngle: 0.2,
        dimensionArcLengthMidAngle: 0.2,
        dimensionArcLengthEndAngle: 0.8,
      }),
    ).toBeNull();
    // Without complete picks the full arc is measured (no angle fields).
    const full = buildActiveDimension(input);
    if (full?.type !== 'dimension_arcLength')
      throw new Error('expected arc length dimension');
    expect(full.startAngle).toBeUndefined();
    expect(full.midAngle).toBeUndefined();
    expect(full.endAngle).toBeUndefined();
  });

  it('falls back to the dimensions layer without entity references', () => {
    const result = buildActiveDimension({
      activeTool: 'dimensionLinear',
      dimensionPoints: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      dimensionAnchors: [
        {
          entityId: '',
          anchorType: 'endpoint_start',
          fallbackPoint: { x: 0, y: 0 },
        },
        {
          entityId: '',
          anchorType: 'endpoint_end',
          fallbackPoint: { x: 10, y: 0 },
        },
      ],
      layers,
      activeLayerId: 'layer-0',
      entities,
      place: { x: 5, y: 5 },
      id: 'dim-f',
    });
    expect(result?.layerId).toBe('layer-dimensions');
  });

  it('returns null for linear dimension without 2 points', () => {
    const result = buildActiveDimension({
      activeTool: 'dimensionLinear',
      dimensionPoints: [{ x: 0, y: 0 }],
      dimensionAnchors: [],
      layers,
      activeLayerId: 'layer-0',
      entities,
      place: { x: 5, y: 5 },
    });
    expect(result).toBeNull();
  });

  it('returns null for unknown tool', () => {
    const result = buildActiveDimension({
      activeTool: 'unknownTool',
      dimensionPoints: [],
      dimensionAnchors: [],
      layers,
      activeLayerId: 'layer-0',
      entities,
      place: { x: 5, y: 5 },
    });
    expect(result).toBeNull();
  });
});

describe('dimension multi-selection', () => {
  const dimension = {
    id: 'dim',
    layerId: 'layer-0',
    type: 'dimension_linear' as const,
    orientation: 'horizontal' as const,
    offsetDistance: 3,
    anchor1: {
      entityId: 'line-a',
      anchorType: 'endpoint_start' as const,
      fallbackPoint: { x: 0, y: 0 },
    },
    anchor2: {
      entityId: 'line-a',
      anchorType: 'endpoint_end' as const,
      fallbackPoint: { x: 3, y: 4 },
    },
  };
  const withDimension: ScattoCadDocument = {
    ...document,
    dimensions: [dimension],
  };
  const big = { minX: -5, minY: -5, maxX: 20, maxY: 20 };
  const touch = { minX: 2.9, minY: 2.9, maxX: 3.5, maxY: 3.5 };

  it('selects dimensions inside a window and touching a crossing area', () => {
    const list = withDimension.dimensions;
    expect(dimensionsInArea(list, withDimension, big, false)).toEqual(['dim']);
    expect(dimensionsInArea(list, withDimension, touch, false)).toEqual([]);
    expect(dimensionsInArea(list, withDimension, touch, true)).toEqual(['dim']);
  });

  it('skips dimensions on locked or hidden layers', () => {
    const locked: ScattoCadDocument = {
      ...withDimension,
      layers: [{ ...document.layers[0]!, locked: true }],
    };
    expect(selectableDimensionIds(locked.dimensions, locked)).toEqual([]);
    expect(dimensionsInArea(locked.dimensions, locked, big, true)).toEqual([]);
    expect(
      selectableDimensionIds(withDimension.dimensions, withDimension),
    ).toEqual(['dim']);
  });
});

describe('dimension label hits', () => {
  const dimension = {
    id: 'dim',
    layerId: 'layer-0',
    type: 'dimension_linear' as const,
    orientation: 'horizontal' as const,
    offsetDistance: 3,
    anchor1: {
      entityId: 'line-a',
      anchorType: 'endpoint_start' as const,
      fallbackPoint: { x: 0, y: 0 },
    },
    anchor2: {
      entityId: 'line-a',
      anchorType: 'endpoint_end' as const,
      fallbackPoint: { x: 3, y: 4 },
    },
  };
  const doc: ScattoCadDocument = { ...document, dimensions: [dimension] };
  // Label "3.00" is anchored at (1.5, 3); at zoom 10 one pixel is 0.1 world units.
  const wpp = 0.1;

  it('hits the middle of the drawn label above its anchor', () => {
    expect(
      dimensionTextHitAt(doc.dimensions, doc, { x: 1.5, y: 3.9 }, wpp),
    ).toBe('dim');
    expect(
      dimensionTextHitAt(doc.dimensions, doc, { x: 2.8, y: 3.5 }, wpp),
    ).toBe('dim');
  });

  it('misses below the anchor and beside the label', () => {
    expect(
      dimensionTextHitAt(doc.dimensions, doc, { x: 1.5, y: 2.9 }, wpp),
    ).toBeNull();
    expect(
      dimensionTextHitAt(doc.dimensions, doc, { x: 4, y: 3.5 }, wpp),
    ).toBeNull();
  });

  it('scales the label hit area with the canvas font size', () => {
    const besideDefaultLabel = { x: 4, y: 3.5 };
    expect(
      dimensionTextHitAt(doc.dimensions, doc, besideDefaultLabel, wpp),
    ).toBeNull();
    expect(
      dimensionTextHitAt(doc.dimensions, doc, besideDefaultLabel, wpp, 2),
    ).toBe('dim');
  });

  it('skips locked layers', () => {
    const locked: ScattoCadDocument = {
      ...doc,
      layers: [{ ...document.layers[0]!, locked: true }],
    };
    expect(
      dimensionTextHitAt(locked.dimensions, locked, { x: 1.5, y: 3.9 }, wpp),
    ).toBeNull();
  });
});

describe('buildActiveDimension center line', () => {
  const layers = [
    {
      id: 'layer-0',
      name: 'Layer 0',
      color: '#000000',
      lineWidth: 1,
      lineStyle: 'solid' as const,
      visible: true,
      locked: false,
    },
    {
      id: 'layer-dimensions',
      name: 'Dimensions',
      color: '#7fa8c9',
      lineWidth: 0.8,
      lineStyle: 'solid' as const,
      visible: true,
      locked: false,
    },
  ];
  const circle: GeometryEntityData = {
    id: 'circle-1',
    type: 'circle',
    layerId: 'layer-0',
    center: { x: 10, y: 20 },
    radius: 5,
  };
  const base = {
    activeTool: 'dimensionCenterLine',
    dimensionPoints: [],
    dimensionAnchors: [],
    dimensionCenterLineTargetId: 'circle-1',
    layers,
    activeLayerId: 'layer-0',
    entities: [circle],
    place: { x: 0, y: 0 },
    id: 'dim-cl',
  };

  it('builds a center line dimension on the dimensions layer', () => {
    expect(
      buildActiveDimension({ ...base, dimensionCenterLineOverlap: 3 }),
    ).toEqual({
      id: 'dim-cl',
      type: 'dimension_centerLine',
      layerId: 'layer-dimensions',
      targetEntityId: 'circle-1',
      overlap: 3,
      lineStyle: 'center',
    });
  });

  it('adds the thread symbol only for Ctrl+click on a circle', () => {
    expect(
      buildActiveDimension({
        ...base,
        dimensionCenterLineOverlap: 3,
        dimensionCenterLineThread: true,
      }),
    ).toMatchObject({ threadSymbol: true });
    expect(
      buildActiveDimension({ ...base, dimensionCenterLineOverlap: 3 }),
    ).not.toHaveProperty('threadSymbol');
  });

  it('prefers the HUD distance override and rejects non-circle targets', () => {
    expect(
      buildActiveDimension({
        ...base,
        dimensionCenterLineOverlap: 3,
        distanceOverride: 7,
      }),
    ).toMatchObject({ overlap: 7 });
    expect(
      buildActiveDimension({
        ...base,
        dimensionCenterLineTargetId: 'missing',
      }),
    ).toBeNull();
  });
});

describe('buildActiveDimension balloon', () => {
  const layers = [
    {
      id: 'layer-0',
      name: 'Layer 0',
      color: '#000000',
      lineWidth: 1,
      lineStyle: 'solid' as const,
      visible: true,
      locked: false,
    },
    {
      id: 'layer-dimensions',
      name: 'Dimensions',
      color: '#7fa8c9',
      lineWidth: 0.8,
      lineStyle: 'solid' as const,
      visible: true,
      locked: false,
    },
  ];
  const anchor = {
    entityId: 'line-1',
    anchorType: 'endpoint_start' as const,
    fallbackPoint: { x: 0, y: 0 },
  };
  const base = {
    activeTool: 'dimensionBalloon',
    dimensionPoints: [],
    dimensionAnchors: [],
    dimensionBalloonAnchor: anchor,
    dimensionBalloonText: '3',
    dimensionBalloonWidth: 12,
    layers,
    activeLayerId: 'layer-0',
    entities: [] as GeometryEntityData[],
    place: { x: 0, y: 30 },
    id: 'dim-b',
  };

  it('builds a balloon dimension on the dimensions layer', () => {
    expect(buildActiveDimension(base)).toEqual({
      id: 'dim-b',
      type: 'dimension_balloon',
      layerId: 'layer-dimensions',
      anchor,
      balloonPoint: { x: 0, y: 30 },
      text: '3',
      width: 12,
    });
  });

  it('rejects degenerate placements and non-positive widths', () => {
    expect(buildActiveDimension({ ...base, place: { x: 0, y: 0 } })).toBeNull();
    expect(
      buildActiveDimension({ ...base, dimensionBalloonWidth: 0 }),
    ).toBeNull();
    expect(
      buildActiveDimension({ ...base, dimensionBalloonAnchor: null }),
    ).toBeNull();
  });
});
