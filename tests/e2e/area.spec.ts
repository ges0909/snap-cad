import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { drawAndSelectRectangle, openApp, type Point } from './helpers';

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

async function measureAreaAt(page: Page, point: Point): Promise<void> {
  await page.mouse.click(point.x, point.y, { button: 'right' });
  await page.getByRole('menuitem', { name: /Area and perimeter/ }).click();
}

test('selection context menu measures rectangle area and perimeter without edits', async ({
  page,
}) => {
  const origin = await openApp(page);
  const rectangle = await drawAndSelectRectangle(page, origin);
  const before = await savedDrawing(page);

  await measureAreaAt(page, { x: origin.x, y: rectangle.bl.y });
  const status = page.locator('.status-message');
  await expect(status).toContainText('Area:');
  await expect(status).toContainText('20000.00');
  await expect(status).toContainText('mm²');
  await expect(status).toContainText('Perimeter:');
  await expect(status).toContainText('600.00');

  expect(await savedDrawing(page)).toEqual(before);
});

test('selection context menu measures one loop assembled from four lines', async ({
  page,
}) => {
  const origin = await openApp(page);
  const bottomLeft = { x: origin.x - 100, y: origin.y + 50 };
  const bottomRight = { x: origin.x + 100, y: origin.y + 50 };
  const topRight = { x: origin.x + 100, y: origin.y - 50 };
  const topLeft = { x: origin.x - 100, y: origin.y - 50 };
  await page.keyboard.press('l');
  for (const [start, end] of [
    [bottomLeft, bottomRight],
    [bottomRight, topRight],
    [topRight, topLeft],
    [topLeft, bottomLeft],
  ] as const) {
    await page.mouse.click(start.x, start.y);
    await page.mouse.click(end.x, end.y);
  }
  await page.keyboard.press('v');
  await page.keyboard.press('Control+a');
  const before = await savedDrawing(page);

  await measureAreaAt(page, { x: origin.x, y: bottomLeft.y });
  const status = page.locator('.status-message');
  await expect(status).toContainText('Area:');
  await expect(status).toContainText('20000.00');
  await expect(status).toContainText('Perimeter:');
  await expect(status).toContainText('600.00');
  expect(await savedDrawing(page)).toEqual(before);
});

test('area measurement explains unsupported open geometry', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('v');
  await page.mouse.click(origin.x, origin.y);
  const before = await savedDrawing(page);

  await measureAreaAt(page, origin);
  await expect(page.locator('.status-message')).toHaveText(
    'Area and perimeter need one closed, non-degenerate entity or several straight entities forming one closed loop.',
  );
  expect(await savedDrawing(page)).toEqual(before);
});
