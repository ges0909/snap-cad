import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addLine, addRectangle } from './create';
import {
  addText,
  createHatch,
  editHatch,
  editText,
  fillHatch,
} from './annotations';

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

function docWithRectangle(): ScattoCadDocument {
  const doc = makeDocument();
  const result = addRectangle(
    doc,
    { origin: { x: 0, y: 0 }, width: 10, height: 10 },
    testId,
  );
  if (!result.ok) throw new Error('Failed to create test rectangle');
  return result.document;
}

describe('text commands', () => {
  it('addText creates a trimmed text annotation on the active layer', () => {
    const doc = makeDocument();
    const result = addText(
      doc,
      { position: { x: 1, y: 2 }, text: '  Kitchen  ', height: 5 },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.texts).toHaveLength(1);
      const text = result.document.texts![0]!;
      expect(text.text).toBe('Kitchen');
      expect(text.height).toBe(5);
      expect(text.layerId).toBe(doc.activeLayerId);
      expect(result.changedIds).toEqual([text.id]);
    }
  });

  it('addText rejects empty text and non-positive height', () => {
    const doc = makeDocument();
    const empty = addText(
      doc,
      { position: { x: 0, y: 0 }, text: '   ', height: 5 },
      testId,
    );
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe('INVALID_INPUT');
    const flat = addText(
      doc,
      { position: { x: 0, y: 0 }, text: 'A', height: 0 },
      testId,
    );
    expect(flat.ok).toBe(false);
    if (!flat.ok) expect(flat.error.code).toBe('INVALID_INPUT');
  });

  it('text commands reject multiline content without changing the document', () => {
    const doc = makeDocument();
    const added = addText(
      doc,
      { position: { x: 0, y: 0 }, text: 'A', height: 5 },
      testId,
    );
    if (!added.ok) throw new Error('Failed to add text');
    const textId = added.document.texts![0]!.id;

    const created = addText(
      doc,
      { position: { x: 0, y: 0 }, text: 'A\nB', height: 5 },
      testId,
    );
    expect(created.ok).toBe(false);
    if (!created.ok) {
      expect(created.error.code).toBe('INVALID_INPUT');
      expect(created.document).toBe(doc);
    }

    const edited = editText(added.document, { textId, text: 'A\rB' });
    expect(edited.ok).toBe(false);
    if (!edited.ok) {
      expect(edited.error.code).toBe('INVALID_INPUT');
      expect(edited.document).toBe(added.document);
    }
  });

  it('addText rejects a locked target layer', () => {
    const doc = makeDocument();
    doc.layers[0]!.locked = true;
    const result = addText(
      doc,
      { position: { x: 0, y: 0 }, text: 'A', height: 5 },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('LAYER_LOCKED');
  });

  it('editText updates fields and treats identical values as a no-op', () => {
    const doc = makeDocument();
    const added = addText(
      doc,
      { position: { x: 0, y: 0 }, text: 'A', height: 5 },
      testId,
    );
    if (!added.ok) throw new Error('Failed to add text');
    const textId = added.document.texts![0]!.id;

    const edited = editText(added.document, { textId, text: 'B', height: 8 });
    expect(edited.ok).toBe(true);
    if (edited.ok) {
      expect(edited.document.texts![0]!.text).toBe('B');
      expect(edited.document.texts![0]!.height).toBe(8);
      expect(edited.changedIds).toEqual([textId]);
    }

    const noop = editText(added.document, { textId, text: 'A', height: 5 });
    expect(noop.ok).toBe(true);
    if (noop.ok) {
      expect(noop.changedIds).toEqual([]);
      expect(noop.document).toBe(added.document);
    }
  });

  it('editText rejects locked texts and unknown ids', () => {
    const doc = makeDocument();
    const added = addText(
      doc,
      { position: { x: 0, y: 0 }, text: 'A', height: 5 },
      testId,
    );
    if (!added.ok) throw new Error('Failed to add text');
    const textId = added.document.texts![0]!.id;
    const lockedDoc: ScattoCadDocument = {
      ...added.document,
      texts: added.document.texts!.map((t) => ({ ...t, locked: true })),
    };
    const locked = editText(lockedDoc, { textId, text: 'B' });
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.error.code).toBe('ENTITY_LOCKED');

    const missing = editText(added.document, { textId: 'nope', text: 'B' });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('ENTITY_NOT_FOUND');
  });
});

