import type {
  HatchEntityData,
  ScattoCadDocument,
  TextEntityData,
} from '../storage/DocumentSchema';
import {
  HATCH_PATTERNS,
  assembleBoundaryLoops,
  getHatchPattern,
  hatchSpacingSupported,
  validHatchBoundaryIds,
} from '../entities/hatch';
import type {
  AddTextParams,
  CommandFailure,
  CommandOutcome,
  CreateHatchParams,
  EditHatchParams,
  EditTextParams,
  FillHatchParams,
  IdGenerator,
} from './types';
import { defaultIdGenerator } from './types';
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

function checkFinite(...values: number[]): boolean {
  return values.every((v) => Number.isFinite(v));
}

function hatchSpacingAllowed(
  document: ScattoCadDocument,
  boundaryIds: readonly string[],
  spacing: number,
  angle: number,
  cross: boolean,
): boolean {
  const entities = [];
  for (const id of boundaryIds) {
    const entity = document.entities.find((candidate) => candidate.id === id);
    if (!entity) return false;
    entities.push(entity);
  }
  const loops = assembleBoundaryLoops(entities);
  return loops !== null && hatchSpacingSupported(loops, spacing, angle, cross);
}

/** Layer guard for an existing annotation (text or hatch). */
function checkAnnotationLayer(
  document: ScattoCadDocument,
  id: string,
  layerId: string,
): CommandFailure | null {
  const layer = document.layers.find((l) => l.id === layerId);
  if (layer?.locked) {
    return fail(document, 'LAYER_LOCKED', `Layer is locked: ${layerId}`, id);
  }
  if (layer && !layer.visible) {
    return fail(document, 'LAYER_HIDDEN', `Layer is hidden: ${layerId}`, id);
  }
  return null;
}

export function addText(
  document: ScattoCadDocument,
  params: AddTextParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ text: TextEntityData }> {
  if (!isRecord(params.position)) {
    return fail(document, 'INVALID_INPUT', 'Text position must be a point');
  }
  if (!checkFinite(params.position.x, params.position.y)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Text position must be finite');
  }
  if (
    typeof params.text !== 'string' ||
    !params.text.trim() ||
    /[\r\n]/.test(params.text)
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Text must be non-empty and single-line',
    );
  }
  if (!checkFinite(params.height) || params.height <= 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Text height must be a positive finite number',
    );
  }
  if (params.rotation !== undefined && !checkFinite(params.rotation)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Rotation must be finite');
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const text: TextEntityData = {
    id: generateId(),
    type: 'text',
    layerId: layerResult.layerId,
    position: { ...params.position },
    text: params.text.trim(),
    height: params.height,
    ...(params.rotation !== undefined ? { rotation: params.rotation } : {}),
  };
  return {
    ok: true,
    document: { ...document, texts: [...(document.texts ?? []), text] },
    changedIds: [text.id],
    data: { text },
  };
}

export function editText(
  document: ScattoCadDocument,
  params: EditTextParams,
): CommandOutcome<{ text: TextEntityData }> {
  const existing = (document.texts ?? []).find((t) => t.id === params.textId);
  if (!existing) {
    return fail(
      document,
      'ENTITY_NOT_FOUND',
      `Text not found: ${params.textId}`,
      params.textId,
    );
  }
  if (existing.locked) {
    return fail(
      document,
      'ENTITY_LOCKED',
      `Text is locked: ${params.textId}`,
      params.textId,
    );
  }
  const layerError = checkAnnotationLayer(
    document,
    existing.id,
    existing.layerId,
  );
  if (layerError) return layerError;
  if (params.text !== undefined) {
    if (
      typeof params.text !== 'string' ||
      !params.text.trim() ||
      /[\r\n]/.test(params.text)
    ) {
      return fail(
        document,
        'INVALID_INPUT',
        'Text must be non-empty and single-line',
      );
    }
  }
  if (params.height !== undefined) {
    if (!checkFinite(params.height) || params.height <= 0) {
      return fail(
        document,
        'INVALID_INPUT',
        'Text height must be a positive finite number',
      );
    }
  }
  if (params.rotation !== undefined && !checkFinite(params.rotation)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Rotation must be finite');
  }

  const next: TextEntityData = {
    ...existing,
    ...(params.text !== undefined ? { text: params.text.trim() } : {}),
    ...(params.height !== undefined ? { height: params.height } : {}),
    ...(params.rotation !== undefined ? { rotation: params.rotation } : {}),
  };
  if (
    next.text === existing.text &&
    next.height === existing.height &&
    next.rotation === existing.rotation
  ) {
    // No-op edits create no history entry.
    return { ok: true, document, changedIds: [], data: { text: existing } };
  }
  return {
    ok: true,
    document: {
      ...document,
      texts: (document.texts ?? []).map((t) =>
        t.id === existing.id ? next : t,
      ),
    },
    changedIds: [existing.id],
    data: { text: next },
  };
}

