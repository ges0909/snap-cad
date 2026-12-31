import type { ScattoCadDocument } from '../storage/DocumentSchema';
import { UNIT_SYSTEMS } from '../storage/DocumentSchema';
import { normalizeDrawingSettings } from '../layers/LayerManager';
import { convertDocumentUnits } from '../storage/unitConversion';
import { validateDocument } from '../storage/serialization';
import type {
  CommandFailure,
  CommandOutcome,
  SetDrawingSettingsParams,
  SetUnitsParams,
} from './types';

function fail(
  document: ScattoCadDocument,
  code: CommandFailure['error']['code'],
  message: string,
): CommandFailure {
  return { ok: false, error: { code, message }, document };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Changes the document units like the UI Drawing Settings dialog: all
 * lengths scale through `convertDocumentUnits` so real-world sizes stay
 * constant, then settings are re-normalized. Same units are a no-op.
 * changedIds stays empty: this is a document-level change, detected through
 * document comparison like every no-op check.
 */
export function setDocumentUnits(
  document: ScattoCadDocument,
  params: SetUnitsParams,
): CommandOutcome {
  if (
    typeof params.units !== 'string' ||
    !UNIT_SYSTEMS.includes(params.units)
  ) {
    return fail(document, 'INVALID_INPUT', 'Units must be mm, cm, m or inch');
  }
  if (document.units === params.units) {
    return { ok: true, document, changedIds: [] };
  }
  const converted = convertDocumentUnits(document, params.units);
  return {
    ok: true,
    document: {
      ...converted,
      ...(converted.drawingSettings
        ? {
            drawingSettings: normalizeDrawingSettings(
              converted.drawingSettings,
            ),
          }
        : {}),
    },
    changedIds: [],
  };
}

/**
 * Merges partial drawing settings and optionally the document precision,
 * like the UI Drawing Settings dialog. Values are validated against the same
 * rules `serializeDocument` enforces (invalid values reject with
 * INVALID_INPUT instead of reaching the document); precision must be an
 * integer 0-12 (the UI clamps drafts, the agent boundary rejects). Unchanged
 * values are a no-op. changedIds stays empty (document-level change).
 */
export function setDocumentDrawingSettings(
  document: ScattoCadDocument,
  params: SetDrawingSettingsParams,
): CommandOutcome {
  if (params.settings !== undefined && !isRecord(params.settings)) {
    return fail(document, 'INVALID_INPUT', 'Settings must be an object');
  }
  const current = normalizeDrawingSettings(document.drawingSettings ?? {});
  const merged = { ...current, ...(params.settings ?? {}) };
  let precision = document.precision;
  if (params.precision !== undefined) {
    if (
      !Number.isInteger(params.precision) ||
      params.precision < 0 ||
      params.precision > 12
    ) {
      return fail(
        document,
        'INVALID_INPUT',
        'Precision must be an integer between 0 and 12',
      );
    }
    precision = params.precision;
  }
  const candidate: ScattoCadDocument = {
    ...document,
    drawingSettings: merged,
    precision,
  };
  try {
    validateDocument(candidate);
  } catch (error) {
    return fail(
      document,
      'INVALID_INPUT',
      error instanceof Error ? error.message : 'Invalid drawing settings',
    );
  }
  const next = normalizeDrawingSettings(merged);
  if (
    JSON.stringify(current) === JSON.stringify(next) &&
    precision === document.precision
  ) {
    return { ok: true, document, changedIds: [] };
  }
  return {
    ok: true,
    document: { ...document, drawingSettings: next, precision },
    changedIds: [],
  };
}
