import type {
  GeometryEntityData,
  LineEntityData,
  ScattoCadDocument,
} from '../storage/DocumentSchema';
import {
  cornerTrimLinePair,
  extendEntityAtPoint,
  extendLineToLine,
  entityIntersectionPoints,
  splitEntityAtPoint,
  splitEntityAtPoints,
  trimEntityAtPoint,
} from '../tools/trim';
import { planFillet, type FilletTarget } from '../tools/fillet';
import {
  planChamfer,
  rectangleEdgeIndexAt,
  polylineSegmentIndexAt,
  type ChamferTarget,
} from '../tools/chamfer';
import { angularChamferLinePair } from '../tools/angularChamfer';
import { cornerConnector } from '../tools/cornerConnector';
import { hatchBoundaryIds } from '../entities/hatch';
import { isSmartWall, refreshWallProvenance } from '../entities/smartWall';
import {
  dimensionsWithTargets,
  hatchesWithBoundaries,
  remapDimensionsForPolylineChamfer,
  remapDimensionsForSplit,
} from '../entities/integrity';
import type {
  AngularChamferParams,
  ChamferParams,
  CommandFailure,
  CommandOutcome,
  CornerTrimParams,
  ExtendEntityParams,
  FilletParams,
  IdGenerator,
  SplitEntityParams,
  TrimEntityParams,
} from './types';
import { defaultIdGenerator } from './types';
import { getEditableEntity } from './tools';
import { resolveLayerId } from './create';

function fail(
  document: ScattoCadDocument,
  code: CommandFailure['error']['code'],
  message: string,
  entityId?: string,
): CommandFailure {
  return { ok: false, error: { code, message, entityId }, document };
}

function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function checkFinitePoint(p: { x: number; y: number }): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Default pick tolerance: agent picks are computed and lie on the geometry. */
const DEFAULT_PICK_TOLERANCE = 1e-6;

