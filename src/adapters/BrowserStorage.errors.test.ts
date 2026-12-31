import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserStorage } from './BrowserStorage';

// Characterization tests for the error paths of saving and opening: a failed
// write must never pass silently, and cancelling a picker is not an error.

const filters = [{ name: 'ScattoCAD Drawing', extensions: ['scatto'] }];
const abortError = () => new DOMException('cancelled', 'AbortError');

function handle(name: string, writable: Record<string, unknown> = {}) {
  return {
    name,
    getFile: vi.fn().mockResolvedValue({
      name,
      text: vi.fn().mockResolvedValue('content'),
    }),
    createWritable: vi.fn().mockResolvedValue({
      write: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      abort: vi.fn().mockResolvedValue(undefined),
      ...writable,
    }),
    requestPermission: vi.fn(),
  };
}

/** Opens a file through the picker so later saves reuse its handle. */
async function openWith(target: ReturnType<typeof handle>) {
  const showSaveFilePicker = vi.fn();
  vi.stubGlobal('window', {
    showOpenFilePicker: vi.fn().mockResolvedValue([target]),
    showSaveFilePicker,
  } as unknown as Window);
  const storage = new BrowserStorage();
  const opened = await storage.openFile(filters);
  return { storage, path: opened!.path!, showSaveFilePicker };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('BrowserStorage error paths', () => {
  it('returns null when the open or save picker is cancelled', async () => {
    vi.stubGlobal('window', {
      showOpenFilePicker: vi.fn().mockRejectedValue(abortError()),
      showSaveFilePicker: vi.fn().mockRejectedValue(abortError()),
    } as unknown as Window);
    const storage = new BrowserStorage();
    expect(await storage.openFile(filters)).toBeNull();
    expect(await storage.saveFile('x', 'a.scatto', filters)).toBeNull();
  });

  it('returns null when the open picker yields no file', async () => {
    vi.stubGlobal('window', {
      showOpenFilePicker: vi.fn().mockResolvedValue([]),
    } as unknown as Window);
    expect(await new BrowserStorage().openFile(filters)).toBeNull();
  });

  it('passes on other picker errors', async () => {
    vi.stubGlobal('window', {
      showOpenFilePicker: vi
        .fn()
        .mockRejectedValue(new DOMException('no', 'SecurityError')),
    } as unknown as Window);
    await expect(new BrowserStorage().openFile(filters)).rejects.toThrow('no');
  });

  it('aborts the write and reports the error when writing fails', async () => {
    const abort = vi.fn().mockResolvedValue(undefined);
    const target = handle('a.scatto', {
      write: vi.fn().mockRejectedValue(new Error('disk full')),
      abort,
    });
    const { storage, path } = await openWith(target);
    await expect(
      storage.saveFile('x', 'a.scatto', filters, path),
    ).rejects.toThrow('disk full');
    expect(abort).toHaveBeenCalledOnce();
  });

  it('asks again for permission and saves when it is granted', async () => {
    const target = handle('a.scatto');
    target.createWritable
      .mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
      .mockResolvedValue({
        write: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
        abort: vi.fn(),
      });
    target.requestPermission.mockResolvedValue('granted');
    const { storage, path, showSaveFilePicker } = await openWith(target);
    expect(await storage.saveFile('x', 'a.scatto', filters, path)).toEqual({
      path,
      name: 'a.scatto',
      confirmed: true,
    });
    expect(showSaveFilePicker).not.toHaveBeenCalled();
  });

  it('falls back to the save picker when permission stays denied', async () => {
    const target = handle('a.scatto');
    target.createWritable.mockRejectedValue(
      new DOMException('denied', 'NotAllowedError'),
    );
    target.requestPermission.mockResolvedValue('denied');
    const { storage, path, showSaveFilePicker } = await openWith(target);
    showSaveFilePicker.mockResolvedValue(handle('b.scatto'));
    const saved = await storage.saveFile('x', 'a.scatto', filters, path);
    expect(showSaveFilePicker).toHaveBeenCalledWith(
      expect.objectContaining({ suggestedName: 'a.scatto' }),
    );
    expect(saved).toMatchObject({ name: 'b.scatto', confirmed: true });
  });

  it('passes on other errors when overwriting', async () => {
    const target = handle('a.scatto');
    target.createWritable.mockRejectedValue(new Error('locked'));
    const { storage, path } = await openWith(target);
    await expect(
      storage.saveFile('x', 'a.scatto', filters, path),
    ).rejects.toThrow('locked');
  });

  it('reports a file that cannot be read in the fallback input', async () => {
    const input = {
      type: '',
      accept: '',
      style: {} as Record<string, string>,
      files: [
        { name: 'a.scatto', text: vi.fn().mockRejectedValue(new Error('io')) },
      ],
      onchange: null as (() => void) | null,
      oncancel: null as (() => void) | null,
      click: vi.fn(),
      remove: vi.fn(),
    };
    vi.stubGlobal('window', {
      removeEventListener: vi.fn(),
    } as unknown as Window);
    vi.stubGlobal('document', {
      createElement: vi.fn(() => input),
      body: { appendChild: vi.fn() },
    } as unknown as Document);
    const opened = new BrowserStorage().openFile(filters);
    input.onchange?.();
    await expect(opened).rejects.toThrow('io');
    expect(input.remove).toHaveBeenCalledOnce();
  });

  it('forgets the oldest file handle after 50 opened files', async () => {
    const handles = Array.from({ length: 51 }, (_, index) =>
      handle(`f${index}.scatto`),
    );
    const showOpenFilePicker = vi.fn();
    for (const item of handles)
      showOpenFilePicker.mockResolvedValueOnce([item]);
    const showSaveFilePicker = vi.fn().mockResolvedValue(handle('new.scatto'));
    vi.stubGlobal('window', {
      showOpenFilePicker,
      showSaveFilePicker,
    } as unknown as Window);
    const storage = new BrowserStorage();
    const paths: string[] = [];
    for (let index = 0; index < 51; index++)
      paths.push((await storage.openFile(filters))!.path!);

    // The newest file still overwrites in place ...
    await storage.saveFile('x', 'f50.scatto', filters, paths[50]);
    expect(showSaveFilePicker).not.toHaveBeenCalled();
    // ... the oldest one needs the picker again.
    await storage.saveFile('x', 'f0.scatto', filters, paths[0]);
    expect(showSaveFilePicker).toHaveBeenCalledOnce();
  });

  it('offers SVG files as image/svg+xml in the picker and the download', async () => {
    const showSaveFilePicker = vi.fn().mockResolvedValue(handle('a.svg'));
    vi.stubGlobal('window', { showSaveFilePicker } as unknown as Window);
    await new BrowserStorage().saveFile('<svg/>', 'a.svg', [
      { name: 'SVG image', extensions: ['svg'] },
    ]);
    expect(showSaveFilePicker).toHaveBeenCalledWith(
      expect.objectContaining({
        types: [
          { description: 'SVG image', accept: { 'image/svg+xml': ['.svg'] } },
        ],
      }),
    );
  });
});
