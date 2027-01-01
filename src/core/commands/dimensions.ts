import type {
  ArcEntityData,
  DimensionAnchorRef,
  DimensionEntityData,
  GeometryEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import { ANCHOR_TYPES } from '../storage/DocumentSchema';
import { dimensionLayerId } from '../layers/LayerManager';
import { MM_PER_UNIT } from '../math/units';
import { EPSILON, distance } from '../math/Vector2';
import { makeLineParameterAnchor } from '../entities/dimensions/anchors';
import { selectArcLengthSubArc } from '../entities/dimensions/resolve';
import {
  measurePerpendicularBaseline,
  perpendicularBaselineOffset,
} from '../entities/dimensions/perpendicularBaseline';
import {
  measurePerpendicularChain,
  perpendicularChainOffset,
} from '../entities/dimensions/perpendicularChain';
import type {
  AddDimensionAlignedParams,
  AddDimensionAngularParams,
  AddDimensionArcLengthParams,
  AddDimensionAutoParams,
  AddDimensionBalloonParams,
  AddDimensionCenterLineParams,
  AddDimensionLinearParams,
  AddDimensionPerpendicularBaselineParams,
  AddDimensionPerpendicularChainParams,
  AddDimensionRadialParams,
  CommandFailure,
  CommandOutcome,
  IdGenerator,
  SetDimensionTextParams,
  SetDimensionToleranceParams,
} from './types';
import { defaultIdGenerator } from './types';

function fail(
  document: ScattoCadDocument,
  code: CommandFailure['error']['code'],
  message: string,
  entityId?: string,
): CommandFailure {
  return { ok: false, error: { code, message, entityId }, document };
}

function resolveAnchorRef(
  document: ScattoCadDocument,
  anchor: {
    entityId: string;
    anchorType: DimensionAnchorRef['anchorType'];
    cornerIndex?: number;
    vertexIndex?: number;
    segmentIndex?: number;
    quadrantIndex?: number;
    lineParameter?: number;
    fallbackPoint: { x: number; y: number };
  },
):
  { ok: true; ref: DimensionAnchorRef } | { ok: false; error: CommandFailure } {
  // Anchor fields are stored verbatim in the document; invalid values would
  // make every later serializeDocument() throw, so validate them here.
  if (!isRecord(anchor)) {
    return {
      ok: false,
      error: fail(document, 'INVALID_INPUT', 'Anchor must be an object'),
    };
  }
  if (!ANCHOR_TYPES.includes(anchor.anchorType)) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        `Invalid anchor type: ${anchor.anchorType}`,
        anchor.entityId,
      ),
    };
  }
  const fallback = anchor.fallbackPoint;
  if (!fallback || !checkFinite(fallback.x, fallback.y)) {
    return {
      ok: false,
      error: fail(
        document,
        'NON_FINITE_NUMBER',
        'Anchor fallback point must be finite',
        anchor.entityId,
      ),
    };
  }
  if (
    !checkIndex(anchor.cornerIndex, 3) ||
    !checkIndex(anchor.vertexIndex, Infinity) ||
    !checkIndex(anchor.segmentIndex, Infinity) ||
    !checkIndex(anchor.quadrantIndex, 3)
  ) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        'Anchor index must be a non-negative integer in range',
        anchor.entityId,
      ),
    };
  }
  if (
    anchor.lineParameter !== undefined &&
    (!Number.isFinite(anchor.lineParameter) ||
      anchor.lineParameter < 0 ||
      anchor.lineParameter > 1)
  ) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        'Line parameter must be between 0 and 1',
        anchor.entityId,
      ),
    };
  }
  const entity = document.entities.find((e) => e.id === anchor.entityId);
  if (!entity) {
    return {
      ok: false,
      error: fail(
        document,
        'ENTITY_NOT_FOUND',
        `Anchor entity not found: ${anchor.entityId}`,
        anchor.entityId,
      ),
    };
  }
  const vertexCount = entity.type === 'polyline' ? entity.vertices.length : 0;
  const segmentCount =
    entity.type === 'rectangle'
      ? 4
      : entity.type === 'polyline'
        ? entity.vertices.length - 1 + (entity.closed ? 1 : 0)
        : 0;
  if (
    (anchor.vertexIndex !== undefined &&
      (vertexCount === 0 || anchor.vertexIndex >= vertexCount)) ||
    (anchor.segmentIndex !== undefined &&
      (segmentCount === 0 || anchor.segmentIndex >= segmentCount))
  ) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        'Anchor index does not exist on the referenced entity',
        anchor.entityId,
      ),
    };
  }
  const ref: DimensionAnchorRef = {
    entityId: anchor.entityId,
    anchorType: anchor.anchorType,
    fallbackPoint: { ...anchor.fallbackPoint },
    ...(anchor.cornerIndex !== undefined
      ? { cornerIndex: anchor.cornerIndex }
      : {}),
    ...(anchor.vertexIndex !== undefined
      ? { vertexIndex: anchor.vertexIndex }
      : {}),
    ...(anchor.segmentIndex !== undefined
      ? { segmentIndex: anchor.segmentIndex }
      : {}),
    ...(anchor.quadrantIndex !== undefined
      ? { quadrantIndex: anchor.quadrantIndex }
      : {}),
    ...(anchor.lineParameter !== undefined
      ? { lineParameter: anchor.lineParameter }
      : {}),
  };
  return { ok: true, ref };
}

