import { describe, expect, it } from 'vitest';
import type {
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  LineStyle,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import {
  arcEnclosedByPolygon,
  computeSelectedGroup,
  entitiesEnclosedByPolygon,
  entitiesIntersectingSegment,
  hatchesEnclosedByPolygon,
  isSelectionPolygonUsable,
  pointsInArea,
  selectedLayerId,
} from './selection';

function line(id: string, groupId?: string): GeometryEntityData {
  return {
    id,
    type: 'line',
    layerId: 'layer-1',
    start: { x: 0, y: 0 },
    end: { x: 1, y: 1 },
    groupId,
  };
}

describe('computeSelectedGroup', () => {
  it('returns false for empty selection', () => {
    expect(computeSelectedGroup([line('a', 'g1')], [])).toBe(false);
  });

  it('returns true when all selected entities have a groupId', () => {
    const entities = [line('a', 'g1'), line('b', 'g1'), line('c', 'g2')];
    expect(computeSelectedGroup(entities, ['a', 'b'])).toBe(true);
  });

  it('returns false when selected entities belong to different groups', () => {
    const entities = [line('a', 'g1'), line('b', 'g2'), line('c', 'g1')];
    expect(computeSelectedGroup(entities, ['a', 'b'])).toBe(false);
    expect(computeSelectedGroup(entities, ['a', 'b', 'c'])).toBe(false);
    expect(computeSelectedGroup(entities, ['a', 'c'])).toBe(true);
  });

  it('returns false when one selected entity has no groupId', () => {
    const entities = [line('a', 'g1'), line('b')];
    expect(computeSelectedGroup(entities, ['a', 'b'])).toBe(false);
  });

  it('returns false for unknown ids', () => {
    const entities = [line('a', 'g1')];
    expect(computeSelectedGroup(entities, ['a', 'missing'])).toBe(false);
  });
});

function lineOnLayer(id: string, layerId: string): GeometryEntityData {
  return { ...line(id), layerId };
}

function radialDimension(id: string, layerId: string): DimensionEntityData {
  return {
    id,
    type: 'dimension_radial',
    layerId,
    mode: 'radius',
    targetEntityId: 'a',
    leaderAngle: 0,
    leaderLength: 1,
  };
}

describe('selectedLayerId', () => {
  it('returns the layer of a single selected entity', () => {
    const entities = [lineOnLayer('a', 'layer-1'), lineOnLayer('b', 'layer-2')];
    expect(selectedLayerId(entities, [], ['a'], [])).toBe('layer-1');
  });

  it('returns the shared layer for a same-layer multi-selection', () => {
    const entities = [lineOnLayer('a', 'layer-1'), lineOnLayer('b', 'layer-1')];
    expect(selectedLayerId(entities, [], ['a', 'b'], [])).toBe('layer-1');
  });

  it('returns undefined for mixed layers or an empty selection', () => {
    const entities = [lineOnLayer('a', 'layer-1'), lineOnLayer('b', 'layer-2')];
    expect(selectedLayerId(entities, [], ['a', 'b'], [])).toBeUndefined();
    expect(selectedLayerId(entities, [], [], [])).toBeUndefined();
  });

  it('includes selected dimensions', () => {
    const dimensions = [radialDimension('d', 'layer-2')];
    expect(selectedLayerId([], dimensions, [], ['d'])).toBe('layer-2');
  });

  it('includes selected text annotations', () => {
    const texts = [
      {
        id: 'label',
        type: 'text' as const,
        layerId: 'layer-3',
        position: { x: 0, y: 0 },
        text: 'Room',
        height: 5,
      },
    ];
    expect(selectedLayerId([], [], [], [], texts, ['label'])).toBe('layer-3');
    expect(
      selectedLayerId([lineOnLayer('a', 'layer-1')], [], ['a'], [], texts, [
        'label',
      ]),
    ).toBeUndefined();
  });
});

describe('pointsInArea', () => {
  const layer = (id: string, visible = true, locked = false) => ({
    id,
    name: id,
    color: '#000000',
    lineWidth: 1,
    lineStyle: 'solid' as const,
    visible,
    locked,
  });
  const segment = (id: string, layerId: string): GeometryEntityData => ({
    id,
    type: 'line',
    layerId,
    start: { x: 0, y: 0 },
    end: { x: 10, y: 0 },
  });

  it('collects points inside the area on visible, unlocked layers only', () => {
    const entities = [
      segment('a', 'open'),
      segment('hidden', 'hidden'),
      segment('locked', 'locked'),
      { ...segment('entity-locked', 'open'), locked: true },
    ];
    const layers = [
      layer('open'),
      layer('hidden', false),
      layer('locked', true, true),
    ];
    // The area is given corner to corner in any order and includes its edges.
    expect(
      pointsInArea(entities, layers, { x: 10, y: 1 }, { x: -1, y: -1 }),
    ).toEqual([
      { entityId: 'a', index: 0 },
      { entityId: 'a', index: 1 },
    ]);
    expect(
      pointsInArea(entities, layers, { x: 5, y: 1 }, { x: 11, y: -1 }),
    ).toEqual([{ entityId: 'a', index: 1 }]);
  });

  it('adds to existing points without duplicates and honours the mask', () => {
    const entities = [segment('a', 'open'), segment('b', 'open')];
    const layers = [layer('open')];
    expect(
      pointsInArea(
        entities,
        layers,
        { x: -1, y: -1 },
        { x: 1, y: 1 },
        [{ entityId: 'a', index: 0 }],
        (entity) => entity.id === 'a',
      ),
    ).toEqual([{ entityId: 'a', index: 0 }]);
  });

  it('collects rectangle corners like other control points', () => {
    const rectangle: GeometryEntityData = {
      id: 'rect',
      type: 'rectangle',
      layerId: 'open',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    const layers = [
      layer('open'),
      layer('hidden', false),
      layer('locked', true, true),
    ];
    // A fence around one corner collects only that point.
    expect(
      pointsInArea([rectangle], layers, { x: 9, y: 9 }, { x: 11, y: 11 }),
    ).toEqual([{ entityId: 'rect', index: 2 }]);
    // A fence around the whole rectangle collects all four corners.
    expect(
      pointsInArea([rectangle], layers, { x: -1, y: -1 }, { x: 11, y: 11 }),
    ).toEqual([
      { entityId: 'rect', index: 0 },
      { entityId: 'rect', index: 1 },
      { entityId: 'rect', index: 2 },
      { entityId: 'rect', index: 3 },
    ]);
    // Hidden or locked layers stay excluded.
    const hidden = { ...rectangle, layerId: 'hidden' };
    const locked = { ...rectangle, layerId: 'locked' };
    expect(
      pointsInArea(
        [hidden, locked],
        layers,
        { x: -1, y: -1 },
        { x: 11, y: 11 },
      ),
    ).toEqual([]);
  });
});

describe('entitiesIntersectingSegment', () => {
  const layer = (
    id: string,
    visible = true,
    locked = false,
    lineStyle: LineStyle = 'solid',
  ): LayerData => ({
    id,
    name: id,
    color: '#000000',
    lineWidth: 1,
    lineStyle,
    visible,
    locked,
  });
  const layers = [layer('layer-1')];
  const hit = (
    entities: GeometryEntityData[],
    start: { x: number; y: number },
    end: { x: number; y: number },
    predicate: ((entity: GeometryEntityData) => boolean) | null = null,
    allLayers = layers,
  ) => entitiesIntersectingSegment(entities, allLayers, start, end, predicate);
  const segment =
    (
      id: string,
      start: { x: number; y: number },
      end: { x: number; y: number },
    ) =>
    (): GeometryEntityData => ({
      id,
      type: 'line',
      layerId: 'layer-1',
      start,
      end,
    });

  it('finds crossings, rejects misses and keeps document order', () => {
    const entities = [
      segment('far', { x: 0, y: 6 }, { x: 10, y: 6 })(),
      segment('b', { x: 0, y: -5 }, { x: 0, y: 5 })(),
      segment('a', { x: -5, y: -5 }, { x: 5, y: 5 })(),
    ];
    expect(hit(entities, { x: -10, y: 0 }, { x: 10, y: 0 })).toEqual([
      'b',
      'a',
    ]);
    expect(hit(entities, { x: -10, y: 20 }, { x: 10, y: 20 })).toEqual([]);
  });

  it('keeps individually locked entities selectable', () => {
    const locked = {
      ...segment('locked', { x: 0, y: -5 }, { x: 0, y: 5 })(),
      locked: true,
    };
    expect(hit([locked], { x: -10, y: 0 }, { x: 10, y: 0 })).toEqual([
      'locked',
    ]);
  });

  it('detects endpoint touch and collinear overlap', () => {
    const base = segment('base', { x: 0, y: 0 }, { x: 10, y: 0 })();
    // Perpendicular endpoint touch.
    expect(hit([base], { x: 10, y: 0 }, { x: 10, y: 10 })).toEqual(['base']);
    // Collinear overlap (segmentIntersection alone misses parallel cases).
    expect(hit([base], { x: 5, y: 0 }, { x: 15, y: 0 })).toEqual(['base']);
    // Collinear touch at one endpoint.
    expect(hit([base], { x: 10, y: 0 }, { x: 15, y: 0 })).toEqual(['base']);
    // Collinear but disjoint.
    expect(hit([base], { x: 11, y: 0 }, { x: 15, y: 0 })).toEqual([]);
  });

  it('keeps collinear touches at large coordinate magnitudes', () => {
    const y = 10_000_000.2;
    const ulp = 2 ** (Math.floor(Math.log2(y)) - 52);
    const base = segment('base', { x: y, y }, { x: y + 10, y })();
    expect(
      hit([base], { x: y + 5, y: y + ulp }, { x: y + 15, y: y + ulp }),
    ).toEqual(['base']);
  });

  it('tests all four rotated rectangle sides', () => {
    const rectangle = (rotation: number): GeometryEntityData => ({
      id: 'rect',
      type: 'rectangle',
      layerId: 'layer-1',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
      rotation,
    });
    // Rotated 90° the rectangle occupies x in [-10, 0], y in [0, 10].
    expect(
      hit([rectangle(Math.PI / 2)], { x: 5, y: -5 }, { x: 5, y: 5 }),
    ).toEqual([]);
    expect(
      hit([rectangle(Math.PI / 2)], { x: -5, y: -5 }, { x: -5, y: 5 }),
    ).toEqual(['rect']);
    // Rotated 45° a slanted side lies on y = x; the fence crosses it at (3, 3).
    expect(
      hit([rectangle(Math.PI / 4)], { x: 3, y: -5 }, { x: 3, y: 5 }),
    ).toEqual(['rect']);
    // The rotated square's rightmost point is ~(7.07, 7.07), so x = 8 misses.
    expect(
      hit([rectangle(Math.PI / 4)], { x: 8, y: -5 }, { x: 8, y: 5 }),
    ).toEqual([]);
  });

  it('includes the closing edge of closed polylines only', () => {
    const polyline = (closed: boolean): GeometryEntityData => ({
      id: 'poly',
      type: 'polyline',
      layerId: 'layer-1',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      closed,
    });
    // Crosses a regular edge for both variants.
    expect(hit([polyline(false)], { x: 5, y: -5 }, { x: 5, y: 5 })).toEqual([
      'poly',
    ]);
    // Crosses only the closing edge from (10, 10) back to (0, 0) (line y = x).
    expect(hit([polyline(false)], { x: 2, y: 8 }, { x: 8, y: 2 })).toEqual([]);
    expect(hit([polyline(true)], { x: 2, y: 8 }, { x: 8, y: 2 })).toEqual([
      'poly',
    ]);
  });

  it('handles circle crossings, tangents and wholly-inside segments', () => {
    const circle: GeometryEntityData = {
      id: 'circle',
      type: 'circle',
      layerId: 'layer-1',
      center: { x: 0, y: 0 },
      radius: 5,
    };
    expect(hit([circle], { x: -10, y: 0 }, { x: 10, y: 0 })).toEqual([
      'circle',
    ]);
    // Tangent at (0, 5).
    expect(hit([circle], { x: -10, y: 5 }, { x: 10, y: 5 })).toEqual([
      'circle',
    ]);
    // Wholly inside the outline does not intersect it.
    expect(hit([circle], { x: -1, y: 0 }, { x: 1, y: 0 })).toEqual([]);
    expect(hit([circle], { x: -10, y: 6 }, { x: 10, y: 6 })).toEqual([]);
  });

  it('filters circle intersections by arc sweep and direction', () => {
    const arc = (counterClockwise?: boolean): GeometryEntityData => ({
      id: 'arc',
      type: 'arc',
      layerId: 'layer-1',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise,
    });
    // Chord x + y = 6 crosses the circle twice inside the first quadrant.
    const firstQuadrant = [
      { x: 0, y: 6 },
      { x: 6, y: 0 },
    ] as const;
    // Chord x + y = -6 crosses twice inside the third quadrant.
    const thirdQuadrant = [
      { x: 0, y: -6 },
      { x: -6, y: 0 },
    ] as const;
    expect(hit([arc()], firstQuadrant[0], firstQuadrant[1])).toEqual(['arc']);
    expect(hit([arc()], thirdQuadrant[0], thirdQuadrant[1])).toEqual([]);
    // Clockwise the same angles sweep the complementary arc.
    expect(hit([arc(false)], firstQuadrant[0], firstQuadrant[1])).toEqual([]);
    expect(hit([arc(false)], thirdQuadrant[0], thirdQuadrant[1])).toEqual([
      'arc',
    ]);
  });

  it('supports rotated ellipses via normalized local coordinates', () => {
    const ellipse = (rotation?: number): GeometryEntityData => ({
      id: 'ellipse',
      type: 'ellipse',
      layerId: 'layer-1',
      center: { x: 0, y: 0 },
      radiusX: 10,
      radiusY: 5,
      rotation,
    });
    // Rotated 90° the semi-axes swap: crossings at x = ±5 lie on the fence.
    expect(
      hit([ellipse(Math.PI / 2)], { x: -7, y: 0 }, { x: 7, y: 0 }),
    ).toEqual(['ellipse']);
    // Unrotated the crossings at x = ±10 lie outside the fence.
    expect(hit([ellipse()], { x: -7, y: 0 }, { x: 7, y: 0 })).toEqual([]);
    // Tangent at the rotated top vertex (0, 10).
    expect(
      hit([ellipse(Math.PI / 2)], { x: -10, y: 10 }, { x: 10, y: 10 }),
    ).toEqual(['ellipse']);
    expect(
      hit([ellipse(Math.PI / 2)], { x: -10, y: 11 }, { x: 10, y: 11 }),
    ).toEqual([]);
  });

  it('treats a degenerate segment as a point', () => {
    const onLine = segment('on', { x: 0, y: 0 }, { x: 10, y: 0 })();
    const offLine = segment('off', { x: 0, y: 1 }, { x: 10, y: 1 })();
    expect(hit([onLine, offLine], { x: 5, y: 0 }, { x: 5, y: 0 })).toEqual([
      'on',
    ]);
    const circle: GeometryEntityData = {
      id: 'circle',
      type: 'circle',
      layerId: 'layer-1',
      center: { x: 0, y: 0 },
      radius: 5,
    };
    // On the outline hits; strictly inside or outside misses.
    expect(hit([circle], { x: 5, y: 0 }, { x: 5, y: 0 })).toEqual(['circle']);
    expect(hit([circle], { x: 3, y: 0 }, { x: 3, y: 0 })).toEqual([]);
    const rectangle: GeometryEntityData = {
      id: 'rect',
      type: 'rectangle',
      layerId: 'layer-1',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    expect(hit([rectangle], { x: 0, y: 0 }, { x: 0, y: 0 })).toEqual(['rect']);
    expect(hit([rectangle], { x: 5, y: 5 }, { x: 5, y: 5 })).toEqual([]);
  });

  it('filters by layer visibility, lock, line style and predicate', () => {
    const onLayer = (id: string, layerId: string, lineStyle?: LineStyle) => ({
      ...segment(id, { x: 0, y: -5 }, { x: 0, y: 5 })(),
      layerId,
      lineStyle,
    });
    const entities = [
      onLayer('visible', 'layer-1'),
      onLayer('hidden-layer', 'hidden'),
      onLayer('locked-layer', 'locked'),
      onLayer('unknown-layer', 'missing'),
      onLayer('hidden-style', 'layer-1', 'hidden'),
      onLayer('layer-hidden-style', 'hidden-style'),
      onLayer('override', 'hidden-style', 'solid'),
    ];
    const allLayers = [
      layer('layer-1'),
      layer('hidden', false),
      layer('locked', true, true),
      layer('hidden-style', true, false, 'hidden'),
    ];
    const fence = [
      { x: -10, y: 0 },
      { x: 10, y: 0 },
    ] as const;
    expect(hit(entities, fence[0], fence[1], null, allLayers)).toEqual([
      'visible',
      'override',
    ]);
    expect(
      hit(
        entities,
        fence[0],
        fence[1],
        (entity) => entity.id === 'override',
        allLayers,
      ),
    ).toEqual(['override']);
  });
});

describe('entitiesEnclosedByPolygon', () => {
  const layer = (
    id: string,
    visible = true,
    locked = false,
    lineStyle: LineStyle = 'solid',
  ): LayerData => ({
    id,
    name: id,
    color: '#000000',
    lineWidth: 1,
    lineStyle,
    visible,
    locked,
  });
  const layers = [layer('layer-1')];
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const line = (
    id: string,
    start: { x: number; y: number },
    end: { x: number; y: number },
    layerId = 'layer-1',
    lineStyle?: LineStyle,
  ): GeometryEntityData => ({
    id,
    type: 'line',
    layerId,
    start,
    end,
    lineStyle,
  });
  const select = (
    entities: GeometryEntityData[],
    polygon = square,
    predicate: ((entity: GeometryEntityData) => boolean) | null = null,
    allLayers = layers,
  ) => entitiesEnclosedByPolygon(entities, allLayers, polygon, predicate);

  it('selects convex enclosure in document order and rejects outside entities', () => {
    const entities = [
      line('first', { x: 1, y: 1 }, { x: 2, y: 2 }),
      line('outside', { x: 11, y: 1 }, { x: 12, y: 2 }),
      line('second', { x: 3, y: 3 }, { x: 4, y: 4 }),
      line('partial', { x: 5, y: 5 }, { x: 15, y: 5 }),
    ];
    expect(select(entities)).toEqual(['first', 'second']);
    expect(
      select(entities, [
        { x: 20, y: 20 },
        { x: 30, y: 20 },
        { x: 30, y: 30 },
      ]),
    ).toEqual([]);
  });

  it('handles concave polygons and excludes the notch', () => {
    const concave = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    const entities = [
      line('left-arm', { x: 1, y: 5 }, { x: 2, y: 6 }),
      line('notch', { x: 4.5, y: 5 }, { x: 5.5, y: 6 }),
      line('bottom', { x: 1, y: 1 }, { x: 9, y: 2 }),
      line('crosses-notch', { x: 3, y: 5 }, { x: 5, y: 6 }),
      line('crosses-notch-through', { x: 3, y: 5 }, { x: 7, y: 5 }),
    ];
    expect(select(entities, concave)).toEqual(['left-arm', 'bottom']);
  });

  it('counts polygon edges and vertices as inside', () => {
    const rectangle: GeometryEntityData = {
      id: 'boundary-rectangle',
      type: 'rectangle',
      layerId: 'layer-1',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    const edge = line('boundary-line', { x: 0, y: 5 }, { x: 10, y: 5 });
    expect(select([rectangle, edge])).toEqual([
      'boundary-rectangle',
      'boundary-line',
    ]);
  });

  it('rejects degenerate chains and normalizes repeated vertices', () => {
    const entity = line('inside', { x: 1, y: 1 }, { x: 2, y: 2 });
    const degenerate = [
      [],
      [square[0]!],
      [square[0]!, square[1]!],
      [
        { x: 0, y: 0 },
        { x: 5, y: 5 },
        { x: 10, y: 10 },
      ],
      [square[0]!, square[0]!, square[0]!],
    ];
    for (const polygon of degenerate) {
      expect(isSelectionPolygonUsable(polygon)).toBe(false);
      expect(select([entity], polygon)).toEqual([]);
    }
    const repeated = [
      square[0]!,
      square[0]!,
      square[1]!,
      square[2]!,
      square[3]!,
      square[3]!,
      square[0]!,
    ];
    expect(isSelectionPolygonUsable(repeated)).toBe(true);
    expect(select([entity], repeated)).toEqual(['inside']);
  });

  it('uses the same layer, line-style and mask filtering as line selection', () => {
    const onLayer = (id: string, layerId: string, lineStyle?: LineStyle) =>
      line(id, { x: 1, y: 1 }, { x: 2, y: 2 }, layerId, lineStyle);
    const entities = [
      onLayer('visible', 'layer-1'),
      onLayer('hidden-layer', 'hidden'),
      onLayer('locked-layer', 'locked'),
      onLayer('unknown-layer', 'missing'),
      onLayer('hidden-style', 'layer-1', 'hidden'),
      onLayer('layer-hidden-style', 'hidden-style'),
      onLayer('override', 'hidden-style', 'solid'),
    ];
    const allLayers = [
      layer('layer-1'),
      layer('hidden', false),
      layer('locked', true, true),
      layer('hidden-style', true, false, 'hidden'),
    ];
    expect(select(entities, square, null, allLayers)).toEqual([
      'visible',
      'override',
    ]);
    expect(
      select(entities, square, (entity) => entity.id === 'override', allLayers),
    ).toEqual(['override']);
  });

  it('uses exact curve enclosure rather than bounds corners', () => {
    // This circle is tangent to all three triangle sides and therefore exactly
    // enclosed, but its top two bounding-box corners lie outside the triangle.
    const radius = 10 / (1 + Math.sqrt(5));
    const inscribed: GeometryEntityData = {
      id: 'inscribed-circle',
      type: 'circle',
      layerId: 'layer-1',
      center: { x: 5, y: radius },
      radius,
    };
    expect(
      select(
        [inscribed],
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 5, y: 10 },
        ],
      ),
    ).toEqual(['inscribed-circle']);

    // Conversely all four bounds corners are in the arms/bottom of this concave
    // polygon although the top of the circle protrudes into the central notch.
    const protruding: GeometryEntityData = {
      id: 'protruding-circle',
      type: 'circle',
      layerId: 'layer-1',
      center: { x: 5, y: 3 },
      radius: 1.5,
    };
    const concave = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(select([protruding], concave)).toEqual([]);
  });

  it('checks only the actual sweep of an arc', () => {
    const concave = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    const arc = (
      id: string,
      startAngle: number,
      endAngle: number,
      counterClockwise = true,
    ): GeometryEntityData => ({
      id,
      type: 'arc',
      layerId: 'layer-1',
      center: { x: 5, y: 3 },
      radius: 1.5,
      startAngle,
      endAngle,
      counterClockwise,
    });
    expect(
      select(
        [
          arc('bottom', Math.PI, Math.PI * 2),
          arc('top', 0, Math.PI),
          arc('bottom-cw', 0, -Math.PI, false),
          arc('top-cw', Math.PI, 0, false),
        ],
        concave,
      ),
    ).toEqual(['bottom', 'bottom-cw']);
  });

  it('handles valid sub-epsilon radii without ignoring a long ellipse axis', () => {
    const tinyCircle: GeometryEntityData = {
      id: 'tiny-circle',
      type: 'circle',
      layerId: 'layer-1',
      center: { x: 5, y: 5 },
      radius: 1e-10,
    };
    const tinyArc: GeometryEntityData = {
      id: 'tiny-arc',
      type: 'arc',
      layerId: 'layer-1',
      center: { x: 5, y: 5 },
      radius: 1e-10,
      startAngle: 0,
      endAngle: Math.PI / 2,
    };
    const ellipse = (id: string, radiusY: number): GeometryEntityData => ({
      id,
      type: 'ellipse',
      layerId: 'layer-1',
      center: { x: 5, y: 5 },
      radiusX: 1e-10,
      radiusY,
    });
    expect(
      select([
        tinyCircle,
        tinyArc,
        ellipse('tiny-ellipse', 1e-10),
        ellipse('skinny-inside', 4),
        ellipse('skinny-outside', 6),
      ]),
    ).toEqual(['tiny-circle', 'tiny-arc', 'tiny-ellipse', 'skinny-inside']);
  });

  it('checks rotated ellipse enclosure in normalized local coordinates', () => {
    // Affine x-scaling of the inscribed-circle case above, then a rotation of
    // the complete configuration: the ellipse stays tangent to all three sides.
    const radius = 10 / (1 + Math.sqrt(5));
    const rotation = Math.PI / 7;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const rotatePoint = (p: { x: number; y: number }) => ({
      x: p.x * cos - p.y * sin,
      y: p.x * sin + p.y * cos,
    });
    const ellipse: GeometryEntityData = {
      id: 'inscribed-ellipse',
      type: 'ellipse',
      layerId: 'layer-1',
      center: rotatePoint({ x: 10, y: radius }),
      radiusX: radius * 2,
      radiusY: radius,
      rotation,
    };
    expect(
      select(
        [ellipse],
        [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 10, y: 10 },
        ].map(rotatePoint),
      ),
    ).toEqual(['inscribed-ellipse']);
  });
});

describe('hatchesEnclosedByPolygon', () => {
  const polygon = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const layer = (
    id: string,
    visible = true,
    locked = false,
    lineStyle: LineStyle = 'solid',
  ): LayerData => ({
    id,
    name: id,
    color: '#000000',
    lineWidth: 1,
    lineStyle,
    visible,
    locked,
  });
  const box = (
    id: string,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    layerId = 'layer-1',
  ): GeometryEntityData => ({
    id,
    type: 'polyline',
    layerId,
    closed: true,
    vertices: [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ],
  });
  const circle = (
    id: string,
    center: { x: number; y: number },
    radius: number,
  ): GeometryEntityData => ({
    id,
    type: 'circle',
    layerId: 'layer-1',
    center,
    radius,
  });
  const hatch = (
    id: string,
    boundaries: string[],
    layerId = 'layer-1',
    overrides: Partial<HatchEntityData> = {},
  ): HatchEntityData => ({
    id,
    type: 'hatch',
    kind: 'pattern',
    pattern: 'lines-45',
    spacing: 2,
    angle: Math.PI / 4,
    layerId,
    boundaries,
    ...overrides,
  });
  const makeDocument = (
    entities: GeometryEntityData[],
    hatches: HatchEntityData[],
    layers: LayerData[] = [layer('layer-1')],
  ): ScattoCadDocument => ({
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: layers[0]!.id,
    layers,
    entities,
    dimensions: [],
    hatches,
  });
  const select = (
    document: ScattoCadDocument,
    fence = polygon,
    predicate: ((hatch: HatchEntityData) => boolean) | null = null,
  ) =>
    hatchesEnclosedByPolygon(
      document.hatches ?? [],
      document,
      fence,
      predicate,
    );

  it('selects complete enclosures in document order and rejects partial ones', () => {
    const document = makeDocument(
      [
        box('inside-a', 1, 1, 2, 2),
        box('inside-b', 3, 3, 4, 4),
        box('partial', 8, 8, 12, 12),
      ],
      [
        hatch('second', ['inside-b']),
        hatch('partial', ['partial']),
        hatch('first', ['inside-a']),
      ],
    );
    expect(select(document)).toEqual(['second', 'first']);
  });

  it('checks every segment against concave polygon notches', () => {
    const concave = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    const document = makeDocument(
      [
        box('left-arm', 1, 5, 2, 6),
        box('notch', 4.5, 5, 5.5, 6),
        box('bottom', 1, 1, 9, 2),
        box('crosses-notch', 3, 5, 7, 6),
      ],
      [
        hatch('left-arm', ['left-arm']),
        hatch('notch', ['notch']),
        hatch('bottom', ['bottom']),
        hatch('crosses-notch', ['crosses-notch']),
      ],
    );
    expect(select(document, concave)).toEqual(['left-arm', 'bottom']);
  });

  it('counts the polygon edge as inside', () => {
    const boundary: GeometryEntityData = {
      id: 'edge',
      type: 'rectangle',
      layerId: 'layer-1',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    const document = makeDocument([boundary], [hatch('edge-hatch', ['edge'])]);
    expect(select(document)).toEqual(['edge-hatch']);
  });

  it('uses exact circle enclosure rather than a 64-segment approximation', () => {
    const radius = 10 / (1 + Math.sqrt(5));
    const inscribed = makeDocument(
      [circle('inscribed', { x: 5, y: radius }, radius)],
      [hatch('inscribed-hatch', ['inscribed'])],
    );
    expect(
      select(inscribed, [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 5, y: 10 },
      ]),
    ).toEqual(['inscribed-hatch']);

    // The actual unit circle protrudes through this edge at angle PI/64.
    // All 64 approximation vertices are inside or on the edge, so an
    // approximation-based selection would incorrectly accept the hatch.
    const theta = Math.PI / 64;
    const normal = { x: Math.cos(theta), y: Math.sin(theta) };
    const tangent = { x: -Math.sin(theta), y: Math.cos(theta) };
    const at = (u: number, v: number) => ({
      x: u * normal.x + v * tangent.x,
      y: u * normal.y + v * tangent.y,
    });
    const edge = Math.cos(theta);
    const approximatedInside = makeDocument(
      [circle('circle', { x: 0, y: 0 }, 1)],
      [hatch('circle-hatch', ['circle'])],
    );
    expect(
      select(approximatedInside, [
        at(-10, -10),
        at(edge, -10),
        at(edge, 10),
        at(-10, 10),
      ]),
    ).toEqual([]);
  });

  it('requires every boundary, including holes, to be enclosed', () => {
    const document = makeDocument(
      [
        box('outer', 1, 1, 9, 9),
        box('hole', 4, 4, 6, 6),
        box('outside', 20, 20, 21, 21),
      ],
      [
        hatch('with-hole', ['outer', 'hole']),
        hatch('with-outside-boundary', ['outer', 'outside']),
      ],
    );
    expect(select(document)).toEqual(['with-hole']);
  });

  it('rejects missing, empty and invalid boundaries', () => {
    const open = { ...box('open', 1, 1, 2, 2), closed: false };
    const line: GeometryEntityData = {
      id: 'line',
      type: 'line',
      layerId: 'layer-1',
      start: { x: 1, y: 1 },
      end: { x: 2, y: 2 },
    };
    const document = makeDocument(
      [box('valid', 1, 1, 2, 2), open, line],
      [
        hatch('missing', ['gone']),
        hatch('open', ['open']),
        hatch('line', ['line']),
        hatch('empty', []),
        hatch('valid', ['valid']),
      ],
    );
    expect(select(document)).toEqual(['valid']);
    expect(select(document, [])).toEqual([]);
  });

  it('filters the hatch itself but not its boundary selectability', () => {
    const layers = [
      layer('visible'),
      layer('hidden', false),
      layer('locked', true, true),
      layer('hidden-style', true, false, 'hidden'),
      layer('boundary', true, true),
    ];
    const document = makeDocument(
      [box('boundary', 1, 1, 9, 9, 'boundary')],
      [
        hatch('locked-hatch', ['boundary'], 'visible', { locked: true }),
        hatch('hidden-layer', ['boundary'], 'hidden'),
        hatch('locked-layer', ['boundary'], 'locked'),
        hatch('hidden-style', ['boundary'], 'hidden-style'),
        hatch('hidden-override', ['boundary'], 'visible', {
          lineStyle: 'hidden',
        }),
        hatch('masked', ['boundary'], 'visible'),
      ],
      layers,
    );
    expect(select(document)).toEqual(['locked-hatch', 'masked']);
    expect(select(document, polygon, (item) => item.id === 'masked')).toEqual([
      'masked',
    ]);
  });
});

describe('arcEnclosedByPolygon', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ];

  it('treats a 0..2π arc as a full circle', () => {
    // Balloon frames resolve startAngle 0, endAngle 2π.
    expect(
      arcEnclosedByPolygon({ x: 10, y: 10 }, 5, 0, Math.PI * 2, square),
    ).toBe(true);
    // A polygon edge cutting the circle still rejects it.
    expect(
      arcEnclosedByPolygon({ x: 10, y: 10 }, 5, 0, Math.PI * 2, [
        { x: 0, y: 0 },
        { x: 12, y: 0 },
        { x: 12, y: 20 },
        { x: 0, y: 20 },
      ]),
    ).toBe(false);
  });

  it('keeps the exact sweep check for partial arcs', () => {
    // Quarter arc in the lower right of the circle stays inside.
    expect(
      arcEnclosedByPolygon({ x: 10, y: 10 }, 5, 0, Math.PI / 2, square),
    ).toBe(true);
    // The same radius around a center near the polygon corner, sweeping
    // towards the outside, leaves the polygon.
    expect(
      arcEnclosedByPolygon(
        { x: 1, y: 1 },
        5,
        Math.PI,
        (3 * Math.PI) / 2,
        square,
      ),
    ).toBe(false);
  });
});
