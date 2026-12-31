import type {
  DimensionAnchorRef,
  GeometryEntityData,
  Point2D,
  SnapCadDocument,
} from './DocumentSchema';
import { ANCHOR_TYPES, LINE_STYLES } from './DocumentSchema';
import { SNAP_PRIORITY } from '../assistant/SnapTypes';
import { EPSILON } from '../math/Vector2';
import { validHatchBoundaryIds } from '../entities/hatch';

const TWO_PI = 2 * Math.PI;

/** True when two angles coincide modulo 2π, i.e. an arc between them would have zero sweep. */
export function anglesCoincide(startAngle: number, endAngle: number): boolean {
  const sweep = (((endAngle - startAngle) % TWO_PI) + TWO_PI) % TWO_PI;
  return sweep <= EPSILON || TWO_PI - sweep <= EPSILON;
}

function isRecord(item: unknown): item is Record<string, unknown> {
  return !!item && typeof item === 'object' && !Array.isArray(item);
}

function isPoint(item: unknown): item is { x: number; y: number } {
  return (
    isRecord(item) &&
    typeof item.x === 'number' &&
    Number.isFinite(item.x) &&
    typeof item.y === 'number' &&
    Number.isFinite(item.y)
  );
}

function chainAnchorKey(baselineId: unknown, anchor: unknown): string | null {
  if (
    typeof baselineId !== 'string' ||
    !isRecord(anchor) ||
    typeof anchor.entityId !== 'string' ||
    typeof anchor.anchorType !== 'string'
  )
    return null;
  const frozenPoint =
    anchor.entityId === '' && isPoint(anchor.fallbackPoint)
      ? [anchor.fallbackPoint.x, anchor.fallbackPoint.y]
      : null;
  return JSON.stringify([
    baselineId,
    anchor.entityId,
    anchor.anchorType,
    anchor.cornerIndex ?? null,
    anchor.vertexIndex ?? null,
    anchor.segmentIndex ?? null,
    anchor.quadrantIndex ?? null,
    anchor.lineParameter ?? null,
    frozenPoint,
  ]);
}

/** Adds segment indices to legacy perpendicular chains when their anchor
 *  links identify an unambiguous chain. Ambiguous fragments are rejected. */
export function migrateLegacyPerpendicularChains(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.dimensions)) return value;
  const chains = value.dimensions.flatMap((dimension, index) =>
    isRecord(dimension) && dimension.type === 'dimension_perpendicularChain'
      ? [{ index, dimension }]
      : [],
  );
  const needsMigration = (chain: (typeof chains)[number]) =>
    chain.dimension.chainSegmentIndex === undefined;
  if (!chains.some(needsMigration)) return value;

  const assigned = new Map<number, number>();
  for (const chain of chains) {
    const index = chain.dimension.chainSegmentIndex;
    if (Number.isInteger(index) && (index as number) >= 0)
      assigned.set(chain.index, index as number);
  }
  const keyFor = (
    chain: (typeof chains)[number],
    anchor: 'anchor1' | 'anchor2',
  ) =>
    chainAnchorKey(chain.dimension.baselineEntityId, chain.dimension[anchor]);
  const hasIncoming = (chain: (typeof chains)[number]) => {
    const key = keyFor(chain, 'anchor1');
    return (
      key !== null &&
      chains.some(
        (other) =>
          other.index !== chain.index && keyFor(other, 'anchor2') === key,
      )
    );
  };
  for (const chain of chains) {
    if (!needsMigration(chain) || hasIncoming(chain)) continue;
    const anchor = chain.dimension.anchor1;
    if (
      isRecord(anchor) &&
      anchor.entityId === chain.dimension.baselineEntityId &&
      anchor.anchorType === 'line_parameter' &&
      typeof anchor.lineParameter === 'number' &&
      Number.isFinite(anchor.lineParameter) &&
      anchor.lineParameter >= 0 &&
      anchor.lineParameter <= 1
    )
      assigned.set(chain.index, 0);
  }

  const claimedSuccessor = new Map<number, number>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const chain of chains) {
      if (!needsMigration(chain) || assigned.has(chain.index)) continue;
      const key = keyFor(chain, 'anchor1');
      if (key === null) continue;
      const predecessors = chains.filter(
        (other) =>
          assigned.has(other.index) && keyFor(other, 'anchor2') === key,
      );
      if (predecessors.length === 0) continue;
      if (
        predecessors.length > 1 ||
        claimedSuccessor.has(predecessors[0]!.index)
      )
        throw new Error('Document contains ambiguous perpendicular chains');
      const predecessor = predecessors[0]!;
      assigned.set(chain.index, assigned.get(predecessor.index)! + 1);
      claimedSuccessor.set(predecessor.index, chain.index);
      changed = true;
    }
  }
  if (
    chains.some((chain) => needsMigration(chain) && !assigned.has(chain.index))
  )
    throw new Error('Document contains ambiguous perpendicular chains');

  return {
    ...value,
    dimensions: value.dimensions.map((dimension, index) => {
      const segmentIndex = assigned.get(index);
      return isRecord(dimension) && segmentIndex !== undefined
        ? { ...dimension, chainSegmentIndex: segmentIndex }
        : dimension;
    }),
  };
}

