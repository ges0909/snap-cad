import { describe, expect, it } from 'vitest';
import {
  dimensionsWithTargets,
  hatchesWithBoundaries,
  remapChangedPolylineAnchors,
  remapDimensionsForPolylineChamfer,
  remapDimensionsForSplit,
} from './integrity';
import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  LineEntityData,
  PolylineEntityData,
} from '../storage/DocumentSchema';

const line = (id: string): LineEntityData => ({
  id,
  type: 'line',
  layerId: 'layer',
  start: { x: 0, y: 0 },
  end: { x: 1, y: 0 },
});
const closedPolyline = (id: string): PolylineEntityData => ({
  id,
  type: 'polyline',
  layerId: 'layer',
  vertices: [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ],
  closed: true,
});
const hatch = (id: string, boundaries: string[]): HatchEntityData => ({
  id,
  type: 'hatch',
  kind: 'pattern',
  pattern: 'lines-45',
  spacing: 2,
  angle: 0,
  layerId: 'layer',
  boundaries,
});
const anchor = (entityId: string) => ({
  entityId,
  anchorType: 'endpoint_start' as const,
  fallbackPoint: { x: 0, y: 0 },
});

describe('hatchesWithBoundaries', () => {
  it('keeps only hatches whose boundaries all exist as closed loops', () => {
    const hatches = [
      hatch('a', ['p1']),
      hatch('b', ['p1', 'gone']),
      // A line cannot bound a hatch: no closed loop.
      hatch('c', ['l1']),
      // An opened boundary (trimmed rectangle turned into an open chain)
      // no longer bounds anything: the hatch is pruned, not left invisible.
      hatch('d', ['open']),
    ];
    const open: PolylineEntityData = {
      ...closedPolyline('open'),
      closed: false,
    };
    expect(
      hatchesWithBoundaries(hatches, [
        closedPolyline('p1'),
        line('l1'),
        open,
      ]).map((h) => h.id),
    ).toEqual(['a']);
  });
});

describe('dimensionsWithTargets', () => {
  it('drops radial and angular dimensions without targets, keeps linear and aligned', () => {
    const dimensions: DimensionEntityData[] = [
      {
        id: 'linear',
        type: 'dimension_linear',
        layerId: 'layer',
        orientation: 'horizontal',
        anchor1: anchor('gone'),
        anchor2: anchor('gone'),
        offsetDistance: 1,
      },
      {
        id: 'aligned',
        type: 'dimension_aligned',
        layerId: 'layer',
        anchor1: anchor('gone'),
        anchor2: anchor('gone'),
        offsetDistance: 1,
      },
      {
        id: 'radial-kept',
        type: 'dimension_radial',
        layerId: 'layer',
        mode: 'radius',
        targetEntityId: 'l1',
        leaderAngle: 0,
        leaderLength: 1,
      },
      {
        id: 'radial-dropped',
        type: 'dimension_radial',
        layerId: 'layer',
        mode: 'radius',
        targetEntityId: 'gone',
        leaderAngle: 0,
        leaderLength: 1,
      },
      {
        id: 'arc-length-kept',
        type: 'dimension_arcLength',
        layerId: 'layer',
        targetEntityId: 'l1',
        arcOffset: 1,
      },
      {
        id: 'arc-length-dropped',
        type: 'dimension_arcLength',
        layerId: 'layer',
        targetEntityId: 'gone',
        arcOffset: 1,
      },
      {
        id: 'angular-kept',
        type: 'dimension_angular',
        layerId: 'layer',
        line1EntityId: 'l1',
        line2EntityId: 'l2',
        arcRadius: 1,
      },
      {
        id: 'angular-dropped',
        type: 'dimension_angular',
        layerId: 'layer',
        line1EntityId: 'l1',
        line2EntityId: 'gone',
        arcRadius: 1,
      },
    ];
    expect(
      dimensionsWithTargets(dimensions, [line('l1'), line('l2')]).map(
        (dimension) => dimension.id,
      ),
    ).toEqual([
      'linear',
      'aligned',
      'radial-kept',
      'arc-length-kept',
      'angular-kept',
    ]);
  });
});

