import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import { drawAndSelectRectangle, openApp, type Point } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
  });
});

async function savedDrawing(page: Page): Promise<ScattoCadDocument> {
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

async function drawLineLoop(
  page: Page,
  points: readonly Point[],
): Promise<void> {
  await page.keyboard.press('l');
  for (let index = 0; index < points.length; index++) {
    const start = points[index]!;
    const end = points[(index + 1) % points.length]!;
    await page.mouse.click(start.x, start.y);
    await page.mouse.click(end.x, end.y);
  }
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
  await drawLineLoop(page, [bottomLeft, bottomRight, topRight, topLeft]);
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

test('selection context menu subtracts a nested straight loop as a hole', async ({
  page,
}) => {
  const origin = await openApp(page);
  const outer = [
    { x: origin.x - 100, y: origin.y + 50 },
    { x: origin.x + 100, y: origin.y + 50 },
    { x: origin.x + 100, y: origin.y - 50 },
    { x: origin.x - 100, y: origin.y - 50 },
  ];
  const inner = [
    { x: origin.x - 20, y: origin.y + 10 },
    { x: origin.x + 20, y: origin.y + 10 },
    { x: origin.x + 20, y: origin.y - 10 },
    { x: origin.x - 20, y: origin.y - 10 },
  ];
  await drawLineLoop(page, outer);
  await drawLineLoop(page, inner);
  await page.keyboard.press('v');
  await page.keyboard.press('Control+a');
  const before = await savedDrawing(page);
  expect(before.entities).toHaveLength(8);

  await measureAreaAt(page, { x: origin.x, y: outer[0]!.y });
  const status = page.locator('.status-message');
  await expect(status).toContainText('Area:');
  await expect(status).toContainText('19200.00');
  await expect(status).toContainText('Perimeter:');
  await expect(status).toContainText('720.00');
  expect(await savedDrawing(page)).toEqual(before);
});

test('selection context menu measures disjoint closed entities with curves', async ({
  page,
}) => {
  const origin = await openApp(page);
  const rectangle = await drawAndSelectRectangle(page, origin);
  await page.keyboard.press('c');
  await page.mouse.click(origin.x + 250, origin.y);
  await page.mouse.click(origin.x + 300, origin.y);
  await page.keyboard.press('v');
  await page.keyboard.press('Control+a');
  const before = await savedDrawing(page);
  expect(before.entities).toHaveLength(2);

  await measureAreaAt(page, { x: origin.x, y: rectangle.bl.y });
  const status = page.locator('.status-message');
  await expect(status).toContainText('Area:');
  await expect(status).toContainText('mm²');
  await expect(status).toContainText('Perimeter:');
  await expect(status).not.toContainText('need closed');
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
    'Area and perimeter need closed, non-degenerate entities forming separate or nested closed loops that do not touch or cross.',
  );
  expect(await savedDrawing(page)).toEqual(before);
});
