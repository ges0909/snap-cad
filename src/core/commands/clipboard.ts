import type { ScattoCadDocument } from '../storage/DocumentSchema';
import {
  clipboardFallbackLayer,
  copyToClipboard,
  parseClipboard,
  pasteFromClipboard,
  serializeClipboard,
} from '../entities/clipboard';
import type {
  ClipboardCopyParams,
  ClipboardPasteParams,
  CommandFailure,
  CommandOutcome,
  IdGenerator,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkFinite(...values: number[]): boolean {
  return values.every((value) => Number.isFinite(value));
}

/**
 * Copies a selection into the self-contained clipboard envelope, like the UI
 * Copy command: geometry referenced by dimensions and hatches travels along.
 * Read-only: the document is returned unchanged with empty changedIds. The
 * serialized `scattocad-clipboard` JSON is returned as data for paste commands
 * (also across documents and sessions).
 */
export function copyClipboard(
  document: ScattoCadDocument,
  params: ClipboardCopyParams,
): CommandOutcome<{ data: string }> {
  const selection = {
    entityIds: params.entityIds ?? [],
    dimensionIds: params.dimensionIds ?? [],
    hatchIds: params.hatchIds ?? [],
    textIds: params.textIds ?? [],
  };
  const exists: [readonly string[], readonly { id: string }[], string][] = [
    [selection.entityIds, document.entities, 'entity'],
    [selection.dimensionIds, document.dimensions, 'dimension'],
    [selection.hatchIds, document.hatches ?? [], 'hatch'],
    [selection.textIds, document.texts ?? [], 'text'],
  ];
  for (const [ids, items, kind] of exists) {
    for (const id of ids) {
      if (typeof id !== 'string' || !items.some((item) => item.id === id)) {
        return fail(
          document,
          kind === 'dimension'
            ? 'DIMENSION_NOT_FOUND'
            : kind === 'hatch'
              ? 'HATCH_NOT_FOUND'
              : 'ENTITY_NOT_FOUND',
          `${kind} not found: ${id}`,
          id,
        );
      }
    }
  }
  const clipboard = copyToClipboard(document, selection);
  if (!clipboard) {
    return fail(document, 'INVALID_INPUT', 'Clipboard selection is empty');
  }
  const data = serializeClipboard(clipboard, document.units);
  if (!data) {
    return fail(
      document,
      'INVALID_INPUT',
      'Clipboard selection cannot be serialized',
    );
  }
  return { ok: true, document, changedIds: [], data: { data } };
}

/**
 * Pastes a serialized clipboard envelope centered on a world point, like the
 * UI Paste command (which centers on the viewport): fresh ids, group remap,
 * source-unit conversion, layer fallback to the active or first visible
 * unlocked layer. Aborts when the data is invalid or no editable layer exists.
 */
export function pasteClipboard(
  document: ScattoCadDocument,
  params: ClipboardPasteParams,
  generateId: IdGenerator = defaultIdGenerator,
): CommandOutcome<{
  entityIds: string[];
  dimensionIds: string[];
  hatchIds: string[];
  textIds: string[];
}> {
  if (typeof params.data !== 'string' || params.data.length === 0) {
    return fail(document, 'INVALID_INPUT', 'Clipboard data must be a string');
  }
  if (
    !isRecord(params.center) ||
    !checkFinite(params.center.x as number, params.center.y as number)
  ) {
    return fail(
      document,
      'NON_FINITE_NUMBER',
      'Paste center must be a finite point',
    );
  }
  const clipboard = parseClipboard(params.data, document.units);
  if (!clipboard) {
    return fail(document, 'INVALID_INPUT', 'Invalid clipboard data');
  }
  const fallbackLayer = clipboardFallbackLayer(
    document.layers,
    document.activeLayerId,
  );
  if (!fallbackLayer) {
    return fail(
      document,
      'LAYER_LOCKED',
      'No editable layer available for paste',
    );
  }
  const bounds = clipboard.bounds;
  const delta = {
    x: (params.center.x as number) - (bounds.minX + bounds.maxX) / 2,
    y: (params.center.y as number) - (bounds.minY + bounds.maxY) / 2,
  };
  const layerMap = new Map(document.layers.map((layer) => [layer.id, layer]));
  const outcome = pasteFromClipboard(
    document,
    clipboard,
    delta,
    generateId,
    (layerId) => {
      const layer = layerMap.get(layerId);
      return layer?.visible && !layer.locked ? layerId : fallbackLayer.id;
    },
  );
  if (!outcome) {
    return fail(document, 'INVALID_INPUT', 'Clipboard paste failed');
  }
  return {
    ok: true,
    document: outcome.document,
    changedIds: [
      ...outcome.entityIds,
      ...outcome.dimensionIds,
      ...outcome.hatchIds,
      ...outcome.textIds,
    ],
    data: {
      entityIds: outcome.entityIds,
      dimensionIds: outcome.dimensionIds,
      hatchIds: outcome.hatchIds,
      textIds: outcome.textIds,
    },
  };
}
