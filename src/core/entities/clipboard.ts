import type {
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  Point2D,
  ScattoCadDocument,
  TextEntityData,
  UnitSystem,
} from '../storage/DocumentSchema';
import {
  migrateLegacyPerpendicularChains,
  validateDocument,
} from '../storage/serialization';
import { UNIT_SYSTEMS } from '../storage/DocumentSchema';
import { convertDocumentUnits } from '../storage/unitConversion';
import {
  boundsOf,
  cloneEntities,
  entityBounds,
  unionBounds,
  type Bounds,
} from './geometry';
import { dimensionBounds, resolveDimension } from './dimensions';
import { hatchLoops } from './hatch';
import { textBounds } from './text';

export interface ClipboardSelection {
  entityIds: readonly string[];
  dimensionIds: readonly string[];
  hatchIds: readonly string[];
  textIds?: readonly string[];
}

/** A self-contained clipboard: referenced geometry travels with dimensions and hatches. */
export interface ClipboardData {
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
  hatches: HatchEntityData[];
  texts: TextEntityData[];
  bounds: Bounds;
}

export interface ClipboardPaste {
  document: ScattoCadDocument;
  entityIds: string[];
  dimensionIds: string[];
  hatchIds: string[];
  textIds: string[];
}

/** System-clipboard exchange envelope. Bounds are never serialized; the
 *  parser recomputes them from the geometry. */
interface ClipboardEnvelope {
  format: 'scattocad-clipboard';
  version: 1;
  units: UnitSystem;
  entities: GeometryEntityData[];
  dimensions: DimensionEntityData[];
  hatches: HatchEntityData[];
  texts?: TextEntityData[];
}

const CLIPBOARD_FORMAT = 'scattocad-clipboard';

/** Active layer when editable, otherwise the first visible, unlocked layer. */
export function clipboardFallbackLayer(
  layers: readonly LayerData[],
  activeLayerId: string,
): LayerData | null {
  return (
    layers.find(
      (layer) => layer.id === activeLayerId && layer.visible && !layer.locked,
    ) ??
    layers.find((layer) => layer.visible && !layer.locked) ??
    null
  );
}

function dimensionReferences(dimension: DimensionEntityData): string[] {
  if (
    dimension.type === 'dimension_perpendicularBaseline' ||
    dimension.type === 'dimension_perpendicularChain'
  )
    return [
      dimension.baselineEntityId,
      dimension.anchor1.entityId,
      dimension.anchor2.entityId,
    ].filter((id) => id !== '');
  if (dimension.type === 'dimension_radial') return [dimension.targetEntityId];
  if (dimension.type === 'dimension_arcLength')
    return [dimension.targetEntityId];
  if (dimension.type === 'dimension_centerLine')
    return [dimension.targetEntityId];
  if (dimension.type === 'dimension_balloon')
    return [dimension.anchor.entityId].filter((id) => id !== '');
  if (dimension.type === 'dimension_angular')
    return [dimension.line1EntityId, dimension.line2EntityId];
  return [dimension.anchor1.entityId, dimension.anchor2.entityId].filter(
    (id) => id !== '',
  );
}

function clipboardBounds(
  document: ScattoCadDocument,
  entities: readonly GeometryEntityData[],
  dimensions: readonly DimensionEntityData[],
  hatches: readonly HatchEntityData[],
  texts: readonly TextEntityData[],
): Bounds | null {
  let bounds: Bounds | null = null;
  for (const entity of entities)
    bounds = unionBounds(bounds, entityBounds(entity));
  for (const dimension of dimensions)
    bounds = unionBounds(
      bounds,
      dimensionBounds(resolveDimension(dimension, document)),
    );
  for (const hatch of hatches) {
    const points = hatchLoops(document, hatch).flat();
    bounds = unionBounds(bounds, points.length > 0 ? boundsOf(points) : null);
  }
  for (const text of texts) bounds = unionBounds(bounds, textBounds(text));
  return bounds;
}

