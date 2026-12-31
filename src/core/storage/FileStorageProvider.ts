export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface FileResult {
  path?: string;
  name: string;
  content: string;
  /** Browser file metadata used to distinguish handle-less recent entries. */
  size?: number;
  lastModified?: number;
}

export interface SaveResult {
  path?: string;
  name: string;
  /** True only when a file handle was written; Blob downloads are not confirmed saves. */
  confirmed: boolean;
}

export interface RecentFileEntry {
  id: string;
  name: string;
}

export interface FileStorageProvider {
  openFile(filters: FileFilter[]): Promise<FileResult | null>;
  listRecentFiles(): Promise<RecentFileEntry[]>;
  /** Reopens a stored handle, or shows the normal picker when it is unavailable. */
  openRecentFile(id: string, filters: FileFilter[]): Promise<FileResult | null>;
  /** Records a file only after the application accepted and opened it. */
  rememberRecentFile(file: FileResult, filters: FileFilter[]): Promise<void>;
  saveFile(
    content: string,
    defaultName: string,
    filters: FileFilter[],
    existingPath?: string,
  ): Promise<SaveResult | null>;
}