function resolveDimensionLayer(
  document: ScattoCadDocument,
  layerId: string | undefined,
): { ok: true; layerId: string } | { ok: false; error: CommandFailure } {
  const target =
    layerId ?? dimensionLayerId(document.layers, document.activeLayerId);
  const layer = document.layers.find((l) => l.id === target);
  if (!layer) {
    return {
      ok: false,
      error: fail(
        document,
        'LAYER_NOT_FOUND',
        `Layer not found: ${target}`,
        target,
      ),
    };
  }
  if (layer.locked) {
    return {
      ok: false,
      error: fail(
        document,
        'LAYER_LOCKED',
        `Layer is locked: ${target}`,
        target,
      ),
    };
  }
  if (!layer.visible) {
    return {
      ok: false,
      error: fail(
        document,
        'LAYER_HIDDEN',
        `Layer is hidden: ${target}`,
        target,
      ),
    };
  }
  return { ok: true, layerId: target };
}

function checkFinite(...values: number[]): boolean {
  return values.every((v) => Number.isFinite(v));
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

/** True when the absolute world angle lies on the arc's own sweep.
 *  UI sub-arc picks are points on the arc; the agent boundary enforces the
 *  same invariant so a dimension never measures outside the drawn arc. */
function angleOnArc(arc: ArcEntityData, angle: number): boolean {
  const tau = Math.PI * 2;
  const norm = (value: number) => ((value % tau) + tau) % tau;
  const eps = 1e-9;
  // Missing counterClockwise means counterclockwise, like the resolver.
  const ccw = arc.counterClockwise !== false;
  const sweep = ccw
    ? norm(arc.endAngle - arc.startAngle)
    : norm(arc.startAngle - arc.endAngle);
  const offset = ccw
    ? norm(angle - arc.startAngle)
    : norm(arc.startAngle - angle);
  return offset <= sweep + eps;
}

/** undefined passes; otherwise an integer in [0, max] (max = Infinity = unbounded). */
function checkIndex(value: number | undefined, max: number): boolean {
  return (
    value === undefined ||
    (Number.isInteger(value) && value >= 0 && value <= max)
  );
}

export function addDimensionLinear(
  document: ScattoCadDocument,
  params: AddDimensionLinearParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  if (
    params.orientation !== 'horizontal' &&
    params.orientation !== 'vertical'
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      `Invalid orientation: ${params.orientation}`,
    );
  }
  if (!checkFinite(params.offsetDistance)) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Offset distance must be finite',
    );
  }
  const a1 = resolveAnchorRef(document, params.anchor1);
  if (!a1.ok) return a1.error;
  const a2 = resolveAnchorRef(document, params.anchor2);
  if (!a2.ok) return a2.error;
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_linear',
    layerId: layerResult.layerId,
    orientation: params.orientation,
    anchor1: a1.ref,
    anchor2: a2.ref,
    offsetDistance: params.offsetDistance,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionAligned(
  document: ScattoCadDocument,
  params: AddDimensionAlignedParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  if (!checkFinite(params.offsetDistance)) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Offset distance must be finite',
    );
  }
  const a1 = resolveAnchorRef(document, params.anchor1);
  if (!a1.ok) return a1.error;
  const a2 = resolveAnchorRef(document, params.anchor2);
  if (!a2.ok) return a2.error;
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_aligned',
    layerId: layerResult.layerId,
    anchor1: a1.ref,
    anchor2: a2.ref,
    offsetDistance: params.offsetDistance,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionRadial(
  document: ScattoCadDocument,
  params: AddDimensionRadialParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  if (params.mode !== 'radius' && params.mode !== 'diameter') {
    return fail(document, 'INVALID_INPUT', `Invalid mode: ${params.mode}`);
  }
  const target = document.entities.find((e) => e.id === params.targetEntityId);
  if (!target) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Target entity not found: ${params.targetEntityId}`,
      params.targetEntityId,
    );
  }
  if (target.type !== 'circle' && target.type !== 'arc') {
    return fail(
      document,
      'INVALID_REFERENCE',
      'Radial dimension target must be a circle or arc',
      params.targetEntityId,
    );
  }
  if (!checkFinite(params.leaderAngle, params.leaderLength)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Leader values must be finite');
  }
  // serialization requires leaderLength >= 0; match that rule exactly.
  if (params.leaderLength < 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Leader length must not be negative',
      params.targetEntityId,
    );
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_radial',
    layerId: layerResult.layerId,
    mode: params.mode,
    targetEntityId: params.targetEntityId,
    leaderAngle: params.leaderAngle,
    leaderLength: params.leaderLength,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionAngular(
  document: ScattoCadDocument,
  params: AddDimensionAngularParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const line1 = document.entities.find((e) => e.id === params.line1EntityId);
  if (!line1 || line1.type !== 'line') {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Line 1 not found or not a line: ${params.line1EntityId}`,
      params.line1EntityId,
    );
  }
  const line2 = document.entities.find((e) => e.id === params.line2EntityId);
  if (!line2 || line2.type !== 'line') {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Line 2 not found or not a line: ${params.line2EntityId}`,
      params.line2EntityId,
    );
  }
  if (!checkFinite(params.arcRadius)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Arc radius must be finite');
  }
  if (params.arcRadius <= 0) {
    return fail(document, 'INVALID_INPUT', 'Arc radius must be positive');
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_angular',
    layerId: layerResult.layerId,
    line1EntityId: params.line1EntityId,
    line2EntityId: params.line2EntityId,
    arcRadius: params.arcRadius,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionAuto(
  document: ScattoCadDocument,
  params: AddDimensionAutoParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const entity = document.entities.find((e) => e.id === params.entityId);
  if (!entity) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Entity not found: ${params.entityId}`,
      params.entityId,
    );
  }

  // Two lines -> angular dimension
  if (entity.type === 'line' && params.secondEntityId) {
    const line2 = document.entities.find((e) => e.id === params.secondEntityId);
    if (!line2 || line2.type !== 'line') {
      return fail(
        document,
        'INVALID_REFERENCE',
        `Second entity not found or not a line: ${params.secondEntityId}`,
        params.secondEntityId,
      );
    }
    return addDimensionAngular(
      document,
      {
        line1EntityId: entity.id,
        line2EntityId: line2.id,
        arcRadius: params.arcRadius ?? 10,
        layerId: params.layerId,
      },
      generateId,
    );
  }

  if (params.secondEntityId) {
    return fail(
      document,
      'INVALID_INPUT',
      'secondEntityId is only valid together with a line entity',
      params.entityId,
    );
  }

  // Single line -> aligned dimension along its length
  if (entity.type === 'line') {
    return addDimensionAligned(
      document,
      {
        anchor1: {
          entityId: entity.id,
          anchorType: 'endpoint_start',
          fallbackPoint: entity.start,
        },
        anchor2: {
          entityId: entity.id,
          anchorType: 'endpoint_end',
          fallbackPoint: entity.end,
        },
        offsetDistance: params.offsetDistance ?? 10,
        layerId: params.layerId,
      },
      generateId,
    );
  }

  // Circle / arc -> radial dimension
  if (entity.type === 'circle' || entity.type === 'arc') {
    return addDimensionRadial(
      document,
      {
        targetEntityId: entity.id,
        mode: params.mode ?? 'radius',
        leaderAngle: params.leaderAngle ?? 0,
        leaderLength: params.leaderLength ?? entity.radius * 2,
        layerId: params.layerId,
      },
      generateId,
    );
  }

  // Rectangle / polyline: ambiguous (which side, which segment?)
  return fail(
    document,
    'INVALID_INPUT',
    `Automatic dimensioning is not supported for entity type '${entity.type}'`,
    entity.id,
  );
}

