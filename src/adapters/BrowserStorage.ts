import type {
  FileFilter,
  FileResult,
  FileStorageProvider,
  SaveResult,
} from '../core/storage/FileStorageProvider';

interface BrowserFileHandle {
  name: string;
  createWritable(): Promise<{
    write(data: string): Promise<void>;
    close(): Promise<void>;
  }>;
  getFile(): Promise<File>;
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

export class BrowserStorage implements FileStorageProvider {
  private readonly handles = new Map<string, BrowserFileHandle>();
  private nextHandleId = 0;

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
        return { path, name: file.name, content: await file.text() };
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
      const cleanup = () => {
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
        void file
          .text()
          .then((content) => finish({ name: file.name, content }), fail);
      };

      // Fallback for browsers without oncancel: when the picker closes without
      // a selection the window regains focus. Deferred so onchange can win
      // the race when a file was picked after all.
      const onWindowBlur = () => {
        windowBlurred = true;
      };
      const onWindowFocus = () => {
        if (!windowBlurred) return;
        setTimeout(() => {
          if (!input.files?.length) finish(null);
        }, 0);
      };

      document.body.appendChild(input);
      if ('oncancel' in input) {
        input.oncancel = () => finish(null);
      } else {
        window.addEventListener('blur', onWindowBlur);
        window.addEventListener('focus', onWindowFocus);
      }
      input.click();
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
      await writeHandle(existing, content);
      return { path: existingPath, name: existing.name, confirmed: true };
    }

    const picker = window as FilePickerWindow;
    if (picker.showSaveFilePicker) {
      try {
        const handle = await picker.showSaveFilePicker({
          suggestedName,
          types: pickerTypes(filters),
        });
        await writeHandle(handle, content);
        return {
          path: this.rememberHandle(handle),
          name: handle.name,
          confirmed: true,
        };
      } catch (error) {
        if (isAbort(error)) return null;
        throw error;
      }
    }

    const mimeType = filters.some((filter) => filter.extensions.includes('dxf'))
      ? 'application/dxf;charset=utf-8'
      : 'application/json;charset=utf-8';
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = suggestedName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { name: suggestedName, confirmed: false };
  }

  private rememberHandle(handle: BrowserFileHandle): string {
    const path = `browser:${++this.nextHandleId}`;
    this.handles.set(path, handle);
    return path;
  }
}

function pickerTypes(filters: FileFilter[]) {
  return filters.map((filter) => ({
    description: filter.name,
    accept: {
      [filter.extensions.includes('dxf')
        ? 'application/dxf'
        : 'application/json']: filter.extensions.map(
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
  await writable.write(content);
  await writable.close();
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
