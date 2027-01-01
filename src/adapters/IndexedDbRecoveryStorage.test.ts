import { afterEach, describe, expect, it, vi } from 'vitest';
import { IndexedDbRecoveryStorage } from './IndexedDbRecoveryStorage';

// Tests for the open() retry behavior and the per-tab recovery keys. The fake
// indexedDB returns request objects the test drives by hand through
// onerror/onsuccess (open retry) or answers on microtasks (key behavior), the
// same stubGlobal pattern as BrowserStorage.errors.test.ts. No new dependency.

const TAB_KEY_STORAGE = 'scattocad.recoveryKey';

class FakeOpenRequest {
  onupgradeneeded: (() => void) | null = null;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  result: unknown = null;
  error: unknown = null;
}

class FakeRequest {
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  result: unknown = undefined;
  error: unknown = null;
}

/** Minimal readwrite transaction over a shared Map, answered on microtasks. */
class FakeTransaction {
  oncomplete: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  error: unknown = null;
  readonly ops: string[] = [];
  private pending = 0;
  private completed = false;

  constructor(
    private readonly store: Map<string, unknown>,
    readonly mode: string,
  ) {}

  objectStore() {
    return {
      get: (key: string) => {
        const request = new FakeRequest();
        this.ops.push(`get:${key}`);
        this.pending += 1;
        queueMicrotask(() => {
          request.result = this.store.get(key);
          request.onsuccess?.();
          this.done();
        });
        return request;
      },
      put: (value: unknown, key: string) => {
        this.ops.push(`put:${key}`);
        this.pending += 1;
        queueMicrotask(() => {
          this.store.set(key, value);
          this.done();
        });
      },
      delete: (key: string) => {
        this.ops.push(`delete:${key}`);
        this.pending += 1;
        queueMicrotask(() => {
          this.store.delete(key);
          this.done();
        });
      },
    };
  }

  private done(): void {
    this.pending -= 1;
    // Re-check on a later microtask: requests issued from onsuccess handlers
    // (the legacy claim) have already raised `pending` by then.
    queueMicrotask(() => {
      if (this.pending === 0 && !this.completed) {
        this.completed = true;
        this.oncomplete?.();
      }
    });
  }
}

function fakeDb(store: Map<string, unknown>, transactions?: FakeTransaction[]) {
  return {
    transaction: (_name: string, mode: string) => {
      const transaction = new FakeTransaction(store, mode);
      transactions?.push(transaction);
      return transaction;
    },
  };
}

/** indexedDB whose open() succeeds on a microtask. */
class AutoFakeIndexedDB {
  readonly store = new Map<string, unknown>();
  readonly transactions: FakeTransaction[] = [];

  open() {
    const request = new FakeOpenRequest();
    queueMicrotask(() => {
      request.result = fakeDb(this.store, this.transactions);
      request.onsuccess?.();
    });
    return request;
  }
}

/** indexedDB whose open requests the test drives by hand. */
class FakeIndexedDB {
  openRequests: FakeOpenRequest[] = [];

  open() {
    const request = new FakeOpenRequest();
    this.openRequests.push(request);
    return request;
  }
}

function fakeSessionStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
  };
}

function stubTab(tabKey: string): void {
  vi.stubGlobal(
    'sessionStorage',
    fakeSessionStorage({ [TAB_KEY_STORAGE]: tabKey }),
  );
}