describe('dimensionsWithTargets for deleted geometry', () => {
  it('freezes anchors of deleted entities at their last position', () => {
    // The line was moved after the dimension was created: the stored fallback is stale.
    const moved: GeometryEntityData = {
      id: 'l1',
      type: 'line',
      layerId: 'layer',
      start: { x: 100, y: 0 },
      end: { x: 110, y: 0 },
    };
    const dimension: DimensionEntityData = {
      id: 'linear',
      type: 'dimension_linear',
      layerId: 'layer',
      orientation: 'horizontal',
      anchor1: { ...anchor('l1'), anchorType: 'endpoint_start' },
      anchor2: { ...anchor('l1'), anchorType: 'endpoint_end' },
      offsetDistance: 1,
    };
    const [kept] = dimensionsWithTargets([dimension], [], [moved]);
    expect(kept).toMatchObject({
      anchor1: { entityId: '', fallbackPoint: { x: 100, y: 0 } },
      anchor2: { entityId: '', fallbackPoint: { x: 110, y: 0 } },
    });
    // Untouched dimensions stay the same object.
    expect(dimensionsWithTargets([dimension], [moved], [moved])[0]).toBe(
      dimension,
    );
  });
});

describe('remapDimensionsForSplit', () => {
  const original: LineEntityData = {
    ...line('old'),
    end: { x: 10, y: 0 },
  };
  const fragments: GeometryEntityData[] = [
    { ...original, id: 'left', end: { x: 4, y: 0 } },
    { ...original, id: 'right', start: { x: 4, y: 0 } },
  ];

  it('remaps line endpoints to the fragments containing them', () => {
    const dimension: DimensionEntityData = {
      id: 'linear',
      type: 'dimension_linear',
      layerId: 'layer',
      orientation: 'horizontal',
      anchor1: anchor('old'),
      anchor2: { ...anchor('old'), anchorType: 'endpoint_end' },
      offsetDistance: 1,
    };
    const [result] = remapDimensionsForSplit([dimension], original, fragments);
    expect(result).toMatchObject({
      anchor1: { entityId: 'left', anchorType: 'endpoint_start' },
      anchor2: { entityId: 'right', anchorType: 'endpoint_end' },
    });
  });

  it('keeps radial dimensions on the fragment containing the leader', () => {
    const arc: GeometryEntityData = {
      id: 'arc',
      type: 'arc',
      layerId: 'layer',
      center: { x: 0, y: 0 },
      radius: 5,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    const arcFragments: GeometryEntityData[] = [
      { ...arc, id: 'arc-left', endAngle: Math.PI / 4 },
      { ...arc, id: 'arc-right', startAngle: Math.PI / 4 },
    ];
    const dimension: DimensionEntityData = {
      id: 'radial',
      type: 'dimension_radial',
      layerId: 'layer',
      mode: 'radius',
      targetEntityId: 'arc',
      leaderAngle: Math.PI / 3,
      leaderLength: 1,
    };
    const [result] = remapDimensionsForSplit([dimension], arc, arcFragments);
    expect(result).toMatchObject({ targetEntityId: 'arc-right' });
  });

  it('keeps angular dimensions linked to a collinear fragment', () => {
    const dimension: DimensionEntityData = {
      id: 'angular',
      type: 'dimension_angular',
      layerId: 'layer',
      line1EntityId: 'old',
      line2EntityId: 'other',
      arcRadius: 2,
    };
    const [result] = remapDimensionsForSplit([dimension], original, fragments);
    expect(result).toMatchObject({
      line1EntityId: 'right',
      line2EntityId: 'other',
    });
  });

  it('remaps polyline vertex indices and freezes ambiguous midpoints', () => {
    const polyline: PolylineEntityData = {
      id: 'poly',
      type: 'polyline',
      layerId: 'layer',
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 20, y: 10 },
      ],
      closed: false,
    };
    const polyFragments: GeometryEntityData[] = [
      { ...polyline, id: 'poly-left', vertices: polyline.vertices.slice(0, 2) },
      { ...polyline, id: 'poly-right', vertices: polyline.vertices.slice(1) },
    ];
    const vertexDimension: DimensionEntityData = {
      id: 'vertex',
      type: 'dimension_aligned',
      layerId: 'layer',
      anchor1: {
        ...anchor('poly'),
        anchorType: 'vertex',
        vertexIndex: 2,
      },
      anchor2: { ...anchor('poly'), anchorType: 'vertex', vertexIndex: 0 },
      offsetDistance: 1,
    };
    const [vertexResult] = remapDimensionsForSplit(
      [vertexDimension],
      polyline,
      polyFragments,
    );
    expect(vertexResult).toMatchObject({
      anchor1: { entityId: 'poly-right', vertexIndex: 1 },
      anchor2: { entityId: 'poly-left', vertexIndex: 0 },
    });

    const midpointDimension: DimensionEntityData = {
      id: 'midpoint',
      type: 'dimension_aligned',
      layerId: 'layer',
      anchor1: { ...anchor('old'), anchorType: 'midpoint' },
      anchor2: { ...anchor('old'), anchorType: 'endpoint_end' },
      offsetDistance: 1,
    };
    const [midpointResult] = remapDimensionsForSplit(
      [midpointDimension],
      original,
      fragments,
    );
    expect(midpointResult).toMatchObject({
      anchor1: { entityId: '', fallbackPoint: { x: 5, y: 0 } },
      anchor2: { entityId: 'right' },
    });
  });

  it('remaps rectangle corner anchors to edge line endpoints when the rectangle dissolves', () => {
    const rectangle: GeometryEntityData = {
      id: 'rect',
      type: 'rectangle',
      layerId: 'layer',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    const edges: GeometryEntityData[] = [
      {
        id: 'e0',
        type: 'line',
        layerId: 'layer',
        start: { x: 0, y: 0 },
        end: { x: 10, y: 0 },
      },
      {
        id: 'e1',
        type: 'line',
        layerId: 'layer',
        start: { x: 10, y: 0 },
        end: { x: 10, y: 10 },
      },
      {
        id: 'e2',
        type: 'line',
        layerId: 'layer',
        start: { x: 10, y: 10 },
        end: { x: 0, y: 10 },
      },
      {
        id: 'e3',
        type: 'line',
        layerId: 'layer',
        start: { x: 0, y: 10 },
        end: { x: 0, y: 0 },
      },
    ];
    const cornerAnchor = (cornerIndex: number) => ({
      entityId: 'rect',
      anchorType: 'corner' as const,
      cornerIndex,
      fallbackPoint: { x: 0, y: 0 },
    });
    const dimension: DimensionEntityData = {
      id: 'linear',
      type: 'dimension_linear',
      layerId: 'layer',
      orientation: 'horizontal',
      anchor1: cornerAnchor(1),
      anchor2: cornerAnchor(0),
      offsetDistance: 1,
    };
    const [result] = remapDimensionsForSplit([dimension], rectangle, edges);
    expect(result).toMatchObject({
      anchor1: { entityId: 'e0', anchorType: 'endpoint_end' },
      anchor2: { entityId: 'e0', anchorType: 'endpoint_start' },
    });

    // A chamfered corner no longer exists on any edge: the anchor freezes.
    const chamfered = edges.map((edge) =>
      edge.id === 'e0'
        ? { ...edge, end: { x: 9, y: 0 } }
        : edge.id === 'e1'
          ? { ...edge, start: { x: 10, y: 1 } }
          : edge,
    );
    const [frozen] = remapDimensionsForSplit([dimension], rectangle, chamfered);
    expect(frozen).toMatchObject({
      anchor1: { entityId: '', fallbackPoint: { x: 10, y: 0 } },
      anchor2: { entityId: 'e0', anchorType: 'endpoint_start' },
    });
  });
});

