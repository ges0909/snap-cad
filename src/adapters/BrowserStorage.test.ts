import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserStorage } from './BrowserStorage';

const filters = [
  { name: 'ScattoCAD Drawing', extensions: ['scatto', 'json'] },
  { name: 'DXF drawing', extensions: ['dxf'] },
];

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('BrowserStorage', () => {
  it('uses file handles for open, overwrite, and save as', async () => {
    const write = vi.fn();
    const close = vi.fn();
    const handle = (name: string) => ({
      name,
      getFile: vi.fn().mockResolvedValue({
        name,
        text: vi.fn().mockResolvedValue('drawing'),
      }),
      createWritable: vi.fn().mockResolvedValue({ write, close }),
    });
    const openedHandle = handle('opened.scatto');
    const savedAsHandle = handle('copy.scatto');
    const showOpenFilePicker = vi.fn().mockResolvedValue([openedHandle]);
    const showSaveFilePicker = vi.fn().mockResolvedValue(savedAsHandle);
    vi.stubGlobal('window', {
      showOpenFilePicker,
      showSaveFilePicker,
    } as unknown as Window);

    const storage = new BrowserStorage();
    const opened = await storage.openFile(filters);
    expect(opened).toMatchObject({
      path: 'browser:1',
      name: 'opened.scatto',
      content: 'drawing',
    });

    const overwritten = await storage.saveFile(
      'updated',
      'untitled.scatto',
      filters,
      opened?.path,
    );
    expect(overwritten).toMatchObject({
      path: 'browser:1',
      name: 'opened.scatto',
      confirmed: true,
    });
    expect(write).toHaveBeenCalledWith('updated');
    expect(showSaveFilePicker).not.toHaveBeenCalled();

    const savedAs = await storage.saveFile('copy', 'copy.scatto', filters);
    expect(savedAs).toMatchObject({
      path: 'browser:2',
      name: 'copy.scatto',
      confirmed: true,
    });
    expect(showSaveFilePicker).toHaveBeenCalledOnce();
    expect(write).toHaveBeenLastCalledWith('copy');
  });

  it('falls back to file input and Blob download when pickers are unavailable', async () => {
    const file = {
      name: 'import.dxf',
      text: vi.fn().mockResolvedValue('dxf data'),
    };
    const input = {
      type: '',
      accept: '',
      style: {} as Record<string, string>,
      files: [file],
      onchange: null as ((event: Event) => void) | null,
      oncancel: null as ((event: Event) => void) | null,
      click: vi.fn(),
      remove: vi.fn(),
    };
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    const createElement = vi.fn((tag: string) =>
      tag === 'input' ? input : link,
    );
    const createObjectURL = vi.fn().mockReturnValue('blob:download');
    const revokeObjectURL = vi.fn();
    const appendChild = vi.fn();
    vi.stubGlobal('window', {
      removeEventListener: vi.fn(),
    } as unknown as Window);
    vi.stubGlobal('document', {
      createElement,
      body: { appendChild },
    } as unknown as Document);
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.useFakeTimers();

    const storage = new BrowserStorage();
    const openedPromise = storage.openFile(filters);
    expect(appendChild).toHaveBeenCalledWith(input);
    input.onchange?.(new Event('change'));
    expect(await openedPromise).toMatchObject({
      name: 'import.dxf',
      content: 'dxf data',
    });
    expect(input.accept).toBe('.scatto,.json,.dxf');
    expect(input.remove).toHaveBeenCalledOnce();

    const downloaded = await storage.saveFile('dxf data', 'drawing.dxf', [
      { name: 'DXF drawing', extensions: ['dxf'] },
    ]);
    expect(downloaded).toEqual({ name: 'drawing.dxf', confirmed: false });
    expect(link.download).toBe('drawing.dxf');
    expect(link.click).toHaveBeenCalledOnce();
    expect(createObjectURL.mock.calls[0]?.[0]).toMatchObject({
      type: 'application/dxf;charset=utf-8',
    });
    vi.runOnlyPendingTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:download');
  });

  it('resolves null when the fallback file input is cancelled', async () => {
    const input = {
      type: '',
      accept: '',
      style: {} as Record<string, string>,
      files: [] as unknown as FileList,
      onchange: null as ((event: Event) => void) | null,
      oncancel: null as ((event: Event) => void) | null,
      click: vi.fn(),
      remove: vi.fn(),
    };
    const removeEventListener = vi.fn();
    vi.stubGlobal('window', { removeEventListener } as unknown as Window);
    vi.stubGlobal('document', {
      createElement: vi.fn(() => input),
      body: { appendChild: vi.fn() },
    } as unknown as Document);

    const storage = new BrowserStorage();
    const openedPromise = storage.openFile(filters);
    input.oncancel?.(new Event('cancel'));
    expect(await openedPromise).toBeNull();
    expect(input.remove).toHaveBeenCalledOnce();
    expect(removeEventListener).toHaveBeenCalledWith(
      'focus',
      expect.any(Function),
    );
  });

  it('uses window focus as cancel fallback when oncancel is unsupported', async () => {
    const input = {
      type: '',
      accept: '',
      style: {} as Record<string, string>,
      files: [] as unknown as FileList,
      onchange: null as ((event: Event) => void) | null,
      click: vi.fn(),
      remove: vi.fn(),
    };
    let focusHandler: (() => void) | undefined;
    let blurHandler: (() => void) | undefined;
    const addEventListener = vi.fn((event: string, handler: () => void) => {
      if (event === 'focus') focusHandler = handler;
      if (event === 'blur') blurHandler = handler;
    });
    const removeEventListener = vi.fn();
    vi.stubGlobal('window', {
      addEventListener,
      removeEventListener,
    } as unknown as Window);
    vi.stubGlobal('document', {
      createElement: vi.fn(() => input),
      body: { appendChild: vi.fn() },
    } as unknown as Document);
    vi.useFakeTimers();

    const storage = new BrowserStorage();
    const openedPromise = storage.openFile(filters);
    expect(addEventListener).toHaveBeenCalledWith(
      'focus',
      expect.any(Function),
    );

    // Cancel: the window loses focus to the picker and regains it with no file chosen.
    blurHandler?.();
    focusHandler?.();
    vi.runOnlyPendingTimers();
    expect(await openedPromise).toBeNull();
    expect(input.remove).toHaveBeenCalledOnce();
    expect(removeEventListener).toHaveBeenCalledWith(
      'focus',
      expect.any(Function),
    );
  });

  it('ignores focus without a preceding window blur', async () => {
    const input = {
      type: '',
      accept: '',
      style: {} as Record<string, string>,
      files: [] as unknown as FileList,
      onchange: null as ((event: Event) => void) | null,
      click: vi.fn(),
      remove: vi.fn(),
    };
    let focusHandler: (() => void) | undefined;
    let blurHandler: (() => void) | undefined;
    vi.stubGlobal('window', {
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'focus') focusHandler = handler;
        if (event === 'blur') blurHandler = handler;
      }),
      removeEventListener: vi.fn(),
    } as unknown as Window);
    vi.stubGlobal('document', {
      createElement: vi.fn(() => input),
      body: { appendChild: vi.fn() },
    } as unknown as Document);
    vi.useFakeTimers();

    const storage = new BrowserStorage();
    const openedPromise = storage.openFile(filters);
    const resolved = vi.fn();
    void openedPromise.then(resolved);
    focusHandler?.();
    vi.runOnlyPendingTimers();
    await Promise.resolve();
    expect(resolved).not.toHaveBeenCalled();

    blurHandler?.();
    focusHandler?.();
    vi.runOnlyPendingTimers();
    expect(await openedPromise).toBeNull();
  });

  it('does not cancel the fallback pick when focus fires before change', async () => {
    const file = {
      name: 'import.dxf',
      text: vi.fn().mockResolvedValue('dxf data'),
    };
    const input = {
      type: '',
      accept: '',
      style: {} as Record<string, string>,
      files: [file] as unknown as FileList,
      onchange: null as ((event: Event) => void) | null,
      click: vi.fn(),
      remove: vi.fn(),
    };
    let focusHandler: (() => void) | undefined;
    let blurHandler: (() => void) | undefined;
    vi.stubGlobal('window', {
      addEventListener: vi.fn((event: string, handler: () => void) => {
        if (event === 'focus') focusHandler = handler;
        if (event === 'blur') blurHandler = handler;
      }),
      removeEventListener: vi.fn(),
    } as unknown as Window);
    vi.stubGlobal('document', {
      createElement: vi.fn(() => input),
      body: { appendChild: vi.fn() },
    } as unknown as Document);
    vi.useFakeTimers();

    const storage = new BrowserStorage();
    const openedPromise = storage.openFile(filters);
    // Focus fires first; the deferred check must see the chosen file.
    blurHandler?.();
    focusHandler?.();
    vi.advanceTimersByTime(100);
    input.onchange?.(new Event('change'));
    expect(await openedPromise).toMatchObject({
      name: 'import.dxf',
      content: 'dxf data',
    });
  });

  it('returns an empty recent list when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const storage = new BrowserStorage();
    await expect(storage.listRecentFiles()).resolves.toEqual([]);
  });

  it('uses the normal picker when a recent handle is unavailable', async () => {
    const handle = {
      name: 'picked.scatto',
      getFile: vi.fn().mockResolvedValue({
        name: 'picked.scatto',
        text: vi.fn().mockResolvedValue('drawing'),
      }),
      createWritable: vi.fn(),
    };
    const showOpenFilePicker = vi.fn().mockResolvedValue([handle]);
    vi.stubGlobal('window', { showOpenFilePicker } as unknown as Window);
    vi.stubGlobal('indexedDB', undefined);
    const storage = new BrowserStorage();

    await expect(
      storage.openRecentFile('missing', filters),
    ).resolves.toMatchObject({ name: 'picked.scatto', content: 'drawing' });
    expect(showOpenFilePicker).toHaveBeenCalledOnce();
  });

  it('distinguishes handle-less files with the same name by metadata', async () => {
    const storage = new BrowserStorage();
    type Stored = {
      id: string;
      name: string;
      size?: number;
      lastModified?: number;
      lastUsed: number;
    };
    const records: Stored[] = [];
    const internals = storage as unknown as {
      readRecentRecords: () => Promise<Stored[]>;
      writeRecentRecord: (record: Omit<Stored, 'lastUsed'>) => Promise<void>;
    };
    vi.spyOn(internals, 'readRecentRecords').mockImplementation(
      async () => records,
    );
    vi.spyOn(internals, 'writeRecentRecord').mockImplementation(
      async (record) => {
        const stored = { ...record, lastUsed: records.length };
        const index = records.findIndex(
          (candidate) => candidate.id === record.id,
        );
        if (index >= 0) records[index] = stored;
        else records.push(stored);
      },
    );
    const file = (size: number, lastModified: number) => ({
      name: 'plan.scatto',
      content: 'drawing',
      size,
      lastModified,
    });

    await storage.rememberRecentFile(file(100, 1), filters);
    await storage.rememberRecentFile(file(200, 2), filters);
    await storage.rememberRecentFile(file(100, 1), filters);

    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ size: 100, lastModified: 1 });
    expect(records[1]).toMatchObject({ size: 200, lastModified: 2 });
    expect(records[1]!.id).not.toBe(records[0]!.id);
  });

  it('reopens a stored handle after checking read permission', async () => {
    const handle = {
      name: 'room.scatto',
      getFile: vi.fn().mockResolvedValue({
        name: 'room.scatto',
        text: vi.fn().mockResolvedValue('room drawing'),
      }),
      createWritable: vi.fn(),
      queryPermission: vi.fn().mockResolvedValue('prompt'),
      requestPermission: vi.fn().mockResolvedValue('granted'),
    };
    vi.stubGlobal('indexedDB', undefined);
    const storage = new BrowserStorage();
    const internals = storage as unknown as {
      readRecentRecords: () => Promise<unknown[]>;
      writeRecentRecord: (record: unknown) => Promise<void>;
    };
    vi.spyOn(internals, 'readRecentRecords').mockResolvedValue([
      { id: 'recent-1', name: 'room.scatto', handle, lastUsed: 1 },
    ]);
    const write = vi
      .spyOn(internals, 'writeRecentRecord')
      .mockResolvedValue(undefined);

    const result = await storage.openRecentFile('recent-1', filters);
    expect(result).toMatchObject({
      path: 'browser:1',
      name: 'room.scatto',
      content: 'room drawing',
    });
    expect(handle.requestPermission).toHaveBeenCalledWith({ mode: 'read' });
    expect(write).not.toHaveBeenCalled();
    await storage.rememberRecentFile(result!, filters);
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'recent-1', handle }),
    );
  });
});
