import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDocument } from '../layers/LayerManager';
import { serializeDocument } from './serialization';
import { AutoSaveController, type AutoSaveHost } from './autoSave';
import { parseRecoveryEnvelope, type RecoveryStorage } from './recovery';

const CONTENT_A = serializeDocument(
  createEmptyDocument({ geometry: 'Geometry', dimensions: 'Dimensions' }),
);
const CONTENT_B = serializeDocument(
  createEmptyDocument({ geometry: 'Geo', dimensions: 'Dims' }),
);

class FakeRecoveryStorage implements RecoveryStorage {
  written: string[] = [];
  failWrites = false;
  deferNextWrite = false;
  private pending: (() => void) | null = null;

  async read(): Promise<string | null> {
    return this.written.at(-1) ?? null;
  }

  write(raw: string): Promise<void> {
    if (this.failWrites) return Promise.reject(new Error('quota exceeded'));
    if (this.deferNextWrite) {
      this.deferNextWrite = false;
      return new Promise((resolve) => {
        this.pending = () => {
          this.written.push(raw);
          resolve();
        };
      });
    }
    this.written.push(raw);
    return Promise.resolve();
  }

  resolvePendingWrite(): void {
    this.pending?.();
    this.pending = null;
  }

  async clear(): Promise<void> {
    this.written = [];
  }
}

function makeHost() {
  const host = {
    dirty: true,
    content: CONTENT_A,
    name: 'plan.scatto' as string | undefined,
    written: 0,
    errors: 0,
  };
  const callbacks: AutoSaveHost = {
    isDirty: () => host.dirty,
    serialize: () => host.content,
    currentName: () => host.name,
    onWritten: () => {
      host.written += 1;
    },
    onWriteError: () => {
      host.errors += 1;
    },
  };
  return { host, callbacks };
}

describe('AutoSaveController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes nothing while the document is clean', async () => {
    const storage = new FakeRecoveryStorage();
    const { host, callbacks } = makeHost();
    host.dirty = false;
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    await controller.tick();
    expect(storage.written).toEqual([]);
  });

  it('writes an envelope when the document is dirty', async () => {
    const storage = new FakeRecoveryStorage();
    const { host, callbacks } = makeHost();
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    await controller.tick();
    expect(storage.written).toHaveLength(1);
    const envelope = parseRecoveryEnvelope(storage.written[0]!);
    expect(envelope.content).toBe(CONTENT_A);
    expect(envelope.savedAt).toBe(1000);
    expect(envelope.currentName).toBe('plan.scatto');
    expect(host.written).toBe(1);
    expect(host.errors).toBe(0);
  });

  it('does not rewrite an unchanged state', async () => {
    const storage = new FakeRecoveryStorage();
    const { callbacks } = makeHost();
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    await controller.tick();
    await controller.tick();
    expect(storage.written).toHaveLength(1);
  });

  it('never overlaps writes and never lets an older write win', async () => {
    const storage = new FakeRecoveryStorage();
    const { host, callbacks } = makeHost();
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    storage.deferNextWrite = true;
    const first = controller.tick();
    expect(controller.writing).toBe(true);
    // A newer state appears while the first write is in flight.
    host.content = CONTENT_B;
    await controller.tick(); // skipped: write in flight
    expect(storage.written).toEqual([]);
    storage.resolvePendingWrite();
    await first;
    expect(storage.written).toHaveLength(1);
    expect(parseRecoveryEnvelope(storage.written[0]!).content).toBe(CONTENT_A);
    // The next tick stores the newer state; the older content never returns.
    await controller.tick();
    expect(storage.written).toHaveLength(2);
    expect(parseRecoveryEnvelope(storage.written[1]!).content).toBe(CONTENT_B);
  });

  it('stop() ends future writes; start() resumes them', async () => {
    const storage = new FakeRecoveryStorage();
    const { host, callbacks } = makeHost();
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    controller.start(15);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(storage.written).toHaveLength(1);
    controller.stop();
    host.content = CONTENT_B;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(storage.written).toHaveLength(1);
    controller.start(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(storage.written).toHaveLength(2);
  });

  it('restarts the timer with a new interval and clears the old one', async () => {
    const storage = new FakeRecoveryStorage();
    const { callbacks } = makeHost();
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    controller.start(15);
    await vi.advanceTimersByTimeAsync(14 * 60_000);
    expect(storage.written).toHaveLength(0);
    controller.start(2);
    // One minute later the old 15-minute timer would fire; it must be gone.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(storage.written).toHaveLength(0);
    // The new 2-minute timer fires instead.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(storage.written).toHaveLength(1);
  });

  it('reports storage errors without throwing and retries later', async () => {
    const storage = new FakeRecoveryStorage();
    const { host, callbacks } = makeHost();
    storage.failWrites = true;
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    await controller.tick();
    expect(host.errors).toBe(1);
    expect(host.written).toBe(0);
    expect(controller.writing).toBe(false);
    storage.failWrites = false;
    await controller.tick();
    expect(storage.written).toHaveLength(1);
    expect(host.errors).toBe(1);
  });

  it('block() prevents writes so corrupt data is not overwritten', async () => {
    const storage = new FakeRecoveryStorage();
    const { callbacks } = makeHost();
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    controller.block();
    await controller.tick();
    expect(storage.written).toEqual([]);
    controller.unblock();
    await controller.tick();
    expect(storage.written).toHaveLength(1);
  });

  it('markClean() suppresses a rewrite of the same state', async () => {
    const storage = new FakeRecoveryStorage();
    const { host, callbacks } = makeHost();
    const controller = new AutoSaveController(storage, callbacks, () => 1000);
    controller.markClean(CONTENT_A);
    await controller.tick();
    expect(storage.written).toEqual([]);
    host.content = CONTENT_B;
    await controller.tick();
    expect(storage.written).toHaveLength(1);
  });
});
