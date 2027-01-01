import { describe, expect, it } from 'vitest';
import {
  assembleBoundaryLoops,
  closedBoundaryIds,
  hatchHitAt,
  hatchLoops,
  hatchesIntersectingSegment,
  hatchSegments,
  hatchSpacingSupported,
  isHatchSelectable,
  selectableHatchIds,
  validHatchBoundaryIds,
  HATCH_PATTERNS,
} from './hatch';
import type {
  HatchEntityData,
  LayerData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';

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

  it('detects spacing that the render safety cap would clamp', () => {
    const loops = [square('sq', 0, 20_000).vertices];
    expect(hatchSpacingSupported(loops, 1, 0)).toBe(false);
    expect(hatchSpacingSupported(loops, 2, 0)).toBe(true);
    expect(hatchSpacingSupported(loops, 2, 0, true)).toBe(true);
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

  it('accepts ellipses but rejects degenerate ones', () => {
    const ellipse = {
      id: 'e',
      type: 'ellipse' as const,
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radiusX: 10,
      radiusY: 5,
    };
    const flat = { ...ellipse, id: 'flat', radiusY: 0 };
    expect(closedBoundaryIds(['e', 'flat'], [ellipse, flat])).toEqual(['e']);
  });
});

describe('ellipse boundaries', () => {
  const ellipse = {
    id: 'e',
    type: 'ellipse' as const,
    layerId: 'layer-0',
    center: { x: 0, y: 0 },
    radiusX: 10,
    radiusY: 5,
    rotation: Math.PI / 6,
  };

  it('assembles into a closed loop and validates as a hatch boundary', () => {
    const loops = assembleBoundaryLoops([ellipse]);
    expect(loops).toHaveLength(1);
    expect(loops![0]!.length).toBeGreaterThanOrEqual(8);
    expect(validHatchBoundaryIds(['e'], [ellipse])).toBe(true);
  });

  it('rejects a degenerate ellipse', () => {
    const flat = { ...ellipse, radiusY: 0 };
    expect(assembleBoundaryLoops([flat])).toBeNull();
    expect(validHatchBoundaryIds(['e'], [flat])).toBe(false);
  });
});

describe('hatchHitAt and selectability', () => {
  const layer: LayerData = {
    id: 'layer-0',
    name: 'Layer 0',
    color: '#e2e8f0',
    lineWidth: 1,
    lineStyle: 'solid',
    visible: true,
    locked: false,
  };
  const hatch = (id: string, boundaries: string[]): HatchEntityData => ({
    id,
    type: 'hatch',
    kind: 'pattern',
    pattern: 'lines-45',
    spacing: 2,
    angle: Math.PI / 4,
    layerId: 'layer-0',
    boundaries,
  });
  const document = (
    hatches: HatchEntityData[],
    layers: LayerData[] = [layer],
  ): ScattoCadDocument => ({
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: 'layer-0',
    layers,
    entities: [square('outer', 0, 10), square('hole', 4, 6)],
    dimensions: [],
    hatches,
  });

  it('hits inside the area and misses outside', () => {
    const doc = document([hatch('h', ['outer'])]);
    expect(hatchHitAt(doc.hatches!, doc, { x: 5, y: 5 })).toBe('h');
    expect(hatchHitAt(doc.hatches!, doc, { x: 20, y: 20 })).toBeNull();
  });

  it('excludes holes with the even-odd rule', () => {
    const doc = document([hatch('h', ['outer', 'hole'])]);
    expect(hatchHitAt(doc.hatches!, doc, { x: 5, y: 5 })).toBeNull();
    expect(hatchHitAt(doc.hatches!, doc, { x: 2, y: 2 })).toBe('h');
  });

  it('returns the topmost hatch', () => {
    const doc = document([hatch('h1', ['outer']), hatch('h2', ['outer'])]);
    expect(hatchHitAt(doc.hatches!, doc, { x: 2, y: 2 })).toBe('h2');
  });

  it('skips hatches on locked, invisible or hidden-styled layers', () => {
    const hatches = [hatch('h', ['outer'])];
    const locked = document(hatches, [{ ...layer, locked: true }]);
    expect(hatchHitAt(locked.hatches!, locked, { x: 2, y: 2 })).toBeNull();
    const invisible = document(hatches, [{ ...layer, visible: false }]);
    expect(
      hatchHitAt(invisible.hatches!, invisible, { x: 2, y: 2 }),
    ).toBeNull();
    const hidden = document(hatches, [{ ...layer, lineStyle: 'hidden' }]);
    expect(hatchHitAt(hidden.hatches!, hidden, { x: 2, y: 2 })).toBeNull();
  });

  it('selectableHatchIds lists exactly the selectable hatches', () => {
    const hatches = [hatch('h1', ['outer']), hatch('h2', ['outer'])];
    const doc = document(hatches);
    expect(selectableHatchIds(doc.hatches!, doc)).toEqual(['h1', 'h2']);
    expect(isHatchSelectable(doc.hatches![0]!, doc)).toBe(true);

    const variants: LayerData[] = [
      { ...layer, locked: true },
      { ...layer, visible: false },
      { ...layer, lineStyle: 'hidden' },
    ];
    for (const variant of variants) {
      const rejected = document(hatches, [variant]);
      expect(selectableHatchIds(rejected.hatches!, rejected)).toEqual([]);
      expect(isHatchSelectable(rejected.hatches![0]!, rejected)).toBe(false);
    }
  });
});

describe('assembleBoundaryLoops', () => {
  const line = (
    id: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) => ({
    id,
    type: 'line' as const,
    layerId: 'layer-0',
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
  });

  it('joins four lines into one square loop, in any order and orientation', () => {
    const loops = assembleBoundaryLoops([
      line('a', 0, 0, 10, 0),
      line('c', 10, 10, 0, 10),
      line('b', 10, 0, 10, 10),
      line('d', 0, 10, 0, 0),
    ]);
    expect(loops).toHaveLength(1);
    expect(loops![0]).toHaveLength(4);
    // The loop covers the square corners.
    const xs = loops![0]!.map((p) => p.x).sort((a, b) => a - b);
    const ys = loops![0]!.map((p) => p.y).sort((a, b) => a - b);
    expect(xs).toEqual([0, 0, 10, 10]);
    expect(ys).toEqual([0, 0, 10, 10]);
  });

  it('rejects open chains and degenerate geometry', () => {
    expect(
      assembleBoundaryLoops([line('a', 0, 0, 10, 0), line('b', 10, 0, 10, 5)]),
    ).toBeNull();
    expect(
      assembleBoundaryLoops([line('a', 0, 0, 10, 0), line('b', 20, 0, 30, 0)]),
    ).toBeNull();
    expect(assembleBoundaryLoops([line('a', 5, 5, 5, 5)])).toBeNull();
  });

  it('closes a semicircle arc with its diameter line', () => {
    const loops = assembleBoundaryLoops([
      {
        id: 'arc',
        type: 'arc',
        layerId: 'layer-0',
        center: { x: 0, y: 0 },
        radius: 10,
        startAngle: 0,
        endAngle: Math.PI,
      },
      line('diameter', -10, 0, 10, 0),
    ]);
    expect(loops).toHaveLength(1);
    const loop = loops![0]!;
    expect(loop.length).toBeGreaterThan(10);
    // Every point lies on the semicircle or the diameter.
    for (const point of loop) {
      const onArc =
        Math.abs(Math.hypot(point.x, point.y) - 10) < 1e-6 && point.y >= -1e-6;
      const onDiameter = Math.abs(point.y) < 1e-6;
      expect(onArc || onDiameter).toBe(true);
    }
  });

  it('keeps closed entities as separate loops and adds ellipse boundaries', () => {
    const loops = assembleBoundaryLoops([
      square('sq', 0, 10),
      {
        id: 'ellipse',
        type: 'ellipse',
        layerId: 'layer-0',
        center: { x: 30, y: 0 },
        radiusX: 5,
        radiusY: 3,
        rotation: 0,
      },
    ]);
    expect(loops).toHaveLength(2);
    expect(loops![0]).toHaveLength(4);
    expect(loops![1]).toHaveLength(64);
  });

  it('joins open polylines with lines', () => {
    const loops = assembleBoundaryLoops([
      {
        id: 'open',
        type: 'polyline',
        layerId: 'layer-0',
        closed: false,
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
      },
      line('close', 10, 10, 0, 0),
    ]);
    expect(loops).toHaveLength(1);
    expect(loops![0]).toHaveLength(3);
  });

  it('rejects out-and-back chains that close without area', () => {
    // Two coincident opposite lines assemble to a 2-point "loop".
    expect(
      assembleBoundaryLoops([line('a', 0, 0, 10, 0), line('b', 10, 0, 0, 0)]),
    ).toBeNull();
    // One open polyline that runs out and back.
    expect(
      assembleBoundaryLoops([
        {
          id: 'p',
          type: 'polyline',
          layerId: 'layer-0',
          closed: false,
          vertices: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 0, y: 0 },
          ],
        },
      ]),
    ).toBeNull();
    // A closed polyline with out-and-back vertices has no area either.
    expect(
      assembleBoundaryLoops([
        {
          id: 'c',
          type: 'polyline',
          layerId: 'layer-0',
          closed: true,
          vertices: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 0, y: 0 },
          ],
        },
      ]),
    ).toBeNull();
  });
});

