import type { FileFilter, FileResult, FileStorageProvider } from '../core/storage/FileStorageProvider';

interface BrowserFileHandle {
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  getFile(): Promise<File>;
}

type FilePickerWindow = Window & {
  showOpenFilePicker?: (options?: { multiple?: boolean; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<BrowserFileHandle[]>;
  showSaveFilePicker?: (options?: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<BrowserFileHandle>;
};

export class BrowserStorage implements FileStorageProvider {
  private readonly handles = new Map<string, BrowserFileHandle>();

  async openFile(filters: FileFilter[]): Promise<FileResult | null> {
    const picker = window as FilePickerWindow;
    if (picker.showOpenFilePicker) {
      try {
        const [handle] = await picker.showOpenFilePicker({ multiple: false, types: pickerTypes(filters) });
        if (!handle) return null;
        const file = await handle.getFile();
        const path = `browser:${file.name}`;
        this.handles.set(path, handle);
        return { path, name: file.name, content: await file.text() };
      } catch (error) {
        if (isAbort(error)) return null;
        throw error;
      }
    }

    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = filters.flatMap(filter => filter.extensions.map(extension => `.${extension}`)).join(',');
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) { resolve(null); return; }
        void file.text().then(content => resolve({ name: file.name, content }), reject);
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  }

  async saveFile(content: string, defaultName: string, filters: FileFilter[], existingPath?: string): Promise<string | null> {
    const existing = existingPath ? this.handles.get(existingPath) : undefined;
    const suggestedName = existingPath?.replace(/^browser:/, '') || defaultName;
    if (existing) {
      await writeHandle(existing, content);
      return existingPath!;
    }

    const picker = window as FilePickerWindow;
    if (picker.showSaveFilePicker) {
      try {
        const handle = await picker.showSaveFilePicker({ suggestedName, types: pickerTypes(filters) });
        await writeHandle(handle, content);
        const path = `browser:${(await handle.getFile()).name}`;
        this.handles.set(path, handle);
        return path;
      } catch (error) {
        if (isAbort(error)) return null;
        throw error;
      }
    }

    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = suggestedName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return suggestedName;
  }
}

function pickerTypes(filters: FileFilter[]) {
  return filters.map(filter => ({
    description: filter.name,
    accept: { [filter.extensions.includes('dxf') ? 'application/dxf' : 'application/json']: filter.extensions.map(extension => `.${extension}`) },
  }));
}

async function writeHandle(handle: BrowserFileHandle, content: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
