import { describe, expect, it } from 'vitest';
import type {
  LayerData,
  ScattoCadDocument,
  TextEntityData,
} from '../storage/DocumentSchema';
import {
  estimateTextWidth,
  selectableTextIds,
  textBounds,
  textHitAt,
  textsInArea,
  translateText,
} from './text';

const layer: LayerData = {
  id: 'layer',
  name: 'Layer',
  color: '#ffffff',
  lineWidth: 1,
  lineStyle: 'solid',
  visible: true,
  locked: false,
};

function documentWith(
  texts: TextEntityData[],
  layerOverride: Partial<LayerData> = {},
): ScattoCadDocument {
  return {
    format: 'scattocad',
    version: 1,
    units: 'mm',
    precision: 2,
    activeLayerId: layer.id,
    layers: [{ ...layer, ...layerOverride }],
    entities: [],
    dimensions: [],
    texts,
  };
}

function label(overrides: Partial<TextEntityData> = {}): TextEntityData {
  return {
    id: 'label',
    type: 'text',
    layerId: layer.id,
    position: { x: 10, y: 20 },
    text: 'ab',
    height: 2,
    ...overrides,
  };
}

describe('text annotations', () => {
  it('estimates width and computes rotated bounds around the baseline', () => {
    const text = label({ rotation: Math.PI / 2 });
    expect(estimateTextWidth(text)).toBeCloseTo(2.4);
    const bounds = textBounds(text);
    expect(bounds.minX).toBeCloseTo(8);
    expect(bounds.maxX).toBeCloseTo(10.5);
    expect(bounds.minY).toBeCloseTo(20);
    expect(bounds.maxY).toBeCloseTo(22.4);
  });

  it('hit-tests the rotated text box topmost first', () => {
    const first = label({ id: 'first', rotation: Math.PI / 2 });
    const second = label({ id: 'second', rotation: Math.PI / 2 });
    const document = documentWith([first, second]);
    expect(textHitAt([first, second], document, { x: 9, y: 21 }, 0)).toBe(
      'second',
    );
    expect(
      textHitAt([first, second], document, { x: 10, y: 24 }, 0),
    ).toBeNull();
    expect(
      textHitAt(
        [first],
        documentWith([first], { locked: true }),
        { x: 9, y: 21 },
        0,
      ),
    ).toBeNull();
    expect(
      textHitAt(
        [first],
        documentWith([first], { lineStyle: 'hidden' }),
        { x: 9, y: 21 },
        0,
      ),
    ).toBeNull();
    expect(
      textHitAt(
        [label({ locked: true })],
        documentWith([label({ locked: true })]),
        { x: 11, y: 21 },
        0,
      ),
    ).toBe('label');
  });

  it('filters selectable ids and marquee area matches', () => {
    const text = label();
    const document = documentWith([text]);
    expect(selectableTextIds([text], document)).toEqual(['label']);
    expect(
      textsInArea(
        [text],
        document,
        { minX: 0, minY: 0, maxX: 30, maxY: 30 },
        false,
      ),
    ).toEqual(['label']);
    expect(
      textsInArea(
        [text],
        document,
        { minX: 0, minY: 0, maxX: 10.5, maxY: 20.5 },
        false,
      ),
    ).toEqual([]);
    expect(
      textsInArea(
        [text],
        document,
        { minX: 0, minY: 0, maxX: 10.5, maxY: 20.5 },
        true,
      ),
    ).toEqual(['label']);
  });

  it('translates position without mutating the source', () => {
    const first = label();
    expect(translateText(first, { x: 1, y: 2 }).position).toEqual({
      x: 11,
      y: 22,
    });
    expect(first.position).toEqual({ x: 10, y: 20 });
  });
});
