import { open, save } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import type { FileFilter, FileResult, FileStorageProvider } from '../core/storage/FileStorageProvider';

const dialogFilters = (filters: FileFilter[]) => filters.map(filter => ({ name: filter.name, extensions: filter.extensions }));

export class TauriStorage implements FileStorageProvider {
  async openFile(filters: FileFilter[]): Promise<FileResult | null> {
    const path = await open({ multiple: false, filters: dialogFilters(filters) });
    if (typeof path !== 'string') return null;
    const name = path.split(/[\\/]/).at(-1) ?? path;
    return { path, name, content: await readTextFile(path) };
  }

  async saveFile(content: string, defaultName: string, filters: FileFilter[], existingPath?: string): Promise<string | null> {
    const path = existingPath ?? await save({ defaultPath: defaultName, filters: dialogFilters(filters) });
    if (!path) return null;
    await writeTextFile(path, content);
    return path;
  }
}
