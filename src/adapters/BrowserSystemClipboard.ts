import type { SystemClipboardProvider } from '../core/storage/SystemClipboard';

export class BrowserSystemClipboard implements SystemClipboardProvider {
  private writeQueue: Promise<void> = Promise.resolve();

  private clipboard(): Clipboard {
    if (!navigator.clipboard)
      throw new Error('System clipboard is not available');
    return navigator.clipboard;
  }

  writeText(text: string): Promise<void> {
    const write = this.writeQueue.then(() => this.clipboard().writeText(text));
    this.writeQueue = write.catch(() => undefined);
    return write;
  }

  async readText(): Promise<string> {
    await this.writeQueue;
    return this.clipboard().readText();
  }
}
