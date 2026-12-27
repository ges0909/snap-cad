import { afterEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbRecoveryStorage } from './IndexedDbRecoveryStorage';

// Tests for the open() retry behavior: a transient IndexedDB failure must not
// disable recovery for the rest of the session. The fake indexedDB returns
// request objects the test drives by hand through onerror/onsuccess, the same
// stubGlobal pattern as BrowserStorage.errors.test.ts. No new dependency.

class FakeOpenRequest {
  onupgradeneeded: (() => void) | null = null;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  result: unknown = null;
  error: unknown = null;
}

class FakeGetRequest {
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  result: unknown = null;
  error: unknown = null;
}

/** Minimal db whose get() answers on the next microtask with `stored`. */
function fakeDb(stored: string | null) {
  return {
    transaction: () => ({
      objectStore: () => ({
        get: () => {
          const request = new FakeGetRequest();
          queueMicrotask(() => {
            request.result = stored;
            request.onsuccess?.();
          });
          return request;
        },
      }),
    }),
  };
}

class FakeIndexedDB {
  openRequests: FakeOpenRequest[] = [];

  open() {
    const request = new FakeOpenRequest();
    this.openRequests.push(request);
    return request;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('IndexedDbRecoveryStorage open retry', () => {
  it('retries the open after a transient failure instead of rejecting forever', async () => {
    const fake = new FakeIndexedDB();
    vi.stubGlobal('indexedDB', fake);
    const storage = new IndexedDbRecoveryStorage();

    // First attempt fails transiently (e.g. VersionError, I/O error).
    const first = storage.read();
    const firstRequest = fake.openRequests[0]!;
    firstRequest.error = new Error('transient I/O error');
    firstRequest.onerror!();
    await expect(first).rejects.toThrow('transient I/O error');

    // The next call opens again and succeeds.
    const second = storage.read();
    expect(fake.openRequests).toHaveLength(2);
    const secondRequest = fake.openRequests[1]!;
    secondRequest.result = fakeDb('"raw-envelope"');
    secondRequest.onsuccess!();
    await expect(second).resolves.toBe('"raw-envelope"');
  });

  it('retries when indexedDB.open throws synchronously', async () => {
    // A synchronous throw (e.g. a SecurityError) used to be converted by the
    // promise executor into a cached rejection, disabling recovery for the
    // whole session. It must reject this call without being cached.
    let openCalls = 0;
    const fake = {
      open() {
        openCalls += 1;
        if (openCalls === 1) throw new Error('sync security error');
        const request = new FakeOpenRequest();
        queueMicrotask(() => {
          request.result = fakeDb('"recovered"');
          request.onsuccess?.();
        });
        return request;
      },
    };
    vi.stubGlobal('indexedDB', fake);
    const storage = new IndexedDbRecoveryStorage();

    await expect(storage.read()).rejects.toThrow('sync security error');
    await expect(storage.read()).resolves.toBe('"recovered"');
    expect(openCalls).toBe(2);
  });

  it('still caches the connection after a successful open', async () => {
    const fake = new FakeIndexedDB();
    vi.stubGlobal('indexedDB', fake);
    const storage = new IndexedDbRecoveryStorage();

    const first = storage.read();
    fake.openRequests[0]!.result = fakeDb('"a"');
    fake.openRequests[0]!.onsuccess!();
    await expect(first).resolves.toBe('"a"');

    const second = storage.read();
    await expect(second).resolves.toBe('"a"');
    expect(fake.openRequests).toHaveLength(1);
  });
});