function pickTolerance(value: number | undefined): number | null {
  if (value === undefined) return DEFAULT_PICK_TOLERANCE;
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Cutter set like the UI trimCandidates(): visible, unlocked, non-hidden layers. */
function trimCandidates(
  document: ScattoCadDocument,
  allowLockedLayers: boolean,
): GeometryEntityData[] {
  return document.entities.filter((entity) => {
    const layer = document.layers.find((l) => l.id === entity.layerId);
    if (!layer?.visible) return false;
    if (!allowLockedLayers && layer.locked) return false;
    return (entity.lineStyle ?? layer.lineStyle) !== 'hidden';
  });
}

/** Resolves boundary ids to existing entities on selectable layers. */
function resolveBoundaries(
  document: ScattoCadDocument,
  boundaryIds: string[],
):
  | { ok: true; boundaries: GeometryEntityData[] }
  | { ok: false; error: CommandFailure } {
  const boundaries: GeometryEntityData[] = [];
  for (const id of boundaryIds) {
    const entity = document.entities.find((e) => e.id === id);
    if (!entity) {
      return {
        ok: false,
        error: fail(
          document,
          'ENTITY_NOT_FOUND',
          `Entity not found: ${id}`,
          id,
        ),
      };
    }
    const layer = document.layers.find((l) => l.id === entity.layerId);
    if (layer?.locked) {
      return {
        ok: false,
        error: fail(
          document,
          'LAYER_LOCKED',
          `Layer is locked: ${entity.layerId}`,
          id,
        ),
      };
    }
    if (layer && !layer.visible) {
      return {
        ok: false,
        error: fail(
          document,
          'LAYER_HIDDEN',
          `Layer is hidden: ${entity.layerId}`,
          id,
        ),
      };
    }
    boundaries.push(entity);
  }
  return { ok: true, boundaries };
}

/** Applies fragments replacing a target, remaps dimensions and prunes orphans. */
function applyFragmentReplacement(
  document: ScattoCadDocument,
  target: GeometryEntityData,
  fragments: GeometryEntityData[],
  remap: boolean,
): CommandOutcome<{ fragmentIds: string[] }> {
  const entitiesBefore = document.entities;
  const entities = entitiesBefore.flatMap((entity) =>
    entity.id === target.id ? fragments : [entity],
  );
  let dimensions = document.dimensions;
  if (remap) {
    dimensions = remapDimensionsForSplit(dimensions, target, fragments);
  }
  dimensions = dimensionsWithTargets(dimensions, entities, entitiesBefore);
  return {
    ok: true,
    document: {
      ...document,
      entities,
      dimensions,
      ...(document.hatches
        ? { hatches: hatchesWithBoundaries(document.hatches, entities) }
        : {}),
    },
    changedIds: fragments.map((fragment) => fragment.id),
    data: { fragmentIds: fragments.map((fragment) => fragment.id) },
  };
}

export function trimEntity(
  document: ScattoCadDocument,
  params: TrimEntityParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ fragmentIds: string[] }> {
  if (!isRecord(params.point) || !checkFinitePoint(params.point)) {
    return fail(document, 'INVALID_INPUT', 'Trim pick must be a finite point');
  }
  const mode = params.mode ?? 'trim';
  if (mode !== 'trim' && mode !== 'relimit') {
    return fail(document, 'INVALID_INPUT', `Invalid trim mode: ${mode}`);
  }
  const tolerance = pickTolerance(params.tolerance);
  if (tolerance === null) {
    return fail(
      document,
      'INVALID_INPUT',
      'Tolerance must be a positive finite number',
    );
  }
  const target = getEditableEntity(document, params.entityId);
  if (!target.ok) return target.error;
  if (isSmartWall(target.entity)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Trim rejects smart walls',
      target.entity.id,
    );
  }
  if (hatchBoundaryIds(document.hatches).has(target.entity.id)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Trim rejects entities bounding a hatch',
      target.entity.id,
    );
  }
  let cutters: GeometryEntityData[];
  if (params.boundaryIds !== undefined) {
    if (!Array.isArray(params.boundaryIds)) {
      return fail(document, 'INVALID_INPUT', 'Boundary ids must be an array');
    }
    const resolved = resolveBoundaries(document, params.boundaryIds);
    if (!resolved.ok) return resolved.error;
    cutters = resolved.boundaries;
  } else {
    cutters = trimCandidates(document, false);
  }
  const fragments = trimEntityAtPoint(
    target.entity,
    cutters,
    params.point,
    tolerance,
    generateId,
    mode,
  );
  if (!fragments) {
    return fail(
      document,
      'INVALID_INPUT',
      'Trim found no cutting intersection at the pick point',
      target.entity.id,
    );
  }
  // Remap when the target split into several fragments or changed type
  // (a trimmed circle becomes an arc), like the UI commit path.
  const remap =
    fragments.length > 1 || fragments[0]!.type !== target.entity.type;
  return applyFragmentReplacement(document, target.entity, fragments, remap);
}

