import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { SnapCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
  openApp,
  selectRailTool,
  type Point,
} from './helpers';

test.beforeEach(async ({ page }) => {
  // Without the File System Access API, saving falls back to a download.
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

test('tracer selects the traced loop and feeds a hatch', async ({ page }) => {
  const origin = await openApp(page);
  // A square from four independent lines around the origin.
  await page.keyboard.press('l');
  for (const [from, to] of [
    [
      { x: origin.x - 100, y: origin.y + 100 },
      { x: origin.x + 100, y: origin.y + 100 },
    ],
    [
      { x: origin.x + 100, y: origin.y + 100 },
      { x: origin.x + 100, y: origin.y - 100 },
    ],
    [
      { x: origin.x + 100, y: origin.y - 100 },
      { x: origin.x - 100, y: origin.y - 100 },
    ],
    [
      { x: origin.x - 100, y: origin.y - 100 },
      { x: origin.x - 100, y: origin.y + 100 },
    ],
  ] as const) {
    await page.mouse.click(from.x, from.y);
    await page.mouse.click(to.x, to.y);
  }
  await page.keyboard.press('v');
  await page.mouse.click(origin.x - 300, origin.y - 250);

  await selectRailTool(page, 'select', 'tracer');
  // Click the bottom edge from inside the square.
  await page.mouse.click(origin.x, origin.y + 100);
  // The traced loop of four lines bounds a hatch directly.
  await page.keyboard.press('Control+b');
  const drawing = await savedDrawing(page);
  expect(drawing.hatches).toHaveLength(1);
  expect(drawing.hatches![0]!.boundaries).toHaveLength(4);
  expect(drawing.entities).toHaveLength(4);
});

test('tracer reports open networks with a localized message', async ({
  page,
}) => {
  const origin = await openApp(page);
  // A single open line cannot close a loop.
  await page.keyboard.press('l');
  await page.mouse.click(origin.x - 100, origin.y);
  await page.mouse.click(origin.x + 100, origin.y);
  await page.keyboard.press('v');

  await selectRailTool(page, 'select', 'tracer');
  await page.mouse.click(origin.x, origin.y + 1);
  await expect(page.locator('.status-message')).toHaveText(
    'No closed boundary loop found on the clicked side',
  );
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);
});

test('shift-click extends the traced selection', async ({ page }) => {
  const origin = await openApp(page);
  await drawAndSelectRectangle(page, origin, 100, 100);
  const second = { x: origin.x + 400, y: origin.y };
  await drawAndSelectRectangle(page, second, 100, 100);
  await page.mouse.click(origin.x - 300, origin.y - 250);

  await selectRailTool(page, 'select', 'tracer');
  await page.mouse.click(origin.x, origin.y - 100);
  await page.keyboard.down('Shift');
  await page.mouse.click(second.x, second.y - 100);
  await page.keyboard.up('Shift');

  // Both rectangles are selected: a single hatch would need one loop, so
  // verify via Select All comparison instead — delete removes both rectangles.
  await page.keyboard.press('v');
  await page.keyboard.press('Delete');
  expect((await savedDrawing(page)).entities).toHaveLength(0);
});