export function serializeDocument(document: SnapCadDocument): string {
  validateDocument(document);
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function parseDocument(contents: string): SnapCadDocument {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch {
    throw new Error('The file is not valid JSON');
  }
  const migrated = migrateLegacyPerpendicularChains(value);
  validateDocument(migrated);
  return migrated;
}

export function validateDocument(
  value: unknown,
): asserts value is SnapCadDocument {
  if (!value || typeof value !== 'object')
    throw new Error('Document must be a JSON object');
  const document = value as Partial<SnapCadDocument>;
  if (document.format !== 'snapcad')
    throw new Error('Unsupported document format');
  if (document.version !== 1)
    throw new Error(`Unsupported document version: ${document.version}`);
  if (!document.units || !['mm', 'cm', 'm', 'inch'].includes(document.units))
    throw new Error('Document units must be mm, cm, m or inch');
  if (
    !Number.isInteger(document.precision) ||
    document.precision! < 0 ||
    document.precision! > 12
  )
    throw new Error('Document precision must be between 0 and 12');
  if (
    !Array.isArray(document.layers) ||
    !Array.isArray(document.entities) ||
    !Array.isArray(document.dimensions)
  )
    throw new Error('Document layers, entities, and dimensions must be arrays');
  if (
    typeof document.activeLayerId !== 'string' ||
    !document.layers.some((layer) => layer.id === document.activeLayerId)
  )
    throw new Error('Active layer must reference a document layer');
  const layerIds = new Set<string>();
  for (const layer of document.layers) {
    if (
      !layer ||
      typeof layer.id !== 'string' ||
      typeof layer.name !== 'string' ||
      /[\r\n]/.test(layer.name) ||
      typeof layer.color !== 'string' ||
      !Number.isFinite(layer.lineWidth) ||
      layer.lineWidth <= 0 ||
      !LINE_STYLES.includes(layer.lineStyle) ||
      typeof layer.visible !== 'boolean' ||
      typeof layer.locked !== 'boolean'
    )
      throw new Error('Document contains an invalid layer');
    if (layerIds.has(layer.id))
      throw new Error(`Duplicate layer id: ${layer.id}`);
    layerIds.add(layer.id);
  }
  if (document.layerGroups !== undefined) {
    if (!Array.isArray(document.layerGroups))
      throw new Error('Document layer groups must be an array');
    const groupIds = new Set<string>();
    for (const group of document.layerGroups) {
      if (
        !isRecord(group) ||
        typeof group.id !== 'string' ||
        group.id.length === 0 ||
        typeof group.name !== 'string' ||
        /[\r\n]/.test(group.name) ||
        !isRecord(group.visible) ||
        !Object.values(group.visible).every(
          (visible) => typeof visible === 'boolean',
        ) ||
        typeof group.workLayerId !== 'string'
      )
        throw new Error('Document contains an invalid layer group');
      // Layer references stay lenient: layers can be deleted after the group
      // was defined, and missing keys mean hidden on apply.
      if (groupIds.has(group.id))
        throw new Error(`Duplicate layer group id: ${group.id}`);
      groupIds.add(group.id);
    }
  }
  if (document.drawingSettings !== undefined) {
    const settings = document.drawingSettings;
    if (
      !isRecord(settings) ||
      typeof settings.gridSpacing !== 'number' ||
      !Number.isFinite(settings.gridSpacing) ||
      settings.gridSpacing <= 0 ||
      (settings.gridColor !== undefined &&
        (typeof settings.gridColor !== 'string' ||
          !/^#[0-9a-f]{6}$/i.test(settings.gridColor))) ||
      (settings.gridSubdivisions !== undefined &&
        (typeof settings.gridSubdivisions !== 'number' ||
          !Number.isInteger(settings.gridSubdivisions) ||
          settings.gridSubdivisions < 1)) ||
      (settings.nudgeDistance !== undefined &&
        (typeof settings.nudgeDistance !== 'number' ||
          !Number.isFinite(settings.nudgeDistance) ||
          settings.nudgeDistance <= 0)) ||
      (settings.hitRadiusPx !== undefined &&
        (typeof settings.hitRadiusPx !== 'number' ||
          !Number.isInteger(settings.hitRadiusPx) ||
          settings.hitRadiusPx < 0 ||
          settings.hitRadiusPx > 100)) ||
      (settings.dimensionLeadingZeros !== undefined &&
        typeof settings.dimensionLeadingZeros !== 'boolean') ||
      (settings.dimensionTrailingZeros !== undefined &&
        typeof settings.dimensionTrailingZeros !== 'boolean') ||
      (settings.dimensionFractionDenominator !== undefined &&
        (typeof settings.dimensionFractionDenominator !== 'number' ||
          !Number.isInteger(settings.dimensionFractionDenominator) ||
          settings.dimensionFractionDenominator < 1 ||
          settings.dimensionFractionDenominator > 256)) ||
      typeof settings.percentPoint !== 'number' ||
      !Number.isFinite(settings.percentPoint) ||
      settings.percentPoint < 1 ||
      settings.percentPoint > 99 ||
      typeof settings.baseAngles !== 'string' ||
      typeof settings.additionalAngles !== 'string'
    )
      throw new Error('Document contains invalid drawing settings');
    if (
      !isRecord(settings.snapFilter) ||
      !Object.entries(settings.snapFilter).every(
        ([key, enabled]) =>
          SNAP_PRIORITY.some((type) => type === key) &&
          typeof enabled === 'boolean',
      )
    )
      throw new Error('Document contains an invalid snap filter');
    const style = settings.defaultLayerStyle;
    if (
      !isRecord(style) ||
      typeof style.color !== 'string' ||
      typeof style.lineWidth !== 'number' ||
      !Number.isFinite(style.lineWidth) ||
      style.lineWidth <= 0 ||
      !(LINE_STYLES as readonly string[]).includes(String(style.lineStyle))
    )
      throw new Error('Document contains an invalid default layer style');
  }
  const validOptionalStyle = (item: Record<string, unknown>) =>
    (item.groupId === undefined ||
      (typeof item.groupId === 'string' && item.groupId.length > 0)) &&
    (item.color === undefined || typeof item.color === 'string') &&
    (item.lineWidth === undefined ||
      (typeof item.lineWidth === 'number' &&
        Number.isFinite(item.lineWidth) &&
        item.lineWidth > 0)) &&
    (item.lineStyle === undefined ||
      (LINE_STYLES as readonly string[]).includes(String(item.lineStyle))) &&
    (item.locked === undefined || typeof item.locked === 'boolean');
  const validWallSources = (item: Record<string, unknown>): boolean => {
    if (item.wallSources === undefined) return true;
    if (
      typeof item.wallThickness !== 'number' ||
      !Number.isFinite(item.wallThickness) ||
      item.wallThickness <= 0 ||
      !Array.isArray(item.wallSources) ||
      item.wallSources.length === 0
    )
      return false;
    const thickness = item.wallThickness;
    const tolerance = EPSILON * Math.max(1, thickness);
    return item.wallSources.every(
      (source: unknown) =>
        isRecord(source) &&
        typeof source.id === 'string' &&
        source.id.length > 0 &&
        isPoint(source.axisStart) &&
        isPoint(source.axisEnd) &&
        isPoint(source.offset) &&
        (source.offset.x !== 0 || source.offset.y !== 0) &&
        Math.abs(Math.hypot(source.offset.x, source.offset.y) - thickness) <=
          tolerance,
    );
  };
  const validArrowheads = (item: Record<string, unknown>): boolean =>
    (item.arrowStart === undefined || typeof item.arrowStart === 'boolean') &&
    (item.arrowEnd === undefined || typeof item.arrowEnd === 'boolean') &&
    (item.arrowWidth === undefined ||
      (typeof item.arrowWidth === 'number' &&
        Number.isFinite(item.arrowWidth) &&
        item.arrowWidth > 0));
  const entityIds = new Set<string>();
  const entitiesById = new Map<string, Record<string, unknown>>();
  for (const value of document.entities as unknown[]) {
    if (
      !isRecord(value) ||
      typeof value.id !== 'string' ||
      typeof value.layerId !== 'string' ||
      !layerIds.has(value.layerId) ||
      entityIds.has(value.id)
    )
      throw new Error('Document contains an invalid entity or layer reference');
    if (!validOptionalStyle(value))
      throw new Error('Document contains invalid entity styling');
    let validGeometry = false;
    if (value.type === 'line')
      validGeometry =
        isPoint(value.start) &&
        isPoint(value.end) &&
        validArrowheads(value) &&
        (value.cornerConnector === undefined ||
          typeof value.cornerConnector === 'boolean') &&
        (value.infiniteConstruction === undefined ||
          typeof value.infiniteConstruction === 'boolean');
    else if (value.type === 'circle')
      validGeometry =
        isPoint(value.center) &&
        typeof value.radius === 'number' &&
        Number.isFinite(value.radius) &&
        value.radius > 0;
    else if (value.type === 'arc')
      validGeometry =
        isPoint(value.center) &&
        typeof value.radius === 'number' &&
        Number.isFinite(value.radius) &&
        value.radius > 0 &&
        typeof value.startAngle === 'number' &&
        Number.isFinite(value.startAngle) &&
        typeof value.endAngle === 'number' &&
        Number.isFinite(value.endAngle) &&
        !anglesCoincide(value.startAngle, value.endAngle) &&
        validArrowheads(value) &&
        (value.counterClockwise === undefined ||
          typeof value.counterClockwise === 'boolean') &&
        (value.cornerConnector === undefined ||
          typeof value.cornerConnector === 'boolean');
    else if (value.type === 'rectangle')
      validGeometry =
        isPoint(value.origin) &&
        typeof value.width === 'number' &&
        Number.isFinite(value.width) &&
        value.width > 0 &&
        typeof value.height === 'number' &&
        Number.isFinite(value.height) &&
        value.height > 0 &&
        (value.rotation === undefined ||
          (typeof value.rotation === 'number' &&
            Number.isFinite(value.rotation)));
    else if (value.type === 'polyline')
      validGeometry =
        Array.isArray(value.vertices) &&
        value.vertices.length >= 2 &&
        value.vertices.every(isPoint) &&
        typeof value.closed === 'boolean' &&
        (value.wallThickness === undefined ||
          (typeof value.wallThickness === 'number' &&
            Number.isFinite(value.wallThickness) &&
            value.wallThickness > 0)) &&
        (value.wallThickness === undefined || value.locked !== true) &&
        validWallSources(value) &&
        (value.wallSources === undefined || value.wallThickness !== undefined);
    else if (value.type === 'ellipse')
      validGeometry =
        isPoint(value.center) &&
        typeof value.radiusX === 'number' &&
        Number.isFinite(value.radiusX) &&
        value.radiusX > 0 &&
        typeof value.radiusY === 'number' &&
        Number.isFinite(value.radiusY) &&
        value.radiusY > 0 &&
        (value.rotation === undefined ||
          (typeof value.rotation === 'number' &&
            Number.isFinite(value.rotation)));
    else throw new Error('Document contains an unsupported entity type');
    if (!validGeometry)
      throw new Error(`Entity ${value.id} contains invalid geometry`);
    entityIds.add(value.id);
    entitiesById.set(value.id, value);
  }
  const dimensionIds = new Set<string>();
  const validAnchor = (anchor: unknown): anchor is DimensionAnchorRef =>
    isRecord(anchor) &&
    typeof anchor.entityId === 'string' &&
    (ANCHOR_TYPES as readonly string[]).includes(String(anchor.anchorType)) &&
    isPoint(anchor.fallbackPoint) &&
    (anchor.cornerIndex === undefined ||
      (Number.isInteger(anchor.cornerIndex) &&
        Number(anchor.cornerIndex) >= 0 &&
        Number(anchor.cornerIndex) <= 3)) &&
    (anchor.vertexIndex === undefined ||
      (Number.isInteger(anchor.vertexIndex) &&
        Number(anchor.vertexIndex) >= 0)) &&
    (anchor.segmentIndex === undefined ||
      (Number.isInteger(anchor.segmentIndex) &&
        Number(anchor.segmentIndex) >= 0)) &&
    (anchor.quadrantIndex === undefined ||
      (Number.isInteger(anchor.quadrantIndex) &&
        Number(anchor.quadrantIndex) >= 0 &&
        Number(anchor.quadrantIndex) <= 3)) &&
    (anchor.lineParameter === undefined ||
      (typeof anchor.lineParameter === 'number' &&
        Number.isFinite(anchor.lineParameter) &&
        anchor.lineParameter >= 0 &&
        anchor.lineParameter <= 1));
  for (const value of document.dimensions as unknown[]) {
    if (
      !isRecord(value) ||
      typeof value.id !== 'string' ||
      typeof value.layerId !== 'string' ||
      !layerIds.has(value.layerId) ||
      dimensionIds.has(value.id) ||
      !validOptionalStyle(value)
    ) {
      throw new Error(
        'Document contains an invalid dimension or layer reference',
      );
    }
    if (
      value.textOverride !== undefined &&
      typeof value.textOverride !== 'string'
    )
      throw new Error(`Dimension ${value.id} has invalid text`);
    if (
      (value.toleranceUpper !== undefined &&
        (typeof value.toleranceUpper !== 'number' ||
          !Number.isFinite(value.toleranceUpper))) ||
      (value.toleranceLower !== undefined &&
        (typeof value.toleranceLower !== 'number' ||
          !Number.isFinite(value.toleranceLower)))
    ) {
      throw new Error(`Dimension ${value.id} has invalid tolerances`);
    }
    let validDimension = false;
    if (value.type === 'dimension_linear')
      validDimension =
        ['horizontal', 'vertical'].includes(String(value.orientation)) &&
        validAnchor(value.anchor1) &&
        validAnchor(value.anchor2) &&
        typeof value.offsetDistance === 'number' &&
        Number.isFinite(value.offsetDistance);
    else if (value.type === 'dimension_aligned')
      validDimension =
        validAnchor(value.anchor1) &&
        validAnchor(value.anchor2) &&
        typeof value.offsetDistance === 'number' &&
        Number.isFinite(value.offsetDistance);
    else if (value.type === 'dimension_perpendicularBaseline')
      validDimension =
        typeof value.baselineEntityId === 'string' &&
        value.baselineEntityId.length > 0 &&
        validAnchor(value.anchor1) &&
        validAnchor(value.anchor2) &&
        value.anchor1.entityId === value.baselineEntityId &&
        value.anchor1.anchorType === 'line_parameter' &&
        typeof value.anchor1.lineParameter === 'number' &&
        Number.isFinite(value.anchor1.lineParameter) &&
        value.anchor1.lineParameter >= 0 &&
        value.anchor1.lineParameter <= 1 &&
        typeof value.offsetDistance === 'number' &&
        Number.isFinite(value.offsetDistance);
    else if (value.type === 'dimension_perpendicularChain') {
      const baselineId = value.baselineEntityId;
      const anchor1 = value.anchor1;
      const anchor2 = value.anchor2;
      const segmentIndex = value.chainSegmentIndex;
      const baseline =
        typeof baselineId === 'string'
          ? entitiesById.get(baselineId)
          : undefined;
      const validBaselineParameter = (anchor: DimensionAnchorRef) =>
        anchor.anchorType !== 'line_parameter' ||
        (anchor.entityId === baselineId &&
          typeof anchor.lineParameter === 'number' &&
          Number.isFinite(anchor.lineParameter) &&
          anchor.lineParameter >= 0 &&
          anchor.lineParameter <= 1);
      validDimension =
        typeof baselineId === 'string' &&
        baselineId.length > 0 &&
        baseline?.type === 'line' &&
        typeof segmentIndex === 'number' &&
        Number.isInteger(segmentIndex) &&
        segmentIndex >= 0 &&
        validAnchor(anchor1) &&
        validAnchor(anchor2) &&
        validBaselineParameter(anchor1) &&
        validBaselineParameter(anchor2) &&
        (segmentIndex !== 0 ||
          (anchor1.entityId === baselineId &&
            anchor1.anchorType === 'line_parameter')) &&
        typeof value.offsetDistance === 'number' &&
        Number.isFinite(value.offsetDistance);
    } else if (value.type === 'dimension_radial')
      validDimension =
        ['radius', 'diameter'].includes(String(value.mode)) &&
        typeof value.targetEntityId === 'string' &&
        typeof value.leaderAngle === 'number' &&
        Number.isFinite(value.leaderAngle) &&
        typeof value.leaderLength === 'number' &&
        Number.isFinite(value.leaderLength) &&
        value.leaderLength >= 0 &&
        (value.arrowInside === undefined ||
          typeof value.arrowInside === 'boolean');
    else if (value.type === 'dimension_angular')
      validDimension =
        typeof value.line1EntityId === 'string' &&
        typeof value.line2EntityId === 'string' &&
        typeof value.arcRadius === 'number' &&
        Number.isFinite(value.arcRadius) &&
        value.arcRadius >= 0;
    else if (value.type === 'dimension_arcLength') {
      const optionalAngle = (angle: unknown) =>
        angle === undefined ||
        (typeof angle === 'number' && Number.isFinite(angle));
      validDimension =
        typeof value.targetEntityId === 'string' &&
        typeof value.arcOffset === 'number' &&
        Number.isFinite(value.arcOffset) &&
        value.arcOffset >= 0 &&
        optionalAngle(value.startAngle) &&
        optionalAngle(value.midAngle) &&
        optionalAngle(value.endAngle);
    } else if (value.type === 'dimension_centerLine')
      validDimension =
        typeof value.targetEntityId === 'string' &&
        value.targetEntityId.length > 0 &&
        typeof value.overlap === 'number' &&
        Number.isFinite(value.overlap) &&
        value.overlap >= 0 &&
        (value.threadSymbol === undefined ||
          typeof value.threadSymbol === 'boolean');
    else if (value.type === 'dimension_balloon')
      validDimension =
        validAnchor(value.anchor) &&
        typeof value.balloonPoint === 'object' &&
        value.balloonPoint !== null &&
        typeof (value.balloonPoint as Point2D).x === 'number' &&
        Number.isFinite((value.balloonPoint as Point2D).x) &&
        typeof (value.balloonPoint as Point2D).y === 'number' &&
        Number.isFinite((value.balloonPoint as Point2D).y) &&
        typeof value.text === 'string' &&
        typeof value.width === 'number' &&
        Number.isFinite(value.width) &&
        value.width > 0;
    if (!validDimension)
      throw new Error(`Dimension ${value.id} contains invalid geometry`);
    dimensionIds.add(value.id);
  }
  if (document.hatches !== undefined) {
    if (!Array.isArray(document.hatches))
      throw new Error('Document hatches must be an array');
    const hatchIds = new Set<string>();
    for (const value of document.hatches as unknown[]) {
      if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        typeof value.layerId !== 'string' ||
        !layerIds.has(value.layerId) ||
        hatchIds.has(value.id) ||
        !validOptionalStyle(value)
      ) {
        throw new Error(
          'Document contains an invalid hatch or layer reference',
        );
      }
      if (
        value.type !== 'hatch' ||
        (value.kind !== 'pattern' && value.kind !== 'solid') ||
        typeof value.pattern !== 'string' ||
        typeof value.spacing !== 'number' ||
        !Number.isFinite(value.spacing) ||
        value.spacing <= 0 ||
        typeof value.angle !== 'number' ||
        !Number.isFinite(value.angle)
      )
        throw new Error('Document contains an invalid hatch');
      if (
        !Array.isArray(value.boundaries) ||
        !value.boundaries.every(
          (boundary: unknown) => typeof boundary === 'string',
        ) ||
        !validHatchBoundaryIds(value.boundaries, [
          ...entitiesById.values(),
        ] as unknown as GeometryEntityData[])
      ) {
        throw new Error('Document contains invalid hatch boundaries');
      }
      hatchIds.add(value.id);
    }
  }
  if (document.texts !== undefined) {
    if (!Array.isArray(document.texts))
      throw new Error('Document texts must be an array');
    const textIds = new Set<string>();
    for (const value of document.texts as unknown[]) {
      if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        value.id.length === 0 ||
        typeof value.layerId !== 'string' ||
        !layerIds.has(value.layerId) ||
        textIds.has(value.id) ||
        !validOptionalStyle(value)
      ) {
        throw new Error('Document contains an invalid text or layer reference');
      }
      if (
        value.type !== 'text' ||
        !isPoint(value.position) ||
        typeof value.text !== 'string' ||
        value.text.trim().length === 0 ||
        /[\r\n]/.test(value.text) ||
        typeof value.height !== 'number' ||
        !Number.isFinite(value.height) ||
        value.height <= 0 ||
        (value.rotation !== undefined &&
          (typeof value.rotation !== 'number' ||
            !Number.isFinite(value.rotation)))
      )
        throw new Error(`Text ${value.id} contains invalid content`);
      textIds.add(value.id);
    }
  }
}
