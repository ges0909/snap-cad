import type {
  FileFilter,
  FileResult,
  FileStorageProvider,
  RecentFileEntry,
  SaveResult,
} from '../core/storage/FileStorageProvider';

interface BrowserFileHandle {
  name: string;
  isSameEntry?(other: BrowserFileHandle): Promise<boolean>;
  createWritable(): Promise<{
    write(data: string): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
  getFile(): Promise<File>;
  queryPermission?(descriptor: {
    mode: 'read' | 'readwrite';
  }): Promise<PermissionState>;
  requestPermission?(descriptor: {
    mode: 'read' | 'readwrite';
  }): Promise<PermissionState>;
}

type FilePickerWindow = Window & {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<BrowserFileHandle[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<BrowserFileHandle>;
};

interface RecentFileRecord extends RecentFileEntry {
  handle?: BrowserFileHandle;
  lastUsed: number;
  size?: number;
  lastModified?: number;
}

const RECENT_DB_NAME = 'scattocad-recent';
const RECENT_DB_VERSION = 1;
const RECENT_STORE = 'files';
const MAX_RECENT_FILES = 8;

export class BrowserStorage implements FileStorageProvider {
  private readonly handles = new Map<string, BrowserFileHandle>();
  private readonly recentIds = new Map<string, string>();
  private nextHandleId = 0;
  private nextRecentId = 0;
  private recentDbPromise: Promise<IDBDatabase> | null = null;

  async openFile(filters: FileFilter[]): Promise<FileResult | null> {
    const picker = window as FilePickerWindow;
    if (picker.showOpenFilePicker) {
      try {
        const [handle] = await picker.showOpenFilePicker({
          multiple: false,
          types: pickerTypes(filters),
        });
        if (!handle) return null;
        const file = await handle.getFile();
        const path = this.rememberHandle(handle);
        const content = await file.text();
        return {
          path,
          name: file.name,
          content,
          size: file.size,
          lastModified: file.lastModified,
        };
      } catch (error) {
        if (isAbort(error)) return null;
        throw error;
      }
    }

    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = filters
        .flatMap((filter) =>
          filter.extensions.map((extension) => `.${extension}`),
        )
        .join(',');
      input.style.display = 'none';

      let settled = false;
      let windowBlurred = false;
      let watchdog: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        if (watchdog !== undefined) clearTimeout(watchdog);
        input.remove();
        window.removeEventListener('blur', onWindowBlur);
        window.removeEventListener('focus', onWindowFocus);
      };
      const finish = (result: FileResult | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };

      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
          finish(null);
          return;
        }
        void file.text().then(
          (content) =>
            finish({
              name: file.name,
              content,
              size: file.size,
              lastModified: file.lastModified,
            }),
          fail,
        );
      };

      // Fallback for browsers without oncancel: when the picker closes without
      // a selection the window regains focus. Deferred so onchange can win
      // the race when a file was picked after all.
      const onWindowBlur = () => {
        windowBlurred = true;
      };
      const onWindowFocus = () => {
        if (!windowBlurred) return;
        // Give the browser a moment to populate input.files after the
        // picker closes; onchange may fire right after focus.
        setTimeout(() => {
          if (!input.files?.length) finish(null);
        }, 100);
      };