describe('remapDimensionsForPolylineChamfer', () => {
  const original: PolylineEntityData = {
    id: 'poly',
    type: 'polyline',
    layerId: 'layer',
    vertices: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ],
    closed: false,
  };
  // Vertex 1 chamfered with distance 2: (10,0) became (8,0) and (10,2).
  const updated: PolylineEntityData = {
    ...original,
    vertices: [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 10, y: 2 },
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ],
  };
  const vertexAnchor = (vertexIndex: number) => ({
    entityId: 'poly',
    anchorType: 'vertex' as const,
    vertexIndex,
    fallbackPoint: { x: 0, y: 0 },
  });
  const segmentAnchor = (segmentIndex: number) => ({
    entityId: 'poly',
    anchorType: 'midpoint' as const,
    segmentIndex,
    fallbackPoint: { x: 0, y: 0 },
  });
  const dimension = (
    anchor1: DimensionAnchorRef,
    anchor2: DimensionAnchorRef,
  ): DimensionEntityData => ({
    id: 'd',
    type: 'dimension_aligned',
    layerId: 'layer',
    anchor1,
    anchor2,
    offsetDistance: 1,
  });

  it('shifts vertex and segment indices after the chamfered corner', () => {
    const [result] = remapDimensionsForPolylineChamfer(
      [dimension(vertexAnchor(2), segmentAnchor(2))],
      original,
      updated,
    );
    // V[2] = (10,10) is now index 3; segment 2 = [(10,10),(20,10)] is now index 3.
    expect(result).toMatchObject({
      anchor1: { entityId: 'poly', vertexIndex: 3 },
      anchor2: { entityId: 'poly', segmentIndex: 3 },
    });
  });

  it('freezes anchors whose point was removed by the chamfer', () => {
    const [result] = remapDimensionsForPolylineChamfer(
      [dimension(vertexAnchor(1), segmentAnchor(0))],
      original,
      updated,
    );
    // The corner (10,0) is gone; segment 0's midpoint moved from (5,0) to (4,0).
    expect(result).toMatchObject({
      anchor1: { entityId: '', fallbackPoint: { x: 10, y: 0 } },
      anchor2: { entityId: '', fallbackPoint: { x: 5, y: 0 } },
    });
  });

  it('keeps anchors before the chamfered corner unchanged', () => {
    const [result] = remapDimensionsForPolylineChamfer(
      [dimension(vertexAnchor(0), vertexAnchor(0))],
      original,
      updated,
    );
    expect(result).toMatchObject({
      anchor1: { entityId: 'poly', vertexIndex: 0 },
      anchor2: { entityId: 'poly', vertexIndex: 0 },
    });
  });
});

