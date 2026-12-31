import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addLine } from './create';
import { groupEntities, ungroupEntities } from './edit';
import { setDocumentDrawingSettings, setDocumentUnits } from './document';

let idCounter = 0;
function testId(): string {
  return `test-${++idCounter}`;
}

function makeDocument(): ScattoCadDocument {
  idCounter = 0;
  return createEmptyDocument({
    geometry: 'Layer 1',
    dimensions: 'Dimensions',
  });
}

function docWithTwoLines(): { doc: ScattoCadDocument; ids: string[] } {
  const doc = makeDocument();
  const first = addLine(
    doc,
    { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    testId,
  );
  if (!first.ok) throw new Error('Failed to create line');
  const second = addLine(
    first.document,
    { start: { x: 0, y: 5 }, end: { x: 10, y: 5 } },
    testId,
  );
  if (!second.ok) throw new Error('Failed to create line');
  return {
    doc: second.document,
    ids: second.document.entities.map((entity) => entity.id),
  };
}

describe('group commands', () => {
  it('groupEntities assigns one fresh group id', () => {
    const { doc, ids } = docWithTwoLines();
    const result = groupEntities(doc, { entityIds: ids }, testId);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const [a, b] = result.document.entities;
      expect(a!.groupId).toBeTruthy();
      expect(b!.groupId).toBe(a!.groupId);
      expect(result.changedIds.sort()).toEqual([...ids].sort());
    }
  });

  it('groupEntities rejects fewer than two entities and unknown ids', () => {
    const { doc, ids } = docWithTwoLines();
    const single = groupEntities(doc, { entityIds: [ids[0]!] }, testId);
    expect(single.ok).toBe(false);
    if (!single.ok) expect(single.error.code).toBe('INVALID_INPUT');

    const unknown = groupEntities(
      doc,
      { entityIds: [ids[0]!, 'nope'] },
      testId,
    );
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe('ENTITY_NOT_FOUND');
  });

  it('ungroupEntities clears the group id and no-ops without one', () => {
    const { doc, ids } = docWithTwoLines();
    const grouped = groupEntities(doc, { entityIds: ids }, testId);
    if (!grouped.ok) throw new Error('Failed to group');
    const result = ungroupEntities(grouped.document, { entityIds: ids });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities.every((e) => !e.groupId)).toBe(true);
      expect(result.changedIds.sort()).toEqual([...ids].sort());
    }
    if (!result.ok) throw new Error('Failed to ungroup');
    const noop = ungroupEntities(result.document, { entityIds: ids });
    expect(noop.ok).toBe(true);
    if (noop.ok) expect(noop.changedIds).toEqual([]);
  });
});

describe('setDocumentUnits command', () => {
  it('scales geometry so real-world sizes stay constant', () => {
    const { doc } = docWithTwoLines();
    // Default document units are mm; 10 mm -> 1 cm.
    const result = setDocumentUnits(doc, { units: 'cm' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.units).toBe('cm');
      const line = result.document.entities[0]!;
      if (line.type === 'line') {
        expect(line.end.x).toBeCloseTo(1);
      }
    }
  });

  it('no-ops on the current units and rejects invalid units', () => {
    const { doc } = docWithTwoLines();
    const noop = setDocumentUnits(doc, { units: doc.units });
    expect(noop.ok).toBe(true);
    if (noop.ok) {
      expect(noop.document).toBe(doc);
      expect(noop.changedIds).toEqual([]);
    }
    const invalid = setDocumentUnits(doc, { units: 'furlong' as never });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('INVALID_INPUT');
  });
});

describe('setDocumentDrawingSettings command', () => {
  it('merges partial settings and precision', () => {
    const { doc } = docWithTwoLines();
    const result = setDocumentDrawingSettings(doc, {
      settings: { gridSpacing: 25, hitRadiusPx: 20 },
      precision: 3,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.drawingSettings?.gridSpacing).toBe(25);
      expect(result.document.drawingSettings?.hitRadiusPx).toBe(20);
      expect(result.document.precision).toBe(3);
      // Untouched fields keep their defaults.
      expect(result.document.drawingSettings?.gridSubdivisions).toBe(1);
    }
  });

  it('no-ops on unchanged values', () => {
    const { doc } = docWithTwoLines();
    const result = setDocumentDrawingSettings(doc, {
      settings: { gridSubdivisions: 1 },
      precision: doc.precision,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document).toBe(doc);
      expect(result.changedIds).toEqual([]);
    }
  });

  it('rejects invalid values like serializeDocument', () => {
    const { doc } = docWithTwoLines();
    const badRadius = setDocumentDrawingSettings(doc, {
      settings: { hitRadiusPx: 150 },
    });
    expect(badRadius.ok).toBe(false);
    if (!badRadius.ok) expect(badRadius.error.code).toBe('INVALID_INPUT');

    const badPrecision = setDocumentDrawingSettings(doc, { precision: 13 });
    expect(badPrecision.ok).toBe(false);
    if (!badPrecision.ok) expect(badPrecision.error.code).toBe('INVALID_INPUT');

    const badGrid = setDocumentDrawingSettings(doc, {
      settings: { gridSpacing: -5 },
    });
    expect(badGrid.ok).toBe(false);
  });

  it('rejects settings that are not an object', () => {
    const { doc } = docWithTwoLines();
    const asString = setDocumentDrawingSettings(doc, {
      settings: 'abc' as never,
    });
    expect(asString.ok).toBe(false);
    if (!asString.ok) expect(asString.error.code).toBe('INVALID_INPUT');

    const asArray = setDocumentDrawingSettings(doc, {
      settings: ['gridSpacing'] as never,
    });
    expect(asArray.ok).toBe(false);
    if (!asArray.ok) expect(asArray.error.code).toBe('INVALID_INPUT');
  });
});