      document.body.appendChild(input);
      if ('oncancel' in input) {
        input.oncancel = () => finish(null);
      } else {
        window.addEventListener('blur', onWindowBlur);
        window.addEventListener('focus', onWindowFocus);
      }
      input.click();
      // Watchdog: if neither onchange nor blur/focus fires (edge-case
      // browsers), resolve after a long timeout instead of hanging forever.
      watchdog = setTimeout(() => finish(null), 300_000);
    });
  }

  async saveFile(
    content: string,
    defaultName: string,
    filters: FileFilter[],
    existingPath?: string,
  ): Promise<SaveResult | null> {
    const existing = existingPath ? this.handles.get(existingPath) : undefined;
    const suggestedName =
      existing?.name ??
      (existingPath && !existingPath.startsWith('browser:')
        ? existingPath
        : defaultName);
    if (existingPath && existing) {
      try {
        await writeHandle(existing, content);
        await this.recordRecentFile(
          existingPath,
          existing.name,
          existing,
          filters,
        );
        return { path: existingPath, name: existing.name, confirmed: true };
      } catch (error) {
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          // Permission may have been revoked; try to re-request, else fall
          // through to the picker.
          const granted =
            (await existing.requestPermission?.({ mode: 'readwrite' })) ===
            'granted';
          if (granted) {
            await writeHandle(existing, content);
            await this.recordRecentFile(
              existingPath,
              existing.name,
              existing,
              filters,
            );
            return { path: existingPath, name: existing.name, confirmed: true };
          }
        } else {
          throw error;
        }
      }
    }

    const picker = window as FilePickerWindow;
    if (picker.showSaveFilePicker) {
      try {
        const handle = await picker.showSaveFilePicker({
          suggestedName,
          types: pickerTypes(filters),
        });
        await writeHandle(handle, content);
        const path = this.rememberHandle(handle);
        await this.recordRecentFile(path, handle.name, handle, filters);
        return {
          path,
          name: handle.name,
          confirmed: true,
        };
      } catch (error) {
        if (isAbort(error)) return null;
        throw error;
      }
    }

    const mimeType = `${mimeTypeOf(filters[0])};charset=utf-8`;
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = suggestedName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return { name: suggestedName, confirmed: false };
  }

  async rememberRecentFile(
    file: FileResult,
    filters: FileFilter[],
  ): Promise<void> {
    const handle = file.path ? this.handles.get(file.path) : undefined;
    await this.recordRecentFile(file.path, file.name, handle, filters, file);
  }

  async listRecentFiles(): Promise<RecentFileEntry[]> {
    const records = await this.readRecentRecords().catch(() => []);
    return records
      .sort((a, b) => b.lastUsed - a.lastUsed)
      .slice(0, MAX_RECENT_FILES)
      .map(({ id, name }) => ({ id, name }));
  }

  async openRecentFile(
    id: string,
    filters: FileFilter[],
  ): Promise<FileResult | null> {
    const records = await this.readRecentRecords().catch(() => []);
    const record = records.find((candidate) => candidate.id === id);
    if (record?.handle && (await this.canRead(record.handle))) {
      try {
        const file = await record.handle.getFile();
        const content = await file.text();
        const path = this.rememberHandle(record.handle);
        this.recentIds.set(path, record.id);
        return {
          path,
          name: file.name,
          content,
          size: file.size,
          lastModified: file.lastModified,
        };
      } catch {
        // Missing files and revoked handles use the normal picker below.
      }
    }
    return this.openFile(filters);
  }

  /** Recent files are optional convenience; storage failure never blocks I/O. */
  private async recordRecentFile(
    path: string | undefined,
    name: string,
    handle: BrowserFileHandle | undefined,
    filters: FileFilter[],
    metadata: Pick<FileResult, 'size' | 'lastModified'> = {},
  ): Promise<void> {
    if (!filters.some((filter) => filter.extensions.includes('scatto'))) return;
    try {
      const records = await this.readRecentRecords();
      let existing = path
        ? records.find((record) => record.id === this.recentIds.get(path))
        : undefined;
      if (!existing && handle) {
        for (const candidate of records) {
          if (!candidate.handle) continue;
          const same =
            candidate.handle === handle ||
            (await handle.isSameEntry?.(candidate.handle).catch(() => false));
          if (same) {
            existing = candidate;
            break;
          }
        }
      }
      if (
        !existing &&
        !handle &&
        metadata.size !== undefined &&
        metadata.lastModified !== undefined
      )
        existing = records.find(
          (record) =>
            !record.handle &&
            record.name === name &&
            record.size === metadata.size &&
            record.lastModified === metadata.lastModified,
        );
      const id = existing?.id ?? this.createRecentId();
      if (path) this.recentIds.set(path, id);
      await this.writeRecentRecord({
        id,
        name,
        handle: handle ?? existing?.handle,
        size: metadata.size ?? existing?.size,
        lastModified: metadata.lastModified ?? existing?.lastModified,
      });
    } catch {
      // The drawing can still be opened/saved without a recent-file entry.
    }
  }

  private createRecentId(): string {
    return (
      globalThis.crypto?.randomUUID?.() ??
      `recent-${Date.now()}-${++this.nextRecentId}`
    );
  }

  private async canRead(handle: BrowserFileHandle): Promise<boolean> {
    if (!handle.queryPermission && !handle.requestPermission) return true;
    try {
      if ((await handle.queryPermission?.({ mode: 'read' })) === 'granted')
        return true;
      return (await handle.requestPermission?.({ mode: 'read' })) === 'granted';
    } catch {
      return false;
    }
  }

  private openRecentDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined')
      return Promise.reject(new Error('IndexedDB is not available'));
    if (!this.recentDbPromise) {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(RECENT_DB_NAME, RECENT_DB_VERSION);
      } catch (error) {
        return Promise.reject(error);
      }
      this.recentDbPromise = new Promise((resolve, reject) => {
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(RECENT_STORE))
            request.result.createObjectStore(RECENT_STORE, { keyPath: 'id' });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          this.recentDbPromise = null;
          reject(request.error ?? new Error('IndexedDB open failed'));
        };
      });
    }
    return this.recentDbPromise;
  }

  private async readRecentRecords(): Promise<RecentFileRecord[]> {
    const db = await this.openRecentDb();
    return new Promise((resolve, reject) => {
      const request = db
        .transaction(RECENT_STORE, 'readonly')
        .objectStore(RECENT_STORE)
        .getAll();
      request.onsuccess = () => {
        const value: unknown = request.result;
        resolve(Array.isArray(value) ? value.filter(isRecentFileRecord) : []);
      };
      request.onerror = () =>
        reject(request.error ?? new Error('IndexedDB read failed'));
    });
  }

  private async writeRecentRecord(
    record: Omit<RecentFileRecord, 'lastUsed'>,
  ): Promise<void> {
    const db = await this.openRecentDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(RECENT_STORE, 'readwrite');
      const store = transaction.objectStore(RECENT_STORE);
      const request = store.getAll();
      request.onsuccess = () => {
        const value: unknown = request.result;
        const records = Array.isArray(value)
          ? value.filter(isRecentFileRecord)
          : [];
        // Readwrite transactions serialize across tabs, so every writer sees
        // the previous write and cannot reuse the same timestamp or trim it.
        const lastUsed = records.reduce(
          (latest, candidate) => Math.max(latest, candidate.lastUsed + 1),
          Date.now(),
        );
        store.put({ ...record, lastUsed });
        const allRequest = store.getAll();
        allRequest.onsuccess = () => {
          const all: unknown = allRequest.result;
          if (!Array.isArray(all)) return;
          const oldest = all
            .filter(isRecentFileRecord)
            .sort((a, b) => b.lastUsed - a.lastUsed)
            .slice(MAX_RECENT_FILES);
          for (const candidate of oldest) store.delete(candidate.id);
        };
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('IndexedDB write failed'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('IndexedDB write aborted'));
    });
  }

  private rememberHandle(handle: BrowserFileHandle): string {
    const path = `browser:${++this.nextHandleId}`;
    this.handles.set(path, handle);
    // FIFO eviction: Map preserves insertion order, first key is oldest.
    if (this.handles.size > 50) {
      const oldest = this.handles.keys().next().value;
      if (oldest !== undefined) this.handles.delete(oldest);
    }
    return path;
  }
}

function isRecentFileRecord(value: unknown): value is RecentFileRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<RecentFileRecord>;
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.lastUsed === 'number' &&
    Number.isFinite(record.lastUsed) &&
    (record.handle === undefined || typeof record.handle === 'object') &&
    (record.size === undefined ||
      (typeof record.size === 'number' &&
        Number.isFinite(record.size) &&
        record.size >= 0)) &&
    (record.lastModified === undefined ||
      (typeof record.lastModified === 'number' &&
        Number.isFinite(record.lastModified) &&
        record.lastModified >= 0))
  );
}

function mimeTypeOf(filter: FileFilter | undefined): string {
  if (filter?.extensions.includes('dxf')) return 'application/dxf';
  if (filter?.extensions.includes('svg')) return 'image/svg+xml';
  return 'application/json';
}

function pickerTypes(filters: FileFilter[]) {
  return filters.map((filter) => ({
    description: filter.name,
    accept: {
      [mimeTypeOf(filter)]: filter.extensions.map(
        (extension) => `.${extension}`,
      ),
    },
  }));
}

async function writeHandle(
  handle: BrowserFileHandle,
  content: string,
): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => {});
    throw error;
  }
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