export function splitEntity(
  document: ScattoCadDocument,
  params: SplitEntityParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ fragmentIds: string[] }> {
  const tolerance = pickTolerance(params.tolerance);
  if (tolerance === null) {
    return fail(
      document,
      'INVALID_INPUT',
      'Tolerance must be a positive finite number',
    );
  }
  const target = getEditableEntity(document, params.entityId);
  if (!target.ok) return target.error;
  if (hatchBoundaryIds(document.hatches).has(target.entity.id)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Split rejects entities bounding a hatch',
      target.entity.id,
    );
  }
  let fragments: GeometryEntityData[] | null;
  if (params.boundaryIds !== undefined && params.boundaryIds.length > 0) {
    if (!Array.isArray(params.boundaryIds)) {
      return fail(document, 'INVALID_INPUT', 'Boundary ids must be an array');
    }
    const resolved = resolveBoundaries(document, params.boundaryIds);
    if (!resolved.ok) return resolved.error;
    const points = resolved.boundaries.flatMap((boundary) =>
      entityIntersectionPoints(target.entity, boundary),
    );
    fragments = splitEntityAtPoints(target.entity, points, generateId);
    if (!fragments) {
      return fail(
        document,
        'INVALID_INPUT',
        'Split found no intersections with the boundaries',
        target.entity.id,
      );
    }
  } else {
    const point = params.point;
    if (!point || !isRecord(point) || !checkFinitePoint(point)) {
      return fail(
        document,
        'INVALID_INPUT',
        'Split pick must be a finite point',
      );
    }
    fragments = splitEntityAtPoint(target.entity, point, tolerance, generateId);
    if (!fragments) {
      return fail(
        document,
        'INVALID_INPUT',
        'Split point does not split the entity',
        target.entity.id,
      );
    }
  }
  let refreshed = fragments.map(refreshWallProvenance);
  if (params.currentPen) {
    if (typeof params.currentPen !== 'boolean') {
      return fail(document, 'INVALID_INPUT', 'Current pen must be a boolean');
    }
    const pen = resolveLayerId(document, undefined);
    if (!pen.ok) return pen.error;
    refreshed = refreshed.map((fragment) => ({
      ...fragment,
      layerId: pen.layerId,
      color: undefined,
      lineWidth: undefined,
      lineStyle: undefined,
    }));
  }
  // Both split fragments get fresh ids, so anchors always remap.
  return applyFragmentReplacement(
    document,
    target.entity,
    refreshed,
    refreshed.length > 1,
  );
}

export function extendEntity(
  document: ScattoCadDocument,
  params: ExtendEntityParams,
): CommandOutcome {
  if (!isRecord(params.point) || !checkFinitePoint(params.point)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Extend pick must be a finite point',
    );
  }
  const tolerance = pickTolerance(params.tolerance);
  if (tolerance === null) {
    return fail(
      document,
      'INVALID_INPUT',
      'Tolerance must be a positive finite number',
    );
  }
  const target = getEditableEntity(document, params.entityId);
  if (!target.ok) return target.error;
  if (hatchBoundaryIds(document.hatches).has(target.entity.id)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Extend rejects entities bounding a hatch',
      target.entity.id,
    );
  }
  let replacement: GeometryEntityData | null;
  if (params.referenceEntityId !== undefined) {
    // Theoretical extend: target end moves to the supporting-line intersection
    // with a separately picked reference line (Graphite two-line workflow).
    if (target.entity.type !== 'line') {
      return fail(
        document,
        'INVALID_INPUT',
        'Theoretical extend requires a line target',
        target.entity.id,
      );
    }
    const boundary = document.entities.find(
      (e) => e.id === params.referenceEntityId,
    );
    if (!boundary) {
      return fail(
        document,
        'ENTITY_NOT_FOUND',
        `Reference entity not found: ${params.referenceEntityId}`,
        params.referenceEntityId,
      );
    }
    if (boundary.type !== 'line') {
      return fail(
        document,
        'INVALID_INPUT',
        'Theoretical extend requires a line reference',
        boundary.id,
      );
    }
    replacement = extendLineToLine(target.entity, boundary, params.point);
  } else {
    // Locked layers and entities may serve as extend boundaries.
    replacement = extendEntityAtPoint(
      target.entity,
      trimCandidates(document, true),
      params.point,
      tolerance,
    );
  }
  if (!replacement) {
    return fail(
      document,
      'INVALID_INPUT',
      'Extend found no boundary in the forward path',
      target.entity.id,
    );
  }
  const entitiesBefore = document.entities;
  const entities = entitiesBefore.map((entity) =>
    entity.id === target.entity.id ? replacement : entity,
  );
  const dimensions = dimensionsWithTargets(
    document.dimensions,
    entities,
    entitiesBefore,
  );
  return {
    ok: true,
    document: {
      ...document,
      entities,
      dimensions,
      ...(document.hatches
        ? { hatches: hatchesWithBoundaries(document.hatches, entities) }
        : {}),
    },
    changedIds: [target.entity.id],
  };
}

