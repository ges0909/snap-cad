import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserStorage } from './BrowserStorage';

const filters = [
  { name: 'Snapline Drawing', extensions: ['snapline.json', 'json'] },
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
      getFile: vi.fn().mockResolvedValue({ name, text: vi.fn().mockResolvedValue('drawing') }),
      createWritable: vi.fn().mockResolvedValue({ write, close }),
    });
    const openedHandle = handle('opened.snapline.json');
    const savedAsHandle = handle('copy.snapline.json');
    const showOpenFilePicker = vi.fn().mockResolvedValue([openedHandle]);
    const showSaveFilePicker = vi.fn().mockResolvedValue(savedAsHandle);
    vi.stubGlobal('window', { showOpenFilePicker, showSaveFilePicker } as unknown as Window);

    const storage = new BrowserStorage();
    const opened = await storage.openFile(filters);
    expect(opened).toMatchObject({ path: 'browser:1', name: 'opened.snapline.json', content: 'drawing' });

    await storage.saveFile('updated', 'untitled.snapline.json', filters, opened?.path);
    expect(write).toHaveBeenCalledWith('updated');
    expect(showSaveFilePicker).not.toHaveBeenCalled();

    const savedAsPath = await storage.saveFile('copy', 'copy.snapline.json', filters);
    expect(savedAsPath).toBe('browser:2');
    expect(showSaveFilePicker).toHaveBeenCalledOnce();
    expect(write).toHaveBeenLastCalledWith('copy');
  });

  it('falls back to file input and Blob download when pickers are unavailable', async () => {
    const file = { name: 'import.dxf', text: vi.fn().mockResolvedValue('dxf data') };
    const input = {
      type: '',
      accept: '',
      files: [file],
      onchange: null as ((event: Event) => void) | null,
      oncancel: null as ((event: Event) => void) | null,
      click: vi.fn(),
    };
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    const createElement = vi.fn((tag: string) => tag === 'input' ? input : link);
    const createObjectURL = vi.fn().mockReturnValue('blob:download');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('window', {} as Window);
    vi.stubGlobal('document', {
      createElement,
      body: { appendChild: vi.fn() },
    } as unknown as Document);
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.useFakeTimers();

    const storage = new BrowserStorage();
    const openedPromise = storage.openFile(filters);
    input.onchange?.(new Event('change'));
    expect(await openedPromise).toMatchObject({ name: 'import.dxf', content: 'dxf data' });
    expect(input.accept).toBe('.snapline.json,.json,.dxf');

    await storage.saveFile('dxf data', 'drawing.dxf', [{ name: 'DXF drawing', extensions: ['dxf'] }]);
    expect(link.download).toBe('drawing.dxf');
    expect(link.click).toHaveBeenCalledOnce();
    expect(createObjectURL.mock.calls[0]?.[0]).toMatchObject({ type: 'application/dxf;charset=utf-8' });
    vi.runOnlyPendingTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:download');
  });
});
