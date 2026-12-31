import { describe, expect, it } from 'vitest';
import type {
  LayerData,
  LineEntityData,
  PerpendicularBaselineDimensionData,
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
const target: LineEntityData = {
  id: 'target',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 30, y: 40 },
  end: { x: 30, y: 60 },
};
const dimension: PerpendicularBaselineDimensionData = {
  id: 'dimension',
  type: 'dimension_perpendicularBaseline',
  layerId: 'layer-dimensions',
  baselineEntityId: 'baseline',
  anchor1: {
    entityId: 'baseline',
    anchorType: 'line_parameter',
    lineParameter: 0.1,
    fallbackPoint: { x: 10, y: 0 },
  },
  anchor2: {
    entityId: 'target',
    anchorType: 'endpoint_start',
    fallbackPoint: { x: 30, y: 40 },
  },
  offsetDistance: 10,
};

function document(): ScattoCadDocument {
  return {
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: 'layer-0',
    layers,
    entities: [baseline, target],
    dimensions: [dimension],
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

describe('perpendicular baseline storage', () => {
  it('round-trips the new reference data and rejects invalid references', () => {
    const source = document();
    expect(parseDocument(serializeDocument(source))).toEqual(source);
    expect(() =>
      validateDocument(
        damaged((value) => (value.dimensions[0].anchor1.lineParameter = 1.1)),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => (value.dimensions[0].baselineEntityId = 'other')),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged(
          (value) => (value.dimensions[0].anchor1.anchorType = 'midpoint'),
        ),
      ),
    ).toThrow('invalid geometry');
    expect(() =>
      validateDocument(
        damaged((value) => (value.dimensions[0].offsetDistance = null)),
      ),
    ).toThrow('invalid geometry');
  });

  it('scales the stack offset and fallback points but preserves the line parameter', () => {
    const converted = convertDocumentUnits(document(), 'cm');
    const convertedDimension = converted.dimensions[0]!;
    if (convertedDimension.type !== 'dimension_perpendicularBaseline')
      throw new Error('expected perpendicular baseline dimension');
    expect(convertedDimension.offsetDistance).toBe(1);
    expect(convertedDimension.anchor1.lineParameter).toBe(0.1);
    expect(convertedDimension.anchor1.fallbackPoint).toEqual({ x: 1, y: 0 });
    expect(convertedDimension.anchor2.fallbackPoint).toEqual({ x: 3, y: 4 });
    expect(convertedDimension.baselineEntityId).toBe('baseline');
    const geometry = resolveDimension(convertedDimension, converted);
    expect(geometry.text).toBe('4.00');
    expect(geometry.segments[2]).toEqual([
      { x: 4, y: 0 },
      { x: 4, y: 4 },
    ]);
  });

  it('copies dependency geometry, remaps all references and converts system data', () => {
    const source = document();
    const clipboard = copyToClipboard(source, {
      entityIds: [],
      dimensionIds: ['dimension'],
      hatchIds: [],
    })!;
    expect(new Set(clipboard.entities.map((entity) => entity.id))).toEqual(
      new Set(['baseline', 'target']),
    );

    const pasted = pasteFromClipboard(
      source,
      clipboard,
      { x: 100, y: 200 },
      ids(),
    )!;
    const pastedDimension = pasted.document.dimensions[1]!;
    if (pastedDimension.type !== 'dimension_perpendicularBaseline')
      throw new Error('expected perpendicular baseline dimension');
    const pastedBaseline = pasted.document.entities[2]!;
    const pastedTarget = pasted.document.entities[3]!;
    expect(pastedDimension.baselineEntityId).toBe(pastedBaseline.id);
    expect(pastedDimension.anchor1.entityId).toBe(pastedBaseline.id);
    expect(pastedDimension.anchor2.entityId).toBe(pastedTarget.id);
    expect(pastedDimension.anchor1.fallbackPoint).toEqual({ x: 110, y: 200 });
    expect(pastedDimension.anchor2.fallbackPoint).toEqual({ x: 130, y: 240 });
    expect(pastedDimension.offsetDistance).toBe(10);

    const text = serializeClipboard(clipboard, 'mm')!;
    const parsed = parseClipboard(text, 'cm')!;
    const parsedDimension = parsed.dimensions[0]!;
    if (parsedDimension.type !== 'dimension_perpendicularBaseline')
      throw new Error('expected perpendicular baseline dimension');
    expect(parsedDimension.offsetDistance).toBe(1);
    expect(parsedDimension.anchor1.lineParameter).toBe(0.1);
    expect(parsedDimension.anchor1.fallbackPoint).toEqual({ x: 1, y: 0 });
  });

  it('warns and skips the new type in DXF', () => {
    const warnings: string[] = [];
    const output = exportDxf(document(), (message) => warnings.push(message));
    expect(output).not.toContain('DIMENSION');
    expect(
      warnings.some((message) =>
        message.includes('perpendicular baseline dimensions are not supported'),
      ),
    ).toBe(true);
  });

  it('remaps baseline and target references when merging an imported document', () => {
    const targetDocument = { ...document(), entities: [], dimensions: [] };
    const result = mergeImportedDocument(targetDocument, document(), ids());
    const merged = result.dimensions[0]!;
    if (merged.type !== 'dimension_perpendicularBaseline')
      throw new Error('expected perpendicular baseline dimension');
    expect(merged.baselineEntityId).toBe(result.entities[0]!.id);
    expect(merged.anchor1.entityId).toBe(result.entities[0]!.id);
    expect(merged.anchor2.entityId).toBe(result.entities[1]!.id);
    expect(merged.baselineEntityId).not.toBe('baseline');
  });
});
