import { describe, expect, it } from 'vitest';
import type {
  DimensionEntityData,
  GeometryEntityData,
  LineEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { resolveAnchor } from './dimensions';
import {
  clipboardFallbackLayer,
  copyToClipboard,
  parseClipboard,
  pasteFromClipboard,
  serializeClipboard,
} from './clipboard';

const ids = () => {
  let next = 0;
  return () => `paste-${++next}`;
};

const line = (id: string, start = { x: 0, y: 0 }, end = { x: 10, y: 0 }) => ({
  id,
  layerId: 'layer-0',
  type: 'line' as const,
  start,
  end,
});

const circle = (id: string) => ({
  id,
  layerId: 'layer-0',
  type: 'circle' as const,
  center: { x: 5, y: 5 },
  radius: 5,
});

const arc = (id: string) => ({
  id,
  layerId: 'layer-0',
  type: 'arc' as const,
  center: { x: 5, y: 5 },
  radius: 5,
  startAngle: 0,
  endAngle: 1,
});

const rectangle = (id: string) => ({
  id,
  layerId: 'layer-0',
  type: 'rectangle' as const,
  origin: { x: 0, y: 0 },
  width: 10,
  height: 10,
});

const linear = (id: string, entityId = 'l'): DimensionEntityData => ({
  id,
  layerId: 'layer-0',
  type: 'dimension_linear',
  orientation: 'horizontal',
  anchor1: {
    entityId,
    anchorType: 'endpoint_start',
    fallbackPoint: { x: 0, y: 0 },
  },
  anchor2: {
    entityId,
    anchorType: 'endpoint_end',
    fallbackPoint: { x: 10, y: 0 },
  },
  offsetDistance: 5,
});

const document = (
  entities: GeometryEntityData[],
  extra: Partial<ScattoCadDocument> = {},
): ScattoCadDocument => ({
  format: 'scattocad',
  version: 1,
  units: 'mm',
  precision: 2,
  activeLayerId: 'layer-0',
  layers: [
    {
      id: 'layer-0',
      name: 'Geometry',
      visible: true,
      locked: false,
      color: '#ffffff',
      lineWidth: 0.25,
      lineStyle: 'solid',
    },
  ],
  entities,
  dimensions: [],
  ...extra,
});

const emptySelection = { entityIds: [], dimensionIds: [], hatchIds: [] };

describe('clipboard', () => {
  it('pastes geometry with fresh ids without mutating the source or clipboard', () => {
    const original = line('l');
    const doc = document([original]);
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      entityIds: ['l'],
    })!;
    const docBefore = JSON.stringify(doc);
    const clipboardBefore = JSON.stringify(clipboard);

    const result = pasteFromClipboard(doc, clipboard, { x: 20, y: 30 }, ids())!;
    expect(result.document.entities).toHaveLength(2);
    expect(result.document.entities[1]).toMatchObject({
      type: 'line',
      start: { x: 20, y: 30 },
      end: { x: 30, y: 30 },
    });
    expect(result.entityIds[0]).not.toBe('l');
    expect(JSON.stringify(doc)).toBe(docBefore);
    expect(JSON.stringify(clipboard)).toBe(clipboardBefore);
  });

  it('copies, pastes and unit-converts text annotations', () => {
    const doc = document([], {
      texts: [
        {
          id: 't',
          layerId: 'layer-0',
          type: 'text',
          position: { x: 2, y: 3 },
          text: 'Wohnzimmer',
          height: 5,
          rotation: 0.2,
        },
      ],
    });
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      textIds: ['t'],
    })!;
    const result = pasteFromClipboard(doc, clipboard, { x: 20, y: 30 }, ids())!;
    expect(result.document.texts?.[1]).toMatchObject({
      position: { x: 22, y: 33 },
      text: 'Wohnzimmer',
      height: 5,
      rotation: 0.2,
    });
    expect(result.textIds[0]).not.toBe('t');

    const parsed = parseClipboard(serializeClipboard(clipboard, 'mm')!, 'cm')!;
    expect(parsed.texts[0]).toMatchObject({
      height: 0.5,
      rotation: 0.2,
    });
    expect(parsed.texts[0]?.position.x).toBeCloseTo(0.2);
    expect(parsed.texts[0]?.position.y).toBeCloseTo(0.3);
  });

  it('keeps arrowheads on paste and scales the width through the system clipboard', () => {
    const original = {
      ...line('l'),
      arrowStart: true,
      arrowEnd: true,
      arrowWidth: 10,
    };
    const doc = document([original]);
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      entityIds: ['l'],
    })!;
    const result = pasteFromClipboard(doc, clipboard, { x: 20, y: 30 }, ids())!;
    expect(result.document.entities[1]).toMatchObject({
      type: 'line',
      arrowStart: true,
      arrowEnd: true,
      arrowWidth: 10,
    });

    // System clipboard exchange converts units, arrowhead width included.
    const text = serializeClipboard(clipboard, 'mm')!;
    const parsed = parseClipboard(text, 'cm')!;
    expect(parsed.entities[0]).toMatchObject({
      arrowStart: true,
      arrowEnd: true,
      arrowWidth: 1,
    });
  });

  it('includes line geometry referenced by a linear dimension and remaps its anchors', () => {
    const doc = document([line('l')], { dimensions: [linear('d')] });
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      dimensionIds: ['d'],
    })!;
    expect(clipboard.entities.map((entity) => entity.id)).toEqual(['l']);

    const result = pasteFromClipboard(doc, clipboard, { x: 20, y: 30 }, ids())!;
    const pastedLine = result.document.entities[1] as LineEntityData;
    const pasted = result.document.dimensions[1]!;
    if (pasted.type !== 'dimension_linear') throw new Error('wrong type');
    expect(pasted.id).not.toBe('d');
    expect(pasted.anchor1.entityId).toBe(pastedLine.id);
    expect(pasted.anchor2.entityId).toBe(pastedLine.id);
    expect(pasted.anchor1.fallbackPoint).toEqual({ x: 20, y: 30 });
    expect(pasted.anchor2.fallbackPoint).toEqual({ x: 30, y: 30 });
    expect(resolveAnchor(pasted.anchor1, result.document.entities)).toEqual({
      x: 20,
      y: 30,
    });
    expect(resolveAnchor(pasted.anchor2, result.document.entities)).toEqual({
      x: 30,
      y: 30,
    });
  });

  it('pastes a frozen dimension without requiring geometry', () => {
    const frozen = linear('d', '');
    const doc = document([], { dimensions: [frozen] });
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      dimensionIds: ['d'],
    })!;
    expect(clipboard.entities).toHaveLength(0);

    const result = pasteFromClipboard(doc, clipboard, { x: 7, y: 9 }, ids())!;
    expect(result.document.entities).toHaveLength(0);
    const pasted = result.document.dimensions[1]!;
    if (pasted.type !== 'dimension_linear') throw new Error('wrong type');
    expect(pasted.anchor1.entityId).toBe('');
    expect(pasted.anchor1.fallbackPoint).toEqual({ x: 7, y: 9 });
    expect(pasted.anchor2.fallbackPoint).toEqual({ x: 17, y: 9 });
  });

  it('includes a circle referenced by a radial dimension', () => {
    const radial: DimensionEntityData = {
      id: 'r',
      layerId: 'layer-0',
      type: 'dimension_radial',
      mode: 'radius',
      targetEntityId: 'c',
      leaderAngle: Math.PI / 4,
      leaderLength: 8,
    };
    const doc = document([circle('c')], { dimensions: [radial] });
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      dimensionIds: ['r'],
    })!;
    const result = pasteFromClipboard(doc, clipboard, { x: 10, y: 20 }, ids())!;
    const pastedCircle = result.document.entities[1]!;
    const pasted = result.document.dimensions[1]!;
    if (pasted.type !== 'dimension_radial') throw new Error('wrong type');
    expect(pastedCircle).toMatchObject({ center: { x: 15, y: 25 } });
    expect(pasted.targetEntityId).toBe(pastedCircle.id);
    expect(pasted.leaderAngle).toBe(Math.PI / 4);
  });

  it('includes an arc referenced by an arc length dimension', () => {
    const arcLength: DimensionEntityData = {
      id: 'al',
      layerId: 'layer-0',
      type: 'dimension_arcLength',
      targetEntityId: 'arc',
      arcOffset: 4,
      startAngle: 0.2,
      midAngle: 0.7,
      endAngle: 1.2,
    };
    const doc = document([arc('arc')], { dimensions: [arcLength] });
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      dimensionIds: ['al'],
    })!;
    const result = pasteFromClipboard(doc, clipboard, { x: 10, y: 20 }, ids())!;
    const pastedArc = result.document.entities[1]!;
    const pasted = result.document.dimensions[1]!;
    if (pasted.type !== 'dimension_arcLength') throw new Error('wrong type');
    expect(pastedArc).toMatchObject({ center: { x: 15, y: 25 } });
    expect(pasted.targetEntityId).toBe(pastedArc.id);
    expect(pasted.arcOffset).toBe(4);
    expect(pasted.startAngle).toBe(0.2);
    expect(pasted.midAngle).toBe(0.7);
    expect(pasted.endAngle).toBe(1.2);
  });

  it('includes both lines referenced by an angular dimension', () => {
    const angular: DimensionEntityData = {
      id: 'a',
      layerId: 'layer-0',
      type: 'dimension_angular',
      line1EntityId: 'l1',
      line2EntityId: 'l2',
      arcRadius: 5,
    };
    const doc = document(
      [line('l1'), line('l2', { x: 0, y: 0 }, { x: 0, y: 10 })],
      { dimensions: [angular] },
    );
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      dimensionIds: ['a'],
    })!;
    expect(clipboard.entities).toHaveLength(2);
    const result = pasteFromClipboard(doc, clipboard, { x: 1, y: 2 }, ids())!;
    const pasted = result.document.dimensions[1]!;
    if (pasted.type !== 'dimension_angular') throw new Error('wrong type');
    expect(result.entityIds).toContain(pasted.line1EntityId);
    expect(result.entityIds).toContain(pasted.line2EntityId);
  });

  it('includes hatch boundaries and remaps them on paste', () => {
    const doc = document([rectangle('r')], {
      hatches: [
        {
          id: 'h',
          layerId: 'layer-0',
          type: 'hatch',
          kind: 'pattern',
          pattern: 'cross-45',
          spacing: 2,
          angle: Math.PI / 4,
          boundaries: ['r'],
        },
      ],
    });
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      hatchIds: ['h'],
    })!;
    expect(clipboard.entities.map((entity) => entity.id)).toEqual(['r']);
    const result = pasteFromClipboard(doc, clipboard, { x: 30, y: 40 }, ids())!;
    const pastedRectangle = result.document.entities[1]!;
    const pasted = result.document.hatches![1]!;
    expect(pastedRectangle).toMatchObject({ origin: { x: 30, y: 40 } });
    expect(pasted.id).not.toBe('h');
    expect(pasted.boundaries).toEqual([pastedRectangle.id]);
    expect(pasted).toMatchObject({ pattern: 'cross-45', spacing: 2 });
  });

  it('keeps dimension and hatch locks on copy, paste and system exchange', () => {
    const doc = document([rectangle('r')], {
      dimensions: [{ ...linear('d', 'r'), locked: true }],
      hatches: [
        {
          id: 'h',
          layerId: 'layer-0',
          type: 'hatch',
          kind: 'solid',
          pattern: 'solid',
          spacing: 1,
          angle: 0,
          boundaries: ['r'],
          locked: true,
        },
      ],
    });
    const clipboard = copyToClipboard(doc, {
      entityIds: ['r'],
      dimensionIds: ['d'],
      hatchIds: ['h'],
    })!;
    expect(clipboard.dimensions[0]).toMatchObject({ locked: true });
    expect(clipboard.hatches[0]).toMatchObject({ locked: true });

    const result = pasteFromClipboard(doc, clipboard, { x: 30, y: 40 }, ids())!;
    expect(result.document.dimensions[1]).toMatchObject({ locked: true });
    expect(result.document.hatches![1]).toMatchObject({ locked: true });

    const text = serializeClipboard(clipboard, 'mm')!;
    const parsed = parseClipboard(text, 'mm')!;
    expect(parsed.dimensions[0]).toMatchObject({ locked: true });
    expect(parsed.hatches[0]).toMatchObject({ locked: true });

    const tampered = JSON.parse(text) as {
      dimensions: { locked: unknown }[];
    };
    tampered.dimensions[0]!.locked = 'yes';
    expect(parseClipboard(JSON.stringify(tampered), 'mm')).toBeNull();
  });

  it('uses the layer fallback and remaps groups for every pasted object type', () => {
    const target = { ...line('l'), layerId: 'missing', groupId: 'g' };
    const dimension = { ...linear('d'), layerId: 'missing', groupId: 'g' };
    const doc = document([target], { dimensions: [dimension] });
    const clipboard = copyToClipboard(doc, {
      entityIds: ['l'],
      dimensionIds: ['d'],
      hatchIds: [],
    })!;
    const result = pasteFromClipboard(
      doc,
      clipboard,
      { x: 0, y: 0 },
      ids(),
      () => 'layer-0',
    )!;
    const pastedLine = result.document.entities[1]!;
    const pastedDimension = result.document.dimensions[1]!;
    expect(pastedLine.layerId).toBe('layer-0');
    expect(pastedDimension.layerId).toBe('layer-0');
    expect(pastedLine.groupId).not.toBe('g');
    expect(pastedDimension.groupId).toBe(pastedLine.groupId);
  });

  it('rejects missing source references instead of creating dangling data', () => {
    const radial: DimensionEntityData = {
      id: 'r',
      layerId: 'layer-0',
      type: 'dimension_radial',
      mode: 'radius',
      targetEntityId: 'missing',
      leaderAngle: 0,
      leaderLength: 5,
    };
    expect(
      copyToClipboard(document([], { dimensions: [radial] }), {
        ...emptySelection,
        dimensionIds: ['r'],
      }),
    ).toBeNull();
    expect(
      copyToClipboard(document([]), {
        ...emptySelection,
        entityIds: ['missing'],
      }),
    ).toBeNull();
  });

  it('requires referenced geometry to be explicitly selected for cut', () => {
    const doc = document([line('l')], { dimensions: [linear('d')] });
    expect(
      copyToClipboard(doc, { ...emptySelection, dimensionIds: ['d'] }, true),
    ).toBeNull();
    expect(
      copyToClipboard(
        doc,
        { entityIds: ['l'], dimensionIds: ['d'], hatchIds: [] },
        true,
      ),
    ).not.toBeNull();
  });

  it('rejects a tampered non-internal clipboard without changing the document', () => {
    const doc = document([circle('c')], {
      dimensions: [
        {
          id: 'r',
          layerId: 'layer-0',
          type: 'dimension_radial',
          mode: 'radius',
          targetEntityId: 'c',
          leaderAngle: 0,
          leaderLength: 5,
        },
      ],
    });
    const clipboard = copyToClipboard(doc, {
      ...emptySelection,
      dimensionIds: ['r'],
    })!;
    clipboard.dimensions[0] = {
      ...clipboard.dimensions[0]!,
      targetEntityId: 'external',
    } as DimensionEntityData;
    const before = JSON.stringify(doc);
    expect(
      pasteFromClipboard(doc, clipboard, { x: 1, y: 1 }, ids()),
    ).toBeNull();
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('falls back only to a visible, unlocked layer', () => {
    const base = document([]).layers[0]!;
    const locked = { ...base, id: 'locked', locked: true };
    const hidden = { ...base, id: 'hidden', visible: false };
    const open = { ...base, id: 'open' };
    expect(clipboardFallbackLayer([locked, open], 'locked')?.id).toBe('open');
    expect(clipboardFallbackLayer([open, locked], 'open')?.id).toBe('open');
    expect(clipboardFallbackLayer([hidden, open], 'hidden')?.id).toBe('open');
    expect(clipboardFallbackLayer([locked, hidden], 'locked')).toBeNull();
  });

  it('creates independent ids and objects on repeated pastes', () => {
    const doc = document([line('l')], { dimensions: [linear('d')] });
    const clipboard = copyToClipboard(doc, {
      entityIds: ['l'],
      dimensionIds: ['d'],
      hatchIds: [],
    })!;
    const createIds = ids();
    const first = pasteFromClipboard(
      doc,
      clipboard,
      { x: 10, y: 0 },
      createIds,
    )!;
    const second = pasteFromClipboard(
      first.document,
      clipboard,
      { x: 20, y: 0 },
      createIds,
    )!;
    const allIds = [
      ...second.document.entities.map((entity) => entity.id),
      ...second.document.dimensions.map((dimension) => dimension.id),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(second.document.entities).toHaveLength(3);
    expect(second.document.dimensions).toHaveLength(3);
  });
});

describe('clipboard exchange format', () => {
  const exchangeDoc = () =>
    document([line('l'), rectangle('r')], {
      dimensions: [linear('d')],
      hatches: [
        {
          id: 'h',
          layerId: 'layer-0',
          type: 'hatch',
          kind: 'pattern',
          pattern: 'cross-45',
          spacing: 2,
          angle: Math.PI / 4,
          boundaries: ['r'],
        },
      ],
    });

  const exchangeClipboard = () =>
    copyToClipboard(exchangeDoc(), {
      entityIds: ['l', 'r'],
      dimensionIds: ['d'],
      hatchIds: ['h'],
    })!;

  it('round-trips clipboard data through validated JSON', () => {
    const clipboard = exchangeClipboard();
    const text = serializeClipboard(clipboard, 'mm')!;
    const envelope = JSON.parse(text);
    expect(envelope.format).toBe('scattocad-clipboard');
    expect(envelope.version).toBe(1);
    expect(envelope.units).toBe('mm');
    expect(envelope.bounds).toBeUndefined();

    const parsed = parseClipboard(text, 'mm')!;
    expect(parsed.entities).toEqual(clipboard.entities);
    expect(parsed.dimensions).toEqual(clipboard.dimensions);
    expect(parsed.hatches).toEqual(clipboard.hatches);
    expect(parsed.texts).toEqual(clipboard.texts);
    expect(parsed.bounds).toEqual(clipboard.bounds);
  });

  it('accepts legacy envelopes without a texts array', () => {
    const clipboard = copyToClipboard(document([line('l')]), {
      ...emptySelection,
      entityIds: ['l'],
    })!;
    const envelope = JSON.parse(serializeClipboard(clipboard, 'mm')!);
    delete envelope.texts;
    const parsed = parseClipboard(JSON.stringify(envelope), 'mm')!;
    expect(parsed.entities).toEqual(clipboard.entities);
    expect(parsed.texts).toEqual([]);
  });

  it('converts source units to target units keeping real-world sizes', () => {
    const clipboard = copyToClipboard(document([line('l')]), {
      ...emptySelection,
      entityIds: ['l'],
    })!;
    const text = serializeClipboard(clipboard, 'mm')!;

    const inches = parseClipboard(text, 'inch')!;
    const converted = inches.entities[0] as LineEntityData;
    expect(converted.start.x).toBeCloseTo(0);
    expect(converted.end.x).toBeCloseTo(10 / 25.4);
    expect(inches.bounds.maxX).toBeCloseTo(10 / 25.4);

    const back = parseClipboard(serializeClipboard(inches, 'inch')!, 'mm')!;
    expect((back.entities[0] as LineEntityData).end.x).toBeCloseTo(10);
    expect(back.bounds.maxX).toBeCloseTo(clipboard.bounds.maxX);
    expect(back.bounds.minX).toBeCloseTo(clipboard.bounds.minX);
  });

  it('rejects malformed JSON and wrong format, version or units', () => {
    expect(parseClipboard('not json', 'mm')).toBeNull();
    expect(parseClipboard('null', 'mm')).toBeNull();
    expect(parseClipboard('[]', 'mm')).toBeNull();
    expect(parseClipboard('{}', 'mm')).toBeNull();

    const envelope = JSON.parse(serializeClipboard(exchangeClipboard(), 'mm')!);
    expect(
      parseClipboard(
        JSON.stringify({ ...envelope, format: 'scattocad' }),
        'mm',
      ),
    ).toBeNull();
    expect(
      parseClipboard(JSON.stringify({ ...envelope, version: 2 }), 'mm'),
    ).toBeNull();
    expect(
      parseClipboard(JSON.stringify({ ...envelope, units: 'furlong' }), 'mm'),
    ).toBeNull();
    const missingHatches = { ...envelope };
    delete missingHatches.hatches;
    expect(parseClipboard(JSON.stringify(missingHatches), 'mm')).toBeNull();
  });

  it('rejects dangling dimension and hatch references', () => {
    const envelope = JSON.parse(serializeClipboard(exchangeClipboard(), 'mm')!);
    const danglingDimension = JSON.parse(JSON.stringify(envelope));
    danglingDimension.dimensions[0].anchor1.entityId = 'missing';
    expect(parseClipboard(JSON.stringify(danglingDimension), 'mm')).toBeNull();
    const danglingHatch = JSON.parse(JSON.stringify(envelope));
    danglingHatch.hatches[0].boundaries = ['missing'];
    expect(parseClipboard(JSON.stringify(danglingHatch), 'mm')).toBeNull();
  });

  it('rejects invalid geometry, duplicate ids and invalid layer refs', () => {
    const envelope = JSON.parse(serializeClipboard(exchangeClipboard(), 'mm')!);
    const badGeometry = JSON.parse(JSON.stringify(envelope));
    badGeometry.entities[0] = {
      id: 'l',
      layerId: 'layer-0',
      type: 'circle',
      center: { x: 0, y: 0 },
      radius: -1,
    };
    expect(parseClipboard(JSON.stringify(badGeometry), 'mm')).toBeNull();

    const nullEntity = JSON.parse(JSON.stringify(envelope));
    nullEntity.entities.push(null);
    expect(parseClipboard(JSON.stringify(nullEntity), 'mm')).toBeNull();

    const duplicate = JSON.parse(JSON.stringify(envelope));
    duplicate.entities.push({ ...duplicate.entities[0] });
    expect(parseClipboard(JSON.stringify(duplicate), 'mm')).toBeNull();

    const badLayer = JSON.parse(JSON.stringify(envelope));
    badLayer.entities[0].layerId = 42;
    expect(parseClipboard(JSON.stringify(badLayer), 'mm')).toBeNull();
  });

  it('ignores serialized bounds and recomputes them from geometry', () => {
    const text = serializeClipboard(exchangeClipboard(), 'mm')!;
    const expected = parseClipboard(text, 'mm')!.bounds;
    const tampered = {
      ...JSON.parse(text),
      bounds: { minX: -999, minY: -999, maxX: 999, maxY: 999 },
    };
    const parsed = parseClipboard(JSON.stringify(tampered), 'mm')!;
    expect(parsed.bounds).toEqual(expected);
    expect(parsed.bounds).not.toEqual(tampered.bounds);
  });

  it('validates before serializing and rejects empty clipboards', () => {
    const clipboard = exchangeClipboard();
    const tampered = JSON.parse(serializeClipboard(clipboard, 'mm')!);
    tampered.dimensions[0].anchor1.entityId = 'missing';
    expect(serializeClipboard(tampered, 'mm')).toBeNull();
    expect(
      serializeClipboard(
        {
          entities: [],
          dimensions: [],
          hatches: [],
          texts: [],
          bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
        },
        'mm',
      ),
    ).toBeNull();
    expect(
      parseClipboard(
        JSON.stringify({
          format: 'scattocad-clipboard',
          version: 1,
          units: 'mm',
          entities: [],
          dimensions: [],
          hatches: [],
        }),
        'mm',
      ),
    ).toBeNull();
  });
});