export function setDimensionText(
  document: ScattoCadDocument,
  params: SetDimensionTextParams,
): CommandOutcome {
  if (
    params.textOverride !== undefined &&
    (typeof params.textOverride !== 'string' ||
      /[\r\n]/.test(params.textOverride))
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Text override must be a single-line string',
      params.dimensionId,
    );
  }
  const index = document.dimensions.findIndex(
    (d) => d.id === params.dimensionId,
  );
  if (index < 0) {
    return fail(
      document,
      'DIMENSION_NOT_FOUND',
      `Dimension not found: ${params.dimensionId}`,
      params.dimensionId,
    );
  }
  const dim = document.dimensions[index]!;
  const layer = document.layers.find((l) => l.id === dim.layerId);
  if (layer?.locked) {
    return fail(
      document,
      'LAYER_LOCKED',
      `Layer is locked: ${dim.layerId}`,
      params.dimensionId,
    );
  }
  if (layer && !layer.visible) {
    return fail(
      document,
      'LAYER_HIDDEN',
      `Layer is hidden: ${dim.layerId}`,
      params.dimensionId,
    );
  }
  if (dim.locked) {
    return fail(
      document,
      'ENTITY_LOCKED',
      `Dimension is locked: ${params.dimensionId}`,
      params.dimensionId,
    );
  }
  if (dim.type === 'dimension_centerLine') {
    return fail(
      document,
      'INVALID_INPUT',
      'Center line dimensions have no measurement text',
      params.dimensionId,
    );
  }
  if (dim.type === 'dimension_balloon') {
    const text = params.textOverride ?? dim.text;
    if (text === dim.text) return { ok: true, document, changedIds: [] };
    const updated: DimensionEntityData = { ...dim, text };
    const dimensions = [...document.dimensions];
    dimensions[index] = updated;
    return {
      ok: true,
      document: { ...document, dimensions },
      changedIds: [params.dimensionId],
    };
  }

  const currentOverride = 'textOverride' in dim ? dim.textOverride : undefined;
  if (currentOverride === params.textOverride) {
    return { ok: true, document, changedIds: [] };
  }
  const updated: DimensionEntityData = {
    ...dim,
    textOverride: params.textOverride,
  };
  const dimensions = [...document.dimensions];
  dimensions[index] = updated;
  return {
    ok: true,
    document: { ...document, dimensions },
    changedIds: [params.dimensionId],
  };
}

