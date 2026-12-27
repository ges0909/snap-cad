import { describe, expect, it } from 'vitest';
import type {
  LineEntityData,
  LinearDimensionData,
  SnapCadDocument,
} from '../../storage/DocumentSchema';
import { invalidateDimensionResolveCache, resolveDimension } from './resolve';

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

function createDocument(line: LineEntityData): SnapCadDocument {
  return {
    format: 'snapcad',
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
