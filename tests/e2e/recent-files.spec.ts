import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openApp } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

async function fileMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'File', exact: true }).click();
}

async function downloadedContent(page: Page): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return readFileSync((await download.path())!, 'utf8');
}

async function installSavePicker(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as unknown as {
      showSaveFilePicker: () => Promise<unknown>;
      savePickerCalls: number;
    };
    target.savePickerCalls = 0;
    target.showSaveFilePicker = async () => {
      target.savePickerCalls += 1;
      const name = `save-${target.savePickerCalls}.scatto`;
      return {
        name,
        createWritable: async () => ({
          write: async () => {},
          close: async () => {},
          abort: async () => {},
        }),
      };
    };
  });
}

async function installOpfsPicker(
  page: Page,
  name: string,
  content: string,
): Promise<void> {
  await page.evaluate(
    async ({ name, content }) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      const target = window as unknown as {
        showOpenFilePicker: () => Promise<FileSystemFileHandle[]>;
        showSaveFilePicker: () => Promise<FileSystemFileHandle>;
      };
      target.showOpenFilePicker = async () => [handle];
      target.showSaveFilePicker = async () => handle;
    },
    { name, content },
  );
}

async function chooseFile(
  page: Page,
  menuItem: string,
  name: string,
  content: string,
): Promise<void> {
  await fileMenu(page);
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: menuItem, exact: true }).click(),
  ]);
  await chooser.setFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(content),
  });
}

test('persists native recent files and explains the save state', async ({
  page,
}) => {
  const origin = await openApp(page);
  await expect(page.locator('.save-state')).toHaveText('Not saved');
  const content = await downloadedContent(page);
  await expect(page.locator('.save-state')).toHaveText('Not saved');
  await fileMenu(page);
  await expect(page.getByText('Recent files', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await chooseFile(page, 'Open...', 'room.scatto', content);
  await expect(page.locator('.drawing-name-text')).toHaveText('room.scatto');
  await expect(page.locator('.save-state')).toHaveText('Saved');
  await fileMenu(page);
  await expect(
    page.getByRole('menuitem', { name: 'room.scatto', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page.locator('canvas.scene')).toBeVisible();
  await fileMenu(page);
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: 'room.scatto', exact: true }).click(),
  ]);
  await chooser.setFiles({
    name: 'room.scatto',
    mimeType: 'application/json',
    buffer: Buffer.from(content),
  });
  await expect(page.locator('.status-message')).toHaveText('Drawing opened');
  await expect(page.locator('.save-state')).toHaveText('Saved');

  await page.keyboard.press('r');
  await page.mouse.click(origin.x - 50, origin.y + 30);
  await page.mouse.click(origin.x + 50, origin.y - 30);
  await expect(page.locator('.save-state')).toHaveText('Unsaved');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.save-state')).toHaveText('Saved');
});

test('keeps only the eight most recently opened native files', async ({
  page,
}) => {
  await openApp(page);
  const content = await downloadedContent(page);
  for (let index = 0; index < 9; index += 1) {
    const name = `plan-${index}.scatto`;
    await chooseFile(page, 'Open...', name, content);
    await expect(page.locator('.drawing-name-text')).toHaveText(name);
  }

  await fileMenu(page);
  const names = page.locator('.file-menu .recent-file-name');
  await expect(names).toHaveCount(8);
  expect((await names.allTextContents()).map((name) => name.trim())).toEqual(
    Array.from({ length: 8 }, (_, index) => `plan-${8 - index}.scatto`),
  );
  await expect(
    page.getByRole('menuitem', { name: 'plan-0.scatto', exact: true }),
  ).toHaveCount(0);
});