function setup(tabKey: string, seed: Record<string, string> = {}) {
  const indexedDB = new AutoFakeIndexedDB();
  for (const [key, value] of Object.entries(seed))
    indexedDB.store.set(key, value);
  vi.stubGlobal('indexedDB', indexedDB);
  stubTab(tabKey);
  return { indexedDB, storage: new IndexedDbRecoveryStorage() };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('IndexedDbRecoveryStorage open retry', () => {
  it('retries the open after a transient failure instead of rejecting forever', async () => {
    const fake = new FakeIndexedDB();
    vi.stubGlobal('indexedDB', fake);
    stubTab('current:tab-a');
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
    secondRequest.result = fakeDb(
      new Map([['current:tab-a', '"raw-envelope"']]),
    );
    secondRequest.onsuccess!();
    await expect(second).resolves.toBe('"raw-envelope"');
  });

  it('retries when indexedDB.open throws synchronously', async () => {
    // A synchronous throw (e.g. a SecurityError) used to be converted by the
    // promise executor into a cached rejection, disabling recovery for the
    // whole session. It must reject this call without being cached.
    let openCalls = 0;
    const store = new Map<string, unknown>([['current:tab-a', '"recovered"']]);
    const fake = {
      open() {
        openCalls += 1;
        if (openCalls === 1) throw new Error('sync security error');
        const request = new FakeOpenRequest();
        queueMicrotask(() => {
          request.result = fakeDb(store);
          request.onsuccess?.();
        });
        return request;
      },
    };
    vi.stubGlobal('indexedDB', fake);
    stubTab('current:tab-a');
    const storage = new IndexedDbRecoveryStorage();

    await expect(storage.read()).rejects.toThrow('sync security error');
    await expect(storage.read()).resolves.toBe('"recovered"');
    expect(openCalls).toBe(2);
  });

  it('still caches the connection after a successful open', async () => {
    const fake = new FakeIndexedDB();
    vi.stubGlobal('indexedDB', fake);
    stubTab('current:tab-a');
    const storage = new IndexedDbRecoveryStorage();

    const first = storage.read();
    fake.openRequests[0]!.result = fakeDb(new Map([['current:tab-a', '"a"']]));
    fake.openRequests[0]!.onsuccess!();
    await expect(first).resolves.toBe('"a"');

    const second = storage.read();
    await expect(second).resolves.toBe('"a"');
    expect(fake.openRequests).toHaveLength(1);
  });
});

describe('IndexedDbRecoveryStorage per-tab keys', () => {
  it('uses the sessionStorage tab key and survives a reload', async () => {
    const { indexedDB, storage } = setup('current:tab-a');
    await storage.write('"a"');
    expect(indexedDB.store.get('current:tab-a')).toBe('"a"');

    // A reload creates a new adapter instance; sessionStorage keeps the key.
    const reloaded = new IndexedDbRecoveryStorage();
    await expect(reloaded.read()).resolves.toBe('"a"');
  });

  it('keeps two tabs fully separate', async () => {
    const { indexedDB, storage: tabA } = setup('current:tab-a');
    await tabA.write('"a"');

    // A second tab has its own sessionStorage and therefore its own key.
    stubTab('current:tab-b');
    const tabB = new IndexedDbRecoveryStorage();
    await expect(tabB.read()).resolves.toBeNull();
    await tabB.write('"b"');

    await expect(tabA.read()).resolves.toBe('"a"');
    await expect(tabB.read()).resolves.toBe('"b"');
    expect(indexedDB.store.get('current:tab-a')).toBe('"a"');
    expect(indexedDB.store.get('current:tab-b')).toBe('"b"');
    expect(indexedDB.store.has('current')).toBe(false);
  });

  it('falls back to separate in-memory keys when sessionStorage is unavailable', async () => {
    const indexedDB = new AutoFakeIndexedDB();
    vi.stubGlobal('indexedDB', indexedDB);
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('storage blocked');
      },
    });

    const tabA = new IndexedDbRecoveryStorage();
    const tabB = new IndexedDbRecoveryStorage();
    await tabA.write('"a"');
    await tabB.write('"b"');

    // Both keys are per-tab (not the legacy shared key) and distinct, so the
    // multi-tab isolation holds even without sessionStorage.
    const keys = [...indexedDB.store.keys()];
    expect(keys).toHaveLength(2);
    expect(keys).not.toContain('current');
    expect(new Set(keys).size).toBe(2);
    await expect(tabA.read()).resolves.toBe('"a"');
    await expect(tabB.read()).resolves.toBe('"b"');
  });
});

describe('IndexedDbRecoveryStorage legacy key claim', () => {
  it('moves the legacy record to the tab key in one transaction', async () => {
    const { indexedDB, storage } = setup('current:tab-a', {
      current: '"legacy"',
    });
    await expect(storage.read()).resolves.toBe('"legacy"');

    expect(indexedDB.store.get('current:tab-a')).toBe('"legacy"');
    expect(indexedDB.store.has('current')).toBe(false);
    expect(indexedDB.transactions).toHaveLength(1);
    expect(indexedDB.transactions[0]!.mode).toBe('readwrite');
    expect(indexedDB.transactions[0]!.ops).toEqual([
      'get:current:tab-a',
      'get:current',
      'put:current:tab-a',
      'delete:current',
    ]);
  });

  it('lets a second tab not claim the legacy record', async () => {
    const { indexedDB, storage: tabA } = setup('current:tab-a', {
      current: '"legacy"',
    });
    await expect(tabA.read()).resolves.toBe('"legacy"');

    stubTab('current:tab-b');
    const tabB = new IndexedDbRecoveryStorage();
    await expect(tabB.read()).resolves.toBeNull();
    expect(indexedDB.store.has('current')).toBe(false);
    expect(indexedDB.store.has('current:tab-b')).toBe(false);
    expect(indexedDB.store.get('current:tab-a')).toBe('"legacy"');
  });

  it('keeps the legacy record when the tab already has its own copy', async () => {
    const { indexedDB, storage } = setup('current:tab-a', {
      'current:tab-a': '"own"',
      current: '"legacy"',
    });
    await expect(storage.read()).resolves.toBe('"own"');

    expect(indexedDB.store.get('current:tab-a')).toBe('"own"');
    expect(indexedDB.store.get('current')).toBe('"legacy"');
    expect(indexedDB.transactions[0]!.ops).toEqual([
      'get:current:tab-a',
      'get:current',
    ]);
  });

  it('write and clear touch only the own key', async () => {
    const { indexedDB, storage } = setup('current:tab-a', {
      current: '"legacy"',
      'current:tab-b': '"other"',
    });

    await storage.write('"new"');
    expect(indexedDB.store.get('current:tab-a')).toBe('"new"');
    expect(indexedDB.store.get('current')).toBe('"legacy"');
    expect(indexedDB.store.get('current:tab-b')).toBe('"other"');

    await storage.clear();
    expect(indexedDB.store.has('current:tab-a')).toBe(false);
    expect(indexedDB.store.get('current')).toBe('"legacy"');
    expect(indexedDB.store.get('current:tab-b')).toBe('"other"');
  });
});
