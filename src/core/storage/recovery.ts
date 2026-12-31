import { parseDocument } from './serialization';

/**
 * Browser recovery copy ("AutoSave"). Graphite writes a .SAV file next to the
 * drawing; a browser cannot do that without user interaction, so the recovery
 * copy lives in browser-owned storage (IndexedDB) behind this port. The
 * original .scatto file is never touched by AutoSave.
 */
export const RECOVERY_FORMAT = 'scattocad-recovery';
export const RECOVERY_VERSION = 1;

export interface RecoveryEnvelope {
  format: typeof RECOVERY_FORMAT;
  version: number;
  /** Epoch milliseconds of the recovery write. */
  savedAt: number;
  /** serializeDocument() output of the recovered drawing. */
  content: string;
  /** Display name / save suggestion; never treated as a valid file handle. */
  currentName?: string;
}

/** Storage port for the recovery copy. Implemented with IndexedDB in adapters. */
export interface RecoveryStorage {
  /** Raw envelope JSON, or null when no recovery copy exists. */
  read(): Promise<string | null>;
  write(raw: string): Promise<void>;
  clear(): Promise<void>;
}

export function createRecoveryEnvelope(
  content: string,
  savedAt: number,
  currentName?: string,
): RecoveryEnvelope {
  return {
    format: RECOVERY_FORMAT,
    version: RECOVERY_VERSION,
    savedAt,
    content,
    ...(currentName !== undefined ? { currentName } : {}),
  };
}

export function serializeRecoveryEnvelope(envelope: RecoveryEnvelope): string {
  return JSON.stringify(envelope);
}

/**
 * Parses and validates a stored recovery copy. Throws on damaged data and on
 * unsupported formats or versions; the caller must keep such data untouched
 * and warn instead of overwriting or deleting it silently. The embedded
 * document content is validated with parseDocument() as well.
 */
export function parseRecoveryEnvelope(raw: string): RecoveryEnvelope {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Recovery data is not valid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Recovery data must be a JSON object');
  const envelope = value as Record<string, unknown>;
  if (envelope.format !== RECOVERY_FORMAT)
    throw new Error('Unsupported recovery format');
  if (envelope.version !== RECOVERY_VERSION)
    throw new Error(`Unsupported recovery version: ${envelope.version}`);
  if (
    typeof envelope.savedAt !== 'number' ||
    !Number.isFinite(envelope.savedAt)
  )
    throw new Error('Recovery data has an invalid timestamp');
  if (typeof envelope.content !== 'string')
    throw new Error('Recovery data has no document content');
  if (
    envelope.currentName !== undefined &&
    typeof envelope.currentName !== 'string'
  )
    throw new Error('Recovery data has an invalid document name');
  // Validate the embedded document before it is offered for restore.
  parseDocument(envelope.content);
  return {
    format: RECOVERY_FORMAT,
    version: RECOVERY_VERSION,
    savedAt: envelope.savedAt,
    content: envelope.content,
    ...(typeof envelope.currentName === 'string'
      ? { currentName: envelope.currentName }
      : {}),
  };
}
