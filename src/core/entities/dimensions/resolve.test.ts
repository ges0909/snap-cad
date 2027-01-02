import { describe, expect, it } from 'vitest';
import { MM_PER_UNIT } from '../../math/units';
import type {
  DimensionEntityData,
  LineEntityData,
  LinearDimensionData,
  ScattoCadDocument,
} from '../../storage/DocumentSchema';
import {
  dimensionTextLayout,
  invalidateDimensionResolveCache,
  resolveDimension,
  type DimensionGeometry,
} from './resolve';

function createLine(id: string, endX = 10): LineEntityData {
  return {
    id,
    type: 'line',
    layerId: 'layer-0',
    start: { x: 0, y: 0 },
    end: { x: endX, y: 0 },
  };
}

function createDimension(id = 'dim-1'): LinearDimensionData {
  return {
    id,
    type: 'dimension_linear',
    layerId: 'layer-0',
    orientation: 'horizontal',
    anchor1: {
      entityId: 'line-a',
      anchorType: 'endpoint_start',
      fallbackPoint: { x: 0, y: 0 },
    },
    anchor2: {
      entityId: 'line-a',
      anchorType: 'endpoint_end',
      fallbackPoint: { x: 10, y: 0 },
    },
    offsetDistance: 5,
  };
}

function createDocument(line: LineEntityData): ScattoCadDocument {
  return {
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
    entities: [line],
    dimensions: [],
  };
}

describe('resolveDimension memo', () => {
  it('returns the same geometry object for repeated calls with unchanged inputs', () => {
    const document = createDocument(createLine('line-a'));
    const dimension = createDimension();
    const first = resolveDimension(dimension, document);
    expect(resolveDimension(dimension, document)).toBe(first);
  });

  it('recomputes when the entities array is replaced (entity moved)', () => {
    const line = createLine('line-a');
    const document = createDocument(line);
    const dimension = createDimension();
    const before = resolveDimension(dimension, document);
    const moved = { ...line, end: { x: 20, y: 0 } };
    const after = resolveDimension(dimension, {
      ...document,
      entities: [moved],
    });
    expect(after).not.toBe(before);
    expect(after.text).not.toBe(before.text); // measured 10 -> 20
  });

  it('recomputes when precision changes', () => {
    const document = createDocument(createLine('line-a'));
    const dimension = createDimension();
    const before = resolveDimension(dimension, document);
    const after = resolveDimension(dimension, { ...document, precision: 0 });
    expect(after).not.toBe(before);
  });

  it('recomputes when the document units change', () => {
    const document = createDocument(createLine('line-a'));
    const dimension = createDimension();
    const mm = resolveDimension(dimension, document);
    // Same entities, precision and format — only the units differ.
    const inch = resolveDimension(dimension, { ...document, units: 'inch' });
    expect(inch).not.toBe(mm);
    // The 2 mm gap is 2 document units in mm but 2/25.4 in inch.
    expect(mm.segments[0]![0]!.y).toBeCloseTo(2);
    expect(inch.segments[0]![0]!.y).toBeCloseTo(2 / MM_PER_UNIT.inch);
  });

  it('formats the measurement text according to the zero settings', () => {
    const line = createLine('line-a', 0.5);
    const document = createDocument(line);
    const dimension = createDimension();
    // Default (older files without the settings): toFixed rendering.
    expect(resolveDimension(dimension, document).text).toBe('0.50');
    const noTrailing = resolveDimension(dimension, {
      ...document,
      drawingSettings: {
        ...document.drawingSettings,
        dimensionTrailingZeros: false,
      } as ScattoCadDocument['drawingSettings'],
    });
    expect(noTrailing.text).toBe('0.5');
    const neither = resolveDimension(dimension, {
      ...document,
      drawingSettings: {
        ...document.drawingSettings,
        dimensionLeadingZeros: false,
        dimensionTrailingZeros: false,
      } as ScattoCadDocument['drawingSettings'],
    });
    expect(neither.text).toBe('.5');
    // The memoized geometry is invalidated by the format change.
    expect(neither).not.toBe(noTrailing);
    expect(resolveDimension(dimension, document).text).toBe('0.50');
  });

  it('formats the measurement text as a fraction when a denominator is set', () => {
    const line = createLine('line-a', 0.5);
    const document = createDocument(line);
    const dimension = createDimension();
    const fractional = resolveDimension(dimension, {
      ...document,
      drawingSettings: {
        ...document.drawingSettings,
        dimensionFractionDenominator: 16,
      } as ScattoCadDocument['drawingSettings'],
    });
    expect(fractional.text).toBe('1/2');
    // The memoized geometry is invalidated by the format change.
    expect(fractional).not.toBe(resolveDimension(dimension, document));
    expect(resolveDimension(dimension, document).text).toBe('0.50');
  });

  it('recomputes for a replaced dimension object (edited dimension)', () => {
    const document = createDocument(createLine('line-a'));
    const dimension = createDimension();
    const before = resolveDimension(dimension, document);
    const edited = { ...dimension, offsetDistance: 9 };
    const after = resolveDimension(edited, document);
    expect(after).not.toBe(before);
    expect(after.textPosition.y).not.toBe(before.textPosition.y);
  });

  it('invalidateDimensionResolveCache picks up in-place entity edits', () => {
    const line = createLine('line-a');
    const document = createDocument(line);
    const dimension = createDimension();
    const before = resolveDimension(dimension, document);
    // In-place edit: same array, same objects — identity checks cannot see it.
    line.end = { x: 30, y: 0 };
    invalidateDimensionResolveCache();
    const after = resolveDimension(dimension, document);
    expect(after).not.toBe(before);
    expect(after.text).not.toBe(before.text); // measured 10 -> 30
    // Memoized again after the invalidation.
    expect(resolveDimension(dimension, document)).toBe(after);
  });
});