export function setDimensionTolerance(
  document: ScattoCadDocument,
  params: SetDimensionToleranceParams,
): CommandOutcome {
  const index = document.dimensions.findIndex(
    (d) => d.id === params.dimensionId,
  );
  if (index < 0) {
    return fail(
      document,
      'DIMENSION_NOT_FOUND',
      `Dimension not found: ${params.dimensionId}`,
      params.dimensionId,
    );
  }
  const dim = document.dimensions[index]!;
  const layer = document.layers.find((l) => l.id === dim.layerId);
  if (layer?.locked) {
    return fail(
      document,
      'LAYER_LOCKED',
      `Layer is locked: ${dim.layerId}`,
      params.dimensionId,
    );
  }
  if (layer && !layer.visible) {
    return fail(
      document,
      'LAYER_HIDDEN',
      `Layer is hidden: ${dim.layerId}`,
      params.dimensionId,
    );
  }
  if (dim.locked) {
    return fail(
      document,
      'ENTITY_LOCKED',
      `Dimension is locked: ${params.dimensionId}`,
      params.dimensionId,
    );
  }
  if (
    (params.toleranceUpper !== undefined &&
      !Number.isFinite(params.toleranceUpper)) ||
    (params.toleranceLower !== undefined &&
      !Number.isFinite(params.toleranceLower))
  ) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Tolerance values must be finite',
    );
  }

  if (dim.type === 'dimension_centerLine' || dim.type === 'dimension_balloon') {
    return fail(
      document,
      'INVALID_INPUT',
      'This dimension type has no tolerances',
      params.dimensionId,
    );
  }

  const currentUpper = 'toleranceUpper' in dim ? dim.toleranceUpper : undefined;
  const currentLower = 'toleranceLower' in dim ? dim.toleranceLower : undefined;
  if (
    currentUpper === params.toleranceUpper &&
    currentLower === params.toleranceLower
  ) {
    return { ok: true, document, changedIds: [] };
  }
  const updated: DimensionEntityData = {
    ...dim,
    toleranceUpper: params.toleranceUpper,
    toleranceLower: params.toleranceLower,
  };
  const dimensions = [...document.dimensions];
  dimensions[index] = updated;
  return {
    ok: true,
    document: { ...document, dimensions },
    changedIds: [params.dimensionId],
  };
}

