import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserSystemClipboard } from './BrowserSystemClipboard';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BrowserSystemClipboard', () => {
  it('rejects when the browser has no clipboard API', async () => {
    vi.stubGlobal('navigator', {});
    const clipboard = new BrowserSystemClipboard();
    await expect(clipboard.readText()).rejects.toThrow('not available');
    await expect(clipboard.writeText('x')).rejects.toThrow('not available');
  });

  it('keeps writes in call order and reads after pending writes', async () => {
    const resolvers: Array<() => void> = [];
    const writes: string[] = [];
    const writeText = vi.fn(
      (text: string) =>
        new Promise<void>((resolve) => {
          writes.push(text);
          resolvers.push(resolve);
        }),
    );
    const readText = vi.fn().mockResolvedValue('system');
    vi.stubGlobal('navigator', { clipboard: { writeText, readText } });
    const clipboard = new BrowserSystemClipboard();

    const first = clipboard.writeText('first');
    const second = clipboard.writeText('second');
    const read = clipboard.readText();
    await Promise.resolve();
    expect(writes).toEqual(['first']);
    resolvers[0]!();
    await first;
    await Promise.resolve();
    expect(writes).toEqual(['first', 'second']);
    resolvers[1]!();
    await second;
    await expect(read).resolves.toBe('system');
  });

  it('does not let a failed write block later operations', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValueOnce(undefined);
    const readText = vi.fn().mockResolvedValue('next');
    vi.stubGlobal('navigator', { clipboard: { writeText, readText } });
    const clipboard = new BrowserSystemClipboard();

    await expect(clipboard.writeText('old')).rejects.toThrow('denied');
    await expect(clipboard.writeText('new')).resolves.toBeUndefined();
    await expect(clipboard.readText()).resolves.toBe('next');
  });
});
