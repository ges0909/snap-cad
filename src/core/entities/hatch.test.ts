import { describe, expect, it } from 'vitest';
import {
  boundaryLoop,
  closedBoundaryIds,
  hatchLoops,
  hatchSegments,
  HATCH_PATTERNS,
} from './hatch';
import type { SnapCadDocument } from '../storage/DocumentSchema';

const square = (id: string, min: number, max: number) => ({
  id,
  type: 'polyline' as const,
  layerId: 'layer-0',
  closed: true,
  vertices: [
    { x: min, y: min },
    { x: max, y: min },
    { x: max, y: max },
    { x: min, y: max },
  ],
});

describe('boundaryLoop', () => {
  it('accepts closed polylines, rectangles and circles', () => {
    expect(boundaryLoop(square('sq', 0, 10))).toHaveLength(4);
    expect(
      boundaryLoop({
        id: 'r',
        type: 'rectangle',
        layerId: 'layer-0',
        origin: { x: 0, y: 0 },
        width: 10,
        height: 5,
      }),
    ).toHaveLength(4);
    expect(
      boundaryLoop({
        id: 'c',
        type: 'circle',
        layerId: 'layer-0',
        center: { x: 0, y: 0 },
        radius: 5,
      }),
    ).toHaveLength(64);
  });

  it('rejects open or unsupported entities', () => {
    expect(
      boundaryLoop({ ...square('open', 0, 10), closed: false }),
    ).toBeNull();
    expect(
      boundaryLoop({
        id: 'l',
        type: 'line',
        layerId: 'layer-0',
        start: { x: 0, y: 0 },
        end: { x: 1, y: 1 },
      }),
    ).toBeNull();
  });
});

describe('hatchSegments', () => {
  it('clips horizontal lines to a square loop', () => {
    const segments = hatchSegments([square('sq', 0, 10).vertices], 2, 0);
    expect(segments).toHaveLength(5);
    expect(segments[0]).toEqual({
      start: { x: 0, y: 0 },
      end: { x: 10, y: 0 },
    });
  });

  it('excludes holes using the even-odd rule', () => {
    const loops = [
      square('outer', 0, 10).vertices,
      square('inner', 4, 6).vertices,
    ];
    const atY4 = hatchSegments(loops, 2, 0).filter(
      (segment) => segment.start.y === 4 && segment.end.y === 4,
    );
    expect(atY4).toHaveLength(2);
    expect(atY4[0]).toEqual({ start: { x: 0, y: 4 }, end: { x: 4, y: 4 } });
    expect(atY4[1]).toEqual({ start: { x: 6, y: 4 }, end: { x: 10, y: 4 } });
  });

  it('bounds scans for extremely small spacing', () => {
    const segments = hatchSegments(
      [square('sq', 0, 10).vertices],
      Number.MIN_VALUE,
      0,
    );
    expect(segments.length).toBeGreaterThan(0);
    expect(segments.length).toBeLessThanOrEqual(10_000);
  });

  it('adds a second line family for crosshatch patterns', () => {
    const loops = [square('sq', 0, 10).vertices];
    expect(hatchSegments(loops, 2, Math.PI / 4, true).length).toBeGreaterThan(
      hatchSegments(loops, 2, Math.PI / 4, false).length,
    );
  });
});

describe('hatchLoops and patterns', () => {
  it('resolves loops from boundary entities and skips missing ones', () => {
    const document: SnapCadDocument = {
      format: 'snapcad',
      version: 1,
      units: 'mm',
      precision: 2,
      activeLayerId: 'layer-0',
      layers: [
        {
          id: 'layer-0',
          name: 'Layer 0',
          color: '#e2e8f0',
          lineWidth: 1,
          lineStyle: 'solid',
          visible: true,
          locked: false,
        },
      ],
      entities: [square('sq', 0, 10)],
      dimensions: [],
      hatches: [
        {
          id: 'h',
          type: 'hatch',
          kind: 'pattern',
          pattern: 'lines-45',
          spacing: 2,
          angle: Math.PI / 4,
          layerId: 'layer-0',
          boundaries: ['sq', 'missing'],
        },
      ],
    };
    expect(hatchLoops(document, document.hatches![0]!)).toHaveLength(1);
  });

  it('provides built-in patterns', () => {
    expect(HATCH_PATTERNS.length).toBeGreaterThan(0);
    for (const pattern of HATCH_PATTERNS) {
      expect(pattern.id).toBeTruthy();
      expect(pattern.spacing).toBeGreaterThan(0);
    }
  });
});

describe('closedBoundaryIds', () => {
  it('keeps the ids of existing closed boundaries in selection order', () => {
    const open = { ...square('open', 0, 1), closed: false };
    const entities = [square('b', 0, 10), open, square('a', 20, 30)];
    expect(closedBoundaryIds(['a', 'open', 'gone', 'b'], entities)).toEqual([
      'a',
      'b',
    ]);
  });
});
