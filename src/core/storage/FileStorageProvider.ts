export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface FileResult {
  path?: string;
  name: string;
  content: string;
}

export interface SaveResult {
  path?: string;
  name: string;
  /** True only when a file handle was written; Blob downloads are not confirmed saves. */
  confirmed: boolean;
}

export interface FileStorageProvider {
  openFile(filters: FileFilter[]): Promise<FileResult | null>;
  saveFile(
    content: string,
    defaultName: string,
    filters: FileFilter[],
    existingPath?: string,
  ): Promise<SaveResult | null>;
}
