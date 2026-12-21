import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserStorage } from './BrowserStorage';

const filters = [
  { name: 'SnapCAD Drawing', extensions: ['snap', 'json'] },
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
    const openedHandle = handle('opened.snap');
    const savedAsHandle = handle('copy.snap');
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
      name: 'opened.snap',
      content: 'drawing',
    });

    const overwritten = await storage.saveFile(
      'updated',
      'untitled.snap',
      filters,
      opened?.path,
    );
    expect(overwritten).toMatchObject({
      path: 'browser:1',
      name: 'opened.snap',
      confirmed: true,
    });
    expect(write).toHaveBeenCalledWith('updated');
    expect(showSaveFilePicker).not.toHaveBeenCalled();

    const savedAs = await storage.saveFile('copy', 'copy.snap', filters);
    expect(savedAs).toMatchObject({
      path: 'browser:2',
      name: 'copy.snap',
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
    expect(input.accept).toBe('.snap,.json,.dxf');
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
});