/**
 * Copies the explicit selection plus geometry referenced by its dimensions and
 * hatches. The dependency closure makes every later paste self-contained.
 * Missing source references reject the copy instead of producing dangling data.
 * With requireExplicitDependencies, referenced geometry must already be selected;
 * this keeps Cut from silently duplicating dependency geometry on a later paste.
 */
export function copyToClipboard(
  document: ScattoCadDocument,
  selection: ClipboardSelection,
  requireExplicitDependencies = false,
): ClipboardData | null {
  const selectedEntityIds = new Set(selection.entityIds);
  const selectedDimensionIds = new Set(selection.dimensionIds);
  const selectedHatchIds = new Set(selection.hatchIds);
  const selectedTextIds = new Set(selection.textIds ?? []);
  if (
    selectedEntityIds.size +
      selectedDimensionIds.size +
      selectedHatchIds.size +
      selectedTextIds.size ===
    0
  )
    return null;

  const dimensions = document.dimensions.filter((dimension) =>
    selectedDimensionIds.has(dimension.id),
  );
  const hatches = (document.hatches ?? []).filter((hatch) =>
    selectedHatchIds.has(hatch.id),
  );
  const texts = (document.texts ?? []).filter((text) =>
    selectedTextIds.has(text.id),
  );
  if (
    dimensions.length !== selectedDimensionIds.size ||
    hatches.length !== selectedHatchIds.size ||
    texts.length !== selectedTextIds.size
  )
    return null;

  const entityIds = new Set(selectedEntityIds);
  for (const dimension of dimensions) {
    for (const id of dimensionReferences(dimension)) {
      if (!document.entities.some((entity) => entity.id === id)) return null;
      entityIds.add(id);
    }
  }
  for (const hatch of hatches) {
    for (const id of hatch.boundaries) {
      if (!document.entities.some((entity) => entity.id === id)) return null;
      entityIds.add(id);
    }
  }

  if (requireExplicitDependencies && entityIds.size !== selectedEntityIds.size)
    return null;

  const entities = document.entities.filter((entity) =>
    entityIds.has(entity.id),
  );
  if (entities.length !== entityIds.size) return null;

  const bounds = clipboardBounds(
    document,
    entities,
    dimensions,
    hatches,
    texts,
  );
  if (!bounds) return null;

  return { entities, dimensions, hatches, texts, bounds };
}

function referencesAreInternal(
  clipboard: Pick<ClipboardData, 'entities' | 'dimensions' | 'hatches'>,
): boolean {
  const entityIds = new Set(clipboard.entities.map((entity) => entity.id));
  return (
    clipboard.dimensions.every((dimension) =>
      dimensionReferences(dimension).every((id) => entityIds.has(id)),
    ) &&
    clipboard.hatches.every((hatch) =>
      hatch.boundaries.every((id) => entityIds.has(id)),
    )
  );
}

