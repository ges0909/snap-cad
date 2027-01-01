import type { RecoveryStorage } from '../core/storage/recovery';

const DB_NAME = 'scattocad';
const DB_VERSION = 1;
const STORE_NAME = 'recovery';
/** Shared key used before per-tab keys existed; claimed atomically on read. */
const LEGACY_KEY = 'current';
/** sessionStorage entry holding this tab's IndexedDB recovery key. */
const TAB_KEY_STORAGE = 'scattocad.recoveryKey';

function newTabKey(): string {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${LEGACY_KEY}:${id}`;
}

/**
 * This tab's recovery key. sessionStorage survives a reload but is per-tab,
 * so a tab keeps its recovery copy across reloads and tabs never share a key.
 * When sessionStorage is unavailable (blocked storage, sandboxed frame) an
 * in-memory key still keeps the tabs' copies separate; it then survives only
 * the current page load.
 */
function resolveTabKey(): string {
  try {
    const stored = sessionStorage.getItem(TAB_KEY_STORAGE);
    if (stored) return stored;
    const key = newTabKey();
    sessionStorage.setItem(TAB_KEY_STORAGE, key);
    return key;
  } catch {
    return newTabKey();
  }
}

/**
 * Recovery copy in native IndexedDB. Drawing JSON can exceed the localStorage
 * quota and synchronous localStorage writes block the UI thread, so the
 * recovery copy does not live in scattocad.preferences. No dependency.
 *
 * Every tab reads and writes only its own key, so one tab can neither see nor
 * overwrite nor delete another tab's copy. The legacy shared key 'current' is
 * moved to the tab's own key atomically on read when the tab has no copy yet,
 * so existing recovery data survives the update and a second tab cannot claim
 * it too.
 */
export class IndexedDbRecoveryStorage implements RecoveryStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private tabKey: string | null = null;

  private open(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined')
      return Promise.reject(new Error('IndexedDB is not available'));
    if (!this.dbPromise) {
      // Open outside the promise executor: a synchronous throw (e.g. a
      // SecurityError) would otherwise be converted into a cached rejection
      // that disables recovery for the whole session.
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (error) {
        return Promise.reject(error);
      }
      this.dbPromise = new Promise((resolve, reject) => {
        request.onupgradeneeded = () => {
          request.result.createObjectStore(STORE_NAME);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          // A transient failure must not poison the cached promise: drop it so
          // the next read/write/clear retries the open instead of instantly
          // rejecting with this stale error for the rest of the session.
          this.dbPromise = null;
          reject(request.error ?? new Error('IndexedDB open failed'));
        };
      });
    }
    return this.dbPromise;
  }

  private key(): string {
    if (this.tabKey === null) this.tabKey = resolveTabKey();
    return this.tabKey;
  }

  async read(): Promise<string | null> {
    const db = await this.open();
    const key = this.key();
    return new Promise((resolve, reject) => {
      // Read and legacy claim share one readwrite transaction: IndexedDB
      // serializes transactions on the same store, so two tabs starting
      // together cannot both claim the legacy record.
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const own = store.get(key);
      const legacy = store.get(LEGACY_KEY);
      let ownValue: unknown = null;
      let legacyValue: unknown = null;
      own.onsuccess = () => {
        ownValue = own.result;
      };
      legacy.onsuccess = () => {
        legacyValue = legacy.result;
        // Requests run in creation order, so ownValue is already set here.
        // Move (not copy) the legacy record only when this tab has no own
        // copy: a second tab then finds nothing to claim, and an existing own
        // copy is never overwritten.
        if (typeof ownValue !== 'string' && typeof legacyValue === 'string') {
          store.put(legacyValue, key);
          store.delete(LEGACY_KEY);
        }
      };
      transaction.oncomplete = () => {
        if (typeof ownValue === 'string') {
          resolve(ownValue);
          return;
        }
        resolve(typeof legacyValue === 'string' ? legacyValue : null);
      };
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('IndexedDB read failed'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('IndexedDB read aborted'));
    });
  }

  async write(raw: string): Promise<void> {
    const db = await this.open();
    const key = this.key();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(raw, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('IndexedDB write failed'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('IndexedDB write aborted'));
    });
  }

  async clear(): Promise<void> {
    const db = await this.open();
    const key = this.key();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('IndexedDB delete failed'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('IndexedDB delete aborted'));
    });
  }
}