export function cornerTrim(
  document: ScattoCadDocument,
  params: CornerTrimParams,
): CommandOutcome {
  if (
    !isRecord(params.pick1) ||
    !isRecord(params.pick2) ||
    !checkFinitePoint(params.pick1) ||
    !checkFinitePoint(params.pick2)
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Corner trim picks must be finite points',
    );
  }
  const first = getEditableEntity(document, params.line1Id);
  if (!first.ok) return first.error;
  const second = getEditableEntity(document, params.line2Id);
  if (!second.ok) return second.error;
  if (first.entity.type !== 'line' || second.entity.type !== 'line') {
    return fail(document, 'INVALID_INPUT', 'Corner trim requires two lines');
  }
  const boundaries = hatchBoundaryIds(document.hatches);
  if (boundaries.has(first.entity.id) || boundaries.has(second.entity.id)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Corner trim rejects entities bounding a hatch',
    );
  }
  const result = cornerTrimLinePair(
    first.entity,
    second.entity,
    params.pick1,
    params.pick2,
    params.noTrim ?? false,
  );
  if (!result) {
    return fail(
      document,
      'INVALID_INPUT',
      'Corner trim failed (parallel lines, unclear side or no change)',
    );
  }
  const byId = new Map(result.map((line) => [line.id, line]));
  const entitiesBefore = document.entities;
  const entities = entitiesBefore.map(
    (entity) => byId.get(entity.id) ?? entity,
  );
  const dimensions = dimensionsWithTargets(
    document.dimensions,
    entities,
    entitiesBefore,
  );
  return {
    ok: true,
    document: {
      ...document,
      entities,
      dimensions,
      ...(document.hatches
        ? { hatches: hatchesWithBoundaries(document.hatches, entities) }
        : {}),
    },
    changedIds: [first.entity.id, second.entity.id],
  };
}

type GestureTarget = FilletTarget | ChamferTarget;

/** Resolves a fillet/chamfer pick target: line, rectangle edge or polyline segment. */
function resolveGestureTarget(
  document: ScattoCadDocument,
  entityId: string,
  pick: { x: number; y: number },
  tolerance: number,
):
  | { ok: true; target: GestureTarget; entity: GeometryEntityData }
  | { ok: false; error: CommandFailure } {
  if (!checkFinitePoint(pick)) {
    return {
      ok: false,
      error: fail(document, 'INVALID_INPUT', 'Pick must be a finite point'),
    };
  }
  const result = getEditableEntity(document, entityId);
  if (!result.ok) return result;
  const entity = result.entity;
  if (hatchBoundaryIds(document.hatches).has(entity.id)) {
    return {
      ok: false,
      error: fail(
        document,
        'INVALID_INPUT',
        'Fillet/chamfer rejects entities bounding a hatch',
        entity.id,
      ),
    };
  }
  if (entity.type === 'line') {
    return { ok: true, target: { kind: 'line', line: entity }, entity };
  }
  if (entity.type === 'rectangle') {
    const edgeIndex = rectangleEdgeIndexAt(entity, pick, tolerance);
    if (edgeIndex === null) {
      return {
        ok: false,
        error: fail(
          document,
          'INVALID_INPUT',
          'Pick does not hit a rectangle edge',
          entity.id,
        ),
      };
    }
    return {
      ok: true,
      target: { kind: 'rectangleEdge', rectangle: entity, edgeIndex },
      entity,
    };
  }
  if (entity.type === 'polyline') {
    // Direct field check instead of isSmartWall(): its type predicate would
    // narrow the false branch to never here.
    if (entity.wallThickness !== undefined) {
      return {
        ok: false,
        error: fail(
          document,
          'INVALID_INPUT',
          'Fillet/chamfer rejects smart walls',
          entity.id,
        ),
      };
    }
    const segmentIndex = polylineSegmentIndexAt(entity, pick, tolerance);
    if (segmentIndex === null) {
      return {
        ok: false,
        error: fail(
          document,
          'INVALID_INPUT',
          'Pick does not hit a polyline segment',
          entity.id,
        ),
      };
    }
    return {
      ok: true,
      target: { kind: 'polylineSegment', polyline: entity, segmentIndex },
      entity,
    };
  }
  return {
    ok: false,
    error: fail(
      document,
      'INVALID_INPUT',
      `Fillet/chamfer does not support ${entity.type} targets`,
      entity.id,
    ),
  };
}