describe('extension line gap', () => {
  it('keeps a constant real-world 2 mm gap and overshoot in mm, inch and m documents', () => {
    // The same real-world geometry (10 mm line, 5 mm offset) in each unit system.
    for (const units of ['mm', 'inch', 'm'] as const) {
      const mmPerUnit = MM_PER_UNIT[units];
      const document: ScattoCadDocument = {
        ...createDocument({
          id: 'line-a',
          type: 'line',
          layerId: 'layer-0',
          start: { x: 0, y: 0 },
          end: { x: 10 / mmPerUnit, y: 0 },
        }),
        units,
      };
      const dimension: LinearDimensionData = {
        ...createDimension(),
        offsetDistance: 5 / mmPerUnit,
      };
      const geometry = resolveDimension(dimension, document);
      const [gapStart, gapEnd] = geometry.segments[0]!;
      // Gap between the measured point and the extension line start.
      expect(gapStart!.y * mmPerUnit).toBeCloseTo(2);
      // Overshoot past the dimension line end.
      expect((gapEnd!.y - 5 / mmPerUnit) * mmPerUnit).toBeCloseTo(2);
    }
  });
});

describe('angular dimensions', () => {
  const angular: DimensionEntityData = {
    id: 'dim-angular',
    type: 'dimension_angular',
    layerId: 'layer-0',
    line1EntityId: 'line-a',
    line2EntityId: 'line-b',
    arcRadius: 5,
  };
  const secondLine = (
    start: { x: number; y: number },
    end: { x: number; y: number },
  ): LineEntityData => ({
    id: 'line-b',
    type: 'line',
    layerId: 'layer-0',
    start,
    end,
  });
  const documentWith = (second: LineEntityData | null) => ({
    ...createDocument(createLine('line-a')),
    entities: second ? [createLine('line-a'), second] : [createLine('line-a')],
  });

  it('returns empty geometry for stored parallel or degenerate line refs', () => {
    for (const second of [
      secondLine({ x: 0, y: 5 }, { x: 10, y: 5 }),
      secondLine({ x: 2, y: 2 }, { x: 2, y: 2 }),
    ]) {
      const geometry = resolveDimension(angular, documentWith(second));
      expect(geometry.segments).toEqual([]);
      expect(geometry.terminators).toEqual([]);
      expect(geometry.arc).toBeUndefined();
      expect(geometry.text).toBe('');
      expect(geometry.textPosition).toEqual({ x: 0, y: 0 });
    }
  });

  it('returns empty geometry instead of a false zero for missing line refs', () => {
    const geometry = resolveDimension(angular, documentWith(null));
    expect(geometry.segments).toEqual([]);
    expect(geometry.terminators).toEqual([]);
    expect(geometry.arc).toBeUndefined();
    expect(geometry.text).toBe('');
  });
});