export function addDimensionArcLength(
  document: ScattoCadDocument,
  params: AddDimensionArcLengthParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const target = document.entities.find((e) => e.id === params.targetEntityId);
  if (!target) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Target entity not found: ${params.targetEntityId}`,
      params.targetEntityId,
    );
  }
  if (target.type !== 'arc') {
    return fail(
      document,
      'INVALID_REFERENCE',
      'Arc length dimension target must be an arc',
      params.targetEntityId,
    );
  }
  if (!checkFinite(params.arcOffset)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Arc offset must be finite');
  }
  // serialization requires arcOffset >= 0; match that rule exactly.
  if (params.arcOffset < 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Arc offset must not be negative',
      params.targetEntityId,
    );
  }
  // Sub-arc picks: all three absolute world angles or none; degenerate
  // picks (coincident angles, mid outside the sweep) reject like the UI.
  const subArcAngles = [params.startAngle, params.midAngle, params.endAngle];
  const providedAngles = subArcAngles.filter((angle) => angle !== undefined);
  if (providedAngles.length > 0 && providedAngles.length < 3) {
    return fail(
      document,
      'INVALID_INPUT',
      'Sub-arc requires startAngle, midAngle and endAngle together',
      params.targetEntityId,
    );
  }
  if (providedAngles.length === 3) {
    if (!checkFinite(params.startAngle!, params.midAngle!, params.endAngle!)) {
      return fail(
        document,
        'NON_FINITE_NUMBER',
        'Sub-arc angles must be finite',
        params.targetEntityId,
      );
    }
    if (
      !selectArcLengthSubArc(
        params.startAngle!,
        params.midAngle!,
        params.endAngle!,
      )
    ) {
      return fail(
        document,
        'INVALID_INPUT',
        'Degenerate sub-arc picks',
        params.targetEntityId,
      );
    }
    if (
      !angleOnArc(target, params.startAngle!) ||
      !angleOnArc(target, params.midAngle!) ||
      !angleOnArc(target, params.endAngle!)
    ) {
      return fail(
        document,
        'INVALID_INPUT',
        'Sub-arc angles must lie on the target arc',
        params.targetEntityId,
      );
    }
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_arcLength',
    layerId: layerResult.layerId,
    targetEntityId: params.targetEntityId,
    arcOffset: params.arcOffset,
    ...(providedAngles.length === 3
      ? {
          startAngle: params.startAngle!,
          midAngle: params.midAngle!,
          endAngle: params.endAngle!,
        }
      : {}),
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionCenterLine(
  document: ScattoCadDocument,
  params: AddDimensionCenterLineParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const target = document.entities.find((e) => e.id === params.targetEntityId);
  if (!target) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Target entity not found: ${params.targetEntityId}`,
      params.targetEntityId,
    );
  }
  if (target.type !== 'circle' && target.type !== 'arc') {
    return fail(
      document,
      'INVALID_REFERENCE',
      'Center line dimension target must be a circle or arc',
      params.targetEntityId,
    );
  }
  const overlap = params.overlap ?? 3 / MM_PER_UNIT[document.units];
  if (!checkFinite(overlap)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Overlap must be finite');
  }
  // serialization requires overlap >= 0; match that rule exactly.
  if (overlap < 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Overlap must not be negative',
      params.targetEntityId,
    );
  }
  if (params.threadSymbol) {
    if (typeof params.threadSymbol !== 'boolean') {
      return fail(document, 'INVALID_INPUT', 'Thread symbol must be a boolean');
    }
    if (target.type !== 'circle') {
      return fail(
        document,
        'INVALID_INPUT',
        'Thread symbol requires a circle target',
        params.targetEntityId,
      );
    }
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_centerLine',
    layerId: layerResult.layerId,
    targetEntityId: params.targetEntityId,
    overlap,
    lineStyle: 'center',
    ...(params.threadSymbol ? { threadSymbol: true } : {}),
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionBalloon(
  document: ScattoCadDocument,
  params: AddDimensionBalloonParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const anchor = resolveAnchorRef(document, params.anchor);
  if (!anchor.ok) return anchor.error;
  if (!isRecord(params.point) || !checkFinite(params.point.x, params.point.y)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Balloon point must be a finite point',
    );
  }
  const width = params.width ?? 10 / MM_PER_UNIT[document.units];
  if (!checkFinite(width) || width <= 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Balloon width must be a positive finite number',
    );
  }
  const text = params.text ?? '1';
  if (typeof text !== 'string') {
    return fail(document, 'INVALID_INPUT', 'Balloon text must be a string');
  }
  // The frame must not sit on the anchor (degenerate placement).
  if (distance(params.point, anchor.ref.fallbackPoint) <= EPSILON) {
    return fail(
      document,
      'INVALID_INPUT',
      'Balloon frame must not sit on the anchor point',
    );
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_balloon',
    layerId: layerResult.layerId,
    anchor: anchor.ref,
    balloonPoint: { ...params.point },
    text,
    width,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionPerpendicularBaseline(
  document: ScattoCadDocument,
  params: AddDimensionPerpendicularBaselineParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const baseline = document.entities.find(
    (e) => e.id === params.baselineEntityId,
  );
  if (!baseline) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Baseline not found: ${params.baselineEntityId}`,
      params.baselineEntityId,
    );
  }
  if (baseline.type !== 'line') {
    return fail(
      document,
      'INVALID_REFERENCE',
      'Perpendicular baseline must be an independent line',
      params.baselineEntityId,
    );
  }
  if (
    !isRecord(params.basePoint) ||
    !checkFinite(params.basePoint.x, params.basePoint.y)
  ) {
    return fail(document, 'INVALID_INPUT', 'Base point must be a finite point');
  }
  const baseAnchor = makeLineParameterAnchor(params.basePoint, baseline);
  if (!baseAnchor) {
    return fail(
      document,
      'INVALID_INPUT',
      'Base point does not project onto the baseline',
      params.baselineEntityId,
    );
  }
  const target = resolveAnchorRef(document, params.targetAnchor);
  if (!target.ok) return target.error;
  const measurement = measurePerpendicularBaseline(
    baseline,
    target.ref.fallbackPoint,
  );
  if (!measurement) {
    return fail(
      document,
      'INVALID_INPUT',
      'Baseline is degenerate',
      params.baselineEntityId,
    );
  }
  if (measurement.distance <= 1e-9) {
    return fail(
      document,
      'INVALID_INPUT',
      'Target lies on the baseline',
      params.baselineEntityId,
    );
  }
  let offsetDistance: number;
  if (params.offsetDistance !== undefined) {
    if (!checkFinite(params.offsetDistance)) {
      return fail(
        document,
        'NON_FINITE_NUMBER',
        'Offset distance must be finite',
      );
    }
    offsetDistance = params.offsetDistance;
  } else {
    const stackIndex = params.stackIndex ?? 0;
    if (!Number.isInteger(stackIndex) || stackIndex < 0) {
      return fail(
        document,
        'INVALID_INPUT',
        'Stack index must be a non-negative integer',
      );
    }
    offsetDistance = perpendicularBaselineOffset(
      params.basePoint,
      measurement.projection,
      stackIndex,
      10 / MM_PER_UNIT[document.units],
      measurement.direction,
    );
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_perpendicularBaseline',
    layerId: layerResult.layerId,
    baselineEntityId: params.baselineEntityId,
    anchor1: baseAnchor,
    anchor2: target.ref,
    offsetDistance,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}

export function addDimensionPerpendicularChain(
  document: ScattoCadDocument,
  params: AddDimensionPerpendicularChainParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ dimension: DimensionEntityData }> {
  const baseline = document.entities.find(
    (e) => e.id === params.baselineEntityId,
  );
  if (!baseline) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Baseline not found: ${params.baselineEntityId}`,
      params.baselineEntityId,
    );
  }
  if (baseline.type !== 'line') {
    return fail(
      document,
      'INVALID_REFERENCE',
      'Perpendicular chain baseline must be an independent line',
      params.baselineEntityId,
    );
  }
  if (
    !Number.isInteger(params.chainSegmentIndex) ||
    params.chainSegmentIndex < 0
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Chain segment index must be a non-negative integer',
    );
  }
  const anchor1 = resolveAnchorRef(document, params.anchor1);
  if (!anchor1.ok) return anchor1.error;
  const anchor2 = resolveAnchorRef(document, params.anchor2);
  if (!anchor2.ok) return anchor2.error;
  // serialization requires the first segment to start from a line_parameter
  // anchor on the baseline; match that rule exactly.
  if (
    params.chainSegmentIndex === 0 &&
    (anchor1.ref.entityId !== params.baselineEntityId ||
      anchor1.ref.anchorType !== 'line_parameter')
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'First chain segment anchor1 must be a line_parameter anchor on the baseline',
      params.baselineEntityId,
    );
  }
  const measurement = measurePerpendicularChain(
    baseline,
    anchor1.ref.fallbackPoint,
    anchor2.ref.fallbackPoint,
  );
  if (!measurement) {
    return fail(
      document,
      'INVALID_INPUT',
      'Baseline is degenerate',
      params.baselineEntityId,
    );
  }
  if (measurement.value <= EPSILON) {
    return fail(
      document,
      'INVALID_INPUT',
      'Chain segment has zero perpendicular length',
      params.baselineEntityId,
    );
  }
  let offsetDistance: number;
  if (params.offsetDistance !== undefined) {
    if (!checkFinite(params.offsetDistance)) {
      return fail(
        document,
        'NON_FINITE_NUMBER',
        'Offset distance must be finite',
      );
    }
    offsetDistance = params.offsetDistance;
  } else {
    offsetDistance = perpendicularChainOffset(
      anchor1.ref.fallbackPoint,
      measurement.projection,
      10 / MM_PER_UNIT[document.units],
      measurement.direction,
      null,
    );
  }
  const layerResult = resolveDimensionLayer(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const dimension: DimensionEntityData = {
    id: generateId(),
    type: 'dimension_perpendicularChain',
    layerId: layerResult.layerId,
    baselineEntityId: params.baselineEntityId,
    anchor1: anchor1.ref,
    anchor2: anchor2.ref,
    chainSegmentIndex: params.chainSegmentIndex,
    offsetDistance,
  };
  return {
    ok: true,
    document: { ...document, dimensions: [...document.dimensions, dimension] },
    changedIds: [dimension.id],
    data: { dimension },
  };
}