/** Pastes a self-contained clipboard with fresh ids and remapped references. */
export function pasteFromClipboard(
  document: ScattoCadDocument,
  clipboard: ClipboardData,
  delta: Point2D,
  createId: () => string,
  resolveLayerId: (layerId: string) => string = (layerId) => layerId,
): ClipboardPaste | null {
  if (
    clipboard.entities.length +
      clipboard.dimensions.length +
      clipboard.hatches.length +
      clipboard.texts.length ===
      0 ||
    !referencesAreInternal(clipboard)
  )
    return null;

  const entities = cloneEntities(
    clipboard.entities,
    delta,
    createId,
    resolveLayerId,
  );
  const entityIdMap = new Map(
    clipboard.entities.map((entity, index) => [entity.id, entities[index]!.id]),
  );
  const groupIdMap = new Map<string, string>();
  clipboard.entities.forEach((entity, index) => {
    const groupId = entities[index]!.groupId;
    if (entity.groupId && groupId) groupIdMap.set(entity.groupId, groupId);
  });

  function withFreshBase<
    T extends { id: string; layerId: string; groupId?: string },
  >(object: T): T {
    let groupId = object.groupId;
    if (groupId) {
      const mapped = groupIdMap.get(groupId) ?? createId();
      groupIdMap.set(groupId, mapped);
      groupId = mapped;
    }
    return {
      ...object,
      id: createId(),
      layerId: resolveLayerId(object.layerId),
      ...(groupId ? { groupId } : {}),
    };
  }

  const movePoint = (point: Point2D): Point2D => ({
    x: point.x + delta.x,
    y: point.y + delta.y,
  });
  const moveAnchor = (anchor: DimensionAnchorRef): DimensionAnchorRef => ({
    ...anchor,
    entityId: anchor.entityId ? entityIdMap.get(anchor.entityId)! : '',
    fallbackPoint: movePoint(anchor.fallbackPoint),
  });

  const dimensions = clipboard.dimensions.map((dimension) => {
    if (
      dimension.type === 'dimension_perpendicularBaseline' ||
      dimension.type === 'dimension_perpendicularChain'
    )
      return {
        ...withFreshBase(dimension),
        baselineEntityId: entityIdMap.get(dimension.baselineEntityId)!,
        anchor1: moveAnchor(dimension.anchor1),
        anchor2: moveAnchor(dimension.anchor2),
      };
    if (dimension.type === 'dimension_radial')
      return {
        ...withFreshBase(dimension),
        targetEntityId: entityIdMap.get(dimension.targetEntityId)!,
      };
    if (dimension.type === 'dimension_arcLength')
      return {
        ...withFreshBase(dimension),
        targetEntityId: entityIdMap.get(dimension.targetEntityId)!,
      };
    if (dimension.type === 'dimension_centerLine')
      return {
        ...withFreshBase(dimension),
        targetEntityId: entityIdMap.get(dimension.targetEntityId)!,
      };
    if (dimension.type === 'dimension_balloon')
      return {
        ...withFreshBase(dimension),
        anchor: moveAnchor(dimension.anchor),
        balloonPoint: movePoint(dimension.balloonPoint),
      };
    if (dimension.type === 'dimension_angular')
      return {
        ...withFreshBase(dimension),
        line1EntityId: entityIdMap.get(dimension.line1EntityId)!,
        line2EntityId: entityIdMap.get(dimension.line2EntityId)!,
      };
    return {
      ...withFreshBase(dimension),
      anchor1: moveAnchor(dimension.anchor1),
      anchor2: moveAnchor(dimension.anchor2),
    };
  });
  const hatches = clipboard.hatches.map((hatch) => ({
    ...withFreshBase(hatch),
    boundaries: hatch.boundaries.map((id) => entityIdMap.get(id)!),
  }));
  const texts = clipboard.texts.map((text) => ({
    ...withFreshBase(text),
    position: movePoint(text.position),
  }));

  return {
    document: {
      ...document,
      entities: [...document.entities, ...entities],
      dimensions: [...document.dimensions, ...dimensions],
      ...(document.hatches || clipboard.hatches.length > 0
        ? { hatches: [...(document.hatches ?? []), ...hatches] }
        : {}),
      ...(document.texts || clipboard.texts.length > 0
        ? { texts: [...(document.texts ?? []), ...texts] }
        : {}),
    },
    entityIds: entities.map((entity) => entity.id),
    dimensionIds: dimensions.map((dimension) => dimension.id),
    hatchIds: hatches.map((hatch) => hatch.id),
    textIds: texts.map((text) => text.id),
  };
}

/** Synthetic valid document carrying the referenced layer ids, so
 *  validateDocument can check untrusted exchange data with the same rules as
 *  drawing files. */