describe('hatch commands', () => {
  it('createHatch builds a pattern hatch on closed boundaries', () => {
    const doc = docWithRectangle();
    const boundaryId = doc.entities[0]!.id;
    const result = createHatch(doc, { boundaryIds: [boundaryId] }, testId);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const hatch = result.document.hatches![0]!;
      expect(hatch.kind).toBe('pattern');
      expect(hatch.pattern).toBe('lines-45');
      expect(hatch.boundaries).toEqual([boundaryId]);
      expect(hatch.spacing).toBeGreaterThan(0);
    }
  });

  it('createHatch solid fill uses the pattern values', () => {
    const doc = docWithRectangle();
    const boundaryId = doc.entities[0]!.id;
    const result = createHatch(
      doc,
      { boundaryIds: [boundaryId], kind: 'solid', spacing: 99, angle: 1 },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const hatch = result.document.hatches![0]!;
      expect(hatch.kind).toBe('solid');
      // Solid ignores the passed spacing/angle and uses the pattern values.
      expect(hatch.spacing).toBe(2);
      expect(hatch.angle).toBeCloseTo(Math.PI / 4);
    }
  });

  it('createHatch rejects open boundaries, unknown patterns and missing entities', () => {
    const doc = makeDocument();
    const line = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line.ok) throw new Error('Failed to create test line');
    const lineId = line.document.entities[0]!.id;

    const open = createHatch(line.document, { boundaryIds: [lineId] }, testId);
    expect(open.ok).toBe(false);
    if (!open.ok) expect(open.error.code).toBe('INVALID_INPUT');

    const rectDoc = docWithRectangle();
    const rectId = rectDoc.entities[0]!.id;
    const pattern = createHatch(
      rectDoc,
      { boundaryIds: [rectId], patternId: 'nope' },
      testId,
    );
    expect(pattern.ok).toBe(false);
    if (!pattern.ok) expect(pattern.error.code).toBe('INVALID_INPUT');

    const missing = createHatch(rectDoc, { boundaryIds: ['nope'] }, testId);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('ENTITY_NOT_FOUND');
  });

  it('hatch create and edit reject spacing that would be clamped', () => {
    const doc = docWithRectangle();
    const boundaryId = doc.entities[0]!.id;
    const dense = createHatch(
      doc,
      { boundaryIds: [boundaryId], spacing: 0.0001 },
      testId,
    );
    expect(dense.ok).toBe(false);
    if (!dense.ok) expect(dense.error.code).toBe('INVALID_INPUT');
    expect(dense.document).toBe(doc);

    const created = createHatch(doc, { boundaryIds: [boundaryId] }, testId);
    if (!created.ok) throw new Error('Failed to create hatch');
    const hatchId = created.document.hatches![0]!.id;
    const edited = editHatch(created.document, {
      hatchId,
      spacing: 0.0001,
    });
    expect(edited.ok).toBe(false);
    if (!edited.ok) expect(edited.error.code).toBe('INVALID_INPUT');
    expect(edited.document).toBe(created.document);
  });

  it('fillHatch converts a pattern hatch to solid and no-ops on solid', () => {
    const doc = docWithRectangle();
    const boundaryId = doc.entities[0]!.id;
    const created = createHatch(doc, { boundaryIds: [boundaryId] }, testId);
    if (!created.ok) throw new Error('Failed to create hatch');
    const hatchId = created.document.hatches![0]!.id;

    const filled = fillHatch(created.document, { hatchId });
    expect(filled.ok).toBe(true);
    if (filled.ok) {
      expect(filled.document.hatches![0]!.kind).toBe('solid');
      expect(filled.changedIds).toEqual([hatchId]);
    }

    const again = fillHatch(filled.ok ? filled.document : doc, { hatchId });
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.changedIds).toEqual([]);
  });

  it('fillHatch rejects locked hatches', () => {
    const doc = docWithRectangle();
    const boundaryId = doc.entities[0]!.id;
    const created = createHatch(doc, { boundaryIds: [boundaryId] }, testId);
    if (!created.ok) throw new Error('Failed to create hatch');
    const hatchId = created.document.hatches![0]!.id;
    const lockedDoc: ScattoCadDocument = {
      ...created.document,
      hatches: created.document.hatches!.map((h) => ({ ...h, locked: true })),
    };
    const result = fillHatch(lockedDoc, { hatchId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_LOCKED');
  });
});
