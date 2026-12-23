import { describe, expect, it } from 'vitest';
import type { SnapCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addLine } from './create';
import { findLastAgentBatch } from './batches';

let idCounter = 0;
function testId(): string {
  return `test-${++idCounter}`;
}

function makeDocument(): SnapCadDocument {
  idCounter = 0;
  return createEmptyDocument({
    geometry: 'Layer 1',
    dimensions: 'Dimensions',
  });
}

describe('agent batches', () => {
  it('findLastAgentBatch returns the most recent batch', () => {
    let doc = makeDocument();
    const line1Result = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line1Result.ok) throw new Error('Failed');
    doc = line1Result.document;
    const line2Result = addLine(
      doc,
      { start: { x: 0, y: 10 }, end: { x: 10, y: 10 } },
      testId,
    );
    if (!line2Result.ok) throw new Error('Failed');
    doc = line2Result.document;

    doc.entities = doc.entities.map((e, i) => ({
      ...e,
      provenance: 'agent' as const,
      batchId: i === 0 ? 'batch-1' : 'batch-2',
    }));

    const found = findLastAgentBatch(doc);
    expect(found).not.toBeNull();
    expect(found!.batchId).toBe('batch-2');
    expect(found!.entities).toHaveLength(1);
  });

  it('findLastAgentBatch returns null without agent entities', () => {
    const doc = makeDocument();
    expect(findLastAgentBatch(doc)).toBeNull();
  });
});