function syntheticDocument(
  units: UnitSystem,
  entities: GeometryEntityData[],
  dimensions: DimensionEntityData[],
  hatches: HatchEntityData[],
  texts: TextEntityData[],
): ScattoCadDocument {
  const layerIds = [
    ...new Set(
      [...entities, ...dimensions, ...hatches, ...texts]
        .map((item) => item?.layerId)
        .filter((id): id is string => typeof id === 'string'),
    ),
  ];
  const layers: LayerData[] = layerIds.map((id) => ({
    id,
    name: id,
    visible: true,
    locked: false,
    color: '#ffffff',
    lineWidth: 1,
    lineStyle: 'solid',
  }));
  return {
    format: 'scattocad',
    version: 1,
    units,
    precision: 2,
    activeLayerId: layers[0]?.id ?? '',
    layers,
    entities,
    dimensions,
    hatches,
    texts,
  };
}

/** Validates exchange payload via validateDocument plus internal references.
 *  Returns the synthetic document when valid, null otherwise. Never throws. */
function validateExchange(
  units: UnitSystem,
  entities: GeometryEntityData[],
  dimensions: DimensionEntityData[],
  hatches: HatchEntityData[],
  texts: TextEntityData[],
): ScattoCadDocument | null {
  try {
    if (
      entities.length + dimensions.length + hatches.length + texts.length ===
      0
    )
      return null;
    const document = migrateLegacyPerpendicularChains(
      syntheticDocument(units, entities, dimensions, hatches, texts),
    );
    validateDocument(document);
    return referencesAreInternal({ entities, dimensions, hatches })
      ? document
      : null;
  } catch {
    return null;
  }
}

/**
 * Serializes a clipboard plus its source units to exchange JSON text.
 * Validates before writing like serializeDocument; returns null when the
 * clipboard is empty, malformed or has non-internal references.
 */
export function serializeClipboard(
  clipboard: ClipboardData,
  units: UnitSystem,
): string | null {
  const document = validateExchange(
    units,
    clipboard.entities,
    clipboard.dimensions,
    clipboard.hatches,
    clipboard.texts,
  );
  if (!document) return null;
  const envelope: ClipboardEnvelope = {
    format: CLIPBOARD_FORMAT,
    version: 1,
    units,
    entities: document.entities,
    dimensions: document.dimensions,
    hatches: document.hatches ?? [],
    texts: document.texts ?? [],
  };
  return `${JSON.stringify(envelope, null, 2)}\n`;
}

/**
 * Parses untrusted exchange JSON text into a clipboard for the target units.
 * Source units are converted with convertDocumentUnits so real-world sizes
 * stay constant; bounds are recomputed from the converted geometry (any
 * serialized bounds are ignored). Returns null on any invalid input instead
 * of throwing.
 */
export function parseClipboard(
  text: string,
  targetUnits: UnitSystem,
): ClipboardData | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return null;
    const envelope = value as Record<string, unknown>;
    if (envelope.format !== CLIPBOARD_FORMAT) return null;
    if (envelope.version !== 1) return null;
    if (
      typeof envelope.units !== 'string' ||
      !UNIT_SYSTEMS.includes(envelope.units)
    )
      return null;
    if (
      !Array.isArray(envelope.entities) ||
      !Array.isArray(envelope.dimensions) ||
      !Array.isArray(envelope.hatches) ||
      (envelope.texts !== undefined && !Array.isArray(envelope.texts))
    )
      return null;
    const document = validateExchange(
      envelope.units as UnitSystem,
      envelope.entities as GeometryEntityData[],
      envelope.dimensions as DimensionEntityData[],
      envelope.hatches as HatchEntityData[],
      (envelope.texts ?? []) as TextEntityData[],
    );
    if (!document) return null;
    const converted = convertDocumentUnits(document, targetUnits);
    const hatches = converted.hatches ?? [];
    const texts = converted.texts ?? [];
    const bounds = clipboardBounds(
      converted,
      converted.entities,
      converted.dimensions,
      hatches,
      texts,
    );
    if (!bounds) return null;
    return {
      entities: converted.entities,
      dimensions: converted.dimensions,
      hatches,
      texts,
      bounds,
    };
  } catch {
    return null;
  }
}
