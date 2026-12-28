import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { fileMenu, openApp, overlayInk, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

async function savedDrawing(page: Page): Promise<SnapCadDocument> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.keyboard.press('Control+s'),
  ]);
  return JSON.parse(readFileSync((await download.path())!, 'utf8'));
}

async function openFile(
  page: Page,
  name: string,
  contents: string,
): Promise<void> {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    fileMenu(page, 'Open...'),
  ]);
  await chooser.setFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(contents),
  });
}

async function openDrawingSettings(page: Page): Promise<void> {
  await fileMenu(page, 'Drawing...');
  await expect(page.getByRole('dialog')).toBeVisible();
}

async function setHitRadius(page: Page, value: number): Promise<void> {
  const field = page.getByLabel('Hit radius (px)', { exact: true });
  await field.fill(String(value));
  await field.press('Enter');
  await page.keyboard.press('Escape');
}

async function useEndpointOnlySnaps(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'snapcad.preferences',
      JSON.stringify({
        introSeen: true,
        gridEnabled: false,
        snapFilter: {
          intersection: false,
          endpoint: true,
          vertex: false,
          midpoint: false,
          center: false,
          quadrant: false,
          perpendicular: false,
          tangent: false,
          align: false,
          on: false,
          percent: false,
          origin: false,
          grid: false,
        },
      }),
    );
  });
}

async function drawReferenceLine(page: Page, origin: Point): Promise<Point> {
  const start = { x: origin.x + 200, y: origin.y + 120 };
  const end = { x: origin.x + 400, y: origin.y + 120 };
  await page.keyboard.press('l');
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  return start;
}

async function snapText(page: Page): Promise<string> {
  return (await page.locator('.snap-label').allTextContents()).join('');
}

test('keeps the default 12px capture and 14px release behavior', async ({
  page,
}) => {
  const origin = await openApp(page);
  const start = await drawReferenceLine(page, origin);

  await page.mouse.move(start.x + 8, start.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.move(start.x + 13, start.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.move(start.x + 15, start.y);
  await expect.poll(() => snapText(page)).not.toBe('endpoint');
});

test('uses the dialog value for capture and release', async ({ page }) => {
  await useEndpointOnlySnaps(page);
  const origin = await openApp(page);
  const start = await drawReferenceLine(page, origin);
  await openDrawingSettings(page);
  await setHitRadius(page, 4);

  await page.mouse.move(start.x + 5, start.y);
  await expect.poll(() => snapText(page)).toBe('');
  await page.mouse.move(start.x + 4, start.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.move(start.x + 5, start.y);
  await expect(page.locator('.snap-label')).toHaveText('endpoint');
  await page.mouse.move(start.x + 7, start.y);
  await expect.poll(() => snapText(page)).not.toBe('endpoint');
});

test('zero disables proximity snaps and guides but not numeric HUD input', async ({
  page,
}) => {
  await useEndpointOnlySnaps(page);
  const origin = await openApp(page);
  const start = await drawReferenceLine(page, origin);
  await openDrawingSettings(page);
  await setHitRadius(page, 0);

  await page.mouse.move(start.x, start.y);
  await expect.poll(() => snapText(page)).toBe('');
  await page.waitForTimeout(400);
  await page.mouse.move(start.x + 1, start.y);
  await expect.poll(() => snapText(page)).toBe('');
  expect(await overlayInk(page, start, 4)).toBe(false);

  const numericStart = { x: origin.x - 300, y: origin.y - 200 };
  await page.mouse.click(numericStart.x, numericStart.y);
  await page.mouse.move(numericStart.x + 100, numericStart.y);
  await page.keyboard.type('25');
  await page.keyboard.press('Enter');

  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(2);
  const lengths = drawing.entities.flatMap((entity) =>
    entity.type === 'line'
      ? [
          Math.hypot(
            entity.end.x - entity.start.x,
            entity.end.y - entity.start.y,
          ),
        ]
      : [],
  );
  expect(lengths.some((length) => Math.abs(length - 25) < 1e-6)).toBe(true);
});

test('persists the value through save, open, undo and redo', async ({
  page,
}) => {
  await openApp(page);
  await openDrawingSettings(page);
  const field = page.getByLabel('Hit radius (px)', { exact: true });
  await expect(field).toHaveValue('12');
  await expect(field).toHaveAttribute('min', '0');
  await expect(field).toHaveAttribute('max', '100');
  await expect(field).toHaveAttribute('step', '1');
  await expect(page.locator('#hit-radius-help')).toContainText(
    '0 disables proximity snapping',
  );
  await setHitRadius(page, 4);
  expect((await savedDrawing(page)).drawingSettings?.hitRadiusPx).toBe(4);

  await page.keyboard.press('Control+z');
  expect((await savedDrawing(page)).drawingSettings?.hitRadiusPx).toBe(12);
  await page.keyboard.press('Control+y');
  expect((await savedDrawing(page)).drawingSettings?.hitRadiusPx).toBe(4);

  const saved = await savedDrawing(page);
  await openDrawingSettings(page);
  await setHitRadius(page, 9);
  page.once('dialog', (dialog) => void dialog.accept());
  await openFile(page, 'drawing.snap', JSON.stringify(saved));
  expect((await savedDrawing(page)).drawingSettings?.hitRadiusPx).toBe(4);
});

test.describe('German dialog', () => {
  test.use({ locale: 'de-DE' });

  test('shows the localized label and help', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Datei', exact: true }).click();
    await page
      .getByRole('menuitem', { name: 'Zeichnung...', exact: true })
      .click();

    await expect(
      page.getByLabel('Fangradius (px)', { exact: true }),
    ).toHaveValue('12');
    await expect(page.locator('#hit-radius-help')).toContainText(
      '0 deaktiviert nähebasiertes Fangen',
    );
  });
});
