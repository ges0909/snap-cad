import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import { helpLine, openApp, overlayInk, type Point } from './helpers';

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

async function activateMeasure(page: Page): Promise<void> {
  await page.locator('[data-group="measure"] .group-tool').click();
}

test('two clicks show the distance in the status line and create nothing', async ({
  page,
}) => {
  const origin = await openApp(page);
  await activateMeasure(page);
  await expect(helpLine(page)).toContainText('choose the first point');

  const start = { x: origin.x - 100, y: origin.y };
  const end = { x: origin.x + 100, y: origin.y };
  await page.mouse.click(start.x, start.y);
  await expect(helpLine(page)).toContainText('set end point');

  // The rubber-band preview with the live distance follows the cursor.
  await page.mouse.move(end.x, end.y);
  expect(await overlayInk(page, { x: origin.x, y: origin.y })).toBe(true);

  await page.mouse.click(end.x, end.y);
  const status = page.locator('.status-message');
  await expect(status).toContainText('Distance: 200');
  await expect(status).toContainText('mm');

  // Measuring is inquiry only: no entities, no dimensions, no history.
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(0);
  expect(drawing.dimensions).toHaveLength(0);
  await page.keyboard.press('Control+z');
  const undone = await savedDrawing(page);
  expect(undone.entities).toHaveLength(0);
});

test('Esc and Delete clear the start point and keep the tool active', async ({
  page,
}) => {
  const origin = await openApp(page);
  await activateMeasure(page);

  await page.mouse.click(origin.x - 100, origin.y);
  await page.keyboard.press('Escape');
  // The tool stays active and waits for a fresh start point.
  await expect(helpLine(page)).toContainText('choose the first point');

  const start = { x: origin.x - 50, y: origin.y + 50 };
  const end = { x: origin.x + 50, y: origin.y + 50 };
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await expect(page.locator('.status-message')).toContainText('Distance: 100');

  // Delete also clears a picked start point.
  await page.mouse.click(origin.x, origin.y);
  await page.keyboard.press('Delete');
  await expect(helpLine(page)).toContainText('choose the first point');
});
