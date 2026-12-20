export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface FileResult {
  path?: string;
  name: string;
  content: string;
}

export interface FileStorageProvider {
  openFile(filters: FileFilter[]): Promise<FileResult | null>;
  saveFile(content: string, defaultName: string, filters: FileFilter[], existingPath?: string): Promise<string | null>;
}
