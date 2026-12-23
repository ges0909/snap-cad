import type {
  DimensionEntityData,
  GeometryEntityData,
  SnapCadDocument,
} from '../storage/DocumentSchema';

/**
 * Find the most recent agent batch (by batchId). Agent-created entities and
 * dimensions carry provenance="agent" and a batchId identifying the session
 * that created them.
 */
export function findLastAgentBatch(document: SnapCadDocument): {
  batchId: string;
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
} | null {
  const batches = new Map<
    string,
    { entities: GeometryEntityData[]; dimensions: DimensionEntityData[] }
  >();
  for (const e of document.entities) {
    if (e.provenance === 'agent' && e.batchId) {
      if (!batches.has(e.batchId))
        batches.set(e.batchId, { entities: [], dimensions: [] });
      batches.get(e.batchId)!.entities.push(e);
    }
  }
  for (const d of document.dimensions) {
    if (d.provenance === 'agent' && d.batchId) {
      if (!batches.has(d.batchId))
        batches.set(d.batchId, { entities: [], dimensions: [] });
      batches.get(d.batchId)!.dimensions.push(d);
    }
  }
  if (batches.size === 0) return null;
  // Return the last batch (most recently added)
  const lastBatchId = [...batches.keys()].pop()!;
  const batch = batches.get(lastBatchId)!;
  return { batchId: lastBatchId, ...batch };
}