describe('validHatchBoundaryIds', () => {
  const line = (
    id: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) => ({
    id,
    type: 'line' as const,
    layerId: 'layer-0',
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
  });
  const entities = [
    line('a', 0, 0, 10, 0),
    line('b', 10, 0, 10, 10),
    line('c', 10, 10, 0, 10),
    line('d', 0, 10, 0, 0),
    square('sq', 20, 30),
  ];

  it('accepts line loops and closed entities, rejects gaps and duplicates', () => {
    expect(validHatchBoundaryIds(['a', 'b', 'c', 'd'], entities)).toBe(true);
    expect(validHatchBoundaryIds(['sq'], entities)).toBe(true);
    expect(validHatchBoundaryIds(['a', 'b', 'c'], entities)).toBe(false);
    expect(validHatchBoundaryIds(['a', 'a', 'b', 'c', 'd'], entities)).toBe(
      false,
    );
    expect(validHatchBoundaryIds(['missing'], entities)).toBe(false);
    expect(validHatchBoundaryIds([], entities)).toBe(false);
  });

  it('rejects out-and-back boundaries without area', () => {
    const backAndForth = [line('a', 0, 0, 10, 0), line('b', 10, 0, 0, 0)];
    expect(validHatchBoundaryIds(['a', 'b'], backAndForth)).toBe(false);
  });
});