describe('remapChangedPolylineAnchors', () => {
  const vertexAnchor = (entityId: string, vertexIndex: number) => ({
    entityId,
    anchorType: 'vertex' as const,
    vertexIndex,
    fallbackPoint: { x: 0, y: 0 },
  });
  const dimension = (
    anchor1: DimensionAnchorRef,
    anchor2: DimensionAnchorRef,
  ): DimensionEntityData => ({
    id: 'd',
    type: 'dimension_aligned',
    layerId: 'layer',
    anchor1,
    anchor2,
    offsetDistance: 1,
  });
  const wall = (id: string, xs: number[]): PolylineEntityData => ({
    id,
    type: 'polyline',
    layerId: 'layer',
    vertices: [
      { x: xs[0]!, y: 0 },
      { x: xs[1]!, y: 0 },
      { x: xs[1]!, y: 10 },
      { x: xs[0]!, y: 10 },
    ],
    closed: true,
    wallThickness: 10,
  });

  it('follows surviving vertices and freezes removed ones after a split', () => {
    // Wall split at x=30; the larger (right) piece keeps the id.
    const before = [wall('w', [0, 100])];
    const after = [wall('w', [30, 100])];
    const [result] = remapChangedPolylineAnchors(
      [dimension(vertexAnchor('w', 1), vertexAnchor('w', 0))],
      before,
      after,
    );
    // (100,0) survives at index 1; the old start corner (0,0) is gone.
    expect(result).toMatchObject({
      anchor1: { entityId: 'w', vertexIndex: 1 },
      anchor2: { entityId: '', fallbackPoint: { x: 0, y: 0 } },
    });
  });

  it('follows surviving vertices and freezes absorbed ends after a merge', () => {
    // Wall extended at its start from x=100 to x=0, keeping the id.
    const before = [wall('w', [100, 200])];
    const after = [wall('w', [0, 200])];
    const [result] = remapChangedPolylineAnchors(
      [dimension(vertexAnchor('w', 1), vertexAnchor('w', 0))],
      before,
      after,
    );
    // (200,0) survives at index 1; the absorbed corner (100,0) freezes.
    expect(result).toMatchObject({
      anchor1: { entityId: 'w', vertexIndex: 1 },
      anchor2: { entityId: '', fallbackPoint: { x: 100, y: 0 } },
    });
  });

  it('leaves dimensions untouched when no polyline changed vertices', () => {
    const before = [wall('w', [0, 100])];
    const dimensions = [dimension(vertexAnchor('w', 0), vertexAnchor('w', 1))];
    const result = remapChangedPolylineAnchors(dimensions, before, [
      wall('w', [0, 100]),
      wall('fresh', [0, 50]),
    ]);
    expect(result[0]).toBe(dimensions[0]);
  });
});
