import { describe, expect, it } from 'vitest';
import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addLine } from './create';
import { copyClipboard, pasteClipboard } from './clipboard';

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

function docWithLine(): { doc: ScattoCadDocument; lineId: string } {
  const doc = makeDocument();
  const result = addLine(
    doc,
    { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    testId,
  );
  if (!result.ok) throw new Error('Failed to create line');
  return { doc: result.document, lineId: result.document.entities[0]!.id };
}

describe('clipboard copy command', () => {
  it('serializes a selection into the exchange envelope', () => {
    const { doc, lineId } = docWithLine();
    const result = copyClipboard(doc, { entityIds: [lineId] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.changedIds).toEqual([]);
      expect(result.document).toBe(doc);
      const envelope = JSON.parse(result.data!.data) as {
        format: string;
        entities: { id: string }[];
      };
      expect(envelope.format).toBe('scattocad-clipboard');
      expect(envelope.entities).toHaveLength(1);
      expect(envelope.entities[0]!.id).toBe(lineId);
    }
  });

  it('rejects unknown ids and empty selections', () => {
    const { doc } = docWithLine();
    const unknown = copyClipboard(doc, { entityIds: ['nope'] });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe('ENTITY_NOT_FOUND');

    const empty = copyClipboard(doc, {});
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe('INVALID_INPUT');
  });
});

describe('clipboard paste command', () => {
  it('pastes copied data centered on the target point with fresh ids', () => {
    const { doc, lineId } = docWithLine();
    const copied = copyClipboard(doc, { entityIds: [lineId] });
    if (!copied.ok) throw new Error('Failed to copy');
    const result = pasteClipboard(
      doc,
      { data: copied.data!.data, center: { x: 100, y: 50 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.entities).toHaveLength(2);
      const pasted = result.document.entities[1]!;
      expect(pasted.id).not.toBe(lineId);
      if (pasted.type === 'line') {
        // Original bounds center is (5, 0); pasted center must be (100, 50).
        expect((pasted.start.x + pasted.end.x) / 2).toBeCloseTo(100);
        expect((pasted.start.y + pasted.end.y) / 2).toBeCloseTo(50);
      }
      expect(result.changedIds).toContain(pasted.id);
    }
  });

  it('round-trips into a fresh document', () => {
    const { doc, lineId } = docWithLine();
    const copied = copyClipboard(doc, { entityIds: [lineId] });
    if (!copied.ok) throw new Error('Failed to copy');
    const target = makeDocument();
    const result = pasteClipboard(
      target,
      { data: copied.data!.data, center: { x: 0, y: 0 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.document.entities).toHaveLength(1);
  });

  it('rejects invalid data and missing center', () => {
    const { doc } = docWithLine();
    const badData = pasteClipboard(
      doc,
      { data: 'not json', center: { x: 0, y: 0 } },
      testId,
    );
    expect(badData.ok).toBe(false);
    if (!badData.ok) expect(badData.error.code).toBe('INVALID_INPUT');

    const badCenter = pasteClipboard(
      doc,
      { data: '{}', center: { x: Number.NaN, y: 0 } },
      testId,
    );
    expect(badCenter.ok).toBe(false);
    if (!badCenter.ok) expect(badCenter.error.code).toBe('NON_FINITE_NUMBER');
  });

  it('rejects paste when no editable layer exists', () => {
    const { doc, lineId } = docWithLine();
    const copied = copyClipboard(doc, { entityIds: [lineId] });
    if (!copied.ok) throw new Error('Failed to copy');
    const lockedDoc: ScattoCadDocument = {
      ...doc,
      layers: doc.layers.map((layer) => ({ ...layer, locked: true })),
    };
    const result = pasteClipboard(
      lockedDoc,
      { data: copied.data!.data, center: { x: 0, y: 0 } },
      testId,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('LAYER_LOCKED');
  });

  it('falls back to an editable layer when the source layer is locked', () => {
    const { doc, lineId } = docWithLine();
    const copied = copyClipboard(doc, { entityIds: [lineId] });
    if (!copied.ok) throw new Error('Failed to copy');
    const geometryLayerId = doc.entities[0]!.layerId;
    // Lock the source layer in the target; the dimensions layer stays editable.
    const target: ScattoCadDocument = {
      ...doc,
      layers: doc.layers.map((layer) =>
        layer.id === geometryLayerId ? { ...layer, locked: true } : layer,
      ),
    };
    const result = pasteClipboard(
      target,
      { data: copied.data!.data, center: { x: 0, y: 0 } },
      testId,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const pasted = result.document.entities[1]!;
      expect(pasted.layerId).not.toBe(geometryLayerId);
      expect(
        target.layers.some(
          (layer) => layer.id === pasted.layerId && !layer.locked,
        ),
      ).toBe(true);
    }
  });
});