describe('hatchesIntersectingSegment', () => {
  const documentWithHatch = (
    boundaries: string[],
    entities: ScattoCadDocument['entities'],
    layers?: LayerData[],
  ): ScattoCadDocument => ({
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: 'layer-0',
    layers: layers ?? [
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
    entities,
    dimensions: [],
    hatches: [
      {
        id: 'hatch',
        type: 'hatch',
        kind: 'solid',
        pattern: 'solid',
        spacing: 1,
        angle: 0,
        layerId: 'layer-0',
        boundaries,
      },
    ],
  });

  const squareEntities = [square('sq', 0, 10)];
  const crossing = (
    document: ScattoCadDocument,
    a = { x: -5, y: 5 },
    b = { x: 15, y: 5 },
  ) => hatchesIntersectingSegment(document.hatches ?? [], document, a, b);

  it('selects hatches whose area or boundary the segment intersects', () => {
    const document = documentWithHatch(['sq'], squareEntities);
    // Crosses the whole square.
    expect(crossing(document)).toEqual(['hatch']);
    // Fully inside the area, touching no edge.
    expect(crossing(document, { x: 2, y: 2 }, { x: 8, y: 8 })).toEqual([
      'hatch',
    ]);
    // Fully outside.
    expect(crossing(document, { x: 20, y: 20 }, { x: 30, y: 30 })).toEqual([]);
  });

  it('keeps holes excluded for containment but counts their edges', () => {
    const document = documentWithHatch(
      ['outer', 'hole'],
      [square('outer', 0, 10), square('hole', 4, 6)],
    );
    // Inside the hole: not contained, no edge crossed.
    expect(crossing(document, { x: 4.5, y: 4.5 }, { x: 5.5, y: 5.5 })).toEqual(
      [],
    );
    // Crossing the hole edge counts as a boundary hit.
    expect(crossing(document, { x: 2, y: 5 }, { x: 8, y: 5 })).toEqual([
      'hatch',
    ]);
  });

  it('skips locked or hidden layers', () => {
    const locked = documentWithHatch(['sq'], squareEntities, [
      {
        id: 'layer-0',
        name: 'Layer 0',
        color: '#000000',
        lineWidth: 1,
        lineStyle: 'solid',
        visible: true,
        locked: true,
      },
    ]);
    expect(crossing(locked)).toEqual([]);
  });
});
