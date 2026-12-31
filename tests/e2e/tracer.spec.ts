import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ScattoCadDocument } from '../../src/core/storage/DocumentSchema';
import {
  drawAndSelectRectangle,
  helpLine,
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

async function savedDrawing(page: Page): Promise<ScattoCadDocument> {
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
  await expect(helpLine(page)).toContainText('edge inside the desired area');
  // Click the bottom edge from inside the square.
  await page.mouse.click(origin.x, origin.y + 100);
  await expect(page.locator('.status-message')).toHaveText(
    'Closed boundary selected — choose Fill or Hatch from the context menu.',
  );
  // The traced loop of four lines bounds a hatch directly.
  await page.keyboard.press('Control+b');
  const drawing = await savedDrawing(page);
  expect(drawing.hatches).toHaveLength(1);
  expect(drawing.hatches![0]!.boundaries).toHaveLength(4);
  expect(drawing.entities).toHaveLength(4);
});

test('closed boundary keeps a whole circle selected after an empty click and feeds a hatch', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('c');
  await page.mouse.click(origin.x, origin.y);
  await page.mouse.click(origin.x + 80, origin.y);
  await page.keyboard.press('v');

  await selectRailTool(page, 'select', 'tracer');
  await page.mouse.click(origin.x + 80, origin.y);
  await expect(page.locator('.status-message')).toHaveText(
    'Closed boundary selected — choose Fill or Hatch from the context menu.',
  );

  // An empty click explains the next pick instead of clearing the loop.
  await page.mouse.click(origin.x - 300, origin.y - 250);
  await expect(page.locator('.status-message')).toHaveText(
    'Click an edge inside the desired closed area; the selection is unchanged.',
  );
  await page.keyboard.press('Control+b');
  const drawing = await savedDrawing(page);
  expect(drawing.hatches).toHaveLength(1);
  expect(drawing.hatches![0]!.boundaries).toEqual([drawing.entities[0]!.id]);
  expect(drawing.entities[0]!.type).toBe('circle');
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
  await expect(page.locator('.status-message')).toContainText(
    'No closed loop found on this side',
  );
  await expect(page.locator('.status-message')).toContainText(
    'the selection is unchanged',
  );
  expect((await savedDrawing(page)).dimensions).toHaveLength(0);
});

test('closed boundary rejects partial-object loops without changing the previous selection', async ({
  page,
}) => {
  const origin = await openApp(page);
  await page.keyboard.press('l');
  for (const [from, to] of [
    // The bottom line extends 50 units past the left corner. The traced face
    // uses only its right part, so the whole four lines do not close.
    [
      { x: origin.x - 150, y: origin.y + 100 },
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
  await drawAndSelectRectangle(
    page,
    { x: origin.x + 400, y: origin.y },
    100,
    100,
  );

  await selectRailTool(page, 'select', 'tracer');
  await page.mouse.click(origin.x + 50, origin.y + 99);
  await expect(page.locator('.status-message')).toContainText(
    'These whole objects do not form closed loops',
  );
  await expect(page.locator('.status-message')).toContainText(
    'the selection is unchanged',
  );

  // The separate rectangle is still selected; only it is deleted.
  await page.keyboard.press('v');
  await page.keyboard.press('Delete');
  const drawing = await savedDrawing(page);
  expect(drawing.entities).toHaveLength(4);
  expect(drawing.entities.every((entity) => entity.type === 'line')).toBe(true);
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
