import { describe, expect, it } from 'vitest';
import type { SnapCadDocument } from '../storage/DocumentSchema';
import { createEmptyDocument } from '../layers/LayerManager';
import { addLine, addCircle } from './create';
import {
  acceptProposal,
  createProposal,
  findByBatchId,
  findLastAgentBatch,
  rejectProposal,
} from './proposal';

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

describe('proposal commands', () => {
  it('createProposal tags entities with provenance and batchId', () => {
    const doc = makeDocument();
    const lineResult = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!lineResult.ok) throw new Error('Failed');
    const line = lineResult.data!.entity;

    const proposal = createProposal([line], [], [], testId);
    expect(proposal.entities).toHaveLength(1);
    expect(proposal.entities[0]!.provenance).toBe('agent');
    expect(proposal.entities[0]!.batchId).toBe(proposal.proposalId);
  });

  it('acceptProposal merges entities into document', () => {
    let doc = makeDocument();
    const lineResult = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!lineResult.ok) throw new Error('Failed');
    const line = lineResult.data!.entity;

    const proposal = createProposal([line], [], [], testId);
    const result = acceptProposal(doc, proposal, testId);

    expect(result.document.entities).toHaveLength(1);
    expect(result.entityIds).toHaveLength(1);
    expect(result.document.entities[0]!.provenance).toBe('agent');
  });

  it('acceptProposal creates needed layers', () => {
    const doc = makeDocument();
    const lineResult = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!lineResult.ok) throw new Error('Failed');
    const line = { ...lineResult.data!.entity, layerId: 'new-layer-id' };

    const proposal = createProposal(
      [line],
      [],
      [{ id: 'new-layer-id', name: 'Agent Layer' }],
      testId,
    );
    const result = acceptProposal(doc, proposal, testId);

    expect(result.document.layers).toHaveLength(3); // 2 default + 1 new
    expect(result.createdLayerIds).toHaveLength(1);
    expect(result.document.entities[0]!.layerId).toBe('new-layer-id');
  });

  it('rejectProposal returns original document', () => {
    const doc = makeDocument();
    const proposal = createProposal([], [], [], testId);
    const result = rejectProposal(doc, proposal);
    expect(result).toBe(doc);
  });

  it('findByBatchId finds entities by batchId', () => {
    let doc = makeDocument();
    const lineResult = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!lineResult.ok) throw new Error('Failed');
    doc = lineResult.document;
    const line = doc.entities[0]!;

    const tagged = {
      ...line,
      provenance: 'agent' as const,
      batchId: 'batch-1',
    };
    doc.entities = [tagged];

    const found = findByBatchId(doc, 'batch-1');
    expect(found.entities).toHaveLength(1);
    expect(found.dimensions).toHaveLength(0);
  });

  it('findLastAgentBatch returns the most recent batch', () => {
    let doc = makeDocument();
    const line1Result = addLine(
      doc,
      { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      testId,
    );
    if (!line1Result.ok) throw new Error('Failed');
    doc = line1Result.document;
    const line1Result2 = addLine(
      doc,
      { start: { x: 0, y: 10 }, end: { x: 10, y: 10 } },
      testId,
    );
    if (!line1Result2.ok) throw new Error('Failed');
    doc = line1Result2.document;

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
});
