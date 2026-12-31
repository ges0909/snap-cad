import { describe, expect, it } from 'vitest';
import type {
  LayerData,
  LineEntityData,
  PerpendicularChainDimensionData,
  ScattoCadDocument,
} from './DocumentSchema';
import {
  parseDocument,
  serializeDocument,
  validateDocument,
} from './serialization';
import { convertDocumentUnits } from './unitConversion';
import { exportDxf } from './dxf';
import { mergeImportedDocument } from './importMerge';
import { resolveDimension } from '../entities/dimensions';
import {
  copyToClipboard,
  parseClipboard,
  pasteFromClipboard,
  serializeClipboard,
} from '../entities/clipboard';

const layers: LayerData[] = [
  {
    id: 'layer-0',
    name: 'Geometry',
    color: '#000000',
    lineWidth: 1,
    lineStyle: 'solid',
    visible: true,
    locked: false,
  },
  {
    id: 'layer-dimensions',
    name: 'Dimensions',
    color: '#7fa8c9',
    lineWidth: 0.8,
    lineStyle: 'solid',
    visible: true,
    locked: false,
  },
];
const baseline: LineEntityData = {
  id: 'baseline',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 0, y: 0 },
  end: { x: 100, y: 0 },
};
const previous: LineEntityData = {
  id: 'previous',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 30, y: 40 },
  end: { x: 35, y: 40 },
};
const target: LineEntityData = {
  id: 'target',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 30, y: 70 },
  end: { x: 35, y: 70 },
};
// A later chain segment: anchor1 is the previous target, not the baseline.
const dimension: PerpendicularChainDimensionData = {
  id: 'dimension',
  type: 'dimension_perpendicularChain',
  layerId: 'layer-dimensions',
  baselineEntityId: 'baseline',
  chainSegmentIndex: 1,
  anchor1: {
    entityId: 'previous',
    anchorType: 'endpoint_start',
    fallbackPoint: { x: 30, y: 40 },
  },
  anchor2: {
    entityId: 'target',
    anchorType: 'endpoint_start',
    fallbackPoint: { x: 30, y: 70 },
  },
  offsetDistance: 10,
};
// The first chain segment: anchor1 is a line_parameter anchor on the baseline.
const firstSegment: PerpendicularChainDimensionData = {
  ...dimension,
  id: 'dimension-first',
  chainSegmentIndex: 0,
  anchor1: {
    entityId: 'baseline',
    anchorType: 'line_parameter',
    lineParameter: 0.1,
    fallbackPoint: { x: 10, y: 0 },
  },
  anchor2: {
    entityId: 'previous',
    anchorType: 'endpoint_start',
    fallbackPoint: { x: 30, y: 40 },
  },
};

function document(): ScattoCadDocument {
  return {
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: 'layer-0',
    layers,
    entities: [baseline, previous, target],
    dimensions: [firstSegment, dimension],
  };
}

function damaged(change: (value: any) => void): any {
  const copy = JSON.parse(JSON.stringify(document()));
  change(copy);
  return copy;
}

function ids() {
  let next = 0;
  return () => `new-${++next}`;
}