describe('center line dimensions', () => {
  const circle = {
    id: 'circle-1',
    type: 'circle' as const,
    layerId: 'layer-0',
    center: { x: 10, y: 20 },
    radius: 5,
  };
  const centerLine = {
    id: 'dim-cl',
    type: 'dimension_centerLine' as const,
    layerId: 'layer-0',
    targetEntityId: 'circle-1',
    overlap: 3,
    lineStyle: 'center' as const,
  };
  const documentWith = (entities: ScattoCadDocument['entities']) => ({
    ...createDocument(createLine('line-a')),
    entities,
  });

  it('draws two perpendicular arms reaching overlap past the outline', () => {
    const geometry = resolveDimension(centerLine, documentWith([circle]));
    expect(geometry.text).toBe('');
    expect(geometry.terminators).toEqual([]);
    expect(geometry.segments).toEqual([
      [
        { x: 2, y: 20 },
        { x: 18, y: 20 },
      ],
      [
        { x: 10, y: 12 },
        { x: 10, y: 28 },
      ],
    ]);
  });

  it('follows center and radius edits of the target', () => {
    const moved = { ...circle, center: { x: 0, y: 0 }, radius: 10 };
    const geometry = resolveDimension(centerLine, documentWith([moved]));
    expect(geometry.segments[0]).toEqual([
      { x: -13, y: 0 },
      { x: 13, y: 0 },
    ]);
  });

  it('resolves arcs and returns empty geometry for missing targets', () => {
    const arc = {
      id: 'arc-1',
      type: 'arc' as const,
      layerId: 'layer-0',
      center: { x: 1, y: 1 },
      radius: 4,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    const onArc = resolveDimension(
      { ...centerLine, targetEntityId: 'arc-1' },
      documentWith([arc]),
    );
    expect(onArc.segments).toHaveLength(2);
    const missing = resolveDimension(centerLine, documentWith([]));
    expect(missing.segments).toEqual([]);
  });

  it('adds the thread symbol arc on circles only', () => {
    const threaded = resolveDimension(
      { ...centerLine, threadSymbol: true },
      documentWith([circle]),
    );
    expect(threaded.arc).toEqual({
      center: { x: 10, y: 20 },
      radius: 3.75,
      startAngle: 0,
      endAngle: (3 * Math.PI) / 2,
    });
    // No flag, no arc; arcs as targets never carry a thread symbol.
    expect(
      resolveDimension(centerLine, documentWith([circle])).arc,
    ).toBeUndefined();
    const arc = {
      id: 'arc-1',
      type: 'arc' as const,
      layerId: 'layer-0',
      center: { x: 1, y: 1 },
      radius: 4,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    };
    expect(
      resolveDimension(
        { ...centerLine, targetEntityId: 'arc-1', threadSymbol: true },
        documentWith([arc]),
      ).arc,
    ).toBeUndefined();
  });
});

describe('balloon dimensions', () => {
  const line = createLine('line-a', 10);
  const balloon = {
    id: 'dim-b',
    type: 'dimension_balloon' as const,
    layerId: 'layer-0',
    anchor: {
      entityId: 'line-a',
      anchorType: 'endpoint_start' as const,
      fallbackPoint: { x: 0, y: 0 },
    },
    balloonPoint: { x: 0, y: 20 },
    text: '7',
    width: 10,
  };
  const documentWith = (entities: ScattoCadDocument['entities']) => ({
    ...createDocument(line),
    entities,
  });

  it('draws a leader to the frame edge, a tick and a full-circle frame', () => {
    const geometry = resolveDimension(balloon, documentWith([line]));
    expect(geometry.text).toBe('7');
    expect(geometry.textBackground).toBe(false);
    expect(geometry.segments).toEqual([
      [
        { x: 0, y: 0 },
        { x: 0, y: 15 },
      ],
    ]);
    expect(geometry.terminators).toEqual([
      { point: { x: 0, y: 0 }, direction: { x: 0, y: 1 } },
    ]);
    expect(geometry.arc).toEqual({
      center: { x: 0, y: 20 },
      radius: 5,
      startAngle: 0,
      endAngle: Math.PI * 2,
    });
  });

  it('follows anchor edits and returns empty geometry when degenerate', () => {
    const moved = { ...line, start: { x: 5, y: 5 } };
    const geometry = resolveDimension(balloon, documentWith([moved]));
    expect(geometry.segments[0]![0]).toEqual({ x: 5, y: 5 });
    const degenerate = resolveDimension(
      { ...balloon, balloonPoint: { x: 0, y: 0 } },
      documentWith([line]),
    );
    expect(degenerate.segments).toEqual([]);
  });
});

describe('dimension text layout', () => {
  const geometry = (
    textSide?: DimensionGeometry['textSide'],
  ): DimensionGeometry => ({
    dimensionId: 'vertical',
    segments: [
      [
        { x: 8, y: 0 },
        { x: 8, y: 4 },
      ],
    ],
    terminators: [],
    text: '4.00',
    textPosition: { x: 8, y: 2 },
    textSide,
  });

  it('keeps the horizontal label layout unchanged', () => {
    const layout = dimensionTextLayout(
      { ...geometry(), textPosition: { x: 5, y: 5 } },
      1,
      1,
      () => 20,
    );
    expect(layout).toEqual({
      bounds: { minX: -9, maxX: 19, minY: 6, maxY: 22 },
      textPosition: { x: 5, y: 8 },
    });
  });

  it('centers vertical labels along the line on either side', () => {
    const right = dimensionTextLayout(geometry('right'), 1, 1, () => 20);
    const left = dimensionTextLayout(geometry('left'), 1, 1, () => 20);
    expect(right).toEqual({
      bounds: { minX: 9, maxX: 37, minY: -6, maxY: 10 },
      textPosition: { x: 23, y: -4 },
    });
    expect(left).toEqual({
      bounds: { minX: -21, maxX: 7, minY: -6, maxY: 10 },
      textPosition: { x: -7, y: -4 },
    });
  });

  it('marks vertical linear and aligned dimensions with their label side', () => {
    const document = createDocument(createLine('line-a'));
    const linear: LinearDimensionData = {
      ...createDimension(),
      orientation: 'vertical',
      offsetDistance: 8,
      anchor1: {
        entityId: '',
        anchorType: 'endpoint_start',
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: '',
        anchorType: 'endpoint_end',
        fallbackPoint: { x: 0, y: 4 },
      },
    };
    expect(resolveDimension(linear, document).textSide).toBe('right');
    expect(
      resolveDimension({ ...linear, offsetDistance: -8 }, document).textSide,
    ).toBe('left');

    const aligned = {
      id: 'aligned',
      type: 'dimension_aligned' as const,
      layerId: 'layer-0',
      anchor1: linear.anchor1,
      anchor2: linear.anchor2,
      offsetDistance: 8,
    };
    expect(resolveDimension(aligned, document).textSide).toBe('left');
    expect(
      resolveDimension({ ...aligned, offsetDistance: -8 }, document).textSide,
    ).toBe('right');
  });
});