test('does not record broken or cancelled opens', async ({ page }) => {
  const origin = await openApp(page);
  await chooseFile(page, 'Open...', 'broken.scatto', '{broken json');
  await expect(page.locator('.status-message')).toHaveText(
    'Could not access the file.',
  );

  await page.keyboard.press('r');
  await page.mouse.click(origin.x - 50, origin.y + 30);
  await page.mouse.click(origin.x + 50, origin.y - 30);
  const content = await downloadedContent(page);
  let discardPromptSeen = false;
  page.once('dialog', (dialog) => {
    discardPromptSeen = true;
    void dialog.dismiss();
  });
  await chooseFile(page, 'Open...', 'cancelled.scatto', content);
  await expect.poll(() => discardPromptSeen).toBe(true);

  await fileMenu(page);
  await expect(page.getByText('Recent files', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('menuitem', { name: 'cancelled.scatto', exact: true }),
  ).toHaveCount(0);
});

test('does not add DXF imports to the native recent-file list', async ({
  page,
}) => {
  await openApp(page);
  const dxf = [
    ...['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4'],
    ...['0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'],
    ...['0', 'LINE', '8', 'walls', '10', '0', '20', '0', '11', '50', '21', '0'],
    ...['0', 'ENDSEC', '0', 'EOF'],
  ].join('\n');
  await chooseFile(page, 'Import DXF...', 'plan.dxf', dxf);
  await expect(page.locator('.status-message')).toHaveText('DXF imported');

  await fileMenu(page);
  await expect(page.getByText('Recent files', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('menuitem', { name: 'plan.dxf', exact: true }),
  ).toHaveCount(0);
});

test('keeps the German save state inside a narrow header', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'scattocad.preferences',
      JSON.stringify({ language: 'de' }),
    );
  });
  await page.setViewportSize({ width: 1024, height: 700 });
  const expectHeaderToFit = async () => {
    const dimensions = await page.locator('.topbar').evaluate((bar) => ({
      client: bar.clientWidth,
      scroll: bar.scrollWidth,
    }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client + 1);
  };
  const origin = await openApp(page);
  await expect(page.locator('.save-state')).toHaveText('Nicht gespeichert');
  await expectHeaderToFit();
  await page.keyboard.press('r');
  await page.mouse.click(origin.x - 50, origin.y + 30);
  await page.mouse.click(origin.x + 50, origin.y - 30);
  await expect(page.locator('.save-state')).toHaveText('Ungespeichert');
  await expectHeaderToFit();
});

test('does not reuse the old handle after an unconfirmed Save As', async ({
  page,
}) => {
  await openApp(page);
  await installSavePicker(page);
  await page.keyboard.press('Control+s');
  await expect(page.locator('.save-state')).toHaveText('Saved');
  await expect(page.locator('.drawing-name-text')).toHaveText('save-1.scatto');

  await page.evaluate(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await fileMenu(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Save As...', exact: true }).click(),
  ]);
  await download.path();
  await expect(page.locator('.save-state')).toHaveText('Not saved');

  await installSavePicker(page);
  await page.keyboard.press('Control+s');
  await expect(page.locator('.save-state')).toHaveText('Saved');
  expect(
    await page.evaluate(
      () => (window as unknown as { savePickerCalls: number }).savePickerCalls,
    ),
  ).toBe(1);
});

test('reopens a persisted real file handle without a picker', async ({
  page,
}) => {
  await openApp(page);
  const content = await downloadedContent(page);
  await installOpfsPicker(page, 'opfs-room.scatto', content);
  await fileMenu(page);
  await page.getByRole('menuitem', { name: 'Open...', exact: true }).click();
  await expect(page.locator('.status-message')).toHaveText('Drawing opened');
  await expect(page.locator('.drawing-name-text')).toHaveText(
    'opfs-room.scatto',
  );

  await page.reload();
  await expect(page.locator('canvas.scene')).toBeVisible();
  let fileChooserSeen = false;
  page.on('filechooser', () => {
    fileChooserSeen = true;
  });
  await fileMenu(page);
  await page
    .getByRole('menuitem', { name: 'opfs-room.scatto', exact: true })
    .click();
  await expect(page.locator('.status-message')).toHaveText('Drawing opened');
  await expect(page.locator('.drawing-name-text')).toHaveText(
    'opfs-room.scatto',
  );
  expect(fileChooserSeen).toBe(false);

  await fileMenu(page);
  await expect(page.locator('.file-menu .recent-file-name')).toHaveCount(1);
});