describe('perpendicular chain storage', () => {
  it('round-trips the reference data and rejects invalid references', () => {
    const source = document();
    expect(parseDocument(serializeDocument(source))).toEqual(source);
    expect(() =>
      validateDocument(
        damaged((value) => (value.dimensions[0].anchor1.lineParameter = 1.1)),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => (value.dimensions[1].baselineEntityId = '')),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => (value.dimensions[1].anchor1.anchorType = 'bogus')),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => (value.dimensions[1].offsetDistance = null)),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => (value.dimensions[0].chainSegmentIndex = -1)),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => {
          value.dimensions[0].anchor1 = value.dimensions[1].anchor1;
        }),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => {
          value.dimensions[1].anchor1 = {
            entityId: 'previous',
            anchorType: 'line_parameter',
            lineParameter: 0.5,
            fallbackPoint: { x: 32, y: 40 },
          };
        }),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => {
          delete value.dimensions[0].chainSegmentIndex;
        }),
      ),
    ).toThrow('invalid geometry');
  });

  it('accepts baseline line parameters on later segments', () => {
    const later = damaged((value) => {
      value.dimensions[1].anchor1 = {
        entityId: 'baseline',
        anchorType: 'line_parameter',
        lineParameter: 0.3,
        fallbackPoint: { x: 30, y: 0 },
      };
    });
    expect(() => validateDocument(later)).not.toThrow();
  });

  it('migrates legacy chains by anchor links and rejects isolated later segments', () => {
    const legacy = damaged((value) => {
      for (const dimension of value.dimensions)
        delete dimension.chainSegmentIndex;
      value.dimensions.reverse();
    });
    const migrated = parseDocument(JSON.stringify(legacy));
    expect(
      migrated.dimensions.map((dimension) =>
        dimension.type === 'dimension_perpendicularChain'
          ? dimension.chainSegmentIndex
          : null,
      ),
    ).toEqual([1, 0]);
    expect(() => serializeDocument(migrated)).not.toThrow();

    const isolated = damaged((value) => {
      for (const dimension of value.dimensions)
        delete dimension.chainSegmentIndex;
      value.dimensions = [value.dimensions[1]];
    });
    expect(() => parseDocument(JSON.stringify(isolated))).toThrow(
      'ambiguous perpendicular chains',
    );
  });

  it('scales the offset and fallback points but preserves the line parameter', () => {
    const converted = convertDocumentUnits(document(), 'cm');
    const convertedFirst = converted.dimensions[0]!;
    if (convertedFirst.type !== 'dimension_perpendicularChain')
      throw new Error('expected perpendicular chain dimension');
    expect(convertedFirst.offsetDistance).toBe(1);
    expect(convertedFirst.chainSegmentIndex).toBe(0);
    expect(convertedFirst.anchor1.lineParameter).toBe(0.1);
    expect(convertedFirst.anchor1.fallbackPoint).toEqual({ x: 1, y: 0 });
    expect(convertedFirst.anchor2.fallbackPoint).toEqual({ x: 3, y: 4 });
    expect(convertedFirst.baselineEntityId).toBe('baseline');
    const geometry = resolveDimension(convertedFirst, converted);
    expect(geometry.text).toBe('4.00');
    expect(geometry.segments[2]).toEqual([
      { x: 4, y: 0 },
      { x: 4, y: 4 },
    ]);
    const convertedSecond = converted.dimensions[1]!;
    if (convertedSecond.type !== 'dimension_perpendicularChain')
      throw new Error('expected perpendicular chain dimension');
    expect(convertedSecond.offsetDistance).toBe(1);
    expect(convertedSecond.chainSegmentIndex).toBe(1);
    const secondGeometry = resolveDimension(convertedSecond, converted);
    expect(secondGeometry.text).toBe('3.00');
    expect(secondGeometry.segments[2]).toEqual([
      { x: 4, y: 4 },
      { x: 4, y: 7 },
    ]);
  });

  it('copies dependency geometry, remaps all references and converts system data', () => {
    const source = document();
    const clipboard = copyToClipboard(source, {
      entityIds: [],
      dimensionIds: ['dimension-first', 'dimension'],
      hatchIds: [],
    })!;
    expect(new Set(clipboard.entities.map((entity) => entity.id))).toEqual(
      new Set(['baseline', 'previous', 'target']),
    );

    const pasted = pasteFromClipboard(
      source,
      clipboard,
      { x: 100, y: 200 },
      ids(),
    )!;
    const pastedFirst = pasted.document.dimensions[2]!;
    const pastedSecond = pasted.document.dimensions[3]!;
    if (
      pastedFirst.type !== 'dimension_perpendicularChain' ||
      pastedSecond.type !== 'dimension_perpendicularChain'
    )
      throw new Error('expected perpendicular chain dimensions');
    const pastedBaseline = pasted.document.entities[3]!;
    const pastedPrevious = pasted.document.entities[4]!;
    const pastedTarget = pasted.document.entities[5]!;
    expect(pastedFirst.baselineEntityId).toBe(pastedBaseline.id);
    expect(pastedFirst.anchor1.entityId).toBe(pastedBaseline.id);
    expect(pastedFirst.anchor2.entityId).toBe(pastedPrevious.id);
    expect(pastedSecond.baselineEntityId).toBe(pastedBaseline.id);
    expect(pastedSecond.anchor1.entityId).toBe(pastedPrevious.id);
    expect(pastedSecond.anchor2.entityId).toBe(pastedTarget.id);
    expect(pastedFirst.anchor1.fallbackPoint).toEqual({ x: 110, y: 200 });
    expect(pastedFirst.anchor2.fallbackPoint).toEqual({ x: 130, y: 240 });
    expect(pastedSecond.anchor1.fallbackPoint).toEqual({ x: 130, y: 240 });
    expect(pastedSecond.anchor2.fallbackPoint).toEqual({ x: 130, y: 270 });
    expect(pastedFirst.offsetDistance).toBe(10);
    expect(pastedFirst.chainSegmentIndex).toBe(0);
    expect(pastedSecond.offsetDistance).toBe(10);
    expect(pastedSecond.chainSegmentIndex).toBe(1);

    const text = serializeClipboard(clipboard, 'mm')!;
    const parsed = parseClipboard(text, 'cm')!;
    const parsedFirst = parsed.dimensions[0]!;
    if (parsedFirst.type !== 'dimension_perpendicularChain')
      throw new Error('expected perpendicular chain dimension');
    expect(parsedFirst.offsetDistance).toBe(1);
    expect(parsedFirst.chainSegmentIndex).toBe(0);
    expect(parsedFirst.anchor1.lineParameter).toBe(0.1);
    expect(parsedFirst.anchor1.fallbackPoint).toEqual({ x: 1, y: 0 });

    const legacy = JSON.parse(text);
    for (const dimension of legacy.dimensions)
      delete dimension.chainSegmentIndex;
    const migrated = parseClipboard(JSON.stringify(legacy), 'mm')!;
    expect(
      migrated.dimensions.map((dimension) =>
        dimension.type === 'dimension_perpendicularChain'
          ? dimension.chainSegmentIndex
          : null,
      ),
    ).toEqual([0, 1]);
  });

  it('warns and skips the new type in DXF', () => {
    const warnings: string[] = [];
    const output = exportDxf(document(), (message) => warnings.push(message));
    expect(output).not.toContain('DIMENSION');
    expect(
      warnings.some((message) =>
        message.includes('perpendicular chain dimensions are not supported'),
      ),
    ).toBe(true);
  });

  it('remaps baseline and anchor references when merging an imported document', () => {
    const targetDocument = { ...document(), entities: [], dimensions: [] };
    const result = mergeImportedDocument(targetDocument, document(), ids());
    expect(result.dimensions).toHaveLength(2);
    const mergedFirst = result.dimensions[0]!;
    const mergedSecond = result.dimensions[1]!;
    if (
      mergedFirst.type !== 'dimension_perpendicularChain' ||
      mergedSecond.type !== 'dimension_perpendicularChain'
    )
      throw new Error('expected perpendicular chain dimensions');
    expect(mergedFirst.baselineEntityId).toBe(result.entities[0]!.id);
    expect(mergedFirst.chainSegmentIndex).toBe(0);
    expect(mergedSecond.chainSegmentIndex).toBe(1);
    expect(mergedFirst.anchor1.entityId).toBe(result.entities[0]!.id);
    expect(mergedFirst.anchor2.entityId).toBe(result.entities[1]!.id);
    expect(mergedSecond.baselineEntityId).toBe(result.entities[0]!.id);
    expect(mergedSecond.anchor1.entityId).toBe(result.entities[1]!.id);
    expect(mergedSecond.anchor2.entityId).toBe(result.entities[2]!.id);
    expect(mergedFirst.baselineEntityId).not.toBe('baseline');
  });
});
