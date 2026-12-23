import type {
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  SnapCadDocument,
} from '../storage/DocumentSchema';
import { createDefaultLayer } from '../layers/LayerManager';
import type { IdGenerator } from './types';
import { defaultIdGenerator } from './types';

/**
 * A proposal is a set of entities and dimensions tagged with a proposalId
 * that have not yet been accepted into the document.
 */
export interface Proposal {
  proposalId: string;
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
  /** Layers that need to be created on accept. */
  neededLayers: Array<{
    id: string;
    name: string;
    color?: string;
    lineWidth?: number;
    lineStyle?: 'solid' | 'dashed' | 'center' | 'hidden';
  }>;
}

export function createProposal(
  entities: GeometryEntityData[],
  dimensions: DimensionEntityData[],
  neededLayers: Proposal['neededLayers'] = [],
  generateId: IdGenerator = defaultIdGenerator,
): Proposal {
  const proposalId = generateId();
  // Tag all entities and dimensions with provenance="agent" and the proposalId as batchId
  const taggedEntities = entities.map((e) => ({
    ...e,
    provenance: 'agent' as const,
    batchId: proposalId,
  }));
  const taggedDimensions = dimensions.map((d) => ({
    ...d,
    provenance: 'agent' as const,
    batchId: proposalId,
  }));
  return {
    proposalId,
    entities: taggedEntities,
    dimensions: taggedDimensions,
    neededLayers,
  };
}

/**
 * Accept a proposal: merge its entities/dimensions into the document,
 * creating needed layers first. Returns the new document and the IDs
 * of created layers.
 */
export function acceptProposal(
  document: SnapCadDocument,
  proposal: Proposal,
  generateId: IdGenerator = defaultIdGenerator,
): {
  document: SnapCadDocument;
  createdLayerIds: string[];
  entityIds: string[];
  dimensionIds: string[];
} {
  // Create needed layers that don't exist yet
  const existingLayerIds = new Set(document.layers.map((l) => l.id));
  const layersToAdd: LayerData[] = [];
  const createdLayerIds: string[] = [];
  const layerIdMap = new Map<string, string>();

  for (const needed of proposal.neededLayers) {
    if (existingLayerIds.has(needed.id)) {
      layerIdMap.set(needed.id, needed.id);
      continue;
    }
    const newLayer: LayerData = {
      ...createDefaultLayer(needed.id),
      name: needed.name,
      ...(needed.color !== undefined ? { color: needed.color } : {}),
      ...(needed.lineWidth !== undefined
        ? { lineWidth: needed.lineWidth }
        : {}),
      ...(needed.lineStyle !== undefined
        ? { lineStyle: needed.lineStyle }
        : {}),
    };
    layersToAdd.push(newLayer);
    createdLayerIds.push(newLayer.id);
    layerIdMap.set(needed.id, newLayer.id);
  }

  // Remap entity/dimension layerIds if needed
  const remapLayerId = (layerId: string): string =>
    layerIdMap.get(layerId) ?? layerId;

  const entities = proposal.entities.map((e) => ({
    ...e,
    layerId: remapLayerId(e.layerId),
  }));
  const dimensions = proposal.dimensions.map((d) => ({
    ...d,
    layerId: remapLayerId(d.layerId),
  }));

  return {
    document: {
      ...document,
      layers: [...document.layers, ...layersToAdd],
      entities: [...document.entities, ...entities],
      dimensions: [...document.dimensions, ...dimensions],
    },
    createdLayerIds,
    entityIds: entities.map((e) => e.id),
    dimensionIds: dimensions.map((d) => d.id),
  };
}

/**
 * Reject a proposal: simply discard it. Returns the original document.
 */
export function rejectProposal(
  document: SnapCadDocument,
  _proposal: Proposal,
): SnapCadDocument {
  return document;
}

/**
 * Find all entities/dimensions belonging to a given batchId.
 */
export function findByBatchId(
  document: SnapCadDocument,
  batchId: string,
): {
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
} {
  return {
    entities: document.entities.filter((e) => e.batchId === batchId),
    dimensions: document.dimensions.filter((d) => d.batchId === batchId),
  };
}

/**
 * Find the most recent agent batch (by batchId).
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
