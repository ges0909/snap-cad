export interface SystemClipboardProvider {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
}
