import type { RecoveryStorage } from '../core/storage/recovery';

const DB_NAME = 'scattocad';
const DB_VERSION = 1;
const STORE_NAME = 'recovery';
const RECOVERY_KEY = 'current';

/**
 * Recovery copy in native IndexedDB. Drawing JSON can exceed the localStorage
 * quota and synchronous localStorage writes block the UI thread, so the
 * recovery copy does not live in scattocad.preferences. No dependency.
 */
export class IndexedDbRecoveryStorage implements RecoveryStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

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

  async read(): Promise<string | null> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const request = db
        .transaction(STORE_NAME, 'readonly')
        .objectStore(STORE_NAME)
        .get(RECOVERY_KEY);
      request.onsuccess = () =>
        resolve(typeof request.result === 'string' ? request.result : null);
      request.onerror = () =>
        reject(request.error ?? new Error('IndexedDB read failed'));
    });
  }

  async write(raw: string): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(raw, RECOVERY_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('IndexedDB write failed'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('IndexedDB write aborted'));
    });
  }

  async clear(): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(RECOVERY_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('IndexedDB delete failed'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('IndexedDB delete aborted'));
    });
  }
}
