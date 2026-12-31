import { describe, expect, it } from 'vitest';
import type { GeometryEntityData, LayerData } from '../storage/DocumentSchema';
import { validHatchBoundaryIds } from './hatch';
import { traceBoundaryLoop } from './tracer';

const layers: LayerData[] = [
  {
    id: 'layer-0',
    name: 'Layer 0',
    color: '#000000',
    lineWidth: 1,
    lineStyle: 'solid',
    visible: true,
    locked: false,
  },
];

const trace = (
  entities: GeometryEntityData[],
  hitEntityId: string,
  clickPoint: { x: number; y: number },
) => traceBoundaryLoop(entities, layers, hitEntityId, clickPoint);

const line = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): GeometryEntityData => ({
  id,
  type: 'line',
  layerId: 'layer-0',
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
});

/** Four lines forming a square from (0,0) to (10,10), counterclockwise. */
const squareLines = (prefix: string, min: number, max: number) => [
  line(`${prefix}-bottom`, min, min, max, min),
  line(`${prefix}-right`, max, min, max, max),
  line(`${prefix}-top`, max, max, min, max),
  line(`${prefix}-left`, min, max, min, min),
];

describe('traceBoundaryLoop', () => {
  it('traces a simple square from inside and outside clicks', () => {
    const entities = squareLines('s', 0, 10);
    const inside = trace(entities, 's-bottom', { x: 5, y: 1 });
    expect(inside?.sort()).toEqual(
      ['s-bottom', 's-left', 's-right', 's-top'].sort(),
    );
    const outside = trace(entities, 's-bottom', { x: 5, y: -1 });
    expect(outside?.sort()).toEqual(
      ['s-bottom', 's-left', 's-right', 's-top'].sort(),
    );
  });

  it('selects the inner loop of two overlapping squares', () => {
    // Square A: 0..10, square B: 5..15. The overlap region is 5..10.
    const entities = [...squareLines('a', 0, 10), ...squareLines('b', 5, 15)];
    // Click on A's right edge (x=10) from inside the overlap (x slightly < 10
    // is inside A but the overlap's right boundary is A's right edge).
    const inner = trace(entities, 'a-right', { x: 9, y: 7 });
    expect(inner).not.toBeNull();
    // The inner loop of the overlap consists of parts of both squares.
    expect(inner!.length).toBeGreaterThanOrEqual(2);
    // Click on A's bottom edge from below (outside both squares).
    const outer = trace(entities, 'a-bottom', { x: 2, y: -1 });
    expect(outer).not.toBeNull();
    expect(outer!.length).toBeGreaterThan(inner!.length);
  });

  it('returns whole entity ids when the face uses only part of a line', () => {
    const entities = [
      line('bottom', -5, 0, 10, 0),
      line('right', 10, 0, 10, 10),
      line('top', 10, 10, 0, 10),
      line('left', 0, 10, 0, 0),
    ];
    const result = trace(entities, 'bottom', { x: 5, y: 1 });
    expect(result?.sort()).toEqual(['bottom', 'left', 'right', 'top'].sort());
    expect(validHatchBoundaryIds(result!, entities)).toBe(false);
  });

  it('returns null for an open chain', () => {
    const entities = [
      line('l1', 0, 0, 10, 0),
      line('l2', 10, 0, 10, 10),
      line('l3', 10, 10, 0, 10),
    ];
    expect(trace(entities, 'l1', { x: 5, y: 1 })).toBeNull();
  });

  it('traces a rectangle entity as its own loop', () => {
    const rectangle: GeometryEntityData = {
      id: 'rect',
      type: 'rectangle',
      layerId: 'layer-0',
      origin: { x: 0, y: 0 },
      width: 10,
      height: 10,
    };
    expect(trace([rectangle], 'rect', { x: 5, y: 1 })).toEqual(['rect']);
  });

  it('traces a closed polyline as its own loop', () => {
    const polyline: GeometryEntityData = {
      id: 'poly',
      type: 'polyline',
      layerId: 'layer-0',
      closed: true,
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
    };
    expect(trace([polyline], 'poly', { x: 5, y: 1 })).toEqual(['poly']);
  });

  it('accepts whole circles and ellipses as closed boundaries', () => {
    const circle: GeometryEntityData = {
      id: 'circle',
      type: 'circle',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 10,
    };
    const ellipse: GeometryEntityData = {
      id: 'ellipse',
      type: 'ellipse',
      layerId: 'layer-0',
      center: { x: 20, y: 0 },
      radiusX: 10,
      radiusY: 5,
      rotation: 0,
    };
    expect(trace([circle], 'circle', { x: 10, y: 0 })).toEqual(['circle']);
    expect(trace([ellipse], 'ellipse', { x: 30, y: 0 })).toEqual(['ellipse']);
    expect(
      trace([{ ...circle, radius: 0 }], 'circle', { x: 0, y: 0 }),
    ).toBeNull();
    expect(
      trace([{ ...ellipse, radiusY: 0 }], 'ellipse', { x: 20, y: 0 }),
    ).toBeNull();
  });

  it('ignores dangling tails when the loop closes first', () => {
    const entities = [...squareLines('s', 0, 10), line('tail', 10, 0, 20, 0)];
    const inside = trace(entities, 's-bottom', { x: 5, y: 1 });
    expect(inside?.sort()).toEqual(
      ['s-bottom', 's-left', 's-right', 's-top'].sort(),
    );
    const outside = trace(entities, 's-bottom', { x: 5, y: -1 });
    expect(outside).not.toBeNull();
    expect(outside).not.toContain('tail');
  });

  it('connects through T-junctions', () => {
    // Square with a line ending on the middle of its bottom edge.
    const entities = [...squareLines('s', 0, 10), line('tee', 5, -5, 5, 0)];
    const result = trace(entities, 's-bottom', { x: 2, y: 1 });
    expect(result?.sort()).toEqual(
      ['s-bottom', 's-left', 's-right', 's-top'].sort(),
    );
  });

  it('returns null when the hit entity is not part of the network', () => {
    const entities = squareLines('s', 0, 10);
    expect(trace(entities, 'missing', { x: 5, y: 1 })).toBeNull();
  });

  it('traces the same cell loop on a grid of many crossing lines', () => {
    // 21 vertical + 21 horizontal lines crossing at 441 interior points.
    const entities: GeometryEntityData[] = [];
    for (let k = 0; k <= 20; k++) {
      entities.push(line(`v${k}`, k, -5, k, 25));
      entities.push(line(`h${k}`, -5, k, 25, k));
    }
    // Click just above h2 inside the cell [2,3]x[2,3]: the traced face is
    // bounded by h2 (bottom), v3 (right), h3 (top) and v2 (left).
    const result = trace(entities, 'h2', { x: 2.5, y: 2.3 });
    expect(result?.sort()).toEqual(['h2', 'h3', 'v2', 'v3'].sort());
  });
});