const FILLET_REJECTION_MESSAGES: Record<string, string> = {
  parallel: 'Fillet lines are parallel or coincident',
  invalidRadius: 'Fillet radius must be a positive finite number',
  degenerate: 'Fillet rejects degenerate geometry',
  tooLarge: 'Fillet radius reaches past the far endpoint',
  unsupported:
    'Fillet combination is unsupported (e.g. polyline vertex with No Trim)',
  smartWall: 'Fillet rejects smart walls',
};

const CHAMFER_REJECTION_MESSAGES: Record<string, string> = {
  parallel: 'Chamfer lines are parallel or coincident',
  invalidDistance: 'Chamfer distance must be a positive finite number',
  tooLarge: 'Chamfer distance reaches past the far endpoint',
  unsupported:
    'Chamfer combination is unsupported (e.g. polyline vertex with No Trim)',
  smartWall: 'Chamfer rejects smart walls',
};

/** Shared apply path for fillet/chamfer 'lines' plans (UI commit semantics). */
function applyLinesPlan(
  document: ScattoCadDocument,
  plan: {
    updated: LineEntityData[];
    dissolved: { rectangle: GeometryEntityData; edges: LineEntityData[] }[];
    cornerEnds: [{ x: number; y: number }, { x: number; y: number }];
  },
  connector: GeometryEntityData | null,
  bothPlainLines: boolean,
  append: GeometryEntityData,
): CommandOutcome {
  const entitiesBefore = document.entities;
  // A previous corner treatment is replaced only when both picks were plain
  // lines and the old connector is unlocked on an unlocked layer.
  let replacedId: string | null = null;
  if (bothPlainLines && connector) {
    const connectorLayer = document.layers.find(
      (l) => l.id === connector.layerId,
    );
    if (!connector.locked && !connectorLayer?.locked) {
      replacedId = connector.id;
    }
  }
  const removed = new Set([
    ...plan.dissolved.map((d) => d.rectangle.id),
    ...(replacedId ? [replacedId] : []),
  ]);
  const updatedById = new Map(plan.updated.map((line) => [line.id, line]));
  const entities = entitiesBefore
    .filter((entity) => !removed.has(entity.id))
    .map((entity) => updatedById.get(entity.id) ?? entity)
    .concat(plan.dissolved.flatMap((d) => d.edges))
    .concat([append]);
  let dimensions = document.dimensions;
  for (const dissolved of plan.dissolved) {
    dimensions = remapDimensionsForSplit(
      dimensions,
      dissolved.rectangle,
      dissolved.edges,
    );
  }
  dimensions = dimensionsWithTargets(dimensions, entities, entitiesBefore);
  const beforeIds = new Set(entitiesBefore.map((e) => e.id));
  const afterIds = new Set(entities.map((e) => e.id));
  const changedIds = [
    ...[...afterIds].filter((id) => !beforeIds.has(id)),
    ...[...beforeIds].filter((id) => !afterIds.has(id)),
    ...plan.updated.map((line) => line.id),
  ];
  return {
    ok: true,
    document: {
      ...document,
      entities,
      dimensions,
      ...(document.hatches
        ? { hatches: hatchesWithBoundaries(document.hatches, entities) }
        : {}),
    },
    changedIds: [...new Set(changedIds)],
  };
}