export function createHatch(
  document: ScattoCadDocument,
  params: CreateHatchParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{ hatch: HatchEntityData }> {
  if (!Array.isArray(params.boundaryIds) || params.boundaryIds.length === 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Hatch requires at least one boundary entity',
    );
  }
  for (const id of params.boundaryIds) {
    const entity = document.entities.find((e) => e.id === id);
    if (!entity) {
      return fail(document, 'ENTITY_NOT_FOUND', `Entity not found: ${id}`, id);
    }
    const layerError = checkAnnotationLayer(document, id, entity.layerId);
    if (layerError) return layerError;
  }
  if (!validHatchBoundaryIds(params.boundaryIds, document.entities)) {
    return fail(
      document,
      'INVALID_INPUT',
      'Hatch boundaries must exist, be distinct and assemble into closed loops',
    );
  }
  const kind = params.kind ?? 'pattern';
  if (kind !== 'pattern' && kind !== 'solid') {
    return fail(document, 'INVALID_INPUT', `Invalid hatch kind: ${kind}`);
  }
  if (params.patternId !== undefined && !getHatchPattern(params.patternId)) {
    return fail(
      document,
      'INVALID_INPUT',
      `Unknown hatch pattern: ${params.patternId}`,
    );
  }
  const pattern = getHatchPattern(params.patternId ?? 'lines-45')!;
  // Solid fills always use the pattern values, like the UI fill command.
  const spacing =
    kind === 'solid' ? pattern.spacing : (params.spacing ?? pattern.spacing);
  const angle =
    kind === 'solid' ? pattern.angle : (params.angle ?? pattern.angle);
  if (!checkFinite(spacing) || spacing <= 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Hatch spacing must be a positive finite number',
    );
  }
  if (!checkFinite(angle)) {
    return fail(document, 'NON_FINITE_NUMBER', 'Hatch angle must be finite');
  }
  if (
    kind === 'pattern' &&
    !hatchSpacingAllowed(
      document,
      params.boundaryIds,
      spacing,
      angle,
      pattern.cross,
    )
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Hatch spacing would exceed the 10000-line rendering limit',
    );
  }
  const layerResult = resolveLayerId(document, params.layerId);
  if (!layerResult.ok) return layerResult.error;

  const hatch: HatchEntityData = {
    id: generateId(),
    type: 'hatch',
    kind,
    pattern: pattern.id,
    spacing,
    angle,
    layerId: layerResult.layerId,
    boundaries: [...params.boundaryIds],
  };
  return {
    ok: true,
    document: { ...document, hatches: [...(document.hatches ?? []), hatch] },
    changedIds: [hatch.id],
    data: { hatch },
  };
}

export function fillHatch(
  document: ScattoCadDocument,
  params: FillHatchParams,
): CommandOutcome<{ hatch: HatchEntityData }> {
  const existing = (document.hatches ?? []).find(
    (h) => h.id === params.hatchId,
  );
  if (!existing) {
    return fail(
      document,
      'HATCH_NOT_FOUND',
      `Hatch not found: ${params.hatchId}`,
      params.hatchId,
    );
  }
  if (existing.locked) {
    return fail(
      document,
      'ENTITY_LOCKED',
      `Hatch is locked: ${params.hatchId}`,
      params.hatchId,
    );
  }
  const layerError = checkAnnotationLayer(
    document,
    existing.id,
    existing.layerId,
  );
  if (layerError) return layerError;
  if (existing.kind === 'solid') {
    // Already solid: no-op, no history entry.
    return { ok: true, document, changedIds: [], data: { hatch: existing } };
  }
  const next: HatchEntityData = { ...existing, kind: 'solid' };
  return {
    ok: true,
    document: {
      ...document,
      hatches: (document.hatches ?? []).map((h) =>
        h.id === existing.id ? next : h,
      ),
    },
    changedIds: [existing.id],
    data: { hatch: next },
  };
}

export function editHatch(
  document: ScattoCadDocument,
  params: EditHatchParams,
): CommandOutcome<{ hatch: HatchEntityData }> {
  const existing = (document.hatches ?? []).find(
    (h) => h.id === params.hatchId,
  );
  if (!existing) {
    return fail(
      document,
      'HATCH_NOT_FOUND',
      `Hatch not found: ${params.hatchId}`,
      params.hatchId,
    );
  }
  if (existing.locked) {
    return fail(
      document,
      'ENTITY_LOCKED',
      `Hatch is locked: ${params.hatchId}`,
      params.hatchId,
    );
  }
  const layerError = checkAnnotationLayer(
    document,
    existing.id,
    existing.layerId,
  );
  if (layerError) return layerError;
  const patternId = params.patternId ?? existing.pattern;
  const pattern = getHatchPattern(patternId);
  if (!pattern) {
    return fail(
      document,
      'INVALID_INPUT',
      `Unknown hatch pattern: ${patternId}`,
      params.hatchId,
    );
  }
  const spacing = params.spacing ?? existing.spacing;
  if (!checkFinite(spacing) || spacing <= 0) {
    return fail(
      document,
      'INVALID_INPUT',
      'Hatch spacing must be a positive finite number',
      params.hatchId,
    );
  }
  const angle = params.angle ?? existing.angle;
  if (!checkFinite(angle)) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Hatch angle must be finite',
      params.hatchId,
    );
  }
  // Like the UI dialog: a solid fill stays solid only while its pattern is
  // unchanged; any other pattern converts it to a pattern fill.
  const kind =
    existing.kind === 'solid' && patternId === existing.pattern
      ? 'solid'
      : 'pattern';
  if (
    kind === existing.kind &&
    pattern.id === existing.pattern &&
    spacing === existing.spacing &&
    angle === existing.angle
  ) {
    return { ok: true, document, changedIds: [], data: { hatch: existing } };
  }
  if (
    kind === 'pattern' &&
    !hatchSpacingAllowed(
      document,
      existing.boundaries,
      spacing,
      angle,
      pattern.cross,
    )
  ) {
    return fail(
      document,
      'INVALID_INPUT',
      'Hatch spacing would exceed the 10000-line rendering limit',
      params.hatchId,
    );
  }
  const next: HatchEntityData = {
    ...existing,
    kind,
    pattern: pattern.id,
    spacing,
    angle,
  };
  return {
    ok: true,
    document: {
      ...document,
      hatches: (document.hatches ?? []).map((h) =>
        h.id === existing.id ? next : h,
      ),
    },
    changedIds: [existing.id],
    data: { hatch: next },
  };
}
