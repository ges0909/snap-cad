import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '../layers/LayerManager';
import { serializeDocument } from './serialization';
import {
  createRecoveryEnvelope,
  parseRecoveryEnvelope,
  RECOVERY_FORMAT,
  RECOVERY_VERSION,
  serializeRecoveryEnvelope,
} from './recovery';

function validContent(): string {
  return serializeDocument(
    createEmptyDocument({ geometry: 'Geometry', dimensions: 'Dimensions' }),
  );
}

describe('recovery envelope', () => {
  it('round-trips a valid envelope', () => {
    const content = validContent();
    const envelope = createRecoveryEnvelope(
      content,
      1700000000000,
      'plan.scatto',
    );
    const parsed = parseRecoveryEnvelope(serializeRecoveryEnvelope(envelope));
    expect(parsed).toEqual({
      format: RECOVERY_FORMAT,
      version: RECOVERY_VERSION,
      savedAt: 1700000000000,
      content,
      currentName: 'plan.scatto',
    });
  });

  it('omits an undefined currentName', () => {
    const envelope = createRecoveryEnvelope(validContent(), 1);
    expect('currentName' in envelope).toBe(false);
    expect(parseRecoveryEnvelope(serializeRecoveryEnvelope(envelope))).toEqual(
      envelope,
    );
  });

  it('rejects damaged JSON and non-objects', () => {
    expect(() => parseRecoveryEnvelope('{invalid')).toThrow();
    expect(() => parseRecoveryEnvelope('null')).toThrow();
    expect(() => parseRecoveryEnvelope('[1,2]')).toThrow();
    expect(() => parseRecoveryEnvelope('"text"')).toThrow();
  });

  it('rejects unsupported formats and versions', () => {
    const base = JSON.parse(
      serializeRecoveryEnvelope(createRecoveryEnvelope(validContent(), 1)),
    ) as Record<string, unknown>;
    expect(() =>
      parseRecoveryEnvelope(JSON.stringify({ ...base, format: 'other' })),
    ).toThrow('Unsupported recovery format');
    expect(() =>
      parseRecoveryEnvelope(JSON.stringify({ ...base, version: 2 })),
    ).toThrow('Unsupported recovery version');
    expect(() =>
      parseRecoveryEnvelope(JSON.stringify({ ...base, version: undefined })),
    ).toThrow();
  });

  it('rejects invalid timestamps, content and names', () => {
    const base = JSON.parse(
      serializeRecoveryEnvelope(createRecoveryEnvelope(validContent(), 1)),
    ) as Record<string, unknown>;
    for (const patch of [
      { savedAt: 'yesterday' },
      { savedAt: Number.NaN },
      { content: 42 },
      { content: undefined },
      { currentName: 42 },
    ]) {
      expect(() =>
        parseRecoveryEnvelope(JSON.stringify({ ...base, ...patch })),
      ).toThrow();
    }
  });

  it('rejects content that is not a valid document', () => {
    const envelope = createRecoveryEnvelope('{"format":"scattocad"}', 1);
    expect(() =>
      parseRecoveryEnvelope(serializeRecoveryEnvelope(envelope)),
    ).toThrow();
    const wrongVersion = createRecoveryEnvelope(
      JSON.stringify({ format: 'scattocad', version: 99 }),
      1,
    );
    expect(() =>
      parseRecoveryEnvelope(serializeRecoveryEnvelope(wrongVersion)),
    ).toThrow();
  });
});