export function fillet(
  document: ScattoCadDocument,
  params: FilletParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome {
  if (!Number.isFinite(params.radius) || params.radius <= 0) {
    return fail(document, 'INVALID_INPUT', 'Fillet radius must be positive');
  }
  const tolerance = pickTolerance(params.tolerance);
  if (tolerance === null) {
    return fail(
      document,
      'INVALID_INPUT',
      'Tolerance must be a positive finite number',
    );
  }
  const first = resolveGestureTarget(
    document,
    params.firstId,
    params.firstPick,
    tolerance,
  );
  if (!first.ok) return first.error;
  const second = resolveGestureTarget(
    document,
    params.secondId,
    params.secondPick,
    tolerance,
  );
  if (!second.ok) return second.error;
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const plan = planFillet(
    first.target as FilletTarget,
    params.firstPick,
    second.target as FilletTarget,
    params.secondPick,
    params.radius,
    layerResult.layerId,
    generateId,
    params.noTrim ?? false,
  );
  if (!plan.ok) {
    return fail(
      document,
      'INVALID_INPUT',
      FILLET_REJECTION_MESSAGES[plan.reason] ??
        `Fillet rejected: ${plan.reason}`,
    );
  }
  if (plan.kind === 'polyline') {
    const entitiesBefore = document.entities;
    const entities = entitiesBefore
      .flatMap((entity) =>
        entity.id === plan.original.id ? plan.fragments : [entity],
      )
      .concat([plan.fillet]);
    let dimensions = remapDimensionsForSplit(
      document.dimensions,
      plan.original,
      plan.fragments,
    );
    dimensions = dimensionsWithTargets(dimensions, entities, entitiesBefore);
    return {
      ok: true,
      document: {
        ...document,
        entities,
        dimensions,
        ...(document.hatches
          ? { hatches: hatchesWithBoundaries(document.hatches, entities) }
          : {}),
      },
      changedIds: [...plan.fragments.map((f) => f.id), plan.fillet.id],
    };
  }
  const bothPlainLines =
    first.target.kind === 'line' && second.target.kind === 'line';
  const connector = bothPlainLines
    ? cornerConnector(
        document.entities,
        plan.cornerEnds[0],
        plan.cornerEnds[1],
        [first.entity.id, second.entity.id],
      )
    : null;
  return applyLinesPlan(document, plan, connector, bothPlainLines, plan.fillet);
}

export function chamfer(
  document: ScattoCadDocument,
  params: ChamferParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome {
  if (!Number.isFinite(params.distance) || params.distance <= 0) {
    return fail(document, 'INVALID_INPUT', 'Chamfer distance must be positive');
  }
  const tolerance = pickTolerance(params.tolerance);
  if (tolerance === null) {
    return fail(
      document,
      'INVALID_INPUT',
      'Tolerance must be a positive finite number',
    );
  }
  const first = resolveGestureTarget(
    document,
    params.firstId,
    params.firstPick,
    tolerance,
  );
  if (!first.ok) return first.error;
  const second = resolveGestureTarget(
    document,
    params.secondId,
    params.secondPick,
    tolerance,
  );
  if (!second.ok) return second.error;
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const plan = planChamfer(
    first.target as ChamferTarget,
    params.firstPick,
    second.target as ChamferTarget,
    params.secondPick,
    params.distance,
    layerResult.layerId,
    generateId,
    params.noTrim ?? false,
  );
  if (!plan.ok) {
    return fail(
      document,
      'INVALID_INPUT',
      CHAMFER_REJECTION_MESSAGES[plan.reason] ??
        `Chamfer rejected: ${plan.reason}`,
    );
  }
  if (plan.kind === 'polyline') {
    const entitiesBefore = document.entities;
    const entities = entitiesBefore.map((entity) =>
      entity.id === plan.original.id ? plan.updated : entity,
    );
    let dimensions = remapDimensionsForPolylineChamfer(
      document.dimensions,
      plan.original,
      plan.updated,
    );
    dimensions = dimensionsWithTargets(dimensions, entities, entitiesBefore);
    return {
      ok: true,
      document: {
        ...document,
        entities,
        dimensions,
        ...(document.hatches
          ? { hatches: hatchesWithBoundaries(document.hatches, entities) }
          : {}),
      },
      changedIds: [plan.original.id],
    };
  }
  const bothPlainLines =
    first.target.kind === 'line' && second.target.kind === 'line';
  const connector = bothPlainLines
    ? cornerConnector(
        document.entities,
        plan.cornerEnds[0],
        plan.cornerEnds[1],
        [first.entity.id, second.entity.id],
      )
    : null;
  return applyLinesPlan(
    document,
    plan,
    connector,
    bothPlainLines,
    plan.chamfer,
  );
}

export function chamferAngular(
  document: ScattoCadDocument,
  params: AngularChamferParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome {
  if (!Number.isFinite(params.distance) || params.distance <= 0) {
    return fail(document, 'INVALID_INPUT', 'Chamfer distance must be positive');
  }
  const angleDegrees = params.angleDegrees ?? 45;
  if (!Number.isFinite(angleDegrees)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Chamfer angle must be finite');
  }
  if (
    !isRecord(params.pick1) ||
    !isRecord(params.pick2) ||
    !checkFinitePoint(params.pick1) ||
    !checkFinitePoint(params.pick2)
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Chamfer picks must be finite points',
    );
  }
  const first = getEditableEntity(document, params.line1Id);
  if (!first.ok) return first.error;
  const second = getEditableEntity(document, params.line2Id);
  if (!second.ok) return second.error;
  if (first.entity.type !== 'line' || second.entity.type !== 'line') {
    return fail(
      document,
      'INVALID_INPUT',
      'Angular chamfer requires two lines',
    );
  }
  const boundaries = hatchBoundaryIds(document.hatches);
  if (boundaries.has(first.entity.id) || boundaries.has(second.entity.id)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Angular chamfer rejects entities bounding a hatch',
    );
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const outcome = angularChamferLinePair(
    first.entity,
    params.pick1,
    second.entity,
    params.pick2,
    params.distance,
    angleDegrees,
    layerResult.layerId,
    generateId,
    params.noTrim ?? false,
  );
  if (!outcome.ok) {
    return fail(
      document,
      'INVALID_INPUT',
      `Angular chamfer rejected: ${outcome.reason}`,
    );
  }
  const entitiesBefore = document.entities;
  // Angular chamfer always works on two plain lines, so a previous corner
  // connector is replaced when it is unlocked.
  const connector = cornerConnector(
    entitiesBefore,
    outcome.cornerEnds[0],
    outcome.cornerEnds[1],
    [first.entity.id, second.entity.id],
  );
  let replacedId: string | null = null;
  if (connector) {
    const connectorLayer = document.layers.find(
      (l) => l.id === connector.layerId,
    );
    if (!connector.locked && !connectorLayer?.locked) {
      replacedId = connector.id;
    }
  }
  const updatedById = new Map([
    [outcome.first.id, outcome.first],
    [outcome.second.id, outcome.second],
  ]);
  const entities = entitiesBefore
    .filter((entity) => entity.id !== replacedId)
    .map((entity) => updatedById.get(entity.id) ?? entity)
    .concat([outcome.chamfer]);
  const dimensions = dimensionsWithTargets(
    document.dimensions,
    entities,
    entitiesBefore,
  );
  return {
    ok: true,
    document: {
      ...document,
      entities,
      dimensions,
      ...(document.hatches
        ? { hatches: hatchesWithBoundaries(document.hatches, entities) }
        : {}),
    },
    changedIds: [
      ...new Set([
        first.entity.id,
        second.entity.id,
        outcome.chamfer.id,
        ...(replacedId ? [replacedId] : []),
      ]),
    ],
  };
}
